//! A smooth bend of space through given points: a radial basis function with one constant step. The sums run in the order the old TypeScript had, so the results are the same
//! to the last bit; only several of them run side by side.
//!
//! `inline(never)`: a browser starts with a slow version of a function, and only another call gets the fast one. So what takes long is a function called often.
use crate::js::max;
use crate::math::{V3, sub};
use std::arch::wasm32::*;
use std::array::from_fn;

/// Four rows of a triangle of numbers side by side, one column after the other.
type Panel = Vec<[f64; 4]>;
/// The half of a bend that depends on its points alone, and most of the work: a dragged slider moves only where they go.
pub struct Held {
    pub from: Vec<V3>,
    pub most: usize,
    /// Which of the points hold, where they are, and how far each is from the last one.
    pick: Vec<usize>,
    s: Vec<V3>,
    base: Vec<f64>,
    rows: Vec<Panel>,
}
fn two(v: [f64; 4]) -> [v128; 2] {
    [f64x2(v[0], v[1]), f64x2(v[2], v[3])]
}
fn four([a, b]: [v128; 2]) -> [f64; 4] {
    [f64x2_extract_lane::<0>(a), f64x2_extract_lane::<1>(a), f64x2_extract_lane::<0>(b), f64x2_extract_lane::<1>(b)]
}
/// `v - a * b` for one number `b`.
fn less(v: [v128; 2], a: [v128; 2], b: f64) -> [v128; 2] {
    let b = f64x2_splat(b);
    from_fn(|i| f64x2_sub(v[i], f64x2_mul(a[i], b)))
}

/// Points spread as evenly as possible: each next one is the farthest from all before it. Two at one place would ask for two things at once.
fn spread(p: &[V3], most: usize) -> Vec<usize> {
    let side = |k: usize| p.chunks(2).map(|c| f64x2(c[0][k], c[c.len() - 1][k])).collect::<Vec<_>>();
    let (px, py, pz, mut far) = (side(0), side(1), side(2), vec![f64x2_splat(f64::INFINITY); p.len().div_ceil(2)]);
    let (mut out, mut at, mut best) = (vec![], 0, f64::INFINITY);
    while out.len() < most && best > 1e-6 && !p.is_empty() {
        out.push(at);
        (at, best) = farthest(&[&px, &py, &pz], &mut far, p[at].map(|v| f64x2_splat(v)));
    }
    out
}
/// The point farthest from all looked at so far, now also from `next`, and the square of how far.
#[inline(never)]
fn farthest([px, py, pz]: &[&[v128]; 3], far: &mut [v128], [x, y, z]: [v128; 3]) -> (usize, f64) {
    const RUN: usize = 32;
    let (mut at, mut best) = (0, -1.0);
    for (n, (far, ((px, py), pz))) in far.chunks_mut(RUN).zip(px.chunks(RUN).zip(py.chunks(RUN)).zip(pz.chunks(RUN))).enumerate() {
        let mut run = f64x2_splat(-1.0);
        for (far, ((&px, &py), &pz)) in far.iter_mut().zip(px.iter().zip(py).zip(pz)) {
            let (a, b, c) = (f64x2_sub(px, x), f64x2_sub(py, y), f64x2_sub(pz, z));
            *far = f64x2_pmin(*far, f64x2_add(f64x2_add(f64x2_mul(a, a), f64x2_mul(b, b)), f64x2_mul(c, c)));
            run = f64x2_pmax(run, *far);
        }
        let top = f64x2_extract_lane::<0>(run).max(f64x2_extract_lane::<1>(run));
        if top > best {
            best = top;
            let first = far.iter().position(|&f| f64x2_extract_lane::<0>(f) == top || f64x2_extract_lane::<1>(f) == top).unwrap_or(0);
            at = (n * RUN + first) * 2 + usize::from(f64x2_extract_lane::<0>(far[first]) != top);
        }
    }
    (at, best)
}

/// Measured against the last point as the origin the kernel (the plain distance) is positive definite, so half the work of a general solver is enough (Cholesky).
/// None: too few points.
pub fn hold(from: Vec<V3>, most: usize) -> Option<Held> {
    let pick = spread(&from, most);
    let n = pick.len().checked_sub(1).filter(|&n| n >= 3)?;
    let s: Vec<V3> = pick.iter().map(|&at| from[at]).collect();
    let base: Vec<f64> = s[..n].iter().map(|&p| length(sub(p, s[n]))).collect();
    let mut rows: Vec<Panel> = Vec::with_capacity(n.div_ceil(4));
    for _ in 0..n.div_ceil(4) {
        rows.push(next(&s, &base, &rows));
    }
    Some(Held { from, most, pick, s, base, rows })
}
/// The next four rows.
#[inline(never)]
fn next(s: &[V3], base: &[f64], rows: &[Panel]) -> Panel {
    let (n, p) = (base.len(), rows.len());
    // rows that the last panel has too many are copies of the last one: nobody reads them
    let row: [usize; 4] = from_fn(|i| (p * 4 + i).min(n - 1));
    let (own, at) = (two(row.map(|i| base[i])), from_fn::<_, 3, _>(|k| two(row.map(|i| s[i][k]))));
    // the same numbers twice: `a` for reckoning with all four rows, `mine` for one of them
    let (mut a, mut mine): (Vec<[v128; 2]>, Panel) = (Vec::with_capacity(p * 4 + 4), Vec::with_capacity(p * 4 + 4));
    for q in 0..=p {
        let mut v: [[v128; 2]; 4] = from_fn(|j| {
            let (more, j) = (if p == q { two(from_fn(|i| if i == j { 1e-7 } else { 0.0 })) } else { two([0.0; 4]) }, (q * 4 + j).min(n - 1));
            from_fn(|i| {
                let d = from_fn::<_, 3, _>(|k| f64x2_sub(at[k][i], f64x2_splat(s[j][k]))).map(|d| f64x2_mul(d, d));
                f64x2_add(f64x2_sub(f64x2_add(own[i], f64x2_splat(base[j])), f64x2_sqrt(f64x2_add(f64x2_add(d[0], d[1]), d[2]))), more[i])
            })
        });
        let b = rows.get(q).unwrap_or(&mine);
        less_four::<0, 1>(&mut v, &a, &b[..q * 4]);
        less_four::<2, 3>(&mut v, &a, &b[..q * 4]);
        for j in 0..4 {
            let b = |k: usize| rows.get(q).unwrap_or(&mine)[q * 4 + k][j];
            let mut now = v[j];
            for k in 0..j {
                now = less(now, a[q * 4 + k], b(k));
            }
            let end = if p == q { max(four(now)[j], 1e-9).sqrt() } else { b(j) };
            let mut row = four(now.map(|v| f64x2_div(v, f64x2_splat(end))));
            if p == q {
                row[j] = end;
            }
            a.push(two(row));
            mine.push(row);
        }
    }
    mine
}
/// Takes the products of the four rows `a` with two of the rows `b` off the numbers of those two in `v`, always four products summed up at a time.
#[inline(never)]
fn less_four<const J: usize, const K: usize>(v: &mut [[v128; 2]; 4], a: &[[v128; 2]], b: &[[f64; 4]]) {
    let (mut x, mut y) = (v[J], v[K]);
    for (a, b) in a.as_chunks::<4>().0.iter().zip(b.as_chunks::<4>().0) {
        let part = |k: usize, j: usize| a[k].map(|a| f64x2_mul(a, f64x2_splat(b[k][j])));
        let add = |a: [v128; 2], b: [v128; 2]| [f64x2_add(a[0], b[0]), f64x2_add(a[1], b[1])];
        let sum = |j: usize| add(add(add(part(0, j), part(1, j)), part(2, j)), part(3, j));
        let (p, q) = (sum(J), sum(K));
        x = [f64x2_sub(x[0], p[0]), f64x2_sub(x[1], p[1])];
        y = [f64x2_sub(y[0], q[0]), f64x2_sub(y[1], q[1])];
    }
    (v[J], v[K]) = (x, y);
}
fn length([x, y, z]: V3) -> f64 {
    (x * x + y * y + z * z).sqrt()
}

/// Moves places so that every point lands on its `to`. Places between move by a mix.
pub struct Bend<'a> {
    s: &'a [V3],
    w: Vec<V3>,
    step: V3,
}
impl Held {
    pub fn bend(&self, to: &[V3]) -> Bend<'_> {
        let n = self.s.len() - 1;
        let pair = |v: V3| two([v[0], v[1], v[2], 0.0]);
        let mut w: Vec<[v128; 2]> = self.pick.iter().map(|&at| pair(sub(to[at], self.from[at]))).collect();
        let step = w[n];
        for i in 0..n {
            let (rows, own) = (&self.rows[i / 4], i % 4);
            let mut v = from_fn(|k| f64x2_sub(w[i][k], step[k]));
            for (a, w) in rows[..i].iter().zip(&w) {
                v = less(v, *w, a[own]);
            }
            w[i] = v.map(|v| f64x2_div(v, f64x2_splat(rows[i][own])));
        }
        for i in (0..n).rev() {
            let (rows, own) = (&self.rows[i / 4], i % 4);
            let v = w[i].map(|v| f64x2_div(v, f64x2_splat(rows[i][own])));
            w[i] = v;
            for (a, w) in rows[..i].iter().zip(&mut w) {
                *w = less(*w, v, a[own]);
            }
        }
        // back to weights of the plain kernel -|x - s|: they add up to nothing, and the step takes the rest
        let xyz = |v: [v128; 2]| *four(v).first_chunk::<3>().expect("four numbers have three");
        let (mut w, mut step) = (w.into_iter().map(xyz).collect::<Vec<V3>>(), xyz(step));
        for c in 0..3 {
            let (mut sum, mut all) = (0.0, 0.0);
            for (w, base) in w[..n].iter().zip(&self.base) {
                sum += w[c];
                all += w[c] * base;
            }
            w[n][c] = -sum;
            step[c] += all;
        }
        Bend { s: &self.s, w, step }
    }
}
impl Bend<'_> {
    pub fn all(&self, p: &[V3]) -> Vec<V3> {
        p.chunks(4).flat_map(|p| self.four(from_fn(|i| p[i.min(p.len() - 1)])).into_iter().take(p.len())).collect()
    }
    #[inline(never)]
    fn four(&self, p: [V3; 4]) -> [V3; 4] {
        let at: [[v128; 2]; 3] = from_fn(|k| two(p.map(|p| p[k])));
        let mut to: [[v128; 2]; 3] = from_fn(|k| at[k].map(|v| f64x2_add(v, f64x2_splat(self.step[k]))));
        for (s, w) in self.s.iter().zip(&self.w) {
            let (s, w) = (s.map(|v| f64x2_splat(v)), w.map(|v| f64x2_splat(v)));
            for i in 0..2 {
                let d = [f64x2_sub(at[0][i], s[0]), f64x2_sub(at[1][i], s[1]), f64x2_sub(at[2][i], s[2])];
                let d = f64x2_sqrt(f64x2_add(f64x2_add(f64x2_mul(d[0], d[0]), f64x2_mul(d[1], d[1])), f64x2_mul(d[2], d[2])));
                for k in 0..3 {
                    to[k][i] = f64x2_sub(to[k][i], f64x2_mul(w[k], d));
                }
            }
        }
        let [x, y, z] = to.map(four);
        from_fn(|i| [x[i], y[i], z[i]])
    }
}
