//! Puts meshes together in the figure's own space at rest, each point tied to the bones that move it.
use crate::desk::{Data, Done, Given};
use crate::js::{hypot, or};
use crate::math::point;

/// Takes for each of the `n` meshes: places, normals, texture coordinates, triangles, tangents, bones and weights of each corner, the number of each of its bones in the figure, and 31
/// numbers: where it stands, how its normals turn, its field in the shared picture, its area, the bone that holds what is tied to nothing, and 1 when it is mirrored.
/// Gives the same of all of them in one, with the area of each point; tangents only when one of them has some.
pub fn bake(given: &mut Given, n: f64) -> Done {
    let (mut pos, mut nor, mut uv, mut idx, mut area, mut joint, mut weight, mut tan) = (vec![], vec![], vec![], vec![], vec![], vec![], vec![], vec![]);
    let mut any = false;
    for _ in 0..n as usize {
        let from = pos.len() as u32;
        let (p, q, t) = (given.f32s(), given.f32s(), given.f32s());
        let (corners, ways, j, w, on) = (given.u32s(), given.u8s(), given.u16s(), given.u8s(), given.u32s());
        let by = given.few::<31>();
        let (to, turn) = (by[..12].first_chunk().unwrap(), by[12..].first_chunk().unwrap());
        let [left, top, wide, high, field, bone, flip] = *by.last_chunk().unwrap();

        pos.extend(p.as_chunks::<3>().0.iter().map(|p| point(to, p.map(f64::from)).map(|v| v as f32)));
        let long = pos.len();
        nor.extend(q.as_chunks::<3>().0.iter().map(|q| even(point(turn, q.map(f64::from)))));
        uv.extend(t.as_chunks::<2>().0.iter().map(|t| [(left + f64::from(t[0]) * wide) as f32, (top + f64::from(t[1]) * high) as f32]));
        nor.resize(long, [0.0; 3]);
        uv.resize(long, [0.0; 2]);
        area.resize(long, field as u8);
        idx.extend(corners.as_chunks::<3>().0.iter().map(|&[a, b, c]| if flip > 0.0 { [a, c, b] } else { [a, b, c] }.map(|i| from + i)));
        if !on.is_empty() && !j.is_empty() && !w.is_empty() {
            joint.extend(j.as_chunks::<4>().0.iter().map(|j| j.map(|j| on.get(j as usize).map_or(bone as u16, |&b| b as u16))));
            weight.extend(w.as_chunks::<4>().0);
        }
        joint.resize(long, [bone as u16, 0, 0, 0]);
        weight.resize(long, [255, 0, 0, 0]);
        any |= !ways.is_empty();
        let only = [&[0.0; 3], &to[3..]].concat();
        tan.extend(ways.as_chunks::<4>().0.iter().map(|t| {
            let t = t.map(u8::cast_signed);
            let [x, y, z] = even(point(only.first_chunk().unwrap(), [t[0], t[1], t[2]].map(f64::from)));
            [x, y, z, if t[3] < 0 { -1.0 } else { 1.0 }]
        }));
        tan.resize(long, [0.0; 4]);
    }
    if !any {
        tan.clear();
    }
    let (pos, nor, uv, tan) = (pos.into_flattened(), nor.into_flattened(), uv.into_flattened(), tan.into_flattened());
    let (idx, joint, weight) = (idx.into_flattened(), joint.into_flattened(), weight.into_flattened());
    Ok(vec![Data::F32(pos), Data::F32(nor), Data::F32(uv), Data::U32(idx), Data::U8(area), Data::U16(joint), Data::U8(weight), Data::F32(tan)])
}
/// One long.
fn even(v: [f64; 3]) -> [f32; 3] {
    let long = or(hypot(v), 1.0);
    v.map(|v| (v / long) as f32)
}
