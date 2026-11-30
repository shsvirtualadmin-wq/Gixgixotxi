import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CREW_TRACKS, type CrewTrack } from '@/services/boardlyCrewService';

interface NakamaCaptainSheetProps {
  open: boolean;
  defaultName?: string;
  defaultTrack?: CrewTrack;
  onClose: () => void;
  onSubmit: (params: {
    fullName: string;
    subjects: string;
    classLevel: string;
    track: CrewTrack;
    pitch: string;
    sampleQuizIdea: string;
  }) => Promise<void>;
}

const CLASS_LEVEL_OPTIONS = [
  'Class 9 (Matric)',
  'Class 10 (Matric)',
  '1st Year (FSc / ICS)',
  '2nd Year (FSc / ICS)',
  'Entry Tests (MDCAT / ECAT / NET)',
  'University',
];

export const NakamaCaptainSheet: React.FC<NakamaCaptainSheetProps> = ({
  open,
  defaultName = '',
  defaultTrack = 'FSC',
  onClose,
  onSubmit,
}) => {
  const [fullName, setFullName] = useState(defaultName);
  const [subjects, setSubjects] = useState('');
  const [classLevel, setClassLevel] = useState('2nd Year (FSc / ICS)');
  const [track, setTrack] = useState<CrewTrack>(defaultTrack);
  const [pitch, setPitch] = useState('');
  const [sampleQuizIdea, setSampleQuizIdea] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setFullName(defaultName);
      setSubjects('');
      setClassLevel('2nd Year (FSc / ICS)');
      setTrack(defaultTrack);
      setPitch('');
      setSampleQuizIdea('');
      setError(null);
    }
  }, [open, defaultName, defaultTrack]);

  if (!open) return null;

  const canSubmit =
    fullName.trim().length >= 2 &&
    subjects.trim().length >= 2 &&
    pitch.trim().length >= 15 &&
    pitch.trim().length <= 500 &&
    sampleQuizIdea.trim().length >= 10 &&
    !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({
        fullName: fullName.trim(),
        subjects: subjects.trim(),
        classLevel: classLevel.trim(),
        track,
        pitch: pitch.trim(),
        sampleQuizIdea: sampleQuizIdea.trim(),
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to submit application.');
    } finally {
      setSubmitting(false);
    }
  };

  const content = (
    <div
      className="crw-portal crw-ov"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget && !submitting) onClose();
      }}
    >
      <form
        className="crw-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Apply as Nakama Captain"
        onSubmit={handleSubmit}
        style={{ maxHeight: '90dvh', overflowY: 'auto' }}
      >
        <div className="crw-grab" />
        <h2>Apply as Nakama Captain</h2>
        <p className="crw-note" style={{ margin: 0 }}>
          Become a Nakama Captain: create live quizzes and earn up to 5000 kobans per month.
          Students solve your live quizzes in Grand Line. An admin reviews every application.
        </p>

        <div className="crw-lb">Your name *</div>
        <input
          type="text"
          className="crw-fi"
          maxLength={80}
          placeholder="Full name"
          aria-label="Full name"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          required
        />

        <div className="crw-lb">Subject(s) you will host *</div>
        <input
          type="text"
          className="crw-fi"
          maxLength={160}
          placeholder="e.g. Physics, Mathematics, MDCAT Biology"
          aria-label="Subjects"
          value={subjects}
          onChange={(e) => setSubjects(e.target.value)}
          required
        />

        <div className="crw-lb">Class level *</div>
        <select
          className="crw-fi"
          aria-label="Class level"
          value={classLevel}
          onChange={(e) => setClassLevel(e.target.value)}
        >
          {CLASS_LEVEL_OPTIONS.map((opt) => (
            <option key={opt} value={opt}>
              {opt}
            </option>
          ))}
        </select>

        <div className="crw-lb">Track</div>
        <div className="crw-chs" role="group" aria-label="Track">
          {CREW_TRACKS.map((t) => (
            <button
              key={t}
              type="button"
              className="crw-ch"
              aria-pressed={track === t}
              onClick={() => setTrack(t)}
            >
              {t}
            </button>
          ))}
        </div>

        <div className="crw-lb">Short intro * (min 15 characters)</div>
        <textarea
          className="crw-ta"
          maxLength={500}
          placeholder="Tell us about your study background and why you want to host live quizzes on Grand Line"
          aria-label="Short intro"
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
          required
        />
        <div className="crw-cc">{pitch.length} / 500</div>

        <div className="crw-lb">Sample quiz idea * (min 10 characters)</div>
        <textarea
          className="crw-ta"
          maxLength={300}
          placeholder="e.g. 20-MCQ Electrostatics speed sprint with 15-minute timer for FSc Part 2"
          aria-label="Sample quiz idea"
          value={sampleQuizIdea}
          onChange={(e) => setSampleQuizIdea(e.target.value)}
          required
        />
        <div className="crw-cc">{sampleQuizIdea.length} / 300</div>

        {error ? (
          <p style={{ color: 'var(--crw-red)', fontSize: 13, fontWeight: 600, marginTop: 6 }}>
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          className="crw-pb"
          style={{ width: '100%', marginTop: 14 }}
          disabled={!canSubmit}
        >
          {submitting ? 'Sending application...' : 'Send application'}
        </button>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default NakamaCaptainSheet;
