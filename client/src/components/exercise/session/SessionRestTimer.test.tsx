import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExerciseMediaLightbox } from '../ExerciseMediaLightbox';
import { publishExerciseMedia } from '../../../utils/exerciseMedia';
import { restDemo, type RestDemo } from '../../../utils/restDemo';
import type { SessionExerciseMeta } from '../../../utils/workoutSession';
import { SessionRestDemoView } from './SessionRestDemo';
import { SessionRestTimer } from './SessionRestTimer';

const PHOTO = 'https://media.test/squat.jpg';
const UPLOAD = 'https://media.test/squat.mp4';
const stored = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/test/o/exercise-images%2Fsquat%2F${file}?alt=media&token=t`;
const GIF = stored('1111.gif');
const POSTER = stored('poster-2222.jpg');
const html = (url: string) => url.replaceAll('&', '&amp;');
const YOUTUBE = 'https://youtu.be/dQw4w9WgXcQ';
const STILL = 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg';

function meta(partial: Partial<SessionExerciseMeta> = {}): SessionExerciseMeta {
  return {
    id: 'a',
    exerciseId: null,
    name: 'Squat',
    sets: 3,
    reps: '10',
    speed: null,
    weight: null,
    durationSeconds: null,
    distance: null,
    ...partial
  };
}

function render({
  upNext = meta(),
  sameExercise = false,
  remainingMs = 30_000,
  paused = false
}: {
  upNext?: SessionExerciseMeta | null;
  sameExercise?: boolean;
  remainingMs?: number;
  paused?: boolean;
} = {}) {
  return renderToStaticMarkup(
    <SessionRestTimer
      remainingMs={remainingMs}
      restIntervalSec={90}
      upNext={upNext}
      upNextIsSameExercise={sameExercise}
      currentSet={sameExercise ? 2 : 1}
      paused={paused}
      onSkip={() => {}}
      onAdjustRest={() => {}}
      onPause={() => {}}
      onResume={() => {}}
    />
  );
}

function view(demo: RestDemo, extra: { open?: boolean; reducedMotion?: boolean; onOpen?: () => void } = {}) {
  return SessionRestDemoView({
    name: 'Squat',
    media: { imageUrl: PHOTO, howToVideoUrl: null },
    demo,
    onFail: () => {},
    reducedMotion: extra.reducedMotion ?? false,
    open: extra.open ?? false,
    onOpen: extra.onOpen ?? (() => {}),
    onClose: () => {}
  });
}

type AnyElement = ReactElement<{ children?: ReactNode; onClick?: () => void; [key: string]: unknown }>;
function find(node: ReactNode, match: (el: AnyElement) => boolean): AnyElement | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement(child)) continue;
    const el = child as AnyElement;
    if (match(el)) return el;
    const nested = find(el.props.children, match);
    if (nested) return nested;
  }
}

describe('restDemo', () => {
  it('loops an uploaded video with its poster, and keeps links and pictures as stills', () => {
    expect(restDemo({ imageUrl: POSTER, howToVideoUrl: UPLOAD })).toEqual({
      kind: 'video',
      url: UPLOAD,
      poster: POSTER
    });
    expect(restDemo({ imageUrl: null, howToVideoUrl: YOUTUBE })).toEqual({ kind: 'image', url: STILL, link: true });
    expect(restDemo({ imageUrl: GIF, howToVideoUrl: null })).toEqual({ kind: 'gif', url: GIF, link: false });
    expect(restDemo({ imageUrl: PHOTO, howToVideoUrl: null })).toEqual({ kind: 'image', url: PHOTO, link: false });
    expect(restDemo({ imageUrl: null, howToVideoUrl: null })).toBeNull();
    // A Vimeo link with no still yet has nothing to show.
    expect(restDemo({ imageUrl: null, howToVideoUrl: 'https://vimeo.com/76979871' })).toBeNull();
  });
});

describe('SessionRestTimer demo', () => {
  it('loops an uploaded video inline, muted, with the poster', () => {
    const markup = render({ upNext: meta({ imageUrl: POSTER, howToVideoUrl: UPLOAD }) });
    expect(markup).toContain('data-testid="rest-demo"');
    expect(markup).toMatch(/<video[^>]*muted/);
    expect(markup).toMatch(/<video[^>]*loop/);
    expect(markup).toMatch(/<video[^>]*playsInline/i);
    expect(markup).toMatch(/<video[^>]*autoPlay/i);
    expect(markup).toContain(`poster="${html(POSTER)}"`);
    expect(markup).not.toContain('controls');
    expect(markup).toContain('aria-label="Watch how to do Squat"');
    expect(markup).toContain('aria-haspopup="dialog"');
  });

  it('shows a GIF or photo inline, for between-set rest too', () => {
    const gif = render({ upNext: meta({ imageUrl: GIF }), sameExercise: true });
    expect(gif).toContain(`<img src="${html(GIF)}"`);
    expect(gif).toContain('aria-label="View demo of Squat"');
    expect(render({ upNext: meta({ imageUrl: PHOTO }) })).toContain(`<img src="${PHOTO}"`);
  });

  it('shows a YouTube still with a play badge and never mounts the embed', () => {
    const markup = render({ upNext: meta({ howToVideoUrl: YOUTUBE }) });
    expect(markup).toContain(`src="${STILL}"`);
    expect(markup).toContain('rest-demo-play');
    expect(markup).not.toContain('<iframe');
  });

  it('leaves the block out entirely without media', () => {
    const markup = render({ upNext: meta() });
    expect(markup).not.toContain('rest-demo');
    expect(markup).not.toMatch(/<(img|video|canvas)/);
    expect(render({ upNext: null })).not.toContain('rest-demo');
  });

  it('shows the latest admin change', () => {
    publishExerciseMedia({ id: 'changed-squat', imageUrl: GIF, howToVideoUrl: null });
    const markup = render({ upNext: meta({ exerciseId: 'changed-squat', imageUrl: PHOTO }) });
    expect(markup).toContain(html(GIF));
    expect(markup).not.toContain(PHOTO);
  });

  it('opens the full-screen lightbox when tapped', () => {
    const onOpen = vi.fn();
    const closed = view({ kind: 'gif', url: GIF, link: false }, { onOpen });
    const button = find(closed, (el) => el.type === 'button')!;
    expect(button.props['aria-haspopup']).toBe('dialog');
    button.props.onClick!();
    expect(onOpen).toHaveBeenCalled();
    expect(find(closed, (el) => el.type === ExerciseMediaLightbox)).toBeUndefined();

    const open = view({ kind: 'gif', url: GIF, link: false }, { open: true });
    const lightbox = find(open, (el) => el.type === ExerciseMediaLightbox)!;
    expect(lightbox.props.name).toBe('Squat');
  });

  it('holds still for people who asked for less motion', () => {
    const gif = renderToStaticMarkup(view({ kind: 'gif', url: GIF, link: false }, { reducedMotion: true }));
    expect(gif).toContain('<canvas');
    expect(gif).not.toContain('<img');

    const video = renderToStaticMarkup(
      view({ kind: 'video', url: UPLOAD, poster: null }, { reducedMotion: true })
    );
    expect(video).not.toMatch(/<video[^>]*autoPlay/i);
    expect(video).toContain(`src="${UPLOAD}#t=0.1"`);
    expect(video).toContain('rest-demo-play');
  });

  it('reports a picture or video that fails to load', () => {
    for (const demo of [
      { kind: 'image', url: PHOTO, link: false },
      { kind: 'video', url: UPLOAD, poster: null }
    ] as RestDemo[]) {
      const onFail = vi.fn();
      const tree = SessionRestDemoView({
        name: 'Squat',
        media: { imageUrl: null, howToVideoUrl: null },
        demo,
        onFail,
        reducedMotion: false,
        open: false,
        onOpen: () => {},
        onClose: () => {}
      });
      const picture = find(tree, (el) => el.type === 'img' || el.type === 'video')!;
      (picture.props.onError as () => void)();
      expect(onFail).toHaveBeenCalledWith(demo.url);
    }
  });
});

describe('SessionRestTimer start button', () => {
  it('shows Skip rest while counting down or paused, for every kind of rest', () => {
    for (const upNext of [meta(), meta({ durationSeconds: 30, sets: null, reps: null })]) {
      for (const sameExercise of [true, false]) {
        expect(render({ upNext, sameExercise })).toContain('Skip rest');
        expect(render({ upNext, sameExercise, remainingMs: 0, paused: true })).toContain('Skip rest');
      }
    }
  });

  it('starts the next rep or distance exercise by itself at 0:00, without Start', () => {
    for (const upNext of [meta(), meta({ sets: null, reps: null, distance: 2 })]) {
      const markup = render({ upNext, remainingMs: 0 });
      expect(markup).toContain('Starting next exercise…');
      expect(markup).not.toContain('>Start<');
      expect(markup).not.toContain('Skip rest');
    }
    expect(render({ upNext: meta(), remainingMs: 30_000 })).toContain('next exercise starts automatically');
  });

  it('waits for Start at 0:00 before a timed exercise', () => {
    for (const upNext of [meta({ durationSeconds: 30 }), meta({ sets: null, reps: null, durationSeconds: 300 })]) {
      const markup = render({ upNext, remainingMs: 0 });
      expect(markup).toContain('>Start<');
      expect(markup).not.toContain('Starting next');
      expect(render({ upNext })).not.toContain('starts automatically');
    }
  });

  it('still starts the next set by itself', () => {
    for (const upNext of [meta(), meta({ durationSeconds: 30 })]) {
      const markup = render({ upNext, sameExercise: true, remainingMs: 0 });
      expect(markup).toContain('Starting next set…');
      expect(markup).not.toContain('>Start<');
    }
  });
});
