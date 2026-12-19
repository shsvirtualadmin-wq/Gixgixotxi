import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { annualPkrSavingsLabel, buildPlansCatalog, catalogAnnualPkrSavingsLabel } from '../src/config/plans.ts';
import { rankRecentCommonsPosts, recentCommonsOrderSql, TRENDING_WINDOW_MS } from '../src/lib/commonsTrending.ts';
import { distinctFormulaCards } from '../src/utils/formulaVaultSearch.ts';

test('annual savings are based on actual PKR quotes without changing prices or tier names', () => {
  const defaults = buildPlansCatalog();
  const custom = buildPlansCatalog({ pro: { pricePkrMonthly: 1000, pricePkrAnnual: 12000 } as never });
  assert.equal(defaults.pro_monthly.shortName, 'Plus Monthly');
  assert.equal(defaults.plus_monthly.shortName, 'Pro Monthly');
  assert.equal(defaults.max_monthly.shortName, 'Max Monthly');
  assert.equal(custom.pro_annual.price_pkr, 12000);
  assert.equal(annualPkrSavingsLabel(custom.pro_annual), '');
  assert.equal(catalogAnnualPkrSavingsLabel(custom), '');
  assert.equal(annualPkrSavingsLabel({ price_pkr: 10000, regular_price_pkr: 12000 }), 'Save 16%');
  assert.equal(annualPkrSavingsLabel({ price_pkr: 13000, regular_price_pkr: 12000 }), '');
});

test('Trending excludes old posts before pagination and uses the same rank as the UI', () => {
  const now = Date.UTC(2026, 11, 19);
  const day = 86400000;
  const rows = [
    {id:'stale', createdAt:now - 31*day, upvotes:10000, commentCount:0 },
    {id:'older', createdAt:now - 20*day, upvotes:25, commentCount:0 },
    {id:'hot', createdAt:now - day, upvotes:10, commentCount:1 },
    {id:'new', createdAt:now, upvotes:0, commentCount:0 },
  ];
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE posts(id TEXT PRIMARY KEY, created_at INTEGER, upvotes INTEGER, comment_count INTEGER)');
  const insert = db.prepare('INSERT INTO posts VALUES (?, ?, ?, ?)');
  for (const row of rows) insert.run(row.id, row.createdAt, row.upvotes, row.commentCount);
  const expected = ['hot', 'older', 'new'];
  assert.deepEqual(rankRecentCommonsPosts(rows, now).map(row => row.id), expected);
  const list = db.prepare(`SELECT id FROM posts WHERE created_at >= ? ORDER BY ${recentCommonsOrderSql(now, true, true)} LIMIT ? OFFSET ?`);
  assert.deepEqual(list.all(now - TRENDING_WINDOW_MS, 2, 0).map(row => row.id), expected.slice(0, 2));
  assert.deepEqual(list.all(now - TRENDING_WINDOW_MS, 2, 2).map(row => row.id), expected.slice(2));
});

test('formula card dedup preserves saved IDs, cross-subject context and distinct explanations', () => {
  const base = { id:'first', category_id:'math', chapter_id:'1', subject:'Maths', chapter:'Functions', chapter_no:1, topic:'Functions', subtopic:'General', title:'Formula 1', formula_latex:'x^2', plain_text:'', note:'', tags:[], order:1, formula_no:1, sort_order:1, raw:{ title:'' } as never };
  const dupe = { ...base, id:'saved', title:'Formula 2', formula_no:2 };
  const physics = { ...base, id:'physics', category_id:'phy' };
  const explanation = { ...base, id:'explained', note:'For real x' };
  assert.deepEqual(distinctFormulaCards([base,dupe,physics,explanation], new Set(['saved'])).map(row=>row.id), ['saved','physics','explained']);
});
