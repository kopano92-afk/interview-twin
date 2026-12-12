import { useEffect, useState } from "react";
import { ApiError, api } from "../lib/api";
import { planChanged } from "../lib/plan";
import type { PlanId, Role } from "../types";

/** Admin only: give a signed-in user a plan for testing, without a payment. */
function SetPlan() {
  const [who, setWho] = useState("");
  const [plan, setPlan] = useState<PlanId>("pro");
  const [days, setDays] = useState("30");
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <section className="card">
      <h2>Set a user's plan (testing)</h2>
      <p className="hint">The person must have signed in once. The plan lasts the days you choose and doesn't renew. No payment is taken.</p>
      <div className="grid3">
        <label className="field">
          <span>Email or user id</span>
          <input value={who} maxLength={200} onChange={(e) => setWho(e.target.value)} />
        </label>
        <label className="field">
          <span>Plan</span>
          <select value={plan} onChange={(e) => setPlan(e.target.value as PlanId)}>
            <option value="free">Free</option>
            <option value="starter">Starter</option>
            <option value="pro">Pro</option>
            <option value="max">Max</option>
          </select>
        </label>
        <label className="field">
          <span>Days</span>
          <input inputMode="numeric" value={days} maxLength={3} onChange={(e) => setDays(e.target.value.replace(/\D/g, ""))} />
        </label>
      </div>
      {err && <p className="error">{err}</p>}
      {msg && <p className="ok">{msg}</p>}
      <button
        className="btn"
        disabled={busy || !who.trim()}
        onClick={async () => {
          setBusy(true);
          setErr(null);
          setMsg(null);
          try {
            const id = who.trim();
            const n = Math.max(1, Math.min(366, Number(days) || 30));
            await api("/admin/plan", { body: { ...(id.includes("@") ? { email: id } : { uid: id }), plan, days: n } });
            setMsg(plan === "free" ? `${id} is back on Free.` : `${id} is on ${plan} for ${n} days.`);
            planChanged();
          } catch (e) {
            setErr((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        Set plan
      </button>
    </section>
  );
}

const EMPTY_Q = { text: "", mustAsk: false };

export function Companies({ onBack }: { onBack: () => void }) {
  const [authed, setAuthed] = useState(false);
  const [passcode, setPasscode] = useState("");
  const [roles, setRoles] = useState<Role[]>([]);
  const [title, setTitle] = useState("");
  const [company, setCompany] = useState("");
  const [description, setDescription] = useState("");
  const [questions, setQuestions] = useState([{ ...EMPTY_Q, mustAsk: true }]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  const load = async () => {
    try {
      const r = await api<{ roles: Role[] }>("/admin/roles");
      setRoles(r.roles);
      setAuthed(true);
    } catch (err) {
      if (err instanceof ApiError && err.status === 403) setAuthed(false);
      else setError((err as Error).message);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const login = async () => {
    setBusy(true);
    setError(null);
    try {
      await api("/admin/login", { body: { passcode } });
      setPasscode("");
      await load();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const save = async () => {
    setBusy(true);
    setError(null);
    setSaved(null);
    try {
      const qs = questions.map((q) => ({ text: q.text.trim(), mustAsk: q.mustAsk })).filter((q) => q.text);
      const r = await api<{ role: Role }>("/admin/roles", {
        body: { title: title.trim(), company: company.trim(), description: description.trim(), questions: qs },
      });
      setRoles((rs) => [...rs, r.role]);
      setTitle("");
      setCompany("");
      setDescription("");
      setQuestions([{ ...EMPTY_Q, mustAsk: true }]);
      setSaved(`Saved "${r.role.title}". Candidates can now pick it.`);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string) => {
    if (!window.confirm("Delete this role? Candidates won't be able to pick it any more.")) return;
    try {
      await api(`/admin/roles/${encodeURIComponent(id)}`, { method: "DELETE" });
      setRoles((rs) => rs.filter((r) => r.id !== id));
    } catch (err) {
      setError((err as Error).message);
    }
  };

  if (!authed) {
    return (
      <main className="screen narrow">
        <p className="eyebrow">For companies</p>
        <h1 className="title">Set the questions your panel asks</h1>
        <p className="lead">Create a role with your own interview questions. Candidates pick it, and the AI panel asks your must-ask questions first, then follows up live.</p>
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void login();
          }}
        >
          <input type="password" placeholder="Organisation passcode" value={passcode} onChange={(e) => setPasscode(e.target.value)} maxLength={200} required />
          <button className="btn primary" disabled={busy}>
            Unlock
          </button>
        </form>
        {error && <p className="error">{error}</p>}
        <button className="link" onClick={onBack}>
          Back to interviews
        </button>
      </main>
    );
  }

  return (
    <main className="screen">
      <div className="row between">
        <div>
          <p className="eyebrow">For companies</p>
          <h1 className="title">Your roles</h1>
        </div>
        <button className="btn" onClick={onBack}>
          Back
        </button>
      </div>

      {roles.length === 0 ? (
        <p className="hint">No roles yet. Create the first one below.</p>
      ) : (
        <section className="stack">
          {roles.map((r) => (
            <article className="card" key={r.id}>
              <div className="row between">
                <div>
                  <strong>{r.title}</strong> <span className="muted">at {r.company}</span>
                </div>
                <button className="btn small danger" onClick={() => void remove(r.id)}>
                  Delete
                </button>
              </div>
              <ol className="qs">
                {r.questions.map((q, i) => (
                  <li key={i}>
                    {q.text} {q.mustAsk && <span className="pill">must ask</span>}
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </section>
      )}

      <section className="card">
        <h2>Create a role</h2>
        <div className="stack">
          <input placeholder="Job title, e.g. Junior Data Analyst" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} />
          <input placeholder="Organisation name" value={company} maxLength={120} onChange={(e) => setCompany(e.target.value)} />
          <textarea rows={6} placeholder="Job description" value={description} maxLength={20000} onChange={(e) => setDescription(e.target.value)} />
          <h3>Interview questions</h3>
          {questions.map((q, i) => (
            <div className="q-row" key={i}>
              <input
                placeholder={`Question ${i + 1}`}
                value={q.text}
                maxLength={500}
                onChange={(e) => setQuestions((qs) => qs.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)))}
              />
              <label className="check small">
                <input
                  type="checkbox"
                  checked={q.mustAsk}
                  onChange={(e) => setQuestions((qs) => qs.map((x, j) => (j === i ? { ...x, mustAsk: e.target.checked } : x)))}
                />
                Must ask
              </label>
              {questions.length > 1 && (
                <button className="link" onClick={() => setQuestions((qs) => qs.filter((_, j) => j !== i))} aria-label="Remove question">
                  ✕
                </button>
              )}
            </div>
          ))}
          {questions.length < 25 && (
            <button className="btn small" onClick={() => setQuestions((qs) => [...qs, { ...EMPTY_Q }])}>
              + Add question
            </button>
          )}
          {error && <p className="error">{error}</p>}
          {saved && <p className="ok">{saved}</p>}
          <button
            className="btn primary big"
            disabled={busy || !title.trim() || !company.trim() || description.trim().length < 30 || !questions.some((q) => q.text.trim())}
            onClick={() => void save()}
          >
            Save role
          </button>
        </div>
      </section>
      <SetPlan />
    </main>
  );
}
