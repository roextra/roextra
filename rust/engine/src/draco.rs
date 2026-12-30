//! Unpacks the surface in a mesh of version 7. It is a Draco stream (google.github.io/draco/spec), and here are the parts of that format Roblox uses: triangles one after the other,
//! and for the corners plain numbers, whole numbers, or numbers rounded to steps. Any other stream is an error here, and Google's own decoder gets it.
use crate::bytes::Bytes;
use crate::desk::Bad;
use crate::mesh::{Caps, Mesh};

const OTHER: Bad = "Broken mesh: Draco";

/// A number in as few bytes as it needs, seven bits in each.
fn short(r: &mut Bytes) -> Result<u32, Bad> {
    let mut all = 0;
    for at in (0..35).step_by(7) {
        let b = r.u8()?;
        all |= u32::from(b & 127) << at;
        if b < 128 {
            return Ok(all);
        }
    }
    Err(OTHER)
}

/// Symbols that take the less room the more often they come (rANS): one large number, read from the end of its bytes to the front.
struct Symbols<'a> {
    b: &'a [u8],
    state: u32,
    /// How many bits of `state` tell the next symbol.
    bits: u32,
    /// For each value of these bits the symbol, how many values it has, and which of them this is.
    all: Vec<[u32; 3]>,
}
impl<'a> Symbols<'a> {
    /// `long`: bits of the largest symbol.
    fn new(r: &mut Bytes<'a>, long: u32) -> Result<Self, Bad> {
        let (many, bits) = (short(r)?, (long * 3 / 2).clamp(12, 20));
        let (mut all, mut symbol) = (vec![[0; 3]; 1 << bits], 0);
        let mut free = all.iter_mut();
        while symbol < many {
            let b = u32::from(r.u8()?);
            // the last two bits: how many bytes the number goes on for, or 3 for a run of symbols that never come
            if b & 3 == 3 {
                symbol += (b >> 2) + 1;
                continue;
            }
            let mut often = b >> 2;
            for k in 0..b & 3 {
                often |= u32::from(r.u8()?) << (k * 8 + 6);
            }
            for i in 0..often {
                *free.next().ok_or(OTHER)? = [symbol, often, i];
            }
            symbol += 1;
        }
        if symbol != many || free.next().is_some() {
            return Err(OTHER);
        }
        let n = short(r)? as usize;
        let b = r.take(n)?;
        // the number begins with its last one to four bytes; two bits say how many
        let from = n.checked_sub(b.last().map_or(1, |b| usize::from(b >> 6) + 1)).ok_or(OTHER)?;
        let first = b[from..].iter().rev().fold(0, |all, &b| all << 8 | u32::from(b)) & ((1 << (8 * (n - from) - 2)) - 1);
        let state = first + (4 << bits);
        if state >= 1024 << bits {
            return Err(OTHER);
        }
        Ok(Self { b: &b[..from], state, bits, all })
    }
    #[inline]
    fn next(&mut self) -> u32 {
        while self.state < 4 << self.bits
            && let Some((&last, b)) = self.b.split_last()
        {
            (self.state, self.b) = (self.state << 8 | u32::from(last), b);
        }
        let [symbol, often, i] = self.all[self.state as usize & (self.all.len() - 1)];
        self.state = often * (self.state >> self.bits) + i;
        symbol
    }
}
/// `n` numbers, `wide` for each corner.
fn numbers(r: &mut Bytes, n: usize, wide: usize) -> Result<Vec<u32>, Bad> {
    let way = r.u8()?;
    if way == 1 {
        let long = r.u8()?.into();
        let mut all = if (1..=18).contains(&long) { Symbols::new(r, long)? } else { return Err(OTHER) };
        return Ok((0..n).map(|_| all.next()).collect());
    }
    if way != 0 {
        return Err(OTHER);
    }
    // for each corner first how many bits its numbers have, then those bits
    let (mut long, mut out) = (Symbols::new(r, 5)?, Vec::with_capacity(n));
    let (b, mut at, mut have, mut bits) = (r.at(r.o).take(r.left())?, 0, 0, 0u64);
    for _ in 0..n / wide {
        let long = long.next();
        if long > 32 {
            return Err(OTHER);
        }
        for _ in 0..wide {
            while have < long {
                bits |= u64::from(*b.get(at).ok_or(OTHER)?) << have;
                (at, have) = (at + 1, have + 8);
            }
            out.push((bits & ((1 << long) - 1)) as u32);
            (bits, have) = (bits >> long, have - long);
        }
    }
    r.take(at)?;
    Ok(out)
}

/// What a stream says about each corner.
struct Part {
    id: u32,
    /// What its numbers are (2: a byte, 9: a 32-bit float), and how many each corner has.
    kind: u8,
    wide: usize,
    /// How they are written.
    how: u8,
    /// Whole numbers, or the bytes of floats.
    all: Vec<u32>,
}
const BYTE: u8 = 2;
const FLOAT: u8 = 9;
/// Ways to write numbers: as they are, whole ones, and rounded to steps.
const PLAIN: u8 = 0;
const WHOLE: u8 = 1;
const STEPS: u8 = 2;

/// Whole numbers, each written as how it differs from that of the corner before, within the smallest and the largest there is.
fn whole(r: &mut Bytes, n: usize, wide: usize) -> Result<Vec<u32>, Bad> {
    // 0: from the one before. 1: a difference that leads beyond the largest goes on from the smallest
    if (r.u8()?, r.u8()?, r.u8()?) != (0, 1, 1) {
        return Err(OTHER);
    }
    let mut all = numbers(r, n * wide, wide)?;
    let (least, most) = (r.u32()?.cast_signed(), r.u32()?.cast_signed());
    let Some(range) = most.checked_sub(least).filter(|&d| (0..i32::MAX).contains(&d)).map(|d| d + 1) else { return Err(OTHER) };
    let mut last = [0; 4];
    for all in all.chunks_exact_mut(wide) {
        for (v, last) in all.iter_mut().zip(&mut last) {
            // the lowest bit is the sign
            let by = (*v >> 1).cast_signed() ^ -(*v & 1).cast_signed();
            let now = (*last).clamp(least, most).wrapping_add(by);
            *last = if now > most {
                now.wrapping_sub(range)
            } else if now < least {
                now.wrapping_add(range)
            } else {
                now
            };
            *v = last.cast_unsigned();
        }
    }
    Ok(all)
}

pub fn surface(b: &[u8], most: &Caps) -> Result<Mesh, Bad> {
    let mut r = Bytes::new(b, 0);
    // version 2.2, a mesh, triangles one after the other, nothing extra
    if r.take(11)? != b"DRACO\x02\x02\x01\0\0\0" {
        return Err(OTHER);
    }
    let (triangles, n) = (short(&mut r)? as usize, short(&mut r)? as usize);
    // no corner may be without a triangle
    if triangles > most.triangles || n > most.corners || n > triangles * 3 {
        return Err(OTHER);
    }
    let idx = match (r.u8()?, n) {
        (1, ..256) => r.take(triangles * 3)?.iter().map(|&i| i.into()).collect(),
        (1, ..65536) => r.take(triangles * 6)?.as_chunks().0.iter().map(|&b| u16::from_le_bytes(b).into()).collect(),
        _ => return Err(OTHER),
    };
    let (1, many @ 1..=8) = (r.u8()?, short(&mut r)?) else { return Err(OTHER) };
    let mut parts = vec![];
    for _ in 0..many {
        // what it is for: a place, a normal, a colour, a place in the picture, or anything
        if r.u8()? > 4 {
            return Err(OTHER);
        }
        let (kind, wide, _) = (r.u8()?, r.u8()?.into(), r.u8()?);
        parts.push(Part { id: short(&mut r)?, kind, wide, how: 0, all: vec![] });
    }
    for part in &mut parts {
        part.how = r.u8()?;
    }
    for p in &mut parts {
        p.all = match (p.how, p.kind, p.wide) {
            (PLAIN, FLOAT, 1..=4) => r.u32s(n * p.wide)?,
            (WHOLE, BYTE, 1..=4) | (STEPS, FLOAT, 1..=4) => whole(&mut r, n, p.wide)?,
            _ => return Err(OTHER),
        };
    }
    for p in parts.iter_mut().filter(|p| p.how == STEPS) {
        let mut least = [0.0; 4];
        for least in &mut least[..p.wide] {
            *least = r.f32()? as f32;
        }
        let (range, bits) = (r.f32()? as f32, r.u8()?);
        if !(1..=30).contains(&bits) {
            return Err(OTHER);
        }
        let step = range / ((1 << bits) - 1) as f32;
        for all in p.all.chunks_exact_mut(p.wide) {
            for (v, least) in all.iter_mut().zip(least) {
                *v = (v.cast_signed() as f32 * step + least).to_bits();
            }
        }
    }
    let mut all = |id: u32, kind: u8, wide: usize| match parts.iter_mut().find(|p| p.id == id) {
        Some(p) if p.kind == kind && p.wide == wide => Ok(std::mem::take(&mut p.all)),
        Some(_) => Err(OTHER),
        None => Ok(vec![]),
    };
    let floats = |all: Vec<u32>| all.into_iter().map(f32::from_bits).collect::<Vec<_>>();
    let or = |all: Vec<f32>, long: usize| if all.is_empty() { vec![0.0; long] } else { all };
    let (pos, nor, uv, mut tan, mut col) = (floats(all(0, FLOAT, 3)?), floats(all(1, FLOAT, 3)?), floats(all(2, FLOAT, 2)?), all(3, BYTE, 4)?, all(4, BYTE, 4)?);
    if pos.is_empty() {
        return Err(OTHER);
    }
    // without any there is nothing to keep
    if tan.iter().all(|&t| t as u8 == 0) {
        tan.clear();
    }
    if col.iter().all(|&c| c as u8 == 255) {
        col.clear();
    }
    let (tan, col) = (tan.into_iter().map(|t| (t as u8).wrapping_sub(127)).collect(), col.into_iter().map(|c| c as u8).collect());
    Ok(Mesh { pos, nor: or(nor, n * 3), uv: or(uv, n * 2), tan, col, idx, ..Mesh::default() })
}
