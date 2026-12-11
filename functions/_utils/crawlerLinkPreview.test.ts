import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Env } from '../../cloudflare/worker';
import { handleCrawlerPreviewRequest, isSocialCrawlerUserAgent } from './crawlerLinkPreview';

function fixture(): Partial<Env> {
  const db = new DatabaseSync(':memory:');
  db.exec(`
    CREATE TABLE posts(id, slug, title, description, subject, is_hidden, status, visibility);
    INSERT INTO posts VALUES
      ('post_1_demo','post_1_demo-example','Equilibrium & torque','Revision notes <and examples>. Email tutor@example.com','Physics',0,'published','public'),
      ('draft','draft-secret','DRAFT DETAILS','','Physics',0,'draft','public'),
      ('post_2_private','post_2_private-secret','PRIVATE DETAILS','','Physics',0,'published','private'),
      ('post_3_hidden','post_3_hidden-note','HIDDEN DETAILS','','Physics',1,'published','public');
    CREATE TABLE captain_tests(id, title, description, subject, question_count, visibility, status);
    INSERT INTO captain_tests VALUES
      ('gl-fast-101','Physics Challenge','','Physics',25,'public','published'),
      ('private-test','PRIVATE TEST DETAILS','','Physics',25,'private','published'),
      ('unpublished-test','UNPUBLISHED TEST DETAILS','','Physics',25,'public','unpublished');
    CREATE TABLE categories(id, name, status, guest_access);
    CREATE TABLE chapters(id, category_id, status);
    CREATE TABLE formulas(id, category_id, chapter_id, title, status);
    INSERT INTO categories VALUES ('math','Math','live',1),('limited','Limited','live',0);
    INSERT INTO chapters VALUES ('geometry','math','live'),('unlisted','math','draft'),('members','limited','live');
    INSERT INTO formulas VALUES
      ('area-circle','math','geometry','Area of a circle','live'),
      ('draft-item','math','geometry','DRAFT FORMULA DETAILS','draft'),
      ('unlisted-item','math','unlisted','DRAFT CHAPTER DETAILS','live'),
      ('members-item','limited','members','RESTRICTED FORMULA DETAILS','live');
  `);
  return {
    DB: {
      prepare(query: string) {
        const stmt = db.prepare(query);
        return { bind: (...args: string[]) => ({ first: async () => stmt.get(...args) }) };
      },
    } as unknown as Env['DB'],
  };
}

async function request(path: string, env?: Partial<Env>, method = 'GET') {
  return handleCrawlerPreviewRequest({
    request: new Request(`https://preview.example${path}`, { method, headers: { 'User-Agent': 'WhatsApp/2.26' } }),
    env,
  });
}

test('recognizes WhatsApp, Meta and other social crawler agents, not normal browsers', () => {
  for (const ua of ['WhatsApp/2.26', 'facebookexternalhit/1.1', 'meta-externalagent/1.1', 'meta-externalfetcher/1.1', 'Slackbot-LinkExpanding 1.0', 'Twitterbot/1.0']) {
    assert.equal(isSocialCrawlerUserAgent(ua), true, ua);
  }
  assert.equal(isSocialCrawlerUserAgent('Mozilla/5.0 (Linux; Android 15) Chrome/141.0 Mobile'), false);
});

test('guest-facing public cards ship correct canonical deep-link, unique copy and fetchable branded JPEG paths', async () => {
  const distinctGroups = new Set<string>();
  const exampleCases = {
    '/pricing': ['Pricing', '/pricing', 'default'],
    '/formulas': ['Formula Vault', '/formulas', 'formulas'],
    '/mcqs/physics/vectors-and-equilibrium': ['Vectors Equilibrium', '/mcqs/physics/vectors-equilibrium', 'mcqs'],
    '/study-material/subject/physics': ['Physics Notes', '/material/subject/physics', 'material'],
    '/commons?tab=trending': ['Trending', '/commons/trending', 'commons'],
    '/tests': ['Arena', '/grand-line', 'arena'],
    '/examiners': ['Examiners', '/examiners', 'default'],
  };
  for (const [path, [title, canonical, image]] of Object.entries(exampleCases)) {
    const response = await request(path);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type') || '', /text\/html/);
    assert.equal(response.headers.get('Vary'), 'User-Agent');
    const html = await response.text();
    const ogTitle = html.match(/<meta property="og:title" content="([^"]+)"\s*\/>/)?.[1] || '';
    assert.ok(ogTitle.toLowerCase().includes(title.toLowerCase()), `${path}: ${ogTitle}`);
    assert.ok(html.includes(`property="og:url" content="https://boardly.cfd${canonical}"`));
    const imagePath = `/og/boardly-${image}.jpg`;
    assert.ok(html.includes(`property="og:image" content="https://boardly.cfd${imagePath}"`));
    const bytes = readFileSync(`public${imagePath}`);
    assert.equal(bytes.readUInt16BE(0), 0xffd8);
    assert.ok(bytes.length < 100_000);
    distinctGroups.add(image);
    assert.equal(html.match(/property="og:title"/g)?.length, 1);
    assert.doesNotMatch(html, /noindex|<script|preview\.example/);
  }
  assert.equal(distinctGroups.size, 6);
});

test('confirmed published resources resolve; hidden, private, draft and unverified resources all fail closed', async () => {
  const env = fixture();
  for (const [path, title] of [
    ['/commons/post/post_1_demo', 'Equilibrium &amp; torque'],
    ['/commons/post_1_demo-example?token=do-not-emit', 'Equilibrium &amp; torque'],
    ['/study-material/post_1_demo-example', 'Equilibrium &amp; torque'],
    ['/tests/gl-fast-101-physics-challenge', 'Physics Challenge'],
    ['/formula-vault/area-circle', 'Area of a circle'],
  ]) {
    const response = await request(path, env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    const html = await response.text();
    assert.ok(html.includes(title), path);
    assert.doesNotMatch(html, /do-not-emit|tutor@example|<and examples>/);
  }
  for (const path of [
    '/commons/post/draft-secret', '/commons/post/post_2_private-secret', '/commons/post/post_3_hidden-note',
    '/commons/unknown-resource', '/tests/private-test', '/tests/unpublished-test',
    '/formulas/draft-item', '/formulas/unlisted-item', '/formulas/members-item',
    '/test/attempt-secret', '/grand-line/test/attempt-secret/result',
    '/profile/layout', '/dashboard/examiner?token=do-not-emit', '/join/invite-secret',
    '/settings/privacy?token=do-not-emit', '/garbage/token-secret',
    '/commons?tab=saved', '/mcqs/physics/token-secret', '/material/subject/token-secret',
  ]) {
    const r = await request(path, env);
    assert.equal(r.headers.get('x-robots-tag'), 'noindex, nofollow', path);
    assert.equal(r.headers.get('cache-control'), 'no-store', path);
    assert.doesNotMatch(await r.text(), /DETAILS|secret|do-not-emit|property="og:url"|rel="canonical"/, path);
  }
});

test('HEAD has metadata headers but no body', async () => {
  const r = await request('/pricing', undefined, 'HEAD');
  assert.equal(r.status, 200);
  assert.equal(r.body, null);
  assert.equal(r.headers.get('vary'), 'User-Agent');
});
