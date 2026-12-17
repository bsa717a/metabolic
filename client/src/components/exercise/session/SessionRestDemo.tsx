import { useEffect, useRef, useState, type Ref } from 'react';
import { clsx } from 'clsx';
import { Maximize2, Play } from 'lucide-react';
import { usePrefersReducedMotion } from '../../../hooks/usePrefersReducedMotion';
import { videoFrameUrl, type ExerciseMedia } from '../../../utils/exerciseMedia';
import type { RestDemo } from '../../../utils/restDemo';
import { ExerciseMediaLightbox } from '../ExerciseMediaLightbox';
import { StillGif } from '../ExerciseThumbnailArt';

/** Sized so the clock, the up-next card and the big button still fit on a 375×667 phone. */
const stageClass = 'h-[clamp(6.5rem,19dvh,12rem)]';
const fillClass = 'h-full w-full object-contain';

type DemoProps = {
  name: string;
  media: ExerciseMedia;
  demo: RestDemo;
  onFail: (url: string) => void;
};

/** Larger looping demo of the next exercise. Tapping opens it full screen, with sound for videos. */
export function SessionRestDemo(props: DemoProps) {
  const reducedMotion = usePrefersReducedMotion();
  const [open, setOpen] = useState(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const movingVideo = props.demo.kind === 'video' && !reducedMotion;

  // Always muted, so it never takes the audio session from the rest cues. React sets `muted`
  // as a property only, so set it again before playing. Paused behind the full-screen view.
  useEffect(() => {
    const element = videoRef.current;
    if (!element) return;
    element.muted = true;
    element.defaultMuted = true;
    if (!movingVideo || open) {
      element.pause();
      return;
    }
    element.play()?.catch(() => {
      // Low power mode can refuse even muted autoplay. The poster or first frame stays.
    });
  }, [movingVideo, open, props.demo.url]);

  return (
    <SessionRestDemoView
      {...props}
      reducedMotion={reducedMotion}
      open={open}
      videoRef={videoRef}
      onOpen={() => setOpen(true)}
      onClose={() => setOpen(false)}
    />
  );
}

/** Stateless markup for {@link SessionRestDemo}. */
export function SessionRestDemoView({
  name,
  media,
  demo,
  onFail,
  reducedMotion,
  open,
  videoRef,
  onOpen,
  onClose
}: DemoProps & {
  reducedMotion: boolean;
  open: boolean;
  videoRef?: Ref<HTMLVideoElement>;
  onOpen: () => void;
  onClose: () => void;
}) {
  const video = demo.kind === 'video';
  const movingVideo = video && !reducedMotion;
  const linkedVideo = !video && demo.link;

  function picture() {
    if (demo.kind === 'video') {
      return (
        <video
          ref={videoRef}
          key={demo.url}
          src={movingVideo || demo.poster ? demo.url : videoFrameUrl(demo.url)}
          poster={demo.poster ?? undefined}
          muted
          loop
          playsInline
          autoPlay={movingVideo}
          preload={movingVideo ? 'auto' : 'metadata'}
          disablePictureInPicture
          disableRemotePlayback
          tabIndex={-1}
          aria-hidden
          className={clsx(fillClass, 'pointer-events-none')}
          onError={() => onFail(demo.url)}
        />
      );
    }
    if (demo.kind === 'gif' && reducedMotion) {
      return <StillGif url={demo.url} onFail={onFail} className={fillClass} />;
    }
    return (
      <img
        key={demo.url}
        src={demo.url}
        alt=""
        draggable={false}
        className={fillClass}
        onError={() => onFail(demo.url)}
      />
    );
  }

  return (
    <>
      <button
        type="button"
        data-testid="rest-demo"
        aria-label={video || linkedVideo ? `Watch how to do ${name}` : `View demo of ${name}`}
        aria-haspopup="dialog"
        className={clsx(
          'relative block w-full shrink-0 overflow-hidden rounded-xl bg-black/30 text-white',
          stageClass
        )}
        onClick={onOpen}
      >
        {picture()}
        {(linkedVideo || (video && reducedMotion)) && (
          <span
            data-testid="rest-demo-play"
            className="absolute left-1/2 top-1/2 grid h-12 w-12 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full bg-slate-900/75"
          >
            <Play aria-hidden fill="currentColor" className="h-5 w-5 translate-x-px" />
          </span>
        )}
        <span className="absolute right-2 top-2 grid h-7 w-7 place-items-center rounded-full bg-slate-900/60">
          <Maximize2 aria-hidden className="h-3.5 w-3.5" />
        </span>
      </button>
      {open && <ExerciseMediaLightbox name={name} media={media} onClose={onClose} />}
    </>
  );
}
