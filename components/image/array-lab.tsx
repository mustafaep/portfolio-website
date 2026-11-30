'use client';

import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { Lang } from '@/components/complexity/shared';
import { ControlButton, LabFrame } from '@/components/study/lab';

/**
 * A photo the reader can take apart: pick a channel, pick how a single channel
 * is shown, and read the number under any pixel.
 *
 * The post's claim is that an image is only an array of shape (H, W, 3) and
 * that "showing a channel" is a decision about display, not about data. A still
 * figure can show the three channels side by side, but it cannot show the
 * moment that matters — the same 2D slice turning purple-to-yellow, then gray,
 * then banded, while the numbers under the cursor stay exactly the same.
 *
 * The photo is the course's own 00-puppy.jpg, loaded at full resolution so the
 * readings match the notebook: shape (1300, 1950, 3), max 216. At that size a
 * single pixel is far smaller than a screen dot, so a 9 × 9 loupe beside the
 * reading shows the grid the numbers come from.
 *
 * Reachable by keyboard: the photo takes focus and the arrow keys move the
 * cursor (Shift moves 25 pixels), so nothing here needs a pointer.
 */

type Channel = 'rgb' | 0 | 1 | 2;
type Mode = 'gray' | 'viridis' | 'jet' | 'zero';

const LOUPE = 9; // pixels per side in the loupe
const LOUPE_PX = 117; // CSS size of the loupe (13 px per image pixel)

const COPY = {
  en: {
    label: 'The puppy photo from the course, shown as RGB, as a single channel, or through a colormap',
    rgb: 'RGB',
    channels: ['R  [:,:,0]', 'G  [:,:,1]', 'B  [:,:,2]'],
    modes: { gray: "cmap='gray'", viridis: 'viridis', jet: 'jet', zero: 'zero the others' } as const,
    shape: (c: Channel, h: number, w: number) =>
      c === 'rgb' ? `shape (${h}, ${w}, 3) · uint8` : `shape (${h}, ${w}) · uint8`,
    loading: 'Loading the image…',
    noteLabel: 'WHAT YOU ARE SEEING',
    cursor: 'PIXEL',
    loupe: '9 × 9 pixels around the cursor',
    hint: 'Hover the photo, or focus it and use the arrow keys (Shift for bigger steps).',
    notes: {
      rgb: 'All three channels at once. A 3-channel array already carries its colours, so a colormap has nothing to do here — the buttons on the right only apply to a single channel.',
      gray: 'One channel as brightness: 0 is black, 255 is white. Bright means a lot of this colour. Compare the orange ears in R and in B, then the white patch on the forehead.',
      viridis:
        "matplotlib's default for a 2D array. The data has not changed — only the mapping from number to colour. Equal steps in value look like equal steps in colour.",
      jet: 'Same numbers, rainbow map. Look at the face: the fur brightens smoothly, yet jet paints sharp yellow and cyan bands across it. Those edges are not in the data.',
      zero: 'Still a 3-channel array, with the other two channels set to 0. You see the colour itself rather than its strength — the "only red" look.',
    },
  },
  tr: {
    label: 'Kurstaki köpek fotoğrafı: RGB, tek kanal ya da renk haritası ile',
    rgb: 'RGB',
    channels: ['R  [:,:,0]', 'G  [:,:,1]', 'B  [:,:,2]'],
    modes: { gray: "cmap='gray'", viridis: 'viridis', jet: 'jet', zero: 'diğerlerini sıfırla' } as const,
    shape: (c: Channel, h: number, w: number) =>
      c === 'rgb' ? `shape (${h}, ${w}, 3) · uint8` : `shape (${h}, ${w}) · uint8`,
    loading: 'Görüntü yükleniyor…',
    noteLabel: 'NE GÖRÜYORSUN',
    cursor: 'PİKSEL',
    loupe: 'imlecin çevresindeki 9 × 9 piksel',
    hint: 'İmleci fotoğrafın üzerinde gezdir ya da fotoğrafa odaklanıp ok tuşlarını kullan (büyük adım için Shift).',
    notes: {
      rgb: 'Üç kanal birden. 3 kanallı bir dizi renklerini zaten taşır, bu yüzden renk haritasının burada yapacağı bir şey yok — sağdaki düğmeler yalnızca tek kanala uygulanır.',
      gray: "Tek kanal parlaklık olarak: 0 siyah, 255 beyaz. Parlak, o renkten çok var demek. Turuncu kulakları R'de ve B'de karşılaştır, sonra alındaki beyaz lekeye bak.",
      viridis:
        "matplotlib'in 2B dizi için varsayılanı. Veri değişmedi — yalnızca sayıdan renge eşleme değişti. Değerdeki eşit adımlar renkte de eşit adım gibi görünür.",
      jet: 'Aynı sayılar, gökkuşağı haritası. Yüze bak: tüyler düzgünce aydınlanıyor ama jet üzerine keskin sarı ve camgöbeği bantlar çiziyor. O kenarlar veride yok.',
      zero: 'Hâlâ 3 kanallı bir dizi; diğer iki kanal 0 yapıldı. Rengin gücünü değil kendisini görürsün — "sadece kırmızı" görünümü.',
    },
  },
} as const;

// --- colormaps, as 256-entry lookup tables -------------------------------------

function clamp8(v: number) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Polynomial fit of matplotlib's viridis (t in 0–1). */
function viridis(t: number): [number, number, number] {
  const c = [
    [0.2777273272234177, 0.005407344544966578, 0.3340998053353061],
    [0.1050930431085774, 1.404613529898575, 1.384590162594685],
    [-0.3308618287255563, 0.214847559468213, 0.09509516302823659],
    [-4.634230498983486, -5.799100973351585, -19.33244095627987],
    [6.228269936347081, 14.17993336680509, 56.69055260068105],
    [4.776384997670288, -13.74514537774601, -65.35303263337234],
    [-5.435455855934631, 4.645852612178535, 26.3124352495832],
  ];
  const out: [number, number, number] = [0, 0, 0];
  for (let k = 0; k < 3; k++) {
    let v = 0;
    for (let i = 6; i >= 0; i--) v = v * t + c[i]![k]!;
    out[k] = clamp8(v * 255);
  }
  return out;
}

/** matplotlib's jet: piecewise-linear rainbow (t in 0–1). */
function jet(t: number): [number, number, number] {
  const f = (x: number) => clamp8(Math.min(Math.max(1.5 - Math.abs(4 * t - x), 0), 1) * 255);
  return [f(3), f(2), f(1)];
}

function lut(fn: (t: number) => [number, number, number]) {
  const table = new Uint8Array(256 * 3);
  for (let v = 0; v < 256; v++) table.set(fn(v / 255), v * 3);
  return table;
}

const LUTS = { viridis: lut(viridis), jet: lut(jet) };

// --- component -----------------------------------------------------------------

type Loaded = { w: number; h: number; rgba: Uint8ClampedArray };

export function ImageArrayLab({ lang, src }: { lang: Lang; src: string }) {
  const t = COPY[lang];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const loupeRef = useRef<HTMLCanvasElement>(null);
  const renderedRef = useRef<Uint8ClampedArray | null>(null);
  const [img, setImg] = useState<Loaded | null>(null);
  const [channel, setChannel] = useState<Channel>('rgb');
  const [mode, setMode] = useState<Mode>('gray');
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  // Load the photo once and keep its raw pixels.
  useEffect(() => {
    let cancelled = false;
    const el = new Image();
    el.decoding = 'async';
    el.onload = () => {
      if (cancelled) return;
      const w = el.naturalWidth;
      const h = el.naturalHeight;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(el, 0, 0);
      setImg({ w, h, rgba: ctx.getImageData(0, 0, w, h).data });
    };
    el.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  // Render the current view.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    canvas.width = img.w;
    canvas.height = img.h;
    const out = ctx.createImageData(img.w, img.h);
    const s = img.rgba;
    const d = out.data;
    const n = img.w * img.h;
    if (channel === 'rgb') {
      d.set(s);
    } else {
      const table = mode === 'viridis' || mode === 'jet' ? LUTS[mode] : null;
      for (let p = 0; p < n; p++) {
        const o = p * 4;
        const v = s[o + channel]!;
        if (table) {
          d[o] = table[v * 3]!;
          d[o + 1] = table[v * 3 + 1]!;
          d[o + 2] = table[v * 3 + 2]!;
        } else if (mode === 'gray') {
          d[o] = d[o + 1] = d[o + 2] = v;
        } else {
          d[o] = channel === 0 ? v : 0;
          d[o + 1] = channel === 1 ? v : 0;
          d[o + 2] = channel === 2 ? v : 0;
        }
        d[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
    renderedRef.current = d;
  }, [img, channel, mode]);

  // Draw the loupe from the rendered view.
  useEffect(() => {
    const loupe = loupeRef.current;
    const d = renderedRef.current;
    if (!loupe || !img || !d || !cursor) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const out = ctx.createImageData(LOUPE, LOUPE);
    const half = (LOUPE - 1) / 2;
    for (let j = 0; j < LOUPE; j++) {
      for (let i = 0; i < LOUPE; i++) {
        const x = cursor.x - half + i;
        const y = cursor.y - half + j;
        const o = (j * LOUPE + i) * 4;
        if (x < 0 || y < 0 || x >= img.w || y >= img.h) continue;
        const so = (y * img.w + x) * 4;
        out.data[o] = d[so]!;
        out.data[o + 1] = d[so + 1]!;
        out.data[o + 2] = d[so + 2]!;
        out.data[o + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, [cursor, img, channel, mode]);

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!img) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * img.w);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * img.h);
    if (x >= 0 && x < img.w && y >= 0 && y < img.h) setCursor({ x, y });
  }

  function onKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    if (!img) return;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = step[e.key];
    if (!move) return;
    e.preventDefault();
    const k = e.shiftKey ? 25 : 1;
    setCursor((c) => {
      const base = c ?? { x: Math.floor(img.w / 2), y: Math.floor(img.h / 2) };
      return {
        x: Math.max(0, Math.min(img.w - 1, base.x + move[0] * k)),
        y: Math.max(0, Math.min(img.h - 1, base.y + move[1] * k)),
      };
    });
  }

  let reading: string = img ? t.hint : t.loading;
  if (img && cursor) {
    const o = (cursor.y * img.w + cursor.x) * 4;
    const s = img.rgba;
    reading =
      channel === 'rgb'
        ? `img[${cursor.y}, ${cursor.x}] = [${s[o]}, ${s[o + 1]}, ${s[o + 2]}]`
        : `img[${cursor.y}, ${cursor.x}, ${channel}] = ${s[o + channel]}`;
  }

  const note = channel === 'rgb' ? t.notes.rgb : t.notes[mode];
  const cell = 100 / LOUPE;

  return (
    <LabFrame
      tabs={
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.label}>
          <ControlButton primary={channel === 'rgb'} onClick={() => setChannel('rgb')}>
            {t.rgb}
          </ControlButton>
          {([0, 1, 2] as const).map((c) => (
            <ControlButton key={c} primary={channel === c} onClick={() => setChannel(c)}>
              {t.channels[c]}
            </ControlButton>
          ))}
        </div>
      }
      controls={(['gray', 'viridis', 'jet', 'zero'] as const).map((m) => (
        <ControlButton
          key={m}
          primary={channel !== 'rgb' && mode === m}
          disabled={channel === 'rgb'}
          onClick={() => setMode(m)}
        >
          {t.modes[m]}
        </ControlButton>
      ))}
      status={img ? t.shape(channel, img.h, img.w) : undefined}
      noteLabel={t.noteLabel}
      note={note}
    >
      <div className="px-4 py-5 sm:px-5">
        <div className="relative bg-surface" style={{ aspectRatio: img ? `${img.w} / ${img.h}` : '3 / 2' }}>
          <canvas
            ref={canvasRef}
            tabIndex={0}
            role="img"
            aria-label={t.label}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setCursor(null)}
            onKeyDown={onKeyDown}
            className="block h-full w-full cursor-crosshair"
          />
          {img && cursor ? (
            <>
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 w-px bg-accent/70"
                style={{ left: `${((cursor.x + 0.5) / img.w) * 100}%` }}
              />
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 h-px bg-accent/70"
                style={{ top: `${((cursor.y + 0.5) / img.h) * 100}%` }}
              />
            </>
          ) : null}
        </div>

        <div className="mt-4 flex flex-wrap items-start gap-x-6 gap-y-3">
          <figure className="shrink-0" aria-hidden={!cursor}>
            <div className="relative border border-line bg-surface" style={{ width: LOUPE_PX, height: LOUPE_PX }}>
              <canvas
                ref={loupeRef}
                width={LOUPE}
                height={LOUPE}
                className={`block h-full w-full [image-rendering:pixelated] ${cursor ? '' : 'invisible'}`}
              />
              {cursor ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute border border-accent"
                  style={{
                    left: `${cell * ((LOUPE - 1) / 2)}%`,
                    top: `${cell * ((LOUPE - 1) / 2)}%`,
                    width: `${cell}%`,
                    height: `${cell}%`,
                  }}
                />
              ) : null}
            </div>
            <figcaption className="mt-1.5 font-mono text-[0.65rem] text-muted">{t.loupe}</figcaption>
          </figure>
          <p className="min-w-0 flex-1 pt-1 font-mono text-xs text-muted" aria-live="polite">
            <span className="eyebrow mr-2">{t.cursor}</span>
            <span className="tabular-nums text-ink">{reading}</span>
          </p>
        </div>
      </div>
    </LabFrame>
  );
}
