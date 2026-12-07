import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  Timestamp,
  updateDoc,
  where,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { getDefaultAvatar, isValidAvatar, type MatrixAvatarVariant } from '@/lib/matrixAvatarsData';
import { DEFAULT_CREW_PRICING, fetchCrewPricing } from '@/config/crewPricing';
import {
  createCrewD1,
  getMyCrewD1,
  listCrewsD1,
  type D1Crew,
  type D1CrewMember,
} from './crewService';
import type { ChatMessageMedia } from './userStickersService';
import { formatChatPreview, type MediaPreviewKind } from '@/utils/chatMediaPreview';

export type CrewTrack = 'Matric' | 'FSC' | 'University' | 'Entry tests';

export const CREW_TRACKS: readonly CrewTrack[] = [
  'Matric',
  'FSC',
  'University',
  'Entry tests',
] as const;

export const TRACK_COLORS: Record<CrewTrack, string> = {
  Matric: '#f97316',
  FSC: '#8b5cf6',
  University: '#0891b2',
  'Entry tests': '#d71921',
};

export const CREW_MAX_PAID_MEMBERS = 10;
export const CREW_MAX_FREE_MEMBERS = DEFAULT_CREW_PRICING.freeMemberLimit; // 5
export const CREW_LARGE_PRICE_PKR = DEFAULT_CREW_PRICING.largeCrewPricePKR; // 499
export const MAX_CREW_MESSAGE_LENGTH = 2000;

export interface CrewMakeGif {
  id: string;
  kind: 'make';
  text: string;
  caption?: string;
  motion: string;
  bg: string;
  size: number;
  color: string;
  gradient?: string;
  font?: string;
  textColor?: string;
  sticker?: string;
  stickerLayout?: string;
  effect?: string;
  frame?: string;
  speed?: string;
  createdAt?: number;
}

export interface CrewFileGif {
  id: string;
  kind: 'file';
  url: string;
  r2Key?: string;
  name?: string;
  size?: number;
  createdAt?: number;
}

export interface CrewDrawGif {
  id: string;
  kind: 'draw';
  frames: string[];
  r2Keys?: string[];
  delayMs: number;
  createdAt?: number;
}

export type CrewGifPayload = CrewMakeGif | CrewFileGif | CrewDrawGif;

export interface BoardlyCrewMember {
  uid: string;
  displayName: string;
  email?: string;
  role: 'captain' | 'member';
  avatarKey: string;
  avatarVariant: MatrixAvatarVariant;
  joinedAt: string;
  todayMcqs?: number;
  weeklyMcqs?: number;
  streak?: number;
  lastStudiedDay?: string;
}

export interface BoardlyCrew {
  id: string;
  name: string;
  code: string;
  track: CrewTrack;
  bio: string;
  avatarKey: string;
  avatarVariant: MatrixAvatarVariant;
  leaderId: string;
  leaderName: string;
  createdBy: string;
  captainId: string;
  captainEmail?: string;
  joinMode: 'direct' | 'request';
  minStreak: number;
  maxMembers: number;
  tier: 'free' | 'paid';
  paid_until?: string | null;
  isLocked: boolean;
  streak: number;
  weeklyMcqs: number;
  goalQuestions: number;
  score: number;
  memberUids: string[];
  memberCount: number;
  members: BoardlyCrewMember[];
  lastMessageText?: string;
  lastMessageSenderName?: string;
  lastMessageAtMs?: number;
  createdAtMs?: number;
}

export interface RankedCrewSummary extends BoardlyCrew {
  pakistanRank: number;
}

export interface CrewReadState {
  uid: string;
  displayName: string;
  lastReadAtMs: number;
  onlineAtMs: number;
  typingAtMs: number;
}

export interface CrewChatMessage {
  id: string;
  senderId: string;
  senderName: string;
  senderAvatarKey: string;
  senderAvatarVariant: MatrixAvatarVariant;
  text: string;
  gif?: CrewGifPayload | null;
  media?: ChatMessageMedia | null;
  replyTo?: { id: string; text: string; senderName?: string } | null;
  reactions?: Record<string, string>;
  createdAtMs: number;
  _snap?: QueryDocumentSnapshot;
}

export interface CrewActivityItem {
  id: string;
  uid: string;
  actorName: string;
  type: 'mcq' | 'join' | 'nudge' | 'create';
  text: string;
  count?: number;
  createdAtMs: number;
}

export interface CrewJoinRequestDoc {
  uid: string;
  displayName: string;
  email: string;
  avatarKey: string;
  avatarVariant: MatrixAvatarVariant;
  streak: number;
  status: 'pending' | 'approved' | 'rejected';
  createdAtMs: number;
}

export interface NakamaApplicationDoc {
  uid: string;
  displayName: string;
  email: string;
  track: CrewTrack;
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

export function getLocalDayKey(date = new Date()): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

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

export function normalizeTrack(raw: unknown): CrewTrack {
  const s = String(raw || '').trim();
  if (s === 'Matric' || s === 'FSC' || s === 'University' || s === 'Entry tests') {
    return s;
  }
  const lower = s.toLowerCase();
  if (lower.includes('matric')) return 'Matric';
  if (lower.includes('fsc') || lower.includes('inter')) return 'FSC';
  if (lower.includes('uni')) return 'University';
  if (lower.includes('entry') || lower.includes('mdcat') || lower.includes('ecat') || lower.includes('net')) {
    return 'Entry tests';
  }
  return 'FSC';
}

export function resolvePresetAvatar(
  seed: string,
  candidateKey?: string | null,
  candidateVariant?: string | null
): { key: string; variant: MatrixAvatarVariant } {
  const fallback = getDefaultAvatar(seed || 'boardly');
  const key =
    candidateKey && isValidAvatar(candidateKey) ? candidateKey : fallback.key;
  const variant: MatrixAvatarVariant =
    candidateVariant === 'red-on-black' ||
    candidateVariant === 'white-on-black' ||
    candidateVariant === 'black-on-red' ||
    candidateVariant === 'white-on-red'
      ? candidateVariant
      : fallback.variant;
  return { key, variant };
}

export function mapCrewSnapshot(id: string, raw: Record<string, any>): BoardlyCrew {
  const leaderId = String(raw.leaderId || raw.captainId || raw.createdBy || raw.ownerId || '');
  const leaderName = String(raw.leaderName || raw.captainName || 'Captain');
  const crewAvatar = resolvePresetAvatar(id || raw.name || 'crew', raw.avatarKey, raw.avatarVariant);

  const rawMembers: any[] = Array.isArray(raw.members) ? raw.members : [];
  const members: BoardlyCrewMember[] = rawMembers
    .filter((m) => m && typeof m === 'object' && m.uid)
    .map((m) => {
      const uid = String(m.uid);
      const av = resolvePresetAvatar(uid, m.avatarKey, m.avatarVariant);
      const isCap =
        m.role === 'captain' || m.role === 'leader' || (leaderId !== '' && uid === leaderId);
      return {
        uid,
        displayName: String(m.displayName || m.name || 'Student'),
        email: typeof m.email === 'string' ? m.email : undefined,
        role: isCap ? 'captain' : 'member',
        avatarKey: av.key,
        avatarVariant: av.variant,
        joinedAt: String(m.joinedAt || new Date().toISOString()),
        todayMcqs: Number(m.todayMcqs || 0),
        weeklyMcqs: Number(m.weeklyMcqs || m.questionsSolved || 0),
        streak: Number(m.streak || 0),
        lastStudiedDay: typeof m.lastStudiedDay === 'string' ? m.lastStudiedDay : undefined,
      };
    });

  const rawMemberUids: string[] = Array.from(
    new Set([
      ...(Array.isArray(raw.memberUids)
        ? raw.memberUids.map((u: unknown) => String(u)).filter(Boolean)
        : []),
      ...(Array.isArray(raw.memberIds)
        ? raw.memberIds.map((u: unknown) => String(u)).filter(Boolean)
        : []),
      ...members.map((m) => m.uid),
    ])
  );
  const memberUids =
    rawMemberUids.length > 0
      ? rawMemberUids
      : leaderId
      ? [leaderId]
      : [];

  const tier: 'free' | 'paid' = raw.tier === 'paid' ? 'paid' : 'free';
  const paidUntilMs = extractMs(raw.paid_until);
  const isPaidActive = tier === 'paid' && (!paidUntilMs || paidUntilMs > Date.now());
  const rawMax = Number(raw.maxMembers || (isPaidActive ? CREW_MAX_PAID_MEMBERS : CREW_MAX_FREE_MEMBERS));
  const maxMembers = Math.min(
    CREW_MAX_PAID_MEMBERS,
    Math.max(CREW_MAX_FREE_MEMBERS, isPaidActive ? rawMax : CREW_MAX_FREE_MEMBERS)
  );

  const weeklyMcqs = Number(raw.weeklyMcqs ?? raw.currentQuestions ?? 0);
  const streak = Math.max(0, Number(raw.streak ?? 0));
  const score = Number(raw.score ?? weeklyMcqs * 10 + streak * 25);
  const visibility = String(raw.visibility || 'public').toLowerCase();
  const status = String(raw.status || 'open').toLowerCase();
  const isLocked = Boolean(
    raw.isLocked ||
      raw.isClosed ||
      visibility === 'private' ||
      status === 'suspended' ||
      status === 'closed'
  );
  const memberCount = Math.max(
    members.length,
    memberUids.length,
    Number(raw.memberCount || 0),
    leaderId ? 1 : 0
  );

  return {
    id,
    name: String(raw.name || 'Study Crew'),
    code: String(raw.code || ''),
    track: normalizeTrack(raw.track || raw.university),
    bio: String(raw.bio || raw.description || ''),
    avatarKey: crewAvatar.key,
    avatarVariant: crewAvatar.variant,
    leaderId,
    leaderName,
    createdBy: String(raw.createdBy || leaderId),
    captainId: String(raw.captainId || leaderId),
    captainEmail: typeof raw.captainEmail === 'string' ? raw.captainEmail : undefined,
    joinMode: raw.joinMode === 'request' ? 'request' : 'direct',
    minStreak: Math.max(0, Number(raw.minStreak || 0)),
    maxMembers,
    tier: isPaidActive ? 'paid' : 'free',
    paid_until: typeof raw.paid_until === 'string' ? raw.paid_until : null,
    isLocked,
    streak,
    weeklyMcqs,
    goalQuestions: Math.max(20, Number(raw.goalQuestions || 150)),
    score,
    memberUids,
    memberCount,
    members,
    lastMessageText: typeof raw.lastMessageText === 'string' ? raw.lastMessageText : undefined,
    lastMessageSenderName:
      typeof raw.lastMessageSenderName === 'string' ? raw.lastMessageSenderName : undefined,
    lastMessageAtMs: extractMs(raw.lastMessageAt),
    createdAtMs: extractMs(raw.createdAt),
  };
}

export function generateCrewCode(name: string): string {
  const letters = name.replace(/[^A-Za-z]/g, '').slice(0, 3).toUpperCase().padEnd(3, 'X');
  const digits = String(100 + Math.floor(Math.random() * 900));
  return `${letters}${digits}`;
}

async function getIdTokenOrThrow(): Promise<string> {
  const u = auth.currentUser;
  if (!u) throw new Error('Please sign in first.');
  return u.getIdToken();
}

export function isHealthcheckText(val: unknown): boolean {
  const s = String(val || '').toLowerCase();
  if (!s) return false;
  return (
    s.includes('healthcheck') ||
    s.includes('synthetic cadet') ||
    s.includes('@healthcheck.internal') ||
    s.startsWith('hc_crew_') ||
    s.startsWith('hc_member_') ||
    s.startsWith('hc_leader_')
  );
}

export function isSyntheticHealthcheckCrew(id: string, raw: Record<string, any>): boolean {
  if (isHealthcheckText(id) || isHealthcheckText(raw.name) || isHealthcheckText(raw.leaderName)) {
    return true;
  }
  const members: any[] = Array.isArray(raw.members) ? raw.members : [];
  return members.some(
    (m) =>
      m &&
      typeof m === 'object' &&
      (isHealthcheckText(m.uid) || isHealthcheckText(m.displayName) || isHealthcheckText(m.email))
  );
}

export function isUserStrictMemberOfCrew(
  crew: BoardlyCrew,
  uid: string,
  userEmail?: string | null
): boolean {
  const normalizedEmail = String(userEmail || '').trim().toLowerCase();
  if (!uid && !normalizedEmail) return false;

  if (uid) {
    if (
      crew.members.some((m) => m.uid === uid) ||
      crew.memberUids.includes(uid) ||
      crew.leaderId === uid ||
      crew.captainId === uid ||
      crew.createdBy === uid
    ) {
      return true;
    }
  }

  if (normalizedEmail) {
    if (crew.captainEmail && crew.captainEmail.trim().toLowerCase() === normalizedEmail) {
      return true;
    }
    if (crew.members.some((m) => (m.email || '').trim().toLowerCase() === normalizedEmail)) {
      return true;
    }
  }

  return false;
}

export function mapD1CrewToBoardlyCrew(
  d1Crew: D1Crew,
  d1Members: D1CrewMember[]
): BoardlyCrew {
  const crewAvatar = resolvePresetAvatar(d1Crew.id || d1Crew.name || 'crew');
  const cleanMembers = (d1Members || []).filter(
    (m) =>
      m &&
      !isHealthcheckText(m.userUid) &&
      !isHealthcheckText(m.userName) &&
      !isHealthcheckText(m.userEmail)
  );

  const members: BoardlyCrewMember[] = cleanMembers.map((m) => {
    const mUid = String(m.userUid || '');
    const av = resolvePresetAvatar(mUid || m.userEmail || 'member');
    const isCap =
      m.role === 'captain' || (Boolean(d1Crew.captainUid) && mUid === d1Crew.captainUid);
    return {
      uid: mUid,
      displayName: String(m.userName || 'Student'),
      email: m.userEmail || undefined,
      role: isCap ? 'captain' : 'member',
      avatarKey: av.key,
      avatarVariant: av.variant,
      joinedAt: new Date(Number(m.joinedAt || Date.now())).toISOString(),
      todayMcqs: 0,
      weeklyMcqs: 0,
      streak: 0,
    };
  });

  // Ensure captain is represented in the displayed members list if D1 crew_members omitted them
  if (
    d1Crew.captainUid &&
    !isHealthcheckText(d1Crew.captainUid) &&
    !members.some((m) => m.uid === d1Crew.captainUid)
  ) {
    const capAv = resolvePresetAvatar(d1Crew.captainUid);
    members.unshift({
      uid: d1Crew.captainUid,
      displayName: String(d1Crew.captainName || 'Captain'),
      email: d1Crew.captainEmail || undefined,
      role: 'captain',
      avatarKey: capAv.key,
      avatarVariant: capAv.variant,
      joinedAt: new Date(Number(d1Crew.createdAt || Date.now())).toISOString(),
      todayMcqs: 0,
      weeklyMcqs: 0,
      streak: 0,
    });
  }

  const memberUids = Array.from(new Set(members.map((m) => m.uid).filter(Boolean)));
  const memberCount = Math.max(members.length, Number(d1Crew.memberCount || 0));

  const d1Raw = d1Crew as unknown as Record<string, any>;
  const isPaid = d1Raw.tier === 'paid';
  const rawStatus = String(d1Crew.status || 'active').toLowerCase();
  const rawVis = String(d1Raw.visibility || 'public').toLowerCase();

  return {
    id: String(d1Crew.id),
    name: String(d1Crew.name || 'Study Crew'),
    code: String(d1Crew.code || ''),
    track: normalizeTrack(d1Crew.university),
    bio: String(d1Crew.description || ''),
    avatarKey: crewAvatar.key,
    avatarVariant: crewAvatar.variant,
    leaderId: String(d1Crew.captainUid || ''),
    leaderName: String(d1Crew.captainName || 'Captain'),
    createdBy: String(d1Crew.captainUid || ''),
    captainId: String(d1Crew.captainUid || ''),
    captainEmail: d1Crew.captainEmail || undefined,
    joinMode: d1Raw.joinMode === 'request' ? 'request' : 'direct',
    minStreak: Math.max(0, Number(d1Raw.minStreak || 0)),
    maxMembers: isPaid ? CREW_MAX_PAID_MEMBERS : CREW_MAX_FREE_MEMBERS,
    tier: isPaid ? 'paid' : 'free',
    paid_until: typeof d1Raw.paid_until === 'string' ? d1Raw.paid_until : null,
    isLocked: rawStatus === 'suspended' || rawStatus === 'closed' || rawVis === 'private',
    streak: Math.max(0, Number(d1Raw.streak || 0)),
    weeklyMcqs: Math.max(0, Number(d1Raw.weeklyMcqs || 0)),
    goalQuestions: Math.max(20, Number(d1Raw.goalQuestions || 150)),
    score: Math.max(0, Number(d1Raw.score || 0)),
    memberUids,
    memberCount: Math.max(memberCount, d1Crew.captainUid ? 1 : 0),
    members,
    createdAtMs: extractMs(d1Crew.createdAt),
  };
}

function mergeFirestoreOverlayIntoD1Crew(
  base: BoardlyCrew,
  fsRaw: Record<string, any>
): BoardlyCrew {
  if (isSyntheticHealthcheckCrew(base.id, fsRaw)) return base;
  const fsMapped = mapCrewSnapshot(base.id, fsRaw);
  const fsMemberByUid = new Map(fsMapped.members.map((m) => [m.uid, m]));
  const mergedMembers = base.members.map((m) => {
    const fsM = fsMemberByUid.get(m.uid);
    if (!fsM) return m;
    return {
      ...m,
      avatarKey: fsM.avatarKey || m.avatarKey,
      avatarVariant: fsM.avatarVariant || m.avatarVariant,
      todayMcqs: fsM.todayMcqs ?? m.todayMcqs,
      weeklyMcqs: fsM.weeklyMcqs ?? m.weeklyMcqs,
      streak: fsM.streak ?? m.streak,
      lastStudiedDay: fsM.lastStudiedDay ?? m.lastStudiedDay,
    };
  });
  return {
    ...base,
    avatarKey: fsMapped.avatarKey || base.avatarKey,
    avatarVariant: fsMapped.avatarVariant || base.avatarVariant,
    track: fsRaw.track ? fsMapped.track : base.track,
    joinMode: fsRaw.joinMode ? fsMapped.joinMode : base.joinMode,
    minStreak: typeof fsRaw.minStreak === 'number' ? fsMapped.minStreak : base.minStreak,
    streak: fsMapped.streak || base.streak,
    weeklyMcqs: fsMapped.weeklyMcqs || base.weeklyMcqs,
    goalQuestions: fsMapped.goalQuestions || base.goalQuestions,
    score: fsMapped.score || base.score,
    lastMessageText: fsMapped.lastMessageText ?? base.lastMessageText,
    lastMessageSenderName: fsMapped.lastMessageSenderName ?? base.lastMessageSenderName,
    lastMessageAtMs: fsMapped.lastMessageAtMs || base.lastMessageAtMs,
    members: mergedMembers,
  };
}

/**
 * Loads the signed-in user's real crew using the SAME source of truth as the Admin Dashboard
 * (Cloudflare D1 /api/crews/mine with UID + email fallback), enriched with live Firestore stats
 * when available, and falling back to Firestore lookup only if D1 has no matching row.
 * Synthetic "healthcheck" / "Synthetic Cadet" records are always excluded.
 */
export function subscribeUserCrew(
  uid: string,
  profileCrewId: string | null | undefined,
  onUpdate: (crew: BoardlyCrew | null) => void,
  onError?: (err: Error) => void,
  userEmail?: string | null
): Unsubscribe {
  const normalizedEmail = String(userEmail || auth.currentUser?.email || '').trim().toLowerCase();
  if (!uid && !normalizedEmail) {
    onUpdate(null);
    return () => {};
  }

  let activeUnsub: Unsubscribe | null = null;
  let fallbackUnsub: Unsubscribe | null = null;
  let cancelled = false;

  let d1LookupError: any = null;

  const waitForAuthReady = async (): Promise<void> => {
    if (auth.currentUser) return;
    if (typeof auth.authStateReady === 'function') {
      try {
        await auth.authStateReady();
      } catch {
        // ignore
      }
    }
  };

  const subscribeFirestoreFallback = () => {
    if (cancelled) return;

    void waitForAuthReady().then(() => {
      if (cancelled) return;
      if (!auth.currentUser) {
        console.warn('[BoardlyCrew] Firebase Auth session not ready during crew fallback lookup.');
        onError?.(
          new Error('Session is still connecting. Tap Retry to load your crew.')
        );
        return;
      }

      const subscribeByMembershipQuery = () => {
        if (cancelled) return;
        if (fallbackUnsub) {
          fallbackUnsub();
          fallbackUnsub = null;
        }
        const q = query(
          collection(db, 'crews'),
          where('memberUids', 'array-contains', uid),
          limit(10)
        );
        fallbackUnsub = onSnapshot(
          q,
          async (snap) => {
            if (cancelled) return;
            for (const d of snap.docs) {
              const raw = d.data() as Record<string, any>;
              if (isSyntheticHealthcheckCrew(d.id, raw)) continue;
              const mapped = mapCrewSnapshot(d.id, raw);
              if (isUserStrictMemberOfCrew(mapped, uid, normalizedEmail)) {
                onUpdate(mapped);
                return;
              }
            }

            // Fallback: check crews across all legacy & current owner/member schema fields
            const fallbackQueries = [
              getDocs(query(collection(db, 'crews'), where('memberIds', 'array-contains', uid), limit(5))),
              getDocs(query(collection(db, 'crews'), where('leaderId', '==', uid), limit(5))),
              getDocs(query(collection(db, 'crews'), where('captainId', '==', uid), limit(5))),
              getDocs(query(collection(db, 'crews'), where('ownerId', '==', uid), limit(5))),
              getDocs(query(collection(db, 'crews'), where('createdBy', '==', uid), limit(5))),
              ...(normalizedEmail
                ? [getDocs(query(collection(db, 'crews'), where('captainEmail', '==', normalizedEmail), limit(5)))]
                : []),
            ];

            const results = await Promise.allSettled(fallbackQueries);
            const docs = results.flatMap((r) => (r.status === 'fulfilled' ? r.value.docs : []));
            const rejectedCount = results.filter((r) => r.status === 'rejected').length;

            if (rejectedCount > 0) {
              const firstErr = results.find((r): r is PromiseRejectedResult => r.status === 'rejected')?.reason;
              console.error(
                `[BoardlyCrew] ${rejectedCount}/${results.length} fallback crew queries failed:`,
                firstErr
              );
            }

            for (const d of docs) {
              const raw = d.data() as Record<string, any>;
              if (isSyntheticHealthcheckCrew(d.id, raw)) continue;
              const mapped = mapCrewSnapshot(d.id, raw);
              if (isUserStrictMemberOfCrew(mapped, uid, normalizedEmail)) {
                if (!cancelled) onUpdate(mapped);
                return;
              }
            }

            if (!cancelled) {
              if (d1LookupError || rejectedCount === results.length) {
                onError?.(
                  new Error('Could not load your crew right now. Tap Retry to try again.')
                );
              } else {
                onUpdate(null);
              }
            }
          },
          (err) => {
            console.error('[BoardlyCrew] Firestore error at path "crews" (memberUids listener):', err);
            if (!cancelled) {
              onError?.(
                new Error('Could not load your crew right now. Tap Retry to try again.')
              );
            }
          }
        );
      };

      if (profileCrewId && !isHealthcheckText(profileCrewId)) {
        activeUnsub = onSnapshot(
          doc(db, 'crews', profileCrewId),
          (snap) => {
            if (cancelled) return;
            if (!snap.exists()) {
              subscribeByMembershipQuery();
              return;
            }
            const raw = snap.data() as Record<string, any>;
            if (isSyntheticHealthcheckCrew(snap.id, raw)) {
              subscribeByMembershipQuery();
              return;
            }
            const mapped = mapCrewSnapshot(snap.id, raw);
            if (!isUserStrictMemberOfCrew(mapped, uid, normalizedEmail)) {
              subscribeByMembershipQuery();
              return;
            }
            if (fallbackUnsub) {
              fallbackUnsub();
              fallbackUnsub = null;
            }
            onUpdate(mapped);
          },
          (err) => {
            console.error(`[BoardlyCrew] Firestore error at path "crews/${profileCrewId}":`, err);
            subscribeByMembershipQuery();
          }
        );
      } else {
        subscribeByMembershipQuery();
      }
    });
  };

  // Primary lookup: D1 /api/crews/mine (same source of truth as Admin Dashboard, with email fallback)
  void getMyCrewD1()
    .then(({ crew: d1Crew, members: d1Members }) => {
      if (cancelled) return;
      if (
        d1Crew &&
        !isHealthcheckText(d1Crew.id) &&
        !isHealthcheckText(d1Crew.name) &&
        !isHealthcheckText(d1Crew.captainName) &&
        !isHealthcheckText(d1Crew.captainEmail)
      ) {
        const mappedD1 = mapD1CrewToBoardlyCrew(d1Crew, d1Members);
        onUpdate(mappedD1);

        // Best-effort overlay from Firestore doc if present (never drops D1 membership)
        activeUnsub = onSnapshot(
          doc(db, 'crews', mappedD1.id),
          (snap) => {
            if (cancelled) return;
            if (!snap.exists()) {
              onUpdate(mappedD1);
              return;
            }
            const merged = mergeFirestoreOverlayIntoD1Crew(
              mappedD1,
              snap.data() as Record<string, any>
            );
            onUpdate(merged);
          },
          () => {
            // Keep D1 crew visible even if Firestore doc is unreadable
            if (!cancelled) onUpdate(mappedD1);
          }
        );
        return;
      }

      // No D1 crew found -> fall back to Firestore crews collection
      subscribeFirestoreFallback();
    })
    .catch((err) => {
      d1LookupError = err;
      if (!cancelled) {
        subscribeFirestoreFallback();
      }
    });

  return () => {
    cancelled = true;
    if (activeUnsub) activeUnsub();
    if (fallbackUnsub) fallbackUnsub();
  };
}

/**
 * Reads each member's real solved MCQs today & current streak from their user doc / today's streak day.
 */
export async function syncOwnTodayStudyToCrew(params: {
  crewId: string;
  uid: string;
  displayName: string;
}): Promise<number> {
  const { crewId, uid, displayName } = params;
  const dayKey = getLocalDayKey();
  let todayMcqs = 0;

  try {
    const daySnap = await getDoc(doc(db, 'users', uid, 'streakDays', dayKey));
    if (daySnap.exists()) {
      const data = daySnap.data() as Record<string, any>;
      const idsLen = Array.isArray(data.mcqIds) ? data.mcqIds.length : 0;
      todayMcqs = Math.max(Number(data.mcq || 0), idsLen);
    }
  } catch {
    // Non-fatal
  }

  try {
    const crewRef = doc(db, 'crews', crewId);
    const crewSnap = await getDoc(crewRef);
    if (!crewSnap.exists()) return todayMcqs;
    const crewData = crewSnap.data() as Record<string, any>;
    const members: any[] = Array.isArray(crewData.members) ? crewData.members : [];
    const idx = members.findIndex((m) => m && m.uid === uid);
    if (idx === -1) return todayMcqs;

    const prev = members[idx];
    const prevMcqs = prev.lastStudiedDay === dayKey ? Number(prev.todayMcqs || 0) : 0;
    if (prevMcqs === todayMcqs && prev.lastStudiedDay === dayKey) {
      return todayMcqs;
    }

    const delta = Math.max(0, todayMcqs - prevMcqs);
    const updatedMembers = members.map((m, i) =>
      i === idx
        ? {
            ...m,
            todayMcqs,
            lastStudiedDay: dayKey,
            weeklyMcqs: Math.max(0, Number(m.weeklyMcqs || 0) + delta),
          }
        : m
    );

    const newWeekly = Math.max(0, Number(crewData.weeklyMcqs || 0) + delta);
    const newScore = newWeekly * 10 + Number(crewData.streak || 0) * 25;

    await updateDoc(crewRef, {
      members: updatedMembers,
      weeklyMcqs: newWeekly,
      currentQuestions: newWeekly,
      score: newScore,
      updatedAt: serverTimestamp(),
    });

    if (delta > 0) {
      await addDoc(collection(db, 'crews', crewId, 'activity'), {
        uid,
        actorName: displayName,
        type: 'mcq',
        text: `${displayName} solved ${todayMcqs} MCQs`,
        count: todayMcqs,
        createdAt: serverTimestamp(),
      }).catch(() => {});
    }
  } catch {
    // Non-fatal sync
  }

  return todayMcqs;
}

export async function createBoardlyCrew(params: {
  name: string;
  track: CrewTrack;
  joinMode: 'direct' | 'request';
  minStreak: number;
  avatarKey: string;
  avatarVariant: MatrixAvatarVariant;
  leaderUid: string;
  leaderName: string;
  leaderEmail: string;
  leaderAvatarKey?: string;
  leaderAvatarVariant?: MatrixAvatarVariant;
  leaderStreak?: number;
}): Promise<BoardlyCrew> {
  const cleanName = params.name.trim().slice(0, 24);
  if (cleanName.length < 3) {
    throw new Error('Crew name must be at least 3 characters.');
  }

  const pricing = await fetchCrewPricing().catch(() => DEFAULT_CREW_PRICING);
  const code = generateCrewCode(cleanName);
  const leaderAv = resolvePresetAvatar(
    params.leaderUid,
    params.leaderAvatarKey,
    params.leaderAvatarVariant
  );
  const crewAv = resolvePresetAvatar(cleanName + code, params.avatarKey, params.avatarVariant);

  const memberObj: BoardlyCrewMember = {
    uid: params.leaderUid,
    displayName: params.leaderName || 'Student',
    email: params.leaderEmail || '',
    role: 'captain',
    avatarKey: leaderAv.key,
    avatarVariant: leaderAv.variant,
    joinedAt: new Date().toISOString(),
    todayMcqs: 0,
    weeklyMcqs: 0,
    streak: Number(params.leaderStreak || 0),
    lastStudiedDay: getLocalDayKey(),
  };

  const payload = {
    name: cleanName,
    code,
    track: params.track,
    bio: '',
    avatarKey: crewAv.key,
    avatarVariant: crewAv.variant,
    leaderId: params.leaderUid,
    captainId: params.leaderUid,
    createdBy: params.leaderUid,
    ownerId: params.leaderUid,
    leaderName: params.leaderName || 'Student',
    joinMode: params.joinMode,
    minStreak: Math.max(0, Math.min(365, Math.round(params.minStreak || 0))),
    maxMembers: pricing.freeMemberLimit || CREW_MAX_FREE_MEMBERS,
    tier: 'free',
    paid_until: null,
    visibility: 'public',
    status: 'open',
    isLocked: false,
    streak: 0,
    weeklyMcqs: 0,
    currentQuestions: 0,
    goalQuestions: 150,
    score: 0,
    memberUids: [params.leaderUid],
    memberCount: 1,
    members: [memberObj],
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  const docRef = await addDoc(collection(db, 'crews'), payload);

  // Best-effort sync to D1 so /api/crews/mine & Find Crew stay aligned across Firestore & D1
  void createCrewD1({
    name: cleanName,
    university: params.track,
    description: '',
    captainUid: params.leaderUid,
    captainName: params.leaderName || 'Student',
    captainEmail: params.leaderEmail || '',
  }).catch(() => {});

  await setDoc(
    doc(db, 'users', params.leaderUid),
    {
      crewId: docRef.id,
      isCrewMember: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});

  await addDoc(collection(db, 'crews', docRef.id, 'activity'), {
    uid: params.leaderUid,
    actorName: params.leaderName || 'Student',
    type: 'create',
    text: `${params.leaderName || 'Student'} created ${cleanName}`,
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return mapCrewSnapshot(docRef.id, { ...payload, createdAt: Date.now() });
}

export async function fetchRankedPublicCrews(
  maxCount = 60,
  currentUid?: string | null
): Promise<RankedCrewSummary[]> {
  if (!auth.currentUser && typeof auth.authStateReady === 'function') {
    try {
      await auth.authStateReady();
    } catch {
      // ignore
    }
  }

  const activeUid = currentUid || auth.currentUser?.uid || null;

  const fsPromise = auth.currentUser
    ? getDocs(query(collection(db, 'crews'), limit(maxCount)))
    : Promise.resolve(null);
  const d1Promise = listCrewsD1(false);

  const [fsRes, d1Res] = await Promise.allSettled([fsPromise, d1Promise]);

  if (fsRes.status === 'rejected') {
    console.error('[BoardlyCrew] Firestore error at path "crews" (Find Crew):', fsRes.reason);
  }
  if (d1Res.status === 'rejected') {
    console.error('[BoardlyCrew] D1 error at "/api/crews" (Find Crew):', d1Res.reason);
  }

  const byId = new Map<string, BoardlyCrew>();
  const seenCodes = new Set<string>();

  if (fsRes.status === 'fulfilled' && fsRes.value) {
    fsRes.value.forEach((d) => {
      const raw = d.data() as Record<string, any>;
      if (isSyntheticHealthcheckCrew(d.id, raw)) return;
      const mapped = mapCrewSnapshot(d.id, raw);
      const isMine = activeUid ? isUserStrictMemberOfCrew(mapped, activeUid) : false;
      if ((!mapped.isLocked || isMine) && mapped.memberCount > 0) {
        byId.set(mapped.id, mapped);
        if (mapped.code) seenCodes.add(mapped.code.trim().toUpperCase());
      }
    });
  }

  if (d1Res.status === 'fulfilled' && Array.isArray(d1Res.value)) {
    for (const d1Crew of d1Res.value) {
      if (
        !d1Crew ||
        isHealthcheckText(d1Crew.id) ||
        isHealthcheckText(d1Crew.name) ||
        isHealthcheckText(d1Crew.captainName) ||
        isHealthcheckText(d1Crew.captainEmail)
      ) {
        continue;
      }
      const codeKey = String(d1Crew.code || '').trim().toUpperCase();
      if (byId.has(d1Crew.id) || (codeKey && seenCodes.has(codeKey))) {
        continue;
      }
      const mapped = mapD1CrewToBoardlyCrew(d1Crew, []);
      const isMine = activeUid ? isUserStrictMemberOfCrew(mapped, activeUid) : false;
      if ((!mapped.isLocked || isMine) && mapped.memberCount > 0) {
        byId.set(mapped.id, mapped);
        if (codeKey) seenCodes.add(codeKey);
      }
    }
  }

  if (byId.size === 0 && fsRes.status === 'rejected' && d1Res.status === 'rejected') {
    throw new Error('Could not load crews right now. Tap Retry to try again.');
  }

  const list = Array.from(byId.values());
  list.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (b.weeklyMcqs !== a.weeklyMcqs) return b.weeklyMcqs - a.weeklyMcqs;
    if (b.streak !== a.streak) return b.streak - a.streak;
    return b.createdAtMs - a.createdAtMs;
  });

  return list.map((c, idx) => ({
    ...c,
    pakistanRank: idx + 1,
  }));
}

export interface JoinActionResult {
  status: 'joined' | 'requested' | 'cancelled';
  crew: BoardlyCrew;
}

export async function joinOrRequestBoardlyCrew(params: {
  crew: BoardlyCrew;
  uid: string;
  displayName: string;
  email: string;
  userStreak: number;
  avatarKey?: string;
  avatarVariant?: MatrixAvatarVariant;
  alreadyRequested?: boolean;
}): Promise<JoinActionResult> {
  const { crew, uid, displayName, email, userStreak, alreadyRequested } = params;
  const cleanUid = String(uid || '').trim();
  const cleanDisplayName = String(displayName || '').trim() || 'Student';

  if (!cleanUid || !crew?.id) {
    throw new Error('Please sign in again to send a crew join request.');
  }

  if (crew.memberUids.includes(cleanUid) || crew.leaderId === cleanUid) {
    return { status: 'joined', crew };
  }

  if (alreadyRequested) {
    await deleteDoc(doc(db, 'crews', crew.id, 'joinRequests', cleanUid));
    return { status: 'cancelled', crew };
  }

  if (crew.isLocked) {
    throw new Error('This crew is currently closed to new members.');
  }

  if (crew.memberCount >= crew.maxMembers) {
    throw new Error(
      crew.tier === 'free'
        ? `This crew is full (${crew.maxMembers}/${crew.maxMembers} free slots). Large crews (up to ${CREW_MAX_PAID_MEMBERS} members) require Crew Pass (PKR ${CREW_LARGE_PRICE_PKR}/mo).`
        : `This crew is full (${crew.maxMembers}/${crew.maxMembers} members).`
    );
  }

  if (crew.minStreak > 0 && userStreak < crew.minStreak) {
    throw new Error(
      `${crew.name} requires at least a ${crew.minStreak}-day study streak (your current streak is ${userStreak}).`
    );
  }

  const av = resolvePresetAvatar(cleanUid, params.avatarKey, params.avatarVariant);

  if (crew.joinMode === 'request') {
    await setDoc(doc(db, 'crews', crew.id, 'joinRequests', cleanUid), {
      uid: cleanUid,
      displayName: cleanDisplayName,
      email: email || '',
      avatarKey: av.key,
      avatarVariant: av.variant,
      streak: userStreak,
      status: 'pending',
      createdAt: serverTimestamp(),
    });
    return { status: 'requested', crew };
  }

  // Direct join — atomic transaction enforcing the 10-member cap
  const newMember: BoardlyCrewMember = {
    uid: cleanUid,
    displayName: cleanDisplayName,
    email: email || '',
    role: 'member',
    avatarKey: av.key,
    avatarVariant: av.variant,
    joinedAt: new Date().toISOString(),
    todayMcqs: 0,
    weeklyMcqs: 0,
    streak: userStreak,
    lastStudiedDay: getLocalDayKey(),
  };

  const crewRef = doc(db, 'crews', crew.id);
  const updatedCrew = await runTransaction(db, async (tx) => {
    const snap = await tx.get(crewRef);
    if (!snap.exists()) {
      throw new Error('This crew no longer exists.');
    }
    const fresh = mapCrewSnapshot(snap.id, snap.data() as Record<string, any>);
    if (fresh.isLocked) {
      throw new Error('This crew is currently closed to new members.');
    }
    if (isUserStrictMemberOfCrew(fresh, cleanUid)) {
      return fresh;
    }
    const effectiveLimit = Math.min(CREW_MAX_PAID_MEMBERS, fresh.maxMembers);
    if (fresh.members.length >= effectiveLimit || fresh.memberUids.length >= CREW_MAX_PAID_MEMBERS) {
      throw new Error(
        fresh.tier === 'free'
          ? `This crew is full (${effectiveLimit}/${effectiveLimit} free slots). Large crews (up to ${CREW_MAX_PAID_MEMBERS} members) require Crew Pass (PKR ${CREW_LARGE_PRICE_PKR}/mo).`
          : `This crew is full (${CREW_MAX_PAID_MEMBERS}/${CREW_MAX_PAID_MEMBERS} members).`
      );
    }

    const nextMembers = [...fresh.members.filter((m) => m.uid !== cleanUid), newMember];
    const nextUids = Array.from(new Set([...fresh.memberUids, cleanUid]));

    tx.update(crewRef, {
      members: nextMembers,
      memberUids: nextUids,
      memberCount: nextUids.length,
      updatedAt: serverTimestamp(),
    });

    return {
      ...fresh,
      members: nextMembers,
      memberUids: nextUids,
      memberCount: nextUids.length,
    };
  });

  await setDoc(
    doc(db, 'users', cleanUid),
    {
      crewId: crew.id,
      isCrewMember: true,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});

  await addDoc(collection(db, 'crews', crew.id, 'activity'), {
    uid: cleanUid,
    actorName: cleanDisplayName,
    type: 'join',
    text: `${cleanDisplayName} joined the crew`,
    createdAt: serverTimestamp(),
  }).catch(() => {});

  return {
    status: 'joined',
    crew: updatedCrew,
  };
}

export async function joinBoardlyCrewByCode(params: {
  code: string;
  uid: string;
  displayName: string;
  email: string;
  userStreak: number;
  avatarKey?: string;
  avatarVariant?: MatrixAvatarVariant;
}): Promise<JoinActionResult> {
  const cleanCode = params.code.trim().toUpperCase();
  if (!cleanCode) {
    throw new Error('Enter a 6-character crew invite code.');
  }

  const snap = await getDocs(
    query(collection(db, 'crews'), where('code', '==', cleanCode), limit(1))
  );
  if (snap.empty) {
    throw new Error(`No crew found with code "${cleanCode}". Check the code and try again.`);
  }
  const crewDoc = mapCrewSnapshot(snap.docs[0].id, snap.docs[0].data() as Record<string, any>);
  return joinOrRequestBoardlyCrew({
    crew: crewDoc,
    uid: params.uid,
    displayName: params.displayName,
    email: params.email,
    userStreak: params.userStreak,
    avatarKey: params.avatarKey,
    avatarVariant: params.avatarVariant,
  });
}

export async function leaveBoardlyCrew(crew: BoardlyCrew, uid: string): Promise<void> {
  const crewRef = doc(db, 'crews', crew.id);

  await runTransaction(db, async (tx) => {
    const snap = await tx.get(crewRef);
    if (!snap.exists()) return;

    const raw = snap.data() as Record<string, any>;
    const rawMembers: any[] = Array.isArray(raw.members) ? raw.members : [];
    const rawUids: string[] = Array.isArray(raw.memberUids)
      ? raw.memberUids.map((x: unknown) => String(x)).filter(Boolean)
      : rawMembers.map((m) => String(m?.uid || '')).filter(Boolean);

    const remainingMembers = rawMembers.filter((m) => m && String(m.uid) !== uid);
    const remainingUids = rawUids.filter((id) => id !== uid);

    const isLeader =
      String(raw.leaderId || '') === uid ||
      String(raw.captainId || '') === uid ||
      String(raw.createdBy || '') === uid ||
      String(raw.ownerId || '') === uid;

    if (remainingUids.length === 0) {
      if (isLeader) {
        tx.delete(crewRef);
      } else {
        tx.update(crewRef, {
          members: [],
          memberUids: [],
          memberCount: 0,
          updatedAt: serverTimestamp(),
        });
      }
      return;
    }

    if (isLeader) {
      const nextLeader = remainingMembers[0];
      const updatedMembers = remainingMembers.map((m, idx) =>
        idx === 0 ? { ...m, role: 'captain' } : m
      );
      tx.update(crewRef, {
        members: updatedMembers,
        memberUids: remainingUids,
        memberCount: remainingUids.length,
        ...(nextLeader
          ? {
              leaderId: String(nextLeader.uid),
              captainId: String(nextLeader.uid),
              leaderName: String(nextLeader.displayName || nextLeader.name || 'Captain'),
            }
          : {}),
        updatedAt: serverTimestamp(),
      });
    } else {
      // Non-leaders only update membership fields allowed by Firestore rules
      tx.update(crewRef, {
        members: remainingMembers,
        memberUids: remainingUids,
        memberCount: remainingUids.length,
        updatedAt: serverTimestamp(),
      });
    }
  });

  await setDoc(
    doc(db, 'users', uid),
    {
      crewId: null,
      isCrewMember: false,
      updatedAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

export async function respondToCrewJoinRequest(params: {
  crew: BoardlyCrew;
  request: CrewJoinRequestDoc;
  action: 'approve' | 'reject';
}): Promise<void> {
  const { crew, request: reqDoc, action } = params;
  const reqRef = doc(db, 'crews', crew.id, 'joinRequests', reqDoc.uid);

  if (action === 'reject') {
    await deleteDoc(reqRef);
    await addDoc(collection(db, 'notifications'), {
      userId: reqDoc.uid,
      uid: reqDoc.uid,
      type: 'crew',
      title: `Join request declined`,
      message: `Your request to join ${crew.name} was declined.`,
      link: '/dashboard/crew',
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
    return;
  }

  const newMember: BoardlyCrewMember = {
    uid: reqDoc.uid,
    displayName: reqDoc.displayName,
    email: reqDoc.email,
    role: 'member',
    avatarKey: reqDoc.avatarKey,
    avatarVariant: reqDoc.avatarVariant,
    joinedAt: new Date().toISOString(),
    todayMcqs: 0,
    weeklyMcqs: 0,
    streak: reqDoc.streak,
    lastStudiedDay: getLocalDayKey(),
  };

  const crewRef = doc(db, 'crews', crew.id);
  await runTransaction(db, async (tx) => {
    const snap = await tx.get(crewRef);
    if (!snap.exists()) {
      throw new Error('Crew no longer exists.');
    }
    const fresh = mapCrewSnapshot(snap.id, snap.data() as Record<string, any>);
    const effectiveLimit = Math.min(CREW_MAX_PAID_MEMBERS, fresh.maxMembers);
    if (
      fresh.members.length >= effectiveLimit ||
      fresh.memberUids.length >= CREW_MAX_PAID_MEMBERS
    ) {
      throw new Error(`Crew is full (${effectiveLimit}/${effectiveLimit} members).`);
    }
    const nextMembers = [...fresh.members.filter((m) => m.uid !== reqDoc.uid), newMember];
    const nextUids = Array.from(new Set([...fresh.memberUids, reqDoc.uid]));
    tx.update(crewRef, {
      members: nextMembers,
      memberUids: nextUids,
      memberCount: nextUids.length,
      updatedAt: serverTimestamp(),
    });
  });

  await deleteDoc(reqRef);

  await addDoc(collection(db, 'notifications'), {
    userId: reqDoc.uid,
    uid: reqDoc.uid,
    type: 'crew',
    title: `Welcome to ${crew.name}!`,
    message: `Your request to join ${crew.name} was approved.`,
    link: '/dashboard/crew',
    read: false,
    createdAt: serverTimestamp(),
  }).catch(() => {});
}

export function subscribeCrewJoinRequests(
  crewId: string,
  onUpdate: (requests: CrewJoinRequestDoc[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'crews', crewId, 'joinRequests'),
    where('status', '==', 'pending'),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CrewJoinRequestDoc[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, any>;
        const av = resolvePresetAvatar(d.id, data.avatarKey, data.avatarVariant);
        return {
          uid: d.id,
          displayName: String(data.displayName || 'Student'),
          email: String(data.email || ''),
          avatarKey: av.key,
          avatarVariant: av.variant,
          streak: Number(data.streak || 0),
          status: 'pending',
          createdAtMs: extractMs(data.createdAt),
        };
      });
      onUpdate(list);
    },
    (err) => {
      console.error('[boardlyCrewService] subscribeCrewJoinRequests error:', err);
      if (onError) onError(err);
      else onUpdate([]);
    }
  );
}

export function subscribeCrewReadStates(
  crewId: string,
  onUpdate: (states: Record<string, CrewReadState>) => void
): Unsubscribe {
  return onSnapshot(
    query(collection(db, 'crews', crewId, 'readState'), limit(30)),
    (snap) => {
      const map: Record<string, CrewReadState> = {};
      snap.forEach((d) => {
        const data = d.data() as Record<string, any>;
        map[d.id] = {
          uid: d.id,
          displayName: String(data.displayName || 'Student'),
          lastReadAtMs: Math.max(extractMs(data.lastReadAt), Number(data.lastReadAtMs || 0)),
          onlineAtMs: extractMs(data.onlineAt),
          typingAtMs: extractMs(data.typingAt),
        };
      });
      onUpdate(map);
    },
    () => {}
  );
}

export async function heartbeatCrewPresence(
  crewId: string,
  uid: string,
  displayName: string
): Promise<void> {
  await setDoc(
    doc(db, 'crews', crewId, 'readState', uid),
    {
      uid,
      displayName: displayName || 'Student',
      onlineAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

export const CREW_CHAT_READ_EVENT = 'boardly:crew-chat-read';

export async function markCrewChatRead(
  crewId: string,
  uid: string,
  displayName: string
): Promise<void> {
  if (!crewId || !uid || uid.startsWith('guest_')) return;
  const nowMs = Date.now();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(CREW_CHAT_READ_EVENT, {
        detail: { crewId, uid, lastReadAtMs: nowMs },
      })
    );
  }
  await setDoc(
    doc(db, 'crews', crewId, 'readState', uid),
    {
      uid,
      displayName: displayName || 'Student',
      lastReadAt: serverTimestamp(),
      lastReadAtMs: nowMs,
      onlineAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

export async function setCrewTypingState(
  crewId: string,
  uid: string,
  displayName: string,
  isTyping: boolean
): Promise<void> {
  await setDoc(
    doc(db, 'crews', crewId, 'readState', uid),
    {
      uid,
      displayName: displayName || 'Student',
      typingAt: isTyping ? serverTimestamp() : null,
      onlineAt: serverTimestamp(),
    },
    { merge: true }
  ).catch(() => {});
}

/**
 * Daily nudges: deterministic ID `${dayKey}_${toUid}` enforces max 1 nudge per member per day.
 * Writes a real notification document so the member's notification bell updates and rings.
 */
export function subscribeCrewTodayNudges(
  crewId: string,
  dayKey: string,
  onUpdate: (nudgedUids: Set<string>) => void
): Unsubscribe {
  const q = query(
    collection(db, 'crews', crewId, 'nudges'),
    where('dayKey', '==', dayKey),
    limit(50)
  );
  return onSnapshot(
    q,
    (snap) => {
      const set = new Set<string>();
      snap.forEach((d) => {
        const data = d.data() as Record<string, any>;
        if (data.toUid) set.add(String(data.toUid));
      });
      onUpdate(set);
    },
    (err) => {
      console.error('[boardlyCrewService] subscribeCrewTodayNudges error:', err);
    }
  );
}

export async function sendCrewMemberNudge(params: {
  crewId: string;
  crewName: string;
  fromUid: string;
  fromName: string;
  targetUid: string;
  targetName: string;
}): Promise<void> {
  const { crewId, crewName, fromUid, fromName, targetUid } = params;
  if (fromUid === targetUid) {
    throw new Error('You cannot nudge yourself.');
  }
  const dayKey = getLocalDayKey();
  const nudgeId = `${dayKey}_${targetUid}`;
  const nudgeRef = doc(db, 'crews', crewId, 'nudges', nudgeId);

  const existing = await getDoc(nudgeRef);
  if (existing.exists()) {
    throw new Error('Already nudged today (limit: 1 nudge per member per day).');
  }

  await setDoc(nudgeRef, {
    dayKey,
    fromUid,
    fromName: fromName || 'Crewmate',
    toUid: targetUid,
    createdAt: serverTimestamp(),
  });

  await addDoc(collection(db, 'notifications'), {
    userId: targetUid,
    uid: targetUid,
    actorId: fromUid,
    type: 'crew',
    title: `${fromName || 'A crewmate'} nudged you!`,
    message: `Keep ${crewName}'s streak alive — solve an MCQ today.`,
    link: '/dashboard/crew',
    read: false,
    createdAt: serverTimestamp(),
  }).catch(() => {});

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('boardly:bell-ring', { detail: { targetUid } }));
  }
}

export function subscribeCrewActivity(
  crewId: string,
  onUpdate: (items: CrewActivityItem[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'crews', crewId, 'activity'),
    orderBy('createdAt', 'desc'),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CrewActivityItem[] = snap.docs.map((d) => {
        const data = d.data() as Record<string, any>;
        return {
          id: d.id,
          uid: String(data.uid || ''),
          actorName: String(data.actorName || 'Student'),
          type: (data.type || 'mcq') as CrewActivityItem['type'],
          text: String(data.text || ''),
          count: typeof data.count === 'number' ? data.count : undefined,
          createdAtMs: extractMs(data.createdAt) || Date.now(),
        };
      });
      onUpdate(list);
    },
    (err) => {
      console.error('[boardlyCrewService] subscribeCrewActivity error:', err);
      if (onError) onError(err);
      else onUpdate([]);
    }
  );
}

function mapChatMessageDoc(d: QueryDocumentSnapshot): CrewChatMessage {
  const data = d.data() as Record<string, any>;
  const senderId = String(data.senderId || '');
  const av = resolvePresetAvatar(senderId, data.senderAvatarKey, data.senderAvatarVariant);
  return {
    id: d.id,
    senderId,
    senderName: String(data.senderName || 'Student'),
    senderAvatarKey: av.key,
    senderAvatarVariant: av.variant,
    text: String(data.text || ''),
    gif: data.gif && typeof data.gif === 'object' ? (data.gif as CrewGifPayload) : null,
    media: data.media && typeof data.media === 'object' ? (data.media as ChatMessageMedia) : null,
    replyTo:
      data.replyTo && typeof data.replyTo === 'object'
        ? {
            id: String(data.replyTo.id || ''),
            text: String(data.replyTo.text || ''),
            senderName:
              typeof data.replyTo.senderName === 'string' ? data.replyTo.senderName : undefined,
          }
        : null,
    reactions:
      data.reactions && typeof data.reactions === 'object'
        ? (data.reactions as Record<string, string>)
        : undefined,
    createdAtMs: extractMs(data.createdAt) || Date.now(),
    _snap: d,
  };
}

export function subscribeCrewMessages(
  crewId: string,
  pageSize: number,
  onUpdate: (messages: CrewChatMessage[], oldestSnap: QueryDocumentSnapshot | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const q = query(
    collection(db, 'crews', crewId, 'messages'),
    orderBy('createdAt', 'desc'),
    limit(pageSize)
  );
  return onSnapshot(
    q,
    (snap) => {
      const oldestSnap = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
      const mapped = snap.docs.map(mapChatMessageDoc).reverse();
      onUpdate(mapped, oldestSnap);
    },
    (err) => {
      onError?.(err);
    }
  );
}

export async function fetchOlderCrewMessages(
  crewId: string,
  cursor: QueryDocumentSnapshot,
  pageSize = 30
): Promise<{ messages: CrewChatMessage[]; oldestSnap: QueryDocumentSnapshot | null }> {
  const q = query(
    collection(db, 'crews', crewId, 'messages'),
    orderBy('createdAt', 'desc'),
    startAfter(cursor),
    limit(pageSize)
  );
  const snap = await getDocs(q);
  const oldestSnap = snap.docs.length > 0 ? snap.docs[snap.docs.length - 1] : null;
  const messages = snap.docs.map(mapChatMessageDoc).reverse();
  return { messages, oldestSnap };
}

export async function sendCrewChatMessage(params: {
  crewId: string;
  senderId: string;
  senderName: string;
  senderAvatarKey?: string;
  senderAvatarVariant?: MatrixAvatarVariant;
  text?: string;
  gif?: CrewGifPayload | null;
  media?: ChatMessageMedia | null;
  replyTo?: { id: string; text: string; senderName?: string } | null;
}): Promise<void> {
  const text = String(params.text || '').trim();
  const gif = params.gif || null;
  const media = params.media || null;

  if (!gif && !media && !text) return;
  if (text.length > MAX_CREW_MESSAGE_LENGTH) {
    throw new Error(`Message is too long (maximum ${MAX_CREW_MESSAGE_LENGTH} characters).`);
  }

  // Server-side validation for legacy bespoke CrewGifPayload sends (only when not sending unified media)
  if (gif && !media) {
    const token = await getIdTokenOrThrow();
    const res = await fetch('/api/crew/gifs/validate-send', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ gif }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data?.ok) {
      throw new Error(data?.error || 'Custom GIFs require Boardly Plus.');
    }
  }

  const av = resolvePresetAvatar(
    params.senderId,
    params.senderAvatarKey,
    params.senderAvatarVariant
  );

  const mediaKind: MediaPreviewKind | null = media
    ? ((media.kind === 'photo' ? 'image' : media.kind) as MediaPreviewKind)
    : gif
    ? 'gif'
    : null;

  const cleanPreview = formatChatPreview({
    text,
    mediaKind,
  }).slice(0, 120);

  await addDoc(collection(db, 'crews', params.crewId, 'messages'), {
    senderId: params.senderId,
    senderName: params.senderName || 'Student',
    senderAvatarKey: av.key,
    senderAvatarVariant: av.variant,
    text,
    ...(gif ? { gif } : {}),
    ...(media ? { media } : {}),
    ...(params.replyTo ? { replyTo: params.replyTo } : {}),
    createdAt: serverTimestamp(),
  });

  await updateDoc(doc(db, 'crews', params.crewId), {
    lastMessageText: cleanPreview,
    lastMessageSenderName: params.senderName || 'Student',
    lastMessageSenderId: params.senderId,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  }).catch(() => {});

  await markCrewChatRead(params.crewId, params.senderId, params.senderName);
}

export async function toggleCrewMessageReaction(
  crewId: string,
  messageId: string,
  uid: string,
  emoji: string,
  currentReactions?: Record<string, string>
): Promise<void> {
  const next = { ...(currentReactions || {}) };
  if (next[uid] === emoji) {
    delete next[uid];
  } else {
    next[uid] = emoji;
  }
  await updateDoc(doc(db, 'crews', crewId, 'messages', messageId), {
    reactions: next,
  });
}

export async function deleteCrewChatMessage(crewId: string, messageId: string): Promise<void> {
  await deleteDoc(doc(db, 'crews', crewId, 'messages', messageId));
}

// ============================================================================
// NAKAMA CAPTAIN APPLICATIONS (nakamaApplications/{uid})
// ============================================================================

export function subscribeMyNakamaApplication(
  uid: string,
  onUpdate: (app: NakamaApplicationDoc | null) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'nakamaApplications', uid),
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
        status: (d.status || 'pending') as NakamaApplicationDoc['status'],
        rejectionReason: typeof d.rejectionReason === 'string' ? d.rejectionReason : undefined,
        createdAtMs: extractMs(d.createdAt),
        reviewedAtMs: extractMs(d.reviewedAt) || undefined,
        reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
      });
    },
    (err) => {
      console.error('[boardlyCrewService] subscribeMyNakamaApplication error:', err);
      if (onError) onError(err);
      else onUpdate(null);
    }
  );
}

export async function submitNakamaApplication(params: {
  uid: string;
  displayName: string;
  email: string;
  track: CrewTrack;
  pitch: string;
  subjects?: string;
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
    throw new Error('You already have a pending Nakama Captain application.');
  }

  const payload = {
    uid: params.uid,
    displayName: params.displayName.trim() || 'Student',
    email: params.email || '',
    track: params.track,
    subjects: (params.subjects || '').trim().slice(0, 160),
    classLevel: (params.classLevel || params.track).trim().slice(0, 80),
    sampleQuizIdea: (params.sampleQuizIdea || '').trim().slice(0, 300),
    pitch: trimmedPitch,
    status: 'pending',
    rejectionReason: null,
    createdAt: serverTimestamp(),
  };

  await setDoc(ref, payload);

  // Best-effort mirror to captainApplications so admins reviewing either tab see it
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

export async function withdrawNakamaApplication(uid: string): Promise<void> {
  await deleteDoc(doc(db, 'nakamaApplications', uid));
}

export async function fetchAllNakamaApplicationsAdmin(): Promise<NakamaApplicationDoc[]> {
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
      status: (d.status || 'pending') as NakamaApplicationDoc['status'],
      rejectionReason: typeof d.rejectionReason === 'string' ? d.rejectionReason : undefined,
      createdAtMs: extractMs(d.createdAt),
      reviewedAtMs: extractMs(d.reviewedAt) || undefined,
      reviewedBy: typeof d.reviewedBy === 'string' ? d.reviewedBy : undefined,
    };
  });
}

export async function reviewNakamaApplicationServer(params: {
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
    throw new Error(data?.error || 'Failed to review Nakama Captain application.');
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
      type: 'crew',
      title:
        params.action === 'approve'
          ? 'You are now a Nakama Captain!'
          : 'Nakama Captain application update',
      message:
        params.action === 'approve'
          ? 'Your Nakama Captain application was approved. You now hold the Captain role on Boardly.'
          : `Your Nakama Captain application was not approved this time: ${
              params.reason || 'Criteria not met at this time.'
            } You can apply again anytime.`,
      link: '/dashboard/crew',
      read: false,
      createdAt: serverTimestamp(),
    }).catch(() => {});
  }

  return { ok: true, action: data.action };
}

// ============================================================================
// PLUS-ONLY USER GIF LIBRARY (users/{uid}/crewGifs + server R2 endpoints)
// ============================================================================

export function subscribeUserCrewGifs(
  uid: string,
  onUpdate: (gifs: CrewGifPayload[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'users', uid, 'crewGifs'),
    orderBy('createdAt', 'desc'),
    limit(60)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list: CrewGifPayload[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, any>;
          if (data.kind === 'file' && typeof data.url === 'string') {
            return {
              id: d.id,
              kind: 'file' as const,
              url: data.url,
              r2Key: data.r2Key,
              name: data.name,
              size: Number(data.size || 0),
              createdAt: extractMs(data.createdAt),
            };
          }
          if (data.kind === 'draw' && Array.isArray(data.frames) && data.frames.length > 0) {
            return {
              id: d.id,
              kind: 'draw' as const,
              frames: data.frames.filter((f: unknown) => typeof f === 'string'),
              r2Keys: Array.isArray(data.r2Keys) ? data.r2Keys : undefined,
              delayMs: Number(data.delayMs || 220),
              createdAt: extractMs(data.createdAt),
            };
          }
          if (data.kind === 'make' && typeof data.text === 'string') {
            return {
              id: d.id,
              kind: 'make' as const,
              text: data.text,
              caption: data.caption || '',
              motion: data.motion || 'bounce',
              bg: data.bg || 'dots',
              size: Number(data.size || 1),
              color: data.color || '#d71921',
              gradient: data.gradient || '',
              font: data.font || 'grot',
              textColor: data.textColor || 'auto',
              sticker: data.sticker || '',
              stickerLayout: data.stickerLayout || 'side',
              effect: data.effect || '',
              frame: data.frame || '',
              speed: data.speed || '',
              createdAt: extractMs(data.createdAt),
            };
          }
          return null;
        })
        .filter((x): x is CrewGifPayload => x !== null);
      onUpdate(list);
    },
    () => onUpdate([])
  );
}

function fileToBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const str = String(reader.result || '');
      resolve(str.includes(',') ? str.slice(str.indexOf(',') + 1) : str);
    };
    reader.onerror = () => reject(new Error('Could not read GIF file.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadCrewGifFile(uid: string, file: File): Promise<CrewFileGif> {
  if (file.type !== 'image/gif') {
    throw new Error('Pick a GIF file (image/gif only).');
  }
  if (file.size > 2 * 1024 * 1024) {
    throw new Error('Pick a GIF file under 2 MB.');
  }
  const token = await getIdTokenOrThrow();
  const dataBase64 = await fileToBase64(file);

  const res = await fetch('/api/crew/gifs/upload', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      fileName: file.name,
      mimeType: file.type,
      dataBase64,
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to upload GIF.');
  }

  const gif: CrewFileGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function saveDrawnCrewGif(
  uid: string,
  frameDataUrls: string[],
  delayMs: number
): Promise<CrewDrawGif> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/crew/gifs/draw', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ frames: frameDataUrls, delayMs }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to save drawing.');
  }

  const gif: CrewDrawGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function saveMadeCrewGif(
  uid: string,
  settings: Omit<CrewMakeGif, 'id' | 'kind' | 'createdAt'>
): Promise<CrewMakeGif> {
  const token = await getIdTokenOrThrow();
  const res = await fetch('/api/crew/gifs/make', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify(settings),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok || !data?.gif) {
    throw new Error(data?.error || 'Failed to save GIF.');
  }

  const gif: CrewMakeGif = data.gif;
  await setDoc(doc(db, 'users', uid, 'crewGifs', gif.id), {
    ...gif,
    createdAt: serverTimestamp(),
  });
  return gif;
}

export async function removeUserCrewGif(uid: string, gifId: string): Promise<void> {
  await deleteDoc(doc(db, 'users', uid, 'crewGifs', gifId));
}

// ============================================================================
// ADMIN DRY-RUN SCANNER & CONFIRMED CLEANUP FOR SYNTHETIC HEALTHCHECK RECORDS
// ============================================================================

export interface HealthcheckDryRunCrew {
  id: string;
  path: string;
  name: string;
  code: string;
  memberCount: number;
  syntheticMembers: Array<{ uid: string; displayName: string; email?: string }>;
  realMemberUids: string[];
  subcollectionDocPaths: string[];
}

export interface HealthcheckDryRunMessage {
  crewId: string;
  messageId: string;
  path: string;
  senderName: string;
  preview: string;
}

export interface HealthcheckDryRunUser {
  uid: string;
  path: string;
  displayName: string;
  email: string;
  action: 'delete_synthetic_user' | 'unlink_crew_id_only';
}

export interface HealthcheckDryRunReport {
  scannedAt: number;
  crews: HealthcheckDryRunCrew[];
  chatMessages: HealthcheckDryRunMessage[];
  users: HealthcheckDryRunUser[];
  totalSyntheticMembers: number;
}

/**
 * DRY RUN ONLY (read-only): scans Firestore `crews`, crew subcollections (`messages`,
 * `activity`, `readState`, `nudges`, `joinRequests`), and `users` for records containing
 * "healthcheck" or "Synthetic Cadet". Does NOT delete or modify anything.
 */
export async function scanHealthcheckRecordsDryRun(): Promise<HealthcheckDryRunReport> {
  const crews: HealthcheckDryRunCrew[] = [];
  const chatMessages: HealthcheckDryRunMessage[] = [];
  const users: HealthcheckDryRunUser[] = [];
  const healthcheckCrewIds = new Set<string>();
  let totalSyntheticMembers = 0;

  const crewsSnap = await getDocs(query(collection(db, 'crews'), limit(200)));

  for (const d of crewsSnap.docs) {
    const raw = d.data() as Record<string, any>;
    const isHcCrew = isSyntheticHealthcheckCrew(d.id, raw);
    const rawMembers: any[] = Array.isArray(raw.members) ? raw.members : [];

    if (isHcCrew) {
      healthcheckCrewIds.add(d.id);
      const syntheticMembers: Array<{ uid: string; displayName: string; email?: string }> = [];
      const realMemberUids: string[] = [];

      for (const m of rawMembers) {
        if (!m || typeof m !== 'object') continue;
        const mUid = String(m.uid || '');
        const mName = String(m.displayName || m.name || '');
        const mEmail = String(m.email || '');
        if (isHealthcheckText(mUid) || isHealthcheckText(mName) || isHealthcheckText(mEmail)) {
          syntheticMembers.push({ uid: mUid, displayName: mName, email: mEmail || undefined });
          totalSyntheticMembers += 1;
        } else if (mUid) {
          realMemberUids.push(mUid);
        }
      }

      const subcollectionDocPaths: string[] = [];
      for (const sub of ['messages', 'activity', 'readState', 'nudges', 'joinRequests']) {
        try {
          const subSnap = await getDocs(query(collection(db, 'crews', d.id, sub), limit(100)));
          subSnap.forEach((sd) => {
            const path = `crews/${d.id}/${sub}/${sd.id}`;
            subcollectionDocPaths.push(path);
            if (sub === 'messages') {
              const md = sd.data() as Record<string, any>;
              chatMessages.push({
                crewId: d.id,
                messageId: sd.id,
                path,
                senderName: String(md.senderName || 'Unknown'),
                preview: String(md.text || (md.gif ? '[GIF]' : '')).slice(0, 80),
              });
            }
          });
        } catch {
          // Ignore inaccessible subcollections during read-only scan
        }
      }

      crews.push({
        id: d.id,
        path: `crews/${d.id}`,
        name: String(raw.name || d.id),
        code: String(raw.code || ''),
        memberCount: Math.max(rawMembers.length, Array.isArray(raw.memberUids) ? raw.memberUids.length : 0),
        syntheticMembers,
        realMemberUids,
        subcollectionDocPaths,
      });
    } else {
      // Also check real crews for any stray healthcheck/Synthetic Cadet chat messages
      try {
        const msgSnap = await getDocs(query(collection(db, 'crews', d.id, 'messages'), limit(50)));
        msgSnap.forEach((mdDoc) => {
          const md = mdDoc.data() as Record<string, any>;
          if (
            isHealthcheckText(md.senderId) ||
            isHealthcheckText(md.senderName) ||
            isHealthcheckText(md.text)
          ) {
            chatMessages.push({
              crewId: d.id,
              messageId: mdDoc.id,
              path: `crews/${d.id}/messages/${mdDoc.id}`,
              senderName: String(md.senderName || 'Unknown'),
              preview: String(md.text || '').slice(0, 80),
            });
          }
        });
      } catch {
        // Non-member cannot read private messages of unrelated crews
      }
    }
  }

  // Scan users collection for synthetic healthcheck user docs or real users linked to a healthcheck crewId
  try {
    const usersSnap = await getDocs(query(collection(db, 'users'), limit(300)));
    usersSnap.forEach((ud) => {
      const data = ud.data() as Record<string, any>;
      const uid = ud.id;
      const dName = String(data.displayName || data.name || '');
      const email = String(data.email || '');
      const linkedCrewId = String(data.crewId || '');

      const isSyntheticUser =
        isHealthcheckText(uid) || isHealthcheckText(dName) || isHealthcheckText(email);
      if (isSyntheticUser) {
        users.push({
          uid,
          path: `users/${uid}`,
          displayName: dName || uid,
          email,
          action: 'delete_synthetic_user',
        });
      } else if (linkedCrewId && healthcheckCrewIds.has(linkedCrewId)) {
        users.push({
          uid,
          path: `users/${uid}`,
          displayName: dName || uid,
          email,
          action: 'unlink_crew_id_only',
        });
      }
    });
  } catch {
    // Non-admin accounts cannot list users collection
  }

  return {
    scannedAt: Date.now(),
    crews,
    chatMessages,
    users,
    totalSyntheticMembers,
  };
}

/**
 * Deletes ONLY the confirmed healthcheck / Synthetic Cadet records from a prior dry-run report.
 * Never deletes real user profiles — only clears `crewId: null` if a real user was linked to a healthcheck crew.
 */
export async function deleteConfirmedHealthcheckRecords(
  report: HealthcheckDryRunReport
): Promise<{ deletedDocs: number; unlinkedUsers: number }> {
  let deletedDocs = 0;
  let unlinkedUsers = 0;

  // 1. Delete subcollection docs & crew docs for synthetic healthcheck crews
  for (const c of report.crews) {
    if (!isHealthcheckText(c.id) && !isHealthcheckText(c.name) && c.syntheticMembers.length === 0) {
      continue;
    }
    for (const subPath of c.subcollectionDocPaths) {
      const segments = subPath.split('/');
      if (segments.length === 4) {
        await deleteDoc(doc(db, segments[0], segments[1], segments[2], segments[3])).catch(() => {});
        deletedDocs += 1;
      }
    }
    await deleteDoc(doc(db, 'crews', c.id));
    deletedDocs += 1;
  }

  // 2. Delete any stray synthetic chat messages on non-healthcheck crews
  const deletedCrewIds = new Set(report.crews.map((c) => c.id));
  for (const m of report.chatMessages) {
    if (deletedCrewIds.has(m.crewId)) continue;
    await deleteDoc(doc(db, 'crews', m.crewId, 'messages', m.messageId)).catch(() => {});
    deletedDocs += 1;
  }

  // 3. Delete synthetic users OR unlink real users' stale crewId safely
  for (const u of report.users) {
    if (u.action === 'delete_synthetic_user' && (isHealthcheckText(u.uid) || isHealthcheckText(u.email))) {
      await deleteDoc(doc(db, 'users', u.uid)).catch(() => {});
      deletedDocs += 1;
    } else if (u.action === 'unlink_crew_id_only') {
      await setDoc(
        doc(db, 'users', u.uid),
        {
          crewId: null,
          isCrewMember: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true }
      ).catch(() => {});
      unlinkedUsers += 1;
    }
  }

  return { deletedDocs, unlinkedUsers };
}
