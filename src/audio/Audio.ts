import { loadSave, writeSave } from '../game/Save';

let ctx: AudioContext | null = null;

function readFlags() {
  const s = loadSave();
  return {
    musicMuted: !!s.musicMuted,
    sfxMuted: !!s.sfxMuted,
  };
}

let { musicMuted, sfxMuted } = readFlags();

function ac() {
  if (!ctx) ctx = new AudioContext();
  return ctx;
}

export function isMusicMuted() {
  return musicMuted;
}

export function isSfxMuted() {
  return sfxMuted;
}

/** Legacy: both muted. */
export function isMute() {
  return musicMuted && sfxMuted;
}

export function setMusicMuted(v: boolean) {
  musicMuted = v;
  const s = loadSave();
  s.musicMuted = v;
  writeSave(s);
}

export function setSfxMuted(v: boolean) {
  sfxMuted = v;
  const s = loadSave();
  s.sfxMuted = v;
  writeSave(s);
}

export function toggleMusicMuted() {
  setMusicMuted(!musicMuted);
  return musicMuted;
}

export function toggleSfxMuted() {
  setSfxMuted(!sfxMuted);
  return sfxMuted;
}

/** Toolbar convenience: mute/unmute both. */
export function toggleMute() {
  const next = !(musicMuted && sfxMuted);
  setMusicMuted(next);
  setSfxMuted(next);
  return next;
}

export function beep(freq = 440, dur = 0.08, type: OscillatorType = 'square', gain = 0.04) {
  if (sfxMuted) return;
  try {
    const c = ac();
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.value = freq;
    g.gain.value = gain;
    o.connect(g);
    g.connect(c.destination);
    o.start();
    g.gain.exponentialRampToValueAtTime(0.001, c.currentTime + dur);
    o.stop(c.currentTime + dur);
  } catch {
    /* ignore */
  }
}

export function sfxTap() {
  beep(520, 0.05, 'triangle', 0.05);
}
export function sfxClear() {
  beep(660, 0.06);
  setTimeout(() => beep(880, 0.08), 50);
}
export function sfxFail() {
  beep(180, 0.2, 'sawtooth', 0.05);
}
export function sfxWin() {
  beep(523, 0.08);
  setTimeout(() => beep(659, 0.08), 70);
  setTimeout(() => beep(784, 0.12), 140);
}
