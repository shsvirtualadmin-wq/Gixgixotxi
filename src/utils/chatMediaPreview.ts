export type MediaPreviewKind =
  | 'image'
  | 'photo'
  | 'gif'
  | 'sticker'
  | 'voice'
  | 'audio'
  | 'video'
  | 'file'
  | 'document';

export interface FormatChatPreviewInput {
  text?: string | null;
  mediaKind?: MediaPreviewKind | null;
  fileName?: string | null;
  isMine?: boolean;
  isOwnMessage?: boolean;
}

const MEDIA_EXT_RE = /\.(?:jpe?g|png|webp|gif|heic|heif|bmp|svg|avif|mp4|mov|webm|m4v|mkv|mp3|wav|ogg|m4a|opus|aac)(?:\?.*)?$/i;
const SLUG_FILENAME_RE = /^[a-z0-9._-]{6,}$/i;
const MEDIA_PREFIX_RE = /^(?:📷\s*Photo|🎞\s*GIF|🏷\s*Sticker|🎤\s*Voice message|🎥\s*Video|📎\s*(?:File|Document))\s*(?:[·:-]\s*(.*))?$/i;

/**
 * Returns true if a string looks like an auto-generated or raw media filename
 * (e.g. ends in .jpg/.png/.webp/.gif/.heic/.mp4, or has no spaces and only
 * dashes/underscores/digits/letters typical of downloaded filenames).
 */
export function looksLikeMediaFileName(raw?: string | null): boolean {
  const clean = String(raw || '').trim();
  if (!clean) return false;
  if (MEDIA_EXT_RE.test(clean)) return true;
  if (!/\s/.test(clean)) {
    // Truncated slug/filename ending with ellipsis like "wp10970182-luffy-and-zoro-desktop-wal..."
    const withoutEllipsis = clean.replace(/\.{2,}$|…+$/g, '');
    if (
      withoutEllipsis.length >= 6 &&
      SLUG_FILENAME_RE.test(withoutEllipsis) &&
      (/[-_]/.test(withoutEllipsis) || /\d{3,}/.test(withoutEllipsis))
    ) {
      return true;
    }
  }
  return false;
}

function labelForMediaKind(kind: MediaPreviewKind): string {
  switch (kind) {
    case 'image':
    case 'photo':
      return '📷 Photo';
    case 'gif':
      return '🎞 GIF';
    case 'sticker':
      return '🏷 Sticker';
    case 'voice':
    case 'audio':
      return '🎤 Voice message';
    case 'video':
      return '🎥 Video';
    case 'file':
    case 'document':
      return '📎 Document';
    default:
      return '📷 Photo';
  }
}

/**
 * Cleans a media caption for display inside a chat bubble.
 * If the stored caption looks like a raw filename, returns an empty string.
 */
export function getCleanMediaBubbleCaption(
  rawText?: string | null,
  mediaKind?: MediaPreviewKind | null
): string {
  const clean = String(rawText || '').trim();
  if (!clean) return '';

  if (mediaKind === 'file' || mediaKind === 'document') {
    return clean;
  }

  // Strip redundant media prefix if previously baked into message text
  const prefixMatch = clean.match(MEDIA_PREFIX_RE);
  if (prefixMatch) {
    const remainder = String(prefixMatch[1] || '').trim();
    if (!remainder || looksLikeMediaFileName(remainder)) return '';
    return remainder;
  }

  if (looksLikeMediaFileName(clean)) {
    return '';
  }

  return clean;
}

/**
 * Formats a clean chat/crew/notification/reply preview string without leaking raw media filenames.
 */
export function formatChatPreview(input: FormatChatPreviewInput): string {
  const { text, mediaKind, fileName, isMine, isOwnMessage } = input || {};
  const prefix = isMine || isOwnMessage ? 'You: ' : '';
  const raw = String(text || '').trim();

  if (mediaKind) {
    const label = labelForMediaKind(mediaKind);
    if (mediaKind === 'file' || mediaKind === 'document') {
      const docName = String(fileName || raw || '').trim();
      return docName ? `${prefix}${label} · ${docName}` : `${prefix}${label}`;
    }
    const cleanCaption = getCleanMediaBubbleCaption(raw, mediaKind);
    return cleanCaption ? `${prefix}${label} · ${cleanCaption}` : `${prefix}${label}`;
  }

  if (!raw) return '';

  // Handle legacy stored preview strings like "📷 Photo · wp10970182-luffy-and-zoro-desktop-wal..."
  const prefixMatch = raw.match(MEDIA_PREFIX_RE);
  if (prefixMatch) {
    const lower = raw.toLowerCase();
    let baseLabel = '📷 Photo';
    let isDoc = false;
    if (lower.startsWith('🎞')) baseLabel = '🎞 GIF';
    else if (lower.startsWith('🏷')) baseLabel = '🏷 Sticker';
    else if (lower.startsWith('🎤')) baseLabel = '🎤 Voice message';
    else if (lower.startsWith('🎥')) baseLabel = '🎥 Video';
    else if (lower.startsWith('📎')) {
      baseLabel = '📎 Document';
      isDoc = true;
    }

    const remainder = String(prefixMatch[1] || '').trim();
    if (!remainder) return `${prefix}${baseLabel}`;
    if (!isDoc && looksLikeMediaFileName(remainder)) {
      return `${prefix}${baseLabel}`;
    }
    return `${prefix}${baseLabel} · ${remainder}`;
  }

  // Bare image/video filename stored as text
  if (MEDIA_EXT_RE.test(raw) && !/\s/.test(raw)) {
    if (/\.(?:mp4|mov|webm|m4v|mkv)(?:\?.*)?$/i.test(raw)) {
      return `${prefix}🎥 Video`;
    }
    if (/\.(?:mp3|wav|ogg|m4a|opus|aac)(?:\?.*)?$/i.test(raw)) {
      return `${prefix}🎤 Voice message`;
    }
    if (/\.gif(?:\?.*)?$/i.test(raw)) {
      return `${prefix}🎞 GIF`;
    }
    return `${prefix}📷 Photo`;
  }

  return `${prefix}${raw}`;
}
