# Working on RoExtra

Found a bug or have an idea? [Open an issue](../../issues). Changes go in as pull requests to `main`. By contributing you agree that your code is under the project's licence, [MIT with the Commons Clause](LICENSE), and that foodcel and ToneFloor may also use, license and sell it as part of RoExtra under other terms.

Only add code, texts and pictures you made yourself.

## Build and test

Needs Node.js 24.5 or newer (the tests use `navigator.locks`) and [Rust](https://rustup.rs) 1.99 or newer, with `rustup target add wasm32-unknown-unknown`: the build and the tests compile `rust/`, the heavy parts of our 3D code, to WebAssembly.

```
npm install
npm run build          # -> dist/chrome and dist/firefox
npm run typecheck
npm test                    # logic, no browser and no network
npm run test:release        # offline PR check, needs Playwright Chromium
node build.mjs --test       # -> dist-test, a build whose closed parts tests can see. Never ship it
RX_OUT=dist-test node test/e2e-<feature>.mjs                # headless Chromium; some open real roblox.com pages
RX_OUT=dist-test node test/<area>/<name>.browser.mjs        # the same, everything mocked
```

- Before a PR, run `npm run test:release` locally alongside `npm test`. It builds a temporary Chrome package and checks search and keyboard focus inside closed roots. GitHub runs both on every pull request too (`.github/workflows/check.yml`).
- Load `dist/chrome` with *Load unpacked*. If this folder has automatic updates enabled, builds go to `dist-dev`.
  Set `RX_OUT=dist-dev` when running browser tests against those builds.
- Manifest V3, plain TypeScript and esbuild, no framework. `npm run build -- --sizes` lists the size of every file; the build stops when a page gets too heavy (`build/budgets.json`).
- `src/core` starts features and gives them requests, saved data and messages. `src/ui` is the design kit. `src/features/<area>` holds everything else, one folder per area.
- `rust/` holds the code that is much faster as WebAssembly (decision 64). Format it with `cargo fmt` and keep `cargo clippy` quiet, both run inside `rust/`.
- A feature is one file, `<name>.feature.ts`. It says on which pages, with which setting and when it loads, so pages that don't use it pay nothing for it.
- Settings live in `src/features/<area>/settings.ts`. Ids and defaults never change: people's saved settings use them.
- Start with [docs/rewrite/CORE.md](docs/rewrite/CORE.md), then [DESIGN.md](docs/rewrite/DESIGN.md), [DECISIONS.md](docs/rewrite/DECISIONS.md) and the notes of the area in [docs/rewrite/areas](docs/rewrite/areas).

## How to add your own messages (Home greeting)

The retro Home greeting picks a random line from `messages/motd.txt`. To add one: add a line to that file (one message per line, `#` for comments, max 140 characters; `{name}`, `{username}` and `{time}` are filled in), commit, then rebuild. The build stops with the line number if a line is bad. Players can also write their own list in RoExtra settings, Home, "My own messages".
