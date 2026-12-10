import Chibi from "./Chibi";
import { parseAvatar } from "./avatar";
import { characterLabel } from "./characters";
import PaintedAvatar from "./PaintedAvatar";
import type { Painted } from "./painted";

/** Draws a user's avatar: a painted character if they picked one, otherwise their custom chibi. */
export default function AvatarView({ json, seed, dance = false, wave = false }: { json: string | null; seed: number; dance?: boolean; wave?: boolean }) {
  const a = parseAvatar(json, seed);
  if (a.char)
    return <img className={`painted ${dance ? "dance" : ""} ${wave ? "hop" : ""}`} src={`/art/char_${a.char}.webp`} alt={characterLabel(a.char)} draggable={false} />;
  if (a.pHead && a.pOutfit) return <PaintedAvatar p={a as Painted} className={`${dance ? "dance" : ""} ${wave ? "hop" : ""}`} />;
  return <Chibi a={a} dance={dance} wave={wave} />;
}
