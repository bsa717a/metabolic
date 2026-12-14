import { useEffect } from 'react';
import { setTransientAudioSession } from '../../utils/sessionCues';
import { parseVideoLink } from '../../utils/videoLink';

/** Plays an uploaded how-to video, or a YouTube or Vimeo link in its own player. */
export function ExerciseVideoPlayer({
  name,
  url,
  autoPlay = false
}: {
  name: string;
  url: string;
  /** Uploaded videos only. Starts muted, as browsers require. */
  autoPlay?: boolean;
}) {
  useEffect(() => {
    setTransientAudioSession();
  }, []);

  const link = parseVideoLink(url);
  if (!link) {
    return (
      <video
        controls
        playsInline
        autoPlay={autoPlay}
        muted={autoPlay}
        className="max-h-[70dvh] w-full rounded-xl bg-black"
        src={url}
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
