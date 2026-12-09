import { useEffect, useId, useRef, useState } from 'react';
import { Mic, Square, Volume2, X } from 'lucide-react';
import { chooseLocalVoice, probeLocalRecognition, speechChunks, startLocalCapture } from '@/lib/boardlyIntelligence/voiceLocalSpeech';

type Props = { onCaptureFinal: (transcript: string) => void; assistantLastReply?: string };
type Readiness = 'idle' | 'checking' | 'ready' | 'unavailable';
type CaptureState = 'idle' | 'starting' | 'listening' | 'finishing';
type Recognizer = NonNullable<Awaited<ReturnType<typeof probeLocalRecognition>>>;
const LANGUAGES = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'ur-PK', label: 'Urdu' },
];
const buttonClass = 'inline-flex min-h-11 items-center gap-2 rounded-xl border border-[var(--border)] px-3 text-sm font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--accent)]';

const errorText: Record<string, string> = {
  'not-allowed': 'Microphone access was not granted. You can still type.',
  'service-not-allowed': 'The browser does not allow on-device recognition here. You can still type.',
  'language-not-supported': 'This language is not available locally. Choose an installed language or type.',
  'audio-capture': 'The microphone could not be used. Check your browser settings or type.',
  'no-speech': 'No speech was detected. Try again or type.',
  timeout: 'Microphone capture did not finish in time. Try again or type.',
};

/** Voice is an opt-in turn-taking control, not an always-listening call. */
export default function ZaraVoiceControls({ onCaptureFinal, assistantLastReply }: Props) {
  const title = useId();
  const [language, setLanguage] = useState('en-US');
  const [consent, setConsent] = useState(false);
  const [readiness, setReadiness] = useState<Readiness>('idle');
  const [capture, setCapture] = useState<CaptureState>('idle');
  const [caption, setCaption] = useState('');
  const [notice, setNotice] = useState('');
  const [canRead, setCanRead] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const recognitionType = useRef<Recognizer | null>(null);
  const running = useRef<ReturnType<typeof startLocalCapture> | null>(null);
  const playback = useRef<SpeechSynthesisUtterance | null>(null);
  const onTranscript = useRef(onCaptureFinal);

  useEffect(() => { onTranscript.current = onCaptureFinal; }, [onCaptureFinal]);

  useEffect(() => {
    if (!consent) return;
    let stillCurrent = true;
    void probeLocalRecognition(window as Parameters<typeof probeLocalRecognition>[0], language)
      .then((Constructor) => {
        if (!stillCurrent) return;
        recognitionType.current = Constructor;
        setReadiness(Constructor ? 'ready' : 'unavailable');
      });
    return () => { stillCurrent = false; recognitionType.current = null; };
  }, [consent, language]);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth || typeof window.SpeechSynthesisUtterance !== 'function') return;
    const readVoices = () => setCanRead(Boolean(chooseLocalVoice(synth.getVoices(), language)));
    readVoices();
    synth.addEventListener?.('voiceschanged', readVoices);
    return () => synth.removeEventListener?.('voiceschanged', readVoices);
  }, [language]);

  useEffect(() => {
    const stopAll = () => {
      running.current?.abort();
      running.current = null;
      if (playback.current) {
        playback.current.onend = playback.current.onerror = null;
        playback.current = null;
        window.speechSynthesis.cancel();
      }
    };
    const resetTurn = () => {
      stopAll();
      setCapture('idle');
      setSpeaking(false);
      setCaption('');
      setNotice('');
    };
    const stopWhenHidden = () => { if (document.hidden) resetTurn(); };
    document.addEventListener('visibilitychange', stopWhenHidden);
    window.addEventListener('pagehide', resetTurn);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      window.removeEventListener('pagehide', resetTurn);
      stopAll();
    };
  }, []);

  function stopListening() {
    running.current?.abort();
    running.current = null;
    setCapture('idle');
    setCaption('');
  }
  function stopSpeaking() {
    if (playback.current) {
      playback.current.onend = playback.current.onerror = null;
      playback.current = null;
      window.speechSynthesis.cancel();
    }
    setSpeaking(false);
  }
  function toggleDictation() {
    if (capture === 'listening') {
      setCapture('finishing');
      running.current?.stop();
      return;
    }
    if (capture !== 'idle' || !consent || !recognitionType.current || document.hidden) return;
    stopSpeaking();
    setCapture('starting');
    setCaption('');
    setNotice('');
    try {
      let exitedSynchronously = false;
      const handle = startLocalCapture(recognitionType.current, language, {
        onStart: () => setCapture('listening'),
        onCaption: setCaption,
        onFinish: (text) => {
          exitedSynchronously = true;
          running.current = null;
          setCapture('idle');
          setCaption('');
          if (text) {
            onTranscript.current(text);
            setNotice('Dictation added to your message. Review it before sending.');
          } else {
            setNotice('No speech was detected. Try again or type.');
          }
        },
        onError: (error) => {
          exitedSynchronously = true;
          running.current = null;
          setCapture('idle');
          setCaption('');
          setNotice(errorText[error] ?? 'On-device dictation stopped. You can still type.');
        },
      });
      if (!exitedSynchronously) running.current = handle;
    } catch {
      setCapture('idle');
      setNotice('On-device dictation could not start. You can still type.');
    }
  }
  function speakReply() {
    if (speaking) { stopSpeaking(); return; }
    const synth = window.speechSynthesis;
    const voice = synth && chooseLocalVoice(synth.getVoices(), language);
    if (!voice || document.hidden) return;
    const chunks = speechChunks(assistantLastReply ?? '');
    if (!chunks.length) return;
    stopListening();
    setNotice('');
    function playAt(index: number) {
      if (index >= chunks.length) {
        playback.current = null;
        setSpeaking(false);
        return;
      }
      try {
        const utterance = new SpeechSynthesisUtterance(chunks[index]);
        utterance.voice = voice!;
        utterance.lang = voice!.lang;
        utterance.onend = () => { if (playback.current === utterance) playAt(index + 1); };
        utterance.onerror = () => {
          if (playback.current !== utterance) return;
          playback.current = null;
          setSpeaking(false);
          setNotice('The local voice could not finish reading this reply.');
        };
        playback.current = utterance;
        setSpeaking(true);
        synth.speak(utterance);
      } catch {
        stopSpeaking();
        setNotice('The local voice could not read this reply.');
      }
    }
    playAt(0);
  }

  return (
    <section aria-labelledby={title} className="min-w-0 rounded-2xl border border-[var(--border)] bg-[var(--surface)] p-3 text-[var(--text)]">
      <h3 id={title} className="text-sm font-semibold">Zara · Voice controls</h3>
      <p className="mt-1 text-xs text-[var(--muted)]">Dictate one turn at a time. Zara never sends audio or saves recordings. Dictation and read-aloud use installed device speech services only.</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <label className="inline-flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={consent} onChange={(event) => {
            const allow = event.target.checked;
            setConsent(allow);
            setReadiness(allow ? 'checking' : 'idle');
            setNotice('');
            if (!allow) stopListening();
          }} />
          Allow microphone for dictation
        </label>
        <label className="inline-flex min-h-11 items-center gap-2 text-xs">
          Voice language
          <select value={language} className="min-h-11 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 text-sm" onChange={(event) => {
            setLanguage(event.target.value);
            setNotice('');
            stopListening();
            stopSpeaking();
            if (consent) setReadiness('checking');
          }}>
            {LANGUAGES.map(({ code, label }) => <option key={code} value={code}>{label}</option>)}
          </select>
        </label>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button type="button" className={buttonClass} disabled={!consent || readiness !== 'ready' || capture === 'starting' || capture === 'finishing'} onClick={toggleDictation}>
          {capture === 'listening' ? <Square size={16} aria-hidden="true" /> : <Mic size={16} aria-hidden="true" />}
          {capture === 'listening' ? 'Finish dictation' : capture === 'starting' ? 'Opening microphone…' : capture === 'finishing' ? 'Finishing…' : 'Start dictation'}
        </button>
        {capture !== 'idle' && <button type="button" className={buttonClass} onClick={() => { stopListening(); setNotice('Dictation discarded.'); }}>
          <X size={16} aria-hidden="true" /> Discard dictation
        </button>}
        <button type="button" className={buttonClass} disabled={!speaking && (!canRead || !assistantLastReply?.trim())} onClick={speakReply}>
          {speaking ? <Square size={16} aria-hidden="true" /> : <Volume2 size={16} aria-hidden="true" />}
          {speaking ? 'Stop reading' : 'Read reply aloud'}
        </button>
      </div>
      <p role="status" className="mt-2 text-xs text-[var(--muted)]">
        {notice || (readiness === 'checking' ? 'Checking for an installed speech pack…'
          : readiness === 'unavailable' ? 'No compatible local speech pack was found for this language. Nothing was downloaded. You can still type.'
          : capture === 'listening' ? 'Listening on this device…'
          : !canRead ? 'No local reading voice is available in this browser.' : '')}
      </p>
      {caption && <p aria-label="Live speech caption" className="mt-2 max-h-24 overflow-auto break-words rounded-lg border border-[var(--border)] p-2 text-sm">{caption}</p>}
    </section>
  );
}
