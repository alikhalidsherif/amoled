(function attachAttract(global) {
    "use strict";

    const AMOLED = global.AMOLED || (global.AMOLED = {});

    // ------------------------------------------------------------------
    // Cheap deterministic value noise.
    // Integer hash (no PRNG state, no allocation) -> bilinear value noise
    // -> fbm. Everything is a pure function of (x, y, seed) so frames are
    // reproducible for scrubbing and reduced motion.
    // ------------------------------------------------------------------
    function hash2(x, y, seed) {
        let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(seed, 1442695041);
        h = Math.imul(h ^ (h >>> 13), 1274126177);
        return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
    }

    function vnoise(x, y, seed) {
        const xi = Math.floor(x);
        const yi = Math.floor(y);
        const xf = x - xi;
        const yf = y - yi;
        const u = xf * xf * (3 - 2 * xf);
        const v = yf * yf * (3 - 2 * yf);
        const a = hash2(xi, yi, seed);
        const b = hash2(xi + 1, yi, seed);
        const c = hash2(xi, yi + 1, seed);
        const d = hash2(xi + 1, yi + 1, seed);
        return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
    }

    function fbm(x, y, seed, octaves) {
        let sum = 0;
        let amp = 0.55;
        let freq = 1;
        let norm = 0;
        for (let i = 0; i < octaves; i++) {
            sum += amp * vnoise(x * freq, y * freq, seed + i * 101);
            norm += amp;
            freq *= 2.03;
            amp *= 0.5;
        }
        return sum / norm;
    }

    function hslToRgb(h, s, l) {
        const a = s * Math.min(l, 1 - l);
        const f = n => {
            const k = (n + h * 12) % 12;
            return l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
        };
        return [f(0), f(8), f(4)];
    }

    // Palette LUT: one 256-entry hue/lightness ramp per frame, indexed per
    // pixel. Rebuilt each frame (cheap) so the whole field slowly cycles hue.
    const LUT_N = 256;
    const lut = new Uint8ClampedArray(LUT_N * 3);

    function buildPalette(time, hueDeg) {
        const base = (((hueDeg % 360) + 360) % 360) / 360;
        const drift = (time * 0.004) % 1;
        for (let i = 0; i < LUT_N; i++) {
            const f = i / (LUT_N - 1);
            // Analogous sweep around the page accent (the drifting button
            // hue): every stop still reads as "the accent color", with
            // enough spread for the mixing to be visible.
            const hue = (base + (f - 0.45) * 0.17 + drift * 0.05 + 1) % 1;
            const [r, g, b] = hslToRgb(hue, 0.78, 0.20 + 0.58 * f);
            lut[i * 3] = r * 255;
            lut[i * 3 + 1] = g * 255;
            lut[i * 3 + 2] = b * 255;
        }
    }

    /**
     * Ambient attract frame: colors flowing and mixing over black.
     * Two-level domain warp of value-noise fbm mapped through a hue ramp.
     * Output matches the engine framebuffer format
     * (Uint8ClampedArray, RGB, sRGB values).
     *
     * @param {number} width
     * @param {number} height
     * @param {number} t - seconds.
     * @param {{octaves?:number, seed?:number, hue?:number}} [opts]
     *   hue = accent hue in degrees (matches the drifting UI accent).
     */
    function createAttractFrame(width, height, t, opts) {
        const w = Math.max(1, width | 0);
        const h = Math.max(1, height | 0);
        const octaves = Math.max(1, Math.min(5, (opts && opts.octaves) | 0 || 3));
        const seed = (opts && opts.seed) | 0 || 7;
        const hue = opts && typeof opts.hue === "number" && Number.isFinite(opts.hue)
            ? opts.hue : 250;
        const data = new Uint8ClampedArray(w * h * 3);

        const time = Number.isFinite(t) ? t : 0;
        buildPalette(time, hue);

        // Aspect-preserving normalized coordinates (short side = 1).
        const inv = 1 / Math.max(w, h);
        const t1 = time * 0.055;
        const t2 = time * 0.031;

        let o = 0;
        for (let y = 0; y < h; y++) {
            const py = y * inv;
            for (let x = 0; x < w; x++) {
                const px = x * inv;

                // Level 1: a slow scalar warp field.
                const q = fbm(px * 3.1 + t1, py * 3.1 - t1 * 0.6, seed, octaves);

                // Level 2: the visible field, advected by the warp.
                const v = fbm(
                    px * 2.5 + 1.9 * q + t2,
                    py * 2.5 + 1.9 * q + 3.1 - t2 * 0.4,
                    seed + 53,
                    octaves
                );

                // Contrast-expanded field: deeper valleys, hotter ridges,
                // and a much larger share of the frame above the visibility
                // floor (the PenTile emitter response eats a lot of it).
                const vc = 0.5 + (v - 0.5) * 1.35;
                const nn = vc < 0 ? 0 : vc > 1 ? 1 : vc;
                const mask = (nn - 0.10) / 0.62;
                const m = mask <= 0 ? 0 : mask >= 1 ? 1 : mask;
                // Linear falloff with a small floor: the hero overlay and the
                // emitter response both eat a lot of this.
                const k = 0.06 + 0.94 * m;

                const idx = Math.min(LUT_N - 1, Math.max(0, (nn * (LUT_N - 1)) | 0)) * 3;
                data[o++] = lut[idx] * k;
                data[o++] = lut[idx + 1] * k;
                data[o++] = lut[idx + 2] * k;
            }
        }
        return data;
    }

    AMOLED.createAttractFrame = createAttractFrame;
})(window);
