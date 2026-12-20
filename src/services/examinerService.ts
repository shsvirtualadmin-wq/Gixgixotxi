import { observeProfileDocument } from '@/services/livePublicProfile';
import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';

export type ExaminerTrack = 'Matric' | 'FSC' | 'University' | 'Entry tests';
/** Backward-compatible alias */
export type CrewTrack = ExaminerTrack;

export const EXAMINER_TRACKS: readonly ExaminerTrack[] = [
  'Matric',
  'FSC',
  'University',
  'Entry tests',
] as const;
export const CREW_TRACKS = EXAMINER_TRACKS;

export const TRACK_COLORS: Record<ExaminerTrack, string> = {
  Matric: '#f97316',
  FSC: '#8b5cf6',
  University: '#0891b2',
  'Entry tests': '#d71921',
};

export interface ExaminerApplicationDoc {
  uid: string;
  displayName: string;
  email: string;
  track: ExaminerTrack;
  subjects?: string;
  classLevel?: string;
  sampleQuizIdea?: string;
  pitch: string;
  status: 'pending' | 'approved' | 'rejected' | 'withdrawn';
  rejectionReason?: string;
  createdAtMs: number;
  reviewedAtMs?: number;
  reviewedBy?: string;
}

/** Backward-compatible alias */
export type NakamaApplicationDoc = ExaminerApplicationDoc;

export function extractMs(val: unknown): number {
  if (!val) return 0;
  if (typeof val === 'number') return Number.isFinite(val) ? val : 0;
  if (val instanceof Timestamp) return val.toMillis();
  if (typeof val === 'object' && val !== null) {
    const obj = val as { toMillis?: () => number; seconds?: number };
    if (typeof obj.toMillis === 'function') return obj.toMillis();
    if (typeof obj.seconds === 'number') return obj.seconds * 1000;
  }
  if (typeof val === 'string') {
    const parsed = Date.parse(val);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function formatRelativeTime(ms: number): string {
  if (!ms) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 60) return 'now';
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return new Date(ms).toLocaleDateString('en', { month: 'short', day: 'numeric' });
}

export function formatChatTime(ms: number): string {
  if (!ms) return '';
  try {
    return new Date(ms).toLocaleTimeString('en', {
      hour: 'numeric',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function normalizeTrack(raw: unknown): ExaminerTrack {
  const s = String(raw || '').trim();
  if (s === 'Matric' || s === 'FSC' || s === 'University' || s === 'Entry tests') {
    return s;
  }
  const lower = s.toLowerCase();
  if (lower.includes('matric')) return 'Matric';
  if (lower.includes('fsc') || lower.includes('inter')) return 'FSC';
  if (lower.includes('uni')) return 'University';
  if (
    lower.includes('entry') ||
    lower.includes('mdcat') ||
    lower.includes('ecat') ||
    lower.includes('net')
  ) {
    return 'Entry tests';
  }
  return 'FSC';
}

async function getIdTokenOrThrow(): Promise<string> {
  const u = auth.currentUser;
  if (!u) throw new Error('Please sign in first.');
  return u.getIdToken();
}

export function subscribeMyExaminerApplication(
  uid: string,
  onUpdate: (app: ExaminerApplicationDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return observeProfileDocument(
    'nakamaApplications', uid,
    (snap) => {
      if (!snap.exists()) {
        onUpdate(null);
        return;
      }
      const d = snap.data() as Record<string, any>;
      onUpdate({
        uid: snap.id,
        displayName: String(d.displayName || 'Student'),
        email: String(d.email || ''),
        track: normalizeTrack(d.track),
        subjects: typeof d.subjects === 'string' ? d.subjects : undefined,
        classLevel: typeof d.classLevel === 'string' ? d.classLevel : undefined,
        sampleQuizIdea: typeof d.sampleQuizIdea === 'string' ? d.sampleQuizIdea : undefined,
        pitch: String(d.pitch || ''),
        status: (d.status || 'pending') as ExaminerApplicationDoc['status'],
        rejectionReason: typeof d.rejectionReason === 'string' ? d.rejectionReason : undefined,
        createdAtMs: extractMs(d.createdAt),
        reviewedAtMs: extractMs(d.reviewedAt) || undefined,
        reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
      });
    },
    (err) => {
      console.error('[examinerService] subscribeMyExaminerApplication error:', err);
      if (onError) onError(err);
      else onUpdate(null);
    }
  );
}

export const subscribeMyNakamaApplication = subscribeMyExaminerApplication;

export async function submitExaminerApplication(params: {
  uid: string;
  displayName: string;
  email: string;
  track: ExaminerTrack | string;
  pitch: string;
  subjects?: string | string[];
  classLevel?: string;
  sampleQuizIdea?: string;
}): Promise<void> {
  const trimmedPitch = params.pitch.trim();
  if (trimmedPitch.length < 15 || trimmedPitch.length > 500) {
    throw new Error('Your short intro must be between 15 and 500 characters.');
  }

  const ref = doc(db, 'nakamaApplications', params.uid);
  const existing = await getDoc(ref);
  if (existing.exists() && existing.data()?.status === 'pending') {
    throw new Error('You already have a pending Boardly Examiner application.');
  }

  const subjectsStr = Array.isArray(params.subjects)
    ? params.subjects.join(', ')
    : (params.subjects || '');

  const payload = {
    uid: params.uid,
    displayName: params.displayName.trim() || 'Student',
    email: params.email || '',
    track: normalizeTrack(params.track),
    subjects: subjectsStr.trim().slice(0, 160),
    classLevel: (params.classLevel || String(params.track)).trim().slice(0, 80),
    sampleQuizIdea: (params.sampleQuizIdea || '').trim().slice(0, 300),
    pitch: trimmedPitch,
    status: 'pending',
    rejectionReason: null,
    createdAt: serverTimestamp(),
  };

  await setDoc(ref, payload);

  // Best-effort mirror to captainApplications so admins reviewing either collection see it
  await setDoc(
    doc(db, 'captainApplications', params.uid),
    {
      id: params.uid,
      type: 'captain',
      program: 'captain',
      userId: params.uid,
      studentName: payload.displayName,
      fullName: payload.displayName,
      email: payload.email.toLowerCase(),
      grade: payload.classLevel,
      subjects: payload.subjects,
      sampleQuizIdea: payload.sampleQuizIdea,
      statement: payload.pitch,
      status: 'Pending',
      createdAt: serverTimestamp(),
      appliedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

export const submitNakamaApplication = submitExaminerApplication;

export async function withdrawExaminerApplication(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'nakamaApplications', uid));
}

export const withdrawNakamaApplication = withdrawExaminerApplication;

export async function fetchAllExaminerApplicationsAdmin(): Promise<ExaminerApplicationDoc[]> {
  const snap = await getDocs(
    query(collection(db, 'nakamaApplications'), orderBy('createdAt', 'desc'), limit(100))
  );
  return snap.docs.map((docSnap) => {
    const d = docSnap.data() as Record<string, any>;
    return {
      uid: docSnap.id,
      displayName: String(d.displayName || 'Student'),
      email: String(d.email || ''),
      track: normalizeTrack(d.track),
      subjects: typeof d.subjects === 'string' ? d.subjects : undefined,
      classLevel: typeof d.classLevel === 'string' ? d.classLevel : undefined,
      sampleQuizIdea: typeof d.sampleQuizIdea === 'string' ? d.sampleQuizIdea : undefined,
      pitch: String(d.pitch || ''),
      status: (d.status || 'pending') as ExaminerApplicationDoc['status'],
      rejectionReason: typeof d.rejectionReason === 'string' ? d.rejectionReason : undefined,
      createdAtMs: extractMs(d.createdAt),
      reviewedAtMs: extractMs(d.reviewedAt) || undefined,
      reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
    };
  });
}

export const fetchAllNakamaApplicationsAdmin = fetchAllExaminerApplicationsAdmin;

export async function reviewExaminerApplicationServer(params: {
  targetUid: string;
  action: 'approve' | 'reject';
  reason?: string;
  applicantEmail?: string;
  applicantName?: string;
  track?: string;
}): Promise<{ ok: boolean; action: string }> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/admin/nakama-applications/review', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(params),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) {
    throw new Error(data?.error || 'Failed to review Boardly Examiner application.');
  }

  // Fallback client sync if server env did not have Firestore service account configured locally
  if (!data.firestoreUpdated) {
    const nowIso = new Date().toISOString();
    await setDoc(
      doc(db, 'nakamaApplications', params.targetUid),
      params.action === 'approve'
        ? { status: 'approved', reviewedAt: serverTimestamp(), approvedAt: nowIso }
        : {
            status: 'rejected',
            rejectionReason:
              params.reason || 'Not selected this round. Keep studying and apply again anytime.',
            reviewedAt: serverTimestamp(),
          },
      { merge: true }
    );
    await addDoc(collection(db, 'notifications'), {
      userId: params.targetUid,
      uid: params.targetUid,
      type: 'examiner',
      title:
        params.action === 'approve'
          ? 'You are now a Boardly Examiner!'
          : 'Boardly Examiner application update',
      message:
        params.action === 'approve'
          ? 'Your Boardly Examiner application was approved. You now hold the Examiner role on Boardly.'
          : `Your Boardly Examiner application was not approved this time: ${
              params.reason || 'Criteria not met at this time.'
            } You can apply again anytime.`,
      link: '/dashboard/examiner',
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }

  return { ok: true, action: data.action };
}

export const reviewNakamaApplicationServer = reviewExaminerApplicationServer;
