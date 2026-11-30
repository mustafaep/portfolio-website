'use client';

import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { Lang } from '@/components/complexity/shared';
import { ControlButton, LabFrame } from '@/components/study/lab';

/**
 * An image the reader can take apart: pick a channel, pick how a single
 * channel is shown, and read the number under any pixel.
 *
 * The post's claim is that an image is only an array of shape (H, W, 3) and
 * that "showing a channel" is a decision about display, not about data. A still
 * figure can show the three channels side by side, but it cannot show the
 * moment that matters — the same 2D slice turning purple-to-yellow, then gray,
 * then banded, while the numbers under the cursor stay exactly the same.
 *
 * The picture is generated, not a photo: each region exists to make one point.
 * The orange disc is high red / low blue, the white patch is high in all three,
 * the dark green field is low everywhere, the blue triangle lives in B, and the
 * bottom strip is a smooth 0–255 ramp — the place where jet draws edges that
 * are not in the data.
 *
 * The pixel reading is reachable by keyboard: the image takes focus and the
 * arrow keys move a cursor, so nothing here needs a pointer.
 */

const W = 64;
const H = 40;

type Channel = 'rgb' | 0 | 1 | 2;
type Mode = 'gray' | 'viridis' | 'jet' | 'zero';

const COPY = {
  en: {
    label: 'A generated 64 × 40 image, shown as RGB, as a single channel, or through a colormap',
    rgb: 'RGB',
    channels: ['R  [:,:,0]', 'G  [:,:,1]', 'B  [:,:,2]'],
    modes: { gray: "cmap='gray'", viridis: 'viridis', jet: 'jet', zero: 'zero the others' } as const,
    shape: (c: Channel) => (c === 'rgb' ? `shape (${H}, ${W}, 3) · uint8` : `shape (${H}, ${W}) · uint8`),
    noteLabel: 'WHAT YOU ARE SEEING',
    cursor: 'PIXEL',
    hint: 'Hover the image, or focus it and use the arrow keys.',
    notes: {
      rgb: 'All three channels at once. A 3-channel array already carries its colours, so a colormap has nothing to do here — the buttons on the right only apply to a single channel.',
      gray: 'One channel as brightness: 0 is black, 255 is white. Bright means a lot of this colour. Compare the orange disc across R and B.',
      viridis:
        "matplotlib's default for a 2D array. The data has not changed — only the mapping from number to colour. Equal steps in value look like equal steps in colour.",
      jet: 'Same numbers, rainbow map. Look at the ramp at the bottom: it rises smoothly, yet jet paints sharp yellow and cyan bands across it. Those edges are not in the data.',
      zero: 'Still a 3-channel array, with the other two channels set to 0. You see the colour itself rather than its strength — the "only red" look.',
    },
  },
  tr: {
    label: '64 × 40 üretilmiş bir görüntü: RGB, tek kanal ya da renk haritası ile',
    rgb: 'RGB',
    channels: ['R  [:,:,0]', 'G  [:,:,1]', 'B  [:,:,2]'],
    modes: { gray: "cmap='gray'", viridis: 'viridis', jet: 'jet', zero: 'diğerlerini sıfırla' } as const,
    shape: (c: Channel) => (c === 'rgb' ? `shape (${H}, ${W}, 3) · uint8` : `shape (${H}, ${W}) · uint8`),
    noteLabel: 'NE GÖRÜYORSUN',
    cursor: 'PİKSEL',
    hint: 'İmleci görüntünün üzerinde gezdir ya da görüntüye odaklanıp ok tuşlarını kullan.',
    notes: {
      rgb: 'Üç kanal birden. 3 kanallı bir dizi renklerini zaten taşır, bu yüzden renk haritasının burada yapacağı bir şey yok — sağdaki düğmeler yalnızca tek kanala uygulanır.',
      gray: "Tek kanal parlaklık olarak: 0 siyah, 255 beyaz. Parlak, o renkten çok var demek. Turuncu diski R'de ve B'de karşılaştır.",
      viridis:
        "matplotlib'in 2B dizi için varsayılanı. Veri değişmedi — yalnızca sayıdan renge eşleme değişti. Değerdeki eşit adımlar renkte de eşit adım gibi görünür.",
      jet: 'Aynı sayılar, gökkuşağı haritası. Alttaki rampaya bak: değer düzgünce artıyor ama jet üzerine keskin sarı ve camgöbeği bantlar çiziyor. O kenarlar veride yok.',
      zero: 'Hâlâ 3 kanallı bir dizi; diğer iki kanal 0 yapıldı. Rengin gücünü değil kendisini görürsün — "sadece kırmızı" görünümü.',
    },
  },
} as const;

// --- the image ---------------------------------------------------------------

function clamp8(v: number) {
  return Math.max(0, Math.min(255, Math.round(v)));
}

/** Builds the (H, W, 3) uint8 array, row-major, exactly like NumPy would hold it. */
function buildImage(): Uint8ClampedArray {
  const img = new Uint8ClampedArray(W * H * 3);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      // Dark green field with a little texture.
      const n = Math.sin(x * 0.9 + y * 0.4) * 4 + Math.sin(y * 1.3 - x * 0.2) * 3;
      let r = 18 + n;
      let g = 46 + y * 0.6 + n;
      let b = 26 + n;

      // Orange disc: high R, mid G, low B.
      const dx = x - 17;
      const dy = y - 15;
      const d = Math.sqrt(dx * dx + dy * dy);
      if (d < 10) {
        const shade = 1 - (d / 10) * 0.25;
        r = 250 * shade;
        g = 138 * shade;
        b = 28 * shade;
      }

      // White patch: high everywhere.
      if (x >= 33 && x < 41 && y >= 6 && y < 14) {
        r = 242;
        g = 240;
        b = 234;
      }

      // Blue triangle: lives in B.
      const tx = x - 46;
      const ty = y - 4;
      if (ty >= 0 && ty < 22 && tx >= -ty * 0.45 + 6 && tx <= ty * 0.45 + 6) {
        r = 36;
        g = 86;
        b = 226;
      }

      // Bottom strip: a smooth 0–255 ramp in all three channels.
      if (y >= H - 7) {
        const v = (x / (W - 1)) * 255;
        r = g = b = v;
      }

      const i = (y * W + x) * 3;
      img[i] = clamp8(r);
      img[i + 1] = clamp8(g);
      img[i + 2] = clamp8(b);
    }
  }
  return img;
}

// --- colormaps ---------------------------------------------------------------

/** Polynomial fit of matplotlib's viridis (t in 0–1). */
function viridis(t: number): [number, number, number] {
  const c0 = [0.2777273272234177, 0.005407344544966578, 0.3340998053353061];
  const c1 = [0.1050930431085774, 1.404613529898575, 1.384590162594685];
  const c2 = [-0.3308618287255563, 0.214847559468213, 0.09509516302823659];
  const c3 = [-4.634230498983486, -5.799100973351585, -19.33244095627987];
  const c4 = [6.228269936347081, 14.17993336680509, 56.69055260068105];
  const c5 = [4.776384997670288, -13.74514537774601, -65.35303263337234];
  const c6 = [-5.435455855934631, 4.645852612178535, 26.3124352495832];
  const out = [0, 0, 0] as [number, number, number];
  for (let k = 0; k < 3; k++) {
    const v =
      c0[k]! + t * (c1[k]! + t * (c2[k]! + t * (c3[k]! + t * (c4[k]! + t * (c5[k]! + t * c6[k]!)))));
    out[k] = clamp8(v * 255);
  }
  return out;
}

/** matplotlib's jet: piecewise-linear rainbow (t in 0–1). */
function jet(t: number): [number, number, number] {
  const f = (x: number) => clamp8(Math.min(Math.max(1.5 - Math.abs(4 * t - x), 0), 1) * 255);
  return [f(3), f(2), f(1)];
}

// --- component -----------------------------------------------------------------

export function ImageArrayLab({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const img = useMemo(buildImage, []);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [channel, setChannel] = useState<Channel>('rgb');
  const [mode, setMode] = useState<Mode>('gray');
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const ctx = canvasRef.current?.getContext('2d');
    if (!ctx) return;
    const out = ctx.createImageData(W, H);
    for (let p = 0; p < W * H; p++) {
      const i = p * 3;
      const o = p * 4;
      let rgb: [number, number, number];
      if (channel === 'rgb') {
        rgb = [img[i]!, img[i + 1]!, img[i + 2]!];
      } else {
        const v = img[i + channel]!;
        if (mode === 'gray') rgb = [v, v, v];
        else if (mode === 'viridis') rgb = viridis(v / 255);
        else if (mode === 'jet') rgb = jet(v / 255);
        else rgb = [channel === 0 ? v : 0, channel === 1 ? v : 0, channel === 2 ? v : 0];
      }
      out.data[o] = rgb[0];
      out.data[o + 1] = rgb[1];
      out.data[o + 2] = rgb[2];
      out.data[o + 3] = 255;
    }
    ctx.putImageData(out, 0, 0);
  }, [img, channel, mode]);

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * W);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * H);
    if (x >= 0 && x < W && y >= 0 && y < H) setCursor({ x, y });
  }

  function onKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const move = step[e.key];
    if (!move) return;
    e.preventDefault();
    setCursor((c) => {
      const base = c ?? { x: Math.floor(W / 2), y: Math.floor(H / 2) };
      return {
        x: Math.max(0, Math.min(W - 1, base.x + move[0])),
        y: Math.max(0, Math.min(H - 1, base.y + move[1])),
      };
    });
  }

  let reading: string = t.hint;
  if (cursor) {
    const i = (cursor.y * W + cursor.x) * 3;
    reading =
      channel === 'rgb'
        ? `img[${cursor.y}, ${cursor.x}] = [${img[i]}, ${img[i + 1]}, ${img[i + 2]}]`
        : `img[${cursor.y}, ${cursor.x}, ${channel}] = ${img[i + channel]}`;
  }

  const note = channel === 'rgb' ? t.notes.rgb : t.notes[mode];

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
      status={t.shape(channel)}
      noteLabel={t.noteLabel}
      note={note}
    >
      <div className="px-4 py-5 sm:px-5">
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={W}
            height={H}
            tabIndex={0}
            role="img"
            aria-label={t.label}
            onPointerMove={onPointerMove}
            onPointerLeave={() => setCursor(null)}
            onKeyDown={onKeyDown}
            className="block aspect-[64/40] w-full cursor-crosshair [image-rendering:pixelated]"
          />
          {cursor ? (
            <span
              aria-hidden="true"
              className="pointer-events-none absolute border border-accent"
              style={{
                left: `${(cursor.x / W) * 100}%`,
                top: `${(cursor.y / H) * 100}%`,
                width: `${100 / W}%`,
                height: `${100 / H}%`,
              }}
            />
          ) : null}
        </div>
        <p className="mt-3 font-mono text-xs text-muted" aria-live="polite">
          <span className="eyebrow mr-2">{t.cursor}</span>
          <span className="tabular-nums text-ink">{reading}</span>
        </p>
      </div>
    </LabFrame>
  );
}
