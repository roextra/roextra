//! Unpacks the two ways Roblox packs a part of a model file: LZ4 and Zstandard.
use crate::desk::Bad;

const LZ4: Bad = "Broken model file: LZ4";
const ZSTD: Bad = "Broken Zstandard data";

/// Puts what `src` holds behind what is in `out` already: `size` bytes, neither more nor less.
pub fn unpack(src: &[u8], size: usize, out: &mut Vec<u8>) -> Result<(), Bad> {
    let (from, zstandard) = (out.len(), src.starts_with(&[0x28, 0xb5, 0x2f, 0xfd]));
    if !zstandard && size as u64 > src.len() as u64 * 255 + 64 {
        return Err("Broken model file: size");
    }
    out.resize(from + size, 0);
    let out = &mut out[from..];
    if zstandard { zstd(src, out) } else { lz4(src, out) }
}
/// Repeats what lies `back` before `o`. It may run into itself: then it repeats that too.
fn repeat(out: &mut [u8], o: usize, back: usize, len: usize) {
    if back >= len {
        out.copy_within(o - back..o - back + len, o);
    } else {
        for i in o..o + len {
            out[i] = out[i - back];
        }
    }
}

/// One LZ4 block (https://github.com/lz4/lz4/blob/dev/doc/lz4_Block_format.md).
fn lz4(src: &[u8], out: &mut [u8]) -> Result<(), Bad> {
    let (mut i, mut o) = (0, 0);
    let more = |i: &mut usize, mut n: usize| {
        if n == 15 {
            loop {
                let b = *src.get(*i).ok_or(LZ4)?;
                *i += 1;
                n += usize::from(b);
                if b < 255 {
                    break;
                }
            }
        }
        Ok(n)
    };
    while i < src.len() {
        let token = usize::from(src[i]);
        i += 1;
        let plain = more(&mut i, token >> 4)?;
        if plain > src.len() - i || plain > out.len() - o {
            return Err(LZ4);
        }
        out[o..o + plain].copy_from_slice(&src[i..i + plain]);
        (i, o) = (i + plain, o + plain);
        if i == src.len() {
            break;
        }
        let back = usize::from(u16::from_le_bytes(*src[i..].first_chunk().ok_or(LZ4)?));
        i += 2;
        let len = more(&mut i, token & 15)? + 4;
        if back == 0 || back > o || len > out.len() - o {
            return Err(LZ4);
        }
        repeat(out, o, back, len);
        o += len;
    }
    if o == out.len() { Ok(()) } else { Err(LZ4) }
}

/// Bits read from the end to the start, as Huffman and FSE streams are written. Before the start there are zeros.
struct Back<'a> {
    b: &'a [u8],
    at: i64,
}
impl<'a> Back<'a> {
    fn new(b: &'a [u8]) -> Result<Self, Bad> {
        let last = *b.last().filter(|&&last| last > 0).ok_or(ZSTD)?;
        Ok(Self { b, at: b.len() as i64 * 8 - 8 + i64::from(last.ilog2()) })
    }
    /// At most 32.
    fn bits(&mut self, n: u32) -> usize {
        self.at -= i64::from(n);
        let low = self.at.min(0).unsigned_abs() as u32; // so many of them lie before the start
        if n <= low {
            return 0;
        }
        let at = self.at.max(0) as usize;
        let rest = &self.b[at / 8..];
        let mut eight = [0; 8];
        let have = rest.len().min(8);
        eight[..have].copy_from_slice(&rest[..have]);
        ((u64::from_le_bytes(eight) >> (at % 8) & ((1 << (n - low)) - 1)) << low) as usize
    }
}
/// A step of a table of states: what it stands for, how many bits come next, and what they are added to.
type Step = (u8, u8, u16);
#[derive(Clone)]
struct Table {
    log: u32,
    steps: Vec<Step>,
}
impl Table {
    /// From how often each symbol comes. -1: less than once.
    fn new(p: &[i32], log: u32) -> Result<Self, Bad> {
        let size = 1usize << log;
        let (mut steps, mut high, mut at) = (vec![(0, 0, 0); size], size, 0);
        for (s, _) in p.iter().enumerate().filter(|(_, n)| **n < 0) {
            high = high.checked_sub(1).ok_or(ZSTD)?;
            steps[high].0 = s as u8;
        }
        for (s, &n) in p.iter().enumerate() {
            for _ in 0..n {
                steps[at].0 = s as u8;
                loop {
                    at = (at + (size >> 1) + (size >> 3) + 3) & (size - 1);
                    if at < high {
                        break;
                    }
                }
            }
        }
        if at > 0 {
            return Err(ZSTD);
        }
        let mut next: Vec<u32> = p.iter().map(|n| n.unsigned_abs()).collect();
        for step in &mut steps {
            let n = &mut next[usize::from(step.0)];
            let bits = log - n.ilog2();
            (step.1, step.2) = (bits as u8, ((*n << bits) - size as u32) as u16);
            *n += 1;
        }
        Ok(Self { log, steps })
    }
    /// Its written form: gives the table and the bytes it took.
    fn read(b: &[u8], most: u32) -> Result<(Self, usize), Bad> {
        let mut at = 0;
        let mut bits = |n: u32| {
            let one = |i: usize| b.get(at / 8 + i).copied().map(u32::from);
            let v = one(0).ok_or(ZSTD)? | one(1).unwrap_or(0) << 8 | one(2).unwrap_or(0) << 16;
            let v = v >> (at % 8) & ((1 << n) - 1);
            at += n as usize;
            Ok::<_, Bad>(v as i32)
        };
        let (log, mut p) = (bits(4)? as u32 + 5, vec![]);
        if log > most {
            return Err(ZSTD);
        }
        let mut left = (1i32 << log) + 1;
        while left > 1 {
            let n = left.ilog2() + 1;
            let (half, low) = (1 << (n - 1), (1 << n) - 1 - left);
            let mut v = bits(n - 1)?;
            if v >= low {
                v += bits(1)? << (n - 1);
                if v >= half {
                    v -= low;
                }
            }
            p.push(v - 1);
            left -= (v - 1).abs();
            let mut zeros = if v == 1 { 3 } else { 0 };
            while zeros == 3 && p.len() <= 256 {
                zeros = bits(2)?;
                p.resize(p.len() + zeros as usize, 0);
            }
            if left < 1 || p.len() > 256 {
                return Err(ZSTD);
            }
        }
        Ok((Self::new(&p, log)?, at.div_ceil(8)))
    }
}
/// A table for letters: for each next few bits the letter, and how many of them it takes.
struct Huffman {
    log: u32,
    steps: Vec<(u8, u8)>,
}
impl Huffman {
    fn read(b: &[u8]) -> Result<(Self, usize), Bad> {
        let (&head, rest) = b.split_first().ok_or(ZSTD)?;
        let (head, mut weights) = (usize::from(head), vec![]);
        let used = if head >= 128 {
            let n = head - 127;
            let half = rest.get(..n.div_ceil(2)).ok_or(ZSTD)?;
            weights.extend((0..n).map(|i| if i % 2 > 0 { half[i / 2] & 15 } else { half[i / 2] >> 4 }));
            1 + half.len()
        } else {
            let part = rest.get(..head).ok_or(ZSTD)?;
            let (table, from) = Table::read(part, 6)?;
            let mut r = Back::new(part.get(from..).ok_or(ZSTD)?)?;
            let mut s = [r.bits(table.log), r.bits(table.log)];
            for i in (0..2).cycle() {
                let (sym, bits, base) = table.steps[s[i]];
                weights.push(sym);
                if r.at < i64::from(bits) {
                    weights.push(table.steps[s[1 - i]].0);
                    break;
                }
                s[i] = usize::from(base) + r.bits(bits.into());
                if weights.len() > 255 {
                    return Err(ZSTD);
                }
            }
            1 + head
        };
        // with the last one, which is not written, there are 256 letters at most
        if weights.len() > 255 {
            return Err(ZSTD);
        }
        // the last weight is what is missing to a power of two
        let sum = weights.iter().try_fold(0u32, |n, &w| (w <= 11).then(|| n + (1 << w >> 1))).filter(|&sum| sum > 0).ok_or(ZSTD)?;
        let log = sum.ilog2() + 1;
        let rest = (1 << log) - sum;
        if log > 11 || !rest.is_power_of_two() {
            return Err(ZSTD);
        }
        weights.push(rest.ilog2() as u8 + 1);
        let mut steps = Vec::with_capacity(1 << log);
        for k in 1..=log {
            for (s, _) in weights.iter().enumerate().filter(|(_, w)| u32::from(**w) == k) {
                steps.resize(steps.len() + (1 << (k - 1)), (s as u8, (log + 1 - k) as u8));
            }
        }
        Ok((Self { log, steps }, used))
    }
    fn letters(&self, b: &[u8], out: &mut [u8]) -> Result<(), Bad> {
        let mut r = Back::new(b)?;
        let mut s = r.bits(self.log);
        for out in out {
            let (letter, n) = self.steps[s];
            *out = letter;
            s = (s << n | r.bits(n.into())) & (self.steps.len() - 1);
        }
        Ok(())
    }
}

/// Three tables a copy is written with: how many letters come before it, how far back it goes, how long it is. The usual ones, the most steps each may have (as a power of two), and for the higher
/// symbols of the first and the last what they start at and how many bits come with them.
const USUAL: [(&[i32], u32); 3] = [
    (&[4, 3, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 2, 1, 1, 1, 2, 2, 2, 2, 2, 2, 2, 2, 2, 3, 2, 1, 1, 1, 1, 1, -1, -1, -1, -1], 6),
    (&[1, 1, 1, 1, 1, 1, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1], 5),
    (
        &[
            1, 4, 3, 2, 2, 2, 2, 2, 2, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, -1, -1, -1, -1, -1,
            -1, -1,
        ],
        6,
    ),
];
const MOST: [u32; 3] = [9, 8, 9];
const RUN: [(usize, u32); 20] = [
    (16, 1),
    (18, 1),
    (20, 1),
    (22, 1),
    (24, 2),
    (28, 2),
    (32, 3),
    (40, 3),
    (48, 4),
    (64, 6),
    (128, 7),
    (256, 8),
    (512, 9),
    (1024, 10),
    (2048, 11),
    (4096, 12),
    (8192, 13),
    (16384, 14),
    (32768, 15),
    (65536, 16),
];
const LONG: [(usize, u32); 21] = [
    (35, 1),
    (37, 1),
    (39, 1),
    (41, 1),
    (43, 2),
    (47, 2),
    (51, 3),
    (59, 3),
    (67, 4),
    (83, 4),
    (99, 5),
    (131, 7),
    (259, 8),
    (515, 9),
    (1027, 10),
    (2051, 11),
    (4099, 12),
    (8195, 13),
    (16387, 14),
    (32771, 15),
    (65539, 16),
];

/// One Zstandard frame (RFC 8878). Newer model files may use it.
fn zstd(src: &[u8], out: &mut [u8]) -> Result<(), Bad> {
    let flags = *src.get(4).ok_or(ZSTD)?;
    let (whole, long) = (usize::from(flags >> 5 & 1), flags >> 6);
    let mut i = 5 + 1 - whole + [0, 1, 2, 4][usize::from(flags & 3)] + if long > 0 { 1 << long } else { whole };
    let (mut o, mut huffman, mut tables, mut last) = (0, None, [const { None }; 3], [1, 4, 8]);
    loop {
        let head: [u8; 3] = *src.get(i..).and_then(<[u8]>::first_chunk).ok_or(ZSTD)?;
        let head = usize::from(head[0]) | usize::from(head[1]) << 8 | usize::from(head[2]) << 16;
        let (kind, n) = (head >> 1 & 3, head >> 3);
        i += 3;
        let b = src.get(i..i + if kind == 1 { 1 } else { n }).ok_or(ZSTD)?;
        i += b.len();
        match kind {
            0 => out.get_mut(o..o + n).ok_or(ZSTD)?.copy_from_slice(b),
            1 => out.get_mut(o..o + n).ok_or(ZSTD)?.fill(b[0]),
            2 => o = block(b, out, o, &mut huffman, &mut tables, &mut last)?,
            _ => return Err(ZSTD),
        }
        if kind < 2 {
            o += n;
        }
        if head & 1 > 0 {
            return if o == out.len() { Ok(()) } else { Err(ZSTD) };
        }
    }
}
/// A packed block: first all letters that are no copies, then the copies. Gives where it ends in `out`.
fn block(b: &[u8], out: &mut [u8], mut o: usize, huffman: &mut Option<Huffman>, tables: &mut [Option<Table>; 3], last: &mut [usize; 3]) -> Result<usize, Bad> {
    let byte = |i: usize| b.get(i).copied().map(usize::from).ok_or(ZSTD);
    let (kind, form) = (byte(0)? & 3, byte(0)? >> 2 & 3);
    let mut at;
    let mut own = vec![];
    let letters: &[u8] = if kind < 2 {
        at = [1, 2, 1, 3][form];
        let count = match form {
            1 => byte(0)? >> 4 | byte(1)? << 4,
            3 => byte(0)? >> 4 | byte(1)? << 4 | byte(2)? << 12,
            _ => byte(0)? >> 3,
        };
        if count > out.len() {
            return Err(ZSTD);
        }
        if kind == 1 {
            own.resize(count, byte(at)? as u8);
            at += 1;
            &own
        } else {
            at += count;
            b.get(at - count..at).ok_or(ZSTD)?
        }
    } else {
        let (wide, head) = [(10, 3), (10, 3), (14, 4), (18, 5)][form];
        let v = b.get(..head).ok_or(ZSTD)?.iter().rev().fold(0u64, |v, &x| v << 8 | u64::from(x));
        let (count, packed) = ((v >> 4) as usize & ((1 << wide) - 1), (v >> (4 + wide)) as usize);
        at = head + packed;
        let mut c = b.get(head..at).ok_or(ZSTD)?;
        if count > out.len() {
            return Err(ZSTD);
        }
        if kind == 2 {
            let (table, used) = Huffman::read(c)?;
            *huffman = Some(table);
            c = &c[used..];
        }
        let table = huffman.as_ref().ok_or(ZSTD)?;
        own.resize(count, 0);
        if form == 0 {
            table.letters(c, &mut own)?;
        } else {
            let (sizes, mut c) = c.split_first_chunk::<6>().ok_or(ZSTD)?;
            let (mut out, each) = (&mut own[..], count.div_ceil(4));
            // all four, also the ones that say nothing: a broken one breaks the file
            for k in 0..4 {
                let own;
                (own, out) = out.split_at_mut(if k < 3 { each.min(out.len()) } else { out.len() });
                let len = if k < 3 { usize::from(sizes[2 * k]) | usize::from(sizes[2 * k + 1]) << 8 } else { c.len() };
                let (part, rest) = c.split_at_checked(len).ok_or(ZSTD)?;
                table.letters(part, own)?;
                c = rest;
            }
        }
        &own
    };
    let mut l = 0;
    let mut count = byte(at)?;
    at += 1;
    if count > 127 {
        (count, at) = if count < 255 { (((count - 128) << 8) + byte(at)?, at + 1) } else { (byte(at)? + (byte(at + 1)? << 8) + 0x7f00, at + 2) };
    }
    if count > 0 {
        let modes = byte(at)?;
        at += 1;
        for k in 0..3 {
            match modes >> (6 - 2 * k) & 3 {
                0 => tables[k] = Some(Table::new(USUAL[k].0, USUAL[k].1)?),
                1 => {
                    tables[k] = Some(Table { log: 0, steps: vec![(byte(at)? as u8, 0, 0)] });
                    at += 1;
                }
                2 => {
                    let (table, used) = Table::read(b.get(at..).ok_or(ZSTD)?, MOST[k])?;
                    tables[k] = Some(table);
                    at += used;
                }
                _ => {}
            }
        }
        let [Some(runs), Some(backs), Some(longs)] = tables else { return Err(ZSTD) };
        let mut r = Back::new(b.get(at..).ok_or(ZSTD)?)?;
        let (mut sr, mut sb, mut sl) = (r.bits(runs.log), r.bits(backs.log), r.bits(longs.log));
        for k in 0..count {
            let ((run, run_bits, run_base), (far, far_bits, far_base), (len, len_bits, len_base)) = (runs.steps[sr], backs.steps[sb], longs.steps[sl]);
            if far > 31 {
                return Err(ZSTD);
            }
            let raw = (1u64 << far) + r.bits(far.into()) as u64;
            let mut more = |s: u8, plain: usize, add: usize, table: &[(usize, u32)]| match usize::from(s).checked_sub(plain) {
                None => Ok(usize::from(s) + add),
                Some(s) => table.get(s).map(|&(from, bits)| from + r.bits(bits)).ok_or(ZSTD),
            };
            let len = more(len, 32, 3, &LONG)?;
            let run = more(run, 16, 0, &RUN)?;
            // the last three distances have short names
            let back = if raw > 3 {
                *last = [(raw - 3) as usize, last[0], last[1]];
                last[0]
            } else {
                let x = raw as usize - usize::from(run > 0);
                let back = if x == 3 { last[0].wrapping_sub(1) } else { last[x] };
                *last = [[last[0], last[1], last[2]], [back, last[0], last[2]], [back, last[0], last[1]], [back, last[0], last[1]]][x];
                back
            };
            if run > letters.len() - l || run > out.len() - o || len > out.len() - o - run || back > o + run || back == 0 {
                return Err(ZSTD);
            }
            out[o..o + run].copy_from_slice(&letters[l..l + run]);
            repeat(out, o + run, back, len);
            (l, o) = (l + run, o + run + len);
            if k + 1 < count {
                sr = usize::from(run_base) + r.bits(run_bits.into());
                sl = usize::from(len_base) + r.bits(len_bits.into());
                sb = usize::from(far_base) + r.bits(far_bits.into());
            }
        }
    }
    let rest = &letters[l..];
    out.get_mut(o..o + rest.len()).ok_or(ZSTD)?.copy_from_slice(rest);
    Ok(o + rest.len())
}
