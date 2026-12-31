# RoExtra: credits and licence

RoExtra was called ROXTRA until version 1.3.0. Saved data, files you exported and the MCP connection keep the old name inside, so nothing is lost.

RoExtra is under the **MIT licence with the Commons Clause** (see [LICENSE](LICENSE)): free to use, change and share, not to sell. The source code is at https://github.com/roextra/roextra.

## Libraries
- three.js (MIT, https://threejs.org): draws the avatar editor's 3D view.
- Draco (Apache 2.0, by Google, https://github.com/google/draco): unpacks Roblox's compressed meshes when they use more of its format than our own reader knows. The decoder that comes with three.js, with one export line added by us.
- Rust's standard library (MIT, https://www.rust-lang.org): inside our own Rust code (`rust/`), which does the heavy work of the 3D view. No other crates.
- tweetnacl (Unlicense, public domain): seals secrets for Roblox's Open Cloud.

## Play in Browser
How it opens Roblox's web client comes from [MeowerGirl's userscript "Roblox: Play in browser (Linux)"](https://gist.github.com/a55uka/01c1ed93f5f9848cf6b762173842779f), rewritten for RoExtra and used with their permission. Their notice is in [licences.txt](src/core/public/licences.txt).

The avatar editor also ships 12 of Roblox's own files, unchanged, from the `content` folder of a Roblox install: the classic head, the five classic body parts,
the classic face, and the five shapes shirts and pants are painted with (`src/features/avatar/public/avatar/assets/rbxasset`). They are Roblox's, not ours.

## Builder Sans (Roblox Corporation): not included
RoExtra's own pages show Roblox's font Builder Sans, but no font file is in this repository or in a release. Its licence allows it only for making and promoting
Roblox creations: "You agree to not use or distribute the font for any other purpose whatsoever unless permitted by the Roblox Corporation in writing."
(https://create.roblox.com/docs/resources/builder-font-license). The page takes an installed copy, else the file Roblox's own pages load from Roblox's server.
