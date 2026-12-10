import { useState } from "react";
import { api, type Me } from "./api";

export default function Auth({ onAuthed, onBack }: { onAuthed: (u: Me) => void; onBack?: () => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [f, setF] = useState({ username: "", password: "", dob: "", ageConfirm: false, termsConfirm: false });
  const [err, setErr] = useState("");

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr("");
    try {
      const r = await api<{ user: Me }>(mode === "login" ? "/api/login" : "/api/register", { body: f });
      onAuthed(r.user);
    } catch (e) {
      setErr((e as Error).message);
    }
  };

  return (
    <div className="center">
      <form className="panel narrow" onSubmit={submit}>
        <h1>{mode === "login" ? "Log in" : "Create account"}</h1>
        <label>Username<input value={f.username} onChange={(e) => setF({ ...f, username: e.target.value })} /></label>
        <label>Password<input type="password" value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></label>
        {mode === "register" && (
          <>
            <label>Date of birth<input type="date" value={f.dob} onChange={(e) => setF({ ...f, dob: e.target.value })} /></label>
            <label className="check">
              <input type="checkbox" checked={f.ageConfirm} onChange={(e) => setF({ ...f, ageConfirm: e.target.checked })} />
              I confirm I am at least 18 years old.
            </label>
            <label className="check">
              <input type="checkbox" checked={f.termsConfirm} onChange={(e) => setF({ ...f, termsConfirm: e.target.checked })} />
              I agree not to save, share or upload anyone's images without their consent, and to report anything that looks wrong.
            </label>
          </>
        )}
        {err && <p className="error">{err}</p>}
        <button className="primary" type="submit">{mode === "login" ? "Log in" : "Sign up"}</button>
        <button type="button" className="link" onClick={() => setMode(mode === "login" ? "register" : "login")}>
          {mode === "login" ? "New here? Create an account" : "Have an account? Log in"}
        </button>
        {onBack && <button type="button" className="link" onClick={onBack}>Back to the main menu</button>}
      </form>
    </div>
  );
}
