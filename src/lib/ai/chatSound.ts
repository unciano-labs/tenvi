/**
 * Synthesized, lightweight send sound for Tenvi AI using Web Audio API.
 * Uses a reused singleton AudioContext, soft low-pass filtering, and gentle
 * exponential envelopes with zero external audio asset dependencies.
 */

export const CHAT_SOUND_MUTE_STORAGE_KEY = 'tenvi_ai_sound_muted';

let sharedAudioContext: AudioContext | null = null;

function getAudioContextConstructor(): (new () => AudioContext) | null {
  if (typeof window === 'undefined') return null;
  const win = window as Window & {
    webkitAudioContext?: new () => AudioContext;
  };
  return window.AudioContext || win.webkitAudioContext || null;
}

function getSharedAudioContext(): AudioContext | null {
  const Ctor = getAudioContextConstructor();
  if (!Ctor) return null;

  try {
    if (!sharedAudioContext || sharedAudioContext.state === 'closed') {
      sharedAudioContext = new Ctor();
    }
    return sharedAudioContext;
  } catch {
    return null;
  }
}

export function isChatSoundMuted(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(CHAT_SOUND_MUTE_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setChatSoundMuted(muted: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CHAT_SOUND_MUTE_STORAGE_KEY, muted ? 'true' : 'false');
  } catch {
    // Ignore storage quota/private mode errors
  }
}

/**
 * Plays a gentle two-note warm ascending chime (~480ms decay) when the user sends a message.
 * Designed to be called synchronously inside a user-initiated click/key handler so browsers allow audio unlock.
 */
export function playChatSendSound(options?: { muted?: boolean }): boolean {
  const muted = options?.muted ?? isChatSoundMuted();
  if (muted) return false;

  const ctx = getSharedAudioContext();
  if (!ctx) return false;

  try {
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;

    // Warm low-pass filter so harmonic overtones feel rounded and calm
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, now);
    filter.Q.setValueAtTime(0.7, now);
    filter.connect(ctx.destination);

    // Layer 1: Gentle warm upward glide (A4 -> E5)
    const primaryOsc = ctx.createOscillator();
    const primaryGain = ctx.createGain();
    primaryOsc.type = 'sine';
    primaryOsc.frequency.setValueAtTime(440, now);
    primaryOsc.frequency.exponentialRampToValueAtTime(659.25, now + 0.16);

    primaryGain.gain.setValueAtTime(0.0001, now);
    primaryGain.gain.linearRampToValueAtTime(0.065, now + 0.02);
    primaryGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.42);

    primaryOsc.connect(primaryGain);
    primaryGain.connect(filter);
    primaryOsc.start(now);
    primaryOsc.stop(now + 0.44);

    // Layer 2: Soft upper shimmer octave accent (A5 -> B5)
    const accentOsc = ctx.createOscillator();
    const accentGain = ctx.createGain();
    const accentStart = now + 0.045;
    accentOsc.type = 'triangle';
    accentOsc.frequency.setValueAtTime(880, accentStart);
    accentOsc.frequency.exponentialRampToValueAtTime(987.77, accentStart + 0.15);

    accentGain.gain.setValueAtTime(0.0001, accentStart);
    accentGain.gain.linearRampToValueAtTime(0.022, accentStart + 0.025);
    accentGain.gain.exponentialRampToValueAtTime(0.0001, accentStart + 0.44);

    accentOsc.connect(accentGain);
    accentGain.connect(filter);
    accentOsc.start(accentStart);
    accentOsc.stop(accentStart + 0.46);

    return true;
  } catch {
    return false;
  }
}

export function __resetChatAudioContextForTest(): void {
  sharedAudioContext = null;
}
