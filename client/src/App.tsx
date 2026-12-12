import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { api } from "./lib/api";
import { logOut, watchUser } from "./lib/firebase";
import { SignIn } from "./screens/SignIn";
import { Setup } from "./screens/Setup";
import { Brief } from "./screens/Brief";
import { Permissions } from "./screens/Permissions";
import { InterviewRoom } from "./screens/InterviewRoom";
import { ReportView } from "./screens/ReportView";
import { CvFixer } from "./screens/CvFixer";
import { Companies } from "./screens/Companies";
import { Steps } from "./components/Steps";
import type { Report, RetakeScore, SessionInfo, TranscriptTurn } from "./types";

type Stage =
  | { name: "setup" }
  | { name: "brief"; info: SessionInfo }
  | { name: "permissions"; info: SessionInfo }
  | { name: "interview"; info: SessionInfo; stream: MediaStream }
  | { name: "scoring"; info: SessionInfo; stream: MediaStream; label: string }
  | { name: "report"; info: SessionInfo; stream: MediaStream; report: Report; retake: RetakeScore | null }
  | { name: "retake"; info: SessionInfo; stream: MediaStream; report: Report }
  | { name: "cv"; info: SessionInfo; stream: MediaStream; report: Report; retake: RetakeScore | null };

const useHashRoute = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
};

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [stage, setStage] = useState<Stage>({ name: "setup" });
  const [error, setError] = useState<string | null>(null);
  const hash = useHashRoute();

  useEffect(() => watchUser(setUser), []);

  const stopStream = (s?: MediaStream) => s?.getTracks().forEach((t) => t.stop());
  const restart = () => {
    if ("stream" in stage) stopStream(stage.stream);
    if ("info" in stage) void api(`/sessions/${encodeURIComponent(stage.info.sessionId)}`, { method: "DELETE" }).catch(() => {});
    setError(null);
    setStage({ name: "setup" });
  };

  if (user === undefined) return <main className="screen narrow center"><div className="spinner" /></main>;
  if (!user) return <SignIn />;

  const header = (
    <header className="topbar">
      <a href="#" className="logo" onClick={(e) => { e.preventDefault(); location.hash = ""; }}>
        Interview<span>Twin</span>
      </a>
      <nav>
        <a href="#/companies" className={hash === "#/companies" ? "on" : ""}>
          For companies
        </a>
        <button className="link" onClick={() => void logOut()}>
          Sign out
        </button>
      </nav>
    </header>
  );

  if (hash === "#/companies") {
    return (
      <>
        {header}
        <Companies onBack={() => (location.hash = "")} />
      </>
    );
  }

  let body: React.ReactNode;
  switch (stage.name) {
    case "setup":
      body = <Setup onReady={(info) => setStage({ name: "brief", info })} />;
      break;
    case "brief":
      body = <Brief info={stage.info} onContinue={() => setStage({ name: "permissions", info: stage.info })} onBack={restart} />;
      break;
    case "permissions":
      body = <Permissions onGranted={(stream) => setStage({ name: "interview", info: stage.info, stream })} />;
      break;
    case "interview":
      body = (
        <InterviewRoom
          sessionId={stage.info.sessionId}
          mode="interview"
          stream={stage.stream}
          maxMinutes={stage.info.maxSessionMinutes}
          onCancel={restart}
          onFinished={async ({ transcript, frames }) => {
            const { info, stream } = stage;
            setStage({ name: "scoring", info, stream, label: "Scoring your interview…" });
            try {
              const r = await api<{ report: Report; transcript: TranscriptTurn[] }>("/report", {
                body: { sessionId: info.sessionId, transcript, frames },
              });
              setStage({ name: "report", info, stream, report: r.report, retake: null });
            } catch (err) {
              setError((err as Error).message);
              setStage({ name: "setup" });
              stopStream(stream);
            }
          }}
        />
      );
      break;
    case "scoring":
      body = (
        <main className="screen narrow center">
          <div className="spinner" />
          <p className="lead">{stage.label}</p>
        </main>
      );
      break;
    case "report":
      body = (
        <ReportView
          report={stage.report}
          retake={stage.retake}
          onRetake={() => setStage({ name: "retake", info: stage.info, stream: stage.stream, report: stage.report })}
          onCv={() => setStage({ name: "cv", info: stage.info, stream: stage.stream, report: stage.report, retake: stage.retake })}
          onNew={restart}
        />
      );
      break;
    case "retake":
      body = (
        <InterviewRoom
          sessionId={stage.info.sessionId}
          mode="retake"
          stream={stage.stream}
          maxMinutes={2}
          focus={stage.report.weakest.panelist}
          onCancel={() => setStage({ name: "report", info: stage.info, stream: stage.stream, report: stage.report, retake: null })}
          onFinished={async ({ transcript }) => {
            const { info, stream, report } = stage;
            setStage({ name: "scoring", info, stream, label: "Comparing your retake…" });
            try {
              const r = await api<RetakeScore>("/retake/score", { body: { sessionId: info.sessionId, transcript } });
              setStage({ name: "report", info, stream, report, retake: r });
            } catch (err) {
              setError((err as Error).message);
              setStage({ name: "report", info, stream, report, retake: null });
            }
          }}
        />
      );
      break;
    case "cv":
      body = (
        <CvFixer
          sessionId={stage.info.sessionId}
          onBack={() => setStage({ name: "report", info: stage.info, stream: stage.stream, report: stage.report, retake: stage.retake })}
        />
      );
      break;
  }

  return (
    <>
      {stage.name !== "interview" && stage.name !== "retake" && (
        <>
          {header}
          <Steps stage={stage.name} />
        </>
      )}
      {error && (
        <div className="banner" role="alert">
          {error}
          <button className="link" onClick={() => setError(null)}>
            Dismiss
          </button>
        </div>
      )}
      {body}
    </>
  );
}
