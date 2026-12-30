//! Surfaces of triangles: which corners lie at one place, and the normals there.
use crate::js::{hypot, or, round};
use crate::math::{V3, cross, sub};
use std::collections::HashMap;
use std::hash::{BuildHasherDefault, Hash, Hasher};

/// A quick one for the whole numbers the engine looks things up by. It isn't secret: a file made for it could slow its own item down, up to the limits of caps.ts and no further.
#[derive(Default)]
pub struct Quick(u64);
impl Hasher for Quick {
    fn write(&mut self, bytes: &[u8]) {
        for b in bytes.chunks(8) {
            let mut n = [0; 8];
            n[..b.len()].copy_from_slice(b);
            self.write_u64(u64::from_le_bytes(n));
        }
    }
    fn write_i32(&mut self, n: i32) {
        self.write_u64(u64::from(n.cast_unsigned()));
    }
    fn write_u64(&mut self, n: u64) {
        let n = (self.0 ^ n).wrapping_mul(0x9e37_79b9_7f4a_7c15);
        self.0 = n ^ n >> 32;
    }
    fn finish(&self) -> u64 {
        self.0.wrapping_mul(0x9e37_79b9_7f4a_7c15)
    }
}
pub type Quickly<K, V> = HashMap<K, V, BuildHasherDefault<Quick>>;
/// A place, or another few numbers, rounded to whole ones.
#[derive(Clone, Copy, PartialEq, Eq)]
pub struct Name<const N: usize>(pub [i32; N]);
impl<const N: usize> Name<N> {
    /// What is no number has a name of its own.
    pub fn of(v: [f64; N], by: f64) -> Self {
        Self(v.map(|v| if v.is_nan() { i32::MIN } else { round(v * by) as i32 }))
    }
}
impl<const N: usize> Hash for Name<N> {
    fn hash<H: Hasher>(&self, to: &mut H) {
        self.0.iter().for_each(|&n| to.write_i32(n));
    }
}

/// For each corner the first one at the same place.
pub fn welds(pos: &[[f32; 3]]) -> Vec<u32> {
    let mut seen = Quickly::with_capacity_and_hasher(pos.len(), BuildHasherDefault::default());
    pos.iter().zip(0..).map(|(p, i)| *seen.entry(Name::of(p.map(f64::from), 5e3)).or_insert(i)).collect()
}
/// Outward normals of the surface itself, the same for all corners at one place (so a seam of the picture is no edge).
pub fn smooth(pos: &[V3], idx: &[[u32; 3]], weld: &[u32]) -> Vec<V3> {
    let mut out = vec![[0.0; 3]; pos.len()];
    for t in idx {
        let [a, b, c] = t.map(|i| pos[i as usize]);
        let n = cross(sub(b, a), sub(c, a));
        for i in t {
            let to = &mut out[weld[*i as usize] as usize];
            *to = [to[0] + n[0], to[1] + n[1], to[2] + n[2]];
        }
    }
    for (i, &w) in weld.iter().enumerate() {
        out[i] = if w as usize == i {
            let l = or(hypot(out[i]), 1.0);
            out[i].map(|v| v / l)
        } else {
            out[w as usize]
        };
    }
    out
}
/// For each side of each triangle (ab, bc, ca) the same side of an earlier one, counted three for each triangle: what was asked along it needn't be asked again.
pub fn twins(idx: &[[u32; 3]], weld: &[u32]) -> Vec<[Option<u32>; 3]> {
    // from the lower corner of a side a chain of all sides seen there: the other corner, and the side before
    let (mut last, mut sides) = (vec![None; weld.len()], Vec::<(u32, Option<usize>)>::with_capacity(idx.len() * 3));
    let mut find = |a: u32, b: u32| {
        let (a, b) = (weld[a as usize], weld[b as usize]);
        let (last, high) = (&mut last[a.min(b) as usize], a.max(b));
        let mut at = *last;
        let same = (0..32).find_map(|_| {
            let side = at?;
            let (to, before) = sides[side];
            at = before;
            (to == high).then_some(side as u32)
        });
        sides.push((high, *last));
        *last = Some(sides.len() - 1);
        same
    };
    idx.iter().map(|&[a, b, c]| [find(a, b), find(b, c), find(c, a)]).collect()
}
