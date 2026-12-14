import { clsx } from 'clsx';
import { Image as ImageIcon, Play } from 'lucide-react';
import { type ExerciseMedia, exerciseThumbnailUrl } from '../../utils/exerciseMedia';

/** What fills a thumbnail: the picture, or a neutral placeholder when there is none or it fails to load. */
export function ExerciseThumbnailArt({
  media,
  failedUrl,
  onFail,
  size = 'sm'
}: {
  media: ExerciseMedia;
  /** Picture that already failed to load. A different one gets a fresh try. */
  failedUrl: string | null;
  onFail: (url: string) => void;
  size?: 'sm' | 'lg';
}) {
  const url = exerciseThumbnailUrl(media);
  return (
    <>
      {url && url !== failedUrl ? (
        <img
          src={url}
          alt=""
          loading="lazy"
          draggable={false}
          className="h-full w-full object-cover"
          onError={() => onFail(url)}
        />
      ) : (
        <span data-testid="exercise-media-placeholder" className="grid h-full w-full place-items-center">
          <ImageIcon aria-hidden className={clsx('opacity-60', size === 'sm' ? 'h-5 w-5' : 'h-8 w-8')} />
        </span>
      )}
      {media.howToVideoUrl && (
        <span
          data-testid="exercise-media-play"
          className={clsx(
            'absolute grid place-items-center rounded-full bg-slate-900/80 text-white',
            size === 'sm' ? 'bottom-0.5 right-0.5 h-[18px] w-[18px]' : 'bottom-1.5 right-1.5 h-6 w-6'
          )}
        >
          <Play aria-hidden fill="currentColor" className={size === 'sm' ? 'h-2.5 w-2.5' : 'h-3 w-3'} />
        </span>
      )}
    </>
  );
}
