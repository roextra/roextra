//! Roblox's binary model file (.rbxm): objects class by class, their values column by column, and what hangs on what.
//! Format: rbx-dom's docs/binary.md. The file comes from whoever made the item: every read is checked, and sizes are capped before memory is taken.
use crate::bytes::{Bytes, CUT, Span};
use crate::desk::{Bad, Data, Done, Given};
use crate::surface::Quickly;
use crate::unpack::unpack;
use std::array::from_fn;

/// The most a file may hold, from caps.ts.
pub struct Caps {
    pub bytes: usize,
    pub objects: usize,
    pub values: usize,
    pub depth: usize,
}
/// What the values of a column are; rbxm.ts has the same order. Those from WORDS to LINK are spans, of `words` or (LIST) of `nums`; the others one number each.
pub const WORDS: u32 = 0;
pub const LINK: u32 = 1;
pub const SHARED: u32 = 2;
pub const LIST: u32 = 3;
pub const NUMBER: u32 = 4;
const YES: u32 = 5;
const OBJECT: u32 = 6;
/// No object, no value.
pub const NONE: u32 = u32::MAX;

/// What every object brings and nobody asks for. A movement has up to 30,000 objects.
const IDLE: [&[u8]; 6] = [b"Tags", b"SourceAssetId", b"DefinesCapabilities", b"Capabilities", b"HistoryId", b"UniqueId"];

/// A file as a few long lists. Objects are counted in the order of their groups.
#[derive(Default)]
pub struct Model {
    /// All texts, and everything that is only bytes to us.
    pub words: Vec<u8>,
    /// The name of a class (a span of `words`), and how many objects of it follow.
    pub groups: Vec<[u32; 3]>,
    /// An object, and the one it hangs on; NONE: it is at the top.
    pub hung: Vec<[u32; 2]>,
    /// The group, the name (a span), what the values are, and where they begin.
    pub columns: Vec<[u32; 5]>,
    pub nums: Vec<f64>,
    pub spans: Vec<Span>,
}
/// For JavaScript: the six lists.
pub fn model(given: &mut Given, bytes: f64, objects: f64, values: f64, depth: f64) -> Done {
    let caps = Caps { bytes: bytes as usize, objects: objects as usize, values: values as usize, depth: depth as usize };
    let m = Model::read(&given.u8s(), &caps)?;
    let [groups, hung, columns, spans] = [m.groups.into_flattened(), m.hung.into_flattened(), m.columns.into_flattened(), m.spans.into_flattened()].map(Data::U32);
    Ok(vec![Data::U8(m.words), groups, hung, columns, Data::F64(m.nums), spans])
}
impl Model {
    /// The lists as JavaScript hands them over, in the same order.
    pub fn given(given: &mut Given) -> Self {
        let rows = |v: Vec<u32>| v.as_chunks().0.to_vec();
        Self {
            words: given.u8s(),
            groups: given.u32s().as_chunks().0.to_vec(),
            hung: rows(given.u32s()),
            columns: given.u32s().as_chunks().0.to_vec(),
            nums: given.f64s(),
            spans: rows(given.u32s()),
        }
    }
    pub fn word(&self, [from, len]: Span) -> &[u8] {
        &self.words[from as usize..][..len as usize]
    }
    pub fn read(b: &[u8], most: &Caps) -> Result<Self, Bad> {
        if b.len() > most.bytes {
            return Err("Broken model file: too big");
        }
        let (mut m, mut file, mut chunks, mut total) = (Self::default(), Bytes::new(b, 32), vec![], 0);
        loop {
            // until the END chunk: a file without it was cut off
            let name = file.take(4)?;
            let (packed, size, _) = (file.u32()? as usize, file.u32()? as usize, file.u32()?);
            if name == b"END\0" {
                break;
            }
            let raw = file.take(if packed > 0 { packed } else { size })?;
            if ![b"SSTR", b"INST", b"PROP", b"PRNT"].iter().any(|n| name == *n) {
                continue;
            }
            if size > most.bytes - total {
                return Err("Broken model file: too big");
            }
            total += size;
            let from = m.words.len();
            if packed > 0 {
                unpack(raw, size, &mut m.words)?
            } else {
                m.words.extend(raw)
            }
            chunks.push((name, from, m.words.len()));
        }
        let words = std::mem::take(&mut m.words);
        // the groups by their numbers in the file, the objects by theirs, and the texts that several values share
        let (mut groups, mut all, mut shared, mut later, mut made) = (Quickly::default(), Quickly::default(), vec![], vec![], 0);
        let mut hangs = vec![];
        for (name, from, to) in chunks {
            let mut c = Bytes::new(&words[..to], from);
            match name {
                b"SSTR" => {
                    c.u32()?;
                    for _ in 0..c.u32()? {
                        c.take(16)?;
                        shared.push(c.raw()?);
                    }
                }
                b"INST" => {
                    let (id, [from, len], _, n) = (c.u32()?, c.raw()?, c.u8()?, c.u32()?);
                    if n as usize > most.objects - made {
                        return Err("Broken model file: objects");
                    }
                    all.extend(refs(&mut c, n as usize)?.into_iter().zip(made as u32..));
                    made += n as usize;
                    groups.insert(id, m.groups.len());
                    m.groups.push([from, len, n]);
                    hangs.resize(made, false);
                }
                b"PROP" => later.push(c), // links may point at objects of a later chunk
                _ => {
                    c.u8()?;
                    let n = c.u32()? as usize;
                    for (kid, up) in refs(&mut c, n)?.into_iter().zip(refs(&mut c, n)?) {
                        let Some(&kid) = all.get(&kid) else { continue };
                        if std::mem::replace(&mut hangs[kid as usize], true) {
                            return Err("Broken model file: an object in two places");
                        }
                        m.hung.push([kid, all.get(&up).copied().unwrap_or(NONE)]);
                    }
                }
            }
        }
        let mut set = 0;
        for mut c in later {
            let (group, name) = (groups.get(&c.u32()?), c.raw()?);
            let Some(&group) = group.filter(|_| c.left() > 0) else { continue };
            let n = m.groups[group][2] as usize;
            set += n;
            if set > most.values {
                return Err("Broken model file: values");
            }
            if IDLE.contains(&&words[name[0] as usize..][..name[1] as usize]) {
                continue;
            }
            let kind = c.u8()?;
            let (nums, spans) = (m.nums.len(), m.spans.len());
            if let Some(what) = m.column(&mut c, kind, n, &shared, &all)? {
                m.columns.push([group as u32, name[0], name[1], what, if what <= LIST { spans } else { nums } as u32]);
            }
        }
        m.words = words;
        m.whole(most.depth)?;
        Ok(m)
    }
    /// Every object that hangs somewhere can be reached from the top, in a few steps. One inside itself can't.
    fn whole(&self, depth: usize) -> Result<(), Bad> {
        let tree = Tree::new(self);
        let (mut n, mut level) = (0, tree.roots().to_vec());
        for _ in 0..depth {
            n += level.len();
            level = level.iter().flat_map(|&i| tree.kids(i)).copied().collect();
        }
        match level.len() {
            1.. => Err("Broken model file: too deep"),
            _ if n != self.hung.len() => Err("Broken model file: an object inside itself"),
            _ => Ok(()),
        }
    }
    /// Lists of `n` values with `k` numbers each, laid down by `set`: which number, and where.
    fn lists(&mut self, n: usize, k: usize) -> &mut [f64] {
        let from = self.nums.len();
        self.spans.extend((0..n).map(|i| [(from + i * k) as u32, k as u32]));
        self.nums.resize(from + n * k, 0.0);
        &mut self.nums[from..]
    }
    /// The values of one property for every object of its class. None: a kind we have no use for.
    fn column(&mut self, c: &mut Bytes, kind: u8, n: usize, shared: &[Span], all: &Quickly<i32, u32>) -> Result<Option<u32>, Bad> {
        // so many numbers each, one component after the other
        let many = |m: &mut Self, c: &mut Bytes, k: usize, whole: usize| {
            let out = m.lists(n, k);
            for j in 0..k {
                let v = columns(c, n)?;
                out.iter_mut().skip(j).step_by(k).zip(v).for_each(|(out, v)| *out = if j < whole { turned(v) } else { zig(v).into() });
            }
            Ok::<_, Bad>(Some(LIST))
        };
        let few = |m: &mut Self, c: &mut Bytes, k: Option<usize>| {
            let k = k.filter(|&k| k <= c.left() / 4).ok_or(CUT)?;
            m.spans.push([m.nums.len() as u32, k as u32]);
            for _ in 0..k {
                m.nums.push(c.f32()?);
            }
            Ok::<_, Bad>(())
        };
        match kind {
            0x01 => {
                for _ in 0..n {
                    self.spans.push(c.raw()?);
                }
                return Ok(Some(WORDS));
            }
            0x02 => {
                self.nums.extend(c.take(n)?.iter().map(|&b| f64::from(b.min(1))));
                return Ok(Some(YES));
            }
            0x03 => self.nums.extend(columns(c, n)?.map(|v| f64::from(zig(v)))),
            0x04 => self.nums.extend(columns(c, n)?.map(turned)),
            0x05 => {
                for _ in 0..n {
                    self.nums.push(c.f64()?);
                }
            }
            0x06 => return many(self, c, 2, 1),
            0x0b | 0x12 => self.nums.extend(columns(c, n)?.map(f64::from)),
            0x0c | 0x0e => return many(self, c, 3, 3),
            0x0d => return many(self, c, 2, 2),
            0x10 => return self.cframes(c, n),
            0x13 => {
                self.nums.extend(refs(c, n)?.iter().map(|r| all.get(r).map_or(-1.0, |&i| i.into())));
                return Ok(Some(OBJECT));
            }
            0x15..=0x17 => {
                for _ in 0..n {
                    let k = match kind {
                        0x15 => (c.u32()? as usize).checked_mul(3),
                        0x16 => (c.u32()? as usize).checked_mul(5),
                        _ => Some(2),
                    };
                    few(self, c, k)?;
                }
                return Ok(Some(LIST));
            }
            0x18 => return many(self, c, 4, 4),
            0x1a => {
                let b = c.take(n * 3)?;
                let out = self.lists(n, 3);
                (0..n * 3).for_each(|i| out[i] = f64::from(b[i % 3 * n + i / 3]) / 255.0);
                return Ok(Some(LIST));
            }
            0x1b => {
                let b = c.take(n * 8)?;
                self.nums.extend((0..n).map(|i| {
                    let v = u64::from_be_bytes(from_fn(|k| b[k * n + i]));
                    ((v >> 1) as i64 ^ -((v & 1) as i64)) as f64
                }));
            }
            0x1c => {
                self.spans.extend(columns(c, n)?.map(|i| shared.get(i as usize).copied().unwrap_or([NONE, 0])));
                return Ok(Some(SHARED));
            }
            0x1e => {
                c.u8()?;
                let from = self.spans.len();
                self.cframes(c, n)?;
                c.u8()?;
                for i in 0..n {
                    if c.u8()? == 0 {
                        self.spans[from + i] = [NONE, 0];
                    }
                }
                return Ok(Some(LIST));
            }
            0x22 => {
                let from: Vec<_> = columns(c, n)?.map(zig).collect();
                let many = c.u32()? as usize;
                if many > c.left() / 4 {
                    return Err(CUT);
                }
                let links = (0..many).map(|_| c.raw()).collect::<Result<Vec<_>, _>>()?;
                let mut links = links.into_iter();
                self.spans.extend(from.iter().map(|&s| if s == 1 { links.next().unwrap_or([0, 0]) } else { [0, 0] }));
                return Ok(Some(LINK));
            }
            _ => return Ok(None),
        }
        Ok(Some(NUMBER))
    }
    /// Places with their turns: first all turns, then all x, all y and all z.
    fn cframes(&mut self, c: &mut Bytes, n: usize) -> Result<Option<u32>, Bad> {
        let out = self.lists(n, 12);
        for out in out.as_chunks_mut::<12>().0 {
            let turn = match c.u8()? {
                0 => {
                    let mut turn = [0.0; 9];
                    for v in &mut turn {
                        *v = c.f32()?;
                    }
                    turn
                }
                id => quarter(id).ok_or("Broken model file: turn")?,
            };
            out[3..].copy_from_slice(&turn);
        }
        for k in 0..3 {
            columns(c, n)?.zip(out.as_chunks_mut::<12>().0).for_each(|(v, out)| out[k] = turned(v));
        }
        Ok(Some(LIST))
    }
}
/// All first bytes, then all second ones ...
fn columns<'a>(c: &mut Bytes<'a>, n: usize) -> Result<impl Iterator<Item = u32> + use<'a>, Bad> {
    let b = c.take(n.checked_mul(4).ok_or(CUT)?)?;
    let [p, q, r, s] = from_fn(|k| &b[k * n..][..n]);
    Ok(p.iter().zip(q).zip(r).zip(s).map(|(((p, q), r), s)| u32::from_be_bytes([*p, *q, *r, *s])))
}
/// Roblox keeps a float's sign in its last bit.
fn turned(v: u32) -> f64 {
    f32::from_bits(v.rotate_right(1)).into()
}
fn zig(v: u32) -> i32 {
    (v >> 1).cast_signed() ^ -(v & 1).cast_signed()
}
/// Numbers of objects: each says how far it is from the one before.
fn refs(c: &mut Bytes, n: usize) -> Result<Vec<i32>, Bad> {
    let mut sum = 0i32;
    Ok(columns(c, n)?
        .map(|v| {
            sum = sum.wrapping_add(zig(v));
            sum
        })
        .collect())
}
/// The 24 turns that have a number of their own: Y, then X, then Z, in quarter turns.
fn quarter(id: u8) -> Option<[f64; 9]> {
    let (x, y, z) = match id {
        2 => (0, 0, 0),
        3 => (1, 0, 0),
        5 => (0, 2, 2),
        6 => (-1, 0, 0),
        7 => (0, 2, 1),
        9 => (0, 1, 1),
        10 => (0, 0, 1),
        12 => (0, -1, 1),
        13 => (-1, -1, 0),
        14 => (0, -1, 0),
        16 => (1, -1, 0),
        17 => (0, 1, 2),
        20 => (0, 2, 0),
        21 => (-1, 2, 0),
        23 => (0, 0, 2),
        24 => (1, 2, 0),
        25 => (0, 0, -1),
        27 => (0, -1, -1),
        28 => (0, 2, -1),
        30 => (0, 1, -1),
        31 => (1, 1, 0),
        32 => (0, 1, 0),
        34 => (-1, 1, 0),
        35 => (0, -1, 2),
        _ => return None,
    };
    let (c, s) = (|n: i32| [1.0, 0.0, -1.0, 0.0][(n & 3) as usize], |n: i32| [0.0, 1.0, 0.0, -1.0][(n & 3) as usize]);
    let (cx, sx, cy, sy, cz, sz): (f64, f64, f64, f64, f64, f64) = (c(x), s(x), c(y), s(y), c(z), s(z));
    Some([cy * cz + sy * sx * sz, -cy * sz + sy * sx * cz, sy * cx, cx * sz, cx * cz, -sx, -sy * cz + cy * sx * sz, sy * sz + cy * sx * cz, cy * cx])
}

/// What hangs on each object, in the order of the file.
pub struct Tree {
    /// Where the kids of each object begin; after the last object those at the top.
    from: Vec<u32>,
    kids: Vec<u32>,
}
impl Tree {
    pub fn new(m: &Model) -> Self {
        let n: usize = m.groups.iter().map(|g| g[2] as usize).sum();
        let up = |up: u32| (up as usize).min(n);
        let (mut from, mut kids) = (vec![0u32; n + 2], vec![0; m.hung.len()]);
        m.hung.iter().for_each(|h| from[up(h[1]) + 1] += 1);
        (1..from.len()).for_each(|i| from[i] += from[i - 1]);
        let mut next = from.clone();
        for &[kid, on] in &m.hung {
            let next = &mut next[up(on)];
            kids[*next as usize] = kid;
            *next += 1;
        }
        Self { from, kids }
    }
    pub fn kids(&self, i: u32) -> &[u32] {
        let i = i as usize;
        &self.kids[self.from[i] as usize..self.from[i + 1] as usize]
    }
    pub fn roots(&self) -> &[u32] {
        self.kids(self.from.len() as u32 - 2)
    }
    /// These objects and everything in them, each before what hangs on it.
    pub fn within<'a>(&'a self, roots: &[u32]) -> impl Iterator<Item = u32> + use<'a> {
        let mut todo: Vec<u32> = roots.iter().rev().copied().collect();
        std::iter::from_fn(move || {
            let i = todo.pop()?;
            todo.extend(self.kids(i).iter().rev());
            Some(i)
        })
    }
}
