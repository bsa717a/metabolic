import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { captureVideoPoster } from './videoPoster';

/** There is no DOM here, so these stand in for the video and canvas the browser would make. */
class FakeVideo extends EventTarget {
  HAVE_CURRENT_DATA = 2;
  readyState = 0;
  duration = 20;
  videoWidth = 1280;
  videoHeight = 720;
  muted = false;
  playsInline = false;
  preload = '';
  src = '';
  attributes = new Map<string, string>();
  seekedTo: number | null = null;
  /** The event this video answers load() with. Null never answers. */
  answer: string | null = 'loadedmetadata';

  setAttribute(name: string, value: string) {
    this.attributes.set(name, value);
  }
  removeAttribute(name: string) {
    if (name === 'src') this.src = '';
  }
  load() {
    const { answer } = this;
    if (this.src && answer) queueMicrotask(() => this.dispatchEvent(new Event(answer)));
  }
  set currentTime(value: number) {
    this.seekedTo = value;
    queueMicrotask(() => {
      this.dispatchEvent(new Event('seeked'));
      this.readyState = 2;
      this.dispatchEvent(new Event('loadeddata'));
    });
  }
}

let video: FakeVideo;
let drawImage: ReturnType<typeof vi.fn>;
let canvas: { width: number; height: number; getContext: () => unknown; toBlob: ReturnType<typeof vi.fn> };
const movie = new File(['movie'], 'a.mp4', { type: 'video/mp4' });

beforeEach(() => {
  video = new FakeVideo();
  drawImage = vi.fn();
  canvas = {
    width: 0,
    height: 0,
    getContext: () => ({ drawImage }),
    toBlob: vi.fn((done: (blob: Blob | null) => void, type: string) => done(new Blob(['jpeg'], { type })))
  };
  vi.stubGlobal('document', { createElement: (tag: string) => (tag === 'video' ? video : canvas) });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:movie');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('captureVideoPoster', () => {
  it('draws a frame at most 640 wide and returns it as a JPEG', async () => {
    const poster = await captureVideoPoster(movie);
    expect(poster).toMatchObject({ name: 'poster.jpg', type: 'image/jpeg' });
    expect(video.seekedTo).toBe(1);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 640, 360);
    expect(canvas.toBlob).toHaveBeenCalledWith(expect.any(Function), 'image/jpeg', 0.85);
  });

  it('sets up the video for iOS and lets go of it afterwards', async () => {
    await captureVideoPoster(movie);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.attributes.has('webkit-playsinline')).toBe(true);
    expect(video.src).toBe('');
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:movie');
  });

  it('seeks to 10% of a short video, to the start of one without a length, and never scales up', async () => {
    Object.assign(video, { duration: 4, videoWidth: 320, videoHeight: 320 });
    await captureVideoPoster(movie);
    expect(video.seekedTo).toBeCloseTo(0.4);
    expect(drawImage).toHaveBeenCalledWith(video, 0, 0, 320, 320);

    video = Object.assign(new FakeVideo(), { duration: Infinity });
    await captureVideoPoster(movie);
    expect(video.seekedTo).toBe(0);
  });

  it('returns null when the video cannot be decoded', async () => {
    video.answer = 'error';
    expect(await captureVideoPoster(movie)).toBeNull();
    expect(URL.revokeObjectURL).toHaveBeenCalled();

    // HEVC on some devices: the sound loads, the picture has no size.
    video = Object.assign(new FakeVideo(), { videoWidth: 0, videoHeight: 0 });
    expect(await captureVideoPoster(movie)).toBeNull();
    expect(drawImage).not.toHaveBeenCalled();
  });

  it('returns null when there is no canvas or no JPEG', async () => {
    canvas.toBlob.mockImplementation((done: (blob: null) => void) => done(null));
    expect(await captureVideoPoster(movie)).toBeNull();
    canvas.getContext = () => null;
    expect(await captureVideoPoster(movie)).toBeNull();
  });

  it('gives up on a video that never loads', async () => {
    vi.useFakeTimers();
    video.answer = null;
    const poster = captureVideoPoster(movie);
    await vi.advanceTimersByTimeAsync(15_000);
    expect(await poster).toBeNull();
  });
});
