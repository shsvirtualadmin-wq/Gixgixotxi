import { auth } from '@/lib/firebase';
import type { CrewGifPayload, CrewMakeGif } from './boardlyCrewService';

export type UserStickerType = 'gif' | 'sticker';
export type UserStickerSource = 'library' | 'saved' | 'uploaded' | 'made' | 'drawn';

export interface UserStickerItem {
  id: string;
  user_id: string;
  type: UserStickerType;
  source: UserStickerSource;
  url: string;
  name: string;
  payload_json?: string;
  payload?: CrewGifPayload | null;
  r2_key?: string;
  is_favorite: boolean;
  last_used_at: number;
  created_at: number;
}

export interface LibraryGifItem {
  id: string;
  name: string;
  tags: string[];
  aspect: 'wide' | 'square' | 'tall';
  url: string;
  gif: CrewMakeGif;
}

export interface BuiltInStickerItem {
  id: string;
  packId: string;
  name: string;
  tags: string[];
  url: string;
}

export interface BuiltInStickerPack {
  id: string;
  name: string;
  icon: string;
  stickers: BuiltInStickerItem[];
}

export interface ChatMessageMedia {
  kind: 'sticker' | 'gif' | 'image' | 'file' | 'voice' | 'video';
  url: string;
  name?: string;
  label?: string;
  source?: UserStickerSource;
  stickerId?: string;
  gif?: CrewGifPayload | null;
}

export const MAX_STICKER_UPLOAD_BYTES = 5 * 1024 * 1024;
export const MAX_USER_STICKERS = 100;
export const MAX_RECENT_ITEMS = 30;

// ============================================================================
// EMOJI CATEGORIES & GRAPHEME BACKSPACE
// ============================================================================

export interface EmojiCategory {
  id: string;
  label: string;
  icon: string;
  emojis: Array<{ char: string; name: string }>;
}

export const EMOJI_CATEGORIES: EmojiCategory[] = [
  {
    id: 'smileys',
    label: 'Smileys',
    icon: '😀',
    emojis: [
      { char: '😀', name: 'grinning happy smile' },
      { char: '😂', name: 'laughing tears joy lol' },
      { char: '🥹', name: 'holding back tears touched' },
      { char: '😊', name: 'blush smile warm' },
      { char: '😎', name: 'cool sunglasses vibe' },
      { char: '🤩', name: 'star struck amazed' },
      { char: '🥳', name: 'party celebrate birthday' },
      { char: '😏', name: 'smirk sly' },
      { char: '🤔', name: 'thinking hmm wonder' },
      { char: '🤯', name: 'mind blown shocked' },
      { char: '😭', name: 'crying sob sad' },
      { char: '😅', name: 'sweat smile nervous' },
      { char: '🙃', name: 'upside down silly' },
      { char: '😴', name: 'sleeping tired night' },
      { char: '🤓', name: 'nerd study glasses' },
      { char: '😤', name: 'determined triumph lock in' },
      { char: '🫠', name: 'melting cooked stress' },
      { char: '🫡', name: 'salute respect sir' },
      { char: '😬', name: 'grimace awkward' },
      { char: '🥺', name: 'pleading please' },
      { char: '😇', name: 'angel innocent' },
      { char: '🤫', name: 'shush quiet secret' },
      { char: '🤨', name: 'raised eyebrow sus' },
      { char: '💀', name: 'skull dead funny' },
    ],
  },
  {
    id: 'gestures',
    label: 'Gestures',
    icon: '👍',
    emojis: [
      { char: '👍', name: 'thumbs up ok yes' },
      { char: '👏', name: 'clap applause bravo' },
      { char: '🙌', name: 'raising hands yay' },
      { char: '🤝', name: 'handshake deal agree' },
      { char: '🙏', name: 'pray please thanks dua' },
      { char: '💪', name: 'muscle strong grind' },
      { char: '✌️', name: 'peace victory' },
      { char: '🤞', name: 'crossed fingers luck hope' },
      { char: '👌', name: 'ok hand perfect' },
      { char: '🫶', name: 'heart hands love' },
      { char: '👋', name: 'wave hi hello bye' },
      { char: '🫡', name: 'salute respect' },
      { char: '🫵', name: 'pointing you' },
      { char: '✍️', name: 'writing notes exam' },
      { char: '👀', name: 'eyes looking watch' },
      { char: '🧠', name: 'brain smart genius' },
    ],
  },
  {
    id: 'study',
    label: 'Study',
    icon: '📚',
    emojis: [
      { char: '📚', name: 'books study library' },
      { char: '📝', name: 'memo notes test' },
      { char: '✏️', name: 'pencil write' },
      { char: '📐', name: 'triangle ruler math geometry' },
      { char: '🔬', name: 'microscope biology science' },
      { char: '⚗️', name: 'alembic chemistry lab' },
      { char: '⚛️', name: 'atom physics' },
      { char: '💻', name: 'laptop code computer' },
      { char: '🧮', name: 'abacus calculate math' },
      { char: '🎓', name: 'graduation cap university' },
      { char: '🏆', name: 'trophy win rank' },
      { char: '🥇', name: 'first place gold medal' },
      { char: '🎯', name: 'target goal focus' },
      { char: '⏱️', name: 'stopwatch timer pomodoro' },
      { char: '☕', name: 'coffee chai caffeine' },
      { char: '💡', name: 'lightbulb idea eureka' },
    ],
  },
  {
    id: 'hearts',
    label: 'Reactions',
    icon: '❤️',
    emojis: [
      { char: '❤️', name: 'red heart love' },
      { char: '🔥', name: 'fire lit streak hot' },
      { char: '💯', name: 'hundred perfect score' },
      { char: '⚡', name: 'lightning fast energy' },
      { char: '✨', name: 'sparkles shine magic' },
      { char: '🎉', name: 'confetti party congrats' },
      { char: '🚀', name: 'rocket launch go' },
      { char: '👑', name: 'crown king queen goat' },
      { char: '⭐', name: 'star favorite' },
      { char: '💥', name: 'boom explosion' },
      { char: '✅', name: 'check mark done correct' },
      { char: '❌', name: 'cross wrong' },
      { char: '❓', name: 'question doubt' },
      { char: '💬', name: 'speech chat' },
      { char: '📌', name: 'pin important' },
      { char: '🚩', name: 'flag warning' },
    ],
  },
  {
    id: 'objects',
    label: 'Vibes',
    icon: '🌙',
    emojis: [
      { char: '🌙', name: 'moon night owl late' },
      { char: '☀️', name: 'sun morning' },
      { char: '🎧', name: 'headphones music focus' },
      { char: '📱', name: 'phone mobile' },
      { char: '📷', name: 'camera photo' },
      { char: '📎', name: 'paperclip file' },
      { char: '🎒', name: 'backpack school' },
      { char: '🍕', name: 'pizza snack break' },
      { char: '🧋', name: 'boba tea drink' },
      { char: '⚽', name: 'football soccer sport' },
      { char: '🏏', name: 'cricket match' },
      { char: '🎮', name: 'gaming break' },
      { char: '🇵🇰', name: 'pakistan flag' },
      { char: '🌍', name: 'earth globe' },
      { char: '🔔', name: 'bell alert reminder' },
      { char: '🎵', name: 'music note' },
    ],
  },
];

const RECENT_EMOJIS_KEY = 'boardly_recent_emojis_v1';

export function getRecentEmojis(): string[] {
  if (typeof window === 'undefined') return ['🔥', '😂', '❤️', '👍', '📚', '💯', '🙌', '😭'];
  try {
    const raw = window.localStorage.getItem(RECENT_EMOJIS_KEY);
    if (!raw) return ['🔥', '😂', '❤️', '👍', '📚', '💯', '🙌', '😭'];
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed) && parsed.length > 0) {
      return parsed.filter((x): x is string => typeof x === 'string').slice(0, 24);
    }
  } catch {
    // ignore
  }
  return ['🔥', '😂', '❤️', '👍', '📚', '💯', '🙌', '😭'];
}

export function recordRecentEmoji(emoji: string): string[] {
  const prev = getRecentEmojis().filter((e) => e !== emoji);
  const next = [emoji, ...prev].slice(0, 24);
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(RECENT_EMOJIS_KEY, JSON.stringify(next));
    } catch {
      // ignore
    }
  }
  return next;
}

export function deleteLastGrapheme(text: string): string {
  if (!text) return '';
  if (typeof Intl !== 'undefined' && typeof (Intl as any).Segmenter === 'function') {
    try {
      const seg = new (Intl as any).Segmenter(undefined, { granularity: 'grapheme' });
      const parts = Array.from(seg.segment(text), (s: any) => s.segment as string);
      if (parts.length === 0) return '';
      parts.pop();
      return parts.join('');
    } catch {
      // fall through
    }
  }
  const arr = Array.from(text);
  arr.pop();
  return arr.join('');
}

// ============================================================================
// BUILT-IN TRENDING & SEARCHABLE GIF LIBRARY (Always loads fast, zero dead links)
// ============================================================================

export const TRENDING_GIF_LIBRARY: LibraryGifItem[] = [
  {
    id: 'lib_gif_lock_in',
    name: 'LOCK IN',
    tags: ['lock in', 'study', 'focus', 'grind', 'hype', 'trending'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_lock_in',
    gif: {
      id: 'lib_gif_lock_in',
      kind: 'make',
      text: 'LOCK IN',
      caption: 'NO DISTRACTIONS',
      motion: 'pulse',
      bg: 'grid',
      size: 1.05,
      color: '#d71921',
      gradient: 'sunset',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '🔥',
      stickerLayout: 'side',
      effect: 'spark',
      frame: 'neon',
      speed: '',
    },
  },
  {
    id: 'lib_gif_big_brain',
    name: 'BIG BRAIN',
    tags: ['smart', 'brain', 'genius', 'math', 'physics', 'trending'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_big_brain',
    gif: {
      id: 'lib_gif_big_brain',
      kind: 'make',
      text: 'BIG BRAIN',
      caption: '1000 IQ MOVE',
      motion: 'bounce',
      bg: 'dots',
      size: 0.95,
      color: '#2563eb',
      gradient: 'ocean',
      font: 'grot',
      textColor: '#ffffff',
      sticker: '🧠',
      stickerLayout: 'above',
      effect: 'conf',
      frame: '',
      speed: '',
    },
  },
  {
    id: 'lib_gif_easy_w',
    name: 'EASY W',
    tags: ['win', 'w', 'gg', 'easy', 'victory', 'trending'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_easy_w',
    gif: {
      id: 'lib_gif_easy_w',
      kind: 'make',
      text: 'EASY W',
      caption: 'SQUAD DIFF',
      motion: 'zoom',
      bg: 'glow',
      size: 1.1,
      color: '#16a34a',
      gradient: '',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '🏆',
      stickerLayout: 'side',
      effect: 'conf',
      frame: 'solid',
      speed: '',
    },
  },
  {
    id: 'lib_gif_send_notes',
    name: 'SEND NOTES',
    tags: ['notes', 'help', 'please', 'exam', 'study', 'trending'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_send_notes',
    gif: {
      id: 'lib_gif_send_notes',
      kind: 'make',
      text: 'SEND NOTES',
      caption: 'EMERGENCY',
      motion: 'shake',
      bg: 'stripes',
      size: 0.95,
      color: '#eab308',
      gradient: 'gold',
      font: 'grot',
      textColor: '#111111',
      sticker: '📝',
      stickerLayout: 'side',
      effect: '',
      frame: 'thick',
      speed: 'fast',
    },
  },
  {
    id: 'lib_gif_cooked',
    name: 'WE ARE COOKED',
    tags: ['cooked', 'exam', 'panic', 'funny', 'help', 'trending'],
    aspect: 'tall',
    url: 'boardly-gif://lib_gif_cooked',
    gif: {
      id: 'lib_gif_cooked',
      kind: 'make',
      text: 'COOKED',
      caption: 'SYLLABUS TOO LONG',
      motion: 'wobble',
      bg: 'dots',
      size: 1.05,
      color: '#111111',
      gradient: 'mono',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '💀',
      stickerLayout: 'above',
      effect: 'scan',
      frame: 'dots',
      speed: '',
    },
  },
  {
    id: 'lib_gif_lets_go',
    name: "LET'S GO",
    tags: ['lets go', 'hype', 'excited', 'rocket', 'trending'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_lets_go',
    gif: {
      id: 'lib_gif_lets_go',
      kind: 'make',
      text: "LET'S GO!",
      caption: 'STREAK ALIVE',
      motion: 'bounce',
      bg: 'glow',
      size: 1.05,
      color: '#8b5cf6',
      gradient: 'neon',
      font: 'grot',
      textColor: '#ffffff',
      sticker: '🚀',
      stickerLayout: 'both',
      effect: 'spark',
      frame: '',
      speed: '',
    },
  },
  {
    id: 'lib_gif_no_cap',
    name: 'NO CAP',
    tags: ['no cap', 'facts', 'real', 'true', 'agree', 'trending'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_no_cap',
    gif: {
      id: 'lib_gif_no_cap',
      kind: 'make',
      text: 'NO CAP',
      caption: '100% FACTS',
      motion: 'flash',
      bg: 'grid',
      size: 1.0,
      color: '#d71921',
      gradient: '',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '💯',
      stickerLayout: 'side',
      effect: '',
      frame: 'solid',
      speed: '',
    },
  },
  {
    id: 'lib_gif_chai_break',
    name: 'CHAI BREAK',
    tags: ['chai', 'coffee', 'break', 'rest', 'study', 'trending'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_chai_break',
    gif: {
      id: 'lib_gif_chai_break',
      kind: 'make',
      text: 'CHAI BREAK',
      caption: 'BRB 5 MINS',
      motion: 'float',
      bg: 'solid',
      size: 0.95,
      color: '#92400e',
      gradient: '',
      font: 'serif',
      textColor: '#ffffff',
      sticker: '☕',
      stickerLayout: 'above',
      effect: 'spark',
      frame: 'dots',
      speed: 'slow',
    },
  },
  {
    id: 'lib_gif_night_owl',
    name: '3AM STUDY',
    tags: ['night', 'late', '3am', 'owl', 'grind', 'sleep'],
    aspect: 'tall',
    url: 'boardly-gif://lib_gif_night_owl',
    gif: {
      id: 'lib_gif_night_owl',
      kind: 'make',
      text: '3AM GRIND',
      caption: 'NIGHT OWL CREW',
      motion: 'float',
      bg: 'dots',
      size: 0.95,
      color: '#1e1b4b',
      gradient: '',
      font: 'mono',
      textColor: '#ffffff',
      sticker: '🌙',
      stickerLayout: 'above',
      effect: 'spark',
      frame: 'neon',
      speed: 'slow',
    },
  },
  {
    id: 'lib_gif_respect',
    name: 'RESPECT',
    tags: ['respect', 'salute', 'goat', 'legend', 'thanks'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_respect',
    gif: {
      id: 'lib_gif_respect',
      kind: 'make',
      text: 'RESPECT',
      caption: 'REAL ONE',
      motion: 'pulse',
      bg: 'glow',
      size: 1.0,
      color: '#0f172a',
      gradient: 'mono',
      font: 'grot',
      textColor: '#ffffff',
      sticker: '🫡',
      stickerLayout: 'side',
      effect: '',
      frame: 'solid',
      speed: '',
    },
  },
  {
    id: 'lib_gif_mind_blown',
    name: 'MIND BLOWN',
    tags: ['mind blown', 'wow', 'shocked', 'glitch', 'whoa'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_mind_blown',
    gif: {
      id: 'lib_gif_mind_blown',
      kind: 'make',
      text: 'MIND BLOWN',
      caption: 'IT FINALLY CLICKED',
      motion: 'glitch',
      bg: 'grid',
      size: 0.92,
      color: '#6d28d9',
      gradient: 'neon',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '🤯',
      stickerLayout: 'side',
      effect: 'scan',
      frame: '',
      speed: '',
    },
  },
  {
    id: 'lib_gif_manifest_a',
    name: 'A+ ENERGY',
    tags: ['grade', 'a+', 'manifest', 'exam', 'topper', 'merit'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_manifest_a',
    gif: {
      id: 'lib_gif_manifest_a',
      kind: 'make',
      text: 'A+ ENERGY',
      caption: 'TOPPER ERA',
      motion: 'bounce',
      bg: 'stripes',
      size: 0.96,
      color: '#059669',
      gradient: 'ocean',
      font: 'grot',
      textColor: '#ffffff',
      sticker: '✨',
      stickerLayout: 'both',
      effect: 'conf',
      frame: '',
      speed: '',
    },
  },
  {
    id: 'lib_gif_wait_what',
    name: 'WAIT WHAT',
    tags: ['wait', 'what', 'confused', 'doubt', 'question'],
    aspect: 'wide',
    url: 'boardly-gif://lib_gif_wait_what',
    gif: {
      id: 'lib_gif_wait_what',
      kind: 'make',
      text: 'WAIT WHAT?',
      caption: 'EXPLAIN AGAIN',
      motion: 'wobble',
      bg: 'dots',
      size: 0.95,
      color: '#ea580c',
      gradient: 'sunset',
      font: 'grot',
      textColor: '#ffffff',
      sticker: '🤨',
      stickerLayout: 'side',
      effect: '',
      frame: 'thick',
      speed: '',
    },
  },
  {
    id: 'lib_gif_gg',
    name: 'GG WP',
    tags: ['gg', 'good game', 'done', 'finish', 'mcq'],
    aspect: 'square',
    url: 'boardly-gif://lib_gif_gg',
    gif: {
      id: 'lib_gif_gg',
      kind: 'make',
      text: 'GG WP',
      caption: 'TEST CLEARED',
      motion: 'spin',
      bg: 'glow',
      size: 1.1,
      color: '#2563eb',
      gradient: 'ocean',
      font: 'dot',
      textColor: '#ffffff',
      sticker: '🎯',
      stickerLayout: 'side',
      effect: 'spark',
      frame: 'neon',
      speed: 'slow',
    },
  },
];

// ============================================================================
// BUILT-IN TRANSPARENT DIE-CUT STICKER PACKS (Clean SVG data URIs, ~140px)
// ============================================================================

function makeDieCutStickerSvg(opts: {
  emoji: string;
  label: string;
  bg: string;
  accent?: string;
  textColor?: string;
  tilt?: number;
  shape?: 'badge' | 'cloud' | 'burst' | 'ticket';
}): string {
  const {
    emoji,
    label,
    bg,
    accent = '#ffffff',
    textColor = '#ffffff',
    tilt = -3,
    shape = 'badge',
  } = opts;
  const safeLabel = label.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  let bodyShape = '';
  if (shape === 'burst') {
    bodyShape = `<polygon points="120,12 146,36 182,26 190,62 224,78 212,114 230,148 202,172 204,208 168,210 144,234 114,216 80,232 62,202 28,196 34,160 12,132 34,104 24,68 58,56 76,24 108,34" fill="${bg}" stroke="#ffffff" stroke-width="10" stroke-linejoin="round"/>`;
  } else if (shape === 'cloud') {
    bodyShape = `<path d="M52,186 C26,186 14,164 20,140 C12,118 24,90 48,84 C54,52 84,34 116,42 C136,24 172,28 186,54 C214,56 232,82 224,110 C236,134 224,168 196,174 C188,198 158,208 134,196 C114,210 78,206 52,186 Z" fill="${bg}" stroke="#ffffff" stroke-width="10" stroke-linejoin="round"/>`;
  } else if (shape === 'ticket') {
    bodyShape = `<rect x="20" y="42" width="200" height="156" rx="34" fill="${bg}" stroke="#ffffff" stroke-width="10"/><rect x="34" y="56" width="172" height="128" rx="22" fill="none" stroke="${accent}" stroke-width="3" stroke-dasharray="8 6" opacity="0.65"/>`;
  } else {
    bodyShape = `<rect x="22" y="28" width="196" height="184" rx="46" fill="${bg}" stroke="#ffffff" stroke-width="10"/>`;
  }

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 240 240" width="240" height="240">
  <defs>
    <filter id="ds" x="-15%" y="-15%" width="130%" height="130%">
      <feDropShadow dx="0" dy="6" stdDeviation="5" flood-color="#000000" flood-opacity="0.22"/>
    </filter>
  </defs>
  <g transform="rotate(${tilt} 120 120)" filter="url(#ds)">
    ${bodyShape}
    <text x="120" y="122" text-anchor="middle" font-size="76" font-family="Apple Color Emoji,Segoe UI Emoji,Noto Color Emoji,sans-serif">${emoji}</text>
    <rect x="40" y="152" width="160" height="38" rx="19" fill="rgba(0,0,0,0.22)"/>
    <text x="120" y="177" text-anchor="middle" font-size="21" font-weight="900" letter-spacing="0.8" fill="${textColor}" font-family="Space Grotesk,system-ui,sans-serif">${safeLabel}</text>
  </g>
</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export const BUILT_IN_STICKER_PACKS: BuiltInStickerPack[] = [
  {
    id: 'study_squad',
    name: 'Study Squad',
    icon: '🎓',
    stickers: [
      {
        id: 'stk_lock_in',
        packId: 'study_squad',
        name: 'Lock In',
        tags: ['lock in', 'study', 'focus', 'fire'],
        url: makeDieCutStickerSvg({ emoji: '🔥', label: 'LOCK IN', bg: '#d71921', tilt: -4, shape: 'burst' }),
      },
      {
        id: 'stk_notes_pls',
        packId: 'study_squad',
        name: 'Notes Pls',
        tags: ['notes', 'please', 'help', 'study'],
        url: makeDieCutStickerSvg({ emoji: '📝', label: 'NOTES PLS', bg: '#2563eb', tilt: 3, shape: 'ticket' }),
      },
      {
        id: 'stk_big_brain',
        packId: 'study_squad',
        name: 'Big Brain',
        tags: ['brain', 'smart', 'genius', 'math'],
        url: makeDieCutStickerSvg({ emoji: '🧠', label: 'BIG BRAIN', bg: '#7c3aed', tilt: -3, shape: 'cloud' }),
      },
      {
        id: 'stk_topper',
        packId: 'study_squad',
        name: 'Topper',
        tags: ['topper', 'smart', 'a+', 'crown'],
        url: makeDieCutStickerSvg({ emoji: '👑', label: 'TOPPER', bg: '#d97706', tilt: 4, shape: 'badge' }),
      },
      {
        id: 'stk_streak_safe',
        packId: 'study_squad',
        name: 'Streak Safe',
        tags: ['streak', 'daily', 'safe', 'fire'],
        url: makeDieCutStickerSvg({ emoji: '⚡', label: 'STREAK ON', bg: '#ea580c', tilt: -2, shape: 'badge' }),
      },
      {
        id: 'stk_chai_time',
        packId: 'study_squad',
        name: 'Chai Time',
        tags: ['chai', 'coffee', 'break', 'tea'],
        url: makeDieCutStickerSvg({ emoji: '☕', label: 'CHAI TIME', bg: '#78350f', tilt: 3, shape: 'cloud' }),
      },
    ],
  },
  {
    id: 'exam_mode',
    name: 'Exam Mode',
    icon: '📚',
    stickers: [
      {
        id: 'stk_cooked',
        packId: 'exam_mode',
        name: 'Cooked',
        tags: ['cooked', 'exam', 'dead', 'panic'],
        url: makeDieCutStickerSvg({ emoji: '💀', label: 'COOKED', bg: '#18181b', tilt: -4, shape: 'badge' }),
      },
      {
        id: 'stk_dua_pls',
        packId: 'exam_mode',
        name: 'Dua Pls',
        tags: ['dua', 'pray', 'exam', 'luck'],
        url: makeDieCutStickerSvg({ emoji: '🤲', label: 'DUA PLS', bg: '#0d9488', tilt: 2, shape: 'cloud' }),
      },
      {
        id: 'stk_mcq_king',
        packId: 'exam_mode',
        name: '100% MCQ',
        tags: ['mcq', '100', 'perfect', 'score'],
        url: makeDieCutStickerSvg({ emoji: '💯', label: '100% MCQ', bg: '#16a34a', tilt: -3, shape: 'burst' }),
      },
      {
        id: 'stk_3am_club',
        packId: 'exam_mode',
        name: '3AM Club',
        tags: ['night', '3am', 'owl', 'late'],
        url: makeDieCutStickerSvg({ emoji: '🌙', label: '3AM CLUB', bg: '#312e81', tilt: 3, shape: 'ticket' }),
      },
      {
        id: 'stk_syllabus',
        packId: 'exam_mode',
        name: 'Done!',
        tags: ['done', 'finished', 'check', 'syllabus'],
        url: makeDieCutStickerSvg({ emoji: '✅', label: 'DONE!', bg: '#059669', tilt: -2, shape: 'badge' }),
      },
      {
        id: 'stk_doubt',
        packId: 'exam_mode',
        name: 'Help Me',
        tags: ['doubt', 'help', 'confused', 'question'],
        url: makeDieCutStickerSvg({ emoji: '🤔', label: 'EXPLAIN?', bg: '#ca8a04', tilt: 4, shape: 'cloud' }),
      },
    ],
  },
  {
    id: 'hype_reacts',
    name: 'Hype & Reacts',
    icon: '🚀',
    stickers: [
      {
        id: 'stk_lets_go',
        packId: 'hype_reacts',
        name: "Let's Go",
        tags: ['lets go', 'rocket', 'hype', 'win'],
        url: makeDieCutStickerSvg({ emoji: '🚀', label: "LET'S GO", bg: '#d71921', tilt: -3, shape: 'burst' }),
      },
      {
        id: 'stk_gg',
        packId: 'hype_reacts',
        name: 'GG',
        tags: ['gg', 'good game', 'win', 'trophy'],
        url: makeDieCutStickerSvg({ emoji: '🏆', label: 'GG WP', bg: '#2563eb', tilt: 3, shape: 'badge' }),
      },
      {
        id: 'stk_salute',
        packId: 'hype_reacts',
        name: 'Respect',
        tags: ['respect', 'salute', 'sir', 'legend'],
        url: makeDieCutStickerSvg({ emoji: '🫡', label: 'RESPECT', bg: '#334155', tilt: -2, shape: 'ticket' }),
      },
      {
        id: 'stk_lol',
        packId: 'hype_reacts',
        name: 'LMAO',
        tags: ['lol', 'lmao', 'funny', 'laugh'],
        url: makeDieCutStickerSvg({ emoji: '😂', label: 'LMAO', bg: '#ec4899', tilt: 4, shape: 'cloud' }),
      },
      {
        id: 'stk_love_it',
        packId: 'hype_reacts',
        name: 'W Squad',
        tags: ['love', 'heart', 'squad', 'crew'],
        url: makeDieCutStickerSvg({ emoji: '🫶', label: 'W SQUAD', bg: '#e11d48', tilt: -4, shape: 'badge' }),
      },
      {
        id: 'stk_mind_blown',
        packId: 'hype_reacts',
        name: 'Whoa',
        tags: ['mind blown', 'wow', 'shocked'],
        url: makeDieCutStickerSvg({ emoji: '🤯', label: 'WHOA!!', bg: '#9333ea', tilt: 3, shape: 'burst' }),
      },
    ],
  },
];

export function findBuiltInGifByUrl(url: string): LibraryGifItem | undefined {
  return TRENDING_GIF_LIBRARY.find((g) => g.url === url);
}

// ============================================================================
// STICKER CREATOR: SQUARE CROP + OPTIONAL BG REMOVAL -> 512x512 WebP
// ============================================================================

export async function exportCroppedStickerWebP(params: {
  imageSrc: string;
  zoom: number;
  offsetX: number; // -1..1
  offsetY: number; // -1..1
  removeBg: boolean;
  bgTolerance?: number;
}): Promise<{ dataBase64: string; mimeType: 'image/webp' | 'image/png'; previewUrl: string }> {
  const SIZE = 512;
  const img = await new Promise<HTMLImageElement>((resolve, reject) => {
    const el = new Image();
    el.crossOrigin = 'anonymous';
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error('Could not decode selected image.'));
    el.src = params.imageSrc;
  });

  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable.');

  ctx.clearRect(0, 0, SIZE, SIZE);

  const baseScale = Math.max(SIZE / img.naturalWidth, SIZE / img.naturalHeight);
  const scale = baseScale * Math.max(1, Math.min(3, params.zoom || 1));
  const drawW = img.naturalWidth * scale;
  const drawH = img.naturalHeight * scale;
  const maxShiftX = Math.max(0, (drawW - SIZE) / 2);
  const maxShiftY = Math.max(0, (drawH - SIZE) / 2);
  const dx = (SIZE - drawW) / 2 + (params.offsetX || 0) * maxShiftX;
  const dy = (SIZE - drawH) / 2 + (params.offsetY || 0) * maxShiftY;

  ctx.drawImage(img, dx, dy, drawW, drawH);

  // Optional lightweight edge flood-fill background removal (sampled from 4 corners)
  if (params.removeBg) {
    const imgData = ctx.getImageData(0, 0, SIZE, SIZE);
    const data = imgData.data;
    const tol = Math.max(12, Math.min(90, params.bgTolerance ?? 42));
    const corners = [
      0,
      (SIZE - 1) * 4,
      (SIZE - 1) * SIZE * 4,
      ((SIZE - 1) * SIZE + (SIZE - 1)) * 4,
    ];
    let bgR = 0;
    let bgG = 0;
    let bgB = 0;
    let validCorners = 0;
    for (const c of corners) {
      if (data[c + 3] > 20) {
        bgR += data[c];
        bgG += data[c + 1];
        bgB += data[c + 2];
        validCorners++;
      }
    }
    if (validCorners > 0) {
      bgR /= validCorners;
      bgG /= validCorners;
      bgB /= validCorners;

      const visited = new Uint8Array(SIZE * SIZE);
      const queue = new Int32Array(SIZE * SIZE);
      let head = 0;
      let tail = 0;

      const enqueueIfMatch = (x: number, y: number) => {
        if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
        const p = y * SIZE + x;
        if (visited[p]) return;
        const off = p * 4;
        if (data[off + 3] === 0) {
          visited[p] = 1;
          queue[tail++] = p;
          return;
        }
        const dr = Math.abs(data[off] - bgR);
        const dg = Math.abs(data[off + 1] - bgG);
        const db = Math.abs(data[off + 2] - bgB);
        if (dr <= tol && dg <= tol && db <= tol) {
          visited[p] = 1;
          queue[tail++] = p;
        }
      };

      for (let x = 0; x < SIZE; x++) {
        enqueueIfMatch(x, 0);
        enqueueIfMatch(x, SIZE - 1);
      }
      for (let y = 0; y < SIZE; y++) {
        enqueueIfMatch(0, y);
        enqueueIfMatch(SIZE - 1, y);
      }

      while (head < tail) {
        const p = queue[head++];
        const off = p * 4;
        data[off + 3] = 0;
        const x = p % SIZE;
        const y = (p - x) / SIZE;
        enqueueIfMatch(x + 1, y);
        enqueueIfMatch(x - 1, y);
        enqueueIfMatch(x, y + 1);
        enqueueIfMatch(x, y - 1);
      }
      ctx.putImageData(imgData, 0, 0);
    }
  }

  let dataUrl = canvas.toDataURL('image/webp', 0.9);
  let mimeType: 'image/webp' | 'image/png' = 'image/webp';
  if (!dataUrl.startsWith('data:image/webp')) {
    dataUrl = canvas.toDataURL('image/png');
    mimeType = 'image/png';
  }
  const dataBase64 = dataUrl.includes(',') ? dataUrl.slice(dataUrl.indexOf(',') + 1) : dataUrl;
  return { dataBase64, mimeType, previewUrl: dataUrl };
}

// ============================================================================
// SERVER API CLIENT (/api/stickers)
// ============================================================================

async function getBearerHeaders(): Promise<Record<string, string>> {
  const u = auth.currentUser;
  if (!u) throw new Error('Please sign in first.');
  const token = await u.getIdToken();
  return {
    'Content-Type': 'application/json',
    Authorization: `Bearer ${token}`,
  };
}

function hydrateItem(raw: any): UserStickerItem {
  let payload: CrewGifPayload | null = null;
  if (raw.payload_json && typeof raw.payload_json === 'string') {
    try {
      payload = JSON.parse(raw.payload_json);
    } catch {
      payload = null;
    }
  } else if (raw.payload && typeof raw.payload === 'object') {
    payload = raw.payload;
  }
  return {
    id: String(raw.id || ''),
    user_id: String(raw.user_id || ''),
    type: raw.type === 'gif' ? 'gif' : 'sticker',
    source: (raw.source || 'saved') as UserStickerSource,
    url: String(raw.url || ''),
    name: String(raw.name || ''),
    payload_json: typeof raw.payload_json === 'string' ? raw.payload_json : '',
    payload,
    r2_key: typeof raw.r2_key === 'string' ? raw.r2_key : '',
    is_favorite: Boolean(raw.is_favorite),
    last_used_at: Number(raw.last_used_at || 0),
    created_at: Number(raw.created_at || Date.now()),
  };
}

export interface FetchUserStickersResult {
  items: UserStickerItem[];
  recent: UserStickerItem[];
  favorites: UserStickerItem[];
  count: number;
  limit: number;
  isPlus: boolean;
}

export async function fetchUserStickers(): Promise<FetchUserStickersResult> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/stickers', { method: 'GET', headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Could not load your stickers.');
  }
  const items: UserStickerItem[] = Array.isArray(data.items) ? data.items.map(hydrateItem) : [];
  const recent: UserStickerItem[] = Array.isArray(data.recent)
    ? data.recent.map(hydrateItem)
    : items
        .filter((i) => i.last_used_at > 0)
        .sort((a, b) => b.last_used_at - a.last_used_at)
        .slice(0, MAX_RECENT_ITEMS);
  const favorites = items.filter((i) => i.is_favorite);
  return {
    items,
    recent,
    favorites,
    count: Number(data.count ?? items.length),
    limit: Number(data.limit ?? MAX_USER_STICKERS),
    isPlus: Boolean(data.isPlus),
  };
}

export async function saveUserStickerRecord(params: {
  type: UserStickerType;
  source: UserStickerSource;
  url?: string;
  name?: string;
  payload?: CrewGifPayload | null;
  dataBase64?: string;
  mimeType?: string;
  is_favorite?: boolean;
  markUsed?: boolean;
}): Promise<UserStickerItem> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/stickers', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.item) {
    const err = new Error(data?.error || 'Could not save sticker.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = data?.code;
    err.status = res.status;
    throw err;
  }
  return hydrateItem(data.item);
}

export async function updateUserStickerRecord(
  id: string,
  patch: { is_favorite?: boolean; markUsed?: boolean }
): Promise<UserStickerItem> {
  const headers = await getBearerHeaders();
  const res = await fetch(`/api/stickers/${encodeURIComponent(id)}`, {
    method: 'PATCH',
    headers,
    body: JSON.stringify(patch),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.item) {
    throw new Error(data?.error || 'Could not update sticker.');
  }
  return hydrateItem(data.item);
}

export async function deleteUserStickerRecord(id: string): Promise<void> {
  const headers = await getBearerHeaders();
  const res = await fetch(`/api/stickers/${encodeURIComponent(id)}`, {
    method: 'DELETE',
    headers,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Could not remove sticker.');
  }
}

export async function reportLibraryMediaItem(params: {
  itemId: string;
  type: UserStickerType;
  reason?: string;
}): Promise<void> {
  const headers = await getBearerHeaders();
  const res = await fetch('/api/stickers/report', {
    method: 'POST',
    headers,
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Could not submit report.');
  }
}

export async function fileToBase64String(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.includes(',') ? str.slice(str.indexOf(',') + 1) : str);
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}
