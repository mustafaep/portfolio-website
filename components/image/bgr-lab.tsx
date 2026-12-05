'use client';

import { useEffect, useRef, useState, type PointerEvent, type ReactNode } from 'react';

import type { Lang } from '@/components/complexity/shared';
import { ControlButton, LabFrame } from '@/components/study/lab';

/**
 * The puppy again, this time the way OpenCV hands it over.
 *
 * Tab one pairs an array (as cv2.imread returns it, BGR, or after cvtColor, RGB)
 * with whatever reads it (matplotlib reads RGB; cv2.imshow and cv2.imwrite read
 * BGR). The pixel values never change — only which channel each side calls
 * "red" — so the readout under the cursor prints the same three numbers in the
 * array's own order while the picture flips between orange and blue.
 *
 * Tab two is cv2.resize and cv2.flip drawn to one common scale, so a dsize of
 * (1000, 400) visibly comes out 1000 wide and 400 tall, and the shape in the
 * status line comes back the other way round.
 */

type Tab = 'color' | 'geometry';
type Order = 'bgr' | 'rgb';
type Viewer = 'plt' | 'cv2' | 'imwrite';
type Size = 'orig' | 'wh' | 'hw' | 'half';
type Flip = 'none' | '0' | '1' | '-1';

const SIZES: Record<Size, { w: number; h: number; code: string | null }> = {
  orig: { w: 1950, h: 1300, code: null },
  wh: { w: 1000, h: 400, code: 'cv2.resize(img, (1000, 400))' },
  hw: { w: 400, h: 1000, code: 'cv2.resize(img, (400, 1000))' },
  half: { w: 975, h: 650, code: 'cv2.resize(img, (0, 0), fx=0.5, fy=0.5)' },
};

const FLIP_CODE: Record<Exclude<Flip, 'none'>, string> = {
  '0': "cv2.flip(out, 0)    # out[::-1, :]",
  '1': "cv2.flip(out, 1)    # out[:, ::-1]",
  '-1': "cv2.flip(out, -1)   # out[::-1, ::-1]",
};

const COPY = {
  en: {
    tabs: { color: 'Channel order', geometry: 'Resize & flip' },
    label: 'The course puppy photo, read by OpenCV and shown by matplotlib or OpenCV',
    geoLabel: 'The course puppy photo after cv2.resize and cv2.flip, drawn to one common scale',
    array: 'ARRAY',
    viewer: 'READ BY',
    size: 'RESIZE',
    flip: 'FLIP',
    orders: { bgr: 'imread → BGR', rgb: 'cvtColor → RGB' },
    viewers: { plt: 'plt.imshow', cv2: 'cv2.imshow', imwrite: 'cv2.imwrite' },
    sizes: { orig: 'none', wh: '(1000, 400)', hw: '(400, 1000)', half: 'fx=fy=0.5' },
    flips: { none: 'none', '0': '0', '1': '1', '-1': '-1' },
    correct: 'colours correct',
    swapped: 'red ↔ blue swapped',
    loading: 'Loading the image…',
    hint: 'Hover the photo to read the array.',
    pixel: 'PIXEL',
    order: { bgr: '# B, G, R', rgb: '# R, G, B' },
    original: 'original size',
    noteLabel: 'WHAT YOU ARE SEEING',
    notes: {
      'bgr-plt':
        'The classic first mistake. imread filled index 0 with blue, matplotlib draws index 0 as red, so the orange ears turn blue. Nothing is wrong with the data.',
      'rgb-plt': 'cvtColor moved blue to index 2 and red to index 0, which is what matplotlib expects. This is the version to use in a notebook.',
      'bgr-cv2': 'OpenCV wrote the array and OpenCV reads it, so the two sides agree on BGR. No conversion is needed for an OpenCV window.',
      'rgb-cv2': 'The array was converted for matplotlib, then handed back to OpenCV. imshow reads index 0 as blue, so the puppy turns blue again.',
      'bgr-imwrite': 'imwrite assumes BGR and stores it as an ordinary file, so any image viewer shows the right colours.',
      'rgb-imwrite':
        'The trap from the notebook: imwrite assumes BGR, swaps an RGB array once more, and the saved file is blue. Measured: means (57, 52, 44) became (44, 52, 57).',
    },
    sizeNotes: {
      orig: 'The original: shape (1300, 1950, 3), so 1950 wide and 1300 tall.',
      wh: 'dsize is (width, height), x first. Asked for 1000 × 400, the shape comes back as (400, 1000, 3), and the puppy is squashed because the aspect ratio changed.',
      hw: 'Swap the two numbers and the picture is 400 wide and 1000 tall: the mistake you get by passing a shape where a dsize goes.',
      half: 'dsize (0, 0) means "work it out from fx and fy". Equal factors keep the aspect ratio: (650, 975, 3).',
    },
    flipNotes: {
      none: '',
      '0': ' flipCode 0 turns it upside down, around the x-axis.',
      '1': ' flipCode 1 mirrors it, around the y-axis: the usual data augmentation.',
      '-1': ' flipCode -1 does both, which is the same as a 180° rotation.',
    },
  },
  tr: {
    tabs: { color: 'Kanal sırası', geometry: 'Boyut ve çevirme' },
    label: 'Kurstaki köpek fotoğrafı: OpenCV ile okunmuş, matplotlib ya da OpenCV ile gösterilmiş',
    geoLabel: 'Kurstaki köpek fotoğrafı, cv2.resize ve cv2.flip sonrası, ortak bir ölçekte',
    array: 'DİZİ',
    viewer: 'OKUYAN',
    size: 'BOYUT',
    flip: 'ÇEVİR',
    orders: { bgr: 'imread → BGR', rgb: 'cvtColor → RGB' },
    viewers: { plt: 'plt.imshow', cv2: 'cv2.imshow', imwrite: 'cv2.imwrite' },
    sizes: { orig: 'yok', wh: '(1000, 400)', hw: '(400, 1000)', half: 'fx=fy=0.5' },
    flips: { none: 'yok', '0': '0', '1': '1', '-1': '-1' },
    correct: 'renkler doğru',
    swapped: 'kırmızı ↔ mavi yer değiştirdi',
    loading: 'Görüntü yükleniyor…',
    hint: 'Diziyi okumak için imleci fotoğrafın üzerinde gezdir.',
    pixel: 'PİKSEL',
    order: { bgr: '# B, G, R', rgb: '# R, G, B' },
    original: 'özgün boyut',
    noteLabel: 'NE GÖRÜYORSUN',
    notes: {
      'bgr-plt':
        "Klasik ilk hata. imread 0. indekse maviyi koydu, matplotlib 0. indeksi kırmızı diye çiziyor; turuncu kulaklar maviye dönüyor. Veride bir sorun yok.",
      'rgb-plt': "cvtColor maviyi 2. indekse, kırmızıyı 0. indekse taşıdı; matplotlib'in beklediği de bu. Notebook'ta kullanılacak sürüm bu.",
      'bgr-cv2': 'Diziyi OpenCV yazdı, OpenCV okuyor; iki taraf da BGR üzerinde anlaşıyor. OpenCV penceresi için dönüşüm gerekmez.',
      'rgb-cv2': "Dizi matplotlib için dönüştürüldü, sonra yeniden OpenCV'ye verildi. imshow 0. indeksi mavi okuyor ve köpek yine maviye dönüyor.",
      'bgr-imwrite': 'imwrite BGR varsayar ve sıradan bir dosya olarak kaydeder; her görüntüleyici doğru renkleri gösterir.',
      'rgb-imwrite':
        "Notebook'taki tuzak: imwrite BGR varsayıyor, RGB diziyi bir kez daha çeviriyor ve kaydedilen dosya mavi çıkıyor. Ölçüm: ortalamalar (57, 52, 44) iken (44, 52, 57) oldu.",
    },
    sizeNotes: {
      orig: 'Özgün hâli: shape (1300, 1950, 3), yani 1950 genişlik, 1300 yükseklik.',
      wh: "dsize (genişlik, yükseklik), önce x. 1000 × 400 istendi, shape (400, 1000, 3) olarak dönüyor ve en-boy oranı değiştiği için köpek basılmış görünüyor.",
      hw: "İki sayıyı yer değiştir, görüntü 400 genişlik ve 1000 yükseklik olur: dsize'ın yerine shape verince alınan hata.",
      half: "dsize (0, 0), \"fx ve fy'den hesapla\" demek. Eşit çarpanlar en-boy oranını korur: (650, 975, 3).",
    },
    flipNotes: {
      none: '',
      '0': ' flipCode 0 görüntüyü x ekseni etrafında baş aşağı çevirir.',
      '1': ' flipCode 1 y ekseni etrafında aynalar: en yaygın veri artırma (augmentation).',
      '-1': ' flipCode -1 ikisini birden yapar; 180° döndürmeyle aynı şey.',
    },
  },
} as const;

type Loaded = { w: number; h: number; rgba: Uint8ClampedArray; rgb: HTMLCanvasElement; swapped: HTMLCanvasElement };

function Group({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="eyebrow mr-1">{label}</span>
      {children}
    </div>
  );
}

export function BgrResizeLab({ lang, src }: { lang: Lang; src: string }) {
  const t = COPY[lang];
  const colorRef = useRef<HTMLCanvasElement>(null);
  const geoRef = useRef<HTMLCanvasElement>(null);
  const [img, setImg] = useState<Loaded | null>(null);
  const [tab, setTab] = useState<Tab>('color');
  const [order, setOrder] = useState<Order>('bgr');
  const [viewer, setViewer] = useState<Viewer>('plt');
  const [size, setSize] = useState<Size>('wh');
  const [flip, setFlip] = useState<Flip>('none');
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);

  useEffect(() => {
    let cancelled = false;
    const el = new Image();
    el.decoding = 'async';
    el.onload = () => {
      if (cancelled) return;
      const w = el.naturalWidth;
      const h = el.naturalHeight;
      const rgb = document.createElement('canvas');
      rgb.width = w;
      rgb.height = h;
      const ctx = rgb.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(el, 0, 0);
      const data = ctx.getImageData(0, 0, w, h);
      const rgba = data.data;
      const swappedData = new ImageData(new Uint8ClampedArray(rgba), w, h);
      const s = swappedData.data;
      for (let o = 0; o < s.length; o += 4) {
        const r = s[o]!;
        s[o] = s[o + 2]!;
        s[o + 2] = r;
      }
      const swapped = document.createElement('canvas');
      swapped.width = w;
      swapped.height = h;
      swapped.getContext('2d')?.putImageData(swappedData, 0, 0);
      setImg({ w, h, rgba, rgb, swapped });
    };
    el.src = src;
    return () => {
      cancelled = true;
    };
  }, [src]);

  // matplotlib expects RGB, OpenCV expects BGR: the picture is right when the
  // array's order matches what the reader expects.
  const isSwapped = (viewer === 'plt') !== (order === 'rgb');

  useEffect(() => {
    const canvas = colorRef.current;
    if (!canvas || !img || tab !== 'color') return;
    canvas.width = img.w;
    canvas.height = img.h;
    canvas.getContext('2d')?.drawImage(isSwapped ? img.swapped : img.rgb, 0, 0);
  }, [img, tab, isSwapped]);

  const dims = SIZES[size];

  useEffect(() => {
    const canvas = geoRef.current;
    if (!canvas || !img || tab !== 'geometry') return;
    // Half resolution is plenty on screen; the shape in the status line is the real one.
    const w = Math.round(dims.w / 2);
    const h = Math.round(dims.h / 2);
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.imageSmoothingQuality = 'high';
    ctx.setTransform(
      flip === '1' || flip === '-1' ? -1 : 1,
      0,
      0,
      flip === '0' || flip === '-1' ? -1 : 1,
      flip === '1' || flip === '-1' ? w : 0,
      flip === '0' || flip === '-1' ? h : 0,
    );
    ctx.drawImage(img.rgb, 0, 0, w, h);
  }, [img, tab, dims, flip]);

  function onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
    if (!img) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = Math.floor(((e.clientX - rect.left) / rect.width) * img.w);
    const y = Math.floor(((e.clientY - rect.top) / rect.height) * img.h);
    if (x >= 0 && x < img.w && y >= 0 && y < img.h) setCursor({ x, y });
  }

  let reading: string = img ? t.hint : t.loading;
  if (img && cursor) {
    const o = (cursor.y * img.w + cursor.x) * 4;
    const [r, g, b] = [img.rgba[o]!, img.rgba[o + 1]!, img.rgba[o + 2]!];
    const values = order === 'bgr' ? [b, g, r] : [r, g, b];
    reading = `img[${cursor.y}, ${cursor.x}] = [${values.join(', ')}]   ${t.order[order]}`;
  }

  const readLine =
    order === 'bgr'
      ? "img = cv2.imread('00-puppy.jpg')"
      : "img = cv2.cvtColor(cv2.imread('00-puppy.jpg'), cv2.COLOR_BGR2RGB)";
  const showLine =
    viewer === 'plt' ? 'plt.imshow(img)' : viewer === 'cv2' ? "cv2.imshow('Puppy', img)" : "cv2.imwrite('totaly_new.jpg', img)";

  const geoLines = [
    "img = cv2.imread('00-puppy.jpg')",
    `out = ${dims.code ?? 'img'}`,
    ...(flip === 'none' ? [] : [`out = ${FLIP_CODE[flip]}`]),
    'out.shape',
  ];

  const tabs = (
    <div className="flex flex-wrap gap-2" role="group">
      {(['color', 'geometry'] as const).map((k) => (
        <ControlButton key={k} primary={tab === k} onClick={() => setTab(k)}>
          {t.tabs[k]}
        </ControlButton>
      ))}
    </div>
  );

  const controls =
    tab === 'color' ? (
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Group label={t.array}>
          {(['bgr', 'rgb'] as const).map((k) => (
            <ControlButton key={k} primary={order === k} onClick={() => setOrder(k)}>
              {t.orders[k]}
            </ControlButton>
          ))}
        </Group>
        <Group label={t.viewer}>
          {(['plt', 'cv2', 'imwrite'] as const).map((k) => (
            <ControlButton key={k} primary={viewer === k} onClick={() => setViewer(k)}>
              {t.viewers[k]}
            </ControlButton>
          ))}
        </Group>
      </div>
    ) : (
      <div className="flex flex-wrap gap-x-6 gap-y-2">
        <Group label={t.size}>
          {(['orig', 'wh', 'hw', 'half'] as const).map((k) => (
            <ControlButton key={k} primary={size === k} onClick={() => setSize(k)}>
              {t.sizes[k]}
            </ControlButton>
          ))}
        </Group>
        <Group label={t.flip}>
          {(['none', '0', '1', '-1'] as const).map((k) => (
            <ControlButton key={k} primary={flip === k} onClick={() => setFlip(k)}>
              {t.flips[k]}
            </ControlButton>
          ))}
        </Group>
      </div>
    );

  const status =
    tab === 'color'
      ? img
        ? isSwapped
          ? t.swapped
          : t.correct
        : undefined
      : `out.shape (${dims.h}, ${dims.w}, 3)`;

  const note = tab === 'color' ? t.notes[`${order}-${viewer}`] : t.sizeNotes[size] + t.flipNotes[flip];

  return (
    <LabFrame tabs={tabs} controls={controls} status={status} noteLabel={t.noteLabel} note={note}>
      <div className="px-4 py-5 sm:px-5">
        <pre className="mb-4 overflow-x-auto border border-line bg-surface px-3 py-2.5 font-mono text-xs leading-relaxed text-ink">
          {tab === 'color' ? `${readLine}\n${showLine}` : geoLines.join('\n')}
        </pre>

        {tab === 'color' ? (
          <>
            <div className="relative bg-surface" style={{ aspectRatio: img ? `${img.w} / ${img.h}` : '3 / 2' }}>
              <canvas
                ref={colorRef}
                role="img"
                aria-label={t.label}
                onPointerMove={onPointerMove}
                onPointerLeave={() => setCursor(null)}
                className="block h-full w-full cursor-crosshair"
              />
            </div>
            <p className="mt-3 font-mono text-xs text-muted" aria-live="polite">
              <span className="eyebrow mr-2">{t.pixel}</span>
              <span className="tabular-nums text-ink">{reading}</span>
            </p>
          </>
        ) : (
          <div className="relative" style={{ aspectRatio: '1950 / 1300' }}>
            <div className="absolute inset-0 border border-dashed border-line" aria-hidden="true">
              <span className="absolute right-2 bottom-1.5 font-mono text-[0.65rem] text-muted">
                {t.original} · 1950 × 1300
              </span>
            </div>
            <canvas
              ref={geoRef}
              role="img"
              aria-label={t.geoLabel}
              className="absolute top-0 left-0 block"
              style={{ width: `${(dims.w / 1950) * 100}%`, height: `${(dims.h / 1300) * 100}%` }}
            />
          </div>
        )}
      </div>
    </LabFrame>
  );
}
