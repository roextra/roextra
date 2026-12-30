//! The heavy parts of the avatar editor's 3D engine (src/features/avatar/editor/engine). `rust.ts` there hands over whole arrays, calls one work and takes
//! whole arrays back. No crates, and no `unsafe` block: the one thing that needs an exception is giving a function a name JavaScript can call.
#![deny(unsafe_code)]
mod bake;
mod bend;
mod bytes;
mod clip;
mod cloth;
mod draco;
mod grid;
mod hide;
mod makeup;
mod mesh;
mod model;
mod paint;
mod shade;
mod unpack;
use shared::{desk, js, math, surface};

shared::works! {
    bake(n) => bake::bake;
    beside() => makeup::beside;
    makeup() => makeup::makeup;
    canvas(w, h) => paint::canvas;
    lay(k, w, h, n) => paint::lay;
    sheet(w, h, turned) => paint::sheet;
    over(w, h, most) => paint::over;
    finish() => paint::finish;
    skin(n) => cloth::skin;
    fit(most, far, pairs, bone, lend) => cloth::fit;
    covered(n) => cloth::covered;
    bare() => hide::bare;
    layer(back, clear) => hide::layer;
    body(n, back) => hide::body;
    model(bytes, objects, values, depth) => model::model;
    clip(first, bytes, objects, values, depth, joints, rows, far) => clip::clip;
    mesh(version, corners, triangles, bones, subsets, face) => mesh::mesh;
}
