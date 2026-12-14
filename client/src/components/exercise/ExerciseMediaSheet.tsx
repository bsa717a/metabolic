import { useCallback, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Image as ImageIcon, Link as LinkIcon, Loader2, Play, Trash2, Video, X } from 'lucide-react';
import { clsx } from 'clsx';
import { useDialogFocus } from '../../hooks/useDialogFocus';
import { usePhotoPicker } from '../../hooks/usePhotoPicker';
import {
  removeExerciseImage,
  removeExerciseVideo,
  saveExerciseVideoLink,
  uploadExerciseImage
} from '../../services/exerciseMediaApi';
import { uploadExerciseHowToVideo } from '../../services/exerciseVideoStorage';
import { isNativeCameraPlatform } from '../../services/nativeCamera';
import type { AdminExercise } from '../../types';
import { type ExerciseMedia, publishExerciseMedia } from '../../utils/exerciseMedia';
import { parseVideoLink } from '../../utils/videoLink';
import { Button } from '../ui/Button';
import { ExerciseThumbnailArt } from './ExerciseThumbnailArt';

type SheetProps = {
  exerciseId: string;
  name: string;
  media: ExerciseMedia;
  onClose: () => void;
};

type Action = 'photo' | 'video' | 'link' | 'remove-photo' | 'remove-video';

const VIDEO_SOURCE = { youtube: 'YouTube', vimeo: 'Vimeo' } as const;
const cardClass = 'rounded-2xl border border-app-border bg-app-surface p-3';

export function ExerciseMediaSheet(props: SheetProps) {
  return createPortal(<ExerciseMediaSheetContent {...props} />, document.body);
}

function StatusChip({ active, icon, children }: { active: boolean; icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <span
      className={clsx(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold',
        active ? 'bg-brand-green/15 text-[var(--brand-deep)]' : 'bg-app-border/60 text-app-text-muted'
      )}
    >
      {active && icon}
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

  const { openPicker, fileInput } = usePhotoPicker({
    accept: 'image/*',
    disabled: busy != null,
    onSelect: (file) => void run('photo', () => uploadExerciseImage(exerciseId, file)),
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

        <div className="mb-3 flex items-center gap-3 rounded-2xl border border-app-border bg-app-muted p-2.5">
          <div className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-app-border/40 text-app-text-muted">
            <ExerciseThumbnailArt media={media} failedUrl={failedUrl} onFail={setFailedUrl} size="lg" />
          </div>
          <div className="flex min-w-0 flex-col items-start gap-1.5">
            <StatusChip active={Boolean(imageUrl)} icon={<Check aria-hidden className="h-3 w-3" />}>
              {imageUrl ? 'Photo' : 'No photo yet'}
            </StatusChip>
            <StatusChip
              active={Boolean(howToVideoUrl)}
              icon={<Play aria-hidden fill="currentColor" className="h-2.5 w-2.5" />}
            >
              {howToVideoUrl
                ? `How-to video · ${videoLink ? VIDEO_SOURCE[videoLink.provider] : 'uploaded'}`
                : 'No video yet'}
            </StatusChip>
            <p className="text-xs text-app-text-muted">Shown in Manage and during workouts.</p>
          </div>
        </div>

        {error && (
          <p role="alert" className="mb-3 text-sm text-red-600">
            {error}
          </p>
        )}

        <div className="space-y-2">
          <ActionButton
            title={busy === 'photo' ? 'Uploading photo…' : imageUrl ? 'Change photo' : 'Add photo'}
            detail={isNativeCameraPlatform() ? 'Photo library or camera' : 'JPG, PNG or WebP up to 10 MB'}
            icon={<ImageIcon aria-hidden />}
            busy={busy === 'photo'}
            disabled={busy != null}
            onClick={() => void openPicker()}
          />
          {fileInput}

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
              if (file) void run('video', () => uploadExerciseHowToVideo(exerciseId, file));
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
                <p className="text-sm font-semibold text-app-text">Or paste a video link</p>
                <p className="text-xs text-app-text-muted">YouTube or Vimeo</p>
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

          {(imageUrl || howToVideoUrl) && (
            <div className="flex flex-col gap-2 min-[360px]:flex-row">
              {imageUrl && (
                <ActionButton
                  danger
                  title={busy === 'remove-photo' ? 'Removing…' : 'Remove photo'}
                  icon={<Trash2 aria-hidden />}
                  busy={busy === 'remove-photo'}
                  disabled={busy != null}
                  onClick={() => {
                    if (window.confirm(`Remove the photo for ${name}? This applies to everyone.`)) {
                      void run('remove-photo', () => removeExerciseImage(exerciseId));
                    }
                  }}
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
                    if (window.confirm(`Remove the how-to video for ${name}? This applies to everyone.`)) {
                      void run('remove-video', () => removeExerciseVideo(exerciseId));
                    }
                  }}
                />
              )}
            </div>
          )}
        </div>

        <p className="mt-3 text-xs text-app-text-muted">Changes apply to this exercise for everyone.</p>
      </div>
    </div>
  );
}
