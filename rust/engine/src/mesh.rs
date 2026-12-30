//! Roblox's mesh files, versions 1.00 to 7.00 ("Roblox FileMesh format", devforum.roblox.com/t/326114): corners, triangles, bones, and how a face moves.
use crate::bytes::{Bytes, CUT, text};
use crate::desk::{Bad, Data, Done, Given};
use crate::draco;
use crate::js::{number, short};
use crate::surface::Quickly;
use std::collections::hash_map::Entry;

/// The most a mesh may hold, from caps.ts.
pub struct Caps {
    pub corners: usize,
    pub triangles: usize,
    bones: usize,
    subsets: usize,
    face: u64,
}
const MANY: Bad = "Broken mesh: too many triangles";
const CORNERS: Bad = "Broken mesh: too many corners";
const FACE: Bad = "Broken mesh: face data";

#[derive(Default)]
pub struct Mesh {
    pub pos: Vec<f32>,
    pub nor: Vec<f32>,
    pub uv: Vec<f32>,
    /// Four for each corner, or none. The tangents are signed bytes.
    pub tan: Vec<u8>,
    pub col: Vec<u8>,
    pub idx: Vec<u32>,
    /// Names one after the other, and where each ends. The bone above (none: the highest number), and where it is: a place and a turn.
    pub names: Vec<u8>,
    pub ends: Vec<u32>,
    pub up: Vec<u32>,
    pub at: Vec<f64>,
    /// Four bones for each corner and how much each counts, or none.
    pub joint: Vec<u16>,
    pub weight: Vec<u8>,
    pub face: Option<Face>,
}
/// How far each bone of a face goes and turns for each control, and for pairs and triples of controls together: six numbers for each bone.
pub struct Face {
    /// First of the bones, then of the controls; where each ends.
    names: Vec<u8>,
    ends: Vec<u32>,
    /// Bones, controls, pairs, triples.
    counts: [u32; 4],
    /// The pairs and triples.
    groups: Vec<u32>,
    by: Vec<f32>,
}

/// Version 1: text, every triangle with its three corners written out as [place][normal][place in the picture].
fn written(b: &[u8], scale: f64, most: &Caps) -> Result<Mesh, Bad> {
    let from = b.iter().position(|&c| c == b'[').ok_or("Broken mesh: no corners")?;
    // the file says how many it has
    let said = b[..from].split(|&c| c == 11 || c.is_ascii_whitespace()).rfind(|w| !w.is_empty()).and_then(number).unwrap_or(0.0);
    if said <= 0.0 || said.fract() > 0.0 {
        return Err("Broken mesh: no corners");
    }
    if said > most.triangles as f64 {
        return Err(MANY);
    }
    let (count, mut rest, mut m) = (said as usize * 3, &b[from..], Mesh::default());
    // the same corner is written again for every triangle that uses it
    let mut seen = Quickly::with_capacity_and_hasher(count / 4, Default::default());
    m.idx.reserve_exact(count);
    for _ in 0..count {
        let mut v = [0.0; 9];
        for v in &mut v {
            *v = next(&mut rest).ok_or("Broken mesh: cut off")?;
        }
        let new = seen.len();
        let at = match seen.entry(std::array::from_fn::<_, 8, _>(|k| (v[k] + 0.0).to_bits())) {
            Entry::Occupied(at) => *at.get(),
            Entry::Vacant(at) if new < most.corners => {
                m.pos.extend([v[0] * scale, v[1] * scale, v[2] * scale].map(|v| v as f32));
                m.nor.extend([v[3], v[4], v[5]].map(|v| v as f32));
                m.uv.extend([v[6], 1.0 - v[7]].map(|v| v as f32));
                *at.insert(new as u32)
            }
            Entry::Vacant(_) => return Err(CORNERS),
        };
        m.idx.push(at);
    }
    // another corner after the last
    if (0..9).all(|_| next(&mut rest).is_some()) {
        return Err("Broken mesh: cut off");
    }
    Ok(m)
}
/// The next number in a text. What can't be one, or is endless, counts as 0.
fn next(rest: &mut &[u8]) -> Option<f64> {
    let b = *rest;
    let digit = |i: usize| b.get(i).is_some_and(u8::is_ascii_digit);
    let word = |i: usize, w: &[u8]| b.get(i..i + 3).is_some_and(|b| b.eq_ignore_ascii_case(w));
    for i in 0..b.len() {
        let on = i + usize::from(b[i] == b'-');
        if digit(on) || b.get(on) == Some(&b'.') && digit(on + 1) {
            let (v, to) = short(&b[on..]);
            if !matches!(b.get(on + to), Some(b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-')) {
                *rest = &b[on + to..];
                return Some(if on > i { -v } else { v });
            }
            let long = b[on..].iter().position(|c| !matches!(c, b'0'..=b'9' | b'.' | b'e' | b'E' | b'+' | b'-')).unwrap_or(b.len() - on);
            *rest = &b[on + long..];
            return Some(number(&b[i..on + long]).unwrap_or(0.0));
        }
        if word(on, b"inf") || word(i, b"nan") {
            *rest = &b[on + 3..];
            return Some(0.0);
        }
    }
    *rest = &[];
    None
}
/// `n` corners of `size` bytes: place, normal, place in the picture, tangent and (with 40) colour.
fn corners(r: &mut Bytes, n: u32, size: usize, most: &Caps) -> Result<Mesh, Bad> {
    if size != 36 && size != 40 {
        return Err("Broken mesh: corner size");
    }
    if n as usize > most.corners {
        return Err("Broken mesh: cut off or too much");
    }
    let n = n as usize;
    let b = r.take(n * size)?;
    let (mut pos, mut nor, mut uv, mut tan, mut col) = (vec![[0.0; 3]; n], vec![[0.0; 3]; n], vec![[0.0; 2]; n], vec![[0; 4]; n], vec![[255; 4]; n]);
    for (i, b) in b.chunks_exact(size).enumerate() {
        let v = b.as_chunks::<4>().0;
        let float = |k: usize| f32::from_le_bytes(v[k]);
        (pos[i], nor[i], uv[i], tan[i]) = ([0, 1, 2].map(float), [3, 4, 5].map(float), [6, 7].map(float), v[8]);
        if let Some(v) = v.get(9) {
            col[i] = *v;
        }
    }
    let mut m = Mesh { pos: pos.into_flattened(), nor: nor.into_flattened(), uv: uv.into_flattened(), ..Mesh::default() };
    // without any there is nothing to keep
    if tan.iter().any(|t| *t != [0; 4]) {
        m.tan = tan.as_flattened().iter().map(|t| t.wrapping_sub(127)).collect();
    }
    if col.iter().any(|c| *c != [255; 4]) {
        m.col = col.into_flattened();
    }
    Ok(m)
}
fn faces(r: &mut Bytes, n: u32, most: &Caps) -> Result<Vec<u32>, Bad> {
    if n as usize > most.triangles {
        return Err(MANY);
    }
    r.u32s(n as usize * 3)
}
/// The parts of a file that say how the bones move the corners: which four move each and how much, the bones, their names, and the groups of corners with a list of 26 bones each.
struct Skin<'a> {
    by: Option<&'a [u8]>,
    bones: &'a [u8],
    names: &'a [u8],
    parts: &'a [u8],
}
impl Mesh {
    fn skin(&mut self, s: &Skin, most: &Caps) -> Result<(), Bad> {
        if s.bones.len() > most.bones * 60 || s.parts.len() > most.subsets * 72 {
            return Err("Broken mesh: too many bones");
        }
        let (bones, n) = (s.bones.as_chunks::<60>().0, self.pos.len() / 3);
        for bone in bones {
            let mut r = Bytes::new(bone, 0);
            let (at, up, _, _) = (r.u32()? as usize, r.u16()?, r.u16()?, r.f32()?);
            let name = s.names.get(at..).unwrap_or(&[]);
            let name = name.iter().take(100).position(|&c| c == 0).map_or(&name[..name.len().min(100)], |end| &name[..end]);
            self.names.extend(text(name).as_bytes());
            self.ends.push(self.names.len() as u32);
            self.up.push(if up == u16::MAX { u32::MAX } else { up.into() });
            let mut turn = [0.0; 9];
            for v in &mut turn {
                *v = r.f32()?;
            }
            self.at.extend([r.f32()?, r.f32()?, r.f32()?]);
            self.at.extend(turn);
        }
        let Some(by) = s.by.filter(|_| !bones.is_empty()) else { return Ok(()) };
        (self.joint, self.weight) = (vec![0; n * 4], vec![0; n * 4]);
        for part in s.parts.as_chunks::<72>().0 {
            let mut r = Bytes::new(part, 8);
            let (from, many) = (r.u32()? as usize, r.u32()? as usize);
            let to = from.saturating_add(many).min(n);
            let bone = |k: u8| part[20..].as_chunks::<2>().0.get(usize::from(k)).map_or(u16::MAX, |b| u16::from_le_bytes(*b));
            for (i, by) in by.as_chunks::<8>().0.iter().enumerate().take(to).skip(from) {
                for k in 0..4 {
                    let (weight, bone) = (by[4 + k], bone(by[k]));
                    if weight > 0 && usize::from(bone) < bones.len() {
                        (self.joint[i * 4 + k], self.weight[i * 4 + k]) = (bone, weight);
                    }
                }
            }
        }
        Ok(())
    }
    /// Only the finest level of detail. `lods`: where each begins.
    fn finest(&mut self, lods: &[u32]) {
        if let [from, to, ..] = *lods
            && to > from
            && to as usize <= self.idx.len() / 3
        {
            self.idx = self.idx[from as usize * 3..to as usize * 3].to_vec();
        }
    }
}
/// Tells apart what is written one after the other with a zero between.
fn names(b: &[u8], names: &mut Vec<u8>, ends: &mut Vec<u32>) -> u32 {
    let from = ends.len();
    for name in text(b).split('\0').filter(|n| !n.is_empty()) {
        names.extend(name.as_bytes());
        ends.push(names.len() as u32);
    }
    (ends.len() - from) as u32
}
fn face(b: &[u8], most: &Caps) -> Result<Option<Face>, Bad> {
    if b.len() < 24 {
        return Ok(None);
    }
    let mut r = Bytes::new(b, 0);
    let (bones, controls, low, high, two, three) = (r.u32()?, r.u32()?, r.u32()?, r.u32()?, r.u32()?, r.u32()?);
    if high > 0 {
        return Err(CUT);
    }
    let (mut all, mut ends) = (vec![], vec![]);
    let bones = names(r.take(bones as usize)?, &mut all, &mut ends);
    let controls = names(r.take(controls as usize)?, &mut all, &mut ends);
    let mut q = Bytes::new(r.take(low as usize)?, 0);
    let (two, three) = (r.take(two as usize)?.as_chunks::<4>().0, r.take(three as usize)?.as_chunks::<6>().0);
    let counts = [bones, controls, two.len() as u32, three.len() as u32];
    let (poses, wide) = (counts[1] as usize + two.len() + three.len(), bones as usize);
    if poses as u64 * wide.max(1) as u64 > most.face {
        return Err(FACE);
    }
    let groups = two.as_flattened().as_chunks::<2>().0.iter().chain(three.as_flattened().as_chunks::<2>().0).map(|b| u16::from_le_bytes(*b).into()).collect();
    let mut by = vec![0.0; poses * wide * 6];
    for k in 0..6 {
        let (kind, rows, cols) = (q.u16()?, q.u32()?, q.u32()?);
        if u64::from(rows.max(1)) * u64::from(cols.max(1)) > most.face {
            return Err(FACE);
        }
        let low = if kind == 2 { q.f32()? } else { 0.0 };
        let step = if kind == 2 { (q.f32()? - low) / 65535.0 } else { 0.0 };
        for i in 0..rows as usize {
            for j in 0..cols as usize {
                let v = if kind == 2 { low + f64::from(q.u16()?) * step } else { q.f32()? };
                if j < poses && i < wide && v.abs() <= 1000.0 {
                    by[(j * wide + i) * 6 + k] = v as f32;
                }
            }
        }
    }
    Ok(Some(Face { names: all, ends, counts, groups, by }))
}

/// The versions with one head in front. Gives the mesh, and how its bones move it.
fn headed(r: &mut Bytes, version: f64, most: &Caps) -> Result<Mesh, Bad> {
    let (from, head) = (r.o, r.u16()? as usize);
    if version < 4.0 {
        let (size, _) = (r.u8()?, r.u8()?);
        let lods = if version >= 3.0 { (r.u16()?, r.u16()?).1 } else { 0 };
        let (n, triangles) = (r.u32()?, r.u32()?);
        *r = r.at(from + head);
        let mut m = corners(r, n, size.into(), most)?;
        m.idx = faces(r, triangles, most)?;
        m.finest(&r.u32s(lods.into())?);
        return Ok(m);
    }
    r.u16()?;
    let (n, triangles, lods, bones, names, parts, _) = (r.u32()?, r.u32()?, r.u16()?, r.u16()?, r.u32()?, r.u16()?, r.u16()?);
    let long = if version >= 5.0 { (r.u32()?, r.u32()?).1 } else { 0 };
    *r = r.at(from + head);
    let mut m = corners(r, n, 40, most)?;
    let by = if bones > 0 { Some(r.take(n as usize * 8)?) } else { None };
    m.idx = faces(r, triangles, most)?;
    m.finest(&r.u32s(lods.into())?);
    m.skin(&Skin { by, bones: r.take(usize::from(bones) * 60)?, names: r.take(names as usize)?, parts: r.take(usize::from(parts) * 72)? }, most)?;
    if long > 0 {
        m.face = face(r.take(long as usize)?, most)?;
    }
    Ok(m)
}
/// The versions of named parts. `core`: the surface when Draco packed it and it has been unpacked already. Without it the packed bytes are the error.
fn parted<'a>(r: &mut Bytes<'a>, core: Option<Mesh>, most: &Caps) -> Result<Result<Mesh, &'a [u8]>, Bad> {
    let (mut surface, mut lods, mut skin, mut moves) = (None, vec![], None, None);
    while r.left() >= 16 {
        let (name, kind, long) = (r.take(8)?, r.u32()?, r.u32()?);
        let name = &name[..name.iter().rposition(|c| !b"\0 ".contains(c)).map_or(0, |last| last + 1)];
        let mut c = Bytes::new(r.take(long as usize)?, 0);
        match name {
            b"COREMESH" => surface = Some((kind, c)),
            b"LODS" => {
                let (_, _, n) = (c.u16()?, c.u8()?, c.u32()?);
                lods = c.u32s(n.min(64) as usize)?;
            }
            b"SKINNING" => {
                let many = |c: &mut Bytes<'a>, size: usize| (c.u32()? as usize).checked_mul(size).ok_or(CUT).and_then(|n| c.take(n));
                skin = Some(Skin { by: Some(many(&mut c, 8)?), bones: many(&mut c, 60)?, names: many(&mut c, 1)?, parts: many(&mut c, 72)? });
            }
            b"FACS" => {
                let n = c.u32()?;
                moves = Some(c.take(n as usize)?);
            }
            _ => {}
        }
    }
    let mut m = match (surface.ok_or("Broken mesh: no surface")?, core) {
        ((1, mut c), _) => {
            let n = c.u32()?;
            let mut m = corners(&mut c, n, 40, most)?;
            let n = c.u32()?;
            m.idx = faces(&mut c, n, most)?;
            m
        }
        ((2, _), Some(core)) => core,
        ((2, mut c), None) => {
            let n = c.u32()?;
            let packed = c.take(n as usize)?;
            match draco::surface(packed, most) {
                Ok(m) => m,
                Err(_) => return Ok(Err(packed)),
            }
        }
        _ => return Err("Broken mesh: another way to pack it"),
    };
    m.finest(&lods);
    if let Some(skin) = skin {
        m.skin(&skin, most)?;
    }
    if let Some(moves) = moves {
        m.face = face(moves, most)?;
    }
    Ok(Ok(m))
}

/// Reads a mesh. Takes the file and, when Draco packed its surface, that surface: places, normals, places in the picture, tangents, colours, triangles.
/// Gives only the packed bytes when it needs that surface, else the lists of `Mesh` one after the other and, for a face that moves, those of `Face`.
pub fn mesh(given: &mut Given, version: f64, corners: f64, triangles: f64, bones: f64, subsets: f64, face: f64) -> Done {
    let most = Caps { corners: corners as usize, triangles: triangles as usize, bones: bones as usize, subsets: subsets as usize, face: face as u64 };
    let b = given.u8s();
    let core = (given.many() > 0).then(|| Mesh {
        pos: given.f32s(),
        nor: given.f32s(),
        uv: given.f32s(),
        tan: given.u8s(),
        col: given.u8s(),
        idx: given.u32s(),
        ..Mesh::default()
    });
    let mut m = if version < 2.0 {
        written(&b, if version == 1.0 { 0.5 } else { 1.0 }, &most)?
    } else {
        let mut r = Bytes::new(&b, 0);
        while r.u8()? != b'\n' {
            if r.o > 40 {
                return Err("Broken mesh: header");
            }
        }
        if version < 6.0 {
            headed(&mut r, version, &most)?
        } else {
            match parted(&mut r, core, &most)? {
                Ok(m) => m,
                Err(packed) => return Ok(vec![Data::U8(packed.to_vec())]),
            }
        }
    };
    // every triangle uses corners that exist, and no place is endless
    let n = m.pos.len() / 3;
    if n == 0 || m.idx.is_empty() {
        return Err("Broken mesh: empty");
    }
    if m.idx.iter().any(|&i| i as usize >= n) {
        return Err("Broken mesh: triangle");
    }
    m.pos.iter_mut().filter(|v| !v.is_finite()).for_each(|v| *v = 0.0);
    let mut out = vec![
        Data::F32(m.pos),
        Data::F32(m.nor),
        Data::F32(m.uv),
        Data::U8(m.tan),
        Data::U8(m.col),
        Data::U32(m.idx),
        Data::U8(m.names),
        Data::U32(m.ends),
        Data::U32(m.up),
        Data::F64(m.at),
    ];
    out.extend([Data::U16(m.joint), Data::U8(m.weight)]);
    if let Some(f) = m.face {
        out.extend([Data::U8(f.names), Data::U32(f.ends), Data::U32(f.counts.into()), Data::U32(f.groups), Data::F32(f.by)]);
    }
    Ok(out)
}
