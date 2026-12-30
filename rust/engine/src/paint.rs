//! Paints clothes and body textures into one picture per body, on flat helper meshes from Roblox's installation: the same steps Roblox takes. The picture is
//! see-through where the body's own colour shows. Everything is mixed in the colours of the files (sRGB), as Roblox does.
use crate::desk::{Data, Done, Given};
use crate::js::{max, min};
use std::arch::wasm32::*;
use std::cell::RefCell;

type Dot = [u8; 4];
/// Colour not multiplied by alpha.
struct Picture {
    w: usize,
    h: usize,
    dots: Vec<Dot>,
}
/// Colour times alpha.
#[derive(Default)]
struct Canvas {
    w: usize,
    dots: Vec<Dot>,
}
/// Dots of the canvas: left, top, width and height.
type Area = [f64; 4];

thread_local! { static CANVAS: RefCell<Canvas> = RefCell::default(); }

fn picture(bytes: Vec<u8>, w: f64, h: f64) -> Picture {
    Picture { w: w as usize, h: h as usize, dots: bytes.as_chunks().0.to_vec() }
}
/// Whole numbers below 2^31.
fn numbers(d: Dot) -> v128 {
    f32x4_convert_i32x4(u32x4_extend_low_u16x8(u16x8_extend_low_u8x16(u32x4_splat(u32::from_ne_bytes(d)))))
}
/// Rounded as a Uint8ClampedArray does it: a half goes to the even number. Only for numbers from 0 to 256.
fn bytes(v: v128) -> Dot {
    // a number this large has no room for a fraction: what is left of `v` in it is its whole number
    let v = v128_and(f32x4_add(v, f32x4_splat(8_388_608.0)), u32x4_splat(0x1ff));
    let v = u16x8_narrow_i32x4(v, v);
    u32x4_extract_lane::<0>(u8x16_narrow_i16x8(v, v)).to_ne_bytes()
}

/// Half as wide and high, so that a much bigger picture doesn't flicker when it is drawn small.
fn half(p: &Picture) -> Picture {
    let (w, h) = (p.w >> 1, p.h >> 1);
    let mut dots = Vec::with_capacity(w * h);
    for y in 0..h {
        let (above, below) = (&p.dots[y * 2 * p.w..][..w * 2], &p.dots[(y * 2 + 1) * p.w..][..w * 2]);
        for (a, b) in above.as_chunks::<2>().0.iter().zip(below.as_chunks::<2>().0) {
            let four = [a[0], a[1], b[0], b[1]];
            let sum = four.iter().map(|d| u32::from(d[3])).sum::<u32>() as f32;
            if sum == 0.0 {
                dots.push([a[0][0], a[0][1], a[0][2], 0]);
                continue;
            }
            // each dot counts as much as it can be seen. All of it are whole numbers below 2^24, so nothing is lost
            let all = four.iter().fold(f32x4_splat(0.0), |all, d| f32x4_add(all, f32x4_mul(numbers(*d), f32x4_splat(d[3].into()))));
            dots.push(bytes(f32x4_replace_lane::<3>(f32x4_div(all, f32x4_splat(sum)), sum / 4.0)));
        }
    }
    Picture { w, h, dots }
}
/// A picture ready to be mixed: each colour times its alpha, and the alpha times 255, four numbers of 16 bits in one. The last column and row are there twice, so that every dot has a next one.
struct Mix {
    wide: usize,
    dots: Vec<u64>,
}
fn mix(p: &Picture) -> Mix {
    let mut dots = Vec::with_capacity((p.w + 1) * (p.h + 1));
    for y in 0..=p.h {
        let row = &p.dots[y.min(p.h - 1) * p.w..][..p.w];
        dots.extend(row.iter().chain(row.last()).map(|&[r, g, b, a]| [r, g, b, 255].iter().rev().fold(0, |all, &c| (all << 16) | (u64::from(c) * u64::from(a)))));
    }
    Mix { wide: p.w + 1, dots }
}
/// Lays one point of a picture over a dot of the canvas, mixed from the four dots around it. `at`: the one at the top left; `x` and `y`: how far the point is on its way to the next one.
fn dab(on: &mut Dot, m: &Mix, at: usize, x: v128, y: v128) {
    let near = &m.dots[at..at + m.wide + 2];
    let [a, b, c, d] = [near[0], near[1], near[m.wide], near[m.wide + 1]];
    if a | b | c | d == 0 {
        return;
    }
    let dot = |d: u64| f32x4_convert_i32x4(u32x4_extend_low_u16x8(u64x2_splat(d)));
    let (back, up) = (f32x4_sub(f32x4_splat(1.0), x), f32x4_sub(f32x4_splat(1.0), y));
    let above = f32x4_add(f32x4_mul(dot(a), f32x4_mul(back, up)), f32x4_mul(dot(b), f32x4_mul(x, up)));
    let below = f32x4_add(f32x4_mul(dot(c), f32x4_mul(back, y)), f32x4_mul(dot(d), f32x4_mul(x, y)));
    let all = f32x4_add(above, below);
    let seen = i32x4_shuffle::<3, 3, 3, 3>(all, all);
    let alpha = f32x4_extract_lane::<0>(seen);
    if alpha.is_nan() || alpha < 0.5 * 255.0 {
        return;
    }
    let rest = f32x4_sub(f32x4_splat(1.0), f32x4_div(seen, f32x4_splat(255.0 * 255.0)));
    *on = bytes(f32x4_add(f32x4_mul(numbers(*on), rest), f32x4_div(all, f32x4_splat(255.0))));
}
/// The rows of dots a triangle covers: its three corners on the canvas, and for each row the first and the last dot. Gives how many dots the box around it has.
fn rows([[x0, y0], [x1, y1], [x2, y2]]: [[f64; 2]; 3], [l, t, w, h]: Area, mut row: impl FnMut(usize, usize, usize)) -> f64 {
    let det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    if det.is_nan() || det.abs() < 1e-6 {
        return 0.0;
    }
    let (left, right) = (l.max(x0.min(x1).min(x2).floor()), (l + w).min(x0.max(x1).max(x2).ceil()));
    let (top, bottom) = (t.max(y0.min(y1).min(y2).floor()), (t + h).min(y0.max(y1).max(y2).ceil()));
    let (bx, by, gx, gy) = ((y2 - y0) / det, (x0 - x2) / det, (y0 - y1) / det, (x1 - x0) / det);
    for y in top as usize..bottom.max(0.0) as usize {
        let (mut from, mut to) = (left, right - 1.0);
        let (at_y, at_x) = (y as f64 + 0.5 - y0, 0.5 - x0);
        let (b, g) = (at_x * bx + at_y * by, at_x * gx + at_y * gy);
        // where each corner's share, `at` in dot 0 and `by` more in each next one, is not below nothing. A hair more, so that no seam shows
        for (at, by) in [(b, bx), (g, gx), (1.0 - b - g, -bx - gx)] {
            let x = (-1e-4 - at) / by;
            if by > 0.0 {
                from = max(from, x.ceil());
            } else if by < 0.0 {
                to = min(to, x.floor());
            } else if at < -1e-4 {
                to = -1.0;
            }
        }
        if from <= to {
            row(y, from as usize, to as usize);
        }
    }
    (right - left).max(0.0) * (bottom - top).max(0.0)
}
/// Three corners: place on the canvas (dots) and in the picture (0 to 1). `inset`: stay this many dots away from the edge of the picture's piece.
fn triangle(c: &mut Canvas, p: &Picture, m: &Mix, at: [[f64; 2]; 3], uv: [[f64; 2]; 3], clip: Area, inset: f64) {
    let [[x0, y0], [x1, y1], [x2, y2]] = at;
    let det = (x1 - x0) * (y2 - y0) - (x2 - x0) * (y1 - y0);
    // the picture's dot at the canvas's dot 0 0, how far it moves with each dot to the right and down, and how far it may reach
    let way = |k: usize, n: f64| {
        let (b, g) = ((uv[1][k] - uv[0][k]) * n / det, (uv[2][k] - uv[0][k]) * n / det);
        let (x, y) = (b * (y2 - y0) - g * (y1 - y0), g * (x1 - x0) - b * (x2 - x0));
        let ends = uv.map(|c| c[k] * n - 0.5);
        let (step, low, high) = ((x.abs() + y.abs()) * inset, ends[0].min(ends[1]).min(ends[2]), ends[0].max(ends[1]).max(ends[2]));
        let (low, high) = if inset > 0.0 { ((low + step).min(n - 1.0).max(0.0), (high - step).min(n - 1.0).max(0.0)) } else { (0.0, n - 1.0) };
        [x, y, uv[0][k] * n - 0.5 + (0.5 - x0) * x + (0.5 - y0) * y, low, high]
    };
    let (u, v) = (way(0, p.w as f64), way(1, p.h as f64));
    let [right, down, zero, low, high] = [0, 1, 2, 3, 4].map(|i| f64x2(u[i], v[i]));
    rows(at, clip, |y, from, to| {
        let start = f64x2_add(zero, f64x2_mul(down, f64x2_splat(y as f64)));
        for (on, x) in c.dots[y * c.w + from..=y * c.w + to].iter_mut().zip(from..) {
            let at = f64x2_add(start, f64x2_mul(right, f64x2_splat(x as f64)));
            let at = v128_bitselect(low, f64x2_pmin(high, at), f64x2_lt(at, low));
            let whole = i32x4_trunc_sat_f64x2_zero(at);
            let part = f32x4_demote_f64x2_zero(f64x2_sub(at, f64x2_convert_low_i32x4(whole)));
            let dot = i32x4_extract_lane::<1>(whole) as usize * m.wide + i32x4_extract_lane::<0>(whole) as usize;
            dab(on, m, dot, i32x4_shuffle::<0, 0, 0, 0>(part, part), i32x4_shuffle::<1, 1, 1, 1>(part, part));
        }
    });
}

/// A new, empty canvas of `w` by `h` dots.
pub fn canvas(_: &mut Given, w: f64, h: f64) -> Done {
    CANVAS.replace(Canvas { w: w as usize, dots: vec![[0; 4]; (w * h) as usize] });
    Ok(vec![])
}
/// Lays a picture of `w` by `h` over `n` areas by a helper mesh for each: its places are dots from the bottom left of the area, `k` canvas dots each.
/// Takes the picture, then for each area its place, and the mesh's places, places in the picture and triangles.
pub fn lay(given: &mut Given, k: f64, w: f64, h: f64, n: f64) -> Done {
    let mut p = picture(given.u8s(), w, h);
    while p.w as f64 > 585.0 * 2.0 * k && p.h > 1 {
        p = half(&p);
    }
    let m = mix(&p);
    CANVAS.with_borrow_mut(|c| {
        for _ in 0..n as usize {
            let (area, pos, uv, idx) = (given.few(), given.f32s(), given.f32s(), given.u32s());
            let (pos, uv) = (pos.as_chunks::<3>().0, uv.as_chunks::<2>().0);
            // the templates have dark lines around their pieces: a finer canvas would reach into them where Roblox, with one dot for two of ours, does not
            let inset = if k > 1.0 { k / 2.0 } else { 0.0 };
            for t in idx.as_chunks::<3>().0 {
                let at = t.map(|v| pos[v as usize]).map(|[x, y, _]| [area[0] + f64::from(x) * k, area[1] + area[3] - f64::from(y) * k]);
                triangle(c, &p, &m, at, t.map(|v| uv[v as usize].map(f64::from)), area, inset);
            }
        }
    });
    Ok(vec![])
}
/// Lays a picture of `w` by `h` over a rectangle. `turned` 1: a quarter turn, as R6 has its torso. Takes the picture and the area.
pub fn sheet(given: &mut Given, w: f64, h: f64, turned: f64) -> Done {
    let (mut p, area) = (picture(given.u8s(), w, h), given.few());
    let [x, y, w, h] = area;
    while p.w as f64 > w * 2.0 && p.h as f64 > h * 2.0 {
        p = half(&p);
    }
    let at = [[x, y], [x + w, y], [x + w, y + h], [x, y + h]];
    let uv = if turned > 0.0 { [[0.0, 1.0], [0.0, 0.0], [1.0, 0.0], [1.0, 1.0]] } else { [[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 1.0]] };
    let m = mix(&p);
    CANVAS.with_borrow_mut(|c| {
        for t in [[0, 1, 2], [0, 2, 3]] {
            triangle(c, &p, &m, t.map(|n| at[n]), t.map(|n| uv[n]), area, 0.0);
        }
    });
    Ok(vec![])
}
/// Lays a body part's own picture over the dots its triangles use, a little wider so no seam shows. Gives 0 when its triangles lie on each other so often that it isn't worth the time:
/// when the boxes around them have more dots than `most` times the area.
/// Takes the picture, the area, and the mesh's places in the picture and triangles.
pub fn over(given: &mut Given, w: f64, h: f64, most: f64) -> Done {
    let (mut p, [left, top, w, h], uv, idx) = (picture(given.u8s(), w, h), given.few(), given.f32s(), given.u32s());
    let uv = uv.as_chunks::<2>().0;
    let (wide, high) = (w as usize, h as usize);
    let (mut touched, mut rough, mut work) = (vec![false; wide * high], vec![false; high], 0.0);
    for t in idx.as_chunks::<3>().0 {
        work += rows(t.map(|v| uv[v as usize]).map(|[u, v]| [f64::from(u) * w, f64::from(v) * h]), [0.0, 0.0, w, h], |y, from, to| {
            touched[y * wide + from..=y * wide + to].fill(true);
            rough[y] = true;
        });
        if work > most * w * h {
            return Ok(vec![Data::U8(vec![0])]);
        }
    }
    while p.w as f64 > w * 2.0 && p.h as f64 > h * 2.0 {
        p = half(&p);
    }
    // the picture's dot for the middle of each of the area's dots, in one direction, and how far it is on the way to the next
    let spots = |n: usize, long: usize| {
        let most = long as f64 - 1.0;
        (0..n)
            .map(|x| (x as f64 + 0.5) / n as f64 * long as f64 - 0.5)
            .map(|v| if v < 0.0 { 0.0 } else { v.min(most) })
            .map(|v| (v as usize, f32x4_splat(v.fract() as f32)))
            .collect::<Vec<_>>()
    };
    let (m, across, down) = (mix(&p), spots(wide, p.w), spots(high, p.h));
    const MORE: usize = 2;
    let mut row = vec![false; wide];
    CANVAS.with_borrow_mut(|c| {
        for (y, &(j, v)) in down.iter().enumerate() {
            let near = y.saturating_sub(MORE)..(y + MORE + 1).min(high);
            if !rough[near.clone()].contains(&true) {
                continue;
            }
            row.fill(false);
            for n in near.filter(|&n| rough[n]) {
                row.iter_mut().zip(&touched[n * wide..][..wide]).for_each(|(a, b)| *a |= b);
            }
            let start = (top as usize + y) * c.w + left as usize;
            // `until`: up to here, the touched dots so far reach
            let mut until = (0..MORE.min(wide)).rev().find(|&x| row[x]).map_or(0, |x| x + MORE + 1);
            for (x, (on, &(i, u))) in c.dots[start..start + wide].iter_mut().zip(&across).enumerate() {
                if row.get(x + MORE) == Some(&true) {
                    until = x + 2 * MORE + 1;
                }
                if x < until {
                    dab(on, &m, j * m.wide + i, u, v);
                }
            }
        }
    });
    Ok(vec![Data::U8(vec![1])])
}
/// The finished canvas.
pub fn finish(_: &mut Given) -> Done {
    Ok(vec![Data::U8(CANVAS.take().dots.into_flattened())])
}
