import test from 'node:test';
import assert from 'node:assert/strict';
import { start, choices, pick } from '../components/profile/BodiArt';
import { tagBodi, readBodi } from '../components/profile/bodiSource';

test('Bodi outfit travels with the thumbnail across reloads', () => {
  const url = 'data:image/webp;base64,' + btoa('RIFF0000WEBP' + 'x'.repeat(40));
  for (const k of Object.keys(choices) as (keyof typeof choices)[]) {
    for (const i of choices[k].keys()) {
      const look = pick(start,k,i);
      assert.deepEqual(readBodi(tagBodi(url,look)),look);
    }
  }
  assert.equal(readBodi(url),null);
  assert.equal(readBodi('https://example.org/photo.png'),null);
  assert.equal(readBodi('data:image/webp;base64,???'),null);
});
