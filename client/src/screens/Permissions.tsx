import { useState } from "react";
import { unlockAudio } from "../lib/audio";
import { requestCameraAndMic } from "../lib/camera";

export function Permissions({ onGranted }: { onGranted: (stream: MediaStream) => void }) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const allow = async () => {
    setBusy(true);
    setError(null);
    try {
      // Unlock audio inside this tap so Safari lets the panel speak.
      await unlockAudio();
      const stream = await requestCameraAndMic();
      onGranted(stream);
    } catch (err) {
      const name = (err as { name?: string }).name;
      setError(
        name === "NotAllowedError"
          ? "Camera or microphone access was blocked. On iPhone: Settings › Safari › Camera and Microphone › Allow, then reload."
          : (err as Error).message,
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <main className="screen narrow">
      <h1 className="title">Before we start</h1>
      <ul className="perm-list">
        <li>
          <strong>Microphone</strong> so the panel can hear your answers live.
        </li>
        <li>
          <strong>Camera</strong> so the panel can see you, like a video interview, and so your report can score eye contact.
        </li>
        <li>
          <strong>Nothing is recorded or stored.</strong> Audio and video stream to Google Gemini for the live interview and a few frames are used for the
          eye contact score, then dropped.
        </li>
        <li>Use headphones if you can. Look at the screen and answer as you would in a real interview: about 10 minutes, 8 to 10 questions.</li>
      </ul>
      {error && <p className="error">{error}</p>}
      <button className="btn primary big" disabled={busy} onClick={() => void allow()}>
        {busy ? "Waiting for permission…" : "Allow camera and microphone"}
      </button>
    </main>
  );
}
