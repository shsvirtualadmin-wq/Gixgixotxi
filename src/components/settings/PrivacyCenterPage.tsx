import React, { useEffect, useState } from 'react';
import {
  Check,
  FileText,
  HelpCircle,
  Loader2,
  Lock,
  Mail,
  MessageSquare,
  Scale,
  Shield,
  ShieldCheck,
  Sparkles,
  UserCheck,
  Users,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/services/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { invalidatePublicProfileCache } from '@/services/publicProfileService';
import { invalidateChatPermissionCache } from '@/services/chatService';
import type { DmPrivacySetting } from '@/types';
import { SettingsPage } from './SettingsPage';
import { SettingsGroup } from './SettingsGroup';
import { SettingsRow } from './SettingsRow';
import { LEGAL_LAST_UPDATED_LABEL, LEGAL_VERSION_DISPLAY } from '@/constants/legalConsent';
import { useLanguage } from '@/contexts/LanguageContext';

export interface PrivacyCenterPageProps {
  onBack: () => void;
  onNavigate: (path: string) => void;
  onOpenAiPrivacy?: () => void;
  scrollContainer?: 'window' | 'self';
}

const DM_PRIVACY_OPTIONS: Array<{
  value: DmPrivacySetting;
  label: string;
  description: string;
  icon: typeof MessageSquare;
}> = [
  {
    value: 'requests',
    label: 'Chat requests (Recommended)',
    description: 'Mutual followers can message you directly. Anyone else must send a chat request for you to accept or decline.',
    icon: MessageSquare,
  },
  {
    value: 'mutual_only',
    label: 'Mutual followers only',
    description: 'Only people who follow you and whom you follow back can message you. Chat requests are turned off.',
    icon: Users,
  },
  {
    value: 'everyone',
    label: 'Everyone',
    description: 'Anyone on Boardly can message you directly without needing a chat request or mutual follow.',
    icon: UserCheck,
  },
];

const PRIVACY_APPROACH_CARDS = [
  {
    icon: ShieldCheck,
    title: 'Your real name stays private',
    body: 'Boardly keeps your public display name, @username handle, and private real name separate. Only the display name you choose appears across leaderboards, Commons, and profiles.',
  },
  {
    icon: Lock,
    title: 'Encrypted security credentials',
    body: 'Two-step verification secrets are encrypted at rest, verification codes are stored strictly as one-way HMAC hashes, and passkeys never leave your device.',
  },
  {
    icon: UserCheck,
    title: 'Control your active sessions',
    body: 'See every device signed into your Boardly account, remove trusted devices individually, or sign out everywhere in one tap with immediate API enforcement.',
  },
  {
    icon: Sparkles,
    title: 'Built for Pakistani students',
    body: 'We collect only the study progress, test attempts, and account details needed to run your mock tests, Commons posts, and rewards — never sold to third-party brokers.',
  },
];

function normalizeDmPrivacy(value: unknown): DmPrivacySetting {
  if (value === 'everyone' || value === 'requests' || value === 'mutual_only') {
    return value;
  }
  return 'requests';
}

export const PrivacyCenterPage: React.FC<PrivacyCenterPageProps> = ({
  onBack,
  onNavigate,
  onOpenAiPrivacy,
  scrollContainer = 'window',
}) => {
  const { t } = useLanguage();
  const { user, userProfile, isGuest } = useAuth();
  const [dmPrivacy, setDmPrivacy] = useState<DmPrivacySetting>(() =>
    normalizeDmPrivacy(userProfile?.dmPrivacy)
  );
  const [dmLoading, setDmLoading] = useState(false);
  const [dmSaving, setDmSaving] = useState(false);
  const [dmFeedback, setDmFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (!user?.uid || isGuest) return;
    let active = true;
    setDmLoading(true);
    Promise.all([
      getDoc(doc(db, 'users', user.uid)).catch(() => null),
      getDoc(doc(db, 'publicProfiles', user.uid)).catch(() => null),
    ])
      .then(([userSnap, pubSnap]) => {
        if (!active) return;
        const fromUser = userSnap?.exists() ? userSnap.data()?.dmPrivacy : undefined;
        const fromPub = pubSnap?.exists() ? pubSnap.data()?.dmPrivacy : undefined;
        setDmPrivacy(normalizeDmPrivacy(fromUser ?? fromPub ?? userProfile?.dmPrivacy));
      })
      .finally(() => {
        if (active) setDmLoading(false);
      });
    return () => {
      active = false;
    };
  }, [user?.uid, isGuest, userProfile?.dmPrivacy]);

  const handleSelectDmPrivacy = async (nextValue: DmPrivacySetting) => {
    if (!user?.uid || isGuest || dmSaving || nextValue === dmPrivacy) return;
    const prevValue = dmPrivacy;
    setDmPrivacy(nextValue);
    setDmSaving(true);
    setDmFeedback(null);
    try {
      await Promise.all([
        setDoc(
          doc(db, 'users', user.uid),
          { dmPrivacy: nextValue, updatedAt: serverTimestamp() },
          { merge: true }
        ),
        setDoc(
          doc(db, 'publicProfiles', user.uid),
          { uid: user.uid, dmPrivacy: nextValue, updatedAt: serverTimestamp() },
          { merge: true }
        ),
      ]);
      invalidatePublicProfileCache(user.uid);
      invalidateChatPermissionCache();
      setDmFeedback({
        type: 'success',
        text: 'Direct message privacy saved.',
      });
    } catch (err: any) {
      setDmPrivacy(prevValue);
      setDmFeedback({
        type: 'error',
        text: err?.message || 'Could not save direct message privacy. Please try again.',
      });
    } finally {
      setDmSaving(false);
    }
  };

  return (
    <SettingsPage title={t('settings.privacy')} onBack={onBack} scrollContainer={scrollContainer}>
      {/* Centered 72px round shield+lock hero */}
      <div className="flex flex-col items-center px-2 pt-4 pb-7 text-center">
        <div
          className="relative flex h-[72px] w-[72px] items-center justify-center rounded-full"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
            boxShadow: 'var(--settings-card-shadow)',
          }}
          aria-hidden="true"
        >
          <Shield className="h-9 w-9" style={{ color: 'var(--accent)' }} strokeWidth={1.75} />
          <Lock
            className="absolute h-4 w-4"
            style={{ color: 'var(--text)' }}
            strokeWidth={2.25}
          />
        </div>

        <h2
          className="mt-4 text-[32px] font-semibold leading-tight tracking-tight"
          style={{ color: 'var(--text)' }}
        >
          {t('settings.privacy')}
        </h2>
        <p
          className="mt-2 max-w-[440px] text-[15px] leading-relaxed"
          style={{ color: 'var(--text-muted)' }}
        >
          {t('settings.privacySub')}
        </p>
      </div>

      {/* Direct Messages Privacy Control */}
      {user?.uid && !isGuest && (
        <SettingsGroup
          label="Who can message you"
          helperText="Choose whether anyone can message you directly, require a chat request from non-mutual followers, or restrict messages to mutual followers only."
        >
          <div className="divide-y" style={{ borderColor: 'var(--border)' }} role="radiogroup" aria-label="Who can message you">
            {DM_PRIVACY_OPTIONS.map((option) => {
              const IconComp = option.icon;
              const isSelected = dmPrivacy === option.value;
              return (
                <button
                  key={option.value}
                  type="button"
                  role="radio"
                  aria-checked={isSelected}
                  disabled={dmSaving || dmLoading}
                  onClick={() => void handleSelectDmPrivacy(option.value)}
                  data-testid={`dm-privacy-option-${option.value}`}
                  className="w-full flex items-start gap-3.5 px-4 py-3.5 text-start transition-colors hover:bg-[var(--bg)]/60 disabled:opacity-60 cursor-pointer"
                >
                  <div
                    className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full border"
                    style={{
                      backgroundColor: isSelected ? 'var(--accent)' : 'var(--bg)',
                      borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                      color: isSelected ? '#FFFFFF' : 'var(--text-muted)',
                    }}
                    aria-hidden="true"
                  >
                    <IconComp className="h-4 w-4" strokeWidth={2} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="text-[15px] font-semibold leading-snug"
                        style={{ color: 'var(--text)' }}
                      >
                        {option.label}
                      </span>
                      <span
                        className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full border"
                        style={{
                          borderColor: isSelected ? 'var(--accent)' : 'var(--border)',
                          backgroundColor: isSelected ? 'var(--accent)' : 'transparent',
                          color: '#FFFFFF',
                        }}
                      >
                        {dmSaving && isSelected ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : isSelected ? (
                          <Check className="h-3 w-3" strokeWidth={3} />
                        ) : null}
                      </span>
                    </div>
                    <p
                      className="mt-1 text-[13px] leading-relaxed"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      {option.description}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
          {dmFeedback && (
            <div
              role="status"
              data-testid="dm-privacy-feedback"
              className="px-4 py-2.5 text-[13px] font-medium border-t"
              style={{
                borderColor: 'var(--border)',
                color: dmFeedback.type === 'error' ? '#D71921' : 'var(--text-muted)',
              }}
            >
              {dmFeedback.text}
            </div>
          )}
        </SettingsGroup>
      )}

      {/* Explore your options */}
      <SettingsGroup label={t('settings.groupPrivacySecurity')}>
        <SettingsRow
          icon={<FileText />}
          label={t('settings.privacyPolicy')}
          onClick={() => onNavigate('/privacy')}
        />
        <SettingsRow
          icon={<Scale />}
          label={t('settings.termsOfService')}
          onClick={() => onNavigate('/terms')}
        />
        <SettingsRow
          icon={<Shield />}
          label={t('settings.aboutBoardly')}
          subtitle={LEGAL_LAST_UPDATED_LABEL}
          value={LEGAL_VERSION_DISPLAY}
          chevron="none"
        />
        {onOpenAiPrivacy && (
          <SettingsRow
            icon={<Sparkles />}
            label={t('settings.boardlyAi')}
            subtitle={t('settings.boardlyAiSub')}
            onClick={onOpenAiPrivacy}
          />
        )}
        <SettingsRow
          icon={<Mail />}
          label={t('settings.contactSupport')}
          subtitle={t('settings.privacySub')}
          onClick={() => onNavigate('/contact?topic=privacy')}
        />
      </SettingsGroup>

      {/* Our approach to privacy — horizontal scroll-snap carousel clipped cleanly inside itself */}
      <section className="mb-6">
        <h2
          className="mb-2 ps-4 text-start text-[14px] font-medium leading-snug"
          style={{ color: 'var(--text-muted)' }}
        >
          {t('settings.privacy')}
        </h2>

        <div className="overflow-hidden rounded-[28px]">
          <div
            className="flex snap-x snap-mandatory gap-3 overflow-x-auto pb-2 pe-8 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            style={{ overscrollBehaviorX: 'contain' }}
          >
            {PRIVACY_APPROACH_CARDS.map((card) => {
              const IconComp = card.icon;
              return (
                <article
                  key={card.title}
                  className="w-[82%] max-w-[320px] shrink-0 snap-start rounded-[28px] p-5"
                  style={{
                    backgroundColor: 'var(--card)',
                    border: '1px solid var(--border)',
                    boxShadow: 'var(--settings-card-shadow)',
                  }}
                >
                  <div
                    className="mb-3 flex h-10 w-10 items-center justify-center rounded-full"
                    style={{
                      backgroundColor: 'var(--bg)',
                      border: '1px solid var(--border)',
                      color: 'var(--accent)',
                    }}
                    aria-hidden="true"
                  >
                    <IconComp className="h-5 w-5" strokeWidth={1.85} />
                  </div>
                  <h3
                    className="text-[16px] font-semibold leading-snug"
                    style={{ color: 'var(--text)' }}
                  >
                    {card.title}
                  </h3>
                  <p
                    className="mt-1.5 text-[14px] leading-relaxed"
                    style={{ color: 'var(--text-muted)' }}
                  >
                    {card.body}
                  </p>
                </article>
              );
            })}
          </div>
        </div>
      </section>

      {/* Helpful resources */}
      <SettingsGroup label={t('settings.groupSupport')}>
        <SettingsRow
          icon={<HelpCircle />}
          label={t('settings.contactSupport')}
          onClick={() => onNavigate('/faq')}
        />
        <SettingsRow
          icon={<FileText />}
          label={t('settings.aboutBoardly')}
          subtitle={t('settings.aboutBoardlySub')}
          onClick={() => onNavigate('/about')}
        />
      </SettingsGroup>
    </SettingsPage>
  );
};
