import { useState, useEffect, useCallback } from 'react';
import { useAuth } from '@/contexts/AuthContext';
import { useUserProfile } from './useUserProfile';
import { MAX_CREW_MEMBERS } from '@/constants/limits';
import { readSwrCache, writeSwrCache } from '@/lib/swrCache';
import {
  getMyCrewD1,
  createCrewD1,
  joinCrewD1,
  deleteCrewD1,
  removeCrewMemberD1,
  updateCrewSettings,
  type D1Crew,
  type D1CrewMember,
} from '@/services/crewService';

export interface CrewMember {
  uid: string;
  displayName: string;
  email: string;
  joinedAt: string;
  role: 'leader' | 'member';
  status?: 'active' | 'suspended';
  activeToday?: boolean;
  questionsSolved?: number;
  streak?: number;
  isPro?: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  plan?: 'free' | 'pro' | 'plus' | 'max';
  planTier?: 'free' | 'pro' | 'plus' | 'max';
  proBadge?: string | null;
  plusBadge?: number | null;
  avatarKey?: string;
  avatarVariant?: string;
  equipped?: {
    effect?: string | null;
    frame?: string | null;
    nameplate?: string | null;
    avatar?: string | null;
  };
}

export interface CrewDoc {
  id: string;
  name: string;
  code: string;
  leaderId: string;
  leaderName: string;
  proBadge?: string | null;
  plusBadge?: number | null;
  goalQuestions: number;
  currentQuestions: number;
  members: CrewMember[];
  memberUids: string[];
  maxMembers: number;
  isLocked: boolean;
  streak: number;
  hasProMember?: boolean;
  hasPlusMember?: boolean;
  hasMaxMember?: boolean;
  effectivePlan?: 'free' | 'pro' | 'plus' | 'max';
  weakChapters?: { chapter: string; errorCount: number }[];
  tier?: 'free' | 'paid';
  paid_until?: string | null;
  avatarKey?: string;
  avatarVariant?: string;
  joinMode?: 'direct' | 'request';
  minStreak?: number;
  createdAt?: unknown;
}

export function generateCrewCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let res = '';
  for (let i = 0; i < 6; i++) {
    res += chars.charAt(Math.floor(Math.random() * chars.length));
  }
  return res;
}

function mapD1ToCrewDoc(crew: D1Crew, members: D1CrewMember[]): CrewDoc {
  const mappedMembers: CrewMember[] = members.map((m) => {
    const rawBadge = (m as any).proBadge || null;
    const rawPlusBadge = typeof (m as any).plusBadge === 'number' ? (m as any).plusBadge : null;
    const isMaxMember =
      (m as any).plan === 'max' ||
      (m as any).planTier === 'max' ||
      Boolean((m as any).isMax);
    const isPlusMember =
      isMaxMember ||
      (m as any).plan === 'plus' ||
      (m as any).planTier === 'plus' ||
      Boolean((m as any).isPlus) ||
      rawPlusBadge !== null;
    const isProMember =
      isPlusMember ||
      (m as any).plan === 'pro' ||
      (m as any).planTier === 'pro' ||
      Boolean((m as any).isPro) ||
      (typeof rawBadge === 'string' && rawBadge.trim().length > 0);
    const memberTier: 'free' | 'pro' | 'plus' | 'max' = isMaxMember
      ? 'max'
      : isPlusMember
      ? 'plus'
      : isProMember
      ? 'pro'
      : 'free';
    return {
      uid: m.userUid,
      displayName: m.userName || 'Student',
      email: m.userEmail || '',
      joinedAt: new Date(m.joinedAt || Date.now()).toISOString(),
      role: m.role === 'captain' ? 'leader' : 'member',
      status: m.status,
      activeToday: true,
      questionsSolved: 0,
      streak: 1,
      isPro: isProMember,
      isPlus: isPlusMember,
      isMax: isMaxMember,
      plan: memberTier,
      planTier: memberTier,
      proBadge: rawBadge,
      plusBadge: rawPlusBadge,
    };
  });

  if (mappedMembers.length === 0) {
    const rawCrewBadge = (crew as any).proBadge || null;
    const rawCrewPlusBadge =
      typeof (crew as any).plusBadge === 'number' ? (crew as any).plusBadge : null;
    const crewIsMax = (crew as any).effectivePlan === 'max';
    const crewIsPlus =
      crewIsMax || (crew as any).effectivePlan === 'plus' || rawCrewPlusBadge !== null;
    const crewIsPro =
      crewIsPlus ||
      (crew as any).effectivePlan === 'pro' ||
      Boolean((crew as any).hasProMember) ||
      (typeof rawCrewBadge === 'string' && rawCrewBadge.trim().length > 0);
    const captainTier: 'free' | 'pro' | 'plus' | 'max' = crewIsMax
      ? 'max'
      : crewIsPlus
      ? 'plus'
      : crewIsPro
      ? 'pro'
      : 'free';
    mappedMembers.push({
      uid: crew.captainUid,
      displayName: crew.captainName || 'Captain',
      email: crew.captainEmail || '',
      joinedAt: new Date(crew.createdAt || Date.now()).toISOString(),
      role: 'leader',
      status: 'active',
      activeToday: true,
      questionsSolved: 0,
      streak: 1,
      isPro: crewIsPro,
      isPlus: crewIsPlus,
      isMax: crewIsMax,
      plan: captainTier,
      planTier: captainTier,
      proBadge: rawCrewBadge,
      plusBadge: rawCrewPlusBadge,
    });
  }

  const hasMaxMember =
    mappedMembers.some((m) => m.isMax || m.plan === 'max') ||
    (crew as any).effectivePlan === 'max' ||
    Boolean((crew as any).hasMaxMember);

  const hasPlusMember =
    hasMaxMember ||
    mappedMembers.some((m) => m.isPlus || m.plan === 'plus') ||
    (crew as any).effectivePlan === 'plus' ||
    Boolean((crew as any).hasPlusMember);

  const hasProMember =
    hasPlusMember ||
    mappedMembers.some((m) => m.isPro || m.plan === 'pro') ||
    (crew as any).effectivePlan === 'pro' ||
    Boolean((crew as any).hasProMember);

  const effectivePlan: 'free' | 'pro' | 'plus' | 'max' = hasMaxMember
    ? 'max'
    : hasPlusMember
    ? 'plus'
    : hasProMember
    ? 'pro'
    : 'free';

  return {
    id: crew.id,
    name: crew.name,
    code: crew.code,
    leaderId: crew.captainUid,
    leaderName: crew.captainName,
    proBadge: (crew as any).proBadge || null,
    plusBadge: typeof (crew as any).plusBadge === 'number' ? (crew as any).plusBadge : null,
    goalQuestions: 500,
    currentQuestions: 0,
    members: mappedMembers,
    memberUids: mappedMembers.map((m) => m.uid),
    maxMembers: MAX_CREW_MEMBERS,
    isLocked: crew.status === 'suspended',
    streak: 1,
    hasProMember,
    hasPlusMember,
    effectivePlan,
    weakChapters: [],
    tier: hasProMember ? 'paid' : 'free',
    createdAt: crew.createdAt,
  };
}

export function useStudyCrew() {
  const { user } = useAuth();
  const { profile } = useUserProfile();

  const crewCacheKey = user?.uid ? `crew:my:${user.uid}` : '';
  const initialCached = crewCacheKey
    ? readSwrCache<{ hasCrew: boolean; crew: CrewDoc | null }>(crewCacheKey)?.data ?? null
    : null;

  const [crew, setCrew] = useState<CrewDoc | null>(() => initialCached?.crew ?? null);
  const [loading, setLoading] = useState(() => !initialCached);
  const [error, setError] = useState<string | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const retry = useCallback(() => {
    setError(null);
    setLoading(true);
    setRetryCount((c) => c + 1);
  }, []);

  useEffect(() => {
    if (!user) {
      setCrew(null);
      setLoading(false);
      setError(null);
      return;
    }

    let isMounted = true;
    let settled = false;
    const cachedNow = crewCacheKey
      ? readSwrCache<{ hasCrew: boolean; crew: CrewDoc | null }>(crewCacheKey)?.data ?? null
      : null;
    if (cachedNow && retryCount === 0) {
      setCrew(cachedNow.crew);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    const timeoutId = window.setTimeout(() => {
      if (!isMounted || settled) return;
      settled = true;
      setLoading(false);
      if (!cachedNow) {
        setError('Loading Study Squads timed out. Please check your connection and try again.');
      }
    }, 10000);

    getMyCrewD1()
      .then(({ crew: d1Crew, members }) => {
        if (!isMounted || settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (!d1Crew) {
          setCrew(null);
          if (crewCacheKey) {
            writeSwrCache(
              crewCacheKey,
              { hasCrew: false, crew: null },
              { freshTtlMs: 30_000, maxStaleMs: 10 * 60_000, persist: true }
            );
          }
        } else {
          const mapped = mapD1ToCrewDoc(d1Crew, members);
          setCrew(mapped);
          if (crewCacheKey) {
            writeSwrCache(
              crewCacheKey,
              { hasCrew: true, crew: mapped },
              { freshTtlMs: 30_000, maxStaleMs: 10 * 60_000, persist: true }
            );
          }
        }
      })
      .catch((err: any) => {
        if (!isMounted || settled) return;
        settled = true;
        window.clearTimeout(timeoutId);
        if (!cachedNow) {
          setError(err?.message || 'Could not load study crew.');
        }
      })
      .finally(() => {
        if (isMounted) setLoading(false);
      });

    return () => {
      isMounted = false;
      window.clearTimeout(timeoutId);
    };
  }, [user, retryCount, crewCacheKey]);

  const createCrew = useCallback(
    async (name: string): Promise<CrewDoc> => {
      if (!user) throw new Error('You must be signed in to create a crew.');
      if (!name.trim()) throw new Error('Please provide a valid crew name.');

      const created = await createCrewD1({
        name: name.trim(),
        captainName: profile?.displayName || user.displayName || 'Captain',
        captainEmail: user.email || '',
      });
      const docObj = mapD1ToCrewDoc(created, []);
      setCrew(docObj);
      return docObj;
    },
    [user, profile]
  );

  const joinCrewByCode = useCallback(
    async (code: string): Promise<CrewDoc> => {
      if (!user) throw new Error('You must be signed in to join a crew.');
      const cleanCode = code.trim().toUpperCase();
      if (!cleanCode) throw new Error('Please enter a valid invite code.');

      await joinCrewD1(cleanCode);
      const { crew: d1Crew, members } = await getMyCrewD1();
      if (!d1Crew) throw new Error('Crew joined, but could not load crew details.');
      const docObj = mapD1ToCrewDoc(d1Crew, members);
      setCrew(docObj);
      return docObj;
    },
    [user]
  );

  const leaveCrew = useCallback(async () => {
    if (!user || !crew) return;
    if (crew.leaderId === user.uid) {
      await deleteCrewD1(crew.id);
    } else {
      await removeCrewMemberD1(crew.id, user.uid);
    }
    setCrew(null);
  }, [user, crew]);

  const transferLeadership = useCallback(
    async (newLeaderUid: string) => {
      if (!user || !crew) return;
      const target = crew.members.find((m) => m.uid === newLeaderUid);
      if (!target) throw new Error('Member not found.');
      await updateCrewSettings(crew.id, { name: crew.name });
      retry();
    },
    [user, crew, retry]
  );

  const toggleLock = useCallback(async () => {
    if (!user || !crew) return;
    setCrew((prev) => (prev ? { ...prev, isLocked: !prev.isLocked } : null));
  }, [user, crew]);

  const regenerateCode = useCallback(async () => {
    const newCode = generateCrewCode();
    setCrew((prev) => (prev ? { ...prev, code: newCode } : null));
    return newCode;
  }, []);

  const kickMember = useCallback(
    async (memberUid: string) => {
      if (!user || !crew) return;
      await removeCrewMemberD1(crew.id, memberUid);
      setCrew((prev) =>
        prev
          ? {
              ...prev,
              members: prev.members.filter((m) => m.uid !== memberUid),
              memberUids: prev.memberUids.filter((id) => id !== memberUid),
            }
          : null
      );
    },
    [user, crew]
  );

  return {
    crew,
    loading,
    error,
    retry,
    createCrew,
    joinCrewByCode,
    leaveCrew,
    transferLeadership,
    toggleLock,
    regenerateCode,
    kickMember,
  };
}

export default useStudyCrew;
