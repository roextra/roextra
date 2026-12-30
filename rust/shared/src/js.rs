//! Numbers as JavaScript treats them. The old TypeScript is what every port is compared with, so these match it to the last bit.

/// `Math.round`: a half goes up.
pub fn round(x: f64) -> f64 {
    let up = x.ceil();
    if up - 0.5 > x { up - 1.0 } else { up }
}
/// `Math.min` and `Math.max`: what is no number stays none.
pub fn min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if b < a {
        b
    } else {
        a
    }
}
pub fn max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if b > a {
        b
    } else {
        a
    }
}
/// The order from the lowest to the highest. Equal ones stay as they are.
pub fn rising(all: impl Iterator<Item = f64>) -> Vec<usize> {
    // the one place that sorts: each kind of sort is another 8 KB in the file
    fn order(mut all: Vec<(f64, usize)>) -> Vec<usize> {
        all.sort_unstable_by(|a, b| a.0.total_cmp(&b.0).then(a.1.cmp(&b.1)));
        all.into_iter().map(|(_, i)| i).collect()
    }
    order(all.map(|v| v + 0.0).zip(0..).collect())
}
/// `v || or`
pub fn or(v: f64, or: f64) -> f64 {
    if v == 0.0 || v.is_nan() { or } else { v }
}
/// `Math.hypot` as V8 has it: measured by the largest, and what is lost in a sum goes into the next.
pub fn hypot<const N: usize>(v: [f64; N]) -> f64 {
    let v = v.map(f64::abs);
    let most = v.into_iter().fold(0.0, f64::max);
    if most == f64::INFINITY || most == 0.0 && !v.iter().any(|v| v.is_nan()) {
        return most;
    }
    let (mut sum, mut lost) = (0.0, 0.0);
    for v in v {
        let n = v / most;
        let more = n * n - lost;
        let new = sum + more;
        lost = new - sum - more;
        sum = new;
    }
    sum.sqrt() * most
}
/// The powers of ten that are exact.
const TEN: [f64; 23] = {
    let (mut all, mut i) = ([1.0; 23], 1);
    while i < 23 {
        all[i] = all[i - 1] * 10.0;
        i += 1;
    }
    all
};
/// `all` with the point moved `down` places to the left, 22 at most: the nearest number there is, as JavaScript reads it. With more than 19 places the last digit may be off.
fn parted(all: u64, down: usize) -> f64 {
    if all < 1 << 53 || down > 19 {
        return all as f64 / TEN[down]; // both are exact, so only the division rounds
    }
    // as whole numbers, with 63 bits or more left, and the lowest one set when there was a rest: again only one rounding
    let (up, by) = (all.leading_zeros() + 64, u128::from(10u64.pow(down as u32)));
    let n = u128::from(all) << up;
    ((n / by) | u128::from(n % by > 0)) as f64 * f64::from_bits(u64::from(1023 - up) << 52)
}
/// The number at the front of a text and how long it is, when it has no sign, no power of ten and at most 17 digits, as nearly all have.
#[inline]
pub fn short(b: &[u8]) -> (f64, usize) {
    let (mut all, mut to, mut point) = (0u64, 0, None);
    while let Some(c) = b.get(to).filter(|_| to < 18) {
        match c {
            b'0'..=b'9' => all = all * 10 + u64::from(c - b'0'),
            b'.' if point.is_none() => point = Some(to),
            _ => break,
        }
        to += 1;
    }
    (parted(all, point.map_or(0, |point| to - 1 - point)), to)
}
/// None: not a number, or an endless one. Rust's own way to read it would be 25 KB. This one gives the same up to 19 digits, but with a power of ten or more than 19 places the 16th may differ.
pub fn number(b: &[u8]) -> Option<f64> {
    let (minus, b) = match b {
        [b'-', b @ ..] => (true, b),
        [b'+', b @ ..] => (false, b),
        _ => (false, b),
    };
    let (v, to) = short(b);
    if to == b.len() && b.iter().any(u8::is_ascii_digit) {
        return Some(if minus { -v } else { v });
    }
    let (mut all, mut ten, mut digits, mut point, mut i) = (0u64, 0i32, 0, false, 0);
    while let Some(c @ (b'0'..=b'9' | b'.')) = b.get(i) {
        i += 1;
        if *c == b'.' {
            if point {
                return None;
            }
            point = true;
            continue;
        }
        digits += 1;
        // 19 digits always fit
        let fits = all < 1_000_000_000_000_000_000;
        if fits {
            all = all * 10 + u64::from(c - b'0');
        }
        ten = ten.saturating_add(i32::from(!fits) - i32::from(point));
    }
    if let Some(b'e' | b'E') = b.get(i) {
        let less = b.get(i + 1) == Some(&b'-');
        i += 1 + usize::from(less || b.get(i + 1) == Some(&b'+'));
        let from = i;
        let mut more = 0i32;
        while let Some(c @ b'0'..=b'9') = b.get(i) {
            more = more.saturating_mul(10).saturating_add(i32::from(c - b'0'));
            i += 1;
        }
        if i == from {
            return None;
        }
        ten = ten.saturating_add(if less { -more } else { more });
    }
    if digits == 0 || i < b.len() {
        return None;
    }
    let power = |n: i32| (0..n).fold(1.0, |v, _| v * 10.0);
    let v = match ten {
        _ if all == 0 => 0.0,
        0.. => all as f64 * power(ten.min(400)),
        -22.. => parted(all, -ten as usize),
        _ => all as f64 / TEN[22] / power((-22 - ten).min(400)),
    };
    v.is_finite().then_some(if minus { -v } else { v })
}
