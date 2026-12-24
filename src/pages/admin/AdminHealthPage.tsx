import { api } from '@/lib/api';
import { useAuth } from '@/contexts/AuthContext';
import { useState, useEffect, useCallback, useRef } from 'react';
import { Play, Copy, Check, Shield, Layers, Loader2 } from 'lucide-react';
import { ButtonLineLoader } from '@/components/ui/LineLoader';
import { resolveEffectivePlan, type PlanResolverInput } from '@/hooks/useEffectivePlan';
import {
  startTestSessionWithLimit,
  cleanupHealthcheckDailyUsage,
  DailyTestLimitError,
  FREE_DAILY_TESTS,
} from '@/services/testLimits';
import { doc, getDoc } from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import { getPKTDateKey } from '@/hooks/usePKTDate';
import {
  fetchLiveQuestionBankStats,
  formatSafeLastImport,
} from '@/services/universityMcqService';
import {
  AdminButton,
  AdminPageHeader,
  AdminStatGrid,
  DotHeading,
  GlassCard,
  Pill,
} from '@/components/admin/AdminGlassPrimitives';
import { useAdminTheme } from '@/components/admin/AdminThemeContext';

export type HealthStatus = 'PENDING' | 'RUNNING' | 'PASS' | 'WARN' | 'FAIL';

export interface HealthCheckItem {
  id: string;
  category: 'plan_resolver' | 'test_limits';
  title: string;
  status: HealthStatus;
  timeMs: number;
  message: string;
  details?: string;
}

interface PlanTestCase {
  id: string;
  title: string;
  buildInput: () => PlanResolverInput;
  expected: (res: ReturnType<typeof resolveEffectivePlan>) => { ok: boolean; message: string };
}

const PLAN_RESOLVER_TESTS: PlanTestCase[] = [
  {
    id: 'plan_superadmin',
    title: 'Superadmin Claim',
    buildInput: () => ({
      email: 'shsvirtualadmin@gmail.com',
      role: 'superadmin',
      isSuperAdminClaim: true,
    }),
    expected: (r) => ({
      ok:
        r.isSuperAdmin &&
        r.isMax &&
        r.isPlus &&
        r.isPro &&
        r.plan === 'max' &&
        r.planLabel === 'Boardly Max' &&
        r.source === 'superadmin',
      message:
        'Superadmin claim resolved immediately to Boardly Max with source superadmin.',
    }),
  },
  {
    id: 'plan_free',
    title: 'Free Student',
    buildInput: () => ({ email: 'student@boardly.cfd', role: 'student', plan: 'free' }),
    expected: (r) => ({
      ok: !r.isPro && !r.isPlus && !r.isMax && r.plan === 'free' && r.source === 'none',
      message: 'Free student account correctly defaults to Free tier.',
    }),
  },
  {
    id: 'plan_pro_active',
    title: 'Active Personal Plus',
    buildInput: () => ({
      email: 'paying@boardly.cfd',
      role: 'student',
      plan: 'pro',
      isPro: true,
      proUntil: Date.now() + 86400000,
    }),
    expected: (r) => ({
      ok:
        r.isPro &&
        !r.isPlus &&
        !r.isMax &&
        r.plan === 'pro' &&
        r.planLabel === 'Boardly Plus' &&
        r.source === 'personal',
      message: 'Active personal Plus subscription resolved to Boardly Plus access.',
    }),
  },
  {
    id: 'plan_plus_active',
    title: 'Active Personal Pro',
    buildInput: () => ({
      email: 'plusmember@boardly.cfd',
      role: 'student',
      plan: 'plus',
      isPlus: true,
      plusUntil: Date.now() + 86400000,
    }),
    expected: (r) => ({
      ok:
        r.isPro &&
        r.isPlus &&
        !r.isMax &&
        r.plan === 'plus' &&
        r.planLabel === 'Boardly Pro' &&
        r.source === 'personal',
      message: 'Active personal Pro subscription resolved to Boardly Pro access.',
    }),
  },
  {
    id: 'plan_max_active',
    title: 'Active Personal Max',
    buildInput: () => ({
      email: 'maxmember@boardly.cfd',
      role: 'student',
      plan: 'max',
      isMax: true,
      maxUntil: Date.now() + 86400000,
    }),
    expected: (r) => ({
      ok:
        r.isPro &&
        r.isPlus &&
        r.isMax &&
        r.plan === 'max' &&
        r.planLabel === 'Boardly Max' &&
        r.source === 'personal',
      message: 'Active personal Max subscription resolved to Boardly Max access.',
    }),
  },
  {
    id: 'plan_pro_expired',
    title: 'Expired Personal Plus',
    buildInput: () => ({
      email: 'expired@boardly.cfd',
      role: 'student',
      plan: 'pro',
      isPremium: true,
      planExpiresAt: Date.now() - 86400000,
    }),
    expected: (r) => ({
      ok: !r.isPro && !r.isPlus && !r.isMax && r.plan === 'free',
      message: 'Expired Plus account correctly downgraded to Free tier.',
    }),
  },
  {
    id: 'plan_max_expired',
    title: 'Expired Personal Max',
    buildInput: () => ({
      email: 'expiredmax@boardly.cfd',
      role: 'student',
      plan: 'max',
      isMax: true,
      maxUntil: Date.now() - 86400000,
    }),
    expected: (r) => ({
      ok: !r.isPro && !r.isPlus && !r.isMax && r.plan === 'free',
      message: 'Expired Max account correctly downgraded to Free tier.',
    }),
  },
];

const TOTAL_PLANNED_CHECKS = PLAN_RESOLVER_TESTS.length + 2;

function formatElapsed(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '0ms';
  if (ms < 1000) {
    const rounded = ms < 10 ? Math.round(ms * 10) / 10 : Math.round(ms);
    return `${rounded}ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)}s`;
  }
  const mins = Math.floor(ms / 60_000);
  const secs = Math.floor((ms % 60_000) / 1000);
  return `${mins}m ${secs}s`;
}

function withStepTimeout<T>(promise: Promise<T>, ms: number, stepLabel: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${stepLabel} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function renderStatusPill(status: HealthStatus) {
  if (status === 'RUNNING') {
    return (
      <Pill tone="warning">
        <Loader2 size={11} className="animate-spin shrink-0" />
        <span>Running</span>
      </Pill>
    );
  }
  if (status === 'PENDING') {
    return <Pill tone="neutral">Queued</Pill>;
  }
  if (status === 'WARN') {
    return <Pill tone="warning">Warn</Pill>;
  }
  if (status === 'PASS') {
    return <Pill tone="success">Pass</Pill>;
  }
  return <Pill tone="danger">Fail</Pill>;
}

export function AdminHealthPage() {
  const { showToast } = useAdminTheme();
  const { isSuperAdmin } = useAuth();
  const authOnly = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('authOnly') === '1';
  const mcqOnly = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mcqOnly') === '1';
  const [tidbState,setTidbState]=useState<'idle'|'checking'|'passed'|'failed'>('idle');
  const [tidbDiagnostic,setTidbDiagnostic]=useState('');
  const runTidbProbe=async()=>{
    if(!isSuperAdmin||tidbState==='checking')return;
    setTidbState('checking');setTidbDiagnostic('');
    try{const r=await api.post<{ok:boolean;gate:string;rollbackVerified:boolean;empty:boolean}>('/api/admin/tidb-storage-probe',{}, {requireAuth:true,silentErrorToast:true});setTidbState(r.ok&&r.gate==='staging'&&r.rollbackVerified&&r.empty?'passed':'failed')}catch(error){
      const d=(error as {data?:{phase?:unknown;status?:unknown;providerHttpStatus?:unknown}})?.data;
      const phases=['configuration','reader_gate','reader_insert','writer_gate','store_gate','writer_rollback','final_count','provider_preflight','admin_session','firebase_account','admin_verification'];
      const statuses=['gate_closed','missing_config','invalid_binding','provider_http','sql_error','unexpected_permission','not_staging','rollback_unverified','not_empty','transport_error','transport_timeout','unavailable','permission_denied','not_verified'];
      if(typeof d?.phase==='string'&&phases.includes(d.phase)&&typeof d?.status==='string'&&statuses.includes(d.status))setTidbDiagnostic(d.phase+' / '+d.status+(typeof d.providerHttpStatus==='number'&&Number.isInteger(d.providerHttpStatus)&&d.providerHttpStatus>=400&&d.providerHttpStatus<=599?' / HTTP '+d.providerHttpStatus:''));
      setTidbState('failed');
    }
  };
  const [appwriteState,setAppwriteState]=useState<'idle'|'checking'|'passed'|'failed'>('idle');
  const [appwriteDiagnostic,setAppwriteDiagnostic]=useState('');
  const runAppwriteProbe=async()=>{
    if(!isSuperAdmin||appwriteState==='checking')return;
    setAppwriteState('checking');
    setAppwriteDiagnostic('');
    try {
      const result=await api.post<{ok:boolean;gate:string;rollbackVerified:boolean;empty:boolean}>('/api/admin/appwrite-storage-probe',{}, {requireAuth:true,silentErrorToast:true});
      setAppwriteState(result.ok&&result.gate==='staging'&&result.rollbackVerified&&result.empty?'passed':'failed');
    }catch(error){
      const d=(error as {data?:{phase?:unknown;status?:unknown;providerHttpStatus?:unknown}})?.data;
      const phases=['configuration','initial_count','initial_group','reader_create','reader_stage','reader_rollback','writer_create','writer_stage','writer_rollback','final_count','final_group','synthetic_fixture','admin_session','firebase_account','admin_verification'];
      const statuses=['missing_config','gate_closed','same_credentials','permission_denied','provider_http','malformed_response','not_empty','unexpected_permission','network_or_runtime','invalid_header','runtime_invocation','transport_timeout','transport_redirect','transport_type_error','transport_error','unavailable'];
      if(typeof d?.phase==='string'&&phases.includes(d.phase)&&typeof d?.status==='string'&&statuses.includes(d.status))setAppwriteDiagnostic(d.phase+' / '+d.status+(typeof d.providerHttpStatus==='number'&&Number.isInteger(d.providerHttpStatus)&&d.providerHttpStatus>=400&&d.providerHttpStatus<=599?' / HTTP '+d.providerHttpStatus:''));
      setAppwriteState('failed');
    }
  };
  const [probeState, setProbeState] = useState<'idle'|'checking'|'passed'|'failed'>('idle');
  const runAuthProbe = async () => {
    if (!isSuperAdmin || probeState === 'checking') return;
    setProbeState('checking');
    try {
      const result = await api.post<{ok:boolean;gate:string;protectedTables:number;fixtureHidden:boolean;insertDenied:boolean;routing:string}>('/api/admin/auth-storage-probe', {}, {requireAuth:true,silentErrorToast:true});
      setProbeState(result.ok && result.gate==='staging' && result.protectedTables===26 && result.fixtureHidden && result.insertDenied && result.routing==='D1' ? 'passed':'failed');
    } catch { setProbeState('failed'); }
  };
  const [results, setResults] = useState<HealthCheckItem[]>([]);
  const [running, setRunning] = useState(false);
  const [copied, setCopied] = useState(false);
  const [totalTimeMs, setTotalTimeMs] = useState(0);

  const activeRunIdRef = useRef(0);
  const elapsedTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const stopElapsedTimer = useCallback(() => {
    if (elapsedTimerRef.current) {
      clearInterval(elapsedTimerRef.current);
      elapsedTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      activeRunIdRef.current += 1;
      stopElapsedTimer();
    };
  }, [stopElapsedTimer]);

  const runAllChecks = useCallback(async () => {
    const runId = ++activeRunIdRef.current;
    const isStale = () => activeRunIdRef.current !== runId;

    stopElapsedTimer();
    setRunning(true);
    setTotalTimeMs(0);
    const globalStart = performance.now();

    elapsedTimerRef.current = setInterval(() => {
      if (isStale()) return;
      setTotalTimeMs(Math.round(performance.now() - globalStart));
    }, 100);

    const planChecks: HealthCheckItem[] = PLAN_RESOLVER_TESTS.map((pt) => {
      const t0 = performance.now();
      try {
        const resolved = resolveEffectivePlan(pt.buildInput());
        const verdict = pt.expected(resolved);
        const elapsed = Math.round((performance.now() - t0) * 100) / 100;
        return {
          id: pt.id,
          category: 'plan_resolver',
          title: pt.title,
          status: verdict.ok ? 'PASS' : 'FAIL',
          timeMs: elapsed,
          message: verdict.message,
          details: JSON.stringify(resolved),
        };
      } catch (err: unknown) {
        const elapsed = Math.round((performance.now() - t0) * 100) / 100;
        return {
          id: pt.id,
          category: 'plan_resolver',
          title: pt.title,
          status: 'FAIL',
          timeMs: elapsed,
          message: (err as Error)?.message || 'Plan resolver threw unexpected exception.',
        };
      }
    });

    const initialChecks: HealthCheckItem[] = [
      ...planChecks,
      {
        id: 'test_limit_atomic',
        category: 'test_limits',
        title: `Daily Starter Limit (${FREE_DAILY_TESTS} Starts Allowed, Next Blocked, Paid Bypass)`,
        status: 'RUNNING',
        timeMs: 0,
        message: 'Testing starter daily test starts, atomic block, and paid bypass...',
      },
      {
        id: 'd1_question_banks_health',
        category: 'test_limits',
        title: 'Cloudflare D1 Live Question Bank',
        status: 'RUNNING',
        timeMs: 0,
        message: 'Querying live D1 question bank health (/api/mcqs/health)...',
      },
    ];

    if (!isStale()) {
      setResults(initialChecks);
    }

    const patchCheck = (id: string, patch: Partial<HealthCheckItem>) => {
      if (isStale()) return;
      setResults((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)));
    };

    const runDailyLimitsCheck = async () => {
      const tLimitsStart = performance.now();
      const dummyUid = `hc_dummy_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

      try {
        let allTenAllowed = true;
        for (let i = 1; i <= FREE_DAILY_TESTS; i++) {
          patchCheck('test_limit_atomic', {
            message: `Verifying starter test starts (${i}/${FREE_DAILY_TESTS})...`,
            timeMs: Math.round(performance.now() - tLimitsStart),
          });
          const customId = `hc_att_${dummyUid}_${i}`;
          const res = await withStepTimeout(
            startTestSessionWithLimit({
              uid: dummyUid,
              isUnlimited: false,
              customAttemptId: customId,
              attemptPayload: {
                userId: dummyUid,
                mode: 'sprint',
                title: `Healthcheck Sprint #${i}`,
                healthcheck: true,
              },
            }),
            6000,
            `Starter test start #${i}`
          );
          if (!res.attemptId) allTenAllowed = false;
        }

        patchCheck('test_limit_atomic', {
          message: 'Verifying 11th test start is atomically blocked...',
          timeMs: Math.round(performance.now() - tLimitsStart),
        });
        let eleventhBlocked = false;
        const customId11 = `hc_att_${dummyUid}_11`;
        try {
          await withStepTimeout(
            startTestSessionWithLimit({
              uid: dummyUid,
              isUnlimited: false,
              customAttemptId: customId11,
              attemptPayload: {
                userId: dummyUid,
                mode: 'sprint',
                title: 'Healthcheck Sprint #11 (Should Block)',
                healthcheck: true,
              },
            }),
            6000,
            '11th limit block check'
          );
        } catch (err: unknown) {
          if (
            err instanceof DailyTestLimitError ||
            (err as { code?: string })?.code === 'DAILY_TESTS_LIMIT_EXCEEDED'
          ) {
            eleventhBlocked = true;
          }
        }

        patchCheck('test_limit_atomic', {
          message: 'Verifying unlimited plan bypass...',
          timeMs: Math.round(performance.now() - tLimitsStart),
        });
        let unlimitedSucceeded = false;
        const customIdUnlim = `hc_att_${dummyUid}_unlim`;
        try {
          const resUnlim = await withStepTimeout(
            startTestSessionWithLimit({
              uid: dummyUid,
              isUnlimited: true,
              customAttemptId: customIdUnlim,
              attemptPayload: {
                userId: dummyUid,
                mode: 'full',
                title: 'Healthcheck Unlimited Pass (Superadmin/Pro)',
                healthcheck: true,
              },
            }),
            6000,
            'Unlimited bypass check'
          );
          if (resUnlim.attemptId) {
            unlimitedSucceeded = true;
          }
        } catch (e) {
          console.warn('[Healthcheck] Unlimited start failed:', e);
        }

        const pktDateKey = getPKTDateKey();
        let firestoreReadNote = '';
        if (auth.currentUser?.uid) {
          try {
            await withStepTimeout(
              getDoc(doc(db, 'users', auth.currentUser.uid, 'usage', pktDateKey)),
              4000,
              'Firestore usage read'
            );
          } catch {
            firestoreReadNote = ' (Firestore usage read skipped after 4s timeout)';
          }
        }

        const elapsedB = Math.round(performance.now() - tLimitsStart);
        const okLimits = allTenAllowed && eleventhBlocked && unlimitedSucceeded;

        patchCheck('test_limit_atomic', {
          status: okLimits ? 'PASS' : 'FAIL',
          timeMs: elapsedB,
          message: okLimits
            ? `Allowed exactly 10 test starts, atomically rejected 11th start with DailyTestLimitError, and verified unlimited accounts bypass counter (PKT ${pktDateKey})${firestoreReadNote}.`
            : `Failed: 10 allowed = ${allTenAllowed}, 11th blocked = ${eleventhBlocked}, unlimited pass = ${unlimitedSucceeded}.`,
        });
      } catch (err: unknown) {
        const elapsedB = Math.round(performance.now() - tLimitsStart);
        patchCheck('test_limit_atomic', {
          status: 'FAIL',
          timeMs: elapsedB,
          message: (err as Error)?.message || 'Failed test limits transactional sequence.',
        });
      } finally {
        void cleanupHealthcheckDailyUsage(dummyUid);
      }
    };

    const runD1HealthCheck = async () => {
      const tD1Start = performance.now();
      try {
        const bank = await withStepTimeout(
          fetchLiveQuestionBankStats({ force: true, strict: true }),
          10000,
          'D1 question bank health check'
        );
        const elapsedD1 = Math.round(performance.now() - tD1Start);
        const dbName = bank.databaseName || 'boardly-posts-db';
        const subjectCount = Object.keys(bank.bySubject || {}).length;
        const lastImportLabel = formatSafeLastImport(bank.lastImportAt);

        patchCheck('d1_question_banks_health', {
          status: bank.totalMcqs > 0 ? 'PASS' : 'FAIL',
          timeMs: elapsedD1,
          message: `Cloudflare D1 (${dbName}) online: ${bank.totalMcqs.toLocaleString()} total MCQs (${bank.liveUniversities} of ${bank.totalUniversities} universities live · ${subjectCount} subjects) · Last import: ${lastImportLabel}.`,
        });
      } catch (err: unknown) {
        patchCheck('d1_question_banks_health', {
          status: 'FAIL',
          timeMs: Math.round(performance.now() - tD1Start),
          message:
            (err as Error)?.message || 'Failed to verify D1 live question bank (/api/mcqs/health).',
        });
      }
    };

    await Promise.all([runD1HealthCheck(), runDailyLimitsCheck()]);

    if (!isStale()) {
      stopElapsedTimer();
      setTotalTimeMs(Math.round(performance.now() - globalStart));
      setRunning(false);
    }
  }, [stopElapsedTimer]);

  useEffect(() => {
    if (!authOnly && !mcqOnly) void runAllChecks();
    return () => {
      activeRunIdRef.current += 1;
      stopElapsedTimer();
    };
  }, [authOnly, mcqOnly, runAllChecks, stopElapsedTimer]);

  const totalChecks = results.length || TOTAL_PLANNED_CHECKS;
  const passCount = results.filter((r) => r.status === 'PASS').length;
  const failCount = results.filter((r) => r.status === 'FAIL').length;
  const warnCount = results.filter((r) => r.status === 'WARN').length;
  const completedCount = results.filter(
    (r) => r.status === 'PASS' || r.status === 'FAIL' || r.status === 'WARN'
  ).length;
  const activeChecks = results.filter((r) => r.status === 'RUNNING');
  const progressPct = totalChecks > 0 ? Math.round((completedCount / totalChecks) * 100) : 0;

  const overallStatusLabel = running
    ? 'RUNNING'
    : failCount > 0
      ? 'FAIL'
      : warnCount > 0
        ? 'WARN'
        : 'PASS';

  const handleCopyReport = () => {
    const lines = [
      `============================================================`,
      `BOARDLY SYSTEM VERIFICATION HEALTH REPORT`,
      `Generated: ${new Date().toISOString()}`,
      `Total Checks: ${results.length} | Passed: ${passCount} | Failed: ${failCount} | Warnings: ${warnCount}`,
      `Total Execution Time: ${formatElapsed(totalTimeMs)} (${totalTimeMs}ms)`,
      `============================================================\n`,
    ];

    results.forEach((r, idx) => {
      lines.push(`[${r.status}] #${idx + 1}: ${r.title} (${formatElapsed(r.timeMs)})`);
      lines.push(`   Sentence: ${r.message}`);
      lines.push(``);
    });

    lines.push(`============================================================`);
    void navigator.clipboard.writeText(lines.join('\n'));
    setCopied(true);
    showToast('Health report copied to clipboard');
    setTimeout(() => setCopied(false), 2000);
  };

  const planResults = results.filter((r) => r.category === 'plan_resolver');
  const limitResults = results.filter((r) => r.category === 'test_limits');

  const authProbeCard = isSuperAdmin ? (
    <GlassCard className="space-y-3 p-4">
      <DotHeading>Independent login storage</DotHeading>
      <p className="text-sm">Checks the separate database connection and staging access controls. Does not move accounts or change login routing.</p>
      <AdminButton variant="secondary" disabled={probeState==='checking'} onClick={() => void runAuthProbe()}>
        <Shield size={14} /><span>{probeState==='checking'?'Checking…':'Check login storage'}</span>
      </AdminButton>
      <p role="status" className="text-sm">{probeState==='passed'?'Passed: restricted runtime, 26 protected tables, staging read and write denied. D1 still serves students.':probeState==='failed'?'Check failed or unavailable. Student login routing is unchanged.':''}</p>
    </GlassCard>
  ) : null;
  if (mcqOnly) return <section data-admin-page="health" className="space-y-6 w-full pb-16"><AdminPageHeader title="MCQ storage check" subtitle="Staging only. Existing questions and student login remain unchanged." />{isSuperAdmin && <GlassCard><DotHeading>Appwrite restricted credentials</DotHeading><AdminButton variant="secondary" disabled={appwriteState==='checking'} onClick={()=>void runAppwriteProbe()}><Shield size={14} /><span>{appwriteState==='checking'?'Checking…':'Check Appwrite storage'}</span></AdminButton><p role="status" className="text-sm">{appwriteState==='passed'?'Passed: read-only key denied write, scoped writer rolled back, zero stored questions.':appwriteState==='failed'?'Check failed or unavailable. MCQ routing is unchanged. '+appwriteDiagnostic:''}</p></GlassCard>}{isSuperAdmin && <GlassCard><DotHeading>TiDB restricted credentials</DotHeading><AdminButton variant="secondary" disabled={tidbState==='checking'} onClick={()=>void runTidbProbe()}><Shield size={14} /><span>{tidbState==='checking'?'Checking…':'Check TiDB storage'}</span></AdminButton><p role="status" className="text-sm">{tidbState==='passed'?'Passed: TiDB reader denied write, writer denied gate update and rolled back the staging probe.':tidbState==='failed'?'TiDB check failed or unavailable. MCQ routing is unchanged. '+tidbDiagnostic:''}</p></GlassCard>}</section>;
  if (authOnly) return <section data-admin-page="health" className="space-y-6 w-full pb-16"><AdminPageHeader title="Login storage check" subtitle="Staging only. Student login remains on D1." />{authProbeCard}</section>;

  return (
    <section data-admin-page="health" className="space-y-6 w-full max-w-full pb-16">
      <AdminPageHeader
        title="Platform health"
        subtitle="Live diagnostic suite verifying plan resolvers, atomic daily test limits, and Cloudflare D1 question bank connectivity."
        actions={
          <>
            <AdminButton
              variant="secondary"
              onClick={handleCopyReport}
              disabled={running || results.length === 0}
            >
              {copied ? <Check size={14} className="text-[var(--sa-ok)]" /> : <Copy size={14} />}
              <span>{copied ? 'Copied' : 'Copy report'}</span>
            </AdminButton>
            <AdminButton
              variant="accent"
              onClick={() => void runAllChecks()}
              disabled={running}
              className="relative overflow-hidden"
            >
              <Play size={14} />
              <span>{running ? `Running (${completedCount}/${totalChecks})` : 'Run checks'}</span>
              {running && <ButtonLineLoader />}
            </AdminButton>
          </>
        }
      />

      {authProbeCard}
      <AdminStatGrid
        columns={4}
        items={[
          {
            label: 'Overall status',
            value: overallStatusLabel,
            tone: running ? 'warning' : failCount > 0 ? 'danger' : warnCount > 0 ? 'warning' : 'success',
          },
          {
            label: 'Tests passed',
            value: `${passCount} / ${totalChecks}`,
            tone: 'default',
          },
          {
            label: 'Failures',
            value: failCount,
            tone: failCount > 0 ? 'danger' : 'default',
          },
          {
            label: 'Total elapsed',
            value: formatElapsed(totalTimeMs),
            tone: 'default',
          },
        ]}
      />

      {running && (
        <GlassCard padding="sm" className="space-y-2">
          <div className="flex items-center justify-between gap-3 text-[12.5px]">
            <div className="flex items-center gap-2 min-w-0">
              <Loader2 size={14} className="animate-spin text-[var(--sa-wn)] shrink-0" />
              <span className="font-semibold text-[var(--sa-ink)] truncate">
                {activeChecks.length > 0
                  ? `Running ${activeChecks.length} diagnostic ${activeChecks.length === 1 ? 'check' : 'checks'}: ${activeChecks.map((c) => c.title.split(' (')[0]).join(' · ')}`
                  : 'Finalizing health verification suite...'}
              </span>
            </div>
            <span className="font-mono text-[11px] text-[var(--sa-mu)] whitespace-nowrap tabular-nums shrink-0">
              {completedCount}/{totalChecks} ({progressPct}%)
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[var(--sa-sf)] overflow-hidden">
            <div
              className="h-full rounded-full bg-[var(--sa-ok)] transition-all duration-200"
              style={{ width: `${Math.max(6, progressPct)}%` }}
            />
          </div>
        </GlassCard>
      )}

      {/* Suite A: Plan Resolver */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <Shield size={16} className="text-[var(--sa-a1)] shrink-0" />
            <DotHeading as="h2" size="section">
              Plan resolver suite
            </DotHeading>
          </div>
          <Pill tone="neutral">{planResults.length} checks</Pill>
        </div>

        <div className="sa-th" style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,2fr) 90px 80px' }}>
          <span>Check</span>
          <span>Result</span>
          <span>Status</span>
          <span className="text-right">Time</span>
        </div>

        <div className="space-y-2">
          {planResults.map((item) => (
            <div
              key={item.id}
              className="sa-row"
              style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,2fr) 90px 80px' }}
            >
              <div className="sa-c" data-l="Check">
                <b>{item.title}</b>
              </div>
              <div className="sa-c" data-l="Result">
                <span className="text-[12.5px] text-[var(--sa-mu)] leading-relaxed break-words">
                  {item.message}
                </span>
              </div>
              <div className="sa-c" data-l="Status">
                {renderStatusPill(item.status)}
              </div>
              <div className="sa-c md:text-right font-mono text-[12px] text-[var(--sa-mu)]" data-l="Time">
                {item.status === 'PENDING' ? '—' : formatElapsed(item.timeMs)}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Suite B: Limits & D1 Live Bank */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-2 min-w-0">
            <Layers size={16} className="text-[var(--sa-a1)] shrink-0" />
            <DotHeading as="h2" size="section">
              Daily starter limits &amp; Cloudflare D1
            </DotHeading>
          </div>
          <Pill tone="neutral">{limitResults.length} checks</Pill>
        </div>

        <div className="sa-th" style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,2fr) 90px 80px' }}>
          <span>Check</span>
          <span>Result</span>
          <span>Status</span>
          <span className="text-right">Time</span>
        </div>

        <div className="space-y-2">
          {limitResults.map((item) => (
            <div
              key={item.id}
              className="sa-row"
              style={{ gridTemplateColumns: 'minmax(0,1.1fr) minmax(0,2fr) 90px 80px' }}
            >
              <div className="sa-c" data-l="Check">
                <b>{item.title}</b>
              </div>
              <div className="sa-c" data-l="Result">
                <span className="text-[12.5px] text-[var(--sa-mu)] leading-relaxed break-words">
                  {item.message}
                </span>
              </div>
              <div className="sa-c" data-l="Status">
                {renderStatusPill(item.status)}
              </div>
              <div className="sa-c md:text-right font-mono text-[12px] text-[var(--sa-mu)]" data-l="Time">
                {item.status === 'PENDING'
                  ? '—'
                  : item.status === 'RUNNING' && item.timeMs === 0
                    ? '...'
                    : formatElapsed(item.timeMs)}
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

export default AdminHealthPage;
