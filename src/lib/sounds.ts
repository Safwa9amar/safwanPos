/**
 * Audio feedback for the app's operations.
 *
 * Every sound is synthesised with the Web Audio API rather than loaded from a
 * file. That is deliberate:
 *
 *  - No assets to ship, decode or 404. The previous scan beep was a hand-built
 *    data URI containing the literal string "1234567890" repeated; it could
 *    never decode, and the failure was swallowed, so the cashier's only
 *    non-visual confirmation of a scan was silently dead for the life of the
 *    project.
 *  - A few hundred bytes of code instead of base64 blobs in the bundle.
 *  - Autoplay policy is easy to satisfy: a suspended context is resumed on the
 *    first user gesture, and every sound here follows one.
 *
 * This module is deliberately free of React so that it can be called from
 * anywhere, including the toast dispatcher, which lives outside the component
 * tree.
 */

export type SoundName =
  /** A barcode registered, or an item was added to the cart. */
  | "scan"
  /** An operation succeeded: a record saved, a sale completed. */
  | "success"
  /** An operation failed. */
  | "error"
  /** Allowed but worth noticing: out of stock, low stock, nothing selected. */
  | "warning"
  /** Something was removed from the cart or deleted. */
  | "delete"
  /** Money was taken and the drawer is done: reserved for a completed sale. */
  | "cash"
  /** A new online order arrived. */
  | "order"
  /** A key of the on-screen number pad. */
  | "key";

/** One tone in a sound. Frequencies in Hz, times in seconds. */
interface Tone {
  frequency: number;
  /** Seconds after the sound starts. */
  startOffset: number;
  duration: number;
  type?: OscillatorType;
  /** Relative loudness within the sound, 0..1. */
  gain?: number;
  /** Slide to this frequency over the tone's duration. */
  slideTo?: number;
}

/*
 * The vocabulary. Pitch direction carries the meaning, so the sounds stay
 * distinguishable in a noisy shop without anyone having to learn them:
 * rising = good, falling = bad, flat = acknowledged.
 */
const SOUNDS: Record<SoundName, Tone[]> = {
  // Short, bright, over quickly — a till beep, not a doorbell.
  scan: [{ frequency: 1800, startOffset: 0, duration: 0.08, type: "square", gain: 1 }],

  // Rising two-note figure.
  success: [
    { frequency: 880, startOffset: 0, duration: 0.09, type: "sine", gain: 0.9 },
    { frequency: 1320, startOffset: 0.08, duration: 0.14, type: "sine", gain: 1 },
  ],

  // Falling minor second, low and buzzy. Unpleasant on purpose.
  error: [
    { frequency: 320, startOffset: 0, duration: 0.14, type: "sawtooth", gain: 0.8 },
    { frequency: 240, startOffset: 0.13, duration: 0.22, type: "sawtooth", gain: 0.8 },
  ],

  // Two flat repeated notes — attention without alarm.
  warning: [
    { frequency: 620, startOffset: 0, duration: 0.1, type: "triangle", gain: 0.9 },
    { frequency: 620, startOffset: 0.14, duration: 0.1, type: "triangle", gain: 0.9 },
  ],

  // A short downward blip: something left the list.
  delete: [
    { frequency: 700, startOffset: 0, duration: 0.11, type: "triangle", gain: 0.8, slideTo: 300 },
  ],

  // Three rising notes, a little longer. The sale is banked.
  cash: [
    { frequency: 784, startOffset: 0, duration: 0.1, type: "sine", gain: 0.85 },
    { frequency: 1047, startOffset: 0.09, duration: 0.1, type: "sine", gain: 0.9 },
    { frequency: 1568, startOffset: 0.18, duration: 0.22, type: "sine", gain: 1 },
  ],

  // Fallback for the recorded bell: the old "warning then success" figure.
  order: [
    { frequency: 620, startOffset: 0, duration: 0.1, type: "triangle", gain: 0.9 },
    { frequency: 620, startOffset: 0.14, duration: 0.1, type: "triangle", gain: 0.9 },
    { frequency: 880, startOffset: 0.3, duration: 0.09, type: "sine", gain: 0.9 },
    { frequency: 1320, startOffset: 0.38, duration: 0.14, type: "sine", gain: 1 },
  ],

  // Fallback for the recorded key click: a very short, quiet tap.
  key: [{ frequency: 1100, startOffset: 0, duration: 0.025, type: "sine", gain: 0.5 }],
};

/*
 * Recorded sounds (public/sounds/*.mp3, from Mixkit under the Mixkit Sound Effects Free License; the scan beep is
 * one beep cut from "Shop scanner beeps"). They are decoded once into memory and played through the same audio
 * context. The synthesised figure above stays as the fallback: it plays while a file is still loading, when it
 * could not be fetched or decoded, and for "warning", which has no recording.
 */
const SAMPLES: Partial<Record<SoundName, { url: string; gain: number }>> = {
  scan: { url: "/sounds/scan.mp3", gain: 0.55 },
  cash: { url: "/sounds/cash.mp3", gain: 0.8 },
  success: { url: "/sounds/success.mp3", gain: 0.6 },
  error: { url: "/sounds/error.mp3", gain: 0.7 },
  delete: { url: "/sounds/delete.mp3", gain: 0.6 },
  order: { url: "/sounds/order.mp3", gain: 1 },
  key: { url: "/sounds/key.mp3", gain: 0.35 },
};

const sampleBuffers = new Map<SoundName, AudioBuffer>();
let samplesRequested = false;

/** Fetches and decodes every recording once. Failures are left to the synthesised fallback. */
function loadSamples(ctx: AudioContext): void {
  if (samplesRequested || typeof fetch !== "function") return;
  samplesRequested = true;
  for (const [name, sample] of Object.entries(SAMPLES) as [SoundName, { url: string; gain: number }][]) {
    void fetch(sample.url)
      .then((res) => (res.ok ? res.arrayBuffer() : Promise.reject(new Error(String(res.status)))))
      .then((data) => ctx.decodeAudioData(data))
      .then((buffer) => {
        sampleBuffers.set(name, buffer);
      })
      .catch((error) => {
        console.warn(`[sound] Could not load "${name}" (${sample.url}); using the synthesised sound.`, error);
      });
  }
}

const STORAGE_KEY_ENABLED = "sound.enabled";
const STORAGE_KEY_VOLUME = "sound.volume";

/** Master ceiling, so `volume: 1` is audible but never piercing. */
const MASTER_GAIN = 0.18;

type AudioContextConstructor = typeof AudioContext;

let audioContext: AudioContext | null = null;
/** Set once Web Audio is known to be unavailable, so we warn only once. */
let audioUnavailable = false;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor })
      .webkitAudioContext ??
    null
  );
}

/**
 * Reads a persisted preference.
 *
 * Every access is guarded: `localStorage` throws in a private window and in
 * some embedded webviews, and audio preferences must never be the reason a
 * page fails to render.
 */
function readStorage(key: string): string | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // A preference that cannot be saved is not worth breaking anything over.
  }
}

/** Whether sound is on. Defaults to on; a POS without audible feedback is worse. */
export function isSoundEnabled(): boolean {
  return readStorage(STORAGE_KEY_ENABLED) !== "false";
}

export function setSoundEnabled(enabled: boolean): void {
  writeStorage(STORAGE_KEY_ENABLED, String(enabled));
}

/** Volume in 0..1. */
export function getVolume(): number {
  const raw = Number.parseFloat(readStorage(STORAGE_KEY_VOLUME) ?? "");
  if (!Number.isFinite(raw)) return 1;
  return Math.min(1, Math.max(0, raw));
}

export function setVolume(volume: number): void {
  writeStorage(STORAGE_KEY_VOLUME, String(Math.min(1, Math.max(0, volume))));
}

/**
 * Plays a named sound.
 *
 * Never throws and never returns a rejected promise: audio feedback is a
 * nicety, and a failure to make a noise must not interrupt a sale.
 */
export function playSound(name: SoundName, options?: { force?: boolean }): void {
  if (!options?.force && !isSoundEnabled()) return;

  const tones = SOUNDS[name];
  if (!tones) return;

  try {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) {
      if (!audioUnavailable) {
        audioUnavailable = true;
        console.warn("[sound] Web Audio is unavailable; sounds are disabled.");
      }
      return;
    }

    // Created lazily: constructing a context before any user gesture leaves it
    // suspended and logs a warning in some browsers.
    if (!audioContext || audioContext.state === "closed") {
      audioContext = new Ctor();
    }
    const ctx = audioContext;

    // Autoplay policy parks the context until a gesture. Every caller here
    // follows one (a scan, a click, a form submit), so this is what actually
    // makes the first sound audible.
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {
        /* Resumes on a later gesture; nothing useful to do here. */
      });
    }

    const volume = getVolume();
    if (volume <= 0) return;

    // Recordings load in the background on the first sound; until one is decoded its synthesised figure plays.
    loadSamples(ctx);
    const sample = SAMPLES[name];
    const buffer = sampleBuffers.get(name);
    if (sample && buffer) {
      const source = ctx.createBufferSource();
      const gainNode = ctx.createGain();
      source.buffer = buffer;
      gainNode.gain.value = sample.gain * volume;
      source.connect(gainNode);
      gainNode.connect(ctx.destination);
      source.onended = () => {
        source.disconnect();
        gainNode.disconnect();
      };
      source.start();
      return;
    }

    const startedAt = ctx.currentTime;

    for (const tone of tones) {
      const oscillator = ctx.createOscillator();
      const gainNode = ctx.createGain();

      const start = startedAt + tone.startOffset;
      const end = start + tone.duration;
      const peak = MASTER_GAIN * volume * (tone.gain ?? 1);

      oscillator.type = tone.type ?? "sine";
      oscillator.frequency.setValueAtTime(tone.frequency, start);
      if (tone.slideTo !== undefined) {
        oscillator.frequency.exponentialRampToValueAtTime(tone.slideTo, end);
      }

      // Ramped rather than switched, otherwise both ends click audibly.
      // exponentialRamp cannot reach zero, hence the small floor.
      gainNode.gain.setValueAtTime(0.0001, start);
      gainNode.gain.exponentialRampToValueAtTime(peak, start + 0.012);
      gainNode.gain.exponentialRampToValueAtTime(0.0001, end);

      oscillator.connect(gainNode);
      gainNode.connect(ctx.destination);

      oscillator.start(start);
      oscillator.stop(end);
      oscillator.onended = () => {
        oscillator.disconnect();
        gainNode.disconnect();
      };
    }
  } catch (error) {
    // Logged rather than swallowed: a silent failure here is exactly the bug
    // that left this app with no working scan beep.
    console.warn(`[sound] Failed to play "${name}":`, error);
  }
}

/**
 * Loads the recordings ahead of the first sound. Call from a user gesture (the provider does, on the first tap or
 * key press): a context created earlier would start suspended and warn.
 */
export function primeSounds(): void {
  try {
    const Ctor = getAudioContextConstructor();
    if (!Ctor) return;
    if (!audioContext || audioContext.state === "closed") audioContext = new Ctor();
    loadSamples(audioContext);
  } catch {
    // The first playSound() tries again.
  }
}

/** Releases the audio context. Called when the provider unmounts. */
export function disposeSounds(): void {
  const ctx = audioContext;
  audioContext = null;
  // Decoded buffers belong to no context, but reload them with the next one so a failed fetch gets another try.
  samplesRequested = false;
  ctx?.close().catch(() => {
    /* Already closed, or closing during teardown. */
  });
}
