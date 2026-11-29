import React, { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CREW_TRACKS,
  CREW_MAX_FREE_MEMBERS,
  CREW_MAX_PAID_MEMBERS,
  CREW_LARGE_PRICE_PKR,
  type CrewTrack,
} from '@/services/boardlyCrewService';
import { CrewPresetAvatar } from './CrewAvatar';
import { MATRIX_AVATAR_KEYS, MATRIX_VARIANTS, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';

interface CreateCrewSheetProps {
  open: boolean;
  onClose: () => void;
  onCreate: (params: {
    name: string;
    track: CrewTrack;
    joinMode: 'direct' | 'request';
    minStreak: number;
    avatarKey: string;
    avatarVariant: MatrixAvatarVariant;
  }) => Promise<void>;
}

const PRESET_CREW_KEYS = MATRIX_AVATAR_KEYS.slice(0, 12);
const CREW_AVATAR_VARIANTS = Object.keys(MATRIX_VARIANTS) as MatrixAvatarVariant[];

export const CreateCrewSheet: React.FC<CreateCrewSheetProps> = ({
  open,
  onClose,
  onCreate,
}) => {
  const [name, setName] = useState('');
  const [track, setTrack] = useState<CrewTrack>('FSC');
  const [joinMode, setJoinMode] = useState<'direct' | 'request'>('direct');
  const [minStreak, setMinStreak] = useState(0);
  const [avatarKey, setAvatarKey] = useState<string>(PRESET_CREW_KEYS[0] || 'skull-01');
  const [avatarVariant, setAvatarVariant] = useState<MatrixAvatarVariant>('red-on-black');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setName('');
      setTrack('FSC');
      setJoinMode('direct');
      setMinStreak(0);
      setError(null);
    }
  }, [open]);

  if (!open) return null;

  const canSubmit = name.trim().length >= 3 && !submitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setError(null);
    try {
      await onCreate({
        name: name.trim(),
        track,
        joinMode,
        minStreak,
        avatarKey,
        avatarVariant,
      });
      onClose();
    } catch (err: any) {
      setError(err?.message || 'Could not create crew.');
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
        aria-label="Create a crew"
        onSubmit={handleSubmit}
      >
        <div className="crw-grab" />
        <h2>Create a crew</h2>

        <input
          className="crw-fi"
          maxLength={24}
          placeholder="Crew name"
          aria-label="Crew name"
          autoComplete="off"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />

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

        <div className="crw-lb">Crew logo (dot-matrix preset)</div>
        <div className="crw-chs" role="group" aria-label="Crew preset icon">
          {PRESET_CREW_KEYS.map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setAvatarKey(key)}
              aria-pressed={avatarKey === key}
              style={{
                padding: 3,
                borderRadius: '50%',
                border:
                  avatarKey === key ? '2px solid var(--crw-red)' : '2px solid transparent',
                background: 'transparent',
                cursor: 'pointer',
                flex: 'none',
              }}
            >
              <CrewPresetAvatar seed={key} avatarKey={key} avatarVariant={avatarVariant} size={38} />
            </button>
          ))}
        </div>

        <div className="crw-chs" role="group" aria-label="Crew logo palette">
          {CREW_AVATAR_VARIANTS.map((v) => (
            <button
              key={v}
              type="button"
              className="crw-ch"
              aria-pressed={avatarVariant === v}
              onClick={() => setAvatarVariant(v)}
            >
              {MATRIX_VARIANTS[v].label}
            </button>
          ))}
        </div>

        <div className="crw-lb">How students join</div>
        <div className="crw-chs" role="group" aria-label="Join mode">
          <button
            type="button"
            className="crw-ch"
            aria-pressed={joinMode === 'direct'}
            onClick={() => setJoinMode('direct')}
          >
            Direct join
          </button>
          <button
            type="button"
            className="crw-ch"
            aria-pressed={joinMode === 'request'}
            onClick={() => setJoinMode('request')}
          >
            Approval required
          </button>
        </div>

        <div className="crw-lb">Minimum daily streak to join</div>
        <div className="crw-chs" role="group" aria-label="Minimum streak">
          {[0, 3, 7, 14].map((val) => (
            <button
              key={val}
              type="button"
              className="crw-ch"
              aria-pressed={minStreak === val}
              onClick={() => setMinStreak(val)}
            >
              {val === 0 ? 'Any streak' : `${val}+ days`}
            </button>
          ))}
        </div>

        <p
          className="crw-note"
          style={{
            marginTop: 12,
            padding: '10px 14px',
            borderRadius: 16,
            background: 'var(--crw-in)',
          }}
        >
          Free for up to {CREW_MAX_FREE_MEMBERS} members. Growing past {CREW_MAX_FREE_MEMBERS}{' '}
          members (up to {CREW_MAX_PAID_MEMBERS}) costs{' '}
          <strong style={{ color: 'var(--crw-ink)' }}>PKR {CREW_LARGE_PRICE_PKR}/month</strong>.
        </p>

        {error ? (
          <p style={{ color: 'var(--crw-red)', fontSize: 13, fontWeight: 600, marginTop: 10 }}>
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          className="crw-pb"
          style={{ width: '100%', marginTop: 14 }}
          disabled={!canSubmit}
        >
          {submitting ? 'Creating crew...' : 'Create crew'}
        </button>
      </form>
    </div>
  );

  return typeof document !== 'undefined' ? createPortal(content, document.body) : content;
};

export default CreateCrewSheet;
