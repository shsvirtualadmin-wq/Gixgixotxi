import React, { useEffect, useId, useRef, useState } from 'react';
import {
  Check,
  ArrowLeft,
  ArrowUpRight,
  ChevronRight,
  FolderLock,
  Loader2,
  Lock,
  MessageSquare,
  Shield,
  ShieldCheck,
  SlidersHorizontal,
  UserCheck,
  Users,
} from 'lucide-react';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { PageMeta } from '@/components/ui/PageMeta';
import { useAuth } from '@/contexts/AuthContext';
import { invalidatePublicProfileCache } from '@/services/publicProfileService';
import type { DmPrivacySetting } from '@/types';
import { SettingsGroup } from './SettingsGroup';
import { LEGAL_LAST_UPDATED_LABEL, LEGAL_VERSION_DISPLAY } from '@/constants/legalConsent';
import { useLanguage } from '@/contexts/LanguageContext';
import './privacyCenter.css';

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
  { icon: FolderLock, title: 'Your public identity', body: 'Manage how your display name and username appear on Boardly.' },
  { icon: ShieldCheck, title: 'Your account security', body: 'Use Security settings to review devices and active sessions.' },
  { icon: SlidersHorizontal, title: 'Your message preferences', body: 'Choose who can message you and when chat requests are required.' },
] as const;

type PrivacyView = 'overview' | 'chat' | 'data';

interface PrivacyAction {
  label: string;
  action: () => void;
}

function PrivacyRows({ actions }: { actions: PrivacyAction[] }) {
  return (
    <ul className="bpc-rows">
      {actions.map(({ label, action }) => (
        <li key={label}>
          <button type="button" onClick={action}>
            <span>{label}</span>
            <ChevronRight size={17} strokeWidth={2} className="rtl-mirror" aria-hidden="true" />
          </button>
        </li>
      ))}
    </ul>
  );
}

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
  const { user, profile, isGuest } = useAuth();
  const uid = user?.uid;
  const [view, setView] = useState<PrivacyView>('overview');
  const shell = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const didNavigate = useRef(false);
  const headingId = useId();
  const approachId = useId();
  const learnId = useId();

  useEffect(() => {
    if (scrollContainer === 'self') shell.current?.scrollTo({ top: 0, behavior: 'instant' });
    else window.scrollTo({ top: 0, behavior: 'instant' });
    if (didNavigate.current) heading.current?.focus({ preventScroll: true });
  }, [view, scrollContainer]);

  const openView = (nextView: PrivacyView) => {
    didNavigate.current = true;
    setView(nextView);
  };
  const [dmPrivacy, setDmPrivacy] = useState<DmPrivacySetting>(() =>
    normalizeDmPrivacy(profile?.dmPrivacy)
  );
  const [dmLoading, setDmLoading] = useState(false);
  const [dmSaving, setDmSaving] = useState(false);
  const [dmFeedback, setDmFeedback] = useState<{ type: 'success' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (view !== 'chat' || !uid || isGuest) return;
    let active = true;
    setDmLoading(true);
    Promise.all([
      getDoc(doc(db, 'users', uid)).catch(() => null),
      getDoc(doc(db, 'publicProfiles', uid)).catch(() => null),
    ])
      .then(([userSnap, pubSnap]) => {
        if (!active) return;
        const fromUser = userSnap?.exists() ? userSnap.data()?.dmPrivacy : undefined;
        const fromPub = pubSnap?.exists() ? pubSnap.data()?.dmPrivacy : undefined;
        setDmPrivacy(normalizeDmPrivacy(fromUser ?? fromPub ?? profile?.dmPrivacy));
      })
      .finally(() => {
        if (active) setDmLoading(false);
      });
    return () => {
      active = false;
    };
  }, [view, uid, isGuest, profile?.dmPrivacy]);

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
      setDmFeedback({
        type: 'success',
        text: 'Direct message privacy saved.',
      });
    } catch {
      setDmPrivacy(prevValue);
      setDmFeedback({
        type: 'error',
        text: 'Could not save direct message privacy. Please try again.',
      });
    } finally {
      setDmSaving(false);
    }
  };

  const privacyRequest = () => onNavigate('/contact?topic=privacy');
  const privacyPolicy = () => onNavigate('/privacy');
  const securitySettings = () => onNavigate('/settings/security');
  const resources: PrivacyAction[] = [
    { label: t('settings.privacyPolicy'), action: privacyPolicy },
    { label: 'Submit a privacy request', action: privacyRequest },
    { label: 'Help Center', action: () => onNavigate('/faq') },
    { label: t('settings.termsOfService'), action: () => onNavigate('/terms') },
  ];
  const explore: PrivacyAction[] = [
    ...(onOpenAiPrivacy ? [{ label: 'AI Mentors preferences', action: onOpenAiPrivacy }] : []),
    { label: 'Chat privacy', action: () => openView('chat') },
    { label: 'Data use & access', action: () => openView('data') },
  ];
  const guides = [
    { id: 'policy', title: 'How Boardly handles your data', category: 'Privacy', icon: FolderLock, action: privacyPolicy },
    { id: 'security', title: 'Review your account security', category: 'Security', icon: ShieldCheck, action: securitySettings },
    { id: 'chat', title: 'Decide who can message you', category: 'Chat privacy', icon: MessageSquare, action: () => openView('chat') },
  ] as const;
  const title = view === 'chat' ? 'Chat privacy' : view === 'data' ? 'Data use & access' : 'Privacy center';
  const description = view === 'chat'
    ? 'Choose how people can contact you on Boardly.'
    : view === 'data'
      ? 'Find Boardly’s privacy policy, request help with your data, or review your account security.'
      : 'Understand how Boardly uses your data and manage your privacy in one place.';

  return (
    <div
      ref={shell}
      className={`bpc${scrollContainer === 'self' ? ' bpc--self' : ''}`}
      data-scroll-chrome-container={scrollContainer === 'self' ? 'true' : undefined}
    >
      {scrollContainer === 'window' && (
        <PageMeta
          title="Privacy Center | Boardly"
          description="Review Boardly’s privacy policy, message preferences, account security, and data request options."
          noindex
        />
      )}
      <header className="bpc-header">
        <div className="bpc-gutter">
          <button
            type="button"
            className="bpc-back"
            aria-label={t('nav.goBack')}
            onClick={view === 'overview' ? onBack : () => openView('overview')}
          >
            <ArrowLeft size={22} className="rtl-mirror" aria-hidden="true" />
          </button>
        </div>
      </header>
      <main className="bpc-main" aria-labelledby={headingId}>
        <div className="bpc-gutter bpc-hero">
          <div className="bpc-badge" aria-hidden="true">
            <Shield size={29} strokeWidth={1.9} />
            <Lock size={15} strokeWidth={2.3} />
          </div>
          <h1 id={headingId} ref={heading} tabIndex={-1}>{title}</h1>
          <p>{description}</p>
        </div>

        {view === 'overview' && (
          <>
            <section className="bpc-gutter bpc-options" aria-label="Explore your options">
              <h2 className="bpc-list-heading">Explore your options</h2>
              <PrivacyRows actions={explore} />
            </section>
            <section className="bpc-section" aria-labelledby={approachId}>
              <h2 id={approachId} className="bpc-gutter bpc-section-heading">Our approach to privacy</h2>
              <div className="bpc-rail" tabIndex={0} role="region" aria-labelledby={approachId}>
                {PRIVACY_APPROACH_CARDS.map(({ icon: Icon, title: cardTitle, body }) => (
                  <article className="bpc-principle" key={cardTitle}>
                    <Icon size={24} strokeWidth={1.8} aria-hidden="true" />
                    <h3>{cardTitle}</h3>
                    <p>{body}</p>
                  </article>
                ))}
              </div>
            </section>
            <section className="bpc-section bpc-section--ruled" aria-labelledby={learnId}>
              <h2 id={learnId} className="bpc-gutter bpc-section-heading">Learn and act</h2>
              <div className="bpc-rail" tabIndex={0} role="region" aria-labelledby={learnId}>
                {guides.map(({ id, title: guideTitle, category, icon: Icon, action }) => (
                  <button className="bpc-guide" key={id} type="button" onClick={action}>
                    <span className={`bpc-art bpc-art--${id}`} aria-hidden="true">
                      <span><Icon size={36} strokeWidth={1.55} /></span>
                    </span>
                    <span className="bpc-guide-title">{guideTitle}<ArrowUpRight size={15} aria-hidden="true" /></span>
                    <span className="bpc-guide-meta">{category} <span aria-hidden="true">·</span> Boardly guide</span>
                  </button>
                ))}
              </div>
            </section>
            <section className="bpc-gutter bpc-section bpc-section--ruled" aria-label="Helpful resources">
              <h2 className="bpc-list-heading">Helpful resources</h2>
              <PrivacyRows actions={resources} />
              <p className="bpc-legal">Boardly · SHS Virtual Academy<br />Privacy policy {LEGAL_VERSION_DISPLAY} <span aria-hidden="true">·</span> {LEGAL_LAST_UPDATED_LABEL}</p>
            </section>
          </>
        )}

        {view === 'chat' && (
          <div className="bpc-gutter bpc-options">
            {uid && !isGuest ? (
              <SettingsGroup label="Who can message you">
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
                      color: dmFeedback.type === 'error' ? 'var(--danger)' : 'var(--text-muted)',
                    }}
                  >
                    {dmFeedback.text}
                  </div>
                )}
              </SettingsGroup>
            ) : (
              <div className="bpc-notice">
                <h2>Want to change who can message you?</h2>
                <p>Sign in with a Boardly account to manage your direct message preferences.</p>
                <PrivacyRows actions={[{ label: 'Sign in to Boardly', action: () => onNavigate('/login?redirect=%2Fsettings%2Fprivacy') }]} />
              </div>
            )}
          </div>
        )}

        {view === 'data' && (
          <section className="bpc-gutter bpc-options" aria-label="Manage your data">
            <h2 className="bpc-list-heading">Manage your data</h2>
            <PrivacyRows actions={[
              { label: t('settings.privacyPolicy'), action: privacyPolicy },
              { label: 'Submit a privacy request', action: privacyRequest },
              { label: 'Account security', action: securitySettings },
              { label: 'Help Center', action: () => onNavigate('/faq') },
            ]} />
          </section>
        )}
      </main>
    </div>
  );
};
