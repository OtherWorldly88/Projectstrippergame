export type Me = { id: number; username: string; isAdmin: boolean; points: number; verifyStatus: string; verifyRequired: boolean; onStage: boolean; division: string | null; voteOptOut: string[]; avatar: string | null; demoSet: number | null };
export type Card = {
  performerId: number;
  username: string;
  tips: number;
  tierIndex: number;
  tierCount: number;
  photoId: number | null;
  nextThreshold: number | null;
  prevThreshold: number;
  maxed: boolean;
  division: string | null;
  categories: string[];
  avatar: string | null;
};
export type Presence = { id: number; username: string; avatar: string | null; onStage: boolean };
export type Divisions = Record<string, { label: string; categories: Record<string, string> }>;
export type MyVote = { division: string; category: string; performerId: number };
export type ChatMsg = { id: string; user: string; userId?: number; text: string; kind: "chat" | "tip" | "system"; at: number };

export async function api<T = any>(url: string, opts: { method?: string; body?: unknown; form?: FormData } = {}): Promise<T> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 15000);
  const res = await fetch(url, {
    signal: ctrl.signal,
    method: opts.method ?? (opts.body || opts.form ? "POST" : "GET"),
    headers: opts.body ? { "Content-Type": "application/json" } : undefined,
    body: opts.form ?? (opts.body ? JSON.stringify(opts.body) : undefined),
    credentials: "same-origin",
  })
    .catch(() => {
      throw new Error("Can't reach the game server. Check the Start Game window for errors.");
    })
    .finally(() => clearTimeout(timer));
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error ?? `Request failed (${res.status})`);
  return data as T;
}
export type GameInfo = { code: string; type: "stage" | "strip" | "grade"; typeLabel: string; hostId: number; hostName: string; stake: number | null };
