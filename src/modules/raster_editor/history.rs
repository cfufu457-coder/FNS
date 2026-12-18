//! Sparse tile deltas over a bounded undo/redo timeline. The caller supplies
//! small owned metadata (including immutable asset IDs), never full image data.
use super::layers::rgba_len;
use std::collections::VecDeque;
use std::mem::size_of;

pub const TILE_SIDE: u32 = 32;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Direction {
    Before,
    After,
}

#[derive(Debug, PartialEq, Eq)]
pub struct TilePatch {
    pub layer: String,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
    canvas_width: u32,
    canvas_height: u32,
    // None represents a completely zero-filled tile, not a missing patch.
    before: Option<Box<[u8]>>,
    after: Option<Box<[u8]>>,
}

impl TilePatch {
    fn byte_cost(&self) -> usize {
        self.layer.capacity()
            + self.before.as_ref().map_or(0, |p| p.len())
            + self.after.as_ref().map_or(0, |p| p.len())
    }
    fn pixels(&self, direction: Direction) -> Option<&[u8]> {
        match direction {
            Direction::Before => self.before.as_deref(),
            Direction::After => self.after.as_deref(),
        }
    }
}

fn tile_rows(
    x: u32,
    y: u32,
    w: u32,
    h: u32,
    stride: u32,
) -> impl Iterator<Item = std::ops::Range<usize>> {
    (y..y + h).map(move |row| {
        let i = (row as usize * stride as usize + x as usize) * 4;
        i..i + w as usize * 4
    })
}

pub fn diff_tiles(
    layer: &str,
    width: u32,
    height: u32,
    before: Option<&[u8]>,
    after: Option<&[u8]>,
) -> Result<Vec<TilePatch>, String> {
    let len = rgba_len(width, height)?;
    if before.is_some_and(|p| p.len() != len)
        || after.is_some_and(|p| p.len() != len)
        || layer.is_empty()
        || layer.len() > 256
    {
        return Err("Invalid layer or RGBA dimensions for history".into());
    }
    if before == after {
        return Ok(Vec::new());
    }
    let mut result = Vec::new();
    for y in (0..height).step_by(TILE_SIDE as usize) {
        for x in (0..width).step_by(TILE_SIDE as usize) {
            let tw = TILE_SIDE.min(width - x);
            let th = TILE_SIDE.min(height - y);
            let changed = tile_rows(x, y, tw, th, width).any(|range| match (before, after) {
                (Some(a), Some(b)) => a[range.clone()] != b[range],
                (Some(a), None) | (None, Some(a)) => a[range].iter().any(|b| *b != 0),
                (None, None) => false,
            });
            if !changed {
                continue;
            }
            let packed = |p: Option<&[u8]>| {
                let p = p?;
                if !tile_rows(x, y, tw, th, width).any(|range| p[range].iter().any(|b| *b != 0)) {
                    return None;
                }
                let mut out = Vec::with_capacity(tw as usize * th as usize * 4);
                for range in tile_rows(x, y, tw, th, width) {
                    out.extend_from_slice(&p[range]);
                }
                Some(out.into_boxed_slice())
            };
            result.push(TilePatch {
                layer: layer.into(),
                x,
                y,
                width: tw,
                height: th,
                canvas_width: width,
                canvas_height: height,
                before: packed(before),
                after: packed(after),
            });
        }
    }
    Ok(result)
}

/// Validate all affected tiles for this layer before writing any. The adapter
/// restores metadata/creates a transparent layer first, based on the direction.
pub fn apply_tiles(
    layer: &str,
    width: u32,
    height: u32,
    pixels: &mut [u8],
    tiles: &[TilePatch],
    direction: Direction,
) -> Result<(), String> {
    if pixels.len() != rgba_len(width, height)? {
        return Err("Invalid RGBA dimensions for history".into());
    }
    let matching = || tiles.iter().filter(|p| p.layer == layer);
    for p in matching() {
        let n = p.width as usize * p.height as usize * 4;
        if p.canvas_width != width
            || p.canvas_height != height
            || p.width == 0
            || p.height == 0
            || p.x.checked_add(p.width).is_none_or(|right| right > width)
            || p.y
                .checked_add(p.height)
                .is_none_or(|bottom| bottom > height)
            || p.pixels(direction).is_some_and(|data| data.len() != n)
        {
            return Err("History tile does not match destination".into());
        }
    }
    for p in matching() {
        let src = p.pixels(direction);
        let row_bytes = p.width as usize * 4;
        for (row, dst) in tile_rows(p.x, p.y, p.width, p.height, width).enumerate() {
            if let Some(bytes) = src {
                pixels[dst].copy_from_slice(&bytes[row * row_bytes..(row + 1) * row_bytes]);
            } else {
                pixels[dst].fill(0);
            }
        }
    }
    Ok(())
}

#[derive(Debug)]
pub struct HistoryEntry<M> {
    pub before: M,
    pub after: M,
    pub tiles: Vec<TilePatch>,
    bytes: usize,
}

#[derive(Debug)]
pub struct History<M> {
    entries: VecDeque<HistoryEntry<M>>,
    cursor: usize,
    bytes: usize,
    max_bytes: usize,
    max_entries: usize,
}

impl<M> History<M> {
    pub fn new(max_bytes: usize, max_entries: usize) -> Self {
        Self {
            entries: VecDeque::new(),
            cursor: 0,
            bytes: 0,
            max_bytes,
            max_entries,
        }
    }
    pub fn bytes(&self) -> usize {
        self.bytes
    }
    pub fn len(&self) -> usize {
        self.entries.len()
    }
    pub fn is_empty(&self) -> bool {
        self.entries.is_empty()
    }
    pub fn can_undo(&self) -> bool {
        self.cursor > 0
    }
    pub fn can_redo(&self) -> bool {
        self.cursor < self.entries.len()
    }

    pub fn clear(&mut self) {
        self.entries = VecDeque::new();
        self.cursor = 0;
        self.bytes = 0;
    }

    // Accept the Vec to account for allocated capacity, not just live elements.
    #[allow(clippy::ptr_arg)]
    fn byte_cost(meta_bytes: usize, tiles: &Vec<TilePatch>) -> usize {
        tiles.iter().fold(
            meta_bytes
                .saturating_add(size_of::<HistoryEntry<M>>())
                .saturating_add(tiles.capacity().saturating_mul(size_of::<TilePatch>())),
            |n, p| n.saturating_add(p.byte_cost()),
        )
    }

    /// Check the exact same bound as push without changing either stack.
    #[allow(clippy::ptr_arg)]
    pub fn can_fit(&self, meta_bytes: usize, tiles: &Vec<TilePatch>) -> bool {
        self.max_entries > 0 && Self::byte_cost(meta_bytes, tiles) <= self.max_bytes
    }

    /// The caller includes both metadata heap allocations in meta_bytes.
    /// Returns false for a committed edit that cannot fit. In that case stale
    /// previous diffs can no longer be replayed safely, so the timeline resets.
    pub fn push(&mut self, before: M, after: M, meta_bytes: usize, tiles: Vec<TilePatch>) -> bool {
        let bytes = Self::byte_cost(meta_bytes, &tiles);
        if self.max_entries == 0 || bytes > self.max_bytes {
            self.clear();
            return false;
        }
        while self.entries.len() > self.cursor {
            self.bytes -= self.entries.pop_back().expect("nonempty redo suffix").bytes;
        }
        while self.entries.len() >= self.max_entries || self.bytes > self.max_bytes - bytes {
            self.bytes -= self
                .entries
                .pop_front()
                .expect("nonempty history to trim")
                .bytes;
        }
        self.entries.push_back(HistoryEntry {
            before,
            after,
            tiles,
            bytes,
        });
        self.bytes += bytes;
        self.cursor = self.entries.len();
        true
    }

    pub fn peek_undo(&self) -> Option<&HistoryEntry<M>> {
        self.cursor.checked_sub(1).and_then(|i| self.entries.get(i))
    }
    pub fn peek_redo(&self) -> Option<&HistoryEntry<M>> {
        self.entries.get(self.cursor)
    }

    /// Peek first to apply a candidate transaction atomically; advance only
    /// after all tile/asset validation succeeds.
    pub fn commit_undo(&mut self) -> Option<&HistoryEntry<M>> {
        self.cursor = self.cursor.checked_sub(1)?;
        self.entries.get(self.cursor)
    }
    pub fn commit_redo(&mut self) -> Option<&HistoryEntry<M>> {
        let old = self.cursor;
        if old >= self.entries.len() {
            return None;
        }
        self.cursor += 1;
        self.entries.get(old)
    }
    pub fn undo(&mut self) -> Option<&HistoryEntry<M>> {
        self.commit_undo()
    }
    pub fn redo(&mut self) -> Option<&HistoryEntry<M>> {
        self.commit_redo()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_changed_tiles_retained_edge_tile_is_exact() {
        let (w, h) = (50, 33);
        let original = vec![0; rgba_len(w, h).unwrap()];
        let mut modified = original.clone();
        let k = (32 * w + 49) as usize * 4;
        modified[k..k + 4].copy_from_slice(&[121, 2, 9, 47]);
        let tiles = diff_tiles("layer", w, h, Some(&original), Some(&modified)).unwrap();
        assert_eq!(tiles.len(), 1);
        assert_eq!(
            (tiles[0].x, tiles[0].y, tiles[0].width, tiles[0].height),
            (32, 32, 18, 1)
        );
        assert_eq!(tiles[0].byte_cost(), 5 + 18 * 4);
        let mut target = modified.clone();
        apply_tiles("other", w, h, &mut target, &tiles, Direction::Before).unwrap();
        assert_eq!(target, modified);
        apply_tiles("layer", w, h, &mut target, &tiles, Direction::Before).unwrap();
        assert_eq!(target, original);
        apply_tiles("layer", w, h, &mut target, &tiles, Direction::After).unwrap();
        assert_eq!(target, modified);
    }

    #[test]
    fn removed_or_created_layer_is_transparent_on_absent_side() {
        let original = [0, 0, 8, 2, 41, 20, 10, 9];
        let tiles = diff_tiles("a", 2, 1, Some(&original), None).unwrap();
        let mut redo = original;
        apply_tiles("a", 2, 1, &mut redo, &tiles, Direction::After).unwrap();
        assert_eq!(redo, [0; 8]);
        apply_tiles("a", 2, 1, &mut redo, &tiles, Direction::Before).unwrap();
        assert_eq!(redo, original);
        assert!(diff_tiles("a", 2, 1, Some(&original[..4]), None).is_err());
        assert!(apply_tiles("a", 1, 2, &mut redo, &tiles, Direction::After).is_err());
        assert_eq!(redo, original);
    }

    #[test]
    fn undo_redo_peeks_are_nonmutating_branch_discards_redo() {
        let mut h = History::new(1024, 3);
        assert!(h.push(0, 1, 0, vec![]));
        assert!(h.push(1, 2, 0, vec![]));
        assert_eq!(h.peek_undo().unwrap().before, 1);
        assert_eq!(h.peek_undo().unwrap().before, 1);
        assert_eq!(h.undo().unwrap().before, 1);
        assert_eq!(h.peek_redo().unwrap().after, 2);
        assert_eq!(h.redo().unwrap().after, 2);
        assert!(h.redo().is_none());
        assert_eq!(h.commit_undo().unwrap().before, 1);
        assert!(h.push(1, 3, 0, vec![]));
        assert!(!h.can_redo());
        assert_eq!(h.len(), 2);
        assert_eq!(h.peek_undo().unwrap().after, 3);
    }

    #[test]
    fn bounded_eviction_and_oversized_edit_never_leave_stale_redo() {
        let unit = size_of::<HistoryEntry<i32>>();
        let mut h = History::new(unit * 3, 2);
        for n in 0..4 {
            assert!(h.push(n, n + 1, unit, vec![]));
        }
        assert_eq!(h.len(), 1);
        assert_eq!(h.bytes(), 2 * unit);
        assert_eq!(h.undo().unwrap().before, 3);
        assert!(h.can_redo());
        assert!(!h.can_fit(usize::MAX, &vec![]));
        assert!(h.can_fit(unit, &vec![]));
        assert!(h.can_redo());
        assert!(!h.push(3, 5, usize::MAX, vec![]));
        assert!(h.is_empty());
        assert_eq!(h.bytes(), 0);
        assert!(h.undo().is_none());
        assert!(h.redo().is_none());
    }
}
