import { useCallback, useEffect, useRef, useState } from 'react';
import { CalendarCheck, CheckCircle2, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import { useAuth } from '@/contexts/AuthContext';
import { routes } from '@/utils/routes';
import { formatPktDateTime, msToPktDatetimeLocal, pktDatetimeLocalToMs } from '@/utils/grandLineSchedule';
import {
  getMockRegistration, getMockRegistrationSettings, listOpenMockRegistrations,
  registerForMock, saveMockRegistrationSettings, type MockRegistration,
} from '@/services/grandLineRegistration';
import './MockRegistration.css';

const dismissalKey = (uid: string, id: string) => `boardly:mock-registration:dismissed:${uid}:${id}`;
function dismissed(uid: string, id: string) {
  try { return localStorage.getItem(dismissalKey(uid, id)) === '1'; } catch { return false; }
}

function useMockRegistrationAction(id?: string) {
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
    } catch (e) {
      const status = Number((e as { status?: number } | null)?.status);
      setError(status === 409 ? 'Registration has closed. Check the mock for details.' : 'Could not register. Please try again.');
    } finally {
      setBusy(false);
    }
  }
  return { busy, error, registered, register };
}

function RegistrationSheet({ mock, onClose }: { mock: MockRegistration; onClose: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const { busy, error, registered, register } = useMockRegistrationAction(mock.id);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog?.showModal) { onClose(); return; }
    const previous = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
    };
  }, [onClose]);
  return (
    <dialog
      className="mock-registration-dialog"
      ref={dialogRef}
      aria-labelledby="mock-registration-title"
      onCancel={(event) => { event.preventDefault(); onClose(); }}
      onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div className="mock-registration-inner">
        <div className="mock-registration-handle" aria-hidden="true" />
        <div className="mock-registration-header">
          <span className="mock-registration-symbol"><CalendarCheck size={21} aria-hidden="true" /></span>
          <span className="mock-registration-chip" role="status">{registered ? 'Registered' : 'Registration open'}</span>
          <button type="button" className="mock-registration-close" aria-label="Dismiss mock registration" onClick={onClose}>
            <X size={18} aria-hidden="true" />
          </button>
        </div>
        <h2 id="mock-registration-title">{mock.title}</h2>
        <p className="mock-registration-muted">Grand Line · {mock.subject}</p>
        <div className="mock-registration-date">
          <span>{registered ? 'You’re on the list' : 'Registration closes'}</span>
          <strong>{formatPktDateTime(registered ? mock.startsAt : mock.closesAt)}</strong>
        </div>
        {!registered && <p className="mock-registration-muted">Mock starts {formatPktDateTime(mock.startsAt)}</p>}
        {error && <p role="alert" className="mock-registration-error">{error}</p>}
        {registered ? (
          <Link to={routes.grandLineTest(mock.id, mock.title)} className="mock-registration-button">View mock</Link>
        ) : (
          <button type="button" className="mock-registration-button" disabled={busy} onClick={() => void register()}>
            {busy ? 'Registering…' : 'Register for mock'}
          </button>
        )}
        {!registered && <Link className="mock-registration-details" to={routes.grandLineTest(mock.id, mock.title)} onClick={onClose}>View mock details</Link>}
      </div>
    </dialog>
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
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    if (!stopped) listOpenMockRegistrations().then((result) => {
      if (!active) return;
      const next = result.mocks.find((item) => !dismissed(uid, item.id));
      if (!next) return;
      setMock(next);
      timer = setTimeout(() => setMock(null), Math.min(2_147_483_647, Math.max(0, next.closesAt - result.serverTimeMs)));
    }).catch(() => { /* Unavailable registration must not block the dashboard. */ });
    return () => { active = false; clearTimeout(timer); };
  }, [uid, stopped]);
  const close = useCallback(() => {
    if (mock) {
      try { localStorage.setItem(dismissalKey(uid, mock.id), '1'); } catch { /* optional */ }
    }
    setStopped(true);
    setMock(null);
  }, [uid, mock]);
  return mock ? <RegistrationSheet key={mock.id} mock={mock} onClose={close} /> : null;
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

export function MockRegistrationEditor({ testId }: { testId: string }) {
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
  useEffect(() => {
    if (!expanded) return;
    let active = true;
    getMockRegistrationSettings(testId).then((data) => {
      if (!active) return;
      setStartsAt(data.startsAt);
      setOpens(msToPktDatetimeLocal(data.opensAt));
      setCloses(msToPktDatetimeLocal(data.closesAt));
      setEnabled(Boolean(data.opensAt && data.closesAt));
      setLoaded(true);
    }).catch(() => {
      if (active) { setFailed(true); setNotice('Could not load registration settings.'); }
    });
    return () => { active = false; };
  }, [expanded, testId, retry]);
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
      await saveMockRegistrationSettings(testId, enabled && opensAt && closesAt
        ? { enabled: true, opensAt, closesAt } : { enabled: false });
      setNotice(enabled ? 'Registration window saved.' : 'Registration is off. Existing reservations are kept.');
    } catch (e) {
      setFailed(true);
      setNotice(Number((e as { status?: number } | null)?.status) === 400
        ? 'Publish and schedule a public mock before opening registration.'
        : 'Could not save registration. Please try again.');
    } finally { setBusy(false); }
  }
  return (
    <details className="rounded-2xl border p-3" style={{ borderColor: 'var(--cw-line)' }} onToggle={(event) => {
      setExpanded(event.currentTarget.open);
      if (event.currentTarget.open) { setLoaded(false); setNotice(''); setFailed(false); }
    }}>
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
  );
}
