import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, BrainCircuit, LockKeyhole, RefreshCw } from 'lucide-react';
import { useAuth } from '@/contexts/AuthContext';
import { AdminButton, AdminPageHeader, GlassCard, Pill } from '@/components/admin/AdminGlassPrimitives';
import { assistants, isAssistantId, type AssistantId } from '@/lib/boardlyIntelligence/assistants';
import {
  IntelligenceAccessError, requestIntelligenceAccess, type IntelligenceAccess,
} from '@/lib/boardlyIntelligence/accessClient';

const KnowledgeReviewPanel = lazy(() => import('@/components/intelligence/KnowledgeReviewPanel'));
const ids = Object.keys(assistants).filter(isAssistantId);
type Change = { enabled?: boolean; assistants?: Partial<Record<AssistantId, boolean>> };

export function AdminIntelligencePage() {
  const { user, isAdmin, isSuperAdmin, isSessionVerified, isGuest, tokenClaims, authStatus } = useAuth();
  const ready = !!user && !isGuest && authStatus === 'authenticated' && tokenClaims.verified &&
    isSessionVerified && (isAdmin || isSuperAdmin);
  return ready ? <Management key={user.uid} user={user} /> :
    <section className="sa-pg"><AdminPageHeader title="Boardly Intelligence" subtitle="A verified administrator session is required." /></section>;
}

function Management({ user }: { user: { getIdToken: () => Promise<string> } }) {
  const [data, setData] = useState<IntelligenceAccess | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [device, setDevice] = useState('Not checked');
  const [reviewOpen, setReviewOpen] = useState(false);
  const pending = useRef<AbortController | null>(null);

  const run = useCallback(async (change?: Change, revision?: number) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    const timeout = window.setTimeout(() => controller.abort(), 12000);
    setBusy(true);
    setNotice('');
    setError('');
    try {
      const next = await requestIntelligenceAccess(user, controller.signal,
        change && revision !== undefined ? { ...change, revision } : undefined);
      if (pending.current !== controller || controller.signal.aborted) return;
      setData(next);
      if (change) setNotice('Saved on the server.');
    } catch (err) {
      if (pending.current !== controller) return;
      if (err instanceof IntelligenceAccessError && [401,403,409].includes(err.status)) setData(null);
      setError(err instanceof IntelligenceAccessError ? err.message : 'The settings request could not be verified. Reload before retrying.');
    } finally {
      window.clearTimeout(timeout);
      if (pending.current === controller) { pending.current = null; setBusy(false); }
    }
  }, [user]);

  useEffect(() => {
    void run();
    return () => { pending.current?.abort(); pending.current = null; };
  }, [run]);

  const canWrite = data?.canManage === true && !busy && !error;
  const active = data?.config.enabled === true && data.enabledAssistants.length > 0;
  const checkDevice = async () => {
    setDevice('Checking browser…');
    try {
      const { probeBrowser } = await import('@/lib/boardlyIntelligence/engine');
      const result = await probeBrowser();
      setDevice(result.supported ? 'WebGPU is available. Model initialization still needs to be tested.' : result.reason ?? 'Local inference is not supported in this browser.');
    } catch {
      setDevice('This browser could not complete the compatibility check.');
    }
  };

  return <section className="sa-pg" aria-busy={busy}>
    <AdminPageHeader title="Boardly Intelligence" subtitle="Admin-only testing for the six browser-based assistants." actions={
      <AdminButton variant="secondary" disabled={busy} onClick={() => void run()}><RefreshCw size={15} /> Reload saved settings</AdminButton>
    } />
    {error && <div className="ag-flat-card p-4" role="alert">{error}</div>}
    {notice && <p className="text-sm" role="status">{notice}</p>}
    <GlassCard padding="md" className="space-y-3">
      <h2 className="font-semibold text-lg flex items-center gap-2"><BrainCircuit size={20} aria-hidden="true" /> Private test controls</h2>
      {!data ? <p>{busy ? 'Loading saved settings…' : 'Saved settings unavailable.'}</p> : <>
        {!data.canManage && <p className="text-sm">Only a superadmin can change these settings.</p>}
        <SwitchRow label="Enable private testing" checked={data.config.enabled} disabled={!canWrite}
          onChange={() => void run({ enabled: !data.config.enabled }, data.config.revision)} />
        <div className="grid gap-2 sm:grid-cols-2">
          {ids.map(id => <SwitchRow key={id} label={assistants[id].name} description={assistants[id].specialty}
            checked={data.config.assistants[id]} disabled={!canWrite}
            onChange={() => void run({ assistants: { [id]: !data.config.assistants[id] } }, data.config.revision)} />)}
        </div>
        <p className="text-sm text-[var(--sa-mu)]">Revision {data.config.revision}. Assistant switches are saved even while the master switch is off.</p>
        {active && <Link to="/intelligence" className="sa-bt sa-pr inline-flex">Open private lab <ArrowUpRight size={16} aria-hidden="true" /></Link>}
      </>}
    </GlassCard>
    <GlassCard padding="md" className="space-y-3">
      <h2 className="font-semibold text-lg flex items-center gap-2"><LockKeyhole size={19} aria-hidden="true" /> Release and data policy</h2>
      <SwitchRow label="Public release" checked={false} disabled description="Locked off. Students and guests see Coming Soon." />
      <SwitchRow label="Collect student learning data" checked={false} disabled description="Locked off during development. No model training or shared conversation collection." />
      <p className="text-sm text-[var(--sa-mu)]">Private chats are not sent to Cloudflare. Shared references must be submitted separately and approved by a superadmin.</p>
    </GlassCard>
    {data && <GlassCard padding="md" className="space-y-3">
      <h2 className="font-semibold text-lg">Shared knowledge review</h2>
      <p className="text-sm text-[var(--sa-mu)]">Review source-backed reference notes without importing any conversation history.</p>
      <AdminButton variant="secondary" aria-expanded={reviewOpen} onClick={() => setReviewOpen(open => !open)}>
        {reviewOpen ? 'Close knowledge review' : 'Open knowledge review'}
      </AdminButton>
      {reviewOpen && <Suspense fallback={<p role="status">Opening review tools…</p>}><KnowledgeReviewPanel user={user} /></Suspense>}
    </GlassCard>}
    <GlassCard padding="md" className="space-y-3">
      <h2 className="font-semibold text-lg">Model and device diagnostics</h2>
      <p className="text-sm text-[var(--sa-mu)]">Choose a local model in the lab. No model is downloaded on this settings page.</p>
      <p role="status" className="text-sm">{device}</p>
      <AdminButton variant="secondary" disabled={device === 'Checking browser…'} onClick={() => void checkDevice()}>Check this browser</AdminButton>
    </GlassCard>
  </section>;
}

function SwitchRow({ label, description, checked, disabled, onChange }: {
  label: string; description?: string; checked: boolean; disabled: boolean; onChange?: () => void;
}) {
  return <div className="ag-flat-card flex min-w-0 items-center justify-between gap-2 p-3">
    <div className="min-w-0">
      <div className="font-semibold">{label}</div>
      {description && <div className="text-sm text-[var(--sa-mu)]">{description}</div>}
    </div>
    <div className="flex shrink-0 items-center gap-2">
      <Pill tone={checked ? 'success' : 'neutral'}>{checked ? 'On' : 'Off'}</Pill>
      <button type="button" className="sa-swc" role="switch" aria-label={label} aria-checked={checked}
        disabled={disabled} onClick={onChange} />
    </div>
  </div>;
}
