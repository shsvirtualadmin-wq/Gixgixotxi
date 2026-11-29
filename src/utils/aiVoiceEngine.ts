/**
 * Boardly AI Voice Engine
 * - Distinct voice profiles for all 6 mentors (Noor Warm, Zain Quick, Sehar Calm, Hamza Deep, Mahnoor Bright, Aisha Smooth)
 * - Persistent language & speech speed preferences
 * - TTS reads ONLY clean spoken strings (never JSON, raw LaTeX, or SVG)
 * - Bulletproof dictation start/stop that NEVER hangs waiting on browser `onend`
 */

import { cleanSpokenText } from '@/utils/aiMentorsLogic';

export interface MentorVoiceProfile {
  gender: 'f' | 'm';
  lang: string;
  pitch: number;
  rate: number;
  index: number;
  vibe: string;
}

export const MENTOR_VOICE_PROFILES: Record<number, MentorVoiceProfile> = {
  0: { gender: 'f', lang: 'en-IN', pitch: 1.1, rate: 1.0, index: 0, vibe: 'Warm' },
  1: { gender: 'm', lang: 'en-GB', pitch: 1.0, rate: 1.15, index: 0, vibe: 'Quick' },
  2: { gender: 'f', lang: 'en-US', pitch: 0.95, rate: 0.92, index: 1, vibe: 'Calm' },
  3: { gender: 'm', lang: 'en-US', pitch: 0.78, rate: 0.88, index: 1, vibe: 'Deep' },
  4: { gender: 'f', lang: 'en-GB', pitch: 1.28, rate: 1.05, index: 2, vibe: 'Bright' },
  5: { gender: 'f', lang: 'en-AU', pitch: 0.82, rate: 0.98, index: 3, vibe: 'Smooth' },
};

export const VOICE_LANGUAGES: Array<{ label: string; code: string }> = [
  { label: 'English', code: 'en-US' },
  { label: 'English (India)', code: 'en-IN' },
  { label: 'English (United Kingdom)', code: 'en-GB' },
  { label: 'English (Australia)', code: 'en-AU' },
  { label: 'Hindi', code: 'hi-IN' },
  { label: 'Urdu', code: 'ur-PK' },
];

export const VOICE_SPEEDS: Array<{ label: string; rate: number }> = [
  { label: 'Slow', rate: 0.85 },
  { label: 'Normal', rate: 1.0 },
  { label: 'Fast', rate: 1.2 },
];

const VOICE_PREFS_KEY = 'boardly_ai_voice_prefs_v1';

export interface VoicePrefs {
  lang: string;
  rate: number;
}

export function loadVoicePrefs(): VoicePrefs {
  try {
    const raw = localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return { lang: 'en-US', rate: 1.0 };
    const parsed = JSON.parse(raw);
    const lang = VOICE_LANGUAGES.some((l) => l.code === parsed?.lang) ? parsed.lang : 'en-US';
    const rate = VOICE_SPEEDS.some((s) => s.rate === parsed?.rate) ? parsed.rate : 1.0;
    return { lang, rate };
  } catch {
    return { lang: 'en-US', rate: 1.0 };
  }
}

export function saveVoicePrefs(prefs: VoicePrefs): void {
  try {
    localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

const FEM_RE = /female|zira|samantha|karen|aria|jenny|susan|hazel|heera|moira|tessa|victoria|fiona|natasha|libby|sonia|catherine/i;
const MAL_RE = /(^|\W)male|david|mark|daniel|guy|george|ryan|alex|fred|rishi|thomas|prabhat|james/i;

let currentUtterance: SpeechSynthesisUtterance | null = null;

export function getSpeechRecognitionCtor(): (new () => any) | null {
  if (typeof window === 'undefined') return null;
  return (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition || null;
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function pickVoiceForMentor(mentorId: number, preferredLang: string): SpeechSynthesisVoice | null {
  if (!isSpeechSynthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;

  const profile = MENTOR_VOICE_PROFILES[mentorId] || MENTOR_VOICE_PROFILES[0];
  const isEnglishPref = /^en/i.test(preferredLang);
  const pool = isEnglishPref
    ? voices.filter((v) => /^en/i.test(v.lang))
    : voices.filter((v) => v.lang.toLowerCase().startsWith(preferredLang.slice(0, 2).toLowerCase()));
  const list = pool.length ? pool : voices.filter((v) => /^en/i.test(v.lang));
  if (!list.length) return voices[0] || null;

  const targetLang = isEnglishPref ? preferredLang : profile.lang;
  const score = (v: SpeechSynthesisVoice) =>
    (profile.gender === 'f' ? (FEM_RE.test(v.name) ? 4 : 0) : MAL_RE.test(v.name) ? 4 : 0) +
    (v.lang.replace('_', '-').toLowerCase() === targetLang.toLowerCase() ? 3 : 0) +
    (/natural|online|neural/i.test(v.name) ? 1 : 0);

  const ranked = list.map((v) => ({ s: score(v), v })).sort((a, b) => b.s - a.s);
  const topScore = ranked[0]?.s ?? 0;
  const top = ranked.filter((x) => x.s === topScore).map((x) => x.v);
  return top[profile.index % top.length] || ranked[0]?.v || null;
}

export function stopMentorSpeech(): void {
  currentUtterance = null;
  if (isSpeechSynthesisSupported()) {
    try {
      window.speechSynthesis.cancel();
    } catch {
      // ignore
    }
  }
}

export function isMentorSpeaking(): boolean {
  return isSpeechSynthesisSupported() && window.speechSynthesis.speaking;
}

export function speakMentorText(
  rawText: string,
  mentorId: number,
  options?: {
    lang?: string;
    rate?: number;
    onEnd?: () => void;
  }
): void {
  const spoken = cleanSpokenText(rawText);
  if (!spoken || !isSpeechSynthesisSupported()) {
    options?.onEnd?.();
    return;
  }

  const prefs = loadVoicePrefs();
  const lang = options?.lang || prefs.lang;
  const userRate = options?.rate ?? prefs.rate;
  const profile = MENTOR_VOICE_PROFILES[mentorId] || MENTOR_VOICE_PROFILES[0];

  stopMentorSpeech();

  const utterance = new SpeechSynthesisUtterance(spoken);
  const voice = pickVoiceForMentor(mentorId, lang);
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = lang;
  }
  utterance.pitch = profile.pitch;
  utterance.rate = Math.max(0.5, Math.min(2, profile.rate * userRate));

  currentUtterance = utterance;
  let finished = false;
  const finishOnce = () => {
    if (finished) return;
    finished = true;
    if (currentUtterance === utterance) {
      currentUtterance = null;
    }
    options?.onEnd?.();
  };

  utterance.onend = finishOnce;
  utterance.onerror = finishOnce;

  try {
    window.speechSynthesis.speak(utterance);
  } catch {
    finishOnce();
  }
}

export interface DictationHandle {
  stop: (sendAfter?: boolean) => void;
  cancel: () => void;
}

/**
 * Starts browser speech recognition with guaranteed reliable stop/cancel:
 * stop() -> 600ms -> abort() -> 250ms -> forced cleanup, so phones that never emit
 * `onend` still reliably exit voice mode and deliver captured text.
 */
export function startSpeechDictation(opts: {
  lang: string;
  continuous?: boolean;
  onTranscript: (transcript: string, isFinal: boolean) => void;
  onFinish: (finalText: string, shouldSend: boolean) => void;
  onCancel: () => void;
  onError: (code: string) => void;
}): DictationHandle | null {
  const SR = getSpeechRecognitionCtor();
  if (!SR) {
    opts.onError('unsupported');
    return null;
  }

  const rec = new SR();
  rec.lang = opts.lang || 'en-US';
  rec.interimResults = true;
  rec.continuous = Boolean(opts.continuous);

  let closed = false;
  let shouldSend = false;
  let latestText = '';
  let stopTimer: number | null = null;
  let forceTimer: number | null = null;

  const clearTimers = () => {
    if (stopTimer !== null) {
      window.clearTimeout(stopTimer);
      stopTimer = null;
    }
    if (forceTimer !== null) {
      window.clearTimeout(forceTimer);
      forceTimer = null;
    }
  };

  const forceFinalize = (cancelled: boolean) => {
    if (closed) return;
    closed = true;
    clearTimers();
    rec.onresult = null;
    rec.onerror = null;
    rec.onend = null;
    if (cancelled) {
      opts.onCancel();
    } else {
      opts.onFinish(latestText.trim(), shouldSend);
    }
  };

  rec.onresult = (e: any) => {
    if (closed) return;
    let combined = '';
    let isFinal = false;
    for (let i = 0; i < e.results.length; i++) {
      combined += e.results[i]?.[0]?.transcript || '';
      if (i === e.results.length - 1 && e.results[i]?.isFinal) {
        isFinal = true;
      }
    }
    latestText = combined;
    opts.onTranscript(combined, isFinal);
  };

  rec.onerror = (e: any) => {
    if (closed) return;
    const errCode = String(e?.error || 'unknown');
    if (errCode !== 'aborted') {
      opts.onError(errCode);
    }
    if (errCode === 'not-allowed' || errCode === 'service-not-allowed' || errCode === 'audio-capture') {
      forceFinalize(true);
    }
  };

  rec.onend = () => {
    forceFinalize(false);
  };

  try {
    rec.start();
  } catch {
    opts.onError('start');
    return null;
  }

  return {
    stop: (sendAfter = false) => {
      if (closed) return;
      shouldSend = Boolean(sendAfter);
      try {
        rec.stop();
      } catch {
        // ignore
      }
      clearTimers();
      stopTimer = window.setTimeout(() => {
        if (closed) return;
        try {
          rec.abort();
        } catch {
          // ignore
        }
        forceTimer = window.setTimeout(() => forceFinalize(false), 250);
      }, 600);
    },
    cancel: () => {
      if (closed) return;
      shouldSend = false;
      clearTimers();
      try {
        if (typeof rec.abort === 'function') rec.abort();
        else rec.stop();
      } catch {
        // ignore
      }
      forceTimer = window.setTimeout(() => forceFinalize(true), 250);
    },
  };
}
