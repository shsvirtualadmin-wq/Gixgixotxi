import type { jsPDF } from 'jspdf';
import { BOARDLY_LOGO_DOTS } from './logoDottedSvg';

const BANKS = {
  'fast-nuces': ['FAST-NUCES', 'FAST'],
  'nust-net': ['NUST (NET)', 'NUST', 'NET NUST', 'NET'],
  giki: ['GIKI'],
  comsats: ['COMSATS', 'COMSATS University', 'CUI'],
  'lums-lcat': ['LUMS (LCAT)', 'LUMS', 'LCAT'],
  'iba-karachi': ['IBA Karachi', 'IBA'],
  'uet-ecat': ['UET (ECAT)', 'UET', 'ECAT', 'UET Lahore'],
  pieas: ['PIEAS'],
  'air-university': ['Air University', 'Air'],
  'bahria-university': ['Bahria University', 'Bahria'],
  'ned-university': ['NED University', 'NED', 'NED UET'],
  tcat: ['TCAT'],
  mdcat: ['MDCAT', 'PMDC MDCAT'],
  nums: ['NUMS', 'NUMS MDCAT'],
  etea: ['ETEA'],
  'nts-nat': ['NTS NAT', 'NAT'],
  'usat-hec': ['USAT (HEC)', 'USAT', 'HEC USAT'],
  aku: ['AKU', 'Aga Khan University'],
  acca: ['ACCA'],
  ca: ['CA', 'ICAP'],
  ielts: ['IELTS'],
  sat: ['SAT'],
} as const;

const key = (name: string) => name.toLowerCase().replace(/^uni_/, '').replace(/[^a-z0-9]+/g, ' ').trim();
const bankLookup = new Map(Object.entries(BANKS).flatMap(([slug, names]) =>
  [slug, ...names].map(name => [key(name), { slug, name: names[0] }] as const)));

type Cover = {
  title: string;
  university: string;
  duration: string;
  marking: string;
  questionCount: number;
  candidate: string;
  mathFont: string;
  signal?: AbortSignal;
};

async function loadCrest(slug: string, signal?: AbortSignal) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) return;
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 1800);
  try {
    const response = await fetch(`/pdf-bank-logos/${slug}.png`, {
      signal: controller.signal,
      credentials: 'same-origin',
    });
    if (!response.ok || !response.headers.get('content-type')?.includes('image/png')) return;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (bytes.length > 48_000 || bytes.length < 24 || bytes[0] !== 137 || bytes[1] !== 80) return;
    return bytes;
  } catch {
    // Offline and blocked images should not stop the paper from downloading.
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}

/** A unique Boardly cover; inner pages, question data and answer settings remain independent. */
export async function drawUniversityPaperCover(doc: jsPDF, data: Cover) {
  const bank = bankLookup.get(key(data.university));
  const crest = bank ? await loadCrest(bank.slug, data.signal) : undefined;
  if (data.signal?.aborted) throw new Error('PDF export cancelled.');

  const mm = (pt: number) => pt * 25.4 / 72;
  const width = doc.internal.pageSize.getWidth() / mm(1);
  const height = doc.internal.pageSize.getHeight() / mm(1);
  const ink = '#17161D';
  const red = '#A71333';
  const muted = '#674453';
  const pale = '#D9CFD3';
  const rect = (x: number, y: number, w: number, h: number, fill: string) => {
    doc.setFillColor(fill);
    doc.rect(mm(x), mm(y), mm(w), mm(h), 'F');
  };
  const line = (x: number, y: number, x2: number, y2: number, color = pale, weight = 0.8) => {
    doc.setDrawColor(color);
    doc.setLineWidth(mm(weight));
    doc.line(mm(x), mm(y), mm(x2), mm(y2));
  };
  const write = (s: string, x: number, y: number, size: number, color = ink,
    face = 'helvetica', style = 'normal', align: 'left' | 'right' = 'left', maxWidth = 0) => {
    doc.setFont(face, style);
    doc.setFontSize(size);
    if (maxWidth && doc.getTextWidth(s) > mm(maxWidth)) {
      doc.setFontSize(size * mm(maxWidth) / doc.getTextWidth(s));
    }
    doc.setTextColor(color);
    doc.text(s, mm(x), mm(y), { align });
  };
  const label = (s: string, x: number, y: number, color = muted, align: 'left' | 'right' = 'left') =>
    write(s, x, y, 9, color, 'courier', 'normal', align);

  rect(0, 0, width, height, '#F9F7F1');
  // Inset, bevel-cut panel with an original raspberry print treatment.
  const edge = (y: number) => y < 367
    ? 396 - (y - 92) * 21 / 275 : 375 - (y - 367) * 36 / 364;
  const panelBottom = (x: number) => 731 - (x - 339) * 49 / 215;
  const rightEdge = (y: number) => y <= 682 ? 554 : 339 + (731 - y) * 215 / 49;
  doc.setFillColor('#A71333');
  doc.lines([[mm(158), 0], [0, mm(590)], [-mm(215), mm(49)], [mm(36), -mm(364)]],
    mm(396), mm(92), [1, 1], 'F', true);
  for (let y = 92; y < 731;) {
    const end = Math.min(y + 4, y < 367 ? 367 : y < 682 ? 682 : 731);
    const amount = (y - 92) / 639;
    const col = [210, 26, 65].map((v, i) => Math.round(v + ([110, 10, 41][i] - v) * amount));
    const x = edge(y);
    const r = rightEdge(y);
    const bottom = Math.min(731, end + 0.6);
    const next = Math.max(edge(bottom), rightEdge(bottom));
    doc.setFillColor(col[0], col[1], col[2]);
    doc.setDrawColor(col[0], col[1], col[2]);
    doc.setLineWidth(mm(0.2));
    doc.lines([[mm(r - x), 0], [mm(next - r), mm(bottom - y)],
      [mm(edge(bottom) - next), 0]], mm(x), mm(y), [1, 1], 'FD', true);
    y = end;
  }
  line(411, 93, 387, 368, '#FF829B', 1);
  line(387, 368, 352, panelBottom(352) - 1, '#FF829B', 1);
  line(547, 93, 547, panelBottom(547) - 1, '#C44C6C');
  doc.setFillColor('#B63457');
  for (let y = 584; y < 672; y += 14) {
    for (let x = 433; x < 550; x += 14) doc.circle(mm(x), mm(y), mm(1), 'F');
  }

  doc.setLineWidth(mm(0.9));
  doc.setDrawColor(red);
  doc.roundedRect(mm(40), mm(39), mm(24), mm(24), mm(5.7), mm(5.7), 'S');
  doc.setFillColor(ink);
  for (const [x, y] of BOARDLY_LOGO_DOTS) {
    if (x < 547) {
      doc.circle(mm(40 + (x - 228) * 24 / 319), mm(39 + (y - 286) * 24 / 319),
        mm(13 * 24 / 319), 'F');
    }
  }
  write('Boardly', 74, 56, 16, ink, 'helvetica', 'bold');
  label('PRACTICE  /  QUESTION PAPER', width - 41, 56, muted, 'right');
  line(41, 78, width - 41, 78);

  let bankNameX = 40;
  if (crest && bank) {
    try {
      const dims = doc.getImageProperties(crest);
      const scale = 50 / Math.max(dims.width, dims.height);
      const w = dims.width * scale;
      const h = dims.height * scale;
      doc.setFillColor(bank.slug === 'nust-net' ? '#1F344B' : '#FFFFFF');
      doc.roundedRect(mm(39), mm(95), mm(62), mm(62), mm(12), mm(12), 'F');
      doc.addImage(crest, 'PNG', mm(70 - w / 2), mm(126 - h / 2), mm(w), mm(h));
      bankNameX = 110;
    } catch {
      // A corrupt asset is treated the same as an unavailable one.
    }
  }
  write(bank?.name ?? data.university, bankNameX, 118, 14, ink, data.mathFont, 'normal', 'left', 281 - bankNameX);
  write(data.title, bankNameX, 141, 9, muted, data.mathFont, 'normal', 'left', 335 - bankNameX);
  const exam = bank && ['acca', 'ca', 'ielts', 'sat'].includes(bank.slug);
  write(exam ? 'EXAM' : 'ENTRY', 37, 231, 70, ink, 'helvetica', 'bold');
  write(exam ? 'PREP' : 'TEST', 37, 300, 78, ink, 'helvetica', 'bold');
  rect(40, 322, 250, 33, red);
  write('PRACTICE QUESTION BOOKLET', 54, 344, 11, '#FFF0F4', 'helvetica', 'bold');

  label('PAPER LENGTH', 529, 310, '#FFE5ED', 'right');
  write(String(data.questionCount), 530, 401, 72, '#FFFFFF', 'helvetica', 'bold', 'right', 146);
  write('MCQs', 529, 442, 26, '#FFFFFF', 'helvetica', 'bold', 'right');
  line(433, 459, 531, 459, '#EB7691');
  label('MULTIPLE-CHOICE', 530, 479, '#FFE5ED', 'right');
  label('QUESTIONS', 530, 497, '#FFE5ED', 'right');

  label('TIME ALLOWED', 40, 394);
  write(data.duration, 40, 424, 24, ink, 'helvetica', 'bold', 'left', 127);
  line(171, 384, 171, 455);
  label('MARKING', 189, 394);
  doc.setFont(data.mathFont, 'normal');
  doc.setFontSize(9);
  doc.setTextColor(ink);
  const rules: string[] = doc.splitTextToSize(data.marking, mm(139));
  doc.text(rules.slice(0, 5), mm(189), mm(410), { lineHeightFactor: 1.16 });
  line(41, 466, 291, 466);

  write('Candidate copy', 40, 509, 22, ink, 'times', 'italic');
  label('FULL NAME', 40, 550);
  write(data.candidate === 'Candidate' ? '' : data.candidate, 44, 569, 11, ink,
    data.mathFont, 'normal', 'left', 241);
  line(40, 575, 292, 575, '#B9A3AE');
  label('DATE', 40, 609);
  line(40, 634, 292, 634, '#B9A3AE');
  write('BOARDLY PRACTICE SERIES', 40, 691, 9, red, 'helvetica', 'bold');
  write('Independent practice material.', 40, 715, 9, muted);
  write('Not an official examination paper.', 40, 731, 9, muted);
  rect(0, 774, width, height - 774, '#25141D');
  rect(41, 796, 3, 21, '#E34C75');
  write('boardly.cfd', 54, 812, 12, '#FFFFFF', 'helvetica', 'bold');
}

export function drawUniversityPaperCoverPageNumber(doc: jsPDF, pageCount: number) {
  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.setTextColor('#FFD6E2');
  doc.text(`Page 1 of ${pageCount}`, 195.5, 286.5, { align: 'right' });
}
