import React, { useState, useEffect, useCallback, useMemo } from 'react';
import {
  ShieldCheck,
  Clock,
  CheckCircle2,
  XCircle,
  Ban,
  RefreshCw,
  Lock,
  KeyRound,
  History,
  UserCheck,
} from 'lucide-react';
import { api, showApiToast } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import {
  PERMISSION_LABELS,
  type AccessRequestRecord,
  type ActivePermissionGrant,
  type PermissionKey,
} from '@/constants/permissions';
import { RequestAccessSheet } from '@/components/admin/RequestAccessSheet';
import {
  AdminButton,
  AdminConfirmDialog,
  AdminEmptyState,
  AdminErrorRetryCard,
  AdminPageHeader,
  AdminSearchFilterBar,
  AdminStatGrid,
  DotHeading,
  GlassCard,
  MonoLabel,
  Pill,
  Segmented,
  SkeletonListRows,
  useDebouncedValue,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';
import {
  getCachedAdminAccessRequests,
  fetchAdminAccessRequestsSWR,
  invalidateAdminAccessRequestsCache,
} from '@/services/adminTabCache';
import { formatAuditActionLabel } from '@/utils/adminLabels';

type DurationOption = 'once' | '1h' | '24h' | '7d';

const PAGE_SIZE = 20;

const DURATION_OPTIONS: Array<{ value: DurationOption; label: string; desc: string }> = [
  { value: 'once', label: 'Once', desc: 'Consumed on first action' },
  { value: '1h', label: '1h', desc: 'Expires in 1 hour' },
  { value: '24h', label: '24h', desc: 'Expires in 24 hours' },
  { value: '7d', label: '7d', desc: 'Expires in 7 days' },
];

export const AdminAccessRequestsPage: React.FC = () => {
  const { isSuperAdmin, hasPermission } = useAuth();
  const { showToast } = useAdminTheme();
  const canViewAudit = isSuperAdmin || hasPermission('audit.view');
  const [requestAuditOpen, setRequestAuditOpen] = useState(false);

  const initialCache = getCachedAdminAccessRequests();
  const [activeTab, setActiveTab] = useState<'pending' | 'history' | 'grants'>('pending');
  const [loading, setLoading] = useState<boolean>(() => !initialCache);
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(() => Boolean(initialCache));
  const [requests, setRequests] = useState<AccessRequestRecord[]>(
    () => initialCache?.requests ?? []
  );
  const [activeGrants, setActiveGrants] = useState<ActivePermissionGrant[]>(
    () => initialCache?.grants ?? []
  );
  const [migratedAdmins, setMigratedAdmins] = useState<
    Array<{ uid: string; email: string; displayName?: string; previousRole: string; newRole: string }>
  >(() => initialCache?.migratedAccounts ?? []);

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebouncedValue(searchInput, 400);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);

  const [selectedDurations, setSelectedDurations] = useState<Record<string, DurationOption>>({});
  const [denyNotes, setDenyNotes] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [revokeTarget, setRevokeTarget] = useState<ActivePermissionGrant | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const applyCache = useCallback(
    (data: {
      requests: AccessRequestRecord[];
      grants: ActivePermissionGrant[];
      migratedAccounts: Array<{
        uid: string;
        email: string;
        displayName?: string;
        previousRole: string;
        newRole: string;
      }>;
    }) => {
      setRequests(data.requests);
      setActiveGrants(data.grants);
      if (data.migratedAccounts.length > 0) {
        setMigratedAdmins(data.migratedAccounts);
      }
      setHasLoadedOnce(true);
    },
    []
  );

  const loadAccessRequests = useCallback(
    async (force = false) => {
      if (!canViewAudit) {
        setLoading(false);
        return;
      }
      const cached = getCachedAdminAccessRequests();
      if (!cached) {
        setLoading(true);
      }
      if (force) {
        invalidateAdminAccessRequestsCache();
      }
      setLoadError(null);
      try {
        const res = await fetchAdminAccessRequestsSWR({
          force,
          onUpdate: applyCache,
        });
        applyCache(res);
        window.dispatchEvent(new CustomEvent('boardly:access-requests-updated'));
      } catch (err: any) {
        const msg = String(err?.message || '');
        if (/404|not found/i.test(msg)) {
          setRequests([]);
          setActiveGrants([]);
          setHasLoadedOnce(true);
        } else {
          setLoadError(msg || 'Could not load access requests.');
        }
      } finally {
        setLoading(false);
      }
    },
    [canViewAudit, applyCache]
  );

  useEffect(() => {
    void loadAccessRequests(false);
  }, [loadAccessRequests]);

  useEffect(() => {
    setVisibleCount(PAGE_SIZE);
  }, [activeTab, debouncedSearch]);

  const pendingList = useMemo(
    () => requests.filter((r) => r.status === 'pending'),
    [requests]
  );
  const historyList = useMemo(
    () => requests.filter((r) => r.status !== 'pending'),
    [requests]
  );

  const filteredPending = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return pendingList;
    return pendingList.filter((r) =>
      [r.permission, r.requesterName, r.requesterEmail, r.requesterId, r.reason, r.targetLabel]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [pendingList, debouncedSearch]);

  const filteredGrants = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return activeGrants;
    return activeGrants.filter((g) =>
      [g.permission, g.userId, g.targetId, g.duration]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [activeGrants, debouncedSearch]);

  const filteredHistory = useMemo(() => {
    const q = debouncedSearch.trim().toLowerCase();
    if (!q) return historyList;
    return historyList.filter((r) =>
      [r.permission, r.status, r.requesterName, r.requesterId, r.reason, r.decisionNote]
        .filter(Boolean)
        .join(' ')
        .toLowerCase()
        .includes(q)
    );
  }, [historyList, debouncedSearch]);

  if (!canViewAudit) {
    return (
      <div
        data-testid="access-requests-locked-state"
        className="flex flex-col items-center justify-center py-12 px-4 text-center max-w-lg mx-auto pb-24"
      >
        <GlassCard variant="hero" padding="lg" className="w-full flex flex-col items-center space-y-5">
          <div className="w-16 h-16 rounded-3xl bg-[var(--sa-wnb)] flex items-center justify-center text-[var(--sa-wn)]">
            <Lock size={28} />
          </div>
          <div className="space-y-2">
            <MonoLabel className="text-[var(--sa-wn)]">Super Admin Only · audit.view</MonoLabel>
            <DotHeading as="h1" size="page">
              Access requests
            </DotHeading>
            <p className="text-[13px] text-[var(--sa-mu)] leading-relaxed">
              Only a <strong className="text-[var(--sa-ink)]">Super Admin</strong> can review, approve,
              deny, or revoke Admin permission requests.
            </p>
          </div>

          <AdminButton variant="accent" onClick={() => setRequestAuditOpen(true)}>
            <Lock size={15} />
            <span>Request audit view access</span>
          </AdminButton>
        </GlassCard>

        <RequestAccessSheet
          open={requestAuditOpen}
          onClose={() => setRequestAuditOpen(false)}
          permission="audit.view"
          actionLabel="View Access Requests & Audit Trail"
        />
      </div>
    );
  }

  const handleApprove = async (reqItem: AccessRequestRecord) => {
    if (busyId) return;
    const duration: DurationOption = selectedDurations[reqItem.id] || 'once';
    setBusyId(reqItem.id);
    try {
      await api.post(`/api/admin/access-requests/${encodeURIComponent(reqItem.id)}/approve`, {
        duration,
      });
      const msg = `Approved ${reqItem.permission} for ${reqItem.requesterName || reqItem.requesterId} (${duration}).`;
      showApiToast(msg, 'success');
      showToast(msg);
      await loadAccessRequests(true);
    } catch (err: any) {
      showApiToast(err?.message || 'Failed to approve request.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeny = async (reqItem: AccessRequestRecord) => {
    if (busyId) return;
    const note = (denyNotes[reqItem.id] || '').trim();
    setBusyId(reqItem.id);
    try {
      await api.post(`/api/admin/access-requests/${encodeURIComponent(reqItem.id)}/deny`, {
        note: note || undefined,
      });
      const msg = `Denied ${reqItem.permission} request.`;
      showApiToast(msg, 'info');
      showToast(msg);
      await loadAccessRequests(true);
    } catch (err: any) {
      showApiToast(err?.message || 'Failed to deny request.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmRevokeGrant = async () => {
    if (!revokeTarget || busyId) return;
    const grant = revokeTarget;
    setBusyId(grant.id);
    try {
      await api.post(`/api/admin/access-grants/${encodeURIComponent(grant.id)}/revoke`, {});
      setRevokeTarget(null);
      const msg = `Revoked active grant (${grant.permission}).`;
      showApiToast(msg, 'success');
      showToast(msg);
      await loadAccessRequests(true);
    } catch (err: any) {
      showApiToast(err?.message || 'Failed to revoke grant.', 'error');
    } finally {
      setBusyId(null);
    }
  };

  return (
    <section data-admin-page="access-requests" className="space-y-5 pb-16">
      <AdminPageHeader
        title="Access requests"
        subtitle="Review temporary permission requests from Admins, grant one-time or timed access, or revoke active grants."
        actions={
          <AdminButton
            variant="ghost"
            onClick={() => void loadAccessRequests(true)}
            disabled={loading}
          >
            <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
            <span>Refresh</span>
          </AdminButton>
        }
      />

      <AdminStatGrid
        columns={4}
        items={[
          {
            label: 'Pending',
            value: loading && !hasLoadedOnce ? '—' : pendingList.length,
            tone: pendingList.length > 0 ? 'warning' : 'default',
            sublabel: 'Awaiting decision',
          },
          {
            label: 'Active grants',
            value: loading && !hasLoadedOnce ? '—' : activeGrants.length,
            tone: activeGrants.length > 0 ? 'success' : 'default',
            sublabel: 'Live temporary access',
          },
          {
            label: 'History',
            value: loading && !hasLoadedOnce ? '—' : historyList.length,
            sublabel: 'Past decisions',
          },
          {
            label: 'Governance',
            value: isSuperAdmin ? 'Super' : 'Audit',
            sublabel: 'RBAC enforced',
          },
        ]}
      />

      {loadError && (
        <AdminErrorRetryCard
          title="Could not load access requests"
          message={loadError}
          onRetry={() => void loadAccessRequests(true)}
          retrying={loading}
        />
      )}

      {/* Segmented Tabs + Search */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <Segmented
          ariaLabel="Access request sections"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: 'pending',
              label: `Pending (${pendingList.length})`,
              icon: <Clock size={13} />,
              testId: 'tab-pending-requests',
            },
            {
              value: 'grants',
              label: `Active grants (${activeGrants.length})`,
              icon: <KeyRound size={13} />,
              testId: 'tab-active-grants',
            },
            {
              value: 'history',
              label: `History (${historyList.length})`,
              icon: <History size={13} />,
              testId: 'tab-request-history',
            },
          ]}
        />
      </div>

      <AdminSearchFilterBar
        value={searchInput}
        onChange={setSearchInput}
        placeholder="Search requester, permission key, target, or reason…"
      />

      {/* TAB 1: PENDING REQUESTS */}
      {activeTab === 'pending' && (
        <div className="space-y-3">
          {loading && !hasLoadedOnce ? (
            <SkeletonListRows rows={3} />
          ) : filteredPending.length === 0 ? (
            <AdminEmptyState
              icon={<ShieldCheck size={24} />}
              title={
                pendingList.length === 0
                  ? 'No pending access requests'
                  : 'No pending requests match your search'
              }
              description={
                pendingList.length === 0
                  ? 'When a limited Admin requests permission for a locked action, it will appear here for your approval.'
                  : 'Try clearing your search term.'
              }
              action={
                debouncedSearch.trim() ? (
                  <AdminButton variant="secondary" onClick={() => setSearchInput('')}>
                    Clear search
                  </AdminButton>
                ) : undefined
              }
            />
          ) : (
            <>
              {filteredPending.slice(0, visibleCount).map((reqItem) => {
                const selectedDur = selectedDurations[reqItem.id] || 'once';
                const isBusy = busyId === reqItem.id;
                const permLabel =
                  PERMISSION_LABELS[reqItem.permission as PermissionKey] ||
                  formatAuditActionLabel(reqItem.permission);

                return (
                  <GlassCard
                    key={reqItem.id}
                    padding="md"
                    data-testid={`pending-request-${reqItem.id}`}
                    className="space-y-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <Pill tone="warning">{permLabel}</Pill>
                        <code className="text-[11px] font-mono text-[var(--sa-mu)]">
                          {reqItem.permission}
                        </code>
                      </div>

                      <div className="text-[12.5px] text-[var(--sa-mu)] flex items-center gap-2 flex-wrap">
                        <span>
                          Requester:{' '}
                          <strong className="text-[var(--sa-ink)]">
                            {reqItem.requesterName || reqItem.requesterEmail || reqItem.requesterId}
                          </strong>
                        </span>
                        {reqItem.targetId && (
                          <>
                            <span>·</span>
                            <span>
                              Target:{' '}
                              <code className="font-mono text-[var(--sa-ink)]">
                                {reqItem.targetLabel || reqItem.targetId}
                              </code>
                            </span>
                          </>
                        )}
                        <span>·</span>
                        <span>{new Date(reqItem.createdAt).toLocaleString('en-GB')}</span>
                      </div>

                      <div className="p-3 rounded-2xl bg-[var(--sa-sf)] text-[13px] text-[var(--sa-ink)]">
                        <span className="text-[var(--sa-mu)] font-semibold">Reason: </span>
                        {reqItem.reason}
                      </div>
                    </div>

                    <div className="pt-3 border-t border-[var(--sa-ln)] flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                      <div className="space-y-1.5">
                        <MonoLabel className="block">Grant duration</MonoLabel>
                        <div className="inline-flex items-center gap-1.5 flex-wrap">
                          {DURATION_OPTIONS.map((opt) => (
                            <AdminButton
                              key={opt.value}
                              size="sm"
                              variant={selectedDur === opt.value ? 'primary' : 'ghost'}
                              data-testid={`duration-${reqItem.id}-${opt.value}`}
                              onClick={() =>
                                setSelectedDurations((prev) => ({
                                  ...prev,
                                  [reqItem.id]: opt.value,
                                }))
                              }
                              title={opt.desc}
                            >
                              {opt.label}
                            </AdminButton>
                          ))}
                        </div>
                      </div>

                      <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                        <input
                          type="text"
                          placeholder="Optional denial note…"
                          value={denyNotes[reqItem.id] || ''}
                          onChange={(e) =>
                            setDenyNotes((prev) => ({ ...prev, [reqItem.id]: e.target.value }))
                          }
                          className="min-h-[38px] px-3.5 py-2 rounded-full bg-[var(--sa-sf)] border-0 text-[12.5px] text-[var(--sa-ink)] placeholder:text-[var(--sa-mu)] focus:outline-none focus:ring-2 focus:ring-[var(--sa-a1)]/30"
                        />

                        <div className="flex items-center gap-2">
                          <AdminButton
                            size="sm"
                            variant="danger"
                            disabled={isBusy}
                            data-testid={`deny-request-${reqItem.id}`}
                            onClick={() => void handleDeny(reqItem)}
                          >
                            <XCircle size={13} />
                            <span>Deny</span>
                          </AdminButton>

                          <AdminButton
                            size="sm"
                            variant="accent"
                            disabled={isBusy}
                            data-testid={`approve-request-${reqItem.id}`}
                            onClick={() => void handleApprove(reqItem)}
                          >
                            <CheckCircle2 size={13} />
                            <span>Approve ({selectedDur})</span>
                          </AdminButton>
                        </div>
                      </div>
                    </div>
                  </GlassCard>
                );
              })}

              {filteredPending.length > visibleCount && (
                <div className="pt-2 flex justify-center">
                  <AdminButton
                    variant="secondary"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  >
                    Load more requests ({filteredPending.length - visibleCount} remaining)
                  </AdminButton>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 2: ACTIVE GRANTS */}
      {activeTab === 'grants' && (
        <div className="space-y-2">
          {loading && !hasLoadedOnce ? (
            <SkeletonListRows rows={3} />
          ) : filteredGrants.length === 0 ? (
            <AdminEmptyState
              icon={<KeyRound size={22} />}
              title="No active temporary grants"
              description="Approved one-time or timed permission grants that have not yet expired or been consumed appear here."
            />
          ) : (
            <>
              <div
                className="sa-th"
                style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1.2fr) 100px 150px auto' }}
              >
                <span>Permission</span>
                <span>Admin &amp; Target</span>
                <span>Duration</span>
                <span>Expires</span>
                <span className="text-right">Action</span>
              </div>
              {filteredGrants.slice(0, visibleCount).map((grant) => {
                const grantLabel =
                  PERMISSION_LABELS[grant.permission as PermissionKey] ||
                  formatAuditActionLabel(grant.permission);
                return (
                  <div
                    key={grant.id}
                    data-testid={`active-grant-${grant.id}`}
                    className="sa-row"
                    style={{ gridTemplateColumns: 'minmax(0,1.4fr) minmax(0,1.2fr) 100px 150px auto' }}
                  >
                    <div className="sa-c" data-l="Permission">
                      <Pill tone="success">{grantLabel}</Pill>
                      <small className="font-mono">{grant.permission}</small>
                    </div>
                    <div className="sa-c" data-l="Admin">
                      <b className="font-mono text-[12px] truncate">{grant.userId}</b>
                      {grant.targetId && <small className="font-mono">Target: {grant.targetId}</small>}
                    </div>
                    <div className="sa-c" data-l="Duration">
                      <Pill tone="neutral">{grant.duration}</Pill>
                    </div>
                    <div className="sa-c text-[12px] text-[var(--sa-mu)]" data-l="Expires">
                      {grant.expiresAt ? new Date(grant.expiresAt).toLocaleString('en-GB') : 'Single use'}
                    </div>
                    <div className="sa-c sa-row-actions">
                      <AdminButton
                        size="sm"
                        variant="danger"
                        disabled={busyId === grant.id}
                        data-testid={`revoke-grant-${grant.id}`}
                        onClick={() => setRevokeTarget(grant)}
                      >
                        <Ban size={12} />
                        <span>Revoke</span>
                      </AdminButton>
                    </div>
                  </div>
                );
              })}

              {filteredGrants.length > visibleCount && (
                <div className="pt-2 flex justify-center">
                  <AdminButton
                    variant="secondary"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  >
                    Load more grants ({filteredGrants.length - visibleCount} remaining)
                  </AdminButton>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* TAB 3: HISTORY */}
      {activeTab === 'history' && (
        <div className="space-y-2">
          {loading && !hasLoadedOnce ? (
            <SkeletonListRows rows={3} />
          ) : filteredHistory.length === 0 ? (
            <AdminEmptyState
              icon={<History size={22} />}
              title="No past access decisions"
              description="Approved, denied, or revoked permission requests will be archived here."
            />
          ) : (
            <>
              <div
                className="sa-th"
                style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1.4fr) 110px 150px' }}
              >
                <span>Permission</span>
                <span>Requester &amp; Reason</span>
                <span>Outcome</span>
                <span className="text-right">Decided</span>
              </div>
              {filteredHistory.slice(0, visibleCount).map((item) => {
                const itemLabel =
                  PERMISSION_LABELS[item.permission as PermissionKey] ||
                  formatAuditActionLabel(item.permission);
                return (
                  <div
                    key={item.id}
                    className="sa-row"
                    style={{ gridTemplateColumns: 'minmax(0,1.3fr) minmax(0,1.4fr) 110px 150px' }}
                  >
                    <div className="sa-c" data-l="Permission">
                      <b>{itemLabel}</b>
                      <small className="font-mono">{item.permission}</small>
                    </div>
                    <div className="sa-c" data-l="Requester">
                      <b>{item.requesterName || item.requesterId}</b>
                      <small className="break-words">&ldquo;{item.reason}&rdquo;</small>
                      {item.decisionNote && (
                        <small className="text-[var(--sa-wn)]">Note: {item.decisionNote}</small>
                      )}
                    </div>
                    <div className="sa-c" data-l="Outcome">
                      <Pill
                        tone={
                          item.status === 'approved'
                            ? 'success'
                            : item.status === 'denied' || item.status === 'revoked'
                              ? 'danger'
                              : 'neutral'
                        }
                      >
                        {item.status}
                        {item.duration ? ` (${item.duration})` : ''}
                      </Pill>
                    </div>
                    <div className="sa-c md:text-right text-[12px] text-[var(--sa-mu)]" data-l="Decided">
                      {item.decidedAt
                        ? new Date(item.decidedAt).toLocaleString('en-GB')
                        : new Date(item.createdAt).toLocaleString('en-GB')}
                    </div>
                  </div>
                );
              })}

              {filteredHistory.length > visibleCount && (
                <div className="pt-2 flex justify-center">
                  <AdminButton
                    variant="secondary"
                    onClick={() => setVisibleCount((prev) => prev + PAGE_SIZE)}
                  >
                    Load more history ({filteredHistory.length - visibleCount} remaining)
                  </AdminButton>
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Migration Verification Summary Card */}
      {migratedAdmins.length > 0 && (
        <GlassCard padding="md" className="space-y-3">
          <div className="flex items-center gap-2 text-[13px] font-semibold text-[var(--sa-ok)]">
            <UserCheck size={15} />
            <span>Role migration verified (Existing Admins → Super Admin)</span>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
            {migratedAdmins.map((acc) => (
              <div key={acc.uid} className="p-3 rounded-2xl bg-[var(--sa-sf)] text-[12px] space-y-0.5">
                <div className="font-semibold text-[var(--sa-ink)] truncate">
                  {acc.email || acc.displayName || acc.uid}
                </div>
                <div className="text-[11px] font-mono text-[var(--sa-mu)]">
                  ID: {acc.uid} · <span className="text-[var(--sa-ok)]">{acc.newRole}</span>
                </div>
              </div>
            ))}
          </div>
        </GlassCard>
      )}

      {/* Revoke Grant Confirmation Dialog */}
      <AdminConfirmDialog
        open={Boolean(revokeTarget)}
        onClose={() => setRevokeTarget(null)}
        onConfirm={() => void handleConfirmRevokeGrant()}
        title="Revoke active permission grant?"
        description={
          revokeTarget
            ? `Immediately revoke "${revokeTarget.permission}" for admin ${revokeTarget.userId}? They will lose temporary access right away.`
            : undefined
        }
        confirmLabel="Yes, revoke grant"
        busy={Boolean(busyId)}
        danger
      />
    </section>
  );
};

export default AdminAccessRequestsPage;
