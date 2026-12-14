const MAX_WIDTH = 640;
const TIMEOUT_MS = 15_000;

/**
 * Takes a still from a video the admin just picked. It reads the local file, because a browser blocks
 * reading frames of a video from Storage unless the bucket sends CORS headers.
 * Returns null when this device cannot decode the video (some MOV and HEVC files). Never throws.
 */
export async function captureVideoPoster(file: File): Promise<File | null> {
  let url: string | undefined;
  let video: HTMLVideoElement | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const source = document.createElement('video');
    video = source;
    url = URL.createObjectURL(file);
    const failed = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('The video took too long to load.')), TIMEOUT_MS);
      source.addEventListener('error', () => reject(new Error('The video cannot be decoded.')));
    });
    const when = (event: string) =>
      Promise.race([failed, new Promise<void>((resolve) => source.addEventListener(event, () => resolve(), { once: true }))]);

    source.muted = true;
    source.playsInline = true;
    source.setAttribute('playsinline', '');
    source.setAttribute('webkit-playsinline', '');
    source.preload = 'auto';

    const metadata = when('loadedmetadata');
    source.src = url;
    source.load();
    await metadata;

    // iOS may not load any frame until it is asked to seek, so seek first and then wait for the data.
    const seeked = when('seeked');
    const loaded = when('loadeddata');
    loaded.catch(() => {}); // It may fail after we stop waiting for it.
    source.currentTime = Number.isFinite(source.duration) ? Math.min(1, source.duration * 0.1) : 0;
    await seeked;
    if (source.readyState < source.HAVE_CURRENT_DATA) await loaded;

    if (!source.videoWidth || !source.videoHeight) return null;
    const scale = Math.min(1, MAX_WIDTH / source.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(source.videoWidth * scale);
    canvas.height = Math.round(source.videoHeight * scale);
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(source, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.85));
    return blob && new File([blob], 'poster.jpg', { type: 'image/jpeg' });
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    // Frees the decoder. iOS allows only a few at once.
    video?.removeAttribute('src');
    video?.load();
    if (url) URL.revokeObjectURL(url);
  }
}
