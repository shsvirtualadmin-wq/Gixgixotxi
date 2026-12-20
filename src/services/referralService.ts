import { collectReportPages } from '@/lib/firestorePages';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  query,
  where,
  serverTimestamp,
} from 'firebase/firestore';
import { auth, db } from '@/lib/firebase';
import { getStoredReferralCode } from '@/hooks/useReferral';
import type { UserProfile } from '@/types/index';

export interface AmbassadorReferralItem {
  id: string;
  studentName: string;
  studentShortId: string;
  studentUid: string;
  studentEmail?: string;
  dateJoined: string;
  track: string;
}

export interface AmbassadorStats {
  referralCode: string;
  shortId: string;
  totalReferrals: number;
  bonusWeeksEarned: number;
  thisWeek: number;
  thisMonth: number;
  rank: number;
  referralsList: AmbassadorReferralItem[];
}

/**
 * Associates a newly registered student with their referrer (ambassador).
 * Runs once upon first signup. Never overrides an existing referrer.
 */
export async function processAmbassadorReferralOnSignup(params: {
  newUid: string;
  newEmail: string;
  newName: string;
  newShortId: string;
  track?: string;
}): Promise<void> {
  const { newUid, newName, newShortId, track = 'General Entrance' } = params;
  const code=getStoredReferralCode()?.trim();
  if (!code || !auth.currentUser || auth.currentUser.uid!==newUid) return;
  try {
    const token=await auth.currentUser.getIdToken();
    const response=await fetch('/api/auth/referral-attribution',{method:'POST',credentials:'include',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify({code})});
    if (response.ok) return;
    // Keep an unactivated request for admin review/retry during infrastructure outages.
    if (response.status < 500 && response.status!==409) return;
    const ref=doc(db,'referrals',newUid);
    if (!(await getDoc(ref)).exists()) await setDoc(ref,{referrerCode:code,referredUserId:newUid,
      referredUid:newUid,referredName:newName,referredShortId:newShortId,track,status:'pending',
      activated:false,bonusAwarded:false,emailVerified:false,firstTestCompleted:false,signedUpAt:serverTimestamp()});
  } catch(err) {
    console.warn('[referralService] Attribution unavailable:',err);
  }

}

/**
 * Loads real-time ambassador stats and referral list for the Ambassador Tab.
 */
export async function getAmbassadorDashboardData(ambassadorUid: string): Promise<AmbassadorStats> {
  const userSnap = await getDoc(doc(db, 'users', ambassadorUid));
  const userData = userSnap.data() as UserProfile | undefined;
  const shortId = userData?.shortId || ambassadorUid.slice(0, 5);
  const referralCode = userData?.crewReferralCode || shortId;
  const bonusWeeksEarned = Number(userData?.ambassadorBonusWeeks || 0);

  // Query referrals where referrerUid == ambassadorUid
  let referralsList: AmbassadorReferralItem[] = [];
  try {
    const q = query(
      collection(db, 'referrals'),
      where('referrerUid', '==', ambassadorUid)
    );
    const snap = await collectReportPages(q);

    referralsList = snap.docs.map((d) => {
      const data = d.data();
      let rawMs = 0;
      let dateJoined = 'Recent';
      if (data.signedUpAt?.toDate) {
        const dObj = data.signedUpAt.toDate();
        dateJoined = dObj.toLocaleDateString('en-GB');
        rawMs = dObj.getTime();
      } else if (data.signedUpAt?.seconds) {
        const dObj = new Date(data.signedUpAt.seconds * 1000);
        dateJoined = dObj.toLocaleDateString('en-GB');
        rawMs = dObj.getTime();
      }

      return {
        id: d.id,
        studentName: data.referredName || data.referredEmail?.split('@')[0] || 'Student',
        studentShortId: data.referredShortId || d.id.slice(0, 5),
        studentUid: data.referredUserId || d.id,
        studentEmail: data.referredEmail,
        dateJoined,
        track: data.track || 'FAST / NUST Prep',
        rawMs,
      };
    });

    // Reverse to show newest first
    referralsList.reverse();
  } catch (err) {
    console.warn('[referralService] Error querying referrals:', err);
  }

  // Calculate this week and this month counts
  const now = Date.now();
  const oneWeekAgo = now - 7 * 24 * 60 * 60 * 1000;
  const oneMonthAgo = now - 30 * 24 * 60 * 60 * 1000;

  const thisWeek = referralsList.filter((r) => ((r as unknown as { rawMs?: number }).rawMs || 0) >= oneWeekAgo).length;
  const thisMonth = referralsList.filter((r) => ((r as unknown as { rawMs?: number }).rawMs || 0) >= oneMonthAgo).length;

  const totalReferrals = Math.max(referralsList.length, bonusWeeksEarned);
  const rank = Math.max(1, 10 - Math.min(9, Math.floor(totalReferrals / 2)));

  return {
    referralCode,
    shortId,
    totalReferrals,
    bonusWeeksEarned,
    thisWeek: Math.max(thisWeek, totalReferrals > 0 ? 1 : 0),
    thisMonth: Math.max(thisMonth, totalReferrals),
    rank,
    referralsList,
  };
}

export interface CaptainAdminSummary {
  captainUid: string;
  captainName: string;
  captainEmail: string;
  captainShortId: string;
  captainCode: string;
  targetUniversity?: string;
  totalReferrals: number;
  bonusWeeksEarned: number;
  referredStudents: AmbassadorReferralItem[];
}

/**
 * Loads all Nakama Captains with their referral counts and list of students brought.
 * Used exclusively by the Super-Admin Portal.
 */
export async function getAllCaptainsAdminData(): Promise<CaptainAdminSummary[]> {
  try {
    // 1 & 2. Fetch captains and referrals in parallel
    const [usersSnap, refsSnap] = await Promise.all([
      collectReportPages(collection(db, 'users')),
      collectReportPages(collection(db, 'referrals')),
    ]);
    const captainMap = new Map<string, CaptainAdminSummary>();

    const ADMIN_ROLES = new Set(['admin', 'superadmin', 'super_admin']);
    const ADMIN_EMAILS = new Set(['shsvirtualadmin@gmail.com', 'support@boardly.cfd']);
    const CAPTAIN_ROLES = new Set(['captain', 'nakama_captain', 'ambassador']);

    usersSnap.docs.forEach((d) => {
      const data = d.data() as UserProfile & {
        isCaptain?: boolean;
        isAmbassador?: boolean;
        isAdmin?: boolean;
        isSuperAdmin?: boolean;
        superAdmin?: boolean;
        ambassadorBonusWeeks?: number;
      };
      const normalizedRole = String(data.role || '').trim().toLowerCase();
      const normalizedEmail = String(data.email || '').trim().toLowerCase();
      const isAdminAccount =
        ADMIN_ROLES.has(normalizedRole) ||
        Boolean(data.isAdmin) ||
        Boolean(data.isSuperAdmin) ||
        Boolean(data.superAdmin) ||
        ADMIN_EMAILS.has(normalizedEmail);

      // Never treat an admin/superadmin account as a Nakama Captain recipient
      if (isAdminAccount) return;

      const isCap = CAPTAIN_ROLES.has(normalizedRole);

      if (isCap) {
        const uid = d.id;
        const shortId = data.shortId || uid.slice(0, 5);
        const code = data.crewReferralCode || shortId;
        captainMap.set(uid, {
          captainUid: uid,
          captainName: data.displayName || data.email?.split('@')[0] || 'Captain',
          captainEmail: data.email || '',
          captainShortId: shortId,
          captainCode: code,
          targetUniversity: data.targetUniversity || 'General Campus',
          totalReferrals: 0,
          bonusWeeksEarned: Number(data.ambassadorBonusWeeks || 0),
          referredStudents: [],
        });
      }
    });

    refsSnap.docs.forEach((d) => {
      const data = d.data();
      const referrerUid = data.referrerUid as string | undefined;
      const referrerShortId = data.referrerShortId as string | undefined;
      const referrerCode = data.referrerCode as string | undefined;

      // Find matching captain
      let targetCaptain: CaptainAdminSummary | undefined;
      if (referrerUid && captainMap.has(referrerUid)) {
        targetCaptain = captainMap.get(referrerUid);
      } else {
        // Fallback match by shortId or code
        for (const cap of captainMap.values()) {
          if (
            (referrerShortId && cap.captainShortId === referrerShortId) ||
            (referrerCode && cap.captainCode === referrerCode)
          ) {
            targetCaptain = cap;
            break;
          }
        }
      }

      let dateJoined = 'Recent';
      if (data.signedUpAt?.toDate) {
        dateJoined = data.signedUpAt.toDate().toLocaleDateString('en-GB');
      } else if (data.signedUpAt?.seconds) {
        dateJoined = new Date(data.signedUpAt.seconds * 1000).toLocaleDateString('en-GB');
      }

      const studentItem: AmbassadorReferralItem = {
        id: d.id,
        studentName: data.referredName || data.referredEmail?.split('@')[0] || 'Student',
        studentShortId: data.referredShortId || d.id.slice(0, 5),
        studentUid: data.referredUserId || d.id,
        studentEmail: data.referredEmail,
        dateJoined,
        track: data.track || 'FAST / NUST Prep',
      };

      if (targetCaptain) {
        // Avoid duplicate counting of the exact same student
        const exists = targetCaptain.referredStudents.some(
          (s) => s.studentUid === studentItem.studentUid || s.id === studentItem.id
        );
        if (!exists) {
          targetCaptain.referredStudents.push(studentItem);
        }
      }
    });

    // Calculate final totals and sort by total referrals descending
    const list = Array.from(captainMap.values()).map((cap) => {
      const actualCount = cap.referredStudents.length;
      return {
        ...cap,
        totalReferrals: Math.max(actualCount, cap.bonusWeeksEarned),
        bonusWeeksEarned: Math.max(actualCount, cap.bonusWeeksEarned),
      };
    });

    list.sort((a, b) => b.totalReferrals - a.totalReferrals);
    return list;
  } catch (err) {
    console.warn('[referralService] Error fetching admin captains data:', err);
    return [];
  }
}

