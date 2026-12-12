/** Grabs JPEG frames from the live <video> element. Frames stay in memory in the browser. */
export function captureFrame(video: HTMLVideoElement, maxWidth: number, quality: number): string | null {
  if (!video.videoWidth || video.readyState < 2) return null;
  const scale = Math.min(1, maxWidth / video.videoWidth);
  const w = Math.round(video.videoWidth * scale);
  const h = Math.round(video.videoHeight * scale);
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const g = canvas.getContext("2d");
  if (!g) return null;
  g.drawImage(video, 0, 0, w, h);
  const url = canvas.toDataURL("image/jpeg", quality);
  const comma = url.indexOf(",");
  return comma > 0 ? url.slice(comma + 1) : null;
}

/**
 * Keeps an evenly spread sample of at most `max` frames over a session of unknown length,
 * with the second each frame was taken (so the report can say when a body language moment happened).
 */
export class FrameReservoir {
  private frames: { frame: string; t: number }[] = [];
  private every = 1;
  private seen = 0;
  constructor(private max = 12) {}
  offer(frame: string, t = 0) {
    this.seen++;
    if (this.seen % this.every !== 0) return;
    this.frames.push({ frame, t: Math.max(0, Math.round(t)) });
    if (this.frames.length > this.max) {
      this.frames = this.frames.filter((_, i) => i % 2 === 0);
      this.every *= 2;
    }
  }
  get all() {
    return this.frames.map((f) => f.frame);
  }
  get times() {
    return this.frames.map((f) => f.t);
  }
  clear() {
    this.frames = [];
    this.every = 1;
    this.seen = 0;
  }
}

export async function requestCameraAndMic(): Promise<MediaStream> {
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error(
      window.isSecureContext
        ? "This browser can't use the camera and microphone."
        : "The camera and microphone need HTTPS. On iPhone, open the https:// address printed by npm run dev:https.",
    );
  }
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
  });
}
