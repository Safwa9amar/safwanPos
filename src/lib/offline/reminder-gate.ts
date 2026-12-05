/**
 * Sending a WhatsApp / SMS reminder opens an external link, so it needs Blink to be reachable. "unknown"
 * (nothing heard from Blink yet since the app opened) is not enough: only a confirmed "online" sends, and a
 * customer is marked reminded only when a send was actually triggered.
 */
export const canSendReminder = (connectivity: "unknown" | "online" | "offline"): boolean => connectivity === "online";
