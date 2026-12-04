import { loadSave, writeSave } from '../game/Save';

/**
 * Package-relative BGM path (no Vite `?url` / `new URL` — WeChat has no valid baseURI).
 * Pack copies `assets/audio/bgm.mp3` → `assets/bgm.mp3`; browser serves from `public/assets/`.
 */
const BGM_SRC = 'assets/bgm.mp3';

let ctx: AudioContext | null = null;

type BgmHandle = {
  play(): Promise<boolean>;
  pause(): void;
  setVolume(v: number): void;
};

let bgm: BgmHandle | null = null;
/** True only after a successful play() (browser may block until a gesture). */
let bgmPlaying = false;
let bgmLoading = false;

function clamp01(v: number) {
  return Math.max(0, Math.min(1, v));
}

function readVolumes() {
  const s = loadSave();
  return {
    musicVolume: clamp01(s.musicVolume ?? (s.musicMuted ? 0 : 0.5)),
    sfxVolume: clamp01(s.sfxVolume ?? (s.sfxMuted ? 0 : 0.5)),
  };
}

let { musicVolume, sfxVolume } = readVolumes();

function ac() {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

/** Extra multiplier on all SFX at volume=1. */
const SFX_GAIN_MAX = 2.4;

function createBgmHandle(): BgmHandle {
  const g =
    typeof globalThis !== 'undefined'
      ? (globalThis as { tt?: any; wx?: any })
      : undefined;
  const api = g?.tt || g?.wx || null;

  if (api && typeof api.createInnerAudioContext === 'function') {
    const a = api.createInnerAudioContext();
    a.autoplay = false;
    a.loop = true;
    a.obeyMuteSwitch = true;
    a.src = BGM_SRC;
    a.volume = musicVolume;
    a.onError?.((err: unknown) => {
      console.warn('[bgm] inner audio error', err);
    });
    return {
      play() {
        try {
          a.play();
          return Promise.resolve(true);
        } catch {
          return Promise.resolve(false);
        }
      },
      pause() {
        try {
          a.pause?.();
          a.stop?.();
        } catch {
          /* ignore */
        }
      },
      setVolume(v: number) {
        try {
          a.volume = clamp01(v);
        } catch {
          /* ignore */
        }
      },
    };
  }

  const el = new Audio(BGM_SRC);
  el.loop = true;
  el.preload = 'auto';
  el.volume = clamp01(musicVolume);
  return {
    play() {
      return el
        .play()
        .then(() => true)
        .catch(() => false);
    },
    pause() {
      el.pause();
    },
    setVolume(v: number) {
      el.volume = clamp01(v);
    },
  };
}

function ensureBgm(): BgmHandle | null {
  if (bgm) return bgm;
  if (bgmLoading) return null;
  bgmLoading = true;
  try {
    bgm = createBgmHandle();
  } catch (err) {
    console.warn('[bgm] create failed', err);
    bgm = null;
  } finally {
    bgmLoading = false;
  }
  return bgm;
}

function applyBgmGain() {
  const handle = ensureBgm();
  handle?.setVolume(musicVolume <= 0 ? 0 : musicVolume);
}

function startBgmPlayback() {
  if (musicVolume <= 0) return;
  const handle = ensureBgm();
  if (!handle) return;
  applyBgmGain();
  void handle.play().then((ok) => {
    bgmPlaying = ok;
  });
}

function stopBgmPlayback() {
  bgm?.pause();
  bgmPlaying = false;
}

export function isBgmPlaying() {
  return bgmPlaying;
}

/**
 * Start / resume BGM (home autoplay + first-gesture fallback).
 * Safe to call repeatedly; no-ops when already playing or volume is 0.
 */
export function unlockAudio() {
  try {
    const c = ac();
    void c.resume();
  } catch {
    /* ignore */
  }
  try {
    if (musicVolume <= 0) {
      applyBgmGain();
      return;
    }
    if (!bgmPlaying) startBgmPlayback();
    else applyBgmGain();
  } catch {
    /* ignore */
  }
}

/** Call when entering the home screen — tries to autoplay immediately. */
export function startHomeBgm() {
  unlockAudio();
}

export function getMusicVolume() {
  return musicVolume;
}

export function getSfxVolume() {
  return sfxVolume;
}

export function isMusicMuted() {
  return musicVolume <= 0;
}

export function isSfxMuted() {
  return sfxVolume <= 0;
}

/** Legacy: both muted. */
export function isMute() {
  return musicVolume <= 0 && sfxVolume <= 0;
}

export function setMusicVolume(v: number) {
  musicVolume = clamp01(v);
  const s = loadSave();
  s.musicVolume = musicVolume;
  s.musicMuted = musicVolume <= 0;
  writeSave(s);
  try {
    if (musicVolume > 0) {
      bgmPlaying = false;
      startBgmPlayback();
    } else {
      applyBgmGain();
      stopBgmPlayback();
    }
  } catch {
    /* ignore */
  }
}

export function setSfxVolume(v: number) {
  sfxVolume = clamp01(v);
  const s = loadSave();
  s.sfxVolume = sfxVolume;
  s.sfxMuted = sfxVolume <= 0;
  writeSave(s);
}

export function setMusicMuted(v: boolean) {
  setMusicVolume(v ? 0 : musicVolume > 0 ? musicVolume : 0.5);
}

export function setSfxMuted(v: boolean) {
  setSfxVolume(v ? 0 : sfxVolume > 0 ? sfxVolume : 0.5);
}

export function toggleMusicMuted() {
  setMusicMuted(!isMusicMuted());
  return isMusicMuted();
}

export function toggleSfxMuted() {
  setSfxMuted(!isSfxMuted());
  return isSfxMuted();
}

/** Toolbar convenience: mute/unmute both. */
export function toggleMute() {
  const next = !isMute();
  if (next) {
    setMusicVolume(0);
    setSfxVolume(0);
  } else {
    if (musicVolume <= 0) setMusicVolume(0.5);
    if (sfxVolume <= 0) setSfxVolume(0.5);
  }
  return next;
}

export function beep(
  freq = 440,
  dur = 0.08,
  type: OscillatorType = 'square',
  gain = 0.12,
) {
  if (sfxVolume <= 0) return;
  try {
    const c = ac();
    const o = c.createOscillator();
    const g = c.createGain();
    const level = Math.max(0.0008, Math.min(0.45, gain * SFX_GAIN_MAX * sfxVolume));
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = level;
    o.connect(g);
    g.connect(c.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.stop(c.currentTime + dur);
  } catch {
    /* ignore */
  }
}

/** Soft dual-tone helper for short motifs. */
function beepPair(
  a: { f: number; d?: number; t?: OscillatorType; g?: number },
  b: { f: number; d?: number; t?: OscillatorType; g?: number },
  gapMs: number,
) {
  beep(a.f, a.d ?? 0.06, a.t ?? 'square', a.g ?? 0.12);
  setTimeout(() => beep(b.f, b.d ?? 0.07, b.t ?? 'square', b.g ?? 0.12), gapMs);
}

/** UI / button click. */
export function sfxUi() {
  beep(640, 0.04, 'triangle', 0.1);
}

/** Screw unscrew / tap. */
export function sfxTap() {
  beep(520, 0.05, 'triangle', 0.14);
}

/** Prop clear / reward confirm. */
export function sfxClear() {
  beepPair({ f: 660, d: 0.06, g: 0.14 }, { f: 880, d: 0.08, g: 0.12 }, 50);
}

/** Full screw-box leaves the tray. */
export function sfxBinLeave() {
  beep(420, 0.07, 'sine', 0.14);
  setTimeout(() => beep(280, 0.1, 'triangle', 0.1), 55);
}

/** New empty screw-box lands. */
export function sfxBinLand() {
  beep(360, 0.05, 'triangle', 0.12);
  setTimeout(() => beep(520, 0.06, 'sine', 0.09), 40);
}

/** Screw lands in a bin hole. */
export function sfxScrewIn() {
  beep(700, 0.035, 'sine', 0.09);
}

/** Buffer seat land. */
export function sfxBufferIn() {
  beep(480, 0.04, 'triangle', 0.08);
}

/** Shuffle color fade starts. */
export function sfxShuffle() {
  beepPair(
    { f: 500, d: 0.05, t: 'sine', g: 0.1 },
    { f: 760, d: 0.07, t: 'triangle', g: 0.1 },
    45,
  );
}

/** Play-page intro: pieces start falling in. */
export function sfxIntroWhoosh() {
  beep(220, 0.12, 'sine', 0.1);
  setTimeout(() => beep(160, 0.14, 'triangle', 0.08), 40);
}

/**
 * Play-page intro: a chunk lands / bounces.
 * `step` shifts pitch so the wave of landings feels staggered.
 */
export function sfxIntroLand(step = 0) {
  const f = 300 + (step % 5) * 36;
  beep(f, 0.05, 'triangle', 0.13);
  setTimeout(() => beep(f * 0.72, 0.06, 'sine', 0.08), 28);
}

export function sfxFail() {
  beep(180, 0.2, 'sawtooth', 0.14);
}

export function sfxWin() {
  beep(523, 0.08, 'triangle', 0.14);
  setTimeout(() => beep(659, 0.08, 'triangle', 0.13), 70);
  setTimeout(() => beep(784, 0.12, 'triangle', 0.12), 140);
}
