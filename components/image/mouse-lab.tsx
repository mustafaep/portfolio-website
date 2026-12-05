'use client';

import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

import type { Lang } from '@/components/complexity/shared';
import { ControlButton, LabFrame } from '@/components/study/lab';

/**
 * An OpenCV window in the page, driven by the same callbacks as the notebooks.
 *
 * Every pointer event is turned into the event OpenCV would send —
 * EVENT_LBUTTONDOWN, EVENT_MOUSEMOVE, EVENT_LBUTTONUP, EVENT_RBUTTONDOWN — and
 * handed to a function written like the Python one, with `drawing`, `ix` and
 * `iy` kept outside it the way the `global` names are. The log under the window
 * shows what the callback received; the state line shows what survived between
 * calls.
 *
 * The two drag modes are the point of the lab. "Course version" paints every
 * MOUSEMOVE rectangle straight into img, so changing direction leaves the union
 * of every intermediate rectangle behind. "My fix" keeps a canvas of finished
 * rectangles and redraws img from a copy of it on every move.
 *
 * Keyboard: focus the window, move with the arrow keys (Shift for bigger steps),
 * hold Space for the left button and press R for a right click. "Replay" runs a
 * scripted drag that changes direction half-way, so the trail can be seen
 * without a mouse at all.
 */

type Mode = 'circles' | 'course' | 'fix';
type CvEvent = 'EVENT_LBUTTONDOWN' | 'EVENT_MOUSEMOVE' | 'EVENT_LBUTTONUP' | 'EVENT_RBUTTONDOWN';

const SIZE = 512;
const GREEN = '#00ff00'; // (0, 255, 0): green in either order
const RED = '#ff0000'; // (0, 0, 255) in BGR: red in an OpenCV window

// A drag that goes down-right, then swings back towards the bottom-left.
const REPLAY: [number, number][] = [
  ...Array.from({ length: 16 }, (_, i) => [200 + i * 15, 90 + i * 15] as [number, number]),
  ...Array.from({ length: 16 }, (_, i) => [410 - i * 22, 325 + i * 5] as [number, number]),
];

const COPY = {
  en: {
    modes: { circles: '03-04 · click: circles', course: '03-05 · drag: course version', fix: '03-05 · drag: my fix' },
    label: 'A black 512 × 512 OpenCV window named my_drawing',
    clear: 'img = np.zeros(...)',
    replay: 'Replay a drag',
    log: 'CALLBACK LOG',
    empty: 'No events yet. Click or drag inside the window, or focus it and use the keyboard.',
    keys: 'Arrows move · hold Space = left button · R = right click',
    noteLabel: 'WHAT YOU ARE SEEING',
    notes: {
      circles:
        'Left button down draws a filled green circle of radius 100, right button down a red one. The callback needs no state: each click is complete in one event. The red is (0, 0, 255), because this is an OpenCV window and it reads BGR.',
      course:
        'Every MOUSEMOVE paints a filled rectangle into img for good. Drag down-right and it looks fine; change direction and the bigger rectangles from a moment ago stay behind. Replay a drag to see the union.',
      fix: 'canvas holds only finished rectangles. Each MOUSEMOVE starts again from canvas.copy() and draws just the current preview; only LBUTTONUP writes into canvas. Same drag, no trail.',
    },
  },
  tr: {
    modes: { circles: '03-04 · tıkla: daireler', course: '03-05 · sürükle: kurs sürümü', fix: '03-05 · sürükle: benim düzeltmem' },
    label: 'my_drawing adlı, siyah, 512 × 512 bir OpenCV penceresi',
    clear: 'img = np.zeros(...)',
    replay: 'Sürüklemeyi oynat',
    log: 'CALLBACK KAYDI',
    empty: 'Henüz olay yok. Pencerenin içinde tıkla ya da sürükle; veya pencereye odaklanıp klavyeyi kullan.',
    keys: 'Oklar hareket · Space basılı = sol tuş · R = sağ tık',
    noteLabel: 'NE GÖRÜYORSUN',
    notes: {
      circles:
        'Sol tuşa basınca 100 yarıçaplı dolu yeşil bir daire, sağ tuşa basınca kırmızı bir daire çizilir. Callback durum tutmaz: her tıklama tek olayda biter. Kırmızı (0, 0, 255), çünkü bu bir OpenCV penceresi ve BGR okur.',
      course:
        "Her MOUSEMOVE, img'e kalıcı olarak dolu bir dikdörtgen boyar. Sağ alta sürüklersen sorun görünmez; yön değiştirince az önceki büyük dikdörtgenler geride kalır. Birleşimi görmek için sürüklemeyi oynat.",
      fix: "canvas yalnızca bitmiş dikdörtgenleri tutar. Her MOUSEMOVE canvas.copy() ile baştan başlar ve sadece o anki önizlemeyi çizer; canvas'a yalnızca LBUTTONUP yazar. Aynı sürükleme, iz yok.",
    },
  },
} as const;

function rectFrom(ctx: CanvasRenderingContext2D, ix: number, iy: number, x: number, y: number) {
  ctx.fillStyle = GREEN;
  ctx.fillRect(Math.min(ix, x), Math.min(iy, y), Math.abs(x - ix) + 1, Math.abs(y - iy) + 1);
}

export function MouseCallbackLab({ lang }: { lang: Lang }) {
  const t = COPY[lang];
  const imgRef = useRef<HTMLCanvasElement>(null); // what the window shows
  const committedRef = useRef<HTMLCanvasElement | null>(null); // "canvas" in my fix
  const state = useRef({ drawing: false, ix: -1, iy: -1 }); // the `global` names
  const cursorRef = useRef<[number, number]>([256, 256]);
  const replayRef = useRef<number | null>(null);
  const [mode, setMode] = useState<Mode>('course');
  const [log, setLog] = useState<string[]>([]);
  const [shown, setShown] = useState({ drawing: false, ix: -1, iy: -1 });
  const [cursor, setCursor] = useState<[number, number] | null>(null);

  const ctx = () => imgRef.current?.getContext('2d') ?? null;

  const clear = useCallback(() => {
    if (replayRef.current !== null) window.clearInterval(replayRef.current);
    replayRef.current = null;
    const c = ctx();
    if (c) {
      c.fillStyle = '#000';
      c.fillRect(0, 0, SIZE, SIZE);
    }
    if (!committedRef.current) committedRef.current = document.createElement('canvas');
    const k = committedRef.current;
    k.width = SIZE;
    k.height = SIZE;
    const kc = k.getContext('2d');
    if (kc) {
      kc.fillStyle = '#000';
      kc.fillRect(0, 0, SIZE, SIZE);
    }
    state.current = { drawing: false, ix: -1, iy: -1 };
    setShown(state.current);
    setLog([]);
  }, []);

  useEffect(() => {
    clear();
  }, [mode, clear]);

  useEffect(() => () => {
    if (replayRef.current !== null) window.clearInterval(replayRef.current);
  }, []);

  /** The Python callback, one branch per notebook. */
  const callback = useCallback(
    (event: CvEvent, x: number, y: number) => {
      const img = ctx();
      const canvas = committedRef.current?.getContext('2d');
      if (!img || !canvas) return;
      const s = state.current;

      if (mode === 'circles') {
        if (event === 'EVENT_LBUTTONDOWN' || event === 'EVENT_RBUTTONDOWN') {
          img.fillStyle = event === 'EVENT_LBUTTONDOWN' ? GREEN : RED;
          img.beginPath();
          img.arc(x, y, 100, 0, Math.PI * 2);
          img.fill();
        }
      } else if (event === 'EVENT_LBUTTONDOWN') {
        s.drawing = true;
        s.ix = x;
        s.iy = y;
      } else if (event === 'EVENT_MOUSEMOVE' && s.drawing) {
        if (mode === 'fix') img.drawImage(committedRef.current!, 0, 0); // img = canvas.copy()
        rectFrom(img, s.ix, s.iy, x, y);
      } else if (event === 'EVENT_LBUTTONUP' && s.drawing) {
        s.drawing = false;
        rectFrom(mode === 'fix' ? canvas : img, s.ix, s.iy, x, y);
        if (mode === 'fix') img.drawImage(committedRef.current!, 0, 0);
      }

      // Plain moves with nothing held are noise in the log; keep the ones that do something.
      const quiet = event === 'EVENT_MOUSEMOVE' && !s.drawing;
      if (!quiet) {
        setLog((l) => [`${event.padEnd(17)}  x=${x}  y=${y}`, ...l].slice(0, 6));
      }
      setShown({ ...s });
    },
    [mode],
  );

  function toImage(e: PointerEvent<HTMLCanvasElement>): [number, number] {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.round(((e.clientX - rect.left) / rect.width) * (SIZE - 1));
    const y = Math.round(((e.clientY - rect.top) / rect.height) * (SIZE - 1));
    return [Math.max(0, Math.min(SIZE - 1, x)), Math.max(0, Math.min(SIZE - 1, y))];
  }

  function onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
    if (replayRef.current !== null) return;
    const [x, y] = toImage(e);
    if (e.button === 2) callback('EVENT_RBUTTONDOWN', x, y);
    else if (e.button === 0) {
      e.currentTarget.setPointerCapture(e.pointerId);
      callback('EVENT_LBUTTONDOWN', x, y);
    }
  }
  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (replayRef.current !== null) return;
    const p = toImage(e);
    cursorRef.current = p;
    setCursor(p);
    callback('EVENT_MOUSEMOVE', p[0], p[1]);
  }
  function onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
    if (replayRef.current !== null || e.button !== 0) return;
    const [x, y] = toImage(e);
    callback('EVENT_LBUTTONUP', x, y);
  }

  function onKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    if (replayRef.current !== null) return;
    const step: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
    };
    const [cx, cy] = cursorRef.current;
    const move = step[e.key];
    if (move) {
      e.preventDefault();
      const k = e.shiftKey ? 32 : 8;
      const p: [number, number] = [
        Math.max(0, Math.min(SIZE - 1, cx + move[0] * k)),
        Math.max(0, Math.min(SIZE - 1, cy + move[1] * k)),
      ];
      cursorRef.current = p;
      setCursor(p);
      callback('EVENT_MOUSEMOVE', p[0], p[1]);
    } else if (e.key === ' ') {
      e.preventDefault();
      if (!e.repeat) callback('EVENT_LBUTTONDOWN', cx, cy);
      setCursor([cx, cy]);
    } else if (e.key === 'r' || e.key === 'R') {
      callback('EVENT_RBUTTONDOWN', cx, cy);
      setCursor([cx, cy]);
    }
  }
  function onKeyUp(e: KeyboardEvent<HTMLCanvasElement>) {
    if (e.key !== ' ' || replayRef.current !== null) return;
    e.preventDefault();
    const [cx, cy] = cursorRef.current;
    callback('EVENT_LBUTTONUP', cx, cy);
  }

  function replay() {
    if (replayRef.current !== null || mode === 'circles') return;
    const [sx, sy] = REPLAY[0]!;
    callback('EVENT_LBUTTONDOWN', sx, sy);
    let i = 1;
    replayRef.current = window.setInterval(() => {
      const p = REPLAY[i];
      if (!p) {
        const last = REPLAY[REPLAY.length - 1]!;
        if (replayRef.current !== null) window.clearInterval(replayRef.current);
        replayRef.current = null;
        callback('EVENT_LBUTTONUP', last[0], last[1]);
        return;
      }
      cursorRef.current = p;
      setCursor(p);
      callback('EVENT_MOUSEMOVE', p[0], p[1]);
      i++;
    }, 45);
  }

  const tabs = (
    <div className="flex flex-wrap gap-2" role="group">
      {(['circles', 'course', 'fix'] as const).map((k) => (
        <ControlButton key={k} primary={mode === k} onClick={() => setMode(k)}>
          {t.modes[k]}
        </ControlButton>
      ))}
    </div>
  );

  const controls = (
    <>
      <ControlButton onClick={replay} disabled={mode === 'circles'}>
        {t.replay}
      </ControlButton>
      <ControlButton onClick={clear}>{t.clear}</ControlButton>
    </>
  );

  const status =
    mode === 'circles'
      ? cursor
        ? `x=${cursor[0]}  y=${cursor[1]}`
        : undefined
      : `drawing = ${shown.drawing ? 'True' : 'False'} · ix, iy = ${shown.ix}, ${shown.iy}`;

  return (
    <LabFrame tabs={tabs} controls={controls} status={status} noteLabel={t.noteLabel} note={t.notes[mode]}>
      <div className="grid gap-5 px-4 py-5 sm:px-5 md:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
        <div>
          <div className="border border-line">
            <div className="flex items-center justify-between border-b border-line bg-surface px-2.5 py-1.5 font-mono text-[0.65rem] text-muted">
              <span>my_drawing</span>
              <span aria-hidden="true">— □ ×</span>
            </div>
            <div className="relative">
              <canvas
                ref={imgRef}
                width={SIZE}
                height={SIZE}
                tabIndex={0}
                role="img"
                aria-label={t.label}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={() => setCursor(null)}
                onContextMenu={(e) => e.preventDefault()}
                onKeyDown={onKeyDown}
                onKeyUp={onKeyUp}
                className="block aspect-square w-full cursor-crosshair touch-none bg-black focus-visible:outline-2 focus-visible:outline-accent"
              />
              {cursor ? (
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute size-2.5 -translate-x-1/2 -translate-y-1/2 border border-white mix-blend-difference"
                  style={{ left: `${(cursor[0] / (SIZE - 1)) * 100}%`, top: `${(cursor[1] / (SIZE - 1)) * 100}%` }}
                />
              ) : null}
            </div>
          </div>
          <p className="mt-2 font-mono text-[0.65rem] text-muted">{t.keys}</p>
        </div>
        <div className="min-w-0">
          <p className="eyebrow">{t.log}</p>
          <div className="mt-2 space-y-1 font-mono text-[0.7rem] tabular-nums">
            {log.length === 0 ? (
              <p className="text-muted">{t.empty}</p>
            ) : (
              log.map((line, i) => (
                <p key={`${i}-${line}`} className={`whitespace-pre ${i === 0 ? 'text-ink' : 'text-muted'}`}>
                  {line}
                </p>
              ))
            )}
          </div>
        </div>
      </div>
    </LabFrame>
  );
}
