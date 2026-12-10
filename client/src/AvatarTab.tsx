import type { GameInfo, Me } from "./api";
import AvatarEditor from "./AvatarEditor";
import Perform from "./Perform";

export type AvatarPart = "character" | "demo" | "own";

/** Everything about how you look in one place: your character, a demo photo set, or your own photos. */
export default function AvatarTab({ me, setMe, game, part, setPart }: { me: Me; setMe: (u: Me) => void; game: GameInfo; part: AvatarPart; setPart: (p: AvatarPart) => void }) {
  const tabs: [AvatarPart, string, string][] = [
    ["character", "Character", "The avatar everyone sees by default"],
    ["demo", "Demo photo set", "Play with a ready-made AI-generated set"],
    ["own", "My own photos", "Upload and arrange your own"],
  ];
  return (
    <div className="avatartab">
      <div className="lookpick" role="tablist">
        {tabs.map(([k, label, hint]) => (
          <button key={k} role="tab" aria-selected={part === k} className={part === k ? "on" : ""} onClick={() => setPart(k)}>
            <b>{label}</b>
            <span>{hint}</span>
          </button>
        ))}
      </div>
      {part !== "character" && (
        <p className="muted small lookhint">
          At a card table, "Show me as" switches between your character and your photos.
          {me.demoSet ? " You have a demo set picked, so \"My photos\" shows that set." : " \"My photos\" shows your own uploads unless you pick a demo set."}
        </p>
      )}
      {part === "character" ? <AvatarEditor me={me} setMe={setMe} /> : <Perform me={me} setMe={setMe} game={game} part={part} />}
    </div>
  );
}
