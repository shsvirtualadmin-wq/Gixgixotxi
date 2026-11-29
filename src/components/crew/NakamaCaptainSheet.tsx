import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { CREW_TRACKS, type CrewTrack } from '@/services/boardlyCrewService';

interface NakamaCaptainSheetProps {
  open: boolean;
  defaultTrack?: CrewTrack;
  onClose: () => void;
  onSubmit: (params: { track: CrewTrack; pitch: string }) => Promise<void>;
}

export const NakamaCaptainSheet: React.FC<NakamaCaptainSheetProps> = ({
  open,
  defaultTrack = 'FSC',
  onClose,
  onSubmit,
}) => {
  const [track, setTrack] = useState<CrewTrack>(defaultTrack);
  const [pitch, setPitch] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setTrack(defaultTrack);
      setPitch('');
      setError(null);
    }
  }, [open, defaultTrack]);

  if (!open) return null;

  const trimmedLen = pitch.trim().length;
  const canSubmit = trimmedLen >= 20 && trimmedLen <= 240 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onSubmit({ track, pitch: pitch.trim() });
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
      >
        <div className="crw-grab" />
        <h2>Apply as Nakama Captain</h2>
        <p className="crw-note" style={{ margin: 0 }}>
          Captains lead a crew of up to 10, approve join requests and keep the streak alive. An admin reviews every application.
        </p>

        <div className="crw-lb">Your track</div>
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

        <textarea
          className="crw-ta"
          maxLength={240}
          placeholder="Why should you lead a crew? (min 20 characters)"
          aria-label="Why you want to lead"
          value={pitch}
          onChange={(e) => setPitch(e.target.value)}
        />
        <div className="crw-cc">{pitch.length} / 240</div>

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
