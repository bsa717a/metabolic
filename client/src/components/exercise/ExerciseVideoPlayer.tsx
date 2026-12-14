import { useEffect, useRef } from 'react';
import { setTransientAudioSession } from '../../utils/sessionCues';
import { videoFrameUrl } from '../../utils/exerciseMedia';
import { parseVideoLink } from '../../utils/videoLink';

async function playWithSound(video: HTMLVideoElement) {
  try {
    await video.play();
  } catch (error) {
    // Closing the player also ends up here, with an AbortError.
    if ((error as DOMException).name !== 'NotAllowedError') return;
    video.muted = true;
    // Still refused, for example in low power mode: the controls are there.
    await video.play().catch(() => {});
  }
}

/** Plays an uploaded how-to video, or a YouTube or Vimeo link in its own player. */
export function ExerciseVideoPlayer({
  name,
  url,
  poster,
  autoPlay
}: {
  name: string;
  url: string;
  /** Still to show until an uploaded video plays. */
  poster?: string;
  /** Uploaded videos only. `sound` falls back to muted when the browser refuses to start with sound. */
  autoPlay?: 'muted' | 'sound';
}) {
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setTransientAudioSession();
  }, []);

  useEffect(() => {
    const video = videoRef.current;
    if (autoPlay !== 'sound' || !video) return;
    void playWithSound(video);
  }, [autoPlay, url]);

  const link = parseVideoLink(url);
  if (!link) {
    return (
      <video
        ref={videoRef}
        controls
        playsInline
        autoPlay={autoPlay === 'muted'}
        muted={autoPlay === 'muted' || undefined}
        poster={poster}
        className="max-h-[70dvh] w-full rounded-xl bg-black"
        src={poster ? url : videoFrameUrl(url)}
      >
        Your browser does not support video playback.
      </video>
    );
  }

  return (
    <div className="space-y-2 text-center">
      <iframe
        title={`How to do ${name}`}
        src={link.embedUrl}
        allow="autoplay; encrypted-media; fullscreen; picture-in-picture"
        allowFullScreen
        // YouTube refuses to play when it gets no referrer.
        referrerPolicy="strict-origin-when-cross-origin"
        className="aspect-video w-full rounded-xl bg-black"
      />
      {/* Some owners block embedding, and the iOS app cannot send YouTube a referrer. */}
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        className="inline-block py-1 text-xs font-medium underline opacity-70 hover:opacity-100"
      >
        Open in {link.provider === 'youtube' ? 'YouTube' : 'Vimeo'}
      </a>
    </div>
  );
}
