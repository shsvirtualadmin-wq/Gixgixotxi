import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const RULES = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
const CHAT_SERVICE = fs.readFileSync(path.join(ROOT, 'src/services/chatService.ts'), 'utf8');
const UNREAD_HOOK = fs.readFileSync(path.join(ROOT, 'src/hooks/useUnreadMessagesCount.ts'), 'utf8');
const MESSAGES_HOME = fs.readFileSync(
  path.join(ROOT, 'src/components/chat/v2/MessagesHomeView.tsx'),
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

test('1) firestore.rules chatRequests & chat_requests allow list uses direct field predicates (no .get() or resource != null)', () => {
  for (const collectionMatch of ['match /chatRequests/{requestId}', 'match /chat_requests/{requestId}']) {
    const block = extractRuleBlock(RULES, collectionMatch);
    const listRule = extractAllowRule(block, 'list');

    // Firestore static query analyzer rejects resource.data.get(...) in allow list for non-admin queries
    assert.ok(
      !listRule.includes('resource.data.get('),
      `${collectionMatch} allow list must NOT use resource.data.get(...)`
    );
    assert.ok(
      !listRule.includes('resource != null'),
      `${collectionMatch} allow list must NOT include resource != null`
    );

    // Every client query predicate must be statically provable for non-admin accounts
    assert.ok(listRule.includes('resource.data.fromUid == request.auth.uid'), `${collectionMatch} missing fromUid`);
    assert.ok(listRule.includes('resource.data.toUid == request.auth.uid'), `${collectionMatch} missing toUid`);
    assert.ok(listRule.includes('resource.data.sender_id == request.auth.uid'), `${collectionMatch} missing sender_id`);
    assert.ok(listRule.includes('resource.data.receiver_id == request.auth.uid'), `${collectionMatch} missing receiver_id`);
    assert.ok(listRule.includes('request.auth.uid in resource.data.participants'), `${collectionMatch} missing participants`);
  }
});

test('2) firestore.rules chatRequests enforces pending-only non-admin create and recipient-only accept/decline on update', () => {
  const block = extractRuleBlock(RULES, 'match /chatRequests/{requestId}');
  const createRule = extractAllowRule(block, 'create');
  const updateRule = extractAllowRule(block, 'update');

  // Non-admin cannot create pre-accepted requests or self-requests
  assert.ok(createRule.includes("request.resource.data.get('status', 'pending') == 'pending'"));
  assert.ok(createRule.includes("request.resource.data.get('toUid', '') != request.auth.uid"));

  // Recipient can accept/decline; sender can only set status == pending (never self-accept)
  assert.ok(updateRule.includes("request.resource.data.get('status', '') in ['accepted', 'declined']"));
  assert.ok(updateRule.includes("request.resource.data.get('status', '') == 'pending'"));
  // Legacy docs without sender_id/receiver_id can still be updated/re-sent cleanly
  assert.ok(updateRule.includes("resource.data.get('sender_id', resource.data.get('fromUid', ''))"));
  assert.ok(updateRule.includes("resource.data.get('receiver_id', resource.data.get('toUid', ''))"));
});

test('3) chatService removes unauthorized crews/chat_hub/chatRequests listeners and parses legacy sender_id/receiver_id', () => {
  // parseChatRequestDoc falls back to sender_id / receiver_id
  assert.ok(CHAT_SERVICE.includes("fromUid: String(data.fromUid || data.sender_id || '')"));
  assert.ok(CHAT_SERVICE.includes("toUid: String(data.toUid || data.receiver_id || '')"));

  // No chat request subscription or fetch touches the dead fallback collection (getChatRequestsCollection(true))
  assert.ok(
    !CHAT_SERVICE.includes('getChatRequestsCollection(true)'),
    'chatService must not query crews/chat_hub/chatRequests (no Firestore rule allows it)'
  );
  assert.ok(
    !CHAT_SERVICE.includes('getChatRequestDocRef(reqId, true)'),
    'chatService must not read crews/chat_hub/chatRequests docs'
  );

  // Incoming & outgoing subscription error handlers must not poison useFallbackChatStore on permission-denied
  const subInStart = CHAT_SERVICE.indexOf('export function subscribeIncomingChatRequests(');
  const subOutStart = CHAT_SERVICE.indexOf('export function subscribeOutgoingChatRequests(');
  const fetchInStart = CHAT_SERVICE.indexOf('export async function fetchIncomingChatRequestsOnce(');
  assert.ok(subInStart > 0 && subOutStart > subInStart && fetchInStart > subOutStart);

  const subInBody = CHAT_SERVICE.slice(subInStart, subOutStart);
  const subOutBody = CHAT_SERVICE.slice(subOutStart, fetchInStart);
  assert.ok(!subInBody.includes('enableFallbackChatStore()'));
  assert.ok(!subOutBody.includes('enableFallbackChatStore()'));
  assert.ok(subInBody.includes('auth.currentUser?.uid !== uid'));
  assert.ok(subOutBody.includes('auth.currentUser?.uid !== uid'));
});

test('4) useUnreadMessagesCount awaits auth readiness before refreshing requests and MessagesHomeView isolates incoming vs outgoing error states', () => {
  // Hook guards refreshRequests and focus/visibility listeners on auth readiness
  assert.ok(UNREAD_HOOK.includes('const ensureAuthReadyForUid = async ()'));
  assert.ok(UNREAD_HOOK.includes('const ready = await ensureAuthReadyForUid();'));
  assert.ok(UNREAD_HOOK.includes('hub.retryRequests = () =>'));

  // MessagesHomeView separates incomingRequestsError and outgoingRequestsError so error only appears on real failure
  assert.ok(
    !MESSAGES_HOME.includes('const requestsError = incomingRequestsError || outgoingRequestsError;'),
    'MessagesHomeView must not merge incoming and outgoing request errors into one flag'
  );
  assert.ok(MESSAGES_HOME.includes('incomingRequestsError && pendingIncoming.length === 0'));
  assert.ok(MESSAGES_HOME.includes('outgoingRequestsError && visibleOutgoing.length === 0'));
  assert.ok(MESSAGES_HOME.includes('onClick={() => retryRequests()}'));
});
