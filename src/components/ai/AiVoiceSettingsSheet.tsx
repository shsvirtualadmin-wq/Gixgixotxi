import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AI_MENTORS,
  getMentorRequiredPlan,
  isMentorLockedForPlan,
  type AiMentorId,
  type AiPlan,
} from '@/utils/aiMentorsLogic';
import {
  MENTOR_VOICE_PROFILES,
  VOICE_LANGUAGES,
  VOICE_SPEEDS,
  speakMentorText,
  type VoicePrefs,
} from '@/utils/aiVoiceEngine';
import { BaiIcon } from './AiIcons';

export interface AiVoiceSettingsSheetProps {
  open: boolean;
  selectedMentor: AiMentorId;
  plan: AiPlan;
  isUnlimited: boolean;
  voicePrefs: VoicePrefs;
  onUpdateVoicePrefs: (next: VoicePrefs) => void;
  onSelectMentor: (mentorId: AiMentorId) => void;
  onLockedMentor: (mentorId: AiMentorId) => void;
  onClose: () => void;
}

export const AiVoiceSettingsSheet: React.FC<AiVoiceSettingsSheetProps> = ({
  open,
  selectedMentor,
  plan,
  isUnlimited,
  voicePrefs,
  onUpdateVoicePrefs,
  onSelectMentor,
  onLockedMentor,
  onClose,
}) => {
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const cardRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const scrollTimerRef = useRef<number | null>(null);
  const [centeredIdx, setCenteredIdx] = useState<number>(selectedMentor);
  const [openMenu, setOpenMenu] = useState<'lang' | 'spd' | null>(null);

  const applyCarouselFx = useCallback(() => {
    const scroller = scrollerRef.current;
    if (!scroller) return;
    const mid = scroller.scrollLeft + scroller.clientWidth / 2;
    cardRefs.current.forEach((card) => {
      if (!card) return;
      const dist = Math.abs(card.offsetLeft + card.offsetWidth / 2 - mid);
      card.style.transform = `scale(${1 - Math.min(0.2, dist / 800)})`;
      card.style.opacity = String(1 - Math.min(0.55, dist / 450));
    });
    const nearest = Math.max(
      0,
      Math.min(AI_MENTORS.length - 1, Math.round(scroller.scrollLeft / 174))
    );
    setCenteredIdx(nearest);
  }, []);

  useEffect(() => {
    if (!open) {
      setOpenMenu(null);
      return;
    }
    const t = window.setTimeout(() => {
      scrollerRef.current?.scrollTo({ left: selectedMentor * 174, behavior: 'auto' });
      applyCarouselFx();
    }, 45);
    return () => window.clearTimeout(t);
  }, [open, selectedMentor, applyCarouselFx]);

  const handleScroll = () => {
    applyCarouselFx();
    if (scrollTimerRef.current !== null) {
      window.clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = window.setTimeout(() => {
      const scroller = scrollerRef.current;
      if (!scroller) return;
      const idx = Math.max(
        0,
        Math.min(AI_MENTORS.length - 1, Math.round(scroller.scrollLeft / 174))
      ) as AiMentorId;
      if (idx === selectedMentor) return;
      if (isMentorLockedForPlan(idx, plan, isUnlimited)) {
        onLockedMentor(idx);
        scroller.scrollTo({ left: selectedMentor * 174, behavior: 'smooth' });
        return;
      }
      onSelectMentor(idx);
      const m = AI_MENTORS[idx];
      speakMentorText(`Hi, I'm ${m.name}, your ${m.role.toLowerCase()}.`, idx, voicePrefs);
    }, 170);
  };

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current !== null) window.clearTimeout(scrollTimerRef.current);
    };
  }, []);

  const currentLangLabel =
    VOICE_LANGUAGES.find((l) => l.code === voicePrefs.lang)?.label || 'English';
  const currentSpeedLabel =
    VOICE_SPEEDS.find((s) => s.rate === voicePrefs.rate)?.label || 'Normal';

  return (
    <div
      className={`bai-ov${open ? ' on' : ''}`}
      onClick={() => {
        setOpenMenu(null);
        onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-label="Voice settings"
    >
      <div
        className="bai-sh"
        onClick={(e) => {
          e.stopPropagation();
          setOpenMenu(null);
        }}
      >
        <div className="bai-grip" />
        <div className="bai-sht">
          <button
            type="button"
            className="bai-rb"
            onClick={onClose}
            aria-label="Close voice settings"
          >
            <BaiIcon name="x" />
          </button>
          <h3 className="bai-d">Voice settings</h3>
          <span style={{ width: 44 }} />
        </div>

        <div ref={scrollerRef} className="bai-vc" onScroll={handleScroll}>
          {AI_MENTORS.map((m, i) => {
            const locked = isMentorLockedForPlan(m.id, plan, isUnlimited);
            const reqPlan = getMentorRequiredPlan(m.id);
            const vp = MENTOR_VOICE_PROFILES[m.id] || MENTOR_VOICE_PROFILES[0];
            return (
              <button
                key={m.id}
                ref={(el) => {
                  cardRefs.current[i] = el;
                }}
                type="button"
                className={`bai-vcard${m.id === selectedMentor ? ' sel' : ''}`}
                style={{ '--ac': m.accent } as React.CSSProperties}
                onClick={() => {
                  scrollerRef.current?.scrollTo({ left: i * 174, behavior: 'smooth' });
                }}
              >
                <span>{m.name}</span>
                <small>
                  {vp.vibe}
                  {locked ? ` · ${reqPlan === 'plus' ? 'Pro' : 'Plus'}` : ''}
                </small>
              </button>
            );
          })}
        </div>

        <div className="bai-dots">
          {AI_MENTORS.map((m, i) => (
            <i key={m.id} className={i === centeredIdx ? 'on' : ''} />
          ))}
        </div>

        <div className="bai-rwp" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="bai-eff"
            onClick={() => setOpenMenu((cur) => (cur === 'lang' ? null : 'lang'))}
          >
            <span>
              Language <em>Beta</em>
            </span>
            <b>{currentLangLabel}</b>
            <BaiIcon name="updn" />
          </button>
          {openMenu === 'lang' && (
            <div className="bai-pp">
              {VOICE_LANGUAGES.map((l) => (
                <button
                  key={l.code}
                  type="button"
                  onClick={() => {
                    onUpdateVoicePrefs({ ...voicePrefs, lang: l.code });
                    setOpenMenu(null);
                  }}
                >
                  <span>{l.label}</span>
                  {voicePrefs.lang === l.code && <BaiIcon name="check" />}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="bai-rwp" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="bai-eff"
            onClick={() => setOpenMenu((cur) => (cur === 'spd' ? null : 'spd'))}
          >
            <span>Speed</span>
            <b>{currentSpeedLabel}</b>
            <BaiIcon name="updn" />
          </button>
          {openMenu === 'spd' && (
            <div className="bai-pp">
              {VOICE_SPEEDS.map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    const next = { ...voicePrefs, rate: s.rate };
                    onUpdateVoicePrefs(next);
                    setOpenMenu(null);
                    speakMentorText('This is how fast I will speak.', selectedMentor, next);
                  }}
                >
                  <span>{s.label}</span>
                  {voicePrefs.rate === s.rate && <BaiIcon name="check" />}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
