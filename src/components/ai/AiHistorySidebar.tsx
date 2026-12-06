import React, { useMemo, useState } from 'react';
import { Crown, PenSquare, Search, Sparkles, X } from 'lucide-react';
import {
  AI_MENTORS,
  getMentorConfig,
  type AiMentorId,
} from '@/utils/aiMentorsLogic';
import type { AiPlan } from '@/utils/aiMentorsLogic';
import type { SavedAiChat } from '@/services/aiMentorsService';
import { MentorAvatar } from './MentorAvatar';
import { BoardlyAd } from '@/components/BoardlyAd';
import { useShowAds } from '@/hooks/useShowAds';

interface AiHistorySidebarProps {
  chats: SavedAiChat[];
  activeChatId: string | null;
  activeMentor: AiMentorId;
  plan?: AiPlan;
  isPro: boolean;
  isPlus?: boolean;
  dailyLimit?: number;
  isSuperAdmin: boolean;
  planSource: 'superadmin' | 'personal' | 'crew' | 'none';
  onSelectMentor: (mentorId: AiMentorId) => void;
  onSelectChat: (chat: SavedAiChat) => void;
  onDeleteChat: (chatId: string) => void;
  onNewChat: () => void;
  onUpgradeClick: () => void;
  onCloseMobileDrawer?: () => void;
}

export const AiHistorySidebar: React.FC<AiHistorySidebarProps> = ({
  chats,
  activeChatId,
  activeMentor,
  plan,
  isPro,
  isPlus = false,
  dailyLimit,
  isSuperAdmin,
  planSource: _planSource,
  onSelectMentor,
  onSelectChat,
  onDeleteChat,
  onNewChat,
  onUpgradeClick,
  onCloseMobileDrawer,
}) => {
  const { showAds } = useShowAds();
  const [search, setSearch] = useState('');

  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    const sorted = [...chats].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter((c) => {
      const mentor = getMentorConfig(c.mentor);
      return (
        c.title.toLowerCase().includes(q) ||
        mentor.name.toLowerCase().includes(q) ||
        mentor.role.toLowerCase().includes(q)
      );
    });
  }, [chats, search]);

  const resolvedPlan: AiPlan = isSuperAdmin
    ? 'max'
    : plan === 'max'
      ? 'max'
      : plan === 'plus' || isPlus
        ? 'plus'
        : plan === 'pro' || isPro
          ? 'pro'
          : 'free';

  const effectiveLimit =
    dailyLimit ??
    (resolvedPlan === 'max'
      ? 2000
      : resolvedPlan === 'plus'
        ? 800
        : resolvedPlan === 'pro'
          ? 300
          : 30);

  const planBadgeLabel = isSuperAdmin
    ? 'Boardly Max · Admin'
    : resolvedPlan === 'max'
      ? `Boardly Max · ${effectiveLimit.toLocaleString()}/mo`
      : resolvedPlan === 'plus'
        ? `Boardly Plus · ${effectiveLimit.toLocaleString()}/mo`
        : resolvedPlan === 'pro'
          ? `Boardly Pro · ${effectiveLimit.toLocaleString()}/mo`
          : `Free Plan · ${effectiveLimit}/mo`;

  return (
    <div
      className="flex h-full flex-col min-h-0"
      style={{
        backgroundColor: 'var(--bg)',
        color: 'var(--text)',
      }}
    >
      {/* Top header + New Chat red pill button */}
      <div className="flex items-center justify-between gap-2 px-4 pt-4 pb-3 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <Sparkles className="h-4 w-4 shrink-0" style={{ color: 'var(--accent)' }} />
          <span
            className="text-[16px] font-bold truncate"
            style={{ fontFamily: "'Doto', var(--font-dot), sans-serif", color: 'var(--text)' }}
          >
            AI Mentors
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onNewChat();
              onCloseMobileDrawer?.();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full px-3.5 text-[13px] font-semibold text-white cursor-pointer transition-opacity hover:opacity-90"
            style={{ backgroundColor: 'var(--accent)' }}
          >
            <PenSquare className="h-3.5 w-3.5" />
            <span>Chat</span>
          </button>

          {onCloseMobileDrawer && (
            <button
              type="button"
              onClick={onCloseMobileDrawer}
              aria-label="Close history"
              className="flex h-9 w-9 items-center justify-center rounded-full cursor-pointer lg:hidden"
              style={{
                backgroundColor: 'var(--card)',
                border: '1px solid var(--border)',
                color: 'var(--text)',
              }}
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      {/* Search pill */}
      <div className="px-3.5 pb-3 shrink-0">
        <div
          className="flex h-10 items-center gap-2 rounded-full px-3.5 transition-shadow"
          style={{
            backgroundColor: 'var(--card)',
            border: '1px solid var(--border)',
          }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: 'var(--text-muted)' }} />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats or mentor"
            aria-label="Search AI chats"
            className="w-full min-w-0 bg-transparent text-[13.5px] outline-none border-0 shadow-none appearance-none placeholder:text-[var(--placeholder)]"
            style={{ color: 'var(--text)' }}
          />
          {search && (
            <button
              type="button"
              onClick={() => setSearch('')}
              aria-label="Clear search"
              className="text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Scrollable Mentors + Chats list */}
      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-3 pb-3 space-y-4">
        {/* 6 Mentors Quick Switch */}
        <div>
          <div
            className="px-2 pb-1.5 text-[12px] font-medium"
            style={{ color: 'var(--text-muted)' }}
          >
            Mentors
          </div>
          <div className="space-y-1">
            {AI_MENTORS.map((m) => {
              const isCurrent = m.id === activeMentor;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    onSelectMentor(m.id);
                    onCloseMobileDrawer?.();
                  }}
                  className="w-full flex items-center gap-2.5 rounded-2xl px-2.5 py-2 text-left transition-colors cursor-pointer"
                  style={{
                    backgroundColor: isCurrent
                      ? `color-mix(in srgb, ${m.accent} 12%, var(--card))`
                      : 'transparent',
                    border: isCurrent
                      ? `1px solid color-mix(in srgb, ${m.accent} 40%, transparent)`
                      : '1px solid transparent',
                  }}
                >
                  <MentorAvatar mentorId={m.id} size={30} active={isCurrent} />
                  <div className="min-w-0 flex-1">
                    <div className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--text)' }}>
                      {m.name}
                    </div>
                    <div className="text-[11px] truncate" style={{ color: 'var(--text-muted)' }}>
                      {m.role}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Saved Chats */}
        <div>
          <div
            className="px-2 pb-1.5 text-[12px] font-medium flex items-center justify-between"
            style={{ color: 'var(--text-muted)' }}
          >
            <span>Chats</span>
            {filteredChats.length > 0 && (
              <span className="tabular-nums text-[11px]">{filteredChats.length}</span>
            )}
          </div>

          {filteredChats.length === 0 ? (
            <div
              className="rounded-2xl px-3 py-4 text-center text-[12.5px]"
              style={{
                backgroundColor: 'var(--card)',
                border: '1px solid var(--border)',
                color: 'var(--text-muted)',
              }}
            >
              {search.trim() ? 'No matching chats' : 'Your saved mentor chats will appear here.'}
            </div>
          ) : (
            <div className="space-y-1">
              {filteredChats.map((chat) => {
                const mentor = getMentorConfig(chat.mentor);
                const isSelected = chat.id === activeChatId;
                return (
                  <div
                    key={chat.id}
                    className="group flex items-center gap-1 rounded-2xl px-2 py-1.5 transition-colors"
                    style={{
                      backgroundColor: isSelected ? 'var(--card)' : 'transparent',
                      border: isSelected ? '1px solid var(--border)' : '1px solid transparent',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        onSelectChat(chat);
                        onCloseMobileDrawer?.();
                      }}
                      className="flex min-w-0 flex-1 items-center gap-2 py-1 text-left cursor-pointer"
                    >
                      <MentorAvatar mentorId={mentor.id} size={20} ring={false} />
                      <span
                        className="min-w-0 flex-1 truncate text-[13px] font-medium"
                        style={{ color: 'var(--text)' }}
                      >
                        {chat.title}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteChat(chat.id);
                      }}
                      aria-label={`Delete chat ${chat.title}`}
                      title="Delete chat"
                      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full opacity-75 hover:opacity-100 hover:bg-[var(--surface-hover)] cursor-pointer transition-opacity"
                      style={{ color: 'var(--text-muted)' }}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Bottom Plan Badge / Upgrade Promo */}
      <div
        className="shrink-0 px-3.5 py-3 pb-[calc(12px+env(safe-area-inset-bottom,0px))] lg:pb-3 space-y-2.5"
        style={{ borderTop: '1px solid var(--border)' }}
      >
        {showAds && !isSuperAdmin && (resolvedPlan === 'free' || resolvedPlan === 'pro') ? (
          <BoardlyAd
            variant="inline"
            accent={resolvedPlan === 'pro' ? 'indigo-blue' : 'purple-pink'}
            illustrationId={resolvedPlan === 'pro' ? 'girl-trophy' : 'girl-laptop'}
            chip={resolvedPlan === 'pro' ? 'BOARDLY PLUS' : 'AI MENTOR PRO'}
            headline={
              resolvedPlan === 'pro'
                ? 'Double your daily AI credits'
                : 'Unlock Deep & Max AI Mentor'
            }
            description={
              resolvedPlan === 'pro'
                ? `${planBadgeLabel} · Upgrade to Plus for 2× daily credits.`
                : `${planBadgeLabel} · Upgrade to Pro for 50 credits/day.`
            }
            ctaLabel={resolvedPlan === 'pro' ? 'Upgrade to Plus' : 'Upgrade to Pro'}
            onAction={onUpgradeClick}
            dismissible
            infoText="Boardly promotion inside AI Mentors. Plus members see no upgrade prompts."
          />
        ) : (
          <div
            className="flex items-center justify-between gap-2 rounded-full px-3.5 py-2"
            style={{
              backgroundColor: 'var(--card)',
              border: '1px solid var(--border)',
            }}
          >
            <div className="flex items-center gap-2 min-w-0">
              <Crown
                className="h-4 w-4 shrink-0"
                style={{
                  color:
                    resolvedPlan === 'plus'
                      ? '#d97706'
                      : resolvedPlan === 'pro'
                      ? 'var(--accent)'
                      : 'var(--text-muted)',
                }}
              />
              <span className="text-[12.5px] font-semibold truncate" style={{ color: 'var(--text)' }}>
                {planBadgeLabel}
              </span>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
