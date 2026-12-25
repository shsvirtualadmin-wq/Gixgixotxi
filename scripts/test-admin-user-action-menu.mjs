import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { getUserActionMenuPosition } from '../src/lib/adminUsersHelpers.ts';

test('user action menu fits narrow phones, desktop and short screens', () => {
  for (const [w,h] of [[320,568],[390,844],[360,640],[768,1024],[1366,768],[844,390],[320,220]]) {
    for (const y of [0,h/2,h-44]) {
      for (const guest of [true,false]) {
        const pos=getUserActionMenuPosition({top:y,bottom:y+44,right:w-8},w,h,guest);
        assert.ok(pos.left>=12 && pos.left+pos.width<=w-12);
        assert.ok(pos.top>=12 && pos.top+pos.maxHeight<=h-12);
        assert.ok(pos.width>=Math.min(304,w-24));
      }
    }
  }
});
test('all menu actions use separate full-width flex rows and preserve existing action sections', () => {
  const code=fs.readFileSync(new URL('../src/pages/admin/AdminUsersPage.tsx',import.meta.url),'utf8');
  const css=fs.readFileSync(new URL('../src/styles/adminGlass.css',import.meta.url),'utf8');
  assert.match(code,/className="ag-overlay-panel ag-user-actions-menu"/);
  for (const section of ['top','plan','role','attempts','security']) assert.match(code,new RegExp(`triggerSection\\('${section}'\\)`));
  assert.match(code,/onCopyId\(u.uid, u.uid\)/);
  assert.match(css,/\.ag-user-actions-menu > \.ag-overlay-item \{[^}]*display: flex;[^}]*width: 100%;[^}]*min-height: 44px;[^}]*gap: 12px;/s);
  assert.match(css,/\.ag-user-actions-menu \{[^}]*flex-direction: column;[^}]*overflow-y: auto;/s);
  assert.match(code,/menuRef.current\?\.contains\(event.target\)/);
});
