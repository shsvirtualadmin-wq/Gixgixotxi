import React, { useState, useEffect, useCallback } from 'react';
import {
  Check,
  X,
  Clock,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
  ShieldAlert,
  Copy,
} from 'lucide-react';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import {
  fetchNameRequests,
  approveNameRequest,
  rejectNameRequest,
  type NameRequestDoc,
} from '@/services/nameRequestService';
import {
  AdminButton,
  AdminEmptyState,
  AdminSearchFilterBar,
  AdminStatGrid,
  Pill,
  Segmented,
  SkeletonListRows,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';

interface AdminNameRequestsSectionProps {
  adminEmail: string;
  onRequestCountChange?: (pendingCount: number) => void;
}

export const AdminNameRequestsSection: React.FC<AdminNameRequestsSectionProps> = ({
  adminEmail,
  onRequestCountChange,
}) => {
  const { showToast } = useAdminTheme();
  const [requests, setRequests] = useState<NameRequestDoc[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('pending');
  const [search, setSearch] = useState('');
  const [actionInProgress, setActionInProgress] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  const loadRequests = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchNameRequests('all');
      setRequests(data);
      const pendingCount = data.filter((r) => r.status === 'pending').length;
      if (onRequestCountChange) {
        onRequestCountChange(pendingCount);
      }
    } catch (err: any) {
      console.warn('Failed to load name requests:', err);
    } finally {
      setLoading(false);
    }
  }, [onRequestCountChange]);

  useEffect(() => {
    void loadRequests();
  }, [loadRequests]);

  const handleApprove = async (req: NameRequestDoc) => {
    setActionInProgress(req.id);
    setFeedback(null);
    try {
      await approveNameRequest(req.id, req.uid, req.requestedName, adminEmail);
      const msg = `Approved "${req.requestedName}" for student ${req.uid}.`;
      setFeedback({ type: 'success', message: msg });
      showToast(msg);
      await loadRequests();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to approve name request.',
      });
    } finally {
      setActionInProgress(null);
    }
  };

  const handleReject = async (req: NameRequestDoc) => {
    setActionInProgress(req.id);
    setFeedback(null);
    try {
      await rejectNameRequest(req.id, adminEmail);
      const msg = `Rejected name request for "${req.requestedName}".`;
      setFeedback({ type: 'success', message: msg });
      showToast(msg);
      await loadRequests();
    } catch (err: any) {
      setFeedback({
        type: 'error',
        message: err?.message || 'Failed to reject name request.',
      });
    } finally {
      setActionInProgress(null);
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (statusFilter !== 'all' && r.status !== statusFilter) {
      return false;
    }
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchName = (r.requestedName || '').toLowerCase().includes(q);
      const matchEmail = (r.userEmail || '').toLowerCase().includes(q);
      const matchUid = (r.uid || '').toLowerCase().includes(q);
      const matchCurrent = (r.currentDisplayName || '').toLowerCase().includes(q);
      return matchName || matchEmail || matchUid || matchCurrent;
    }
    return true;
  });

  const pendingCount = requests.filter((r) => r.status === 'pending').length;
  const approvedCount = requests.filter((r) => r.status === 'approved').length;
  const rejectedCount = requests.filter((r) => r.status === 'rejected').length;

  const formatDate = (ts: any) => {
    if (!ts) return 'Recent';
    try {
      const d = ts?.toDate ? ts.toDate() : new Date(ts);
      return d.toLocaleDateString([], {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return 'Recent';
    }
  };

  return (
    <div className="flex flex-col gap-5 w-full">
      <AdminStatGrid
        columns={4}
        items={[
          { label: 'Total requests', value: requests.length },
          { label: 'Pending review', value: pendingCount, tone: pendingCount > 0 ? 'warning' : 'default' },
          { label: 'Approved', value: approvedCount, tone: 'success' },
          { label: 'Rejected', value: rejectedCount, tone: rejectedCount > 0 ? 'danger' : 'default' },
        ]}
      />

      {feedback && (
        <div
          className={`p-3.5 rounded-2xl flex items-center justify-between text-[13px] font-semibold ${
            feedback.type === 'success'
              ? 'bg-[var(--sa-okb)] text-[var(--sa-ok)]'
              : 'bg-[var(--sa-bdb)] text-[var(--sa-bd)]'
          }`}
        >
          <div className="flex items-center gap-2">
            {feedback.type === 'success' ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
            <span>{feedback.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setFeedback(null)}
            className="cursor-pointer ml-3 p-1"
            aria-label="Dismiss"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          ariaLabel="Name request status filter"
          value={statusFilter}
          onChange={setStatusFilter}
          options={[
            { value: 'pending', label: `Pending (${pendingCount})`, icon: <Clock size={13} /> },
            { value: 'all', label: `All (${requests.length})` },
            { value: 'approved', label: `Approved (${approvedCount})` },
            { value: 'rejected', label: `Rejected (${rejectedCount})` },
          ]}
        />

        <AdminButton variant="ghost" onClick={() => void loadRequests()} disabled={loading}>
          <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
          <span>Refresh</span>
        </AdminButton>
      </div>

      <AdminSearchFilterBar
        value={search}
        onChange={setSearch}
        placeholder="Search requested name, email, or UID…"
      />

      {/* Requests List */}
      {loading ? (
        <SkeletonListRows rows={4} />
      ) : filteredRequests.length === 0 ? (
        <AdminEmptyState
          icon={<ShieldAlert size={24} />}
          title={statusFilter === 'all' ? 'No name requests' : `No ${statusFilter} name requests`}
          description='When students request reserved display names containing "shs", "boardly", etc., they appear here.'
        />
      ) : (
        <div className="space-y-2">
          <div
            className="sa-th"
            style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1.4fr) 140px 110px auto' }}
          >
            <span>Requested name</span>
            <span>Student</span>
            <span>Submitted</span>
            <span>Status</span>
            <span className="text-right">Actions</span>
          </div>
          {filteredRequests.map((req) => {
            const isPending = req.status === 'pending';
            const isApproved = req.status === 'approved';
            const isRejected = req.status === 'rejected';
            const isProcessing = actionInProgress === req.id;

            return (
              <div
                key={req.id}
                className="sa-row"
                style={{ gridTemplateColumns: 'minmax(0,1.2fr) minmax(0,1.4fr) 140px 110px auto' }}
              >
                <div className="sa-c" data-l="Requested">
                  <b>&ldquo;{req.requestedName}&rdquo;</b>
                </div>

                <div className="sa-c" data-l="Student">
                  <b className="truncate">{req.userEmail || req.currentDisplayName || 'Student'}</b>
                  <small className="font-mono inline-flex items-center gap-1">
                    <span>UID: {req.uid}</span>
                    <button
                      type="button"
                      onClick={() => {
                        void navigator.clipboard.writeText(req.uid);
                        showToast('UID copied');
                      }}
                      className="text-[var(--sa-mu)] hover:text-[var(--sa-ink)] cursor-pointer bg-transparent border-0 p-0"
                      title="Copy UID"
                    >
                      <Copy size={11} />
                    </button>
                  </small>
                </div>

                <div className="sa-c text-[12px] text-[var(--sa-mu)]" data-l="Submitted">
                  {formatDate(req.createdAt)}
                </div>

                <div className="sa-c" data-l="Status">
                  {isPending && <Pill tone="warning">Pending</Pill>}
                  {isApproved && <Pill tone="success">Approved</Pill>}
                  {isRejected && <Pill tone="danger">Rejected</Pill>}
                  {req.reviewedBy && <small>by {req.reviewedBy}</small>}
                </div>

                <div className="sa-c sa-row-actions">
                  {isPending ? (
                    <>
                      <AdminButton
                        size="sm"
                        variant="accent"
                        disabled={isProcessing}
                        onClick={() => void handleApprove(req)}
                        className="relative overflow-hidden"
                      >
                        <Check size={12} />
                        <span>{isProcessing ? 'Approving…' : 'Approve'}</span>
                        {isProcessing && <ButtonLineLoader />}
                      </AdminButton>
                      <AdminButton
                        size="sm"
                        variant="danger"
                        disabled={isProcessing}
                        onClick={() => void handleReject(req)}
                      >
                        <X size={12} />
                        <span>Reject</span>
                      </AdminButton>
                    </>
                  ) : (
                    <span className="text-[12px] text-[var(--sa-mu)]">Reviewed</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
