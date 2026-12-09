import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import {
  Users,
  Award,
  Sparkles,
  RefreshCw,
  FileCheck2,
  Copy,
  Check,
  CheckCircle2,
  X,
} from 'lucide-react';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { type CaptainAdminSummary } from '@/services/referralService';
import {
  getCachedAdminCaptains,
  fetchAdminCaptainsSWR,
  patchCachedCaptainAllotment,
} from '@/services/adminTabCache';
import { BOARDLY_EXAMINERS_NAME } from '@/constants/branding';
import {
  getCaptainAllotmentStatus,
  grantCaptainMonthlyAllotment,
  grantAllCaptainsMonthlyAllotment,
  getCurrentPktMonth,
} from '@/services/kobanService';
import { KobanIcon } from '@/components/koban/KobanIcon';
import { useAuth } from '@/contexts/AuthContext';
import { GrandLineTestsAdminSection } from '@/components/admin/GrandLineTestsAdminSection';
import {
  AdminButton,
  AdminEmptyState,
  AdminOverlay,
  AdminPageHeader,
  AdminSearchFilterBar,
  AdminStatGrid,
  Pill,
  SkeletonListRows,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';

const CAPTAINS_PAGE_SIZE = 20;

export function AdminCaptainsPage() {
  const { user } = useAuth();
  const { showToast } = useAdminTheme();
  const superadminEmail = user?.email || 'shsvirtualadmin@gmail.com';
  const initialCaptainsCache = getCachedAdminCaptains();

  const [captains, setCaptains] = useState<CaptainAdminSummary[]>(
    () => initialCaptainsCache?.captains ?? []
  );
  const [loading, setLoading] = useState<boolean>(() => !initialCaptainsCache);
  const [visibleCount, setVisibleCount] = useState<number>(CAPTAINS_PAGE_SIZE);
  const [search, setSearch] = useState('');
  const [selectedCaptain, setSelectedCaptain] = useState<CaptainAdminSummary | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [allotmentStatuses, setAllotmentStatuses] = useState<
    Record<string, { granted: boolean; date: Date | null; monthLabel: string }>
  >(() => initialCaptainsCache?.allotmentStatuses ?? {});
  const [grantingId, setGrantingId] = useState<string | null>(null);
  const [grantAllModalOpen, setGrantAllModalOpen] = useState(false);
  const [grantingAll, setGrantingAll] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);
  const [errorNotice, setErrorNotice] = useState<string | null>(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const { label: currentMonthLabel } = getCurrentPktMonth();

  const loadData = useCallback(async (force = false) => {
    const cached = getCachedAdminCaptains();
    if (!cached) {
      setLoading(true);
    }
    try {
      const res = await fetchAdminCaptainsSWR({
        force,
        onUpdate: (updated) => {
          if (isMountedRef.current) {
            setCaptains(updated.captains);
            setAllotmentStatuses(updated.allotmentStatuses);
          }
        },
      });
      if (isMountedRef.current) {
        setCaptains(res.captains);
        setAllotmentStatuses(res.allotmentStatuses);
      }
    } catch (err) {
      console.warn('Failed to load captains:', err);
      if (isMountedRef.current) {
        setErrorNotice('Could not load examiners directory.');
      }
    } finally {
      if (isMountedRef.current) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    void loadData(false);
  }, [loadData]);

  const handleCopy = (id: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    showToast('Referral code copied');
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleGrantSingle = async (c: CaptainAdminSummary) => {
    setGrantingId(c.captainUid);
    setErrorNotice(null);
    try {
      await grantCaptainMonthlyAllotment(
        superadminEmail,
        c.captainUid,
        c.captainName,
        c.captainEmail
      );
      const updated = await getCaptainAllotmentStatus(c.captainUid);
      patchCachedCaptainAllotment(c.captainUid, updated);
      setAllotmentStatuses((prev) => ({ ...prev, [c.captainUid]: updated }));
      const msg = `Granted 5,000 Kobans to ${c.captainName} for ${currentMonthLabel}.`;
      setBannerNotice(msg);
      showToast(msg);
      setTimeout(() => setBannerNotice(null), 3500);
    } catch (err: unknown) {
      setErrorNotice((err as Error).message || 'Failed to grant allotment');
    } finally {
      setGrantingId(null);
    }
  };

  const handleGrantAll = async () => {
    setGrantingAll(true);
    setErrorNotice(null);
    try {
      const candidates = captains.map((c) => ({
        captainUid: c.captainUid,
        captainName: c.captainName,
        captainEmail: c.captainEmail,
      }));
      const res = await grantAllCaptainsMonthlyAllotment(superadminEmail, candidates);
      setGrantAllModalOpen(false);
      const msg = `Monthly allotment credited to ${res.grantedCount} Examiners (${res.skippedCount} already granted).`;
      setBannerNotice(msg);
      showToast(msg);
      setTimeout(() => setBannerNotice(null), 4000);
      await loadData(true);
    } catch (err: unknown) {
      setErrorNotice((err as Error).message || 'Failed to grant all allotments');
    } finally {
      setGrantingAll(false);
    }
  };

  const filteredCaptains = captains.filter((c) => {
    const q = search.toLowerCase();
    return (
      c.captainName.toLowerCase().includes(q) ||
      c.captainEmail.toLowerCase().includes(q) ||
      c.captainShortId.toLowerCase().includes(q) ||
      (c.targetUniversity && c.targetUniversity.toLowerCase().includes(q))
    );
  });

  const totalCaptains = captains.length;
  const totalStudentsBrought = captains.reduce((acc, c) => acc + c.totalReferrals, 0);
  const totalBonusWeeks = captains.reduce((acc, c) => acc + c.bonusWeeksEarned, 0);
  const pendingCaptainsCount = captains.filter(
    (c) => !allotmentStatuses[c.captainUid]?.granted
  ).length;

  return (
    <section data-admin-page="captains" className="space-y-6 w-full max-w-full pb-16">
      <AdminPageHeader
        title={`${BOARDLY_EXAMINERS_NAME}`}
        subtitle="Manage approved Boardly Examiners who host live Boardly Arena quizzes and issue monthly 5,000 Koban grants."
        actions={
          <>
            {totalCaptains > 0 && (
              <AdminButton variant="accent" onClick={() => setGrantAllModalOpen(true)}>
                <KobanIcon size={14} />
                <span>Grant all ({pendingCaptainsCount} pending)</span>
              </AdminButton>
            )}
            <Link to="/admin/applications" className="sa-bt s">
              <FileCheck2 size={14} />
              <span>Applications</span>
            </Link>
            <AdminButton variant="ghost" onClick={() => void loadData(true)} disabled={loading}>
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              <span>Refresh</span>
            </AdminButton>
          </>
        }
      />

      {errorNotice && (
        <div className="p-3.5 rounded-2xl bg-[var(--sa-bdb)] text-[var(--sa-bd)] text-[13px] font-semibold flex items-center justify-between gap-2">
          <span>{errorNotice}</span>
          <button
            type="button"
            onClick={() => setErrorNotice(null)}
            className="p-1 rounded-full cursor-pointer"
            aria-label="Dismiss error"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {bannerNotice && (
        <div className="p-3.5 rounded-2xl bg-[var(--sa-okb)] text-[var(--sa-ok)] text-[13px] font-semibold flex items-center gap-2">
          <CheckCircle2 size={16} className="shrink-0" />
          <span>{bannerNotice}</span>
        </div>
      )}

      <AdminStatGrid
        columns={3}
        items={[
          { label: 'Approved examiners', value: totalCaptains, sublabel: 'Active quiz hosts' },
          { label: 'Students referred', value: totalStudentsBrought, sublabel: 'Verified signups' },
          {
            label: 'Bonus Plus access',
            value: `${totalBonusWeeks} wks`,
            tone: 'warning',
            sublabel: '+1 week Plus per referral',
          },
        ]}
      />

      {/* Grand Line Tests Schedule & Status Management */}
      <GrandLineTestsAdminSection />

      {/* Search Bar */}
      <AdminSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search examiners by name, email, code, or campus…"
      />

      {/* Examiners List */}
      {loading && captains.length === 0 ? (
        <SkeletonListRows rows={4} />
      ) : filteredCaptains.length === 0 ? (
        <AdminEmptyState
          icon={<Award size={28} />}
          title="No examiners found"
          description={
            search
              ? `No examiners match "${search}". Try adjusting your query.`
              : `No approved ${BOARDLY_EXAMINERS_NAME} yet. Review pending nominations under Applications.`
          }
          action={
            !search ? (
              <Link to="/admin/applications" className="sa-bt a">
                Review nominations
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-2">
          <div
            className="sa-th"
            style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1.3fr) 120px 100px auto' }}
          >
            <span>Examiner</span>
            <span>Monthly allotment ({currentMonthLabel})</span>
            <span>Code</span>
            <span>Referrals</span>
            <span className="text-right">Actions</span>
          </div>

          {filteredCaptains.slice(0, visibleCount).map((c) => {
            const st = allotmentStatuses[c.captainUid];
            const isGranted = Boolean(st?.granted);
            return (
              <div
                key={c.captainUid}
                className="sa-row"
                style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1.3fr) 120px 100px auto' }}
              >
                <div className="sa-c" data-l="Examiner">
                  <b className="truncate">{c.captainName}</b>
                  <small className="truncate font-mono">{c.captainEmail}</small>
                  <small className="truncate">{c.targetUniversity || 'General Campus'}</small>
                </div>

                <div className="sa-c" data-l="Allotment">
                  {isGranted ? (
                    <Pill tone="success">
                      Granted{' '}
                      {st?.date
                        ? st.date.toLocaleDateString('en-US', {
                            month: 'short',
                            day: 'numeric',
                            timeZone: 'Asia/Karachi',
                          })
                        : currentMonthLabel}
                    </Pill>
                  ) : (
                    <Pill tone="warning">Pending · 5,000 Kobans</Pill>
                  )}
                </div>

                <div className="sa-c" data-l="Code">
                  <button
                    type="button"
                    onClick={() => handleCopy(c.captainUid, c.captainShortId)}
                    className="inline-flex items-center gap-1.5 font-mono text-[12px] font-semibold text-[var(--sa-ink)] hover:text-[var(--sa-a1)] cursor-pointer bg-transparent border-0 p-0"
                    title="Copy Short ID"
                  >
                    <span>#{c.captainShortId}</span>
                    {copiedId === c.captainUid ? (
                      <Check size={12} className="text-[var(--sa-ok)]" />
                    ) : (
                      <Copy size={12} className="text-[var(--sa-mu)]" />
                    )}
                  </button>
                  <small className="font-mono">{c.captainCode}</small>
                </div>

                <div className="sa-c" data-l="Referrals">
                  <b>{c.totalReferrals}</b>
                  <small>+{c.bonusWeeksEarned} wks</small>
                </div>

                <div className="sa-c sa-row-actions">
                  {!isGranted && (
                    <AdminButton
                      size="sm"
                      variant="accent"
                      disabled={grantingId === c.captainUid}
                      onClick={() => void handleGrantSingle(c)}
                      className="relative overflow-hidden"
                    >
                      <Sparkles size={12} />
                      <span>{grantingId === c.captainUid ? 'Granting…' : 'Grant 5k'}</span>
                      {grantingId === c.captainUid && <ButtonLineLoader />}
                    </AdminButton>
                  )}
                  <AdminButton size="sm" variant="ghost" onClick={() => setSelectedCaptain(c)}>
                    <Users size={12} />
                    <span>Roster ({c.referredStudents.length})</span>
                  </AdminButton>
                </div>
              </div>
            );
          })}

          {filteredCaptains.length > visibleCount && (
            <div className="flex justify-center pt-2">
              <AdminButton
                variant="secondary"
                onClick={() => setVisibleCount((prev) => prev + 20)}
              >
                Load more examiners ({filteredCaptains.length - visibleCount} remaining)
              </AdminButton>
            </div>
          )}
        </div>
      )}

      {/* Grant All Modal */}
      <AdminOverlay
        open={grantAllModalOpen}
        onClose={() => !grantingAll && setGrantAllModalOpen(false)}
        title="Grant to all approved examiners"
        subtitle={`${currentMonthLabel} Allotment`}
        maxWidthClass="max-w-md"
        footer={
          <>
            <AdminButton
              variant="secondary"
              onClick={() => setGrantAllModalOpen(false)}
              disabled={grantingAll}
            >
              Cancel
            </AdminButton>
            <AdminButton
              variant="accent"
              disabled={grantingAll || pendingCaptainsCount === 0}
              onClick={() => void handleGrantAll()}
              className="relative overflow-hidden"
            >
              <Sparkles size={14} />
              <span>{grantingAll ? 'Crediting…' : 'Confirm & credit all'}</span>
              {grantingAll && <ButtonLineLoader />}
            </AdminButton>
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-2xl bg-[var(--sa-wnb)] flex items-center justify-center text-[var(--sa-wn)] shrink-0">
              <KobanIcon size={22} />
            </div>
            <p className="text-[13px] text-[var(--sa-mu)] leading-relaxed m-0">
              Grants <strong className="text-[var(--sa-ink)]">5,000 Kobans</strong> to each
              approved examiner who has not yet received their {currentMonthLabel} allotment.
            </p>
          </div>

          <div className="p-3.5 rounded-2xl bg-[var(--sa-sf)] max-h-48 overflow-y-auto space-y-1">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sa-mu)] block pb-1">
              Examiners to credit ({pendingCaptainsCount})
            </span>
            {pendingCaptainsCount === 0 ? (
              <p className="text-[13px] text-[var(--sa-ok)] font-semibold py-2 m-0">
                All approved examiners have already received their {currentMonthLabel} allotment.
              </p>
            ) : (
              captains
                .filter((c) => !allotmentStatuses[c.captainUid]?.granted)
                .map((c) => (
                  <div key={c.captainUid} className="sa-kv">
                    <span>{c.captainName}</span>
                    <b className="text-[var(--sa-wn)] font-mono">+5,000</b>
                  </div>
                ))
            )}
          </div>
        </div>
      </AdminOverlay>

      {/* Roster Modal */}
      <AdminOverlay
        open={Boolean(selectedCaptain)}
        onClose={() => setSelectedCaptain(null)}
        title={selectedCaptain ? `${selectedCaptain.captainName}'s roster` : 'Student roster'}
        subtitle={selectedCaptain ? `Referral code: ${selectedCaptain.captainCode}` : undefined}
        maxWidthClass="max-w-lg"
        footer={
          <AdminButton variant="secondary" onClick={() => setSelectedCaptain(null)}>
            Close
          </AdminButton>
        }
      >
        {selectedCaptain && (
          <div className="max-h-72 overflow-y-auto space-y-1">
            {selectedCaptain.referredStudents.length === 0 ? (
              <p className="py-8 text-center text-[13px] text-[var(--sa-mu)] m-0">
                No students have used this examiner&apos;s referral code yet.
              </p>
            ) : (
              selectedCaptain.referredStudents.map((st, i) => (
                <div key={i} className="sa-kv">
                  <div className="min-w-0">
                    <div className="font-semibold text-[var(--sa-ink)] truncate">
                      {st.studentName || 'Student'}
                    </div>
                    <div className="text-[11px] font-mono text-[var(--sa-mu)] truncate">
                      {st.studentEmail}
                    </div>
                  </div>
                  <b className="font-mono text-[11px] text-[var(--sa-mu)] shrink-0">
                    {st.dateJoined ? new Date(st.dateJoined).toLocaleDateString() : 'Active'}
                  </b>
                </div>
              ))
            )}
          </div>
        )}
      </AdminOverlay>
    </section>
  );
}

export default AdminCaptainsPage;
