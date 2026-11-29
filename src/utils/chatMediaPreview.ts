export type MediaPreviewKind = 'image' | 'gif' | 'sticker' | 'voice' | 'video' | 'file' | 'text';

const MEDIA_EXT_REGEX =
  /\.(jpe?g|png|webp|gif|heic|heif|avif|bmp|tiff?|mp4|mov|webm|m4v|3gp|mkv|avi|m4a|mp3|ogg|wav|opus|aac)(\.{3}|…)?$/i;

const ONLY_SEPARATORS_DIGITS_REGEX = /^[-_0-9.]+$/;

const FILENAME_SLUG_WITH_DIGITS_REGEX = /^[a-z0-9._-]+(\.{3}|…)?$/i;

/**
 * Detects if a caption string looks like an auto-generated or raw media file name
 * (e.g. "IMG_20260401_1234.jpg", "wp10970182-luffy-and-zoro-desktop-wal...", "1234-5678").
 * Ordinary user-typed captions (with spaces or normal words) return false.
 */
export function isLikelyFileName(raw: string | null | undefined): boolean {
  const value = String(raw || '').trim();
  if (!value) return false;

  // Strip trailing ellipsis used when previews truncate long filenames
  const withoutEllipsis = value.replace(/(\.{3}|…)+$/, '').trim();
  if (!withoutEllipsis) return false;

  // 1. Ends with a known media extension (even if spaces exist, e.g. "My Photo 1.jpg")
  if (MEDIA_EXT_REGEX.test(value) || MEDIA_EXT_REGEX.test(withoutEllipsis)) {
    return true;
  }

  // Anything with whitespace that didn't end in a media extension is treated as a real caption
  if (/\s/.test(withoutEllipsis)) {
    return false;
  }

  // 2. Only dashes, underscores, dots, and digits (e.g. "10970182_01-02")
  if (ONLY_SEPARATORS_DIGITS_REGEX.test(withoutEllipsis)) {
    return true;
  }

  // 3. No spaces, filename-safe characters only, and matches common filename patterns:
  //    - contains dashes/underscores AND digits (e.g. "wp10970182-luffy-and-zoro", "IMG_20250401")
  //    - OR contains 2+ dashes/underscores (e.g. "luffy-and-zoro-desktop-wal")
  //    - OR contains a dot + extension-like suffix (e.g. "photo.jpeg" already caught above, or "img.2025")
  if (FILENAME_SLUG_WITH_DIGITS_REGEX.test(withoutEllipsis)) {
    const hasDashOrUnderscore = /[-_]/.test(withoutEllipsis);
    const hasDigit = /\d/.test(withoutEllipsis);
    const separatorCount = (withoutEllipsis.match(/[-_]/g) || []).length;
    if (hasDashOrUnderscore && (hasDigit || separatorCount >= 2)) {
      return true;
    }
    // Truncated single-token slug with ellipsis & separator (e.g. "desktop-wal...")
    if (hasDashOrUnderscore && /(\.{3}|…)$/.test(value)) {
      return true;
    }
  }

  return false;
}

const PREFIX_PATTERNS: Array<{ kind: MediaPreviewKind; regex: RegExp }> = [
  { kind: 'image', regex: /^(?:📷\s*)?(?:photo|image)(?:\s*[·•:\-—]\s*(.*))?$/i },
  { kind: 'gif', regex: /^(?:🎞️?\s*|✨\s*)?gif(?:\s*[·•:\-—]\s*(.*))?$/i },
  { kind: 'sticker', regex: /^(?:🏷️?\s*|🎨\s*)?sticker(?:\s*[·•:\-—]\s*(.*))?$/i },
  {
    kind: 'voice',
    regex: /^(?:🎤\s*)?(?:voice\s*message|voice\s*note|audio)(?:\s*\([^)]*\))?(?:\s*[·•:\-—]\s*(.*))?$/i,
  },
  { kind: 'video', regex: /^(?:🎥\s*|🎬\s*)?video(?:\s*[·•:\-—]\s*(.*))?$/i },
];

const DURATION_ONLY_REGEX = /^\(?\d{1,2}:\d{2}\)?$/;

export function detectLegacyMediaFromText(rawText: string | null | undefined): {
  kind: MediaPreviewKind;
  caption: string;
} {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return { kind: 'text', caption: '' };

  for (const { kind, regex } of PREFIX_PATTERNS) {
    const match = trimmed.match(regex);
    if (match) {
      let remainder = String(match[1] || '').trim();
      // Voice notes sometimes store "(0:05)" or "0:05" as synthetic text — treat as empty caption
      if (kind === 'voice' && DURATION_ONLY_REGEX.test(remainder)) {
        remainder = '';
      }
      return { kind, caption: remainder };
    }
  }

  return { kind: 'text', caption: trimmed };
}

export function getMediaLabel(kind: MediaPreviewKind): string {
  switch (kind) {
    case 'image':
      return '📷 Photo';
    case 'gif':
      return '🎞 GIF';
    case 'sticker':
      return '🏷 Sticker';
    case 'voice':
      return '🎤 Voice message';
    case 'video':
      return '🎥 Video';
    case 'file':
      return '📄 Document';
    default:
      return '';
  }
}

/**
 * Cleans a media caption. Returns empty string if no real user caption was typed
 * or if the string looks like a media filename (except for documents where filenames are allowed).
 */
export function sanitizeMediaCaption(
  rawCaption: string | null | undefined,
  kind: MediaPreviewKind = 'image'
): string {
  const trimmed = String(rawCaption || '').trim();
  if (!trimmed) return '';

  if (kind === 'file') {
    return trimmed;
  }

  // Strip redundant leading prefix like "📷 Photo · ..." if stored in older messages
  const detected = detectLegacyMediaFromText(trimmed);
  const candidate = detected.kind === kind ? detected.caption : trimmed;
  if (!candidate) return '';

  if (kind === 'voice' && DURATION_ONLY_REGEX.test(candidate)) {
    return '';
  }

  if (isLikelyFileName(candidate)) {
    return '';
  }

  return candidate;
}

export interface ChatPreviewInput {
  text?: string | null;
  media?: {
    kind?: string | null;
    name?: string | null;
    mimeType?: string | null;
    url?: string | null;
  } | null;
  gif?: unknown;
  sticker?: unknown;
  mediaKind?: MediaPreviewKind | null;
  isOwn?: boolean;
  fallback?: string;
}

function inferKindFromStructured(input: ChatPreviewInput): MediaPreviewKind | null {
  if (input.mediaKind && input.mediaKind !== 'text') return input.mediaKind;
  if (input.sticker) return 'sticker';
  if (input.gif) return 'gif';
  const k = String(input.media?.kind || '').toLowerCase();
  if (k === 'image' || k === 'photo') return 'image';
  if (k === 'gif') return 'gif';
  if (k === 'sticker') return 'sticker';
  if (k === 'voice' || k === 'audio') return 'voice';
  if (k === 'video') return 'video';
  if (k === 'file' || k === 'document' || k === 'pdf') return 'file';
  const mime = String(input.media?.mimeType || '').toLowerCase();
  if (mime.startsWith('image/gif')) return 'gif';
  if (mime.startsWith('image/')) return 'image';
  if (mime.startsWith('video/')) return 'video';
  if (mime.startsWith('audio/')) return 'voice';
  if (mime) return 'file';
  return null;
}

/**
 * Formats any message preview consistently for chat lists, crew lists, notifications,
 * and reply quotes. Strips raw media filenames on both new and legacy messages.
 * Preserves "You: " prefix when isOwn is true.
 */
export function formatChatPreview(input: ChatPreviewInput): string {
  const rawText = String(input.text || '').trim();

  // Strip any existing "You: " prefix before parsing so we don't double-prefix
  let hasExistingYouPrefix = false;
  let workingText = rawText;
  if (/^you:\s+/i.test(workingText)) {
    hasExistingYouPrefix = true;
    workingText = workingText.replace(/^you:\s+/i, '').trim();
  }

  const structuredKind = inferKindFromStructured(input);
  let effectiveKind: MediaPreviewKind = structuredKind || 'text';
  let caption = workingText;

  if (!structuredKind && workingText) {
    const legacy = detectLegacyMediaFromText(workingText);
    if (legacy.kind !== 'text') {
      effectiveKind = legacy.kind;
      caption = legacy.caption;
    }
  }

  let body = '';
  if (effectiveKind === 'file') {
    const docName = String(input.media?.name || caption || '').trim();
    body = docName ? `📄 ${docName}` : '📄 Document';
  } else if (effectiveKind !== 'text') {
    const label = getMediaLabel(effectiveKind);
    const cleanCaption = sanitizeMediaCaption(caption, effectiveKind);
    body = cleanCaption ? `${label} · ${cleanCaption}` : label;
  } else {
    body = workingText || input.fallback || '';
  }

  if (!body) return '';

  const shouldPrefixYou = input.isOwn === true || (input.isOwn === undefined && hasExistingYouPrefix);
  return shouldPrefixYou ? `You: ${body}` : body;
}

/**
 * Returns the clean caption to display inside a media message bubble (or empty string if none).
 * Ensures legacy messages whose text was "📷 Photo · wp10970182-..." render without filename noise.
 */
export function getCleanMediaBubbleCaption(
  text: string | null | undefined,
  kind: MediaPreviewKind
): string {
  if (kind === 'text' || kind === 'file') return String(text || '').trim();
  return sanitizeMediaCaption(text, kind);
}
