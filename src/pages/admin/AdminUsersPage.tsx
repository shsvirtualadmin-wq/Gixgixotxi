import { AdminVerificationDialog } from '@/components/admin/AdminVerificationDialog';
import { useAdminVerificationPrompt } from '@/hooks/useAdminVerificationPrompt';
import { AdminTrialContactReview } from '@/components/admin/AdminTrialContactReview';
import { useState, useEffect, useCallback, useMemo, useRef, memo } from 'react';
import { createPortal } from 'react-dom';
import {
  Search,
  RefreshCw,
  UserCheck,
  Shield,
  Users as UsersIcon,
  Tag,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Lock,
  Download,
  Sparkles,
  MoreHorizontal,
  ArrowUpDown,
  RotateCcw,
  X,
  Clock,
  Copy,
  Check,
  Crown,
  UserCog,
  FileBarChart2,
  ShieldCheck,
  SlidersHorizontal,
  Flame,
  ChevronDown,
  Wrench,
} from 'lucide-react';
import { LineLoader, ButtonLineLoader } from '@/components/ui/LineLoader';
import { useAuth } from '@/contexts/AuthContext';
import { UserOverrideDrawer, type UserOverrideSection } from '@/components/admin/UserOverrideDrawer';
import { RequestAccessSheet } from '@/components/admin/RequestAccessSheet';
import { AdminDiagnosticBanner, type AdminDiagnosticError } from '@/components/admin/AdminDiagnosticBanner';
import { AdminNameRequestsSection } from '@/components/admin/AdminNameRequestsSection';
import {
  fetchUsersPaginated,
  getCachedAdminUsersState,
  patchCachedAdminUser,
  updateCachedAdminUser2fa,
  normalizeTwoFactorSummary,
  backfillMissingDisplayNames,
  cleanupOrphanUserProfiles,
  getUserDisplayName,
  bulkUpdateUsersPlan,
  sortAdminUsers,
  type AdminUserSortKey,
} from '@/services/adminService';
import { backfillAllPublicProfiles } from '@/services/publicProfileService';
import { formatStudentId } from '@/utils/shortId';
import { maskEmail } from '@/utils/privacy';
import {
  resolveUserJoinedAtMs,
  resolveUserLastActiveAtMs,
  formatPktJoinedDate,
  formatPktExactTimestamp,
  formatRelativeTimeHint,
} from '@/utils/userDate';
import type { UserProfile, UserTwoFactorBadgeLabel, UserTwoFactorSummary } from '@/types';
import type { QueryDocumentSnapshot, DocumentData } from 'firebase/firestore';
import { BoardlyAvatar } from '@/components/ui/BoardlyAvatar';
import { PlanSeal } from '@/components/ui/PlanSeal';
import { UserBadges } from '@/components/ui/UserBadges';
import { getPlanDisplayName, getSubscriptionPlan, parsePlanExpiryMs } from '@/lib/planTier';
import {
  computeUsersPagination,
  extractProfileSolvedCount,
  extractProfileStreakCount,
} from '@/lib/adminUsersHelpers';
import {
  AdminPageHeader,
  GlassCard,
  Pill,
  Skeleton,
  SkeletonListRows,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';
import { formatRoleLabel, pluralize } from '@/utils/adminLabels';

const PAGE_SIZE = 20;

type LoadState = 'loading' | 'loaded' | 'error';

type TwoFactorFilterValue =
  | 'all'
  | 'Off'
  | 'Authenticator'
  | 'Email code'
  | 'Both'
  | 'Recovery pending';

const SORT_OPTIONS: Array<{ value: AdminUserSortKey; label: string }> = [
  { value: 'newest', label: 'Newest first' },
  { value: 'oldest', label: 'Oldest first' },
  { value: 'questions', label: 'Most questions solved' },
  { value: 'streak', label: 'Longest streak' },
  { value: 'name', label: 'Name A–Z' },
];

function resolveEmailOrHandle(u: UserProfile, isGuestUser: boolean, isSuperAdmin: boolean): string {
  if (isGuestUser) {
    const cleanUser = String(u.username || '').trim().replace(/^@+/, '');
    return cleanUser ? `@${cleanUser}` : '—';
  }
  const rawEmail = String(u.email || '').trim();
  if (rawEmail) {
    return isSuperAdmin ? rawEmail : maskEmail(rawEmail);
  }
  const cleanHandle = String(u.username || (u as any).handle || '')
    .trim()
    .replace(/^@+/, '');
  return cleanHandle ? `@${cleanHandle}` : '—';
}

interface ActionMenuState {
  user: UserProfile;
  rect: DOMRect;
}

interface UserActionsMenuProps {
  menuState: ActionMenuState | null;
  onClose: () => void;
  onSelect: (user: UserProfile, section?: UserOverrideSection) => void;
  copiedUid: string | null;
  copyFailed: boolean;
  onCopyId: (uid: string, value: string) => void;
}

interface AdminCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  ariaLabel: string;
  onChange: () => void;
}

function AdminCheckbox({ checked, indeterminate = false, ariaLabel, onChange }: AdminCheckboxProps) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={indeterminate ? 'mixed' : checked}
      aria-label={ariaLabel}
      onClick={(e) => {
        e.stopPropagation();
        onChange();
      }}
      className={`press-scale inline-flex items-center justify-center w-[17px] h-[17px] rounded-[5px] border transition-all cursor-pointer shrink-0 ${
        checked || indeterminate
          ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white shadow-[var(--sa-accent-shadow)]'
          : 'bg-[var(--input-bg)] border-[var(--border-strong)] hover:border-[var(--text-muted)] text-transparent'
      }`}
    >
      {checked ? (
        <Check size={11} strokeWidth={3} />
      ) : indeterminate ? (
        <span className="w-2 h-[2px] rounded-full bg-white" />
      ) : null}
    </button>
  );
}

function UserActionsMenu({
  menuState,
  onClose,
  onSelect,
  copiedUid,
  copyFailed,
  onCopyId,
}: UserActionsMenuProps) {
  const { theme } = useAdminTheme();
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuState) return;
    let scrollArmed = false;
    const armTimer = window.setTimeout(() => {
      scrollArmed = true;
    }, 80);
    const handlePointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    const handleScroll = () => {
      if (scrollArmed) onClose();
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('scroll', handleScroll, true);
    window.addEventListener('resize', onClose);
    return () => {
      window.clearTimeout(armTimer);
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('scroll', handleScroll, true);
      window.removeEventListener('resize', onClose);
    };
  }, [menuState, onClose]);

  if (!menuState || typeof document === 'undefined') return null;

  const { user: u, rect } = menuState;
  const isGuestUser = Boolean(
    u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
  );
  const studentId = formatStudentId(u);

  const menuWidth = 216;
  const estimatedHeight = isGuestUser ? 168 : 268;
  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;

  let left = rect.right - menuWidth;
  if (left < 12) left = 12;
  if (left + menuWidth > viewportW - 12) left = viewportW - menuWidth - 12;

  const openUpward = rect.bottom + estimatedHeight + 12 > viewportH && rect.top > estimatedHeight;
  const top = openUpward ? Math.max(12, rect.top - estimatedHeight - 6) : rect.bottom + 6;

  const triggerSection = (section: UserOverrideSection) => {
    onClose();
    onSelect(u, section);
  };

  return createPortal(
    <div
      data-admin-portal="true"
      data-admin-glass-portal="1"
      data-admin-theme={theme}
      className="fixed inset-0 z-[9998]"
      style={{ zIndex: 9998 }}
    >
      <div
        aria-hidden="true"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }}
        className="ag-overlay-backdrop"
      />
      <div
        ref={menuRef}
        role="menu"
        aria-label={`Actions for ${getUserDisplayName(u)}`}
        data-testid={`user-actions-menu-${u.uid}`}
        style={{
          position: 'fixed',
          top: `${top}px`,
          left: `${left}px`,
          width: `${Math.max(menuWidth, 232)}px`,
          zIndex: 9999,
        }}
        className="ag-overlay-panel rounded-[20px] p-1.5 text-[13px] text-[var(--text-primary)]"
      >
        <div className="px-3 py-2 border-b border-[var(--border)] mb-1">
          <p className="font-bold text-[13px] text-[var(--text-primary)] truncate">
            {getUserDisplayName(u)}
          </p>
          <p className="font-mono text-[10.5px] text-[var(--accent-text)] font-bold">{studentId}</p>
        </div>

        <button
          type="button"
          role="menuitem"
          onClick={() => triggerSection('top')}
          className="ag-overlay-item"
        >
          <SlidersHorizontal size={14} className="text-[var(--text-muted)] shrink-0" />
          <span>View / Edit Profile</span>
        </button>

        {!isGuestUser && (
          <>
            <button
              type="button"
              role="menuitem"
              onClick={() => triggerSection('plan')}
              className="ag-overlay-item"
            >
              <Crown size={14} className="text-[var(--warning)] shrink-0" />
              <span>Manage Plan</span>
            </button>

            <button
              type="button"
              role="menuitem"
              onClick={() => triggerSection('role')}
              className="ag-overlay-item"
            >
              <UserCog size={14} className="text-[var(--text-muted)] shrink-0" />
              <span>Change Role</span>
            </button>
          </>
        )}

        <button
          type="button"
          role="menuitem"
          onClick={() => triggerSection('attempts')}
          className="ag-overlay-item"
        >
          <FileBarChart2 size={14} className="text-[var(--text-muted)] shrink-0" />
          <span>Practice &amp; Attempts</span>
        </button>

        {!isGuestUser && (
          <button
            type="button"
            role="menuitem"
            onClick={() => triggerSection('security')}
            className="ag-overlay-item"
          >
            <ShieldCheck size={14} className="text-[var(--success)] shrink-0" />
            <span>2FA &amp; Security</span>
          </button>
        )}

        <div className="my-1 border-t border-[var(--border)]" />

        <button
          type="button"
          role="menuitem"
          onClick={() => onCopyId(u.uid, u.uid)}
          className="ag-overlay-item"
        >
          {copiedUid === u.uid ? (
            <Check size={14} className="text-[var(--success)] shrink-0" />
          ) : (
            <Copy size={14} className="text-[var(--text-muted)] shrink-0" />
          )}
          <span role="status">{copiedUid === u.uid ? 'Copied UID' : copyFailed ? 'Copy failed. Try again' : 'Copy User ID'}</span>
        </button>
      </div>
    </div>,
    document.body
  );
}

interface JoinedTimestampDisplayProps {
  joinedMs: number | null;
  lastActiveMs: number | null;
  nowMs: number;
  compact?: boolean;
}

const JoinedTimestampDisplay = memo(function JoinedTimestampDisplay({
  joinedMs,
  lastActiveMs,
  nowMs,
  compact = false,
}: JoinedTimestampDisplayProps) {
  const [expanded, setExpanded] = useState(false);

  const formattedJoined = formatPktJoinedDate(joinedMs);
  const exactJoined = formatPktExactTimestamp(joinedMs);
  const relativeJoined = formatRelativeTimeHint(joinedMs, nowMs);

  const exactLastActive = formatPktExactTimestamp(lastActiveMs);
  const relativeLastActive = formatRelativeTimeHint(lastActiveMs, nowMs);

  const tooltipLines: string[] = [];
  if (exactJoined) tooltipLines.push(`Joined: ${exactJoined}`);
  if (exactLastActive) tooltipLines.push(`Last active: ${exactLastActive}`);
  const titleText = tooltipLines.length > 0 ? tooltipLines.join('\n') : 'Join timestamp unavailable';

  if (!formattedJoined) {
    return (
      <div className="flex flex-col justify-center" title={titleText}>
        <span className="font-mono text-[12px] text-[var(--text-faint)] whitespace-nowrap">
          Unknown
        </span>
        {relativeLastActive && (
          <span
            className="text-[10px] font-mono text-[var(--muted)] whitespace-nowrap mt-0.5"
            title={exactLastActive ? `Last active: ${exactLastActive}` : undefined}
          >
            Active {relativeLastActive}
          </span>
        )}
      </div>
    );
  }

  return (
    <div
      className="flex flex-col justify-center min-w-0"
      title={titleText}
      onClick={(e) => {
        e.stopPropagation();
        setExpanded((v) => !v);
      }}
    >
      <button
        type="button"
        className={`text-left group cursor-pointer focus:outline-none ${
          compact ? 'inline-flex flex-col' : 'flex flex-col'
        }`}
        aria-label={titleText}
      >
        <span className="font-mono text-[12px] text-[var(--text)] whitespace-nowrap group-hover:text-[var(--accent-text)] transition-colors">
          {formattedJoined}
        </span>
        {relativeJoined && (
          <span className="text-[11px] font-heading text-[var(--muted)] whitespace-nowrap leading-tight mt-0.5">
            {relativeJoined}
          </span>
        )}
        {relativeLastActive && (
          <span
            className="text-[10px] font-mono text-[var(--text-faint)] whitespace-nowrap leading-tight mt-0.5"
            title={exactLastActive ? `Last active: ${exactLastActive}` : undefined}
          >
            Active {relativeLastActive}
          </span>
        )}
      </button>

      {expanded && exactJoined && (
        <div className="mt-1.5 px-2 py-1 rounded-[10px] bg-[var(--surface-raised)] border border-[var(--border)] text-[10px] font-mono text-[var(--text)] space-y-0.5 shadow-md">
          <div className="flex items-center gap-1 text-[var(--text)]">
            <Clock size={10} className="text-[var(--accent-text)] shrink-0" />
            <span className="whitespace-nowrap">{exactJoined}</span>
          </div>
          {exactLastActive && (
            <div className="text-[var(--muted)] whitespace-nowrap">
              Last active: {exactLastActive}
            </div>
          )}
        </div>
      )}
    </div>
  );
});

interface UserRowProps {
  user: UserProfile;
  badge2fa: UserTwoFactorBadgeLabel;
  isSuperAdmin: boolean;
  isChecked?: boolean;
  nowMs: number;
  onToggleCheck?: (uid: string) => void;
  onSelect: (user: UserProfile, section?: UserOverrideSection) => void;
  onOpenMenu: (user: UserProfile, anchorEl: HTMLElement) => void;
}

const AdminUserMobileCard = memo(function AdminUserMobileCard({
  user: u,
  badge2fa,
  isSuperAdmin,
  isChecked = false,
  nowMs,
  onToggleCheck,
  onSelect,
  onOpenMenu,
}: UserRowProps) {
  const name = getUserDisplayName(u);
  const isSuspended = !!(u.suspended || u.isSuspended);
  const isGuestUser = Boolean(
    u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
  );
  const resolvedTier = isGuestUser ? 'free' : getSubscriptionPlan(u);
  const isPaidUser = resolvedTier === 'pro' || resolvedTier === 'plus' || resolvedTier === 'max';
  const studentId = formatStudentId(u);
  const emailOrHandle = resolveEmailOrHandle(u, isGuestUser, isSuperAdmin);
  const qSolved = extractProfileSolvedCount(u as unknown as Record<string, unknown>);
  const resolvedStreak = extractProfileStreakCount(u as unknown as Record<string, unknown>) ?? 0;
  const joinedMs = resolveUserJoinedAtMs(u);
  const lastActiveMs = resolveUserLastActiveAtMs(u);
  const trackLabel = u.targetUniversity || 'General Prep';

  return (
    <div
      onClick={() => onSelect(u)}
      data-pressable
      data-testid={`admin-user-card-${u.uid}`}
      className="press-scale p-4 rounded-[20px] ag-flat-card hover:border-[var(--accent)]/40 transition-colors cursor-pointer flex flex-col gap-3"
    >
      {/* Top row: Checkbox + Avatar + Name/Badge/Subtitle + Actions menu */}
      <div className="flex items-start justify-between gap-2.5 min-w-0">
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {isSuperAdmin && !isGuestUser && onToggleCheck && (
            <AdminCheckbox
              checked={isChecked}
              ariaLabel={`Select ${name}`}
              onChange={() => onToggleCheck(u.uid)}
            />
          )}
          <BoardlyAvatar
            uid={u.uid}
            equippedAvatar={u.equipped?.avatar || u.avatar}
            name={name}
            size={38}
            className="shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <p
                title={name}
                className="font-heading font-semibold text-[14px] text-[var(--text)] truncate"
              >
                {name}
              </p>
              <UserBadges user={u as any} size={14} />
              {isGuestUser && (
                <span className="font-heading text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)] shrink-0">
                  Guest
                </span>
              )}
            </div>
            {isPaidUser && (
              <p className="text-[10px] font-mono text-[var(--muted)] leading-tight mt-0.5">
                {resolvedTier === 'max'
                  ? 'Boardly Max'
                  : resolvedTier === 'plus'
                    ? 'Boardly Pro'
                    : 'Boardly Plus'}
              </p>
            )}
            <div className="flex items-center gap-2 mt-0.5 min-w-0">
              <span className="font-mono text-[11px] font-bold text-[var(--accent-text)] shrink-0">
                {studentId}
              </span>
              <span
                title={emailOrHandle !== '—' ? emailOrHandle : undefined}
                className={`text-[11px] font-heading truncate ${
                  emailOrHandle === '—' ? 'text-[var(--text-faint)]' : 'text-[var(--text-muted)]'
                }`}
              >
                {emailOrHandle}
              </span>
            </div>
          </div>
        </div>

        <button
          type="button"
          aria-label={`Actions for ${name}`}
          data-testid={`user-card-menu-btn-${u.uid}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenMenu(u, e.currentTarget);
          }}
          className="ag-ios-btn ag-ios-btn--icon !w-10 !h-10 !min-w-[40px] !min-h-[40px] shrink-0"
        >
          <MoreHorizontal size={16} />
        </button>
      </div>

      {/* Middle row: Joined Date + Track + Streak/Solved */}
      <div className="grid grid-cols-2 gap-2.5 pt-2.5 border-t border-[var(--border)]/70">
        <div className="min-w-0">
          <span className="block font-heading text-[10px] uppercase tracking-wider text-[var(--text-faint)] mb-0.5">
            Joined
          </span>
          <JoinedTimestampDisplay
            joinedMs={joinedMs}
            lastActiveMs={lastActiveMs}
            nowMs={nowMs}
            compact
          />
        </div>

        <div className="min-w-0 flex flex-col items-end text-right">
          <span className="block font-heading text-[10px] uppercase tracking-wider text-[var(--text-faint)] mb-0.5">
            Track &amp; Progress
          </span>
          <span
            title={trackLabel}
            className="text-[12px] font-heading font-medium text-[var(--text)] truncate max-w-full"
          >
            {trackLabel}
          </span>
          <div className="flex items-center justify-end gap-2 mt-0.5 font-mono text-[11px] tabular-nums">
            <span
              className={
                qSolved !== null && qSolved > 0
                  ? 'font-bold text-[var(--text)]'
                  : 'font-medium text-[var(--muted)]'
              }
            >
              {qSolved !== null ? `${qSolved.toLocaleString()} MCQs` : '—'}
            </span>
            <span
              className={`inline-flex items-center gap-0.5 ${
                resolvedStreak > 0 ? 'text-[var(--warning)] font-semibold' : 'text-[var(--muted)]'
              }`}
            >
              <Flame
                size={11}
                className={resolvedStreak > 0 ? 'text-[var(--warning)]' : 'text-[var(--text-faint)]'}
              />
              {resolvedStreak}d
            </span>
          </div>
        </div>
      </div>

      {/* Bottom status row */}
      <div className="flex items-center justify-between gap-2 flex-wrap pt-2 border-t border-[var(--border)]/50">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
              isSuspended
                ? 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]'
                : 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                isSuspended ? 'bg-[var(--danger)]' : 'bg-[var(--success)]'
              }`}
            />
            {isSuspended ? 'Suspended' : 'Active'}
          </span>

          {!isGuestUser && (
            <span
              className={`inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                resolvedTier === 'max'
                  ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                  : resolvedTier === 'plus'
                  ? 'bg-violet-500/15 text-violet-500 border-violet-500/35'
                  : resolvedTier === 'pro'
                  ? 'bg-amber-500/15 text-amber-500 border-amber-500/35'
                  : 'border-[var(--border)] text-[var(--muted)]'
              }`}
            >
              {isPaidUser && <PlanSeal tier={resolvedTier} size={12} />}
              <span>
                {resolvedTier === 'max'
                  ? 'Max'
                  : resolvedTier === 'plus'
                  ? 'Pro'
                  : resolvedTier === 'pro'
                  ? 'Plus'
                  : 'Free'}
              </span>
            </span>
          )}

          {!isGuestUser && (
            <Pill tone="neutral" className="text-[10px]">
              {formatRoleLabel(u.role)}
            </Pill>
          )}
        </div>

        {!isGuestUser && (
          <span
            data-testid={`user-2fa-badge-${u.uid}`}
            onClick={(e) => {
              e.stopPropagation();
              onSelect(u, 'security');
            }}
            className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
              badge2fa === 'Recovery pending'
                ? 'bg-[var(--warning-bg)] text-[var(--warning)] border-[var(--warning-border)] font-semibold'
                : badge2fa !== 'Off'
                ? 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)] font-semibold'
                : 'border-[var(--border)] text-[var(--text-faint)]'
            }`}
          >
            2FA: {badge2fa}
          </span>
        )}
      </div>
    </div>
  );
});

const AdminUserTableRow = memo(function AdminUserTableRow({
  user: u,
  badge2fa,
  isSuperAdmin,
  isChecked = false,
  nowMs,
  onToggleCheck,
  onSelect,
  onOpenMenu,
}: UserRowProps) {
  const name = getUserDisplayName(u);
  const isSuspended = !!(u.suspended || u.isSuspended);
  const isGuestUser = Boolean(
    u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
  );
  const resolvedTier = isGuestUser ? 'free' : getSubscriptionPlan(u);
  const isPaidUser = resolvedTier === 'pro' || resolvedTier === 'plus' || resolvedTier === 'max';
  const studentId = formatStudentId(u);
  const emailOrHandle = resolveEmailOrHandle(u, isGuestUser, isSuperAdmin);
  const qSolved = extractProfileSolvedCount(u as unknown as Record<string, unknown>);
  const resolvedStreak = extractProfileStreakCount(u as unknown as Record<string, unknown>) ?? 0;
  const joinedMs = resolveUserJoinedAtMs(u);
  const lastActiveMs = resolveUserLastActiveAtMs(u);
  const trackLabel = u.targetUniversity || 'General Prep';

  return (
    <tr
      onClick={() => onSelect(u)}
      data-testid={`admin-user-row-${u.uid}`}
      className="h-[68px] hover:bg-[var(--surface-hover)] active:scale-[0.998] cursor-pointer transition-all duration-150"
    >
      {/* 1. Checkbox */}
      <td
        className="w-[40px] pl-3.5 pr-1.5 py-2.5 align-middle text-center"
        onClick={(e) => e.stopPropagation()}
      >
        {!isGuestUser && onToggleCheck ? (
          <AdminCheckbox
            checked={isChecked}
            ariaLabel={`Select ${name}`}
            onChange={() => onToggleCheck(u.uid)}
          />
        ) : (
          <span className="inline-block w-[17px] h-[17px]" aria-hidden="true" />
        )}
      </td>

      {/* 2. Student (avatar + name + plan badge + plan subtitle) */}
      <td className="py-2.5 px-2.5 align-middle min-w-[185px] max-w-[215px]">
        <div className="flex items-center gap-2.5 min-w-0">
          <BoardlyAvatar
            uid={u.uid}
            equippedAvatar={u.equipped?.avatar || u.avatar}
            name={name}
            size={34}
            className="shrink-0"
          />
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                title={name}
                className="font-heading font-semibold text-[13px] text-[var(--text)] truncate"
              >
                {name}
              </span>
              <UserBadges user={u as any} size={14} />
              {isGuestUser && (
                <span className="font-heading text-[10px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded-md bg-[var(--warning-bg)] text-[var(--warning)] border border-[var(--warning-border)] shrink-0">
                  Guest
                </span>
              )}
            </div>
            {isPaidUser && (
              <span className="text-[10px] font-mono text-[var(--muted)] block leading-tight mt-0.5 truncate">
                {resolvedTier === 'max'
                  ? 'Boardly Max'
                  : resolvedTier === 'plus'
                    ? 'Boardly Pro'
                    : 'Boardly Plus'}
              </span>
            )}
          </div>
        </div>
      </td>

      {/* 3. Plan */}
      <td className="py-2.5 px-2.5 align-middle whitespace-nowrap">
        {isGuestUser ? (
          <span className="inline-flex items-center gap-1 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border border-[var(--warning-border)] bg-[var(--warning-bg)] text-[var(--warning)]">
            Guest
          </span>
        ) : (
          <span
            className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold px-2.5 py-0.5 rounded-full border ${
              resolvedTier === 'max'
                ? 'bg-emerald-500/15 text-emerald-500 border-emerald-500/35'
                : resolvedTier === 'plus'
                ? 'bg-violet-500/15 text-violet-500 border-violet-500/35'
                : resolvedTier === 'pro'
                ? 'bg-amber-500/15 text-amber-500 border-amber-500/35'
                : 'border-[var(--border)] bg-[var(--card-2)] text-[var(--muted)]'
            }`}
          >
            {isPaidUser && <PlanSeal tier={resolvedTier} size={13} />}
            <span>
              {resolvedTier === 'max'
                ? 'Max'
                : resolvedTier === 'plus'
                ? 'Pro'
                : resolvedTier === 'pro'
                ? 'Plus'
                : 'Free'}
            </span>
          </span>
        )}
      </td>

      {/* 4. Short ID */}
      <td className="py-2.5 px-2.5 align-middle whitespace-nowrap font-mono font-bold text-[var(--accent-text)] text-[12px] tabular-nums">
        {studentId}
      </td>

      {/* 4. Email / Handle */}
      <td className="py-2.5 px-2.5 align-middle max-w-[165px]">
        <span
          title={emailOrHandle !== '—' ? emailOrHandle : undefined}
          className={`block truncate text-[12px] font-heading ${
            emailOrHandle === '—' ? 'text-[var(--text-faint)]' : 'text-[var(--text-muted)]'
          }`}
        >
          {emailOrHandle}
        </span>
      </td>

      {/* 5. Joined (PKT date + relative hint + optional Last active) */}
      <td className="py-2.5 px-2.5 align-middle whitespace-nowrap">
        <JoinedTimestampDisplay
          joinedMs={joinedMs}
          lastActiveMs={lastActiveMs}
          nowMs={nowMs}
        />
      </td>

      {/* 6. University Track */}
      <td className="py-2.5 px-2.5 align-middle max-w-[118px]">
        <span
          title={trackLabel}
          className="block truncate text-[12px] font-heading text-[var(--text)]"
        >
          {trackLabel}
        </span>
      </td>

      {/* 7. Questions Solved */}
      <td
        className="py-2.5 px-2.5 align-middle whitespace-nowrap font-mono font-bold text-[12px] text-[var(--text)] tabular-nums"
        onClick={(e) => {
          e.stopPropagation();
          onSelect(u, 'attempts');
        }}
        title="Click to inspect practice attempts"
      >
        {qSolved !== null ? (
          <span className={qSolved > 0 ? 'text-[var(--text)]' : 'text-[var(--muted)] font-medium'}>
            {qSolved.toLocaleString()}{' '}
            <span className="text-[10px] font-normal text-[var(--muted)]">MCQs</span>
          </span>
        ) : (
          <span className="text-[var(--text-faint)] font-normal">—</span>
        )}
      </td>

      {/* 8. Streak */}
      <td className="py-2.5 px-2.5 align-middle whitespace-nowrap font-mono text-[12px] tabular-nums">
        <span
          className={`inline-flex items-center gap-1 ${
            resolvedStreak > 0 ? 'text-[var(--text)] font-semibold' : 'text-[var(--muted)]'
          }`}
        >
          <Flame
            size={12}
            className={
              resolvedStreak > 0 ? 'text-[var(--warning)] shrink-0' : 'text-[var(--text-faint)] shrink-0'
            }
          />
          <span>{resolvedStreak}d</span>
        </span>
      </td>

      {/* 9. Status (Active/Suspended + Role + 2FA) */}
      <td className="py-2.5 px-2.5 align-middle whitespace-nowrap">
        <div className="flex flex-col items-start gap-1">
          <div className="flex items-center gap-1.5">
            <span
              className={`inline-flex items-center gap-1.5 text-[10px] font-mono font-semibold px-2 py-0.5 rounded-full border ${
                isSuspended
                  ? 'bg-[var(--danger-bg)] text-[var(--danger)] border-[var(--danger-border)]'
                  : 'bg-[var(--success-bg)] text-[var(--success)] border-[var(--success-border)]'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isSuspended ? 'bg-[var(--danger)]' : 'bg-[var(--success)]'
                }`}
              />
              {isSuspended ? 'Suspended' : 'Active'}
            </span>
            {!isGuestUser && u.role && u.role !== 'student' && (
              <Pill tone="neutral" className="text-[9px] py-0.5 px-2">
                {formatRoleLabel(u.role)}
              </Pill>
            )}
          </div>
          {!isGuestUser && (
            <button
              type="button"
              data-testid={`user-2fa-badge-desktop-${u.uid}`}
              onClick={(e) => {
                e.stopPropagation();
                onSelect(u, 'security');
              }}
              className={`text-[10px] font-mono leading-tight cursor-pointer hover:underline ${
                badge2fa === 'Recovery pending'
                  ? 'text-[var(--warning)] font-semibold'
                  : badge2fa !== 'Off'
                  ? 'text-[var(--success)] font-semibold'
                  : 'text-[var(--text-faint)]'
              }`}
            >
              2FA: {badge2fa}
            </button>
          )}
        </div>
      </td>

      {/* 10. Actions (⋯ menu) */}
      <td
        className="w-[50px] py-2.5 pl-1 pr-3.5 align-middle text-right"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          aria-label={`Actions for ${name}`}
          data-testid={`user-row-menu-btn-${u.uid}`}
          onClick={(e) => {
            e.stopPropagation();
            onOpenMenu(u, e.currentTarget);
          }}
          className="press-scale inline-flex items-center justify-center w-8 h-8 rounded-full border border-transparent hover:border-[var(--border)] hover:bg-[var(--surface-hover)] text-[var(--muted)] hover:text-[var(--text)] cursor-pointer transition-all"
        >
          <MoreHorizontal size={16} />
        </button>
      </td>
    </tr>
  );
});

export function AdminUsersPage() {
  const {
    user,
    isAdmin,
    isSuperAdmin: authIsSuperAdmin,
    tokenClaims,
    hasPermission,
    profileLoading,
  } = useAuth();
  const { theme } = useAdminTheme();
  const glassEnabled = true;
  const hasAdminAccess = Boolean(
    isAdmin || authIsSuperAdmin || tokenClaims?.admin === true || tokenClaims?.superAdmin === true
  );
  const canViewUsers = Boolean(authIsSuperAdmin || tokenClaims?.superAdmin === true || hasPermission('users.view'));
  const [requestUsersViewOpen, setRequestUsersViewOpen] = useState(false);
  const [adminTab, setAdminTab] = useState<'users' | 'nameRequests' | 'trialReview'>('users');
  const [pendingNameRequestsCount, setPendingNameRequestsCount] = useState<number>(0);

  const initialCache = canViewUsers ? getCachedAdminUsersState() : null;
  const [allUsers, setAllUsers] = useState<UserProfile[]>(() =>
    canViewUsers ? initialCache?.allDirectoryUsers ?? [] : []
  );
  const [totalDirectoryCount, setTotalDirectoryCount] = useState<number | null>(() =>
    canViewUsers && initialCache ? initialCache.totalCount : null
  );
  const [user2faMap, setUser2faMap] = useState<Record<string, UserTwoFactorSummary>>(
    () => (canViewUsers ? initialCache?.user2faMap ?? {} : {})
  );
  const [loadState, setLoadState] = useState<LoadState>(() =>
    initialCache ? 'loaded' : 'loading'
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCache && canViewUsers);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadingPageTarget, setLoadingPageTarget] = useState<number | null>(null);
  const [searchingServer, setSearchingServer] = useState(false);
  const [lastDoc, setLastDoc] = useState<QueryDocumentSnapshot<DocumentData> | null>(
    () => (canViewUsers ? initialCache?.lastDoc ?? null : null)
  );
  const [hasMore, setHasMore] = useState<boolean>(() =>
    canViewUsers ? initialCache?.hasMore ?? false : false
  );
  const [error, setError] = useState<AdminDiagnosticError | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const [nowMs] = useState<number>(() => Date.now());

  const allUsersRef = useRef<UserProfile[]>(allUsers);
  allUsersRef.current = allUsers;
  const lastDocRef = useRef<QueryDocumentSnapshot<DocumentData> | null>(lastDoc);
  lastDocRef.current = lastDoc;
  const hasMoreRef = useRef<boolean>(hasMore);
  hasMoreRef.current = hasMore;
  const totalDirectoryCountRef = useRef<number>(totalDirectoryCount ?? 0);
  totalDirectoryCountRef.current = totalDirectoryCount ?? 0;
  const loadingMoreRef = useRef<boolean>(false);

  // Sort & Filters
  const [sortBy, setSortBy] = useState<AdminUserSortKey>(
    () => initialCache?.sortBy ?? 'newest'
  );
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState('all');
  const [accountTypeFilter, setAccountTypeFilter] = useState<
    'all' | 'guest' | 'registered' | 'pro' | 'plus' | 'max'
  >('all');
  const [twoFactorFilter, setTwoFactorFilter] = useState<TwoFactorFilterValue>('all');
  const [selectedUids, setSelectedUids] = useState<Set<string>>(() => new Set());
  const [bulkApplying, setBulkApplying] = useState(false);
  const { verificationClient, openVerification, finishVerification } = useAdminVerificationPrompt(user?.uid);
  const bulkInFlight = useRef(false);

  // Actions menu (⋯)
  const [menuState, setMenuState] = useState<ActionMenuState | null>(null);
  const [copiedUid, setCopiedUid] = useState<string | null>(null);

  // Compact UI controls: filters bottom sheet, tools dropdown, destructive cleanup confirm modal
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [toolsMenuOpen, setToolsMenuOpen] = useState(false);
  const [cleanupConfirmOpen, setCleanupConfirmOpen] = useState(false);
  const toolsMenuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!toolsMenuOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setToolsMenuOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setToolsMenuOpen(false);
    };
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [toolsMenuOpen]);

  useEffect(() => {
    if (!mobileFiltersOpen && !cleanupConfirmOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setMobileFiltersOpen(false);
        setCleanupConfirmOpen(false);
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [mobileFiltersOpen, cleanupConfirmOpen]);

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedSearch(search);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [roleFilter, planFilter, statusFilter, accountTypeFilter, twoFactorFilter, sortBy]);

  // Selected user for drawer/sheet
  const [selectedUser, setSelectedUser] = useState<UserProfile | null>(null);
  const [selectedUserSection, setSelectedUserSection] = useState<UserOverrideSection>('top');

  const handleSelectUser = useCallback((u: UserProfile, section: UserOverrideSection = 'top') => {
    setSelectedUserSection(section);
    setSelectedUser(u);
  }, []);

  const handleOpenMenu = useCallback((u: UserProfile, anchorEl: HTMLElement) => {
    const rect = anchorEl.getBoundingClientRect();
    setMenuState((prev) => (prev && prev.user.uid === u.uid ? null : { user: u, rect }));
  }, []);

  const handleCloseMenu = useCallback(() => {
    setMenuState(null);
  }, []);

  const copyRequest = useRef(0);
  const [copyFailureUid, setCopyFailureUid] = useState<string | null>(null);
  const handleCopyId = useCallback(async (uid: string, value: string) => {
    const request = ++copyRequest.current;
    setCopiedUid(null);
    setCopyFailureUid(null);
    try {
      await navigator.clipboard.writeText(value);
      if (request === copyRequest.current) setCopiedUid(uid);
    } catch {
      if (request === copyRequest.current) setCopyFailureUid(uid);
    }
    window.setTimeout(() => {
      if (request !== copyRequest.current) return;
      setCopiedUid(null);
      setCopyFailureUid(null);
    }, 2500);
  }, []);

  // Backfill names state
  const [backfilling, setBackfilling] = useState(false);
  const [backfillMessage, setBackfillMessage] = useState<string | null>(null);

  // Backfill public profiles state
  const [backfillingProfiles, setBackfillingProfiles] = useState(false);
  const [backfillProfilesMessage, setBackfillProfilesMessage] = useState<string | null>(null);

  const emailLower = user?.email?.toLowerCase().trim() || '';
  const isSuperAdmin = Boolean(
    authIsSuperAdmin ||
      emailLower === 'shsvirtualadmin@gmail.com' ||
      emailLower === 'support@boardly.cfd' ||
      emailLower === 'ktkhashir90@gmail.com' ||
      user?.uid === 'A5YMRimdHRcmeDWutxtUGt2e4hf2' ||
      user?.uid === 'JBGCDTLuWUMUIUMCLek7SdgvUNn1'
  );

  const handleBackfillPublicProfiles = async () => {
    setBackfillingProfiles(true);
    setBackfillProfilesMessage(null);
    try {
      const res = await backfillAllPublicProfiles();
      setBackfillProfilesMessage(
        `Successfully synced ${res.backfilled} / ${res.totalUsers} student profiles to publicProfiles.`
      );
    } catch (err: unknown) {
      console.error('Backfill public profiles error:', err);
      setBackfillProfilesMessage(
        'Failed to backfill public profiles: ' +
          (err instanceof Error ? err.message : String(err))
      );
    } finally {
      setBackfillingProfiles(false);
    }
  };

  const isMountedRef = useRef(true);
  const loadRequestIdRef = useRef(0);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const loadUsers = useCallback(
    async (options?: { force?: boolean; sortOverride?: AdminUserSortKey }) => {
      if (!user || !hasAdminAccess || !canViewUsers) {
        if (isMountedRef.current) setLoading(false);
        return;
      }
      const requestId = ++loadRequestIdRef.current;
      const targetSort = options?.sortOverride ?? sortBy;
      const currentCached = getCachedAdminUsersState();
      if (!currentCached || options?.sortOverride) {
        setLoading(true);
        if (!currentCached) setLoadState('loading');
      } else {
        setLoading(true);
      }
      setError(null);
      let safetyTimer: ReturnType<typeof setTimeout> | null = null;
      try {
        const res = await Promise.race([
          fetchUsersPaginated({
            limitCount: PAGE_SIZE,
            sortBy: targetSort,
            force: options?.force,
          }),
          new Promise<never>((_, reject) => {
            safetyTimer = setTimeout(() => {
              const timeoutErr: any = new Error(
                'Users refresh timed out. Please try again.'
              );
              timeoutErr.code = 'DEADLINE_EXCEEDED';
              reject(timeoutErr);
            }, 15000);
          }),
        ]);
        if (!isMountedRef.current || loadRequestIdRef.current !== requestId) return;
        setAllUsers(res.users);
        setTotalDirectoryCount(res.totalCount);
        setUser2faMap((prev) => ({ ...prev, ...res.user2faMap }));
        setLastDoc(res.lastDoc);
        setHasMore(res.hasMore);
        setCurrentPage(1);
        setLoadState('loaded');
      } catch (err: unknown) {
        if (!isMountedRef.current || loadRequestIdRef.current !== requestId) return;
        console.error('[AdminUsersPage] Failed to load users:', err);
        const e = err as Partial<AdminDiagnosticError>;
        setError({
          code: e?.code || 'USERS_FETCH_FAILED',
          message:
            e?.message ||
            'Failed to load users. Please check your admin permissions and try again.',
          collection: e?.collection || 'users',
          operation: e?.operation || 'fetchUsersPaginated',
        });
        if (!getCachedAdminUsersState()) {
          setLoadState('error');
        }
      } finally {
        if (safetyTimer) clearTimeout(safetyTimer);
        if (isMountedRef.current && loadRequestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    },
    [user, hasAdminAccess, canViewUsers, sortBy]
  );

  // Initial load once auth and admin-role check settle
  const initialLoadedRef = useRef(false);
  useEffect(() => {
    if (profileLoading) return;
    if (!user || !hasAdminAccess || !canViewUsers) {
      if (!canViewUsers) {
        setAllUsers([]);
        setUser2faMap({});
      }
      setLoading(false);
      return;
    }
    if (initialLoadedRef.current) return;
    initialLoadedRef.current = true;

    const cached = getCachedAdminUsersState();
    if (cached && (cached.sortBy ?? 'newest') === sortBy) {
      setAllUsers(cached.allDirectoryUsers);
      setTotalDirectoryCount(cached.totalCount);
      setUser2faMap(cached.user2faMap);
      setLastDoc(cached.lastDoc);
      setHasMore(cached.hasMore);
      setLoadState('loaded');
      setLoading(false);
      // Silently revalidate in background if hydrated from sessionStorage or stale (> 30s)
      if (cached.fromSessionStorage || Date.now() - cached.loadedAt > 30_000) {
        void loadUsers({ sortOverride: sortBy });
      }
    } else {
      void loadUsers({ sortOverride: sortBy });
    }
  }, [profileLoading, user, hasAdminAccess, canViewUsers, sortBy, loadUsers]);

  const handleSortChange = (nextSort: AdminUserSortKey) => {
    if (nextSort === sortBy) return;
    setSortBy(nextSort);
    setSelectedUids(new Set());
    void loadUsers({ sortOverride: nextSort, force: true });
  };

  const ensureUsersLoadedUpTo = useCallback(
    async (
      neededCount: number,
      options?: { loadAll?: boolean; targetPage?: number | null }
    ): Promise<{ loadedCount: number; hasMore: boolean; effectiveTotal: number }> => {
      const loadAll = Boolean(options?.loadAll);
      if (loadingMoreRef.current) {
        const curLoaded = allUsersRef.current.length;
        const curMore = hasMoreRef.current;
        return {
          loadedCount: curLoaded,
          hasMore: curMore,
          effectiveTotal: curMore
            ? Math.max(totalDirectoryCountRef.current, curLoaded)
            : curLoaded,
        };
      }
      if (!hasMoreRef.current || (!loadAll && allUsersRef.current.length >= neededCount)) {
        const curLoaded = allUsersRef.current.length;
        const curMore = hasMoreRef.current;
        return {
          loadedCount: curLoaded,
          hasMore: curMore,
          effectiveTotal: curMore
            ? Math.max(totalDirectoryCountRef.current, curLoaded)
            : curLoaded,
        };
      }

      loadingMoreRef.current = true;
      setLoadingMore(true);
      if (options?.targetPage) {
        setLoadingPageTarget(options.targetPage);
      }

      const byUid = new Map<string, UserProfile>();
      for (const u of allUsersRef.current) {
        byUid.set(u.uid, u);
      }
      let cursor = lastDocRef.current;
      let more: boolean = Boolean(hasMoreRef.current);
      let dirTotal = totalDirectoryCountRef.current;
      const merged2fa: Record<string, UserTwoFactorSummary> = {};

      try {
        const MAX_BATCHES = 30;
        for (let batch = 0; batch < MAX_BATCHES; batch += 1) {
          if (!more) break;
          if (!loadAll && byUid.size >= neededCount) break;

          // If hydrated from sessionStorage without a live Firestore cursor, fetch page 1 live first.
          if (!cursor) {
            const firstRes = await fetchUsersPaginated({
              limitCount: PAGE_SIZE,
              sortBy,
              force: true,
            });
            for (const u of firstRes.users) {
              byUid.set(u.uid, { ...(byUid.get(u.uid) || {}), ...u } as UserProfile);
            }
            Object.assign(merged2fa, firstRes.user2faMap);
            dirTotal = Math.max(dirTotal, firstRes.totalCount);
            cursor = firstRes.lastDoc;
            more = firstRes.hasMore;
            if (!cursor || !more) break;
            continue;
          }

          const prevCursor = cursor;
          const res = await fetchUsersPaginated({
            limitCount: PAGE_SIZE,
            sortBy,
            startAfterDoc: cursor,
            loadedDirectoryUids: new Set(byUid.keys()),
          });
          for (const u of res.users) {
            byUid.set(u.uid, { ...(byUid.get(u.uid) || {}), ...u } as UserProfile);
          }
          Object.assign(merged2fa, res.user2faMap);
          dirTotal = Math.max(dirTotal, res.totalCount);
          cursor = res.lastDoc;
          more = res.hasMore;

          if (!cursor || cursor.id === prevCursor.id) {
            more = false;
            break;
          }
        }

        const sortedMerged = sortAdminUsers(Array.from(byUid.values()), sortBy);
        const finalTotal = more ? Math.max(dirTotal, sortedMerged.length) : sortedMerged.length;

        setAllUsers(sortedMerged);
        setTotalDirectoryCount(finalTotal);
        if (Object.keys(merged2fa).length > 0) {
          setUser2faMap((prev) => ({ ...prev, ...merged2fa }));
        }
        setLastDoc(cursor);
        setHasMore(more);

        return {
          loadedCount: sortedMerged.length,
          hasMore: more,
          effectiveTotal: finalTotal,
        };
      } catch (err: unknown) {
        console.error('[AdminUsersPage] Failed to load page of users:', err);
        const e = err as Partial<AdminDiagnosticError>;
        setError({
          code: e?.code || 'USERS_PAGE_LOAD_FAILED',
          message: e?.message || 'Failed to load requested page of users from database.',
          collection: 'users',
          operation: 'ensureUsersLoadedUpTo',
        });
        const curLoaded = allUsersRef.current.length;
        return {
          loadedCount: curLoaded,
          hasMore: hasMoreRef.current,
          effectiveTotal: Math.max(totalDirectoryCountRef.current, curLoaded),
        };
      } finally {
        loadingMoreRef.current = false;
        setLoadingMore(false);
        setLoadingPageTarget(null);
      }
    },
    [sortBy]
  );

  const [searchFailed, setSearchFailed] = useState(false);
  const searchVersion = useRef(0);
  useEffect(() => {
    setSearchingServer(false);
    setSearchFailed(false);
    return () => { searchVersion.current++; };
  }, [search, sortBy, user?.uid]);

  const handleServerSearch = async () => {
    const q = search.trim();
    if (q.length < 2 || searchingServer) return;
    const version = ++searchVersion.current;
    setSearchingServer(true);
    setSearchFailed(false);
    try {
      const res = await fetchUsersPaginated({
        limitCount: PAGE_SIZE,
        sortBy,
        searchQuery: q,
      });
      if (version !== searchVersion.current || !isMountedRef.current) return;
      setAllUsers((prev) => {
        const byUid = new Map<string, UserProfile>();
        for (const u of prev) byUid.set(u.uid, u);
        for (const u of res.users) {
          byUid.set(u.uid, { ...(byUid.get(u.uid) || {}), ...u } as UserProfile);
        }
        return sortAdminUsers(Array.from(byUid.values()), sortBy);
      });
      setUser2faMap((prev) => ({ ...prev, ...res.user2faMap }));
      setDebouncedSearch(q);
      setCurrentPage(1);
    } catch (err: unknown) {
      if (version !== searchVersion.current || !isMountedRef.current) return;
      setSearchFailed(true);
      console.error('[AdminUsersPage] Directory search failed:', err);
    } finally {
      if (version === searchVersion.current && isMountedRef.current) setSearchingServer(false);
    }
  };

  const resolveUser2faBadge = useCallback(
    (u: UserProfile): UserTwoFactorBadgeLabel => {
      const entry = user2faMap[u.uid] || u.twoFactorStatus;
      if (!entry) return 'Off';
      return normalizeTwoFactorSummary(entry).badgeLabel;
    },
    [user2faMap]
  );

  const handleUpdateUser2faInState = useCallback((uid: string, status: UserTwoFactorSummary) => {
    updateCachedAdminUser2fa(uid, status);
    setUser2faMap((prev) => ({ ...prev, [uid]: status }));
    setAllUsers((prev) =>
      prev.map((u) => (u.uid === uid ? { ...u, twoFactorStatus: status } : u))
    );
    setSelectedUser((prev) =>
      prev && prev.uid === uid ? { ...prev, twoFactorStatus: status } : prev
    );
  }, []);

  // Orphan profile cleanup state
  const [cleaningOrphans, setCleaningOrphans] = useState(false);

  const handleCleanupOrphans = async () => {
    if (!user?.email) return;
    setCleaningOrphans(true);
    setBackfillMessage(null);
    try {
      const res = await cleanupOrphanUserProfiles(user.email);
      setBackfillMessage(
        res.removed > 0
          ? `Cleaned up ${res.removed} orphan profile(s) across ${res.scanned} user records.`
          : `All clean! 0 orphan profiles found across ${res.scanned} user records.`
      );
      if (res.removed > 0) {
        await loadUsers({ force: true });
      }
    } catch (err: unknown) {
      console.error('Orphan cleanup error:', err);
      setBackfillMessage(
        'Could not complete orphan profile cleanup: ' +
          (err instanceof Error ? err.message : String(err))
      );
    } finally {
      setCleaningOrphans(false);
    }
  };

  const handleBackfillNames = async () => {
    if (!user?.email) return;
    setBackfilling(true);
    setBackfillMessage(null);
    try {
      const res = await backfillMissingDisplayNames(user.email);
      setBackfillMessage(
        res.updated > 0
          ? `Updated ${res.updated} user display names.`
          : 'All users already have valid display names.'
      );
      await loadUsers({ force: true });
    } catch (err: unknown) {
      console.error('Backfill error:', err);
      setBackfillMessage('Could not complete backfill operation.');
    } finally {
      setBackfilling(false);
    }
  };

  const hasActiveFilters = Boolean(
    search.trim() ||
      roleFilter !== 'all' ||
      planFilter !== 'all' ||
      statusFilter !== 'all' ||
      accountTypeFilter !== 'all' ||
      twoFactorFilter !== 'all'
  );

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; value: string; onClear: () => void }> = [];
    if (roleFilter !== 'all') {
      const map: Record<string, string> = {
        student: 'Students',
        examiner: 'Examiners',
        admin: 'Admins',
      };
      chips.push({
        key: 'role',
        label: 'Role',
        value: map[roleFilter] || roleFilter,
        onClear: () => setRoleFilter('all'),
      });
    }
    if (accountTypeFilter !== 'all') {
      const map: Record<string, string> = {
        registered: 'Registered',
        guest: 'Guest',
        pro: 'Plus',
        plus: 'Pro',
        max: 'Max',
      };
      chips.push({
        key: 'account',
        label: 'Account',
        value: map[accountTypeFilter] || accountTypeFilter,
        onClear: () => setAccountTypeFilter('all'),
      });
    }
    if (planFilter !== 'all') {
      const map: Record<string, string> = {
        free: 'Free',
        pro: 'Plus',
        plus: 'Pro',
        max: 'Max',
        guest: 'Guest',
        registered: 'Registered',
      };
      chips.push({
        key: 'plan',
        label: 'Plan',
        value: map[planFilter] || planFilter,
        onClear: () => setPlanFilter('all'),
      });
    }
    if (statusFilter !== 'all') {
      chips.push({
        key: 'status',
        label: 'Status',
        value: statusFilter === 'active' ? 'Active' : 'Suspended',
        onClear: () => setStatusFilter('all'),
      });
    }
    if (twoFactorFilter !== 'all') {
      chips.push({
        key: '2fa',
        label: '2FA',
        value: twoFactorFilter,
        onClear: () => setTwoFactorFilter('all'),
      });
    }
    return chips;
  }, [roleFilter, accountTypeFilter, planFilter, statusFilter, twoFactorFilter]);

  const activeFilterCount = activeFilterChips.length;
  const hasAnyModifier = hasActiveFilters || sortBy !== 'newest';

  const handleResetFilters = () => {
    const needSortReload = sortBy !== 'newest';
    setSearch('');
    setDebouncedSearch('');
    setRoleFilter('all');
    setPlanFilter('all');
    setStatusFilter('all');
    setAccountTypeFilter('all');
    setTwoFactorFilter('all');
    setCurrentPage(1);
    if (needSortReload) {
      setSortBy('newest');
      void loadUsers({ sortOverride: 'newest', force: true });
    }
  };

  // ── Filter + preserve deterministic active sort order (unknown join dates at bottom) ──
  const filteredUsers = useMemo(() => {
    const matched = allUsers.filter((u) => {
      // 1. Role Filter
      if (roleFilter !== 'all') {
        const isSuper = u.email?.toLowerCase() === 'shsvirtualadmin@gmail.com';
        const isUserAdmin = isSuper || u.role === 'admin' || u.role === 'superadmin';
        const isUserExaminer =
          u.role === 'examiner' || u.role === 'captain' || Boolean(u.isExaminer || u.isCaptain);
        if (roleFilter === 'admin' && !isUserAdmin) return false;
        if (roleFilter === 'examiner' && !isUserExaminer) return false;
        if (roleFilter === 'student' && (isUserAdmin || isUserExaminer)) return false;
      }

      // 2. Plan & Account Type Filter
      const isGuestUser = Boolean(
        u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
      );
      const resolvedTier = isGuestUser ? 'free' : getSubscriptionPlan(u);
      if (accountTypeFilter === 'guest' && !isGuestUser) return false;
      if (accountTypeFilter === 'registered' && isGuestUser) return false;
      if (accountTypeFilter === 'pro' && resolvedTier !== 'pro') return false;
      if (accountTypeFilter === 'plus' && resolvedTier !== 'plus') return false;
      if (accountTypeFilter === 'max' && resolvedTier !== 'max') return false;

      if (planFilter !== 'all') {
        if (planFilter === 'max' && resolvedTier !== 'max') return false;
        if (planFilter === 'plus' && resolvedTier !== 'plus') return false;
        if (planFilter === 'pro' && resolvedTier !== 'pro') return false;
        if (planFilter === 'free' && (resolvedTier !== 'free' || isGuestUser)) return false;
        if (planFilter === 'guest' && !isGuestUser) return false;
        if (planFilter === 'registered' && isGuestUser) return false;
      }

      // 3. Status Filter
      if (statusFilter === 'active') {
        if (u.suspended || u.isSuspended) return false;
      }
      if (statusFilter === 'suspended') {
        if (!u.suspended && !u.isSuspended) return false;
      }

      // 4. Two-Step Verification (2FA) Filter
      if (twoFactorFilter !== 'all') {
        if (isGuestUser) {
          if (twoFactorFilter !== 'Off') return false;
        } else {
          const badge = resolveUser2faBadge(u);
          if (badge !== twoFactorFilter) return false;
        }
      }

      // 5. Search Filter
      if (debouncedSearch.trim()) {
        const st = debouncedSearch.toLowerCase().trim();
        if (st === '#' || st === '@') return false;
        const stNoHash = st.replace(/^#/, '');
        const name = getUserDisplayName(u).toLowerCase();
        const username = String(u.username || '').toLowerCase();
        const email = (u.email || '').toLowerCase();
        const uid = (u.uid || '').toLowerCase();
        const shortId = formatStudentId(u).toLowerCase();
        const uni = String(u.targetUniversity || '').toLowerCase();
        if (st.startsWith('#')) return shortId.replace(/^#/, '').startsWith(stNoHash);
        if (st.startsWith('@')) return username.replace(/^@/, '').startsWith(st.slice(1));
        if (
          !name.includes(st) &&
          !username.includes(st.replace(/^@/, '')) &&
          !email.includes(st) &&
          !uid.includes(st) &&
          !shortId.includes(stNoHash) &&
          !uni.includes(st)
        ) {
          return false;
        }
      }

      return true;
    });

    return sortAdminUsers(matched, sortBy);
  }, [
    allUsers,
    roleFilter,
    planFilter,
    statusFilter,
    accountTypeFilter,
    twoFactorFilter,
    resolveUser2faBadge,
    debouncedSearch,
    sortBy,
  ]);

  // Automatically hydrate remaining directory pages when filtering or sorting by activity
  // so filters and solved/streak leaderboards stay accurate across the full user directory.
  useEffect(() => {
    if (loading || loadState !== 'loaded' || !hasMore || loadingMoreRef.current) return;
    if (hasActiveFilters || sortBy === 'questions' || sortBy === 'streak') {
      void ensureUsersLoadedUpTo(Number.MAX_SAFE_INTEGER, { loadAll: true });
    }
  }, [loading, loadState, hasMore, hasActiveFilters, sortBy, ensureUsersLoadedUpTo]);

  const pagination = useMemo(
    () =>
      computeUsersPagination({
        loadedFilteredCount: filteredUsers.length,
        totalDirectoryCount: totalDirectoryCount ?? 0,
        hasMore,
        hasActiveFilters,
        currentPage,
        pageSize: PAGE_SIZE,
      }),
    [filteredUsers.length, totalDirectoryCount, hasMore, hasActiveFilters, currentPage]
  );

  const {
    effectiveTotal: paginationTotal,
    totalPages,
    safePage,
    startIndex: pageStartIndex,
    endIndex: pageEndIndex,
    visiblePages,
  } = pagination;

  const paginatedUsers = useMemo(() => {
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return filteredUsers.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredUsers, safePage]);

  const handleGoToPage = useCallback(
    async (targetPage: number) => {
      const clampedTarget = Math.max(1, Math.min(targetPage, totalPages));
      if (clampedTarget === safePage && paginatedUsers.length > 0) return;

      const neededCount = clampedTarget * PAGE_SIZE;
      if (!hasActiveFilters && filteredUsers.length < neededCount && hasMore) {
        const result = await ensureUsersLoadedUpTo(neededCount, {
          targetPage: clampedTarget,
        });
        const nextTotalPages = Math.max(1, Math.ceil(result.effectiveTotal / PAGE_SIZE));
        setCurrentPage(Math.min(clampedTarget, nextTotalPages));
        return;
      }

      setCurrentPage(clampedTarget);
    },
    [
      totalPages,
      safePage,
      paginatedUsers.length,
      hasActiveFilters,
      filteredUsers.length,
      hasMore,
      ensureUsersLoadedUpTo,
    ]
  );

  // Page changes preserve selection. Changing the result set starts a new selection.
  useEffect(() => {
    setSelectedUids(previous => previous.size ? new Set<string>() : previous);
  }, [user?.uid, search, debouncedSearch, roleFilter, planFilter, statusFilter, accountTypeFilter, twoFactorFilter, sortBy]);

  const searchPending = search.trim() !== debouncedSearch.trim();
  const selectablePageUids = useMemo(
    () =>
      paginatedUsers
        .filter((u) => !(u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')))
        .map((u) => u.uid),
    [paginatedUsers]
  );

  const allPageSelected =
    selectablePageUids.length > 0 && selectablePageUids.every((uid) => selectedUids.has(uid));

  const somePageSelected =
    selectablePageUids.some((uid) => selectedUids.has(uid)) && !allPageSelected;

  const handleToggleSelectAllPage = () => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (allPageSelected) {
        for (const uid of selectablePageUids) next.delete(uid);
      } else {
        for (const uid of selectablePageUids) next.add(uid);
      }
      return next;
    });
  };

  const handleToggleSelectUid = useCallback((uid: string) => {
    setSelectedUids((prev) => {
      const next = new Set(prev);
      if (next.has(uid)) next.delete(uid);
      else next.add(uid);
      return next;
    });
  }, []);

  const handleBulkPlanAction = async (targetPlan: 'free' | 'pro' | 'plus' | 'max') => {
    if (!user?.email || !isSuperAdmin || bulkInFlight.current || searchPending || loading || !selectedUids.size) return;
    const targets = filteredUsers
      .filter(u => selectedUids.has(u.uid) && !u.isGuest && u.accountType !== 'guest' && !u.uid.startsWith('guest_'))
      .map(u => ({ uid: u.uid, email: u.email, profile: u }));
    if (targets.length !== selectedUids.size || new Set(targets.map(t => t.uid)).size !== targets.length) {
      setSelectedUids(new Set());
      setBackfillMessage('The user list changed. Select the accounts again.');
      return;
    }
    const change = targetPlan === 'free' ? 'Switch to Free' : 'Grant ' + getPlanDisplayName(targetPlan) + ' for 30 days';
    if (!window.confirm(change + ' for ' + targets.length + ' selected account(s) across all pages?')) return;
    bulkInFlight.current = true;
    setBulkApplying(true);
    setBackfillMessage(null);
    try {
      const res = await bulkUpdateUsersPlan(user.email, targets, targetPlan, 30, openVerification);
      if (res.cancelled) {
        if (res.updated) {
          setBackfillMessage(`Bulk update stopped. ${res.updated} plan changes had already been saved.`);
          await loadUsers({ force: true });
        }
        return;
      }
      setBackfillMessage(
        `Bulk plan update complete: ${res.updated} user(s) set to ${getPlanDisplayName(targetPlan)}${
          res.failed > 0 ? ` (${res.failed} failed)` : ''
        }. Emails queued ${res.emailCounts.queued}, failed ${res.emailCounts.failed}, skipped ${res.emailCounts.skipped}.`
      );
      setSelectedUids(new Set());
      await loadUsers({ force: true });
    } catch (err: unknown) {
      setBackfillMessage(
        'Bulk plan update failed: ' + (err instanceof Error ? err.message : String(err))
      );
    } finally {
      bulkInFlight.current = false;
      setBulkApplying(false);
    }
  };

  const handleExportCsv = () => {
    const headers = [
      'UID',
      'Short ID',
      'Name',
      'Email',
      'Joined (PKT)',
      'Role',
      'Plan',
      'Plan Expiry (PKT)',
      'Status',
    ];
    const escapeCell = (val: unknown) => {
      const raw = String(val ?? '');
      const safe = /^\s*[=+@-]/.test(raw) ? "'" + raw : raw;
      return '"' + safe.replace(/"/g, '""') + '"';
    };
    const rows = filteredUsers.map((u) => {
      const isGuestUser = Boolean(
        u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
      );
      const tier = isGuestUser ? 'guest' : getSubscriptionPlan(u);
      const expMs = tier === 'free' || tier === 'guest' ? null : parsePlanExpiryMs(
        tier === 'max'
          ? (u as any).maxUntil ?? u.planExpiresAt ?? u.premiumExpiresAt
          : tier === 'plus'
          ? (u as any).plusUntil ?? u.planExpiresAt ?? u.premiumExpiresAt
          : (u as any).proUntil ?? u.planExpiresAt ?? u.premiumExpiresAt
      );
      const joinedMs = resolveUserJoinedAtMs(u);
      return [
        u.uid,
        formatStudentId(u),
        getUserDisplayName(u),
        isSuperAdmin ? u.email || '' : maskEmail(u.email),
        formatPktJoinedDate(joinedMs) || 'Unknown',
        u.role || 'student',
        tier === 'guest' ? 'Guest' : getPlanDisplayName(tier),
        expMs && Number.isFinite(new Date(expMs).getTime())
          ? new Date(expMs + 5 * 3600000).toISOString().slice(0, 10) : '',
        u.suspended || u.isSuspended ? 'suspended' : 'active',
      ]
        .map(escapeCell)
        .join(',');
    });
    const csv = [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `boardly-users-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const isInitialLoading = (profileLoading || loadState === 'loading') && allUsers.length === 0;
  const isTableBusy = isInitialLoading || (loading && allUsers.length === 0);
  const effectiveTotalN = Math.max(totalDirectoryCount ?? 0, allUsers.length);

  const resultSummaryText = useMemo(() => {
    if (isInitialLoading) return 'Loading users...';
    if (loadState === 'error' && allUsers.length === 0) {
      return 'Unable to load users';
    }
    if (hasActiveFilters) {
      if (loadingMore && filteredUsers.length === 0) {
        return `Searching all ${effectiveTotalN.toLocaleString()} users...`;
      }
      if (filteredUsers.length === 0) {
        return `Showing 0 of ${effectiveTotalN.toLocaleString()} users`;
      }
      return `Showing ${pageStartIndex}–${pageEndIndex} of ${filteredUsers.length.toLocaleString()} matching (${effectiveTotalN.toLocaleString()} total)`;
    }
    if (paginationTotal === 0) {
      return 'Showing 0 users';
    }
    return `Showing ${pageStartIndex}–${pageEndIndex} of ${paginationTotal.toLocaleString()} users`;
  }, [
    isInitialLoading,
    loadState,
    allUsers.length,
    hasActiveFilters,
    loadingMore,
    filteredUsers.length,
    effectiveTotalN,
    pageStartIndex,
    pageEndIndex,
    paginationTotal,
  ]);

  if (!profileLoading && !canViewUsers) {
    return (
      <div
        data-testid="admin-users-locked-state"
        className="flex flex-col items-center justify-center py-16 px-4 text-center max-w-lg mx-auto space-y-5"
      >
        <div className="w-16 h-16 rounded-3xl bg-[var(--warning-bg)] border border-[var(--warning-border)] flex items-center justify-center text-[var(--warning)] shadow-lg">
          <Lock size={28} />
        </div>
        <div className="space-y-2">
          <div className="text-[11px] font-heading uppercase tracking-widest text-[var(--warning)] font-semibold">
            LOCKED SECTION &bull; users.view
          </div>
          <h1 className="font-heading text-2xl sm:text-3xl font-extrabold text-[var(--text)]">
            User Directory is Locked
          </h1>
          <p className="text-xs sm:text-sm text-[var(--muted)] leading-relaxed">
            As an <strong className="text-[var(--text)]">Admin</strong>, you can manage the MCQ
            question bank and moderate community content directly. Viewing the user directory,
            student emails, IDs, plans, or roles requires{' '}
            <strong className="text-[var(--text)]">Super Admin</strong> approval.
          </p>
        </div>

        <button
          type="button"
          data-testid="request-users-view-btn"
          onClick={() => setRequestUsersViewOpen(true)}
          className="press-scale min-h-[44px] px-6 py-2.5 rounded-xl bg-[var(--sa-pr1,#6c4dff)] hover:bg-[var(--accent-hover)] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-2 shadow-lg shadow-[var(--accent)]/25 transition-all cursor-pointer"
        >
          <Lock size={15} />
          <span>Request Access to Users</span>
        </button>

        <RequestAccessSheet
          open={requestUsersViewOpen}
          onClose={() => setRequestUsersViewOpen(false)}
          permission="users.view"
          actionLabel="View User Directory, Profiles, Emails & IDs"
        />
      </div>
    );
  }

  return (
    <div data-admin-page="users" className="flex flex-col gap-3.5 w-full max-w-full min-w-0 pb-24 md:pb-6">
      {verificationClient && <AdminVerificationDialog client={verificationClient} onFinish={finishVerification} />}
      {/* ─── PAGE HEADER ────────────────────────────────────────────────────── */}
      <AdminPageHeader
        title="Users"
        subtitle="Manage registrations, roles, plans, and status."
        actions={
          <>
            {/* Maintenance Tools Dropdown */}
            <div className="relative" ref={toolsMenuRef}>
              <button
                type="button"
                data-pressable
                data-testid="admin-users-tools-btn"
                aria-haspopup="menu"
                aria-expanded={toolsMenuOpen}
                onClick={() => setToolsMenuOpen((v) => !v)}
                className="sa-bt sa-bg"
                title="Directory maintenance tools"
              >
                <Wrench size={14} />
                <span>Tools</span>
                {(cleaningOrphans || backfillingProfiles || backfilling) && (
                  <span
                    aria-label="Task running"
                    className="w-1.5 h-1.5 rounded-full bg-[var(--sa-a1)] animate-pulse"
                  />
                )}
                <ChevronDown
                  size={13}
                  className={`transition-transform duration-150 ${
                    toolsMenuOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {toolsMenuOpen && (
                <div
                  role="menu"
                  className="absolute right-0 mt-1.5 w-64 rounded-2xl bg-[var(--sa-card)] border border-[var(--sa-bd)] shadow-2xl p-1.5 z-50"
                >
                  <div className="px-2.5 py-1.5 text-[10px] font-heading uppercase tracking-[0.1em] text-[var(--sa-mu)]">
                    Directory Maintenance
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={backfilling}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      void handleBackfillNames();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[12px] font-heading text-[var(--sa-t)] hover:bg-[var(--sa-sf)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <UserCheck size={14} className="text-[var(--sa-mu)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium leading-tight">
                        {backfilling ? 'Filling names…' : 'Fill missing names'}
                      </div>
                      <div className="text-[11px] text-[var(--sa-mu)] truncate">
                        Sync blank display names
                      </div>
                    </div>
                  </button>

                  <button
                    type="button"
                    role="menuitem"
                    disabled={backfillingProfiles}
                    onClick={() => {
                      setToolsMenuOpen(false);
                      void handleBackfillPublicProfiles();
                    }}
                    className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[12px] font-heading text-[var(--sa-t)] hover:bg-[var(--sa-sf)] disabled:opacity-50 transition-colors cursor-pointer"
                  >
                    <Shield size={14} className="text-[var(--sa-mu)] shrink-0" />
                    <div className="min-w-0 flex-1">
                      <div className="font-medium leading-tight">
                        {backfillingProfiles ? 'Syncing profiles…' : 'Backfill public profiles'}
                      </div>
                      <div className="text-[11px] text-[var(--sa-mu)] truncate">
                        Refresh privacy-safe cards
                      </div>
                    </div>
                  </button>

                  {isSuperAdmin && (
                    <>
                      <div className="my-1 border-t border-[var(--sa-bd)]" />
                      <button
                        type="button"
                        role="menuitem"
                        data-testid="admin-users-cleanup-orphans-item"
                        disabled={cleaningOrphans}
                        onClick={() => {
                          setToolsMenuOpen(false);
                          setCleanupConfirmOpen(true);
                        }}
                        className="w-full min-h-[44px] flex items-center gap-2.5 px-2.5 py-2 rounded-xl text-left text-[12px] font-heading text-[var(--sa-bd-fg)] hover:bg-[var(--sa-bd-bg)] disabled:opacity-50 transition-colors cursor-pointer"
                      >
                        <Trash2 size={14} className="shrink-0" />
                        <div className="min-w-0 flex-1">
                          <div className="font-semibold leading-tight">
                            {cleaningOrphans ? 'Cleaning orphans…' : 'Clean Up Orphans'}
                          </div>
                          <div className="text-[11px] opacity-80 truncate">
                            Remove profiles without auth
                          </div>
                        </div>
                      </button>
                    </>
                  )}
                </div>
              )}
            </div>

            <button
              type="button"
              data-pressable
              onClick={handleExportCsv}
              disabled={searchPending || loading || filteredUsers.length === 0}
              className="sa-bt sa-bg"
              title={hasMore ? 'Only loaded matches will be exported.' : 'Export matching users'}
            >
              <Download size={14} />
              <span>Export {filteredUsers.length.toLocaleString()} {hasMore ? 'loaded ' : ''}rows (CSV)</span>
            </button>

            <button
              type="button"
              data-pressable
              onClick={() => loadUsers({ force: true })}
              disabled={loading}
              className="sa-bt sa-bs relative overflow-hidden"
            >
              <RefreshCw size={14} className={loading ? 'animate-spin text-[var(--sa-a1)]' : ''} />
              <span>{loading ? 'Refreshing…' : 'Refresh'}</span>
              {loading && <ButtonLineLoader />}
            </button>
          </>
        }
      />

      {searchFailed && <p role="alert">Directory search failed. Showing loaded accounts only. Retry Search all.</p>}
      <AdminDiagnosticBanner
        error={error}
        collectionName="users"
        onRetry={() => loadUsers({ force: true })}
        retrying={loading}
      />

      {backfillProfilesMessage && (
        <div className="p-3 rounded-[16px] bg-[rgba(215,25,33,0.08)] border border-[var(--red)]/40 text-[13px] font-heading text-[var(--text)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Shield size={15} className="text-[var(--accent-text)] shrink-0" />
            <span>{backfillProfilesMessage}</span>
          </div>
          <button
            type="button"
            onClick={() => setBackfillProfilesMessage(null)}
            className="text-[var(--muted)] hover:text-[var(--text)] text-[12px] cursor-pointer shrink-0 min-h-[36px] px-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {backfillMessage && (
        <div className="p-3 rounded-[16px] bg-[var(--card-2)] border border-[var(--border)] text-[13px] font-heading text-[var(--text)] flex items-center justify-between gap-3">
          <span>{backfillMessage}</span>
          <button
            type="button"
            onClick={() => setBackfillMessage(null)}
            className="text-[var(--muted)] hover:text-[var(--text)] text-[12px] cursor-pointer shrink-0 min-h-[36px] px-2"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* ─── TAB NAVIGATION (All Users vs Name Requests) ────────────────────── */}
      <div className="flex items-center gap-2 border-b border-[var(--border)] pb-2.5 overflow-x-auto no-scrollbar">
        <button
          type="button"
          data-pressable
          onClick={() => setAdminTab('users')}
          className={`press-scale flex items-center gap-2 min-h-[44px] sm:min-h-[38px] px-4 rounded-full text-xs font-heading font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
            adminTab === 'users'
              ? 'bg-[var(--sa-pr1,#6c4dff)] text-white shadow-[var(--sa-accent-shadow)]'
              : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
          }`}
        >
          <UsersIcon size={14} />
          <span data-testid="admin-users-tab-count" className="inline-flex items-center gap-1">
            <span>All Users</span>
            {isInitialLoading || (totalDirectoryCount === null && loadState !== 'error') ? (
              <Skeleton className="inline-block h-3.5 w-8 rounded" />
            ) : loadState === 'error' && allUsers.length === 0 ? (
              <span>(Error)</span>
            ) : (
              <span className="tabular-nums">({effectiveTotalN.toLocaleString()})</span>
            )}
          </span>
        </button>

        <button
          type="button"
          data-pressable
          onClick={() => setAdminTab('nameRequests')}
          className={`press-scale flex items-center gap-2 min-h-[44px] sm:min-h-[38px] px-4 rounded-full text-xs font-heading font-semibold transition-all cursor-pointer whitespace-nowrap shrink-0 ${
            adminTab === 'nameRequests'
              ? 'bg-[var(--sa-pr1,#6c4dff)] text-white shadow-[var(--sa-accent-shadow)]'
              : 'text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)]'
          }`}
        >
          <Tag size={14} className={adminTab === 'nameRequests' ? 'text-white' : 'text-[var(--warning)]'} />
          <span>Name Requests</span>
          {pendingNameRequestsCount > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-black text-[10px] font-mono font-bold">
              {pendingNameRequestsCount}
            </span>
          )}
        </button>
        {(authIsSuperAdmin || tokenClaims?.superAdmin === true) && (
          <button type="button" aria-pressed={adminTab === 'trialReview'} onClick={() => setAdminTab('trialReview')}
            className={`press-scale flex items-center gap-2 min-h-[44px] px-4 rounded-full text-xs font-semibold whitespace-nowrap shrink-0 ${adminTab === 'trialReview' ? 'bg-[var(--sa-pr1,#6c4dff)] text-white' : 'text-[var(--muted)] hover:bg-[var(--surface-hover)]'}`}>
            <Shield size={14} aria-hidden="true" /> Trial review
          </button>
        )}
      </div>

      {adminTab === 'trialReview' && (authIsSuperAdmin || tokenClaims?.superAdmin === true) ? (
        <AdminTrialContactReview key={user?.uid} onAccount={(uid) => { handleResetFilters(); setSearch(uid); setDebouncedSearch(uid); setAdminTab('users'); }} />
      ) : adminTab === 'nameRequests' ? (
        <AdminNameRequestsSection
          adminEmail={user?.email || ''}
          onRequestCountChange={setPendingNameRequestsCount}
        />
      ) : (
        <>
          {/* ─── PINNED SEARCH & COMPACT FILTER REGION (UNBOXED, MOBILE-FIRST) ─── */}
          <div
            data-users-sticky-search-bar
            className="sticky top-0 z-20 -mx-1 px-1 py-2 bg-[var(--bg)]/95 backdrop-blur-md space-y-2"
          >
            {/* Primary row: Full-width Search + Filters trigger button with active count badge */}
            <div className="flex items-center gap-2">
              <div
                data-users-search-wrap
                className="flex-1 flex items-center gap-2 px-3.5 min-h-[44px] rounded-xl bg-[var(--card)] border border-[var(--border)] focus-within:border-[var(--accent)]/70 transition-colors min-w-0"
              >
                <Search size={15} className="text-[var(--muted)] shrink-0" />
                <input
                  type="text"
                  aria-label="Search users"
                  placeholder="Search name, email, @handle, #ID..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && search.trim().length >= 2) {
                      void handleServerSearch();
                    }
                  }}
                  className="w-full bg-transparent border-none text-[13px] font-heading text-[var(--text)] placeholder-[var(--muted)] focus:outline-none min-w-0"
                />
                {search && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={() => setSearch('')}
                    className="inline-flex items-center justify-center w-8 h-8 -mr-1 rounded-lg text-[var(--muted)] hover:text-[var(--text)] hover:bg-black/5 dark:hover:bg-white/10 cursor-pointer shrink-0"
                  >
                    <X size={14} />
                  </button>
                )}
                {search.trim().length >= 2 && (
                  <button
                    type="button"
                    onClick={() => void handleServerSearch()}
                    disabled={searchingServer}
                    className="press-scale text-[11px] font-mono font-semibold px-2.5 py-1.5 rounded-lg bg-[var(--accent)]/15 text-[var(--accent-text)] border border-[var(--accent)]/35 hover:bg-[var(--accent)]/25 whitespace-nowrap cursor-pointer disabled:opacity-50 shrink-0"
                  >
                    {searchingServer ? 'Searching…' : 'Search all'}
                  </button>
                )}
              </div>

              <button
                type="button"
                data-pressable
                data-testid="users-mobile-filters-toggle"
                aria-expanded={mobileFiltersOpen}
                aria-haspopup="dialog"
                onClick={() => setMobileFiltersOpen(true)}
                className={`press-scale inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3.5 rounded-xl border text-[12px] font-heading font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeFilterCount > 0 || sortBy !== 'newest'
                    ? 'border-[var(--accent)]/65 bg-[var(--accent)]/10 text-[var(--text)]'
                    : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:bg-[var(--surface-hover)]'
                }`}
              >
                <SlidersHorizontal
                  size={14}
                  className={
                    activeFilterCount > 0 || sortBy !== 'newest'
                      ? 'text-[var(--accent-text)]'
                      : 'text-[var(--muted)]'
                  }
                />
                <span>Filters</span>
                {activeFilterCount > 0 && (
                  <span
                    data-testid="users-active-filter-count"
                    className="inline-flex items-center justify-center min-w-[20px] h-[20px] px-1.5 rounded-full bg-[var(--sa-pr1,#6c4dff)] text-white font-mono text-[10px] font-bold tabular-nums"
                  >
                    {activeFilterCount}
                  </span>
                )}
              </button>
            </div>

            {/* Desktop inline compact filters (visible on md+, hidden on mobile so mobile stays ultra-clean) */}
            <div
              data-users-filter-panel
              className="hidden md:flex items-center flex-wrap gap-2"
            >
              {/* Role */}
              <div className="relative inline-flex items-center h-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors">
                <select
                  id="admin-users-filter-role"
                  aria-label="Filter by role"
                  data-testid="admin-users-filter-role"
                  value={roleFilter}
                  onChange={(e) => setRoleFilter(e.target.value)}
                  className="appearance-none h-full pl-3 pr-7 bg-transparent text-[12px] font-heading font-medium text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[var(--card)] text-[var(--text)]">Role: All</option>
                  <option value="student" className="bg-[var(--card)] text-[var(--text)]">Role: Students</option>
                  <option value="examiner" className="bg-[var(--card)] text-[var(--text)]">Role: Examiners</option>
                  <option value="admin" className="bg-[var(--card)] text-[var(--text)]">Role: Admins</option>
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>

              {/* Account */}
              <div className="relative inline-flex items-center h-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors">
                <select
                  id="admin-users-filter-account"
                  aria-label="Filter by account type"
                  data-testid="admin-users-filter-account"
                  value={accountTypeFilter}
                  onChange={(e) =>
                    setAccountTypeFilter(
                      e.target.value as 'all' | 'guest' | 'registered' | 'pro' | 'plus' | 'max'
                    )
                  }
                  className="appearance-none h-full pl-3 pr-7 bg-transparent text-[12px] font-heading font-medium text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[var(--card)] text-[var(--text)]">Account: All</option>
                  <option value="registered" className="bg-[var(--card)] text-[var(--text)]">Account: Registered</option>
                  <option value="guest" className="bg-[var(--card)] text-[var(--text)]">Account: Guest</option>
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>

              {/* Plan */}
              <div className="relative inline-flex items-center h-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors">
                <select
                  id="admin-users-filter-plan"
                  aria-label="Filter by plan"
                  data-testid="admin-users-filter-plan"
                  value={planFilter}
                  onChange={(e) => setPlanFilter(e.target.value)}
                  className="appearance-none h-full pl-3 pr-7 bg-transparent text-[12px] font-heading font-medium text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[var(--card)] text-[var(--text)]">Plan: All</option>
                  <option value="free" className="bg-[var(--card)] text-[var(--text)]">Plan: Free</option>
                  <option value="pro" className="bg-[var(--card)] text-[var(--text)]">Plan: Plus</option>
                  <option value="plus" className="bg-[var(--card)] text-[var(--text)]">Plan: Pro</option>
                  <option value="max" className="bg-[var(--card)] text-[var(--text)]">Plan: Max</option>
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>

              {/* Status */}
              <div className="relative inline-flex items-center h-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors">
                <select
                  id="admin-users-filter-status"
                  aria-label="Filter by status"
                  data-testid="admin-users-filter-status"
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="appearance-none h-full pl-3 pr-7 bg-transparent text-[12px] font-heading font-medium text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[var(--card)] text-[var(--text)]">Status: All</option>
                  <option value="active" className="bg-[var(--card)] text-[var(--text)]">Status: Active</option>
                  <option value="suspended" className="bg-[var(--card)] text-[var(--text)]">Status: Suspended</option>
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>

              {/* 2FA */}
              <div className="relative inline-flex items-center h-9 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors">
                <select
                  id="admin-users-filter-2fa"
                  aria-label="Filter by 2FA"
                  data-testid="admin-users-filter-2fa"
                  value={twoFactorFilter}
                  onChange={(e) => setTwoFactorFilter(e.target.value as TwoFactorFilterValue)}
                  className="appearance-none h-full pl-3 pr-7 bg-transparent text-[12px] font-heading font-medium text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  <option value="all" className="bg-[var(--card)] text-[var(--text)]">2FA: All</option>
                  <option value="Off" className="bg-[var(--card)] text-[var(--text)]">2FA: Off</option>
                  <option value="Authenticator" className="bg-[var(--card)] text-[var(--text)]">2FA: Authenticator</option>
                  <option value="Email code" className="bg-[var(--card)] text-[var(--text)]">2FA: Email code</option>
                  <option value="Both" className="bg-[var(--card)] text-[var(--text)]">2FA: Both</option>
                  <option value="Recovery pending" className="bg-[var(--card)] text-[var(--text)]">2FA: Recovery pending</option>
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>

              {/* Sort */}
              <div
                data-users-sort-wrap
                className="relative inline-flex items-center gap-1.5 h-9 pl-2.5 pr-7 rounded-xl border border-[var(--border)] bg-[var(--card)] hover:border-[var(--text)]/25 transition-colors"
              >
                <ArrowUpDown size={12} className="text-[var(--accent-text)] shrink-0" />
                <select
                  id="admin-users-sort"
                  aria-label="Sort users"
                  data-testid="admin-users-sort-select"
                  value={sortBy}
                  onChange={(e) => handleSortChange(e.target.value as AdminUserSortKey)}
                  className="appearance-none h-full bg-transparent text-[12px] font-heading font-semibold text-[var(--text)] focus:outline-none cursor-pointer"
                >
                  {SORT_OPTIONS.map((opt) => (
                    <option
                      key={opt.value}
                      value={opt.value}
                      className="bg-[var(--card)] text-[var(--text)]"
                    >
                      {opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown size={13} aria-hidden="true" className="pointer-events-none absolute right-2 text-[var(--muted)]" />
              </div>
            </div>

            {/* Active Filter Chips Row: single horizontally scrollable row, hidden when no filters active */}
            {(activeFilterChips.length > 0 || sortBy !== 'newest') && (
              <div
                data-testid="users-active-filter-chips"
                className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5"
              >
                {activeFilterChips.map((chip) => (
                  <button
                    key={chip.key}
                    type="button"
                    onClick={chip.onClear}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-[var(--accent)]/12 border border-[var(--accent)]/35 text-[12px] font-heading font-semibold text-[var(--text)] hover:bg-[var(--accent)]/20 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title={`Remove ${chip.value} filter`}
                  >
                    <span>{chip.key === '2fa' ? `2FA: ${chip.value}` : chip.value}</span>
                    <X size={12} className="text-[var(--accent-text)] shrink-0" />
                  </button>
                ))}
                {sortBy !== 'newest' && (
                  <button
                    type="button"
                    onClick={() => handleSortChange('newest')}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3 rounded-full bg-[var(--card)] border border-[var(--border)] text-[12px] font-heading font-medium text-[var(--text)] hover:bg-[var(--surface-hover)] transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    title="Reset sort order"
                  >
                    <span>
                      {SORT_OPTIONS.find((o) => o.value === sortBy)?.label || sortBy}
                    </span>
                    <X size={12} className="text-[var(--muted)] shrink-0" />
                  </button>
                )}
                <button
                  type="button"
                  data-testid="users-reset-filters-btn"
                  onClick={handleResetFilters}
                  className="inline-flex items-center min-h-[36px] px-2.5 text-[12px] font-heading font-semibold text-[var(--accent-text)] hover:underline cursor-pointer whitespace-nowrap shrink-0"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>

          {/* ─── SMALL UNBOXED RESULT-COUNT LINE ──────────────────────────────── */}
          <div className="flex items-center justify-between gap-2 px-0.5">
            <span
              data-testid="users-result-count"
              className="font-mono text-[12px] text-[var(--muted)] font-medium tabular-nums"
            >
              {resultSummaryText}
            </span>
            {loading && !isInitialLoading && (
              <span className="text-[11px] font-mono text-[var(--accent-text)] animate-pulse">
                Updating…
              </span>
            )}
          </div>

          {/* ─── BULK ACTIONS BAR (appears when checkboxes selected) ────────── */}
          {selectedUids.size > 0 && isSuperAdmin && (
            <GlassCard
              variant="glass"
              padding="sm"
              data-testid="users-bulk-actions-bar"
              className="border-[var(--sa-a1)]/40 flex items-center justify-between flex-wrap gap-3"
            >
              <div className="flex items-center gap-2">
                <span className="inline-flex items-center justify-center min-w-[24px] h-6 px-2 rounded-full bg-[var(--sa-pr1,#6c4dff)] text-white font-mono text-[11px] font-bold">
                  {selectedUids.size}
                </span>
                <span className="text-xs font-heading font-semibold text-[var(--text)]">
                  {pluralize(selectedUids.size, 'user')} selected
                </span>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  data-pressable
                  disabled={bulkApplying || searchPending || loading}
                  onClick={() => void handleBulkPlanAction('pro')}
                  className="ag-ios-btn ag-ios-btn--primary !min-h-[40px] !py-1.5 !px-3.5 !rounded-full !text-xs"
                >
                  Grant Plus (30d)
                </button>
                <button
                  type="button"
                  data-pressable
                  disabled={bulkApplying || searchPending || loading}
                  onClick={() => void handleBulkPlanAction('plus')}
                  className={
                    glassEnabled
                      ? 'ag-ios-btn ag-ios-btn--pill !min-h-[40px] !py-1.5 !px-3.5 !text-xs text-[var(--warning)]'
                      : 'press-scale min-h-[40px] px-3.5 rounded-full bg-amber-500 hover:bg-amber-400 text-black text-xs font-heading font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer transition-colors'
                  }
                >
                  <Sparkles size={12} />
                  <span>Grant Pro (30d)</span>
                </button>
                <button
                  type="button"
                  data-pressable
                  disabled={bulkApplying || searchPending || loading}
                  onClick={() => void handleBulkPlanAction('max')}
                  className={
                    glassEnabled
                      ? 'ag-ios-btn ag-ios-btn--pill !min-h-[40px] !py-1.5 !px-3.5 !text-xs text-emerald-500'
                      : 'press-scale min-h-[40px] px-3.5 rounded-full bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-heading font-semibold inline-flex items-center gap-1 disabled:opacity-50 cursor-pointer transition-colors'
                  }
                >
                  <Crown size={12} />
                  <span>Grant Max (30d)</span>
                </button>
                <button
                  type="button"
                  data-pressable
                  disabled={bulkApplying || searchPending || loading}
                  onClick={() => void handleBulkPlanAction('free')}
                  className={
                    glassEnabled
                      ? 'ag-ios-btn ag-ios-btn--pill !min-h-[40px] !py-1.5 !px-3.5 !text-xs'
                      : 'press-scale min-h-[40px] px-3.5 rounded-full border border-[var(--border)] bg-[var(--surface-raised)] text-xs font-heading font-semibold text-[var(--text)] hover:border-[var(--border-strong)] disabled:opacity-50 cursor-pointer transition-colors'
                  }
                >
                  Revoke to Free
                </button>
                <button
                  type="button"
                  data-pressable
                  disabled={bulkApplying}
                  onClick={() => setSelectedUids(new Set())}
                  className="ag-ios-btn ag-ios-btn--pill !min-h-[40px] !py-1.5 !px-3 !text-xs"
                >
                  Clear
                </button>
              </div>
            </GlassCard>
          )}

          {/* ─── MOBILE CARDS (< 768px) ─────────────────────────────────────── */}
          <div className="block md:hidden space-y-3" data-testid="admin-users-mobile-list">
            {isTableBusy ? (
              <SkeletonListRows rows={6} />
            ) : loadState === 'error' && allUsers.length === 0 ? (
              <div className="p-8 rounded-[24px] bg-[var(--card)] border border-[var(--border)] text-center space-y-3">
                <p className="font-heading text-[14px] text-[var(--muted)]">
                  Could not load users right now. Please use the Retry button above.
                </p>
              </div>
            ) : paginatedUsers.length === 0 ? (
              <div className="p-8 rounded-[24px] bg-[var(--card)] border border-[var(--border)] text-center flex flex-col items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-center text-[var(--muted)]">
                  <UsersIcon size={20} />
                </div>
                <div className="space-y-1">
                  <p className="font-heading font-semibold text-[14px] text-[var(--text)]">
                    {loadingMore
                      ? 'Searching full user directory...'
                      : 'No users match your current filters'}
                  </p>
                  <p className="font-heading text-[12px] text-[var(--muted)]">
                    {loadingMore
                      ? `Checking all ${effectiveTotalN.toLocaleString()} accounts...`
                      : 'Try adjusting or clearing your filters to view the directory.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap justify-center pt-1">
                  {hasAnyModifier && !loadingMore && (
                    <button
                      type="button"
                      onClick={handleResetFilters}
                      className="press-scale h-9 px-4 rounded-full bg-[var(--sa-pr1,#6c4dff)] text-white text-[12px] font-heading font-semibold cursor-pointer"
                    >
                      Reset filters
                    </button>
                  )}
                </div>
              </div>
            ) : (
              paginatedUsers.map((u) => {
                const isGuestUser = Boolean(
                  u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
                );
                const badge2fa = isGuestUser ? 'Off' : resolveUser2faBadge(u);
                return (
                  <AdminUserMobileCard
                    key={u.uid}
                    user={u}
                    badge2fa={badge2fa}
                    isSuperAdmin={isSuperAdmin}
                    isChecked={selectedUids.has(u.uid)}
                    nowMs={nowMs}
                    onToggleCheck={isSuperAdmin ? handleToggleSelectUid : undefined}
                    onSelect={handleSelectUser}
                    onOpenMenu={handleOpenMenu}
                  />
                );
              })
            )}
          </div>

          {/* ─── DESKTOP TABLE (>= 768px) — FLAT TRANSLUCENT SURFACE (NO ROW BLUR) ── */}
          <GlassCard
            variant="flat"
            padding="none"
            className={`hidden md:block overflow-hidden w-full min-w-0 ${glassEnabled ? 'rounded-[22px]' : 'rounded-[24px]'}`}
          >
            <div
              data-testid="admin-users-table-scroll"
              className="w-full overflow-x-auto max-h-[68vh] overflow-y-auto relative"
            >
              <table className="w-full min-w-[1000px] text-left border-collapse">
                <thead className="sticky top-0 z-10 bg-[var(--card-2)] border-b border-[var(--border)]">
                  <tr className="text-[10.5px] font-heading uppercase tracking-wider text-[var(--muted)]">
                    <th className="w-[40px] pl-3.5 pr-1.5 py-3 text-center font-medium">
                      {isSuperAdmin && selectablePageUids.length > 0 ? (
                        <AdminCheckbox
                          checked={allPageSelected}
                          indeterminate={somePageSelected}
                          ariaLabel="Select all users on this page"
                          onChange={handleToggleSelectAllPage}
                        />
                      ) : (
                        <span className="sr-only">Select</span>
                      )}
                    </th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Student</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Plan</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Short ID</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Email / Handle</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Joined</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">University Track</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Solved</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Streak</th>
                    <th className="py-3 px-2.5 font-medium whitespace-nowrap">Status</th>
                    <th className="w-[50px] py-3 pl-1 pr-3.5 text-right font-medium whitespace-nowrap">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--border)]/80 text-[13px] font-heading">
                  {isTableBusy ? (
                    <>
                      <tr>
                        <td colSpan={11} className="py-3 px-5">
                          <LineLoader context="admin" message="Loading registered users..." />
                        </td>
                      </tr>
                      {Array.from({ length: 8 }).map((_, idx) => (
                        <tr key={idx} className="h-[68px] animate-pulse">
                          <td className="pl-4 pr-2 py-3 align-middle text-center">
                            <div className="w-4 h-4 mx-auto rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="flex items-center gap-3">
                              <div className="w-9 h-9 rounded-full bg-[var(--surface-hover)] shrink-0" />
                              <div className="space-y-1.5">
                                <div className="h-3.5 w-28 rounded bg-[var(--surface-hover)]" />
                                <div className="h-2.5 w-16 rounded bg-[var(--surface-hover)]" />
                              </div>
                            </div>
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-5 w-14 rounded-full bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-3.5 w-16 rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-3.5 w-36 rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="space-y-1.5">
                              <div className="h-3.5 w-32 rounded bg-[var(--surface-hover)]" />
                              <div className="h-2.5 w-16 rounded bg-[var(--surface-hover)]" />
                            </div>
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-3.5 w-24 rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-3.5 w-16 rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-3.5 w-10 rounded bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 px-3.5 align-middle">
                            <div className="h-5 w-20 rounded-full bg-[var(--surface-hover)]" />
                          </td>
                          <td className="py-3 pl-2 pr-4 align-middle text-right">
                            <div className="w-7 h-7 ml-auto rounded-full bg-[var(--surface-hover)]" />
                          </td>
                        </tr>
                      ))}
                    </>
                  ) : loadState === 'error' && allUsers.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-14 px-5 text-center text-[var(--muted)]">
                        Could not load users right now. Please use the Retry button above.
                      </td>
                    </tr>
                  ) : paginatedUsers.length === 0 ? (
                    <tr>
                      <td colSpan={11} className="py-14 px-5 text-center">
                        <div className="flex flex-col items-center gap-3 max-w-sm mx-auto">
                          <div className="w-12 h-12 rounded-2xl bg-[var(--surface-raised)] border border-[var(--border)] flex items-center justify-center text-[var(--muted)]">
                            <UsersIcon size={20} />
                          </div>
                          <div className="space-y-1">
                            <p className="font-heading font-semibold text-[14px] text-[var(--text)]">
                              {loadingMore
                                ? 'Searching full user directory...'
                                : 'No users match your current filters'}
                            </p>
                            <p className="font-heading text-[12px] text-[var(--muted)]">
                              {loadingMore
                                ? `Checking all ${effectiveTotalN.toLocaleString()} accounts...`
                                : 'Adjust or reset your filters to view the directory.'}
                            </p>
                          </div>
                          <div className="flex items-center gap-2 pt-1">
                            {hasAnyModifier && !loadingMore && (
                              <button
                                type="button"
                                onClick={handleResetFilters}
                                className="press-scale h-9 px-4 rounded-full bg-[var(--sa-pr1,#6c4dff)] text-white text-[12px] font-heading font-semibold cursor-pointer"
                              >
                                Reset filters
                              </button>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    paginatedUsers.map((u) => {
                      const isGuestUser = Boolean(
                        u.isGuest || u.accountType === 'guest' || u.uid?.startsWith('guest_')
                      );
                      const badge2fa = isGuestUser ? 'Off' : resolveUser2faBadge(u);
                      return (
                        <AdminUserTableRow
                          key={u.uid}
                          user={u}
                          badge2fa={badge2fa}
                          isSuperAdmin={isSuperAdmin}
                          isChecked={selectedUids.has(u.uid)}
                          nowMs={nowMs}
                          onToggleCheck={isSuperAdmin ? handleToggleSelectUid : undefined}
                          onSelect={handleSelectUser}
                          onOpenMenu={handleOpenMenu}
                        />
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </GlassCard>

          {/* ─── UNIFIED PAGE-BASED PAGINATION FOOTER (20 PER PAGE) ─────────── */}
          {!isTableBusy && paginationTotal > 0 && (
            <div
              data-testid="users-pagination-footer"
              className="flex items-center justify-between flex-wrap gap-3 px-1 pt-1 pb-4 text-xs font-mono text-[var(--muted)]"
            >
              <span className="inline-flex items-center gap-2">
                <span>
                  {resultSummaryText} &middot; {PAGE_SIZE} per page
                </span>
                {loadingMore && (
                  <span className="text-[11px] text-[var(--accent-text)] font-semibold">
                    {loadingPageTarget ? `Loading page ${loadingPageTarget}...` : 'Loading...'}
                  </span>
                )}
              </span>

              {totalPages > 1 && (
                <div className="flex items-center gap-1.5 flex-wrap">
                  <button
                    type="button"
                    data-pressable
                    data-testid="users-prev-page-btn"
                    disabled={safePage <= 1 || loadingMore}
                    onClick={() => void handleGoToPage(safePage - 1)}
                    className={
                      glassEnabled
                        ? 'ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-1.5 !px-3.5 !text-xs'
                        : 'press-scale inline-flex items-center gap-1 min-h-[40px] px-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] text-[var(--text)] disabled:opacity-40 cursor-pointer'
                    }
                  >
                    <ChevronLeft size={14} />
                    <span>Prev</span>
                  </button>

                  <div className="hidden sm:flex items-center gap-1">
                    {visiblePages.map((entry, idx) =>
                      entry === 'ellipsis' ? (
                        <span
                          key={`ellipsis-${idx}`}
                          className="px-1.5 text-[var(--text-faint)] select-none"
                          aria-hidden="true"
                        >
                          &hellip;
                        </span>
                      ) : (
                        <button
                          key={entry}
                          type="button"
                          data-pressable
                          data-testid={`users-page-btn-${entry}`}
                          aria-current={entry === safePage ? 'page' : undefined}
                          disabled={loadingMore}
                          onClick={() => void handleGoToPage(entry)}
                          className={
                            glassEnabled
                              ? `ag-ios-btn ${
                                  entry === safePage ? 'ag-ios-btn--primary' : 'ag-ios-btn--secondary'
                                } !min-h-[40px] !min-w-[40px] !py-1.5 !px-2.5 !text-[12px] font-mono`
                              : `press-scale relative overflow-hidden inline-flex items-center justify-center min-w-[40px] min-h-[40px] px-2.5 rounded-[12px] border text-[12px] font-mono font-semibold transition-colors cursor-pointer disabled:opacity-60 ${
                                  entry === safePage
                                    ? 'border-[var(--accent)] bg-[var(--sa-pr1,#6c4dff)] text-white'
                                    : 'border-[var(--border)] bg-[var(--card)] text-[var(--text)] hover:border-[var(--border-strong)]'
                                }`
                          }
                        >
                          <span>{entry}</span>
                          {loadingPageTarget === entry && <ButtonLineLoader />}
                        </button>
                      )
                    )}
                  </div>

                  <span
                    data-testid="users-page-indicator"
                    className="px-2 text-[var(--text)] whitespace-nowrap"
                  >
                    Page {safePage} of {totalPages}
                  </span>

                  <button
                    type="button"
                    data-pressable
                    data-testid="users-next-page-btn"
                    disabled={safePage >= totalPages || loadingMore}
                    onClick={() => void handleGoToPage(safePage + 1)}
                    className={
                      glassEnabled
                        ? 'ag-ios-btn ag-ios-btn--secondary !min-h-[40px] !py-1.5 !px-3.5 !text-xs'
                        : 'press-scale inline-flex items-center gap-1 min-h-[40px] px-3 rounded-[12px] border border-[var(--border)] bg-[var(--card)] text-[var(--text)] disabled:opacity-40 cursor-pointer'
                    }
                  >
                    <span>Next</span>
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* ─── FILTERS & SORT BOTTOM SHEET (MOBILE-FIRST, CHIP-BASED) ─────────── */}
      {mobileFiltersOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-admin-portal="true"
            data-admin-glass-portal="1"
            data-admin-theme={theme}
            role="dialog"
            aria-modal="true"
            aria-label="Filter and sort users"
            data-testid="users-filters-bottom-sheet"
            className="sa-modal-wrap fixed inset-0 z-[80] flex items-end md:items-center justify-center bg-[var(--overlay)] backdrop-blur-[2px]"
            onClick={() => setMobileFiltersOpen(false)}
          >
            <div
              className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-t-[24px] md:rounded-[24px] bg-[var(--sa-card)] border-t md:border border-[var(--sa-bd)] shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              {/* Drag handle + Header */}
              <div className="shrink-0 px-5 pt-3 pb-3 border-b border-[var(--border)]">
                <div className="w-10 h-1 rounded-full bg-[var(--border)] mx-auto mb-3 md:hidden" />
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-heading text-[16px] font-bold text-[var(--text)]">
                      Filters &amp; Sort
                    </h2>
                    <p className="font-mono text-[11px] text-[var(--muted)] mt-0.5 tabular-nums">
                      {filteredUsers.length.toLocaleString()} matching {pluralize(filteredUsers.length, 'user')}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label="Close filters"
                    onClick={() => setMobileFiltersOpen(false)}
                    className="inline-flex items-center justify-center min-w-[44px] min-h-[44px] -mr-2 rounded-full text-[var(--muted)] hover:text-[var(--text)] hover:bg-[var(--surface-hover)] cursor-pointer transition-colors"
                  >
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* Scrollable chip sections: Role, Account, Plan, Status, 2FA, Sort */}
              <div className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
                {/* 1. Role */}
                <section className="space-y-2">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    Role
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: 'all', label: 'All' },
                      { value: 'student', label: 'Students' },
                      { value: 'examiner', label: 'Examiners' },
                      { value: 'admin', label: 'Admins' },
                    ].map((opt) => {
                      const active = roleFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setRoleFilter(opt.value)}
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 2. Account */}
                <section className="space-y-2">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    Account
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: 'all', label: 'All' },
                      { value: 'registered', label: 'Registered' },
                      { value: 'guest', label: 'Guest' },
                    ].map((opt) => {
                      const active = accountTypeFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setAccountTypeFilter(opt.value as 'all' | 'guest' | 'registered')
                          }
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 3. Plan */}
                <section className="space-y-2">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    Plan
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: 'all', label: 'All' },
                      { value: 'free', label: 'Free' },
                      { value: 'pro', label: 'Plus' },
                      { value: 'plus', label: 'Pro' },
                      { value: 'max', label: 'Max' },
                    ].map((opt) => {
                      const active = planFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setPlanFilter(opt.value)}
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 4. Status */}
                <section className="space-y-2">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    Status
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {[
                      { value: 'all', label: 'All' },
                      { value: 'active', label: 'Active' },
                      { value: 'suspended', label: 'Suspended' },
                    ].map((opt) => {
                      const active = statusFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setStatusFilter(opt.value)}
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 5. 2FA */}
                <section className="space-y-2">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    2FA
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {(
                      [
                        { value: 'all', label: 'All' },
                        { value: 'Off', label: 'Off' },
                        { value: 'Authenticator', label: 'Authenticator' },
                        { value: 'Email code', label: 'Email code' },
                        { value: 'Both', label: 'Both' },
                        { value: 'Recovery pending', label: 'Recovery pending' },
                      ] as Array<{ value: TwoFactorFilterValue; label: string }>
                    ).map((opt) => {
                      const active = twoFactorFilter === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => setTwoFactorFilter(opt.value)}
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>

                {/* 6. Sort */}
                <section className="space-y-2 pb-1">
                  <div className="text-[11px] font-heading uppercase tracking-[0.08em] text-[var(--muted)] font-semibold">
                    Sort
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {SORT_OPTIONS.map((opt) => {
                      const active = sortBy === opt.value;
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => handleSortChange(opt.value)}
                          className={`min-h-[40px] px-3.5 rounded-full text-[12px] font-heading font-semibold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-[var(--sa-pr1,#6c4dff)] border-[var(--accent)] text-white'
                              : 'bg-[var(--card-2)]/70 border-[var(--border)] text-[var(--text)] hover:border-[var(--text)]/30'
                          }`}
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                </section>
              </div>

              {/* Sticky Footer: Reset + Show results (N) */}
              <div className="shrink-0 px-5 py-3.5 border-t border-[var(--border)] bg-[var(--card)] flex items-center gap-2.5">
                <button
                  type="button"
                  disabled={!hasAnyModifier}
                  onClick={handleResetFilters}
                  className="press-scale inline-flex items-center justify-center gap-1.5 min-h-[44px] px-4 rounded-xl border border-[var(--border)] text-[13px] font-heading font-semibold text-[var(--text)] hover:bg-[var(--surface-hover)] disabled:opacity-40 cursor-pointer transition-colors"
                >
                  <RotateCcw size={13} />
                  <span>Reset</span>
                </button>
                <button
                  type="button"
                  data-testid="users-sheet-show-results-btn"
                  onClick={() => setMobileFiltersOpen(false)}
                  className="press-scale flex-1 min-h-[44px] px-4 rounded-xl bg-[var(--sa-pr1,#6c4dff)] hover:bg-[var(--accent-hover)] text-white text-[13px] font-heading font-bold shadow-lg shadow-[var(--accent)]/25 cursor-pointer transition-colors"
                >
                  Show results ({filteredUsers.length.toLocaleString()})
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ─── DESTRUCTIVE CONFIRMATION MODAL FOR CLEAN UP ORPHANS ────────────── */}
      {cleanupConfirmOpen &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            data-admin-portal="true"
            data-admin-glass-portal="1"
            data-admin-theme={theme}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="cleanup-orphans-title"
            data-testid="cleanup-orphans-confirm-dialog"
            className="sa-modal-wrap fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-[var(--overlay)] backdrop-blur-[2px]"
            onClick={() => !cleaningOrphans && setCleanupConfirmOpen(false)}
          >
            <div
              className="w-full max-w-md rounded-t-[24px] sm:rounded-2xl bg-[var(--sa-card)] border border-[var(--sa-bd)] shadow-2xl p-5 space-y-4"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-xl bg-[var(--sa-bd-bg)] border border-[var(--sa-bd-br)] flex items-center justify-center text-[var(--sa-bd-fg)] shrink-0">
                  <Trash2 size={18} />
                </div>
                <div className="min-w-0">
                  <h3
                    id="cleanup-orphans-title"
                    className="font-heading text-[15px] font-bold text-[var(--sa-t)]"
                  >
                    Clean Up Orphan Profiles?
                  </h3>
                  <p className="font-heading text-[13px] text-[var(--sa-mu)] mt-1 leading-relaxed">
                    This will scan user directory records and permanently remove orphan profiles that no longer have an active auth account. This action cannot be undone.
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={cleaningOrphans}
                  onClick={() => setCleanupConfirmOpen(false)}
                  className="sa-bt sa-bg"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  data-testid="confirm-cleanup-orphans-btn"
                  disabled={cleaningOrphans}
                  onClick={() => {
                    setCleanupConfirmOpen(false);
                    void handleCleanupOrphans();
                  }}
                  className="sa-bt sa-bd-solid"
                >
                  {cleaningOrphans ? 'Cleaning…' : 'Clean Up Orphans'}
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* ─── PORTALED ACTIONS DROPDOWN MENU (⋯) ─────────────────────────────── */}
      <UserActionsMenu
        menuState={menuState}
        onClose={handleCloseMenu}
        onSelect={handleSelectUser}
        copiedUid={copiedUid}
        copyFailed={copyFailureUid === menuState?.user.uid}
        onCopyId={handleCopyId}
      />

      {/* ─── USER OVERRIDE DRAWER (Side Drawer on Desktop / Bottom Sheet on Mobile) ─── */}
      {selectedUser && (
        <UserOverrideDrawer
          user={selectedUser}
          adminEmail={user?.email || ''}
          initialSection={selectedUserSection}
          initialTwoFactorStatus={user2faMap[selectedUser.uid] || selectedUser.twoFactorStatus}
          onUpdate2faStatus={handleUpdateUser2faInState}
          onUserUpdated={(updatedUser) => {
            patchCachedAdminUser(updatedUser.uid, updatedUser);
            setAllUsers((prev) =>
              prev.map((u) => (u.uid === updatedUser.uid ? { ...u, ...updatedUser } : u))
            );
            setSelectedUser((prev) =>
              prev && prev.uid === updatedUser.uid ? { ...prev, ...updatedUser } : prev
            );
          }}
          onClose={() => {
            setSelectedUser(null);
            setSelectedUserSection('top');
          }}
          onSuccess={() => {
            void loadUsers({ force: true });
          }}
        />
      )}
    </div>
  );
}

export default AdminUsersPage;
