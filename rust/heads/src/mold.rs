//! A head that can move in the shape of a classic one, built the way Roblox does it: the face is stretched and laid on the front of the classic head, and that head's own surface is the rest.
use shared::desk::{Bad, Data, Done, Given};
use shared::js::{hypot, max, min, or};
use shared::math::{Cf, V3, angles, cross, nth, point, sub};
use shared::surface::welds;

/// The face is what reaches into this part of the head: to each side, up and down, and in front of this.
const FACE: V3 = [0.49, 0.515, -0.25];
/// Its edge, and how much narrower it is at the top and bottom. From BEND outwards more and more of the face goes to the edge of the new shape.
const RIM: [f64; 2] = [0.498, TALL];
#[allow(clippy::approx_constant)] // measured, and no part of a circle
const TALL: f64 = 0.5235;
const CORNER: f64 = 0.078;
const BEND: f64 = 0.3;
/// A quarter of that edge.
const EDGE: [[f64; 2]; 6] = [[0.498, 0.3], [0.481, 0.405], [0.449, 0.474], [0.42, TALL], [0.374, TALL], [0.3, TALL]];
/// The classic head's surface has a hole for this much of the face, and dives under the rest.
const ROOM: f64 = 0.95;
/// Nearer to the skin than this is skin.
const THIN: f64 = 1e-3;
/// A head seen from the front in this many fields each way.
const SIDE: usize = 48;
/// A real head needs a few thousand. More only comes from a file made to fill the memory.
const ENTRIES: u64 = 1 << 22;
const ENDLESS: Bad = "a head with endless places";
const ID: Cf = [0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0, 0.0, 0.0, 0.0, 1.0];
const NONE: u32 = u32::MAX;

fn wide(v: [f32; 3]) -> V3 {
    v.map(f64::from)
}
fn short(v: V3) -> [f32; 3] {
    v.map(|v| v as f32)
}
/// `Math.sign`
fn sign(v: f64) -> f64 {
    if v == 0.0 { v } else { v.signum() }
}

/// A surface seen from the front.
struct Front<'a> {
    pos: Vec<[f32; 3]>,
    nor: &'a [[f32; 3]],
    idx: &'a [[u32; 3]],
    /// Where the triangles of each field begin in `items`.
    starts: Vec<u32>,
    items: Vec<u32>,
}
fn field(v: f64) -> usize {
    (((v + 1.0) / 2.0 * SIDE as f64) as usize).min(SIDE - 1)
}
impl<'a> Front<'a> {
    fn new(pos: &[[f32; 3]], at: &Cf, nor: &'a [[f32; 3]], idx: &'a [[u32; 3]]) -> Result<Self, Bad> {
        let pos: Vec<_> = pos.iter().map(|&p| short(point(at, wide(p)))).collect();
        if pos.iter().flatten().any(|v| !v.is_finite()) {
            return Err(ENDLESS); // it stands at a place that is no number
        }
        // the fields a triangle reaches into
        let spans: Vec<_> = idx
            .iter()
            .map(|t| {
                let [a, b, c] = t.map(|i| wide(pos[i as usize]));
                [0, 1].map(|k| (field(a[k].min(b[k]).min(c[k]) - 1e-6), field(a[k].max(b[k]).max(c[k]) + 1e-6)))
            })
            .collect();
        let fields = |&[x, y]: &[(usize, usize); 2]| (y.0..=y.1).flat_map(move |j| (x.0..=x.1).map(move |i| j * SIDE + i));
        if spans.iter().map(|[x, y]| ((x.1 - x.0 + 1) * (y.1 - y.0 + 1)) as u64).sum::<u64>() > ENTRIES {
            return Err("too much for one head");
        }
        let mut starts = vec![0; SIDE * SIDE + 1];
        spans.iter().flat_map(fields).for_each(|f| starts[f + 1] += 1);
        for f in 0..SIDE * SIDE {
            starts[f + 1] += starts[f];
        }
        let (mut next, mut items) = (starts.clone(), vec![0; starts[SIDE * SIDE] as usize]);
        for (t, s) in spans.iter().enumerate() {
            for f in fields(s) {
                items[next[f] as usize] = t as u32;
                next[f] += 1;
            }
        }
        Ok(Self { pos, nor, idx, starts, items })
    }
    /// How far back it lies at a place, and the triangle there with the share of each of its corners. None: nothing is there.
    #[inline(never)]
    fn find(&self, x: f64, y: f64) -> Option<(f64, [u32; 3], V3)> {
        let f = field(y) * SIDE + field(x);
        let (mut z, mut best) = (f64::INFINITY, None);
        for &t in &self.items[self.starts[f] as usize..self.starts[f + 1] as usize] {
            let t = self.idx[t as usize];
            let [a, b, c] = t.map(|i| wide(self.pos[i as usize]));
            let (ux, uy, vx, vy, dx, dy) = (b[0] - a[0], b[1] - a[1], c[0] - a[0], c[1] - a[1], x - a[0], y - a[1]);
            let det = ux * vy - uy * vx;
            if det.abs() < 1e-12 {
                continue;
            }
            let (q, r) = ((dx * vy - dy * vx) / det, (ux * dy - uy * dx) / det);
            if q < -1e-6 || r < -1e-6 || q + r > 1.0 + 1e-6 {
                continue;
            }
            let o = 1.0 - q - r;
            let d = a[2] * o + b[2] * q + c[2] * r;
            if d < z {
                (z, best) = (d, Some((d, t, [o, q, r])));
            }
        }
        best
    }
    fn deep(&self, x: f64, y: f64) -> Option<f64> {
        self.find(x, y).map(|f| f.0)
    }
    /// Also which way it faces there.
    fn seen(&self, x: f64, y: f64) -> Option<(f64, V3)> {
        self.find(x, y).map(|(z, t, [o, q, r])| {
            let [a, b, c] = t.map(|i| wide(self.nor[i as usize]));
            (z, [0, 1, 2].map(|k| a[k] * o + b[k] * q + c[k] * r))
        })
    }
}

/// The skin alone: the largest piece that hangs together. Eyes, brows and teeth are pieces of their own.
fn skin(pos: &[[f32; 3]], idx: &[[u32; 3]]) -> Vec<[u32; 3]> {
    let mut up = welds(pos);
    fn top(up: &mut [u32], i: u32) -> usize {
        let mut i = i as usize;
        while up[i] as usize != i {
            up[i] = up[up[i] as usize];
            i = up[i] as usize;
        }
        i
    }
    for t in idx {
        for i in [t[1], t[2]] {
            let i = top(&mut up, i);
            up[i] = top(&mut up, t[0]) as u32;
        }
    }
    let tops: Vec<_> = idx.iter().map(|t| top(&mut up, t[0])).collect();
    let mut size = vec![0; pos.len()];
    tops.iter().for_each(|&t| size[t] += 1);
    // of two that are as large, the one that comes first
    let most = tops.iter().rev().max_by_key(|&&t| size[t]);
    idx.iter().zip(&tops).filter(|(_, t)| Some(*t) == most).map(|(t, _)| *t).collect()
}

/// The light worked out anew, as Roblox does it for older heads: the mean way of the triangles around a place, large ones counting more. An edge sharper than 75 degrees stays one.
/// `one`: points at one place here belong together.
fn relit(pos: &[[f32; 3]], idx: &[[u32; 3]], one: &[[f32; 3]]) -> Vec<[f32; 3]> {
    let (same, mut out) = (welds(one), vec![[0f32; 3]; pos.len()]);
    let ways: Vec<_> = idx
        .iter()
        .map(|t| {
            let [a, b, c] = t.map(|i| wide(pos[i as usize]));
            let way = cross(sub(b, a), sub(c, a));
            (way, hypot(way))
        })
        .collect();
    let mut starts = vec![0u32; pos.len() + 1];
    for (t, (way, _)) in idx.iter().zip(&ways) {
        for &i in t {
            out[i as usize].iter_mut().zip(way).for_each(|(o, w)| *o = (f64::from(*o) + w) as f32);
            starts[same[i as usize] as usize + 1] += 1;
        }
    }
    for i in 0..pos.len() {
        starts[i + 1] += starts[i];
    }
    let (mut next, mut near) = (starts.clone(), vec![0u32; idx.len() * 3]);
    for (t, i) in (0..).zip(idx).flat_map(|(t, c)| c.map(|i| (t, i))) {
        let next = &mut next[same[i as usize] as usize];
        near[*next as usize] = t;
        *next += 1;
    }
    for (i, out) in out.iter_mut().enumerate() {
        let (own, s) = (wide(*out), same[i] as usize);
        let l = hypot(own);
        if l == 0.0 || l.is_nan() {
            continue; // also what no triangle uses
        }
        let mut sum = [0.0; 3];
        for (w, long) in near[starts[s] as usize..starts[s + 1] as usize].iter().map(|&t| ways[t as usize]) {
            if w[0] * own[0] + w[1] * own[1] + w[2] * own[2] > 0.26 * l * long {
                sum = [0, 1, 2].map(|k| sum[k] + w[k]);
            }
        }
        let s = or(hypot(sum), 1.0);
        *out = sum.map(|v| (v / s) as f32);
    }
    out
}

/// How the face is laid: how much wider and higher it gets and how far up it goes; where its edge comes to lie (the middle of each side, the top and bottom, a corner at the top and one at
/// the bottom); how high and how far up it is at the sides.
struct Lay([f64; 12]);
impl Lay {
    #[inline(never)]
    fn at(&self, x: f64, y: f64) -> [f64; 2] {
        let Self([wide, high, up, side, top, low, top_x, top_y, low_x, low_y, high_edge, up_edge]) = *self;
        let bend = |v: f64, rim: f64| {
            let v = max(0.0, min(1.0, (v.abs() - BEND) / (rim - BEND)));
            v * v
        };
        let (t, b) = (sign(y), min(y.abs(), RIM[1]));
        let by = bend(b, RIM[1]);
        let rim = RIM[0] - CORNER * by;
        let a = min(x.abs(), rim);
        let bx = bend(a, rim);
        let [edge, cx, cy] = if t > 0.0 { [top, top_x, top_y] } else { [low, low_x, low_y] };
        let w = wide + (cx / (RIM[0] - CORNER) - wide) * by;
        let h = t * (high + (high_edge - high) * bx);
        let u = up + (up_edge - up) * bx;
        [sign(x) * (w * a + (side + (cx - side) * by - w * rim) * bx), h * b + u + (edge + (cy - edge) * bx - h * RIM[1] - u) * by]
    }
}

/// A corner: its place and which way the surface faces there.
type Corner = [f64; 6];
/// A place on it, and the way it goes: tells how far a place lies outside it.
type Line = ([f64; 2], [f64; 2], f64);
fn beyond(&(a, [x, y], l): &Line, p: &Corner) -> f64 {
    (y * (p[0] - a[0]) - x * (p[1] - a[1])) / l
}
/// What of a flat shape lies where `by` (one number for each corner) is above 0.
fn cut(c: &[Corner], by: impl Fn(usize) -> f64) -> Vec<Corner> {
    let mut out = Vec::with_capacity(c.len() + 1);
    for (i, p) in c.iter().enumerate() {
        let n = (i + 1) % c.len();
        let (q, a, b) = (&c[n], by(i), by(n));
        if a >= 0.0 {
            out.push(*p);
        }
        if (a >= 0.0) != (b >= 0.0) {
            out.push(std::array::from_fn(|j| p[j] + (q[j] - p[j]) * a / (a - b)));
        }
    }
    out
}
/// What of it lies inside all these lines, and the pieces beside them.
fn split(mut c: Vec<Corner>, lines: &[Line]) -> (Vec<Corner>, Vec<Vec<Corner>>) {
    let mut off = vec![];
    for line in lines {
        let far: Vec<_> = c.iter().map(|p| beyond(line, p)).collect();
        if far.iter().all(|&f| f < 0.0) {
            continue;
        }
        off.push(cut(&c, |i| far[i]));
        c = cut(&c, |i| -far[i]);
        if c.is_empty() {
            break;
        }
    }
    (c, off)
}

/// The new head: which point of the old one each of its points is like, places, normals and triangles.
struct Head {
    back: Cf,
    from: Vec<u32>,
    pos: Vec<[f32; 3]>,
    nor: Vec<[f32; 3]>,
    idx: Vec<[u32; 3]>,
}
impl Head {
    fn add(&mut self, like: u32, [x, y, z, way @ ..]: Corner) -> u32 {
        self.pos.push(short(point(&self.back, [x, y, z])));
        self.nor.push(short(way));
        self.from.push(like);
        self.from.len() as u32 - 1
    }
    fn fan(&mut self, like: u32, c: &[Corner]) {
        let a: Vec<_> = c.iter().map(|p| self.add(like, *p)).collect();
        self.idx.extend(a.windows(2).skip(1).map(|w| [a[0], w[0], w[1]]));
    }
}

/// Which point hangs on which bone of the face, and how much.
struct Pull {
    point: usize,
    bone: usize,
    by: f64,
}
/// The points of a face, and where its bones are.
type Stand = (Vec<V3>, Vec<V3>);
/// How far a movement takes every point. `size`: how the head stretches.
#[inline(never)]
fn moved(pulls: &[Pull], by: &[[f32; 6]], (p, c): &Stand, size: V3) -> Vec<[f32; 3]> {
    let turns: Vec<_> = by.iter().map(|b| [b[3], b[4], b[5]]).map(|b| b.iter().any(|&v| v != 0.0 && !v.is_nan()).then(|| angles(wide(b)))).collect();
    let mut out = vec![[0f32; 3]; p.len()];
    for &Pull { point: n, bone: b, by: w } in pulls {
        let (q, d, go, out) = (p[n], c[b], &by[b], &mut out[n]);
        let e = turns[b].map(|t| point(&t, sub(q, d)));
        for k in 0..3 {
            out[k] = (f64::from(out[k]) + w * (f64::from(go[k]) * size[k] + e.map_or(0.0, |e| e[k] - q[k] + d[k]))) as f32;
        }
    }
    out
}

/// The movements of the face, tried on the old head and on the new one.
struct Faces<'a> {
    lay: &'a Lay,
    still: &'a Front<'a>,
    to: &'a Front<'a>,
    /// Where each point would lie on the new head.
    start: Vec<Option<V3>>,
    pulls: Vec<Pull>,
    /// How much hangs on each bone.
    all: Vec<f32>,
    size: V3,
    old: Stand,
    new: Stand,
}
impl Faces<'_> {
    fn warp(&self, [x, y, z]: V3) -> Option<V3> {
        let [u, v] = self.lay.at(x, y);
        let (g, o) = (self.to.deep(u, v)?, self.still.deep(x, y)?);
        Some([u, v, g + z - o])
    }
    /// The same movement on the new head.
    #[inline(never)]
    fn follow(&self, by: &[[f32; 6]]) -> Vec<[f32; 6]> {
        let mut r: Vec<[f32; 6]> = by.to_vec();
        for r in &mut r {
            (r[0], r[1]) = ((f64::from(r[0]) * self.lay.0[0]) as f32, (f64::from(r[1]) * self.lay.0[1]) as f32);
        }
        let (go, mut miss) = (moved(&self.pulls, by, &self.old, self.size), moved(&self.pulls, &r, &self.new, self.size));
        for (((p, go), start), miss) in self.old.0.iter().zip(go).zip(&self.start).zip(&mut miss) {
            let go = wide(go);
            if hypot(go) < 1e-5 {
                *miss = miss.map(|v| -v);
                continue;
            }
            let end = start.and_then(|s| Some((s, self.warp([p[0] + go[0], p[1] + go[1], p[2] + go[2]])?)));
            *miss = end.map_or([0.0; 3], |(s, e)| std::array::from_fn(|k| (e[k] - s[k] - f64::from(miss[k])) as f32));
        }
        for _ in 0..4 {
            if !self.nearer(&mut r, &mut miss) {
                break;
            }
        }
        r
    }
    /// Moves every bone by the mean of what its points still miss. False when that was nothing to speak of.
    #[inline(never)]
    fn nearer(&self, r: &mut [[f32; 6]], miss: &mut [[f32; 3]]) -> bool {
        let (mut step, mut far) = (vec![[0f32; 3]; r.len()], false);
        for &Pull { point, bone, by } in &self.pulls {
            let (step, miss) = (&mut step[bone], &miss[point]);
            for k in 0..3 {
                step[k] = (f64::from(step[k]) + by * f64::from(miss[k])) as f32;
            }
        }
        for ((step, r), all) in step.iter_mut().zip(r).zip(&self.all) {
            for k in 0..3 {
                let v = f64::from(step[k]) / or((*all).into(), 1.0);
                step[k] = v as f32;
                r[k] = (f64::from(r[k]) + v / self.size[k]) as f32;
                far |= v.abs() > 2e-4;
            }
        }
        for &Pull { point, bone, by } in &self.pulls {
            let (step, miss) = (&step[bone], &mut miss[point]);
            for k in 0..3 {
                miss[k] = (f64::from(miss[k]) - by * f64::from(step[k])) as f32;
            }
        }
        far
    }
}

/// Takes the head that can move (places, normals, triangles, bones and weights, how it stands in the head and the way back), for each of its bones where it is and which bone of the face, for
/// each bone of the face which one of the head's, its movements, how strong each is in the mood; the surface such heads have by themselves (places, triangles); the classic head (places,
/// normals, triangles, how it stands); and the numbers of `Lay`.
/// `poses`: how many movements. `late`: a head of the newer kind. `light`: the classic head's own isn't used.
/// Gives which point of the old head each point is like, places, normals, triangles, where its bones are now, and the movements.
pub fn mold(given: &mut Given, poses: f64, late: f64, light: f64) -> Done {
    let (pos, nor, idx, joint, weight, at, back) = (given.f32s(), given.f32s(), given.u32s(), given.u16s(), given.u8s(), given.few(), given.few());
    let (bones, col, stand, by, mood) = (given.f64s(), given.u32s(), given.u32s(), given.f32s(), given.f64s());
    let (plain, plain_idx, goal, goal_nor, goal_idx, goal_at, lay) =
        (given.f32s(), given.u32s(), given.f32s(), given.f32s(), given.u32s(), given.few(), Lay(given.few()));
    if [&pos, &plain, &goal].iter().any(|p| p.iter().any(|v| !v.is_finite())) {
        return Err(ENDLESS);
    }
    let (pos, nor, idx) = (pos.as_chunks::<3>().0, nor.as_chunks::<3>().0, idx.as_chunks::<3>().0);
    let (goal, goal_idx, late) = (goal.as_chunks::<3>().0, goal_idx.as_chunks::<3>().0, late > 0.0);
    let anew = if light > 0.0 { relit(goal, goal_idx, goal) } else { goal_nor.as_chunks().0.to_vec() };
    let hide = skin(pos, idx);
    let (own, to) = (Front::new(pos, &at, nor, &hide)?, Front::new(goal, &goal_at, &anew, goal_idx)?);
    let still = Front::new(plain.as_chunks().0, &ID, &[], plain_idx.as_chunks().0)?;

    // the face, its skin laid on the classic head
    let within: Vec<_> = pos.iter().map(|&p| point(&at, wide(p))).map(|[x, y, z]| x.abs() < FACE[0] && y.abs() < FACE[1] && z < FACE[2]).collect();
    let face: Vec<_> = idx.iter().filter(|t| t.iter().any(|&i| within[i as usize])).copied().collect();
    let (mut p, mut n) = (pos.to_vec(), nor.to_vec());
    // its points in the order they come, and how deep each lies under the skin
    let (mut list, mut deep, mut put) = (vec![], vec![], vec![NONE; pos.len()]);
    for &i in face.as_flattened() {
        let i = i as usize;
        if put[i] != NONE {
            continue;
        }
        put[i] = list.len() as u32;
        list.push(i);
        let [px, py, pz] = point(&at, wide(p[i]));
        let flat = still.deep(px, py).unwrap_or(pz);
        let z = own.deep(px, py).unwrap_or(flat);
        let d = pz - if z < flat + 0.03 { z } else { flat }; // no skin near: the mouth is open there
        deep.push(d);
        let [mut x, mut y] = lay.at(px, py);
        let mut on = to.seen(x, y);
        for _ in 0..60 {
            if on.is_some() {
                break;
            }
            (x, y) = (x * 0.997, y * 0.997); // a place at the very edge of the head can lie a little beside it
            on = to.seen(x, y);
        }
        p[i] = short([x, y, on.map_or(0.0, |o| o.0)]);
        if let Some((_, way)) = on.filter(|_| d < THIN) {
            n[i] = short(way);
        }
    }
    // what lies behind the skin or before it, like teeth and eyes, does so on the new head too; what is behind lies a little deeper, so it never comes through a round cheek
    let flesh: Vec<_> = face.iter().filter(|t| t.iter().all(|&i| deep[put[i as usize] as usize].abs() < THIN)).copied().collect();
    let laid = Front::new(&p, &ID, nor, &flesh)?;
    for (&i, &d) in list.iter().zip(&deep).filter(|(_, d)| d.abs() >= THIN) {
        let [x, y, z] = wide(p[i]);
        p[i][2] = (laid.deep(x, y).unwrap_or(z) + if d > 0.0 { d * 1.3 } else { d }) as f32;
    }
    // a face bone turns its points round itself, so it goes where the face goes
    let was: Vec<_> = bones.as_chunks::<3>().0.to_vec();
    let is: Vec<_> = was
        .iter()
        .zip(&col)
        .map(|(b, &c)| {
            if c == NONE {
                return *b;
            }
            let [x, y, z] = point(&at, *b);
            let [u, v] = lay.at(x, y);
            let z = still.deep(x, y).and_then(|o| to.deep(u, v).map(|g| z + g - o)).unwrap_or(z);
            point(&back, [u, v, z])
        })
        .collect();

    // Every movement of the face is tried on the old head. Where a point goes there, it must go on the new one too, and the bones go so that all their points come near.
    let (many, size) = (stand.len(), [at[3], at[7], at[11]]);
    let (mut pulls, mut all) = (vec![], vec![0f32; many]);
    for (n, &i) in list.iter().enumerate() {
        for k in i * 4..i * 4 + 4 {
            let w = f64::from(weight[k]) / 255.0;
            if let Some(&b) = col.get(joint[k] as usize).filter(|&&b| w > 0.0 && b != NONE) {
                let b = b as usize;
                pulls.push(Pull { point: n, bone: b, by: w });
                all[b] = (f64::from(all[b]) + w) as f32;
            }
        }
    }
    let places = |v: &[[f32; 3]], to: &Cf| list.iter().map(|&i| point(to, wide(v[i]))).collect::<Vec<_>>();
    let stands = |l: &[V3]| stand.iter().map(|&b| l.get(b as usize).map_or([0.0; 3], |b| point(&at, *b))).collect::<Vec<_>>();
    let (old, new) = ((places(pos, &at), stands(&was)), (places(&p, &ID), stands(&is)));
    let mut moving = Faces { lay: &lay, still: &still, to: &to, start: vec![], pulls, all, size, old, new };
    moving.start = moving.old.0.iter().map(|&p| moving.warp(p)).collect();
    let by = by.as_chunks::<6>().0;
    let moves: Vec<_> = (0..poses as usize).map(|i| moving.follow(&by[i * many..(i + 1) * many])).collect();

    if late {
        // Roblox made these heads from smiling faces: their light is that of the place where a point stands in the mood
        let mut felt = vec![[0f32; 6]; many];
        for (by, k) in moves.iter().zip(mood).filter(|(_, k)| *k != 0.0 && !k.is_nan()) {
            felt.as_flattened_mut().iter_mut().zip(by.as_flattened()).for_each(|(f, v)| *f = (f64::from(*f) + f64::from(*v) * k) as f32);
        }
        let go = moved(&moving.pulls, &felt, &moving.new, size);
        for ((&i, go), _) in list.iter().zip(go).zip(&deep).filter(|(_, d)| **d < THIN) {
            let (p, go) = (wide(p[i]), wide(go));
            if let Some((_, way)) = to.seen(p[0] + go[0], p[1] + go[1]) {
                n[i] = short(way);
            }
        }
    } else {
        let anew = relit(&p, &face, pos);
        for &i in &list {
            let [x, y, _] = wide(p[i]);
            n[i] = if within[i] { None } else { to.seen(x, y) }.map_or(anew[i], |s| short(s.1)); // the edge looks like the classic head there
        }
    }
    let mut out = Head { back, from: vec![], pos: vec![], nor: vec![], idx: vec![] };
    for &i in &list {
        let ([x, y, z], [a, b, c]) = (wide(p[i]), wide(n[i]));
        out.add(i as u32, [x, y, z, a, b, c]);
    }
    out.idx = face.iter().map(|t| t.map(|i| put[i as usize])).collect();

    // the rest: the classic head without what the face covers, coloured like the very back of the head
    let rear = (1..pos.len()).fold(0, |rear, i| if pos[i][2] > pos[rear][2] { i } else { rear }) as u32;
    let mut ring = vec![];
    for [s, t] in [[1.0, 1.0], [-1.0, 1.0], [-1.0, -1.0], [1.0, -1.0]] {
        let from = ring.len();
        ring.extend(EDGE.map(|[x, y]| lay.at(x * s, y * t)));
        if s != t {
            ring[from..].reverse();
        }
    }
    let (mut i, mut fine) = (0, 0);
    while fine < ring.len() {
        let n = ring.len();
        let [a, b, c] = [ring[(i + n - 1) % n], ring[i], ring[(i + 1) % n]];
        if (b[0] - a[0]) * (c[1] - b[1]) > (b[1] - a[1]) * (c[0] - b[0]) {
            (i, fine) = ((i + 1) % n, fine + 1);
        } else {
            ring.remove(i); // no corner of it points inwards
            (i, fine) = (i % (n - 1).max(1), 0);
        }
    }
    let up = lay.0[2];
    // the lines around the face, `k`: how far out
    let around = |k: f64| -> Vec<Line> {
        let all: Vec<_> = ring.iter().map(|[x, y]| [x * k, y * k + (1.0 - k) * up]).collect();
        (0..all.len())
            .map(|i| {
                let (a, b) = (all[i], all[(i + 1) % all.len()]);
                let way = [b[0] - a[0], b[1] - a[1]];
                (a, way, hypot(way))
            })
            .collect()
    };
    let (edge, hole) = (around(0.99), around(ROOM));
    // towards the middle of the head, so neighbours stay together
    let dive = |p: Corner| {
        let d = 2.0 * min(0.0, edge.iter().map(|f| beyond(f, &p)).fold(f64::NEG_INFINITY, max));
        [p[0] * (1.0 + d), p[1] * (1.0 + d) - up * d, p[2] * (1.0 + d), p[3], p[4], p[5]]
    };
    for t in goal_idx {
        let corners = t.map(|i| {
            let ([x, y, z], [a, b, c]) = (point(&goal_at, wide(goal[i as usize])), nth(anew.as_flattened(), i as usize));
            [x, y, z, a, b, c]
        });
        let (inside, beside) = split(corners.to_vec(), &edge); // every triangle is cut by the same lines, so neighbours have the same corners: no dots shine through
        beside.iter().for_each(|c| out.fan(rear, c));
        if inside.is_empty() {
            continue;
        }
        let mid = [0, 1, 2].map(|k| inside.iter().fold(0.0, |a, p| a + p[k]) / inside.len() as f64);
        if mid[2] > to.deep(mid[0], mid[1]).unwrap_or(0.0) + 0.02 {
            out.fan(rear, &inside); // what lies behind the front stays whole
        } else {
            split(inside, &hole).1.iter().for_each(|c| out.fan(rear, &c.iter().map(|p| dive(*p)).collect::<Vec<_>>()));
        }
    }
    let moves = moves.iter().flat_map(|m| m.as_flattened()).copied().collect();
    let (pos, nor, idx) = (out.pos.into_flattened(), out.nor.into_flattened(), out.idx.into_flattened());
    Ok(vec![Data::U32(out.from), Data::F32(pos), Data::F32(nor), Data::U32(idx), Data::F64(is.into_flattened()), Data::F32(moves)])
}
