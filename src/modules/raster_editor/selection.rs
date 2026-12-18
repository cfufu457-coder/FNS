//! Bounded one-byte alpha masks in raster-document coordinates.
//! No mask (adapter Option::None) means unrestricted, unlike an empty mask.
use super::layers::rgba_len;

const MAX_VERTICES: usize = 1024;
const MAX_COORD: f32 = 1_000_000.0;

#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Selection {
    width: u32,
    height: u32,
    alpha: Vec<u8>,
}

impl Selection {
    pub fn empty(width: u32, height: u32) -> Result<Self, String> {
        Self::uniform(width, height, 0)
    }

    pub fn all(width: u32, height: u32) -> Result<Self, String> {
        Self::uniform(width, height, 255)
    }

    fn uniform(width: u32, height: u32, alpha: u8) -> Result<Self, String> {
        Ok(Self {
            width,
            height,
            alpha: vec![alpha; rgba_len(width, height)? / 4],
        })
    }

    pub fn from_bytes(width: u32, height: u32, alpha: Vec<u8>) -> Result<Self, String> {
        if alpha.len() != rgba_len(width, height)? / 4 {
            return Err("Selection mask dimensions do not match".into());
        }
        Ok(Self {
            width,
            height,
            alpha,
        })
    }

    /// Integer endpoints are both included. Reverse drags and edges outside the
    /// canvas are supported; a fully off-canvas rectangle selects nothing.
    pub fn rect(
        width: u32,
        height: u32,
        x0: i32,
        y0: i32,
        x1: i32,
        y1: i32,
    ) -> Result<Self, String> {
        let mut out = Self::empty(width, height)?;
        let x_min = x0.min(x1).max(0);
        let x_max = x0.max(x1).min(width as i32 - 1);
        let y_min = y0.min(y1).max(0);
        let y_max = y0.max(y1).min(height as i32 - 1);
        if x_min <= x_max && y_min <= y_max {
            for y in y_min..=y_max {
                let row = y as usize * width as usize;
                out.alpha[row + x_min as usize..=row + x_max as usize].fill(255);
            }
        }
        Ok(out)
    }

    /// An implicit closed polygon, filled by even-odd rule at pixel centers.
    /// Scanline spans avoid a point-in-polygon operation per image pixel.
    pub fn lasso(width: u32, height: u32, points: &[(f32, f32)]) -> Result<Self, String> {
        if !(3..=MAX_VERTICES).contains(&points.len())
            || points.iter().any(|&(x, y)| {
                !x.is_finite() || !y.is_finite() || x.abs() > MAX_COORD || y.abs() > MAX_COORD
            })
        {
            return Err("Invalid lasso vertices".into());
        }
        let mut out = Self::empty(width, height)?;
        let points: Vec<_> = points
            .iter()
            .map(|&(x, y)| (f64::from(x), f64::from(y)))
            .collect();
        let lower = points.iter().map(|&(_, y)| y).fold(f64::INFINITY, f64::min);
        let upper = points
            .iter()
            .map(|&(_, y)| y)
            .fold(f64::NEG_INFINITY, f64::max);
        let scan = |y: f64| (y - 0.5).ceil().clamp(0.0, f64::from(height)) as usize;
        let col = |x: f64| (x - 0.5).ceil().clamp(0.0, f64::from(width)) as usize;
        let mut crossings = Vec::with_capacity(points.len());
        for y in scan(lower)..scan(upper) {
            crossings.clear();
            let yc = y as f64 + 0.5;
            for edge in points
                .iter()
                .copied()
                .zip(points.iter().copied().cycle().skip(1))
            {
                let ((x0, y0), (x1, y1)) = edge;
                if (y0 <= yc && yc < y1) || (y1 <= yc && yc < y0) {
                    crossings.push(x0 + (x1 - x0) * (yc - y0) / (y1 - y0));
                }
            }
            crossings.sort_unstable_by(f64::total_cmp);
            let start = y * width as usize;
            for pair in crossings.chunks_exact(2) {
                out.alpha[start + col(pair[0])..start + col(pair[1])].fill(255);
            }
        }
        Ok(out)
    }

    pub fn width(&self) -> u32 {
        self.width
    }
    pub fn height(&self) -> u32 {
        self.height
    }
    pub fn as_bytes(&self) -> &[u8] {
        &self.alpha
    }
    pub fn is_empty(&self) -> bool {
        !self.alpha.iter().any(|&a| a != 0)
    }

    pub fn alpha(&self, x: u32, y: u32) -> u8 {
        if x >= self.width || y >= self.height {
            return 0;
        }
        self.alpha[y as usize * self.width as usize + x as usize]
    }

    pub fn invert(&mut self) {
        for a in &mut self.alpha {
            *a = 255 - *a;
        }
    }

    pub fn clear(&mut self) {
        self.alpha.fill(0);
    }

    /// Translate the marquee without touching any layer pixels.
    pub fn moved(&self, dx: i32, dy: i32) -> Self {
        if dx == 0 && dy == 0 {
            return self.clone();
        }
        let mut out = Self {
            width: self.width,
            height: self.height,
            alpha: vec![0; self.alpha.len()],
        };
        let w = i64::from(self.width);
        let h = i64::from(self.height);
        let dx = i64::from(dx);
        let dy = i64::from(dy);
        let x_min = (-dx).max(0);
        let x_max = (w - dx).min(w);
        let y_min = (-dy).max(0);
        let y_max = (h - dy).min(h);
        if x_min >= x_max || y_min >= y_max {
            return out;
        }
        for y in y_min..y_max {
            let from = (y * w + x_min) as usize;
            let to = ((y + dy) * w + x_min + dx) as usize;
            let n = (x_max - x_min) as usize;
            out.alpha[to..to + n].copy_from_slice(&self.alpha[from..from + n]);
        }
        out
    }

    fn check_pixels(&self, rgba: &[u8]) -> Result<(), String> {
        if rgba.len() != 4 * self.alpha.len() {
            return Err("Selection and RGBA dimensions do not match".into());
        }
        Ok(())
    }

    pub fn fill(&self, rgba: &mut [u8], color: [u8; 4]) -> Result<bool, String> {
        self.check_pixels(rgba)?;
        let mut changed = false;
        for (dst, &mask) in rgba.chunks_exact_mut(4).zip(&self.alpha) {
            let a = mul(color[3], mask);
            if a != 0 {
                changed |= over(dst, color[0], color[1], color[2], a);
            }
        }
        Ok(changed)
    }

    pub fn cut(&self, rgba: &mut [u8]) -> Result<bool, String> {
        self.check_pixels(rgba)?;
        let mut changed = false;
        for (dst, &mask) in rgba.chunks_exact_mut(4).zip(&self.alpha) {
            let remaining = mul(dst[3], 255 - mask);
            if remaining == dst[3] {
                continue;
            }
            if remaining == 0 {
                dst.fill(0);
            } else {
                dst[3] = remaining;
            }
            changed = true;
        }
        Ok(changed)
    }

    /// Cut selected pixels and composite once at the destination. Read from a
    /// snapshot so overlapping moves cannot sample already moved pixels.
    /// Identity is a true no-op, including for a soft alpha mask.
    pub fn move_pixels(&self, rgba: &mut [u8], dx: i32, dy: i32) -> Result<bool, String> {
        self.check_pixels(rgba)?;
        if dx == 0 && dy == 0
            || !rgba
                .chunks_exact(4)
                .zip(&self.alpha)
                .any(|(p, &a)| mul(p[3], a) > 0)
        {
            return Ok(false);
        }
        let original = rgba.to_vec();
        self.cut(rgba)?;
        let w = i64::from(self.width);
        let h = i64::from(self.height);
        for (i, (&mask, src)) in self.alpha.iter().zip(original.chunks_exact(4)).enumerate() {
            let a = mul(src[3], mask);
            if a == 0 {
                continue;
            }
            let x = i as i64 % w + i64::from(dx);
            let y = i as i64 / w + i64::from(dy);
            if x >= 0 && y >= 0 && x < w && y < h {
                let offset = ((y * w + x) * 4) as usize;
                over(&mut rgba[offset..offset + 4], src[0], src[1], src[2], a);
            }
        }
        Ok(original != rgba)
    }
}

fn mul(a: u8, b: u8) -> u8 {
    ((u16::from(a) * u16::from(b) + 127) / 255) as u8
}

fn over(dst: &mut [u8], r: u8, g: u8, b: u8, a: u8) -> bool {
    if a == 0 {
        return false;
    }
    let a = u32::from(a);
    let dst_factor = u32::from(dst[3]) * (255 - a);
    let alpha = a * 255 + dst_factor;
    let rgb = [r, g, b];
    let mut next = [0; 4];
    for i in 0..3 {
        next[i] = ((u32::from(rgb[i]) * a * 255 + u32::from(dst[i]) * dst_factor + alpha / 2)
            / alpha) as u8;
    }
    next[3] = ((alpha + 127) / 255) as u8;
    if dst == next {
        return false;
    }
    dst.copy_from_slice(&next);
    true
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn reversed_rectangle_is_inclusive_and_outside_is_empty() {
        let mut m = Selection::rect(4, 3, 2, 1, -3, 2).unwrap();
        assert_eq!(
            m.as_bytes(),
            &[0, 0, 0, 0, 255, 255, 255, 0, 255, 255, 255, 0]
        );
        assert_eq!(m.alpha(3, 2), 0);
        assert!(Selection::rect(4, 3, -6, -6, -2, -2).unwrap().is_empty());
        m.invert();
        assert_eq!(m.alpha(0, 0), 255);
        assert_eq!(m.alpha(1, 1), 0);
        m.clear();
        assert!(m.is_empty());
    }
    #[test]
    fn lasso_handles_edges_concavity_and_reverse_winding() {
        let mut p = vec![
            (-1.0, 0.0),
            (3.0, 0.0),
            (3.0, 1.0),
            (1.0, 1.0),
            (1.0, 3.0),
            (-1.0, 3.0),
        ];
        let m = Selection::lasso(4, 3, &p).unwrap();
        assert_eq!(
            m.as_bytes(),
            &[255, 255, 255, 0, 255, 0, 0, 0, 255, 0, 0, 0]
        );
        p.reverse();
        assert_eq!(m, Selection::lasso(4, 3, &p).unwrap());
        assert!(Selection::lasso(4, 3, &[(f32::NAN, 0.0); 3]).is_err());
        assert!(Selection::all(u32::MAX, 1).is_err());
    }
    #[test]
    fn overlap_moves_once_with_soft_selection_and_boundary_clipping() {
        let m = Selection::from_bytes(4, 1, vec![255, 128, 255, 0]).unwrap();
        let mut pix = vec![
            255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255,
        ];
        let before = pix.clone();
        assert!(!m.move_pixels(&mut pix, 0, 0).unwrap());
        assert_eq!(pix, before);
        assert!(m.move_pixels(&mut pix, 1, 0).unwrap());
        assert_eq!(
            pix,
            [0, 0, 0, 0, 255, 0, 0, 255, 0, 255, 0, 128, 0, 0, 255, 255]
        );
        assert_eq!(m.moved(1, 0).as_bytes(), &[0, 255, 128, 255]);
        assert!(m.moved(i32::MIN, 0).is_empty());
    }
    #[test]
    fn fill_and_cut_only_apply_within_alpha() {
        let m = Selection::from_bytes(3, 1, vec![0, 128, 255]).unwrap();
        let mut src = vec![1, 2, 3, 7, 9, 10, 11, 255, 4, 5, 6, 255];
        assert!(m.cut(&mut src).unwrap());
        assert_eq!(src, [1, 2, 3, 7, 9, 10, 11, 127, 0, 0, 0, 0]);
        assert!(m.fill(&mut src, [200, 30, 1, 255]).unwrap());
        assert_eq!(&src[0..4], &[1, 2, 3, 7]);
        assert_eq!(&src[8..12], &[200, 30, 1, 255]);
        assert!(m.fill(&mut src[..4], [255, 0, 0, 255]).is_err());
    }
}
