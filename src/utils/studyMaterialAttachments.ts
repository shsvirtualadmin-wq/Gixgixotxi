type AttachmentInput = {
  name?: string;
  type?: string;
  mimeType?: string;
  url?: string;
  downloadUrl?: string;
  r2Key?: string;
};

function hasUnsafeUrlChars(value: string): boolean {
  return Array.from(value).some((char) => char === '\\' || char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);
}

function safeDownloadUrl(value?: string): string | null {
  const url = value?.trim();
  if (!url || hasUnsafeUrlChars(url)) return null;
  if (url.startsWith('/api/') && !url.startsWith('/api//')) {
    return url.replace(/^\/api\/commons\/r2\//, '/api/r2/');
  }
  if (!url.startsWith('https://')) return null;
  try {
    const parsed = new URL(url);
    return parsed.username || parsed.password ? null : parsed.href;
  } catch {
    return null;
  }
}

export function getStudyMaterialDownloadUrl(file: AttachmentInput): string | null {
  const key = file.r2Key?.trim();
  if (key && /^(?:commons|posts)\//.test(key) && !hasUnsafeUrlChars(key)) {
    const parts = key.split('/');
    if (parts.every((part) => part.length > 0 && part !== '.' && part !== '..')) {
      return `/api/r2/${parts.map(encodeURIComponent).join('/')}`;
    }
  }
  return safeDownloadUrl(file.downloadUrl) ?? safeDownloadUrl(file.url);
}

export function getStudyMaterialFileKind(file: AttachmentInput): 'PDF' | 'IMG' | 'File' {
  const type = (file.mimeType || file.type || '').toLowerCase();
  const filename = [file.name, file.url, file.downloadUrl, file.r2Key].filter(Boolean).join(' ');
  if (type.includes('pdf') || /\.pdf(?:[?&#\s]|$)/i.test(filename)) return 'PDF';
  if (type.startsWith('image/') || /\.(?:png|jpe?g|webp|gif|svg)(?:[?&#\s]|$)/i.test(filename)) return 'IMG';
  return 'File';
}


/** Attachment-less title-only listings aren't usable notes, whatever their saved type. */
export function hasStudyMaterialContent(title: string, notes: string, attachmentCount: number): boolean {
  const normalize = (t: string) => t.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
  const content = normalize(notes);
  return attachmentCount > 0 || (Boolean(content) && content !== normalize(title));
}
