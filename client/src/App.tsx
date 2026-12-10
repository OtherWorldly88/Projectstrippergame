import { useEffect, useState } from "react";
import { api, type GameInfo, type Me } from "./api";
import AgeGate from "./AgeGate";
import StartMenu, { type HostOpts } from "./StartMenu";
import Auth from "./Auth";
import Stage from "./Stage";
import Admin from "./Admin";
import Leaderboard from "./Leaderboard";
import AvatarTab, { type AvatarPart } from "./AvatarTab";
import Party from "./Party";
import GradeGame from "./Grade";
import { Watchers } from "./PhotoViewer";
import GameLobby from "./GameLobby";
import { closeSocket, getSocket } from "./socket";

type View = "play" | "game" | "leaderboard" | "avatar" | "admin";
const CODE_KEY = "gameCode";

export default function App() {
  const [ageOk, setAgeOk] = useState(() => localStorage.getItem("ageGate") === "yes");
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [view, setView] = useState<View>("play");
  const [avatarPart, setAvatarPart] = useState<AvatarPart>("character");
  const [bootErr, setBootErr] = useState("");
  // The game this tab is in (kept for reloads), like ProjectPhotoGames' seat.
  const [code, setCode] = useState<string | null>(() => sessionStorage.getItem(CODE_KEY));
  const [game, setGame] = useState<GameInfo | null>(null);
  const [showAuth, setShowAuth] = useState(false);
  const [notice, setNotice] = useState("");
  const [toast, setToast] = useState("");

  const enterGame = (c: string) => {
    sessionStorage.setItem(CODE_KEY, c);
    setNotice("");
    setView("play");
    setCode(c);
  };
  const toMenu = (msg = "") => {
    sessionStorage.removeItem(CODE_KEY);
    closeSocket();
    setGame(null);
    setCode(null);
    setNotice(msg);
  };

  const boot = async () => {
    setBootErr("");
    try {
      const h = await api<{ game?: string }>("/api/health");
      if (h.game !== "stage") throw new Error("Another program is answering on the game server's port. Close it, or change PORT.");
      const r = await api<{ user: Me | null }>("/api/me");
      setMe(r.user);
    } catch (e) {
      setBootErr((e as Error).message);
    }
  };
  useEffect(() => { boot(); }, []);
  // Moderators see how much is waiting for them, so nobody sits blocked on an approval.
  const [modCount, setModCount] = useState(0);
  const isMod = !!me?.isAdmin;
  useEffect(() => {
    if (!isMod) return;
    const load = () => api<{ count: number }>("/api/admin/count").then((r) => setModCount(r.count)).catch(() => {});
    load();
    const t = setInterval(load, 10_000);
    return () => clearInterval(t);
  }, [isMod, view]);

  // One live connection while in a game: it (re)enters the game every time it connects.
  useEffect(() => {
    if (!me || !code) return;
    const s = getSocket();
    const enter = () => s.emit("room:enter", code);
    const onRoom = (g: GameInfo) => setGame(g);
    const onGone = (msg: string | null) => toMenu(msg ?? "");
    const onErr = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 4000); };
    const onBonus = (b: { userId: number }) => {
      if (b.userId === me.id) api<{ user: Me }>("/api/me").then((r) => r.user && setMe(r.user));
    };
    s.on("connect", enter);
    s.on("room", onRoom);
    s.on("room:gone", onGone);
    s.on("err", onErr);
    s.on("partyBonus", onBonus);
    if (s.connected) enter();
    return () => {
      s.off("connect", enter);
      s.off("room", onRoom);
      s.off("room:gone", onGone);
      s.off("err", onErr);
      s.off("partyBonus", onBonus);
    };
  }, [me?.id, code]);

  if (!ageOk) return <AgeGate onEnter={() => { localStorage.setItem("ageGate", "yes"); setAgeOk(true); }} />;
  if (bootErr)
    return (
      <div className="center">
        <div className="panel narrow">
          <h2>Can't start the game</h2>
          <p className="error">{bootErr}</p>
          <button className="primary" onClick={boot}>Try again</button>
        </div>
      </div>
    );
  if (me === undefined) return <div className="center">Connecting to the game server…</div>;

  const logout = async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    toMenu();
    setMe(null);
  };

  if (!me || !code) {
    if (!me && showAuth)
      return <Auth onAuthed={(u) => { setMe(u); setShowAuth(false); }} onBack={() => setShowAuth(false)} />;
    return (
      <StartMenu
        me={me}
        notice={notice}
        onLogin={() => setShowAuth(true)}
        onSwitch={async () => { await logout(); setShowAuth(true); }}
        onHost={async (o: HostOpts) => {
          const r = await api<{ game: GameInfo }>("/api/games", { body: o });
          enterGame(r.game.code);
        }}
        onJoin={async (c: string) => {
          const r = await api<{ game: GameInfo }>(`/api/games/${encodeURIComponent(c)}`);
          enterGame(r.game.code);
        }}
      />
    );
  }

  const leave = () => {
    getSocket().emit("room:leave");
    setTimeout(() => toMenu(), 150); // let the leave reach the server before the connection closes
  };

  if (!game) return <div className="center">Joining game {code}…</div>;
  const isStage = game.type === "stage";

  return (
    <div className="app">
      <header>
        <strong className="logo">STAGE <span className="badge">18+</span></strong>
        <button className="gamecode" onClick={() => setView("game")} title="Game code: share it with friends">
          {game.typeLabel} · <b>{game.code}</b>
        </button>
        <nav>
          <button className={view === "play" ? "on" : ""} onClick={() => setView("play")}>{isStage ? "Stage" : "Table"}</button>
          <button className={view === "game" ? "on" : ""} onClick={() => setView("game")}>Players</button>
          {isStage && <button className={view === "leaderboard" ? "on" : ""} onClick={() => setView("leaderboard")}>Leaderboard</button>}
          <button className={view === "avatar" ? "on" : ""} onClick={() => setView("avatar")}>Avatar</button>
          {me.isAdmin && <button className={view === "admin" ? "on" : ""} onClick={() => setView("admin")}>Moderation{modCount > 0 && <span className="navbadge">{modCount}</span>}</button>}
        </nav>
        <span className="points">{me.points.toLocaleString()} pts</span>
        <span className="muted">{me.username}</span>
        <button className="link" onClick={leave}>Leave game</button>
      </header>
      <main>
        {view === "play" && (isStage ? <Stage me={me} setMe={setMe} /> : game.type === "grade" ? <GradeGame me={me} game={game} /> : <Party me={me} game={game} onPerform={() => { setAvatarPart("own"); setView("avatar"); }} />)}
        {view === "game" && <GameLobby me={me} game={game} onLeave={leave} />}
        {view === "leaderboard" && <Leaderboard me={me} />}
        {view === "avatar" && <AvatarTab me={me} setMe={setMe} game={game} part={avatarPart} setPart={setAvatarPart} />}
        {view === "admin" && me.isAdmin && <Admin />}
      </main>
      <Watchers />
      {toast && <div className="toast" role="alert" onClick={() => setToast("")}>{toast}</div>}
      <footer className="muted">Points have no cash value. Adults only (18+). Every image can be reported.</footer>
    </div>
  );
}
