import { useCallback, useEffect, useRef } from 'react';
import { engine } from '../lib/engine';
import { useStore } from '../store';
import { Button, Toggle } from './ui';

/** Width frames are reduced to before conversion. More than any live grid can use, and cheap to read back. */
const LIVE_WIDTH = 640;

function grab(video: HTMLVideoElement, canvas: HTMLCanvasElement, width: number, mirror: boolean): ImageData {
  const height = Math.max(1, Math.round((width * video.videoHeight) / video.videoWidth));
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
  ctx.setTransform(mirror ? -1 : 1, 0, 0, 1, mirror ? width : 0, 0);
  ctx.drawImage(video, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height);
}

export function Webcam() {
  const camera = useStore((s) => s.camera);
  const mirror = useStore((s) => s.mirror);
  const set = useStore((s) => s.set);
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
    engine.endLive();
  }, []);

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      set({ camera: 'missing' });
      return;
    }
    set({ camera: 'starting', error: null });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      const video = videoRef.current;
      // The panel may have been closed while the permission prompt was open.
      if (!video) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      streamRef.current = stream;
      video.srcObject = stream;
      await video.play();
      engine.beginLive();
      set({ camera: 'live' });
    } catch (error) {
      stop();
      const name = error instanceof DOMException ? error.name : '';
      set({ camera: name === 'NotAllowedError' || name === 'SecurityError' ? 'blocked' : 'missing' });
    }
  };

  // Feed frames to the engine. It takes one at a time, so a slow conversion drops frames
  // instead of building a backlog.
  useEffect(() => {
    if (camera !== 'live') return;
    const video = videoRef.current!;
    const canvas = document.createElement('canvas');
    // Where the browser can say when the camera delivered a new frame, wait for that
    // rather than re-converting the same picture on every screen refresh.
    const perVideoFrame = 'requestVideoFrameCallback' in video;
    let handle = 0;
    const schedule = () => {
      handle = perVideoFrame ? video.requestVideoFrameCallback(pump) : requestAnimationFrame(pump);
    };
    const pump = () => {
      schedule();
      if (engine.liveBusy || video.readyState < 2 || !video.videoWidth) return;
      const width = Math.min(video.videoWidth, LIVE_WIDTH);
      engine.pushLive(grab(video, canvas, width, useStore.getState().mirror));
    };
    schedule();
    return () => {
      if (perVideoFrame) video.cancelVideoFrameCallback(handle);
      else cancelAnimationFrame(handle);
    };
  }, [camera]);

  // Leaving the webcam tab releases the camera.
  useEffect(
    () => () => {
      stop();
      useStore.getState().set({ camera: 'off' });
    },
    [stop],
  );

  const snapshot = () => {
    const video = videoRef.current;
    if (!video?.videoWidth) return;
    const image = grab(video, document.createElement('canvas'), video.videoWidth, mirror);
    const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
    // Switching to the file tab unmounts this panel, which turns the camera off.
    engine.setStill(image, `selfie-${stamp}.png`);
  };

  return (
    <div className="space-y-3">
      {/* Kept in the document (some browsers pause detached video) but out of sight. */}
      <video ref={videoRef} muted playsInline aria-hidden className="pointer-events-none fixed h-px w-px opacity-0" />

      {camera === 'live' ? (
        <>
          <div className="flex gap-2">
            <Button variant="solid" className="flex-1" onClick={snapshot}>
              Take snapshot
            </Button>
            <Button
              onClick={() => {
                stop();
                set({ camera: 'off' });
              }}
            >
              Turn off
            </Button>
          </div>
          <Toggle label="Mirror like a selfie" checked={mirror} onChange={(value) => set({ mirror: value })} />
          <p className="text-[11px] leading-relaxed text-muted">
            A snapshot freezes the frame so you can adjust and export it. The camera turns off afterwards.
          </p>
        </>
      ) : (
        <>
          <p className="text-[11px] leading-relaxed text-muted">
            {camera === 'blocked'
              ? 'Camera access is blocked for this site. Allow it in the browser’s site settings, then try again.'
              : camera === 'missing'
                ? 'No camera could be started. Connect one or close other apps using it, or upload a photo instead.'
                : 'Frames are converted on this device as they arrive. Nothing from your camera is uploaded or stored.'}
          </p>
          <Button variant="solid" className="w-full" disabled={camera === 'starting'} onClick={() => void start()}>
            {camera === 'starting' ? 'Waiting for permission…' : camera === 'off' ? 'Turn on camera' : 'Try again'}
          </Button>
        </>
      )}
    </div>
  );
}
