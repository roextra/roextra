//! What lies between JavaScript and a work: the arrays it was given, and those it gives back.
use std::cell::RefCell;

/// One array. The order is that of `KINDS` in src/core/rust.ts.
pub enum Data {
    U8(Vec<u8>),
    U16(Vec<u16>),
    U32(Vec<u32>),
    F32(Vec<f32>),
    F64(Vec<f64>),
}
/// What went wrong, in words for the console. The item it was for is left out.
pub type Bad = &'static str;
pub type Done = Result<Vec<Data>, Bad>;

#[derive(Default)]
pub struct Desk {
    ins: Vec<Data>,
    outs: Vec<Data>,
}
thread_local! { static DESK: RefCell<Desk> = RefCell::default(); }

/// The arrays a work was given, taken one by one in the order JavaScript lays them down.
pub struct Given(std::vec::IntoIter<Data>);
macro_rules! take {
    ($($name:ident $kind:ident $t:ty;)*) => { impl Given { $(
        pub fn $name(&mut self) -> Vec<$t> { match self.0.next() { Some(Data::$kind(v)) => v, _ => panic!("not what this work takes") } }
    )* } };
}
take! { u8s U8 u8; u16s U16 u16; u32s U32 u32; f32s F32 f32; f64s F64 f64; }
impl Given {
    /// How many are left.
    pub fn many(&self) -> usize {
        self.0.len()
    }
    /// So many numbers: 12 are a place and a turn, 4 an area (left, top, width and height).
    pub fn few<const N: usize>(&mut self) -> [f64; N] {
        self.f64s().first_chunk().copied().expect("fewer numbers than this work takes")
    }
}

/// Runs a work on what lies there. 0: it worked. 1: it didn't, and the only thing given back is why.
pub fn run(work: impl FnOnce(&mut Given) -> Done) -> u32 {
    let ins = DESK.with_borrow_mut(|d| std::mem::take(&mut d.ins));
    let done = work(&mut Given(ins.into_iter()));
    let bad = done.is_err();
    DESK.with_borrow_mut(|d| d.outs = done.unwrap_or_else(|why| vec![Data::U8(why.into())]));
    bad.into()
}

/// Takes room for an array and says where it is.
pub fn give(kind: u32, len: usize) -> *mut u8 {
    DESK.with_borrow_mut(|d| {
        d.ins.push(match kind {
            0 => Data::U8(vec![0; len]),
            1 => Data::U16(vec![0; len]),
            2 => Data::U32(vec![0; len]),
            3 => Data::F32(vec![0.0; len]),
            _ => Data::F64(vec![0.0; len]),
        });
        let last = d.ins.len() - 1;
        match &mut d.ins[last] {
            Data::U8(v) => v.as_mut_ptr(),
            Data::U16(v) => v.as_mut_ptr().cast(),
            Data::U32(v) => v.as_mut_ptr().cast(),
            Data::F32(v) => v.as_mut_ptr().cast(),
            Data::F64(v) => v.as_mut_ptr().cast(),
        }
    })
}
/// Kind, length and address.
fn place(d: &Data) -> (u32, usize, *const u8) {
    match d {
        Data::U8(v) => (0, v.len(), v.as_ptr()),
        Data::U16(v) => (1, v.len(), v.as_ptr().cast()),
        Data::U32(v) => (2, v.len(), v.as_ptr().cast()),
        Data::F32(v) => (3, v.len(), v.as_ptr().cast()),
        Data::F64(v) => (4, v.len(), v.as_ptr().cast()),
    }
}
/// About the `i`th array given back; without one: the kind 5.
pub fn out(i: usize) -> (u32, usize, *const u8) {
    DESK.with_borrow(|d| d.outs.get(i).map_or((5, 0, std::ptr::null()), place))
}
pub fn clear() {
    DESK.with_borrow_mut(|d| d.outs.clear());
}

/// Gives every work, and what src/core/rust.ts needs beside them, a name JavaScript can call.
#[macro_export]
macro_rules! works {
    ($($name:ident($($n:ident),*) => $work:path;)*) => {
        #[allow(unsafe_code)] // only for `no_mangle`: no other name in this module may be the same, and the linker says so
        mod names {
            use super::*;
            use $crate::desk;
            $(#[unsafe(no_mangle)] extern "C" fn $name($($n: f64),*) -> u32 { desk::run(|given| $work(given, $($n),*)) })*
            #[unsafe(no_mangle)] extern "C" fn give(kind: u32, len: usize) -> *mut u8 { desk::give(kind, len) }
            #[unsafe(no_mangle)] extern "C" fn kind(i: usize) -> u32 { desk::out(i).0 }
            #[unsafe(no_mangle)] extern "C" fn long(i: usize) -> usize { desk::out(i).1 }
            #[unsafe(no_mangle)] extern "C" fn at(i: usize) -> *const u8 { desk::out(i).2 }
            #[unsafe(no_mangle)] extern "C" fn clear() { desk::clear() }
        }
    };
}
