"use client";

import React, {
  createContext,
  useContext,
  useCallback,
  useEffect,
  useRef,
  ReactNode,
} from 'react';

/**
 * The scan confirmation beep.
 *
 * Previously this played an `Audio` element built from a hand-written data URI
 * whose payload was the literal string "1234567890" repeated 300 times. That is
 * not decodable audio, so `play()` rejected on every single scan — and the
 * rejection was swallowed by an empty `catch`. The cashier's only non-visual
 * confirmation that a barcode registered has therefore never worked.
 *
 * It is now synthesised with an `OscillatorNode`, which:
 *  - needs no asset and cannot fail to decode;
 *  - is a few lines instead of a base64 blob in the bundle;
 *  - handles browser autoplay policy more predictably — a suspended
 *    `AudioContext` can simply be resumed on the first user gesture, which a
 *    barcode scan (a keyboard event) always is.
 */

interface SoundContextType {
  playScanBeep: () => void;
}

const SoundContext = createContext<SoundContextType | undefined>(undefined);

export const useSound = () => {
  const context = useContext(SoundContext);
  if (context === undefined) {
    throw new Error('useSound must be used within a SoundProvider');
  }
  return context;
};

/** Short, bright, and over quickly — a till beep, not a doorbell. */
const BEEP_FREQUENCY_HZ = 1800;
const BEEP_DURATION_S = 0.08;
const BEEP_PEAK_GAIN = 0.15;

type AudioContextConstructor = typeof AudioContext;

function getAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === 'undefined') return null;
  return (
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: AudioContextConstructor })
      .webkitAudioContext ??
    null
  );
}

export const SoundProvider = ({ children }: { children: ReactNode }) => {
  // Created lazily on the first beep: constructing an AudioContext before any
  // user gesture leaves it suspended and, in some browsers, logs a warning.
  const audioContextRef = useRef<AudioContext | null>(null);

  useEffect(() => {
    return () => {
      audioContextRef.current?.close().catch((error) => {
        console.warn('[sound] Failed to close AudioContext:', error);
      });
      audioContextRef.current = null;
    };
  }, []);

  const playScanBeep = useCallback(() => {
    try {
      const Ctor = getAudioContextConstructor();
      if (!Ctor) {
        console.warn('[sound] Web Audio is unavailable; scan beep skipped.');
        return;
      }

      if (!audioContextRef.current) {
        audioContextRef.current = new Ctor();
      }
      const ctx = audioContextRef.current;

      // Autoplay policy parks the context until a user gesture. A scan is one,
      // so resuming here is what actually makes the first beep audible.
      if (ctx.state === 'suspended') {
        ctx.resume().catch((error) => {
          console.warn('[sound] Could not resume AudioContext:', error);
        });
      }

      const now = ctx.currentTime;
      const oscillator = ctx.createOscillator();
      const gain = ctx.createGain();

      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(BEEP_FREQUENCY_HZ, now);

      // Ramp in and out instead of switching the gain on and off, which would
      // produce an audible click at both ends.
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.exponentialRampToValueAtTime(BEEP_PEAK_GAIN, now + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + BEEP_DURATION_S);

      oscillator.connect(gain);
      gain.connect(ctx.destination);

      oscillator.start(now);
      oscillator.stop(now + BEEP_DURATION_S);
      oscillator.onended = () => {
        oscillator.disconnect();
        gain.disconnect();
      };
    } catch (error) {
      // Logged rather than swallowed — a silent beep is exactly the failure
      // that went unnoticed here for the life of the project.
      console.warn('[sound] Failed to play scan beep:', error);
    }
  }, []);

  const contextValue = {
    playScanBeep,
  };

  return (
    <SoundContext.Provider value={contextValue}>
      {children}
    </SoundContext.Provider>
  );
};
