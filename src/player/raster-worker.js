// CPU rasterization worker (module worker).
//
// The runtime sends the normalized SceneDefinition once per scene identity,
// then one { type: "raster", seq, t, width, height } per frame. Only the
// latest request matters: the runtime drops superseded ticks before they
// reach us, and tags every request with a sequence number so late results
// can be discarded on the main thread.
//
// Media scenes (image/gif/video) never come here: their decoders are
// DOM-bound. The runtime keeps those on the main thread.

import { rasterize } from "../scene/rasterizer.js";

let definition = null;

self.onmessage = (event) => {
    const msg = event.data;
    if (!msg) return;

    if (msg.type === "scene") {
        definition = msg.definition;
        return;
    }

    if (msg.type !== "raster") return;

    if (!definition) {
        self.postMessage({ type: "error", seq: msg.seq, message: "raster worker has no scene" });
        return;
    }

    const width = msg.width | 0;
    const height = msg.height | 0;
    const expected = width * height * 3;
    // Reuse the transferred buffer only when it matches this frame size.
    const out = msg.buffer && msg.buffer.byteLength === expected
        ? new Uint8ClampedArray(msg.buffer)
        : undefined;

    try {
        const frame = rasterize(
            definition,
            msg.t,
            { width, height },
            {},
            out
        );
        self.postMessage(
            { type: "frame", seq: msg.seq, width, height, buffer: frame.buffer },
            [frame.buffer]
        );
    } catch (err) {
        self.postMessage({ type: "error", seq: msg.seq, message: String(err && err.message || err) });
    }
};
