import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EntitlementsProvider } from '../../context/EntitlementsContext';
import { validateExerciseImageFile } from '../../services/exerciseMediaApi';
import type { AppUser, Role } from '../../types';
import { publishExerciseMedia } from '../../utils/exerciseMedia';
import { ExerciseMediaLightboxContent } from './ExerciseMediaLightbox';
import { ExerciseMediaSheetContent } from './ExerciseMediaSheet';
import { ExerciseMediaThumbnail } from './ExerciseMediaThumbnail';
import { ExerciseThumbnailArt } from './ExerciseThumbnailArt';

const PHOTO = 'https://media.test/bench.jpg';
const UPLOAD = 'https://media.test/bench.mp4';
const YOUTUBE = 'https://youtu.be/dQw4w9WgXcQ';
const STILL = 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg';

type Media = { imageUrl?: string | null; howToVideoUrl?: string | null };

function thumbnail(role: Role, media: Media, exerciseId = 'bench') {
  return renderToStaticMarkup(
    <EntitlementsProvider user={{ id: 'u', role } as AppUser}>
      <ExerciseMediaThumbnail exerciseId={exerciseId} name="Bench Press" {...media} />
    </EntitlementsProvider>
  );
}

/** The tests run without a DOM, so find the picture in the element tree to fire its error. */
function findImage(node: ReactNode): ReactElement<{ src: string; onError: () => void }> | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ src: string; onError: () => void; children?: ReactNode }>(child)) continue;
    if (child.type === 'img') return child;
    const nested = findImage(child.props.children);
    if (nested) return nested;
  }
}

describe('ExerciseMediaThumbnail', () => {
  it('shows the photo first, then a YouTube still, then the placeholder', () => {
    const photo = thumbnail('USER', { imageUrl: PHOTO, howToVideoUrl: YOUTUBE });
    expect(photo).toContain(`src="${PHOTO}"`);
    expect(photo).toContain('exercise-media-play');

    expect(thumbnail('USER', { howToVideoUrl: YOUTUBE })).toContain(`src="${STILL}"`);

    const uploaded = thumbnail('USER', { howToVideoUrl: UPLOAD });
    expect(uploaded).toContain('exercise-media-placeholder');
    expect(uploaded).toContain('exercise-media-play');

    expect(thumbnail('USER', { imageUrl: PHOTO })).not.toContain('exercise-media-play');
  });

  it('is only a button when there is something to open', () => {
    const empty = thumbnail('USER', {});
    expect(empty).toContain('exercise-media-placeholder');
    expect(empty).not.toContain('<button');
    expect(thumbnail('USER', { imageUrl: PHOTO })).toContain('aria-label="View photo of Bench Press"');
    expect(thumbnail('ADMIN', {})).toContain('aria-label="Add a photo or video for Bench Press"');
  });

  it('shows the pencil to admins only', () => {
    const pencil = 'aria-label="Edit photo and video for Bench Press"';
    for (const role of ['ADMIN', 'SUPER_ADMIN'] as const) {
      expect(thumbnail(role, { imageUrl: PHOTO })).toContain(pencil);
      expect(thumbnail(role, {})).toContain(pencil);
    }
    for (const role of ['USER', 'COACH'] as const) {
      expect(thumbnail(role, { imageUrl: PHOTO })).not.toContain(pencil);
    }
  });

  it('falls back to the placeholder when the picture fails to load, until it changes', () => {
    const onFail = vi.fn();
    const media = { imageUrl: PHOTO, howToVideoUrl: null };
    findImage(ExerciseThumbnailArt({ media, failedUrl: null, onFail }))!.props.onError();
    expect(onFail).toHaveBeenCalledWith(PHOTO);

    const broken = renderToStaticMarkup(<ExerciseThumbnailArt media={media} failedUrl={PHOTO} onFail={onFail} />);
    expect(broken).toContain('exercise-media-placeholder');
    expect(broken).not.toContain('<img');

    const replaced = { ...media, imageUrl: 'https://media.test/new.jpg' };
    expect(
      renderToStaticMarkup(<ExerciseThumbnailArt media={replaced} failedUrl={PHOTO} onFail={onFail} />)
    ).toContain('new.jpg');
  });

  it('shows a change right away over the copy the screen fetched', () => {
    publishExerciseMedia({ id: 'changed', imageUrl: 'https://media.test/new.jpg', howToVideoUrl: null });
    const html = thumbnail('USER', { imageUrl: PHOTO, howToVideoUrl: UPLOAD }, 'changed');
    expect(html).toContain('new.jpg');
    expect(html).not.toContain('exercise-media-play');
    expect(thumbnail('USER', { imageUrl: PHOTO })).toContain(PHOTO);
  });
});

describe('ExerciseMediaLightbox', () => {
  const lightbox = (media: Media, onEdit?: () => void) =>
    renderToStaticMarkup(
      <ExerciseMediaLightboxContent
        name="Bench Press"
        media={{ imageUrl: null, howToVideoUrl: null, ...media }}
        onClose={() => {}}
        onEdit={onEdit}
      />
    );

  it('has tabs only when there is both a video and a photo, and starts on the video', () => {
    const both = lightbox({ imageUrl: PHOTO, howToVideoUrl: UPLOAD });
    expect(both).toContain('aria-pressed="true"');
    expect(both).toMatch(/<video[^>]*controls/);
    expect(both).not.toContain(`src="${PHOTO}"`);

    const video = lightbox({ howToVideoUrl: UPLOAD });
    expect(video).toContain('<video');
    expect(video).not.toContain('aria-pressed');

    const photo = lightbox({ imageUrl: PHOTO });
    expect(photo).toContain(`src="${PHOTO}"`);
    expect(photo).not.toContain('<video');
    expect(photo).not.toContain('aria-pressed');
  });

  it('plays YouTube and Vimeo in an embed', () => {
    const youtube = lightbox({ howToVideoUrl: YOUTUBE });
    expect(youtube).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ"');
    expect(youtube).not.toContain('<video');
    expect(lightbox({ howToVideoUrl: 'https://vimeo.com/76979871' })).toContain(
      'src="https://player.vimeo.com/video/76979871"'
    );
  });

  it('is a labelled dialog, with Edit media only when allowed', () => {
    const html = lightbox({ imageUrl: PHOTO }, () => {});
    expect(html).toContain('role="dialog"');
    expect(html).toContain('aria-modal="true"');
    const id = html.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(html).toContain(`<h2 id="${id}"`);
    expect(html).toContain('Edit media');
    expect(lightbox({ imageUrl: PHOTO })).not.toContain('Edit media');
  });
});

describe('ExerciseMediaSheet', () => {
  const sheet = (media: Media) =>
    renderToStaticMarkup(
      <ExerciseMediaSheetContent
        exerciseId="bench"
        name="Bench Press"
        media={{ imageUrl: null, howToVideoUrl: null, ...media }}
        onClose={() => {}}
      />
    );

  it('offers to add when there is no media', () => {
    const html = sheet({});
    for (const text of ['No photo yet', 'No video yet', 'Add photo', 'Upload video']) expect(html).toContain(text);
    expect(html).not.toContain('Remove');
    expect(html).toContain('Changes apply to this exercise for everyone.');
  });

  it('names the kind of video and offers to replace or remove', () => {
    const html = sheet({ imageUrl: PHOTO, howToVideoUrl: UPLOAD });
    for (const text of ['Change photo', 'Replace video', 'How-to video · uploaded', 'Remove photo', 'Remove video']) {
      expect(html).toContain(text);
    }
    expect(sheet({ howToVideoUrl: YOUTUBE })).toContain('How-to video · YouTube');
    expect(sheet({ howToVideoUrl: 'https://vimeo.com/76979871' })).toContain('How-to video · Vimeo');
  });
});

describe('validateExerciseImageFile', () => {
  it('accepts photos, including HEIC without a type, and rejects the rest', () => {
    expect(() => validateExerciseImageFile(new File(['x'], 'a.png', { type: 'image/png' }))).not.toThrow();
    expect(() => validateExerciseImageFile(new File(['x'], 'a.HEIC'))).not.toThrow();
    expect(() => validateExerciseImageFile(new File(['x'], 'a.gif', { type: 'image/gif' }))).toThrow(/JPG, PNG or WebP/);
    const big = new File([new Uint8Array(10 * 1024 * 1024 + 1)], 'a.jpg', { type: 'image/jpeg' });
    expect(() => validateExerciseImageFile(big)).toThrow(/10 MB/);
  });
});
