import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { runInNewContext } from 'node:vm';
import { build } from 'esbuild';
import ts from 'typescript';

// Load a real implementation without initializing Firebase or a browser.
function loadFunction(relativeFile, name, globals) {
  const source = readFileSync(new URL(relativeFile, import.meta.url), 'utf8');
  const ast = ts.createSourceFile(relativeFile, source, ts.ScriptTarget.Latest, true);
  const declaration = ast.statements.find(
    (node) => ts.isFunctionDeclaration(node) && node.name?.text === name
  );
  assert.ok(declaration, `Expected ${name} in ${relativeFile}`);
  const { outputText } = ts.transpileModule(declaration.getText(ast), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  });
  return runInNewContext(`${outputText}\n${name}`, { exports: {}, ...globals });
}

const built = await build({ entryPoints: ['src/config/studentNav.ts'], bundle: true, format: 'esm', write: false });
const { resolveActiveStudentSidebarId } = await import(
  'data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64')
);

test('dedicated sidebar routes win over stale optimistic primary navigation', () => {
  for (const [route, expected] of [
    ['/dashboard/formulas/electrostatics', 'library'],
    ['/dashboard/formula-vault/kinematics', 'library'],
    ['/material/subject/physics', 'library'],
    ['/study-material/physics', 'library'],
    ['/grand-line/leaderboard', 'leaderboard'],
    ['/dashboard/leaderboard', 'leaderboard'],
    ['/settings/appearance', 'settings'],
    ['/profile/edit', 'profile'],
    ['/dashboard/ai/conversation', 'ai'],
    ['/dashboard/formulas-other', 'home'],
  ]) assert.equal(resolveActiveStudentSidebarId(route, 'home'), expected, route);
});

test('switching light, dark, and system updates first-paint inline canvas and browser chrome', () => {
  const classes = new Set(['dark']);
  const attrs = new Map();
  const style = { backgroundColor: '#09090d', color: '#f5f5f7', colorScheme: 'dark' };
  const apply = loadFunction('../src/hooks/useTheme.ts', 'applyThemeSetting', {
    document: {
      documentElement: {
        style,
        classList: { add: classes.add.bind(classes), remove: classes.delete.bind(classes) },
        setAttribute: attrs.set.bind(attrs),
      },
      querySelector: () => ({ setAttribute: (name, value) => attrs.set(`meta:${name}`, value) }),
    },
    getSystemTheme: () => 'light',
    getComputedStyle: () => ({
      getPropertyValue: (name) => {
        const tokens = readFileSync(new URL('../src/styles/brandTokens.css', import.meta.url),'utf8');
        return tokens.match(new RegExp(name + ':\\s*([^;]+);'))?.[1] ?? '';
      },
    }),
  });
  for (const [setting, resolved, backgroundColor, color] of [
    ['light', 'light', '#f8f9fa', 'var(--text)'],
    ['dark', 'dark', '#151619', 'var(--text)'],
    ['system', 'light', '#f8f9fa', 'var(--text)'],
  ]) {
    assert.equal(apply(setting), resolved);
    assert.deepEqual(style, { backgroundColor:'var(--bg)', color, colorScheme:resolved });
    assert.equal(attrs.get('data-theme'), resolved);
    assert.equal(attrs.get('data-theme-setting'), setting);
    assert.equal(attrs.get('meta:content'), backgroundColor);
    assert.deepEqual([...classes], [resolved]);
  }
});

test('a report confirms only when the server confirms creation', async () => {
  let response = Response.json({ success: true }, { status: 201 });
  const report = loadFunction('../src/services/testEngine.ts', 'reportQuestion', {
    fetch: async (url, init) => {
      assert.equal(url, '/api/mcqs/reports');
      assert.equal(init.method, 'POST');
      assert.equal(JSON.parse(init.body).mcq_id, 'q-1');
      if (response instanceof Error) throw response;
      return response;
    },
  });
  const fixture = { questionId: 'q-1', reason: 'wrong_key', userId: 'fixture-user' };
  await report(fixture);
  response = Response.json({ success: false }, { status: 500 });
  await assert.rejects(report(fixture), /HTTP 500/);
  response = new Response('<h1>Not the API</h1>', { status: 200 });
  await assert.rejects(report(fixture), /not confirmed/);
  response = Response.json({ success: false }, { status: 200 });
  await assert.rejects(report(fixture), /not confirmed/);
  response = new Error('Connection lost');
  await assert.rejects(report(fixture), /Connection lost/);
});
