import { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { clsx } from 'clsx';
import { Pencil, X } from 'lucide-react';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { isGifUrl, isPosterUrl } from '../../utils/exerciseImageUrl';
import { exerciseDemoImage, type ExerciseMedia } from '../../utils/exerciseMedia';
import { ExerciseVideoPlayer } from './ExerciseVideoPlayer';

type LightboxProps = {
  name: string;
  media: ExerciseMedia;
  onClose: () => void;
  /** Admins only. */
  onEdit?: () => void;
};

export function ExerciseMediaLightbox(props: LightboxProps) {
  return createPortal(<ExerciseMediaLightboxContent {...props} />, document.body);
}

export function ExerciseMediaLightboxContent({ name, media, onClose, onEdit }: LightboxProps) {
  const { howToVideoUrl } = media;
  const imageUrl = exerciseDemoImage(media);
  const poster = isPosterUrl(media.imageUrl) ? (media.imageUrl ?? undefined) : undefined;
  const imageLabel = isGifUrl(imageUrl) ? 'GIF' : 'Photo';
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const [tab, setTab] = useState<'video' | 'image'>('video');
  const [imageFailed, setImageFailed] = useState(false);
  useDialogFocus(dialogRef, closeRef, onClose);

  const hasBoth = Boolean(imageUrl && howToVideoUrl);
  const showVideo = Boolean(howToVideoUrl) && (tab === 'video' || !imageUrl);

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      className="fixed inset-0 z-[100] text-white"
    >
      <div className="absolute inset-0 bg-slate-950" onClick={onClose} />
      {/* Empty space lets clicks through to the backdrop. */}
      <div className="pointer-events-none relative flex h-full flex-col gap-4 overflow-y-auto pl-[max(1rem,var(--safe-area-left))] pr-[max(1rem,var(--safe-area-right))] pt-[calc(1rem+var(--safe-area-top))] pb-[calc(1.5rem+var(--safe-area-bottom))]">
        <div className="flex shrink-0 items-center justify-between gap-3">
          <h2 id={titleId} className="min-w-0 break-words text-lg font-bold">
            {name}
          </h2>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close"
            className="pointer-events-auto grid h-11 w-11 shrink-0 place-items-center rounded-full bg-white/10 text-white active:bg-white/20"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="my-auto flex flex-col items-center gap-4">
          <div className="pointer-events-auto flex w-full max-w-3xl justify-center">
            {showVideo && howToVideoUrl ? (
              <div className="w-full">
                <ExerciseVideoPlayer name={name} url={howToVideoUrl} poster={poster} autoPlay="sound" />
              </div>
            ) : imageUrl && !imageFailed ? (
              <img
                src={imageUrl}
                alt={name}
                className="max-h-[70dvh] max-w-full rounded-2xl object-contain"
                onError={() => setImageFailed(true)}
              />
            ) : (
              <p className="py-10 text-sm text-white/70">This {imageLabel} could not be loaded.</p>
            )}
          </div>
          {hasBoth && (
            <div className="pointer-events-auto flex gap-2">
              {(['video', 'image'] as const).map((option) => (
                <button
                  key={option}
                  type="button"
                  aria-pressed={tab === option}
                  className={clsx(
                    'min-h-11 rounded-full px-5 text-sm font-semibold',
                    tab === option ? 'bg-white text-slate-950' : 'bg-white/20 text-white active:bg-white/30'
                  )}
                  onClick={() => setTab(option)}
                >
                  {option === 'video' ? 'Video' : imageLabel}
                </button>
              ))}
            </div>
          )}
        </div>

        {onEdit && (
          <button
            type="button"
            className="pointer-events-auto mx-auto flex min-h-11 shrink-0 items-center gap-2 rounded-full border border-white/40 px-5 text-sm font-semibold text-white active:bg-white/10"
            onClick={onEdit}
          >
            <Pencil className="h-4 w-4" />
            Edit media
          </button>
        )}
      </div>
    </div>
  );
}
