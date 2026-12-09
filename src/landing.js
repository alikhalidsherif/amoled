// Landing page boot (px.ali.et): a live AMOLED simulation behind the hero.
// Frame source is the flowing-color attract field (src/attract.js); falls
// back to the static test pattern if anything is unavailable.
import { loadAttractKernel } from "./attract-wasm.js";

{
    const AMOLED = window.AMOLED || (window.AMOLED = {});

    const GPUPentileSimulator = AMOLED.GPUPentileSimulator;
    const AMOLEDRenderer = AMOLED.AMOLEDRenderer;
    const createAttractFrame = AMOLED.createAttractFrame;

    // Device capacity -> pitch (px per subpixel cell), DPR cap, logical
    // resolution and noise detail. Low-tier phones get a visibly coarser
    // grid and a cheaper field; desktops get the fine grid. Supersampling
    // stays at 1x here — the attract loop is ambient, not a specimen render.
    function detectTier() {
        const mem = navigator.deviceMemory || 8;          // Chromium-only
        const cores = navigator.hardwareConcurrency || 8;
        const small = Math.min(screen.width, screen.height) <= 500;
        const coarse = window.devicePixelRatio > 1.5 ? 1 : 0;
        const score = (mem <= 2 ? 2 : mem <= 4 ? 1 : 0) + (cores <= 4 ? 1 : 0) + small + coarse;
        if (score >= 3) return { pitch: 10, dpr: 1, width: 190, octaves: 2 };
        if (score >= 1) return { pitch: 6, dpr: 1.5, width: 300, octaves: 2 };
        return { pitch: 4, dpr: 2, width: 380, octaves: 3 };
    }

    const tier = detectTier();

    function createSimulator() {
        const options = {
            containerSelector: "#display-shell",
            canvasSelector: "#display",
            maxDevicePixelRatio: tier.dpr,
            supersample: 1,
            autoPixelScale: false,
            pixelScale: tier.pitch,
            targetLogicalWidth: tier.width
        };
        if (GPUPentileSimulator && GPUPentileSimulator.isSupported()) {
            try {
                return new GPUPentileSimulator(options);
            } catch (err) {
                console.warn("[landing] GPU simulator unavailable, using Canvas 2D:", err);
                const old = document.getElementById("display");
                const fresh = old.cloneNode(false);
                old.parentNode.replaceChild(fresh, old);
            }
        }
        return new AMOLEDRenderer(options);
    }

    const sim = createSimulator();
    const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;

    // Upgrade to the compiled kernel once it arrives; the JS reference runs
    // until then (and forever if anything fails). Reduced motion renders one
    // static frame, so the wasm fetch would be pure waste there.
    let attractFrame = createAttractFrame;
    if (!reduceMotion) {
        loadAttractKernel("/src/attract.wasm").then(kernel => {
            if (kernel) attractFrame = kernel;
        });
    }

    let frame = null;
    let last = 0;
    let raf = 0;
    const FPS = 30;

    function renderFrame(t) {
        if (!createAttractFrame) return;
        const stats = sim.getStats();
        const w = stats.gridCols;
        const h = stats.gridRows;
        // Read the SAME value the buttons render from (--h), so the field and
        // the UI accent can never lead or lag each other. The drift updates at
        // 10 Hz in 0.3° steps, which is below the perceptual threshold.
        const hue = window.__hueDrift ? window.__hueDrift.current() : 250;
        const opts = { octaves: tier.octaves, seed: 7, hue };
        frame = attractFrame(w, h, t, opts) || createAttractFrame(w, h, t, opts);
        sim.loadFrameBuffer(w, h, frame);
    }

    function loop(now) {
        raf = requestAnimationFrame(loop);
        if (now - last < 1000 / FPS) return;
        last = now;
        renderFrame(now / 1000);
    }

    function start() {
        if (raf) return;
        if (!heroVisible || document.hidden) return;
        if (reduceMotion) { renderFrame(4.2); return; }
        raf = requestAnimationFrame(loop);
    }

    function stop() {
        if (raf) cancelAnimationFrame(raf);
        raf = 0;
    }

    // The hero is only the first screen — once it scrolls out of view the
    // fixed canvas is hidden behind the content tray, so stop burning frames.
    let heroVisible = true;
    const heroEl = document.getElementById("hero");
    if (heroEl && "IntersectionObserver" in window) {
        new IntersectionObserver(entries => {
            heroVisible = entries[0].isIntersecting;
            if (heroVisible) start(); else stop();
        }, { threshold: 0 }).observe(heroEl);
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) stop(); else start();
    });

    window.__landing = {
        sim,
        tier,
        renderFrame,
        // "js" until the compiled kernel swaps in ("wasm" afterwards).
        attractKernel: () => (attractFrame === createAttractFrame ? "js" : "wasm")
    };
    start();
}
