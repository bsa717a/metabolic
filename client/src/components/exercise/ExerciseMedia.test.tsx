import { Children, isValidElement, type ReactElement, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { EntitlementsProvider } from '../../context/EntitlementsContext';
import { validateExerciseImageFile } from '../../services/exerciseMediaApi';
import type { AppUser, Role } from '../../types';
import { exerciseThumbnail, publishExerciseMedia } from '../../utils/exerciseMedia';
import { ExerciseMediaLightboxContent } from './ExerciseMediaLightbox';
import { ExerciseMediaSheetContent } from './ExerciseMediaSheet';
import { ExerciseMediaThumbnail } from './ExerciseMediaThumbnail';
import { ExerciseThumbnailArt } from './ExerciseThumbnailArt';

const PHOTO = 'https://media.test/bench.jpg';
const UPLOAD = 'https://media.test/bench.mp4';
const stored = (file: string) =>
  `https://firebasestorage.googleapis.com/v0/b/test/o/exercise-images%2Fbench%2F${file}?alt=media&token=t`;
const GIF = stored('1111.gif');
const POSTER = stored('poster-2222.jpg');
/** The server markup escapes the & in a download link. */
const html = (url: string) => url.replaceAll('&', '&amp;');
const YOUTUBE = 'https://youtu.be/dQw4w9WgXcQ';
const STILL = 'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg';

type Media = { imageUrl?: string | null; howToVideoUrl?: string | null };

function thumbnail(role: Role, media: Media, exerciseId = 'bench', variant?: 'session') {
  return renderToStaticMarkup(
    <EntitlementsProvider user={{ id: 'u', role } as AppUser}>
      <ExerciseMediaThumbnail exerciseId={exerciseId} name="Bench Press" variant={variant} {...media} />
    </EntitlementsProvider>
  );
}

/** The tests run without a DOM, so find the picture in the element tree to fire its error. */
type Picture = ReactElement<{ src: string; onError: () => void }>;
function findPicture(node: ReactNode): Picture | undefined {
  for (const child of Children.toArray(node)) {
    if (!isValidElement<{ src: string; onError: () => void; children?: ReactNode }>(child)) continue;
    if (child.type === 'img' || child.type === 'video') return child;
    const nested = findPicture(child.props.children);
    if (nested) return nested;
  }
}

function artProps(media: Media) {
  const full = { imageUrl: null, howToVideoUrl: null, ...media };
  return { thumbnail: exerciseThumbnail(full), hasVideo: Boolean(full.howToVideoUrl), failedUrl: null, onFail: vi.fn() };
}

describe('ExerciseMediaThumbnail', () => {
  it('shows the image first, then a YouTube still, then a frame of the uploaded video', () => {
    const image = thumbnail('USER', { imageUrl: PHOTO, howToVideoUrl: YOUTUBE });
    expect(image).toContain(`src="${PHOTO}"`);
    expect(image).toContain('exercise-media-play');

    expect(thumbnail('USER', { howToVideoUrl: YOUTUBE })).toContain(`src="${STILL}"`);

    const uploaded = thumbnail('USER', { howToVideoUrl: UPLOAD });
    expect(uploaded).toMatch(/<video[^>]*muted/);
    expect(uploaded).toContain(`src="${UPLOAD}#t=0.1"`);
    expect(uploaded).toContain('preload="metadata"');
    expect(uploaded).toContain('exercise-media-play');

    expect(thumbnail('USER', { imageUrl: PHOTO })).not.toContain('exercise-media-play');
  });

  it('shows the stored poster instead of loading the video', () => {
    const poster = thumbnail('USER', { imageUrl: POSTER, howToVideoUrl: UPLOAD });
    expect(poster).toContain(`<img src="${html(POSTER)}"`);
    expect(poster).not.toContain('<video');
  });

  it('shows a GIF as a plain, unmodified image so it animates', () => {
    for (const art of [
      thumbnail('USER', { imageUrl: GIF }),
      renderToStaticMarkup(<ExerciseThumbnailArt {...artProps({ imageUrl: GIF })} size="lg" />)
    ]) {
      expect(art).toContain(`<img src="${html(GIF)}"`);
      expect(art).toContain('object-cover');
      expect(art).toContain('exercise-media-gif');
      expect(art).not.toContain('<canvas');
    }
    // The play icon already takes that corner.
    expect(thumbnail('USER', { imageUrl: GIF, howToVideoUrl: UPLOAD })).not.toContain('exercise-media-gif');
  });

  it('holds a GIF still for people who asked for less motion', () => {
    const still = renderToStaticMarkup(<ExerciseThumbnailArt {...artProps({ imageUrl: GIF })} still />);
    expect(still).toContain('<canvas');
    expect(still).not.toContain('<img');
    expect(still).toContain('exercise-media-gif');
    expect(renderToStaticMarkup(<ExerciseThumbnailArt {...artProps({ imageUrl: PHOTO })} still />)).toContain('<img');
  });

  it('loads nothing while the row is off screen', () => {
    for (const media of [{ imageUrl: GIF }, { imageUrl: PHOTO }, { howToVideoUrl: UPLOAD }]) {
      const away = renderToStaticMarkup(<ExerciseThumbnailArt {...artProps(media)} visible={false} />);
      expect(away).toContain('exercise-media-placeholder');
      expect(away).not.toMatch(/<(img|video|canvas)/);
    }

    // A browser with the observer starts rows off screen. The workout card loads at once.
    vi.stubGlobal('IntersectionObserver', class {});
    try {
      expect(thumbnail('USER', { imageUrl: GIF })).not.toContain('<img');
      expect(thumbnail('USER', { imageUrl: GIF }, 'bench', 'session')).toContain('<img');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('is only a button when there is something to open', () => {
    const empty = thumbnail('USER', {});
    expect(empty).toContain('exercise-media-placeholder');
    expect(empty).not.toContain('<button');
    expect(thumbnail('USER', { imageUrl: GIF })).toContain('aria-label="View demo of Bench Press"');
    expect(thumbnail('USER', { howToVideoUrl: UPLOAD })).toContain('aria-label="Watch how to do Bench Press"');
    expect(thumbnail('ADMIN', {})).toContain('aria-label="Add a demo for Bench Press"');
  });

  it('shows the pencil to admins only', () => {
    const pencil = 'aria-label="Edit demo for Bench Press"';
    for (const role of ['ADMIN', 'SUPER_ADMIN'] as const) {
      expect(thumbnail(role, { imageUrl: PHOTO })).toContain(pencil);
      expect(thumbnail(role, {})).toContain(pencil);
    }
    for (const role of ['USER', 'COACH'] as const) {
      expect(thumbnail(role, { imageUrl: PHOTO })).not.toContain(pencil);
    }
  });

  it('falls back to the placeholder when the picture or video fails to load, until it changes', () => {
    for (const media of [{ imageUrl: PHOTO }, { howToVideoUrl: UPLOAD }]) {
      const props = artProps(media);
      const url = props.thumbnail!.url;
      findPicture(ExerciseThumbnailArt(props))!.props.onError();
      expect(props.onFail).toHaveBeenCalledWith(url);

      const broken = renderToStaticMarkup(<ExerciseThumbnailArt {...props} failedUrl={url} />);
      expect(broken).toContain('exercise-media-placeholder');
      expect(broken).not.toMatch(/<(img|video)/);
    }

    const replaced = artProps({ imageUrl: 'https://media.test/new.jpg' });
    expect(renderToStaticMarkup(<ExerciseThumbnailArt {...replaced} failedUrl={PHOTO} />)).toContain('new.jpg');
  });

  it('shows a change right away over the copy the screen fetched', () => {
    publishExerciseMedia({ id: 'changed', imageUrl: 'https://media.test/new.jpg', howToVideoUrl: null });
    const markup = thumbnail('USER', { imageUrl: PHOTO, howToVideoUrl: UPLOAD }, 'changed');
    expect(markup).toContain('new.jpg');
    expect(markup).not.toContain('exercise-media-play');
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

  it('has tabs when there is both a video and an image, and starts on the video', () => {
    for (const [imageUrl, label] of [[GIF, 'GIF'], [PHOTO, 'Photo']]) {
      const both = lightbox({ imageUrl, howToVideoUrl: UPLOAD });
      expect(both).toMatch(/aria-pressed="true"[^>]*>Video</);
      expect(both).toMatch(new RegExp(`aria-pressed="false"[^>]*>${label}<`));
      expect(both).toMatch(/<video[^>]*controls/);
      expect(both).not.toContain('<img');
      expect(both).not.toContain('poster=');
    }
  });

  it('shows a GIF on its own, animated and uncropped', () => {
    const gif = lightbox({ imageUrl: GIF });
    expect(gif).toContain(`<img src="${html(GIF)}"`);
    expect(gif).toContain('object-contain');
    expect(gif).not.toContain('<video');
    expect(gif).not.toContain('aria-pressed');
  });

  it('plays a video on its own, with its poster as the cover and never as a tab', () => {
    const poster = lightbox({ imageUrl: POSTER, howToVideoUrl: UPLOAD });
    expect(poster).toContain(`poster="${html(POSTER)}"`);
    expect(poster).toContain(`src="${UPLOAD}"`);
    expect(poster).not.toContain('aria-pressed');
    expect(poster).not.toContain('<img');

    const bare = lightbox({ howToVideoUrl: UPLOAD });
    expect(bare).toContain(`src="${UPLOAD}#t=0.1"`);
    expect(bare).not.toContain('muted');
    expect(bare).not.toContain('aria-pressed');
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
    const markup = lightbox({ imageUrl: PHOTO }, () => {});
    expect(markup).toContain('role="dialog"');
    expect(markup).toContain('aria-modal="true"');
    const id = markup.match(/aria-labelledby="([^"]+)"/)?.[1];
    expect(markup).toContain(`<h2 id="${id}"`);
    expect(markup).toContain('Edit media');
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

  function expectText(markup: string, present: string[], absent: string[] = []) {
    for (const text of present) expect(markup).toContain(text);
    for (const text of absent) expect(markup).not.toContain(text);
  }

  it('offers a GIF, a video or a link when there is no media', () => {
    expectText(
      sheet({}),
      [
        'Exercise media',
        'Add a demo as a video or a GIF. This is what people see when they tap the exercise.',
        'No demo yet',
        'Upload GIF',
        'GIF up to 25 MB',
        'accept="image/gif,.gif"',
        'Upload video',
        'MP4, MOV or WebM up to 100 MB',
        'Or paste a YouTube or Vimeo link',
        'Custom thumbnail',
        'Add a still image for the thumbnail (optional)',
        'Changes apply to this exercise for everyone.'
      ],
      ['Remove', 'photo', 'Photo']
    );
  });

  it('offers to replace or remove a GIF, and no custom thumbnail next to it', () => {
    expectText(sheet({ imageUrl: GIF }), ['Replace GIF', 'Remove GIF', '>GIF<'], ['Custom thumbnail', 'Remove video', 'No demo yet']);
    expectText(sheet({ imageUrl: GIF, howToVideoUrl: UPLOAD }), ['Remove GIF', 'Remove video', 'Video · uploaded']);
  });

  it('names the kind of video and thumbnail', () => {
    expectText(
      sheet({ imageUrl: POSTER, howToVideoUrl: UPLOAD }),
      ['Replace video', 'Remove video', 'Video · uploaded', 'Auto thumbnail', 'Add thumbnail'],
      ['Remove GIF', 'Remove thumbnail']
    );
    expectText(sheet({ imageUrl: PHOTO, howToVideoUrl: YOUTUBE }), ['Video · YouTube', 'Change thumbnail', 'Remove thumbnail']);
    expectText(sheet({ howToVideoUrl: 'https://vimeo.com/76979871' }), ['Video · Vimeo'], ['Auto thumbnail']);
    expectText(sheet({ imageUrl: PHOTO }), ['No demo yet', 'Remove thumbnail']);
  });
});

describe('validateExerciseImageFile', () => {
  const sized = (bytes: number, name: string, type: string) => new File([new Uint8Array(bytes)], name, { type });
  const MB = 1024 * 1024;

  it('accepts GIFs and stills, also without a type, and rejects the rest', () => {
    for (const [name, type] of [['a.gif', 'image/gif'], ['a.GIF', ''], ['a.png', 'image/png'], ['a.HEIC', '']]) {
      expect(() => validateExerciseImageFile(new File(['x'], name, { type }))).not.toThrow();
    }
    expect(() => validateExerciseImageFile(new File(['x'], 'a.svg', { type: 'image/svg+xml' }))).toThrow(/GIF, JPG/);
  });

  it('allows 25 MB for a GIF and 10 MB for the rest', () => {
    expect(() => validateExerciseImageFile(sized(25 * MB, 'a.gif', 'image/gif'))).not.toThrow();
    expect(() => validateExerciseImageFile(sized(25 * MB + 1, 'a.gif', 'image/gif'))).toThrow('Each GIF must be 25 MB');
    expect(() => validateExerciseImageFile(sized(10 * MB + 1, 'a.jpg', 'image/jpeg'))).toThrow('Each image must be 10 MB');
  });
});
