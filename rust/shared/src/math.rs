//! Places and turns, as in math.ts.

/// x y z, then the turn row by row.
pub type Cf = [f64; 12];
pub type V3 = [f64; 3];

pub fn point(c: &Cf, [x, y, z]: V3) -> V3 {
    [c[0] + c[3] * x + c[4] * y + c[5] * z, c[1] + c[6] * x + c[7] * y + c[8] * z, c[2] + c[9] * x + c[10] * y + c[11] * z]
}
/// The `i`th place of a list of numbers.
pub fn nth(v: &[f32], i: usize) -> V3 {
    [v[i * 3].into(), v[i * 3 + 1].into(), v[i * 3 + 2].into()]
}
pub fn sub(a: V3, b: V3) -> V3 {
    [a[0] - b[0], a[1] - b[1], a[2] - b[2]]
}
pub fn dot(a: V3, b: V3) -> f64 {
    a[0] * b[0] + a[1] * b[1] + a[2] * b[2]
}
pub fn cross(a: V3, b: V3) -> V3 {
    [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]
}
/// First `b`, then `a`.
pub fn mul(a: &Cf, b: &Cf) -> Cf {
    let [x, y, z] = point(a, [b[0], b[1], b[2]]);
    let turn = |i: usize, j: usize| a[3 + i * 3] * b[3 + j] + a[4 + i * 3] * b[6 + j] + a[5 + i * 3] * b[9 + j];
    [x, y, z, turn(0, 0), turn(0, 1), turn(0, 2), turn(1, 0), turn(1, 1), turn(1, 2), turn(2, 0), turn(2, 1), turn(2, 2)]
}
/// Degrees, turned around X, then Y, then Z (the order of CFrame.Angles).
pub fn angles(by: V3) -> Cf {
    let [(sx, cx), (sy, cy), (sz, cz)] = by.map(|v| {
        let v = v * (std::f64::consts::PI / 180.0);
        (v.sin(), v.cos())
    });
    [0.0, 0.0, 0.0, cy * cz, -cy * sz, sy, cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy]
}
/// x y z w of the turn.
pub fn quat(c: &Cf) -> [f64; 4] {
    let [_, _, _, a, b, d, e, f, g, h, i, j] = *c;
    let t = a + f + j;
    if t > 0.0 {
        let s = (t + 1.0).sqrt() * 2.0;
        [(i - g) / s, (d - h) / s, (e - b) / s, s / 4.0]
    } else if a > f && a > j {
        let s = (1.0 + a - f - j).sqrt() * 2.0;
        [s / 4.0, (b + e) / s, (d + h) / s, (i - g) / s]
    } else if f > j {
        let s = (1.0 + f - a - j).sqrt() * 2.0;
        [(b + e) / s, s / 4.0, (g + i) / s, (d - h) / s]
    } else {
        let s = (1.0 + j - a - f).sqrt() * 2.0;
        [(d + h) / s, (g + i) / s, s / 4.0, (e - b) / s]
    }
}
