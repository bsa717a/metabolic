import { useState } from 'react';
import { clsx } from 'clsx';
import { Maximize2, Pencil } from 'lucide-react';
import { useEntitlements } from '../../context/EntitlementsContext';
import { exerciseThumbnailUrl, useExerciseMedia } from '../../utils/exerciseMedia';
import { isAdminRole } from '../../utils/roles';
import { ExerciseMediaLightbox } from './ExerciseMediaLightbox';
import { ExerciseMediaSheet } from './ExerciseMediaSheet';
import { ExerciseThumbnailArt } from './ExerciseThumbnailArt';

/**
 * Photo and how-to video for one catalog exercise. Opens a bigger view for everyone.
 * Admins can also change the media, which changes it for every user.
 */
export function ExerciseMediaThumbnail({
  exerciseId,
  name,
  imageUrl,
  howToVideoUrl,
  variant = 'row'
}: {
  exerciseId?: string | null;
  name: string;
  imageUrl?: string | null;
  howToVideoUrl?: string | null;
  /** `session` is the larger one on the dark workout screen. It hides when there is no media. */
  variant?: 'row' | 'session';
}) {
  const { user } = useEntitlements();
  const canEdit = isAdminRole(user?.role) && Boolean(exerciseId);
  const media = useExerciseMedia(exerciseId, { imageUrl, howToVideoUrl });
  const [view, setView] = useState<'closed' | 'lightbox' | 'edit'>('closed');
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const row = variant === 'row';
  const hasMedia = Boolean(media.imageUrl || media.howToVideoUrl);
  const hasPicture = exerciseThumbnailUrl(media) != null;
  const frameClass = clsx(
    'relative block overflow-hidden border',
    row
      ? 'h-11 w-11 rounded-[10px] bg-app-muted text-app-text-muted'
      : 'h-[84px] w-[84px] rounded-2xl bg-white/10 text-white/70',
    row ? (hasPicture ? 'border-app-border' : 'border-dashed border-app-text-muted/50') : 'border-white/20'
  );
  const art = (
    <ExerciseThumbnailArt media={media} failedUrl={failedUrl} onFail={setFailedUrl} size={row ? 'sm' : 'lg'} />
  );

  // The sheet stays open after its last photo or video is removed.
  if (!row && !hasMedia && view !== 'edit') return null;

  return (
    // Rows can be dragged to reorder. Presses here only open the media.
    <div className="relative shrink-0" onPointerDown={(event) => event.stopPropagation()}>
      {hasMedia || canEdit ? (
        <button
          type="button"
          aria-label={
            !hasMedia
              ? `Add a photo or video for ${name}`
              : media.howToVideoUrl
                ? `Watch how to do ${name}`
                : `View photo of ${name}`
          }
          aria-haspopup="dialog"
          className={frameClass}
          onClick={() => setView(hasMedia ? 'lightbox' : 'edit')}
        >
          {art}
          {!row && (
            <span className="absolute left-1.5 top-1.5 grid h-5 w-5 place-items-center rounded-full bg-slate-900/60 text-white">
              <Maximize2 aria-hidden className="h-2.5 w-2.5" />
            </span>
          )}
        </button>
      ) : (
        <div aria-hidden className={frameClass}>
          {art}
        </div>
      )}
      {row && canEdit && (
        <button
          type="button"
          aria-label={`Edit photo and video for ${name}`}
          aria-haspopup="dialog"
          className="absolute -left-1.5 -top-1.5 grid h-7 w-7 place-items-center"
          onClick={() => setView('edit')}
        >
          <span className="grid h-[18px] w-[18px] place-items-center rounded-full border border-app-border bg-app-surface text-app-text shadow-sm">
            <Pencil aria-hidden className="h-2.5 w-2.5" />
          </span>
        </button>
      )}
      {view === 'lightbox' && hasMedia && (
        <ExerciseMediaLightbox
          name={name}
          media={media}
          onClose={() => setView('closed')}
          onEdit={canEdit ? () => setView('edit') : undefined}
        />
      )}
      {view === 'edit' && canEdit && exerciseId && (
        <ExerciseMediaSheet exerciseId={exerciseId} name={name} media={media} onClose={() => setView('closed')} />
      )}
    </div>
  );
}
