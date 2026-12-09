import assert from 'node:assert/strict';
import test from 'node:test';
import { getStudyMaterialDownloadUrl, getStudyMaterialFileKind } from '../utils/studyMaterialAttachments.ts';

test('metadata alone is not a file, and stored keys resolve to the first-party route', () => {
  assert.equal(getStudyMaterialDownloadUrl({ name: 'notes.pdf', mimeType: 'application/pdf' }), null);
  assert.equal(getStudyMaterialDownloadUrl({ r2Key: 'commons/notes/sheet 1.pdf' }), '/api/r2/commons/notes/sheet%201.pdf');
  assert.equal(getStudyMaterialDownloadUrl({ downloadUrl: '/api/commons/r2/commons/sheet.pdf' }), '/api/r2/commons/sheet.pdf');
});

test('external URLs require HTTPS, and only actual PDFs are labeled PDF', () => {
  assert.equal(getStudyMaterialDownloadUrl({ url: 'javascript:void(0)' }), null);
  assert.equal(getStudyMaterialDownloadUrl({ url: '//example.com/file.pdf' }), null);
  assert.equal(getStudyMaterialDownloadUrl({ url: 'https://example.com/file.pdf' }), 'https://example.com/file.pdf');
  assert.equal(getStudyMaterialFileKind({ name: 'notes.pdf' }), 'PDF');
  assert.equal(getStudyMaterialFileKind({ name: 'picture.jpg' }), 'IMG');
  assert.equal(getStudyMaterialFileKind({ name: 'notes.txt', type: 'text/plain' }), 'File');
});
