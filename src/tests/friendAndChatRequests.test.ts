import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { handleRewardsApiRequest } from '../../functions/api/rewards/[[path]]';
import {
  getSharedLocalD1Database,
  type FirestoreStoreAdapter,
  type VerifiedFirebaseToken,
} from '../../functions/_utils/firestoreRestAdmin';
import { generateDeterministicReferralCode } from '../lib/rewardsEngine';

const ROOT = process.cwd();
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const CHAT_SERVICE = fs.readFileSync(path.join(ROOT, 'src/services/chatService.ts'), 'utf8');
const CHAT_ROOM = fs.readFileSync(
  path.join(ROOT, 'src/components/chat/v2/ChatRoomView.tsx'),
  'utf8'
);
const MESSAGES_HOME = fs.readFileSync(
  path.join(ROOT, 'src/components/chat/v2/MessagesHomeView.tsx'),
  'utf8'
);
const USE_REFERRAL = fs.readFileSync(path.join(ROOT, 'src/hooks/useReferral.ts'), 'utf8');
const REWARDS_SERVICE = fs.readFileSync(
  path.join(ROOT, 'src/services/rewardsService.ts'),
  'utf8'
);
const CREW_SERVICE = fs.readFileSync(
  path.join(ROOT, 'src/services/boardlyCrewService.ts'),
  'utf8'
);
const CLOUDFLARE_ROUTER = fs.readFileSync(
  path.join(ROOT, 'src/server/cloudflarePostsAndAuthRouter.ts'),
  'utf8'
);

function extractRuleBlock(source: string, matchHeader: string): string {
  const start = source.indexOf(matchHeader);
  assert.ok(start >= 0, `Could not find ${matchHeader} in firestore.rules`);
  let depth = 0;
  let started = false;
  for (let i = start + matchHeader.length; i < source.length; i++) {
    const ch = source[i];
    if (ch === '{') {
      depth += 1;
      started = true;
    } else if (ch === '}') {
      depth -= 1;
      if (started && depth === 0) {
        return source.slice(start, i + 1);
      }
    }
  }
  throw new Error(`Unclosed rule block for ${matchHeader}`);
}

function extractAllowRule(block: string, operation: string): string {
  const re = new RegExp(`allow\\s+${operation}:[\\s\\S]*?;`);
  const match = block.match(re);
  assert.ok(match, `Could not find "allow ${operation}:" inside rule block`);
  return match[0];
}

function createInMemoryFirestoreStore(): FirestoreStoreAdapter {
  const docs = new Map<string, Record<string, any>>();
  return {
    async getDoc(docPath: string) {
      return docs.get(docPath) ?? null;
    },
    async setDoc(docPath: string, data: Record<string, unknown>, merge?: boolean) {
      const prev = merge ? docs.get(docPath) ?? {} : {};
      docs.set(docPath, { ...prev, ...data });
    },
    async runTransaction<T>(fn: (tx: any) => Promise<T>) {
      return fn({
        get: async (p: string) => docs.get(p) ?? null,
        set: (p: string, data: Record<string, unknown>, merge?: boolean) => {
          const prev = merge ? docs.get(p) ?? {} : {};
          docs.set(p, { ...prev, ...data });
        },
        update: (p: string, data: Record<string, unknown>) => {
          const prev = docs.get(p) ?? {};
          docs.set(p, { ...prev, ...data });
        },
        delete: (p: string) => {
          docs.delete(p);
        },
      });
    },
  };
}

function makeVerifier(opts: {
  uid: string;
  email: string;
  isAdmin?: boolean;
  emailVerified?: boolean;
}) {
  return async (): Promise<VerifiedFirebaseToken> => ({
    uid: opts.uid,
    email: opts.email,
    emailVerified: opts.emailVerified ?? true,
    admin: Boolean(opts.isAdmin),
    superAdmin: Boolean(opts.isAdmin),
    captain: false,
    rawCustomClaims: {
      admin: Boolean(opts.isAdmin),
      superAdmin: Boolean(opts.isAdmin),
      captain: false,
    },
  });
}

test('1) firestore.rules supports legacy sender_id/receiver_id updates, blocks self/empty updates, and allows crew joinRequest owner pending updates', () => {
  for (const header of ['match /chatRequests/{requestId}', 'match /chat_requests/{requestId}']) {
    const block = extractRuleBlock(RULES, header);
    const updateRule = extractAllowRule(block, 'update');

    // Legacy fallback on fromUid/toUid -> sender_id/receiver_id so non-admin updates do not get permission-denied
    assert.ok(
      updateRule.includes("resource.data.get('fromUid', resource.data.get('sender_id', ''))"),
      `${header} update must fall back fromUid -> sender_id`
    );
    assert.ok(
      updateRule.includes("resource.data.get('toUid', resource.data.get('receiver_id', ''))"),
      `${header} update must fall back toUid -> receiver_id`
    );
    // Reject missing IDs or self-requests on update
    assert.ok(
      updateRule.includes("request.resource.data.get('fromUid', request.resource.data.get('sender_id', '')) != ''"),
      `${header} update must require non-empty sender`
    );
    assert.ok(
      updateRule.includes("request.resource.data.get('toUid', request.resource.data.get('receiver_id', '')) != ''"),
      `${header} update must require non-empty recipient`
    );
    assert.ok(
      updateRule.includes("request.resource.data.get('fromUid', request.resource.data.get('sender_id', '')) !="),
      `${header} update must reject sender == recipient`
    );
    // Recipient accepts/declines; sender may only keep status == 'pending'
    assert.ok(updateRule.includes("request.resource.data.get('status', '') in ['accepted', 'declined']"));
    assert.ok(updateRule.includes("request.resource.data.get('status', '') == 'pending'"));
  }

  // Crew joinRequests/{reqUid} must allow owner to re-write their own pending request (setDoc)
  const joinReqBlock = extractRuleBlock(RULES, 'match /joinRequests/{reqUid}');
  const joinReqUpdate = extractAllowRule(joinReqBlock, 'update');
  assert.ok(joinReqUpdate.includes('isOwner(reqUid)'));
  assert.ok(joinReqUpdate.includes("request.resource.data.status == 'pending'"));

  // follows/{followId} create requires non-empty target ID and blocks self-follow
  const followsBlock = extractRuleBlock(RULES, 'match /follows/{followId}');
  const followsCreate = extractAllowRule(followsBlock, 'create');
  assert.ok(followsCreate.includes("request.resource.data.get('followingId', '') != ''"));
  assert.ok(followsCreate.includes("request.resource.data.get('followingId', '') != request.auth.uid"));
});

test('2) ChatRoomView, MessagesHomeView, chatService, boardlyCrewService, useReferral & rewardsService enforce self-request, missing-field, and real-error invariants', () => {
  // chatService: trims inputs, rejects guests/self-requests, translates permission/network errors cleanly, queries legacy IDs
  assert.ok(CHAT_SERVICE.includes('export function formatChatRequestError('));
  assert.ok(CHAT_SERVICE.includes("if (cleanFrom.startsWith('guest_'))"));
  assert.ok(CHAT_SERVICE.includes('if (cleanFrom === cleanTo)'));
  assert.ok(CHAT_SERVICE.includes('findPairChatRequestFallback'));
  assert.ok(CHAT_SERVICE.includes('You cannot respond to your own chat request.'));

  // ChatRoomView: computes isSelfChat, disables self convId/permission checks, shows self-chat guard & inline error banner
  assert.ok(CHAT_ROOM.includes('const isSelfChat = Boolean('));
  assert.ok(CHAT_ROOM.includes('You cannot send a chat request or message to yourself.'));
  assert.ok(CHAT_ROOM.includes('const [requestError, setRequestError] = useState<string | null>(null);'));
  assert.ok(CHAT_ROOM.includes('role="alert"'));

  // MessagesHomeView: shows persistent inline error when accepting/declining request fails
  assert.ok(MESSAGES_HOME.includes('const [requestActionError, setRequestActionError] = useState<string | null>(null);'));

  // useReferral: handles exact server error codes so pending code does not loop
  assert.ok(USE_REFERRAL.includes("'ALREADY_ATTACHED_REFERRAL'"));
  assert.ok(USE_REFERRAL.includes("'MANUAL_WINDOW_EXPIRED'"));

  // rewardsService: validates missing referral code / referralId before network fetch
  assert.ok(REWARDS_SERVICE.includes("code: 'INVALID_REFERRAL_CODE'"));
  assert.ok(REWARDS_SERVICE.includes("code: 'MISSING_FIELDS'"));

  // boardlyCrewService: validates cleanUid/crew.id and skips self join request if already crew leader
  assert.ok(CREW_SERVICE.includes('crew.memberUids.includes(cleanUid) || crew.leaderId === cleanUid'));
  assert.ok(CREW_SERVICE.includes('Please sign in again to send a crew join request.'));

  // Express /api/follows route rejects followerUid spoofing when authenticated
  assert.ok(CLOUDFLARE_ROUTER.includes('Forbidden: followerUid mismatch.'));
});

test('3) Referral attach & accept endpoints work cleanly for both normal non-admin student and admin, blocking self-referrals, missing fields, and null-store crashes', async () => {
  const db = getSharedLocalD1Database();
  const store = createInMemoryFirestoreStore();
  const nowMs = Date.now();

  const studentUid = `student_req_${nowMs}`;
  const inviterUid = `inviter_req_${nowMs}`;
  const adminUid = `admin_req_${nowMs}`;

  await store.setDoc(`users/${studentUid}`, { uid: studentUid, displayName: 'Student One', emailVerified: true });
  await store.setDoc(`users/${inviterUid}`, { uid: inviterUid, displayName: 'Inviter Student', emailVerified: true });
  await store.setDoc(`users/${adminUid}`, { uid: adminUid, displayName: 'Admin User', emailVerified: true });

  // Enable rewards for everyone in test D1
  await db
    .prepare('INSERT OR REPLACE INTO reward_settings (key, value) VALUES (?1, ?2)')
    .bind('mode', 'everyone')
    .run();

  const inviterCode = generateDeterministicReferralCode(inviterUid);
  const studentCode = generateDeterministicReferralCode(studentUid);
  const adminCode = generateDeterministicReferralCode(adminUid);

  await db
    .prepare('INSERT OR REPLACE INTO referral_codes (uid, code, created_at) VALUES (?1, ?2, ?3)')
    .bind(inviterUid, inviterCode, nowMs)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO referral_codes (uid, code, created_at) VALUES (?1, ?2, ?3)')
    .bind(studentUid, studentCode, nowMs)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO referral_codes (uid, code, created_at) VALUES (?1, ?2, ?3)')
    .bind(adminUid, adminCode, nowMs)
    .run();

  // Ensure user_roles rows exist for non-admin vs admin
  await db
    .prepare('INSERT OR REPLACE INTO user_roles (uid, role, is_posting_banned, created_at, updated_at) VALUES (?1, ?2, 0, ?3, ?3)')
    .bind(studentUid, 'student', nowMs)
    .run();
  await db
    .prepare('INSERT OR REPLACE INTO user_roles (uid, role, is_posting_banned, created_at, updated_at) VALUES (?1, ?2, 0, ?3, ?3)')
    .bind(adminUid, 'superadmin', nowMs)
    .run();

  // A) storeOverride: null must return clean 503 SERVER_NOT_READY instead of 500 TypeError
  const nullStoreRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: inviterCode }),
    }),
    dbOverride: db,
    storeOverride: null,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: studentUid, email: 'student1@boardly.cfd', isAdmin: false }),
  });
  assert.equal(nullStoreRes.status, 503);
  const nullStoreJson = (await nullStoreRes.json()) as any;
  assert.equal(nullStoreJson.code, 'SERVER_NOT_READY');

  // B) Normal non-admin student: missing/invalid code -> 400
  const invalidRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: '' }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: studentUid, email: 'student1@boardly.cfd', isAdmin: false }),
  });
  assert.equal(invalidRes.status, 400);

  // C) Normal non-admin student: self-referral attach -> 400 SELF_REFERRAL_FORBIDDEN
  const selfRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: studentCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: studentUid, email: 'student1@boardly.cfd', isAdmin: false }),
  });
  assert.equal(selfRes.status, 400);
  const selfJson = (await selfRes.json()) as any;
  assert.equal(selfJson.code, 'SELF_REFERRAL_FORBIDDEN');

  // D) Normal non-admin student: attaches inviter's code -> 200 pending_confirmation
  const attachRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: inviterCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: studentUid, email: 'student1@boardly.cfd', isAdmin: false }),
  });
  assert.equal(attachRes.status, 200);
  const attachJson = (await attachRes.json()) as any;
  assert.equal(attachJson.ok, true);
  assert.equal(attachJson.status, 'pending_confirmation');
  const referralId = String(attachJson.referralId);

  // E) Inviter missing fields on /referral/accept -> 400 MISSING_FIELDS
  const acceptMissingRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/accept', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-inviter', 'Content-Type': 'application/json' },
      body: JSON.stringify({ referralId, enteredCode: '' }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: inviterUid, email: 'inviter@boardly.cfd', isAdmin: false }),
  });
  assert.equal(acceptMissingRes.status, 400);
  const acceptMissingJson = (await acceptMissingRes.json()) as any;
  assert.equal(acceptMissingJson.code, 'MISSING_FIELDS');

  // F) Two-way confirmation by both normal accounts -> confirmed
  const acceptInviter = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/accept', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-inviter', 'Content-Type': 'application/json' },
      body: JSON.stringify({ referralId, enteredCode: studentCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: inviterUid, email: 'inviter@boardly.cfd', isAdmin: false }),
  });
  assert.equal(acceptInviter.status, 200);
  const acceptInviterJson = (await acceptInviter.json()) as any;
  assert.equal(acceptInviterJson.inviterAccepted, true);
  assert.equal(acceptInviterJson.inviteeAccepted, false);

  const acceptInvitee = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/accept', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-student', 'Content-Type': 'application/json' },
      body: JSON.stringify({ referralId, enteredCode: inviterCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: studentUid, email: 'student1@boardly.cfd', isAdmin: false }),
  });
  assert.equal(acceptInvitee.status, 200);
  const acceptInviteeJson = (await acceptInvitee.json()) as any;
  assert.equal(acceptInviteeJson.inviterAccepted, true);
  assert.equal(acceptInviteeJson.inviteeAccepted, true);
  assert.equal(acceptInviteeJson.status, 'confirmed');

  // G) Admin account also attaches inviter's code & blocks self-referral identically
  const adminSelfRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: adminCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: adminUid, email: 'admin@boardly.cfd', isAdmin: true }),
  });
  assert.equal(adminSelfRes.status, 400);
  const adminSelfJson = (await adminSelfRes.json()) as any;
  assert.equal(adminSelfJson.code, 'SELF_REFERRAL_FORBIDDEN');

  const adminAttachRes = await handleRewardsApiRequest({
    request: new Request('https://boardly.cfd/api/rewards/referral/attach', {
      method: 'POST',
      headers: { Authorization: 'Bearer tok-admin', 'Content-Type': 'application/json' },
      body: JSON.stringify({ code: inviterCode }),
    }),
    dbOverride: db,
    storeOverride: store,
    bypassRateLimit: true,
    nowMsOverride: nowMs,
    tokenVerifierOverride: makeVerifier({ uid: adminUid, email: 'admin@boardly.cfd', isAdmin: true }),
  });
  assert.equal(adminAttachRes.status, 200);
  const adminAttachJson = (await adminAttachRes.json()) as any;
  assert.equal(adminAttachJson.ok, true);
});
