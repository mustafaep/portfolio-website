'use client';

import Image from 'next/image';
import { useCallback, useEffect, useRef, useState } from 'react';

/**
 * A screenshot shown as a 1-bit ordered dither in the theme's own ink, which
 * resolves into the real colour image on hover or keyboard focus — the same
 * visual language as the hero figure, applied to real work.
 *
 * Layering: the colour <Image> sits underneath; a canvas holding the dithered
 * version sits on top and fades out. The parent card must carry Tailwind's
 * `group` class, so hovering anywhere on the card resolves its image.
 *
 * Fallbacks, in the order they matter:
 * - No JavaScript: the canvas is only displayed once next-themes has put
 *   `.light`/`.dark` on <html>, which only happens with JS — so a no-JS reader
 *   simply sees the colour screenshot. Crawlers get the <img> and its alt.
 * - Touch screens have no hover: the image develops into colour once, when it
 *   is mostly in view, instead of staying dithered forever.
 * - Reduced motion: the global stylesheet cuts the fade to an instant swap.
 *
 * The dither is auto-levelled (2nd–98th percentile stretch) because most of
 * these screenshots are dark UIs whose detail sits in a narrow band of values;
 * without it they dither to an almost empty field.
 */

const CELL = 2; // CSS px per dither cell

const BAYER = (() => {
  const m = [
    0, 32, 8, 40, 2, 34, 10, 42, 48, 16, 56, 24, 50, 18, 58, 26, 12, 44, 4, 36, 14, 46, 6, 38,
    60, 28, 52, 20, 62, 30, 54, 22, 3, 35, 11, 43, 1, 33, 9, 41, 51, 19, 59, 27, 49, 17, 57, 25,
    15, 47, 7, 39, 13, 45, 5, 37, 63, 31, 55, 23, 61, 29, 53, 21,
  ];
  return Float32Array.from(m, (v) => (v + 0.5) / 64);
})();

function cssColorToRgb(css: string): [number, number, number] {
  const c = document.createElement('canvas');
  c.width = c.height = 1;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = css;
  ctx.fillRect(0, 0, 1, 1);
  const [r = 0, g = 0, b = 0] = ctx.getImageData(0, 0, 1, 1).data;
  return [r, g, b];
}

function readTheme() {
  const s = getComputedStyle(document.documentElement);
  const bg = cssColorToRgb(s.getPropertyValue('--c-surface').trim() || '#888');
  // Dots in the muted tone, not full ink: a listing of screenshots in full
  // contrast reads as a wall of noise, and the colour reveal lands harder
  // from a quieter starting point.
  const ink = cssColorToRgb(s.getPropertyValue('--c-muted').trim() || '#000');
  const lum = ([r, g, b]: [number, number, number]) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
  // On a light surface the ink is dark, so a dot means "dark here": invert.
  return { bg, ink, invert: lum(bg) > lum(ink) };
}

export function DitherImage({
  src,
  alt,
  sizes = '(min-width: 768px) 33vw, 100vw',
  className = '',
}: {
  src: string;
  alt: string;
  sizes?: string;
  className?: string;
}) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [developed, setDeveloped] = useState(false);

  const draw = useCallback(() => {
    const img = imgRef.current;
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!img || !canvas || !wrap || !img.complete || img.naturalWidth === 0) return;

    const W = Math.max(1, Math.round(wrap.clientWidth / CELL));
    const H = Math.max(1, Math.round(wrap.clientHeight / CELL));
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    // object-cover the source into the W×H grid.
    const scale = Math.max(W / img.naturalWidth, H / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, (W - dw) / 2, (H - dh) / 2, dw, dh);

    const data = ctx.getImageData(0, 0, W, H);
    const px = data.data;
    const n = W * H;
    const L = new Float32Array(n);
    const hist = new Uint32Array(256);
    for (let p = 0; p < n; p++) {
      const o = p * 4;
      const l = 0.2126 * px[o]! + 0.7152 * px[o + 1]! + 0.0722 * px[o + 2]!;
      L[p] = l;
      hist[Math.min(255, l | 0)]!++;
    }
    // Percentile stretch.
    let lo = 0;
    let hi = 255;
    for (let acc = 0, v = 0; v < 256; v++) {
      acc += hist[v]!;
      if (acc >= n * 0.02) {
        lo = v;
        break;
      }
    }
    for (let acc = 0, v = 255; v >= 0; v--) {
      acc += hist[v]!;
      if (acc >= n * 0.02) {
        hi = v;
        break;
      }
    }
    const range = Math.max(16, hi - lo);

    const { bg, ink, invert } = readTheme();
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const p = y * W + x;
        let t = Math.min(1, Math.max(0, (L[p]! - lo) / range));
        if (invert) t = 1 - t;
        // Keep the ends off solid: a dark UI on a light theme would otherwise
        // dither into a block of ink and lose the texture that reads as dither.
        t = 0.05 + t * 0.72;
        const on = t > BAYER[((y & 7) << 3) | (x & 7)]!;
        const c = on ? ink : bg;
        const o = p * 4;
        px[o] = c[0];
        px[o + 1] = c[1];
        px[o + 2] = c[2];
        px[o + 3] = 255;
      }
    }
    ctx.putImageData(data, 0, 0);
    canvas.dataset.ready = 'true';
  }, []);

  useEffect(() => {
    const wrap = wrapRef.current;
    if (!wrap) return;

    let lastW = wrap.clientWidth;
    const ro = new ResizeObserver(() => {
      if (Math.abs(wrap.clientWidth - lastW) < 8) return;
      lastW = wrap.clientWidth;
      draw();
    });
    ro.observe(wrap);

    const mo = new MutationObserver(draw);
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });

    let io: IntersectionObserver | null = null;
    if (window.matchMedia('(hover: none)').matches) {
      io = new IntersectionObserver(
        ([entry]) => {
          if (entry?.isIntersecting) {
            setDeveloped(true);
            io?.disconnect();
          }
        },
        { threshold: 0.75 },
      );
      io.observe(wrap);
    }

    // The image may already be complete from cache before onLoad is wired.
    draw();

    return () => {
      ro.disconnect();
      mo.disconnect();
      io?.disconnect();
    };
  }, [draw]);

  return (
    <div
      ref={wrapRef}
      className={`relative aspect-[16/10] overflow-hidden border border-line bg-surface ${className}`}
    >
      <Image
        ref={imgRef}
        src={src}
        alt={alt}
        fill
        sizes={sizes}
        className="object-cover"
        onLoad={draw}
      />
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        className={`absolute inset-0 hidden h-full w-full bg-surface transition-opacity duration-500 ease-out [image-rendering:pixelated] group-hover:opacity-0 group-focus-visible:opacity-0 group-focus-within:opacity-0 [:is(.dark,.light)_&]:block ${
          developed ? 'opacity-0' : ''
        }`}
      />
    </div>
  );
}
