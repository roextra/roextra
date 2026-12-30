//! Makeup: a picture made for the cage of a head, so it fits any head. Every point of the head gets the place in the picture of the cage's point beside it.
use crate::desk::{Data, Done, Given};
use crate::grid::Grid;
use crate::js::{max, min, or, round};
use crate::math::{V3, cross, dot, nth, point, sub};
use std::collections::HashSet;

/// A point of the head this far from the cage, or looking the other way, is inside the mouth or behind an eye.
const NEAR: f64 = 0.12;

/// For every point of the head: the corners of the nearest triangle of the cage and how much each counts. Six numbers, the first -1 where none is near.
/// Takes the head's places, its normals and where it stands, then the cage's places, triangles and where it stands.
pub fn beside(given: &mut Given) -> Done {
    let (pos, nor, at, cage, idx, cage_at) = (given.f32s(), given.f32s(), given.few(), given.f32s(), given.u32s(), given.few());
    let cage: Vec<V3> = (0..cage.len() / 3).map(|i| point(&cage_at, nth(&cage, i))).collect();
    let tri = |t: usize| [0, 1, 2].map(|k| cage[idx[t * 3 + k] as usize]);
    // around each triangle, NEAR wider: a point outside is too far from it
    let boxes: Vec<_> = (0..idx.len() / 3)
        .map(|t| {
            let c = tri(t);
            [[0, 1, 2].map(|k| min(min(c[0][k], c[1][k]), c[2][k]) - NEAR), [0, 1, 2].map(|k| max(max(c[0][k], c[1][k]), c[2][k]) + NEAR)]
        })
        .collect();
    let (grid, zero) = (Grid::new(&boxes, NEAR), point(&at, [0.0; 3]));
    let mut out = vec![-1f32; pos.len() * 2];
    for (i, out) in out.as_chunks_mut().0.iter_mut().enumerate() {
        let (p, way) = (point(&at, nth(&pos, i)), sub(point(&at, nth(&nor, i)), zero));
        let mut best = NEAR * NEAR;
        for &t in grid.at(p) {
            let [lo, hi] = &boxes[t as usize];
            if (0..3).any(|k| p[k] < lo[k] || p[k] > hi[k]) {
                continue;
            }
            let [a, b, c] = tri(t as usize);
            let (u, v, w) = (sub(b, a), sub(c, a), sub(p, a));
            if dot(cross(u, v), way) <= 0.0 {
                continue;
            }
            // the nearest point of the triangle: inside it, or else on one of its sides
            let (uu, uv, vv, wu, wv) = (dot(u, u), dot(u, v), dot(v, v), dot(w, u), dot(w, v));
            let det = or(uu * vv - uv * uv, 1e-12);
            let far = |e: f64, f: f64| {
                let d = [0, 1, 2].map(|k| w[k] - u[k] * e - v[k] * f);
                dot(d, d)
            };
            let (mut p, mut q) = ((vv * wu - uv * wv) / det, (uu * wv - uv * wu) / det);
            if p < 0.0 || q < 0.0 || p + q > 1.0 {
                let on = |n: f64, d: f64| max(0.0, min(1.0, n / or(d, 1e-12)));
                let r = on(uu - uv - wu + wv, uu - 2.0 * uv + vv); // along the side b to c
                let mut least = f64::INFINITY;
                for (e, f) in [(on(wu, uu), 0.0), (0.0, on(wv, vv)), (1.0 - r, r)] {
                    let d = far(e, f);
                    if d < least {
                        (least, p, q) = (d, e, f);
                    }
                }
            }
            let d = far(p, q);
            if d < best {
                best = d;
                let t = t as usize * 3;
                *out = [idx[t] as f32, idx[t + 1] as f32, idx[t + 2] as f32, (1.0 - p - q) as f32, p as f32, q as f32];
            }
        }
    }
    Ok(vec![Data::F32(out)])
}

/// The places in the picture of the head's points, and the head's triangles that get something of it. Takes the head's triangles, what `beside` gave, the
/// cage's places in the picture, those of the cage it was made for (a list with nothing in it: any), and the lowest and highest place that count (no number: as far as the cage goes).
pub fn makeup(given: &mut Given) -> Done {
    let (idx, by, cage, only, ends) = (given.u32s(), given.f32s(), given.f32s(), given.f32s(), given.f64s());
    // a place's name: its two numbers in steps of 1/2048
    let name = |uv: &[f32; 2]| uv.map(|v| (round(f64::from(v) * 2048.0) + 0.0).to_bits());
    let (cage, only) = (cage.as_chunks().0, only.as_chunks().0);
    let there: HashSet<_> = only.iter().map(name).collect();
    let ok: Vec<bool> = cage.iter().map(|uv| only.is_empty() || there.contains(&name(uv))).collect();
    let mut far = [f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY];
    for uv in cage.iter().zip(&ok).filter_map(|(uv, ok)| ok.then_some(uv)) {
        for k in 0..2 {
            (far[k], far[k + 2]) = (min(far[k], uv[k].into()), max(far[k + 2], uv[k].into()));
        }
    }
    let end = |i: usize| if ends[i].is_finite() { ends[i] } else { far[i] };
    let (from, long) = ([end(0), end(1)], [or(end(2) - end(0), 1.0), or(end(3) - end(1), 1.0)]);
    let (mut uv, mut good) = (vec![[0f32; 2]; by.len() / 6], vec![false; by.len() / 6]);
    for ((by, uv), good) in by.as_chunks::<6>().0.iter().zip(&mut uv).zip(&mut good) {
        if by[0] < 0.0 || by[..3].iter().any(|&c| !ok[c as usize]) {
            continue;
        }
        *good = true;
        for k in 0..2 {
            let at: f64 = (0..3).fold(0.0, |s, j| s + f64::from(cage[by[j] as usize][k]) * f64::from(by[3 + j]));
            uv[k] = ((at - from[k]) / long[k]) as f32;
        }
    }
    // a wide jump is a seam of the cage
    let fits = |t: &[u32; 3], k: usize| {
        let [p, q, r] = t.map(|v| f64::from(uv[v as usize][k]));
        let (low, high) = (min(min(p, q), r), max(max(p, q), r));
        low < 1.0 && high > 0.0 && high - low < 0.5
    };
    let left = idx.as_chunks::<3>().0.iter().filter(|t| t.iter().all(|&v| good[v as usize]) && fits(t, 0) && fits(t, 1)).flatten().copied().collect();
    Ok(vec![Data::F32(uv.into_flattened()), Data::U32(left)])
}
