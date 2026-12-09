import { getDocument } from 'unpdf/pdfjs';
import { ATTACHMENT_LIMIT, cleanSourceText, MAX_PDF_PAGES, MAX_SOURCE_CHARS, type SourceAttachment } from './assistantTools';

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<{ buffer: ArrayBuffer; title: string }>) => void) | null;
  postMessage: (message: { type: "boardly:pdf-result"; ok: true; source: SourceAttachment } | { type: "boardly:pdf-result"; ok: false; error: string }) => void;
};

scope.onmessage = async ({ data }) => {
  if (!(data?.buffer instanceof ArrayBuffer) || data.buffer.byteLength > ATTACHMENT_LIMIT) {
    scope.postMessage({ type: "boardly:pdf-result", ok: false, error: 'Choose a PDF no larger than 10 MB.' });
    return;
  }
  try {
    // No remote font URLs, OCR, or document actions. The parser only gets the supplied bytes.
    const loadingTask = getDocument({
      data: new Uint8Array(data.buffer),
      enableXfa: false, useSystemFonts: false, disableFontFace: true,
      useWasm: false, stopAtErrors: true,
    });
    const document = await loadingTask.promise;
    try {
      const pages: SourceAttachment['pages'] = [];
      let remaining = MAX_SOURCE_CHARS;
      let truncated = document.numPages > MAX_PDF_PAGES;
      for (let number = 1; number <= Math.min(document.numPages, MAX_PDF_PAGES); number++) {
        if (remaining <= 0) { truncated = true; break; }
        const page = await document.getPage(number);
        try {
          const contents = await page.getTextContent();
          const text = cleanSourceText(contents.items.map((item) => 'str' in item ? item.str + (item.hasEOL ? '\n' : ' ') : '').join(''));
          if (!text) continue;
          const excerpt = text.slice(0, remaining);
          if (excerpt.length < text.length) truncated = true;
          pages.push({ page: number, text: excerpt });
          remaining -= excerpt.length;
        } finally { page.cleanup(); }
      }
      if (pages.length === 0) {
        scope.postMessage({ type: "boardly:pdf-result", ok: false, error: 'No selectable text was found in the first 30 pages. Scanned PDFs need OCR, which this tool does not perform.' });
      } else {
        scope.postMessage({ type: "boardly:pdf-result", ok: true, source: { title: data.title.slice(0, 140), kind: 'pdf', totalPages: document.numPages, pages, truncated } });
      }
    } finally { await loadingTask.destroy(); }
  } catch {
    scope.postMessage({ type: "boardly:pdf-result", ok: false, error: 'This PDF could not be read locally. It may be damaged, password-protected, or unsupported.' });
  }
};
