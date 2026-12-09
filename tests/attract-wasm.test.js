// Attract flow-field WASM kernel parity (tools/wasm/attract.zig vs src/attract.js).
//
// The kernel is an optimization, never a second implementation: the JS path
// stays the reference and this test pins the two together.
import fs from "node:fs";
import path from "node:path";

// attract.js is a classic script that attaches to `window`.
globalThis.window = globalThis;
await import("../src/attract.js");

const wasmBytes = fs.readFileSync(
    path.join(path.dirname(new URL(import.meta.url).pathname), "..", "src", "attract.wasm")
);
const { instance } = await WebAssembly.instantiate(wasmBytes, {});
const ex = instance.exports;

let passed = 0;
let failed = 0;
function ok(cond, name) {
    if (cond) passed++;
    else { failed++; console.log("FAIL:", name); }
}

// --- fbm parity: must be bit-exact (same f64 operation order) ---
let worst = 0;
let exact = true;
for (const oct of [1, 2, 3, 4, 5]) {
    for (const seed of [7, 1234, -99]) {
        for (let i = 0; i < 120; i++) {
            const x = (i * 0.137 - 4.2) * (1 + (i % 7) * 0.11);
            const y = (i * 0.071 + 1.3) * (1 + (i % 5) * 0.17);
            const a = ex.noise_at(x, y, seed, oct);
            const b = refFbm(seed, x, y, oct);
            if (a !== b) { exact = false; worst = Math.max(worst, Math.abs(a - b)); }
        }
    }
}
ok(exact, `fbm bit-exact (worst delta ${worst})`);

// --- full frame parity ---
const jsFrame = globalThis.AMOLED.createAttractFrame;
const cases = [
    [200, 120, 3.3, 3, 7, 250],
    [320, 180, 0, 2, 7, 140],
    [97, 245, 11.7, 4, 42, 20],
    [380, 214, 6.1, 5, -5, 305]
];
for (const [w, h, t, oct, seed, hue] of cases) {
    const n = ex.fill(w, h, t, oct, seed, hue);
    ok(n === w * h * 3, `fill(${w}x${h}) returns length`);
    const ptr = ex.frame_ptr();
    const wasmOut = new Uint8Array(ex.memory.buffer, ptr, n);
    const jsOut = jsFrame(w, h, t, { octaves: oct, seed, hue });
    let maxDiff = 0;
    let diffCount = 0;
    for (let i = 0; i < n; i++) {
        const d = Math.abs(wasmOut[i] - jsOut[i]);
        if (d) { diffCount++; if (d > maxDiff) maxDiff = d; }
    }
    ok(maxDiff <= 1, `frame ${w}x${h} t=${t} max channel delta ${maxDiff}`);
    ok(diffCount / n < 0.02, `frame ${w}x${h} t=${t} differing channels ${diffCount}/${n}`);
}

// --- guards ---
ok(ex.fill(0, 10, 1, 3, 7, 250) === 0, "zero width rejected");
ok(ex.fill(4096, 4096, 1, 3, 7, 250) === 0, "oversize frame rejected");
ok(ptrInBounds(), "frame pointer is inside wasm memory");
function ptrInBounds() {
    const ptr = ex.frame_ptr();
    return ptr >= 0 && ptr + ex.frame_capacity() <= ex.memory.buffer.byteLength;
}

// JS reference fbm, matching src/attract.js.
function refHash2(x, y, seed) {
    let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}
function refVnoise(x, y, seed) {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = refHash2(xi, yi, seed), b = refHash2(xi + 1, yi, seed);
    const c = refHash2(xi, yi + 1, seed), d = refHash2(xi + 1, yi + 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}
function refFbm(seed, x, y, octaves) {
    let sum = 0, amp = 0.55, freq = 1, norm = 0;
    for (let o = 0; o < octaves; o++) {
        sum += amp * refVnoise(x * freq, y * freq, seed + o * 101);
        norm += amp; freq *= 2.03; amp *= 0.5;
    }
    return sum / norm;
}

console.log(`\nattract-wasm: ${passed} passed, ${failed} failed`);
if (failed) process.exitCode = 1;
