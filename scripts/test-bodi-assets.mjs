import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import sharp from 'sharp';

const metadata = file => sharp(file).metadata();
test('PWA runtime, favicon and share images match the Bodi brand source', async () => {
  for (const name of ['manifest.json', 'site.webmanifest']) {
    const manifest = JSON.parse(await fs.readFile('public/' + name, 'utf8'));
    assert.equal(manifest.theme_color.toUpperCase(), '#6C4DFF');
    for (const icon of manifest.icons) {
      const image = await metadata('public' + icon.src);
      assert.equal(`${image.width}x${image.height}`, icon.sizes);
    }
    assert.ok(manifest.icons.some(icon => icon.purpose === 'maskable'));
  }
  assert.match(await fs.readFile('public/favicon.svg', 'utf8'), /viewBox="0 0 128 128".*data:image\/png;base64,/);
  for (const type of ['default', 'arena', 'commons', 'formulas', 'material', 'mcqs']) {
    const file = 'public/og/boardly-' + type + '.jpg';
    const image = await metadata(file);
    assert.deepEqual([image.format, image.width, image.height], ['jpeg', 1200, 630]);
    assert.ok((await fs.stat(file)).size < 100_000);
  }
  const { data: logo } = await sharp('public/bodi-logo.webp').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const { data: fallback } = await sharp('public/logo.png').ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  assert.deepEqual(fallback, logo, 'legacy asset URL should resolve to the current lockup');
});

test('PDF marks are embedded and email uses the official high-resolution Bodi PNG', async () => {
  const exported = await fs.readFile('src/constants/bodiAssets.generated.ts', 'utf8');
  for (const name of ['BODI_PDF_MARK','BODI_PDF_WATERMARK']) {
    const value = exported.match(new RegExp(`${name} = 'data:image/png;base64,([^']+)'`))?.[1];
    assert.ok(value);
    const image = await metadata(Buffer.from(value, 'base64'));
    assert.deepEqual([image.width, image.height], [320, 320]);
  }
  const email = await fs.readFile('src/lib/emails.ts', 'utf8');
  assert.ok(email.includes('<img src="https://boardly.cfd/bodi-512.png"'));
  assert.doesNotMatch(email, /BODI_EMAIL_MARK_PIXELS/);
  assert.doesNotMatch(email, /\/email\/boardly-logo\.png/);
  for (const file of ['src/server/formulaVaultRouter.ts','src/utils/testPdfExporter.ts','src/utils/formulaPdfExporter.ts','src/utils/universityPaperCover.ts']) {
    assert.match(await fs.readFile(file, 'utf8'), /BODI_PDF_MARK/);
  }
});

test('the test workspace watermark uses transparent artwork, never an opaque favicon mask', async () => {
  const css = await fs.readFile('src/styles/testWorkspace.css', 'utf8');
  const pseudo = css.match(/\.nt-workspace \.nt-qcard::before\s*\{([^}]*)\}/)?.[1];
  assert.ok(pseudo);
  const asset = pseudo.match(/background:\s*url\('\/([^']+)'\)\s*center \/ contain no-repeat/)?.[1];
  assert.equal(asset, 'bodi-proud.webp');
  assert.doesNotMatch(pseudo, /\bmask(?:-image)?\s*:|\bbackground-color\s*:/);
  const {data, info} = await sharp(`public/${asset}`).ensureAlpha().raw().toBuffer({resolveWithObject:true});
  const alpha = (x, y) => data[(y * info.width + x) * info.channels + 3];
  for (const x of [0, info.width - 1]) for (const y of [0, info.height - 1]) assert.equal(alpha(x,y), 0);
  assert.ok(alpha(Math.floor(info.width / 2), Math.floor(info.height / 2)) > 100);
});
