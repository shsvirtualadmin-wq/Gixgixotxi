import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  getMentorConfig,
  type AiMentorId,
  type AiPlan,
} from '@/utils/aiMentorsLogic';
import type { SavedAiChat } from '@/services/aiMentorsService';
import { BaiIcon } from './AiIcons';

function formatRelativeTime(ms: number): string {
  const diff = Math.max(0, Date.now() - ms);
  const mins = Math.floor(diff / 60000);
  if (mins < 2) return 'now';
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  const wks = Math.floor(days / 7);
  return `${wks}w`;
}

export interface AiDrawerSidebarProps {
  open: boolean;
  activeMentor: AiMentorId;
  activeChatId: string;
  chats: SavedAiChat[];
  creditsLeft: number;
  dailyLimit: number;
  isUnlimited: boolean;
  plan: AiPlan;
  userName: string;
  onClose: () => void;
  onNewChat: () => void;
  onOpenMentors: () => void;
  onOpenFormulaVault: () => void;
  onOpenSaved: () => void;
  onOpenSettings: () => void;
  onUpgrade: () => void;
  onSelectChat: (chat: SavedAiChat) => void;
  onDeleteChat: (chatId: string) => void;
}

export const AiDrawerSidebar: React.FC<AiDrawerSidebarProps> = ({
  open,
  activeMentor,
  activeChatId,
  chats,
  creditsLeft,
  dailyLimit,
  isUnlimited,
  plan,
  userName,
  onClose,
  onNewChat,
  onOpenMentors,
  onOpenFormulaVault,
  onOpenSaved,
  onOpenSettings,
  onUpgrade,
  onSelectChat,
  onDeleteChat,
}) => {
  const [search, setSearch] = useState('');
  const [docked, setDocked] = useState(() =>
    typeof window !== 'undefined' && window.matchMedia('(min-width: 1024px)').matches
  );
  useEffect(() => {
    const media = window.matchMedia('(min-width: 1024px)');
    const onChange = () => setDocked(media.matches);
    media.addEventListener('change', onChange);
    return () => media.removeEventListener('change', onChange);
  }, []);
  const drawerRef = useRef<HTMLDivElement | null>(null);
  const dragX0Ref = useRef<number | null>(null);
  const dragDxRef = useRef<number>(0);

  const mentor = getMentorConfig(activeMentor);
  const filteredChats = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return chats;
    return chats.filter((c) => c.title.toLowerCase().includes(q));
  }, [chats, search]);

  const pct = isUnlimited
    ? 100
    : Math.max(0, Math.min(100, (creditsLeft / Math.max(1, dailyLimit)) * 100));

  const planLabel =
    plan === 'max' || isUnlimited
      ? 'Max plan'
      : plan === 'plus'
        ? 'Pro plan'
        : plan === 'pro'
          ? 'Plus plan'
          : 'Free plan';

  const initialLetter = (userName || 'S').trim().charAt(0).toUpperCase() || 'S';

  return (
    <div
      className={`bai-ov l${open ? ' on' : ''}`}
      onClick={onClose}
      role={docked ? "complementary" : "dialog"}
      aria-modal={docked ? undefined : true}
      aria-label="Boardly AI menu"
    >
      <div
        ref={drawerRef}
        className="bai-dr"
        onClick={(e) => e.stopPropagation()}
        onPointerDown={(e) => {
          if (docked) return;
          const target = e.target as HTMLElement;
          if (target.closest('input, .bai-rl')) return;
          dragX0Ref.current = e.clientX;
          dragDxRef.current = 0;
        }}
        onPointerMove={(e) => {
          if (dragX0Ref.current === null || !drawerRef.current) return;
          const dx = Math.min(0, e.clientX - dragX0Ref.current);
          dragDxRef.current = dx;
          if (dx < -6) {
            drawerRef.current.classList.add('drag');
            drawerRef.current.style.transform = `translateX(${dx}px)`;
          }
        }}
        onPointerUp={() => {
          if (dragX0Ref.current === null) return;
          dragX0Ref.current = null;
          if (drawerRef.current) {
            drawerRef.current.classList.remove('drag');
            drawerRef.current.style.transform = '';
          }
          if (dragDxRef.current < -70) {
            onClose();
          }
        }}
      >
        <div className="bai-dh">
          <div className="bai-dav bai-d" style={{ background: mentor.accent }}>
            {mentor.name[0]}
          </div>
          <div>
            <b className="bai-d">Boardly AI</b>
            <small>
              {mentor.name} · {mentor.role}
            </small>
          </div>
          <button
            type="button"
            className="bai-rb"
            onClick={onClose}
            aria-label="Close menu"
          >
            <BaiIcon name="back" />
          </button>
        </div>

        <label className="bai-ds">
          <BaiIcon name="search" size={18} />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search chats"
            aria-label="Search chats"
          />
        </label>

        <div className="bai-dn">
          <button
            type="button"
            className="bai-tl on"
            onClick={() => {
              onClose();
              onNewChat();
            }}
          >
            <BaiIcon name="chat" />
            <span>Chats</span>
          </button>
          <button
            type="button"
            className="bai-tl"
            onClick={() => {
              onClose();
              onOpenMentors();
            }}
          >
            <BaiIcon name="users" />
            <span>Mentors</span>
          </button>
          <button
            type="button"
            className="bai-tl"
            onClick={() => {
              onClose();
              onOpenFormulaVault();
            }}
          >
            <BaiIcon name="fx" />
            <span>Formula Vault</span>
          </button>
          <button
            type="button"
            className="bai-tl"
            onClick={() => {
              onClose();
              onOpenSaved();
            }}
          >
            <BaiIcon name="save" />
            <span>Saved</span>
          </button>
        </div>

        <div className="bai-cc-box">
          <div className="bai-cct">
            <small>MONTHLY CREDITS</small>
            {plan !== 'max' && !isUnlimited && (
              <button type="button" onClick={onUpgrade}>
                Upgrade
              </button>
            )}
          </div>
          <div className="bai-ccn">
            <b className="bai-d">{isUnlimited ? dailyLimit : creditsLeft}</b>
            <span>{`of ${dailyLimit} left`}</span>
          </div>
          <i className="bai-cc-bar" style={{ '--w': `${pct}%` } as React.CSSProperties} />
        </div>

        <div className="bai-rc">RECENTS</div>
        <div className="bai-rl">
          {filteredChats.length === 0 ? (
            <p className="bai-note">
              {search.trim() ? 'No chats found' : 'Your saved chats will appear here.'}
            </p>
          ) : (
            filteredChats.map((chat) => {
              const cm = getMentorConfig(chat.mentor);
              const isActive = chat.id === activeChatId;
              return (
                <div
                  key={chat.id}
                  className={`bai-rl-row${isActive ? ' active' : ''}`}
                >
                  <button
                    type="button"
                    className="bai-rl-btn"
                    onClick={() => {
                      onSelectChat(chat);
                      onClose();
                    }}
                  >
                    <i className="bai-rl-dt" style={{ background: cm.accent }} />
                    <span>{chat.title}</span>
                    <em>{formatRelativeTime(chat.updatedAt)}</em>
                  </button>
                  <button
                    type="button"
                    className="bai-rl-del"
                    aria-label={`Delete chat ${chat.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteChat(chat.id);
                    }}
                  >
                    <BaiIcon name="trash" size={15} />
                  </button>
                </div>
              );
            })
          )}
        </div>

        <div className="bai-ft">
          <button
            type="button"
            className="bai-pf"
            onClick={() => {
              onClose();
              onOpenSettings();
            }}
          >
            <span className="bai-av bai-d">{initialLetter}</span>
            <div style={{ minWidth: 0 }}>
              <b>{userName}</b>
              <small>{planLabel}</small>
            </div>
          </button>
          <button
            type="button"
            className="bai-nc"
            onClick={() => {
              onClose();
              onNewChat();
            }}
          >
            <BaiIcon name="plus" size={18} />
            <span>New chat</span>
          </button>
        </div>
      </div>
    </div>
  );
};
