import { useEffect, useState } from "react";
import type { User } from "firebase/auth";
import { UPGRADE_EVENT, api } from "./lib/api";
import { logOut, watchUser } from "./lib/firebase";
import { planChanged, useMe, usePaymentsOn } from "./lib/plan";
import { SignIn } from "./screens/SignIn";
import { Setup } from "./screens/Setup";
import { Brief } from "./screens/Brief";
import { Permissions } from "./screens/Permissions";
import { InterviewRoom } from "./screens/InterviewRoom";
import { ReportView, type ReportTool } from "./screens/ReportView";
import { CvFixer } from "./screens/CvFixer";
import { Companies } from "./screens/Companies";
import { BillingReturn, Pricing } from "./screens/Pricing";
import { Account } from "./screens/Account";
import { CoverLetter, DayPack, SalaryCoach, type NegotiationScore, type SalaryResult } from "./screens/Tools";
import { Steps } from "./components/Steps";
import { Wordmark } from "./components/Logo";
import { Loader } from "./components/Loader";
import type { ReportResponse, RetakeScore, SessionInfo } from "./types";

/** Everything that exists once an interview has a report. */
interface Done {
  info: SessionInfo;
  stream: MediaStream;
  data: ReportResponse;
  retake: RetakeScore | null;
  salary: SalaryResult | null;
  negotiation: NegotiationScore | null;
}

type Stage =
  | { name: "setup" }
  | { name: "brief"; info: SessionInfo }
  | { name: "permissions"; info: SessionInfo }
  | { name: "interview"; info: SessionInfo; stream: MediaStream }
  | { name: "scoring"; info: SessionInfo; stream: MediaStream; label: string }
  | { name: "report"; done: Done }
  | { name: "retake"; done: Done; answerIndex?: number }
  | { name: "negotiation"; done: Done }
  | { name: "cv"; done: Done }
  | { name: "tool"; done: Done; tool: ReportTool };

const useHashRoute = () => {
  const [hash, setHash] = useState(location.hash);
  useEffect(() => {
    const on = () => setHash(location.hash);
    window.addEventListener("hashchange", on);
    return () => window.removeEventListener("hashchange", on);
  }, []);
  return hash;
};

function TopBar({ hash }: { hash: string }) {
  const { me } = useMe();
  const paymentsOn = usePaymentsOn();
  const route = hash.split("?")[0];
  return (
    <header className="topbar">
      <a href="#" className="logo" aria-label="Interview Twin, start a new interview" onClick={(e) => { e.preventDefault(); location.hash = ""; }}>
        <Wordmark />
      </a>
      <nav>
        {paymentsOn && (
          <a href="#/pricing" className={route === "#/pricing" ? "on" : ""}>
            Plans
          </a>
        )}
        <a href="#/companies" className={`hide-sm ${route === "#/companies" ? "on" : ""}`}>
          For companies
        </a>
        <a href="#/account" className={`plan-link ${route === "#/account" ? "on" : ""}`} title="My plan and progress">
          {me ? <span className={`plan-badge ${me.plan}`}>{me.planName}</span> : "My plan"}
        </a>
        <button className="link" onClick={() => void logOut()}>
          Sign out
        </button>
      </nav>
    </header>
  );
}

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [stage, setStage] = useState<Stage>({ name: "setup" });
  const [error, setError] = useState<string | null>(null);
  const [upgrade, setUpgrade] = useState<string | null>(null);
  const paymentsOn = usePaymentsOn();
  const hash = useHashRoute();
  const route = hash.split("?")[0];

  useEffect(() => watchUser(setUser), []);
  useEffect(() => {
    const on = (e: Event) => setUpgrade((e as CustomEvent<string>).detail || "That's not part of your plan.");
    window.addEventListener(UPGRADE_EVENT, on);
    return () => window.removeEventListener(UPGRADE_EVENT, on);
  }, []);
  useEffect(() => {
    if (route === "#/pricing") setUpgrade(null);
  }, [route]);

  const streamOf = (s: Stage) => ("done" in s ? s.done.stream : "stream" in s ? s.stream : undefined);
  const infoOf = (s: Stage) => ("done" in s ? s.done.info : "info" in s ? s.info : undefined);
  const restart = () => {
    streamOf(stage)?.getTracks().forEach((t) => t.stop());
    const info = infoOf(stage);
    if (info) void api(`/sessions/${encodeURIComponent(info.sessionId)}`, { method: "DELETE" }).catch(() => {});
    setError(null);
    setStage({ name: "setup" });
    planChanged();
  };

  if (user === undefined) return <Loader label="Opening your file" />;
  if (!user) return <SignIn />;

  const upgradeBanner = upgrade && (
    <div className="banner upgrade" role="status">
      <span>{upgrade}</span>
      <span className="row">
        {paymentsOn && (
          <a className="btn primary small" href="#/pricing">
            See plans
          </a>
        )}
        <button className="link" onClick={() => setUpgrade(null)}>
          Dismiss
        </button>
      </span>
    </div>
  );

  // Pages reached from the top bar sit on top of the interview flow, which carries on when you come back.
  const page =
    route === "#/companies" ? (
      <Companies onBack={() => (location.hash = "")} />
    ) : paymentsOn && route === "#/pricing" ? (
      <Pricing cancelled={/[?&]cancelled=1/.test(hash)} />
    ) : paymentsOn && route === "#/billing/return" ? (
      <BillingReturn />
    ) : route === "#/account" ? (
      <Account />
    ) : null;
  if (page) {
    return (
      <>
        <TopBar hash={hash} />
        {upgradeBanner}
        {page}
      </>
    );
  }

  const toReport = (done: Done) => setStage({ name: "report", done });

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
          transport={stage.info.transport}
          onCancel={restart}
          onFinished={async ({ transcript, frames, frameTimes }) => {
            const { info, stream } = stage;
            setStage({ name: "scoring", info, stream, label: "Scoring your interview…" });
            try {
              const data = await api<ReportResponse>("/report", {
                body: { sessionId: info.sessionId, transcript, frames, frameTimes },
              });
              planChanged();
              toReport({ info, stream, data, retake: null, salary: null, negotiation: null });
            } catch (err) {
              setError((err as Error).message);
              setStage({ name: "setup" });
              stream.getTracks().forEach((t) => t.stop());
            }
          }}
        />
      );
      break;
    case "scoring":
      body = (
        <Loader label={stage.label} hint="Each panelist scores your answers against this job, then they compare notes." />
      );
      break;
    case "report": {
      const { done } = stage;
      body = (
        <ReportView
          data={done.data}
          sessionId={done.info.sessionId}
          retake={done.retake}
          onRetake={(answerIndex) => setStage({ name: "retake", done, answerIndex })}
          onCv={() => setStage({ name: "cv", done })}
          onTool={(tool) => setStage({ name: "tool", done, tool })}
          onNew={restart}
        />
      );
      break;
    }
    case "retake": {
      const { done, answerIndex } = stage;
      const target = answerIndex !== undefined ? done.data.report.answers[answerIndex] : done.data.report.weakest;
      body = (
        <InterviewRoom
          sessionId={done.info.sessionId}
          mode="retake"
          stream={done.stream}
          maxMinutes={2}
          transport={done.info.transport}
          focus={target?.panelist}
          answerIndex={answerIndex}
          onCancel={() => toReport(done)}
          onFinished={async ({ transcript }) => {
            setStage({ name: "scoring", info: done.info, stream: done.stream, label: "Comparing your retake…" });
            try {
              const r = await api<RetakeScore>("/retake/score", { body: { sessionId: done.info.sessionId, transcript } });
              toReport({ ...done, retake: r });
            } catch (err) {
              setError((err as Error).message);
              toReport(done);
            } finally {
              planChanged();
            }
          }}
        />
      );
      break;
    }
    case "negotiation": {
      const { done } = stage;
      const back = (next: Done) => setStage({ name: "tool", done: next, tool: "salary" });
      body = (
        <InterviewRoom
          sessionId={done.info.sessionId}
          mode="negotiation"
          stream={done.stream}
          maxMinutes={5}
          transport={done.info.transport}
          onCancel={() => back(done)}
          onFinished={async ({ transcript }) => {
            setStage({ name: "scoring", info: done.info, stream: done.stream, label: "Scoring your negotiation…" });
            try {
              const r = await api<NegotiationScore>("/negotiation/score", { body: { sessionId: done.info.sessionId, transcript } });
              back({ ...done, negotiation: r });
            } catch (err) {
              setError((err as Error).message);
              back(done);
            } finally {
              planChanged();
            }
          }}
        />
      );
      break;
    }
    case "cv":
      body = <CvFixer sessionId={stage.done.info.sessionId} onBack={() => toReport(stage.done)} />;
      break;
    case "tool": {
      const { done, tool } = stage;
      const back = () => {
        planChanged();
        toReport(done);
      };
      body =
        tool === "cover" ? (
          <CoverLetter sessionId={done.info.sessionId} onBack={back} />
        ) : tool === "daypack" ? (
          <DayPack sessionId={done.info.sessionId} onBack={back} />
        ) : (
          <SalaryCoach
            sessionId={done.info.sessionId}
            salary={done.salary}
            onSalary={(salary) => {
              planChanged();
              setStage({ name: "tool", tool, done: { ...done, salary } });
            }}
            negotiation={done.negotiation}
            onNegotiate={() => setStage({ name: "negotiation", done })}
            onBack={back}
          />
        );
      break;
    }
  }

  const inRoom = stage.name === "interview" || stage.name === "retake" || stage.name === "negotiation";
  return (
    <>
      {!inRoom && (
        <>
          <TopBar hash={hash} />
          <Steps stage={stage.name} />
        </>
      )}
      {upgradeBanner}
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
