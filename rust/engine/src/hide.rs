//! What clothes do to what is under them: covered places step back, and skin that nobody can see goes.
use crate::desk::{Data, Done, Given};
use crate::math::{Cf, V3, point};
use crate::shade::{BODY, CLEAR, Last, Shade};
use crate::surface::{smooth, twins, welds};
use std::array::from_fn;
use std::cell::RefCell;
use std::sync::LazyLock;

/// So far cloth looks `deep` behind a covered place and pushes it back until there is `gap` between them. A corner without cloth up to `high` over it stays: it is seen through an opening.
const DEEP: f64 = 0.15;
const GAP: f64 = 0.015;
const HIGH: f64 = 0.5;
/// So far one looks out of what is left of a body part.
const FAR: f64 = 3.0;

thread_local! { static SHADE: RefCell<Shade> = RefCell::new(Shade::new()); }

type Corners = [[u32; 3]];
/// A test place on a triangle: how much of each corner, and the side it lies on (0 ab, 1 bc, 2 ca).
type Test = (V3, Option<usize>);

/// Test places on a triangle for each fineness: its corners, then every mix in n-ths, about one each 0.08 studs. Skin that pokes out in between must be found.
static TESTS: LazyLock<[Vec<Test>; 5]> = LazyLock::new(|| {
    from_fn(|n| {
        let n = n + 2;
        let all: Vec<[usize; 3]> = (0..=n).flat_map(|a| (0..=n - a).map(move |b| [a, b, n - a - b])).filter(|w| !w.contains(&n)).collect();
        let part = |v: usize| v as f64 / n as f64;
        let corners = [0, 1, 2].map(|k| (from_fn(|i| f64::from(u8::from(i == k))), None));
        let middle = (n % 3 > 0).then(|| {
            let third = n as f64 / 3.0 / n as f64;
            ([third; 3], None)
        });
        let side = |w: &[usize; 3]| w.iter().position(|&v| v == 0).map(|k| [1, 2, 0][k]);
        corners.into_iter().chain(middle).chain(all.iter().map(|w| (w.map(part), side(w)))).collect()
    })
});
/// How fine the tests on a triangle must be, the finer the larger it is.
fn fineness(t: [V3; 3]) -> usize {
    let side = |a: V3, b: V3| {
        let d: V3 = from_fn(|k| a[k] - b[k]);
        d[0] * d[0] + d[1] * d[1] + d[2] * d[2]
    };
    let long = side(t[0], t[1]).max(side(t[1], t[2])).max(side(t[2], t[0])).sqrt();
    ((long / 0.08).ceil() - 2.0).clamp(0.0, 4.0) as usize
}
/// A test place and the normal there.
fn place(at: [V3; 3], nor: [V3; 3], [p, q, r]: V3) -> (V3, V3) {
    let mix = |v: [V3; 3]| from_fn(|k| v[0][k] * p + v[1][k] * q + v[2][k] * r);
    let n: V3 = mix(nor);
    let long = crate::js::or((n[0] * n[0] + n[1] * n[1] + n[2] * n[2]).sqrt(), 1.0);
    (mix(at), n.map(|v| v / long))
}

/// How much the three points of the cage nearest to a place are covered. Only heights near enough are looked at, going up and down from the place.
#[inline(never)]
fn share(cage: &[[f64; 4]], [x, y, z]: V3) -> f64 {
    if cage.len() < 3 {
        return 0.0;
    }
    let mut up = cage.partition_point(|c| c[1] < y);
    let (mut down, mut near) = (up, [(f64::INFINITY, 0.0); 3]);
    loop {
        let e = if down == 0 { f64::INFINITY } else { y - cage[down - 1][1] };
        let f = cage.get(up).map_or(f64::INFINITY, |c| c[1] - y);
        let least = e.min(f);
        if least * least >= near[2].0 {
            break;
        }
        let c = if e < f {
            down -= 1;
            cage[down]
        } else {
            up += 1;
            cage[up - 1]
        };
        let d = (c[0] - x) * (c[0] - x) + (c[1] - y) * (c[1] - y) + (c[2] - z) * (c[2] - z);
        if d < near[2].0 {
            near[2] = (d, c[3]);
            for i in [2, 1] {
                if near[i].0 < near[i - 1].0 {
                    near.swap(i, i - 1);
                }
            }
        }
    }
    let by = near.map(|(d, _)| 1.0 / (d + 1e-6));
    (near[0].1 * by[0] + near[1].1 * by[1] + near[2].1 * by[2]) / (by[0] + by[1] + by[2])
}
/// Covered places of a surface step back by `back`, as much as the points of its cage around them are covered, and farther where the cloth on it still dips in.
fn press(pos: &mut [[f32; 3]], idx: &Corners, weld: &[u32], bits: impl Fn(usize) -> u32, cage: &[[f64; 4]], on: &Shade, back: f64) {
    let at: Vec<V3> = pos.iter().map(|p| p.map(f64::from)).collect();
    let (nor, twin, most) = (smooth(&at, idx, weld), twins(idx, weld), DEEP + GAP);
    let (mut deep, mut who, mut fine) = (vec![0.0; weld.len()], vec![0; weld.len()], vec![0; idx.len()]);
    for (t, corners) in idx.iter().enumerate() {
        corners.iter().for_each(|&i| who[weld[i as usize] as usize] |= bits(t));
    }
    for i in (0..weld.len()).filter(|&i| weld[i] as usize == i) {
        deep[i] = if on.any(from_fn(|k| at[i][k] - nor[i][k] * DEEP), nor[i], who[i], 0, DEEP + HIGH) { back * share(cage, at[i]) } else { f64::INFINITY };
    }
    let mut asked = vec![0; weld.len()]; // a corner is part of many triangles, a side of two: the same question once
    for (t, corners) in idx.iter().enumerate() {
        let (c, own) = (corners.map(|i| weld[i as usize] as usize), bits(t));
        if c.iter().all(|&c| deep[c] == f64::INFINITY) {
            continue;
        }
        let (tri, nors) = (c.map(|c| at[c]), c.map(|c| nor[c]));
        let n = fineness(tri);
        fine[t] = n;
        for (w, &(part, side)) in TESTS[n].iter().enumerate() {
            let open: [bool; 3] = from_fn(|k| part[k] > 0.2 && deep[c[k]] < most);
            // nothing left to push back
            if open == [false; 3] {
                continue;
            }
            let done = if w < 3 { asked[c[w]] == own } else { side.and_then(|s| twin[t][s]).is_some_and(|o| fine[o as usize / 3] == n && bits(o as usize / 3) == own) };
            if done {
                continue;
            }
            let (p, nor) = place(tri, nors, part);
            // cloth so far up that it changes nothing isn't looked for; the hair more is for the rounding
            let least = (0..3).filter(|&k| open[k]).fold(most, |all, k| all.min(deep[c[k]]));
            let need = most - on.ray(from_fn(|k| p[k] - nor[k] * DEEP), nor, own, 0, most.min(most - least + 1e-9));
            for k in 0..3 {
                if open[k] && need > deep[c[k]] {
                    deep[c[k]] = need;
                }
            }
        }
        c.iter().for_each(|&c| asked[c] = own);
    }
    for (i, p) in pos.iter_mut().enumerate() {
        let d = deep[weld[i] as usize];
        if d < f64::INFINITY {
            *p = from_fn(|k| (f64::from(p[k]) - nor[i][k] * d) as f32);
        }
    }
}

/// Forgets the clothes of the figure before. Takes the ways one looks from a place.
pub fn bare(given: &mut Given) -> Done {
    let ways = given.f64s();
    SHADE.with_borrow_mut(|on| on.clear(from_fn(|i| from_fn(|k| ways[i * 3 + k]))));
    Ok(vec![])
}
/// Puts a layer down, from the outermost to the innermost. `back`: how far it steps back under what lies on it. `clear` 1: one can look through it.
/// Takes its places as it was made and as it lies, its triangles, their bits, and the points of its cage (none: nothing lies on it). Gives its new places.
pub fn layer(given: &mut Given, back: f64, clear: f64) -> Done {
    let (made, mut pos, idx, bits, cage) = (given.f32s(), given.f32s(), given.u32s(), given.u16s(), given.f64s());
    let (at, idx, cage) = (pos.as_chunks_mut::<3>().0, idx.as_chunks::<3>().0, cage.as_chunks::<4>().0);
    SHADE.with_borrow_mut(|on| {
        let weld = welds(made.as_chunks().0);
        if !cage.is_empty() {
            press(at, idx, &weld, |t| bits[t].into(), cage, on, back);
        }
        let clear = if clear > 0.0 { CLEAR } else { 0 };
        on.add(idx.iter().zip(&bits).map(|(t, &b)| (t.map(|i| at[i as usize].map(f64::from)), u32::from(b) | clear)), &twins(idx, &weld));
    });
    Ok(vec![Data::F32(pos)])
}

/// A body part under the clothes.
struct Part {
    pos: Vec<[f32; 3]>,
    idx: Vec<[u32; 3]>,
    weld: Vec<u32>,
    nor: Vec<V3>,
    bits: u32,
    /// Which corners are hidden (not asked yet: none), and which triangles.
    known: Vec<Option<bool>>,
    gone: Vec<bool>,
    memory: Memory,
}
/// What hid each corner and each test place of a body part last time. `first` says which of `seen` is whose, counted from 1; 0: it was not asked for yet.
struct Memory {
    mesh: u32,
    first: Vec<u32>,
    seen: Vec<Option<Last>>,
}
/// So many numbers are remembered at most, 32 MB: the body parts of about six looks.
const MEMORIES: usize = 8 << 20;
/// The most test places a triangle has.
const PLACES: usize = 28;
thread_local! { static MEMORY: RefCell<Vec<Memory>> = const { RefCell::new(vec![]) }; }
impl Memory {
    /// What is known of a mesh, by its number.
    fn of(mesh: u32, places: usize) -> Self {
        let known = MEMORY.with_borrow_mut(|all| all.iter().position(|m| m.mesh == mesh && m.first.len() == places).map(|i| all.remove(i)));
        known.unwrap_or_else(|| Self { mesh, first: vec![0; places], seen: vec![] })
    }
    fn keep(self) {
        MEMORY.with_borrow_mut(|all| {
            all.push(self);
            while all.iter().map(|m| m.first.len() + m.seen.len() * size_of::<Option<Last>>() / 4).sum::<usize>() > MEMORIES {
                all.remove(0);
            }
        });
    }
    fn at(&mut self, place: usize) -> &mut Option<Last> {
        let first = &mut self.first[place];
        if *first == 0 {
            self.seen.push(None);
            *first = self.seen.len() as u32;
        }
        &mut self.seen[*first as usize - 1]
    }
}
impl Part {
    fn new(pos: Vec<[f32; 3]>, idx: Vec<[u32; 3]>, weld: Vec<u32>, bits: u32, mesh: u32) -> Self {
        let nor = smooth(&pos.iter().map(|p| p.map(f64::from)).collect::<Vec<_>>(), &idx, &weld);
        Self { memory: Memory::of(mesh, weld.len() + idx.len() * PLACES), known: vec![None; weld.len()], gone: vec![false; idx.len()], pos, idx, weld, nor, bits }
    }
    fn corner(&mut self, i: u32, on: &mut Shade) -> bool {
        let w = self.weld[i as usize] as usize;
        *self.known[w].get_or_insert_with(|| on.over(self.pos[w].map(f64::from), self.nor[w], self.bits, self.memory.at(w)))
    }
    /// Finds the triangles nobody can see: cloth over the corners, the edges and the middle, whatever side one looks from.
    fn cover(&mut self, on: &mut Shade) {
        let (twin, mut fine) = (twins(&self.idx, &self.weld), vec![0; self.idx.len()]);
        for t in 0..self.idx.len() {
            let c = self.idx[t];
            if !c.iter().all(|&i| self.corner(i, on)) {
                continue;
            }
            let (tri, nors) = (c.map(|i| self.pos[i as usize].map(f64::from)), c.map(|i| self.nor[i as usize]));
            let n = fineness(tri);
            fine[t] = n;
            self.gone[t] = TESTS[n].iter().enumerate().skip(3).all(|(w, &(part, side))| {
                let known = side.and_then(|s| twin[t][s]).is_some_and(|o| self.gone[o as usize / 3] && fine[o as usize / 3] == n);
                known || {
                    let (p, up) = place(tri, nors, part);
                    on.over(p, up, self.bits, self.memory.at(self.weld.len() + t * PLACES + w))
                }
            });
        }
    }
    /// How many corners one can still look out of, past the clothes and the rest of the body.
    fn open(&self, on: &Shade) -> usize {
        let out = |w: usize| on.any(self.pos[w].map(f64::from), self.nor[w], self.bits | BODY, CLEAR, FAR);
        (0..self.weld.len()).filter(|&w| self.weld[w] as usize == w && self.known[w] != Some(true) && !out(w)).count()
    }
}
/// The `n` parts of a body as they are under the clothes: a little further in (`back`) and without what nobody can see.
/// Takes the points of the body's cage, then for each part its places, triangles, where it stands, the way back, and three numbers: the bits of the parts that may move the cloth on it, the
/// number of its mesh, and whether the whole part goes once some of it is hidden: 0 never, 1 when no corner is open, 2 when fewer than a hundredth are. Gives the places and triangles of each.
pub fn body(given: &mut Given, n: f64, back: f64) -> Done {
    let cage = given.f64s();
    let given: Vec<_> = (0..n as usize).map(|_| (given.f32s(), given.u32s(), given.few(), given.few(), given.u32s())).collect();
    SHADE.with_borrow_mut(|on| {
        let mut parts: Vec<Part> = given
            .iter()
            .map(|(made, idx, to, _, own)| {
                let (made, idx) = (made.as_chunks::<3>().0, idx.as_chunks::<3>().0);
                let (mut pos, weld) = (moved(made, to), welds(made));
                press(&mut pos, idx, &weld, |_| own[0], cage.as_chunks().0, on, back);
                Part::new(pos, idx.to_vec(), weld, own[0], own[1])
            })
            .collect();
        parts.iter_mut().for_each(|p| p.cover(on));
        // what is left of an arm in a sleeve are often the ends inside its neighbours. They would come out when the arm moves, so the whole part goes, as at Roblox.
        // The torso only when nothing of it can be seen: in a collar or an open jacket it is a few points
        let late: Vec<bool> = parts.iter().zip(&given).map(|(p, g)| g.4[2] > 0 && p.gone.contains(&true)).collect();
        if late.contains(&true) {
            for p in &parts {
                on.add(p.idx.iter().map(|t| (t.map(|i| p.pos[i as usize].map(f64::from)), BODY)), &[]);
            }
        }
        for ((p, late), g) in parts.iter_mut().zip(late).zip(&given) {
            if late && (p.open(on) as f64) < if g.4[2] == 1 { 1.0 } else { p.weld.len() as f64 * 0.01 } {
                p.gone.fill(true);
            }
        }
        Ok(parts
            .into_iter()
            .zip(&given)
            .flat_map(|(p, g)| {
                p.memory.keep();
                let left = p.idx.iter().zip(&p.gone).filter(|(_, gone)| !**gone).flat_map(|(t, _)| *t).collect();
                [Data::F32(moved(&p.pos, &g.3).into_flattened()), Data::U32(left)]
            })
            .collect())
    })
}
fn moved(pos: &[[f32; 3]], to: &Cf) -> Vec<[f32; 3]> {
    pos.iter().map(|p| point(to, p.map(f64::from)).map(|v| v as f32)).collect()
}
