import assert from 'node:assert/strict';
import test from 'node:test';
import { containFormulaDialogFocus } from '../src/utils/formulaDialogFocus.ts';

function fixture() {
  const doc = Object.assign(new EventTarget(), {
    activeElement: {} as object,
    defaultView: {
      getComputedStyle: (element: { visible: boolean }) => ({ visibility: element.visible ? 'visible' : 'hidden' }),
    },
  });
  const control = (disabled = false, visible = true, tabIndex = 0) => {
    const element = {
      tabIndex, visible, getClientRects: () => [1], matches: () => disabled,
      focus: () => { doc.activeElement = element; },
    };
    return element;
  };
  const close = control();
  const copy = control();
  const save = control();
  const unavailableReport = control(true);
  const hiddenControl = control(false, false);
  const outside = control();
  const controls = [close, copy, save, unavailableReport, hiddenControl];
  const dialog = Object.assign(control(), {
    ownerDocument: doc,
    querySelectorAll: () => controls,
    contains: (element: typeof close) => controls.includes(element),
  });
  const release = containFormulaDialogFocus(dialog as unknown as HTMLElement, close as unknown as HTMLElement);
  const tab = (shiftKey = false) => {
    const event = Object.assign(new Event('keydown', { cancelable: true }), { key: 'Tab', shiftKey });
    doc.dispatchEvent(event);
    return event.defaultPrevented;
  };
  return { doc, close, copy, save, outside, release, tab };
}

test('focus starts at Close, leaves native interior Tab alone, and wraps both ways', () => {
  const { doc, close, copy, save, release, tab } = fixture();
  assert.equal(doc.activeElement, close);
  assert.equal(tab(), false);
  copy.focus();
  assert.equal(tab(), false);
  save.focus();
  assert.equal(tab(), true);
  assert.equal(doc.activeElement, close);
  assert.equal(tab(true), true);
  assert.equal(doc.activeElement, save);
  release();
});

test('outside focus is brought back only while the reader is open', () => {
  const { doc, close, outside, release, tab } = fixture();
  const outsideFocus = () => {
    outside.focus();
    const event = new Event('focusin');
    Object.defineProperty(event, 'target', { value: outside });
    doc.dispatchEvent(event);
  };
  outsideFocus();
  assert.equal(doc.activeElement, close);
  release();
  outsideFocus();
  assert.equal(doc.activeElement, outside);
  assert.equal(tab(), false);
});
