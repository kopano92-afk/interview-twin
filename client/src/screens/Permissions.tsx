import { Icon } from "../components/Icon";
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
      <header className="page-head">
        <p className="eyebrow">One last thing</p>
        <h1 className="title">Before we start</h1>
        <p className="lead">The panel needs to hear and see you, the same as a video interview.</p>
      </header>
      <ul className="perm-list">
        <li>
          <Icon name="mic" />
          <span>
            <strong>Microphone</strong>
            So the panel can hear your answers as you give them.
          </span>
        </li>
        <li>
          <Icon name="camera" />
          <span>
            <strong>Camera</strong>
            So the panel can see you, and so your report can score eye contact.
          </span>
        </li>
        <li>
          <Icon name="shield" />
          <span>
            <strong>Nothing is recorded or stored</strong>
            Audio and video stream to Google Gemini for the live interview, and a few frames are used for the eye contact score, then dropped.
          </span>
        </li>
        <li>
          <Icon name="headphones" />
          <span>
            <strong>Headphones help</strong>
            Look at the screen and answer as you would in a real interview: about 10 minutes, 8 to 10 questions.
          </span>
        </li>
      </ul>
      {error && <p className="error">{error}</p>}
      <button className="btn primary big" disabled={busy} onClick={() => void allow()}>
        {busy ? "Waiting for permission…" : "Allow camera and microphone"}
      </button>
    </main>
  );
}
