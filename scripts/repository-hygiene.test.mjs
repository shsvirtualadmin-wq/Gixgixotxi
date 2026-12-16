import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

test('private runtime files and old public design exports are not tracked', () => {
  const paths = execFileSync('git',['ls-files','-z'],{encoding:'utf8'}).split('\0');
  const forbidden = /^(backups\/|public\/assets\/aistudio\/|cloudflare\/d1-seed-posts\.sql$|data\/(d1_auth_guest_tables|cloudflare_d1_posts|captain_applications|contact_inquiries|posts|program_applications|promo_codes|promo_links|promo_redemptions|study_buddy_logs|study_circles|test_results)\.json$)/;
  assert.deepEqual(paths.filter(p=>forbidden.test(p)),[]);
});

test('SEO export has only published content and allowlisted metadata', () => {
  const { posts, comments } = JSON.parse(readFileSync('data/public-posts-seo.json','utf8'));
  const allowed = new Set(['id','title','description','subject','target','type','created_at','updated_at','status','visibility']);
  assert.ok(Array.isArray(posts));
  assert.deepEqual(comments,[]);
  for(const post of posts) {
    assert.equal(post.status,'published');
    assert.equal(post.visibility,'public');
    assert.ok(Object.keys(post).every(k=>allowed.has(k)));
  }
});

test('build and API do not import the raw runtime database export', () => {
  const prerender = readFileSync('scripts/prerender.mjs','utf8');
  const api = readFileSync('functions/api/posts/[[path]].ts','utf8');
  assert.ok(prerender.includes('public-posts-seo.json'));
  assert.ok(!api.includes('seedDataset'));
  assert.ok(!api.includes('data/cloudflare_d1_posts.json'));
});
