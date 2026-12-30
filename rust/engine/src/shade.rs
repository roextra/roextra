//! "Does cloth hide this place?" by short rays, and how far up from a place the next cloth is.
//!
//! Short numbers (f32), four at a time, tell what is surely hit and what is surely not. What they can't tell, and every distance that is given back, is reckoned with long ones (f64), the way the
//! old TypeScript did it. So nothing here depends on the rounding of short numbers.
use crate::js::or;
use crate::math::{V3, cross, sub};
use std::arch::wasm32::*;
use std::array::from_fn;

const CELL: f64 = 0.14;
/// So far away cloth still hides a place.
const REACH: f64 = 0.8;
/// Cells each way, 6.7 studs from the middle: what lies farther out shares the outermost ones.
const WIDE: usize = 96;
/// How many ways one looks from a place.
pub const ROUND: usize = 17;
/// One can look through it. In place of the body parts' bits: this is the body itself.
pub const CLEAR: u32 = 1 << 15;
pub const BODY: u32 = 1 << 16;
/// No triangle, no link.
const NONE: u32 = u32::MAX;
/// More links than this no clothes have (six layers: 75,000). It is 32 MB.
const LINKS: usize = 1 << 22;
/// So often a way goes on from a triangle to the one beside it before the cells are asked.
const STEPS: usize = 6;

#[derive(Clone, Copy, Default)]
struct Triangle {
    a: V3,
    ab: V3,
    ac: V3,
    /// ab x ac: it points to where the triangle looks.
    nor: V3,
    /// One for every body part that moves it. 0: it hides nothing.
    bits: u32,
}
impl Triangle {
    /// How far a way goes until the triangle, from the back of the cloth only; endless: past it, or farther than `least`. First the plane, which most miss, then the sides (Möller and Trumbore).
    fn hit(&self, p: V3, way: V3, least: f64) -> f64 {
        let det = way[0] * self.nor[0] + way[1] * self.nor[1] + way[2] * self.nor[2];
        if det < 1e-10 || det.is_nan() {
            return f64::INFINITY;
        }
        let s = sub(p, self.a);
        let t = -(s[0] * self.nor[0] + s[1] * self.nor[1] + s[2] * self.nor[2]) / det;
        if t <= 0.0 || t >= least {
            return f64::INFINITY;
        }
        let q = cross(s, way);
        let u = -(self.ac[0] * q[0] + self.ac[1] * q[1] + self.ac[2] * q[2]) / det;
        let v = (self.ab[0] * q[0] + self.ab[1] * q[1] + self.ab[2] * q[2]) / det;
        if u < 0.0 || v < 0.0 || u + v > 1.0 { f64::INFINITY } else { t }
    }
}

type Four = [v128; 3];
fn dot(a: &Four, b: &Four) -> v128 {
    f32x4_add(f32x4_add(f32x4_mul(a[0], b[0]), f32x4_mul(a[1], b[1])), f32x4_mul(a[2], b[2]))
}
fn turn(a: &Four, b: &Four) -> Four {
    let part = |i: usize, j: usize| f32x4_sub(f32x4_mul(a[i], b[j]), f32x4_mul(a[j], b[i]));
    [part(1, 2), part(2, 0), part(0, 1)]
}
fn flip([a, b, c, d]: [v128; 4]) -> [v128; 4] {
    let (e, f) = (i32x4_shuffle::<0, 4, 1, 5>(a, b), i32x4_shuffle::<2, 6, 3, 7>(a, b));
    let (g, h) = (i32x4_shuffle::<0, 4, 1, 5>(c, d), i32x4_shuffle::<2, 6, 3, 7>(c, d));
    [i64x2_shuffle::<0, 2>(e, g), i64x2_shuffle::<1, 3>(e, g), i64x2_shuffle::<0, 2>(f, h), i64x2_shuffle::<1, 3>(f, h)]
}
/// Four triangles side by side in short numbers: each part's x, y, z and then, for the first corner, the bits, for the rest the three together without their signs: no product with a way is larger.
struct Block {
    a: [v128; 4],
    ab: [v128; 4],
    ac: [v128; 4],
    nor: [v128; 4],
}
/// One of them: the same, but each part in one.
type Flat = [v128; 4];
fn flat(t: &Triangle) -> Flat {
    let one = |v: V3| f32x4(v[0] as f32, v[1] as f32, v[2] as f32, (v[0].abs() + v[1].abs() + v[2].abs()) as f32);
    [f32x4(t.a[0] as f32, t.a[1] as f32, t.a[2] as f32, f32::from_bits(t.bits)), one(t.ab), one(t.ac), one(t.nor)]
}
impl Block {
    #[inline(always)]
    fn of([a, b, c, d]: [&Flat; 4]) -> Self {
        let part = |k: usize| flip([a[k], b[k], c[k], d[k]]);
        Self { a: part(0), ab: part(1), ac: part(2), nor: part(3) }
    }
    /// How four ways, or one four times, lie to the triangles. `far`: the largest part of the place. Without a branch: nobody can guess what it will be, and a wrong guess costs more than all of this.
    #[inline(always)]
    fn ask(&self, from: &From, way: &Four, reach: f32) -> Told {
        let [ab, ac, nor] = [&self.ab, &self.ac, &self.nor].map(|v| [v[0], v[1], v[2]]);
        let (reach, zero) = (f32x4_splat(reach), f32x4_splat(0.0));
        let s: Four = from_fn(|k| f32x4_sub(from.at[k], self.a[k]));
        let (q, det) = (turn(&s, way), dot(way, &nor));
        // the test of `hit` without the division
        let (high, u, v) = (f32x4_neg(dot(&s, &nor)), f32x4_neg(dot(&ac, &q)), dot(&ab, &q));
        let (w, t) = (f32x4_sub(f32x4_sub(det, u), v), f32x4_sub(f32x4_mul(det, reach), high));
        // more than all the rounding can add up to: that of the place itself, and that of every step from there
        let long = f32x4_add(f32x4_add(f32x4_abs(s[0]), f32x4_abs(s[1])), f32x4_abs(s[2]));
        let off = f32x4_add(from.off, f32x4_mul(long, f32x4_splat(2e-6)));
        let off_det = f32x4_add(f32x4_mul(self.nor[3], f32x4_splat(2e-6)), f32x4_splat(2e-10));
        let (off_u, off_v, off_high) = (f32x4_mul(self.ac[3], off), f32x4_mul(self.ab[3], off), f32x4_mul(self.nor[3], off));
        let (off_w, off_t) = (f32x4_add(f32x4_add(off_u, off_v), off_det), f32x4_add(f32x4_mul(off_det, reach), off_high));
        let all = [(u, off_u), (v, off_v), (w, off_w), (t, off_t), (det, off_det), (high, off_high)];
        let least = |f: fn(v128, v128) -> v128| {
            let [a, b, c, d, e, g] = all.map(|(v, off)| f(v, off));
            f32x4_pmin(f32x4_pmin(f32x4_pmin(a, b), f32x4_pmin(c, d)), f32x4_pmin(e, g))
        };
        let (none, own) = (i32x4_splat(0), |bits: v128| i32x4_eq(v128_and(self.a[3], bits), i32x4_splat(0)));
        let open = v128_andnot(v128_andnot(i32x4_splat(-1), own(from.bits)), i32x4_ne(v128_and(self.a[3], from.not), none));
        let (may, sure) = (f32x4_ge(least(|v, off| f32x4_add(v, off)), zero), f32x4_gt(least(|v, off| f32x4_sub(v, off)), zero));
        Told { may: v128_and(open, may), sure: v128_and(open, sure), open: v128_and(open, f32x4_gt(det, zero)), u, v, w }
    }
}
/// Which triangles may be hit, which are for sure, and for the others how far to each side the way passes (below 0: outside), if they are turned towards it at all (`open`).
struct Told {
    may: v128,
    sure: v128,
    open: v128,
    u: v128,
    v: v128,
    w: v128,
}
impl Told {
    /// The side to go on over (0 ab, 1 bc, 2 ca), 3 when there is none.
    #[inline(always)]
    fn side(&self) -> v128 {
        let (u, v, w) = (self.u, self.v, self.w);
        let side = v128_bitselect(i32x4_splat(2), v128_bitselect(i32x4_splat(0), i32x4_splat(1), f32x4_le(v, w)), v128_and(f32x4_le(u, v), f32x4_le(u, w)));
        let out = f32x4_lt(f32x4_pmin(f32x4_pmin(u, v), w), f32x4_splat(0.0));
        v128_bitselect(side, i32x4_splat(3), v128_and(out, self.open))
    }
}
/// The place the ways begin at, and which cloth counts: moved by one of `bits` and none of `not`.
struct From {
    at: Four,
    off: v128,
    bits: v128,
    not: v128,
}
impl From {
    fn new(p: V3, bits: u32, not: u32) -> Self {
        let far = p.iter().fold(0.0, |all: f64, v| all.max(v.abs())) as f32;
        Self { at: p.map(|v| f32x4_splat(v as f32)), off: f32x4_splat(far * 5e-7), bits: u32x4_splat(bits), not: u32x4_splat(not) }
    }
}

/// Cloth put down piece by piece, and questions about it.
pub struct Shade {
    /// Each four after each other are one of the `blocks`.
    all: Vec<Triangle>,
    flat: Vec<Flat>,
    blocks: Vec<Block>,
    /// What lies beyond each side of a triangle: NONE where nothing does, and always for the fourth.
    beside: Vec<[u32; 4]>,
    /// Each cell is a chain: its newest link, and for each link the four and the link before it.
    cells: Vec<u32>,
    links: Vec<[u32; 2]>,
    /// All ways one looks from a place, as if its normal were z.
    ways: [V3; ROUND],
    /// What each way hit from the last place: from the next one it is mostly the same triangle or one beside it. And the way that was open there.
    last: Last,
}
/// The triangle each way hit, and the way that was open, from one place.
pub type Last = ([u32; ROUND], usize);
type Cell = [i32; 3];
fn cell(p: V3) -> Cell {
    p.map(|v| (v / CELL).floor().clamp(-1e6, 1e6) as i32 + WIDE as i32 / 2)
}
fn index(c: Cell) -> usize {
    let [x, y, z] = c.map(|c| c.clamp(0, WIDE as i32 - 1) as usize);
    (x * WIDE + y) * WIDE + z
}
impl Shade {
    pub fn new() -> Self {
        Self {
            all: vec![],
            flat: vec![],
            blocks: vec![],
            beside: vec![],
            cells: vec![NONE; WIDE * WIDE * WIDE],
            links: vec![],
            ways: [[0.0; 3]; ROUND],
            last: ([NONE; ROUND], 0),
        }
    }
    pub fn clear(&mut self, ways: [V3; ROUND]) {
        self.ways = ways;
        self.all.clear();
        self.flat.clear();
        self.blocks.clear();
        self.beside.clear();
        self.links.clear();
        self.cells.fill(NONE);
        self.last = ([NONE; ROUND], 0);
    }
    /// Puts triangles down: their corners, bits and, for each side, the side of an earlier one that lies along it (`twins`). Those that follow each other mostly lie together, so each four
    /// becomes a block, whatever its shape: a triangle keeps its number while a slider moves.
    pub fn add(&mut self, all: impl Iterator<Item = ([V3; 3], u32)>, twins: &[[Option<u32>; 3]]) {
        let first = self.all.len();
        for ([a, b, c], bits) in all {
            let (ab, ac, n) = (sub(b, a), sub(c, a), self.all.len() as u32 / 4);
            let (lo, hi) = (cell(from_fn(|k| a[k] + ab[k].min(ac[k]).min(0.0))), cell(from_fn(|k| a[k] + ab[k].max(ac[k]).max(0.0))));
            let vast = (0..3).fold(1.0, |all, k| all * (f64::from(hi[k]) - f64::from(lo[k]) + 1.0)) > 4096.0 || self.links.len() > LINKS; // absurdly large, or absurdly much: hides nothing
            self.all.push(Triangle { a, ab, ac, nor: cross(ab, ac), bits: if vast { 0 } else { bits } });
            if vast {
                continue;
            }
            let ends = |k: usize| lo[k].clamp(0, WIDE as i32 - 1)..=hi[k].clamp(0, WIDE as i32 - 1);
            for [x, y, z] in ends(0).flat_map(|x| ends(1).flat_map(move |y| ends(2).map(move |z| [x, y, z]))) {
                let cell = &mut self.cells[index([x, y, z])];
                if self.links.get(*cell as usize).is_none_or(|l| l[0] != n) {
                    self.links.push([n, *cell]);
                    *cell = self.links.len() as u32 - 1;
                }
            }
        }
        self.all.resize(self.all.len().next_multiple_of(4), Triangle::default());
        self.flat.extend(self.all[first..].iter().map(flat));
        self.blocks.extend(self.flat[first..].as_chunks::<4>().0.iter().map(|four| Block::of(four.each_ref())));
        self.beside.resize(self.all.len(), [NONE; 4]);
        for (t, twins) in twins.iter().enumerate() {
            for (s, twin) in twins.iter().enumerate().filter_map(|(s, twin)| Some((s, (*twin)? as usize))) {
                self.beside[first + t][s] = (first + twin / 3) as u32;
                self.beside[first + twin / 3][twin % 3] = (first + t) as u32;
            }
        }
    }

    /// The nearest cloth on a way that is moved by one of `bits` and has none of `not`: how far, and which triangle. `any`: the first one found will do. Endless: farther than `reach`.
    #[inline(never)]
    fn find(&self, p: V3, way: V3, bits: u32, not: u32, reach: f64, any: bool) -> (f64, u32) {
        let (from, fan) = (From::new(p, bits, not), way.map(|v| f32x4_splat(v as f32)));
        let (mut best, mut at) = ((f64::INFINITY, NONE), cell(p));
        let (step, by) = (way.map(|w| if w < 0.0 { -1 } else { 1 }), way.map(|w| (CELL / w).abs()));
        // how far it is to the end of the cell in each direction
        let mut to: V3 = from_fn(|k| if way[k] == 0.0 { f64::INFINITY } else { (f64::from(at[k] - WIDE as i32 / 2 + i32::from(way[k] > 0.0)) * CELL - p[k]) / way[k] });
        // no way crosses more cells than this, and none goes on for ever
        for _ in 0..WIDE {
            let mut link = self.cells[index(at)];
            while link != NONE {
                let [n, before] = self.links[link as usize];
                link = before;
                let mut may = i32x4_bitmask(self.blocks[n as usize].ask(&from, &fan, reach as f32).may);
                while may != 0 {
                    let i = n * 4 + may.trailing_zeros();
                    may &= may - 1;
                    let far = self.all[i as usize].hit(p, way, best.0.min(reach));
                    if far < best.0 {
                        best = (far, i);
                        if any {
                            return best;
                        }
                    }
                }
            }
            let k = if to[0] <= to[1] && to[0] <= to[2] {
                0
            } else if to[1] <= to[2] {
                1
            } else {
                2
            };
            if to[k] > best.0.min(reach) {
                break;
            }
            at[k] += step[k];
            to[k] += by[k];
        }
        best
    }
    /// How far it is on a way to the nearest cloth that is moved by one of `bits` and has none of `not`. Endless: farther than `reach`.
    pub fn ray(&self, p: V3, way: V3, bits: u32, not: u32, reach: f64) -> f64 {
        self.find(p, way, bits, not, reach, false).0
    }

    /// Is there any on it?
    pub fn any(&self, p: V3, way: V3, bits: u32, not: u32, reach: f64) -> bool {
        self.find(p, way, bits, not, reach, true).1 != NONE
    }

    /// Does cloth one can't look through hide a place from every side? `known`: what was found there the last time. While a slider moves that mostly still holds.
    #[inline(never)]
    pub fn over(&mut self, p: V3, nor: V3, bits: u32, known: &mut Option<Last>) -> bool {
        self.last = known.unwrap_or(self.last);
        let hidden = self.hidden(p, nor, bits);
        *known = Some(self.last);
        hidden
    }
    #[inline(always)]
    fn hidden(&mut self, p: V3, nor: V3, bits: u32) -> bool {
        let low = nor[0].abs() < 0.8;
        let s = if low { [0.0, nor[2], -nor[1]] } else { [-nor[2], 0.0, nor[0]] };
        let long = or((s[0] * s[0] + s[1] * s[1] + s[2] * s[2]).sqrt(), 1.0);
        let u = s.map(|v| v / long);
        let v = cross(nor, u);
        let ways: [V3; ROUND] = self.ways.map(|w| from_fn(|k| w[0] * u[k] + w[1] * v[k] + w[2] * nor[k]));
        let mut left = self.walk(p, &ways, bits);
        // where the last place was open this one mostly is too
        for w in std::iter::once(self.last.1).chain(0..ROUND) {
            if left >> w & 1 > 0 {
                let n = self.find(p, ways[w], bits, CLEAR, REACH, true).1;
                if n == NONE {
                    self.last.1 = w;
                    return false;
                }
                left &= !(1 << w);
                self.last.0[w] = n;
            }
        }
        true
    }
    /// Goes for every way from the triangle it hit last to the one beside it, always over the side where it passes, until it hits. Gives the ways that found nothing.
    fn walk(&mut self, p: V3, ways: &[V3; ROUND], bits: u32) -> u32 {
        let (from, thin) = (From::new(p, bits, CLEAR), ways.map(|w| f32x4(w[0] as f32, w[1] as f32, w[2] as f32, 0.0)));
        // the ways that go on, and the triangle each is at
        let (mut on, mut many, mut left) = ([(0, 0); ROUND], 0, (1u32 << ROUND) - 1);
        for (w, &n) in self.last.0.iter().enumerate() {
            on[many] = (w, n);
            // there may be fewer now than there were
            many += usize::from((n as usize) < self.all.len());
        }
        for _ in 0..STEPS {
            let mut next = 0;
            for i in (0..many).step_by(4) {
                let four: [(usize, u32); 4] = from_fn(|k| on[(i + k).min(many - 1)]);
                let [x, y, z, _] = flip(four.map(|(w, _)| thin[w]));
                let told = Block::of(four.map(|(_, n)| &self.flat[n as usize])).ask(&from, &[x, y, z], REACH as f32);
                let (sure, may, side) = (i32x4_bitmask(told.sure), i32x4_bitmask(told.may), told.side());
                let side = [u32x4_extract_lane::<0>(side), u32x4_extract_lane::<1>(side), u32x4_extract_lane::<2>(side), u32x4_extract_lane::<3>(side)];
                for (k, &(w, n)) in four.iter().enumerate().take(many - i) {
                    let hit = sure >> k & 1 > 0 || may >> k & 1 > 0 && self.all[n as usize].hit(p, ways[w], REACH) < REACH;
                    left &= !(u32::from(hit) << w);
                    self.last.0[w] = if hit { n } else { self.last.0[w] };
                    let beside = self.beside[n as usize][side[k] as usize];
                    on[next] = (w, beside);
                    next += usize::from(!hit && beside != NONE);
                }
            }
            many = next;
            if many == 0 {
                break;
            }
        }
        left
    }
}
