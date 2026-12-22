// Reads a donor card's QR code with the device's camera.
//
// The picture never leaves the device: each frame is looked at here in the
// browser, and only the text found in a code is passed on. The camera is
// switched on by a button, never by itself, and off again as soon as a card
// was read or the person leaves the screen.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Camera, CameraOff } from 'lucide-react';
import { t } from '../lib/i18n';
import { Button } from './ui';

type CameraState = 'off' | 'starting' | 'on' | 'blocked' | 'none';

/** How often a frame is looked at. Four times a second feels instant and keeps a laptop cool. */
const LOOK_EVERY_MS = 250;
/** Frames are shrunk to this width before they are read: plenty for a QR code, and much faster. */
const FRAME_WIDTH = 640;

interface Detector {
  detect(source: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Something that finds the text of a QR code in a frame. */
async function makeReader(): Promise<(canvas: HTMLCanvasElement, context: CanvasRenderingContext2D) => Promise<string | null>> {
  // Some browsers can read QR codes themselves (Chrome on Android and on a Mac). Use that where it exists.
  const BuiltIn = (window as unknown as { BarcodeDetector?: new (options: { formats: string[] }) => Detector }).BarcodeDetector;
  if (BuiltIn) {
    try {
      const detector = new BuiltIn({ formats: ['qr_code'] });
      return async (canvas) => (await detector.detect(canvas))[0]?.rawValue ?? null;
    } catch {
      // Present but not usable for QR codes. Fall through to our own reader.
    }
  }
  // Everywhere else, a reader that is part of the app. It is fetched only when the camera is first used.
  const { default: jsQR } = await import('jsqr');
  return async (canvas, context) => {
    const frame = context.getImageData(0, 0, canvas.width, canvas.height);
    return jsQR(frame.data, frame.width, frame.height)?.data || null;
  };
}

/**
 * `onRead` gets the text of every QR code the camera sees, and answers
 * whether that was a card (true stops the camera) or something else.
 */
export function CardScanner({ onRead }: { onRead: (text: string) => boolean }) {
  const [state, setState] = useState<CameraState>('off');
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const timer = useRef<number | null>(null);
  const handler = useRef(onRead);
  handler.current = onRead;

  const stop = useCallback(() => {
    if (timer.current !== null) window.clearInterval(timer.current);
    timer.current = null;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
  }, []);

  // Leaving the screen switches the camera off.
  useEffect(() => stop, [stop]);

  async function start() {
    if (!navigator.mediaDevices?.getUserMedia) {
      setState('none');
      return;
    }
    setState('starting');
    try {
      // The camera on the back of a phone or tablet, when there is one.
      stream.current = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
    } catch (error) {
      const name = error instanceof DOMException ? error.name : '';
      setState(name === 'NotFoundError' || name === 'OverconstrainedError' ? 'none' : 'blocked');
      return;
    }
    const element = video.current;
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!element || !context) {
      stop();
      setState('none');
      return;
    }
    element.srcObject = stream.current;
    await element.play().catch(() => undefined);
    const read = await makeReader();
    setState('on');

    let busy = false;
    timer.current = window.setInterval(async () => {
      if (busy || element.videoWidth === 0) return;
      busy = true;
      try {
        canvas.width = Math.min(FRAME_WIDTH, element.videoWidth);
        canvas.height = Math.round((canvas.width / element.videoWidth) * element.videoHeight);
        context.drawImage(element, 0, 0, canvas.width, canvas.height);
        const text = await read(canvas, context);
        if (text && handler.current(text)) {
          stop();
          setState('off');
        }
      } catch {
        // One unreadable frame is nothing. The next one comes in a moment.
      } finally {
        busy = false;
      }
    }, LOOK_EVERY_MS);
  }

  function switchOff() {
    stop();
    setState('off');
  }

  const live = state === 'on' || state === 'starting';
  return (
    <div>
      <div className={`relative overflow-hidden rounded-xl fixed-colours bg-slate-900 ${live ? 'block' : 'hidden'}`}>
        {/* Muted and inline, or phones refuse to play it without a tap. There is no sound in it anyway. */}
        <video ref={video} muted playsInline className="aspect-[4/3] w-full object-cover" aria-label={t("Camera picture. Hold the donor card's code inside the frame.")} />
        {/* A frame to aim at. */}
        <div className="pointer-events-none absolute inset-0 flex items-center justify-center" aria-hidden="true">
          <div className="h-3/5 w-1/2 max-w-64 rounded-2xl border-4 border-white/90 shadow-[0_0_0_100vmax_rgb(15_23_42/0.35)]" />
        </div>
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-3">
        {live ? (
          <Button type="button" variant="secondary" onClick={switchOff}>
            <CameraOff className="h-4 w-4" aria-hidden="true" />
            {t('Switch camera off')}
          </Button>
        ) : (
          <Button type="button" onClick={start}>
            <Camera className="h-4 w-4" aria-hidden="true" />
            {t('Scan with the camera')}
          </Button>
        )}
        <p className="text-sm text-slate-700" role="status">
          {state === 'starting' && t('Starting the camera…')}
          {state === 'on' && t('Hold the code on the donor card inside the frame.')}
          {state === 'blocked' && t('The browser is not allowed to use the camera. Allow it in the address bar, or use the box below.')}
          {state === 'none' && t('This device has no camera the browser can use. Use the box below.')}
        </p>
      </div>
    </div>
  );
}
