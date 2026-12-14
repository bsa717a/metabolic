import { useCallback, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Film, Image as ImageIcon, Link as LinkIcon, Loader2, Play, Trash2, Video, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePhotoPicker } from '../../hooks/usePhotoPicker';
import {
  isGifFile,
  removeExerciseImage,
  removeExerciseVideo,
  saveExerciseVideoLink,
  uploadExerciseImage,
  uploadExerciseVideo
} from '../../services/exerciseMediaApi';
import { isNativeCameraPlatform } from '../../services/nativeCamera';
import type { AdminExercise } from '../../types';
import { isGifUrl, isPosterUrl } from '../../utils/exerciseImageUrl';
import { type ExerciseMedia, publishExerciseMedia, useExerciseThumbnail } from '../../utils/exerciseMedia';
import { parseVideoLink } from '../../utils/videoLink';
import { Button } from '../ui/Button';
import { ExerciseThumbnailArt } from './ExerciseThumbnailArt';

type SheetProps = {
  exerciseId: string;
  name: string;
  media: ExerciseMedia;
  onClose: () => void;
};

type Action = 'gif' | 'video' | 'link' | 'thumbnail' | 'remove-image' | 'remove-video';

const VIDEO_SOURCE = { youtube: 'YouTube', vimeo: 'Vimeo' } as const;
const sectionClass = 'text-sm font-semibold text-app-text';
const cardClass = 'rounded-2xl border border-app-border bg-app-surface p-3';

export function ExerciseMediaSheet(props: SheetProps) {
  return createPortal(<ExerciseMediaSheetContent {...props} />, document.body);
}

/** Green with an icon for what is there, grey without one for what is missing. */
function StatusChip({ icon, children }: { icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
        icon ? 'bg-brand-green/15 text-[var(--brand-deep)]' : 'bg-app-border/60 text-app-text-muted'
      )}
    >
      {icon}
      {children}
    </span>
  );
}

function ActionIcon({ busy, danger, children }: { busy?: boolean; danger?: boolean; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        'grid h-10 w-10 shrink-0 place-items-center rounded-xl [&>svg]:h-5 [&>svg]:w-5',
        danger ? 'bg-red-500/10 text-red-600' : 'bg-brand-green/15 text-[var(--brand-deep)]'
      )}
    >
      {busy ? <Loader2 aria-hidden className="animate-spin" /> : children}
    </span>
  );
}

function ActionButton({
  title,
  detail,
  icon,
  busy,
  danger,
  disabled,
  onClick
}: {
  title: string;
  detail?: string;
  icon: React.ReactNode;
  busy: boolean;
  danger?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      className={clsx(
        cardClass,
        'flex w-full min-w-0 items-center gap-3 text-left transition hover:bg-app-muted disabled:cursor-not-allowed',
        disabled && !busy && 'opacity-50'
      )}
      onClick={onClick}
    >
      <ActionIcon busy={busy} danger={danger}>
        {icon}
      </ActionIcon>
      <span className="min-w-0">
        <span className={clsx('block text-sm font-semibold', danger ? 'text-red-600' : 'text-app-text')}>{title}</span>
        {detail && <span className="block text-xs text-app-text-muted">{detail}</span>}
      </span>
    </button>
  );
}

/** Admin only. Bottom sheet on phones, centered dialog on larger screens. */
export function ExerciseMediaSheetContent({ exerciseId, name, media, onClose }: SheetProps) {
  const { imageUrl, howToVideoUrl } = media;
  const titleId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  const gifInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<Action | null>(null);
  const [error, setError] = useState('');
  const [link, setLink] = useState('');
  const [failedUrl, setFailedUrl] = useState<string | null>(null);

  const close = useCallback(() => {
    if (!busy) onClose();
  }, [busy, onClose]);
  useDialogFocus(dialogRef, closeRef, close);

  async function run(action: Action, save: () => Promise<AdminExercise>) {
    if (busy) return;
    setBusy(action);
    setError('');
    try {
      publishExerciseMedia(await save());
      if (action === 'link') setLink('');
      // The Today and Plan tabs keep their own copy of the week.
      window.dispatchEvent(new Event('exercise-plan-updated'));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save. Please try again.');
    } finally {
      setBusy(null);
    }
  }

  function uploadGif(file: File) {
    if (!isGifFile(file)) {
      setError('Please choose a GIF.');
      return;
    }
    void run('gif', () => uploadExerciseImage(exerciseId, file));
  }

  // On phones this opens the Camera plugin, which turns everything into a JPEG. Fine for a still only.
  const { openPicker, fileInput } = usePhotoPicker({
    accept: 'image/*',
    disabled: busy != null,
    onSelect: (file) => {
      if (isGifFile(file)) setError('That is a GIF. Use Upload GIF to add it as the demo.');
      else void run('thumbnail', () => uploadExerciseImage(exerciseId, file));
    },
    onError: setError
  });

  function saveLink() {
    const url = link.trim();
    if (!parseVideoLink(url)) {
      setError('Paste a YouTube or Vimeo link that starts with https://.');
      return;
    }
    void run('link', () => saveExerciseVideoLink(exerciseId, url));
  }

  const videoLink = parseVideoLink(howToVideoUrl);
  const hasGif = isGifUrl(imageUrl);
  const hasAutoThumbnail = isPosterUrl(imageUrl);
  const hasCustomThumbnail = Boolean(imageUrl) && !hasGif && !hasAutoThumbnail;
  const thumbnail = useExerciseThumbnail(media);

  function confirmRemoveImage(what: string) {
    if (window.confirm(`Remove the ${what} for ${name}? This applies to everyone.`)) {
      void run('remove-image', () => removeExerciseImage(exerciseId));
    }
  }

  return (
    <div className="fixed inset-0 z-[100] flex items-end justify-center sm:items-center sm:p-4">
      <div className="absolute inset-0 bg-slate-950/40" onClick={close} />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-busy={busy != null}
        className="relative max-h-[92dvh] w-full overflow-y-auto overscroll-contain rounded-t-2xl bg-app-surface p-4 pb-[max(1.25rem,var(--safe-area-bottom))] text-app-text shadow-2xl sm:max-w-md sm:rounded-2xl sm:p-5"
      >
        <div aria-hidden className="mx-auto mb-3 h-1 w-10 rounded-full bg-app-border sm:hidden" />
        <div className="mb-3 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 id={titleId} className="text-lg font-bold text-app-text">
              Exercise media
            </h2>
            <p className="break-words text-sm text-app-text-muted">{name}</p>
          </div>
          <button
            ref={closeRef}
            type="button"
            aria-label="Close"
            disabled={busy != null}
            className="-mr-2 -mt-1 grid h-10 w-10 shrink-0 place-items-center rounded-full text-app-text-muted transition hover:bg-app-muted hover:text-app-text disabled:opacity-50"
            onClick={close}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="mb-3 text-sm text-app-text-muted">
          Add a demo as a video or a GIF. This is what people see when they tap the exercise.
        </p>

        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-app-border bg-app-muted p-2.5">
          <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-app-border/40 text-app-text-muted">
            <ExerciseThumbnailArt
              thumbnail={thumbnail}
              hasVideo={Boolean(howToVideoUrl)}
              failedUrl={failedUrl}
              onFail={setFailedUrl}
              size="lg"
            />
          </div>
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            {!hasGif && !howToVideoUrl && <StatusChip>No demo yet</StatusChip>}
            {hasGif && <StatusChip icon={<Check aria-hidden className="h-3 w-3" />}>GIF</StatusChip>}
            {howToVideoUrl && (
              <StatusChip icon={<Play aria-hidden fill="currentColor" className="h-2.5 w-2.5" />}>
                {`Video · ${videoLink ? VIDEO_SOURCE[videoLink.provider] : 'uploaded'}`}
              </StatusChip>
            )}
            {(hasCustomThumbnail || hasAutoThumbnail) && (
              <StatusChip icon={<ImageIcon aria-hidden className="h-3 w-3" />}>
                {hasAutoThumbnail ? 'Auto thumbnail' : 'Custom thumbnail'}
              </StatusChip>
            )}
            <p className="text-xs text-app-text-muted">Shown in Manage and during workouts.</p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="space-y-2">
          <h3 className={sectionClass}>Demo</h3>
          <ActionButton
            title={busy === 'gif' ? 'Uploading GIF…' : hasGif ? 'Replace GIF' : 'Upload GIF'}
            detail="GIF up to 25 MB"
            icon={<Film aria-hidden />}
            busy={busy === 'gif'}
            disabled={busy != null}
            onClick={() => gifInputRef.current?.click()}
          />
          {/* A plain file input on phones too, so the GIF arrives with its animation. */}
          <input
            ref={gifInputRef}
            type="file"
            accept="image/gif,.gif"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) uploadGif(file);
            }}
          />

          <ActionButton
            title={busy === 'video' ? 'Uploading video…' : howToVideoUrl ? 'Replace video' : 'Upload video'}
            detail="MP4, MOV or WebM up to 100 MB"
            icon={<Video aria-hidden />}
            busy={busy === 'video'}
            disabled={busy != null}
            onClick={() => videoInputRef.current?.click()}
          />
          <input
            ref={videoInputRef}
            type="file"
            accept="video/mp4,video/webm,video/quicktime,video/*"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void run('video', () => uploadExerciseVideo(exerciseId, file));
            }}
          />

          <form
            className={cardClass}
            onSubmit={(event) => {
              event.preventDefault();
              saveLink();
            }}
          >
            <div className="flex items-center gap-3">
              <ActionIcon busy={busy === 'link'}>
                <LinkIcon aria-hidden />
              </ActionIcon>
              <div>
                <p className="text-sm font-semibold text-app-text">Or paste a YouTube or Vimeo link</p>
              </div>
            </div>
            <div className="mt-2 flex gap-2">
              <input
                type="text"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={link}
                disabled={busy != null}
                aria-label="Video link"
                placeholder="https://youtu.be/..."
                className="min-w-0 flex-1 rounded-xl border border-app-border bg-app-surface px-3 py-2 text-sm text-app-text placeholder:text-app-text-muted focus:border-brand-green focus:outline-none"
                onChange={(event) => setLink(event.target.value)}
              />
              <Button type="submit" disabled={busy != null || !link.trim()}>
                {busy === 'link' ? 'Saving…' : 'Save'}
              </Button>
            </div>
          </form>

          {(hasGif || howToVideoUrl) && (
            <div className="flex flex-col gap-2 min-[360px]:flex-row">
              {hasGif && (
                <ActionButton
                  danger
                  title={busy === 'remove-image' ? 'Removing…' : 'Remove GIF'}
                  icon={<Trash2 aria-hidden />}
                  busy={busy === 'remove-image'}
                  disabled={busy != null}
                  onClick={() => confirmRemoveImage('GIF')}
                />
              )}
              {howToVideoUrl && (
                <ActionButton
                  danger
                  title={busy === 'remove-video' ? 'Removing…' : 'Remove video'}
                  icon={<Trash2 aria-hidden />}
                  busy={busy === 'remove-video'}
                  disabled={busy != null}
                  onClick={() => {
                    if (window.confirm(`Remove the video for ${name}? This applies to everyone.`)) {
                      void run('remove-video', () => removeExerciseVideo(exerciseId));
                    }
                  }}
                />
              )}
            </div>
          )}
        </div>

        {/* A GIF is its own thumbnail, and a still would replace it. */}
        {!hasGif && (
          <div className="mt-4 border-t border-app-border pt-3">
            <h3 className={sectionClass}>Custom thumbnail</h3>
            <p className="text-xs text-app-text-muted">
              Add a still image for the thumbnail (optional).
              {isNativeCameraPlatform() ? '' : ' JPG, PNG, WebP or HEIC up to 10 MB.'}
            </p>
            <div className="mt-2 flex flex-wrap gap-2">
              <Button type="button" variant="secondary" disabled={busy != null} onClick={() => void openPicker()}>
                {busy === 'thumbnail' ? 'Uploading…' : hasCustomThumbnail ? 'Change thumbnail' : 'Add thumbnail'}
              </Button>
              {hasCustomThumbnail && (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busy != null}
                  onClick={() => confirmRemoveImage('custom thumbnail')}
                >
                  {busy === 'remove-image' ? 'Removing…' : 'Remove thumbnail'}
                </Button>
              )}
            </div>
            {fileInput}
          </div>
        )}

        <p className="mt-3 text-xs text-app-text-muted">Changes apply to this exercise for everyone.</p>
      </div>
    </div>
  );
}
