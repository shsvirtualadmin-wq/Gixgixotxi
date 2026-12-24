import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getMentorConfig, type AiMentorId } from '@/utils/aiMentorsLogic';
import {
  getSpeechRecognitionCtor,
  speakMentorText,
  startSpeechDictation,
  stopMentorSpeech,
  type DictationHandle,
  type VoicePrefs,
} from '@/utils/aiVoiceEngine';
import { BaiIcon } from './AiIcons';

export interface AiVoiceCallModalProps {
  open: boolean;
  mentorId: AiMentorId;
  firstName: string;
  voicePrefs: VoicePrefs;
  onSendVoiceTurn: (questionText: string) => Promise<{ spokenText: string } | null>;
  onOpenVoiceSettings: () => void;
  onOpenMentorPicker: (anchor?: HTMLElement) => void;
  onOpenAddSheet: (anchor?: HTMLElement) => void;
  onClose: () => void;
}

type CallState = 'idle' | 'listening' | 'thinking' | 'speaking';

const BURST_RAYS = Array.from({ length: 16 }, (_, i) => ({
  angle: i * (360 / 16),
  delay: -(i * 0.14).toFixed(2),
}));

function formatElapsed(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export const AiVoiceCallModal: React.FC<AiVoiceCallModalProps> = ({
  open,
  mentorId,
  firstName,
  voicePrefs,
  onSendVoiceTurn,
  onOpenVoiceSettings,
  onOpenMentorPicker,
  onOpenAddSheet,
  onClose,
}) => {
  const mentor = getMentorConfig(mentorId);
  const speechSupported = useMemo(() => Boolean(getSpeechRecognitionCtor()), []);

  const [callState, setCallState] = useState<CallState>('idle');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [muted, setMuted] = useState(false);
  const [speakerOn, setSpeakerOn] = useState(true);
  const [transcript, setTranscript] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [showTextFallback, setShowTextFallback] = useState(!speechSupported);
  const [draftInput, setDraftInput] = useState('');

  const dictationRef = useRef<DictationHandle | null>(null);
  const openRef = useRef(open);
  const mutedRef = useRef(muted);
  const speakerRef = useRef(speakerOn);
  const busyRef = useRef(false);
  const resumeTimerRef = useRef<number | null>(null);

  openRef.current = open;
  mutedRef.current = muted;
  speakerRef.current = speakerOn;

  const stopListening = useCallback(() => {
    if (resumeTimerRef.current !== null) {
      window.clearTimeout(resumeTimerRef.current);
      resumeTimerRef.current = null;
    }
    if (dictationRef.current) {
      dictationRef.current.cancel();
      dictationRef.current = null;
    }
  }, []);

  const beginListeningRef = useRef<() => void>(() => {});

  const handleTurnSubmit = useCallback(
    async (question: string) => {
      const cleanQ = question.trim();
      if (!cleanQ || busyRef.current || !openRef.current) return;

      busyRef.current = true;
      stopListening();
      stopMentorSpeech();
      setCallState('thinking');
      setStatusNote(`${mentor.name} is thinking…`);
      setTranscript(`“${cleanQ}”`);

      try {
        const result = await onSendVoiceTurn(cleanQ);
        if (!openRef.current) return;

        if (!result || !result.spokenText) {
          setCallState('idle');
          setStatusNote('Tap mic or type to try again');
          busyRef.current = false;
          return;
        }

        const spoken = result.spokenText;
        setTranscript(spoken);

        if (speakerRef.current) {
          setCallState('speaking');
          setStatusNote(`${mentor.name} is speaking…`);
          speakMentorText(spoken, mentorId, {
            lang: voicePrefs.lang,
            rate: voicePrefs.rate,
            onEnd: () => {
              busyRef.current = false;
              if (!openRef.current) return;
              if (!mutedRef.current && speechSupported) {
                resumeTimerRef.current = window.setTimeout(() => {
                  if (openRef.current && !mutedRef.current && !busyRef.current) {
                    beginListeningRef.current();
                  }
                }, 320);
              } else {
                setCallState('idle');
                setStatusNote(mutedRef.current ? 'Mic muted' : 'Tap mic or type');
              }
            },
          });
        } else {
          busyRef.current = false;
          setCallState('idle');
          setStatusNote('Speaker muted · Tap mic to continue');
        }
      } catch {
        busyRef.current = false;
        if (!openRef.current) return;
        setCallState('idle');
        setStatusNote('Could not reach mentor · Try again');
      }
    },
    [mentor.name, mentorId, onSendVoiceTurn, speechSupported, stopListening, voicePrefs.lang, voicePrefs.rate]
  );

  const beginListening = useCallback(() => {
    if (!openRef.current || mutedRef.current || busyRef.current) return;
    if (!speechSupported) {
      setShowTextFallback(true);
      setCallState('idle');
      setStatusNote('Type your question below');
      return;
    }

    stopListening();
    setCallState('listening');
    setStatusNote('Listening…');

    let latestSpoken = '';
    const handle = startSpeechDictation({
      lang: voicePrefs.lang,
      continuous: false,
      onTranscript: (text) => {
        latestSpoken = text;
        if (text.trim()) {
          setTranscript(text.trim());
        }
      },
      onFinish: (finalText) => {
        dictationRef.current = null;
        if (!openRef.current) return;
        const text = (finalText || latestSpoken).trim();
        if (text && !busyRef.current) {
          void handleTurnSubmit(text);
        } else if (!busyRef.current && !mutedRef.current) {
          setCallState('idle');
          setStatusNote('Tap mic to speak');
        }
      },
      onCancel: () => {
        dictationRef.current = null;
      },
      onError: (code) => {
        if (code === 'not-allowed' || code === 'service-not-allowed' || code === 'unsupported') {
          setShowTextFallback(true);
          setCallState('idle');
          setStatusNote('Mic unavailable — type below');
        } else if (code === 'no-speech') {
          setCallState('idle');
          setStatusNote('Didn’t catch that · Tap mic');
        }
      },
    });

    if (handle) {
      dictationRef.current = handle;
    } else {
      setShowTextFallback(true);
      setCallState('idle');
      setStatusNote('Type your question below');
    }
  }, [handleTurnSubmit, speechSupported, stopListening, voicePrefs.lang]);

  beginListeningRef.current = beginListening;

  // Open / close lifecycle & elapsed timer
  useEffect(() => {
    if (!open) {
      stopListening();
      stopMentorSpeech();
      busyRef.current = false;
      setCallState('idle');
      setElapsedSec(0);
      setTranscript('');
      setDraftInput('');
      return;
    }

    setElapsedSec(0);
    setMuted(false);
    setSpeakerOn(true);
    setShowTextFallback(!speechSupported);
    setTranscript('');
    setStatusNote(speechSupported ? 'Listening…' : 'Type your question below');

    const secTimer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);

    const startTimer = window.setTimeout(() => {
      if (openRef.current && speechSupported) {
        beginListeningRef.current();
      }
    }, 350);

    return () => {
      window.clearInterval(secTimer);
      window.clearTimeout(startTimer);
      stopListening();
      stopMentorSpeech();
      busyRef.current = false;
    };
  }, [open, speechSupported, stopListening]);

  if (!open) return null;

  const toggleMic = () => {
    if (!speechSupported) {
      setShowTextFallback(true);
      return;
    }
    if (callState === 'speaking') {
      stopMentorSpeech();
      busyRef.current = false;
      setMuted(false);
      beginListening();
      return;
    }
    if (muted) {
      setMuted(false);
      mutedRef.current = false;
      beginListening();
    } else if (callState === 'listening') {
      setMuted(true);
      mutedRef.current = true;
      stopListening();
      setCallState('idle');
      setStatusNote('Mic muted');
    } else {
      beginListening();
    }
  };

  const toggleSpeaker = () => {
    setSpeakerOn((prev) => {
      const next = !prev;
      speakerRef.current = next;
      if (!next) {
        stopMentorSpeech();
        if (callState === 'speaking') {
          busyRef.current = false;
          setCallState('idle');
          setStatusNote('Speaker muted');
        }
      }
      return next;
    });
  };

  const handleEndCall = () => {
    stopListening();
    stopMentorSpeech();
    busyRef.current = false;
    onClose();
  };

  const handleTextFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = draftInput.trim();
    if (!q || busyRef.current) return;
    setDraftInput('');
    void handleTurnSubmit(q);
  };

  return (
    <div
      className={`bai-call ${callState}`}
      style={{ '--ac': mentor.accent } as React.CSSProperties}
      role="dialog"
      aria-modal="true"
      aria-label={`Voice call with ${mentor.name}`}
    >
      <div className="bai-ctop">
        <span className="bai-ctm">{formatElapsed(elapsedSec)}</span>
        <button
          type="button"
          className="bai-cg"
          onClick={onOpenVoiceSettings}
          aria-label="Voice settings"
        >
          <BaiIcon name="gear" />
        </button>
      </div>

      <div className="bai-cmid">
        <svg className="bai-bst" viewBox="-60 -60 120 120" aria-hidden="true">
          {BURST_RAYS.map((ray, i) => (
            <g key={i} transform={`rotate(${ray.angle})`}>
              <line
                x1="0"
                y1="-16"
                x2="0"
                y2="-46"
                style={{ '--d': `${ray.delay}s` } as React.CSSProperties}
              />
            </g>
          ))}
        </svg>

        <h2 className="bai-chd">Let’s talk, {firstName}</h2>
        <div className="bai-cs">
          {statusNote || `${mentor.name} · ${mentor.role}`}
        </div>
        {transcript && <p className="bai-cty">{transcript}</p>}

        {showTextFallback && (
          <form className="bai-cin" onSubmit={handleTextFormSubmit}>
            <input
              type="text"
              value={draftInput}
              onChange={(e) => setDraftInput(e.target.value)}
              placeholder={`Ask ${mentor.name}…`}
              disabled={callState === 'thinking'}
              aria-label={`Ask ${mentor.name}`}
            />
            <button
              type="submit"
              className="bai-rb"
              disabled={!draftInput.trim() || callState === 'thinking'}
              aria-label="Send voice question"
            >
              <BaiIcon name="up" size={18} />
            </button>
          </form>
        )}
      </div>

      <button
        type="button"
        className={`bai-cmic${muted ? ' muted' : ''}`}
        onClick={toggleMic}
        aria-label={muted ? 'Unmute microphone' : 'Mute or tap microphone'}
      >
        <BaiIcon name={muted ? 'micoff' : 'mic'} size={32} />
      </button>

      <div className="bai-cbt">
        <button
          type="button"
          className="bai-cr1"
          onClick={(e) => onOpenAddSheet(e.currentTarget)}
          aria-label="Add attachment"
        >
          <BaiIcon name="plus" size={24} />
        </button>

        <button
          type="button"
          className="bai-cpil"
          onClick={(e) => onOpenMentorPicker(e.currentTarget)}
          aria-label="Switch mentor"
        >
          <span>{mentor.name}</span>
          <BaiIcon name="updn" size={18} />
        </button>

        <span className="bai-cfl" />

        <button
          type="button"
          className={`bai-cr1${speakerOn ? '' : ' off'}`}
          onClick={toggleSpeaker}
          aria-label={speakerOn ? 'Mute mentor voice' : 'Unmute mentor voice'}
        >
          <BaiIcon name="vol" size={24} />
        </button>

        <button
          type="button"
          className="bai-cr1 end"
          onClick={handleEndCall}
          aria-label="End voice call"
        >
          <BaiIcon name="endc" size={24} />
        </button>
      </div>
    </div>
  );
};
