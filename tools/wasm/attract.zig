// Attract flow-field kernel (WebAssembly), mirrored from src/attract.js.
//
// All math is f64 and the operation order matches the JS reference exactly,
// so tests/attract-wasm.test.js can assert near-bit-exact parity. There is no
// allocator and no libc: the frame is written into a static buffer that the
// host reads through wasm memory.
//
// Build (Zig 0.13+, see tools/wasm/README.md):
//   zig build-exe attract.zig -target wasm32-freestanding -O ReleaseSmall \
//       -fno-entry --name attract -femit-bin=../../src/attract.wasm

const MAX_FRAME: usize = 1024 * 1024;

var frame_buf: [MAX_FRAME]u8 = undefined;

export fn frame_ptr() [*]u8 {
    return &frame_buf;
}

export fn frame_capacity() u32 {
    return MAX_FRAME;
}

fn imul(a: i32, b: i32) i32 {
    return a *% b;
}

fn hash2(x: i32, y: i32, seed: i32) f64 {
    var h: i32 = imul(x, 374761393) ^ imul(y, 668265263) ^ imul(seed, 1442695041);
    h = imul(h ^ @as(i32, @bitCast(@as(u32, @bitCast(h)) >> 13)), 1274126177);
    const u: u32 = @bitCast(h ^ @as(i32, @bitCast(@as(u32, @bitCast(h)) >> 16)));
    return @as(f64, @floatFromInt(u)) / 4294967296.0;
}

fn vnoise(x: f64, y: f64, seed: i32) f64 {
    const xf0 = @floor(x);
    const yf0 = @floor(y);
    const xi: i32 = @intFromFloat(xf0);
    const yi: i32 = @intFromFloat(yf0);
    const fx = x - xf0;
    const fy = y - yf0;
    const u = fx * fx * (3.0 - 2.0 * fx);
    const v = fy * fy * (3.0 - 2.0 * fy);
    const a = hash2(xi, yi, seed);
    const b = hash2(xi +% 1, yi, seed);
    const c = hash2(xi, yi +% 1, seed);
    const d = hash2(xi +% 1, yi +% 1, seed);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

fn fbm(x: f64, y: f64, seed: i32, octaves: u32) f64 {
    var sum: f64 = 0;
    var amp: f64 = 0.55;
    var freq: f64 = 1;
    var norm: f64 = 0;
    var o: u32 = 0;
    while (o < octaves) : (o += 1) {
        sum += amp * vnoise(x * freq, y * freq, seed +% @as(i32, @intCast(o)) *% 101);
        norm += amp;
        freq *= 2.03;
        amp *= 0.5;
    }
    return sum / norm;
}

/// Parity hook: the exact fbm used by the frame kernel.
export fn noise_at(x: f64, y: f64, seed: i32, octaves: u32) f64 {
    const oct = if (octaves < 1) 1 else if (octaves > 5) 5 else octaves;
    return fbm(x, y, seed, oct);
}

fn hueChannel(h: f64, s: f64, l: f64, n: f64) f64 {
    const a = s * @min(l, 1.0 - l);
    const k = @mod(n + h * 12.0, 12.0);
    const m = @min(@min(k - 3.0, 9.0 - k), 1.0);
    return l - a * @max(-1.0, m);
}

fn buildPalette(lut: *[768]u8, time: f64, hue_deg: f64) void {
    const base = @mod(hue_deg, 360.0) / 360.0;
    const drift = @mod(time * 0.004, 1.0);
    var i: u32 = 0;
    while (i < 256) : (i += 1) {
        const f = @as(f64, @floatFromInt(i)) / 255.0;
        const h = @mod(base + (f - 0.45) * 0.17 + drift * 0.05 + 1.0, 1.0);
        const l = 0.20 + 0.58 * f;
        lut[i * 3] = toU8Clamp(hueChannel(h, 0.78, l, 0) * 255.0);
        lut[i * 3 + 1] = toU8Clamp(hueChannel(h, 0.78, l, 8) * 255.0);
        lut[i * 3 + 2] = toU8Clamp(hueChannel(h, 0.78, l, 4) * 255.0);
    }
}

// Uint8ClampedArray assignment semantics (round half to even).
fn toU8Clamp(x: f64) u8 {
    if (!(x > 0)) return 0;
    if (x >= 255.0) return 255;
    const f = @floor(x);
    const diff = x - f;
    var r = f;
    if (diff > 0.5) {
        r = f + 1.0;
    } else if (diff == 0.5) {
        if (@mod(f, 2.0) != 0) r = f + 1.0;
    }
    return @intFromFloat(r);
}

/// Fill the static frame buffer; returns the byte length (0 on bad input).
/// `hue_deg` is the page accent hue in degrees.
export fn fill(w: u32, h: u32, time: f64, oct_in: u32, seed: i32, hue_deg: f64) u32 {
    if (w == 0 or h == 0) return 0;
    const n: u64 = @as(u64, w) * @as(u64, h) * 3;
    if (n > MAX_FRAME) return 0;

    const oct = if (oct_in < 1) 1 else if (oct_in > 5) 5 else oct_in;
    const sd: i32 = if (seed == 0) 7 else seed;

    var lut: [768]u8 = undefined;
    buildPalette(&lut, time, hue_deg);

    const inv = 1.0 / @as(f64, @floatFromInt(if (w > h) w else h));
    const t1 = time * 0.055;
    const t2 = time * 0.031;

    var o: usize = 0;
    var y: u32 = 0;
    while (y < h) : (y += 1) {
        const py = @as(f64, @floatFromInt(y)) * inv;
        var x: u32 = 0;
        while (x < w) : (x += 1) {
            const px = @as(f64, @floatFromInt(x)) * inv;

            const q = fbm(px * 3.1 + t1, py * 3.1 - t1 * 0.6, sd, oct);
            const v = fbm(
                px * 2.5 + 1.9 * q + t2,
                py * 2.5 + 1.9 * q + 3.1 - t2 * 0.4,
                sd +% 53,
                oct,
            );

            const vc = 0.5 + (v - 0.5) * 1.35;
            const nn: f64 = if (vc < 0) 0 else if (vc > 1) 1 else vc;
            const mask = (nn - 0.10) / 0.62;
            const m: f64 = if (mask <= 0) 0 else if (mask >= 1) 1 else mask;
            const k: f64 = 0.06 + 0.94 * m;

            var idx: i32 = @intFromFloat(@trunc(nn * 255.0));
            if (idx < 0) idx = 0;
            if (idx > 255) idx = 255;
            const li: usize = @as(usize, @intCast(idx)) * 3;

            frame_buf[o] = toU8Clamp(@as(f64, @floatFromInt(lut[li])) * k);
            frame_buf[o + 1] = toU8Clamp(@as(f64, @floatFromInt(lut[li + 1])) * k);
            frame_buf[o + 2] = toU8Clamp(@as(f64, @floatFromInt(lut[li + 2])) * k);
            o += 3;
        }
    }
    return @intCast(n);
}
