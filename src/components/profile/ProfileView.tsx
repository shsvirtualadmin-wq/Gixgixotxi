import { KobanIcon } from '@/components/koban/KobanIcon';
import { knownCounter } from '@/utils/studentDashboardState';
import { tagBodi, rememberPortrait } from './bodiSource';
import type { Look as BodiLook } from './BodiArt';
import { ProfilePortrait } from './ProfilePortrait';
import { profileLevels } from '@/lib/profileLevels';
import { BodiStudio } from './BodiStudio';
import './communityProfile.css';
import React, { useEffect, useState, useRef, useCallback, useMemo } from 'react';
import {
  doc,
  getDoc,
  updateDoc,
  onSnapshot,
} from 'firebase/firestore';
import { updateProfile as updateFirebaseAuthProfile } from 'firebase/auth';
import { db } from '@/lib/firebase';
import { useAuth } from '@/contexts/AuthContext';
import { useLocation, useNavigate } from 'react-router-dom';
import { navigateToParentRoute } from '@/utils/navigationParentMap';
import { scrollPageToTop } from '@/utils/scrollContainer';
import {
  Edit2,
  UserPlus,
  UserCheck,
  Check,
  X,
  Crown,
  Share2,
  Ban,
  AlertCircle,
  Settings,
  ChevronLeft,
  RefreshCw,
  Lock,
  Sparkles,
  Image as ImageIcon,
  Trash2,
} from 'lucide-react';
import type { PublicProfile, EquippedCosmetics } from '@/types';
import {
  getPublicProfile,
  getPublicProfiles,
  syncPublicProfile,
  saveProfileToD1Backend,
  broadcastPublicProfileUpdate,
  type PublicProfile as ServicePublicProfile,
} from '@/services/publicProfileService';
import { invalidateCommonsPostsCache } from '@/services/commonsService';
import {
  followUser,
  unfollowUser,
  checkIsFollowing,
  getFollowCounts,
  getCanonicalFollowList,
  getCachedCanonicalFollowList,
  getCachedFollowCount,
} from '@/services/followService';
import { UserAvatar } from '@/components/ui/UserAvatar';
import { Banner } from '@/components/ui/UserMedia';
import {
  canUseCustomMedia,
  getAvatar,
  getBanner,
  sanitizeCustomMediaUrl,
  writeCachedUserMedia,
} from '@/lib/userMedia';
import { BoardlySelect, type BoardlySelectGroup } from '@/components/ui/BoardlySelect';
import { UserBadges } from '@/components/ui/UserBadges';
import { PlanBadgeSkeleton } from '@/components/layout/PlanBadge';
import { useEffectivePlan } from '@/hooks/useEffectivePlan';
import { useTrialStatus } from '@/components/plans/PlanTrial';
import { resolveProfileMediaAccess } from '@/lib/profileMediaAccess';
import { type PlanTier } from '@/lib/planTier';
import { resolveUserBadges } from '@/lib/userBadges';
import { useWallet } from '@/hooks/useWallet';
import {
  PROFILE_STATUS_OPTIONS,
  findRoleOption,
  getProfileStatusOption,
  getVisibleRoleGroups,
  highestStaffRank,
  normalizeProfileStatus,
  normalizeStaffRank,
  resolveProfileRoleSelection,
  validateProfileBio,
  validateProfileDisplayName,
  validateProfileUsername,
  type ProfileStatusValue,
} from '@/lib/profileRoles';
import { getDisplayName, getUsernameHandle, getRawUsername } from '@/utils/displayName';
import { getEquippedLoadout } from '@/utils/userStateSource';
import { useBodyScrollLock } from '@/utils/scrollLock';
import { ProfilePostsSection } from './ProfilePostsSection';
import { ProfileLevelCollection, ProfileLevelShield } from './ProfileLevelBadge';
import { PracticeEmailPreference } from './PracticeEmailPreference';
import { MockExamEmailPreference } from "./MockExamEmailPreference";
import { useProfileLevel } from './useProfileLevel';
import { useLanguage } from '@/contexts/LanguageContext';

const PROFILE_REQUEST_TIMEOUT_MS = 10_000;
const FOLLOW_LIST_PAGE_SIZE = 50;
const PROFILE_SWR_PREFIX = 'boardly_profile_swr_v1_';

interface FollowListItem {
  uid: string;
  displayName: string;
  username: string;
  avatar?: string;
  equippedAvatar?: string;
  avatarUrl?: string | null;
  avatar_url?: string | null;
  customAvatarUrl?: string | null;
  photoURL?: string;
  frame?: string;
  equippedFrame?: string;
  level: number;
  role?: string;
  customRole?: string;
  plusBadge?: number | null;
  plus_badge_design?: number | null;
  plus_badge_visible?: boolean;
  proBadge?: string | null;
  proBadgeDesign?: string | null;
  proBadgeVisible?: boolean;
  plan?: string | null;
  planTier?: string | null;
  isPro?: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  isPremium?: boolean;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  followedAt?: number;
}

function normalizeFollowListItem(raw: any): FollowListItem | null {
  const itemUid = String(raw?.uid || '').trim();
  if (!itemUid) return null;

  const cleanUsername = getRawUsername({ username: raw?.username }) || '';
  const cleanDisplayName = getDisplayName({
    display_name: raw?.display_name ?? raw?.displayName,
    username: cleanUsername,
  });

  const rawAvatar = typeof raw?.avatar === 'string' ? raw.avatar.trim() : '';
  const resolvedPhotoURL =
    sanitizeCustomMediaUrl(raw?.customAvatarUrl) ||
    sanitizeCustomMediaUrl(raw?.avatarUrl) ||
    sanitizeCustomMediaUrl(raw?.avatar_url) ||
    sanitizeCustomMediaUrl(raw?.photoURL) ||
    sanitizeCustomMediaUrl(rawAvatar) ||
    '';
  const rawEquipped =
    typeof raw?.equippedAvatar === 'string' && raw.equippedAvatar.trim()
      ? raw.equippedAvatar.trim()
      : '';
  const resolvedEquippedAvatar =
    rawEquipped && rawEquipped.toLowerCase() !== 'custom'
      ? rawEquipped
      : resolvedPhotoURL
        ? 'custom'
        : rawAvatar && rawAvatar.toLowerCase() !== 'custom'
          ? rawAvatar
          : 'avatar-1';

  const resolvedFrame =
    typeof raw?.equippedFrame === 'string' && raw.equippedFrame.trim()
      ? raw.equippedFrame.trim()
      : typeof raw?.frame === 'string' && raw.frame.trim()
        ? raw.frame.trim()
        : 'none';

  const resolvedLevel = Math.max(1, Number(raw?.level ?? raw?.stats?.level ?? 1) || 1);

  const resolvedPlusBadge =
    typeof raw?.plusBadge === 'number'
      ? raw.plusBadge
      : typeof raw?.plus_badge_design === 'number'
        ? raw.plus_badge_design
        : null;

  const rawProValue =
    typeof raw?.proBadge === 'string'
      ? raw.proBadge
      : typeof raw?.proBadgeDesign === 'string'
        ? raw.proBadgeDesign
        : null;
  const resolvedProBadge = rawProValue || null;
  const resolvedPlanTier =
    typeof raw?.planTier === 'string' && raw.planTier.trim()
      ? raw.planTier.trim()
      : typeof raw?.plan === 'string' && raw.plan.trim()
        ? raw.plan.trim()
        : undefined;

  return {
    uid: itemUid,
    displayName: cleanDisplayName,
    username: cleanUsername,
    avatar: (rawAvatar && rawAvatar.toLowerCase() !== 'custom' ? rawAvatar : '') || resolvedPhotoURL || resolvedEquippedAvatar,
    equippedAvatar: resolvedEquippedAvatar,
    avatarUrl: resolvedPhotoURL || null,
    avatar_url: resolvedPhotoURL || null,
    customAvatarUrl: resolvedPhotoURL || null,
    photoURL: resolvedPhotoURL || undefined,
    frame: resolvedFrame,
    equippedFrame: resolvedFrame,
    level: resolvedLevel,
    role: typeof raw?.role === 'string' ? raw.role : undefined,
    customRole: typeof raw?.customRole === 'string' ? raw.customRole : undefined,
    plusBadge: resolvedPlusBadge,
    plus_badge_design: resolvedPlusBadge,
    plus_badge_visible: resolvedPlusBadge !== null,
    proBadge: resolvedProBadge,
    proBadgeDesign: resolvedProBadge,
    proBadgeVisible: resolvedProBadge !== null,
    plan: resolvedPlanTier,
    planTier: resolvedPlanTier,
    isPro: typeof raw?.isPro === 'boolean' ? raw.isPro : undefined,
    isPlus: typeof raw?.isPlus === 'boolean' ? raw.isPlus : undefined,
    isMax: typeof raw?.isMax === 'boolean' ? raw.isMax : undefined,
    isPremium: typeof raw?.isPremium === 'boolean' ? raw.isPremium : undefined,
    isAdmin: typeof raw?.isAdmin === 'boolean' ? raw.isAdmin : undefined,
    isSuperAdmin: typeof raw?.isSuperAdmin === 'boolean' ? raw.isSuperAdmin : undefined,
    followedAt: typeof raw?.followedAt === 'number' ? raw.followedAt : undefined,
  };
}

function withTimeout<T>(promise: Promise<T>, ms = PROFILE_REQUEST_TIMEOUT_MS, label = 'Request'): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = window.setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s`));
    }, ms);
    promise.then(
      (val) => {
        window.clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        window.clearTimeout(timer);
        reject(err);
      }
    );
  });
}

function toSafeCount(val: unknown): number {
  const n = Number(val);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0;
}

export function computeLevelFromStats(stats: {
  xp?: number;
  testsCompleted?: number;
  questionsAnswered?: number;
  streakDays?: number;
}): {
  level: number;
  xp: number;
  currentLevelXp: number;
  nextLevelXp: number;
  progressPercent: number;
} {
  const rawXp =
    typeof stats.xp === 'number' && stats.xp > 0
      ? stats.xp
      : (stats.testsCompleted || 0) * 120 +
        (stats.questionsAnswered || 0) * 8 +
        (stats.streakDays || 0) * 50;
  const xp = Math.max(0, Math.floor(rawXp));
  const xpPerLevel = 500;
  const level = Math.max(1, Math.floor(xp / xpPerLevel) + 1);
  const currentLevelXp = xp % xpPerLevel;
  const nextLevelXp = xpPerLevel;
  const progressPercent = Math.min(
    100,
    Math.max(4, Math.round((currentLevelXp / nextLevelXp) * 100))
  );
  return { level, xp, currentLevelXp, nextLevelXp, progressPercent };
}

export interface ProfileViewProps {
  targetUid?: string | null;
  isFullPage?: boolean;
  editInitially?: boolean;
  isModal?: boolean;
  onClose?: () => void;
  data?: Record<string, any>;
  isOwnProfile?: boolean;
  previewMode?: boolean;
  onEditProfile?: () => void;
  onFollow?: () => void;
  onShare?: () => void;
}

type ProfileTabId = 'overview';

interface EquippedCosmeticsMap extends EquippedCosmetics {
  profileBanner?: string | null;
  avatarFrame?: string | null;
  profileEffect?: string | null;
}

interface ProfileViewStats {
  streakDays: number;
  testsCompleted: number;
  questionsAnswered: number;
  accuracyRate: number;
  xp: number;
  level?: number;
}

// The profile screen stitches together public, own-account, and preview data.
// It is not the persisted public profile document.
interface EnrichedProfile extends Pick<PublicProfile,
  'uid' | 'displayName' | 'username' | 'customRole' | 'studentId' | 'role' | 'photoURL'
> {
  stats: ProfileViewStats;
  nameplate?: string | null;
  display_name?: string;
  realName?: string;
  bio?: string;
  status?: string;
  accent?: string;
  shortId?: string;
  avatarUrl?: string | null;
  customAvatarUrl?: string | null;
  bannerUrl?: string | null;
  customBannerUrl?: string | null;
  equippedAvatar?: string;
  equippedFrame?: string;
  equippedBanner?: string;
  equippedTitle?: string;
  equippedBadges?: string[];
  equippedCosmetics?: EquippedCosmeticsMap;
  followersCount?: number;
  followingCount?: number;
  isBanned?: boolean;
  proBadge?: string | null;
  rawProBadge?: string | null;
  plusBadge?: number | null;
  plus_badge_design?: number | null;
  plus_badge_visible?: boolean;
  plus_badge_id?: number | null;
  plan?: string | null;
  planTier?: string | null;
  planId?: string | null;
  isPro?: boolean;
  isPlus?: boolean;
  isMax?: boolean;
  isPremium?: boolean;
  proUntil?: any;
  plusUntil?: any;
  maxUntil?: any;
  planExpiresAt?: any;
  premiumExpiresAt?: any;
  proPlanId?: string | null;
  plusPlanId?: string | null;
  maxPlanId?: string | null;
  premiumSource?: string | null;
  isExaminer?: boolean;
  isCaptain?: boolean;
  captainStatus?: string | null;
  isAdmin?: boolean;
  isSuperAdmin?: boolean;
  kobans?: number;
}

function deriveDeterministicShortId(uid: string): string {
  if (!uid) return '10000';
  let hash = 2166136261;
  for (let i = 0; i < uid.length; i++) {
    hash ^= uid.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const num = (Math.abs(hash) % 90000) + 10000;
  return String(num);
}

function readCachedProfile(uid: string): EnrichedProfile | null {
  if (!uid || typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(`${PROFILE_SWR_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { savedAt?: number; data?: EnrichedProfile };
    if (!parsed?.data || parsed.data.uid !== uid) return null;
    return parsed.data;
  } catch {
    return null;
  }
}

function writeCachedProfile(uid: string, data: EnrichedProfile): void {
  if (!uid || typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(
      `${PROFILE_SWR_PREFIX}${uid}`,
      JSON.stringify({ savedAt: Date.now(), data })
    );
  } catch {
    // ignore storage quota errors
  }
}

function buildImmediateOwnSeed(
  uid: string,
  ownProfile: any,
  currentUser: any,
  walletEquipped: any,
  _myProBadgeVisible = false,
  _myProBadgeDesign: string | null = null
): EnrichedProfile {
  const resolvedDisplayName = getDisplayName({
    display_name: ownProfile?.display_name ?? ownProfile?.displayName,
    realName: ownProfile?.realName ?? ownProfile?.name ?? currentUser?.displayName,
    username: ownProfile?.username,
  });
  const rawUsername = getRawUsername({ username: ownProfile?.username }) || '';
  const shortId =
    String(ownProfile?.shortId || ownProfile?.studentId || deriveDeterministicShortId(uid))
      .replace(/^#+/, '')
      .trim();

  const sanitizedOwnPhoto =
    sanitizeCustomMediaUrl(ownProfile?.customAvatarUrl) ??
    sanitizeCustomMediaUrl(ownProfile?.avatarUrl) ??
    sanitizeCustomMediaUrl(ownProfile?.photoURL);
  const sanitizedOwnBanner =
    sanitizeCustomMediaUrl(ownProfile?.customBannerUrl) ??
    sanitizeCustomMediaUrl(ownProfile?.bannerUrl) ??
    sanitizeCustomMediaUrl(ownProfile?.banner_url) ??
    sanitizeCustomMediaUrl(ownProfile?.equippedBanner) ??
    sanitizeCustomMediaUrl(ownProfile?.banner);

  const canonicalLoadout = getEquippedLoadout({
    uid,
    equipped: walletEquipped,
    equippedCosmetics: ownProfile?.equippedCosmetics,
    equippedAvatar: ownProfile?.equippedAvatar,
    equippedFrame: ownProfile?.equippedFrame,
    equippedBanner: ownProfile?.equippedBanner,
    equippedNameplate: ownProfile?.equippedNameplate ?? ownProfile?.nameplate,
    equippedEffect: ownProfile?.effectId,
    avatar: ownProfile?.avatar,
    frame: ownProfile?.frame,
    banner: ownProfile?.banner,
    photoURL: sanitizedOwnPhoto,
  });

  const equippedAvatar =
    ownProfile?.equippedAvatar === 'custom'
      ? 'custom'
      : canonicalLoadout.avatar || 'avatar-1';
  const equippedFrame = canonicalLoadout.frame || 'none';
  const equippedBanner = sanitizedOwnBanner || canonicalLoadout.banner || 'none';
  const equippedEffect = canonicalLoadout.effect || 'none';
  const equippedTitle =
    walletEquipped?.title || ownProfile?.equippedTitle || 'title-rookie';
  const equippedNameplate = canonicalLoadout.nameplate || 'none';

  return {
    uid,
    display_name: resolvedDisplayName,
    displayName: resolvedDisplayName,
    realName: ownProfile?.realName || ownProfile?.name || currentUser?.displayName || undefined,
    username: rawUsername,
    role: ownProfile?.role || 'student',
    customRole: ownProfile?.customRole || undefined,
    equippedAvatar,
    photoURL: sanitizeCustomMediaUrl(canonicalLoadout.photoURL) || '',
    avatarUrl: sanitizeCustomMediaUrl(canonicalLoadout.photoURL) || null,
    customAvatarUrl: sanitizeCustomMediaUrl(canonicalLoadout.photoURL) || null,
    bannerUrl: sanitizedOwnBanner || null,
    customBannerUrl: sanitizedOwnBanner || null,
    equippedFrame,
    equippedBanner,
    equippedTitle,
    nameplate: equippedNameplate,
    equippedBadges: ownProfile?.equippedBadges || ['first_login'],
    equippedCosmetics: {
      ...(ownProfile?.equippedCosmetics || {}),
      avatar: equippedAvatar !== 'custom' ? equippedAvatar : undefined,
      frame: equippedFrame !== 'none' ? equippedFrame : undefined,
      avatarFrame: equippedFrame !== 'none' ? equippedFrame : undefined,
      banner: equippedBanner !== 'none' ? equippedBanner : undefined,
      profileBanner: equippedBanner !== 'none' ? equippedBanner : undefined,
      effect: equippedEffect !== 'none' ? equippedEffect : undefined,
      profileEffect: equippedEffect !== 'none' ? equippedEffect : undefined,
      nameplate: equippedNameplate !== 'none' ? equippedNameplate : undefined,
      title: equippedTitle,
    },
    bio: ownProfile?.bio || '',
    status: ownProfile?.status || '',
    shortId,
    studentId: shortId,
    followersCount: toSafeCount(ownProfile?.followersCount),
    followingCount: toSafeCount(ownProfile?.followingCount),
    isBanned: Boolean(ownProfile?.isBanned),
    proBadge: null,
    plusBadge: null,
    plus_badge_id: null,
    plus_badge_design: null,
    plus_badge_visible: false,
    stats: {
      streakDays: Number(ownProfile?.streakDays ?? ownProfile?.streak ?? 0),
      testsCompleted: Number(ownProfile?.testsCompleted ?? 0),
      questionsAnswered: Number(ownProfile?.totalQuestionsSolved ?? ownProfile?.questionsAnswered ?? 0),
      accuracyRate: Number(ownProfile?.accuracyRate ?? 0),
      xp: Number(ownProfile?.xp ?? ownProfile?.score ?? 0),
    },
  };
}

function ProfileSkeleton() {
  return (
    <div className="max-w-[640px] mx-auto px-4 pt-4 pb-12 space-y-5 animate-pulse" aria-busy="true">
      <div className="rounded-[32px] bg-[var(--card)] border border-[var(--border)] overflow-hidden shadow-[var(--settings-card-shadow)]">
        <div className="h-36 sm:h-40 w-full bg-[var(--border)]/50" />
        <div className="px-5 pb-5">
          <div className="-mt-12 mb-2.5 flex items-end">
            <div className="w-[92px] h-[92px] rounded-full bg-[var(--border)] ring-4 ring-[var(--card)]" />
          </div>
          <div className="space-y-2 mt-2">
            <div className="h-6 w-48 rounded-lg bg-[var(--border)]/80" />
            <div className="h-4 w-28 rounded-lg bg-[var(--border)]/60" />
          </div>
          <div className="flex gap-2 mt-3">
            <div className="h-7 w-24 rounded-full bg-[var(--border)]/60" />
            <div className="h-7 w-20 rounded-full bg-[var(--border)]/60" />
          </div>
          <div className="mt-4 h-[68px] rounded-[22px] bg-[var(--bg)] border border-[var(--border)]" />
          <div className="mt-4 grid grid-cols-3 gap-2">
            <div className="h-[46px] rounded-full bg-[var(--border)]/70" />
            <div className="h-[46px] rounded-full bg-[var(--border)]/50" />
            <div className="h-[46px] rounded-full bg-[var(--border)]/50" />
          </div>
        </div>
      </div>
      <div className="h-[48px] rounded-full bg-[var(--card)] border border-[var(--border)]" />
      <div className="h-32 rounded-[24px] bg-[var(--card)] border border-[var(--border)]" />
    </div>
  );
}

export const ProfileView: React.FC<ProfileViewProps> = ({
  targetUid,
  isModal = false,
  isFullPage = false,
  editInitially = false,
  onClose,
  data: propData,
  isOwnProfile: propIsOwnProfile,
  previewMode = false,
  onEditProfile: propOnEditProfile,
  onFollow: propOnFollow,
  onShare: propOnShare,
}) => {
  const {
    user: currentUser,
    profile: ownProfile,
    authStatus,
    profileLoading: authProfileLoading,
    isSuperAdmin,
    isAdmin,
    isCaptain,
    isExaminer,
    isGuest,
    updateProfile: updateAuthContextProfile,
    updateLocalProfile,
  } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const wallet = useWallet();
  const liveEffectivePlan = useEffectivePlan();
  const { t, formatNumber } = useLanguage();
  const myProBadgeDesign: string | null = null;
  const myProBadgeVisible = false;

  const uid = targetUid || propData?.uid || currentUser?.uid || '';
  const isOwnProfile =
    typeof propIsOwnProfile === 'boolean'
      ? propIsOwnProfile
      : Boolean(currentUser && uid && uid === currentUser.uid);


  // Instant SWR or ownProfile seed so revisits paint immediately (<50ms) with zero black screen
  const [profile, setProfile] = useState<EnrichedProfile | null>(() => {
    if (previewMode && propData) return null;
    if (!uid) return null;
    const cached = readCachedProfile(uid);
    if (cached) return cached;
    if (isOwnProfile && (ownProfile || currentUser)) {
      return buildImmediateOwnSeed(
        uid,
        ownProfile,
        currentUser,
        wallet.equipped,
        myProBadgeVisible,
        myProBadgeDesign
      );
    }
    return null;
  });

  const [basicsLoading, setBasicsLoading] = useState<boolean>(() => !previewMode && !profile && Boolean(uid));
  const [basicsError, setBasicsError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [activeTab, setActiveTab] = useState<ProfileTabId>('overview');
  const profileLevel = useProfileLevel(uid, isOwnProfile, !previewMode && !isGuest &&
    (isOwnProfile ? currentUser?.uid === uid : Boolean(uid)), reloadToken);

  // Independent follows state (non-blocking; seeded strictly from canonical query cache, never stale user doc counters)
  const [isFollowing, setIsFollowing] = useState(false);
  const [followLoading, setFollowLoading] = useState(false);
  const [followsError, setFollowsError] = useState<string | null>(null);
  const [followersCount, setFollowersCount] = useState<number | null>(() => {
    if (previewMode) return toSafeCount(propData?.followersCount);
    return uid ? getCachedFollowCount(uid, 'followers') : null;
  });
  const [followingCount, setFollowingCount] = useState<number | null>(() => {
    if (previewMode) return toSafeCount(propData?.followingCount);
    return uid ? getCachedFollowCount(uid, 'following') : null;
  });
  const [postsCount, setPostsCount] = useState<number | null>(null);
  const followsReqIdRef = useRef(0);
  const followsAbortRef = useRef<AbortController | null>(null);
  const tRef = useRef(t);
  tRef.current = t;
  const authStatusRef = useRef(authStatus);
  authStatusRef.current = authStatus;

  // Followers / Following Modal state
  const [followListModal, setFollowListModal] = useState<'followers' | 'following' | null>(null);
  const [followListUsers, setFollowListUsers] = useState<FollowListItem[]>([]);
  const [followListLoading, setFollowListLoading] = useState(false);
  const [followListLoadingMore, setFollowListLoadingMore] = useState(false);
  const [followListError, setFollowListError] = useState<string | null>(null);
  const [followListHasMore, setFollowListHasMore] = useState(false);
  const [followListTotal, setFollowListTotal] = useState<number | null>(null);
  const followListReqIdRef = useRef(0);
  const followListAbortRef = useRef<AbortController | null>(null);
  const followListOffsetRef = useRef(0);
  const followListAllUidsRef = useRef<string[]>([]);
  const followListUsersByIdRef = useRef<Map<string, any>>(new Map());

  const closeFollowListModal = useCallback(() => {
    followListReqIdRef.current += 1;
    if (followListAbortRef.current) {
      followListAbortRef.current.abort();
      followListAbortRef.current = null;
    }
    setFollowListModal(null);
    setFollowListLoading(false);
    setFollowListLoadingMore(false);
    setFollowListError(null);
  }, []);

  // Share & Save Toasts
  const [copiedToast, setCopiedToast] = useState(false);
  const [savedToast, setSavedToast] = useState(false);

  // Edit Profile Modal state
  const [isEditing, setIsEditing] = useState(false);
  const [editDisplayName, setEditDisplayName] = useState('');
  const [editUsername, setEditUsername] = useState('');
  const [editBio, setEditBio] = useState('');
  const [editStatus, setEditStatus] = useState<ProfileStatusValue>('active');
  const [editCustomRole, setEditCustomRole] = useState('Student');
  const [editAvatar, setEditAvatar] = useState('avatar-1');
  const [editFrame, setEditFrame] = useState<string>('none');
  const [editBanner, setEditBanner] = useState<string>('none');
  const [editEffect, setEditEffect] = useState<string>('none');
  const [editBadges, setEditBadges] = useState<string[]>(['first_login']);
  const [editInitial, setEditInitial] = useState<{
    displayName: string;
    username: string;
    bio: string;
    status: ProfileStatusValue;
    roleTrack: string;
    avatar: string;
  }>({
    displayName: '',
    username: '',
    bio: '',
    status: 'active',
    roleTrack: 'Student',
    avatar: 'avatar-1',
  });
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState('');
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [uploadingBanner, setUploadingBanner] = useState(false);
  const [section,setSection] = useState<'Posts'|'Comments'|'Achievements'|'About'>('Posts');
  useEffect(()=>{setSection('Posts');setPostsCount(null);},[uid]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const bannerInputRef = useRef<HTMLInputElement>(null);

  const ownRegisteredProfile = isOwnProfile && !isGuest && authStatus === 'authenticated' &&
    Boolean(currentUser?.uid && currentUser.uid === uid);
  const mediaPlanCheck = useTrialStatus(isEditing && ownRegisteredProfile &&
    liveEffectivePlan.subscriptionPlan === 'free');
  const mediaAccess = resolveProfileMediaAccess({
    ownRegisteredProfile, liveTier: liveEffectivePlan.subscriptionPlan,
    liveLoaded: liveEffectivePlan.planLoaded, verified: mediaPlanCheck.status,
    failed: mediaPlanCheck.failed,
  });
  const ownMediaPlan = mediaAccess.tier;
  const canEditCustomMedia = ownRegisteredProfile && canUseCustomMedia(profile ?? ownProfile ?? null, {
    planTier: ownMediaPlan,
    isAdmin: liveEffectivePlan.badgeIsAdmin || isAdmin || isSuperAdmin,
    isGuest,
  });
  const showMediaUpgrade = !canEditCustomMedia && mediaAccess.state === 'locked';
  const mediaCheckMessage = mediaAccess.state === 'unavailable'
    ? 'Couldn’t verify your plan. Try again.'
    : 'Checking your plan…';

  const callerStaffRank = useMemo(() => {
    const claimRank = isSuperAdmin
      ? 'superadmin'
      : isAdmin
      ? 'admin'
      : isCaptain
      ? 'captain'
      : 'none';
    const ownUsername = (
      getRawUsername({ username: ownProfile?.username || (isOwnProfile ? profile?.username : '') }) ||
      ''
    ).toLowerCase();
    return highestStaffRank(
      claimRank,
      ownProfile?.role,
      isOwnProfile ? profile?.role : null,
      ownUsername === 'pkig' ? 'superadmin' : 'none'
    );
  }, [isSuperAdmin, isAdmin, isCaptain, ownProfile?.role, ownProfile?.username, isOwnProfile, profile?.role, profile?.username]);

  const isCallerAdminOrAbove = callerStaffRank === 'superadmin' || callerStaffRank === 'admin';

  const roleSelectGroups = useMemo<BoardlySelectGroup[]>(() => {
    const groups = getVisibleRoleGroups({
      callerStaffRank,
      currentSelection: editCustomRole,
    });
    return groups.map((g) => ({
      id: g.id,
      label: g.label,
      subtitle: g.subtitle,
      options: g.options.map((opt) => ({
        value: opt.value,
        label: opt.label,
      })),
    }));
  }, [callerStaffRank, editCustomRole]);

  const statusSelectGroups = useMemo<BoardlySelectGroup[]>(
    () => [
      {
        id: 'status',
        options: PROFILE_STATUS_OPTIONS.map((opt) => ({
          value: opt.value,
          label: opt.label,
          dotColorClass: opt.dotColorClass,
        })),
      },
    ],
    []
  );

  const displayNameCheck = useMemo(
    () => validateProfileDisplayName(editDisplayName, isCallerAdminOrAbove),
    [editDisplayName, isCallerAdminOrAbove]
  );

  const usernameCheck = useMemo(() => {
    const trimmed = editUsername.trim().toLowerCase();
    if (!trimmed && !editInitial.username) {
      return { valid: true, clean: '' };
    }
    return validateProfileUsername(trimmed, isCallerAdminOrAbove);
  }, [editUsername, editInitial.username, isCallerAdminOrAbove]);

  const bioCheck = useMemo(() => validateProfileBio(editBio), [editBio]);

  const isEditDirty = useMemo(() => {
    return (
      editDisplayName.trim() !== editInitial.displayName ||
      editUsername.trim().toLowerCase() !== editInitial.username ||
      editBio !== editInitial.bio ||
      editStatus !== editInitial.status ||
      editCustomRole !== editInitial.roleTrack ||
      editAvatar !== editInitial.avatar
    );
  }, [editDisplayName, editUsername, editBio, editStatus, editCustomRole, editAvatar, editInitial]);

  const isEditFormValid = displayNameCheck.valid && usernameCheck.valid && bioCheck.valid;

  const finishEditRoute = useCallback(() => {
    if (editInitially) navigate('/profile', { replace: true });
  }, [editInitially, navigate]);

  const closeEditModal = useCallback(() => {
    if (saving) return;
    setIsEditing(false);
    setEditError('');
    finishEditRoute();
  }, [saving, finishEditRoute]);

  // Keep latest ownProfile & wallet refs without re-triggering network fetch loops
  const ownProfileRef = useRef(ownProfile);
  ownProfileRef.current = ownProfile;
  const walletEquippedRef = useRef(wallet.equipped);
  walletEquippedRef.current = wallet.equipped;
  const myProBadgeRef = useRef({ visible: myProBadgeVisible, design: myProBadgeDesign });
  myProBadgeRef.current = { visible: myProBadgeVisible, design: myProBadgeDesign };
  const ownMediaEntitlementRef = useRef({
    planTier: ownMediaPlan,
    isAdmin: liveEffectivePlan.badgeIsAdmin || isAdmin || isSuperAdmin,
  });
  ownMediaEntitlementRef.current = {
    planTier: ownMediaPlan,
    isAdmin: liveEffectivePlan.badgeIsAdmin || isAdmin || isSuperAdmin,
  };

  useBodyScrollLock(Boolean(isEditing || followListModal), 'profile-submodal');

  // Sticky top bar scroll border + reset scroll to 0 on uid change
  useEffect(() => {
    if (!previewMode && !isModal) {
      scrollPageToTop('auto');
    }
  }, [uid, previewMode, isModal]);

  // Sync modal attribute for bottom nav hiding when sub-modals are open
  useEffect(() => {
    const anySubModal = Boolean(isEditing || followListModal || isModal);
    if (anySubModal) {
      document.body.setAttribute('data-modal-open', 'true');
    } else {
      document.body.removeAttribute('data-modal-open');
    }
    return () => {
      document.body.removeAttribute('data-modal-open');
    };
  }, [isEditing, followListModal, isModal]);

  // Abort any in-flight follow list request on unmount or profile switch
  useEffect(() => {
    return () => {
      followListReqIdRef.current += 1;
      if (followListAbortRef.current) {
        followListAbortRef.current.abort();
        followListAbortRef.current = null;
      }
      setFollowListLoading(false);
      setFollowListLoadingMore(false);
    };
  }, [uid]);

  // Close sub-modals on Escape
  useEffect(() => {
    if (!isEditing && !followListModal) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (followListModal) closeFollowListModal();
        else if (isEditing && !saving) closeEditModal();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isEditing, followListModal, saving, closeFollowListModal, closeEditModal]);

  const hydrateEditFields = useCallback((p: EnrichedProfile) => {
    const cleanName = getDisplayName({
      display_name: p.display_name ?? p.displayName,
      realName: p.realName,
      username: p.username,
    });
    const cleanUname = (getRawUsername({ username: p.username }) || '').toLowerCase();
    const cleanBio = (p.bio || '').slice(0, 160);
    const cleanStatus = normalizeProfileStatus(p.status);
    const cleanRoleTrack = resolveProfileRoleSelection(p.role, p.customRole);
    const cleanAvatar = p.equippedAvatar || 'avatar-1';

    setEditDisplayName(cleanName);
    setEditUsername(cleanUname);
    setEditBio(cleanBio);
    setEditStatus(cleanStatus);
    setEditCustomRole(cleanRoleTrack);
    setEditAvatar(cleanAvatar);
    setEditFrame(p.equippedFrame || 'none');
    setEditBanner(p.equippedBanner || 'none');
    setEditEffect(p.equippedCosmetics?.profileEffect || p.equippedCosmetics?.effect || 'none');
    setEditBadges(p.equippedBadges || ['first_login']);
    setEditError('');
    setEditInitial({
      displayName: cleanName.trim(),
      username: cleanUname,
      bio: cleanBio,
      status: cleanStatus,
      roleTrack: cleanRoleTrack,
      avatar: cleanAvatar,
    });
  }, []);

  const openedEditRouteRef = useRef(false);
  useEffect(() => {
    if (!editInitially) {
      if (openedEditRouteRef.current) setIsEditing(false);
      openedEditRouteRef.current = false;
    } else if (isOwnProfile && profile && profile.uid === uid && !previewMode && !openedEditRouteRef.current) {
      openedEditRouteRef.current = true;
      hydrateEditFields(profile);
      setIsEditing(true);
    }
  }, [editInitially, isOwnProfile, profile, previewMode, uid, hydrateEditFields]);

  // Preview mode hydration
  useEffect(() => {
    if (!previewMode || !propData) return;
    const candidateUid = String(propData.uid || uid || 'preview_user');
    const resolvedShortId = String(
      propData.shortId || propData.studentId || deriveDeterministicShortId(candidateUid)
    )
      .replace(/^#+/, '')
      .trim();
    const resolvedName = getDisplayName({
      display_name: propData.display_name ?? propData.displayName,
      realName: propData.realName ?? propData.name,
      username: propData.username,
    });

    setProfile({
      uid: candidateUid,
      display_name: resolvedName,
      displayName: resolvedName,
      username: getRawUsername({ username: propData.username }) || '',
      role: propData.role || 'student',
      customRole: propData.customRole || 'Student',
      equippedAvatar: propData.equippedAvatar || propData.avatar || 'avatar-1',
      photoURL: sanitizeCustomMediaUrl(propData.photoURL ?? propData.avatarUrl) || '',
      avatarUrl: sanitizeCustomMediaUrl(propData.photoURL ?? propData.avatarUrl) || null,
      bannerUrl: sanitizeCustomMediaUrl(propData.bannerUrl ?? propData.equippedBanner) || null,
      equippedFrame: propData.equippedFrame || propData.frame || 'none',
      equippedBanner: propData.equippedBanner || 'none',
      equippedTitle: propData.equippedTitle || 'title-rookie',
      equippedBadges: propData.equippedBadges || ['first_login'],
      equippedCosmetics: propData.equippedCosmetics || {},
      bio: propData.bio || '',
      status: propData.status || 'Active',
      shortId: resolvedShortId,
      studentId: resolvedShortId,
      followersCount: toSafeCount(propData.followersCount),
      followingCount: toSafeCount(propData.followingCount),
      proBadge: propData.proBadge ?? null,
      stats: propData.stats || {
        streakDays: 1,
        testsCompleted: 0,
        questionsAnswered: 0,
        accuracyRate: 0,
        xp: 120,
      },
    });
    setFollowersCount(toSafeCount(propData.followersCount));
    setFollowingCount(toSafeCount(propData.followingCount));
    setBasicsLoading(false);
    setBasicsError(null);
  }, [previewMode, propData, uid]);

  // 1. PARALLEL, TIMEOUT-GUARDED BASICS LOAD (never spins forever; never re-triggers on ownProfile identity changes)
  useEffect(() => {
    if (previewMode) return;
    if (!uid) {
      if (!authProfileLoading) {
        setBasicsLoading(false);
      }
      return;
    }

    let cancelled = false;

    // Immediate paint from SWR cache or ownProfile before network finishes
    const cached = readCachedProfile(uid);
    const immediateSeed =
      cached ||
      (isOwnProfile && (ownProfileRef.current || currentUser)
        ? buildImmediateOwnSeed(
            uid,
            ownProfileRef.current,
            currentUser,
            walletEquippedRef.current,
            myProBadgeRef.current.visible,
            myProBadgeRef.current.design
          )
        : null);

    if (immediateSeed) {
      setProfile(immediateSeed);
      hydrateEditFields(immediateSeed);
      setBasicsLoading(false);
    } else {
      setBasicsLoading(true);
    }
    setBasicsError(null);

    const loadBasics = async () => {
      try {
        if (isGuest && isOwnProfile) {
          const seed = buildImmediateOwnSeed(
            uid,
            ownProfileRef.current,
            currentUser,
            walletEquippedRef.current,
            false,
            myProBadgeRef.current.design
          );
          if (!cancelled) {
            setProfile(seed);
            hydrateEditFields(seed);
            writeCachedProfile(uid, seed);
            setBasicsLoading(false);
          }
          return;
        }

        // Fire-and-forget publicProfile sync for own profile (NEVER blocks render)
        const op = ownProfileRef.current as any;
        if (isOwnProfile && currentUser && op) {
          const ownDisplayName = getDisplayName({
            display_name: op.display_name ?? op.displayName,
            realName: op.realName ?? op.name ?? currentUser.displayName,
            username: op.username,
          });
          const ownMediaAllowed = canUseCustomMedia(op, {
            planTier: ownMediaEntitlementRef.current.planTier,
            isAdmin: ownMediaEntitlementRef.current.isAdmin,
            isGuest,
          });
          const safeOwnPhoto = ownMediaAllowed
            ? sanitizeCustomMediaUrl(op.customAvatarUrl ?? op.avatarUrl ?? op.photoURL)
            : null;
          const safeOwnBanner = ownMediaAllowed
            ? sanitizeCustomMediaUrl(
                op.customBannerUrl ?? op.bannerUrl ?? op.banner_url ?? op.equippedBanner ?? op.banner
              )
            : null;
          void syncPublicProfile(uid, {
            display_name: ownDisplayName,
            displayName: ownDisplayName,
            username: op.username,
            role: op.role,
            customRole: op.customRole,
            equippedAvatar: op.equippedAvatar || op.avatar || 'avatar-1',
            ...(ownMediaAllowed
              ? {
                  photoURL: safeOwnPhoto,
                  avatarUrl: safeOwnPhoto,
                  customAvatarUrl: safeOwnPhoto,
                  bannerUrl: safeOwnBanner,
                  customBannerUrl: safeOwnBanner,
                  equippedBanner: safeOwnBanner,
                }
              : {}),
            equippedFrame: op.equippedFrame || op.frame,
            streak: op.streak,
            score: op.score,
            bio: op.bio,
            status: op.status,
          }).catch(() => {});
        }

        // Fetch D1 profile, publicProfile, and Firestore users/{uid} IN PARALLEL with 8s timeouts
        const d1Controller = new AbortController();
        const d1Timer = window.setTimeout(() => d1Controller.abort(), PROFILE_REQUEST_TIMEOUT_MS);

        const d1Promise = fetch(
          `/api/auth/resolve-profiles?uids=${encodeURIComponent(uid)}&_t=${Date.now()}`,
          { cache: 'no-store', signal: d1Controller.signal }
        )
          .then(async (res) => {
            window.clearTimeout(d1Timer);
            const json = await res.json().catch(() => null);
            return res.ok && json?.profiles?.[uid] ? json.profiles[uid] : null;
          })
          .catch(() => {
            window.clearTimeout(d1Timer);
            return null;
          });

        const pubPromise = withTimeout(getPublicProfile(uid), PROFILE_REQUEST_TIMEOUT_MS, 'Public profile');
        const userDocPromise = withTimeout(
          getDoc(doc(db, 'users', uid)).then((snap) => (snap.exists() ? snap.data() : null)),
          PROFILE_REQUEST_TIMEOUT_MS,
          'User profile'
        );

        const [d1Result, pubResult, userResult] = await Promise.allSettled([
          d1Promise,
          pubPromise,
          userDocPromise,
        ]);

        if (cancelled) return;

        const d1Live: any = d1Result.status === 'fulfilled' ? d1Result.value : null;
        const pubData: any = pubResult.status === 'fulfilled' ? pubResult.value : null;
        const uData: any =
          userResult.status === 'fulfilled' && userResult.value
            ? userResult.value
            : isOwnProfile && ownProfileRef.current
            ? ownProfileRef.current
            : null;

        // If every single source failed and we have no cached data, show inline retry card
        if (!d1Live && !pubData && !uData) {
          if (!immediateSeed) {
            const firstRejection =
              (pubResult.status === 'rejected' && pubResult.reason) ||
              (userResult.status === 'rejected' && userResult.reason);
            setBasicsError(
              firstRejection instanceof Error
                ? firstRejection.message
                : 'Could not load this profile right now.'
            );
          }
          setBasicsLoading(false);
          return;
        }

        const shortId = String(
          uData?.shortId ||
            uData?.studentId ||
            pubData?.studentId ||
            pubData?.shortId ||
            deriveDeterministicShortId(uid)
        )
          .replace(/^#+/, '')
          .trim();

        const rawUsername =
          getRawUsername({
            username:
              d1Live?.username ||
              (isOwnProfile ? (ownProfileRef.current as any)?.username : undefined) ||
              uData?.username ||
              pubData?.username,
          }) || '';

        const resolvedDisplayName = getDisplayName({
          display_name:
            (isOwnProfile
              ? ownProfileRef.current?.display_name ?? ownProfileRef.current?.displayName
              : undefined) ||
            uData?.display_name ||
            uData?.displayName ||
            pubData?.display_name ||
            pubData?.displayName ||
            d1Live?.display_name ||
            d1Live?.displayName,
          realName:
            uData?.realName ||
            uData?.name ||
            (isOwnProfile ? currentUser?.displayName : undefined),
          username: rawUsername,
        });

        const rawEquippedCosmetics: EquippedCosmeticsMap = {
          ...(pubData?.equippedCosmetics || {}),
          ...(uData?.equippedCosmetics || {}),
          ...(isOwnProfile ? walletEquippedRef.current || {} : {}),
        };

        const rawAvatarCandidate =
          (isOwnProfile ? walletEquippedRef.current?.avatar : undefined) ||
          uData?.equippedAvatar ||
          d1Live?.avatar ||
          rawEquippedCosmetics.avatar ||
          pubData?.equippedAvatar ||
          'avatar-1';

        const sanitizedCandidateUrl = sanitizeCustomMediaUrl(rawAvatarCandidate);
        const isCustomUploadedAvatar = Boolean(sanitizedCandidateUrl);

        const resolvedEquippedAvatar = isCustomUploadedAvatar
          ? 'custom'
          : rawAvatarCandidate && String(rawAvatarCandidate).toLowerCase() !== 'custom'
            ? rawAvatarCandidate
            : 'avatar-1';

        const resolvedPhotoURL =
          sanitizedCandidateUrl ||
          sanitizeCustomMediaUrl(uData?.customAvatarUrl) ||
          sanitizeCustomMediaUrl(uData?.avatarUrl) ||
          sanitizeCustomMediaUrl(uData?.avatar_url) ||
          sanitizeCustomMediaUrl(uData?.photoURL) ||
          sanitizeCustomMediaUrl(d1Live?.customAvatarUrl) ||
          sanitizeCustomMediaUrl(d1Live?.avatarUrl) ||
          sanitizeCustomMediaUrl(d1Live?.avatar_url) ||
          sanitizeCustomMediaUrl(d1Live?.photoURL) ||
          sanitizeCustomMediaUrl(pubData?.customAvatarUrl) ||
          sanitizeCustomMediaUrl(pubData?.avatarUrl) ||
          sanitizeCustomMediaUrl(pubData?.avatar_url) ||
          sanitizeCustomMediaUrl(pubData?.photoURL) ||
          '';

        const resolvedFrame =
          (isOwnProfile ? walletEquippedRef.current?.frame : undefined) ||
          rawEquippedCosmetics.frame ||
          rawEquippedCosmetics.avatarFrame ||
          uData?.equippedFrame ||
          d1Live?.frame ||
          pubData?.equippedFrame ||
          'none';

        const resolvedBanner =
          (isOwnProfile ? walletEquippedRef.current?.banner : undefined) ||
          rawEquippedCosmetics.banner ||
          rawEquippedCosmetics.profileBanner ||
          uData?.equippedBanner ||
          pubData?.equippedBanner ||
          'none';

        const resolvedBannerUrl =
          sanitizeCustomMediaUrl(uData?.customBannerUrl) ||
          sanitizeCustomMediaUrl(uData?.bannerUrl) ||
          sanitizeCustomMediaUrl(uData?.banner_url) ||
          sanitizeCustomMediaUrl(pubData?.customBannerUrl) ||
          sanitizeCustomMediaUrl(pubData?.bannerUrl) ||
          sanitizeCustomMediaUrl(pubData?.banner_url) ||
          sanitizeCustomMediaUrl(resolvedBanner) ||
          null;

        const resolvedEffect =
          (isOwnProfile ? walletEquippedRef.current?.effect : undefined) ||
          rawEquippedCosmetics.effect ||
          rawEquippedCosmetics.profileEffect ||
          uData?.effectId ||
          pubData?.effectId ||
          'none';

        const resolvedTitle =
          (isOwnProfile ? walletEquippedRef.current?.title : undefined) ||
          rawEquippedCosmetics.title ||
          uData?.equippedTitle ||
          pubData?.equippedTitle ||
          'title-rookie';

        const resolvedNameplate =
          (isOwnProfile ? walletEquippedRef.current?.nameplate : undefined) ||
          rawEquippedCosmetics.nameplate ||
          uData?.nameplate ||
          pubData?.nameplate ||
          'none';

        const pickNonStudentRole = (...candidates: Array<unknown>): string => {
          const normalized = candidates
            .map((v) => (typeof v === 'string' ? v.trim().toLowerCase() : ''))
            .filter(Boolean);
          const privileged = normalized.find((r) => r !== 'student');
          return privileged || normalized[0] || 'student';
        };
        const resolvedRole = pickNonStudentRole(
          isOwnProfile ? ownProfileRef.current?.role : undefined,
          uData?.role,
          pubData?.role,
          d1Live?.role
        );

        const resolvedCustomRole =
          uData?.customRole ?? pubData?.customRole ?? d1Live?.customRole ?? undefined;

        const resolvedBio =
          uData?.bio ?? pubData?.bio ?? (d1Live?.bio !== undefined ? d1Live.bio : '');

        const resolvedStatus =
          uData?.status ?? pubData?.status ?? (d1Live?.status !== undefined ? d1Live.status : '');

        const rawBadgeFromSources =
          d1Live?.proBadge || pubData?.proBadge || uData?.proBadge || null;

        const resolvedProBadge: string | null =
          rawBadgeFromSources && !String(rawBadgeFromSources).toLowerCase().startsWith('plus:')
            ? String(rawBadgeFromSources)
            : null;

        const rawPlusVisible = true;
        const rawPlusDesignSource =
          d1Live?.plusBadge ?? uData?.plus_badge_design ?? pubData?.plus_badge_design ?? uData?.plus_badge_id ?? pubData?.plus_badge_id ?? (pubData as any)?.plusBadge ?? null;

        const resolvedPlusBadgeDesign: number | null =
          typeof rawPlusDesignSource === 'number' ? rawPlusDesignSource : null;
        const resolvedPlusBadgeId: number | null = resolvedPlusBadgeDesign;

        const enriched: EnrichedProfile = {
          uid,
          display_name: resolvedDisplayName,
          displayName: resolvedDisplayName,
          realName: uData?.realName || uData?.name || (isOwnProfile ? currentUser?.displayName || undefined : undefined),
          username: rawUsername,
          role: resolvedRole as any,
          customRole: resolvedCustomRole || undefined,
          equippedAvatar: resolvedEquippedAvatar,
          photoURL: resolvedPhotoURL,
          avatarUrl: resolvedPhotoURL || null,
          customAvatarUrl: resolvedPhotoURL || null,
          bannerUrl: resolvedBannerUrl,
          customBannerUrl: resolvedBannerUrl,
          equippedFrame: resolvedFrame,
          equippedBanner: resolvedBannerUrl || resolvedBanner,
          equippedTitle: resolvedTitle,
          nameplate: resolvedNameplate,
          equippedBadges: uData?.equippedBadges || pubData?.equippedBadges || ['first_login'],
          equippedCosmetics: {
            ...rawEquippedCosmetics,
            avatar: isCustomUploadedAvatar ? undefined : resolvedEquippedAvatar,
            frame: resolvedFrame !== 'none' ? resolvedFrame : undefined,
            avatarFrame: resolvedFrame !== 'none' ? resolvedFrame : undefined,
            banner: resolvedBanner !== 'none' ? resolvedBanner : undefined,
            profileBanner: resolvedBanner !== 'none' ? resolvedBanner : undefined,
            effect: resolvedEffect !== 'none' ? resolvedEffect : undefined,
            profileEffect: resolvedEffect !== 'none' ? resolvedEffect : undefined,
            nameplate: resolvedNameplate !== 'none' ? resolvedNameplate : undefined,
            title: resolvedTitle,
          },
          bio: resolvedBio,
          status: resolvedStatus,
          shortId,
          studentId: shortId,
          followersCount: toSafeCount(uData?.followersCount ?? immediateSeed?.followersCount),
          followingCount: toSafeCount(uData?.followingCount ?? immediateSeed?.followingCount),
          isBanned: Boolean(uData?.isBanned),
          proBadge: resolvedProBadge,
          rawProBadge: typeof rawBadgeFromSources === 'string' ? rawBadgeFromSources : null,
          plusBadge: resolvedPlusBadgeId,
          plus_badge_design: resolvedPlusBadgeDesign,
          plus_badge_visible: rawPlusVisible,
          plus_badge_id: resolvedPlusBadgeId,
          plan: uData?.plan ?? d1Live?.plan ?? pubData?.plan ?? null,
          planTier: uData?.planTier ?? d1Live?.planTier ?? pubData?.planTier ?? null,
          planId: uData?.planId ?? d1Live?.planId ?? pubData?.planId ?? null,
          isPro: Boolean(uData?.isPro ?? d1Live?.isPro ?? pubData?.isPro),
          isPlus: Boolean(uData?.isPlus ?? d1Live?.isPlus ?? pubData?.isPlus),
          isMax: Boolean(uData?.isMax ?? d1Live?.isMax ?? pubData?.isMax),
          isPremium: Boolean(uData?.isPremium ?? d1Live?.isPremium ?? pubData?.isPremium),
          proUntil: uData?.proUntil ?? d1Live?.proUntil ?? pubData?.proUntil ?? null,
          plusUntil: uData?.plusUntil ?? d1Live?.plusUntil ?? pubData?.plusUntil ?? null,
          maxUntil: uData?.maxUntil ?? d1Live?.maxUntil ?? pubData?.maxUntil ?? null,
          planExpiresAt: uData?.planExpiresAt ?? d1Live?.planExpiresAt ?? pubData?.planExpiresAt ?? null,
          premiumExpiresAt:
            uData?.premiumExpiresAt ?? d1Live?.premiumExpiresAt ?? pubData?.premiumExpiresAt ?? null,
          proPlanId: uData?.proPlanId ?? d1Live?.proPlanId ?? pubData?.proPlanId ?? null,
          plusPlanId: uData?.plusPlanId ?? d1Live?.plusPlanId ?? pubData?.plusPlanId ?? null,
          maxPlanId: uData?.maxPlanId ?? d1Live?.maxPlanId ?? pubData?.maxPlanId ?? null,
          premiumSource: uData?.premiumSource ?? d1Live?.premiumSource ?? pubData?.premiumSource ?? null,
          isExaminer: Boolean(
            (isOwnProfile && ownProfileRef.current?.isExaminer) ||
              uData?.isExaminer ||
              pubData?.isExaminer ||
              d1Live?.isExaminer
          ),
          isCaptain: Boolean(
            (isOwnProfile && ownProfileRef.current?.isCaptain) ||
              uData?.isCaptain ||
              pubData?.isCaptain ||
              d1Live?.isCaptain
          ),
          captainStatus:
            (isOwnProfile ? ownProfileRef.current?.captainStatus : undefined) ??
            uData?.captainStatus ??
            pubData?.captainStatus ??
            d1Live?.captainStatus ??
            null,
          isAdmin: Boolean(
            (isOwnProfile && (ownProfileRef.current?.role === 'admin' || ownProfileRef.current?.role === 'superadmin')) ||
              uData?.isAdmin ||
              pubData?.isAdmin ||
              d1Live?.isAdmin
          ),
          isSuperAdmin: Boolean(
            uData?.isSuperAdmin || pubData?.isSuperAdmin || d1Live?.isSuperAdmin
          ),
          kobans: knownCounter(uData?.kobans ?? pubData?.kobans) ?? undefined,
          stats: {
            streakDays: Number(uData?.streakDays ?? uData?.streak ?? pubData?.stats?.streakDays ?? 0),
            testsCompleted: Number(uData?.testsCompleted ?? pubData?.stats?.testsCompleted ?? 0),
            questionsAnswered: Number(
              uData?.totalQuestionsSolved ?? pubData?.stats?.questionsAnswered ?? 0
            ),
            accuracyRate: Number(uData?.accuracyRate ?? pubData?.stats?.accuracyRate ?? 0),
            xp: Number(uData?.xp ?? uData?.score ?? pubData?.stats?.xp ?? 0),
          },
        };

        setProfile(enriched);
        hydrateEditFields(enriched);
        writeCachedProfile(uid, enriched);
        setBasicsError(null);
      } catch (err) {
        if (!cancelled && !immediateSeed) {
          setBasicsError(err instanceof Error ? err.message : 'Could not load profile.');
        }
      } finally {
        if (!cancelled) setBasicsLoading(false);
      }
    };

    void loadBasics();
    return () => {
      cancelled = true;
    };
  }, [uid, isOwnProfile, isGuest, previewMode, authProfileLoading, currentUser, reloadToken, hydrateEditFields]);

  // Reset canonical follow counts on profile switch so stale user counts never flash
  useEffect(() => {
    if (previewMode) return;
    setFollowersCount(uid ? getCachedFollowCount(uid, 'followers') : null);
    setFollowingCount(uid ? getCachedFollowCount(uid, 'following') : null);
  }, [uid, previewMode]);

  // 2. INDEPENDENT NON-BLOCKING FOLLOWS LOAD (waits for Firebase auth restore; single canonical query shared with modal)
  const currentUserUid = currentUser?.uid ?? null;
  const loadFollows = useCallback(
    async (forceRefresh = false) => {
      if (!uid || isGuest || previewMode) return;
      if (authStatus === 'loading') return;

      const reqId = ++followsReqIdRef.current;
      setFollowsError(null);
      followsAbortRef.current?.abort();
      const controller = new AbortController();
      followsAbortRef.current = controller;
      const timer = window.setTimeout(() => {
        controller.abort(new Error('Follow counts timed out'));
      }, PROFILE_REQUEST_TIMEOUT_MS);

      try {
        const status = currentUserUid && !isOwnProfile
          ? withTimeout(checkIsFollowing(currentUserUid, uid, { forceRefresh }), PROFILE_REQUEST_TIMEOUT_MS, 'Follow status')
              .then((following) => {
                if (followsReqIdRef.current === reqId) setIsFollowing(following);
              }, () => {})
          : Promise.resolve();
        const counts = getFollowCounts(uid, undefined, undefined, {
          forceRefresh,
          signal: controller.signal,
          timeoutMs: PROFILE_REQUEST_TIMEOUT_MS,
          onCount(direction, count) {
            if (controller.signal.aborted || followsReqIdRef.current !== reqId) return;
            if (direction === 'followers') setFollowersCount(count);
            else setFollowingCount(count);
          },
        });
        await Promise.all([counts, status]);
      } catch {
        if (followsReqIdRef.current === reqId) {
          setFollowsError(tRef.current('profile.followsRefreshError'));
        }
      } finally {
        window.clearTimeout(timer);
        if (followsAbortRef.current === controller) followsAbortRef.current = null;
      }
    },
    [uid, isGuest, previewMode, authStatus, currentUserUid, isOwnProfile]
  );

  useEffect(() => {
    void loadFollows(false);
    return () => {
      followsReqIdRef.current += 1;
      followsAbortRef.current?.abort();
    };
  }, [loadFollows]);

  // 3. Real-time listener for publicProfiles/{uid} (merges cleanly without causing reload flicker)
  useEffect(() => {
    if (!uid || isGuest || previewMode) return;
    const pubRef = doc(db, 'publicProfiles', uid);
    const unsub = onSnapshot(
      pubRef,
      (snap) => {
        if (!snap.exists()) return;
        const data = snap.data();
        setProfile((prev) => {
          if (!prev) return prev;
          const nextDisplay = getDisplayName({
            display_name: data.display_name ?? data.displayName ?? prev.display_name ?? prev.displayName,
            realName: prev.realName,
            username: data.username || prev.username,
          });
          const next: EnrichedProfile = {
            ...prev,
            display_name: nextDisplay,
            displayName: nextDisplay,
            username: getRawUsername({ username: data.username || prev.username }) || prev.username,
            customRole: data.customRole ?? prev.customRole,
            bio: data.bio ?? prev.bio,
            status: data.status ?? prev.status,
            photoURL:
              data.photoURL !== undefined || data.avatarUrl !== undefined
                ? sanitizeCustomMediaUrl(data.customAvatarUrl ?? data.avatarUrl ?? data.photoURL) || ''
                : prev.photoURL,
            avatarUrl:
              data.photoURL !== undefined || data.avatarUrl !== undefined
                ? sanitizeCustomMediaUrl(data.customAvatarUrl ?? data.avatarUrl ?? data.photoURL)
                : prev.avatarUrl,
            bannerUrl:
              data.bannerUrl !== undefined || data.customBannerUrl !== undefined || data.equippedBanner !== undefined
                ? sanitizeCustomMediaUrl(data.customBannerUrl ?? data.bannerUrl ?? data.equippedBanner)
                : prev.bannerUrl,
            customBannerUrl:
              data.bannerUrl !== undefined || data.customBannerUrl !== undefined || data.equippedBanner !== undefined
                ? sanitizeCustomMediaUrl(data.customBannerUrl ?? data.bannerUrl ?? data.equippedBanner)
                : prev.customBannerUrl,
            equippedAvatar: data.equippedAvatar || prev.equippedAvatar,
            equippedFrame: data.equippedFrame ?? prev.equippedFrame,
            equippedBanner: data.equippedBanner ?? prev.equippedBanner,
            equippedTitle: data.equippedTitle ?? prev.equippedTitle,
            ...(Object.prototype.hasOwnProperty.call(data, 'plusBadge')
              ? { plusBadge: data.plusBadge }
              : {}),
            ...(Object.prototype.hasOwnProperty.call(data, 'plus_badge_design')
              ? { plus_badge_design: data.plus_badge_design }
              : {}),
            ...(Object.prototype.hasOwnProperty.call(data, 'plus_badge_visible')
              ? { plus_badge_visible: data.plus_badge_visible }
              : {}),
            equippedCosmetics: {
              ...(prev.equippedCosmetics || {}),
              ...(data.equippedCosmetics || {}),
            },
          };
          writeCachedProfile(uid, next);
          return next;
        });
      },
      () => {}
    );
    return () => unsub();
  }, [uid, isGuest, previewMode]);

  // 4. Keep own profile synced live with AuthContext & WalletContext (zero loading spinner!)
  useEffect(() => {
    if (!isOwnProfile || !ownProfile || previewMode || !uid) return;
    setProfile((prev) => {
      const base =
        prev ||
        buildImmediateOwnSeed(
          uid,
          ownProfile,
          currentUser,
          wallet.equipped,
          myProBadgeVisible,
          myProBadgeDesign
        );
      const op = ownProfile as any;
      const liveEquipped = wallet.equipped || {};
      const walletAuthoritative = Boolean(wallet.inventoryLoaded);
      const nextFrame = walletAuthoritative
        ? liveEquipped.frame || 'none'
        : liveEquipped.frame || op.equippedFrame || base.equippedFrame || 'none';
      const nextBanner = walletAuthoritative
        ? liveEquipped.banner || 'none'
        : liveEquipped.banner || op.equippedBanner || base.equippedBanner || 'none';
      const nextEffect = walletAuthoritative
        ? liveEquipped.effect || 'none'
        : liveEquipped.effect ||
          op.equippedCosmetics?.profileEffect ||
          base.equippedCosmetics?.profileEffect ||
          'none';
      const nextTitle = liveEquipped.title || op.equippedTitle || base.equippedTitle || 'title-rookie';
      const nextNameplate = walletAuthoritative
        ? liveEquipped.nameplate || 'none'
        : liveEquipped.nameplate || op.nameplate || base.nameplate || 'none';
      const nextAvatar =
        op.equippedAvatar === 'custom'
          ? 'custom'
          : liveEquipped.avatar || op.equippedAvatar || base.equippedAvatar || 'avatar-1';

      const nextName = getDisplayName({
        display_name: op.display_name ?? op.displayName ?? base.display_name ?? base.displayName,
        realName: op.realName ?? op.name ?? currentUser?.displayName ?? base.realName,
        username: op.username ?? base.username,
      });

      const next: EnrichedProfile = {
        ...base,
        display_name: nextName,
        displayName: nextName,
        username: getRawUsername({ username: op.username ?? base.username }) || base.username,
        role: op.role || base.role,
        customRole: op.customRole ?? base.customRole,
        bio: op.bio ?? base.bio,
        status: op.status ?? base.status,
        equippedAvatar: nextAvatar,
        photoURL:
          sanitizeCustomMediaUrl(op.customAvatarUrl ?? op.avatarUrl ?? op.photoURL) ??
          sanitizeCustomMediaUrl(base.photoURL) ??
          '',
        avatarUrl:
          sanitizeCustomMediaUrl(op.customAvatarUrl ?? op.avatarUrl ?? op.photoURL) ??
          sanitizeCustomMediaUrl(base.avatarUrl ?? base.photoURL) ??
          null,
        bannerUrl:
          sanitizeCustomMediaUrl(
            op.customBannerUrl ?? op.bannerUrl ?? op.banner_url ?? op.equippedBanner ?? op.banner
          ) ??
          sanitizeCustomMediaUrl(base.customBannerUrl ?? base.bannerUrl ?? base.equippedBanner) ??
          null,
        customBannerUrl:
          sanitizeCustomMediaUrl(
            op.customBannerUrl ?? op.bannerUrl ?? op.banner_url ?? op.equippedBanner ?? op.banner
          ) ??
          sanitizeCustomMediaUrl(base.customBannerUrl ?? base.bannerUrl ?? base.equippedBanner) ??
          null,
        equippedFrame: nextFrame,
        equippedBanner:
          sanitizeCustomMediaUrl(
            op.customBannerUrl ?? op.bannerUrl ?? op.banner_url ?? op.equippedBanner ?? op.banner
          ) || nextBanner,
        equippedTitle: nextTitle,
        nameplate: nextNameplate,
        equippedBadges: op.equippedBadges ?? base.equippedBadges,
        proBadge: null,
        plusBadge: null,
        equippedCosmetics: {
          ...(base.equippedCosmetics || {}),
          ...(op.equippedCosmetics || {}),
          ...liveEquipped,
          frame: nextFrame !== 'none' ? nextFrame : undefined,
          avatarFrame: nextFrame !== 'none' ? nextFrame : undefined,
          banner: nextBanner !== 'none' ? nextBanner : undefined,
          profileBanner: nextBanner !== 'none' ? nextBanner : undefined,
          effect: nextEffect !== 'none' ? nextEffect : undefined,
          profileEffect: nextEffect !== 'none' ? nextEffect : undefined,
          nameplate: nextNameplate !== 'none' ? nextNameplate : undefined,
          title: nextTitle,
        },
      };
      writeCachedProfile(uid, next);
      return next;
    });
  }, [
    isOwnProfile,
    ownProfile,
    currentUser,
    wallet.equipped,
    wallet.inventoryLoaded,
    previewMode,
    uid,
    myProBadgeVisible,
  ]);

  const handleFollowToggle = async () => {
    if (propOnFollow) {
      propOnFollow();
      return;
    }
    if (!currentUser || !uid || isOwnProfile || followLoading) return;
    if (isGuest) {
      navigate('/login');
      return;
    }
    followsReqIdRef.current += 1;
    setFollowLoading(true);
    setFollowsError(null);
    try {
      const result = isFollowing
        ? await withTimeout(
            unfollowUser(currentUser.uid, uid),
            PROFILE_REQUEST_TIMEOUT_MS,
            'Unfollow'
          )
        : await withTimeout(
            followUser(currentUser.uid, uid, {
              followerName:
                (ownProfile as any)?.displayName ||
                (ownProfile as any)?.display_name ||
                currentUser.displayName ||
                undefined,
              followerAvatar:
                (ownProfile as any)?.equippedAvatar ||
                (ownProfile as any)?.avatar ||
                undefined,
              followerFrame:
                (ownProfile as any)?.equippedFrame ||
                (ownProfile as any)?.frame ||
                undefined,
            }),
            PROFILE_REQUEST_TIMEOUT_MS,
            'Follow'
          );

      setIsFollowing(result.following);
      setFollowersCount(result.followersCount);
      setProfile((prev) => {
        if (!prev) return prev;
        const next = { ...prev, followersCount: result.followersCount };
        writeCachedProfile(uid, next);
        return next;
      });
    } catch (err) {
      console.error('Failed to toggle follow:', err);
      const message =
        err instanceof Error && err.message
          ? err.message
          : tRef.current('profile.followsRefreshError');
      setFollowsError(message);
    } finally {
      setFollowLoading(false);
    }
  };

  const openFollowList = async (
    type: 'followers' | 'following',
    options?: { append?: boolean; forceRefresh?: boolean }
  ) => {
    if (!uid || previewMode) return;
    const isAppend = Boolean(options?.append);
    const forceRefresh = Boolean(options?.forceRefresh);
    const offset = isAppend ? followListOffsetRef.current : 0;

    // Cancel any previous in-flight request so closing & reopening never gets stuck
    const reqId = ++followListReqIdRef.current;
    if (followListAbortRef.current) {
      followListAbortRef.current.abort();
      followListAbortRef.current = null;
    }
    const controller = new AbortController();
    followListAbortRef.current = controller;
    const timeoutTimer = window.setTimeout(() => {
      controller.abort(
        new Error(`Follow list timed out after ${Math.round(PROFILE_REQUEST_TIMEOUT_MS / 1000)}s`)
      );
    }, PROFILE_REQUEST_TIMEOUT_MS);

    // Fast path: if initial open and canonical list + prehydrated users are already cached from loadFollows(), render immediately with no skeletons
    const cachedCanonical =
      !isAppend && !forceRefresh ? getCachedCanonicalFollowList(uid, type, 500) : null;
    const cachedPageUids = cachedCanonical
      ? cachedCanonical.ids.slice(0, FOLLOW_LIST_PAGE_SIZE)
      : [];
    const cachedPrehydrated = new Map<string, any>();
    if (cachedCanonical) {
      for (const u of cachedCanonical.users || []) {
        if (u?.uid) cachedPrehydrated.set(u.uid, u);
      }
    }
    const mergeFollowApiAndProfile = (
      tUid: string,
      apiUser?: any,
      prof?: ServicePublicProfile | null
    ): any => {
      if (!apiUser && !prof) {
        return {
          uid: tUid,
          displayName: 'Student',
          username: '',
          avatar: 'avatar-1',
          level: 1,
        };
      }
      const mergedAvatarUrl =
        sanitizeCustomMediaUrl(prof?.avatarUrl) ||
        sanitizeCustomMediaUrl(prof?.photoURL) ||
        sanitizeCustomMediaUrl(apiUser?.customAvatarUrl) ||
        sanitizeCustomMediaUrl(apiUser?.avatarUrl) ||
        sanitizeCustomMediaUrl(apiUser?.avatar_url) ||
        sanitizeCustomMediaUrl(apiUser?.photoURL) ||
        sanitizeCustomMediaUrl(apiUser?.avatar) ||
        null;
      const mergedPlanTier =
        prof?.planTier && prof.planTier !== 'free'
          ? prof.planTier
          : apiUser?.planTier && apiUser.planTier !== 'free'
            ? apiUser.planTier
            : prof?.planTier || apiUser?.planTier || prof?.plan || apiUser?.plan || undefined;
      return {
        ...(prof || {}),
        ...(apiUser || {}),
        uid: tUid,
        displayName: apiUser?.displayName || prof?.displayName || apiUser?.username || prof?.username || 'Student',
        username: apiUser?.username || prof?.username || '',
        avatar:
          (apiUser?.avatar && String(apiUser.avatar).toLowerCase() !== 'custom' ? apiUser.avatar : null) ||
          prof?.equippedAvatar ||
          prof?.avatar ||
          mergedAvatarUrl ||
          'avatar-1',
        equippedAvatar:
          apiUser?.equippedAvatar && String(apiUser.equippedAvatar).toLowerCase() !== 'custom'
            ? apiUser.equippedAvatar
            : prof?.equippedAvatar || (mergedAvatarUrl ? 'custom' : undefined),
        avatarUrl: mergedAvatarUrl,
        avatar_url: mergedAvatarUrl,
        customAvatarUrl: mergedAvatarUrl,
        photoURL: mergedAvatarUrl,
        frame: apiUser?.frame || prof?.equippedFrame || prof?.frame || 'none',
        equippedFrame: apiUser?.equippedFrame || apiUser?.frame || prof?.equippedFrame || prof?.frame || 'none',
        level: apiUser?.level ?? prof?.stats?.level ?? (prof as any)?.level ?? 1,
        role: apiUser?.role || prof?.role || 'student',
        customRole: apiUser?.customRole ?? prof?.customRole,
        plan: mergedPlanTier,
        planTier: mergedPlanTier,
        isPro: typeof prof?.isPro === 'boolean' && prof.isPro ? true : apiUser?.isPro ?? prof?.isPro,
        isPlus: typeof prof?.isPlus === 'boolean' && prof.isPlus ? true : apiUser?.isPlus ?? prof?.isPlus,
        isMax: typeof prof?.isMax === 'boolean' && prof.isMax ? true : apiUser?.isMax ?? prof?.isMax,
        isPremium:
          typeof prof?.isPremium === 'boolean' && prof.isPremium
            ? true
            : apiUser?.isPremium ?? prof?.isPremium,
        isAdmin: apiUser?.isAdmin ?? prof?.isAdmin,
        isSuperAdmin: apiUser?.isSuperAdmin ?? prof?.isSuperAdmin,
        plusBadge: apiUser?.plusBadge ?? prof?.plusBadge ?? null,
        proBadge: apiUser?.proBadge ?? prof?.proBadge ?? null,
      };
    };

    const canRenderCachedImmediately = Boolean(cachedCanonical);

    setFollowListModal(type);
    setFollowListError(null);
    if (isAppend) {
      setFollowListLoadingMore(true);
    } else if (canRenderCachedImmediately && cachedCanonical) {
      const immediateItems = cachedPageUids
        .map((tUid) => {
          const apiUser = cachedPrehydrated.get(tUid);
          return normalizeFollowListItem(mergeFollowApiAndProfile(tUid, apiUser, null));
        })
        .filter((item): item is FollowListItem => item !== null);
      followListAllUidsRef.current = cachedCanonical.ids;
      followListUsersByIdRef.current = cachedPrehydrated;
      followListOffsetRef.current = cachedPageUids.length;
      setFollowListUsers(immediateItems);
      setFollowListTotal(cachedCanonical.total);
      setFollowListHasMore(cachedPageUids.length < cachedCanonical.total);
      setFollowListLoading(false);
      setFollowListLoadingMore(false);
      window.clearTimeout(timeoutTimer);
      if (followListAbortRef.current === controller) {
        followListAbortRef.current = null;
      }
      // Background-enrich any cached follow rows missing an uploaded photoURL/avatarUrl from publicProfiles + resolve-profiles
      const uidsToEnrich = cachedPageUids.filter((tUid) => {
        const apiUser = cachedPrehydrated.get(tUid);
        const hasUrl =
          sanitizeCustomMediaUrl(apiUser?.customAvatarUrl) ||
          sanitizeCustomMediaUrl(apiUser?.avatarUrl) ||
          sanitizeCustomMediaUrl(apiUser?.avatar_url) ||
          sanitizeCustomMediaUrl(apiUser?.photoURL) ||
          sanitizeCustomMediaUrl(apiUser?.avatar);
        return !hasUrl || !apiUser?.planTier || (Boolean(hasUrl) && apiUser.planTier === 'free');
      });
      if (uidsToEnrich.length > 0) {
        void getPublicProfiles(uidsToEnrich)
          .then((profileMap) => {
            if (reqId !== followListReqIdRef.current || profileMap.size === 0) return;
            setFollowListUsers((prev) =>
              prev.map((row) => {
                const prof = profileMap.get(row.uid);
                if (!prof) return row;
                const merged = normalizeFollowListItem(
                  mergeFollowApiAndProfile(row.uid, cachedPrehydrated.get(row.uid) ?? row, prof)
                );
                return merged || row;
              })
            );
          })
          .catch(() => {});
      }
      return;
    } else {
      setFollowListLoading(true);
      setFollowListLoadingMore(false);
      setFollowListUsers([]);
      setFollowListHasMore(false);
      setFollowListTotal(null);
      followListOffsetRef.current = 0;
      followListAllUidsRef.current = [];
      followListUsersByIdRef.current = new Map();
    }

    const fallbackErrorMsg =
      type === 'followers' ? t('profile.loadFollowersError') : t('profile.loadFollowingError');

    try {
      // Wait briefly for Firebase Auth restore if still initializing so D1 receives Bearer token
      if (authStatusRef.current === 'loading') {
        const authWaitStart = Date.now();
        while (
          authStatusRef.current === 'loading' &&
          !controller.signal.aborted &&
          reqId === followListReqIdRef.current &&
          Date.now() - authWaitStart < 4000
        ) {
          await new Promise<void>((r) => window.setTimeout(r, 120));
        }
      }
      if (reqId !== followListReqIdRef.current) return;

      let allUids = followListAllUidsRef.current;
      let totalCount = allUids.length;

      if (!isAppend) {
        const canonical = await withTimeout(
          getCanonicalFollowList(uid, type, 500, {
            forceRefresh,
            signal: controller.signal,
            timeoutMs: PROFILE_REQUEST_TIMEOUT_MS,
          }),
          PROFILE_REQUEST_TIMEOUT_MS,
          type === 'followers' ? 'Followers' : 'Following'
        );
        if (reqId !== followListReqIdRef.current) return;
        allUids = canonical.ids;
        totalCount = canonical.total;
        followListAllUidsRef.current = allUids;
        const prehydrated = new Map<string, any>();
        for (const u of canonical.users || []) {
          if (u?.uid) prehydrated.set(u.uid, u);
        }
        followListUsersByIdRef.current = prehydrated;
      }

      const pageUids = allUids.slice(offset, offset + FOLLOW_LIST_PAGE_SIZE);
      let normalizedItems: FollowListItem[] = [];

      if (pageUids.length > 0) {
        const prehydratedMap = followListUsersByIdRef.current;
        const uidsNeedingProfile = pageUids.filter((tUid) => {
          const apiUser = prehydratedMap.get(tUid);
          if (!apiUser) return true;
          const hasUrl =
            sanitizeCustomMediaUrl(apiUser?.customAvatarUrl) ||
            sanitizeCustomMediaUrl(apiUser?.avatarUrl) ||
            sanitizeCustomMediaUrl(apiUser?.avatar_url) ||
            sanitizeCustomMediaUrl(apiUser?.photoURL) ||
            sanitizeCustomMediaUrl(apiUser?.avatar);
          return !hasUrl || !apiUser?.planTier || (Boolean(hasUrl) && apiUser.planTier === 'free');
        });
        normalizedItems = pageUids
          .map((tUid) => normalizeFollowListItem(mergeFollowApiAndProfile(tUid, prehydratedMap.get(tUid), null)))
          .filter((item): item is FollowListItem => item !== null);

        // Display known follow rows first; names and avatars can fill in afterward.
        if (uidsNeedingProfile.length > 0) {
          void getPublicProfiles(uidsNeedingProfile).then((profiles) => {
            if (reqId !== followListReqIdRef.current || profiles.size === 0) return;
            setFollowListUsers((prev) => prev.map((row) => {
              const profile = profiles.get(row.uid);
              return profile
                ? normalizeFollowListItem(mergeFollowApiAndProfile(row.uid, prehydratedMap.get(row.uid) ?? row, profile)) ?? row
                : row;
            }));
          }).catch(() => {});
        }
      }

      if (reqId !== followListReqIdRef.current) return;

      const nextOffset = offset + pageUids.length;
      const hasMore = nextOffset < totalCount;

      if (isAppend) {
        setFollowListUsers((prev) => {
          const seen = new Set(prev.map((u) => u.uid));
          const merged = [...prev];
          for (const item of normalizedItems) {
            if (!seen.has(item.uid)) {
              seen.add(item.uid);
              merged.push(item);
            }
          }
          followListOffsetRef.current = nextOffset;
          return merged;
        });
      } else {
        followListOffsetRef.current = nextOffset;
        setFollowListUsers(normalizedItems);
        if (type === 'followers') {
          setFollowersCount(totalCount);
        } else {
          setFollowingCount(totalCount);
        }
        setProfile((prev) => {
          if (!prev) return prev;
          const next =
            type === 'followers'
              ? { ...prev, followersCount: totalCount }
              : { ...prev, followingCount: totalCount };
          writeCachedProfile(uid, next);
          return next;
        });
      }

      setFollowListTotal(totalCount);
      setFollowListHasMore(hasMore);
    } catch (err) {
      if (reqId !== followListReqIdRef.current) return;
      console.error('[ProfileView][FollowList] Failed to load:', err);
      setFollowListError(fallbackErrorMsg);
    } finally {
      window.clearTimeout(timeoutTimer);
      if (followListAbortRef.current === controller) {
        followListAbortRef.current = null;
      }
      if (reqId === followListReqIdRef.current) {
        setFollowListLoading(false);
        setFollowListLoadingMore(false);
      }
    }
  };

  const handlePhotoUpload = async (file?: File, look?: BodiLook) => {
    const generated = !!look;
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file || !currentUser || !uid) return;
    if (!canEditCustomMedia) {
      setEditError('Upgrade to Plus to upload a custom profile photo.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setEditError(t('profile.invalidImageError'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setEditError(t('profile.imageUnder5mbError'));
      return;
    }

    setUploadingPhoto(true);
    setEditError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const maxDim = generated ? 384 : 256;
            let w = img.width;
            let h = img.height;
            if (w > h) {
              if (w > maxDim) {
                h = Math.round((h * maxDim) / w);
                w = maxDim;
              }
            } else if (h > maxDim) {
              w = Math.round((w * maxDim) / h);
              h = maxDim;
            }
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('Canvas context unavailable'));
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/webp', 0.85));
          };
          img.onerror = () => reject(new Error('Failed to decode image'));
          img.src = ev.target?.result as string;
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      let finalPhotoUrl: string | null = look ? tagBodi(dataUrl, look) : dataUrl;
      // Small studio exports can use the existing inline media path immediately.
      if (!generated || dataUrl.length > 64000) try {
        const idToken = await withTimeout(currentUser.getIdToken());
        const uploadResp = await withTimeout(
          fetch('/api/profile/avatar', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ dataUrl: finalPhotoUrl }),
          }),
          PROFILE_REQUEST_TIMEOUT_MS,
          'Avatar upload'
        );
        if (uploadResp.ok) {
          const payload = await uploadResp.json().catch(() => null);
          if (payload?.avatarUrl) {
            finalPhotoUrl = sanitizeCustomMediaUrl(payload.avatarUrl) || dataUrl;
          }
        }
      } catch {
        // Fallback to compressed dataUrl if optional upload API is unavailable
      }

      const safePhotoUrl = sanitizeCustomMediaUrl(finalPhotoUrl);
      if (!safePhotoUrl) {
        throw new Error('Could not process profile photo.');
      }

      const currentBannerUrl = sanitizeCustomMediaUrl(
        profile?.customBannerUrl ?? profile?.bannerUrl ?? profile?.equippedBanner
      );
      const photoUpdates = {
        photoURL: safePhotoUrl, avatarUrl: safePhotoUrl, customAvatarUrl: safePhotoUrl,
        avatar: safePhotoUrl, equippedAvatar: 'custom',
      };
      await withTimeout(updateDoc(doc(db, 'users', currentUser.uid), photoUpdates),
        PROFILE_REQUEST_TIMEOUT_MS, 'Save profile photo');
      rememberPortrait(uid, look ?? null);
      updateLocalProfile(photoUpdates);
      if (!safePhotoUrl.startsWith('data:')) {
        void updateFirebaseAuthProfile(currentUser, { photoURL: safePhotoUrl }).catch(() => {});
      }

      void syncPublicProfile(uid, {
        photoURL: safePhotoUrl,
        avatarUrl: safePhotoUrl,
        customAvatarUrl: safePhotoUrl,
        avatar: safePhotoUrl,
        equippedAvatar: 'custom',
      }).catch(() => {});

      writeCachedUserMedia({
        uid,
        avatarUrl: safePhotoUrl,
        bannerUrl: currentBannerUrl,
        canUseCustom: true,
      });

      setProfile((prev) => {
        if (!prev) return prev;
        const next: EnrichedProfile = {
          ...prev,
          avatar: safePhotoUrl,
          photoURL: safePhotoUrl,
          avatarUrl: safePhotoUrl,
          customAvatarUrl: safePhotoUrl,
          equippedAvatar: 'custom',
        };
        writeCachedProfile(uid, next);
        return next;
      });
      setEditAvatar('custom');
      broadcastPublicProfileUpdate(uid, {
        avatar: safePhotoUrl,
        avatarUrl: safePhotoUrl,
        avatar_url: safePhotoUrl,
        photoURL: safePhotoUrl,
        equippedAvatar: 'custom',
      });
      invalidateCommonsPostsCache();
      return true;
    } catch (err: any) {
      setEditError(err?.message || 'Failed to upload image.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleRemovePhoto = async () => {
    if (!currentUser || !uid || !isOwnProfile) return;
    setUploadingPhoto(true);
    setEditError('');
    try {
      const currentBannerUrl = canEditCustomMedia
        ? sanitizeCustomMediaUrl(
            profile?.customBannerUrl ?? profile?.bannerUrl ?? profile?.equippedBanner
          )
        : null;
      await withTimeout(
        updateAuthContextProfile({
          photoURL: null,
          avatarUrl: null,
          customAvatarUrl: null,
          avatar: 'avatar-1',
          equippedAvatar: 'avatar-1',
        } as any),
        PROFILE_REQUEST_TIMEOUT_MS,
        'Remove profile photo'
      );
      void syncPublicProfile(uid, {
        photoURL: null,
        avatarUrl: null,
        customAvatarUrl: null,
        avatar: 'avatar-1',
        equippedAvatar: 'avatar-1',
      }).catch(() => {});

      writeCachedUserMedia({
        uid,
        avatarUrl: null,
        bannerUrl: currentBannerUrl,
        canUseCustom: canEditCustomMedia,
      });

      setProfile((prev) => {
        if (!prev) return prev;
        const next: EnrichedProfile = {
          ...prev,
          photoURL: '',
          avatarUrl: null,
          customAvatarUrl: null,
          equippedAvatar: 'avatar-1',
        };
        writeCachedProfile(uid, next);
        return next;
      });
      rememberPortrait(uid, null);
      setEditAvatar('avatar-1');
      broadcastPublicProfileUpdate(uid, {
        avatar: 'avatar-1',
        avatarUrl: null,
        avatar_url: null,
        photoURL: null,
        equippedAvatar: 'avatar-1',
      });
      invalidateCommonsPostsCache();
    } catch (err: any) {
      setEditError(err?.message || 'Failed to remove profile photo.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleBannerUpload = async (file?: File, generated = false) => {
    if (bannerInputRef.current) bannerInputRef.current.value = '';
    if (!file || !currentUser || !uid) return;
    if (!canEditCustomMedia) {
      setEditError('Upgrade to Plus to upload a custom profile banner.');
      return;
    }
    if (!file.type.startsWith('image/')) {
      setEditError(t('profile.invalidImageError'));
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setEditError(t('profile.imageUnder5mbError'));
      return;
    }

    setUploadingBanner(true);
    setEditError('');
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = (ev) => {
          const img = new Image();
          img.onload = () => {
            const canvas = document.createElement('canvas');
            const maxW = 1200;
            const maxH = 400;
            let w = img.width;
            let h = img.height;
            const scale = Math.min(1, maxW / Math.max(1, w), maxH / Math.max(1, h));
            w = Math.max(1, Math.round(w * scale));
            h = Math.max(1, Math.round(h * scale));
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            if (!ctx) return reject(new Error('Canvas context unavailable'));
            ctx.drawImage(img, 0, 0, w, h);
            resolve(canvas.toDataURL('image/webp', 0.84));
          };
          img.onerror = () => reject(new Error('Failed to decode banner image'));
          img.src = ev.target?.result as string;
        };
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      let finalBannerUrl: string | null = dataUrl;
      // Small studio exports can use the existing inline media path immediately.
      if (!generated || dataUrl.length > 64000) try {
        const idToken = await withTimeout(currentUser.getIdToken());
        const uploadResp = await withTimeout(
          fetch('/api/profile/banner', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${idToken}`,
            },
            body: JSON.stringify({ dataUrl }),
          }),
          PROFILE_REQUEST_TIMEOUT_MS,
          'Banner upload'
        );
        if (uploadResp.ok) {
          const payload = await uploadResp.json().catch(() => null);
          if (payload?.bannerUrl) {
            finalBannerUrl = sanitizeCustomMediaUrl(payload.bannerUrl) || dataUrl;
          }
        }
      } catch {
        // Fallback to compressed dataUrl if optional upload API is unavailable
      }

      const safeBannerUrl = sanitizeCustomMediaUrl(finalBannerUrl);
      if (!safeBannerUrl) {
        throw new Error('Could not process banner image.');
      }

      const currentAvatarUrl = sanitizeCustomMediaUrl(
        profile?.customAvatarUrl ?? profile?.avatarUrl ?? profile?.photoURL
      );

      const bannerUpdates = {
        bannerUrl: safeBannerUrl, customBannerUrl: safeBannerUrl,
        equippedBanner: safeBannerUrl, banner: safeBannerUrl,
      };
      await withTimeout(updateDoc(doc(db, 'users', currentUser.uid), bannerUpdates),
        PROFILE_REQUEST_TIMEOUT_MS, 'Save profile banner');
      updateLocalProfile(bannerUpdates);

      void syncPublicProfile(uid, {
        bannerUrl: safeBannerUrl,
        customBannerUrl: safeBannerUrl,
        equippedBanner: safeBannerUrl,
        banner: safeBannerUrl,
      }).catch(() => {});

      writeCachedUserMedia({
        uid,
        avatarUrl: currentAvatarUrl,
        bannerUrl: safeBannerUrl,
        canUseCustom: true,
      });

      setProfile((prev) => {
        if (!prev) return prev;
        const next: EnrichedProfile = {
          ...prev,
          bannerUrl: safeBannerUrl,
          customBannerUrl: safeBannerUrl,
          equippedBanner: safeBannerUrl,
        };
        writeCachedProfile(uid, next);
        return next;
      });
      setEditBanner(safeBannerUrl);
      broadcastPublicProfileUpdate(uid, {
        banner: safeBannerUrl,
        bannerUrl: safeBannerUrl,
        customBannerUrl: safeBannerUrl,
        equippedBanner: safeBannerUrl,
      });
      return true;
    } catch (err: any) {
      setEditError(err?.message || 'Failed to upload banner image.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleRemoveBanner = async () => {
    if (!currentUser || !uid || !isOwnProfile) return;
    setUploadingBanner(true);
    setEditError('');
    try {
      const currentAvatarUrl = canEditCustomMedia
        ? sanitizeCustomMediaUrl(
            profile?.customAvatarUrl ?? profile?.avatarUrl ?? profile?.photoURL
          )
        : null;

      await withTimeout(
        updateAuthContextProfile({
          bannerUrl: null,
          customBannerUrl: null,
          equippedBanner: 'none',
          banner: 'none',
        } as any),
        PROFILE_REQUEST_TIMEOUT_MS,
        'Remove profile banner'
      );

      void syncPublicProfile(uid, {
        bannerUrl: null,
        customBannerUrl: null,
        equippedBanner: null,
        banner: null,
      }).catch(() => {});

      writeCachedUserMedia({
        uid,
        avatarUrl: currentAvatarUrl,
        bannerUrl: null,
        canUseCustom: canEditCustomMedia,
      });

      setProfile((prev) => {
        if (!prev) return prev;
        const next: EnrichedProfile = {
          ...prev,
          bannerUrl: null,
          customBannerUrl: null,
          equippedBanner: 'none',
        };
        writeCachedProfile(uid, next);
        return next;
      });
      setEditBanner('none');
      broadcastPublicProfileUpdate(uid, {
        banner: null,
        bannerUrl: null,
        customBannerUrl: null,
        equippedBanner: null,
      });
    } catch (err: any) {
      setEditError(err?.message || 'Failed to remove profile banner.');
    } finally {
      setUploadingBanner(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUser || !uid || !isOwnProfile || !profile) return;
    if (!isEditDirty) return;

    if (!displayNameCheck.valid) {
      setEditError(displayNameCheck.error || 'Display name must be between 2 and 40 characters.');
      return;
    }
    if (!usernameCheck.valid) {
      setEditError(
        usernameCheck.error ||
          'Username must be 3–20 characters (lowercase letters, numbers, dots, underscores).'
      );
      return;
    }
    if (!bioCheck.valid) {
      setEditError(bioCheck.error || 'Bio must be 160 characters or fewer.');
      return;
    }

    const cleanDisplayName = displayNameCheck.clean;
    const cleanUser = usernameCheck.clean;
    const cleanBio = editBio.trim();
    const cleanStatus = normalizeProfileStatus(editStatus);
    const roleTrackChanged = editCustomRole !== editInitial.roleTrack;
    const selectedRoleOpt = findRoleOption(editCustomRole);

    setSaving(true);
    setEditError('');

    try {
      const nextEquippedCosmetics: EquippedCosmeticsMap = {
        ...(profile.equippedCosmetics || {}),
        avatar: editAvatar !== 'custom' ? editAvatar : undefined,
        frame: editFrame !== 'none' ? editFrame : undefined,
        avatarFrame: editFrame !== 'none' ? editFrame : undefined,
        banner: editBanner !== 'none' ? editBanner : undefined,
        profileBanner: editBanner !== 'none' ? editBanner : undefined,
        effect: editEffect !== 'none' ? editEffect : undefined,
        profileEffect: editEffect !== 'none' ? editEffect : undefined,
      };

      if (isGuest) {
        const guestNextRole =
          roleTrackChanged && selectedRoleOpt && !selectedRoleOpt.isStaff
            ? selectedRoleOpt.canonicalRole
            : profile.role;
        const guestNextCustomRole =
          roleTrackChanged && selectedRoleOpt && !selectedRoleOpt.isStaff
            ? selectedRoleOpt.value
            : profile.customRole;
        const nextProfile: EnrichedProfile = {
          ...profile,
          display_name: cleanDisplayName,
          displayName: cleanDisplayName,
          username: cleanUser || profile.username,
          role: guestNextRole,
          customRole: guestNextCustomRole,
          bio: cleanBio,
          status: cleanStatus,
          equippedAvatar: editAvatar,
          equippedFrame: editFrame,
          equippedBanner: editBanner,
          equippedBadges: editBadges,
          equippedCosmetics: nextEquippedCosmetics,
        };
        setProfile(nextProfile);
        writeCachedProfile(uid, nextProfile);
        setIsEditing(false);
        finishEditRoute();
        setSavedToast(true);
        window.setTimeout(() => setSavedToast(false), 2800);
        return;
      }

      // 1. Server-enforced save first (validates RBAC, reserved names, username uniqueness, field limits)
      //    Only include role/customRole when actually changed so editing bio/name/status never wipes an existing staff role.
      const safeCustomPhotoForSave = canEditCustomMedia
        ? sanitizeCustomMediaUrl(profile.customAvatarUrl ?? profile.avatarUrl ?? profile.photoURL)
        : null;
      const serverPayload: Record<string, any> = {
        display_name: cleanDisplayName,
        displayName: cleanDisplayName,
        ...(cleanUser ? { username: cleanUser } : {}),
        bio: cleanBio,
        status: cleanStatus,
        avatar:
          editAvatar === 'custom'
            ? safeCustomPhotoForSave || undefined
            : editAvatar,
        ...(safeCustomPhotoForSave
          ? {
              photoURL: safeCustomPhotoForSave,
              avatarUrl: safeCustomPhotoForSave,
              customAvatarUrl: safeCustomPhotoForSave,
            }
          : {}),
        frame: editFrame,
        banner: editBanner,
      };
      if (roleTrackChanged && selectedRoleOpt) {
        serverPayload.role = selectedRoleOpt.canonicalRole;
        serverPayload.customRole = selectedRoleOpt.value;
      }

      const savedD1 = await withTimeout(
        saveProfileToD1Backend(uid, serverPayload),
        PROFILE_REQUEST_TIMEOUT_MS,
        'Save profile'
      );

      const confirmedRole = savedD1.role || profile.role || 'student';
      const confirmedCustomRole =
        savedD1.customRole !== undefined ? savedD1.customRole : profile.customRole;
      const confirmedUsername = savedD1.username || cleanUser || profile.username;
      const confirmedStatus = normalizeProfileStatus(savedD1.status || cleanStatus);

      const nextProfile: EnrichedProfile = {
        ...profile,
        display_name: savedD1.displayName || cleanDisplayName,
        displayName: savedD1.displayName || cleanDisplayName,
        username: confirmedUsername,
        role: confirmedRole as any,
        customRole: confirmedCustomRole || undefined,
        bio: savedD1.bio ?? cleanBio,
        status: confirmedStatus,
        equippedAvatar: editAvatar,
        equippedFrame: editFrame,
        equippedBanner: editBanner,
        equippedBadges: editBadges,
        equippedCosmetics: nextEquippedCosmetics,
      };

      // 2. Propagate server-confirmed values to AuthContext, Firestore, and live caches.
      //    Only write custom avatar/banner fields when the user's plan allows custom media
      //    so Free users updating display name/username/bio never trigger Firestore rule rejections.
      const allowedCustomPhoto = canEditCustomMedia
        ? sanitizeCustomMediaUrl(profile.customAvatarUrl ?? profile.avatarUrl ?? profile.photoURL)
        : null;
      const allowedCustomBanner = canEditCustomMedia
        ? sanitizeCustomMediaUrl(
            editBanner !== 'none'
              ? editBanner
              : profile.customBannerUrl ?? profile.bannerUrl ?? profile.equippedBanner
          )
        : null;

      await withTimeout(
        updateAuthContextProfile({
          display_name: nextProfile.displayName,
          displayName: nextProfile.displayName,
          nickname: nextProfile.displayName,
          ...(confirmedUsername ? { username: confirmedUsername } : {}),
          bio: nextProfile.bio,
          status: confirmedStatus,
          role: confirmedRole as any,
          customRole: confirmedCustomRole || undefined,
          frame: editFrame,
          equippedFrame: editFrame,
          equippedBadges: editBadges,
          equipped: nextEquippedCosmetics,
          ...(canEditCustomMedia
            ? {
                avatar: editAvatar === 'custom' ? allowedCustomPhoto || 'custom' : editAvatar,
                equippedAvatar: editAvatar,
                photoURL: allowedCustomPhoto,
                avatarUrl: allowedCustomPhoto,
                customAvatarUrl: allowedCustomPhoto,
                banner: allowedCustomBanner || 'none',
                equippedBanner: allowedCustomBanner || 'none',
                bannerUrl: allowedCustomBanner,
                customBannerUrl: allowedCustomBanner,
              }
            : {}),
        } as any),
        PROFILE_REQUEST_TIMEOUT_MS,
        'Sync profile'
      ).catch(() => {
        // D1 already persisted authoritatively; continue updating UI state
      });

      void Promise.allSettled([
        wallet.equipMultipleCosmetics({
          avatar: editAvatar !== 'custom' ? editAvatar : null,
          frame: editFrame !== 'none' ? editFrame : null,
          banner: canEditCustomMedia && editBanner !== 'none' ? editBanner : null,
          effect: editEffect !== 'none' ? editEffect : null,
        }),
        syncPublicProfile(uid, {
          display_name: nextProfile.displayName,
          displayName: nextProfile.displayName,
          username: confirmedUsername,
          bio: nextProfile.bio,
          status: confirmedStatus,
          role: confirmedRole,
          customRole: confirmedCustomRole,
          frame: editFrame,
          equippedFrame: editFrame,
          badges: editBadges,
          equipped: nextEquippedCosmetics,
          ...(canEditCustomMedia
            ? {
                avatar: editAvatar === 'custom' ? allowedCustomPhoto || 'custom' : editAvatar,
                equippedAvatar: editAvatar,
                photoURL: allowedCustomPhoto,
                avatarUrl: allowedCustomPhoto,
                customAvatarUrl: allowedCustomPhoto,
                banner: allowedCustomBanner || null,
                equippedBanner: allowedCustomBanner || null,
                bannerUrl: allowedCustomBanner,
                customBannerUrl: allowedCustomBanner,
              }
            : {}),
        }),
      ]);

      const resolvedBroadcastAvatar = canEditCustomMedia
        ? editAvatar === 'custom'
          ? allowedCustomPhoto
          : editAvatar
        : null;
      broadcastPublicProfileUpdate(uid, {
        display_name: nextProfile.displayName,
        displayName: nextProfile.displayName,
        username: confirmedUsername,
        role: confirmedRole,
        customRole: confirmedCustomRole || undefined,
        bio: nextProfile.bio,
        status: confirmedStatus,
        avatar: resolvedBroadcastAvatar,
        equippedAvatar: canEditCustomMedia && editAvatar === 'custom' ? null : editAvatar,
        avatarUrl: allowedCustomPhoto,
        avatar_url: allowedCustomPhoto,
        photoURL: allowedCustomPhoto,
        frame: editFrame,
        equippedFrame: editFrame,
        banner: allowedCustomBanner,
        bannerUrl: allowedCustomBanner,
        customBannerUrl: allowedCustomBanner,
        equippedBanner: allowedCustomBanner,
      });
      invalidateCommonsPostsCache();

      setProfile(nextProfile);
      writeCachedProfile(uid, nextProfile);
      setIsEditing(false);
      finishEditRoute();
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 2800);
    } catch (err: any) {
      setEditError(err?.message || 'Failed to save profile changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleShareProfile = () => {
    if (propOnShare) {
      propOnShare();
      return;
    }
    if (!profile) return;
    const handle = getRawUsername({ username: profile.username }) || profile.uid;
    const url = `${window.location.origin}/u/${handle}`;
    navigator.clipboard.writeText(url).catch(() => {});
    setCopiedToast(true);
    setTimeout(() => setCopiedToast(false), 2500);
  };

  const handleAdminToggleBan = async () => {
    if (!isAdmin || !uid || isOwnProfile || !profile) return;
    const nextBan = !profile.isBanned;
    try {
      await withTimeout(
        updateDoc(doc(db, 'users', uid), { isBanned: nextBan }),
        PROFILE_REQUEST_TIMEOUT_MS,
        'Update ban status'
      );
      setProfile((prev) => (prev ? { ...prev, isBanned: nextBan } : null));
    } catch (err) {
      console.error('Failed to update ban state:', err);
    }
  };

  const handleBack = () => {
    if (isModal && onClose) {
      onClose();
    } else {
      navigateToParentRoute(navigate, location.pathname, { fallbackHome: '/dashboard' });
    }
  };

  const topBar = !previewMode && (
    <header
      data-scroll-hide-top="true"
      className="boardly-profile-topbar sticky top-0 z-30 w-full pt-[calc(8px+env(safe-area-inset-top,0px))] pb-1 pointer-events-none bg-transparent border-0 shadow-none backdrop-blur-none"
    >
      <div className="max-w-[640px] mx-auto h-[52px] px-4 flex items-center justify-between gap-2 pointer-events-none bg-transparent">
        <button
          type="button"
          onPointerDown={() => {
            if (!isModal && location.pathname === '/profile') void import('@/pages/dashboard/OverviewPage').catch(() => {});
          }}
          onClick={handleBack}
          aria-label={t('common.back')}
          className="touch-manipulation min-w-[48px] min-h-[48px] rounded-full bp-header-control flex items-center justify-center text-[var(--text)] hover:opacity-90 active:scale-95 transition-all cursor-pointer shrink-0 pointer-events-auto"
        >
          <ChevronLeft size={20} strokeWidth={2} className="rtl-mirror" />
        </button>

        <h1 className="px-4 py-1.5 rounded-full bp-header-control text-[16px] font-semibold text-[var(--text)] truncate select-none pointer-events-auto">
          {t('profile.title')}
        </h1>

        {isOwnProfile ? (
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label={t('nav.settings')}
            className="w-10 h-10 rounded-full bp-header-control flex items-center justify-center text-[var(--text)] hover:opacity-90 active:scale-95 transition-all cursor-pointer shrink-0 pointer-events-auto"
          >
            <Settings size={19} strokeWidth={1.9} />
          </button>
        ) : (
          <button
            type="button"
            onClick={handleShareProfile}
            aria-label={t('profile.shareProfile')}
            className="w-10 h-10 rounded-full bp-header-control flex items-center justify-center text-[var(--text)] hover:opacity-90 active:scale-95 transition-all cursor-pointer shrink-0 pointer-events-auto"
          >
            {copiedToast ? (
              <Check size={18} className="text-emerald-600 dark:text-emerald-400" />
            ) : (
              <Share2 size={18} strokeWidth={1.9} />
            )}
          </button>
        )}
      </div>
    </header>
  );

  // Fast skeleton (never a black screen, never a spinner-only screen)
  if (basicsLoading && !profile) {
    return (
      <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] overflow-x-clip">
        {topBar}
        <ProfileSkeleton />
      </div>
    );
  }

  // Inline error card with Retry (never a red banner)
  if (!profile) {
    return (
      <div className="min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] overflow-x-clip">
        {topBar}
        <div className="max-w-[640px] mx-auto px-4 py-12">
          <div className="p-6 rounded-[28px] bg-[var(--card)] border border-[var(--border)] shadow-[var(--settings-card-shadow)] text-center flex flex-col items-center gap-3.5">
            <div className="w-12 h-12 rounded-full bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)]">
              <AlertCircle size={22} />
            </div>
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold text-[var(--text)]">
                {basicsError ? t('profile.couldNotLoad') : t('profile.notFound')}
              </h2>
              <p className="text-[13px] text-[var(--text-muted)] leading-relaxed max-w-sm">
                {basicsError || t('profile.notFoundDesc')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => setReloadToken((tok) => tok + 1)}
              className="min-h-[44px] px-5 rounded-full bg-[var(--accent)] text-white text-[14px] font-semibold inline-flex items-center gap-2 hover:opacity-95 transition-opacity cursor-pointer"
            >
              <RefreshCw size={15} />
              <span>{t('common.retry')}</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  const displayName = getDisplayName({
    display_name: profile.display_name ?? profile.displayName,
    realName: profile.realName,
    username: profile.username,
  });
  const usernameHandle = getUsernameHandle({ username: profile.username });
  const rawUsername = getRawUsername({ username: profile.username }) || 'student';

  const levelInfo = computeLevelFromStats(profile.stats || {});

  // Single source of truth for user badges (shared across every screen):
  // - Own profile uses localStorage-cached or live Firestore badge state from useEffectivePlan()
  //   (showing a neutral skeleton if no cache exists yet — never flashing a default tier).
  // - Other profiles resolve strictly from current live profile data via resolveUserBadges().
  const isOwnBadgeLoading = isOwnProfile && !isGuest && liveEffectivePlan.badgeState === 'loading';
  const resolvedHeaderBadges = isOwnProfile
    ? isOwnBadgeLoading
      ? { planTier: null, isAdmin: false, isExaminer: false }
      : resolveUserBadges({
          planTier: isGuest ? 'free' : liveEffectivePlan.badgePlanTier,
          isAdmin: !isGuest && liveEffectivePlan.badgeIsAdmin,
          isExaminer: !isGuest && liveEffectivePlan.badgeIsExaminer,
          isGuest,
        })
    : resolveUserBadges({ user: profile });

  const targetPlan: PlanTier = resolvedHeaderBadges.planTier ?? 'free';
  const isTargetPro = targetPlan === 'pro' || targetPlan === 'plus' || targetPlan === 'max';
  const isTargetAdmin = resolvedHeaderBadges.isAdmin;
  const isTargetExaminer = resolvedHeaderBadges.isExaminer;

  const canonicalShortId = String(
    profile.shortId || profile.studentId || deriveDeterministicShortId(profile.uid)
  )
    .replace(/^#+/, '')
    .trim();

  // Only show stored counters from the matching signed-in account during revalidation.
  const ownCounts = isOwnProfile && ownProfile?.uid === uid ? ownProfile : null;
  const shownFollowers = followersCount ?? knownCounter(ownCounts && 'followersCount' in ownCounts ? ownCounts.followersCount : null);
  const shownFollowing = followingCount ?? knownCounter(ownCounts && 'followingCount' in ownCounts ? ownCounts.followingCount : null);
  const kobanDisplayCount = isOwnProfile
    ? (wallet.balanceLoaded && !wallet.walletError ? knownCounter(wallet.kobanBalance) : null)
    : knownCounter(profile.kobans);

  const earned = profileLevels.filter(b=>profileLevel && b.level <= profileLevel.level);
  const latest = earned[earned.length - 1];
  const sections = ['Posts','Comments','Achievements','About'] as const;
  const current = previewMode ? 'About' : section;
  const openEditAction = () => {
    if (propOnEditProfile) {
      propOnEditProfile();
    } else if (isFullPage && !editInitially) {
      navigate('/profile/edit');
    } else {
      hydrateEditFields(profile);
      setIsEditing(true);
    }
  };

  return (
    <div className="relative min-h-[100dvh] bg-[var(--bg)] text-[var(--text)] overflow-x-clip pb-12">
      <div className={`bp-layout ${isFullPage && !isModal ? "bp-page" : ""}`}>
        {/* 1. PROFILE HERO CARD */}
        <section className="bp-identity">
          {topBar}
          {/* Unified Plan-Aware Profile Banner */}
          <Banner
            uid={profile.uid}
            user={profile}
            isSelf={isOwnProfile}
            planTier={isOwnProfile ? ownMediaPlan : undefined}
            isAdmin={isOwnProfile ? isTargetAdmin : undefined}
            isGuest={isOwnProfile ? isGuest : undefined}
            className="bp-cover w-full"
          />

          {/* Main Hero Body */}
          <div className="relative px-4 sm:px-6 pb-2 pt-0">
            {/* Overlapping Avatar */}
            <div className="bp-overlap relative flex items-end justify-between gap-3">
              <div className="relative inline-flex items-center justify-center shrink-0">
                <ProfilePortrait own={isOwnProfile} uid={uid} name={displayName} src={getAvatar(profile, {
                  planTier: isOwnProfile ? ownMediaPlan : targetPlan,
                  isAdmin: isOwnProfile ? isTargetAdmin : profile.isAdmin ?? isTargetAdmin,
                  isGuest: isOwnProfile ? isGuest : undefined,
                }).url}>
                  <UserAvatar
                    size={96}
                    preferExplicitProps
                    user={{
                      ...profile,
                      displayName,
                      avatarUrl: profile.avatarUrl ?? profile.photoURL ?? null,
                      customAvatarUrl: profile.customAvatarUrl ?? profile.avatarUrl ?? profile.photoURL ?? null,
                      photoURL: profile.photoURL ?? profile.avatarUrl ?? null,
                    }}
                    isSelf={isOwnProfile}
                    planTier={isOwnProfile ? ownMediaPlan : targetPlan}
                    isAdmin={isOwnProfile ? isTargetAdmin : profile.isAdmin ?? isTargetAdmin}
                    isGuest={isOwnProfile ? isGuest : undefined}
                    priority={5}
                  />
                </ProfilePortrait>
                <span role="img" aria-label={getProfileStatusOption(profile.status).label}
                  title={getProfileStatusOption(profile.status).label}
                  className={`absolute top-2 end-1 z-20 size-5 rounded-full border-[3px] border-[var(--card)] ${getProfileStatusOption(profile.status).dotColorClass}`} />
                {!profileLevel && (
                  <span className="absolute -bottom-1 right-0 z-20 inline-flex items-center px-2.5 py-0.5 rounded-full bg-[var(--accent)] text-white font-doto-title text-[11px] tracking-wider border-2 border-[var(--card)] shadow-sm">
                    LV {levelInfo.level}
                  </span>
                )}
              </div>

            </div>

            {/* Display Name + Canonical UserBadges (PlanSeal + ExaminerBadge ONLY) */}
            <div className="space-y-1">
              <div className="flex items-center gap-2 flex-wrap">
                <h2 data-boardly-motion-title className="bp-name">
                  {displayName}
                </h2>
              {isOwnProfile && !previewMode && !isGuest && (
                <button type="button" className="bp-customize" aria-label={t('profile.editProfile')} onClick={openEditAction}>
                  <Edit2 size={14} aria-hidden="true" /> {t('common.edit')}
                </button>
              )}
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {isOwnBadgeLoading ? (
                  <PlanBadgeSkeleton size={18} />
                ) : (
                  <UserBadges
                    planTier={targetPlan}
                    isAdmin={isTargetAdmin}
                    isExaminer={isTargetExaminer}
                    preferExplicitProps
                    size={18}
                    showLabels
                  />
                )}
              {usernameHandle && (
                <p className="text-[14px] font-medium text-[var(--text-muted)]">
                  {usernameHandle}
                </p>
              )}
              </div>
            </div>

            {profile.bio?.trim() && <p className="bp-bio">{profile.bio}</p>}
            {latest && !previewMode && (
              <button type="button" className="bp-earned" onClick={()=>setSection('Achievements')}>
                <span className="flex -space-x-1.5" aria-hidden="true">
                  {earned.slice(-3).map(b=><ProfileLevelShield key={b.level} level={b.level} decorative size={28} />)}
                </span>
                <span>{latest.name} · Level {latest.level}</span>
                <ChevronLeft size={16} className="ms-auto rotate-180 rtl:rotate-0"/>
              </button>
            )}
            {/* Stats Row: Level, Kobans, Followers, Following */}
            <div className="bp-stats">
              <button type="button" disabled={previewMode} onClick={()=>setSection('Posts')}>
                <strong>{postsCount===null ? '—' : formatNumber(postsCount)}</strong>
                <small>{t('profile.posts')}</small>
              </button>
              <button
                type="button"
                onClick={() => openFollowList('followers')}
                className="w-full bg-transparent px-1 py-1 text-center hover:bg-[var(--settings-row-hover)] rounded-lg transition-colors cursor-pointer"
              >
                <div className="font-inter-num ltr-nums text-[17px] sm:text-[18px] font-bold text-[var(--text)]">
                  {shownFollowers === null ? '—' : formatNumber(shownFollowers)}
                </div>
                <div className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5">
                  {t('profile.followers')}
                </div>
              </button>

              <button
                type="button"
                onClick={() => openFollowList('following')}
                className="w-full bg-transparent px-1 py-1 text-center hover:bg-[var(--settings-row-hover)] rounded-lg transition-colors cursor-pointer"
              >
                <div className="font-inter-num ltr-nums text-[17px] sm:text-[18px] font-bold text-[var(--text)]">
                  {shownFollowing === null ? '—' : formatNumber(shownFollowing)}
                </div>
                <div className="text-[11px] font-medium text-[var(--text-muted)] mt-0.5">
                  {t('profile.following')}
                </div>
              </button>
              <div>
                <strong className="inline-flex items-center justify-center gap-1">
                  <KobanIcon size={16} decorative />
                  {kobanDisplayCount === null ? '—' : formatNumber(kobanDisplayCount)}
                </strong>
                <small>Kobans</small>
              </div>
            </div>

            {followsError && (
              <div className="mt-2 flex items-center justify-between text-[12px] text-[var(--text-muted)] px-1">
                <span>{followsError}</span>
                <button
                  type="button"
                  onClick={() => void loadFollows(true)}
                  className="text-[var(--accent)] font-medium hover:underline cursor-pointer"
                >
                  {t('common.retry')}
                </button>
              </div>
            )}

            {/* Action Buttons: zero truncation or clipping at 360px */}
            {!previewMode && (
              <div className={`bp-actions mt-1 grid ${isOwnProfile && !isGuest ? 'grid-cols-2' : isOwnProfile ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
                {isOwnProfile ? (
                  <>
                    {isGuest && (
                    <button
                      type="button"
                      onClick={openEditAction}
                      className="min-h-[46px] px-2.5 sm:px-3 rounded-full bg-[var(--accent)] text-white inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap hover:opacity-95 active:scale-[0.98] transition cursor-pointer"
                    >
                      <Edit2 className="w-4 h-4 shrink-0" />
                      <span className="hidden min-[400px]:inline truncate">{t('profile.editProfile')}</span>
                      <span className="min-[400px]:hidden truncate">{t('common.edit')}</span>
                    </button>
                    )}

                    <button
                      type="button"
                      onClick={() => navigate('/dashboard/plan')}
                      className="min-h-[46px] px-2.5 sm:px-3 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap hover:bg-[var(--settings-row-hover)] active:scale-[0.98] transition cursor-pointer"
                    >
                      <Crown className="w-4 h-4 text-[var(--accent)] shrink-0" />
                      <span className="truncate">Plans</span>
                    </button>

                    <button
                      type="button"
                      onClick={handleShareProfile}
                      className="min-h-[46px] px-2.5 sm:px-3 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap hover:bg-[var(--settings-row-hover)] active:scale-[0.98] transition cursor-pointer"
                    >
                      {copiedToast ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">{t('common.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-4 h-4 shrink-0" />
                          <span className="truncate">{t('common.share')}</span>
                        </>
                      )}
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleFollowToggle}
                      disabled={followLoading}
                      className={`min-h-[46px] px-2.5 sm:px-3 rounded-full inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap active:scale-[0.98] transition cursor-pointer disabled:opacity-50 ${
                        isFollowing
                          ? 'bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] hover:bg-[var(--settings-row-hover)]'
                          : 'bg-[var(--accent)] text-white hover:opacity-95'
                      }`}
                    >
                      {isFollowing ? (
                        <>
                          <UserCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">{t('profile.following')}</span>
                        </>
                      ) : (
                        <>
                          <UserPlus className="w-4 h-4 shrink-0" />
                          <span className="truncate">{t('profile.follow')}</span>
                        </>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleShareProfile}
                      className="min-h-[46px] px-2.5 sm:px-3 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[var(--text)] inline-flex items-center justify-center gap-1.5 text-[13px] font-semibold whitespace-nowrap hover:bg-[var(--settings-row-hover)] active:scale-[0.98] transition cursor-pointer"
                    >
                      {copiedToast ? (
                        <>
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          <span className="truncate">{t('common.copied')}</span>
                        </>
                      ) : (
                        <>
                          <Share2 className="w-4 h-4 shrink-0" />
                          <span className="truncate">{t('common.share')}</span>
                        </>
                      )}
                    </button>
                  </>
                )}
              </div>
            )}

            {/* Admin Moderation Bar */}
            {isAdmin && !isOwnProfile && !previewMode && (
              <div className="mt-3 pt-3 border-t border-[var(--border)] flex justify-end">
                <button
                  type="button"
                  onClick={handleAdminToggleBan}
                  className={`min-h-[40px] px-4 rounded-full text-[13px] font-semibold inline-flex items-center gap-1.5 border cursor-pointer ${
                    profile.isBanned
                      ? 'bg-emerald-500/10 border-emerald-600/30 text-emerald-700 dark:text-emerald-300'
                      : 'bg-[var(--danger)]/10 border-[var(--danger-border)] text-[var(--danger)]'
                  }`}
                >
                  <Ban className="w-3.5 h-3.5" />
                  {profile.isBanned ? t('profile.unbanUser') : t('profile.banUser')}
                </button>
              </div>
            )}
          </div>
        </section>

        <div className="bp-activity">
        {!previewMode && (
          <nav aria-label="Profile sections" className="bp-nav">
            {sections.map((label) => (
              <button key={label} type="button" aria-pressed={current===label}
                onClick={()=>setSection(label)}>{label}</button>
            ))}
            <span aria-hidden="true" data-index={sections.indexOf(current)} />
          </nav>
        )}
        {current==='Achievements' && (
          <>
            {isOwnProfile ? <ProfileLevelCollection progress={profileLevel} /> :
              profileLevel ? <section className="bp-collection"><h3>Earned badges</h3><ul>
                {earned.map(b=><li key={b.level}><ProfileLevelShield level={b.level} size={58}/>{b.name}</li>)}
              </ul></section> :
              <p>No public badges available.</p>}


          </>
        )}
        <div className="space-y-4">
          {current==='About' && <>
          <div className="rounded-[24px] bg-[var(--card)] border border-[var(--border)] shadow-[var(--settings-card-shadow)] p-5 text-start">
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-[14px] font-medium text-[var(--text-muted)]">{t('profile.aboutMe')}</h3>
              {isOwnProfile && !previewMode && (
                <button
                  type="button"
                  onClick={openEditAction}
                  className="text-[13px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                >
                  {t('common.edit')}
                </button>
              )}
            </div>

            {profile.bio && profile.bio.trim().length > 0 ? (
              <p className="text-[15px] leading-relaxed text-[var(--text)] whitespace-pre-wrap break-words">
                {profile.bio}
              </p>
            ) : (
              <button
                type="button"
                onClick={() => isOwnProfile && !previewMode && openEditAction()}
                disabled={!isOwnProfile || previewMode}
                className="w-full text-start rounded-2xl p-3.5 border border-dashed border-[var(--border)] bg-[var(--bg)] text-[14px] text-[var(--text-muted)] hover:border-[var(--text-muted)] transition-colors cursor-pointer disabled:cursor-default"
              >
                {isOwnProfile ? t('profile.addBioPlaceholder') : t('profile.noBio')}
              </button>
            )}
          </div>
            <details className="rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4">
              <summary className="cursor-pointer font-semibold">Student ID</summary>
            {/* Dot-Matrix ID Strip */}
            <div className="mt-3 px-3.5 py-2 rounded-2xl bg-[var(--bg)] border border-[var(--border)] flex items-center justify-between gap-3">
              <div
                className="flex-1 h-4 opacity-50"
                aria-hidden="true"
                style={{
                  backgroundImage:
                    'repeating-linear-gradient(90deg, var(--text) 0px, var(--text) 2px, transparent 2px, transparent 5px, var(--accent) 5px, var(--accent) 6px, transparent 6px, transparent 9px)',
                  maskImage: 'radial-gradient(circle, black 1.4px, transparent 1.4px)',
                  WebkitMaskImage: 'radial-gradient(circle, black 1.4px, transparent 1.4px)',
                  maskSize: '4px 4px',
                  WebkitMaskSize: '4px 4px',
                }}
              />
              <span className="font-mono ltr-nums text-[12px] font-semibold tracking-wider text-[var(--text-muted)] shrink-0">
                ID #{canonicalShortId}
              </span>
            </div>
            </details>
            {isOwnProfile && !previewMode && !isGuest && <>
              <p className="px-1 text-xs text-[var(--text-muted)]">Legacy XP level: {formatNumber(levelInfo.level)}</p>
              <PracticeEmailPreference uid={profile.uid} />
              <MockExamEmailPreference uid={profile.uid} />
            </>}
          </>}
          {!previewMode && (
            <div hidden={current!=='Posts' && current!=='Comments'}>
            <ProfilePostsSection key={profile.uid} discussions={current==='Comments'}
              targetUid={profile.uid}
              isOwnProfile={isOwnProfile}
              authorDisplayName={displayName}
              authorUsername={profile.username}
              authorAvatar={profile.photoURL || undefined}
              authorRole={profile.role}
              authorPlan={targetPlan}
              isPro={isTargetPro}
              onCountChange={setPostsCount}
            /></div>
          )}
        </div>
      </div>

      </div>
      {/* Followers / Following Modal */}
      {followListModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={followListModal === 'followers' ? t('profile.followers') : t('profile.following')}
          className="fixed inset-0 z-[10020] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-[2px]"
            onClick={closeFollowListModal}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full sm:max-w-md max-h-[85dvh] rounded-t-[24px] sm:rounded-[28px] bg-[var(--card)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden">
            <div className="sm:hidden w-9 h-1 rounded-full bg-[var(--border)] mx-auto mt-2.5 shrink-0" />
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <h3 className="text-[16px] font-semibold text-[var(--text)]">
                  {followListModal === 'followers' ? t('profile.followers') : t('profile.following')}
                </h3>
                {!followListLoading && followListTotal !== null && (
                  <span className="font-inter-num ltr-nums text-[12px] font-semibold text-[var(--text-muted)]">
                    {formatNumber(followListTotal)}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={closeFollowListModal}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-full bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-4 overflow-y-auto overscroll-contain space-y-2 flex-1 pb-[calc(20px+env(safe-area-inset-bottom,0px))]">
              {followListLoading ? (
                <div className="space-y-2.5 py-2 animate-pulse" aria-busy="true" aria-label={t('common.loading')}>
                  {[1, 2, 3].map((i) => (
                    <div key={i} className="h-14 rounded-2xl bg-[var(--bg)] border border-[var(--border)]" />
                  ))}
                </div>
              ) : followListError && followListUsers.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-[13px] text-[var(--text-muted)]">{followListError}</p>
                  <button
                    type="button"
                    onClick={() => void openFollowList(followListModal, { forceRefresh: true })}
                    className="px-4 py-2 rounded-full bg-[var(--accent)] text-white text-[13px] font-semibold cursor-pointer"
                  >
                    {t('common.retry')}
                  </button>
                </div>
              ) : followListUsers.length === 0 ? (
                <div className="py-10 text-center text-[var(--text-muted)] text-[14px]">
                  {followListModal === 'followers'
                    ? t('profile.noFollowers')
                    : t('profile.noFollowing')}
                </div>
              ) : (
                <>
                  {followListUsers.map((u) => {
                    const uDisplay = getDisplayName({
                      display_name: u.displayName,
                      username: u.username,
                    });
                    const uHandle = getUsernameHandle({ username: u.username });
                    return (
                      <button
                        type="button"
                        key={u.uid}
                        onClick={() => {
                          closeFollowListModal();
                          navigate(`/profile?uid=${encodeURIComponent(u.uid)}`);
                        }}
                        className="w-full flex items-center justify-between gap-2 p-3 rounded-2xl bg-[var(--bg)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] cursor-pointer transition-colors text-start"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <UserAvatar
                            size={40}
                            priority={5}
                            user={{
                              uid: u.uid,
                              displayName: uDisplay,
                              username: u.username,
                              avatar: u.avatar,
                              equippedAvatar: u.equippedAvatar,
                              avatarUrl: u.avatarUrl ?? u.avatar_url ?? u.photoURL ?? null,
                              avatar_url: u.avatar_url ?? u.avatarUrl ?? u.photoURL ?? null,
                              customAvatarUrl: u.customAvatarUrl ?? u.avatarUrl ?? u.photoURL ?? null,
                              photoURL: u.photoURL ?? u.avatarUrl ?? null,
                              frame: u.equippedFrame ?? u.frame ?? null,
                              equippedFrame: u.equippedFrame ?? u.frame ?? null,
                              role: u.role,
                              customRole: u.customRole,
                              plan: u.plan ?? u.planTier ?? undefined,
                              planTier: u.planTier ?? u.plan ?? undefined,
                              isPro: u.isPro,
                              isPlus: u.isPlus,
                              isMax: u.isMax,
                              isPremium: u.isPremium,
                              isAdmin: u.isAdmin,
                              isSuperAdmin: u.isSuperAdmin,
                            }}
                          />
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span className="text-[14px] font-semibold text-[var(--text)] truncate">
                                {uDisplay}
                              </span>
                              <UserBadges
                                uid={u.uid}
                                user={u as any}
                                size={14}
                              />
                            </div>
                            <div className="flex items-center gap-1.5 text-[12px] text-[var(--text-muted)] truncate">
                              {uHandle && <span className="truncate ltr-nums">{uHandle}</span>}
                              {uHandle && <span aria-hidden="true">·</span>}
                              <span className="font-inter-num ltr-nums shrink-0">
                                {t('profile.levelShort', {
                                  level: formatNumber(Math.max(1, Number(u.level) || 1)),
                                })}
                              </span>
                            </div>
                          </div>
                        </div>
                        <span className="text-[13px] font-semibold text-[var(--accent)] shrink-0">
                          {t('common.view')}
                        </span>
                      </button>
                    );
                  })}

                  {followListError && followListUsers.length > 0 && (
                    <div className="pt-2 text-center space-y-2">
                      <p className="text-[12px] text-[var(--text-muted)]">{followListError}</p>
                      <button
                        type="button"
                        onClick={() => void openFollowList(followListModal, { append: true })}
                        className="px-4 py-1.5 rounded-full bg-[var(--accent)] text-white text-[12px] font-semibold cursor-pointer"
                      >
                        {t('common.retry')}
                      </button>
                    </div>
                  )}

                  {followListHasMore && !followListError && (
                    <div className="pt-2">
                      <button
                        type="button"
                        disabled={followListLoadingMore}
                        onClick={() => void openFollowList(followListModal, { append: true })}
                        className="w-full py-2.5 rounded-xl bg-[var(--bg)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] text-[13px] font-semibold text-[var(--text)] transition-colors cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
                      >
                        {followListLoadingMore ? t('common.loading') : t('common.loadMore')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Edit Profile Sheet */}
      {isEditing && isOwnProfile && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t('profile.editProfile')}
          className="fixed inset-0 z-[10020] flex items-end sm:items-center justify-center p-0 sm:p-4"
        >
          <div
            className="fixed inset-0 bg-black/60 backdrop-blur-[2px]"
            onClick={closeEditModal}
            aria-hidden="true"
          />
          <div className="relative z-10 w-full sm:max-w-lg max-h-[92dvh] rounded-t-[26px] sm:rounded-[28px] bg-[var(--card)] border border-[var(--border)] shadow-2xl flex flex-col overflow-hidden">
            <div className="sm:hidden w-9 h-1 rounded-full bg-[var(--border)] mx-auto mt-2.5 shrink-0" />
            <div className="px-5 py-3.5 border-b border-[var(--border)] flex items-center justify-between shrink-0">
              <h3 className="text-[17px] font-semibold text-[var(--text)]">{t('profile.editProfile')}</h3>
              <button
                type="button"
                disabled={saving}
                onClick={closeEditModal}
                aria-label={t('common.close')}
                className="w-9 h-9 rounded-full bg-[var(--bg)] border border-[var(--border)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text)] cursor-pointer disabled:opacity-50"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              onSubmit={handleSaveProfile}
              className="flex-1 min-h-0 flex flex-col overflow-hidden"
            >
              <div className="p-5 overflow-y-auto overscroll-contain space-y-4 flex-1 text-start">
                {editError && (
                  <div
                    role="alert"
                    className="p-3 rounded-2xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger)] text-[13px] font-medium flex items-start gap-2"
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{editError}</span>
                  </div>
                )}

                  {canEditCustomMedia && <BodiStudio uid={uid} uploadError={editError} photo={handlePhotoUpload} cover={file => handleBannerUpload(file, true)}
                    busy={uploadingPhoto || uploadingBanner || saving} level={profileLevel?.level ?? 1} />}
                {/* Custom photo */}
                <div className="flex items-center gap-4 p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)]">
                  <UserAvatar
                    size={60}
                    user={{
                      ...profile,
                      equippedAvatar: editAvatar,
                      equippedFrame: editFrame,
                      frame: editFrame,
                      avatarUrl: profile.avatarUrl ?? profile.photoURL ?? null,
                      customAvatarUrl: profile.customAvatarUrl ?? profile.avatarUrl ?? profile.photoURL ?? null,
                      photoURL: profile.photoURL ?? profile.avatarUrl ?? null,
                    }}
                    isSelf={isOwnProfile}
                    planTier={isOwnProfile ? ownMediaPlan : undefined}
                    isAdmin={isOwnProfile ? isTargetAdmin : undefined}
                    isGuest={isOwnProfile ? isGuest : undefined}
                    priority={5}
                  />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <div className="text-[14px] font-semibold text-[var(--text)]">
                        {t('profile.profilePhoto')}
                      </div>
                      {showMediaUpgrade && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--text-muted)]">
                          <Lock className="w-3 h-3" />
                          Plus
                        </span>
                      )}
                    </div>
                    <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                      {canEditCustomMedia
                        ? t('profile.profilePhotoDesc')
                        : showMediaUpgrade ? 'Custom profile photos are available on paid plans.' : mediaCheckMessage}
                    </p>
                    <div className="mt-2 flex items-center gap-2 flex-wrap">
                      {canEditCustomMedia ? (
                        <>
                          <input
                            ref={fileInputRef}
                            type="file"
                            accept="image/*"
                            onChange={e=>void handlePhotoUpload(e.target.files?.[0])}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingPhoto}
                            onClick={() => fileInputRef.current?.click()}
                            className="min-h-[38px] px-4 rounded-full text-[13px] font-semibold bg-[var(--card)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] text-[var(--text)] cursor-pointer disabled:opacity-50"
                          >
                            {uploadingPhoto ? t('profile.uploading') : t('profile.uploadPhoto')}
                          </button>
                          {getAvatar(profile, {
                            planTier: ownMediaPlan,
                            isAdmin: isTargetAdmin,
                            isGuest,
                          }).kind === 'custom' && (
                            <button
                              type="button"
                              disabled={uploadingPhoto}
                              onClick={() => void handleRemovePhoto()}
                              className="min-h-[38px] px-3.5 rounded-full text-[13px] font-medium bg-[var(--card)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </>
                      ) : showMediaUpgrade ? (
                        <button
                          type="button"
                          onClick={() => {
                            closeEditModal();
                            navigate(isGuest ? '/pricing' : '/dashboard/plan');
                          }}
                          className="min-h-[38px] px-4 rounded-full text-[13px] font-semibold bg-[var(--accent)] text-white hover:opacity-95 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Upgrade to Plus</span>
                        </button>
                      ) : mediaAccess.state === 'unavailable' ? (
                        <button type="button" onClick={mediaPlanCheck.retry} className="min-h-[38px] px-3 text-sm">Check again</button>
                      ) : null}
                    </div>
                  </div>
                </div>


                <div className="p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)] space-y-3">
                  <Banner
                    uid={profile.uid}
                    user={profile}
                    isSelf={isOwnProfile}
                    planTier={isOwnProfile ? ownMediaPlan : undefined}
                    isAdmin={isOwnProfile ? isTargetAdmin : undefined}
                    isGuest={isOwnProfile ? isGuest : undefined}
                    className="h-24 w-full rounded-xl"
                  />
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="text-[14px] font-semibold text-[var(--text)]">
                          Profile Banner
                        </span>
                        {showMediaUpgrade && (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--card)] border border-[var(--border)] text-[var(--text-muted)]">
                            <Lock className="w-3 h-3" />
                            Plus
                          </span>
                        )}
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)] mt-0.5">
                        {canEditCustomMedia
                          ? 'Upload a wide image to personalize your profile header.'
                          : showMediaUpgrade ? 'Custom profile banners are available on paid plans.' : mediaCheckMessage}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {canEditCustomMedia ? (
                        <>
                          <input
                            ref={bannerInputRef}
                            type="file"
                            accept="image/*"
                            onChange={e=>void handleBannerUpload(e.target.files?.[0])}
                            className="hidden"
                          />
                          <button
                            type="button"
                            disabled={uploadingBanner}
                            onClick={() => bannerInputRef.current?.click()}
                            className="min-h-[38px] px-4 rounded-full text-[13px] font-semibold bg-[var(--card)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] text-[var(--text)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                          >
                            <ImageIcon className="w-3.5 h-3.5" />
                            <span>{uploadingBanner ? t('profile.uploading') : 'Upload Banner'}</span>
                          </button>
                          {getBanner(profile, {
                            planTier: ownMediaPlan,
                            isAdmin: isTargetAdmin,
                            isGuest,
                          }).kind === 'custom' && (
                            <button
                              type="button"
                              disabled={uploadingBanner}
                              onClick={() => void handleRemoveBanner()}
                              className="min-h-[38px] px-3.5 rounded-full text-[13px] font-medium bg-[var(--card)] hover:bg-[var(--settings-row-hover)] border border-[var(--border)] text-[var(--text-muted)] hover:text-[var(--danger)] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>Remove</span>
                            </button>
                          )}
                        </>
                      ) : showMediaUpgrade ? (
                        <button
                          type="button"
                          onClick={() => {
                            closeEditModal();
                            navigate(isGuest ? '/pricing' : '/dashboard/plan');
                          }}
                          className="min-h-[38px] px-4 rounded-full text-[13px] font-semibold bg-[var(--accent)] text-white hover:opacity-95 inline-flex items-center gap-1.5 cursor-pointer"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>Upgrade to Plus</span>
                        </button>
                      ) : mediaAccess.state === 'unavailable' ? (
                        <button type="button" onClick={mediaPlanCheck.retry} className="min-h-[38px] px-3 text-sm">Check again</button>
                      ) : null}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <div className="flex items-center justify-between mb-1.5">
                      <label
                        htmlFor="edit-profile-display-name"
                        className="block text-[13px] font-medium text-[var(--text-muted)]"
                      >
                        {t('profile.displayName')}
                      </label>
                      <span className="font-inter-num ltr-nums text-[11px] text-[var(--text-muted)]">
                        {editDisplayName.trim().length}/40
                      </span>
                    </div>
                    <input
                      id="edit-profile-display-name"
                      type="text"
                      value={editDisplayName}
                      onChange={(e) => {
                        setEditDisplayName(e.target.value);
                        if (editError) setEditError('');
                      }}
                      maxLength={40}
                      required
                      placeholder={t('profile.yourNamePlaceholder')}
                      className={`w-full min-h-[46px] px-4 rounded-full bg-[var(--bg)] border text-[15px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none text-start ${
                        !displayNameCheck.valid
                          ? 'border-[var(--danger)]'
                          : 'border-[var(--border)]'
                      }`}
                    />
                    {!displayNameCheck.valid && displayNameCheck.error && (
                      <p className="mt-1.5 text-[12px] text-[var(--danger)] leading-snug">
                        {displayNameCheck.error}
                      </p>
                    )}
                  </div>

                  <div>
                    <label
                      htmlFor="edit-profile-username"
                      className="block text-[13px] font-medium text-[var(--text-muted)] mb-1.5"
                    >
                      {t('profile.username')}
                    </label>
                    <div
                      dir="ltr"
                      className={`min-h-[46px] px-4 rounded-full bg-[var(--bg)] border flex items-center ${
                        !usernameCheck.valid
                          ? 'border-[var(--danger)]'
                          : 'border-[var(--border)]'
                      }`}
                    >
                      <span className="text-[var(--text-muted)] text-[15px] mr-1">@</span>
                      <input
                        id="edit-profile-username"
                        type="text"
                        value={editUsername}
                        onChange={(e) => {
                          setEditUsername(
                            e.target.value.toLowerCase().replace(/[^a-z0-9._]/g, '')
                          );
                          if (editError) setEditError('');
                        }}
                        maxLength={20}
                        placeholder="username"
                        className="w-full bg-transparent text-[15px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none"
                      />
                    </div>
                    {!usernameCheck.valid && usernameCheck.error && (
                      <p className="mt-1.5 text-[12px] text-[var(--danger)] leading-snug">
                        {usernameCheck.error}
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  <div>
                    <label
                      htmlFor="edit-profile-status"
                      className="block text-[13px] font-medium text-[var(--text-muted)] mb-1.5"
                    >
                      {t('profile.status')}
                    </label>
                    <BoardlySelect
                      id="edit-profile-status"
                      ariaLabel={t('profile.status')}
                      value={editStatus}
                      onChange={(val) => {
                        setEditStatus(normalizeProfileStatus(val));
                        if (editError) setEditError('');
                      }}
                      groups={statusSelectGroups}
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="edit-profile-role-track"
                      className="block text-[13px] font-medium text-[var(--text-muted)] mb-1.5"
                    >
                      {t('profile.roleTrack')}
                    </label>
                    <BoardlySelect
                      id="edit-profile-role-track"
                      ariaLabel={t('profile.roleTrack')}
                      value={editCustomRole}
                      onChange={(val) => {
                        setEditCustomRole(val);
                        if (editError) setEditError('');
                      }}
                      groups={roleSelectGroups}
                      fallbackDisplayLabel={editCustomRole}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label
                      htmlFor="edit-profile-bio"
                      className="block text-[13px] font-medium text-[var(--text-muted)]"
                    >
                      {t('profile.bio')}
                    </label>
                    <span
                      className={`font-inter-num ltr-nums text-[11px] font-medium ${
                        editBio.length >= 150
                          ? 'text-[var(--danger)]'
                          : 'text-[var(--text-muted)]'
                      }`}
                    >
                      {editBio.length}/160
                    </span>
                  </div>
                  <textarea
                    id="edit-profile-bio"
                    value={editBio}
                    onChange={(e) => {
                      setEditBio(e.target.value.slice(0, 160));
                      if (editError) setEditError('');
                    }}
                    placeholder={t('profile.bioPlaceholder')}
                    rows={3}
                    maxLength={160}
                    className="w-full p-3.5 rounded-2xl bg-[var(--bg)] border border-[var(--border)] text-[15px] text-[var(--text)] placeholder:text-[var(--text-muted)] focus:outline-none resize-none text-start"
                  />
                </div>
              </div>

              {/* Pinned footer clearing mobile safe area */}
              <div className="shrink-0 px-5 pt-3.5 pb-[calc(14px+env(safe-area-inset-bottom,0px))] border-t border-[var(--border)] bg-[var(--card)] flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  disabled={saving}
                  onClick={closeEditModal}
                  className="min-h-[44px] px-5 rounded-full bg-[var(--bg)] border border-[var(--border)] text-[14px] font-semibold text-[var(--text)] hover:bg-[var(--settings-row-hover)] cursor-pointer disabled:opacity-50"
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="submit"
                  disabled={saving || uploadingPhoto || !isEditDirty || !isEditFormValid}
                  className="min-h-[44px] px-6 rounded-full bg-[var(--accent)] text-white text-[14px] font-semibold hover:opacity-95 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer transition-opacity"
                >
                  {saving ? t('common.saving') : t('common.saveChanges')}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Profile Saved Toast */}
      {savedToast && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-[calc(120px+env(safe-area-inset-bottom,0px))] lg:bottom-[calc(100px+env(safe-area-inset-bottom,0px))] left-1/2 -translate-x-1/2 z-[10070] px-4 py-2.5 rounded-full bg-[var(--surface)] text-[var(--text-primary)] border border-[var(--border-strong)] shadow-[var(--shadow-lg)] flex items-center gap-2 text-[13px] font-semibold"
        >
          <Check className="w-4 h-4 text-[var(--success)] shrink-0" strokeWidth={2.5} />
          <span>{t('profile.profileSaved')}</span>
        </div>
      )}
    </div>
  );
};
