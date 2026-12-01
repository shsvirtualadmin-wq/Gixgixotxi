import {
  FORMULA_VAULT_CATEGORIES_SEED,
  FORMULA_VAULT_CHAPTERS_SEED,
  FORMULA_VAULT_ITEMS_SEED,
  buildFormulaSearchText,
  buildFormulaSlug,
} from '../src/constants/formulaVaultSeed';
import { validateMath } from '../src/lib/math';

const edgeGuestRateMap = new Map<string, { count: number; resetAt: number }>();

function checkEdgeRateLimit(ip: string, limit = 120, windowMs = 60_000): boolean {
  const now = Date.now();
  const rec = edgeGuestRateMap.get(ip);
  if (!rec || now >= rec.resetAt) {
    edgeGuestRateMap.set(ip, { count: 1, resetAt: now + windowMs });
    return true;
  }
  rec.count += 1;
  return rec.count <= limit;
}

export function normalizeWorkerChapterMatchKey(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/^(?:chapter|chap|ch|sheet)?\s*\d+\s*[:.\-–—]?\s*/i, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function extractWorkerLeadingChapterNoAndTitle(
  rawTitle: string,
  fallbackNo?: number
): { chapterNo: number | null; cleanTitle: string } {
  const trimmed = String(rawTitle || '').trim();
  const m = /^(?:chapter|chap|ch|sheet)?\s*(\d{1,3})\s*[:.\-–—\s]+\s*(.+)$/i.exec(trimmed);
  if (m && m[2].trim()) {
    const parsedNo = Number(m[1]);
    return {
      chapterNo: Number.isFinite(parsedNo) && parsedNo > 0 ? parsedNo : fallbackNo || null,
      cleanTitle: m[2].trim(),
    };
  }
  const fb = Number(fallbackNo);
  return {
    chapterNo: Number.isFinite(fb) && fb > 0 ? fb : null,
    cleanTitle: trimmed,
  };
}

export async function recalculateFormulaVaultD1Counts(
  db: any,
  targetCategoryId?: string
): Promise<void> {
  try {
    if (targetCategoryId) {
      await db.batch([
        db
          .prepare(
            `UPDATE chapters
             SET formula_count = (
               SELECT COUNT(*) FROM formulas f
               WHERE f.chapter_id = chapters.id AND f.category_id = chapters.category_id
             )
             WHERE category_id = ?`
          )
          .bind(targetCategoryId),
        db
          .prepare(
            `UPDATE categories
             SET chapter_count = (
               SELECT COUNT(*) FROM chapters ch WHERE ch.category_id = categories.id
             ),
             formula_count = (
               SELECT COUNT(*) FROM formulas f WHERE f.category_id = categories.id
             )
             WHERE id = ?`
          )
          .bind(targetCategoryId),
      ]);
    } else {
      await db.batch([
        db.prepare(
          `UPDATE chapters
           SET formula_count = (
             SELECT COUNT(*) FROM formulas f
             WHERE f.chapter_id = chapters.id AND f.category_id = chapters.category_id
           )`
        ),
        db.prepare(
          `UPDATE categories
           SET chapter_count = (
             SELECT COUNT(*) FROM chapters ch WHERE ch.category_id = categories.id
           ),
           formula_count = (
             SELECT COUNT(*) FROM formulas f WHERE f.category_id = categories.id
           )`
        ),
      ]);
    }
  } catch (err) {
    console.warn('[FormulaVaultWorker] recalculateFormulaVaultD1Counts warning:', err);
  }
}

function normalizeLatexComparisonKey(latex: string): string {
  return String(latex || '').trim().toLowerCase().replace(/\s+/g, '');
}

async function runBatchedD1(db: any, stmts: any[]): Promise<void> {
  for (let i = 0; i < stmts.length; i += 50) {
    await db.batch(stmts.slice(i, i + 50));
  }
}

export async function normalizeFormulaVaultD1Numbering(
  db: any,
  targetCategoryId?: string
): Promise<{
  fixedChapters: number;
  removedDuplicateFormulas: number;
  renumberedFormulas: number;
}> {
  let fixedChapters = 0;
  let removedDuplicateFormulas = 0;
  let renumberedFormulas = 0;

  try {
    const chapsRes = targetCategoryId
      ? await db
          .prepare(
            'SELECT id, category_id, chapter_no, sort_order, title, subtopics, search_text, created_at FROM chapters WHERE category_id = ? ORDER BY chapter_no ASC, sort_order ASC, created_at ASC, id ASC'
          )
          .bind(targetCategoryId)
          .all()
      : await db
          .prepare(
            'SELECT id, category_id, chapter_no, sort_order, title, subtopics, search_text, created_at FROM chapters ORDER BY category_id ASC, chapter_no ASC, sort_order ASC, created_at ASC, id ASC'
          )
          .all();

    const allChaps: any[] = chapsRes.results || [];
    const chapsByCat = new Map<string, any[]>();
    for (const ch of allChaps) {
      const cid = String(ch.category_id || '');
      const list = chapsByCat.get(cid) || [];
      list.push(ch);
      chapsByCat.set(cid, list);
    }

    const stmts: any[] = [];

    for (const [, catChaps] of chapsByCat.entries()) {
      // 1. Merge duplicate chapters with same normalized title inside the category
      const canonicalByKey = new Map<string, any>();
      const kept: any[] = [];
      for (const ch of catChaps) {
        const extracted = extractWorkerLeadingChapterNoAndTitle(
          String(ch.title || ''),
          Number(ch.chapter_no || 0)
        );
        const cleanTitle = extracted.cleanTitle || String(ch.title || '').trim();
        const key = normalizeWorkerChapterMatchKey(cleanTitle);
        const existing = canonicalByKey.get(key);
        if (!existing) {
          ch.title = cleanTitle;
          canonicalByKey.set(key, ch);
          kept.push(ch);
        } else if (String(existing.id) !== String(ch.id)) {
          stmts.push(
            db
              .prepare('UPDATE formulas SET chapter_id = ? WHERE chapter_id = ? AND category_id = ?')
              .bind(String(existing.id), String(ch.id), String(ch.category_id)),
            db.prepare('DELETE FROM chapters WHERE id = ?').bind(String(ch.id))
          );
          fixedChapters += 1;
        }
      }

      // 2. Re-sequence chapter_no = 1..N and sort_order = 1..N stably
      kept.sort(
        (a, b) =>
          Number(a.chapter_no || 0) - Number(b.chapter_no || 0) ||
          Number(a.sort_order || 0) - Number(b.sort_order || 0) ||
          String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
          String(a.id || '').localeCompare(String(b.id || ''))
      );

      kept.forEach((ch, idx) => {
        const seqNo = idx + 1;
        const searchText = buildFormulaSearchText([seqNo, ch.title, ch.subtopics]);
        if (
          Number(ch.chapter_no) !== seqNo ||
          Number(ch.sort_order) !== seqNo ||
          String(ch.search_text || '') !== searchText
        ) {
          stmts.push(
            db
              .prepare(
                "UPDATE chapters SET chapter_no = ?, sort_order = ?, title = ?, search_text = ?, updated_at = datetime('now') WHERE id = ?"
              )
              .bind(seqNo, seqNo, String(ch.title || ''), searchText, String(ch.id))
          );
          if (Number(ch.chapter_no) !== seqNo) fixedChapters += 1;
        }
      });
    }

    if (stmts.length > 0) {
      await runBatchedD1(db, stmts);
    }

    // 3. Deduplicate exact-LaTeX formulas and re-sequence formula_no = 1..M per chapter
    const formsRes = targetCategoryId
      ? await db
          .prepare(
            'SELECT id, category_id, chapter_id, formula_no, sort_order, title, formula_latex, description, variables_json, unit, exam_tip, difficulty, status, search_text, created_at FROM formulas WHERE category_id = ? ORDER BY chapter_id ASC, formula_no ASC, sort_order ASC, created_at ASC, id ASC'
          )
          .bind(targetCategoryId)
          .all()
      : await db
          .prepare(
            'SELECT id, category_id, chapter_id, formula_no, sort_order, title, formula_latex, description, variables_json, unit, exam_tip, difficulty, status, search_text, created_at FROM formulas ORDER BY chapter_id ASC, formula_no ASC, sort_order ASC, created_at ASC, id ASC'
          )
          .all();

    const allForms: any[] = formsRes.results || [];
    const formsByChap = new Map<string, any[]>();
    for (const f of allForms) {
      const chId = String(f.chapter_id || '');
      const list = formsByChap.get(chId) || [];
      list.push(f);
      formsByChap.set(chId, list);
    }

    const formStmts: any[] = [];
    for (const [, chapForms] of formsByChap.entries()) {
      chapForms.sort(
        (a, b) =>
          Number(a.formula_no || 0) - Number(b.formula_no || 0) ||
          Number(a.sort_order || 0) - Number(b.sort_order || 0) ||
          String(a.created_at || '').localeCompare(String(b.created_at || '')) ||
          String(a.id || '').localeCompare(String(b.id || ''))
      );

      // Prefer keeping the richest copy when identical LaTeX appears multiple times
      const keptByLatex = new Map<string, any>();
      const keptOrdered: any[] = [];
      for (const f of chapForms) {
        const key = normalizeLatexComparisonKey(String(f.formula_latex || ''));
        const existing = key ? keptByLatex.get(key) : undefined;
        if (!existing) {
          if (key) keptByLatex.set(key, f);
          keptOrdered.push(f);
        } else {
          const existingScore =
            (String(existing.title || '').trim() ? 2 : 0) +
            (String(existing.note || '').trim() ? 1 : 0);
          const candidateScore =
            (String(f.title || '').trim() ? 2 : 0) + (String(f.note || '').trim() ? 1 : 0);
          if (candidateScore > existingScore) {
            formStmts.push(
              db.prepare('DELETE FROM formulas WHERE id = ?').bind(String(existing.id))
            );
            const pos = keptOrdered.indexOf(existing);
            if (pos >= 0) keptOrdered[pos] = f;
            keptByLatex.set(key, f);
          } else {
            formStmts.push(db.prepare('DELETE FROM formulas WHERE id = ?').bind(String(f.id)));
          }
          removedDuplicateFormulas += 1;
        }
      }

      keptOrdered.forEach((f, idx) => {
        const seqNo = idx + 1;
        if (Number(f.formula_no) !== seqNo || Number(f.sort_order) !== seqNo) {
          formStmts.push(
            db
              .prepare(
                "UPDATE formulas SET formula_no = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?"
              )
              .bind(seqNo, seqNo, String(f.id))
          );
          if (Number(f.formula_no) !== seqNo) renumberedFormulas += 1;
        }
      });
    }

    if (formStmts.length > 0) {
      await runBatchedD1(db, formStmts);
    }

    await recalculateFormulaVaultD1Counts(db, targetCategoryId);
  } catch (err) {
    console.warn('[FormulaVaultWorker] normalizeFormulaVaultD1Numbering warning:', err);
  }

  return { fixedChapters, removedDuplicateFormulas, renumberedFormulas };
}

async function repositionChapterNumberD1(
  db: any,
  categoryId: string,
  chapterId: string,
  desiredNo: number
): Promise<void> {
  const res = await db
    .prepare(
      `SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE category_id = ? ORDER BY chapter_no ASC, sort_order ASC, id ASC`
    )
    .bind(categoryId)
    .all();
  const list: any[] = (res.results || []).filter((c: any) => String(c.id) !== String(chapterId));
  const target = (res.results || []).find((c: any) => String(c.id) === String(chapterId));
  if (!target) return;
  const clampedIdx = Math.max(0, Math.min(list.length, Math.floor(desiredNo) - 1));
  list.splice(clampedIdx, 0, target);
  const stmts = list.map((ch, idx) => {
    const seqNo = idx + 1;
    const searchText = buildFormulaSearchText([seqNo, ch.title, ch.subtopics]);
    return db
      .prepare(
        "UPDATE chapters SET chapter_no = ?, sort_order = ?, search_text = ?, updated_at = datetime('now') WHERE id = ?"
      )
      .bind(seqNo, seqNo, searchText, String(ch.id));
  });
  if (stmts.length > 0) await runBatchedD1(db, stmts);
}

async function repositionFormulaNumberD1(
  db: any,
  chapterId: string,
  formulaId: string,
  desiredNo: number
): Promise<void> {
  const res = await db
    .prepare(
      'SELECT id, formula_no, sort_order FROM formulas WHERE chapter_id = ? ORDER BY formula_no ASC, sort_order ASC, id ASC'
    )
    .bind(chapterId)
    .all();
  const list: any[] = (res.results || []).filter((f: any) => String(f.id) !== String(formulaId));
  const target = (res.results || []).find((f: any) => String(f.id) === String(formulaId));
  if (!target) return;
  const clampedIdx = Math.max(0, Math.min(list.length, Math.floor(desiredNo) - 1));
  list.splice(clampedIdx, 0, target);
  const stmts = list.map((f, idx) => {
    const seqNo = idx + 1;
    return db
      .prepare(
        "UPDATE formulas SET formula_no = ?, sort_order = ?, updated_at = datetime('now') WHERE id = ?"
      )
      .bind(seqNo, seqNo, String(f.id));
  });
  if (stmts.length > 0) await runBatchedD1(db, stmts);
}

let formulaSchemaEnsured = false;
let formulaHierarchyColumnsEnsured = false;

const PDF_HOURLY_LIMITS: Record<'free' | 'pro' | 'plus', number> = {
  free: 0,
  pro: 1,
  plus: 2,
};
const PDF_WINDOW_MS = 60 * 60 * 1000;

function cleanPipeTags(raw: unknown): string {
  if (!raw) return '';
  const list = Array.isArray(raw) ? raw : String(raw).split('|');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of list) {
    const cleaned = String(item || '').trim().replace(/^#+/, '').trim();
    if (!cleaned) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(cleaned);
  }
  return out.join('|');
}

async function ensureFormulaHierarchyColumns(db: any): Promise<void> {
  if (formulaHierarchyColumnsEnsured) return;
  try {
    const alterStmts = [
      `ALTER TABLE formulas ADD COLUMN topic TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE formulas ADD COLUMN subtopic TEXT NOT NULL DEFAULT ''`,
      `ALTER TABLE formulas ADD COLUMN tags TEXT NOT NULL DEFAULT ''`,
    ];
    for (const sql of alterStmts) {
      try {
        await db.prepare(sql).run();
      } catch {
        // Column already exists or table not yet created; safe to continue
      }
    }
    await db
      .prepare(
        `CREATE TABLE IF NOT EXISTS formula_pdf_downloads (
          id TEXT PRIMARY KEY,
          user_id TEXT NOT NULL,
          scope TEXT NOT NULL DEFAULT 'topic',
          title TEXT NOT NULL DEFAULT '',
          formula_count INTEGER NOT NULL DEFAULT 0,
          created_at_ms INTEGER NOT NULL
        )`
      )
      .run()
      .catch(() => {});
    await db
      .prepare(
        `CREATE INDEX IF NOT EXISTS idx_formula_pdf_downloads_user_time
         ON formula_pdf_downloads(user_id, created_at_ms DESC)`
      )
      .run()
      .catch(() => {});
    formulaHierarchyColumnsEnsured = true;
  } catch (err) {
    console.warn('[FormulaVaultWorker] ensureFormulaHierarchyColumns warning:', err);
  }
}

interface FvCacheEntry {
  value: any;
  expiresAt: number;
}
const FORMULA_VAULT_CACHE = new Map<string, FvCacheEntry>();
const FORMULA_VAULT_CACHE_MAX = 150;

function getFvCache<T>(key: string): T | null {
  const entry = FORMULA_VAULT_CACHE.get(key);
  if (!entry) return null;
  if (Date.now() >= entry.expiresAt) {
    FORMULA_VAULT_CACHE.delete(key);
    return null;
  }
  return entry.value as T;
}

function setFvCache<T>(key: string, value: T, ttlMs: number): T {
  const now = Date.now();
  if (FORMULA_VAULT_CACHE.size >= FORMULA_VAULT_CACHE_MAX) {
    for (const [k, v] of FORMULA_VAULT_CACHE.entries()) {
      if (v.expiresAt <= now) FORMULA_VAULT_CACHE.delete(k);
    }
    if (FORMULA_VAULT_CACHE.size >= FORMULA_VAULT_CACHE_MAX) {
      const oldest = FORMULA_VAULT_CACHE.keys().next().value;
      if (oldest) FORMULA_VAULT_CACHE.delete(oldest);
    }
  }
  FORMULA_VAULT_CACHE.set(key, { value, expiresAt: now + ttlMs });
  return value;
}

function clearFvCache(): void {
  FORMULA_VAULT_CACHE.clear();
}

function getFvEdgeCache(): Cache | null {
  try {
    return (caches as any)?.default || null;
  } catch {
    return null;
  }
}

async function matchFvEdgeCache(req: Request, url: URL): Promise<Response | null> {
  if (req.method !== 'GET') return null;
  const cache = getFvEdgeCache();
  if (!cache) return null;
  try {
    const key = new Request(url.toString(), { method: 'GET' });
    const hit = await cache.match(key);
    return hit ? new Response(hit.body, hit) : null;
  } catch {
    return null;
  }
}

async function storeFvEdgeCache(url: URL, res: Response): Promise<void> {
  const cache = getFvEdgeCache();
  if (!cache || !res.ok) return;
  try {
    const key = new Request(url.toString(), { method: 'GET' });
    await cache.put(key, res.clone());
  } catch {
    // Non-fatal
  }
}

const FV_CATEGORY_COLS = `id, name, slug, description, sort_order, chapter_count, formula_count, status, guest_access, created_at, updated_at`;
const FV_CHAPTER_COLS = `id, category_id, chapter_no, title, slug, subtopics, sort_order, formula_count, status, pdf_r2_key, pdf_updated_at, created_at, updated_at`;
const FV_FORMULA_COLS = `id, category_id, chapter_id, formula_no, title, formula_latex, plain_text, note, topic, subtopic, tags, status, sort_order, is_render_valid, render_error, created_at, updated_at`;
const FV_FORMULA_ALIAS_COLS = `f.id, f.category_id, f.chapter_id, f.formula_no, f.title, f.formula_latex, f.plain_text, f.note, f.topic, f.subtopic, f.tags, f.status, f.sort_order, f.is_render_valid, f.render_error, f.created_at, f.updated_at`;
const FV_REPORT_ALIAS_COLS = `r.id, r.formula_id, r.category_id, r.chapter_id, r.user_id, r.reason, r.details, r.formula_latex_snapshot, r.status, r.resolved_by, r.created_at, r.updated_at`;
const FV_IMPORT_LOG_ALIAS_COLS = `l.id, l.category_id, l.chapter_id, l.admin_uid, l.source_type, l.file_name, l.csv_r2_key, l.duplicate_strategy, l.total_rows, l.imported_rows, l.updated_rows, l.skipped_rows, l.failed_rows, l.status, l.created_at`;

async function ensureFormulaVaultD1SchemaAndSeed(db: any): Promise<void> {
  if (formulaSchemaEnsured) {
    await ensureFormulaHierarchyColumns(db);
    return;
  }
  try {
    // Fast-path existence probe: if Formula Vault tables exist and already have categories,
    // skip DDL, seeding, and full-table healing/renumbering completely.
    try {
      const [catProbe, chapProbe, formProbe] = await db.batch([
        db.prepare('SELECT 1 AS ok FROM categories LIMIT 1'),
        db.prepare('SELECT 1 AS ok FROM chapters LIMIT 1'),
        db.prepare('SELECT 1 AS ok FROM formulas LIMIT 1'),
      ]);
      if ((catProbe?.results?.length ?? 0) > 0 && chapProbe && formProbe) {
        await ensureFormulaHierarchyColumns(db);
        formulaSchemaEnsured = true;
        return;
      }
    } catch {
      // Tables not initialized yet — run one-time additive bootstrap below.
    }

    await db.batch([
      db.prepare(
        `CREATE TABLE IF NOT EXISTS categories (
          id TEXT PRIMARY KEY,
          name TEXT NOT NULL,
          slug TEXT NOT NULL UNIQUE,
          description TEXT NOT NULL DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          chapter_count INTEGER NOT NULL DEFAULT 0,
          formula_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'live',
          guest_access INTEGER NOT NULL DEFAULT 1,
          search_text TEXT NOT NULL DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS chapters (
          id TEXT PRIMARY KEY,
          category_id TEXT NOT NULL,
          chapter_no INTEGER NOT NULL DEFAULT 1,
          title TEXT NOT NULL,
          slug TEXT NOT NULL,
          subtopics TEXT NOT NULL DEFAULT '',
          sort_order INTEGER NOT NULL DEFAULT 0,
          formula_count INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'live',
          pdf_r2_key TEXT NOT NULL DEFAULT '',
          pdf_updated_at TEXT DEFAULT '',
          search_text TEXT NOT NULL DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS formulas (
          id TEXT PRIMARY KEY,
          category_id TEXT NOT NULL,
          chapter_id TEXT NOT NULL,
          formula_no INTEGER NOT NULL DEFAULT 1,
          title TEXT NOT NULL DEFAULT '',
          formula_latex TEXT NOT NULL,
          plain_text TEXT NOT NULL DEFAULT '',
          note TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'live',
          sort_order INTEGER NOT NULL DEFAULT 0,
          is_render_valid INTEGER NOT NULL DEFAULT 1,
          render_error TEXT NOT NULL DEFAULT '',
          search_text TEXT NOT NULL DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS bookmarks (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          user_id TEXT NOT NULL,
          formula_id TEXT NOT NULL,
          category_id TEXT NOT NULL DEFAULT '',
          chapter_id TEXT NOT NULL DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          UNIQUE(user_id, formula_id)
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS formula_reports (
          id TEXT PRIMARY KEY,
          formula_id TEXT NOT NULL,
          category_id TEXT NOT NULL DEFAULT '',
          chapter_id TEXT NOT NULL DEFAULT '',
          user_id TEXT NOT NULL DEFAULT 'guest',
          reason TEXT NOT NULL DEFAULT '',
          details TEXT NOT NULL DEFAULT '',
          formula_latex_snapshot TEXT NOT NULL DEFAULT '',
          status TEXT NOT NULL DEFAULT 'open',
          resolved_by TEXT NOT NULL DEFAULT '',
          created_at TEXT DEFAULT (datetime('now')),
          updated_at TEXT DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(
        `CREATE TABLE IF NOT EXISTS import_logs (
          id TEXT PRIMARY KEY,
          category_id TEXT NOT NULL,
          chapter_id TEXT NOT NULL DEFAULT '',
          admin_uid TEXT NOT NULL DEFAULT '',
          source_type TEXT NOT NULL DEFAULT 'csv',
          file_name TEXT NOT NULL DEFAULT '',
          csv_r2_key TEXT NOT NULL DEFAULT '',
          duplicate_strategy TEXT NOT NULL DEFAULT 'skip',
          total_rows INTEGER NOT NULL DEFAULT 0,
          imported_rows INTEGER NOT NULL DEFAULT 0,
          updated_rows INTEGER NOT NULL DEFAULT 0,
          skipped_rows INTEGER NOT NULL DEFAULT 0,
          failed_rows INTEGER NOT NULL DEFAULT 0,
          status TEXT NOT NULL DEFAULT 'completed',
          created_at TEXT DEFAULT (datetime('now'))
        )`
      ),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_fv_chapters_cat ON chapters(category_id, chapter_no)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_fv_formulas_chap ON formulas(chapter_id, category_id)`),
      db.prepare(`CREATE INDEX IF NOT EXISTS idx_fv_formulas_cat ON formulas(category_id)`),
    ]);

    // Ensure seed categories exist
    const catStmts: any[] = [];
    for (const c of FORMULA_VAULT_CATEGORIES_SEED) {
      catStmts.push(
        db
          .prepare(
            `INSERT OR IGNORE INTO categories (
              id, name, slug, description, sort_order, chapter_count, formula_count, status, guest_access, search_text, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            String(c.id || ''),
            String(c.name || ''),
            String(c.slug || ''),
            String(c.description || ''),
            Number(c.sort_order || 0),
            Number(c.chapter_count || 0),
            Number(c.formula_count || 0),
            String(c.status || 'live'),
            Number(c.guest_access ?? 1),
            String(c.search_text || ''),
            String(c.created_at || ''),
            String(c.updated_at || '')
          )
      );
    }
    if (catStmts.length > 0) {
      await db.batch(catStmts);
    }

    // Load current chapters & formula counts per chapter to heal any mismatched chapter_ids
    // and ensure seed chapters (including 1 Number System, 2 Algebraic Identities, 3 Exponents & Surds) exist with formulas
    const existingChaptersRes = await db
      .prepare(`SELECT ${FV_CHAPTER_COLS} FROM chapters ORDER BY chapter_no ASC, sort_order ASC`)
      .all()
      .catch(() => ({ results: [] }));
    const existingChapters: any[] = existingChaptersRes.results || [];

    const canonicalByCatAndKey = new Map<string, any>();
    const healStmts: any[] = [];

    for (const ch of existingChapters) {
      const extracted = extractWorkerLeadingChapterNoAndTitle(String(ch.title || ''), Number(ch.chapter_no || 0));
      if (extracted.cleanTitle && extracted.cleanTitle !== ch.title) {
        const nextNo = Number(ch.chapter_no) > 0 ? Number(ch.chapter_no) : extracted.chapterNo || 1;
        ch.title = extracted.cleanTitle;
        ch.chapter_no = nextNo;
        healStmts.push(
          db
            .prepare('UPDATE chapters SET title = ?, chapter_no = ? WHERE id = ?')
            .bind(String(ch.title), Number(ch.chapter_no), String(ch.id))
        );
      }
      const key = `${ch.category_id}::${normalizeWorkerChapterMatchKey(ch.title)}`;
      const canonical = canonicalByCatAndKey.get(key);
      if (!canonical) {
        canonicalByCatAndKey.set(key, ch);
      } else if (canonical.id !== ch.id) {
        // Re-point formulas from duplicate chapter to canonical chapter and remove duplicate chapter
        healStmts.push(
          db
            .prepare('UPDATE formulas SET chapter_id = ? WHERE chapter_id = ? AND category_id = ?')
            .bind(String(canonical.id), String(ch.id), String(ch.category_id)),
          db.prepare('DELETE FROM chapters WHERE id = ?').bind(String(ch.id))
        );
      }
    }

    // Heal formulas whose chapter_id matches a chapter slug, title, or chapter_no instead of chapters.id
    for (const [, canonical] of canonicalByCatAndKey.entries()) {
      const normTitle = String(canonical.title || '').toLowerCase();
      const numberedTitle = `${canonical.chapter_no} ${canonical.title}`.toLowerCase();
      healStmts.push(
        db
          .prepare(
            `UPDATE formulas
             SET chapter_id = ?
             WHERE category_id = ?
               AND chapter_id != ?
               AND (
                 LOWER(chapter_id) = ?
                 OR LOWER(chapter_id) = ?
                 OR LOWER(chapter_id) = ?
                 OR chapter_id = ?
               )`
          )
          .bind(
            String(canonical.id),
            String(canonical.category_id),
            String(canonical.id),
            String(canonical.slug || '').toLowerCase(),
            normTitle,
            numberedTitle,
            String(canonical.chapter_no)
          )
      );
    }

    if (healStmts.length > 0) {
      for (let i = 0; i < healStmts.length; i += 50) {
        await db.batch(healStmts.slice(i, i + 50)).catch(() => {});
      }
    }

    // Check which seed chapters are missing or have 0 formulas in D1
    const countByChapRes = await db
      .prepare('SELECT chapter_id, COUNT(*) AS cnt FROM formulas GROUP BY chapter_id')
      .all()
      .catch(() => ({ results: [] }));
    const formulaCountByChapId = new Map<string, number>();
    for (const r of countByChapRes.results || []) {
      formulaCountByChapId.set(String((r as any).chapter_id), Number((r as any).cnt || 0));
    }

    const seedStmts: any[] = [];
    for (const seedCh of FORMULA_VAULT_CHAPTERS_SEED) {
      const key = `${seedCh.category_id}::${normalizeWorkerChapterMatchKey(seedCh.title)}`;
      const existingCanonical = canonicalByCatAndKey.get(key);
      const targetChapterId = existingCanonical ? String(existingCanonical.id) : String(seedCh.id);

      if (!existingCanonical) {
        seedStmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO chapters (
                id, category_id, chapter_no, title, slug, subtopics, sort_order, formula_count, status, pdf_r2_key, pdf_updated_at, search_text, created_at, updated_at
              ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(
              String(seedCh.id),
              String(seedCh.category_id),
              Number(seedCh.chapter_no || 1),
              String(seedCh.title || ''),
              String(seedCh.slug || ''),
              String(seedCh.subtopics || ''),
              Number(seedCh.sort_order || 1),
              Number(seedCh.formula_count || 0),
              String(seedCh.status || 'live'),
              String(seedCh.pdf_r2_key || ''),
              String(seedCh.pdf_updated_at || ''),
              String(seedCh.search_text || ''),
              String(seedCh.created_at || ''),
              String(seedCh.updated_at || '')
            )
        );
      }

      const currentCnt = formulaCountByChapId.get(targetChapterId) || 0;
      if (currentCnt === 0) {
        const seedItems = FORMULA_VAULT_ITEMS_SEED.filter((f) => f.chapter_id === seedCh.id);
        for (const f of seedItems) {
          const fId =
            targetChapterId === seedCh.id ? String(f.id) : `form_${targetChapterId}_${f.formula_no}`;
          seedStmts.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO formulas (
                  id, category_id, chapter_id, formula_no, title, formula_latex, plain_text, note, status, sort_order, is_render_valid, render_error, search_text, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(
                fId,
                String(seedCh.category_id),
                targetChapterId,
                Number(f.formula_no || 1),
                String(f.title || ''),
                String(f.formula_latex || ''),
                String(f.plain_text || ''),
                String(f.note || ''),
                String(f.status || 'live'),
                Number(f.sort_order || 1),
                Number(f.is_render_valid ?? 1),
                String(f.render_error || ''),
                String(f.search_text || ''),
                String(f.created_at || ''),
                String(f.updated_at || '')
              )
          );
        }
      }
    }

    for (let i = 0; i < seedStmts.length; i += 50) {
      await db.batch(seedStmts.slice(i, i + 50)).catch(() => {});
    }

    await normalizeFormulaVaultD1Numbering(db);
    await ensureFormulaHierarchyColumns(db);
    formulaSchemaEnsured = true;
  } catch (err) {
    console.warn('[FormulaVaultWorker] Schema/seed check warning:', err);
  }
}

export async function handleFormulaVaultWorkerRequest(params: {
  req: Request;
  env: any;
  url: URL;
  cors: Record<string, string>;
  verifyFirebaseIdToken: (req: Request, env: any) => Promise<any>;
  jsonResponse: (data: unknown, status?: number, extraHeaders?: Record<string, string>) => Response;
  resolveUserPlanTier?: (user: { uid: string; role?: string; email?: string }) => Promise<'free' | 'pro' | 'plus'>;
}): Promise<Response> {
  const { req, env, url, cors, verifyFirebaseIdToken, jsonResponse, resolveUserPlanTier } = params;
  if (!env.DB) {
    return jsonResponse({ success: false, error: 'D1 binding (DB) is missing' }, 503, cors);
  }

  await ensureFormulaVaultD1SchemaAndSeed(env.DB);

  const sub = url.pathname.slice('/api/formulas'.length).replace(/\/+$/, '') || '/';
  const method = req.method.toUpperCase();
  const user = await verifyFirebaseIdToken(req, env).catch(() => null);
  const isAdmin = Boolean(
    user &&
      (user.role === 'admin' ||
        user.role === 'superadmin' ||
        user.role === 'superAdmin' ||
        String(user.email || '').trim().toLowerCase() === 'shsvirtualadmin@gmail.com')
  );

  const clientIp = req.headers.get('CF-Connecting-IP') || req.headers.get('X-Forwarded-For') || 'edge';
  if (!user && method === 'GET' && !checkEdgeRateLimit(clientIp, 120, 60_000)) {
    return jsonResponse(
      { success: false, error: 'Too many requests. Please slow down.' },
      429,
      { ...cors, 'Retry-After': '60' }
    );
  }

  // Invalidate Formula Vault read cache on admin write mutations
  if (
    method !== 'GET' &&
    sub !== '/bookmarks/toggle' &&
    sub !== '/reports' &&
    sub !== '/pdf-quota/consume'
  ) {
    clearFvCache();
  }

  // GET /api/formulas/overview — Edge-cached (public anonymous) + isolate-cached catalog
  if (sub === '/overview' && method === 'GET') {
    const includeDrafts = url.searchParams.get('include_drafts') === '1' && isAdmin;
    if (!user && !includeDrafts) {
      const edgeHit = await matchFvEdgeCache(req, url);
      if (edgeHit) return edgeHit;
    }
    const overviewCacheKey = includeDrafts ? 'fv:overview:drafts' : 'fv:overview:live';

    let catalog = getFvCache<{
      categories: any[];
      chapters: any[];
      formulaOfTheDay: any | null;
    }>(overviewCacheKey);

    if (!catalog) {
      const catSql = includeDrafts
        ? `SELECT ${FV_CATEGORY_COLS} FROM categories ORDER BY sort_order ASC, name ASC`
        : `SELECT ${FV_CATEGORY_COLS} FROM categories WHERE status = 'live' ORDER BY sort_order ASC, name ASC`;

      const chSql = includeDrafts
        ? `SELECT ${FV_CHAPTER_COLS} FROM chapters ORDER BY chapter_no ASC, sort_order ASC`
        : `SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE status = 'live' ORDER BY chapter_no ASC, sort_order ASC`;

      const countSql = includeDrafts
        ? 'SELECT category_id, chapter_id, COUNT(*) AS cnt FROM formulas GROUP BY category_id, chapter_id'
        : "SELECT category_id, chapter_id, COUNT(*) AS cnt FROM formulas WHERE status = 'live' GROUP BY category_id, chapter_id";

      const [catRes, chRes, countRes, featuredRes] = await Promise.all([
        env.DB.prepare(catSql).all(),
        env.DB.prepare(chSql).all(),
        env.DB.prepare(countSql).all(),
        env.DB.prepare(
          `SELECT ${FV_FORMULA_COLS} FROM formulas WHERE status = 'live' ORDER BY sort_order ASC LIMIT 20`
        ).all(),
      ]);

      const formulaCountByChapter = new Map<string, number>();
      const formulaCountByCategory = new Map<string, number>();
      for (const r of (countRes.results || []) as any[]) {
        const cnt = Number(r.cnt || 0);
        const catId = String(r.category_id || '');
        const chId = String(r.chapter_id || '');
        formulaCountByChapter.set(`${catId}::${chId}`, cnt);
        formulaCountByCategory.set(catId, (formulaCountByCategory.get(catId) || 0) + cnt);
      }

      const chapterCountByCategory = new Map<string, number>();
      const chapters = (chRes.results || [])
        .map((ch: any) => {
          const catId = String(ch.category_id || '');
          chapterCountByCategory.set(catId, (chapterCountByCategory.get(catId) || 0) + 1);
          return {
            ...ch,
            chapter_no: Number(ch.chapter_no || 1),
            formula_count:
              formulaCountByChapter.get(`${catId}::${String(ch.id)}`) ??
              Number(ch.formula_count || 0),
          };
        })
        .sort(
          (a: any, b: any) =>
            Number(a.chapter_no || 0) - Number(b.chapter_no || 0) ||
            Number(a.sort_order || 0) - Number(b.sort_order || 0)
        );

      const categories = (catRes.results || []).map((c: any) => {
        const cid = String(c.id || '');
        return {
          ...c,
          chapter_count: chapterCountByCategory.get(cid) ?? Number(c.chapter_count || 0),
          formula_count: formulaCountByCategory.get(cid) ?? Number(c.formula_count || 0),
        };
      });

      const featuredPool = featuredRes.results || [];
      const daySeed = Math.floor(Date.now() / 86_400_000);
      const fotdItem = featuredPool.length > 0 ? featuredPool[daySeed % featuredPool.length] : null;
      const fotdChapter = fotdItem ? chapters.find((c: any) => c.id === fotdItem.chapter_id) : null;
      const fotdCategory = fotdItem ? categories.find((c: any) => c.id === fotdItem.category_id) : null;

      catalog = setFvCache(
        overviewCacheKey,
        {
          categories,
          chapters,
          formulaOfTheDay: fotdItem
            ? {
                ...fotdItem,
                chapter_title: fotdChapter?.title || '',
                chapter_no: fotdChapter?.chapter_no || 1,
                category_name: fotdCategory?.name || '',
              }
            : null,
        },
        5 * 60_000
      );
    }

    let bookmarkedIds: string[] = [];
    if (user?.uid) {
      const bmRes = await env.DB.prepare(
        'SELECT formula_id FROM bookmarks WHERE user_id = ? ORDER BY created_at DESC LIMIT 500'
      )
        .bind(user.uid)
        .all()
        .catch(() => ({ results: [] }));
      bookmarkedIds = (bmRes.results || []).map((r: any) => String(r.formula_id));
    }

    const cacheHeader =
      !user && !includeDrafts
        ? 'public, max-age=120, s-maxage=600, stale-while-revalidate=600'
        : 'private, no-cache';

    const overviewResp = jsonResponse(
      {
        success: true,
        categories: catalog.categories,
        chapters: catalog.chapters,
        formulaOfTheDay: catalog.formulaOfTheDay,
        bookmarkedIds,
        isGuest: !user,
      },
      200,
      { ...cors, 'Cache-Control': cacheHeader }
    );
    if (!user && !includeDrafts) {
      await storeFvEdgeCache(url, overviewResp);
    }
    return overviewResp;
  }

  // GET /api/formulas/chapters/:chapterId
  const chapterMatch = /^\/chapters\/([^/]+)$/.exec(sub);
  if (chapterMatch && method === 'GET') {
    const chapterId = decodeURIComponent(chapterMatch[1]);
    const includeDrafts = url.searchParams.get('include_drafts') === '1' && isAdmin;
    if (!user && !includeDrafts) {
      const edgeHit = await matchFvEdgeCache(req, url);
      if (edgeHit) return edgeHit;
    }
    const page = Math.max(1, Number(url.searchParams.get('page') || 1));
    const pageSize = Math.min(200, Math.max(10, Number(url.searchParams.get('page_size') || url.searchParams.get('limit') || 100)));
    const offset = Number(url.searchParams.get('offset') ?? (page - 1) * pageSize);

    const chCacheKey = `fv:ch:${includeDrafts ? 'd' : 'l'}:${chapterId.toLowerCase()}:${pageSize}:${offset}`;
    if (!includeDrafts) {
      const cachedChap = getFvCache<Record<string, any>>(chCacheKey);
      if (cachedChap) {
        const resp = jsonResponse(cachedChap, 200, {
          ...cors,
          'Cache-Control': !user
            ? 'public, max-age=120, s-maxage=600, stale-while-revalidate=600'
            : 'private, no-cache',
        });
        if (!user) await storeFvEdgeCache(url, resp);
        return resp;
      }
    }

    const chapter = await env.DB.prepare(
      `SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE id = ? OR slug = ? LIMIT 1`
    )
      .bind(chapterId, chapterId.toLowerCase())
      .first();

    if (!chapter || (!includeDrafts && chapter.status !== 'live')) {
      return jsonResponse({ success: false, error: 'Chapter not found.' }, 404, cors);
    }

    const storedFormulaCount = Number((chapter as any).formula_count || 0);
    const needCountQuery = includeDrafts || storedFormulaCount <= 0;

    const [category, countRow, itemsRes] = await Promise.all([
      env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories WHERE id = ? LIMIT 1`)
        .bind(chapter.category_id)
        .first(),
      needCountQuery
        ? env.DB.prepare(
            includeDrafts
              ? 'SELECT COUNT(*) AS cnt FROM formulas WHERE chapter_id = ?'
              : "SELECT COUNT(*) AS cnt FROM formulas WHERE chapter_id = ? AND status = 'live'"
          )
            .bind(chapter.id)
            .first()
        : Promise.resolve({ cnt: storedFormulaCount }),
      env.DB.prepare(
        includeDrafts
          ? `SELECT ${FV_FORMULA_COLS} FROM formulas WHERE chapter_id = ? ORDER BY formula_no ASC, sort_order ASC, id ASC LIMIT ? OFFSET ?`
          : `SELECT ${FV_FORMULA_COLS} FROM formulas WHERE chapter_id = ? AND status = 'live' ORDER BY formula_no ASC, sort_order ASC, id ASC LIMIT ? OFFSET ?`
      )
        .bind(chapter.id, pageSize, offset)
        .all(),
    ]);

    const cacheHeader =
      !user && !includeDrafts
        ? 'public, max-age=120, s-maxage=600, stale-while-revalidate=600'
        : 'private, no-cache';

    const formulas = itemsRes.results || [];
    const totalCount = Number((countRow as any)?.cnt ?? storedFormulaCount ?? formulas.length);
    const payload = {
      success: true,
      chapter: {
        ...chapter,
        formula_count: totalCount,
      },
      category,
      formulas,
      total: totalCount,
      page,
      pageSize,
      hasMore: offset + formulas.length < totalCount,
    };
    if (!includeDrafts) {
      setFvCache(chCacheKey, payload, 5 * 60_000);
    }
    const chapResp = jsonResponse(payload, 200, { ...cors, 'Cache-Control': cacheHeader });
    if (!user && !includeDrafts) {
      await storeFvEdgeCache(url, chapResp);
    }
    return chapResp;
  }

  // GET /api/formulas/search
  if (sub === '/search' && method === 'GET') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const categoryId = String(url.searchParams.get('category_id') || '').trim();
    if (!q || q.length < 2) {
      return jsonResponse({ success: true, query: q, chapters: [], formulas: [] }, 200, cors);
    }
    const edgeHit = await matchFvEdgeCache(req, url);
    if (edgeHit) return edgeHit;

    const searchCacheKey = `fv:search:${categoryId}:${q}`;
    const cachedSearch = getFvCache<Record<string, any>>(searchCacheKey);
    if (cachedSearch) {
      const resp = jsonResponse(cachedSearch, 200, {
        ...cors,
        'Cache-Control': 'public, max-age=60, s-maxage=300',
      });
      await storeFvEdgeCache(url, resp);
      return resp;
    }
    const likePattern = `%${q}%`;
    const [chRes, fRes] = await Promise.all([
      env.DB.prepare(
        categoryId
          ? `SELECT ${FV_CHAPTER_COLS}
             FROM chapters
             WHERE status = 'live' AND category_id = ? AND search_text LIKE ?
             ORDER BY chapter_no ASC, sort_order ASC LIMIT 25`
          : `SELECT ${FV_CHAPTER_COLS}
             FROM chapters
             WHERE status = 'live' AND search_text LIKE ?
             ORDER BY chapter_no ASC, sort_order ASC LIMIT 25`
      )
        .bind(...(categoryId ? [categoryId, likePattern] : [likePattern]))
        .all(),
      env.DB.prepare(
        categoryId
          ? `SELECT ${FV_FORMULA_COLS} FROM formulas WHERE status = 'live' AND category_id = ? AND search_text LIKE ? ORDER BY sort_order ASC LIMIT 60`
          : `SELECT ${FV_FORMULA_COLS} FROM formulas WHERE status = 'live' AND search_text LIKE ? ORDER BY sort_order ASC LIMIT 60`
      )
        .bind(...(categoryId ? [categoryId, likePattern] : [likePattern]))
        .all(),
    ]);

    const payload = setFvCache(
      searchCacheKey,
      {
        success: true,
        query: q,
        chapters: chRes.results || [],
        formulas: fRes.results || [],
      },
      3 * 60_000
    );

    const searchResp = jsonResponse(payload, 200, {
      ...cors,
      'Cache-Control': 'public, max-age=60, s-maxage=300',
    });
    await storeFvEdgeCache(url, searchResp);
    return searchResp;
  }

  // GET /api/formulas/items — Fast subject-scoped or full formula list for subject > chapter > topic > subtopic browsing & PDF export
  if (sub === '/items' && method === 'GET') {
    const categoryId = String(url.searchParams.get('category_id') || '').trim();
    const includeDrafts = url.searchParams.get('include_drafts') === '1' && isAdmin;
    if (!user && !includeDrafts) {
      const edgeHit = await matchFvEdgeCache(req, url);
      if (edgeHit) return edgeHit;
    }
    const cacheKey = `fv:items:${includeDrafts ? 'd' : 'l'}:${categoryId || 'all'}`;
    if (!includeDrafts) {
      const cached = getFvCache<Record<string, any>>(cacheKey);
      if (cached) {
        const resp = jsonResponse(cached, 200, {
          ...cors,
          'Cache-Control': !user
            ? 'public, max-age=120, s-maxage=600, stale-while-revalidate=600'
            : 'private, no-cache',
        });
        if (!user) await storeFvEdgeCache(url, resp);
        return resp;
      }
    }

    const whereParts: string[] = [];
    const binds: any[] = [];
    if (!includeDrafts) {
      whereParts.push("f.status = 'live'");
    }
    if (categoryId && categoryId !== 'all') {
      whereParts.push('f.category_id = ?');
      binds.push(categoryId);
    }
    const whereClause = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const sql = `SELECT ${FV_FORMULA_ALIAS_COLS}, ch.title AS chapter_title, ch.chapter_no AS chapter_no, c.name AS category_name
      FROM formulas f
      LEFT JOIN chapters ch ON ch.id = f.chapter_id
      LEFT JOIN categories c ON c.id = f.category_id
      ${whereClause}
      ORDER BY c.sort_order ASC, ch.chapter_no ASC, f.sort_order ASC, f.formula_no ASC, f.id ASC
      LIMIT 5000`;
    const stmt = env.DB.prepare(sql);
    const res = binds.length > 0 ? await stmt.bind(...binds).all() : await stmt.all();
    const payload = {
      success: true,
      formulas: res.results || [],
    };
    if (!includeDrafts) {
      setFvCache(cacheKey, payload, 5 * 60_000);
    }
    const resp = jsonResponse(payload, 200, {
      ...cors,
      'Cache-Control':
        !user && !includeDrafts
          ? 'public, max-age=120, s-maxage=600, stale-while-revalidate=600'
          : 'private, no-cache',
    });
    if (!user && !includeDrafts) {
      await storeFvEdgeCache(url, resp);
    }
    return resp;
  }

  // GET /api/formulas/pdf-quota — Authoritative rolling-hour PDF quota for the signed-in user's real plan
  if (sub === '/pdf-quota' && method === 'GET') {
    if (!user?.uid || String(user.uid).startsWith('guest_')) {
      return jsonResponse(
        {
          success: true,
          planTier: 'free',
          limit: 0,
          used: 0,
          left: 0,
          nextInMin: 0,
          timestamps: [],
          windowMs: PDF_WINDOW_MS,
        },
        200,
        { ...cors, 'Cache-Control': 'private, no-store' }
      );
    }
    const planTier: 'free' | 'pro' | 'plus' = isAdmin
      ? 'plus'
      : resolveUserPlanTier
      ? await resolveUserPlanTier(user).catch(() => 'free' as const)
      : 'free';
    const limit = PDF_HOURLY_LIMITS[planTier] ?? 0;
    const nowMs = Date.now();
    const cutoff = nowMs - PDF_WINDOW_MS;
    const rowsRes = await env.DB.prepare(
      'SELECT created_at_ms FROM formula_pdf_downloads WHERE user_id = ? AND created_at_ms > ? ORDER BY created_at_ms ASC LIMIT 20'
    )
      .bind(user.uid, cutoff)
      .all()
      .catch(() => ({ results: [] }));
    const timestamps = (rowsRes.results || [])
      .map((r: any) => Number(r.created_at_ms || 0))
      .filter((t: number) => Number.isFinite(t) && t > cutoff);
    const used = timestamps.length;
    const left = Math.max(0, limit - used);
    const nextInMin =
      limit > 0 && left === 0 && timestamps.length > 0
        ? Math.max(1, Math.ceil((timestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000))
        : 0;
    return jsonResponse(
      {
        success: true,
        planTier,
        limit,
        used,
        left,
        nextInMin,
        timestamps,
        windowMs: PDF_WINDOW_MS,
      },
      200,
      { ...cors, 'Cache-Control': 'private, no-store' }
    );
  }

  // POST /api/formulas/pdf-quota/consume — Enforce & record a rolling-hour PDF download for Pro/Plus plans
  if (sub === '/pdf-quota/consume' && method === 'POST') {
    if (!user?.uid || String(user.uid).startsWith('guest_')) {
      return jsonResponse(
        {
          success: false,
          code: 'AUTH_REQUIRED',
          error: 'Sign in with a Pro or Plus plan to download formula PDFs.',
          planTier: 'free',
          limit: 0,
          used: 0,
          left: 0,
          nextInMin: 0,
          timestamps: [],
        },
        401,
        cors
      );
    }
    const planTier: 'free' | 'pro' | 'plus' = isAdmin
      ? 'plus'
      : resolveUserPlanTier
      ? await resolveUserPlanTier(user).catch(() => 'free' as const)
      : 'free';
    const limit = PDF_HOURLY_LIMITS[planTier] ?? 0;
    if (limit <= 0) {
      return jsonResponse(
        {
          success: false,
          code: 'PLAN_REQUIRED',
          error: 'PDF downloads are available on Pro and Plus plans.',
          planTier,
          limit: 0,
          used: 0,
          left: 0,
          nextInMin: 0,
          timestamps: [],
        },
        403,
        cors
      );
    }

    const nowMs = Date.now();
    const cutoff = nowMs - PDF_WINDOW_MS;
    const rowsRes = await env.DB.prepare(
      'SELECT created_at_ms FROM formula_pdf_downloads WHERE user_id = ? AND created_at_ms > ? ORDER BY created_at_ms ASC LIMIT 20'
    )
      .bind(user.uid, cutoff)
      .all()
      .catch(() => ({ results: [] }));
    const timestamps = (rowsRes.results || [])
      .map((r: any) => Number(r.created_at_ms || 0))
      .filter((t: number) => Number.isFinite(t) && t > cutoff);

    if (timestamps.length >= limit) {
      const nextInMin = Math.max(1, Math.ceil((timestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000));
      return jsonResponse(
        {
          success: false,
          code: 'QUOTA_EXCEEDED',
          error: `Hourly limit reached. Next download in ${nextInMin} min.`,
          planTier,
          limit,
          used: timestamps.length,
          left: 0,
          nextInMin,
          timestamps,
        },
        429,
        cors
      );
    }

    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const scope = String(body.scope || 'topic').slice(0, 32);
    const title = String(body.title || '').slice(0, 120);
    const formulaCount = Math.max(0, Number(body.formulaCount || 0));
    const dlId = `fpdf_${nowMs}_${crypto.randomUUID().slice(0, 6)}`;
    await env.DB.prepare(
      'INSERT INTO formula_pdf_downloads (id, user_id, scope, title, formula_count, created_at_ms) VALUES (?, ?, ?, ?, ?, ?)'
    )
      .bind(dlId, user.uid, scope, title, formulaCount, nowMs)
      .run();

    const updatedTimestamps = [...timestamps, nowMs];
    const used = updatedTimestamps.length;
    const left = Math.max(0, limit - used);
    const nextInMin =
      left === 0
        ? Math.max(1, Math.ceil((updatedTimestamps[0] + PDF_WINDOW_MS - nowMs) / 60_000))
        : 0;
    return jsonResponse(
      {
        success: true,
        planTier,
        limit,
        used,
        left,
        nextInMin,
        timestamps: updatedTimestamps,
      },
      200,
      { ...cors, 'Cache-Control': 'private, no-store' }
    );
  }

  // GET /api/formulas/export-csv — Export formulas in the canonical 9-column hierarchy CSV schema
  if (sub === '/export-csv' && method === 'GET') {
    const chapterId = String(url.searchParams.get('chapter_id') || '').trim();
    const categoryId = String(url.searchParams.get('category_id') || '').trim();
    const whereParts: string[] = [];
    const binds: any[] = [];
    if (chapterId) {
      whereParts.push('f.chapter_id = ?');
      binds.push(chapterId);
    }
    if (categoryId) {
      whereParts.push('f.category_id = ?');
      binds.push(categoryId);
    }
    const whereSql = whereParts.length > 0 ? `WHERE ${whereParts.join(' AND ')}` : '';
    const stmt = env.DB.prepare(
      `SELECT ${FV_FORMULA_ALIAS_COLS}, ch.title AS chapter_title, ch.chapter_no AS chapter_no, c.name AS category_name
       FROM formulas f
       LEFT JOIN chapters ch ON ch.id = f.chapter_id
       LEFT JOIN categories c ON c.id = f.category_id
       ${whereSql}
       ORDER BY c.sort_order ASC, ch.chapter_no ASC, f.topic ASC, f.subtopic ASC, f.sort_order ASC, f.formula_no ASC`
    );
    const rowsRes = binds.length > 0 ? await stmt.bind(...binds).all() : await stmt.all();
    const escCsv = (val: unknown): string => {
      const s = String(val ?? '');
      return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    const lines = ['subject,chapter,topic,subtopic,title,formula,note,tags,order'];
    for (const r of (rowsRes.results || []) as any[]) {
      const subject = String(r.category_name || '').trim();
      const chapter = String(r.chapter_title || '').trim();
      const topic = String(r.topic || '').trim() || chapter;
      const subtopic = String(r.subtopic || '').trim() || 'General';
      const title = String(r.title || '').trim() || `Formula #${Number(r.formula_no || 1)}`;
      const formula = String(r.formula_latex || '').trim();
      const note = String(r.note || '').trim();
      const tags = cleanPipeTags(r.tags);
      const orderVal = Number(r.sort_order || r.formula_no || '');
      lines.push(
        [
          escCsv(subject),
          escCsv(chapter),
          escCsv(topic),
          escCsv(subtopic),
          escCsv(title),
          escCsv(formula),
          escCsv(note),
          escCsv(tags),
          Number.isFinite(orderVal) && orderVal > 0 ? String(orderVal) : '',
        ].join(',')
      );
    }
    return new Response(lines.join('\n') + '\n', {
      status: 200,
      headers: {
        ...cors,
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': 'attachment; filename="boardly-formulas.csv"',
      },
    });
  }

  // GET /api/formulas/bookmarks
  if (sub === '/bookmarks' && method === 'GET') {
    if (!user?.uid) {
      return jsonResponse({ success: false, error: 'Sign in required.' }, 401, cors);
    }
    const bmRes = await env.DB.prepare(
      `SELECT ${FV_FORMULA_ALIAS_COLS}, ch.title AS chapter_title, ch.chapter_no AS chapter_no, c.name AS category_name
       FROM bookmarks b
       JOIN formulas f ON f.id = b.formula_id
       LEFT JOIN chapters ch ON ch.id = f.chapter_id
       LEFT JOIN categories c ON c.id = f.category_id
       WHERE b.user_id = ?
       ORDER BY b.created_at DESC
       LIMIT 500`
    )
      .bind(user.uid)
      .all();
    const bookmarks = bmRes.results || [];
    return jsonResponse(
      {
        success: true,
        bookmarks,
        bookmarkedIds: bookmarks.map((r: any) => String(r.id)),
      },
      200,
      cors
    );
  }

  // POST /api/formulas/bookmarks/toggle
  if (sub === '/bookmarks/toggle' && method === 'POST') {
    if (!user?.uid) {
      return jsonResponse({ success: false, error: 'Sign in required to save bookmarks.' }, 401, cors);
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const formulaId = String(body.formula_id || body.formulaId || '').trim();
    const formula = await env.DB.prepare('SELECT id, category_id, chapter_id FROM formulas WHERE id = ? LIMIT 1')
      .bind(formulaId)
      .first();
    if (!formula) {
      return jsonResponse({ success: false, error: 'Formula not found.' }, 404, cors);
    }
    const existing = await env.DB.prepare(
      'SELECT id FROM bookmarks WHERE user_id = ? AND formula_id = ? LIMIT 1'
    )
      .bind(user.uid, formulaId)
      .first();

    if (existing) {
      await env.DB.prepare('DELETE FROM bookmarks WHERE user_id = ? AND formula_id = ?')
        .bind(user.uid, formulaId)
        .run();
    } else {
      await env.DB.prepare(
        'INSERT OR IGNORE INTO bookmarks (user_id, formula_id, category_id, chapter_id) VALUES (?, ?, ?, ?)'
      )
        .bind(user.uid, formulaId, String(formula.category_id || ''), String(formula.chapter_id || ''))
        .run();
    }
    const allBm = await env.DB.prepare('SELECT formula_id FROM bookmarks WHERE user_id = ? LIMIT 500')
      .bind(user.uid)
      .all();
    return jsonResponse(
      {
        success: true,
        bookmarked: !existing,
        formulaId,
        bookmarkedIds: (allBm.results || []).map((r: any) => String(r.formula_id)),
      },
      200,
      cors
    );
  }

  // POST /api/formulas/reports
  if (sub === '/reports' && method === 'POST') {
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const formulaId = String(body.formula_id || body.formulaId || '').trim();
    const reason = String(body.reason || 'incorrect_formula').trim();
    const details = String(body.details || '').trim();
    const formula = await env.DB.prepare('SELECT id, category_id, chapter_id, formula_latex FROM formulas WHERE id = ? LIMIT 1')
      .bind(formulaId)
      .first();
    if (!formula) {
      return jsonResponse({ success: false, error: 'Formula not found.' }, 404, cors);
    }
    const id = `frep_${Date.now()}_${crypto.randomUUID().slice(0, 6)}`;
    await env.DB.prepare(
      `INSERT INTO formula_reports (
        id, formula_id, category_id, chapter_id, user_id, reason, details, formula_latex_snapshot, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'open')`
    )
      .bind(
        id,
        String(formula.id),
        String(formula.category_id || ''),
        String(formula.chapter_id || ''),
        String(user?.uid || 'guest'),
        reason,
        details,
        String(formula.formula_latex || '')
      )
      .run();
    return jsonResponse({ success: true, reportId: id }, 201, cors);
  }

  // GET /api/formulas/reports (Admin)
  if (sub === '/reports' && method === 'GET') {
    if (!isAdmin) {
      return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    }
    const statusFilter = String(url.searchParams.get('status') || 'all').trim();
    const repRes = await env.DB.prepare(
      statusFilter !== 'all'
        ? `SELECT ${FV_REPORT_ALIAS_COLS}, f.formula_no, f.formula_latex, ch.title AS chapter_title, c.name AS category_name
           FROM formula_reports r
           LEFT JOIN formulas f ON f.id = r.formula_id
           LEFT JOIN chapters ch ON ch.id = r.chapter_id
           LEFT JOIN categories c ON c.id = r.category_id
           WHERE r.status = ?
           ORDER BY r.created_at DESC LIMIT 200`
        : `SELECT ${FV_REPORT_ALIAS_COLS}, f.formula_no, f.formula_latex, ch.title AS chapter_title, c.name AS category_name
           FROM formula_reports r
           LEFT JOIN formulas f ON f.id = r.formula_id
           LEFT JOIN chapters ch ON ch.id = r.chapter_id
           LEFT JOIN categories c ON c.id = r.category_id
           ORDER BY r.created_at DESC LIMIT 200`
    )
      .bind(...(statusFilter !== 'all' ? [statusFilter] : []))
      .all()
      .catch(() => ({ results: [] }));
    const logRes = await env.DB.prepare(
      `SELECT ${FV_IMPORT_LOG_ALIAS_COLS}, c.name AS category_name
       FROM import_logs l
       LEFT JOIN categories c ON c.id = l.category_id
       ORDER BY l.created_at DESC LIMIT 100`
    )
      .all()
      .catch(() => ({ results: [] }));
    return jsonResponse(
      {
        success: true,
        reports: repRes.results || [],
        importLogs: logRes.results || [],
      },
      200,
      cors
    );
  }

  // PATCH /api/formulas/reports/:id (Admin)
  const repMatch = /^\/reports\/([^/]+)$/.exec(sub);
  if (repMatch && method === 'PATCH') {
    if (!isAdmin) {
      return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    }
    const repId = decodeURIComponent(repMatch[1]);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const status = String(body.status || 'resolved').trim();
    await env.DB.prepare(
      "UPDATE formula_reports SET status = ?, resolved_by = ?, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(status, String(user?.email || user?.uid || 'admin'), repId)
      .run();
    return jsonResponse({ success: true }, 200, cors);
  }

  // GET /api/formulas/health & POST /api/formulas/health/fix (Admin — cached 2 min, read-only)
  if (sub === '/health' && method === 'GET') {
    if (!isAdmin) {
      return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    }
    const cachedHealth = getFvCache<Record<string, any>>('fv:health');
    if (cachedHealth) {
      return jsonResponse(cachedHealth, 200, cors);
    }
    const [catsRes, chapsRes, formsRes, openReportsRes] = await Promise.all([
      env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories`).all(),
      env.DB.prepare(
        `SELECT ${FV_CHAPTER_COLS} FROM chapters ORDER BY category_id ASC, chapter_no ASC, sort_order ASC`
      ).all(),
      env.DB.prepare(
        `SELECT ${FV_FORMULA_COLS} FROM formulas ORDER BY chapter_id ASC, formula_no ASC, sort_order ASC`
      ).all(),
      env.DB.prepare("SELECT COUNT(*) AS cnt FROM formula_reports WHERE status = 'open'")
        .first()
        .catch(() => ({ cnt: 0 })),
    ]);
    const cats = catsRes.results || [];
    const chaps = chapsRes.results || [];
    const forms = formsRes.results || [];
    const openReportsCount = Number((openReportsRes as any)?.cnt || 0);
    const chapMap = new Map<string, any>(chaps.map((c: any) => [String(c.id), c]));
    const catMap = new Map<string, any>(cats.map((c: any) => [String(c.id), c]));

    const emptyChapters = chaps
      .filter((ch: any) => !forms.some((f: any) => f.chapter_id === ch.id))
      .map((ch: any) => ({
        ...ch,
        chapter_no: Number(ch.chapter_no || 1),
        category_name: catMap.get(String(ch.category_id))?.name || '',
      }));

    const brokenFormulas: any[] = [];
    const missingNoteFormulas: any[] = [];
    for (const f of forms as any[]) {
      const check = validateMath(String(f.formula_latex || ''));
      if (!check.valid) {
        brokenFormulas.push({
          ...f,
          formula_no: Number(f.formula_no || 1),
          error: check.error || 'Invalid LaTeX',
          render_error: check.error || 'Invalid LaTeX',
          chapter_title: chapMap.get(String(f.chapter_id))?.title || '',
          category_name: catMap.get(String(f.category_id))?.name || '',
        });
      }
      if (!String(f.note || '').trim()) {
        missingNoteFormulas.push({
          id: f.id,
          formula_no: Number(f.formula_no || 1),
          formula_latex: f.formula_latex,
          chapter_id: f.chapter_id,
          chapter_title: chapMap.get(String(f.chapter_id))?.title || '',
          category_id: f.category_id,
          category_name: catMap.get(String(f.category_id))?.name || '',
        });
      }
    }

    // Detect duplicate / non-sequential chapters per category
    const duplicateChapters: Array<{
      chapter: any;
      duplicateOfId?: string;
      reason: string;
      category_name: string;
    }> = [];
    const chapsByCat = new Map<string, any[]>();
    for (const ch of chaps as any[]) {
      const cid = String(ch.category_id || '');
      const list = chapsByCat.get(cid) || [];
      list.push(ch);
      chapsByCat.set(cid, list);
    }
    for (const [cid, catChaps] of chapsByCat.entries()) {
      const catName = catMap.get(cid)?.name || '';
      const byChNo = new Map<number, any[]>();
      const byChTitle = new Map<string, any[]>();
      const flaggedChapIds = new Set<string>();

      for (const ch of catChaps) {
        const no = Number(ch.chapter_no || 0);
        const listNo = byChNo.get(no) || [];
        listNo.push(ch);
        byChNo.set(no, listNo);

        const key = normalizeWorkerChapterMatchKey(String(ch.title || ''));
        if (key) {
          const listTitle = byChTitle.get(key) || [];
          listTitle.push(ch);
          byChTitle.set(key, listTitle);
        }
      }

      for (const [no, group] of byChNo.entries()) {
        if (group.length > 1) {
          for (let i = 1; i < group.length; i++) {
            flaggedChapIds.add(String(group[i].id));
            duplicateChapters.push({
              chapter: group[i],
              duplicateOfId: String(group[0].id),
              category_name: catName,
              reason: `Duplicate chapter number #${String(no).padStart(2, '0')} (${group.length} chapters in ${catName || 'category'})`,
            });
          }
        }
      }

      for (const [, group] of byChTitle.entries()) {
        if (group.length > 1) {
          for (let i = 1; i < group.length; i++) {
            if (!flaggedChapIds.has(String(group[i].id))) {
              flaggedChapIds.add(String(group[i].id));
              duplicateChapters.push({
                chapter: group[i],
                duplicateOfId: String(group[0].id),
                category_name: catName,
                reason: `Duplicate chapter title "${group[i].title}" (${group.length} copies)`,
              });
            }
          }
        }
      }

      const sortedChaps = [...catChaps].sort(
        (a, b) =>
          Number(a.chapter_no || 0) - Number(b.chapter_no || 0) ||
          Number(a.sort_order || 0) - Number(b.sort_order || 0)
      );
      sortedChaps.forEach((ch, idx) => {
        const expected = idx + 1;
        const actual = Number(ch.chapter_no || 0);
        if (actual !== expected && !flaggedChapIds.has(String(ch.id))) {
          flaggedChapIds.add(String(ch.id));
          duplicateChapters.push({
            chapter: ch,
            category_name: catName,
            reason: `Non-sequential chapter number #${String(actual).padStart(2, '0')} (expected #${String(expected).padStart(2, '0')})`,
          });
        }
      });
    }

    // Detect duplicate formula_no, identical LaTeX, and non-sequential formula_no per chapter
    const duplicateFormulas: Array<{
      formula: any;
      duplicateOfId: string;
      reason: string;
      chapter_id: string;
      chapter_title: string;
      category_name: string;
    }> = [];

    const formsByChap = new Map<string, any[]>();
    for (const f of forms as any[]) {
      const chId = String(f.chapter_id || '');
      const list = formsByChap.get(chId) || [];
      list.push(f);
      formsByChap.set(chId, list);
    }

    for (const [chId, chFormulas] of formsByChap.entries()) {
      const ch = chapMap.get(chId);
      const chTitle = ch?.title || '';
      const catName = catMap.get(String(ch?.category_id || chFormulas[0]?.category_id || ''))?.name || '';
      const byNo = new Map<number, any[]>();
      const byLatex = new Map<string, any[]>();
      const flaggedIds = new Set<string>();

      for (const f of chFormulas) {
        const no = Number(f.formula_no || 0);
        const listNo = byNo.get(no) || [];
        listNo.push(f);
        byNo.set(no, listNo);

        const normLatex = normalizeLatexComparisonKey(String(f.formula_latex || ''));
        if (normLatex) {
          const listLatex = byLatex.get(normLatex) || [];
          listLatex.push(f);
          byLatex.set(normLatex, listLatex);
        }
      }

      for (const [no, group] of byNo.entries()) {
        if (group.length > 1) {
          for (let i = 1; i < group.length; i++) {
            flaggedIds.add(String(group[i].id));
            duplicateFormulas.push({
              formula: group[i],
              duplicateOfId: String(group[0].id),
              chapter_id: chId,
              chapter_title: chTitle,
              category_name: catName,
              reason: `Duplicate formula_no #${no} (${group.length} formulas)`,
            });
          }
        }
      }

      for (const [, group] of byLatex.entries()) {
        if (group.length > 1) {
          for (let i = 1; i < group.length; i++) {
            if (!flaggedIds.has(String(group[i].id))) {
              flaggedIds.add(String(group[i].id));
              duplicateFormulas.push({
                formula: group[i],
                duplicateOfId: String(group[0].id),
                chapter_id: chId,
                chapter_title: chTitle,
                category_name: catName,
                reason: `Identical LaTeX expression (${group.length} copies)`,
              });
            }
          }
        }
      }

      const sortedForms = [...chFormulas].sort(
        (a, b) =>
          Number(a.formula_no || 0) - Number(b.formula_no || 0) ||
          Number(a.sort_order || 0) - Number(b.sort_order || 0)
      );
      sortedForms.forEach((f, idx) => {
        const expected = idx + 1;
        const actual = Number(f.formula_no || 0);
        if (actual !== expected && !flaggedIds.has(String(f.id))) {
          flaggedIds.add(String(f.id));
          duplicateFormulas.push({
            formula: f,
            duplicateOfId: String(f.id),
            chapter_id: chId,
            chapter_title: chTitle,
            category_name: catName,
            reason: `Non-sequential formula_no #${actual} (expected #${expected})`,
          });
        }
      });
    }

    const totalDuplicatesCount = duplicateFormulas.length + duplicateChapters.length;
    const liveFormulas = (forms as any[]).filter((f) => f.status === 'live').length;
    const draftFormulas = (forms as any[]).filter((f) => f.status === 'draft').length;

    const healthPayload = {
      ok:
        brokenFormulas.length === 0 &&
        emptyChapters.length === 0 &&
        totalDuplicatesCount === 0,
      totalCategories: cats.length,
      totalChapters: chaps.length,
      totalFormulas: forms.length,
      liveFormulas,
      draftFormulas,
      brokenFormulasCount: brokenFormulas.length,
      brokenLatexCount: brokenFormulas.length,
      emptyChaptersCount: emptyChapters.length,
      duplicateFormulasCount: totalDuplicatesCount,
      duplicateChaptersCount: duplicateChapters.length,
      duplicateNumbersCount: totalDuplicatesCount,
      openReportsCount,
      missingNoteCount: missingNoteFormulas.length,
      stalePdfCount: 0,
      brokenFormulas,
      brokenLatexFormulas: brokenFormulas,
      emptyChapters,
      duplicateFormulas,
      duplicateChapters,
      duplicateNumbers: duplicateFormulas,
      missingNoteFormulas: missingNoteFormulas.slice(0, 50),
      stalePdfChapters: [],
    };

    const fullHealthResp = setFvCache(
      'fv:health',
      {
        success: true,
        ...healthPayload,
        health: healthPayload,
      },
      2 * 60_000
    );

    return jsonResponse(fullHealthResp, 200, cors);
  }

  if (sub === '/health/fix' && method === 'POST') {
    if (!isAdmin) {
      return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const action = String(body.action || 'all');
    let fixedCount = 0;

    if (
      action === 'all' ||
      action === 'delete_empty_chapters' ||
      action === 'remove_empty_chapters'
    ) {
      const emptyRes = await env.DB.prepare(
        `SELECT id FROM chapters
         WHERE NOT EXISTS (SELECT 1 FROM formulas f WHERE f.chapter_id = chapters.id)`
      ).all();
      const emptyIds = (emptyRes.results || []).map((r: any) => String(r.id));
      if (emptyIds.length > 0) {
        const delStmts = emptyIds.map((id: string) =>
          env.DB.prepare('DELETE FROM chapters WHERE id = ?').bind(id)
        );
        await runBatchedD1(env.DB, delStmts);
        fixedCount += emptyIds.length;
      }
    }

    if (
      action === 'all' ||
      action === 'deduplicate' ||
      action === 'renumber' ||
      action === 'delete_empty_chapters' ||
      action === 'remove_empty_chapters'
    ) {
      const stats = await normalizeFormulaVaultD1Numbering(env.DB);
      fixedCount +=
        stats.fixedChapters + stats.removedDuplicateFormulas + stats.renumberedFormulas;
    }

    return jsonResponse(
      {
        success: true,
        fixedCount,
        message: `Normalized chapter & formula numbering and removed duplicates (${fixedCount} updates).`,
      },
      200,
      cors
    );
  }

  // ADMIN CRUD: Categories (/api/formulas/categories, /api/formulas/categories/:id, /api/formulas/categories/reorder)
  if (sub === '/categories' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const name = String(body.name || '').trim();
    if (!name) return jsonResponse({ success: false, error: 'Category name is required.' }, 400, cors);
    const slug = buildFormulaSlug(name);
    const id = `cat_${slug}`;
    const description = String(body.description || '').trim();
    const status = body.status === 'draft' ? 'draft' : 'live';
    const guestAccess = body.guest_access === 0 || body.guest_access === false ? 0 : 1;
    const searchText = buildFormulaSearchText([name, slug, description]);
    await env.DB.prepare(
      `INSERT INTO categories (id, name, slug, description, sort_order, chapter_count, formula_count, status, guest_access, search_text)
       VALUES (?, ?, ?, ?, 99, 0, 0, ?, ?, ?)`
    )
      .bind(id, name, slug, description, status, guestAccess, searchText)
      .run();
    const category = await env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories WHERE id = ? LIMIT 1`).bind(id).first();
    return jsonResponse({ success: true, category }, 201, cors);
  }

  if (sub === '/categories/reorder' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const ids: string[] = Array.isArray(body.orderedIds) ? body.orderedIds : [];
    const stmts = ids.map((id, idx) =>
      env.DB.prepare('UPDATE categories SET sort_order = ? WHERE id = ?').bind(idx + 1, String(id))
    );
    if (stmts.length > 0) await env.DB.batch(stmts);
    return jsonResponse({ success: true }, 200, cors);
  }

  const catIdMatch = /^\/categories\/([^/]+)$/.exec(sub);
  if (catIdMatch && (method === 'PUT' || method === 'PATCH')) {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const catId = decodeURIComponent(catIdMatch[1]);
    const existing = await env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories WHERE id = ? LIMIT 1`).bind(catId).first();
    if (!existing) return jsonResponse({ success: false, error: 'Category not found.' }, 404, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const name = body.name !== undefined ? String(body.name).trim() : String(existing.name);
    const description = body.description !== undefined ? String(body.description).trim() : String(existing.description || '');
    const status = body.status !== undefined ? (body.status === 'draft' ? 'draft' : 'live') : String(existing.status || 'live');
    const guestAccess =
      body.guest_access !== undefined
        ? body.guest_access === 0 || body.guest_access === false
          ? 0
          : 1
        : Number(existing.guest_access ?? 1);
    await env.DB.prepare(
      "UPDATE categories SET name = ?, description = ?, status = ?, guest_access = ?, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(name, description, status, guestAccess, catId)
      .run();
    const category = await env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories WHERE id = ? LIMIT 1`).bind(catId).first();
    return jsonResponse({ success: true, category }, 200, cors);
  }

  if (catIdMatch && method === 'DELETE') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const catId = decodeURIComponent(catIdMatch[1]);
    await env.DB.batch([
      env.DB.prepare('DELETE FROM formulas WHERE category_id = ?').bind(catId),
      env.DB.prepare('DELETE FROM chapters WHERE category_id = ?').bind(catId),
      env.DB.prepare('DELETE FROM categories WHERE id = ?').bind(catId),
    ]);
    return jsonResponse({ success: true }, 200, cors);
  }

  // ADMIN CRUD: Chapters (/api/formulas/chapters, /api/formulas/chapters/:id, /api/formulas/chapters/reorder)
  if (sub === '/chapters' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const categoryId = String(body.category_id || '').trim();
    const rawTitle = String(body.title || '').trim();
    if (!categoryId || !rawTitle) {
      return jsonResponse({ success: false, error: 'category_id and title are required.' }, 400, cors);
    }
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM chapters WHERE category_id = ?')
      .bind(categoryId)
      .first();
    const existingCount = Number((countRow as any)?.cnt || 0);
    const extracted = extractWorkerLeadingChapterNoAndTitle(rawTitle, Number(body.chapter_no || 0));
    const title = extracted.cleanTitle || rawTitle;
    const requestedNo =
      Number(body.chapter_no) > 0
        ? Number(body.chapter_no)
        : extracted.chapterNo || existingCount + 1;
    const subtopics = String(body.subtopics || '').trim();
    const status = body.status === 'draft' ? 'draft' : 'live';
    const slug = buildFormulaSlug(title);
    const id = `chap_${buildFormulaSlug(categoryId)}_${slug}_${Date.now().toString(36)}`;
    const searchText = buildFormulaSearchText([requestedNo, title, subtopics]);
    await env.DB.prepare(
      `INSERT INTO chapters (
        id, category_id, chapter_no, title, slug, subtopics, sort_order, formula_count, status, search_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
    )
      .bind(id, categoryId, requestedNo, title, slug, subtopics, requestedNo, status, searchText)
      .run();
    await repositionChapterNumberD1(env.DB, categoryId, id, requestedNo);
    await recalculateFormulaVaultD1Counts(env.DB, categoryId);
    const chapter = await env.DB.prepare(`SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE id = ? LIMIT 1`).bind(id).first();
    return jsonResponse({ success: true, chapter }, 201, cors);
  }

  if (sub === '/chapters/reorder' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const ids: string[] = Array.isArray(body.orderedIds) ? body.orderedIds : [];
    const stmts = ids.map((id, idx) =>
      env.DB.prepare(
        "UPDATE chapters SET sort_order = ?, chapter_no = ?, updated_at = datetime('now') WHERE id = ?"
      ).bind(idx + 1, idx + 1, String(id))
    );
    if (stmts.length > 0) await runBatchedD1(env.DB, stmts);
    if (body.category_id) {
      await recalculateFormulaVaultD1Counts(env.DB, String(body.category_id));
    }
    return jsonResponse({ success: true }, 200, cors);
  }

  if (chapterMatch && (method === 'PUT' || method === 'PATCH')) {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const chapId = decodeURIComponent(chapterMatch[1]);
    const existing = await env.DB.prepare(`SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE id = ? LIMIT 1`).bind(chapId).first();
    if (!existing) return jsonResponse({ success: false, error: 'Chapter not found.' }, 404, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const rawTitle = body.title !== undefined ? String(body.title).trim() : String(existing.title);
    const extracted = extractWorkerLeadingChapterNoAndTitle(rawTitle, Number(existing.chapter_no || 1));
    const title = extracted.cleanTitle || rawTitle;
    const chapterNo =
      body.chapter_no !== undefined && Number.isFinite(Number(body.chapter_no))
        ? Math.max(1, Number(body.chapter_no))
        : Number(existing.chapter_no || 1);
    const subtopics =
      body.subtopics !== undefined ? String(body.subtopics).trim() : String(existing.subtopics || '');
    const status =
      body.status !== undefined
        ? body.status === 'draft'
          ? 'draft'
          : 'live'
        : String(existing.status || 'live');
    const searchText = buildFormulaSearchText([chapterNo, title, subtopics]);
    await env.DB.prepare(
      "UPDATE chapters SET chapter_no = ?, title = ?, subtopics = ?, status = ?, search_text = ?, updated_at = datetime('now') WHERE id = ?"
    )
      .bind(chapterNo, title, subtopics, status, searchText, chapId)
      .run();
    if (body.chapter_no !== undefined) {
      await repositionChapterNumberD1(env.DB, String(existing.category_id), chapId, chapterNo);
    }
    await recalculateFormulaVaultD1Counts(env.DB, String(existing.category_id));
    const chapter = await env.DB.prepare(`SELECT ${FV_CHAPTER_COLS} FROM chapters WHERE id = ? LIMIT 1`).bind(chapId).first();
    return jsonResponse({ success: true, chapter }, 200, cors);
  }

  if (chapterMatch && method === 'DELETE') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const chapId = decodeURIComponent(chapterMatch[1]);
    const existing = await env.DB.prepare('SELECT id, category_id FROM chapters WHERE id = ? LIMIT 1').bind(chapId).first();
    await env.DB.batch([
      env.DB.prepare('DELETE FROM formulas WHERE chapter_id = ?').bind(chapId),
      env.DB.prepare('DELETE FROM chapters WHERE id = ?').bind(chapId),
    ]);
    if (existing?.category_id) {
      await normalizeFormulaVaultD1Numbering(env.DB, String(existing.category_id));
    }
    return jsonResponse({ success: true }, 200, cors);
  }

  // ADMIN CRUD: Formula Items (/api/formulas/items, /api/formulas/items/:id, /api/formulas/items/reorder)
  if (sub === '/items' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const chapterId = String(body.chapter_id || '').trim();
    let categoryId = String(body.category_id || '').trim();
    const formulaLatex = String(body.formula_latex || '').trim();
    if (!chapterId || !formulaLatex) {
      return jsonResponse({ success: false, error: 'chapter_id and formula_latex are required.' }, 400, cors);
    }
    if (!categoryId) {
      const chapRow = await env.DB.prepare('SELECT category_id FROM chapters WHERE id = ?')
        .bind(chapterId)
        .first();
      categoryId = String((chapRow as any)?.category_id || '').trim();
    }
    if (!categoryId) {
      return jsonResponse({ success: false, error: 'Target chapter not found.' }, 404, cors);
    }
    const mathCheck = validateMath(formulaLatex);
    if (!mathCheck.valid) {
      return jsonResponse({ success: false, error: `Invalid LaTeX: ${mathCheck.error || 'syntax error'}` }, 400, cors);
    }
    const countRow = await env.DB.prepare('SELECT COUNT(*) AS cnt FROM formulas WHERE chapter_id = ?')
      .bind(chapterId)
      .first();
    const existingCount = Number((countRow as any)?.cnt || 0);
    const formulaNo =
      body.formula_no !== undefined && Number(body.formula_no) > 0
        ? Math.max(1, Number(body.formula_no))
        : existingCount + 1;
    const title = String(body.title || '').trim();
    const note = String(body.note || '').trim();
    const topic = String(body.topic || '').trim();
    const subtopic = String(body.subtopic || '').trim() || (topic ? 'General' : '');
    const tags = cleanPipeTags(body.tags);
    const plainText = String(body.plain_text || body.formula_plain || formulaLatex).trim();
    const status = body.status === 'draft' ? 'draft' : 'live';
    const id = `form_${chapterId}_${formulaNo}_${Date.now().toString(36)}`;
    const searchText = buildFormulaSearchText([title, topic, subtopic, tags.replace(/\|/g, ' '), formulaLatex, plainText, note]);
    await env.DB.prepare(
      `INSERT INTO formulas (
        id, category_id, chapter_id, formula_no, title, formula_latex, plain_text, note, topic, subtopic, tags, status, sort_order, is_render_valid, render_error, search_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, '', ?)`
    )
      .bind(id, categoryId, chapterId, formulaNo, title, formulaLatex, plainText, note, topic, subtopic, tags, status, formulaNo, searchText)
      .run();
    await repositionFormulaNumberD1(env.DB, chapterId, id, formulaNo);
    await recalculateFormulaVaultD1Counts(env.DB, categoryId);
    const formula = await env.DB.prepare(`SELECT ${FV_FORMULA_COLS} FROM formulas WHERE id = ? LIMIT 1`).bind(id).first();
    return jsonResponse({ success: true, formula }, 201, cors);
  }

  if (sub === '/items/reorder' && method === 'POST') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const ids: string[] = Array.isArray(body.orderedIds) ? body.orderedIds : [];
    const stmts = ids.map((id, idx) =>
      env.DB.prepare(
        "UPDATE formulas SET sort_order = ?, formula_no = ?, updated_at = datetime('now') WHERE id = ?"
      ).bind(idx + 1, idx + 1, String(id))
    );
    if (stmts.length > 0) await runBatchedD1(env.DB, stmts);
    return jsonResponse({ success: true }, 200, cors);
  }

  const itemMatch = /^\/items\/([^/]+)$/.exec(sub);
  if (itemMatch && (method === 'PUT' || method === 'PATCH')) {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const itemId = decodeURIComponent(itemMatch[1]);
    const existing = await env.DB.prepare(`SELECT ${FV_FORMULA_COLS} FROM formulas WHERE id = ? LIMIT 1`).bind(itemId).first();
    if (!existing) return jsonResponse({ success: false, error: 'Formula not found.' }, 404, cors);
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const formulaLatex =
      body.formula_latex !== undefined ? String(body.formula_latex).trim() : String(existing.formula_latex);
    const mathCheck = validateMath(formulaLatex);
    if (!mathCheck.valid) {
      return jsonResponse({ success: false, error: `Invalid LaTeX: ${mathCheck.error || 'syntax error'}` }, 400, cors);
    }
    const formulaNo =
      body.formula_no !== undefined && Number.isFinite(Number(body.formula_no))
        ? Math.max(1, Number(body.formula_no))
        : Number(existing.formula_no || 1);
    const title = body.title !== undefined ? String(body.title).trim() : String(existing.title || '');
    const note = body.note !== undefined ? String(body.note).trim() : String(existing.note || '');
    const topic = body.topic !== undefined ? String(body.topic).trim() : String((existing as any).topic || '');
    const subtopic =
      body.subtopic !== undefined
        ? String(body.subtopic).trim() || (topic ? 'General' : '')
        : String((existing as any).subtopic || '');
    const tags =
      body.tags !== undefined ? cleanPipeTags(body.tags) : String((existing as any).tags || '');
    const plainText =
      body.plain_text !== undefined
        ? String(body.plain_text).trim()
        : body.formula_plain !== undefined
        ? String(body.formula_plain).trim()
        : String(existing.plain_text || formulaLatex);
    const status =
      body.status !== undefined
        ? body.status === 'draft'
          ? 'draft'
          : 'live'
        : String(existing.status || 'live');
    const chapterId =
      body.chapter_id !== undefined ? String(body.chapter_id).trim() : String(existing.chapter_id);
    const categoryId =
      body.category_id !== undefined ? String(body.category_id).trim() : String(existing.category_id);
    const searchText = buildFormulaSearchText([title, topic, subtopic, tags.replace(/\|/g, ' '), formulaLatex, plainText, note]);
    await env.DB.prepare(
      `UPDATE formulas
       SET category_id = ?, chapter_id = ?, formula_no = ?, title = ?, formula_latex = ?, plain_text = ?, note = ?, topic = ?, subtopic = ?, tags = ?, status = ?, search_text = ?, updated_at = datetime('now')
       WHERE id = ?`
    )
      .bind(categoryId, chapterId, formulaNo, title, formulaLatex, plainText, note, topic, subtopic, tags, status, searchText, itemId)
      .run();
    if (body.formula_no !== undefined || chapterId !== String(existing.chapter_id)) {
      await repositionFormulaNumberD1(env.DB, chapterId, itemId, formulaNo);
      if (chapterId !== String(existing.chapter_id)) {
        await normalizeFormulaVaultD1Numbering(env.DB, String(existing.category_id));
      }
    }
    await recalculateFormulaVaultD1Counts(env.DB, categoryId);
    const formula = await env.DB.prepare(`SELECT ${FV_FORMULA_COLS} FROM formulas WHERE id = ? LIMIT 1`).bind(itemId).first();
    return jsonResponse({ success: true, formula }, 200, cors);
  }

  if (itemMatch && method === 'DELETE') {
    if (!isAdmin) return jsonResponse({ success: false, error: 'Forbidden' }, user ? 403 : 401, cors);
    const itemId = decodeURIComponent(itemMatch[1]);
    const existing = await env.DB.prepare('SELECT id, category_id FROM formulas WHERE id = ? LIMIT 1').bind(itemId).first();
    await env.DB.prepare('DELETE FROM formulas WHERE id = ?').bind(itemId).run();
    if (existing?.category_id) {
      await normalizeFormulaVaultD1Numbering(env.DB, String(existing.category_id));
    }
    return jsonResponse({ success: true }, 200, cors);
  }

  // POST /api/formulas/import-chunk (Admin) — Batched D1 writes (<500 limit) + live count update
  if (sub === '/import-chunk' && method === 'POST') {
    if (!isAdmin) {
      return jsonResponse({ success: false, error: 'Forbidden: Admin access required.' }, user ? 403 : 401, cors);
    }
    const body = (await req.json().catch(() => ({}))) as Record<string, any>;
    const categoryId = String(body.category_id ?? body.categoryId ?? '').trim();
    const defaultChapterId = String(body.default_chapter_id ?? body.defaultChapterId ?? '').trim();
    const duplicateStrategy: 'skip' | 'update' =
      String(body.duplicate_strategy ?? body.duplicateStrategy ?? 'skip').toLowerCase() === 'update'
        ? 'update'
        : 'skip';
    const chunkOffset = Math.max(0, Number(body.chunk_offset ?? body.chunkOffset ?? 0));
    const rows = Array.isArray(body.rows) ? body.rows : [];
    const rawCsvText = typeof body.raw_csv_text === 'string' ? body.raw_csv_text : '';
    const fileName = String(body.file_name ?? 'bulk_import.csv').trim();
    const sourceType = String(body.source_type ?? 'csv').trim();

    const cat = await env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories WHERE id = ? OR slug = ? LIMIT 1`)
      .bind(categoryId, categoryId.toLowerCase())
      .first();
    if (!cat) {
      return jsonResponse({ success: false, error: 'Target category not found.' }, 404, cors);
    }

    let csvR2Key = '';
    if (chunkOffset === 0 && rawCsvText && env.R2_BUCKET) {
      csvR2Key = `formulas/imports/${cat.slug}_${Date.now()}_${buildFormulaSlug(fileName)}.csv`;
      await env.R2_BUCKET.put(csvR2Key, rawCsvText, {
        httpMetadata: { contentType: 'text/csv; charset=utf-8' },
      }).catch(() => {});
    }

    // Preload all categories, chapters, and formulas so multi-subject CSV rows work seamlessly
    const [allCatsRes, existingChRes, existingFormRes] = await Promise.all([
      env.DB.prepare(`SELECT ${FV_CATEGORY_COLS} FROM categories ORDER BY sort_order ASC`).all(),
      env.DB.prepare(`SELECT ${FV_CHAPTER_COLS} FROM chapters ORDER BY chapter_no ASC, sort_order ASC`).all(),
      env.DB.prepare('SELECT id, category_id, chapter_id, formula_no, title, topic, subtopic, formula_latex FROM formulas').all(),
    ]);

    const allCats: any[] = [...(allCatsRes.results || [])];
    const allChapters: any[] = [...(existingChRes.results || [])];
    const allFormulas: any[] = [...(existingFormRes.results || [])];
    const touchedCategoryIds = new Set<string>([String(cat.id)]);

    const defaultChapterObj = defaultChapterId
      ? allChapters.find(
          (c) =>
            String(c.category_id) === String(cat.id) &&
            (String(c.id) === defaultChapterId ||
              String(c.slug || '').toLowerCase() === defaultChapterId.toLowerCase() ||
              normalizeWorkerChapterMatchKey(String(c.title || '')) ===
                normalizeWorkerChapterMatchKey(defaultChapterId))
        )
      : allChapters.find((c) => String(c.category_id) === String(cat.id)) || null;

    let importedCount = 0;
    let updatedCount = 0;
    let skippedCount = 0;
    const rowErrors: Array<{ rowNumber: number; reason: string }> = [];
    const writeStmts: any[] = [];

    for (let i = 0; i < rows.length; i++) {
      const r = rows[i] || {};
      const rowNum = Number(r.rowNumber ?? r.rowIndex ?? chunkOffset + i + 1);
      const rawSubject = String(r.subject ?? r.category ?? '').trim();
      const rawLatex = String(r.formula_latex ?? r.formulaLatex ?? r.latex ?? r.formula ?? '').trim();
      const rawTitle = String(r.title ?? r.name ?? '').trim();
      const rawNote = String(r.note ?? r.notes ?? r.explanation ?? '').trim();
      const rawChapterInput = String(
        r.chapter_id ?? r.chapterId ?? r.chapter ?? r.chapter_title ?? ''
      ).trim();
      const rawTopic = String(r.topic ?? '').trim();
      const rawSubtopic = String(r.subtopic ?? '').trim() || 'General';
      const rawSubtopics = String(r.subtopics ?? '').trim();
      const rawTags = cleanPipeTags(r.tags);
      const rawChapterNo = Number(r.chapter_no ?? r.chapterNo ?? 0);
      const rawOrder = Number(r.order ?? r.formula_no ?? r.formulaNo ?? 0);

      if (!rawLatex) {
        rowErrors.push({ rowNumber: rowNum, reason: 'Missing formula' });
        continue;
      }
      const mathCheck = validateMath(rawLatex);
      if (!mathCheck.valid) {
        rowErrors.push({
          rowNumber: rowNum,
          reason: `Broken LaTeX: ${mathCheck.error || 'syntax error'}`,
        });
        continue;
      }

      // Resolve target subject category (supports multi-subject CSVs or defaults to selected category)
      let rowCat: any = cat;
      if (rawSubject) {
        const subjSlug = buildFormulaSlug(rawSubject);
        const matchedCat = allCats.find(
          (c) =>
            String(c.name || '').trim().toLowerCase() === rawSubject.toLowerCase() ||
            String(c.slug || '').trim().toLowerCase() === subjSlug ||
            String(c.id || '').trim().toLowerCase() === rawSubject.toLowerCase()
        );
        if (matchedCat) {
          rowCat = matchedCat;
        } else {
          const newCatId = `cat_${subjSlug}`;
          const nextSort = allCats.reduce((m, c) => Math.max(m, Number(c.sort_order || 0)), 0) + 1;
          const catSearch = buildFormulaSearchText([rawSubject, subjSlug]);
          writeStmts.push(
            env.DB.prepare(
              `INSERT OR IGNORE INTO categories (id, name, slug, description, sort_order, chapter_count, formula_count, status, guest_access, search_text)
               VALUES (?, ?, ?, '', ?, 0, 0, 'live', 1, ?)`
            ).bind(newCatId, rawSubject, subjSlug, nextSort, catSearch)
          );
          rowCat = { id: newCatId, name: rawSubject, slug: subjSlug, sort_order: nextSort };
          allCats.push(rowCat);
        }
      }
      touchedCategoryIds.add(String(rowCat.id));

      const catChapters = allChapters.filter((ch) => String(ch.category_id) === String(rowCat.id));
      const extracted = extractWorkerLeadingChapterNoAndTitle(rawChapterInput, rawChapterNo);
      const cleanChapterTitle =
        extracted.cleanTitle ||
        (String(rowCat.id) === String(cat.id) ? String(defaultChapterObj?.title || '').trim() : '');
      const effectiveChapterNo =
        extracted.chapterNo || (Number.isFinite(rawChapterNo) && rawChapterNo > 0 ? rawChapterNo : 0);

      let chapter: any = null;
      if (rawChapterInput) {
        const targetKey = normalizeWorkerChapterMatchKey(cleanChapterTitle);
        const targetSlug = buildFormulaSlug(cleanChapterTitle);
        chapter = catChapters.find(
          (ch) =>
            String(ch.id) === rawChapterInput ||
            String(ch.title || '').toLowerCase() === cleanChapterTitle.toLowerCase() ||
            normalizeWorkerChapterMatchKey(String(ch.title || '')) === targetKey ||
            String(ch.slug || '').toLowerCase() === targetSlug ||
            (effectiveChapterNo > 0 &&
              Number(ch.chapter_no) === effectiveChapterNo &&
              (!targetKey || normalizeWorkerChapterMatchKey(String(ch.title || '')) === targetKey))
        );
        if (!chapter && cleanChapterTitle) {
          const maxChapNo = catChapters.reduce((m, c) => Math.max(m, Number(c.chapter_no || 0)), 0);
          const newChNo = effectiveChapterNo > 0 ? effectiveChapterNo : maxChapNo + 1;
          const slug = buildFormulaSlug(cleanChapterTitle);
          const newChId = `chap_${rowCat.slug}_${slug}_${Date.now().toString(36)}_${i}`;
          const searchText = buildFormulaSearchText([rowCat.name, newChNo, cleanChapterTitle, rawSubtopics || rawTopic]);
          writeStmts.push(
            env.DB.prepare(
              `INSERT INTO chapters (
                id, category_id, chapter_no, slug, title, subtopics, formula_count, sort_order, status, search_text
              ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 'live', ?)`
            ).bind(
              String(newChId),
              String(rowCat.id),
              Number(newChNo),
              String(slug),
              String(cleanChapterTitle),
              String(rawSubtopics || rawTopic || ''),
              Number(newChNo),
              String(searchText || '')
            )
          );
          chapter = {
            id: newChId,
            category_id: String(rowCat.id),
            title: cleanChapterTitle,
            subtopics: rawSubtopics || rawTopic || '',
            chapter_no: newChNo,
            slug,
          };
          allChapters.push(chapter);
        }
      } else if (defaultChapterObj && String(rowCat.id) === String(cat.id)) {
        chapter = defaultChapterObj;
      }

      if (!chapter) {
        rowErrors.push({
          rowNumber: rowNum,
          reason: 'Missing chapter and no default chapter selected',
        });
        continue;
      }

      const resolvedTopic = rawTopic || String(chapter.title || '').trim();
      const resolvedSubtopic = rawSubtopic || 'General';
      const chapFormulas = allFormulas.filter((f) => String(f.chapter_id) === String(chapter.id));
      const maxFormulaNo = chapFormulas.reduce((m, f) => Math.max(m, Number(f.formula_no || 0)), 0);
      const formulaNo = Number.isFinite(rawOrder) && rawOrder > 0 && rawOrder < 999 ? rawOrder : maxFormulaNo + 1;
      const sortOrderVal = Number.isFinite(rawOrder) && rawOrder > 0 ? rawOrder : formulaNo;

      const existingDup = chapFormulas.find((f) => {
        const sameHierarchyKey =
          rawTitle &&
          String(f.title || '').trim().toLowerCase() === rawTitle.toLowerCase() &&
          (String(f.topic || '').trim() || String(chapter.title || '').trim()).toLowerCase() ===
            resolvedTopic.toLowerCase() &&
          (String(f.subtopic || '').trim() || 'General').toLowerCase() ===
            resolvedSubtopic.toLowerCase();
        const sameLatexInTopic =
          String(f.formula_latex || '').trim().toLowerCase() === rawLatex.toLowerCase() &&
          (String(f.topic || '').trim() || String(chapter.title || '').trim()).toLowerCase() ===
            resolvedTopic.toLowerCase();
        return Boolean(sameHierarchyKey || sameLatexInTopic);
      });

      const searchText = buildFormulaSearchText([
        rowCat.name,
        chapter.title,
        resolvedTopic,
        resolvedSubtopic,
        rawTitle,
        rawLatex,
        rawNote,
        rawTags.replace(/\|/g, ' '),
      ]);

      if (existingDup) {
        if (duplicateStrategy === 'skip') {
          skippedCount += 1;
          continue;
        }
        writeStmts.push(
          env.DB.prepare(
            `UPDATE formulas
             SET category_id = ?, chapter_id = ?, formula_no = ?, title = ?, formula_latex = ?, plain_text = ?, note = ?, topic = ?, subtopic = ?, tags = ?, sort_order = ?, search_text = ?, updated_at = datetime('now')
             WHERE id = ?`
          ).bind(
            String(rowCat.id),
            String(chapter.id),
            Number(formulaNo),
            String(rawTitle || ''),
            String(rawLatex),
            String(rawLatex),
            String(rawNote || ''),
            String(resolvedTopic),
            String(resolvedSubtopic),
            String(rawTags),
            Number(sortOrderVal),
            String(searchText || ''),
            String(existingDup.id)
          )
        );
        existingDup.formula_no = formulaNo;
        existingDup.title = rawTitle;
        existingDup.topic = resolvedTopic;
        existingDup.subtopic = resolvedSubtopic;
        existingDup.formula_latex = rawLatex;
        updatedCount += 1;
      } else {
        const newId = `form_${chapter.id}_${formulaNo}_${Date.now().toString(36)}_${i}`;
        writeStmts.push(
          env.DB.prepare(
            `INSERT INTO formulas (
              id, category_id, chapter_id, formula_no, title, formula_latex, plain_text, note, topic, subtopic, tags, status, sort_order, is_render_valid, render_error, search_text
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'live', ?, 1, '', ?)`
          ).bind(
            String(newId),
            String(rowCat.id),
            String(chapter.id),
            Number(formulaNo),
            String(rawTitle || ''),
            String(rawLatex),
            String(rawLatex),
            String(rawNote || ''),
            String(resolvedTopic),
            String(resolvedSubtopic),
            String(rawTags),
            Number(sortOrderVal),
            String(searchText || '')
          )
        );
        allFormulas.push({
          id: newId,
          category_id: String(rowCat.id),
          chapter_id: String(chapter.id),
          formula_no: formulaNo,
          title: rawTitle,
          topic: resolvedTopic,
          subtopic: resolvedSubtopic,
          formula_latex: rawLatex,
        });
        importedCount += 1;
      }
    }

    // Execute batched writes in chunks of 50 statements (well under 500-write limit)
    for (let i = 0; i < writeStmts.length; i += 50) {
      await env.DB.batch(writeStmts.slice(i, i + 50));
    }

    // Refresh live chapter/category formula counts for every touched subject
    for (const cid of touchedCategoryIds) {
      await recalculateFormulaVaultD1Counts(env.DB, cid);
    }

    await env.DB.prepare(
      `INSERT INTO import_logs (
        id, category_id, chapter_id, admin_uid, source_type, file_name, csv_r2_key, duplicate_strategy, total_rows, imported_rows, updated_rows, skipped_rows, failed_rows, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'completed')`
    )
      .bind(
        `fimp_${Date.now()}_${crypto.randomUUID().slice(0, 5)}`,
        String(cat.id),
        String(defaultChapterObj?.id || ''),
        String(user?.uid || 'admin'),
        String(sourceType || 'csv'),
        String(fileName || 'bulk_import.csv'),
        String(csvR2Key || ''),
        String(duplicateStrategy || 'skip'),
        Number(rows.length),
        Number(importedCount),
        Number(updatedCount),
        Number(skippedCount),
        Number(rowErrors.length)
      )
      .run()
      .catch(() => {});

    return jsonResponse(
      {
        success: true,
        importedCount,
        updatedCount,
        skippedCount,
        failedCount: rowErrors.length,
        errors: rowErrors,
        csvR2Key,
      },
      200,
      cors
    );
  }

  return jsonResponse({ success: false, error: 'Formula endpoint not found' }, 404, cors);
}
