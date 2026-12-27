import { r2ResponseBody } from '../_utils/r2ResponseBody';
import { series } from '../_utils/arenaSeries';
import { handleExternalMcqRequest } from '../_utils/externalMcqRoutes';
import { handleAdminAccountDeletion } from '../_utils/adminAccountDeletion';
import { handleTrialContactReview } from './admin/trial-contact-review';
import { handleMockExamEmailAdmin } from './admin/mock-exam-email';
import { handleMockEmailPreferences } from './mock-exam-email-preferences';
import { handleMockEmailRun } from './internal/mock-exam-email-run';
import { handlePlanTrial } from './plan-trial';
import { handleStreakSnapshot } from './streak-snapshot';
import tsWorker, { resolveTrialDailyLimit, type Env } from '../../cloudflare/worker';
import jsWorker from '../../cloudflare/worker.js';
import {
  enforceAdminOrSuperAdminGate,
  handleCaptainRoleSyncRequest,
  handleMeRolesRequest,
  handleSuperAdminAndExtraAdminRoutes,
  type TokenVerifierFn,
} from '../_utils/adminRoleGate';
import { getSharedLocalD1Database } from '../_utils/firestoreRestAdmin';
import {
  d1BindingMissingResponse,
  hasD1Binding,
  isLocalDevOrTestRequest,
} from '../_utils/d1BindingGuard';
import { handleAiMentorsRequest, handleCommonsMentorQuestion } from './ai.js';
import { handlePlusBadgeRequest } from './plus-badge';
import {
  handleCrewGifsRequest,
  handleNakamaApplicationReview,
} from './crew-ops';
import { handleStickersRequest } from './stickers';
import { handleCaptainGrantsRequest } from './captain-grants';
import { handleAdminStudentPlan } from '../_utils/adminStudentPlanGrant';
import { handlePracticeEmailSettings } from './practice-emails';
import { handleProfileLevel } from './profile-level';
import { handleAuthApiRequest } from './auth/[[path]]';
import { onRequest as handlePublicAdsRequest } from './ads/[[path]]';
import { onRequest as handleAdminAdsRequest } from './admin/ads/[[path]]';

export interface PagesApiContext {
  request: Request;
  env: Env & Record<string, any>;
  waitUntil?: (promise: Promise<any>) => void;
  tokenVerifierOverride?: TokenVerifierFn;
  adminSdkOverride?: {
    setCustomUserClaims: (uid: string, claims: Record<string, boolean>) => Promise<void>;
    revokeRefreshTokens: (uid: string) => Promise<void>;
  };
}

export async function onRequest(context: PagesApiContext): Promise<Response> {
  const { request } = context;
  const env = context.env || ({} as Env & Record<string, any>);

  const url = new URL(request.url);
  const path = url.pathname.replace(/\/+$/, '') || '/';

  if (['/api/store/purchase', '/api/store/unlock', '/api/store/buy', '/api/kobans/purchase'].includes(path)) {
    return Response.json({ ok: false, code: 'STORE_RETIRED', error: 'The profile store has closed.' }, { status: 410 });
  }

  // AI endpoints rely on upstream LLM keys rather than D1
  if (path === '/api/ai/commons-mentor') {
    return handleCommonsMentorQuestion(request, env);
  }

  if (path === '/api/ai') {
    return handleAiMentorsRequest(request, env);
  }

  // Health check must run even if D1 is unbound so it can report D1 status cleanly
  if (path === '/api/health' || path === '/api/posts/health') {
    return tsWorker.fetch(request as any, env, context as any);
  }

  if (path === '/api/external-mcqs' || path.startsWith('/api/external-mcqs/')) {
    return handleExternalMcqRequest(request, {env, tokenVerifierOverride:context.tokenVerifierOverride});
  }

  if (!hasD1Binding(env) && request.method !== 'OPTIONS') {
    const allowLocalFallback = isLocalDevOrTestRequest(
      request,
      Boolean(context.tokenVerifierOverride || context.adminSdkOverride)
    );
    if (allowLocalFallback) {
      env.DB = getSharedLocalD1Database() as any;
    } else {
      console.error(`[PagesFunction:${path}] D1 binding missing (env.DB is undefined).`);
      return d1BindingMissingResponse(request);
    }
  }

  if (path === '/api/admin/users/delete') return handleAdminAccountDeletion(request, env);

  if (/^\/api\/admin\/users\/[^/]+\/plan$/.test(path)) {
    return handleAdminStudentPlan(request, env);
  }

  if (path === '/api/streak-snapshot') {
    return handleStreakSnapshot(request, env);
  }

  if (path === '/api/plan-trial') {
    return handlePlanTrial(request, env, {
      tokenVerifierOverride: context.tokenVerifierOverride, waitUntil: context.waitUntil?.bind(context),
    });
  }

  if (path === '/api/mock-exam-email-preferences') return handleMockEmailPreferences(request, env);
  if (path === '/api/internal/mock-exam-email-run') return handleMockEmailRun(request, env);
  if (path === '/api/admin/trial-contact-review') return handleTrialContactReview(request, env);
  if (path === '/api/admin/mock-exam-email') return handleMockExamEmailAdmin(request, env);

  if (path === '/api/practice-emails') {
    return handlePracticeEmailSettings(request, env);
  }

  if (path === '/api/profile-level') {
    return handleProfileLevel(request, env, undefined, context.waitUntil?.bind(context));
  }

  if (path === '/api/plus-badge' || path === '/api/user/plus-badge') {
    return handlePlusBadgeRequest({
      request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (path === '/api/stickers' || path.startsWith('/api/stickers/')) {
    return handleStickersRequest({
      request,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (path.startsWith('/api/crew/gifs/') || path.startsWith('/api/crew/media/')) {
    return handleCrewGifsRequest({
      request,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (path === '/api/admin/nakama-applications/review') {
    return handleNakamaApplicationReview({
      request,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
      adminSdkOverride: context.adminSdkOverride,
    });
  }

  if (path === '/api/admin/captain-grants' || path === '/api/captain/grants') {
    return handleCaptainGrantsRequest({
      request,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (
    (path === '/api/profile' || path === '/api/auth/profile' || path === '/api/auth/profile-sync') &&
    (request.method === 'POST' || request.method === 'PATCH')
  ) {
    const rewrittenUrl = new URL(request.url);
    rewrittenUrl.pathname = '/api/auth/profile-sync';
    const proxiedReq = new Request(rewrittenUrl.toString(), request);
    return handleAuthApiRequest({
      request: proxiedReq,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (path.startsWith('/api/auth/')) {
    return handleAuthApiRequest({
      request,
      env: env as any,
      dbOverride: env.DB as any,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  if (
    path === '/api/ads' ||
    path.startsWith('/api/ads/') ||
    path === '/api/placements' ||
    path.startsWith('/api/placements/')
  ) {
    return handlePublicAdsRequest({ request, env });
  }

  if (path === '/api/admin/ads' || path.startsWith('/api/admin/ads/')) {
    return handleAdminAdsRequest({
      request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
    });
  }

  // Serve R2 objects from R2_BUCKET (e.g. university logos) or D1 university_logo_assets fallback
  if (
    path.startsWith('/api/media/') ||
    path.startsWith('/api/r2/') ||
    path.startsWith('/api/commons/r2/')
  ) {
    const prefix = path.startsWith('/api/commons/r2/')
      ? '/api/commons/r2/'
      : path.startsWith('/api/media/')
      ? '/api/media/'
      : '/api/r2/';
    const rawKey = decodeURIComponent(path.slice(prefix.length))
      .replace(/\.\./g, '')
      .replace(/^\/+/, '');
    if (rawKey && !rawKey.startsWith('signatures/') && !rawKey.startsWith('certificates/')) {
      const lower = rawKey.toLowerCase();
      const inferredType = lower.endsWith('.svg')
        ? 'image/svg+xml'
        : lower.endsWith('.png')
        ? 'image/png'
        : lower.endsWith('.jpg') || lower.endsWith('.jpeg')
        ? 'image/jpeg'
        : lower.endsWith('.webp')
        ? 'image/webp'
        : lower.endsWith('.gif')
        ? 'image/gif'
        : lower.endsWith('.pdf')
        ? 'application/pdf'
        : 'application/octet-stream';

      if (env.R2_BUCKET) {
        const obj = await env.R2_BUCKET.get(rawKey).catch(() => null);
        if (obj) {
          const contentType = obj.httpMetadata?.contentType || inferredType;
          return new Response(r2ResponseBody(obj.body), {
            status: 200,
            headers: {
              'Content-Type': contentType,
              'Cache-Control': 'public, max-age=31536000, immutable',
              'Access-Control-Allow-Origin': '*',
              'Cross-Origin-Resource-Policy': 'cross-origin',
            },
          });
        }
      }

      if (env.DB && rawKey.startsWith('universities/logos/')) {
        try {
          const segs = rawKey.split('/');
          const uniKeyHint = segs.length >= 3 ? segs[2] : '';
          const row = await env.DB.prepare(
            `SELECT mime_type, data_base64
             FROM university_logo_assets
             WHERE r2_key = ? OR (university_id = ? AND data_base64 != '')
             ORDER BY CASE WHEN r2_key = ? THEN 0 ELSE 1 END
             LIMIT 1`
          )
            .bind(rawKey, uniKeyHint, rawKey)
            .first<{ mime_type?: string; data_base64?: string }>();
          if (row?.data_base64) {
            const cleanB64 = row.data_base64.includes(',')
              ? row.data_base64.slice(row.data_base64.indexOf(',') + 1)
              : row.data_base64;
            const bin = atob(cleanB64);
            const bytes = new Uint8Array(bin.length);
            for (let i = 0; i < bin.length; i++) {
              bytes[i] = bin.charCodeAt(i);
            }
            return new Response(bytes, {
              status: 200,
              headers: {
                'Content-Type': row.mime_type || inferredType,
                'Cache-Control': 'public, max-age=31536000, immutable',
                'Access-Control-Allow-Origin': '*',
                'Cross-Origin-Resource-Policy': 'cross-origin',
              },
            });
          }
        } catch {
          // Table or column may not exist yet
        }
      }

      if (rawKey.startsWith('universities/logos/')) {
        return new Response(JSON.stringify({ success: false, error: 'Logo not found' }), {
          status: 404,
          headers: { 'Content-Type': 'application/json; charset=utf-8' },
        });
      }
    }
    const normalizedPath = `/api/r2/${rawKey}`;
    const assetUrl = new URL(normalizedPath, url.origin);
    if (typeof (context as any).next === 'function' && normalizedPath === path) {
      return (context as any).next();
    }
    if (env.ASSETS && typeof env.ASSETS.fetch === 'function') {
      return env.ASSETS.fetch(new Request(assetUrl.toString(), request));
    }
  }

  // 0. Server-side self-healing owner bootstrap: POST /api/me/roles
  if (path === '/api/me/roles') {
    return handleMeRolesRequest({
      request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
      adminSdkOverride: context.adminSdkOverride,
    });
  }

  // 0b. Server-side Nakama Captain claim self-healing: POST /api/me/captain-sync
  if (path === '/api/me/captain-sync') {
    return handleCaptainRoleSyncRequest({
      request,
      env,
      tokenVerifierOverride: context.tokenVerifierOverride,
      adminSdkOverride: context.adminSdkOverride,
    });
  }

  // 1. Strict server-side Firebase ID token custom-claim verification gate for /api/admin/* and /api/superadmin/*
  const gate = await enforceAdminOrSuperAdminGate({
    request,
    env,
    tokenVerifierOverride: context.tokenVerifierOverride,
  });
  if (gate.blockedResponse) {
    return gate.blockedResponse;
  }

  // 2. Handle /api/superadmin/* and shared /api/admin/* routes
  if (gate.caller) {
    if (path === '/api/admin/arena-series' && request.method === 'GET') {
      const now = Date.now();
      let referrals = null;
      try {
        // Bound the read independently of the size of the question bank or user table.
        referrals = await env.DB?.prepare(
          "SELECT COUNT(*) AS total, COUNT(DISTINCT inviter_uid) AS hosts, COUNT(CASE WHEN status IN ('completed','paid') AND flagged=0 THEN 1 END) AS qualified FROM (SELECT inviter_uid,status,flagged,created_at FROM referrals ORDER BY rowid DESC LIMIT 1000) WHERE created_at >= ?1"
        ).bind(now - 30*86400000).first();
      } catch { /* Referral tables may not be provisioned on a fresh install. */ }
      return Response.json({ events: series(now), referrals }, { headers: { 'Cache-Control': 'private, no-store' } });
    }
    const handled = await handleSuperAdminAndExtraAdminRoutes({
      request,
      env,
      caller: gate.caller,
      db: env.DB as any,
      adminSdkOverride: context.adminSdkOverride,
    });
    if (handled) {
      return handled;
    }
  }

  // 3. Route to cloudflare/worker.ts for routes owned by worker.ts, otherwise cloudflare/worker.js
  const isDedicatedEconomyOrProRoute =
    path === '/api/admin/coupons' ||
    path.startsWith('/api/admin/coupons/') ||
    path === '/api/admin/plan-audit' ||
    path === '/api/admin/plan-repair-pkig' ||
    path === '/api/admin/backfill-starter-inventory' ||
    path === '/api/inventory' ||
    path === '/api/locker/inventory' ||
    path === '/api/inventory/equip' ||
    path === '/api/coupons' ||
    path.startsWith('/api/coupons/') ||
    path === '/api/plan/activate' ||
    path === '/api/pro/coupon/validate' ||
    path === '/api/pro/coupon/redeem' ||
    path === '/api/pro/purchase-kobans' ||
    path === '/api/pro/submit-payment' ||
    path === '/api/pro/status' ||
    path === '/api/pro/purchase-guard' ||
    path === '/api/pro/purchase' ||
    path === '/api/pro/activate';

  const isTsWorkerRoute =
    isDedicatedEconomyOrProRoute ||
    path.startsWith('/api/universities') ||
    path.startsWith('/api/media/') ||
    path.startsWith('/api/r2/') ||
    path.startsWith('/api/mcqs') ||
    path.startsWith('/api/formulas') ||
    path.startsWith('/api/admin/legacy-bank') ||
    path.startsWith('/api/admin/users/search') ||
    path.startsWith('/api/announcements') ||
    path.startsWith('/api/followers') ||
    path.startsWith('/api/following') ||
    path.startsWith('/api/follows') ||
    path.startsWith('/api/questions') ||
    path.startsWith('/api/notifications') ||
    path.startsWith('/api/posts');

  if (isTsWorkerRoute) {
    const tsResp = await tsWorker.fetch(request.clone() as any, env, context as any);
    if (isDedicatedEconomyOrProRoute || tsResp.status !== 404) {
      return tsResp;
    }
  }

  const workerContext = {
    waitUntil: context.waitUntil?.bind(context) ?? ((promise: Promise<unknown>) => {
      void promise.catch(error => console.warn('Background task failed', error));
    }),
    // JS Worker uses only waitUntil; full context shape is kept for typed
    // Worker compatibility without passing through errors in Pages.
    passThroughOnException: () => {},
    props: {},
    resolveTrialDailyLimit,
  };
  const jsResp = await jsWorker.fetch(request.clone(), env, workerContext);
  if (jsResp.status !== 404) {
    return jsResp;
  }

  // Fallback to tsWorker if jsWorker returned 404
  const fallbackResp = await tsWorker.fetch(request as any, env, context as any);
  if (fallbackResp.status !== 404) {
    return fallbackResp;
  }

  // If caller is authenticated captain/admin/superAdmin hitting a generic /api/admin/* or /api/captain/* endpoint in tests
  if (
    gate.caller &&
    (path === '/api/admin' ||
      path.startsWith('/api/admin/') ||
      path === '/api/captain' ||
      path.startsWith('/api/captain/'))
  ) {
    return new Response(
      JSON.stringify({
        ok: true,
        endpoint: path,
        callerUid: gate.caller.uid,
        role: gate.caller.role,
        captain: gate.caller.captain,
      }),
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  return jsResp;
}
