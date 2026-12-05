'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent } from 'react';

import type { Lang } from '@/components/complexity/shared';
import { ControlButton, LabFrame } from '@/components/study/lab';

/**
 * Two things from the drawing notebook that a still figure only half shows.
 *
 * "Same tuple" redraws the notebook's blank_image scene from the same six calls
 * and lets the reader switch who reads the colour tuples: matplotlib reads them
 * as (R, G, B), an OpenCV window as (B, G, R). The code list beside it keeps the
 * tuples fixed and only the swatches change.
 *
 * "Thickness" zooms into a 60 × 40 corner of an image, one cell per pixel, and
 * draws cv2.rectangle((20, 10), (40, 30)) at a few thicknesses. The dashed line
 * is the rectangle that was asked for; the filled cells are what gets painted —
 * half of the thickness falls outside it.
 */

type Tab = 'tuple' | 'thickness';
type Reader = 'plt' | 'cv2';
type RGB = readonly [number, number, number];

const SIZE = 512;

type Shape =
  | { kind: 'rect'; p1: [number, number]; p2: [number, number]; t: number }
  | { kind: 'circle'; c: [number, number]; r: number; t: number }
  | { kind: 'line'; p1: [number, number]; p2: [number, number]; t: number }
  | { kind: 'text'; org: [number, number] };

const SCENE: { code: string; color: RGB; shape: Shape }[] = [
  {
    code: 'cv2.rectangle(img, (384, 20), (500, 150), (0, 255, 0), 10)',
    color: [0, 255, 0],
    shape: { kind: 'rect', p1: [384, 20], p2: [500, 150], t: 10 },
  },
  {
    code: 'cv2.rectangle(img, (200, 200), (300, 300), (0, 0, 255), 10)',
    color: [0, 0, 255],
    shape: { kind: 'rect', p1: [200, 200], p2: [300, 300], t: 10 },
  },
  {
    code: 'cv2.circle(img, (100, 100), 50, (255, 0, 0), 8)',
    color: [255, 0, 0],
    shape: { kind: 'circle', c: [100, 100], r: 50, t: 8 },
  },
  {
    code: 'cv2.circle(img, (400, 400), 50, (255, 0, 0), -1)',
    color: [255, 0, 0],
    shape: { kind: 'circle', c: [400, 400], r: 50, t: -1 },
  },
  {
    code: 'cv2.line(img, (0, 0), (512, 512), (102, 255, 255), 5)',
    color: [102, 255, 255],
    shape: { kind: 'line', p1: [0, 0], p2: [512, 512], t: 5 },
  },
  {
    code: "cv2.putText(img, 'Hello', (10, 500), font, 4, (255, 255, 255), 3)",
    color: [255, 255, 255],
    shape: { kind: 'text', org: [10, 500] },
  },
];

const THICKNESSES = [1, 4, 10, -1] as const;
type Thickness = (typeof THICKNESSES)[number];

// The zoomed corner: a 60 × 40 pixel patch with the rectangle (20, 10)–(40, 30).
const GW = 60;
const GH = 40;
const P1: [number, number] = [20, 10];
const P2: [number, number] = [40, 30];

const COPY = {
  en: {
    tabs: { tuple: 'Same tuple, two readers', thickness: 'Thickness' },
    label: 'A 512 × 512 image with two rectangles, two circles, a line and the word Hello',
    gridLabel: 'A 60 × 40 pixel patch, one cell per pixel, with a rectangle from (20, 10) to (40, 30)',
    readers: { plt: 'plt.imshow → (R, G, B)', cv2: 'cv2.imshow → (B, G, R)' },
    names: {
      '0,255,0': 'green',
      '0,0,255': 'blue',
      '255,0,0': 'red',
      '102,255,255': 'light cyan',
      '255,255,102': 'light yellow',
      '255,255,255': 'white',
    } as Record<string, string>,
    point: 'POINT',
    hint: 'Hover the image: points are (x, y), the array is read as img[y, x].',
    thickness: (t: Thickness) => (t === -1 ? 'thickness=-1 (FILLED)' : `thickness=${t}`),
    covered: (x0: number, x1: number, y0: number, y1: number) => `painted: x ${x0}–${x1} · y ${y0}–${y1}`,
    asked: 'asked: x 20–40 · y 10–30',
    noteLabel: 'WHAT YOU ARE SEEING',
    tupleNotes: {
      plt: 'matplotlib reads every tuple as (R, G, B). The square drawn with (0, 0, 255) is blue, the circles drawn with (255, 0, 0) are red. This is the figure from the notebook.',
      cv2: 'Not one number in the code changed, yet the square is red and the circles are blue: an OpenCV window reads the same tuples as (B, G, R). The green rectangle and the white text survive because their first and last values are equal.',
    },
    thicknessNotes: {
      1: 'A one-pixel outline runs exactly along the rectangle that was asked for: columns 20 and 40, rows 10 and 30.',
      4: 'Thickness is centred on the border, so 2 pixels go inside and 2 go outside. The rectangle already grows past the coordinates you gave.',
      10: 'The measurement from my notebook: asked for x 20–40, painted x 15–45. Five pixels fall outside on every side, and at an image edge that outer half is simply cut off.',
      [-1]: 'Any negative thickness fills the shape, and a filled rectangle stays exactly inside its corners. cv2.FILLED is -1 with a readable name.',
    } as Record<Thickness, string>,
  },
  tr: {
    tabs: { tuple: 'Aynı demet, iki okuyucu', thickness: 'Kalınlık' },
    label: 'İki dikdörtgen, iki daire, bir çizgi ve Hello yazısı olan 512 × 512 bir görüntü',
    gridLabel: "Her hücresi bir piksel olan 60 × 40'lık bir parça; (20, 10)'dan (40, 30)'a bir dikdörtgen",
    readers: { plt: 'plt.imshow → (R, G, B)', cv2: 'cv2.imshow → (B, G, R)' },
    names: {
      '0,255,0': 'yeşil',
      '0,0,255': 'mavi',
      '255,0,0': 'kırmızı',
      '102,255,255': 'açık camgöbeği',
      '255,255,102': 'açık sarı',
      '255,255,255': 'beyaz',
    } as Record<string, string>,
    point: 'NOKTA',
    hint: 'İmleci görüntüde gezdir: noktalar (x, y), dizi ise img[y, x] diye okunur.',
    thickness: (t: Thickness) => (t === -1 ? 'thickness=-1 (FILLED)' : `thickness=${t}`),
    covered: (x0: number, x1: number, y0: number, y1: number) => `boyanan: x ${x0}–${x1} · y ${y0}–${y1}`,
    asked: 'istenen: x 20–40 · y 10–30',
    noteLabel: 'NE GÖRÜYORSUN',
    tupleNotes: {
      plt: "matplotlib her demeti (R, G, B) diye okur. (0, 0, 255) ile çizilen kare mavi, (255, 0, 0) ile çizilen daireler kırmızı. Notebook'taki figür bu.",
      cv2: 'Koddaki tek bir sayı değişmedi, ama kare kırmızı, daireler mavi: OpenCV penceresi aynı demetleri (B, G, R) diye okur. Yeşil dikdörtgen ve beyaz yazı değişmiyor, çünkü ilk ve son değerleri eşit.',
    },
    thicknessNotes: {
      1: 'Bir piksellik çerçeve tam istenen dikdörtgenin üzerinden geçer: 20. ve 40. sütunlar, 10. ve 30. satırlar.',
      4: 'Kalınlık kenara ortalanır; 2 piksel içe, 2 piksel dışa gider. Dikdörtgen, verdiğin koordinatların dışına taşmaya başladı bile.',
      10: "Notebook'umdaki ölçüm: istenen x 20–40, boyanan x 15–45. Her kenarda 5 piksel dışarı taşar; görüntünün kenarındaysa bu dış yarı kesilip gider.",
      [-1]: 'Negatif her kalınlık şekli doldurur ve dolu dikdörtgen tam köşelerinin içinde kalır. cv2.FILLED, okunaklı adıyla -1.',
    } as Record<Thickness, string>,
  },
} as const;

function shown(c: RGB, reader: Reader): RGB {
  return reader === 'plt' ? c : [c[2], c[1], c[0]];
}

const css = (c: RGB) => `rgb(${c[0]}, ${c[1]}, ${c[2]})`;

function drawScene(ctx: CanvasRenderingContext2D, reader: Reader) {
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, SIZE, SIZE);
  for (const { color, shape } of SCENE) {
    const fill = css(shown(color, reader));
    ctx.strokeStyle = fill;
    ctx.fillStyle = fill;
    if (shape.kind === 'rect') {
      ctx.lineWidth = shape.t;
      ctx.strokeRect(shape.p1[0] + 0.5, shape.p1[1] + 0.5, shape.p2[0] - shape.p1[0], shape.p2[1] - shape.p1[1]);
    } else if (shape.kind === 'circle') {
      ctx.beginPath();
      ctx.arc(shape.c[0] + 0.5, shape.c[1] + 0.5, shape.r, 0, Math.PI * 2);
      if (shape.t < 0) ctx.fill();
      else {
        ctx.lineWidth = shape.t;
        ctx.stroke();
      }
    } else if (shape.kind === 'line') {
      ctx.lineWidth = shape.t;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(shape.p1[0], shape.p1[1]);
      ctx.lineTo(shape.p2[0], shape.p2[1]);
      ctx.stroke();
    } else {
      // Close enough to FONT_HERSHEY_SIMPLEX at scale 4, thickness 3.
      ctx.font = '700 118px Arial, Helvetica, sans-serif';
      ctx.textBaseline = 'alphabetic';
      ctx.fillText('Hello', shape.org[0], shape.org[1]);
    }
  }
}

/** Which pixels of the zoomed patch a cv2.rectangle with this thickness paints. */
function paint(t: Thickness): boolean[] {
  const out = new Array<boolean>(GW * GH).fill(false);
  const [x1, y1] = P1;
  const [x2, y2] = P2;
  const half = t / 2;
  for (let y = 0; y < GH; y++) {
    for (let x = 0; x < GW; x++) {
      if (t === -1) {
        out[y * GW + x] = x >= x1 && x <= x2 && y >= y1 && y <= y2;
        continue;
      }
      // Distance from the pixel centre to the border, which runs through pixel centres.
      const cx = Math.max(x1 - x, 0, x - x2);
      const cy = Math.max(y1 - y, 0, y - y2);
      const outside = Math.hypot(cx, cy);
      const inside = Math.min(x - x1, x2 - x, y - y1, y2 - y);
      const d = outside > 0 ? outside : inside;
      out[y * GW + x] = t === 1 ? d === 0 : d <= half;
    }
  }
  return out;
}

export function DrawingLab({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [tab, setTab] = useState<Tab>('tuple');
  const [reader, setReader] = useState<Reader>('plt');
  const [thickness, setThickness] = useState<Thickness>(10);
  const [point, setPoint] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || tab !== 'tuple') return;
    const ctx = canvas.getContext('2d');
    if (ctx) drawScene(ctx, reader);
  }, [tab, reader]);

  const cells = useMemo(() => paint(thickness), [thickness]);
  const bounds = useMemo(() => {
    let x0 = GW;
    let x1 = -1;
    let y0 = GH;
    let y1 = -1;
    cells.forEach((on, i) => {
      if (!on) return;
      const x = i % GW;
      const y = Math.floor(i / GW);
      x0 = Math.min(x0, x);
      x1 = Math.max(x1, x);
      y0 = Math.min(y0, y);
      y1 = Math.max(y1, y);
    });
    return { x0, x1, y0, y1 };
  }, [cells]);

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * SIZE);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * SIZE);
    if (x >= 0 && x < SIZE && y >= 0 && y < SIZE) setPoint({ x, y });
  }

  const tabs = (
    <div className="flex flex-wrap gap-2" role="group">
      {(['tuple', 'thickness'] as const).map((k) => (
        <ControlButton key={k} primary={tab === k} onClick={() => setTab(k)}>
          {t.tabs[k]}
        </ControlButton>
      ))}
    </div>
  );

  const controls =
    tab === 'tuple'
      ? (['plt', 'cv2'] as const).map((k) => (
          <ControlButton key={k} primary={reader === k} onClick={() => setReader(k)}>
            {t.readers[k]}
          </ControlButton>
        ))
      : THICKNESSES.map((k) => (
          <ControlButton key={k} primary={thickness === k} onClick={() => setThickness(k)}>
            {k === -1 ? '-1' : String(k)}
          </ControlButton>
        ));

  const status = tab === 'tuple' ? undefined : t.thickness(thickness);
  const note = tab === 'tuple' ? t.tupleNotes[reader] : t.thicknessNotes[thickness];

  return (
    <LabFrame tabs={tabs} controls={controls} status={status} noteLabel={t.noteLabel} note={note}>
      {tab === 'tuple' ? (
        <div className="px-4 py-5 sm:px-5">
          <div className="mx-auto max-w-[22rem]">
            <canvas
              ref={canvasRef}
              width={SIZE}
              height={SIZE}
              role="img"
              aria-label={t.label}
              onPointerMove={onPointerMove}
              onPointerLeave={() => setPoint(null)}
              className="block aspect-square w-full cursor-crosshair"
            />
            <p className="mt-3 font-mono text-xs text-muted" aria-live="polite">
              <span className="eyebrow mr-2">{t.point}</span>
              <span className="tabular-nums text-ink">
                {point ? `(x, y) = (${point.x}, ${point.y})  →  img[${point.y}, ${point.x}]` : t.hint}
              </span>
            </p>
          </div>
          <div className="mt-5 space-y-2 border-t border-line pt-4 font-mono text-[0.7rem] leading-snug">
            {SCENE.map(({ code, color }) => {
              const c = shown(color, reader);
              return (
                <p key={code} className="flex items-baseline gap-2.5">
                  <span
                    aria-hidden="true"
                    className="size-3 shrink-0 translate-y-0.5 border border-line"
                    style={{ background: css(c) }}
                  />
                  <span className="min-w-0 overflow-x-auto whitespace-nowrap">
                    <span className="text-ink">{code}</span>
                    <span className="ml-3 text-muted">→ {t.names[c.join(',')] ?? css(c)}</span>
                  </span>
                </p>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="px-4 py-5 sm:px-5">
          <svg viewBox={`-3 -4 ${GW + 6} ${GH + 5}`} role="img" aria-label={t.gridLabel} className="block w-full">
            <rect x={0} y={0} width={GW} height={GH} className="fill-surface" />
            {cells.map((on, i) =>
              on ? (
                <rect key={i} x={i % GW} y={Math.floor(i / GW)} width={1} height={1} className="fill-accent" />
              ) : null,
            )}
            {Array.from({ length: GW + 1 }, (_, x) => (
              <line key={`v${x}`} x1={x} y1={0} x2={x} y2={GH} className="stroke-line" strokeWidth={0.04} />
            ))}
            {Array.from({ length: GH + 1 }, (_, y) => (
              <line key={`h${y}`} x1={0} y1={y} x2={GW} y2={y} className="stroke-line" strokeWidth={0.04} />
            ))}
            <rect
              x={P1[0] + 0.5}
              y={P1[1] + 0.5}
              width={P2[0] - P1[0]}
              height={P2[1] - P1[1]}
              fill="none"
              className="stroke-ink"
              strokeWidth={0.18}
              strokeDasharray="0.6 0.4"
            />
            {Array.from({ length: GW / 5 + 1 }, (_, k) => k * 5).map((x) => (
              <text key={`tx${x}`} x={x + 0.5} y={-1} textAnchor="middle" className="fill-muted font-mono" fontSize={1.4}>
                {x}
              </text>
            ))}
            {Array.from({ length: GH / 5 }, (_, k) => k * 5).map((y) => (
              <text key={`ty${y}`} x={-0.6} y={y + 0.95} textAnchor="end" className="fill-muted font-mono" fontSize={1.4}>
                {y}
              </text>
            ))}
          </svg>
          <p className="mt-3 flex flex-wrap gap-x-6 gap-y-1 font-mono text-xs tabular-nums" aria-live="polite">
            <span className="text-muted">{t.asked}</span>
            <span className="text-ink">{t.covered(bounds.x0, bounds.x1, bounds.y0, bounds.y1)}</span>
          </p>
        </div>
      )}
    </LabFrame>
  );
}
