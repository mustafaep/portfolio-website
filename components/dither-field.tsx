'use client';

import { useEffect, useRef } from 'react';

/**
 * Hero figure: an abstract scene — a lit sphere inside a tilted orbit, over a
 * faint drifting field — rendered with 8×8 ordered (Bayer) dithering.
 *
 * Everything is 1-bit: each cell is either "ink" or transparent. Three tones
 * come from the theme, read from CSS custom properties so the figure follows
 * light/dark without its own palette:
 *   --c-ink     the sphere and orbit
 *   --c-muted   the background field (kept sparse and quiet)
 *   --c-accent  the specular highlight only — the single accent rule holds
 *
 * Around the pointer the dither resolution triples (6px cells → 2px cells),
 * so the cursor works like a loupe that resolves the image.
 *
 * Cost control: the canvas renders at 1/CELL of CSS resolution and is scaled
 * up with `image-rendering: pixelated`; the coarse field is computed once per
 * block, the fine field only inside the loupe; frames are capped at ~30fps
 * and the loop stops whenever the figure is off-screen or the tab is hidden.
 * With `prefers-reduced-motion` a single still frame is drawn.
 */

const CELL = 2; // CSS px per fine cell
const COARSE = 3; // fine cells per coarse block → 6px dots
const LOUPE = 96; // loupe radius, CSS px
const FRAME_MS = 1000 / 30;

// 8×8 Bayer matrix, normalised to (0, 1) thresholds.
const BAYER = (() => {
  const m = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ];
  return Float32Array.from(m, (v) => (v + 0.5) / 64);
})();

type Rgba = number; // packed little-endian ABGR for a Uint32 view of ImageData

/** Resolve any CSS colour (oklch included) to packed RGBA via a 1×1 canvas. */
function resolveColor(css: string, alpha = 255): Rgba {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return ((alpha << 24) | (b << 16) | (g << 8) | r) >>> 0;
}

function readPalette() {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(name).trim() || '#888';
  return {
    ink: resolveColor(v('--c-ink'), 235),
    muted: resolveColor(v('--c-muted'), 150),
    accent: resolveColor(v('--c-accent'), 255),
  };
}

// Tone classes returned by the scene sampler.
const T_FIELD = 1;
const T_BODY = 2;
const T_SPEC = 3;

export function DitherField({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let palette = readPalette();

    let W = 0; // fine-grid width/height
    let H = 0;
    let image: ImageData | null = null;
    let px: Uint32Array | null = null;
    // Coarse grid caches: luminance + tone per block.
    let cw = 0;
    let ch = 0;
    let coarseL = new Float32Array(0);
    let coarseT = new Uint8Array(0);

    // Pointer in fine-cell coordinates; -1e6 = no pointer.
    let pX = -1e6;
    let pY = -1e6;
    // Smoothed light direction target (normalised scene coords).
    let lightX = -0.55;
    let lightY = -0.6;

    // --- scene ------------------------------------------------------------
    // Sampler writes into these to avoid allocating per call.
    let outL = 0;
    let outT = 0;

    function sample(x: number, y: number, t: number) {
      // Normalised coordinates: sphere radius = 1 unit.
      const R = Math.min(W * 0.36, H * 0.4);
      const cx = W * 0.6;
      const cy = H * 0.52;
      const sx = (x - cx) / R;
      const sy = (y - cy) / R;
      const d2 = sx * sx + sy * sy;

      // Orbit: an ellipse tilted by ~-18°, drawn as a thin band.
      const ca = 0.951;
      const sa = -0.309;
      const ox = sx * ca - sy * sa;
      const oy = sx * sa + sy * ca;
      const er = Math.sqrt((ox / 1.75) * (ox / 1.75) + (oy / 0.42) * (oy / 0.42));
      const onOrbit = Math.abs(er - 1) < 0.05 + 0.015 * Math.sin(ox * 3 + t * 0.8);
      const orbitBehind = oy < 0 && d2 < 1; // hidden by the sphere on its far side

      if (d2 < 1) {
        if (onOrbit && !orbitBehind) {
          outL = 0.82;
          outT = T_BODY;
          return;
        }
        const nz = Math.sqrt(1 - d2);
        // Light from the pointer side, slightly toward the viewer.
        let lx = lightX;
        let ly = lightY;
        const lz = 0.62;
        const ll = Math.sqrt(lx * lx + ly * ly + lz * lz);
        lx /= ll;
        ly /= ll;
        const lzn = lz / ll;
        const diffuse = Math.max(0, sx * lx + sy * ly + nz * lzn);

        // Latitude bands that drift — reads as surface, not as a flat disc.
        const lat = Math.asin(Math.max(-1, Math.min(1, sy)));
        const bands = Math.sin(lat * 9 + Math.sin(sx * 2.4 + t * 0.35) * 0.9);

        // Blinn-ish specular toward the viewer.
        const hx = lx;
        const hy = ly;
        const hz = lzn + 1;
        const hl = Math.sqrt(hx * hx + hy * hy + hz * hz);
        const spec = Math.pow(Math.max(0, (sx * hx + sy * hy + nz * hz) / hl), 160);

        // Limb darkening keeps the edge crisp against the field.
        outL = Math.min(1, diffuse * 0.86 + bands * 0.07 + 0.04) * (0.55 + 0.45 * nz);
        outT = spec > 0.5 ? T_SPEC : T_BODY;
        if (outT === T_SPEC) outL = 1;
        return;
      }

      if (onOrbit) {
        outL = 0.78;
        outT = T_BODY;
        return;
      }

      // Background: a slow interference field, very sparse.
      const f =
        Math.sin(x * 0.045 + t * 0.5) * Math.sin(y * 0.06 - t * 0.37) +
        0.6 * Math.sin((x + y) * 0.021 - t * 0.23);
      // Falls off with distance from the sphere so the edges stay calm.
      const fall = Math.max(0, 1 - (Math.sqrt(d2) - 1) * 0.55);
      outL = Math.max(0, 0.08 + f * 0.07) * fall;
      outT = T_FIELD;
    }

    // --- render -----------------------------------------------------------
    function colorFor(tone: number): Rgba {
      return tone === T_SPEC ? palette.accent : tone === T_BODY ? palette.ink : palette.muted;
    }

    function render(t: number) {
      if (!image || !px || W === 0 || H === 0) return;

      // 1. Coarse field, one sample per block.
      for (let by = 0; by < ch; by++) {
        for (let bx = 0; bx < cw; bx++) {
          sample((bx + 0.5) * COARSE, (by + 0.5) * COARSE, t);
          const i = by * cw + bx;
          coarseL[i] = outL;
          coarseT[i] = outT;
        }
      }

      // 2. Paint coarse blocks.
      px.fill(0);
      for (let by = 0; by < ch; by++) {
        for (let bx = 0; bx < cw; bx++) {
          const i = by * cw + bx;
          if (coarseL[i]! <= BAYER[((by & 7) << 3) | (bx & 7)]!) continue;
          const col = colorFor(coarseT[i]!);
          const x0 = bx * COARSE;
          const y0 = by * COARSE;
          // Leave a 1-cell gutter so blocks read as dots, not a solid mass.
          const x1 = Math.min(x0 + COARSE - 1, W);
          const y1 = Math.min(y0 + COARSE - 1, H);
          for (let y = y0; y < y1; y++) {
            const row = y * W;
            for (let x = x0; x < x1; x++) px[row + x] = col;
          }
        }
      }

      // 3. Loupe: re-render the area under the pointer at full resolution.
      const r = LOUPE / CELL;
      if (pX > -r && pY > -r && pX < W + r && pY < H + r) {
        const xs = Math.max(0, Math.floor(pX - r));
        const xe = Math.min(W, Math.ceil(pX + r));
        const ys = Math.max(0, Math.floor(pY - r));
        const ye = Math.min(H, Math.ceil(pY + r));
        const r2 = r * r;
        const edge = (r - 1.2) * (r - 1.2);
        for (let y = ys; y < ye; y++) {
          const dy = y - pY;
          const row = y * W;
          for (let x = xs; x < xe; x++) {
            const dx = x - pX;
            const dd = dx * dx + dy * dy;
            if (dd > r2) continue;
            if (dd > edge) {
              // Hairline ring marks the loupe boundary.
              px[row + x] = palette.accent;
              continue;
            }
            sample(x + 0.5, y + 0.5, t);
            px[row + x] =
              outL > BAYER[((y & 7) << 3) | (x & 7)]! ? colorFor(outT) : 0;
          }
        }
      }

      ctx!.putImageData(image, 0, 0);
    }

    // --- sizing -------------------------------------------------------------
    function resize() {
      const rect = canvas!.getBoundingClientRect();
      const w = Math.max(1, Math.ceil(rect.width / CELL));
      const h = Math.max(1, Math.ceil(rect.height / CELL));
      if (w === W && h === H) return;
      W = w;
      H = h;
      canvas!.width = W;
      canvas!.height = H;
      image = ctx!.createImageData(W, H);
      px = new Uint32Array(image.data.buffer);
      cw = Math.ceil(W / COARSE);
      ch = Math.ceil(H / COARSE);
      coarseL = new Float32Array(cw * ch);
      coarseT = new Uint8Array(cw * ch);
    }

    // --- loop ---------------------------------------------------------------
    let raf = 0;
    let last = 0;
    let visible = true;
    const start = performance.now();
    // Light eases toward its target so pointer moves feel weighted.
    let targetLX = lightX;
    let targetLY = lightY;

    function frame(now: number) {
      raf = 0;
      if (!visible || document.hidden) return;
      raf = requestAnimationFrame(frame);
      if (now - last < FRAME_MS) return;
      last = now;
      const t = (now - start) / 1000;

      if (pX < -1e5) {
        // Idle: the light orbits slowly.
        targetLX = Math.cos(t * 0.25) * 0.8;
        targetLY = -0.45 + Math.sin(t * 0.25) * 0.35;
      }
      lightX += (targetLX - lightX) * 0.08;
      lightY += (targetLY - lightY) * 0.08;
      render(t);
    }

    function kick() {
      if (reduced) {
        render(4);
        return;
      }
      if (!raf && visible && !document.hidden) raf = requestAnimationFrame(frame);
    }

    resize();
    kick();
    if (reduced) render(4);

    const ro = new ResizeObserver(() => {
      resize();
      if (reduced) render(4);
    });
    ro.observe(canvas);

    const io = new IntersectionObserver(([entry]) => {
      visible = entry?.isIntersecting ?? true;
      kick();
    });
    io.observe(canvas);

    const onVisibility = () => kick();
    document.addEventListener('visibilitychange', onVisibility);

    // The theme toggles a class on <html>; re-read the palette when it does.
    const mo = new MutationObserver(() => {
      palette = readPalette();
      if (reduced) render(4);
    });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    function onPointerMove(e: PointerEvent) {
      if (reduced || e.pointerType === 'touch') return;
      const rect = canvas!.getBoundingClientRect();
      pX = (e.clientX - rect.left) / CELL;
      pY = (e.clientY - rect.top) / CELL;
      // Light comes from the pointer's side of the sphere.
      const R = Math.min(W * 0.36, H * 0.4);
      targetLX = Math.max(-1.4, Math.min(1.4, (pX - W * 0.6) / R));
      targetLY = Math.max(-1.4, Math.min(1.4, (pY - H * 0.52) / R));
    }
    function onPointerLeave() {
      pX = pY = -1e6;
    }
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    document.documentElement.addEventListener('pointerleave', onPointerLeave);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      mo.disconnect();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pointermove', onPointerMove);
      document.documentElement.removeEventListener('pointerleave', onPointerLeave);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      className={`block h-full w-full [image-rendering:pixelated] ${className}`}
    />
  );
}
