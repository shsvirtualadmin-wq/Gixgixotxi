import {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  addDoc,
  query,
  where,
  orderBy,
  limit,
  runTransaction,
  serverTimestamp,
} from 'firebase/firestore';
import { db, auth } from '@/lib/firebase';
import type { CosmeticItem } from '@/data/cosmeticsCatalog';
import type { KobanRequest, WalletLedgerEntry } from '@/types';
import { logAdminAction } from './adminService';
import {
  notifyKobanPurchaseRequestSubmitted,
  notifyKobanPurchaseApproved,
  notifyKobanPurchaseRejected,
  notifyKobanReceipt,
} from './emailNotificationService';
import { getPaymentMethodConfig } from '@/constants/branding';

export interface WalletData {
  balance: number;
  owned: string[];
  equipped: {
    effect: string | null;
    frame: string | null;
    nameplate: string | null;
    avatar: string | null;
    banner: string | null;
  };
}

/**
 * Executes a purchase transaction:
 * - Checks wallet balance >= item.priceKobans
 * - Checks item is not already owned
 * - Decrements wallet balance by exactly catalog price
 * - Appends item to owned[]
 * - Appends immutable ledger document in wallets/{uid}/ledger/{entryId}
 */
import { httpsCallable } from 'firebase/functions';
import { functions } from '@/lib/firebase';

export interface CartCheckoutFlaggedItem {
  id: string;
  name: string;
  reason: 'already_owned' | 'unavailable';
}

export interface CartCheckoutPurchasedItem {
  id: string;
  name: string;
  type: CosmeticItem['type'];
  rarity: CosmeticItem['rarity'];
  animated: boolean;
  pricePaid: number;
}

export interface CartCheckoutResult {
  success: boolean;
  checkoutId: string;
  newBalance: number;
  totalPaid: number;
  owned: string[];
  purchasedItems: CartCheckoutPurchasedItem[];
  flaggedItems: CartCheckoutFlaggedItem[];
  error?: string;
}

const inFlightCheckoutKeys = new Set<string>();
const completedCheckoutCache = new Map<string, CartCheckoutResult>();

function sanitizeIdempotencyKey(raw: string): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]/g, '_')
    .slice(0, 64);
  return cleaned || `chk_${Date.now()}`;
}

function resolveServerLiveItemPrice(
  catalogFallbackPrice: number,
  v2StoreData: Record<string, any> | null,
  isSuperAdmin: boolean
): { active: boolean; effectivePrice: number } {
  let effectivePrice = Math.max(0, Math.floor(Number(catalogFallbackPrice) || 0));
  if (!v2StoreData) {
    return { active: true, effectivePrice };
  }

  const isActive = v2StoreData.active !== false && v2StoreData.is_active !== false;
  if (!isActive && !isSuperAdmin) {
    return { active: false, effectivePrice };
  }

  const basePrice =
    typeof v2StoreData.priceKobans === 'number'
      ? Math.max(0, Math.floor(v2StoreData.priceKobans))
      : typeof v2StoreData.price_kobans === 'number'
      ? Math.max(0, Math.floor(v2StoreData.price_kobans))
      : effectivePrice;
  const salePrice =
    typeof v2StoreData.salePriceKobans === 'number'
      ? Math.max(0, Math.floor(v2StoreData.salePriceKobans))
      : typeof v2StoreData.sale_price_kobans === 'number'
      ? Math.max(0, Math.floor(v2StoreData.sale_price_kobans))
      : null;
  const saleEndsRaw = v2StoreData.saleEndsAt ?? v2StoreData.sale_ends_at ?? null;
  let saleStillValid = true;
  if (saleEndsRaw) {
    const endMs =
      typeof saleEndsRaw === 'string'
        ? new Date(saleEndsRaw).getTime()
        : typeof saleEndsRaw?.toMillis === 'function'
        ? saleEndsRaw.toMillis()
        : Number(saleEndsRaw);
    if (Number.isFinite(endMs) && endMs <= Date.now()) {
      saleStillValid = false;
    }
  }
  if (salePrice !== null && salePrice < basePrice && saleStillValid) {
    effectivePrice = salePrice;
  } else {
    effectivePrice = basePrice;
  }

  return { active: true, effectivePrice };
}

/**
 * Executes an atomic multi-item (or single-item) Store checkout transaction:
 * - Never trusts client cart prices: re-fetches live prices and active status from Firestore store_items / storeItems inside the transaction.
 * - Verifies none of the items are already owned or unavailable; if any became owned/unavailable, aborts with zero deduction and returns `flaggedItems`.
 * - Verifies wallet balance >= total server price, deducts total once, grants all items, and writes one immutable ledger entry per item.
 * - Enforces idempotency via `idempotencyKey` so a double-tap or retry cannot charge twice.
 * - Sends ONE itemized receipt email per checkout via Resend.
 */
export async function checkoutStoreCart(params: {
  userId: string;
  items: CosmeticItem[];
  idempotencyKey: string;
  isSuperAdmin?: boolean;
}): Promise<CartCheckoutResult> {
  const { userId, items, isSuperAdmin = false } = params;
  if (!userId) {
    const err = new Error('Please sign in to purchase cosmetics.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = 'UNAUTHENTICATED';
    err.status = 401;
    throw err;
  }

  if (userId.startsWith('guest_')) {
    const err = new Error(
      'Guest accounts cannot purchase items with Kobans. Please create a registered account to use the Boardly Store.'
    ) as Error & { code?: string; status?: number };
    err.code = 'GUEST_FORBIDDEN';
    err.status = 403;
    throw err;
  }

  // Deduplicate items by ID while preserving the order they were added to cart
  const uniqueItems: CosmeticItem[] = [];
  const seenIds = new Set<string>();
  for (const it of items) {
    if (it && it.id && !seenIds.has(it.id)) {
      seenIds.add(it.id);
      uniqueItems.push(it);
    }
  }

  if (uniqueItems.length === 0) {
    const err = new Error('Your cart is empty.') as Error & { code?: string; status?: number };
    err.code = 'EMPTY_CART';
    err.status = 400;
    throw err;
  }

  const safeCheckoutKey = sanitizeIdempotencyKey(params.idempotencyKey);
  const cacheKey = `${userId}:${safeCheckoutKey}`;

  if (completedCheckoutCache.has(cacheKey)) {
    return completedCheckoutCache.get(cacheKey)!;
  }
  if (inFlightCheckoutKeys.has(cacheKey)) {
    const err = new Error('Checkout is already processing. Please wait.') as Error & {
      code?: string;
      status?: number;
    };
    err.code = 'CHECKOUT_IN_PROGRESS';
    err.status = 409;
    throw err;
  }

  inFlightCheckoutKeys.add(cacheKey);

  try {
    const token = await auth.currentUser?.getIdToken().catch(() => null);
    if (!token) {
      const err = new Error(
        'Authentication required to purchase items from the Boardly Store.'
      ) as Error & { code?: string; status?: number };
      err.code = 'UNAUTHENTICATED';
      err.status = 401;
      throw err;
    }

    const requestUrl = '/api/store/purchase';
    const resp = await fetch(requestUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Idempotency-Key': safeCheckoutKey,
      },
      body: JSON.stringify({
        userId,
        idempotencyKey: safeCheckoutKey,
        isSuperAdmin,
        items: uniqueItems.map((it) => ({
          id: it.id,
          name: it.name,
          type: it.type,
          rarity: it.rarity,
          animated: Boolean(it.animated),
          price: Math.max(0, Math.floor(Number(it.priceKobans ?? it.price) || 0)),
          priceKobans: Math.max(0, Math.floor(Number(it.priceKobans ?? it.price) || 0)),
        })),
      }),
    });

    const rawText = await resp.text().catch(() => '');
    let data: Record<string, any> = {};
    try {
      data = rawText ? JSON.parse(rawText) : {};
    } catch {
      data = { rawBody: rawText };
    }

    if (!resp.ok || data?.ok === false) {
      console.error('[kobanService] Store purchase request failed:', {
        status: resp.status,
        url: resp.url || requestUrl,
        body: data,
      });

      const serverFlaggedRaw: Array<{ itemId?: string; id?: string; name: string; reason: string }> =
        Array.isArray(data?.flaggedItems) ? data.flaggedItems : [];
      if (resp.status === 409 && serverFlaggedRaw.length > 0 && uniqueItems.length > 1) {
        const mappedFlagged: CartCheckoutFlaggedItem[] = serverFlaggedRaw.map((f) => ({
          id: String(f.itemId || f.id || ''),
          name: String(f.name || ''),
          reason: f.reason === 'already_owned' ? 'already_owned' : 'unavailable',
        }));
        return {
          success: false,
          checkoutId: safeCheckoutKey,
          newBalance: Number(data.newBalance ?? 0),
          totalPaid: 0,
          owned: Array.isArray(data.owned) ? data.owned : [],
          purchasedItems: [],
          flaggedItems: mappedFlagged,
          error:
            data?.error ||
            'Some items in your cart are already owned or unavailable. Nothing was deducted.',
        };
      }

      const err = new Error(
        data?.error ||
          data?.message ||
          `Store purchase failed (HTTP ${resp.status}). Please try again.`
      ) as Error & { code?: string; status?: number; responseBody?: unknown };
      err.code = data?.code || `HTTP_${resp.status}`;
      err.status = resp.status;
      err.responseBody = data;
      throw err;
    }

    const serverFlaggedRaw: Array<{ itemId?: string; id?: string; name: string; reason: string }> =
      Array.isArray(data.flaggedItems) ? data.flaggedItems : [];
    const mappedFlagged: CartCheckoutFlaggedItem[] = serverFlaggedRaw.map((f) => ({
      id: String(f.itemId || f.id || ''),
      name: String(f.name || ''),
      reason: f.reason === 'already_owned' ? 'already_owned' : 'unavailable',
    }));

    if (mappedFlagged.length > 0 && (!Array.isArray(data.purchasedItems) || data.purchasedItems.length === 0)) {
      const flaggedNames = mappedFlagged
        .map(
          (f) =>
            `"${f.name}" (${f.reason === 'already_owned' ? 'already owned' : 'no longer available'})`
        )
        .join(', ');
      return {
        success: false,
        checkoutId: safeCheckoutKey,
        newBalance: Number(data.newBalance ?? 0),
        totalPaid: 0,
        owned: Array.isArray(data.owned) ? data.owned : [],
        purchasedItems: [],
        flaggedItems: mappedFlagged,
        error: `Some items in your cart could not be purchased and were removed: ${flaggedNames}. Nothing was deducted — please review your updated cart.`,
      };
    }

    const purchasedIds = new Set<string>(
      Array.isArray(data.purchasedItems) ? data.purchasedItems.map(String) : uniqueItems.map((i) => i.id)
    );
    const totalPaid = Number(data.totalDeducted ?? 0);
    const newBalance = Number(data.newBalance ?? 0);
    const balanceBefore = newBalance + totalPaid;

    const purchasedItemsList: CartCheckoutPurchasedItem[] = uniqueItems
      .filter((it) => purchasedIds.has(it.id))
      .map((it) => ({
        id: it.id,
        name: it.name,
        type: it.type,
        rarity: it.rarity,
        animated: Boolean(it.animated),
        pricePaid: isSuperAdmin ? 0 : Math.max(0, Math.floor(Number(it.priceKobans ?? it.price) || 0)),
      }));

    // Update cached profile balance in localStorage so all hooks reflect the new Koban balance immediately
    try {
      if (typeof window !== 'undefined' && window.localStorage) {
        for (const lsKey of [`cached_profile_${userId}`, `boardly_user_profile_${userId}`]) {
          const existingRaw = window.localStorage.getItem(lsKey);
          if (existingRaw) {
            const parsed = JSON.parse(existingRaw);
            parsed.kobans = newBalance;
            parsed.kobanBalance = newBalance;
            if (Array.isArray(data.owned)) {
              parsed.ownedCosmetics = data.owned;
            }
            window.localStorage.setItem(lsKey, JSON.stringify(parsed));
          }
        }
      }
    } catch {
      // Ignore storage error
    }

    const finalResult: CartCheckoutResult = {
      success: true,
      checkoutId: safeCheckoutKey,
      newBalance,
      totalPaid,
      owned: Array.isArray(data.owned) ? data.owned : [],
      purchasedItems: purchasedItemsList,
      flaggedItems: mappedFlagged,
    };

    completedCheckoutCache.set(cacheKey, finalResult);

    if (purchasedItemsList.length > 0) {
      const count = purchasedItemsList.length;
      const reasonLabel =
        count === 1
          ? `Store purchase: ${purchasedItemsList[0].name}`
          : `Store checkout (${count} items)`;

      notifyKobanReceipt({
        recordId: `store_chk_${userId}_${safeCheckoutKey}`,
        studentUid: userId,
        deltaAmount: -totalPaid,
        balanceBefore,
        newBalance,
        transactionId: safeCheckoutKey,
        reason: reasonLabel,
        subType: 'store_purchase',
        itemName: purchasedItemsList.map((i) => i.name).join(', '),
        items: purchasedItemsList.map((i) => ({
          id: i.id,
          name: i.name,
          category: i.type,
          priceKobans: i.pricePaid,
        })),
      });
    }

    return finalResult;
  } catch (err: any) {
    console.error(
      '[kobanService] checkoutStoreCart error:',
      err?.code || 'ERROR',
      `paths=[wallets/${userId}, users/${userId}]`,
      err
    );
    if (err?.code === 'permission-denied') {
      throw new Error(
        'Purchase failed: Missing or insufficient permissions. Please refresh the page and try again.'
      );
    }
    throw err;
  } finally {
    inFlightCheckoutKeys.delete(cacheKey);
  }
}

/**
 * Purchases and unlocks a single cosmetic item using the same atomic transaction engine.
 */
export async function purchaseCosmeticItem(
  userId: string,
  item: CosmeticItem,
  isSuperAdmin = false,
  idempotencyKey?: string
): Promise<{ success: boolean; newBalance: number; owned: string[] }> {
  const key = idempotencyKey || `single_${item.id}_${Date.now()}`;
  const res = await checkoutStoreCart({
    userId,
    items: [item],
    idempotencyKey: key,
    isSuperAdmin,
  });

  if (!res.success) {
    if (res.flaggedItems.length > 0) {
      const f = res.flaggedItems[0];
      if (f.reason === 'already_owned') {
        throw new Error(`You already own "${f.name}".`);
      }
      throw new Error(`"${f.name}" is currently unavailable in the Boardly Store.`);
    }
    throw new Error(res.error || 'Purchase failed. Please try again.');
  }

  return {
    success: true,
    newBalance: res.newBalance,
    owned: res.owned,
  };
}

/**
 * Creates a pending Koban purchase verification request for student.
 * Minimum 500 Kobans (PKR 50), whole multiples of 10.
 */
export async function submitKobanRequest(params: {
  userId: string;
  userEmail?: string;
  userName?: string;
  amount: number;
  transactionId: string;
  paymentMethod: string;
  note?: string;
}): Promise<string> {
  if (!params.userId) throw new Error('Must be signed in to request Kobans');

  const amount = Math.floor(params.amount);
  if (amount < 500) {
    throw new Error('Minimum purchase is 500 Kobans (PKR 50).');
  }
  if (amount % 10 !== 0) {
    throw new Error('Amount must be a whole multiple of 10 Kobans.');
  }
  if (!params.transactionId || params.transactionId.trim().length < 4) {
    throw new Error('Please enter a valid payment Transaction ID / TRX.');
  }

  const pkrAmount = Math.floor(amount / 10);
  const resolvedMethod = getPaymentMethodConfig(params.paymentMethod).displayName;

  const docRef = await addDoc(collection(db, 'kobanRequests'), {
    uid: params.userId,
    userId: params.userId,
    userEmail: params.userEmail || '',
    userName: params.userName || '',
    amount,
    pkrAmount,
    transactionId: params.transactionId.trim(),
    paymentMethod: resolvedMethod,
    note: params.note || '',
    status: 'pending',
    createdAt: serverTimestamp(),
  });

  notifyKobanPurchaseRequestSubmitted({
    requestId: docRef.id,
    studentUid: params.userId,
    studentName: params.userName,
    studentEmail: params.userEmail,
    kobansAmount: amount,
    pkrAmount,
    paymentMethod: resolvedMethod,
    transactionId: params.transactionId.trim(),
    note: params.note,
  });

  return docRef.id;
}

/**
 * Fetches Koban requests for the Admin portal.
 */
export async function fetchKobanRequests(statusFilter = 'all'): Promise<KobanRequest[]> {
  try {
    const colRef = collection(db, 'kobanRequests');
    const q =
      statusFilter !== 'all'
        ? query(colRef, where('status', '==', statusFilter), limit(100))
        : query(colRef, limit(100));

    const snap = await new Promise<Awaited<ReturnType<typeof getDocs>>>((resolve, reject) => {
      const timer = setTimeout(() => {
        const err: any = new Error('Timed out loading Koban requests after 10 seconds');
        err.code = 'DEADLINE_EXCEEDED';
        reject(err);
      }, 10000);
      getDocs(q).then(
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
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as KobanRequest));
    // Sort client-side by createdAt desc
    list.sort((a, b) => {
      const tA = (a.createdAt as { seconds?: number })?.seconds || 0;
      const tB = (b.createdAt as { seconds?: number })?.seconds || 0;
      return tB - tA;
    });
    return list;
  } catch (err) {
    console.error('[kobanService] fetchKobanRequests error:', err);
    return [];
  }
}

/**
 * Superadmin approves a pending Koban request.
 * - Allows modifying approvedAmount (if student sent more or less).
 * - Credits student wallet + appends ledger entry.
 * - Notifies student.
 */
export async function approveKobanRequest(
  superadminEmail: string,
  requestId: string,
  targetUserId: string,
  approvedAmount: number,
  txId?: string
): Promise<void> {
  if (!requestId || !targetUserId) throw new Error('Invalid request or user ID');
  const amount = Math.floor(approvedAmount);
  if (amount <= 0) throw new Error('Approved amount must be greater than zero');

  const walletRef = doc(db, 'wallets', targetUserId);
  const userRef = doc(db, 'users', targetUserId);
  const reqRef = doc(db, 'kobanRequests', requestId);

  const txResult = await runTransaction(db, async (tx) => {
    const [walletSnap, userSnap, reqSnap] = await Promise.all([
      tx.get(walletRef),
      tx.get(userRef),
      tx.get(reqRef),
    ]);

    const walletBalance = walletSnap.exists()
      ? Math.max(0, Math.floor(Number(walletSnap.data().balance) || 0))
      : null;
    const userDocBalance = userSnap.exists()
      ? Math.max(
          0,
          Math.floor(Number(userSnap.data().kobans ?? userSnap.data().kobanBalance) || 0)
        )
      : 0;

    const balanceBefore =
      walletBalance !== null && walletBalance > 0
        ? Math.max(walletBalance, userDocBalance)
        : Math.max(walletBalance ?? 0, userDocBalance);

    const curOwned: string[] =
      walletSnap.exists() && Array.isArray(walletSnap.data().owned)
        ? walletSnap.data().owned
        : [];
    const curEquipped =
      (walletSnap.exists() && walletSnap.data().equipped) || {
        effect: null,
        frame: null,
        nameplate: null,
        avatar: null,
        banner: null,
      };

    const delta = amount;
    const balanceAfter = balanceBefore + delta;

    const reqData = reqSnap.exists() ? reqSnap.data() : {};
    const uData = userSnap.exists() ? userSnap.data() : {};
    const studentName = String(
      reqData.userName || uData.name || uData.displayName || 'Student'
    );
    const studentEmail = String(reqData.userEmail || uData.email || '').trim() || undefined;
    const resolvedTxId = String(txId || reqData.transactionId || requestId).trim();

    // 1. Update request status
    if (reqSnap.exists()) {
      tx.update(reqRef, {
        status: 'approved',
        grantedAmount: delta,
        balanceBefore,
        balanceAfter,
        approvedAt: serverTimestamp(),
        approvedBy: superadminEmail,
      });
    }

    // 2. Credit wallet & sync users/{uid}.kobans
    tx.set(
      walletRef,
      {
        balance: balanceAfter,
        owned: curOwned,
        equipped: curEquipped,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(
      userRef,
      {
        kobans: balanceAfter,
        kobanBalance: balanceAfter,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    // 3. Write ledger with balanceBefore and balanceAfter
    const ledgerRef = doc(
      collection(db, 'wallets', targetUserId, 'ledger'),
      `koban_req_${requestId}`
    );
    tx.set(ledgerRef, {
      id: ledgerRef.id,
      type: 'grant',
      amount: delta,
      balanceBefore,
      balance_before: balanceBefore,
      balanceAfter,
      balance_after: balanceAfter,
      reason: `Koban payment verified (Tx: ${resolvedTxId})`,
      adminEmail: superadminEmail,
      timestamp: serverTimestamp(),
    });

    return {
      balanceBefore,
      delta,
      balanceAfter,
      ledgerId: ledgerRef.id,
      studentName,
      studentEmail,
      resolvedTxId,
    };
  });

  // Create notification for student (deterministic ID prevents duplicates)
  try {
    await setDoc(
      doc(db, 'notifications', `koban_approve_${requestId}`),
      {
        userId: targetUserId,
        type: 'reward',
        title: 'Kobans Credited!',
        message: `Your payment was verified! +${txResult.delta.toLocaleString()} Kobans have been added to your balance (New balance: ${txResult.balanceAfter.toLocaleString()} Kobans). Head over to the Boardly Store to unlock custom frames, nameplates, and aura effects!`,
        link: '/dashboard/rewards',
        read: false,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (nErr) {
    console.warn('[kobanService] Notification error:', nErr);
  }

  await logAdminAction(
    superadminEmail,
    'approve_koban_request',
    {
      requestId,
      targetUserId,
      amount: txResult.delta,
      balanceBefore: txResult.balanceBefore,
      balanceAfter: txResult.balanceAfter,
      txId: txResult.resolvedTxId,
    },
    targetUserId
  );

  // Sanity check before sending email: balance_after must equal balance_before + delta
  if (txResult.balanceAfter !== txResult.balanceBefore + txResult.delta) {
    console.error(
      '[kobanService] approveKobanRequest balance sanity check failed; skipping email:',
      txResult
    );
    return;
  }

  notifyKobanPurchaseApproved({
    requestId,
    studentUid: targetUserId,
    studentName: txResult.studentName,
    studentEmail: txResult.studentEmail,
    kobansAmount: txResult.delta,
    balanceBefore: txResult.balanceBefore,
    newBalance: txResult.balanceAfter,
    transactionId: txResult.resolvedTxId,
    ledgerId: txResult.ledgerId,
    adminEmail: superadminEmail,
  });
}

/**
 * Superadmin rejects a pending Koban request with a clear reason.
 */
export async function rejectKobanRequest(
  superadminEmail: string,
  requestId: string,
  targetUserId: string,
  reason: string
): Promise<void> {
  const reqRef = doc(db, 'kobanRequests', requestId);
  let reqData: Record<string, any> = {};
  try {
    const reqSnap = await getDoc(reqRef);
    if (reqSnap.exists()) {
      reqData = reqSnap.data() as Record<string, any>;
    }
  } catch {
    // Non-fatal; server will still look up targetUserId
  }

  await updateDoc(reqRef, {
    status: 'rejected',
    rejectionReason: reason || 'Transaction could not be verified on mobile banking portal.',
    rejectedAt: serverTimestamp(),
    rejectedBy: superadminEmail,
  });

  // Notify student (deterministic ID prevents duplicates)
  try {
    await setDoc(
      doc(db, 'notifications', `koban_reject_${requestId}`),
      {
        userId: targetUserId,
        type: 'system',
        title: 'Koban Request Update',
        message: `Your Kobans request could not be approved: ${reason || 'Transaction could not be verified.'}`,
        link: '/dashboard/rewards',
        read: false,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (nErr) {
    console.warn('[kobanService] Notification error:', nErr);
  }

  await logAdminAction(
    superadminEmail,
    'reject_koban_request',
    { requestId, targetUserId, reason },
    targetUserId
  );

  notifyKobanPurchaseRejected({
    requestId,
    studentUid: targetUserId,
    studentName: reqData.userName || reqData.studentName || undefined,
    studentEmail: reqData.userEmail || reqData.studentEmail || undefined,
    kobansAmount: Number(reqData.kobansAmount || reqData.amount || 0),
    transactionId: reqData.transactionId ? String(reqData.transactionId) : undefined,
    reason: reason || 'Transaction could not be verified on mobile banking portal.',
    adminEmail: superadminEmail,
  });
}

/**
 * Superadmin manual adjustment: grant or deduct any integer amount.
 * NO CAP: positive whole number checks only, with confirmation dialog.
 */
export async function adminAdjustKobans(
  superadminEmail: string,
  targetUserId: string,
  deltaAmount: number,
  reason: string,
  targetUserEmail?: string
): Promise<{ newBalance: number }> {
  if (!targetUserId) throw new Error('Target user ID is required');
  const delta = Math.floor(deltaAmount);
  if (delta === 0) throw new Error('Adjustment amount cannot be zero');

  const walletRef = doc(db, 'wallets', targetUserId);
  const userRef = doc(db, 'users', targetUserId);

  const txResult = await runTransaction(db, async (tx) => {
    const [snap, userSnap] = await Promise.all([
      tx.get(walletRef),
      tx.get(userRef),
    ]);

    const walletBalance = snap.exists()
      ? Math.max(0, Math.floor(Number(snap.data().balance) || 0))
      : null;
    const userDocBalance = userSnap.exists()
      ? Math.max(
          0,
          Math.floor(Number(userSnap.data().kobans ?? userSnap.data().kobanBalance) || 0)
        )
      : 0;

    const balanceBefore =
      walletBalance !== null && walletBalance > 0
        ? Math.max(walletBalance, userDocBalance)
        : Math.max(walletBalance ?? 0, userDocBalance);

    const curOwned: string[] =
      snap.exists() && Array.isArray(snap.data().owned) ? snap.data().owned : [];
    const curEquipped =
      (snap.exists() && snap.data().equipped) || {
        effect: null,
        frame: null,
        nameplate: null,
        avatar: null,
      };

    const calculated = balanceBefore + delta;
    const balanceAfter = Math.max(0, calculated);
    const actualDelta = balanceAfter - balanceBefore;

    tx.set(
      walletRef,
      {
        balance: balanceAfter,
        owned: curOwned,
        equipped: curEquipped,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(
      userRef,
      {
        kobans: balanceAfter,
        kobanBalance: balanceAfter,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    const ledgerRef = doc(
      collection(db, 'wallets', targetUserId, 'ledger'),
      `admin_adj_${Date.now()}`
    );

    tx.set(ledgerRef, {
      id: ledgerRef.id,
      type: actualDelta >= 0 ? 'grant' : 'deduction',
      amount: actualDelta,
      balanceBefore,
      balance_before: balanceBefore,
      balanceAfter,
      balance_after: balanceAfter,
      reason: reason || (actualDelta >= 0 ? 'Superadmin grant' : 'Superadmin deduction'),
      adminEmail: superadminEmail,
      timestamp: serverTimestamp(),
    });

    return {
      balanceBefore,
      delta: actualDelta,
      balanceAfter,
      ledgerId: ledgerRef.id,
    };
  });

  await logAdminAction(
    superadminEmail,
    'admin_adjust_kobans',
    {
      targetUserId,
      delta: txResult.delta,
      balanceBefore: txResult.balanceBefore,
      newBalance: txResult.balanceAfter,
      reason,
    },
    targetUserId,
    targetUserEmail
  );

  if (txResult.balanceAfter !== txResult.balanceBefore + txResult.delta) {
    console.error(
      '[kobanService] adminAdjustKobans balance sanity check failed; skipping email:',
      txResult
    );
  } else {
    notifyKobanReceipt({
      recordId: txResult.ledgerId,
      studentUid: targetUserId,
      studentEmail: targetUserEmail,
      deltaAmount: txResult.delta,
      balanceBefore: txResult.balanceBefore,
      newBalance: txResult.balanceAfter,
      transactionId: txResult.ledgerId,
      reason: reason || (txResult.delta >= 0 ? 'Superadmin grant' : 'Superadmin deduction'),
      subType: 'admin_grant',
      adminEmail: superadminEmail,
    });
  }

  return { newBalance: txResult.balanceAfter };
}

/**
 * Returns user's ledger entries.
 */
export async function fetchUserLedger(userId: string, maxLimit = 50): Promise<WalletLedgerEntry[]> {
  try {
    const colRef = collection(db, 'wallets', userId, 'ledger');
    const q = query(colRef, limit(maxLimit));
    const snap = await getDocs(q);
    const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as WalletLedgerEntry));
    list.sort((a, b) => {
      const tA = (a.timestamp as { seconds?: number })?.seconds || 0;
      const tB = (b.timestamp as { seconds?: number })?.seconds || 0;
      return tB - tA;
    });
    return list;
  } catch (err) {
    console.error('[kobanService] fetchUserLedger error:', err);
    return [];
  }
}

/**
 * Computes PKT (UTC+5) month key (e.g. "2026_10") and human-readable label ("October 2026").
 */
export function getCurrentPktMonth(): { key: string; label: string } {
  const PKT_OFFSET_MS = 5 * 60 * 60 * 1000;
  const pktDate = new Date(Date.now() + PKT_OFFSET_MS);
  const year = pktDate.getUTCFullYear();
  const month = pktDate.getUTCMonth(); // 0-indexed
  const monthStr = String(month + 1).padStart(2, '0');
  const key = `${year}-${monthStr}`;

  const monthNames = [
    'January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December',
  ];
  const label = `${monthNames[month]} ${year}`;

  return { key, label };
}

export const CAPTAIN_MONTHLY_GRANT_CAP = 5000;

export interface CaptainGrantHistoryItem {
  id: string;
  captainUid: string;
  captainName?: string;
  monthKey: string;
  amount: number;
  reason: string;
  grantedBy?: string;
  createdAt: number;
}

export interface CaptainGrantSummary {
  captainUid: string;
  monthKey: string;
  monthLabel: string;
  monthlyCap: number;
  usedThisMonth: number;
  remainingThisMonth: number;
  totalLifetime: number;
  history: CaptainGrantHistoryItem[];
}

/** Normalize the read API's historical snake_case rows without relabeling months. */
export function normalizeCaptainGrantHistoryRow(row: Record<string, unknown>): CaptainGrantHistoryItem | null {
  const id = String(row.id || '').trim();
  const captainUid = String(row.captainUid ?? row.captain_uid ?? '').trim();
  const monthKey = String(row.monthKey ?? row.month_key ?? '').replace('_', '-');
  const createdAt = Number(row.createdAt ?? row.created_at);
  const amount = Number(row.amount);
  if (!id || !captainUid || !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) ||
      !Number.isSafeInteger(amount) || amount <= 0 ||
      !Number.isFinite(createdAt) || createdAt <= 0) return null;

  const captainName = String(row.captainName ?? row.captain_name ?? '').trim();
  const grantedBy = String(row.grantedBy ?? row.granted_by ?? '').trim();
  return {
    id, captainUid, monthKey, createdAt, amount,
    captainName: captainName || undefined,
    grantedBy: grantedBy || undefined,
    reason: String(row.reason || 'Examiner Quiz Grant'),
  };
}

/** Obtain the server's complete totals; show only the latest history records. */
export async function fetchCaptainGrantSummary(captainUid: string): Promise<CaptainGrantSummary> {
  const token = await auth.currentUser?.getIdToken();
  if (!token) throw new Error('Sign in to view your Examiner rewards.');
  const resp = await fetch(
    `/api/admin/captain-grants?captainUid=${encodeURIComponent(captainUid)}`,
    { headers: { Authorization: `Bearer ${token}` }, cache: 'no-store' }
  );
  const data = await resp.json().catch(() => null);
  const isCount = (value: unknown): value is number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  const monthKey = String(data?.monthKey ?? '').replace('_', '-');
  if (!resp.ok || !data?.ok || data.captainUid !== captainUid ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(monthKey) || !Array.isArray(data.history) ||
      !isCount(data.monthlyCap) || !isCount(data.usedThisMonth) ||
      !isCount(data.remainingThisMonth) || !isCount(data.totalLifetime)) {
    throw new Error('Examiner reward details are temporarily unavailable.');
  }

  const historyById = new Map<string, CaptainGrantHistoryItem>();
  for (const row of data.history) {
    if (!row || typeof row !== 'object') continue;
    const item = normalizeCaptainGrantHistoryRow(row);
    if (item?.captainUid === captainUid) historyById.set(item.id, item);
  }

  // Display legacy wallet receipts, but never use a bounded legacy list to guess
  // the aggregate or change the server's remaining allowance.
  try {
    const ledger = await getDocs(query(
      collection(db, 'wallets', captainUid, 'ledger'), orderBy('timestamp', 'desc'), limit(100)
    ));
    for (const receipt of ledger.docs) {
      const entry = { ...receipt.data(), id: receipt.id } as WalletLedgerEntry;
      if (entry.type !== 'captain_allotment' || historyById.has(entry.id)) continue;
      const timestamp = entry.timestamp;
      const createdAt = typeof timestamp === 'string' ? Date.parse(timestamp)
        : timestamp && typeof timestamp === 'object' && 'seconds' in timestamp ? Number(timestamp.seconds) * 1000
        : NaN;
      if (!Number.isFinite(createdAt) || createdAt <= 0) continue;
      const entryMonth = String(entry.monthKey ||
        new Date(createdAt + 5 * 60 * 60 * 1000).toISOString().slice(0, 7)).replace('_', '-');
      const historicalFullMonthReceipt =
        entry.id === `captain_allotment_${captainUid}_${entryMonth}` ||
        entry.id === `captain_allotment_${captainUid}_${entryMonth.replace('-', '_')}`;
      if (historicalFullMonthReceipt && Array.from(historyById.values()).some(
        (row) => row.monthKey === entryMonth && row.amount === Number(entry.amount) &&
          Math.abs(row.createdAt - createdAt) < 120_000
      )) continue;
      const item = normalizeCaptainGrantHistoryRow({
        ...entry, captainUid, monthKey: entryMonth, createdAt, grantedBy: entry.adminEmail,
      });
      if (item) historyById.set(item.id, item);
    }
  } catch {
    // Optional legacy history cannot invalidate the authoritative balance and cap.
  }

  return {
    captainUid,
    monthKey,
    monthLabel: String(data.monthLabel || monthKey),
    monthlyCap: data.monthlyCap,
    usedThisMonth: data.usedThisMonth,
    remainingThisMonth: data.remainingThisMonth,
    totalLifetime: data.totalLifetime,
    history: Array.from(historyById.values()).sort((a, b) => b.createdAt - a.createdAt || b.id.localeCompare(a.id)),
  };
}

/**
 * Checks whether an approved Nakama Captain has already reached their 5,000 Kobans
 * monthly grant cap for the current PKT month.
 */
export async function getCaptainAllotmentStatus(captainUid: string): Promise<{
  granted: boolean;
  date: Date | null;
  monthKey: string;
  monthLabel: string;
  usedThisMonth?: number;
  remainingThisMonth?: number;
}> {
  const { key: monthKey, label: monthLabel } = getCurrentPktMonth();
  const docId = `captain_allotment_${captainUid}_${monthKey}`;
  const ledgerDocRef = doc(db, 'wallets', captainUid, 'ledger', docId);

  try {
    const snap = await getDoc(ledgerDocRef);
    if (snap.exists()) {
      const data = snap.data();
      const amt = Math.max(0, Math.floor(Number(data.amount) || CAPTAIN_MONTHLY_GRANT_CAP));
      const sec = (data.timestamp as { seconds?: number })?.seconds;
      const date = sec ? new Date(sec * 1000) : new Date();
      return {
        granted: amt >= CAPTAIN_MONTHLY_GRANT_CAP,
        date,
        monthKey,
        monthLabel,
        usedThisMonth: amt,
        remainingThisMonth: Math.max(0, CAPTAIN_MONTHLY_GRANT_CAP - amt),
      };
    }

    // Fallback check for underscore format if previously created
    const altDocId = `captain_allotment_${captainUid}_${monthKey.replace('-', '_')}`;
    if (altDocId !== docId) {
      const altSnap = await getDoc(doc(db, 'wallets', captainUid, 'ledger', altDocId));
      if (altSnap.exists()) {
        const data = altSnap.data();
        const amt = Math.max(0, Math.floor(Number(data.amount) || CAPTAIN_MONTHLY_GRANT_CAP));
        const sec = (data.timestamp as { seconds?: number })?.seconds;
        const date = sec ? new Date(sec * 1000) : new Date();
        return {
          granted: amt >= CAPTAIN_MONTHLY_GRANT_CAP,
          date,
          monthKey,
          monthLabel,
          usedThisMonth: amt,
          remainingThisMonth: Math.max(0, CAPTAIN_MONTHLY_GRANT_CAP - amt),
        };
      }
    }

    // Also inspect partial grants in the ledger for this month
    const ledger = await fetchUserLedger(captainUid, 50);
    const monthEntries = ledger.filter(
      (e) =>
        e.type === 'captain_allotment' &&
        String((e as any).monthKey || '').replace('_', '-') === monthKey
    );
    if (monthEntries.length > 0) {
      const used = monthEntries.reduce((sum, e) => sum + Math.max(0, Math.floor(Number(e.amount) || 0)), 0);
      const sec = (monthEntries[0].timestamp as { seconds?: number })?.seconds;
      const date = sec ? new Date(sec * 1000) : new Date();
      return {
        granted: used >= CAPTAIN_MONTHLY_GRANT_CAP,
        date,
        monthKey,
        monthLabel,
        usedThisMonth: used,
        remainingThisMonth: Math.max(0, CAPTAIN_MONTHLY_GRANT_CAP - used),
      };
    }
  } catch (err) {
    console.warn('[kobanService] getCaptainAllotmentStatus error:', err);
  }

  return {
    granted: false,
    date: null,
    monthKey,
    monthLabel,
    usedThisMonth: 0,
    remainingThisMonth: CAPTAIN_MONTHLY_GRANT_CAP,
  };
}

/**
 * Grants Kobans to an approved Nakama Captain for the current PKT month.
 * Enforces the 5,000 Kobans/month cap strictly SERVER-SIDE via /api/admin/captain-grants
 * before crediting the Firestore wallet. Supports full (5,000) or partial grants up to the cap.
 */
const CAPTAIN_ELIGIBLE_ROLES = new Set(['captain', 'nakama_captain', 'ambassador']);
const ADMIN_EXCLUDED_ROLES = new Set(['admin', 'superadmin', 'super_admin']);
const ADMIN_EXCLUDED_EMAILS = new Set(['shsvirtualadmin@gmail.com', 'support@boardly.cfd']);

async function logAndNotifyMissingOrInvalidCaptain(params: {
  superadminEmail: string;
  captainUid: string;
  reason: string;
}): Promise<void> {
  console.error('[kobanService] Captain allotment skipped — invalid recipient:', params);
  try {
    const adminUid = auth.currentUser?.uid;
    if (adminUid) {
      await setDoc(
        doc(db, 'notifications', `captain_grant_error_${Date.now()}`),
        {
          userId: adminUid,
          type: 'system',
          title: 'Captain Allotment Skipped',
          message: `Skipped Examiner allotment for "${params.captainUid || 'missing UID'}": ${params.reason}`,
          link: '/admin/captains',
          read: false,
          createdAt: serverTimestamp(),
        },
        { merge: true }
      );
    }
  } catch (err) {
    console.warn('[kobanService] Could not record admin error notification:', err);
  }
}

export async function grantCaptainMonthlyAllotment(
  superadminEmail: string,
  captainUid: string,
  captainName: string,
  captainEmail?: string,
  amount: number = CAPTAIN_MONTHLY_GRANT_CAP,
  reason?: string
): Promise<{ success: boolean; newBalance: number; usedThisMonth: number; remainingThisMonth: number }> {
  const safeCaptainUid = String(captainUid || '').trim();
  const safeAmount = Math.floor(Number(amount));
  if (!Number.isFinite(safeAmount) || safeAmount < 1 || safeAmount > CAPTAIN_MONTHLY_GRANT_CAP) {
    throw new Error(`Grant amount must be between 1 and ${CAPTAIN_MONTHLY_GRANT_CAP.toLocaleString()} Kobans.`);
  }

  // 0. Strict pre-grant verification: never fall back to logged-in user, admin, or non-captain
  if (!safeCaptainUid) {
    const msg = 'No Examiner user ID was provided. Grant skipped.';
    await logAndNotifyMissingOrInvalidCaptain({ superadminEmail, captainUid: '', reason: msg });
    throw new Error(msg);
  }
  if (auth.currentUser?.uid && safeCaptainUid === auth.currentUser.uid) {
    const msg = 'Cannot credit an Examiner allotment to the logged-in admin account.';
    await logAndNotifyMissingOrInvalidCaptain({ superadminEmail, captainUid: safeCaptainUid, reason: msg });
    throw new Error(msg);
  }

  const preCheckSnap = await getDoc(doc(db, 'users', safeCaptainUid));
  if (!preCheckSnap.exists()) {
    const msg = `Assigned Examiner account (${safeCaptainUid}) was not found.`;
    await logAndNotifyMissingOrInvalidCaptain({ superadminEmail, captainUid: safeCaptainUid, reason: msg });
    throw new Error(msg);
  }
  const preUserData = preCheckSnap.data() as Record<string, unknown>;
  const preRole = String(preUserData.role || '').trim().toLowerCase();
  const preEmail = String(preUserData.email || '').trim().toLowerCase();
  const isTargetAdmin =
    ADMIN_EXCLUDED_ROLES.has(preRole) ||
    preUserData.isAdmin === true ||
    preUserData.isSuperAdmin === true ||
    preUserData.superAdmin === true ||
    ADMIN_EXCLUDED_EMAILS.has(preEmail);

  if (isTargetAdmin) {
    const msg = `Blocked misdirected captain grant: target account (${preEmail || safeCaptainUid}) is an admin account.`;
    await logAndNotifyMissingOrInvalidCaptain({ superadminEmail, captainUid: safeCaptainUid, reason: msg });
    throw new Error(msg);
  }
  if (!CAPTAIN_ELIGIBLE_ROLES.has(preRole)) {
    const msg = `Recipient (${preEmail || safeCaptainUid}) does not hold the Examiner role (current role: "${preRole || 'student'}").`;
    await logAndNotifyMissingOrInvalidCaptain({ superadminEmail, captainUid: safeCaptainUid, reason: msg });
    throw new Error(msg);
  }

  // Resolve verified captain name & email strictly from the recipient's live user doc (never admin email)
  const verifiedCaptainEmail =
    preEmail && !ADMIN_EXCLUDED_EMAILS.has(preEmail)
      ? preEmail
      : captainEmail && !ADMIN_EXCLUDED_EMAILS.has(captainEmail.trim().toLowerCase())
      ? captainEmail.trim().toLowerCase()
      : '';
  const verifiedCaptainName =
    String(preUserData.displayName || preUserData.name || captainName || 'Examiner').trim();

  const { key: monthKey, label: monthLabel } = getCurrentPktMonth();
  const resolvedReason =
    (reason && reason.trim()) || `Examiner Live Quiz Grant (${monthLabel})`;

  // 1. SERVER-SIDE ENFORCEMENT of the 5,000 Kobans/month cap & captain role guard
  let serverGrantId = '';
  let serverUsed = safeAmount;
  let serverRemaining = Math.max(0, CAPTAIN_MONTHLY_GRANT_CAP - safeAmount);
  const token = await auth.currentUser?.getIdToken().catch(() => null);
  if (!token) {
    throw new Error('Authentication required to issue Captain Koban grants.');
  }

  const resp = await fetch('/api/admin/captain-grants', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({
      captainUid: safeCaptainUid,
      captainName: verifiedCaptainName,
      captainEmail: verifiedCaptainEmail,
      amount: safeAmount,
      monthKey,
      reason: resolvedReason,
    }),
  });
  const serverData = await resp.json().catch(() => ({}));
  if (!resp.ok || serverData?.ok === false) {
    throw new Error(
      serverData?.error ||
        `Server rejected Captain grant (HTTP ${resp.status}). Monthly cap is ${CAPTAIN_MONTHLY_GRANT_CAP.toLocaleString()} Kobans.`
    );
  }
  serverGrantId = String(serverData?.grant?.id || '');
  serverUsed = Number(serverData?.usedThisMonth ?? safeAmount);
  serverRemaining = Number(
    serverData?.remainingThisMonth ?? Math.max(0, CAPTAIN_MONTHLY_GRANT_CAP - serverUsed)
  );

  const isFullMonthly = safeAmount === CAPTAIN_MONTHLY_GRANT_CAP && serverUsed === CAPTAIN_MONTHLY_GRANT_CAP;
  const docId = isFullMonthly
    ? `captain_allotment_${safeCaptainUid}_${monthKey}`
    : serverGrantId || `captain_grant_${safeCaptainUid}_${monthKey}_${Date.now()}`;
  const ledgerDocRef = doc(db, 'wallets', safeCaptainUid, 'ledger', docId);
  const walletRef = doc(db, 'wallets', safeCaptainUid);
  const userRef = doc(db, 'users', safeCaptainUid);

  const txResult = await runTransaction(db, async (tx) => {
    // 2. Idempotency check on ledger doc
    const ledgerSnap = await tx.get(ledgerDocRef);
    if (ledgerSnap.exists()) {
      throw new Error(`Captain grant for ${monthLabel} has already been recorded.`);
    }

    // 3. Fetch current wallet & user and re-confirm captain role atomically before crediting
    const [walletSnap, userSnap] = await Promise.all([
      tx.get(walletRef),
      tx.get(userRef),
    ]);

    if (!userSnap.exists()) {
      throw new Error('Captain profile no longer exists; grant aborted.');
    }
    const txUserData = userSnap.data() as Record<string, unknown>;
    const txRole = String(txUserData.role || '').trim().toLowerCase();
    const txEmail = String(txUserData.email || '').trim().toLowerCase();
    if (
      ADMIN_EXCLUDED_ROLES.has(txRole) ||
      txUserData.isAdmin === true ||
      txUserData.isSuperAdmin === true ||
      txUserData.superAdmin === true ||
      ADMIN_EXCLUDED_EMAILS.has(txEmail) ||
      !CAPTAIN_ELIGIBLE_ROLES.has(txRole)
    ) {
      throw new Error('Recipient failed atomic Examiner role verification; grant aborted.');
    }

    const walletBalance = walletSnap.exists()
      ? Math.max(0, Math.floor(Number(walletSnap.data().balance) || 0))
      : null;
    const userDocBalance = Math.max(
      0,
      Math.floor(Number(txUserData.kobans ?? txUserData.kobanBalance) || 0)
    );

    const balanceBefore =
      walletBalance !== null && walletBalance > 0
        ? Math.max(walletBalance, userDocBalance)
        : Math.max(walletBalance ?? 0, userDocBalance);

    const curOwned: string[] =
      walletSnap.exists() && Array.isArray(walletSnap.data().owned)
        ? walletSnap.data().owned
        : [];
    const curEquipped =
      (walletSnap.exists() && walletSnap.data().equipped) || {
        effect: null,
        frame: null,
        nameplate: null,
        avatar: null,
      };

    const delta = safeAmount;
    const balanceAfter = balanceBefore + delta;

    // 4. Update wallet & sync users/{uid}.kobans
    tx.set(
      walletRef,
      {
        balance: balanceAfter,
        owned: curOwned,
        equipped: curEquipped,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    tx.set(
      userRef,
      {
        kobans: balanceAfter,
        kobanBalance: balanceAfter,
        updatedAt: serverTimestamp(),
      },
      { merge: true }
    );

    // 5. Create ledger entry
    tx.set(ledgerDocRef, {
      id: docId,
      type: 'captain_allotment',
      amount: delta,
      balanceBefore,
      balance_before: balanceBefore,
      balanceAfter,
      balance_after: balanceAfter,
      monthKey,
      reason: resolvedReason,
      adminEmail: superadminEmail,
      timestamp: serverTimestamp(),
    });

    return {
      balanceBefore,
      delta,
      balanceAfter,
      ledgerId: docId,
    };
  });

  // Notify captain
  try {
    await setDoc(
      doc(db, 'notifications', `captain_grant_${docId}`),
      {
        userId: safeCaptainUid,
        type: 'reward',
        title: 'Examiner Koban Grant!',
        message: `You received +${txResult.delta.toLocaleString()} Kobans for ${monthLabel} (${serverUsed.toLocaleString()} / ${CAPTAIN_MONTHLY_GRANT_CAP.toLocaleString()} monthly cap used). Thank you for hosting live quizzes on Boardly Arena!`,
        link: '/dashboard/captain',
        read: false,
        createdAt: serverTimestamp(),
      },
      { merge: true }
    );
  } catch (nErr) {
    console.warn('[kobanService] Captain notification error:', nErr);
  }

  await logAdminAction(
    superadminEmail,
    'grant_captain_monthly_allotment',
    {
      captainUid: safeCaptainUid,
      captainName: verifiedCaptainName,
      monthKey,
      amount: txResult.delta,
      usedThisMonth: serverUsed,
      remainingThisMonth: serverRemaining,
      balanceBefore: txResult.balanceBefore,
      balanceAfter: txResult.balanceAfter,
    },
    safeCaptainUid,
    verifiedCaptainEmail
  );

  if (txResult.balanceAfter !== txResult.balanceBefore + txResult.delta) {
    console.error(
      '[kobanService] grantCaptainMonthlyAllotment balance sanity check failed; skipping email:',
      txResult
    );
  } else if (verifiedCaptainEmail) {
    // Send the Koban receipt strictly to the Nakama Captain who actually received the Kobans
    notifyKobanReceipt({
      recordId: docId,
      studentUid: safeCaptainUid,
      studentName: verifiedCaptainName,
      studentEmail: verifiedCaptainEmail,
      deltaAmount: txResult.delta,
      balanceBefore: txResult.balanceBefore,
      newBalance: txResult.balanceAfter,
      transactionId: docId,
      reason: resolvedReason,
      subType: 'captain_allotment',
      adminEmail: superadminEmail,
    });
  }

  return {
    success: true,
    newBalance: txResult.balanceAfter,
    usedThisMonth: serverUsed,
    remainingThisMonth: serverRemaining,
  };
}

/**
 * Grants remaining monthly Kobans (up to 5,000 Kobans/month cap) to ALL approved Captains.
 */
export async function grantAllCaptainsMonthlyAllotment(
  superadminEmail: string,
  captains: Array<{ captainUid: string; captainName: string; captainEmail?: string }>
): Promise<{ grantedCount: number; skippedCount: number }> {
  let grantedCount = 0;
  let skippedCount = 0;

  for (const captain of captains) {
    try {
      const status = await getCaptainAllotmentStatus(captain.captainUid);
      const remaining = status.remainingThisMonth ?? (status.granted ? 0 : CAPTAIN_MONTHLY_GRANT_CAP);
      if (!status.granted && remaining > 0) {
        await grantCaptainMonthlyAllotment(
          superadminEmail,
          captain.captainUid,
          captain.captainName,
          captain.captainEmail,
          remaining
        );
        grantedCount++;
      } else {
        skippedCount++;
      }
    } catch (err) {
      console.warn(`[kobanService] Error granting allotment to ${captain.captainName}:`, err);
      skippedCount++;
    }
  }

  await logAdminAction(
    superadminEmail,
    'grant_all_captains_monthly_allotment',
    { totalCaptains: captains.length, grantedCount, skippedCount }
  );

  return { grantedCount, skippedCount };
}
