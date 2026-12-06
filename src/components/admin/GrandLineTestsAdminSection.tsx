import React, { useState, useEffect, useCallback } from 'react';
import { Compass, RefreshCw, FileText } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import {
  getAllGrandLineTestsForAdmin,
  type AmbassadorCustomTest,
} from '@/services/ambassadorTestService';
import {
  GrandLineStatusPills,
  GrandLineAdminRowControls,
  useServerSyncedClock,
} from './GrandLineScheduleSheet';
import {
  GlassCard,
  DotHeading,
  Pill,
  SkeletonListRows,
} from './AdminGlassPrimitives';
import { pluralize } from '@/utils/adminLabels';

export const GrandLineTestsAdminSection: React.FC = () => {
  const { isAdmin } = useAuth();
  const nowMs = useServerSyncedClock(1000);
  const [tests, setTests] = useState<AmbassadorCustomTest[]>([]);
  const [loading, setLoading] = useState(true);

  const loadTests = useCallback(async () => {
    if (!isAdmin) return;
    setLoading(true);
    try {
      const rows = await getAllGrandLineTestsForAdmin();
      setTests(rows);
    } catch {
      // non-fatal
    } finally {
      setLoading(false);
    }
  }, [isAdmin]);

  useEffect(() => {
    loadTests();
  }, [loadTests]);

  if (!isAdmin) return null;

  const handleRowUpdated = (updated: AmbassadorCustomTest) => {
    setTests((prev) =>
      prev.map((item) => (item.id === updated.id ? { ...item, ...updated } : item))
    );
  };

  return (
    <GlassCard
      variant="glass"
      padding="md"
      data-admin-section="grand-line-tests"
      className="space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="space-y-1">
          <Pill tone="accent">
            <Compass size={11} />
            <span>Grand Line Tests &bull; Schedule &amp; Status (PKT)</span>
          </Pill>
          <DotHeading as="h2" size="section">
            Grand Line Tests Management
          </DotHeading>
          <p className="text-xs text-[var(--text-muted)]">
            Control start/end schedules in Pakistan Standard Time (PKT, UTC+5) or manually set tests to Live, Ended, or Draft.
          </p>
        </div>

        <button
          type="button"
          onClick={loadTests}
          disabled={loading}
          className="self-start sm:self-auto min-h-[38px] px-3.5 py-1.5 rounded-xl bg-[var(--surface-2)] hover:border-[#E8353B] border border-[var(--border)] text-xs font-bold text-[var(--text)] inline-flex items-center gap-1.5 transition-colors cursor-pointer"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin text-[#E8353B]' : ''} />
          <span>Refresh</span>
        </button>
      </div>

      {loading && tests.length === 0 ? (
        <SkeletonListRows rows={3} />
      ) : tests.length === 0 ? (
        <div className="py-8 text-center text-xs text-[var(--text-muted)]">
          No Grand Line tests found.
        </div>
      ) : (
        <div className="grid grid-cols-1 xl:grid-cols-2 gap-3.5 items-stretch">
          {tests.map((test) => (
            <article
              key={test.id}
              className="p-4 sm:p-5 rounded-[16px] ag-list-row w-full min-w-0 h-full flex flex-col justify-between gap-3.5"
            >
              <div className="flex flex-col gap-2.5 min-w-0 w-full">
                {/* Row 1: Badges */}
                <div className="flex items-center gap-2 flex-wrap">
                  <Pill tone="accent" className="text-[10px] whitespace-nowrap">
                    {test.subject}
                  </Pill>
                  <GrandLineStatusPills
                    test={test}
                    nowMs={nowMs}
                    showWindow={true}
                    showCountdown={true}
                  />
                </div>

                {/* Row 2: Full-width Title */}
                <h3
                  title={test.title}
                  className="w-full min-w-0 text-base sm:text-lg font-bold leading-snug text-[var(--text)] break-words hyphens-none [word-break:normal] line-clamp-2"
                >
                  {test.title}
                </h3>

                {/* Row 3: Metadata & Stats */}
                <div className="flex items-center gap-x-2 gap-y-1 text-xs text-[var(--text-muted)] flex-wrap">
                  <span className="whitespace-nowrap">By {test.captainName || 'Examiner'}</span>
                  <span aria-hidden="true">&bull;</span>
                  <span className="whitespace-nowrap">{pluralize(test.questionCount, 'question')}</span>
                  <span aria-hidden="true">&bull;</span>
                  <span className="whitespace-nowrap">{pluralize(test.attemptsCount, 'attempt')}</span>
                  {test.reason && (
                    <>
                      <span aria-hidden="true">&bull;</span>
                      <span className="inline-flex items-center gap-1 text-amber-700 dark:text-amber-300/90 font-medium break-words">
                        <FileText size={11} className="shrink-0" />
                        <span>Note: {test.reason}</span>
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Row 4: Actions */}
              <div className="w-full min-w-0 pt-3 border-t border-[var(--border)]">
                <GrandLineAdminRowControls
                  test={test}
                  nowMs={nowMs}
                  onUpdated={handleRowUpdated}
                />
              </div>
            </article>
          ))}
        </div>
      )}
    </GlassCard>
  );
};
