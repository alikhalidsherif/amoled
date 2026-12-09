# Optional WASM kernels

Compiled with Zig, no SDK and no npm dependency. The built `.wasm` artifact is
committed, so running the site never requires a toolchain.

```bash
# from tools/wasm (Zig 0.13+)
zig build-exe attract.zig -target wasm32-freestanding -O ReleaseSmall \
    -fno-entry -rdynamic --name attract \
    -femit-bin=../../src/attract.wasm
```

`-rdynamic` is required: without it the wasm linker strips the exported
functions and you get an empty module.

Rules:

- The JS implementation is the reference. `tests/attract-wasm.test.js`
  enforces parity (bit-exact fbm, ≤1 channel level on frames).
- The host loads kernels opportunistically (`src/attract-wasm.js`) and keeps
  the JS path on any failure, so an old browser or a missing artifact only
  costs performance, never correctness.
- No libc, no allocator: kernels write into a static buffer that the host reads
  through wasm memory.
