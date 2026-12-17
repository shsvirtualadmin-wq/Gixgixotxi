import mathFontUrl from '@/assets/pdf-math-sans.ttf?url';
import type { PdfExportProgress } from './testPdfExporter';
import type { D1FormulaChapterRow, D1FormulaItemRow } from '../constants/formulaVaultSeed';
import {
  getFormulaTopicAccent,
  normalizeFormulaRecord,
  sortNormalizedFormulas,
  type NormalizedFormulaRecord,
} from './formulaVaultDisplay';

export interface ExportFormulaSheetPdfOptions {
  /** Sheet heading shown on the cover (falls back to chapter title or subjectName). */
  title?: string;
  /** Optional chapter context for legacy callers. */
  chapter?: D1FormulaChapterRow;
  /** Subject label fallback when normalizing raw D1FormulaItemRow items. */
  subjectName?: string;
  /** Formulas to include (either pre-normalized records or raw D1 rows). */
  formulas: Array<NormalizedFormulaRecord | D1FormulaItemRow>;
  /** Include formula notes and #tags below each equation box. Defaults to true. */
  includeNotes?: boolean;
  studentName?: string;
  signal?: AbortSignal;
  /** Authorize the download after PDF rendering and serialization succeed. */
  beforeDownload?: () => Promise<void>;
  onProgress?: (progress: PdfExportProgress) => void;
}

export { latexToReadablePdfMath } from "./pdfMath";
import { latexToReadablePdfMath } from "./pdfMath";
import { BODI_PDF_MARK, BODI_PDF_WATERMARK, BODI_PRINT_PALETTE } from '../constants/bodiAssets.generated';

function isNormalizedRecord(
  item: NormalizedFormulaRecord | D1FormulaItemRow
): item is NormalizedFormulaRecord {
  return (
    typeof (item as NormalizedFormulaRecord).subject === 'string' &&
    typeof (item as NormalizedFormulaRecord).chapter === 'string' &&
    Array.isArray((item as NormalizedFormulaRecord).tags)
  );
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(x, y, w, h, radius);
  } else {
    ctx.moveTo(x + radius, y);
    ctx.lineTo(x + w - radius, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + radius);
    ctx.lineTo(x + w, y + h - radius);
    ctx.quadraticCurveTo(x + w, y + h, x + w - radius, y + h);
    ctx.lineTo(x + radius, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - radius);
    ctx.lineTo(x, y + radius);
    ctx.quadraticCurveTo(x, y, x + radius, y);
    ctx.closePath();
  }
}

/** Print a Boardly cover followed by a paginated set of formula reference cards. */
export async function exportFormulaSheetToPdf(options: ExportFormulaSheetPdfOptions): Promise<void> {
  const {
    chapter,
    subjectName,
    formulas,
    includeNotes = true,
    signal,
    onProgress,
    beforeDownload,
  } = options;

  if (signal?.aborted) {
    throw new Error('PDF export cancelled.');
  }
  if (!formulas || formulas.length === 0) {
    throw new Error('No formulas available to export.');
  }

  onProgress?.({
    current: 1,
    totalPages: Math.max(1, formulas.length),
    message: 'Preparing formula sheet PDF...',
  });

  // Normalize all rows into subject > chapter > topic > subtopic hierarchy
  const normalizedList: NormalizedFormulaRecord[] = formulas
    .map((item) =>
      isNormalizedRecord(item)
        ? item
        : normalizeFormulaRecord(item, {
            subjectName: subjectName || 'Formulas',
            chapterTitle: chapter?.title,
            chapterNo: chapter?.chapter_no,
          })
    )
    .sort(sortNormalizedFormulas);

  const sheetTitle = String(
    options.title ||
      (chapter ? chapter.title : '') ||
      subjectName ||
      normalizedList[0]?.topic ||
      'Formulas'
  ).trim();

  // Ensure the display font is ready before measuring text.
  if (typeof document !== 'undefined' && document.fonts?.load) {
    try {
      await Promise.all([
        document.fonts.load('700 32px "Plus Jakarta Sans"'),
        document.fonts.load('500 40px "Plus Jakarta Sans"'),
      ]);
    } catch {
      // Fallback fonts remain usable
    }
  }

  if (typeof FontFace !== 'undefined' && document.fonts) {
    const mathFace = await new FontFace('Boardly PDF Math', `url("${mathFontUrl}")`).load();
    document.fonts.add(mathFace);
  }

  const loadBrandImage = (src: string) => new Promise<HTMLImageElement>((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not load the embedded Boardly mark.'));
    image.src = src;
  });
  const [bodi, watermark] = await Promise.all([
    loadBrandImage(BODI_PDF_MARK), loadBrandImage(BODI_PDF_WATERMARK),
  ]);
  const drawBoardlyMark = (ctx: CanvasRenderingContext2D, x: number, y: number, width: number, faint = false) => {
    ctx.drawImage(faint ? watermark : bodi, x, y, width, width);
  };

  const W = 1588;
  const H = 2246;
  const Mg = 112;
  const contentW = W - 2 * Mg;
  const SG = '"Plus Jakarta Sans", "STIX Two Math", "Cambria Math", system-ui, sans-serif';
  const MATH = '"Boardly PDF Math", "STIX Two Math", "Cambria Math", system-ui, sans-serif';


  const pages: HTMLCanvasElement[] = [];
  let canvas!: HTMLCanvasElement;
  let g!: CanvasRenderingContext2D;
  let y = Mg;

  const RED = BODI_PRINT_PALETTE.deep;
  const INK = BODI_PRINT_PALETTE.ink;
  const MUTED = BODI_PRINT_PALETTE.muted;
  const pageEnd = H - Mg - 54;
  const rule = (at: number, color: string, thickness: number) => {
    g.fillStyle = color;
    g.fillRect(Mg, at, contentW, thickness);
  };

  const newPage = (cover = false) => {
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Unable to initialize canvas for PDF rendering.');
    g = ctx;
    g.fillStyle = '#ffffff';
    g.fillRect(0, 0, W, H);
    pages.push(canvas);
    y = Mg;
    if (cover) {
      rule(Mg, RED, 4);
    } else {
      const size = W * (98 / 210);
      drawBoardlyMark(g, (W - size) / 2, (H - size) / 2, size, true);
      g.font = `700 22px ${SG}`;
      g.fillStyle = INK;
      g.fillText('BOARDLY', Mg, Mg + 9);
      g.textAlign = 'right';
      g.fillStyle = MUTED;
      g.fillText('FORMULA VAULT', W - Mg, Mg + 9);
      g.textAlign = 'left';
      rule(Mg + 31, RED, 4);
      y = Mg + 70;
    }
  };

  const wrapText = (text: string, font: string, maxWidth: number): string[] => {
    g.font = font;
    const raw = String(text || '').trim();
    if (!raw) return [];
    const out: string[] = [];
    let line = '';
    const tokens = raw.split(/(?<=[\s,])/);
    for (const token of tokens) {
      if (g.measureText(line + token).width <= maxWidth) {
        line += token;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = token.trimStart();
      while (g.measureText(line).width > maxWidth && line.length > 1) {
        let cut = line.length;
        while (cut > 1 && g.measureText(line.slice(0, cut)).width > maxWidth) {
          cut--;
        }
        out.push(line.slice(0, cut));
        line = line.slice(cut);
      }
    }
    if (line.trim()) out.push(line.trimEnd());
    return out;
  };

  const uniqueSubjects = new Set(normalizedList.map((r) => r.subject));
  const multiSubject = uniqueSubjects.size > 1;
  const scope = multiSubject ? `${uniqueSubjects.size} subjects` :
    chapter?.title || subjectName || normalizedList[0].subject;
  newPage(true);
  drawBoardlyMark(g, Mg, Mg + 53, 112);
  g.fillStyle = RED;
  g.font = `700 30px ${SG}`;
  g.fillText('BOARDLY  /  FORMULA VAULT', Mg, Mg + 234);
  g.fillStyle = INK;
  const titleFont = `700 82px ${SG}`;
  const titleLines = wrapText(sheetTitle || 'Formulas', titleFont, contentW);
  let coverY = Mg + 374;
  for (const line of titleLines.slice(0, 5)) {
    g.fillText(line, Mg, coverY);
    coverY += 98;
  }
  rule(coverY - 37, '#dddde5', 2);
  g.fillStyle = RED;
  g.font = `700 25px ${SG}`;
  g.fillText('FORMULAS', Mg, coverY + 31);
  g.fillText('SCOPE', Mg + contentW * .31, coverY + 31);
  g.font = `500 44px ${SG}`;
  g.fillStyle = INK;
  g.fillText(String(normalizedList.length), Mg, coverY + 92);
  wrapText(scope, g.font, contentW * .67).slice(0, 4).forEach((line, idx) =>
    g.fillText(line, Mg + contentW * .31, coverY + 92 + idx * 53));
  rule(coverY + 295, '#dddde5', 2);
  g.fillStyle = MUTED;
  g.font = `400 24px ${SG}`;
  g.fillText('Reference sheet for personal study.', Mg, H - Mg - 120);

  newPage();
  let lastGroupKey = '';

  for (let idx = 0; idx < normalizedList.length; idx++) {
    if (signal?.aborted) {
      throw new Error('PDF export cancelled.');
    }
    if (idx % 12 === 0) {
      onProgress?.({
        current: idx + 1,
        totalPages: normalizedList.length,
        message: `Drawing formula ${idx + 1} of ${normalizedList.length}...`,
      });
    }

    const r = normalizedList[idx];
    const col = getFormulaTopicAccent(r.topic);
    const groupKey = `${r.subject}|${r.topic}|${r.subtopic}`;

    const readableMath = latexToReadablePdfMath(r.formula_latex) || r.plain_text || r.formula_latex;
    const mathFontSize = readableMath.length > 90 ? 32 : readableMath.length > 60 ? 36 : 40;
    const mathFont = `400 ${mathFontSize}px ${MATH}`;
    const mathLineH = mathFontSize + 16;

    const titleWrapped = wrapText(r.title, `700 31px ${SG}`, contentW - 84);
    const formulaLines = wrapText(readableMath, mathFont, contentW - 108);
    const noteLines =
      includeNotes && r.note ? wrapText(r.note, `400 25px ${SG}`, contentW - 76) : [];
    const tagText =
      includeNotes && r.tags.length > 0 ? r.tags.map((t) => `#${t}`).join('   ') : '';
    const tagLines = tagText ? wrapText(tagText, `500 22px ${SG}`, contentW - 76) : [];

    const titleH = Math.max(1, titleWrapped.length) * 38;
    const formulaBoxH = Math.max(1, formulaLines.length) * mathLineH + 34;
    const noteH = noteLines.length > 0 ? noteLines.length * 34 + 16 : 0;
    const tagsH = tagLines.length > 0 ? tagLines.length * 30 + 12 : 0;
    const cardH = 32 + titleH + 18 + formulaBoxH + noteH + tagsH + 26;

    if (cardH > pageEnd - (Mg + 70) - 62) {
      if (y > Mg + 70) newPage();
      const blocks: Array<{ lines: string[]; font: string; color: string; lineH: number }> = [
        { lines: titleWrapped, font: `700 31px ${SG}`, color: INK, lineH: 38 },
        { lines: formulaLines, font: mathFont, color: INK, lineH: mathLineH },
        { lines: noteLines, font: `400 25px ${SG}`, color: MUTED, lineH: 34 },
        { lines: tagLines, font: `500 22px ${SG}`, color: MUTED, lineH: 30 },
      ];
      for (const block of blocks) {
        for (const line of block.lines) {
          if (signal?.aborted) throw new Error('PDF export cancelled.');
          if (y + block.lineH > pageEnd) newPage();
          g.font = block.font;
          g.fillStyle = block.color;
          g.fillText(line, Mg + 12, y + block.lineH * .8);
          y += block.lineH;
        }
        if (block.lines.length) y += 18;
      }
      lastGroupKey = '';
      continue;
    }

    const groupHeaderH = groupKey !== lastGroupKey ? 62 : 0;
    if (y + cardH + groupHeaderH > pageEnd) {
      newPage();
      // Always re-draw section label at top of a fresh page for orientation
      lastGroupKey = '';
    }

    if (groupKey !== lastGroupKey) {
      const labelParts: string[] = [];
      if (multiSubject) labelParts.push(r.subject);
      labelParts.push(r.topic);
      if (r.subtopic && r.subtopic !== 'General') labelParts.push(r.subtopic);

      g.fillStyle = col;
      g.font = `700 25px ${SG}`;
      g.fillText(labelParts.join(' · ').toUpperCase(), Mg, y + 22, contentW);
      y += 56;
      lastGroupKey = groupKey;
    }

    // Outer rounded white card
    g.strokeStyle = '#e1e1dd';
    g.lineWidth = 2;
    drawRoundedRectPath(g, Mg, y, contentW, cardH, 16);
    g.stroke();

    // Coloured left accent pill
    g.fillStyle = col;
    drawRoundedRectPath(g, Mg, y + 24, 9, Math.max(24, cardH - 48), 5);
    g.fill();

    // Formula title
    g.fillStyle = '#111111';
    g.font = `700 31px ${SG}`;
    let ty = y + 52;
    titleWrapped.forEach((line) => {
      g.fillText(line, Mg + 38, ty);
      ty += 38;
    });

    // Tinted graph-paper formula box
    const fxX = Mg + 38;
    const fxY = y + 32 + titleH + 14;
    const fxW = contentW - 76;

    g.save();
    drawRoundedRectPath(g, fxX, fxY, fxW, formulaBoxH, 18);
    g.fillStyle = `${col}16`;
    g.fill();
    g.clip();

    g.restore();

    // Accent border on formula box
    g.strokeStyle = col;
    g.lineWidth = 2;
    drawRoundedRectPath(g, fxX, fxY, fxW, formulaBoxH, 18);
    g.stroke();

    // Centered math text
    g.fillStyle = '#111111';
    g.font = mathFont;
    g.textAlign = 'center';
    const firstMathY = fxY + 17 + mathFontSize;
    formulaLines.forEach((line, lineIdx) => {
      g.fillText(line.trim(), W / 2, firstMathY + lineIdx * mathLineH);
    });
    g.textAlign = 'left';

    let belowY = fxY + formulaBoxH + 36;
    if (noteLines.length > 0) {
      g.fillStyle = '#5f5f5a';
      g.font = `400 25px ${SG}`;
      noteLines.forEach((line) => {
        g.fillText(line, Mg + 38, belowY);
        belowY += 34;
      });
    }

    if (tagLines.length > 0) {
      if (noteLines.length > 0) belowY += 4;
      g.fillStyle = '#767670';
      g.font = `500 22px ${SG}`;
      tagLines.forEach((line) => {
        g.fillText(line, Mg + 38, belowY);
        belowY += 30;
      });
    }

    y += cardH + 22;
  }

  // Stamp footer on every page
  pages.forEach((pageCanvas, pageIdx) => {
    const ctx = pageCanvas.getContext('2d');
    if (!ctx) return;
    ctx.strokeStyle = '#e1e1dd';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(Mg, H - 96);
    ctx.lineTo(W - Mg, H - 96);
    ctx.stroke();

    ctx.fillStyle = '#5f5f5a';
    ctx.font = `500 25px ${SG}`;
    ctx.textAlign = 'left';
    ctx.fillText('Boardly · boardly.cfd/formulas', Mg, H - 56);
    ctx.textAlign = 'right';
    ctx.fillText(`Page ${pageIdx + 1} of ${pages.length}`, W - Mg, H - 56);
    ctx.textAlign = 'left';
  });

  onProgress?.({
    current: normalizedList.length,
    totalPages: normalizedList.length,
    message: 'Finalizing PDF download...',
  });

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: 'a4',
    compress: true,
  });

  doc.setDocumentProperties({
    title: `Boardly Formulas - ${sheetTitle}`,
    subject: `${sheetTitle} (${normalizedList.length} Formulas)`,
    author: 'Boardly',
    creator: 'Boardly (boardly.cfd/formulas)',
  });

  pages.forEach((pageCanvas, idx) => {
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    if (idx > 0) doc.addPage();
    doc.addImage(pageCanvas.toDataURL('image/jpeg', 0.92), 'JPEG', 0, 0, 595.28, 841.89);
  });

  const safeSlug = sheetTitle
    .replace(/[^\w]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'Formulas';
  const blob = doc.output('blob');
  const url = URL.createObjectURL(blob);
  try {
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    await beforeDownload?.();
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    const link = document.createElement('a');
    link.href = url;
    link.download = `Boardly-${safeSlug}.pdf`;
    document.body.appendChild(link);
    try {
      link.click();
    } finally {
      link.remove();
    }
  } finally {
    // Let browsers begin reading the blob before releasing its URL.
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  }
}
