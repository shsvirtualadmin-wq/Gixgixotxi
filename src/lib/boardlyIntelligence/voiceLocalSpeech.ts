/** A narrow, local-only subset of the emerging Web Speech API. */
type ResultEvent = { results: ArrayLike<{ isFinal: boolean; 0?: { transcript: string } }> };
export interface LocalRecognizer {
  processLocally: boolean;
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: ResultEvent) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
type LocalRecognizerConstructor = {
  new (): LocalRecognizer;
  available?: (options: { langs: string[]; processLocally: true }) => Promise<string>;
};
type VoiceHost = {
  SpeechRecognition?: LocalRecognizerConstructor;
  webkitSpeechRecognition?: LocalRecognizerConstructor;
};

const MAX_TRANSCRIPT = 6_000;

export async function probeLocalRecognition(host: VoiceHost, lang: string) {
  const Constructor = host.SpeechRecognition ?? host.webkitSpeechRecognition;
  if (!Constructor?.available) return null;
  try {
    if (!('processLocally' in Constructor.prototype)) return null;
    const result = await Constructor.available({ langs: [lang], processLocally: true });
    // Never install a language pack or switch to the browser's remote service.
    return result === 'available' ? Constructor : null;
  } catch {
    return null;
  }
}

export function startLocalCapture(
  Constructor: LocalRecognizerConstructor,
  lang: string,
  handlers: {
    onStart(): void;
    onCaption(text: string): void;
    onFinish(text: string): void;
    onError(code: string): void;
  },
  maxCaptureMs = 45_000
) {
  const recognizer = new Constructor();
  if (!('processLocally' in recognizer)) throw new Error('On-device recognition is unavailable.');
  recognizer.processLocally = true;
  if (!recognizer.processLocally) throw new Error('On-device recognition could not be enabled.');
  recognizer.lang = lang;
  recognizer.interimResults = true;
  recognizer.continuous = false;

  let done = false;
  let stopping = false;
  let finalText = '';
  let timeout: ReturnType<typeof setTimeout> | undefined;
  let stopTimeout: ReturnType<typeof setTimeout> | undefined;
  const detach = () => {
    if (done) return false;
    done = true;
    clearTimeout(timeout);
    clearTimeout(stopTimeout);
    recognizer.onstart = recognizer.onresult = recognizer.onend = recognizer.onerror = null;
    return true;
  };
  const abort = () => {
    if (!detach()) return;
    try { recognizer.abort(); } catch { /* already closed */ }
  };
  const stop = () => {
    if (done || stopping) return;
    stopping = true;
    try {
      recognizer.stop();
      // Release the microphone even if a browser never reports that it ended.
      if (!done) {
        stopTimeout = setTimeout(() => {
          abort();
          handlers.onError('timeout');
        }, 3_000);
      }
    } catch {
      abort();
      handlers.onError('audio-capture');
    }
  };

  recognizer.onstart = handlers.onStart;
  recognizer.onresult = ({ results }) => {
    let final = '';
    let interim = '';
    for (let i = 0; i < results.length && final.length + interim.length < MAX_TRANSCRIPT; i++) {
      const result = results[i];
      const text = result?.[0]?.transcript?.trim().slice(0, MAX_TRANSCRIPT);
      if (!text) continue;
      if (result.isFinal) final += ` ${text}`;
      else interim += ` ${text}`;
    }
    finalText = final.trim().slice(0, MAX_TRANSCRIPT);
    handlers.onCaption(`${finalText}${interim}`.trim().slice(0, MAX_TRANSCRIPT));
  };
  recognizer.onend = () => { if (detach()) handlers.onFinish(finalText); };
  recognizer.onerror = ({ error }) => {
    if (done) return;
    abort();
    handlers.onError(error);
  };
  timeout = setTimeout(stop, maxCaptureMs);
  try { recognizer.start(); } catch (error) { abort(); throw error; }
  return { stop, abort };
}

export function chooseLocalVoice<T extends { localService: boolean; lang: string; default?: boolean }>(
  voices: readonly T[],
  lang: string
): T | undefined {
  const wanted = lang.toLowerCase();
  const base = wanted.split('-')[0];
  const local = voices.filter((voice) => voice.localService === true);
  return local.find((voice) => voice.lang.toLowerCase() === wanted)
    ?? local.find((voice) => voice.lang.toLowerCase().split('-')[0] === base)
    ?? local.find((voice) => voice.default)
    ?? local[0];
}

export function speechChunks(answer: string): string[] {
  const plain = answer.slice(0, 8_000)
    .replace(/```[\s\S]*?```/g, ' Code block omitted. ')
    .replace(/!?\[([^\]]*)\]\([^\s)]*\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/(^|\n)[ \t]*(?:#{1,6}[ \t]+|[-*+][ \t]+|>[ \t]*)/g, '$1')
    .replace(/[`*_]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  const chunks: string[] = [];
  let chunk = '';
  for (const word of plain.split(' ')) {
    if (chunk && chunk.length + word.length + 1 > 220) {
      chunks.push(chunk);
      chunk = '';
    }
    if (word) chunk += `${chunk ? ' ' : ''}${word.slice(0, 220)}`;
  }
  if (chunk) chunks.push(chunk);
  return chunks;
}
