import { useEffect, useState } from "react";
import { api, type Me } from "./api";

type ServerCard = { game: string; name: string; online: number; onStage: number; games?: number; lan?: string[] };
type Recent = { url: string; name: string };

const RECENT_KEY = "stage-servers";
const DEFAULT_PORT = "5280";

function loadRecent(): Recent[] {
  try {
    const r = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(r) ? r.filter((x) => typeof x?.url === "string" && typeof x?.name === "string").slice(0, 6) : [];
  } catch {
    return [];
  }
}
function saveRecent(list: Recent[]) {
  localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6)));
}

/** "192.168.0.12" or "192.168.0.12:5280" or "https://club.example.com" -> an origin, or null. */
export function toServerUrl(input: string): string | null {
  let s = input.trim();
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = "http://" + s;
  try {
    const u = new URL(s);
    const bareLocal = /^(\d{1,3}\.){3}\d{1,3}$/.test(u.hostname) || u.hostname === "localhost" || !u.hostname.includes(".");
    if (!u.port && u.protocol === "http:" && bareLocal) u.port = DEFAULT_PORT;
    return u.origin;
  } catch {
    return null;
  }
}

async function checkServer(origin: string): Promise<ServerCard> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch(origin + "/api/health", { signal: ctrl.signal });
    const data = (await res.json()) as ServerCard;
    if (data?.game !== "stage") throw new Error("not-stage");
    return data;
  } finally {
    clearTimeout(t);
  }
}

export type HostOpts = { type: "stage" | "strip" | "grade"; stake: number; demo: boolean };

/**
 * Start menu, shown after the 18+ gate, modelled on ProjectPhotoGames: host a game (pick its type)
 * and share the 4-letter code, or join one with a code. "Join another server" goes to a different
 * computer's copy of the game; every server keeps its own 18+ gate and accounts.
 */
export default function StartMenu({ me, notice, onLogin, onHost, onJoin, onSwitch }: {
  me: Me | null | undefined;
  notice: string;
  onLogin: () => void;
  onHost: (o: HostOpts) => Promise<void>;
  onJoin: (code: string) => Promise<void>;
  onSwitch: () => void;
}) {
  const [here, setHere] = useState<ServerCard | null>(null);
  const [hereErr, setHereErr] = useState(false);
  const [addr, setAddr] = useState(() => new URLSearchParams(location.search).get("server") ?? "");
  const [code, setCode] = useState(() => (new URLSearchParams(location.search).get("code") ?? "").toUpperCase().slice(0, 4));
  const [type, setType] = useState<"stage" | "strip" | "grade">("strip");
  const [stake, setStake] = useState(100);
  const [demo, setDemo] = useState(true);
  const [busy, setBusy] = useState(false);
  const [gameErr, setGameErr] = useState("");
  const [joinErr, setJoinErr] = useState<{ text: string; url?: string } | null>(null);
  const [recent, setRecent] = useState<Recent[]>(loadRecent);
  const [copied, setCopied] = useState("");
  const [showServers, setShowServers] = useState(false);

  useEffect(() => {
    const load = () =>
      api<ServerCard>("/api/server-info")
        .then((c) => { setHere(c); setHereErr(false); })
        .catch(() => setHereErr(true));
    load();
    const t = setInterval(load, 10000);
    return () => clearInterval(t);
  }, []);

  const run = async (fn: () => Promise<void>) => {
    setGameErr("");
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      setGameErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const joinServer = async (input: string) => {
    setJoinErr(null);
    const origin = toServerUrl(input);
    if (!origin) return setJoinErr({ text: "That doesn't look like a server address. Try something like 192.168.0.12:5280." });
    if (origin === location.origin) return setJoinErr({ text: "That's this server. Host or join a game above." });
    if (location.protocol === "https:" && origin.startsWith("http:"))
      return setJoinErr({ text: "This page is on a secure (https) address, so the browser won't talk to a plain http server from here. Open it directly instead:", url: origin });
    setBusy(true);
    try {
      const card = await checkServer(origin);
      const list = [{ url: origin, name: card.name }, ...recent.filter((r) => r.url !== origin)];
      saveRecent(list);
      setRecent(list);
      location.href = origin + "/";
    } catch (e) {
      setBusy(false);
      setJoinErr(
        (e as Error).message === "not-stage"
          ? { text: `Something answered at ${origin}, but it isn't this game.` }
          : {
              text: `Couldn't reach a server at ${origin}. Check the address, that the game is running there and that you're on the same Wi-Fi. The host may need to allow Node.js through Windows Firewall. You can also try opening it directly:`,
              url: origin,
            },
      );
    }
  };

  const forget = (url: string) => {
    const list = recent.filter((r) => r.url !== url);
    saveRecent(list);
    setRecent(list);
  };

  const port = location.port || (location.protocol === "https:" ? "443" : "80");
  const invites = (here?.lan ?? []).map((ip) => `http://${ip}${port === "80" ? "" : ":" + port}`);
  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => {
      setCopied(text);
      setTimeout(() => setCopied(""), 1500);
    });
  };

  return (
    <div className="startmenu" style={{ backgroundImage: "url(/art/bg_entrance.webp)" }}>
      <div className="startmenu-card">
        <h1 className="startmenu-title">STAGE <span className="badge">18+</span></h1>
        <p className="startmenu-sub">
          {hereErr ? <span className="error">This server isn't answering. Check the Start Game window.</span> : here ? (
            <>
              <b className="startmenu-name">{here.name}</b> · {here.online} online · {here.games ?? 0} {here.games === 1 ? "game" : "games"} running
            </>
          ) : "Knocking on the door…"}
        </p>
        {notice && <p className="notice center-text">{notice}</p>}

        {!me ? (
          <section className="panel startmenu-login">
            <h2>Host or join a game</h2>
            <p className="muted">Log in or create an account on this server first. Accounts are 18+ only.</p>
            <button className="primary big" onClick={onLogin} disabled={hereErr}>Log in or sign up</button>
          </section>
        ) : (
          <div className="startmenu-split">
            <section className="panel">
              <h2>Host a game</h2>
              <p className="muted small">You get a 4-letter code to share. Friends join with it.</p>
              <div className="gametypes">
                <button className={`gametype ${type === "strip" ? "on" : ""}`} onClick={() => setType("strip")}>
                  <b>🃏 Cards Against Modesty</b>
                  <span>The fill-the-blank card game. Everyone plays an answer and the table votes for the funniest. Fewest votes chooses: strip a tier, tease at the same tier for half price, or pay points to the winner.</span>
                </button>
                <button className={`gametype ${type === "grade" ? "on" : ""}`} onClick={() => setType("grade")}>
                  <b>📝 Report Card</b>
                  <span>Put up a photo of yourself. Everyone else grades it A to F in each category, and the game stamps the averages and an Overall grade on it.</span>
                </button>
                <button className={`gametype ${type === "stage" ? "on" : ""}`} onClick={() => setType("stage")}>
                  <b>💃 Stage show</b>
                  <span>Performers go on stage. The room tips points, and each performer's photos move up a tier as the tips come in.</span>
                </button>
              </div>
              {type === "strip" && (
                <label>
                  Price to stay dressed
                  <select value={stake} onChange={(e) => setStake(Number(e.target.value))}>
                    {[50, 100, 250, 500].map((n) => <option key={n} value={n}>{n} points</option>)}
                  </select>
                </label>
              )}
              {type === "stage" && me.isAdmin && (
                <label className="check small">
                  <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} />
                  Put the demo performers on stage (placeholder pictures, for testing)
                </label>
              )}
              <button className="primary big" disabled={busy} onClick={() => run(() => onHost({ type, stake, demo }))}>Host game</button>
            </section>

            <section className="panel">
              <h2>Join a game</h2>
              <form onSubmit={(e) => { e.preventDefault(); run(() => onJoin(code)); }}>
                <label>
                  Game code
                  <input className="codeinput" value={code} maxLength={4} placeholder="ABCD" autoComplete="off" spellCheck={false}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, ""))} />
                </label>
                <button className="primary" type="submit" disabled={busy || code.length !== 4}>Join game</button>
              </form>
              {gameErr && <p className="error small">{gameErr}</p>}
              <p className="muted small">
                Playing as <b>{me.username}</b>. <button className="link small" onClick={onSwitch}>Log out and switch account</button>
              </p>
            </section>
          </div>
        )}

        <section className="panel startmenu-servers">
          <button className="link" onClick={() => setShowServers(!showServers)}>
            {showServers ? "▾" : "▸"} Friends on other Wi-Fi or another server
          </button>
          {showServers && (
            <div className="startmenu-split">
              <div className="startmenu-host">
                <h3>Let friends reach this server</h3>
                {invites.length > 0 ? (
                  <>
                    <p className="muted small">Keep the Start Game window open. Friends on the same Wi-Fi open one of these in their browser, then join your game with its code:</p>
                    {invites.map((u) => (
                      <div className="row" key={u}>
                        <code className="startmenu-addr">{u.replace(/^http:\/\//, "")}</code>
                        <button className="small-btn" onClick={() => copy(u)}>{copied === u ? "Copied" : "Copy"}</button>
                      </div>
                    ))}
                    <p className="muted small">The first time, Windows may ask whether Node.js can use the network. Allow it on private networks.</p>
                  </>
                ) : <p className="muted small">No network address found.</p>}
              </div>
              <div className="startmenu-recent">
                <h3>Join another server</h3>
                <form onSubmit={(e) => { e.preventDefault(); joinServer(addr); }}>
                  <label>
                    Server address
                    <input value={addr} onChange={(e) => setAddr(e.target.value)} placeholder="192.168.0.12:5280" autoComplete="off" spellCheck={false} />
                  </label>
                  <button type="submit" disabled={busy || !addr.trim()}>{busy ? "Checking…" : "Go to server"}</button>
                </form>
                {joinErr && (
                  <p className="error small">
                    {joinErr.text}
                    {joinErr.url && <>{" "}<a href={joinErr.url + "/"}>{joinErr.url}</a></>}
                  </p>
                )}
                {recent.map((r) => (
                  <div className="row spread" key={r.url}>
                    <span><strong>{r.name}</strong> <span className="muted small">{r.url.replace(/^https?:\/\//, "")}</span></span>
                    <span className="row">
                      <button className="small-btn" disabled={busy} onClick={() => joinServer(r.url)}>Go</button>
                      <button className="link small" onClick={() => forget(r.url)} aria-label={`Forget ${r.name}`}>Forget</button>
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
