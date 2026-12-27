import ts from 'typescript';
import fs from 'node:fs';

/** Read the actual nested React Router declarations, excluding only catch-all error screens. */
export function appRoutePatterns(source) {
  const file = ts.createSourceFile('App.tsx', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  const paths = new Set();
  function visit(node, parent = '') {
    if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
      const opening = ts.isJsxElement(node) ? node.openingElement : node;
      if (opening.tagName.getText(file) === 'Route') {
        const attr = opening.attributes.properties.find(p => p.name?.getText(file) === 'path');
        if (attr) {
          if (!attr.initializer || !ts.isStringLiteral(attr.initializer)) {
            // The retired-feature map uses a computed /${path}/*, handled below.
            return;
          }
          const value = attr.initializer.text;
          if (value === '*') return;
          parent = value.startsWith('/') ? value : `${parent}/${value}`;
          if (!parent.startsWith('/dev/') && parent !== '/guides/:slug') paths.add(parent);
        }
        if (ts.isJsxElement(node)) node.children.forEach(child => visit(child, parent));
        return;
      }
    }
    // Retired-feature routes are real screens too; get their roots from the map's source array.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
        node.expression.name.text === 'map' && ts.isArrayLiteralExpression(node.expression.expression) &&
        node.getText(file).includes('path={`/${path}/*`}')) {
      for (const item of node.expression.expression.elements) {
        if (ts.isStringLiteral(item)) {
          paths.add(`/${item.text}`);
          paths.add(`/${item.text}/*`);
        }
      }
    }
    ts.forEachChild(node, child => visit(child, parent));
  }
  visit(file);
  return [...paths].sort();
}

export function writeRouteManifest(root, dist) {
  const patterns = appRoutePatterns(fs.readFileSync(`${root}/src/App.tsx`, 'utf8'));
  // Keep explicit legacy redirects recognized; never import broad HTTP-200 SPA rewrites.
  for (const line of fs.readFileSync(`${root}/public/_redirects`, 'utf8').split('\n')) {
    const [from, , status] = line.trim().split(/\s+/);
    if (status === '301' && from.startsWith('/')) patterns.push(from.replace(/:splat/g, '*'));
  }
  const pages = [];
  function scan(dir, prefix = '') {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name === 'assets') continue;
      const name = `${prefix}/${entry.name}`;
      if (entry.isDirectory()) scan(`${dir}/${entry.name}`, name);
      else if (entry.name.endsWith('.html')) {
        pages.push(name === '/index.html' ? '/' : name.replace(/\.html$/, ''));
      }
    }
  }
  scan(dist);
  fs.writeFileSync(`${dist}/_route-manifest.json`, JSON.stringify({ patterns: [...new Set(patterns)], pages }));
}
