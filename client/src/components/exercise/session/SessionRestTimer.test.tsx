import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { ExerciseMediaLightbox } from '../ExerciseMediaLightbox';
import { publishExerciseMedia } from '../../../utils/exerciseMedia';
import { restDemo, type RestDemo } from '../../../utils/restDemo';
import type { SessionExerciseMeta } from '../../../utils/workoutSession';
import { SessionRestDemoView } from './SessionRestDemo';
import { SessionRestTimer } from './SessionRestTimer';
import { SessionRestWeightView } from './SessionRestWeight';
import { parseRestWeight } from './restWeight';
import type { LastExerciseLift } from '../../../types';
import type { PerExerciseState } from '../../../utils/workoutSession';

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
  paused = false,
  per,
  lastLift = null,
  onWeightChange = () => {},
  readOnly = false
}: {
  upNext?: SessionExerciseMeta | null;
  sameExercise?: boolean;
  remainingMs?: number;
  paused?: boolean;
  per?: PerExerciseState;
  lastLift?: LastExerciseLift | null;
  onWeightChange?: (weight: number) => void;
  readOnly?: boolean;
} = {}) {
  return renderToStaticMarkup(
    <SessionRestTimer
      remainingMs={remainingMs}
      restIntervalSec={90}
      upNext={upNext}
      upNextIsSameExercise={sameExercise}
      currentSet={sameExercise ? 2 : 1}
      paused={paused}
      upNextPer={per}
      upNextLastLift={lastLift}
      onWeightChange={readOnly ? undefined : onWeightChange}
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

describe('SessionRestTimer weight', () => {
  const last: LastExerciseLift = { exerciseId: 'squat', date: '2026-12-07', weight: 145, reps: 8, sets: 3 };

  function weightProps(
    weight: number | null,
    extra: { revealed?: boolean; draft?: string | null; onWeightChange?: (weight: number) => void } = {}
  ) {
    return {
      name: 'Squat',
      weight,
      revealed: extra.revealed ?? false,
      draft: extra.draft ?? null,
      go: false,
      compact: false,
      onReveal: () => {},
      onWeightChange: extra.onWeightChange ?? (() => {}),
      onFocus: () => {},
      onDraftChange: () => {},
      onBlur: () => {},
      onCancel: () => {}
    };
  }
  function weightView(weight: number | null, extra: Parameters<typeof weightProps>[1] = {}) {
    return SessionRestWeightView(weightProps(weight, extra));
  }

  it('shows the upcoming weight as a tappable pill, with no stepper until tapped', () => {
    const markup = render({ upNext: meta({ weight: 135 }) });
    expect(markup).toContain('data-testid="rest-weight-pill"');
    expect(markup).toContain('aria-label="Change weight for Squat, 135 pounds"');
    expect(markup).toMatch(/135<span[^>]*>lb<\/span>/);
    expect(markup).not.toContain('Decrease weight');
    expect(markup).not.toContain('Increase weight');
    expect(markup).not.toContain('<input');
    expect(markup).not.toContain('Add weight');
    expect(markup).toContain('10 reps');
    expect(markup).not.toContain('· 135 lb');
  });

  it('expands the pill into the editable stepper, without focusing', () => {
    const onReveal = vi.fn();
    const pill = SessionRestWeightView({ ...weightProps(135), onReveal });
    find(pill, (el) => el.props['data-testid'] === 'rest-weight-pill')!.props.onClick!();
    expect(onReveal).toHaveBeenCalled();

    const markup = renderToStaticMarkup(weightView(135, { revealed: true }));
    expect(markup).toContain('data-testid="rest-weight"');
    expect(markup).toContain('aria-label="Decrease weight"');
    expect(markup).toContain('aria-label="Increase weight"');
    expect(markup).toMatch(/<input[^>]*inputMode="decimal"[^>]*value="135"/);
    expect(markup).not.toContain('rest-weight-pill');
  });

  it('matches sessionWeight: this session first, then the higher of last time and the plan', () => {
    expect(render({ upNext: meta({ weight: 135 }), lastLift: last })).toMatch(/145<span[^>]*>lb</);
    expect(
      render({ upNext: meta({ weight: 135 }), lastLift: last, per: { setsDone: 1, actualWeight: 0 } })
    ).toMatch(/0<span[^>]*>lb</);
  });

  it('is there for the next set too, and in descending schemes', () => {
    expect(render({ upNext: meta({ weight: 95 }), sameExercise: true })).toMatch(/95<span[^>]*>lb</);
    const descending = render({ upNext: meta({ reps: '15/12/10', weight: 95 }) });
    expect(descending).toMatch(/95<span[^>]*>lb</);
    expect(descending).not.toContain('95 lb</p>');
  });

  it('offers Add weight when there is no weight yet', () => {
    const markup = render({ upNext: meta() });
    expect(markup).toContain('data-testid="rest-weight-add"');
    expect(markup).toContain('Add weight');
    expect(markup).not.toContain('<input');
  });

  it('shows no editor where the exercise card shows no weight', () => {
    for (const upNext of [
      meta({ sets: null, reps: null, durationSeconds: 60, weight: 50 }),
      meta({ sets: null, reps: null, distance: 2, weight: 50 }),
      meta({ sets: 3, reps: null, durationSeconds: 30 })
    ]) {
      const markup = render({ upNext, lastLift: last });
      expect(markup).not.toContain('rest-weight');
      expect(markup).not.toContain('<input');
    }
    // Without a handler (no session to write to) it stays a plain readout.
    const readOnly = render({ upNext: meta({ weight: 135 }), readOnly: true });
    expect(readOnly).toContain('· 135 lb');
    expect(readOnly).not.toContain('rest-weight');
  });

  it('steps by 5 lb and never below zero', () => {
    const onWeightChange = vi.fn();
    const tree = weightView(135, { revealed: true, onWeightChange });
    find(tree, (el) => el.props['aria-label'] === 'Increase weight')!.props.onClick!();
    find(tree, (el) => el.props['aria-label'] === 'Decrease weight')!.props.onClick!();
    expect(onWeightChange.mock.calls).toEqual([[140], [130]]);

    const zero = weightView(null, { revealed: true, onWeightChange });
    const minus = find(zero, (el) => el.props['aria-label'] === 'Decrease weight')!;
    expect(minus.props.disabled).toBe(true);
    find(zero, (el) => el.props['aria-label'] === 'Increase weight')!.props.onClick!();
    expect(onWeightChange).toHaveBeenLastCalledWith(5);
  });

  it('reveals a stepper at 0 from Add weight without writing anything', () => {
    const onReveal = vi.fn();
    const onWeightChange = vi.fn();
    const tree = SessionRestWeightView({
      name: 'Squat',
      weight: null,
      revealed: false,
      draft: null,
      go: false,
      compact: true,
      onReveal,
      onWeightChange,
      onFocus: () => {},
      onDraftChange: () => {},
      onBlur: () => {},
      onCancel: () => {}
    });
    find(tree, (el) => el.type === 'button')!.props.onClick!();
    expect(onReveal).toHaveBeenCalled();
    expect(onWeightChange).not.toHaveBeenCalled();
    expect(renderToStaticMarkup(weightView(null, { revealed: true }))).toMatch(/<input[^>]*value="0"/);
  });

  it('shows the typed text while editing, not the latest prop', () => {
    expect(renderToStaticMarkup(weightView(135, { revealed: true, draft: '14' }))).toMatch(/<input[^>]*value="14"/);
  });

  it('accepts typed weights and reverts bad ones', () => {
    expect(parseRestWeight('150')).toBe(150);
    expect(parseRestWeight(' 132.5 ')).toBe(132.5);
    expect(parseRestWeight('22,5')).toBe(22.5);
    expect(parseRestWeight('0')).toBe(0);
    for (const bad of ['', '  ', '-5', 'abc', '1e999']) expect(parseRestWeight(bad)).toBeNull();
  });
});
