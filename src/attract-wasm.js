// Optional WASM attract kernel (tools/wasm/attract.zig).
//
// Loaded opportunistically: the landing page starts on the JS reference
// (src/attract.js) and swaps to the compiled kernel once it is ready. Any
// failure (no WebAssembly, fetch error, bad module) resolves to null and the
// JS path simply stays in place.
//
// The kernel writes into its own wasm memory; we copy the frame out because
// the caller may hold it across frames (Canvas 2D fallback).

/**
 * @param {string} url - location of the .wasm artifact.
 * @returns {Promise<null | ((w:number,h:number,t:number,opts?:object)=>Uint8ClampedArray|null)>}
 */
export async function loadAttractKernel(url) {
    if (typeof WebAssembly !== "object" || typeof fetch !== "function") return null;
    try {
        const res = await fetch(url);
        if (!res.ok) return null;
        const bytes = await res.arrayBuffer();
        const { instance } = await WebAssembly.instantiate(bytes, {});
        const ex = instance.exports;
        if (!ex || !ex.memory ||
            typeof ex.fill !== "function" ||
            typeof ex.frame_ptr !== "function" ||
            typeof ex.frame_capacity !== "function") {
            return null;
        }

        return function attractFrameWasm(w, h, t, opts) {
            const oct = Math.max(1, Math.min(5, (opts && opts.octaves) | 0 || 3));
            const seed = (opts && opts.seed) | 0 || 7;
            const hue = opts && Number.isFinite(opts.hue) ? opts.hue : 250;
            const n = ex.fill(w | 0, h | 0, Number(t) || 0, oct, seed, hue) >>> 0;
            if (!n || n > ex.frame_capacity()) return null;
            const ptr = ex.frame_ptr();
            if (ptr + n > ex.memory.buffer.byteLength) return null;
            // Copy out of wasm memory: the next kernel call overwrites it.
            return new Uint8ClampedArray(new Uint8Array(ex.memory.buffer, ptr, n));
        };
    } catch (err) {
        return null;
    }
}
