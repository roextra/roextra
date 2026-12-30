//! Heads that can move, in the shape of a classic one (src/features/avatar/editor/engine/heads.ts). A crate of its own, because few avatars have such a head: the others don't load it.
#![deny(unsafe_code)]
mod mold;

shared::works! {
    mold(poses, late, light) => mold::mold;
}
