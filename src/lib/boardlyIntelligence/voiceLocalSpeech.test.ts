import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chooseLocalVoice, probeLocalRecognition, speechChunks, startLocalCapture, type LocalRecognizer } from './voiceLocalSpeech';

class MockRecognition implements LocalRecognizer {
  static last: MockRecognition;
  static availability = 'available';
  static checks: unknown[] = [];
  static async available(options: unknown) { this.checks.push(options); return this.availability; }
  constructor() { MockRecognition.last = this; }
  get processLocally() { return this.local; }
  set processLocally(value: boolean) { this.local = value; }
  local = false;
  continuous = false;
  interimResults = false;
  lang = '';
  onstart: LocalRecognizer['onstart'] = null;
  onresult: LocalRecognizer['onresult'] = null;
  onend: LocalRecognizer['onend'] = null;
  onerror: LocalRecognizer['onerror'] = null;
  aborts = 0;
  starts = 0;
  stops = 0;
  start() { assert.equal(this.local, true); this.starts++; this.onstart?.(); }
  stop() { this.stops++; this.onend?.(); }
  abort() { this.aborts++; }
}

function captureHandlers() {
  const calls: string[] = [];
  return {
    calls,
    handlers: {
      onStart: () => calls.push('start'),
      onCaption: (caption: string) => calls.push('caption:' + caption),
      onFinish: (caption: string) => calls.push('finish:' + caption),
      onError: (error: string) => calls.push('error:' + error),
    },
  };
}

test('probe permits only installed local recognition and never starts a recording', async () => {
  assert.equal(await probeLocalRecognition({}, 'en-US'), null);
  class Legacy extends MockRecognition {
    static available = undefined as unknown as typeof MockRecognition.available;
  }
  assert.equal(await probeLocalRecognition({ webkitSpeechRecognition: Legacy }, 'en-US'), null);
  const host = { SpeechRecognition: MockRecognition };
  MockRecognition.availability = 'downloadable';
  assert.equal(await probeLocalRecognition(host, 'ur-PK'), null);
  MockRecognition.availability = 'available';
  assert.equal(await probeLocalRecognition(host, 'en-US'), MockRecognition);
  assert.deepEqual(MockRecognition.checks, [
    { langs: ['ur-PK'], processLocally: true },
    { langs: ['en-US'], processLocally: true },
  ]);
  assert.equal(MockRecognition.last, undefined);
});

test('local capture produces interim captions but only delivers finalized text after stopping', () => {
  const { calls, handlers } = captureHandlers();
  const capture = startLocalCapture(MockRecognition, 'en-US', handlers);
  const recognizer = MockRecognition.last;
  assert.equal(recognizer.starts, 1);
  assert.equal(recognizer.interimResults, true);
  recognizer.onresult?.({ results: [{ isFinal: true, 0: { transcript: 'Hello' } }, { isFinal: false, 0: { transcript: 'world' } }] });
  assert.deepEqual(calls, ['start', 'caption:Hello world']);
  capture.stop();
  assert.equal(recognizer.stops, 1);
  assert.deepEqual(calls, ['start', 'caption:Hello world', 'finish:Hello']);
  assert.equal(recognizer.onresult, null);
});

test('cancel and microphone errors detach event handlers and never deliver transcripts', () => {
  const { calls, handlers } = captureHandlers();
  const session = startLocalCapture(MockRecognition, 'en-US', handlers);
  const recognizer = MockRecognition.last;
  session.abort();
  session.abort();
  recognizer.onend?.();
  assert.equal(recognizer.aborts, 1);
  assert.deepEqual(calls, ['start']);
  startLocalCapture(MockRecognition, 'en-US', handlers);
  MockRecognition.last.onerror?.({ error: 'not-allowed' });
  MockRecognition.last.onend?.();
  assert.deepEqual(calls, ['start', 'start', 'error:not-allowed']);
});

test('read-aloud refuses a remote default voice and chunks plain reply text', () => {
  const remote = { localService: false, default: true, lang: 'en-US' };
  const local = { localService: true, lang: 'en-GB' };
  assert.equal(chooseLocalVoice([remote], 'en-US'), undefined);
  assert.equal(chooseLocalVoice([remote, local], 'en-US'), local);
  assert.deepEqual(speechChunks('## Hello **friend** [example](https://example.com)\n```js\nconst secret=1;\n```'), ['Hello friend example Code block omitted.']);
  assert.ok(speechChunks('repeat '.repeat(3000)).every((chunk) => chunk.length <= 220));
});
