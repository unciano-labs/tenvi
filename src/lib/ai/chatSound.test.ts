import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import {
  playChatSendSound,
  isChatSoundMuted,
  setChatSoundMuted,
  CHAT_SOUND_MUTE_STORAGE_KEY,
  __resetChatAudioContextForTest,
} from './chatSound';

function createMockAudioContext(state: AudioContextState = 'running') {
  const makeParam = () => ({
    setValueAtTime: vi.fn(),
    linearRampToValueAtTime: vi.fn(),
    exponentialRampToValueAtTime: vi.fn(),
  });

  const oscs: Array<{
    type: OscillatorType;
    frequency: ReturnType<typeof makeParam>;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];

  const mockCtx = {
    state,
    currentTime: 10,
    destination: {},
    resume: vi.fn().mockResolvedValue(undefined),
    createBiquadFilter: vi.fn(() => ({
      type: 'lowpass' as BiquadFilterType,
      frequency: makeParam(),
      Q: makeParam(),
      connect: vi.fn(),
    })),
    createOscillator: vi.fn(() => {
      const osc = {
        type: 'sine' as OscillatorType,
        frequency: makeParam(),
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      oscs.push(osc);
      return osc;
    }),
    createGain: vi.fn(() => ({
      gain: makeParam(),
      connect: vi.fn(),
    })),
  };

  return { mockCtx, oscs };
}

describe('Tenvi AI chatSound', () => {
  beforeEach(() => {
    __resetChatAudioContextForTest();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    __resetChatAudioContextForTest();
  });

  it('safely returns false in non-browser environments without throwing', () => {
    expect(isChatSoundMuted()).toBe(false);
    expect(playChatSendSound()).toBe(false);
  });

  it('respects explicit mute override and localStorage mute preference', () => {
    const store = new Map<string, string>();
    const { mockCtx } = createMockAudioContext();
    const AudioContextSpy = vi.fn(function () {
      return mockCtx;
    });

    vi.stubGlobal('window', {
      AudioContext: AudioContextSpy,
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
      },
    });

    expect(playChatSendSound({ muted: true })).toBe(false);
    expect(AudioContextSpy).not.toHaveBeenCalled();

    setChatSoundMuted(true);
    expect(store.get(CHAT_SOUND_MUTE_STORAGE_KEY)).toBe('true');
    expect(isChatSoundMuted()).toBe(true);
    expect(playChatSendSound()).toBe(false);

    setChatSoundMuted(false);
    expect(isChatSoundMuted()).toBe(false);
  });

  it('synthesizes warm dual-layer tone and reuses singleton AudioContext across sends', () => {
    const { mockCtx, oscs } = createMockAudioContext('suspended');
    const AudioContextSpy = vi.fn(function () {
      return mockCtx;
    });

    vi.stubGlobal('window', {
      AudioContext: AudioContextSpy,
      localStorage: {
        getItem: () => null,
        setItem: vi.fn(),
      },
    });

    expect(playChatSendSound()).toBe(true);
    expect(AudioContextSpy).toHaveBeenCalledTimes(1);
    expect(mockCtx.resume).toHaveBeenCalledTimes(1);
    expect(oscs).toHaveLength(2);
    expect(oscs[0].start).toHaveBeenCalledWith(10);
    expect(oscs[0].stop).toHaveBeenCalledWith(10.44);
    expect(oscs[1].start).toHaveBeenCalledWith(10.045);

    // Second send reuses existing AudioContext without constructing a new one
    expect(playChatSendSound()).toBe(true);
    expect(AudioContextSpy).toHaveBeenCalledTimes(1);
    expect(oscs).toHaveLength(4);
  });
});
