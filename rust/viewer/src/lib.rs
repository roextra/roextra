//! Reads the 3D files of the small viewer (src/features/avatar/viewer/obj.shared.ts), which runs on Roblox's own pages. It has no helper thread there, so the work is cut into short steps.
#![deny(unsafe_code)]
mod obj;

shared::works! {
    open(groups, crease, seed) => obj::open;
    more() => obj::more;
}
