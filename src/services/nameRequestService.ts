import { collectReportPages } from '@/lib/firestorePages';
import {
  collection,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  query,
  where,
  orderBy,
  serverTimestamp,
} from 'firebase/firestore';
import { db } from '@/lib/firebase';
import { syncPublicProfile } from '@/services/publicProfileService';
import {
  notifyApplicationSubmitted,
  notifyApplicationDecision,
} from '@/services/emailNotificationService';

export interface NameRequestDoc {
  id: string;
  uid: string;
  requestedName: string;
  currentDisplayName?: string;
  userEmail?: string;
  status: 'pending' | 'approved' | 'rejected';
  createdAt: any;
  reviewedAt?: any;
  reviewedBy?: string;
}

/**
 * Submits a new display name request to the admin for review.
 */
export async function submitNameRequest(params: {
  uid: string;
  requestedName: string;
  userEmail?: string | null;
  currentDisplayName?: string | null;
}): Promise<{ success: boolean; id: string }> {
  if (!params.uid || !params.requestedName.trim()) {
    throw new Error('User ID and requested name are required.');
  }

  const cleanRequested = params.requestedName.trim();
  const requestRef = doc(collection(db, 'nameRequests'));

  const data: Omit<NameRequestDoc, 'id'> = {
    uid: params.uid,
    requestedName: cleanRequested,
    currentDisplayName: params.currentDisplayName || undefined,
    userEmail: params.userEmail || undefined,
    status: 'pending',
    createdAt: serverTimestamp(),
  };

  await setDoc(requestRef, data);

  notifyApplicationSubmitted({
    applicationId: requestRef.id,
    studentUid: params.uid,
    programName: `Reserved Display Name ("${cleanRequested}")`,
    applicantName: params.currentDisplayName || cleanRequested,
    applicantEmail: params.userEmail || undefined,
    statement: `Requested official display name: ${cleanRequested}`,
    reviewPath: '/admin/users',
  });

  return { success: true, id: requestRef.id };
}

/**
 * Fetches all name requests for the admin panel.
 */
export async function fetchNameRequests(filterStatus?: 'pending' | 'approved' | 'rejected' | 'all'): Promise<NameRequestDoc[]> {
  const getDocsWithTimeout = <T,>(promise: Promise<T>, timeoutMs = 8000): Promise<T> =>
    new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        const err: any = new Error('Timed out loading name requests');
        err.code = 'DEADLINE_EXCEEDED';
        reject(err);
      }, timeoutMs);
      promise.then(
        (res) => {
          clearTimeout(timer);
          resolve(res);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
    });

  try {
    const colRef = collection(db, 'nameRequests');
    let q;

    if (filterStatus && filterStatus !== 'all') {
      q = query(colRef, where('status', '==', filterStatus), orderBy('createdAt', 'desc'));
    } else {
      q = query(colRef, orderBy('createdAt', 'desc'));
    }

    const snap = await getDocsWithTimeout(collectReportPages(q, 7900), 8000);
    return snap.docs.map((d) => ({
      id: d.id,
      ...(d.data() as Omit<NameRequestDoc, 'id'>),
    }));
  } catch (err: any) {
    console.warn('[nameRequestService] error fetching name requests:', err);
    if (err?.code === 'DEADLINE_EXCEEDED') {
      return [];
    }
    // Fallback without orderBy if index is still building
    try {
      const snap = await getDocsWithTimeout(collectReportPages(collection(db, 'nameRequests'), 5900), 6000);
      const list = snap.docs.map((d) => ({
        id: d.id,
        ...(d.data() as Omit<NameRequestDoc, 'id'>),
      }));
      if (filterStatus && filterStatus !== 'all') {
        return list.filter((r) => r.status === filterStatus);
      }
      return list;
    } catch {
      return [];
    }
  }
}

/**
 * Approves a name request:
 * 1. Sets status to 'approved' in nameRequests/{requestId}
 * 2. Updates users/{uid} displayName
 * 3. Updates publicProfiles/{uid} displayName
 */
export async function approveNameRequest(
  requestId: string,
  uid: string,
  approvedName: string,
  reviewerEmail?: string | null
): Promise<{ success: boolean }> {
  const requestRef = doc(db, 'nameRequests', requestId);
  const userRef = doc(db, 'users', uid);
  const now = serverTimestamp();

  // 1. Update request status
  await updateDoc(requestRef, {
    status: 'approved',
    reviewedAt: now,
    reviewedBy: reviewerEmail || 'admin',
  });

  // 2. Update student account
  try {
    await updateDoc(userRef, {
      displayName: approvedName,
      updatedAt: now,
    });
  } catch (err) {
    console.warn('[nameRequestService] update user displayName error:', err);
  }

  // 3. Sync to publicProfiles
  try {
    await syncPublicProfile(uid, {
      displayName: approvedName,
    });
  } catch (err) {
    console.warn('[nameRequestService] sync public profile error:', err);
  }

  let targetEmail: string | undefined;
  try {
    const reqSnap = await getDoc(requestRef);
    const reqEmail = reqSnap.exists() ? (reqSnap.data() as any)?.userEmail : undefined;
    if (typeof reqEmail === 'string' && reqEmail.includes('@')) {
      targetEmail = reqEmail.trim().toLowerCase();
    } else {
      const userSnap = await getDoc(userRef);
      const uEmail = userSnap.exists() ? (userSnap.data() as any)?.email : undefined;
      if (typeof uEmail === 'string' && uEmail.includes('@')) {
        targetEmail = uEmail.trim().toLowerCase();
      }
    }
  } catch {
    // Server will still resolve from studentUid
  }

  notifyApplicationDecision({
    applicationId: requestId,
    studentUid: uid,
    applicantName: approvedName,
    studentEmail: targetEmail,
    programName: `Display Name Request ("${approvedName}")`,
    decision: 'approved',
    codeOrBadge: approvedName,
    ctaPath: '/dashboard/settings',
  });

  return { success: true };
}

/**
 * Rejects a name request.
 */
export async function rejectNameRequest(
  requestId: string,
  reviewerEmail?: string | null
): Promise<{ success: boolean }> {
  const requestRef = doc(db, 'nameRequests', requestId);
  await updateDoc(requestRef, {
    status: 'rejected',
    reviewedAt: serverTimestamp(),
    reviewedBy: reviewerEmail || 'admin',
  });

  return { success: true };
}
