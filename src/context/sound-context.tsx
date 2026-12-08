"use client";

import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  ReactNode,
} from "react";

import {
  disposeSounds,
  getVolume,
  isSoundEnabled,
  playSound,
  primeSounds,
  setSoundEnabled as persistSoundEnabled,
  setVolume as persistVolume,
  type SoundName,
} from "@/lib/sounds";

/**
 * React access to the sound engine in `@/lib/sounds`.
 *
 * The engine itself is framework-free so that the toast dispatcher — which
 * lives outside the component tree — can play sounds too. This provider only
 * adds the preference state the UI needs to render a toggle.
 */
interface SoundContextType {
  /** Plays one of the named sounds. Never throws. */
  play: (name: SoundName) => void;
  /** The scan confirmation beep. Kept as its own method: it is the hot path. */
  playScanBeep: () => void;
  soundEnabled: boolean;
  setSoundEnabled: (enabled: boolean) => void;
  /** 0..1 */
  volume: number;
  setVolume: (volume: number) => void;
}

const SoundContext = createContext<SoundContextType | undefined>(undefined);

export const useSound = () => {
  const context = useContext(SoundContext);
  if (context === undefined) {
    throw new Error("useSound must be used within a SoundProvider");
  }
  return context;
};

export const SoundProvider = ({ children }: { children: ReactNode }) => {
  /*
   * Both start at the server-rendered default and are corrected on mount.
   * Reading `localStorage` during render would not match the HTML the server
   * produced, so the toggle briefly shows the default before settling.
   */
  const [soundEnabled, setSoundEnabledState] = useState(true);
  const [volume, setVolumeState] = useState(1);

  useEffect(() => {
    setSoundEnabledState(isSoundEnabled());
    setVolumeState(getVolume());
  }, []);

  // The recorded sounds are fetched on the first tap or key press, so the first scan already plays the recording.
  useEffect(() => {
    const prime = () => {
      primeSounds();
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
    window.addEventListener("pointerdown", prime);
    window.addEventListener("keydown", prime);
    return () => {
      window.removeEventListener("pointerdown", prime);
      window.removeEventListener("keydown", prime);
    };
  }, []);

  useEffect(() => () => disposeSounds(), []);

  const play = useCallback((name: SoundName) => playSound(name), []);
  const playScanBeep = useCallback(() => playSound("scan"), []);

  const setSoundEnabled = useCallback((enabled: boolean) => {
    persistSoundEnabled(enabled);
    setSoundEnabledState(enabled);
    // Play straight away on enable so the change is audible, bypassing the
    // preference that has only just been written.
    if (enabled) playSound("success", { force: true });
  }, []);

  const setVolume = useCallback((next: number) => {
    persistVolume(next);
    setVolumeState(next);
    // A preview, so dragging the slider tells you what you are choosing.
    if (next > 0) playSound("scan", { force: true });
  }, []);

  return (
    <SoundContext.Provider
      value={{ play, playScanBeep, soundEnabled, setSoundEnabled, volume, setVolume }}
    >
      {children}
    </SoundContext.Provider>
  );
};
