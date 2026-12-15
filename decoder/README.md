# Browser Theater decoder

The checked-in public/film.wasm is built from this adapter and OpenSpartan/libfilmshell commit 031e2179f0758314e2a97fb96438c7b1e82ce1fb. Check out that revision in ../libfilmshell relative to the Grifmaps repository root. With the wasm32-unknown-unknown Rust target installed, run the following from decoder in PowerShell.

```
$env:RUSTFLAGS="-C link-arg=--max-memory=536870912"
cargo build --locked --release --target wasm32-unknown-unknown
Copy-Item target/wasm32-unknown-unknown/release/grifmaps_film.wasm ../public/film.wasm
```

Keep public/film-licenses.txt in sync with the dependencies. The import worker uses one module per film and discards it after conversion. To compare with native output, set BINARY_FILM to a folder containing filmChunk0 through the final highlights chunk, match-metadata.json and native replay.json. Set BOARD_TEST_URL to a running build and run node tests/board.mjs from the repository root.

The website requires HALO_SESSION_KEY (32 random bytes in hexadecimal, server only). The Microsoft public application ID is not secret. The server requests XboxLive.signin without offline access, holds the device grant or Halo session only in authenticated encrypted HTTP-only cookies, and never saves credentials or recordings to a database. Use HTTPS outside local testing. No shared account. The tab cache is volatile. Instance-local throttles do not provide a deployment-wide quota. Confirm API access and redistribution terms before enabling a public release.
