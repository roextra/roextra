//! Lays one layer of clothing on what is under it. Every item brings an inner cage (the surface it was made on) and an outer one. The inner cage is laid on what is under it,
//! point by point by their texture coordinates, the item follows, and its outer cage becomes the surface for the next item.
use crate::bend::{Held, hold};
use crate::desk::{Bad, Data, Done, Given};
use crate::js::{hypot, max, or, rising, round};
use crate::math::{V3, cross, point, sub};
use crate::surface::{Name, Quickly, smooth, welds};
use std::arch::wasm32::*;
use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

/// An item doesn't touch a place where its two cages lie on each other: such points say nothing about it, and far things like a tail would be pulled by them.
const THIN: f64 = 0.005;
/// This many bends are kept for the next time.
const HOLDS: usize = 8;
thread_local! { static HELD: RefCell<Vec<Rc<Held>>> = RefCell::default(); }

/// The bones that move each corner, and how much each counts.
type Tied = (Vec<[u16; 4]>, Vec<[u8; 4]>);
type Body<'a> = (&'a [[f32; 3]], &'a [[u16; 4]], &'a [[u8; 4]]);

/// A surface by texture coordinates: what each point is called and where it is.
#[derive(Default)]
struct Skin {
    names: Vec<Name<2>>,
    at: Vec<V3>,
    by: Quickly<Name<2>, usize>,
}
impl Skin {
    /// One that `skin` or `fit` gave.
    fn given(given: &mut Given) -> Self {
        let (names, at) = (names(given), given.f64s().as_chunks().0.to_vec());
        Self { by: names.iter().copied().zip(0..).collect(), names, at }
    }
    /// Adds the corners of a cage, but those that have the same texture coordinates as one before. Takes its places, texture coordinates and where it stands.
    fn cage(mut self, given: &mut Given) -> Self {
        let (pos, uv, to) = (given.f32s(), given.f32s(), given.few());
        for (p, uv) in pos.as_chunks::<3>().0.iter().zip(uv.as_chunks::<2>().0) {
            let name = Name::of(uv.map(f64::from), 2048.0);
            if !self.by.contains_key(&name) {
                self.set(name, point(&to, p.map(f64::from)));
            }
        }
        self
    }
    fn get(&self, name: Name<2>) -> Option<V3> {
        self.by.get(&name).map(|&i| self.at[i])
    }
    fn set(&mut self, name: Name<2>, at: V3) {
        match self.by.get(&name) {
            Some(&i) => self.at[i] = at,
            None => {
                self.by.insert(name, self.at.len());
                self.names.push(name);
                self.at.push(at);
            }
        }
    }
}
fn names(given: &mut Given) -> Vec<Name<2>> {
    given.u32s().as_chunks().0.iter().map(|n| Name(n.map(u32::cast_signed))).collect()
}
fn numbers(names: &[Name<2>]) -> Data {
    Data::U32(names.iter().flat_map(|n| n.0.map(i32::cast_unsigned)).collect())
}

/// The surface of a body: `n` cages, each with its places, texture coordinates and where it stands.
pub fn skin(given: &mut Given, n: f64) -> Done {
    let all = (0..n as usize).fold(Skin::default(), |all, _| all.cage(given));
    Ok(vec![numbers(&all.names), Data::F64(all.at.into_flattened())])
}

/// Puts an item on. `most`: how many points hold it, the time grows with the third power. `far`, `pairs`: limits of caps.ts. `bone`: what holds the points that are tied to nothing.
/// `lend` 1: it has no weights of its own, or shall not use them.
/// Takes the inner cage, the outer one, the surface under them, the item (places, normals, triangles, tangents, bones and weights for each corner), its place in the cages, the number of
/// each of its bones in the figure, the bit of the body part for each bone of the figure, and the body to borrow weights from (places, bones, weights).
/// Gives places, normals, tangents, bones, weights, the surface for the next item, which points of that one the item makes thicker, and for each triangle a bit for every body part that moves it.
pub fn fit(given: &mut Given, most: f64, far: f64, pairs: f64, bone: f64, lend: f64) -> Done {
    let (inner, outer, under) = (Skin::default().cage(given), Skin::default().cage(given), Skin::given(given));
    let (pos, nor, idx, tan, joint, weight) = (given.f32s(), given.f32s(), given.u32s(), given.u8s(), given.u16s(), given.u8s());
    let (place, bones, bits, body) = (given.few(), given.u32s(), given.u32s(), (given.f32s(), given.u16s(), given.u8s()));
    let (flat, idx, bone) = (pos.as_chunks::<3>().0, idx.as_chunks::<3>().0, bone as u16);

    let held = held(&inner, &outer, &under, most as usize)?;
    let bend = held.0.bend(&held.1);
    let pos = bend.all(&flat.iter().map(|p| point(&place, p.map(f64::from))).collect::<Vec<_>>());
    let fits = |all: &[V3]| if all.as_flattened().iter().all(|v| v.abs() <= far) { Ok(()) } else { Err("no fit") };
    fits(&pos)?;

    let (joint, weight) = if lend > 0.0 {
        borrow(&pos, (body.0.as_chunks().0, body.1.as_chunks().0, body.2.as_chunks().0), pairs)?
    } else if bones.is_empty() || joint.is_empty() || weight.is_empty() {
        (vec![[bone, 0, 0, 0]; pos.len()], vec![[255, 0, 0, 0]; pos.len()])
    } else {
        (joint.as_chunks::<4>().0.iter().map(|j| j.map(|j| bones.get(j as usize).map_or(bone, |&b| b as u16))).collect(), weight.as_chunks().0.to_vec())
    };
    let (nor, tan) = turned(flat, &pos, idx, nor.as_chunks().0, tan.as_chunks().0);

    let thick = inner.names.iter().zip(&inner.at).filter(|&(&n, &p)| outer.get(n).is_some_and(|q| hypot(sub(q, p)) > THIN)).map(|(n, _)| *n).collect::<Vec<_>>();
    let (mut over, mut lone) = (under, (vec![], vec![]));
    for (&n, &q) in outer.names.iter().zip(&outer.at) {
        if let (Some(goal), Some(p)) = (over.get(n), inner.get(n)) {
            over.set(n, [0, 1, 2].map(|c| goal[c] + q[c] - p[c]));
        } else {
            lone.0.push(n);
            lone.1.push(q);
        }
    }
    lone.0.into_iter().zip(bend.all(&lone.1)).for_each(|(n, p)| over.set(n, p));
    fits(&over.at)?;

    // a corner counts for a body part from a tenth of its weight on
    let by = |i: u32| {
        joint[i as usize].iter().zip(weight[i as usize]).filter(|(_, w)| *w > 25).fold(0, |all, (&j, _)| all | bits.get(j as usize).copied().unwrap_or(0) as u16)
    };
    let bits = idx.iter().map(|t| t.iter().fold(0, |all, &i| all | by(i))).collect();
    let pos = pos.as_flattened().iter().map(|&v| v as f32).collect();
    let (joint, weight) = (Data::U16(joint.into_flattened()), Data::U8(weight.into_flattened()));
    Ok(vec![Data::F32(pos), Data::F32(nor), Data::F32(tan), joint, weight, numbers(&over.names), Data::F64(over.at.into_flattened()), numbers(&thick), Data::U16(bits)])
}

/// The points of an item's cages that hold it, ready to be moved, and where they go.
fn held(inner: &Skin, outer: &Skin, under: &Skin, most: usize) -> Result<(Rc<Held>, Vec<V3>), Bad> {
    // corners of the cage at one place, with the sums of their goals and of their places on the outer cage
    let (mut at, mut rows) = (Quickly::<Name<3>, usize>::default(), Vec::<([V3; 3], f64)>::new());
    for (&n, &p) in inner.names.iter().zip(&inner.at) {
        let (Some(goal), Some(q)) = (under.get(n), outer.get(n)) else { continue };
        if hypot(sub(q, p)) < THIN {
            continue;
        }
        let i = *at.entry(Name::of(p, 2000.0)).or_insert(rows.len());
        if i == rows.len() {
            rows.push(([p, [0.0; 3], [0.0; 3]], 0.0));
        }
        let ([_, goals, outs], count) = &mut rows[i];
        (*goals, *outs, *count) = ([0, 1, 2].map(|c| goals[c] + goal[c]), [0, 1, 2].map(|c| outs[c] + q[c]), *count + 1.0);
    }
    // the outer cage holds too: it stays as far from the inner one as it was
    let (mut from, mut to): (Vec<V3>, Vec<V3>) = rows.iter().map(|([p, goals, _], n)| (*p, goals.map(|v| v / n))).unzip();
    for (i, ([p, _, outs], n)) in rows.iter().enumerate() {
        let out = outs.map(|v| v / n);
        from.push(out);
        to.push([0, 1, 2].map(|c| to[i][c] + out[c] - p[c]));
    }
    let known = HELD.with_borrow_mut(|all| all.iter().position(|h| h.most == most && h.from == from).map(|i| all.remove(i)));
    let held = match known {
        Some(held) => held,
        None => Rc::new(hold(from, most).ok_or("cages don't match")?),
    };
    HELD.with_borrow_mut(|all| {
        all.push(held.clone());
        if all.len() > HOLDS {
            all.remove(0);
        }
    });
    Ok((held, to))
}

/// The drawn normals and tangents, turned as the surface under them turned.
fn turned(old: &[[f32; 3]], new: &[V3], idx: &[[u32; 3]], nor: &[[f32; 3]], tan: &[[u8; 4]]) -> (Vec<f32>, Vec<f32>) {
    let weld = welds(old);
    let (was, now) = (smooth(&old.iter().map(|p| p.map(f64::from)).collect::<Vec<_>>(), idx, &weld), smooth(new, idx, &weld));
    let turn = |i: usize, v: V3| {
        let (n, k) = (cross(was[i], now[i]), 1.0 / max(0.05, 1.0 + was[i][0] * now[i][0] + was[i][1] * now[i][1] + was[i][2] * now[i][2]));
        let s = cross(n, v);
        let t = cross(n, s);
        [0, 1, 2].map(|c| v[c] + s[c] + t[c] * k)
    };
    let one = |v: V3| {
        let long = or(hypot(v), 1.0);
        v.map(|v| (v / long) as f32)
    };
    let out = |v: f32| f64::from(v);
    (
        nor.iter().enumerate().flat_map(|(i, n)| one(turn(i, n.map(out)).map(|v| f64::from(v as f32)))).collect(),
        // a tangent is kept in bytes, so it is rounded to one
        tan.iter()
            .enumerate()
            .flat_map(|(i, t)| {
                let ([x, y, z, w], byte) = (t.map(u8::cast_signed), |v: f64| f64::from(v as i32 as i8));
                let v = one(turn(i, [x, y, z].map(f64::from)).map(byte));
                [v[0], v[1], v[2], if w < 0 { -1.0 } else { 1.0 }]
            })
            .collect(),
    )
}

/// Weights from the body (places, bones, weights) for an item without its own.
fn borrow(pos: &[V3], (skin, joint, weight): Body, pairs: f64) -> Result<Tied, Bad> {
    let one: Vec<usize> = welds(skin).into_iter().enumerate().filter(|&(i, w)| w as usize == i).map(|(i, _)| i).collect();
    let one: Vec<usize> = rising(one.iter().map(|&i| skin[i][1].into())).into_iter().map(|i| one[i]).collect();
    if pos.len() as f64 * one.len() as f64 > pairs {
        return Err("too much for one item");
    }
    // so many points more, endlessly far, that a run of points may begin at any of them
    let at = [0, 1, 2].map(|k| one.iter().map(|&i| f64::from(skin[i][k])).chain([f64::INFINITY; RUN]).collect());
    let bones = joint.iter().flatten().max().map_or(0, |&b| usize::from(b) + 1);
    let mut body = Lender { at, tied: one.iter().map(|&i| (joint[i], weight[i].map(f64::from))).collect(), sums: vec![-1.0; bones], met: vec![] };
    Ok(pos.iter().map(|&p| body.tie(p)).unzip())
}
/// So many points are looked at together.
const RUN: usize = 8;
/// The points of a body, one per place, sorted by their height: only those near enough in it are looked at.
struct Lender {
    at: [Vec<f64>; 3],
    tied: Vec<([u16; 4], [f64; 4])>,
    /// For each bone what it has so far, below 0 before it is met, and the bones in the order they were met.
    sums: Vec<f64>,
    met: Vec<u16>,
}
impl Lender {
    /// The squares of how far the points from the `j`th on are, two in each.
    #[inline(always)]
    fn far<const N: usize>(&self, j: usize, me: [v128; 3]) -> [v128; N] {
        let [x, y, z] = self.at.each_ref().map(|at| at[j..].as_chunks::<2>().0.first_chunk::<N>().expect("there are RUN more points than bones"));
        std::array::from_fn(|i| {
            let [x, y, z] = [(x, me[0]), (y, me[1]), (z, me[2])].map(|(at, me)| f64x2_sub(f64x2(at[i][0], at[i][1]), me)).map(|d| f64x2_mul(d, d));
            f64x2_add(f64x2_add(x, y), z)
        })
    }
    /// Everything a little farther than the nearest skin has a say, so there is no hard edge between parts. `inline(never)`: see bend.rs.
    #[inline(never)]
    fn tie(&mut self, p: V3) -> ([u16; 4], [u8; 4]) {
        let (ys, y, me, count) = (&self.at[1], p[1], p.map(|v| f64x2_splat(v)), self.tied.len());
        let mid = ys[..count].partition_point(|&h| h < y);
        let high = |j: usize| (ys[j] - y) * (ys[j] - y);
        // up and down from the point, until the height alone is farther
        let least = |least: f64, from: usize| {
            let all = self.far::<{ RUN / 2 }>(from, me).into_iter().fold(f64x2_splat(least), |all, far| f64x2_pmin(all, far));
            f64x2_extract_lane::<0>(all).min(f64x2_extract_lane::<1>(all))
        };
        let (mut near, mut j) = (f64::INFINITY, mid);
        while j < count && high(j) < near {
            near = least(near, j);
            j += RUN;
        }
        j = mid;
        while j > 0 && high(j - 1) < near {
            j = j.saturating_sub(RUN);
            near = least(near, j);
        }
        let r = near.sqrt() * 1.3 + 0.12;
        let from = ys[..mid].iter().rposition(|&h| y - h >= r).map_or(0, |j| j + 1);
        let to = mid + ys[mid..count].iter().position(|&h| h - y >= r).unwrap_or(count - mid);
        for j in (from..to).step_by(2) {
            let [d] = self.far(j, me);
            let near = i64x2_bitmask(f64x2_lt(d, f64x2_splat(r * r)));
            if near == 0 {
                continue;
            }
            let w = f64x2_sub(f64x2_splat(1.0), f64x2_div(f64x2_sqrt(d), f64x2_splat(r)));
            let w = f64x2_mul(w, w);
            for (i, w) in [f64x2_extract_lane::<0>(w), f64x2_extract_lane::<1>(w)].into_iter().enumerate() {
                if near >> i & 1 == 0 || j + i == to {
                    continue;
                }
                let (bones, weights) = &self.tied[j + i];
                for (&bone, by) in bones.iter().zip(weights).filter(|(_, by)| **by > 0.0) {
                    let all = &mut self.sums[usize::from(bone)];
                    if *all < 0.0 {
                        *all = 0.0;
                        self.met.push(bone);
                    }
                    *all += w * by;
                }
            }
        }
        let mut sum: Vec<(u16, f64)> = self.met.drain(..).map(|b| (b, std::mem::replace(&mut self.sums[usize::from(b)], -1.0))).collect();
        // the heaviest first; they are few
        for i in 1..sum.len() {
            let at = sum[..i].partition_point(|s| s.1 >= sum[i].1);
            sum[at..=i].rotate_right(1);
        }
        sum.truncate(4);
        let all = or(sum.iter().fold(0.0, |all, (_, w)| all + w), 1.0);
        let (mut joint, mut weight, mut left) = ([0; 4], [0; 4], 255);
        for (k, &(j, w)) in sum.iter().enumerate() {
            (joint[k], weight[k]) = (j, (w / all * 255.0).floor() as u8);
            left -= weight[k];
        }
        weight[0] += left;
        (joint, weight)
    }
}

/// The points of a cage from the lowest up, four numbers each: the place, and 1 where one of the `n` items above covers it.
/// Takes the cage and for each item the points it makes thicker.
pub fn covered(given: &mut Given, n: f64) -> Done {
    let (cage, mut thick) = (Skin::given(given), HashSet::<Name<2>, std::hash::BuildHasherDefault<crate::surface::Quick>>::default());
    (0..n as usize).for_each(|_| thick.extend(names(given)));
    let (mut at, mut rows) = (Quickly::<u64, usize>::default(), Vec::<[f64; 4]>::new());
    for (name, [x, y, z]) in cage.names.iter().zip(cage.at) {
        let step = |v: f64| round(v * 500.0) + 65536.0; // farther than 131 studs is no body
        let place = (step(x) * 131_072.0 + step(y)) * 131_072.0 + step(z) + 0.0;
        let i = *at.entry(place.to_bits()).or_insert(rows.len());
        if i == rows.len() {
            rows.push([0.0; 4]);
        }
        rows[i] = [x, y, z, f64::from(thick.contains(name))];
    }
    Ok(vec![Data::F64(rising(rows.iter().map(|r| r[1])).into_iter().flat_map(|i| rows[i]).collect())])
}
