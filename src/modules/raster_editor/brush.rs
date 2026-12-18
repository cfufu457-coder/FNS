//! Pressure-sensitive soft raster brush and nondestructive-input eraser.
//!
//! One stroke computes an alpha union before touching the destination. Overlap
//! within one gesture is not repeatedly built up. With a selection, coverage
//! is multiplied by its independent alpha mask; the mask itself is unchanged.
use super::layers::{BlendMode, MAX_SIDE, blend_pixel, rgba_len, zeroed};

pub const MAX_BRUSH_POINTS: usize = 8192;
const MAX_STAMPS: usize = 65_536;
const MAX_WORK_PIXELS: usize = 96_000_000;
const MAX_RADIUS: f32 = 256.;
const POINT_BOUND: f32 = MAX_SIDE as f32 * 64.;

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct StrokePoint {
    pub x: f32,
    pub y: f32,
    pub pressure: f32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Brush {
    /// Diameter at full pressure, in physical pixels at current canvas size.
    pub diameter: f32,
    /// Hardness and opacity are normalized from zero to one.
    pub hardness: f32,
    pub opacity: f32,
    pub color: [u8; 4],
    pub erase: bool,
}

impl StrokePoint {
    fn valid(self) -> bool {
        (-POINT_BOUND..=POINT_BOUND).contains(&self.x)
            && (-POINT_BOUND..=POINT_BOUND).contains(&self.y)
            && (0. ..=1.).contains(&self.pressure)
    }

    fn interpolate(self, to: Self, t: f32) -> Self {
        Self {
            x: self.x + (to.x - self.x) * t,
            y: self.y + (to.y - self.y) * t,
            pressure: self.pressure + (to.pressure - self.pressure) * t,
        }
    }

    fn distance(self, to: Self) -> f32 {
        let dx = f64::from(to.x) - f64::from(self.x);
        let dy = f64::from(to.y) - f64::from(self.y);
        (dx * dx + dy * dy).sqrt() as f32
    }
}

impl Brush {
    fn valid(self) -> bool {
        (0.5..=2. * MAX_RADIUS).contains(&self.diameter)
            && (0. ..=1.).contains(&self.hardness)
            && (0. ..=1.).contains(&self.opacity)
    }

    fn radius(self, pressure: f32) -> f32 {
        // Keep a useful pencil tip at light pressure, but a lifted pen (zero
        // pressure) still contributes no alpha at all.
        self.diameter * (0.1 + 0.4 * pressure)
    }

    fn spacing(self, pressure: f32) -> f32 {
        let radius = self.radius(pressure);
        (radius * 0.3).min((radius * 2.).sqrt()).max(0.35)
    }
}

#[derive(Clone, Copy)]
struct Bounds {
    x0: usize,
    x1: usize,
    y0: usize,
    y1: usize,
}

impl Bounds {
    fn clipped(x0: f32, x1: f32, y0: f32, y1: f32, width: usize, height: usize) -> Self {
        let lo = |n: f32, hi: usize| n.floor().clamp(0., hi as f32) as usize;
        let hi = |n: f32, hi: usize| n.ceil().clamp(0., hi as f32) as usize;
        Self {
            x0: lo(x0, width),
            x1: hi(x1, width),
            y0: lo(y0, height),
            y1: hi(y1, height),
        }
    }

    fn width(self) -> usize {
        self.x1 - self.x0
    }
    fn height(self) -> usize {
        self.y1 - self.y0
    }
    fn len(self) -> usize {
        self.width() * self.height()
    }
}

struct Coverage {
    values: Vec<u8>,
    bounds: Bounds,
    work: usize,
    stamps: usize,
}

impl Coverage {
    fn dab(&mut self, p: StrokePoint, brush: Brush) -> Result<(), String> {
        if p.pressure == 0. {
            return Ok(());
        }
        let radius = brush.radius(p.pressure);
        let outside = radius + 0.5;
        let inner = (radius * brush.hardness - 0.5).max(0.);
        let feather = outside - inner;
        let outside2 = outside * outside;
        let inside2 = inner * inner;
        let strength = brush.opacity * p.pressure * 255.;
        let clip = self.bounds;
        let w = clip.width();
        let q = Bounds::clipped(
            p.x - outside - clip.x0 as f32,
            p.x + outside - clip.x0 as f32,
            p.y - outside - clip.y0 as f32,
            p.y + outside - clip.y0 as f32,
            w,
            clip.height(),
        );
        self.work = self
            .work
            .checked_add(q.len())
            .filter(|&n| n <= MAX_WORK_PIXELS)
            .ok_or("Слишком длинный мазок. Разделите его на несколько проходов.")?;
        for y in q.y0..q.y1 {
            let dy = (y + clip.y0) as f32 + 0.5 - p.y;
            let row = y * w;
            for x in q.x0..q.x1 {
                let v = &mut self.values[row + x];
                if f32::from(*v) >= strength {
                    continue;
                }
                let dx = (x + clip.x0) as f32 + 0.5 - p.x;
                let d2 = dx * dx + dy * dy;
                if d2 < outside2 {
                    let falloff = if d2 <= inside2 {
                        1.
                    } else {
                        (outside - d2.sqrt()) / feather
                    };
                    *v = (*v).max((strength * falloff).round() as u8);
                }
            }
        }
        Ok(())
    }

    fn segment(&mut self, from: StrokePoint, to: StrokePoint, brush: Brush) -> Result<(), String> {
        // Fixed distance and pressure limits leave no gaps or abrupt intensity
        // jumps even if the native UI sends only the endpoints of a motion.
        let spacing = brush.spacing(from.pressure.min(to.pressure));
        let steps = ((from.distance(to) / spacing).ceil() as usize)
            .max(((to.pressure - from.pressure).abs() * 24.).ceil() as usize)
            .max(1);
        self.stamps = self
            .stamps
            .checked_add(steps)
            .filter(|&n| n <= MAX_STAMPS)
            .ok_or("Слишком много точек для одного мазка.")?;
        for i in 1..=steps {
            self.dab(from.interpolate(to, i as f32 / steps as f32), brush)?;
        }
        Ok(())
    }
}

/// Pixel centers are at (x+0.5, y+0.5). Invalid input/budget failure never
/// mutates pixels. Returns true only if at least one stored pixel changes.
pub fn apply_stroke(
    pixels: &mut [u8],
    width: u32,
    height: u32,
    points: &[StrokePoint],
    brush: &Brush,
    mask: Option<&[u8]>,
) -> Result<bool, String> {
    let length = rgba_len(width, height)?;
    if pixels.len() != length || mask.is_some_and(|m| m.len() != length / 4) {
        return Err("Размер пикселей или выделения не соответствует холсту.".into());
    }
    if points.len() > MAX_BRUSH_POINTS || !brush.valid() || points.iter().any(|&p| !p.valid()) {
        return Err("Недопустимый размер мазка, давление или параметры кисти.".into());
    }
    let Some((&first, remaining)) = points.split_first() else {
        return Ok(false);
    };
    if brush.opacity == 0. || (!brush.erase && brush.color[3] == 0) {
        return Ok(false);
    }
    let w = width as usize;
    let h = height as usize;
    let mut x0 = first.x;
    let mut x1 = x0;
    let mut y0 = first.y;
    let mut y1 = y0;
    let mut pressure = first.pressure;
    for p in remaining {
        x0 = x0.min(p.x);
        x1 = x1.max(p.x);
        y0 = y0.min(p.y);
        y1 = y1.max(p.y);
        pressure = pressure.max(p.pressure);
    }
    if pressure == 0. {
        return Ok(false);
    }
    let padding = brush.radius(pressure) + 0.5;
    let bounds = Bounds::clipped(x0 - padding, x1 + padding, y0 - padding, y1 + padding, w, h);
    if bounds.len() == 0 {
        return Ok(false);
    }
    let mut coverage = Coverage {
        values: zeroed(bounds.len())?,
        bounds,
        work: 0,
        stamps: 1,
    };
    coverage.dab(first, *brush)?;
    let mut last = first;
    // Coalesce nearly identical pointer samples only. Keep the final endpoint
    // and pressure changes rather than emitting many overlapping large dabs.
    for (i, &p) in remaining.iter().enumerate() {
        let final_sample = i + 1 == remaining.len();
        if p != last
            && (final_sample
                || last.distance(p) >= brush.spacing(last.pressure.min(p.pressure)) * 0.66
                || (p.pressure - last.pressure).abs() >= 0.04)
        {
            coverage.segment(last, p, *brush)?;
            last = p;
        }
    }

    let mut changed = false;
    for (y, row) in coverage.values.chunks_exact(bounds.width()).enumerate() {
        for (x, &paint) in row.iter().enumerate() {
            if paint == 0 {
                continue;
            }
            let pixel = (y + bounds.y0) * w + x + bounds.x0;
            let allowed = mask.map_or(255, |m| m[pixel]);
            let strength = ((u16::from(paint) * u16::from(allowed) + 127) / 255) as u8;
            if strength == 0 {
                continue;
            }
            let dst = &mut pixels[pixel * 4..pixel * 4 + 4];
            let before = [dst[0], dst[1], dst[2], dst[3]];
            if brush.erase {
                if dst[3] != 0 {
                    dst[3] = ((u16::from(dst[3]) * u16::from(255 - strength) + 127) / 255) as u8;
                    if dst[3] == 0 {
                        dst.fill(0);
                    }
                }
            } else {
                blend_pixel(dst, &brush.color, strength, BlendMode::Normal);
            }
            changed |= dst != before;
        }
    }
    Ok(changed)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn brush() -> Brush {
        Brush {
            diameter: 10.,
            hardness: 1.,
            opacity: 1.,
            color: [221, 42, 96, 255],
            erase: false,
        }
    }
    fn point(x: f32, y: f32, pressure: f32) -> StrokePoint {
        StrokePoint { x, y, pressure }
    }
    fn pixel(p: &[u8], w: usize, x: usize, y: usize) -> &[u8] {
        &p[(y * w + x) * 4..(y * w + x + 1) * 4]
    }

    #[test]
    fn continuous_stroke_and_pressure_interpolation() {
        let mut p = vec![0; 64 * 32 * 4];
        let stroke = [point(4.5, 15.5, 0.2), point(58.5, 15.5, 1.)];
        assert!(apply_stroke(&mut p, 64, 32, &stroke, &brush(), None).unwrap());
        for x in 4..=58 {
            assert_ne!(pixel(&p, 64, x, 15)[3], 0);
        }
        assert!(pixel(&p, 64, 10, 15)[3] < pixel(&p, 64, 50, 15)[3]);
        assert_eq!(pixel(&p, 64, 10, 18)[3], 0);
        assert!(pixel(&p, 64, 50, 18)[3] > 100);
        assert_eq!(pixel(&p, 64, 24, 25), [0; 4]);
    }

    #[test]
    fn soft_single_gesture_does_not_accumulate_on_overlap() {
        let mut p = vec![0; 32 * 32 * 4];
        let settings = Brush {
            hardness: 0.25,
            opacity: 0.5,
            ..brush()
        };
        let stroke = [
            point(8.5, 8.5, 1.),
            point(25.5, 8.5, 1.),
            point(8.5, 8.5, 1.),
        ];
        apply_stroke(&mut p, 32, 32, &stroke, &settings, None).unwrap();
        assert_eq!(pixel(&p, 32, 15, 8), [221, 42, 96, 128]);
        assert!(pixel(&p, 32, 15, 10)[3] > pixel(&p, 32, 15, 12)[3]);
        apply_stroke(&mut p, 32, 32, &stroke, &settings, None).unwrap();
        assert_eq!(pixel(&p, 32, 15, 8), [221, 42, 96, 192]);
    }

    #[test]
    fn brush_and_eraser_obey_mask_without_mutating_it() {
        let mut p = [10, 20, 30, 255].repeat(16);
        let mut mask = vec![0; 16];
        mask[5] = 128;
        mask[6] = 255;
        let saved = mask.clone();
        let dot = [point(1.5, 1.5, 1.)];
        apply_stroke(
            &mut p,
            4,
            4,
            &dot,
            &Brush {
                erase: true,
                ..brush()
            },
            Some(&mask),
        )
        .unwrap();
        assert_eq!(pixel(&p, 4, 1, 1), [10, 20, 30, 127]);
        assert_eq!(pixel(&p, 4, 2, 1), [0; 4]);
        assert_eq!(pixel(&p, 4, 3, 1), [10, 20, 30, 255]);
        apply_stroke(&mut p, 4, 4, &dot, &brush(), Some(&mask)).unwrap();
        assert_eq!(pixel(&p, 4, 2, 1), [221, 42, 96, 255]);
        assert_eq!(pixel(&p, 4, 3, 1), [10, 20, 30, 255]);
        assert_eq!(mask, saved);
    }

    #[test]
    fn invalid_and_empty_strokes_leave_original_unchanged() {
        let mut p = vec![142; 12 * 12 * 4];
        let before = p.clone();
        let invalid = [point(1., 2., f32::NAN)];
        assert!(apply_stroke(&mut p, 12, 12, &invalid, &brush(), None).is_err());
        assert!(
            apply_stroke(
                &mut p,
                12,
                12,
                &[point(1., 1., 1.)],
                &brush(),
                Some(&[1, 2])
            )
            .is_err()
        );
        assert!(
            apply_stroke(
                &mut p,
                12,
                12,
                &[point(1., 1., 1.)],
                &Brush {
                    diameter: 600.,
                    ..brush()
                },
                None
            )
            .is_err()
        );
        assert!(!apply_stroke(&mut p, 12, 12, &[point(80., 80., 1.)], &brush(), None).unwrap());
        assert!(!apply_stroke(&mut p, 12, 12, &[point(1., 1., 0.)], &brush(), None).unwrap());
        assert_eq!(p, before);
    }

    #[test]
    fn rejects_contrived_work_exhaustion_atomically() {
        let mut p = vec![112; 32 * 32 * 4];
        let before = p.clone();
        let stroke = [point(2., 2., 1.), point(POINT_BOUND, POINT_BOUND, 1.)];
        assert!(apply_stroke(&mut p, 32, 32, &stroke, &brush(), None).is_err());
        assert_eq!(p, before);
    }
}
