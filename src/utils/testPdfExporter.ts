import { arenaDisplayMarks } from '@/utils/arenaDisplayMarks';
import type { jsPDF as JsPDFInstance } from 'jspdf';
import { formatSubjectName } from '@/constants/taxonomy';
import {
  getMyTestAttemptForTest,
  type AmbassadorTestAttempt,
  type GradedAttemptQuestion,
} from '@/services/ambassadorTestService';
import type { AttemptQuestion } from '@/types/index';
import { convertAsciiMathToLatex } from '@/lib/math';
import { latexToReadablePdfMath } from './pdfMath';
import { drawUniversityPaperCover, drawUniversityPaperCoverPageNumber } from './universityPaperCover';
import mathFontUrl from '@/assets/pdf-math-sans.ttf?url';
import { BODI_PDF_MARK, BODI_PDF_WATERMARK, BODI_PRINT_PALETTE } from '../constants/bodiAssets.generated';

export interface PdfExportProgress {
  current: number;
  totalPages: number;
  message: string;
}

export interface ExportPdfOptions {
  title: string;
  university?: string;
  markingScheme?: string;
  durationMinutes?: number;
  studentName?: string;
  studentEmail?: string;
  questions: AttemptQuestion[];
  includeAnswerKey?: boolean;
  signal?: AbortSignal;
  onProgress?: (progress: PdfExportProgress) => void;
}

export interface ExportDrillResultPdfOptions {
  testId?: string;
  testTitle: string;
  subject: string;
  studentName: string;
  adminName?: string;
  isAdminAnswerKey?: boolean;
  date?: string;
  score: number;
  maxScore?: number;
  totalQuestions: number;
  percentage: number;
  timeTakenSeconds: number;
  gradedQuestions?: PdfGradedQuestion[];
  signal?: AbortSignal;
  onProgress?: (progress: PdfExportProgress) => void;
}

type PdfGradedQuestion = Omit<GradedAttemptQuestion, 'selectedIndex' | 'correctIndex'> & {
  selectedIndex: number | null;
  correctIndex?: number;
};

export function cleanMathForPdf(raw: string): string {
  return latexToReadablePdfMath(convertAsciiMathToLatex(String(raw || '').trim()));
}

export const PDF_MATH_FONT = 'BoardlyMath';
let mathFontData: Promise<string> | undefined;
export async function registerPdfMathFont(pdf: JsPDFInstance): Promise<void> {
  mathFontData ??= fetch(mathFontUrl).then(async (response) => {
    if (!response.ok) throw new Error('Could not load the PDF math font.');
    const bytes = new Uint8Array(await response.arrayBuffer());
    let binary = '';
    for (let i = 0; i < bytes.length; i += 8192) {
      binary += String.fromCharCode(...bytes.subarray(i, i + 8192));
    }
    return binary;
  }).catch((error) => {
    mathFontData = undefined;
    throw error;
  });
  pdf.addFileToVFS('BoardlyMath.ttf', await mathFontData);
  pdf.addFont('BoardlyMath.ttf', PDF_MATH_FONT, 'normal');
}

function validAnswerIndex(value: unknown, options: unknown): number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0 &&
    Array.isArray(options) && value < options.length && typeof options[value] === 'string' &&
    options[value].trim() ? value : -1;
}

// Fall back to a page-splittable layout if a card cannot fit on a fresh page.
function drawPaginatedText(
  pdf: JsPDFInstance,
  text: string,
  startY: number,
  endY: number,
  newPage: () => number,
  signal?: AbortSignal
): number {
  pdf.setFont(PDF_MATH_FONT, 'normal');
  pdf.setFontSize(7);
  const lines: string[] = pdf.splitTextToSize(text, 178);
  let y = startY;
  for (const line of lines) {
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    if (y + 4 > endY) y = newPage();
    pdf.setFont(PDF_MATH_FONT, 'normal');
    pdf.setFontSize(7);
    pdf.setTextColor(15, 23, 42);
    pdf.text(line, 15, y + 3);
    y += 3.4;
  }
  return y + 2;
}

/** Paints a single, faint Boardly mark behind a printable content page. */
function stampPageBackgroundWatermarks(doc: JsPDFInstance): void {
  const size = 98;
  const left = (doc.internal.pageSize.getWidth() - size) / 2;
  const top = (doc.internal.pageSize.getHeight() - size) / 2;
  doc.addImage(BODI_PDF_WATERMARK, 'PNG', left, top, size, size, 'bodi-watermark', 'FAST');
}

/** Serialize first; a failed render must not use a server quota slot. */
async function saveMeteredTestPdf(
  doc: JsPDFInstance,
  filename: string,
  scope: 'question-paper' | 'results-report' | 'answer-key',
  signal?: AbortSignal,
): Promise<void> {
  if (signal?.aborted) throw new Error('PDF export cancelled.');
  // These utilities also generate offline test fixtures in Node.
  if (typeof document === 'undefined') {
    doc.save(filename);
    return;
  }
  const blob = doc.output('blob');
  if (!(blob.size > 0)) throw new Error('The generated PDF is empty.');
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  anchor.style.display = 'none';
  try {
    const { consumeGeneratedPdfQuota } = await import('@/services/generatedPdfQuota');
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    document.body.appendChild(anchor);
    // The ledger commits just before the download. Once requested, complete the
    // download even if the surrounding view closes while approval is in flight.
    await consumeGeneratedPdfQuota(scope);
    anchor.click();
  } finally {
    anchor.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
  }
}

/** Renders vector reports and answer keys without changing how attempts are resolved. */
export async function exportDrillResultToPdf(options: ExportDrillResultPdfOptions): Promise<void> {
  const {
    testId,
    testTitle,
    subject,
    studentName,
    adminName,
    isAdminAnswerKey = false,
    date,
    score,
    maxScore,
    totalQuestions,
    percentage,
    timeTakenSeconds,
    gradedQuestions: passedQuestions,
    signal,
    onProgress,
  } = options;

  const timeoutId = setTimeout(() => {
    if (!signal?.aborted) {
      console.warn('[testPdfExporter] PDF generation timeout reached (60s).');
    }
  }, 60000);

  try {
    if (signal?.aborted) throw new Error('PDF export cancelled.');

    onProgress?.({
      current: 1,
      totalPages: 100,
      message: 'Preparing document layout and vector assets...',
    });

    let gradedQuestions = passedQuestions;
    if ((!gradedQuestions || gradedQuestions.length === 0) && testId) {
      try {
        const fetched = await getMyTestAttemptForTest(testId);
        gradedQuestions = fetched?.attempt?.gradedQuestions ?? fetched?.gradedQuestions;
      } catch (fetchErr) {
        console.warn('[testPdfExporter] Could not fetch attempt from API:', fetchErr);
      }
    }

    if (!gradedQuestions || gradedQuestions.length === 0) {
      throw new Error('No question data available for this drill attempt.');
    }

    const totalQCount = gradedQuestions.length;
    const OPT_LABELS = ['A', 'B', 'C', 'D'];
    const mins = Math.floor(Math.max(0, timeTakenSeconds || 0) / 60);
    const secs = Math.max(0, Math.round(timeTakenSeconds || 0)) % 60;
    const formattedTime = mins > 0 ? `${mins}m ${secs}s` : `${secs}s`;
    const formattedDate = date
      ? new Date(date).toLocaleDateString('en-GB')
      : new Date().toLocaleDateString('en-GB');

    // Aggregate statistics
    let correctCount = 0;
    let wrongCount = 0;
    let skippedCount = 0;

    const subjectGroups: Record<
      string,
      { total: number; correct: number; wrong: number; skipped: number }
    > = {};

    gradedQuestions.forEach((q) => {
      const selectedIdx = validAnswerIndex(q.selectedIndex, q.options);
      const correctIdx = validAnswerIndex(q.correctIndex, q.options);
      const isCorrect = q.isCorrect ?? (selectedIdx >= 0 && selectedIdx === correctIdx);

      if (selectedIdx < 0) {
        skippedCount++;
      } else if (isCorrect) {
        correctCount++;
      } else {
        wrongCount++;
      }

      const rawSub = (q as any).subject || (q as any).subjectSlug || subject || 'General';
      const subLabel = formatSubjectName(rawSub);

      if (!subjectGroups[subLabel]) {
        subjectGroups[subLabel] = { total: 0, correct: 0, wrong: 0, skipped: 0 };
      }
      subjectGroups[subLabel].total++;
      if (selectedIdx < 0) {
        subjectGroups[subLabel].skipped++;
      } else if (isCorrect) {
        subjectGroups[subLabel].correct++;
      } else {
        subjectGroups[subLabel].wrong++;
      }
    });

    const correctPct = totalQuestions > 0 ? Math.round((correctCount / totalQuestions) * 100) : 0;
    const wrongPct = totalQuestions > 0 ? Math.round((wrongCount / totalQuestions) * 100) : 0;
    const skippedPct = Math.max(0, 100 - correctPct - wrongPct);

    const isFullMock =
      /mock|mdcat|nums|etea|ecat/i.test(testTitle) || totalQuestions >= 60;
    const series = isAdminAnswerKey ? 'ANSWER KEY' : isFullMock ? 'FULL MOCK REPORT' : 'CHAPTER DRILL REPORT';

    // Initialize A4 PDF document (lazy-loaded jsPDF)
    const { jsPDF } = await import('jspdf');
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    await registerPdfMathFont(doc);
    doc.setDocumentProperties({
      title: isAdminAnswerKey
        ? `Boardly Arena Official Answer Key - ${testTitle}`
        : `Boardly Arena Verified Drill Report - ${testTitle}`,
      subject: isAdminAnswerKey
        ? `Official Answer Key for ${testTitle} (Admin: ${adminName || studentName})`
        : `Verified Drill Report for ${studentName}`,
      author: 'Boardly by SHS Virtual Academy',
      keywords: 'Boardly, Boardly Arena, FSC, MDCAT, MCQs, Verified Drill Report, Answer Key',
      creator: 'Boardly (boardly.cfd)',
    });

    const contentWidth = 186;
    const maxUsableY = 278;
    const bodyTop = 26;

    // The cover deliberately stays ink-light. The detailed grade and answer tables follow it.
    doc.setDrawColor(BODI_PRINT_PALETTE.deep);
    doc.setLineWidth(0.45);
    doc.line(15, 13, 195, 13);
    doc.addImage(BODI_PDF_MARK, 'PNG', 15, 16, 22, 22, 'bodi-mark', 'FAST');
    const coverLabel = (line: string, x: number, y: number) => {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9);
      doc.setTextColor(BODI_PRINT_PALETTE.deep);
      doc.text(line, x, y);
    };
    const coverText = (line: string, x: number, y: number, size = 12, width = 175) => {
      doc.setFont(PDF_MATH_FONT, 'normal');
      doc.setFontSize(size);
      doc.setTextColor(25, 25, 31);
      doc.text((doc.splitTextToSize(line, width) as string[])[0] || '', x, y);
    };
    const coverRule = (y: number) => {
      doc.setDrawColor(221, 221, 229);
      doc.setLineWidth(0.18);
      doc.line(15, y, 195, y);
    };
    coverLabel(`BOARDLY  /  ${series}`, 15, 53);
    doc.setFont(PDF_MATH_FONT, 'normal');
    doc.setFontSize(27);
    doc.setTextColor(25, 25, 31);
    const coverTitle = (doc.splitTextToSize(testTitle, 180) as string[]).slice(0, 4);
    coverTitle.forEach((line, index) => doc.text(line, 15, 70 + 12 * index));
    const coverY = 86 + 12 * (Math.max(1, coverTitle.length) - 1);
    coverText(formatSubjectName(subject || 'General'), 15, coverY);
    coverRule(coverY + 8);
    coverLabel('QUESTIONS', 15, coverY + 21);
    coverText(String(totalQuestions), 15, coverY + 29, 15);
    coverLabel(isAdminAnswerKey ? 'DATE' : 'SCORE', 80, coverY + 21);
    const marks = typeof maxScore === 'number' && Number.isFinite(maxScore) && maxScore > 0
      ? ` / ${maxScore}`
      : '';
    coverText(isAdminAnswerKey ? formattedDate : `${score}${marks} (${percentage}%)`, 80, coverY + 29, 15);
    coverRule(coverY + 37);
    coverLabel(isAdminAnswerKey ? 'AUTHORIZED ADMINISTRATOR' : 'STUDENT', 15, coverY + 50);
    coverText(isAdminAnswerKey ? (adminName || studentName || 'Administrator') : studentName, 15, coverY + 58);
    if (!isAdminAnswerKey) {
      coverLabel('TIME TAKEN  /  DATE', 15, coverY + 78);
      coverText(`${formattedTime}  /  ${formattedDate}`, 15, coverY + 86);
    }

    doc.addPage();
    stampPageBackgroundWatermarks(doc);
    let currentY = bodyTop;

    const summaryH = isAdminAnswerKey ? 10.5 : 13.5;
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(12, currentY, contentWidth, summaryH, 1.8, 1.8, 'S');

    if (isAdminAnswerKey) {
      // Admin Answer Key Strip: Admin Name, Total MCQs, Date, Subject Area
      const adminNameStr = String(adminName || studentName || 'Administrator').replace(/\s+/g, ' ').trim();
      const row1Baseline = currentY + 6.6;
      doc.setFontSize(6.6);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text('Admin:', 15, row1Baseline);
      doc.setTextColor(15, 23, 42);
      const singleLineAdmin = doc.splitTextToSize(adminNameStr, 50)[0] || adminNameStr;
      doc.text(singleLineAdmin, 26, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Total MCQs:', 80, row1Baseline);
      doc.setTextColor(15, 23, 42);
      doc.text(String(totalQuestions), 98, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Subject:', 115, row1Baseline);
      doc.setTextColor(15, 23, 42);
      const subFormatted = formatSubjectName(subject || 'General');
      doc.text(subFormatted, 128, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Date:', 160, row1Baseline);
      doc.setTextColor(15, 23, 42);
      doc.text(formattedDate, 170, row1Baseline);
    } else {
      // Row 1: Student Name, Score, Correct, Wrong, Skipped
      const row1Baseline = currentY + 4.8;
      doc.setFontSize(6.6);
      doc.setFont('helvetica', 'bold');
      doc.setTextColor(100, 116, 139);
      doc.text('Student:', 15, row1Baseline);
      doc.setTextColor(15, 23, 42);
      const cleanStudent = String(studentName || 'Student').replace(/\s+/g, ' ').trim();
      const singleLineStudent = doc.splitTextToSize(cleanStudent, 56)[0] || cleanStudent;
      doc.text(singleLineStudent, 25.5, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Score:', 84, row1Baseline);
      doc.setTextColor(15, 23, 42);
      const totalMarks = typeof maxScore === 'number' && Number.isFinite(maxScore) && maxScore > 0 ? ` / ${maxScore}` : '';
      doc.text(`${score}${totalMarks} (${percentage}%)`, 92.5, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Correct:', 126, row1Baseline);
      doc.setTextColor(21, 128, 61);
      doc.text(String(correctCount), 136, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Wrong:', 147, row1Baseline);
      doc.setTextColor(220, 38, 38);
      doc.text(String(wrongCount), 156, row1Baseline);

      doc.setTextColor(100, 116, 139);
      doc.text('Skipped:', 167, row1Baseline);
      doc.setTextColor(71, 85, 105);
      doc.text(String(skippedCount), 178, row1Baseline);

      // Row 2: Time & Date + Segmented Accuracy Bar
      const row2Baseline = currentY + 10.2;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(100, 116, 139);
      doc.text(`Time: ${formattedTime}   |   Date: ${formattedDate}`, 15, row2Baseline);

      const barX = 115;
      const barY = currentY + 8.1;
      const barW = 78;
      const barH = 2.5;

      doc.setFillColor(226, 232, 240);
      doc.roundedRect(barX, barY, barW, barH, 1, 1, 'F');

      const cW = (correctPct / 100) * barW;
      const wW = (wrongPct / 100) * barW;
      const sW = (skippedPct / 100) * barW;

      if (cW > 0) {
        doc.setFillColor(21, 128, 61);
        doc.rect(barX, barY, cW, barH, 'F');
      }
      if (wW > 0) {
        doc.setFillColor(220, 38, 38);
        doc.rect(barX + cW, barY, wW, barH, 'F');
      }
      if (sW > 0) {
        doc.setFillColor(148, 163, 184);
        doc.rect(barX + cW + wW, barY, sW, barH, 'F');
      }
    }

    currentY += summaryH + 2.0;

    // ==========================================
    // Page 1 Subject-Wise Breakdown Table
    // ==========================================
    const thH = 4.6;
    doc.setFillColor(241, 245, 249);
    doc.setDrawColor(203, 213, 225);
    doc.roundedRect(12, currentY, contentWidth, thH, 1, 1, 'FD');

    const thBaseline = currentY + thH / 2 + 0.75;
    doc.setFontSize(6);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(71, 85, 105);

    if (isAdminAnswerKey) {
      // Simplified table for Admin Answer Key: Subject Area and Total MCQs
      doc.text('SUBJECT AREA', 15, thBaseline);
      doc.text('TOTAL MCQS', 193, thBaseline, { align: 'right' });
    } else {
      doc.text('SUBJECT AREA', 15, thBaseline);
      doc.text('TOTAL MCQS', 75, thBaseline, { align: 'center' });
      doc.text('CORRECT', 105, thBaseline, { align: 'center' });
      doc.text('WRONG', 130, thBaseline, { align: 'center' });
      doc.text('SKIPPED', 155, thBaseline, { align: 'center' });
      doc.text('ACCURACY', 193, thBaseline, { align: 'right' });
    }

    currentY += thH;

    const rowH = 4.0;
    for (const [subName, stats] of Object.entries(subjectGroups)) {
      doc.setDrawColor(226, 232, 240);
      doc.line(12, currentY + rowH, 198, currentY + rowH);

      const trBaseline = currentY + rowH / 2 + 0.75;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.2);
      doc.setTextColor(30, 41, 59);
      doc.text(subName, 15, trBaseline);

      if (isAdminAnswerKey) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        doc.text(`${stats.total} MCQs`, 193, trBaseline, { align: 'right' });
      } else {
        const subAcc = stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;
        doc.text(String(stats.total), 75, trBaseline, { align: 'center' });

        doc.setTextColor(21, 128, 61);
        doc.setFont('helvetica', 'bold');
        doc.text(String(stats.correct), 105, trBaseline, { align: 'center' });

        doc.setTextColor(220, 38, 38);
        doc.text(String(stats.wrong), 130, trBaseline, { align: 'center' });

        doc.setTextColor(100, 116, 139);
        doc.setFont('helvetica', 'normal');
        doc.text(String(stats.skipped), 155, trBaseline, { align: 'center' });

        doc.setTextColor(15, 23, 42);
        doc.setFont('helvetica', 'bold');
        doc.text(`${subAcc}%`, 193, trBaseline, { align: 'right' });
      }

      currentY += rowH;
    }

    currentY += 2.5;

    // ==========================================
    // Compact Question Cards Layout (Vector, High Density, Unclipped Text)
    // ==========================================
    const CHUNK_SIZE = 5;

    for (let i = 0; i < totalQCount; i++) {
      if (signal?.aborted) throw new Error('PDF export cancelled.');

      if (i % CHUNK_SIZE === 0) {
        await new Promise((r) => setTimeout(r, 25));
        onProgress?.({
          current: i + 1,
          totalPages: totalQCount,
          message: isAdminAnswerKey
            ? `Formatting answer key question ${i + 1} of ${totalQCount}...`
            : `Formatting verified question ${i + 1} of ${totalQCount}...`,
        });
      }

      const q = gradedQuestions[i];
      const selectedIdx = validAnswerIndex(q.selectedIndex, q.options);
      const correctIdx = validAnswerIndex(q.correctIndex, q.options);
      const isCorrect = q.isCorrect ?? (selectedIdx >= 0 && selectedIdx === correctIdx);

      const statusLabel = isAdminAnswerKey ? 'ANSWER KEY' : selectedIdx < 0 ? 'UNANSWERED' : isCorrect ? 'CORRECT' : 'WRONG';
      const statusColor: [number, number, number] = isAdminAnswerKey
        ? [16, 185, 129] // Emerald for answer key
        : selectedIdx < 0
        ? [71, 85, 105]
        : isCorrect
        ? [21, 128, 61]
        : [220, 38, 38];

      const cleanStem = cleanMathForPdf(q.question || 'Question content unavailable');
      doc.setFont(PDF_MATH_FONT, 'normal');
      doc.setFontSize(6.8);
      const stemLineH = 2.65;
      const stemLines = doc.splitTextToSize(cleanStem, 178);
      const stemH = Math.max(2.8, stemLines.length * stemLineH);

      const opts = Array.isArray(q.options) ? q.options : [];
      const cleanOpts = opts.slice(0, 4).map((o) => cleanMathForPdf(String(o || '')));

      doc.setFontSize(6.0);
      const optLineH = 2.45;
      const opt0Lines = doc.splitTextToSize(cleanOpts[0] || '', 77);
      const opt1Lines = doc.splitTextToSize(cleanOpts[1] || '', 77);
      const opt2Lines = doc.splitTextToSize(cleanOpts[2] || '', 77);
      const opt3Lines = doc.splitTextToSize(cleanOpts[3] || '', 77);

      const row1MaxLines = Math.max(1, opt0Lines.length, opt1Lines.length);
      const row2MaxLines = Math.max(1, opt2Lines.length, opt3Lines.length);

      // Generous vertical padding inside option boxes so text never touches top or bottom border
      const row1H = row1MaxLines * optLineH + 1.85;
      const row2H = row2MaxLines * optLineH + 1.85;
      const optionsTotalH = row1H + row2H + 0.9;

      const selectedLetter = selectedIdx >= 0 ? OPT_LABELS[selectedIdx] || String(selectedIdx + 1) : 'Skipped';
      const correctLetter = correctIdx < 0 ? 'N/A' : OPT_LABELS[correctIdx] || String(correctIdx + 1);

      const cleanExp = cleanMathForPdf(
        q.explanation || 'No explanation available.'
      );
      doc.setFontSize(5.8);
      const expLineH = 2.4;
      const expLines = doc.splitTextToSize(cleanExp, 162);
      const expBoxH = Math.max(1, expLines.length) * expLineH + 1.7;

      // Total height of question card
      const headerRowH = 4.9;
      const answerStripH = 3.4;
      const cardHeight = headerRowH + stemH + 0.8 + optionsTotalH + answerStripH + expBoxH + 1.2;

      if (cardHeight > maxUsableY - 14 || opts.length > 4) {
        const rows = [
          `Q${i + 1}. [${statusLabel}] ${cleanStem}`,
          ...opts.map((option, index) => `(${OPT_LABELS[index] ?? index + 1}) ${cleanMathForPdf(option)}`),
          isAdminAnswerKey ? `Correct answer: ${correctLetter}` : `Your answer: ${selectedLetter} | Correct answer: ${correctLetter}`,
          `Explanation: ${cleanExp}`,
        ];
        currentY = drawPaginatedText(doc, rows.join('\n'), currentY, maxUsableY, () => {
          doc.addPage();
          stampPageBackgroundWatermarks(doc);
          return 14;
        }, signal);
        continue;
      }

      // Only start a new page if this question card would cross maxUsableY
      if (currentY + cardHeight > maxUsableY) {
        doc.addPage();
        stampPageBackgroundWatermarks(doc);
        currentY = 14.0; // Starts right below the single slim running header on Page 2+
      }

      // 1. Draw Card Outer Border
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.25);
      doc.roundedRect(12, currentY, contentWidth, cardHeight, 1.4, 1.4, 'S');

      // 2. Question Number & Status Badge
      const badgeW = isAdminAnswerKey ? 24.0 : 22.0;
      const badgeH = 4.0;
      const badgeX = isAdminAnswerKey ? 171.0 : 173.0;
      const badgeY = currentY + 0.85;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(7.2);
      doc.setTextColor(15, 23, 42);
      doc.text(`Q${i + 1}.`, 15, badgeY + badgeH / 2 + 0.85);

      doc.setFillColor(statusColor[0], statusColor[1], statusColor[2]);
      doc.roundedRect(badgeX, badgeY, badgeW, badgeH, 1.0, 1.0, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.6);
      doc.setTextColor(255, 255, 255);
      doc.text(statusLabel, badgeX + badgeW / 2, badgeY + badgeH / 2 + 0.68, {
        align: 'center',
      });

      // 3. Question Stem Text
      const stemTopY = currentY + headerRowH;
      doc.setFont(PDF_MATH_FONT, 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(15, 23, 42);
      doc.text(stemLines, 15, stemTopY + 2.0, { lineHeightFactor: 1.15 });

      // 4. 2x2 Options Grid
      const optY = stemTopY + stemH + 0.8;
      const col1X = 15;
      const col2X = 106;
      const optColW = 89;

      const drawOptionBox = (
        optIdx: number,
        x: number,
        y: number,
        h: number,
        lines: string[]
      ) => {
        const letter = OPT_LABELS[optIdx] || String(optIdx + 1);
        const isOptCorrect = optIdx === correctIdx;
        const isOptSelected = !isAdminAnswerKey && optIdx === selectedIdx;

        doc.setLineWidth(0.22);

        if (isOptCorrect) {
          doc.setFillColor(236, 253, 245); // light emerald tint
          doc.setDrawColor(16, 185, 129); // #10b981
          doc.roundedRect(x, y, optColW, h, 1.0, 1.0, 'FD');
          doc.setTextColor(6, 95, 70);
        } else if (isOptSelected) {
          doc.setFillColor(254, 242, 242); // light red tint
          doc.setDrawColor(239, 68, 68); // #ef4444
          doc.roundedRect(x, y, optColW, h, 1.0, 1.0, 'FD');
          doc.setTextColor(153, 27, 27);
        } else {
          doc.setDrawColor(203, 213, 225);
          doc.roundedRect(x, y, optColW, h, 1.0, 1.0, 'S');
          doc.setTextColor(30, 41, 59);
        }

        const nLines = Math.max(1, lines.length);
        const blockH = (nLines - 1) * optLineH;
        const firstLineBaseline = y + (h - blockH) / 2 + 0.68;

        doc.setFont('helvetica', 'bold');
        doc.setFontSize(6.0);
        doc.text(`(${letter})`, x + 2.2, firstLineBaseline);

        doc.setFont(PDF_MATH_FONT, 'normal');
        doc.text(lines, x + 8.0, firstLineBaseline, { lineHeightFactor: 1.16 });
      };

      drawOptionBox(0, col1X, optY, row1H, opt0Lines);
      drawOptionBox(1, col2X, optY, row1H, opt1Lines);
      drawOptionBox(2, col1X, optY + row1H + 0.9, row2H, opt2Lines);
      drawOptionBox(3, col2X, optY + row1H + 0.9, row2H, opt3Lines);

      // 5. Answer Strip
      const ansRowTop = optY + optionsTotalH;
      const ansBaseline = ansRowTop + 2.4;
      doc.setFontSize(6.0);

      if (isAdminAnswerKey) {
        // Answer Key Mode: No "Your Answer" or "UNANSWERED" label
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('Correct Answer:', 15, ansBaseline);

        doc.setTextColor(21, 128, 61);
        doc.text(`[ ${correctLetter} ]`, 32.5, ansBaseline);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100, 116, 139);
        doc.text(correctIdx < 0 ? '(Key unavailable)' : `(Option ${correctLetter} is the verified key)`, 40.5, ansBaseline);
      } else {
        // Student Mode: "Your Answer [ X ] | Correct Answer [ Y ]"
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('Your Answer:', 15, ansBaseline);

        if (selectedIdx < 0) {
          doc.setTextColor(71, 85, 105);
        } else if (isCorrect) {
          doc.setTextColor(21, 128, 61);
        } else {
          doc.setTextColor(220, 38, 38);
        }
        doc.text(`[ ${selectedLetter} ]`, 30.0, ansBaseline);

        doc.setFont('helvetica', 'normal');
        doc.setTextColor(148, 163, 184);
        doc.text('|', 44.5, ansBaseline);

        doc.setFont('helvetica', 'bold');
        doc.setTextColor(71, 85, 105);
        doc.text('Correct Answer:', 48.0, ansBaseline);

        doc.setTextColor(21, 128, 61);
        doc.text(`[ ${correctLetter} ]`, 65.5, ansBaseline);
      }

      // 6. Short Explanation Box
      const expY = ansRowTop + answerStripH;
      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.2);
      doc.roundedRect(15, expY, 180, expBoxH, 0.8, 0.8, 'S');

      doc.setFillColor(100, 116, 139);
      doc.rect(15, expY, 1.2, expBoxH, 'F');

      const nExpLines = Math.max(1, expLines.length);
      const expBlockH = (nExpLines - 1) * expLineH;
      const expFirstBaseline = expY + (expBoxH - expBlockH) / 2 + 0.66;

      doc.setFont('helvetica', 'bold');
      doc.setFontSize(5.8);
      doc.setTextColor(15, 23, 42);
      doc.text('Explanation:', 18, expFirstBaseline);

      doc.setFont(PDF_MATH_FONT, 'normal');
      doc.setTextColor(51, 65, 85);
      doc.text(expLines, 31.5, expFirstBaseline, { lineHeightFactor: 1.15 });

      currentY += cardHeight + 1.35;
    }

    // ==========================================
    // Final Page Copyright & Academic Verification Notice
    // ==========================================
    if (currentY + 12.5 > maxUsableY) {
      doc.addPage();
      stampPageBackgroundWatermarks(doc);
      currentY = bodyTop;
    }

    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.25);
    doc.roundedRect(12, currentY, contentWidth, 11.5, 1.5, 1.5, 'S');

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.2);
    doc.setTextColor(15, 23, 42);
    doc.text(
      isAdminAnswerKey
        ? 'OFFICIAL VERIFIED ANSWER KEY · BOARDLY ARENA'
        : 'OFFICIAL VERIFIED DRILL REPORT · BOARDLY ARENA',
      15,
      currentY + 3.8
    );

    const recipientLabel = isAdminAnswerKey ? (adminName || 'Authorized Administrator') : studentName;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(5.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `© ${new Date().getFullYear()} Boardly by SHS Virtual Academy (boardly.cfd). All rights reserved. Generated exclusively for ${recipientLabel} on ${formattedDate}.`,
      15,
      currentY + 7.1
    );
    doc.text(
      'For personal study use only. Commercial distribution, unauthorized copying, or online scraping is strictly prohibited.',
      15,
      currentY + 10.0
    );

    const totalPages = doc.getNumberOfPages();
    for (let page = 1; page <= totalPages; page++) {
      if (signal?.aborted) throw new Error('PDF export cancelled.');
      doc.setPage(page);
      if (page > 1) {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(8);
        doc.setTextColor(BODI_PRINT_PALETTE.deep);
        doc.text('BOARDLY  /  ARENA', 15, 15);
        doc.setFont(PDF_MATH_FONT, 'normal');
        doc.setFontSize(9);
        doc.setTextColor(25, 25, 31);
        doc.text(isAdminAnswerKey ? 'Answer key' : 'Test report', 195, 15, { align: 'right' });
        doc.setDrawColor(BODI_PRINT_PALETTE.deep);
        doc.setLineWidth(0.45);
        doc.line(15, 18, 195, 18);
      }

      doc.setDrawColor(221, 221, 229);
      doc.setLineWidth(0.18);
      doc.line(15, 283, 195, 283);
      doc.setFont(PDF_MATH_FONT, 'normal');
      doc.setFontSize(8);
      doc.setTextColor(25, 25, 31);
      doc.text('boardly.cfd', 15, 288);
      doc.text(`Page ${page} of ${totalPages}`, 195, 288, { align: 'right' });
    }

    onProgress?.({
      current: totalQCount,
      totalPages: totalQCount,
      message: 'Finalizing PDF download...',
    });

    const safeTitle = testTitle.replace(/[^a-zA-Z0-9_-]/g, '_');
    const filename = isAdminAnswerKey
      ? `Boardly_${safeTitle}_AnswerKey.pdf`
      : `Boardly_${safeTitle}_Report.pdf`;
    if (signal?.aborted) throw new Error('PDF export cancelled.');
    await saveMeteredTestPdf(doc, filename, isAdminAnswerKey ? 'answer-key' : 'results-report', signal);
  } finally {
    clearTimeout(timeoutId);
    if (typeof document !== 'undefined' && document.body) {
      document.body.style.overflow = '';
      document.body.style.pointerEvents = '';
      if (document.documentElement) {
        document.documentElement.style.overflow = '';
        document.documentElement.style.pointerEvents = '';
      }
    }
  }
}

/**
 * Downloads a Grand Line test result PDF by its test ID.
 * Supports downloading student attempt reports or official admin answer keys.
 */
export async function downloadDrillResultPdfByTestId(
  testId: string,
  fallbackAttempt?: AmbassadorTestAttempt,
  studentFallbackName?: string,
  onProgress?: (progress: PdfExportProgress) => void,
  signal?: AbortSignal,
  preferAnswerKey?: boolean
): Promise<void> {
  let attemptResult: {
    attempt: AmbassadorTestAttempt | null;
    test: any;
    gradedQuestions?: PdfGradedQuestion[];
    isAdminAnswerKey?: boolean;
    isAdmin?: boolean;
  } | null = null;

  try {
    attemptResult = await getMyTestAttemptForTest(testId, preferAnswerKey === true);
  } catch (err) {
    if (preferAnswerKey) throw err;
    console.warn('[testPdfExporter] getMyTestAttemptForTest note:', err);
  }

  const isAnswerKey = preferAnswerKey === true && attemptResult?.isAdminAnswerKey === true;
  if (preferAnswerKey && !isAnswerKey) {
    throw new Error('The official answer key is only available to authorized admins.');
  }

  const resolvedAttempt = isAnswerKey ? null : attemptResult?.attempt || fallbackAttempt;

  if (!resolvedAttempt && !isAnswerKey) {
    throw new Error('No verified attempt found for this drill. Please take the drill first.');
  }

  const resolvedQuestions: PdfGradedQuestion[] =
    Array.isArray(attemptResult?.gradedQuestions) && attemptResult.gradedQuestions.length > 0
      ? attemptResult.gradedQuestions
      : Array.isArray(resolvedAttempt?.gradedQuestions) && resolvedAttempt.gradedQuestions.length > 0
      ? resolvedAttempt.gradedQuestions
      : (isAnswerKey ? attemptResult?.test?.questions || [] : []).map((q: any, idx: number) => ({
          id: q.id || `q_${idx}`,
          position: typeof q.position === 'number' ? q.position : idx,
          question: q.question,
          options: q.options,
          selectedIndex: null,
          correctIndex: q.correctIndex,
          isCorrect: isAnswerKey ? true : false,
          explanation: q.explanation,
        }));

  const testTitle =
    resolvedAttempt?.testTitle ||
    attemptResult?.test?.title ||
    'Boardly Arena Drill';
  const subject =
    resolvedAttempt?.subject ||
    attemptResult?.test?.subject ||
    'General';

  const userDisplayName =
    resolvedAttempt?.userName ||
    resolvedAttempt?.studentName ||
    studentFallbackName ||
    'Student';

  const adminName =
    attemptResult?.test?.adminName ||
    studentFallbackName ||
    'Administrator';

  const marked = arenaDisplayMarks(testTitle, subject, resolvedAttempt?.score ?? 0, resolvedAttempt?.totalQuestions || resolvedQuestions.length);
  await exportDrillResultToPdf({
    testId,
    testTitle,
    subject,
    studentName: userDisplayName,
    adminName,
    isAdminAnswerKey: isAnswerKey,
    date: resolvedAttempt?.date,
    score: marked.score,
    maxScore: marked.isUetEcat ? marked.maxScore : undefined,
    totalQuestions: resolvedAttempt?.totalQuestions || resolvedQuestions.length,
    percentage: resolvedAttempt?.percentage ?? 0,
    timeTakenSeconds: resolvedAttempt?.timeTakenSeconds ?? 0,
    gradedQuestions: resolvedQuestions,
    signal,
    onProgress,
  });
}

/** Exports a practice paper. An answer key is opt-in and uses only supplied answers. */
export async function exportTestToPdf(
  {
    title,
    university = 'General Entrance Drill',
    markingScheme,
    durationMinutes,
    studentName = 'Candidate',
    questions,
    includeAnswerKey = false,
    signal,
    onProgress,
  }: ExportPdfOptions,
  legacyProgressCallback?: (text: string) => void
): Promise<void> {
  if (!questions?.length) throw new Error('No questions available in this test to export.');

  const checkCancelled = () => {
    if (signal?.aborted) throw new Error('PDF export cancelled.');
  };
  checkCancelled();
  const report = (message: string, current = 1, totalPages = current) => {
    legacyProgressCallback?.(message);
    onProgress?.({ current, totalPages, message });
  };
  report('Formatting test paper layout…');

  const resolvedMarkingScheme = (markingScheme || '')
    .replace(/^\s*\d+\s+Questions?[^|]*\|\s*/i, '')
    .trim() || 'Not specified';
  const duration = typeof durationMinutes === 'number' &&
    Number.isFinite(durationMinutes) && durationMinutes > 0
    ? `${durationMinutes} min`
    : 'Not specified';

  const { jsPDF } = await import('jspdf');
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true });
  await registerPdfMathFont(doc);
  checkCancelled();
  doc.setDocumentProperties({
    title: `Boardly Practice Paper - ${title}`,
    subject: 'Boardly practice test',
    author: 'Boardly by SHS Virtual Academy',
    keywords: 'Boardly, Practice Test, Entry Test, MCQs',
    creator: 'Boardly (boardly.cfd)',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 15;
  const right = pageWidth - margin;
  const bodyTop = 26;
  const bodyEnd = 278;
  const width = right - margin;
  const answerLabel = (i: number) => 'ABCD'[i] ?? String(i + 1);
  const font = (size: number) => {
    doc.setFont(PDF_MATH_FONT, 'normal');
    doc.setFontSize(size);
    doc.setTextColor(25, 25, 31);
  };
  const label = (str: string, x: number, y: number, size = 9) => {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(size);
    doc.setTextColor(BODI_PRINT_PALETTE.deep);
    doc.text(str, x, y);
  };
  const rule = (y: number, red = false) => {
    if (red) doc.setDrawColor(BODI_PRINT_PALETTE.deep);
    else doc.setDrawColor(221, 221, 229);
    doc.setLineWidth(red ? 0.45 : 0.18);
    doc.line(margin, y, right, y);
  };
  const pageKinds: Array<'Cover' | 'Questions' | 'Answer key'> = ['Cover'];
  const addContentPage = (kind: 'Questions' | 'Answer key') => {
    doc.addPage();
    pageKinds.push(kind);
    stampPageBackgroundWatermarks(doc);
    return bodyTop;
  };

  await drawUniversityPaperCover(doc, {
    title, university, duration, candidate: studentName, marking: resolvedMarkingScheme,
    questionCount: questions.length, mathFont: PDF_MATH_FONT, signal,
  });
  checkCancelled();

  let y = addContentPage('Questions');
  const optionGap = 8;
  const optionWidth = (width - 14 - optionGap) / 2;
  const step = 4.3;
  const newQuestionPage = () => addContentPage('Questions');
  for (const [i, q] of questions.entries()) {
    checkCancelled();
    if (i % 10 === 0) {
      report(`Formatting question ${i + 1} of ${questions.length}…`, doc.getNumberOfPages());
      await new Promise((resolve) => setTimeout(resolve, 0));
      checkCancelled();
    }
    const stem = cleanMathForPdf(q.stem || q.q || 'Question content');
    const opts = Array.isArray(q.options) ? q.options : [];
    font(10.5);
    const stemLines = (doc.splitTextToSize(stem, width - 14) as string[]).filter(Boolean);
    font(10);
    const optLines = opts.map((o, j) =>
      doc.splitTextToSize(`${answerLabel(j)}.  ${cleanMathForPdf(o)}`, optionWidth) as string[]);
    const rows = Array.from({ length: Math.ceil(optLines.length / 2) }, (_, j) =>
      [optLines[j * 2], optLines[j * 2 + 1]]);
    const blockHeights = rows.map(([a, b]) => Math.max(a?.length || 0, b?.length || 0, 1) * step + 1.7);
    const needed = Math.max(1, stemLines.length) * step + blockHeights.reduce((a, b) => a + b, 0) + 14;
    if (needed > bodyEnd - bodyTop) {
      y = drawPaginatedText(doc, [
        `Q${i + 1}. ${stem}`,
        ...opts.map((o, j) => `${answerLabel(j)}. ${cleanMathForPdf(o)}`),
      ].join('\n'), y, bodyEnd, newQuestionPage, signal);
      continue;
    }
    if (y + needed > bodyEnd) y = newQuestionPage();
    label(`Q${i + 1}`, margin, y + step, 9);
    font(10.5);
    stemLines.forEach((line, j) => doc.text(line, margin + 14, y + step + j * step));
    let optY = y + Math.max(1, stemLines.length) * step + 6;
    font(10);
    rows.forEach(([a, b], row) => {
      a?.forEach((line, j) => doc.text(line, margin + 14, optY + j * step));
      b?.forEach((line, j) => doc.text(line, margin + 14 + optionWidth + optionGap, optY + j * step));
      optY += blockHeights[row];
    });
    y += needed;
    rule(y - 4);
  }

  if (includeAnswerKey) {
    const newKeyPage = () => addContentPage('Answer key');
    y = newKeyPage();
    for (const [i, q] of questions.entries()) {
      checkCancelled();
      if (i % 10 === 0) {
        report(`Formatting answer ${i + 1} of ${questions.length}…`, doc.getNumberOfPages());
        await new Promise((resolve) => setTimeout(resolve, 0));
        checkCancelled();
      }
      const idx = validAnswerIndex(q.correct, q.options);
      const key = idx < 0 ? 'N/A' : answerLabel(idx);
      const explanation = cleanMathForPdf(q.explain || q.explanation || 'No explanation available.');
      font(10);
      const lines = doc.splitTextToSize(explanation, width - 14) as string[];
      const needed = 12 + lines.length * step;
      if (needed > bodyEnd - bodyTop) {
        y = drawPaginatedText(doc, `Q${i + 1} · ${key}\n${explanation}`, y, bodyEnd, newKeyPage, signal);
        continue;
      }
      if (y + needed > bodyEnd) y = newKeyPage();
      label(`Q${i + 1}  /  ${key}`, margin, y + step, 9);
      font(10);
      lines.forEach((line, j) => doc.text(line, margin, y + 10 + j * step));
      y += needed;
      rule(y - 1);
    }
  }

  const total = doc.getNumberOfPages();
  for (let page = 1; page <= total; page++) {
    checkCancelled();
    doc.setPage(page);
    const kind = pageKinds[page - 1];
    if (kind === 'Cover') {
      drawUniversityPaperCoverPageNumber(doc, total);
      continue;
    }
    label('BOARDLY  /  PRACTICE', margin, 15, 8);
    font(9);
    doc.text(kind, right, 15, { align: 'right' });
    rule(18, true);
    rule(283);
    font(8);
    doc.text('boardly.cfd', margin, 288);
    doc.text(`Page ${page} of ${total}`, right, 288, { align: 'right' });
  }
  report('Saving the practice paper…', total, total);
  checkCancelled();
  const filename = `${title.replace(/[^a-zA-Z0-9_-]/g, '_')}_Boardly.pdf`;
  await saveMeteredTestPdf(doc, filename, 'question-paper', signal);
}
