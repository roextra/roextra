//! Roblox's 3D files (OBJ) into triangles.
use shared::desk::{Bad, Data, Done, Given};
use shared::js::{hypot, number, round};
use std::cell::RefCell;

/// The most points (and as many normals and places in a picture) and triangles. A real avatar has a few tens of thousands.
const MOST: usize = 1_000_000;
const TOO_BIG: Bad = "mesh too large";
/// The longest file, in bytes.
const LONGEST: usize = 64 << 20;
/// So many lines, points or triangles are one step: well under a millisecond.
const STEP: usize = 4096;
/// And no more lines once they have so many bytes.
const PIECE: usize = 1 << 18;
/// A point more triangles share than this gets one normal for all of them, or the work would grow with the square of their number.
const MANY: u32 = 64;
const NONE: u32 = u32::MAX;
type N3 = [f64; 3];

/// Gives things that are the same one number, from 0 on. The standard library's way is 8 KB larger.
struct Seen {
    seed: u64,
    /// A number for each hash, NONE for a free one. At least half are free.
    spots: Vec<u32>,
    hashes: Vec<u64>,
}
impl Seen {
    fn new(seed: f64) -> Self {
        Self { seed: seed.to_bits(), spots: vec![NONE; 1024], hashes: vec![] }
    }
    /// The number of a thing made of these parts; the next one when it is new. `same`: whether it is the one with that number.
    fn find(&mut self, parts: impl IntoIterator<Item = u64>, same: impl Fn(u32) -> bool) -> u32 {
        let hash = parts.into_iter().fold(self.seed, |all, part| {
            let all = (all ^ part).wrapping_mul(0x9e37_79b9_7f4a_7c15);
            all ^ all >> 32
        });
        let last = self.spots.len() - 1;
        let mut at = hash as usize & last;
        while self.spots[at] != NONE {
            let i = self.spots[at];
            if self.hashes[i as usize] == hash && same(i) {
                return i;
            }
            at = (at + 1) & last;
        }
        let new = self.hashes.len() as u32;
        (self.spots[at], _) = (new, self.hashes.push(hash));
        if self.hashes.len() * 2 > self.spots.len() {
            let last = self.spots.len() * 2 - 1;
            self.spots = vec![NONE; last + 1];
            for (&hash, i) in self.hashes.iter().zip(0..) {
                let mut at = hash as usize & last;
                while self.spots[at] != NONE {
                    at = (at + 1) & last;
                }
                self.spots[at] = i;
            }
        }
        new
    }
}

/// What the next step goes on with.
#[derive(Clone, Copy)]
enum Next {
    /// The lines, from this byte on.
    Read(usize),
    /// The triangles' own normals.
    Faces(usize),
    /// Which points lie at one place.
    Weld(usize),
    /// Which triangles are around each place. From the last to the first, so the lists run from the first to the last.
    Around(usize),
    /// The corners as the graphics card takes them.
    Corners(usize),
}
struct Model {
    text: Vec<u8>,
    groups: bool,
    /// The cosine of the angle from which an edge stays hard.
    crease: f64,
    next: Next,
    // as the file has it
    pos: Vec<N3>,
    tint: Vec<N3>,
    brightest: f64,
    uv: Vec<[f64; 2]>,
    /// Each with whether it has a length at all.
    nor: Vec<(N3, bool)>,
    /// Three corners each: point, place in the picture, normal, from 0 on. Below 0: none. And the batch.
    all: Vec<([[i32; 3]; 3], u32)>,
    /// The batches: a group and a material, the triangles they have, their corners, their colours, and whether any isn't white.
    batches: Vec<Batch>,
    known: Seen,
    /// What groups and materials are called, each once, and which of them the next triangles have.
    names: Vec<Vec<u8>>,
    named: Seen,
    group: u32,
    material: u32,
    now: u32,
    // made of it
    /// Normals as long as the triangle is large, and one long. None: no area.
    area: Vec<[f32; 3]>,
    face: Vec<Option<[f32; 3]>>,
    bare: bool,
    places: Seen,
    /// For each point its place, and for each place its first point.
    place: Vec<u32>,
    first: Vec<u32>,
    /// For each place how many triangles it has, the first of them in `ring`, and what they come to together once it is known.
    around: Vec<(u32, u32, Option<N3>)>,
    /// A triangle, and where the next one stands.
    ring: Vec<(u32, u32)>,
    low: N3,
    high: N3,
}
#[derive(Default)]
struct Batch {
    of: [u32; 2],
    triangles: usize,
    corners: Vec<f32>,
    tints: Vec<f32>,
    tinted: bool,
}
thread_local! { static MODEL: RefCell<Option<Model>> = const { RefCell::new(None) }; }

/// Takes the file. `groups`: also a batch of its own for each of the file's groups. `seed`: any number, another one for each file.
pub fn open(given: &mut Given, groups: f64, crease: f64, seed: f64) -> Done {
    let mut m = Model {
        text: given.u8s(),
        groups: groups > 0.0,
        crease,
        next: Next::Read(0),
        pos: vec![],
        tint: vec![],
        brightest: 0.0,
        uv: vec![],
        nor: vec![],
        all: vec![],
        batches: vec![],
        known: Seen::new(seed),
        names: vec![],
        named: Seen::new(seed),
        group: 0,
        material: 0,
        now: 0,
        area: vec![],
        face: vec![],
        bare: false,
        places: Seen::new(seed),
        place: vec![],
        first: vec![],
        around: vec![],
        ring: vec![],
        low: [f64::INFINITY; 3],
        high: [f64::NEG_INFINITY; 3],
    };
    if m.text.len() > LONGEST {
        return Err(TOO_BIG);
    }
    if m.text.starts_with(b"\xef\xbb\xbf") {
        m.next = Next::Read(3);
    }
    m.name(vec![]); // number 0: none yet
    m.batch();
    MODEL.set(Some(m));
    Ok(vec![])
}
/// One step. Gives nothing until the model is done. Then: all names and where each ends, the group and the material of each batch, the lowest and the highest place, and for each batch its
/// corners (place, normal, place in the picture) and its colours, or none when all are white.
pub fn more(_: &mut Given) -> Done {
    let done = MODEL.with_borrow_mut(|m| m.as_mut().expect("a file is open").step())?;
    if !done {
        return Ok(vec![]);
    }
    let m = MODEL.take().expect("a file is open");
    let ends = m.names.iter().scan(0, |end, name| {
        *end += name.len() as u32;
        Some(*end)
    });
    let (ends, mut of, mut lists) = (ends.collect(), vec![], vec![]);
    for b in m.batches.into_iter().filter(|b| b.triangles > 0) {
        of.extend(b.of);
        lists.extend([Data::F32(b.corners), Data::F32(if b.tinted { b.tints } else { vec![] })]);
    }
    let mut out = vec![Data::U8(m.names.concat()), Data::U32(ends), Data::U32(of), Data::F64([m.low, m.high].concat())];
    out.extend(lists);
    Ok(out)
}

/// `parseInt` of a corner's number, counted from 0. Below 0 it counts from the last one back.
fn index(b: Option<&[u8]>, len: usize) -> i32 {
    let b = b.unwrap_or(&[]);
    let (minus, b) = match b {
        [b'-', b @ ..] => (true, b),
        [b'+', b @ ..] => (false, b),
        _ => (false, b),
    };
    let n = b.iter().take_while(|c| c.is_ascii_digit()).fold(0i64, |n, c| (n * 10 + i64::from(c - b'0')).min(1 << 40));
    let n = if minus && n > 0 { len as i64 - n } else { n - 1 };
    n.clamp(-1, i32::MAX.into()) as i32
}
impl Model {
    fn step(&mut self) -> Result<bool, Bad> {
        let (points, n) = (self.pos.len(), self.all.len());
        let until = |from: usize, all: usize| (from + STEP).min(all);
        self.next = match self.next {
            Next::Read(from) => {
                let at = self.read(from)?;
                if at < self.text.len() {
                    Next::Read(at)
                } else {
                    self.text = vec![]; // up to 64 MB, before the corners need room
                    Next::Faces(0)
                }
            }
            Next::Faces(from) if from < n => {
                (from..until(from, n)).for_each(|t| self.face(t));
                Next::Faces(from + STEP)
            }
            Next::Faces(_) if self.bare => Next::Weld(0),
            Next::Faces(_) => Next::Corners(0),
            Next::Weld(from) if from < points => {
                // points a ten-thousandth apart count as one, so seams between triangles are smooth too
                let key = |p: u32| self.pos[p as usize].map(|v| (round(v * 1e4) + 0.0).to_bits());
                for p in from as u32..until(from, points) as u32 {
                    let mine = key(p);
                    let place = self.places.find(mine, |place| key(self.first[place as usize]) == mine);
                    if place as usize == self.first.len() {
                        self.first.push(p);
                    }
                    self.place.push(place);
                }
                Next::Weld(from + STEP)
            }
            Next::Weld(_) => {
                self.around = vec![(0, NONE, None); self.first.len()];
                Next::Around(n)
            }
            Next::Around(to) if to > 0 => {
                let from = to.saturating_sub(STEP);
                for t in (from..to).rev() {
                    for [p, _, _] in self.all[t].0 {
                        let (many, first, _) = &mut self.around[self.place[p as usize] as usize];
                        if *first == NONE || self.ring[*first as usize].0 != t as u32 {
                            self.ring.push((t as u32, *first));
                            (*many, *first) = (*many + 1, self.ring.len() as u32 - 1);
                        }
                    }
                }
                Next::Around(from)
            }
            Next::Around(_) => Next::Corners(0),
            Next::Corners(from) if from < n => {
                (from..until(from, n)).for_each(|t| self.corners(t));
                Next::Corners(from + STEP)
            }
            Next::Corners(_) => return Ok(true),
        };
        Ok(false)
    }
    /// Reads on from this byte, and says how far it came.
    fn read(&mut self, mut at: usize) -> Result<usize, Bad> {
        let (text, end) = (std::mem::take(&mut self.text), at + PIECE);
        for _ in 0..STEP {
            let Some(rest) = text.get(at..).filter(|rest| !rest.is_empty() && at < end) else { break };
            let line = rest.split(|&c| c == b'\n').next().unwrap_or(rest);
            at += line.len() + 1;
            self.line(line)?;
        }
        self.text = text;
        Ok(at)
    }
    fn line(&mut self, line: &[u8]) -> Result<(), Bad> {
        const NAN: f64 = f64::NAN;
        let mut words = line.split(|&c| c == 11 || c.is_ascii_whitespace()).filter(|w| !w.is_empty());
        let key = words.next().unwrap_or(&[]);
        let mut num = |or: f64| words.next().map_or(or, |w| number(w).unwrap_or(NAN));
        match key {
            b"v" if self.pos.len() < MOST => {
                self.pos.push([num(NAN), num(NAN), num(NAN)]);
                let tint = [num(NAN), num(NAN), num(NAN)];
                let whole = tint.iter().all(|v| v.is_finite());
                self.tint.push(if whole { tint } else { [1.0; 3] });
                if whole {
                    self.brightest = tint.into_iter().fold(self.brightest, f64::max);
                }
            }
            b"vt" if self.uv.len() < MOST => self.uv.push([num(NAN), num(0.0)]),
            b"vn" if self.nor.len() < MOST => {
                let nor = [num(NAN), num(NAN), num(NAN)];
                self.nor.push((nor, hypot(nor) > 1e-6));
            }
            b"v" | b"vt" | b"vn" => return Err(TOO_BIG),
            // a fan of triangles around the first corner
            b"f" => {
                let (before, points) = (self.all.len(), self.pos.len());
                let mut fan = [[-1; 3]; 3];
                for (i, w) in words.enumerate() {
                    let mut w = w.split(|&c| c == b'/');
                    let corner = [index(w.next(), points), index(w.next(), self.uv.len()), index(w.next(), self.nor.len())];
                    fan = if i == 0 { [corner; 3] } else { [fan[0], fan[2], corner] };
                    if before + i > MOST + 1 {
                        return Err(TOO_BIG);
                    }
                    if i >= 2 && fan.iter().all(|c| (0..points as i32).contains(&c[0])) {
                        self.all.push((fan, self.now));
                    }
                }
            }
            b"usemtl" => {
                self.material = self.name(words.collect::<Vec<_>>().join(&b' '));
                self.batch();
            }
            b"g" | b"o" if self.groups => {
                self.group = self.name(words.collect::<Vec<_>>().join(&b' '));
                self.batch();
            }
            _ => {}
        }
        Ok(())
    }
    /// From here on the triangles belong to the batch of this group and material.
    fn batch(&mut self) {
        let of = [self.group, self.material];
        self.now = self.known.find(of.map(u64::from), |i| self.batches[i as usize].of == of);
        if self.now as usize == self.batches.len() {
            self.batches.push(Batch { of, ..Batch::default() });
        }
    }
    /// The number of a name.
    fn name(&mut self, name: Vec<u8>) -> u32 {
        let i = self.named.find(name.iter().map(|&b| b.into()), |i| self.names[i as usize] == name);
        if i as usize == self.names.len() {
            self.names.push(name);
        }
        i
    }
    fn nor(&self, i: i32) -> Option<N3> {
        self.nor.get(i as usize).filter(|n| n.1).map(|n| n.0)
    }
    fn face(&mut self, t: usize) {
        let (corners, batch) = self.all[t];
        let [a, b, c] = corners.map(|c| self.pos[c[0] as usize]);
        let (u, w) = ([b[0] - a[0], b[1] - a[1], b[2] - a[2]], [c[0] - a[0], c[1] - a[1], c[2] - a[2]]);
        let f = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]];
        let long = hypot(f);
        self.area.push(f.map(|v| v as f32));
        self.face.push((long > 1e-12).then(|| f.map(|v| (v / long) as f32)));
        self.bare |= corners.iter().any(|c| self.nor(c[2]).is_none());
        self.batches[batch as usize].triangles += 1;
    }
    /// The normal at a place for a corner the file gives none for: of the triangles around it, without those beyond a hard edge.
    fn smooth(&mut self, t: usize, point: i32) -> N3 {
        let at = self.place[point as usize] as usize;
        let ((many, first, known), own) = (self.around[at], self.face[t].map(|f| f.map(f64::from)));
        let sum = known.unwrap_or_else(|| {
            let (mut sum, mut next) = ([0.0; 3], first);
            while let Some(&(u, after)) = self.ring.get(next as usize) {
                next = after;
                let Some(face) = self.face[u as usize] else { continue };
                let near = own.is_none_or(|own| own[0] * f64::from(face[0]) + own[1] * f64::from(face[1]) + own[2] * f64::from(face[2]) >= self.crease);
                if many > MANY || near {
                    sum.iter_mut().zip(self.area[u as usize]).for_each(|(sum, v)| *sum += f64::from(v));
                }
            }
            sum
        });
        if many > MANY {
            self.around[at].2 = Some(sum);
        }
        let long = hypot(sum);
        if long > 1e-12 { sum.map(|v| v / long) } else { own.unwrap_or([0.0, 1.0, 0.0]) }
    }
    fn corners(&mut self, t: usize) {
        // some files write colours from 0 to 255
        let ((corners, batch), full) = (self.all[t], if self.brightest > 1.5 { 1.0 / 255.0 } else { 1.0 });
        for [point, uv, nor] in corners {
            let (pos, tint) = (self.pos[point as usize], self.tint[point as usize].map(|v| v * full));
            for (k, v) in pos.into_iter().enumerate() {
                if v < self.low[k] {
                    self.low[k] = v;
                }
                if v > self.high[k] {
                    self.high[k] = v;
                }
            }
            let nor = self.nor(nor).unwrap_or_else(|| self.smooth(t, point));
            let uv = self.uv.get(uv as usize).copied().unwrap_or_default();
            let b = &mut self.batches[batch as usize];
            if b.corners.is_empty() {
                b.corners.reserve_exact(b.triangles * 24);
                b.tints.reserve_exact(b.triangles * 9);
            }
            b.corners.extend([pos[0], pos[1], pos[2], nor[0], nor[1], nor[2], uv[0], uv[1]].map(|v| v as f32));
            b.tints.extend(tint.map(|v| v as f32));
            b.tinted |= tint.iter().any(|&v| v < 0.995);
        }
    }
}
