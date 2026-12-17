import { useEffect, useRef } from 'react';
import { clsx } from 'clsx';
import { Image as ImageIcon, Play } from 'lucide-react';
import type { ExerciseThumbnail } from '../../utils/exerciseMedia';

const fillClass = 'h-full w-full object-cover';

/** The first frame of a GIF, not moving. Drawing needs no CORS headers, only reading back would. */
export function StillGif({
  url,
  onFail,
  className = fillClass
}: {
  url: string;
  onFail: (url: string) => void;
  className?: string;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const image = new Image();
    image.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      canvas.getContext('2d')?.drawImage(image, 0, 0);
    };
    image.onerror = () => onFail(url);
    image.src = url;
    return () => {
      image.onload = null;
      image.onerror = null;
    };
  }, [url, onFail]);

  return <canvas ref={canvasRef} aria-hidden className={className} />;
}

/** What fills a thumbnail: the picture, or a neutral placeholder when there is none or it fails to load. */
export function ExerciseThumbnailArt({
  thumbnail,
  hasVideo,
  failedUrl,
  onFail,
  size = 'sm',
  visible = true,
  still = false
}: {
  thumbnail: ExerciseThumbnail | null;
  hasVideo: boolean;
  /** Picture that already failed to load. A different one gets a fresh try. */
  failedUrl: string | null;
  onFail: (url: string) => void;
  size?: 'sm' | 'lg';
  /** False while scrolled away: nothing loads or moves. */
  visible?: boolean;
  /** Shows a GIF without its animation. */
  still?: boolean;
}) {
  const small = size === 'sm';

  function picture() {
    if (!thumbnail || !visible || thumbnail.url === failedUrl) {
      return (
        <span data-testid="exercise-media-placeholder" className="grid h-full w-full place-items-center">
          <ImageIcon aria-hidden className={clsx('opacity-60', small ? 'h-5 w-5' : 'h-8 w-8')} />
        </span>
      );
    }
    const { kind, url } = thumbnail;
    if (kind === 'video') {
      return (
        <video
          key={url}
          src={url}
          muted
          playsInline
          preload="metadata"
          tabIndex={-1}
          aria-hidden
          className={clsx(fillClass, 'pointer-events-none')}
          onError={() => onFail(url)}
        />
      );
    }
    if (kind === 'gif' && still) return <StillGif url={url} onFail={onFail} />;
    return <img src={url} alt="" draggable={false} className={fillClass} onError={() => onFail(url)} />;
  }

  return (
    <>
      {picture()}
      {hasVideo ? (
        <span
          data-testid="exercise-media-play"
          className={clsx(
            'absolute grid place-items-center rounded-full bg-slate-900/80 text-white',
            small ? 'bottom-0.5 right-0.5 h-[18px] w-[18px]' : 'bottom-1.5 right-1.5 h-6 w-6'
          )}
        >
          <Play aria-hidden fill="currentColor" className={small ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
        </span>
      ) : (
        thumbnail?.kind === 'gif' && (
          <span
            data-testid="exercise-media-gif"
            className={clsx(
              'absolute rounded bg-slate-900/80 font-bold leading-none text-white',
              small ? 'bottom-0.5 right-0.5 px-[3px] py-0.5 text-[8px]' : 'bottom-1.5 right-1.5 px-1 py-[3px] text-[10px]'
            )}
          >
            GIF
          </span>
        )
      )}
    </>
  );
}
