import { displayChannelName, parseDisplayMessage, type DisplayMessage } from "@/lib/customer-display";

/**
 * The wire between the till window and the display window: a BroadcastChannel, or, where it does not exist, a
 * `localStorage` write that the other window sees as a "storage" event. Same origin, same PC, no server.
 * Messages are parsed on receipt; anything that is not ours is dropped.
 */
export interface DisplayTransport {
  post(msg: DisplayMessage): void;
  /** Returns the unsubscribe function. */
  listen(handler: (msg: DisplayMessage) => void): () => void;
  close(): void;
}

export function openDisplayTransport(storeId: string): DisplayTransport | null {
  if (typeof window === "undefined") return null;
  const name = displayChannelName(storeId);

  if (typeof BroadcastChannel !== "undefined") {
    const ch = new BroadcastChannel(name);
    return {
      post: (msg) => ch.postMessage(msg),
      listen: (handler) => {
        const on = (e: MessageEvent) => {
          const m = parseDisplayMessage(e.data);
          if (m) handler(m);
        };
        ch.addEventListener("message", on);
        return () => ch.removeEventListener("message", on);
      },
      close: () => ch.close(),
    };
  }

  // Fallback: a "storage" event only fires in OTHER windows, which is exactly what we want. A nonce makes
  // two identical messages in a row still count as a change.
  let counter = 0;
  return {
    post: (msg) => {
      try {
        window.localStorage.setItem(name, JSON.stringify({ n: `${Date.now()}-${counter++}`, msg }));
      } catch {
        // Storage blocked: the display just does not update.
      }
    },
    listen: (handler) => {
      const on = (e: StorageEvent) => {
        if (e.key !== name || !e.newValue) return;
        try {
          const m = parseDisplayMessage((JSON.parse(e.newValue) as { msg?: unknown }).msg);
          if (m) handler(m);
        } catch {
          // Not ours.
        }
      };
      window.addEventListener("storage", on);
      return () => window.removeEventListener("storage", on);
    },
    close: () => {
      try {
        window.localStorage.removeItem(name);
      } catch {
        // ignore
      }
    },
  };
}
