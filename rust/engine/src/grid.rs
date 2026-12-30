//! Boxes sorted into the cells of a grid, so that a place only meets the few boxes near it.
use crate::math::V3;

/// The lowest and the highest corner.
pub type Bounds = [V3; 2];
pub struct Grid {
    lo: V3,
    side: f64,
    n: [usize; 3],
    /// where each cell's boxes begin in `items`
    starts: Vec<u32>,
    items: Vec<u32>,
}
/// More cells or more entries than this are not worth their memory, whatever a stranger's file holds: the cells get larger.
const CELLS: usize = 1 << 18;
const ENTRIES: usize = 1 << 22;

impl Grid {
    /// `side`: how large a cell should be. A box with an endless corner is in no cell.
    pub fn new(boxes: &[Bounds], side: f64) -> Grid {
        let real = |b: &&Bounds| b.iter().flatten().all(|v| v.is_finite());
        let (mut lo, mut hi) = ([f64::INFINITY; 3], [f64::NEG_INFINITY; 3]);
        for b in boxes.iter().filter(real) {
            for k in 0..3 {
                lo[k] = lo[k].min(b[0][k]);
                hi[k] = hi[k].max(b[1][k]);
            }
        }
        let wide = (0..3).map(|k| hi[k] - lo[k]).fold(0.0, f64::max);
        let mut g = Grid { lo, side: side.max(wide / 1024.0), n: [1; 3], starts: vec![0; 2], items: vec![] };
        if !(lo[0] <= hi[0] && wide.is_finite()) {
            return g;
        }
        loop {
            g.n = [0, 1, 2].map(|k| ((hi[k] - lo[k]) / g.side) as usize + 1);
            let one = g.n == [1; 3];
            let cells = g.n[0].checked_mul(g.n[1]).and_then(|c| c.checked_mul(g.n[2]));
            let fits = || {
                boxes
                    .iter()
                    .filter(real)
                    .try_fold(0usize, |sum, b| {
                        let [x, y, z] = g.span(b);
                        let count = (x.1 - x.0 + 1).checked_mul(y.1 - y.0 + 1)?.checked_mul(z.1 - z.0 + 1)?;
                        sum.checked_add(count).filter(|&n| n <= ENTRIES)
                    })
                    .is_some()
            };
            if one || cells.is_some_and(|c| c <= CELLS) && fits() {
                break;
            }
            g.side *= 2.0;
        }
        // first how many each cell has, then where its boxes begin, then the boxes themselves, in rising order
        g.starts = vec![0; g.n.iter().product::<usize>() + 1];
        for b in boxes.iter().filter(real) {
            g.each(b, |g, c| g.starts[c + 1] += 1);
        }
        for c in 1..g.starts.len() {
            g.starts[c] += g.starts[c - 1];
        }
        g.items = vec![0; g.starts[g.starts.len() - 1] as usize];
        let mut next = g.starts.clone();
        for (i, b) in boxes.iter().enumerate().filter(|(_, b)| real(b)) {
            g.each(b, |g, c| {
                g.items[next[c] as usize] = i as u32;
                next[c] += 1;
            });
        }
        g
    }
    fn cell(&self, k: usize, v: f64) -> usize {
        (((v - self.lo[k]) / self.side) as usize).min(self.n[k] - 1)
    }
    fn span(&self, b: &Bounds) -> [(usize, usize); 3] {
        [0, 1, 2].map(|k| (self.cell(k, b[0][k]), self.cell(k, b[1][k])))
    }
    fn each(&mut self, b: &Bounds, mut f: impl FnMut(&mut Grid, usize)) {
        let [x, y, z] = self.span(b);
        for i in x.0..=x.1 {
            for j in y.0..=y.1 {
                for k in z.0..=z.1 {
                    f(self, (i * self.n[1] + j) * self.n[2] + k);
                }
            }
        }
    }
    /// The boxes that may hold a place.
    pub fn at(&self, p: V3) -> &[u32] {
        let c = (self.cell(0, p[0]) * self.n[1] + self.cell(1, p[1])) * self.n[2] + self.cell(2, p[2]);
        &self.items[self.starts[c] as usize..self.starts[c + 1] as usize]
    }
}
