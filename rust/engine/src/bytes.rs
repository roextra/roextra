//! A stranger's file, read from the front to the end. Every step says when there is less than it needs.
use crate::desk::Bad;
use std::borrow::Cow;

pub const CUT: Bad = "Broken model file: cut off";
/// Where something lies: from here, so long.
pub type Span = [u32; 2];

/// `b` ends where the part ends that may be read, `o` is how far one is.
pub struct Bytes<'a> {
    b: &'a [u8],
    pub o: usize,
}
impl<'a> Bytes<'a> {
    pub fn new(b: &'a [u8], from: usize) -> Self {
        Self { b, o: from.min(b.len()) }
    }
    /// The same, read on from another place.
    pub fn at(&self, from: usize) -> Self {
        Self::new(self.b, from)
    }
    pub fn left(&self) -> usize {
        self.b.len() - self.o
    }
    #[inline]
    pub fn take(&mut self, n: usize) -> Result<&'a [u8], Bad> {
        let part = self.b[self.o..].get(..n).ok_or(CUT)?;
        self.o += n;
        Ok(part)
    }
    /// So many bytes as the number in front of them says.
    pub fn raw(&mut self) -> Result<Span, Bad> {
        let n = self.u32()?;
        let from = self.o as u32;
        self.take(n as usize)?;
        Ok([from, n])
    }
    #[inline]
    fn few<const N: usize>(&mut self) -> Result<[u8; N], Bad> {
        self.take(N)?.first_chunk().copied().ok_or(CUT)
    }
    #[inline]
    pub fn u8(&mut self) -> Result<u8, Bad> {
        self.few().map(u8::from_le_bytes)
    }
    #[inline]
    pub fn u16(&mut self) -> Result<u16, Bad> {
        self.few().map(u16::from_le_bytes)
    }
    #[inline]
    pub fn u32(&mut self) -> Result<u32, Bad> {
        self.few().map(u32::from_le_bytes)
    }
    pub fn u32s(&mut self, n: usize) -> Result<Vec<u32>, Bad> {
        Ok(self.take(n.checked_mul(4).ok_or(CUT)?)?.as_chunks().0.iter().map(|b| u32::from_le_bytes(*b)).collect())
    }
    #[inline]
    pub fn f32(&mut self) -> Result<f64, Bad> {
        self.few().map(|b| f32::from_le_bytes(b).into())
    }
    #[inline]
    pub fn f64(&mut self) -> Result<f64, Bad> {
        self.few().map(f64::from_le_bytes)
    }
}
/// Words as the browser's TextDecoder reads them.
pub fn text(b: &[u8]) -> Cow<'_, str> {
    String::from_utf8_lossy(b.strip_prefix(b"\xef\xbb\xbf").unwrap_or(b))
}
