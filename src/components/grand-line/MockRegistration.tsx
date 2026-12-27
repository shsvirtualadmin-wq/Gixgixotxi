import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight, Calendar, CalendarCheck, CheckCircle2, Clock, Eye } from 'lucide-react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { formatMockCircuitTitle } from '@/constants/branding';
import { routes } from '@/utils/routes';
import { formatPktDateTime, msToPktDatetimeLocal, pktDatetimeLocalToMs } from '@/utils/grandLineSchedule';
import {
  getMockRegistration, getMockRegistrationSettings, listOpenMockRegistrations,
  registerForMock, saveMockRegistrationSettings, type MockRegistration,
} from '@/services/grandLineRegistration';
import '../dashboard/home/dashboardNextPractice.css';
import './MockRegistration.css';

const dismissalKey = (uid: string, id: string) => `boardly:mock-registration:dismissed:${uid}:${id}`;
function dismissed(uid: string, id: string) {
  try { return localStorage.getItem(dismissalKey(uid, id)) === '1'; } catch { return false; }
}

function useMockRegistrationAction(id?: string, onRegistered?: () => void) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [registered, setRegistered] = useState(false);
  async function register() {
    if (!id || busy) return;
    setBusy(true);
    setError('');
    try {
      const result = await registerForMock(id);
      if (!result.mock?.registered) throw new Error();
      setRegistered(true);
      onRegistered?.();
    } catch (e) {
      const status = Number((e as { status?: number } | null)?.status);
      setError(status === 409 ? 'Registration has closed. Check the mock for details.' : 'Could not register. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, registered, register };
}

// Use the existing Boardly top Arena notification, not a modal or bottom sheet.
// Registration and server-side eligibility are unchanged.
function RegistrationNotice({ mock, onClose, onRegistered }: {
  mock: MockRegistration; onClose: () => void; onRegistered: () => void;
}) {
  const { busy, error, registered, register } = useMockRegistrationAction(mock.id, onRegistered);
  const [entered, setEntered] = useState(false);
  const [exiting, setExiting] = useState(false);
  const closeTimer = useRef<number | undefined>();
  const focusReturn = useRef<HTMLElement | null>(null);
  const noticeRef = useRef<HTMLElement>(null);

  useEffect(() => {
    focusReturn.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    let second = 0;
    const first = window.requestAnimationFrame(() => {
      second = window.requestAnimationFrame(() => setEntered(true));
    });
    return () => {
      window.cancelAnimationFrame(first);
      window.cancelAnimationFrame(second);
      window.clearTimeout(closeTimer.current);
    };
  }, []);

  useLayoutEffect(() => { if (noticeRef.current) noticeRef.current.inert = exiting; }, [exiting]);

  const dismiss = () => {
    if (exiting) return;
    const restoreFocus = noticeRef.current?.contains(document.activeElement);
    setExiting(true);
    setEntered(false);
    if (restoreFocus && focusReturn.current?.isConnected) focusReturn.current.focus({ preventScroll: true });
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.matches('.smooth-mode, .low-fx, [data-smooth-mode="true"], [data-low-fx="true"]');
    closeTimer.current = window.setTimeout(onClose, reduced ? 0 : 800);
  };
  if (typeof document === 'undefined') return null;
  return createPortal(
    <section
      ref={noticeRef}
      className="db-arena-spotlight mock-registration-top-notice"
      id="db-mock-registration-notice"
      aria-labelledby="db-mock-registration-title"
      aria-hidden={exiting || undefined}
      data-open={entered && !exiting}
      onKeyDown={event => { if (event.key === 'Escape' && !exiting) { event.stopPropagation(); dismiss(); } }}
    >
      <div className="db-arena-toast-primary">
        <span className="db-arena-toast-icon" aria-hidden="true"><CalendarCheck size={19} /></span>
        <div className="db-arena-toast-copy">
          <div className="db-arena-toast-eyebrow">
            <span>Arena</span>
            <span className="db-arena-toast-live" role="status"><span className="db-arena-toast-dot" />{registered ? 'Registered' : 'Registration open'}</span>
          </div>
          <h2 id="db-mock-registration-title">
            <Link to={routes.grandLineTest(mock.id, mock.title)} className="db-arena-toast-link" title={mock.title} onClick={onClose}>
              <span>{formatMockCircuitTitle(mock.title, mock.id)}</span><ArrowRight size={15} aria-hidden="true" />
            </Link>
          </h2>
        </div>
        <button type="button" className="db-arena-spotlight-close" aria-label="Dismiss mock registration" onClick={dismiss}>
          <span>Hide</span>
        </button>
      </div>
      <footer className="db-arena-spotlight-footer">
        <div className="db-arena-spotlight-time">
          <Clock size={15} aria-hidden="true" />
          <div className="db-arena-toast-timing mock-registration-top-timing">
            <span>{registered ? 'Starts' : 'Register by'}</span>
            <time dateTime={new Date(registered ? mock.startsAt : mock.closesAt).toISOString()}>{formatPktDateTime(registered ? mock.startsAt : mock.closesAt)}</time>
          </div>
        </div>
        {registered ? <Link to={routes.grandLineTest(mock.id, mock.title)} className="mock-registration-top-action" onClick={onClose}>View mock</Link> :
          <button type="button" className="mock-registration-top-action" disabled={busy} onClick={() => void register()}>{busy ? 'Registering…' : 'Register'}</button>}
      </footer>
      {error && <p role="alert" className="mock-registration-top-error">{error}</p>}
    </section>, document.body
  );
}

export function MockRegistrationNudge() {
  const { user, isGuest } = useAuth();
  if (!user || isGuest) return null;
  return <StudentMockRegistrationNudge key={user.uid} uid={user.uid} />;
}

function StudentMockRegistrationNudge({ uid }: { uid: string }) {
  const [mock, setMock] = useState<MockRegistration | null>(null);
  const [stopped, setStopped] = useState(false);
  const retainConfirmation = useCallback(() => setStopped(true), []);
  useEffect(() => {
    if (stopped) return;
    let active = true;
    let pending = false;
    let expiry: ReturnType<typeof setTimeout> | undefined;
    function refresh() {
      if (pending || document.visibilityState === 'hidden') return;
      pending = true;
      listOpenMockRegistrations().then((result) => {
        if (!active) return;
        const next = result.mocks.find((item) => !dismissed(uid, item.id));
        clearTimeout(expiry);
        if (!next) { setMock(null); return; }
        setMock((current) => current && current.id === next.id &&
          current.opensAt === next.opensAt && current.closesAt === next.closesAt &&
          current.startsAt === next.startsAt && current.title === next.title &&
          current.subject === next.subject ? current : next);
        expiry = setTimeout(() => setMock((current) => current?.id === next.id ? null : current),
          Math.min(2_147_483_647, Math.max(0, next.closesAt - result.serverTimeMs)));
      }).catch(() => { /* Retain a still-valid offer during temporary failures. */ })
        .finally(() => { pending = false; });
    }
    refresh();
    const interval = setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active = false;
      clearTimeout(expiry);
      clearInterval(interval);
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [uid, stopped]);
  const mockId = mock?.id;
  const close = useCallback(() => {
    if (mockId) {
      try { localStorage.setItem(dismissalKey(uid, mockId), '1'); } catch { /* optional */ }
    }
    setStopped(true);
    setMock(null);
  }, [uid, mockId]);
  return mock ? <RegistrationNotice key={mock.id} mock={mock} onClose={close} onRegistered={retainConfirmation} /> : null;
}

export function MockRegistrationOnDetails({ testId }: { testId: string }) {
  const { user, isGuest } = useAuth();
  return user && !isGuest ? <DetailsRegistration key={`${user.uid}:${testId}`} testId={testId} /> : null;
}

function DetailsRegistration({ testId }: { testId: string }) {
  const [offer, setOffer] = useState<MockRegistration | null>(null);
  const [phase, setPhase] = useState<'open' | 'upcoming' | 'closed'>('closed');
  const { busy, error, registered, register } = useMockRegistrationAction(testId);
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    function update() {
      getMockRegistration(testId).then(({ mock, serverTimeMs }) => {
        if (!active) return;
        setOffer(mock);
        setPhase(!mock || serverTimeMs >= mock.closesAt ? 'closed' : serverTimeMs < mock.opensAt ? 'upcoming' : 'open');
        if (mock && serverTimeMs < mock.closesAt) {
          timer = setTimeout(update, Math.min(2_147_483_647,
            Math.max(50, (serverTimeMs < mock.opensAt ? mock.opensAt : mock.closesAt) - serverTimeMs)));
        }
      }).catch(() => { if (active) { setOffer(null); setPhase('closed'); } });
    }
    update();
    return () => { active = false; clearTimeout(timer); };
  }, [testId]);
  if (!offer) return null;
  const open = phase === 'open';
  if (offer.registered || registered) return <p className="inline-flex gap-2 items-center text-sm font-semibold"><CheckCircle2 size={17} aria-hidden="true" /> Registered for this mock</p>;
  return (
    <div className="space-y-2">
      <p className="text-sm">{open ? 'Registration closes' : phase === 'upcoming' ? 'Registration opens' : 'Registration closed'} {formatPktDateTime(open ? offer.closesAt : phase === 'upcoming' ? offer.opensAt : offer.closesAt)}</p>
      {open && <button className="btn-primary px-5 py-3 text-sm font-semibold" type="button" disabled={busy} onClick={() => void register()}>
        {busy ? 'Registering…' : 'Register for mock'}
      </button>}
      {error && <p role="alert" className="text-sm">{error}</p>}
    </div>
  );
}

type FeaturedMock = { title: string; nowMs: number; scheduledStartAt: number };

export function MockRegistrationEditor({ testId, featured }: { testId: string; featured?: FeaturedMock }) {
  const detailsRef = useRef<HTMLDetailsElement>(null);
  const [settings, setSettings] = useState<Awaited<ReturnType<typeof getMockRegistrationSettings>> | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [retry, setRetry] = useState(0);
  const [startsAt, setStartsAt] = useState<number | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [opens, setOpens] = useState('');
  const [closes, setCloses] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');
  const [failed, setFailed] = useState(false);
  const shouldReadSettings = Boolean(featured) || expanded;
  const scheduledStartAt = featured?.scheduledStartAt;
  useEffect(() => {
    if (!shouldReadSettings) return;
    let active = true;
    setLoaded(false);
    setFailed(false);
    setNotice('');
    setSettings(null);
    getMockRegistrationSettings(testId).then((data) => {
      if (!active) return;
      setSettings(data);
      setStartsAt(data.startsAt);
      setOpens(msToPktDatetimeLocal(data.opensAt));
      setCloses(msToPktDatetimeLocal(data.closesAt));
      setEnabled(Boolean(data.opensAt && data.closesAt));
      setLoaded(true);
    }).catch(() => {
      if (active) { setFailed(true); setNotice('Could not load registration settings.'); }
    });
    return () => { active = false; };
  }, [shouldReadSettings, scheduledStartAt, testId, retry]);
  async function save() {
    const opensAt = pktDatetimeLocalToMs(opens);
    const closesAt = pktDatetimeLocalToMs(closes);
    if (enabled && (!startsAt || !opensAt || !closesAt || opensAt >= closesAt || closesAt > startsAt)) {
      setFailed(true);
      setNotice('Set both times. Registration must close after it opens and no later than the mock starts.');
      return;
    }
    setBusy(true);
    setNotice('');
    setFailed(false);
    try {
      const saved = await saveMockRegistrationSettings(testId, enabled && opensAt && closesAt
        ? { enabled: true, opensAt, closesAt } : { enabled: false });
      setSettings(saved);
      setStartsAt(saved.startsAt);
      setNotice(enabled ? 'Registration window saved.' : 'Registration is off. Existing reservations are kept.');
    } catch (e) {
      setFailed(true);
      setNotice(Number((e as { status?: number } | null)?.status) === 400
        ? 'Publish and schedule a public mock before opening registration.'
        : 'Could not save registration. Please try again.');
    } finally { setBusy(false); }
  }
  const authoritativeStart = settings ? settings.startsAt : scheduledStartAt;
  const opensAt = settings?.opensAt;
  const closesAt = settings?.closesAt;
  const hasWindow = Boolean(featured && settings && opensAt && closesAt && authoritativeStart &&
    opensAt < closesAt && closesAt <= authoritativeStart && authoritativeStart > featured.nowMs);
  const registrationStatus = !featured ? null
    : !settings ? (failed ? 'Registration status unavailable' : null)
    : hasWindow && opensAt && closesAt
      ? featured.nowMs < opensAt ? 'Registration scheduled'
        : featured.nowMs < closesAt ? 'Registration open' : 'Registration closed'
      : 'Registration off';

  return (
    <>
      {featured && (
        <div className="space-y-3" data-examiner-next-mock-registration>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-2xl border px-3 py-2.5 text-sm"
            style={{ backgroundColor: 'var(--cw-card2)', borderColor: 'var(--cw-line)' }}>
            {registrationStatus && (
              <span className={registrationStatus === 'Registration open' ? 'ncd-chip-green' : 'ncd-chip-muted'}>
                {registrationStatus}
              </span>
            )}
            {hasWindow && closesAt && (
              <span className="inline-flex items-center gap-1.5">
                <Clock size={14} aria-hidden="true" style={{ color: 'var(--cw-red-text)' }} />
                {featured.nowMs < closesAt ? 'Closes' : 'Closed'} <strong>{formatPktDateTime(closesAt)}</strong>
              </span>
            )}
            {authoritativeStart && (
              <span className="inline-flex items-center gap-1.5">
                <Calendar size={14} aria-hidden="true" style={{ color: 'var(--cw-red-text)' }} />
                Starts <strong>{formatPktDateTime(authoritativeStart)}</strong>
              </span>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            <button className="ncd-btn ncd-glass min-h-[44px] border px-4 text-sm"
              type="button" style={{ borderColor: 'var(--cw-line)' }} onClick={() => {
                const editor = detailsRef.current;
                if (!editor) return;
                editor.open = true;
                editor.querySelector<HTMLElement>('summary')?.focus();
              }}>
              <CalendarCheck size={16} aria-hidden="true" /> Manage registration
            </button>
            <Link className="ncd-btn ncd-glass min-h-[44px] border px-4 text-sm"
              style={{ borderColor: 'var(--cw-line)' }} to={routes.grandLineTest(testId, featured.title)}>
              <Eye size={16} aria-hidden="true" /> View mock
            </Link>
          </div>
        </div>
      )}
    <details ref={detailsRef} className="rounded-2xl border p-3" style={{ borderColor: 'var(--cw-line)' }}
      onToggle={(event) => setExpanded(event.currentTarget.open)}>
      <summary className="cursor-pointer text-sm font-bold">Student registration</summary>
      <div className="mt-3 space-y-3 text-sm">
        {!loaded && !failed && <p role="status">Loading registration settings…</p>}
        {!loaded && failed && <button className="ncd-btn ncd-glass px-3 py-2" type="button" onClick={() => {setFailed(false);setNotice('');setRetry((n) => n + 1);}}>Retry</button>}
        {loaded && <>
          <label className="flex min-h-10 items-center gap-3 font-semibold">
            <input type="checkbox" checked={enabled} disabled={busy} onChange={(event) => setEnabled(event.target.checked)} />
            Open registration for this mock
          </label>
          {enabled && <>
            <label className="block">Opens (PKT)
              <input className="ncd-input mt-1 block w-full px-3 py-2" type="datetime-local" value={opens} disabled={busy} onChange={(event) => setOpens(event.target.value)} />
            </label>
            <label className="block">Closes (PKT)
              <input className="ncd-input mt-1 block w-full px-3 py-2" type="datetime-local" value={closes} disabled={busy} onChange={(event) => setCloses(event.target.value)} />
            </label>
            <p>{startsAt ? `Mock starts ${formatPktDateTime(startsAt)}.` : 'Set the mock’s start time first.'} Students see the popup during the registration window.</p>
          </>}
          <button className="ncd-btn ncd-glass px-4 py-2 min-h-11" type="button" disabled={busy} onClick={() => void save()}>{busy ? 'Saving…' : 'Save registration'}</button>
        </>}
        {notice && <p role={failed ? 'alert' : 'status'}>{notice}</p>}
      </div>
    </details>
    </>
  );
}
