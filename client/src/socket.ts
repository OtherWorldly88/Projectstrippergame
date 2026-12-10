import { io, type Socket } from "socket.io-client";

/** One live connection per logged-in browser tab, shared by every screen. */
let sock: Socket | null = null;

export function getSocket(): Socket {
  if (!sock) sock = io({ withCredentials: true });
  return sock;
}

export function closeSocket() {
  sock?.disconnect();
  sock = null;
}

/** Subscribe to events for the lifetime of a component; returns the cleanup. */
export function listen(handlers: Record<string, (...args: any[]) => void>) {
  const s = getSocket();
  for (const [ev, fn] of Object.entries(handlers)) s.on(ev, fn);
  return () => {
    for (const [ev, fn] of Object.entries(handlers)) s.off(ev, fn);
  };
}
