import { memo, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Flame, Bell, Trophy, ArrowRight, BookOpen } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { useUnreadNotificationsCount } from '@/hooks/useUnreadNotificationsCount';
import { subscribeUserStreak, type StreakSnapshot } from '@/services/boardlyStreakService';

/**
 * Optional desktop right rail rendered only on ultra-wide screens (>=1536px / 2xl)
 * for non-full-bleed overview pages when no desktop ad rail is occupying the slot.
 * Displays live user streak, unread notifications, and direct study/leaderboard shortcuts.
 */
function DashboardRightRailComponent() {
  const { user, isGuest } = useAuth();
  const navigate = useNavigate();
  const unreadNotifications = useUnreadNotificationsCount();
  const [streakSnap, setStreakSnap] = useState<StreakSnapshot | null>(null);

  useEffect(() => {
    if (!user?.uid || isGuest) {
      setStreakSnap(null);
      return;
    }
    const unsub = subscribeUserStreak(user.uid, (snap) => {
      setStreakSnap(snap);
    });
    return () => {
      unsub();
    };
  }, [user?.uid, isGuest]);

  const currentStreak = Math.max(0, Number(streakSnap?.state?.current ?? 0));
  const longestStreak = Math.max(currentStreak, Number(streakSnap?.state?.best ?? 0));

  return (
    <aside
      className="bdr-rail"
      aria-label="Study summary sidebar"
      data-desktop-right-rail="true"
    >
      <div className="bdr-sticky">
        {/* Live Streak Card */}
        <button
          type="button"
          onClick={() => navigate('/dashboard/streaks')}
          className="bdr-card bdr-card-btn"
        >
          <div className="bdr-card-head">
            <span className="bdr-eyebrow">
              <Flame size={15} className="text-[var(--accent-gold-text)]" />
              <span>Study Streak</span>
            </span>
            <ArrowRight size={15} className="bdr-arrow" />
          </div>
          <div className="bdr-metric-row">
            <strong className="bdr-metric-val">{currentStreak}</strong>
            <span className="bdr-metric-unit">{currentStreak === 1 ? 'day' : 'days'}</span>
          </div>
          <p className="bdr-sub">
            {longestStreak > 0
              ? `Best streak: ${longestStreak} ${longestStreak === 1 ? 'day' : 'days'}`
              : 'Practice today to start your streak'}
          </p>
        </button>

        {/* Notifications Card */}
        <button
          type="button"
          onClick={() => navigate('/dashboard/notifications')}
          className="bdr-card bdr-card-btn"
        >
          <div className="bdr-card-head">
            <span className="bdr-eyebrow">
              <Bell size={15} />
              <span>Notifications</span>
            </span>
            {unreadNotifications > 0 ? (
              <span className="bdr-pill">{unreadNotifications > 99 ? '99+' : unreadNotifications}</span>
            ) : (
              <ArrowRight size={15} className="bdr-arrow" />
            )}
          </div>
          <p className="bdr-sub">
            {unreadNotifications > 0
              ? `${unreadNotifications} unread ${unreadNotifications === 1 ? 'update' : 'updates'} waiting`
              : 'You are all caught up'}
          </p>
        </button>

        {/* Leaderboard & Library Shortcuts */}
        <div className="bdr-card">
          <div className="bdr-card-head">
            <span className="bdr-eyebrow">
              <Trophy size={15} />
              <span>Quick Access</span>
            </span>
          </div>
          <div className="bdr-links">
            <button
              type="button"
              onClick={() => navigate('/dashboard/leaderboard')}
              className="bdr-link-row"
            >
              <Trophy size={15} />
              <span>Leaderboard</span>
              <ArrowRight size={14} className="bdr-arrow" />
            </button>
            <button
              type="button"
              onClick={() => navigate('/dashboard/formulas')}
              className="bdr-link-row"
            >
              <BookOpen size={15} />
              <span>Formula Vault</span>
              <ArrowRight size={14} className="bdr-arrow" />
            </button>
          </div>
        </div>
      </div>
    </aside>
  );
}

export const DashboardRightRail = memo(DashboardRightRailComponent);
export default DashboardRightRail;
