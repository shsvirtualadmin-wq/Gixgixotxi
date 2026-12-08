import { useState, useEffect, useCallback } from 'react';
import {
  RefreshCw,
  Mail,
  Send,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RotateCcw,
  CalendarClock,
  FileText,
} from 'lucide-react';
import { fetchAuditLogs } from '@/services/adminService';
import {
  fetchAdminEmailLogs,
  retryFailedEmailLog,
  sendAdminSampleTestEmail,
  triggerDailyAdminDigestNow,
  type AdminEmailLogItem,
  type AdminEmailConfigInfo,
} from '@/services/emailNotificationService';
import { useAuth } from '@/contexts/AuthContext';
import type { AuditLog } from '@/types';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import {
  AdminButton,
  AdminEmptyState,
  AdminOverlay,
  AdminPageHeader,
  AdminSearchFilterBar,
  AdminStatGrid,
  GlassCard,
  Pill,
  Segmented,
  SkeletonListRows,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';

export function AdminAuditLogsPage() {
  const { user, isAdmin, profileLoading } = useAuth();
  const { showToast } = useAdminTheme();
  const [activeTab, setActiveTab] = useState<'email_logs' | 'audit_logs'>('email_logs');

  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(true);
  const [search, setSearch] = useState('');
  const [inspectAudit, setInspectAudit] = useState<AuditLog | null>(null);
  const [inspectEmail, setInspectEmail] = useState<AdminEmailLogItem | null>(null);

  const [emailLogs, setEmailLogs] = useState<AdminEmailLogItem[]>([]);
  const [emailConfig, setEmailConfig] = useState<AdminEmailConfigInfo | null>(null);
  const [loadingEmailLogs, setLoadingEmailLogs] = useState(true);
  const [emailFilter, setEmailFilter] = useState<'all' | 'sent' | 'failed'>('all');
  const [retryingLogId, setRetryingLogId] = useState<string | null>(null);
  const [sendingTestEmail, setSendingTestEmail] = useState(false);
  const [sendingDigest, setSendingDigest] = useState(false);
  const [bannerNotice, setBannerNotice] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const loadAuditData = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const data = await fetchAuditLogs(120);
      setLogs(data);
    } catch (err) {
      console.error('[AdminAuditLogsPage] Failed to load audit logs:', err);
      setBannerNotice({
        type: 'error',
        text: 'Could not load system audit logs. Click Refresh to retry.',
      });
    } finally {
      setLoadingAudit(false);
    }
  }, []);

  const loadEmailLogsData = useCallback(async () => {
    setLoadingEmailLogs(true);
    try {
      const res = await fetchAdminEmailLogs();
      if (res.config) {
        setEmailConfig(res.config);
      }
      setEmailLogs(res.logs || []);
    } catch (err) {
      console.error('[AdminAuditLogsPage] Failed to load email logs:', err);
      setBannerNotice({
        type: 'error',
        text: 'Could not load email logs. Click Refresh to retry.',
      });
    } finally {
      setLoadingEmailLogs(false);
    }
  }, []);

  useEffect(() => {
    if (!profileLoading && user && isAdmin) {
      void loadEmailLogsData();
      void loadAuditData();
    }
  }, [profileLoading, user, isAdmin, loadEmailLogsData, loadAuditData]);

  const handleSendTestEmail = async () => {
    setSendingTestEmail(true);
    setBannerNotice(null);
    try {
      const res = await sendAdminSampleTestEmail();
      if (res.ok) {
        const msg = `Sample test email dispatched via Resend (${res.messageId || 'OK'}).`;
        setBannerNotice({ type: 'success', text: msg });
        showToast(msg);
      } else {
        setBannerNotice({
          type: 'error',
          text: res.error || 'Failed to send sample test email.',
        });
      }
      await loadEmailLogsData();
    } finally {
      setSendingTestEmail(false);
    }
  };

  const handleSendDailyDigest = async () => {
    setSendingDigest(true);
    setBannerNotice(null);
    try {
      const res = await triggerDailyAdminDigestNow();
      if (res.ok) {
        const msg = 'Daily Admin Digest dispatched to ADMIN_EMAILS.';
        setBannerNotice({ type: 'success', text: msg });
        showToast(msg);
      } else {
        setBannerNotice({
          type: 'error',
          text: res.error || 'Could not dispatch daily digest.',
        });
      }
      await loadEmailLogsData();
    } finally {
      setSendingDigest(false);
    }
  };

  const handleRetryEmail = async (logId: string) => {
    setRetryingLogId(logId);
    setBannerNotice(null);
    try {
      const res = await retryFailedEmailLog(logId);
      if (res.ok) {
        setBannerNotice({
          type: 'success',
          text: 'Email resent successfully via Resend API.',
        });
        showToast('Email resent');
      } else {
        setBannerNotice({
          type: 'error',
          text: res.error || 'Retry failed.',
        });
      }
      await loadEmailLogsData();
    } finally {
      setRetryingLogId(null);
    }
  };

  const filteredAuditLogs = logs.filter((log) => {
    if (!search.trim()) return true;
    const st = search.toLowerCase();
    return (
      log.action.toLowerCase().includes(st) ||
      log.adminEmail.toLowerCase().includes(st) ||
      (log.targetEmail && log.targetEmail.toLowerCase().includes(st)) ||
      (log.targetUid && log.targetUid.toLowerCase().includes(st))
    );
  });

  const filteredEmailLogs = emailLogs.filter((item) => {
    if (emailFilter !== 'all' && item.status !== emailFilter) return false;
    if (!search.trim()) return true;
    const st = search.toLowerCase();
    return (
      item.eventType.toLowerCase().includes(st) ||
      item.subject.toLowerCase().includes(st) ||
      item.recipientMasked.toLowerCase().includes(st) ||
      item.recipientHash.toLowerCase().includes(st)
    );
  });

  const formatLogTime = (log: AuditLog): string => {
    if (!log.timestamp) return 'Just now';
    try {
      if ('toDate' in log.timestamp && typeof log.timestamp.toDate === 'function') {
        const d = log.timestamp.toDate();
        return d.toLocaleDateString([], {
          year: 'numeric',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        });
      }
    } catch {
      // ignore
    }
    return 'Recently';
  };

  const formatIsoTimePkt = (iso: string): string => {
    try {
      const d = new Date(iso);
      return (
        d.toLocaleString('en-US', {
          timeZone: 'Asia/Karachi',
          month: 'short',
          day: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
        }) + ' PKT'
      );
    } catch {
      return iso;
    }
  };

  const sentCount = emailLogs.filter((e) => e.status === 'sent').length;
  const failedCount = emailLogs.filter((e) => e.status === 'failed').length;

  return (
    <section data-admin-page="audit-logs" className="flex flex-col gap-5 w-full max-w-full pb-16">
      <AdminPageHeader
        title="Audit & email logs"
        subtitle="Monitor Resend transactional email deliveries, retry failed dispatches, and inspect immutable system audit logs."
        actions={
          <>
            <AdminButton
              variant="accent"
              onClick={() => void handleSendTestEmail()}
              disabled={sendingTestEmail}
              className="relative overflow-hidden"
            >
              <Send size={14} />
              <span>{sendingTestEmail ? 'Sending…' : 'Send test email'}</span>
              {sendingTestEmail && <ButtonLineLoader />}
            </AdminButton>

            <AdminButton
              variant="secondary"
              onClick={() => void handleSendDailyDigest()}
              disabled={sendingDigest}
              className="relative overflow-hidden"
            >
              <CalendarClock size={14} />
              <span>{sendingDigest ? 'Sending…' : 'Daily digest'}</span>
              {sendingDigest && <ButtonLineLoader />}
            </AdminButton>

            <AdminButton
              variant="ghost"
              onClick={() => {
                void loadEmailLogsData();
                void loadAuditData();
              }}
              disabled={loadingAudit || loadingEmailLogs}
            >
              <RefreshCw
                size={14}
                className={loadingAudit || loadingEmailLogs ? 'animate-spin' : ''}
              />
              <span>Refresh</span>
            </AdminButton>
          </>
        }
      />

      <AdminStatGrid
        columns={4}
        items={[
          { label: 'Email deliveries', value: loadingEmailLogs && emailLogs.length === 0 ? '—' : emailLogs.length },
          { label: 'Sent', value: loadingEmailLogs && emailLogs.length === 0 ? '—' : sentCount, tone: 'success' },
          {
            label: 'Failed',
            value: loadingEmailLogs && emailLogs.length === 0 ? '—' : failedCount,
            tone: failedCount > 0 ? 'danger' : 'default',
          },
          { label: 'Audit events', value: loadingAudit && logs.length === 0 ? '—' : logs.length },
        ]}
      />

      {bannerNotice && (
        <div
          className={`p-3.5 rounded-2xl text-[13px] font-semibold flex items-center gap-2.5 ${
            bannerNotice.type === 'success'
              ? 'bg-[var(--sa-okb)] text-[var(--sa-ok)]'
              : 'bg-[var(--sa-bdb)] text-[var(--sa-bd)]'
          }`}
        >
          {bannerNotice.type === 'success' ? (
            <CheckCircle2 size={16} className="shrink-0" />
          ) : (
            <AlertCircle size={16} className="shrink-0" />
          )}
          <span className="break-words">{bannerNotice.text}</span>
        </div>
      )}

      {/* Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Log sections"
          value={activeTab}
          onChange={setActiveTab}
          options={[
            {
              value: 'email_logs',
              label: `Email logs (${loadingEmailLogs && emailLogs.length === 0 ? '—' : emailLogs.length})`,
              icon: <Mail size={13} />,
            },
            {
              value: 'audit_logs',
              label: `System audit (${loadingAudit && logs.length === 0 ? '—' : logs.length})`,
              icon: <FileText size={13} />,
            },
          ]}
        />

        {activeTab === 'email_logs' && (
          <Segmented
            ariaLabel="Email status filter"
            value={emailFilter}
            onChange={setEmailFilter}
            options={[
              { value: 'all', label: 'All' },
              { value: 'sent', label: 'Sent' },
              { value: 'failed', label: 'Failed' },
            ]}
          />
        )}
      </div>

      {activeTab === 'email_logs' && emailConfig && (
        <GlassCard padding="sm" className="flex flex-wrap items-center justify-between gap-3 text-[12px] font-mono">
          <div className="flex items-center gap-2">
            <Pill tone={emailConfig.hasResendKey ? 'success' : 'warning'}>
              Resend: {emailConfig.hasResendKey ? 'Configured' : 'Missing API key'}
            </Pill>
          </div>
          <div className="text-[var(--sa-mu)]">
            From: <span className="text-[var(--sa-ink)] font-semibold">{emailConfig.emailFrom}</span>
          </div>
          <div className="text-[var(--sa-mu)] truncate max-w-full">
            Admins: <span className="text-[var(--sa-ink)] font-semibold">{emailConfig.adminEmails.join(', ')}</span>
          </div>
        </GlassCard>
      )}

      <AdminSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder={
          activeTab === 'email_logs'
            ? 'Search email logs by event, subject, or recipient…'
            : 'Search audit logs by action, admin, or target email…'
        }
      />

      {/* Tab 1: Email Logs */}
      {activeTab === 'email_logs' && (
        <div className="space-y-2">
          {loadingEmailLogs ? (
            <SkeletonListRows rows={4} />
          ) : filteredEmailLogs.length === 0 ? (
            <AdminEmptyState
              icon={<Mail size={24} />}
              title="No email logs found"
              description="Send a test email above to verify Resend delivery, or adjust your search filter."
            />
          ) : (
            <>
              <div
                className="sa-th"
                style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1.2fr) 90px 140px auto' }}
              >
                <span>Subject &amp; Event</span>
                <span>Recipient</span>
                <span>Status</span>
                <span>Sent at</span>
                <span className="text-right">Action</span>
              </div>
              {filteredEmailLogs.map((item) => {
                const isSent = item.status === 'sent';
                const isFailed = item.status === 'failed';
                return (
                  <div
                    key={item.id}
                    className="sa-row"
                    style={{ gridTemplateColumns: 'minmax(0,1.6fr) minmax(0,1.2fr) 90px 140px auto' }}
                  >
                    <div className="sa-c" data-l="Subject">
                      <b className="truncate">{item.subject}</b>
                      <small className="font-mono">{item.eventType}</small>
                      {item.error && (
                        <small className="text-[var(--sa-bd)] font-mono break-words">{item.error}</small>
                      )}
                    </div>
                    <div className="sa-c" data-l="Recipient">
                      <span className="font-mono text-[12px] text-[var(--sa-ink)] truncate">
                        {item.recipientMasked}
                      </span>
                      <small>{item.recipientRole} · #{item.recipientHash}</small>
                    </div>
                    <div className="sa-c" data-l="Status">
                      <Pill tone={isSent ? 'success' : isFailed ? 'danger' : 'warning'}>
                        {isSent ? <CheckCircle2 size={11} /> : <XCircle size={11} />}
                        <span>{item.status}</span>
                      </Pill>
                    </div>
                    <div className="sa-c text-[12px] text-[var(--sa-mu)]" data-l="Sent at">
                      {formatIsoTimePkt(item.createdAt)}
                    </div>
                    <div className="sa-c sa-row-actions">
                      <AdminButton size="sm" variant="ghost" onClick={() => setInspectEmail(item)}>
                        Details
                      </AdminButton>
                      {isFailed && (
                        <AdminButton
                          size="sm"
                          variant="accent"
                          disabled={retryingLogId === item.id}
                          onClick={() => void handleRetryEmail(item.id)}
                          className="relative overflow-hidden"
                        >
                          <RotateCcw size={12} />
                          <span>{retryingLogId === item.id ? 'Resending…' : 'Resend'}</span>
                          {retryingLogId === item.id && <ButtonLineLoader />}
                        </AdminButton>
                      )}
                    </div>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {/* Tab 2: System Audit Logs */}
      {activeTab === 'audit_logs' && (
        <div className="space-y-2">
          {loadingAudit ? (
            <SkeletonListRows rows={5} />
          ) : filteredAuditLogs.length === 0 ? (
            <AdminEmptyState
              icon={<FileText size={24} />}
              title="No audit logs found"
              description="No immutable audit entries match your current search."
            />
          ) : (
            <>
              <div
                className="sa-th"
                style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1.2fr) minmax(0,1.2fr) 150px auto' }}
              >
                <span>Action</span>
                <span>Admin</span>
                <span>Target</span>
                <span>When</span>
                <span className="text-right">Details</span>
              </div>
              {filteredAuditLogs.map((log) => (
                <div
                  key={log.id}
                  className="sa-row"
                  style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1.2fr) minmax(0,1.2fr) 150px auto' }}
                >
                  <div className="sa-c" data-l="Action">
                    <Pill tone="neutral">{log.action}</Pill>
                  </div>
                  <div className="sa-c" data-l="Admin">
                    <b className="truncate">{log.adminEmail}</b>
                  </div>
                  <div className="sa-c" data-l="Target">
                    <span className="text-[12.5px] text-[var(--sa-mu)] truncate">
                      {log.targetEmail || log.targetUid || '—'}
                    </span>
                  </div>
                  <div className="sa-c text-[12px] text-[var(--sa-mu)]" data-l="When">
                    {formatLogTime(log)}
                  </div>
                  <div className="sa-c sa-row-actions">
                    <AdminButton size="sm" variant="ghost" onClick={() => setInspectAudit(log)}>
                      Details
                    </AdminButton>
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      )}

      {/* Audit Log Details Modal */}
      <AdminOverlay
        open={Boolean(inspectAudit)}
        onClose={() => setInspectAudit(null)}
        title="Audit log details"
        subtitle={inspectAudit?.action}
        maxWidthClass="max-w-lg"
        footer={
          <AdminButton variant="secondary" onClick={() => setInspectAudit(null)}>
            Close
          </AdminButton>
        }
      >
        {inspectAudit && (
          <div className="space-y-3">
            <div className="sa-kv">
              <span>Action</span>
              <b>{inspectAudit.action}</b>
            </div>
            <div className="sa-kv">
              <span>Admin</span>
              <b>{inspectAudit.adminEmail}</b>
            </div>
            <div className="sa-kv">
              <span>Target</span>
              <b>{inspectAudit.targetEmail || inspectAudit.targetUid || '—'}</b>
            </div>
            <div className="sa-kv">
              <span>Recorded</span>
              <b>{formatLogTime(inspectAudit)}</b>
            </div>
            {inspectAudit.details && Object.keys(inspectAudit.details).length > 0 && (
              <div className="pt-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--sa-mu)] mb-1.5">
                  Payload parameters
                </div>
                <pre className="p-3 rounded-2xl bg-[var(--sa-sf)] text-[12px] font-mono text-[var(--sa-ink)] whitespace-pre-wrap break-words overflow-x-auto max-h-64">
                  {typeof inspectAudit.details === 'string'
                    ? inspectAudit.details
                    : JSON.stringify(inspectAudit.details, null, 2)}
                </pre>
              </div>
            )}
          </div>
        )}
      </AdminOverlay>

      {/* Email Log Details Modal */}
      <AdminOverlay
        open={Boolean(inspectEmail)}
        onClose={() => setInspectEmail(null)}
        title="Email delivery details"
        subtitle={inspectEmail?.eventType}
        maxWidthClass="max-w-lg"
        footer={
          <>
            {inspectEmail?.status === 'failed' && (
              <AdminButton
                variant="accent"
                disabled={retryingLogId === inspectEmail.id}
                onClick={() => {
                  void handleRetryEmail(inspectEmail.id);
                  setInspectEmail(null);
                }}
              >
                <RotateCcw size={13} />
                <span>Resend</span>
              </AdminButton>
            )}
            <AdminButton variant="secondary" onClick={() => setInspectEmail(null)}>
              Close
            </AdminButton>
          </>
        }
      >
        {inspectEmail && (
          <div className="space-y-1">
            <div className="sa-kv">
              <span>Subject</span>
              <b className="break-words">{inspectEmail.subject}</b>
            </div>
            <div className="sa-kv">
              <span>Status</span>
              <Pill tone={inspectEmail.status === 'sent' ? 'success' : 'danger'}>
                {inspectEmail.status}
              </Pill>
            </div>
            <div className="sa-kv">
              <span>Recipient</span>
              <b className="font-mono">{inspectEmail.recipientMasked}</b>
            </div>
            <div className="sa-kv">
              <span>Role</span>
              <b>{inspectEmail.recipientRole}</b>
            </div>
            <div className="sa-kv">
              <span>Sent at</span>
              <b>{formatIsoTimePkt(inspectEmail.createdAt)}</b>
            </div>
            {inspectEmail.resendMessageId && (
              <div className="sa-kv">
                <span>Resend ID</span>
                <b className="font-mono text-[12px]">{inspectEmail.resendMessageId}</b>
              </div>
            )}
            <div className="sa-kv">
              <span>Idempotency key</span>
              <b className="font-mono text-[12px] break-all">{inspectEmail.idempotencyKey}</b>
            </div>
            {inspectEmail.error && (
              <div className="mt-3 p-3 rounded-2xl bg-[var(--sa-bdb)] text-[var(--sa-bd)] text-[12px] font-mono break-words">
                {inspectEmail.error}
              </div>
            )}
          </div>
        )}
      </AdminOverlay>
    </section>
  );
}

export default AdminAuditLogsPage;
