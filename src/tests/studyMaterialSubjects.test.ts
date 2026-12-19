import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyStudyMaterialSubject, getStudyMaterialSubjectLabel, getStudyMaterialSubjectSlug } from '../utils/studyMaterialSubjects.ts';

test('legacy stored labels resolve to the same subject as the library route', () => {
  for (const [subject, slug] of [['Maths', 'mathematics'], ['Computer', 'computer-science'],
    ['Islamiyat', 'islamiat'], ['Pakistan–Studies', 'pakistan-studies'],
    ['Accountancy', 'accounting'], ['Economics', 'economics'], ['Urdu', 'urdu']]) {
    assert.equal(getStudyMaterialSubjectSlug(subject), slug);
    assert.equal(classifyStudyMaterialSubject({ subject }), slug);
  }
});

test('declared subjects cannot leak into another category through title, chapter, or tags', () => {
  assert.equal(classifyStudyMaterialSubject({
    subject: 'Physics', title: 'Physics with Mathematics', tags: ['Biology'],
  }), 'physics');
  assert.equal(classifyStudyMaterialSubject({ subject: 'General', title: 'Student biography', tags: [] }), null);
});

test('general posts may use unambiguous explicit titles or exact tags', () => {
  assert.equal(getStudyMaterialSubjectLabel({ subject: 'General', title: 'Class 12 Computer Science Past Papers' }), 'Computer Science');
  assert.equal(classifyStudyMaterialSubject({ subject: 'General', tags: ['chem'] }), 'chemistry');
  assert.equal(classifyStudyMaterialSubject({ subject: 'General', title: 'Chemistry and Biology notes' }), null);
  assert.equal(classifyStudyMaterialSubject({ subject: 'General', title: 'Chapter 1: Energy and equilibrium' }), null);
});
