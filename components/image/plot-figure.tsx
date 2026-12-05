import Image from 'next/image';

/**
 * A matplotlib figure saved from the notebooks, framed like every other study
 * figure. The plots keep matplotlib's white page in both themes: their axes,
 * ticks and titles are black on white, and inverting them would also invert the
 * colours the plot is about.
 */
export function PlotFigure({
  src,
  alt,
  caption,
  width,
  height,
}: {
  src: string;
  alt: string;
  caption: string;
  width: number;
  height: number;
}) {
  return (
    <figure className="not-prose my-10">
      <div className="border border-line bg-white p-2 sm:p-3">
        <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          sizes="(min-width: 768px) 46rem, 100vw"
          className="block h-auto w-full"
        />
      </div>
      <figcaption className="mt-3 font-mono text-xs leading-relaxed text-muted">{caption}</figcaption>
    </figure>
  );
}
