import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  handleStickersRequest,
  detectAllowedMediaMagicBytes,
  MAX_STICKER_UPLOAD_BYTES,
  MAX_USER_STICKERS,
  MAX_RECENT_STICKERS,
  type HandleStickersOptions,
} from '../../functions/api/stickers';
import {
  InMemoryD1Database,
  type VerifiedFirebaseToken,
} from '../../functions/_utils/firestoreRestAdmin';
import {
  BUILT_IN_STICKER_PACKS,
  TRENDING_GIF_LIBRARY,
  deleteLastGrapheme,
} from '../services/userStickersService';
import {
  handleCaptainGrantsRequest,
  CAPTAIN_MONTHLY_KOBAN_CAP,
} from '../../functions/api/captain-grants';
import { formatChatPreview } from '../utils/chatMediaPreview';
import { computeUnifiedUnreadSummary } from '../utils/unreadMessages';

function makeVerifier(uid: string, email: string) {
  return async (): Promise<VerifiedFirebaseToken> => ({
    uid,
    email,
    emailVerified: true,
    admin: false,
    superAdmin: false,
    captain: false,
    rawCustomClaims: { role: 'student' },
  });
}

function callStickers(
  request: Request,
  opts: Omit<HandleStickersOptions, 'request'>
): Promise<Response> {
  return handleStickersRequest({ request, ...opts });
}

// Valid minimal GIF89a header + trailer
const VALID_GIF_BYTES = new Uint8Array([
  0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 0x01, 0x00, 0x01, 0x00, 0x80, 0x00, 0x00, 0x00,
  0x00, 0x00, 0xff, 0xff, 0xff, 0x2c, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00,
  0x00, 0x02, 0x02, 0x44, 0x01, 0x00, 0x3b,
]);

// Valid minimal RIFF....WEBP header (16 bytes)
const VALID_WEBP_BYTES = new Uint8Array([
  0x52, 0x49, 0x46, 0x46, 0x1a, 0x00, 0x00, 0x00,
  0x57, 0x45, 0x42, 0x50, 0x56, 0x50, 0x38, 0x4c,
]);

// Valid minimal PNG signature
const VALID_PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString('base64');
}

async function runTests() {
  const db = new InMemoryD1Database();
  const userAVerifier = makeVerifier('user-a', 'usera@boardly.cfd');
  const userBVerifier = makeVerifier('user-b', 'userb@boardly.cfd');

  // 1. Magic byte signature detection
  assert.equal(detectAllowedMediaMagicBytes(VALID_GIF_BYTES)?.contentType, 'image/gif');
  assert.equal(detectAllowedMediaMagicBytes(VALID_WEBP_BYTES)?.contentType, 'image/webp');
  assert.equal(detectAllowedMediaMagicBytes(VALID_PNG_BYTES)?.contentType, 'image/png');
  assert.equal(
    detectAllowedMediaMagicBytes(new TextEncoder().encode('<script>alert(1)</script>')),
    null,
    'Spoofed HTML/JS bytes must fail magic-byte validation'
  );

  // 2. Unauthenticated access rejected
  {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', { method: 'GET' }),
      { dbOverride: db, tokenVerifierOverride: async () => null }
    );
    assert.equal(res.status, 401);
  }

  // 3. Free user forged POST for uploaded / made / drawn rejected with 403 PLUS_REQUIRED
  for (const source of ['uploaded', 'made', 'drawn'] as const) {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer fake-token',
        },
        body: JSON.stringify({
          type: source === 'uploaded' ? 'sticker' : 'gif',
          source,
          name: `Forged ${source}`,
          dataBase64: toBase64(VALID_WEBP_BYTES),
          mimeType: 'image/webp',
          url: source === 'uploaded' ? undefined : 'boardly-gif://forged-1',
        }),
      }),
      {
        dbOverride: db,
        tokenVerifierOverride: userAVerifier,
        activePlusOverride: false,
      }
    );
    assert.equal(res.status, 403, `Free user must get 403 for source=${source}`);
    const body = (await res.json()) as any;
    assert.equal(body.code, 'PLUS_REQUIRED');
  }

  // 4. Free user CAN save library / saved stickers & GIFs, toggle favorite, and delete
  let freeSavedId = '';
  {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          type: 'sticker',
          source: 'saved',
          url: BUILT_IN_STICKER_PACKS[0].stickers[0].url,
          name: 'Saved Study Sticker',
          is_favorite: true,
          markUsed: true,
        }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: false }
    );
    assert.equal(res.status, 201);
    const body = (await res.json()) as any;
    assert.equal(body.ok, true);
    assert.equal(body.item.is_favorite, true);
    freeSavedId = body.item.id;
  }

  // 5. PLUS user valid WebP sticker upload succeeds & serves media with nosniff
  let plusStickerId = '';
  let plusStickerUrl = '';
  {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          type: 'sticker',
          source: 'uploaded',
          name: 'My 512 WebP Sticker',
          dataBase64: toBase64(VALID_WEBP_BYTES),
          mimeType: 'image/webp',
          markUsed: true,
        }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: true }
    );
    assert.equal(res.status, 201);
    const body = (await res.json()) as any;
    plusStickerId = body.item.id;
    plusStickerUrl = body.item.url;
    assert.ok(plusStickerUrl.startsWith('/api/stickers/media/'));

    const mediaRes = await callStickers(
      new Request(`https://boardly.cfd${plusStickerUrl}`, { method: 'GET' }),
      { dbOverride: db }
    );
    assert.equal(mediaRes.status, 200);
    assert.equal(mediaRes.headers.get('Content-Type'), 'image/webp');
    assert.equal(mediaRes.headers.get('X-Content-Type-Options'), 'nosniff');
  }

  // 6. Spoofed non-GIF/WebP/PNG file rejected with 415
  {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          type: 'gif',
          source: 'uploaded',
          name: 'Fake GIF',
          dataBase64: Buffer.from('<svg onload=alert(1)>').toString('base64'),
          mimeType: 'image/gif',
        }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: true }
    );
    assert.equal(res.status, 415);
    const body = (await res.json()) as any;
    assert.equal(body.code, 'INVALID_FILE_SIGNATURE');
  }

  // 7. Oversized (> 5 MB) file rejected with 413
  {
    const oversized = new Uint8Array(MAX_STICKER_UPLOAD_BYTES + 64);
    oversized.set(VALID_GIF_BYTES, 0);
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({
          type: 'gif',
          source: 'uploaded',
          name: 'Too Big GIF',
          dataBase64: toBase64(oversized),
          mimeType: 'image/gif',
        }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: true }
    );
    assert.equal(res.status, 413);
    const body = (await res.json()) as any;
    assert.equal(body.code, 'FILE_TOO_LARGE');
  }

  // 8. Expired PLUS user retains access to previously created stickers/GIFs
  {
    const res = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'GET',
        headers: { Authorization: 'Bearer tok' },
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: false }
    );
    assert.equal(res.status, 200);
    const body = (await res.json()) as any;
    assert.equal(body.isPlus, false);
    assert.ok(
      body.items.some((x: any) => x.id === plusStickerId),
      'Expired PLUS user must still see their previously created sticker'
    );
  }

  // 9. Owner-only isolation (User B cannot read, patch, or delete User A's sticker)
  {
    const listB = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'GET',
        headers: { Authorization: 'Bearer tokB' },
      }),
      { dbOverride: db, tokenVerifierOverride: userBVerifier, activePlusOverride: true }
    );
    const bodyB = (await listB.json()) as any;
    assert.equal(bodyB.items.length, 0, 'User B must not see User A items');

    const patchB = await callStickers(
      new Request(`https://boardly.cfd/api/stickers/${plusStickerId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tokB' },
        body: JSON.stringify({ is_favorite: true }),
      }),
      { dbOverride: db, tokenVerifierOverride: userBVerifier, activePlusOverride: true }
    );
    assert.equal(patchB.status, 404, 'User B must not patch User A sticker');

    const delB = await callStickers(
      new Request(`https://boardly.cfd/api/stickers/${plusStickerId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tokB' },
      }),
      { dbOverride: db, tokenVerifierOverride: userBVerifier, activePlusOverride: true }
    );
    assert.equal(delB.status, 404, 'User B must not delete User A sticker');
  }

  // 10. Owner can toggle favorite and delete own saved item
  {
    const patchA = await callStickers(
      new Request(`https://boardly.cfd/api/stickers/${freeSavedId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tokA' },
        body: JSON.stringify({ is_favorite: false }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: false }
    );
    assert.equal(patchA.status, 200);
    assert.equal(((await patchA.json()) as any).item.is_favorite, false);

    const delA = await callStickers(
      new Request(`https://boardly.cfd/api/stickers/${freeSavedId}`, {
        method: 'DELETE',
        headers: { Authorization: 'Bearer tokA' },
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier, activePlusOverride: false }
    );
    assert.equal(delA.status, 200);
  }

  // 11. Recent-30 cap & descending ordering + 100-item per-user cap
  {
    const dbCap = new InMemoryD1Database();
    for (let i = 0; i < MAX_USER_STICKERS; i += 1) {
      const res = await callStickers(
        new Request('https://boardly.cfd/api/stickers', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tokC' },
          body: JSON.stringify({
            type: 'sticker',
            source: 'saved',
            url: `https://boardly.cfd/s/${i}.webp`,
            name: `Sticker ${i}`,
            markUsed: i < 35,
          }),
        }),
        {
          dbOverride: dbCap,
          tokenVerifierOverride: userBVerifier,
          activePlusOverride: false,
          nowMs: 1_700_000_000_000 + i * 1000,
        }
      );
      assert.equal(res.status, 201, `Item #${i + 1} should succeed`);
    }

    const overRes = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tokC' },
        body: JSON.stringify({
          type: 'sticker',
          source: 'saved',
          url: 'https://boardly.cfd/s/101.webp',
          name: 'Sticker 101',
        }),
      }),
      { dbOverride: dbCap, tokenVerifierOverride: userBVerifier, activePlusOverride: false }
    );
    assert.equal(overRes.status, 400);
    assert.equal(((await overRes.json()) as any).code, 'MAX_STICKERS_REACHED');

    const listRes = await callStickers(
      new Request('https://boardly.cfd/api/stickers', {
        method: 'GET',
        headers: { Authorization: 'Bearer tokC' },
      }),
      { dbOverride: dbCap, tokenVerifierOverride: userBVerifier, activePlusOverride: false }
    );
    const listBody = (await listRes.json()) as any;
    assert.equal(listBody.items.length, MAX_USER_STICKERS);
    assert.equal(listBody.recent.length, MAX_RECENT_STICKERS);
    for (let i = 1; i < listBody.recent.length; i += 1) {
      assert.ok(
        listBody.recent[i - 1].last_used_at >= listBody.recent[i].last_used_at,
        'Recent list must be ordered by last_used_at DESC'
      );
    }
  }

  // 12. Report endpoint works for library items
  {
    const repRes = await callStickers(
      new Request('https://boardly.cfd/api/stickers/report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({ itemId: 'lib-gif-1', type: 'gif', reason: 'spam' }),
      }),
      { dbOverride: db, tokenVerifierOverride: userAVerifier }
    );
    assert.equal(repRes.status, 200);
    assert.equal(((await repRes.json()) as any).ok, true);
  }

  // 13. Client helper & grapheme backspace tests
  assert.equal(deleteLastGrapheme('Hello 🔥'), 'Hello ');
  assert.equal(deleteLastGrapheme('Family 👨‍👩‍👧‍👦'), 'Family ');
  assert.equal(deleteLastGrapheme('Flag 🇺🇸'), 'Flag ');
  assert.equal(deleteLastGrapheme(''), '');
  assert.ok(TRENDING_GIF_LIBRARY.length >= 10, 'Trending GIF library must be populated');
  assert.ok(BUILT_IN_STICKER_PACKS.length >= 3, 'Built-in sticker packs must be populated');

  // 14. Unified architecture & CSS / security rules static checks
  const root = process.cwd();
  const chatRoomSrc = fs.readFileSync(path.join(root, 'src/components/chat/v2/ChatRoomView.tsx'), 'utf8');
  const crewModalSrc = fs.readFileSync(path.join(root, 'src/components/crew/CrewGroupChatModal.tsx'), 'utf8');
  const cssSrc = fs.readFileSync(path.join(root, 'src/index.css'), 'utf8');
  const firestoreRules = fs.readFileSync(path.join(root, 'firestore.rules'), 'utf8');
  const storageRules = fs.readFileSync(path.join(root, 'storage.rules'), 'utf8');

  assert.ok(chatRoomSrc.includes('UnifiedChatRoom'), 'DM ChatRoomView must use shared UnifiedChatRoom');
  assert.ok(crewModalSrc.includes('UnifiedChatRoom'), 'CrewGroupChatModal must use shared UnifiedChatRoom');
  assert.ok(!crewModalSrc.includes('crw-del-btn'), 'Crew chat must not render floating Delete button');
  assert.ok(!cssSrc.includes('.crw-del-btn'), 'Floating .crw-del-btn CSS must be removed');
  assert.ok(!cssSrc.includes('.crw-bb-gif'), 'Stray .crw-bb-gif wrapper CSS must be removed');
  assert.ok(cssSrc.includes('@media (max-width: 400px)'), '360px responsive media rules must exist');
  assert.ok(firestoreRules.includes('match /user_stickers/{stickerId}'), 'firestore.rules must protect user_stickers');
  assert.ok(storageRules.includes('match /user_stickers/{userId}/{allPaths=**}'), 'storage.rules must protect user_stickers uploads');

  // 15. Photo preview safety net (never leaks raw filenames; keeps typed captions & "You: ")
  assert.equal(
    formatChatPreview({ text: '📷 Photo · wp10970182-luffy-and-zoro-desktop-wallpapers.jpg' }),
    '📷 Photo'
  );
  assert.equal(
    formatChatPreview({ text: '📷 Photo · wp10970182-luffy-and-zoro-desktop-wal...', isMine: true }),
    'You: 📷 Photo'
  );
  assert.equal(
    formatChatPreview({ mediaKind: 'photo', text: 'IMG_20261129_143022.HEIC', isMine: true }),
    'You: 📷 Photo'
  );
  assert.equal(
    formatChatPreview({ mediaKind: 'photo', text: 'Chapter 5 physics notes', isMine: false }),
    '📷 Photo · Chapter 5 physics notes'
  );
  assert.equal(
    formatChatPreview({ mediaKind: 'photo', text: 'Chapter 5 physics notes', isMine: true }),
    'You: 📷 Photo · Chapter 5 physics notes'
  );

  // 16. Unified unread summary (excludes own/blocked/muted; separates unread msgs from conv count)
  {
    const summary = computeUnifiedUnreadSummary({
      currentUid: 'me',
      conversations: [
        {
          id: 'conv-unread',
          participants: ['me', 'p1'],
          lastMessage: 'hey',
          lastMessageSenderId: 'p1',
          lastMessageAtMs: 5000,
          unreadCounts: { me: 3, p1: 0 },
          lastReadAtMs: { me: 1000 },
        } as any,
        {
          id: 'conv-read',
          participants: ['me', 'p2'],
          lastMessage: 'already read',
          lastMessageSenderId: 'p2',
          lastMessageAtMs: 2000,
          unreadCounts: { me: 4, p2: 0 },
          lastReadAtMs: { me: 2500 },
        } as any,
        {
          id: 'conv-mine',
          participants: ['me', 'p3'],
          lastMessage: 'my own msg',
          lastMessageSenderId: 'me',
          lastMessageAtMs: 6000,
          unreadCounts: { me: 2, p3: 1 },
        } as any,
        {
          id: 'conv-muted',
          participants: ['me', 'p4'],
          lastMessage: 'muted ping',
          lastMessageSenderId: 'p4',
          lastMessageAtMs: 7000,
          unreadCounts: { me: 5, p4: 0 },
        } as any,
        {
          id: 'conv-blocked',
          participants: ['me', 'p5'],
          lastMessage: 'blocked ping',
          lastMessageSenderId: 'p5',
          lastMessageAtMs: 8000,
          unreadCounts: { me: 2, p5: 0 },
        } as any,
      ],
      incomingRequests: [
        { id: 'r1', fromUid: 'stranger', toUid: 'me', status: 'pending' } as any,
      ],
      crewId: 'crew-1',
      crewMuted: false,
      crewLastReadAtMs: 3000,
      crewMessages: [
        { id: 'cm1', senderId: 'me', text: 'own crew msg', createdAtMs: 4000 } as any,
        { id: 'cm2', senderId: 'ally', text: 'new crew msg', createdAtMs: 4500 } as any,
      ],
      getConversationSettings: (cid) => {
        if (cid === 'conv-muted') return { mutedUntil: Date.now() + 60_000 } as any;
        if (cid === 'conv-blocked') return { blocked: true } as any;
        return null;
      },
    });
    assert.equal(summary.unreadDirectMessagesCount, 3);
    assert.equal(summary.unreadCrewMessagesCount, 1);
    assert.equal(summary.totalUnreadMessages, 4);
    assert.equal(summary.unreadConversationsCount, 1);
    assert.equal(summary.pendingRequestsCount, 1);
  }

  // 17. Nakama Captain Grants server-side 5,000 Koban/month cap enforcement
  {
    const grantsDb = new InMemoryD1Database();
    const adminVerifier = async (): Promise<VerifiedFirebaseToken> => ({
      uid: 'admin-1',
      email: 'shsvirtualadmin@gmail.com',
      emailVerified: true,
      admin: true,
      superAdmin: true,
      captain: false,
      rawCustomClaims: { role: 'superAdmin', admin: true },
    });
    const studentVerifier = makeVerifier('cap-1', 'captain@boardly.cfd');

    // Non-admin POST rejected with 403
    const nonAdminRes = await handleCaptainGrantsRequest({
      request: new Request('https://boardly.cfd/api/admin/captain-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({ captainUid: 'cap-1', amount: 1000 }),
      }),
      dbOverride: grantsDb,
      tokenVerifierOverride: studentVerifier,
    });
    assert.equal(nonAdminRes.status, 403, 'Non-admin cannot grant captain Kobans');

    // Admin grants 3,000 Kobans -> 200
    const grant1 = await handleCaptainGrantsRequest({
      request: new Request('https://boardly.cfd/api/admin/captain-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({ captainUid: 'cap-1', captainName: 'Capt Ali', amount: 3000 }),
      }),
      dbOverride: grantsDb,
      tokenVerifierOverride: adminVerifier,
    });
    assert.equal(grant1.status, 200);
    const g1Body = (await grant1.json()) as any;
    assert.equal(g1Body.usedThisMonth, 3000);
    assert.equal(g1Body.remainingThisMonth, CAPTAIN_MONTHLY_KOBAN_CAP - 3000);

    // Admin grants 2,000 Kobans -> reaches exact 5,000 cap -> 200
    const grant2 = await handleCaptainGrantsRequest({
      request: new Request('https://boardly.cfd/api/admin/captain-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({ captainUid: 'cap-1', captainName: 'Capt Ali', amount: 2000 }),
      }),
      dbOverride: grantsDb,
      tokenVerifierOverride: adminVerifier,
    });
    assert.equal(grant2.status, 200);
    const g2Body = (await grant2.json()) as any;
    assert.equal(g2Body.usedThisMonth, 5000);
    assert.equal(g2Body.remainingThisMonth, 0);

    // Admin tries to grant +1 more Koban in same month -> rejected with 400 MONTHLY_CAP_EXCEEDED
    const grantOver = await handleCaptainGrantsRequest({
      request: new Request('https://boardly.cfd/api/admin/captain-grants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer tok' },
        body: JSON.stringify({ captainUid: 'cap-1', captainName: 'Capt Ali', amount: 1 }),
      }),
      dbOverride: grantsDb,
      tokenVerifierOverride: adminVerifier,
    });
    assert.equal(grantOver.status, 400);
    const gOverBody = (await grantOver.json()) as any;
    assert.equal(gOverBody.code, 'MONTHLY_CAP_EXCEEDED');

    // Captain can GET their own summary + history
    const selfGet = await handleCaptainGrantsRequest({
      request: new Request('https://boardly.cfd/api/admin/captain-grants?captainUid=cap-1', {
        method: 'GET',
        headers: { Authorization: 'Bearer tok' },
      }),
      dbOverride: grantsDb,
      tokenVerifierOverride: studentVerifier,
    });
    assert.equal(selfGet.status, 200);
    const selfBody = (await selfGet.json()) as any;
    assert.equal(selfBody.usedThisMonth, 5000);
    assert.equal(selfBody.history.length, 2);
  }

  console.log('✅ All 17 unified chat, stickers, unread, photo preview & captain grants test suites passed!');
}

runTests().catch((err) => {
  console.error('❌ Test failed:', err);
  process.exit(1);
});
