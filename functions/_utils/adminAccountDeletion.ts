import { inspectServiceAccountForCustomToken, getServiceAccountAccessToken, verifyFirebaseIdToken,
  DEFAULT_FIREBASE_PROJECT_ID, resolveConfiguredOwnerEmail, type RewardsEnv } from './firestoreRestAdmin';
import { requireSuperAdmin } from './adminRoleGate';
import { checkFirebaseAdminAccount, readStrictAdminSession } from './adminSessionStrict';
import { resolveConfiguredAuthHmacSecret } from './authHmacSecret';

const reply = (data: object, status = 200) =>
  Response.json(data, {status, headers: {'Cache-Control':'private, no-store'}});
const deny = (error:string,status=403) => reply({ok:false,error},status);

// Only account-owned identity/security data; keep financial and immutable audit records.
const accountRecords = [
  ['guest_sessions','uid'], ['device_account_sessions','user_id'], ['sessions','user_id'],
  ['trusted_devices','user_id'], ['user_2fa_backup_codes','user_id'], ['user_2fa','user_id'],
  ['email_verification_codes','user_id'], ['pending_2fa_challenges','user_id'], ['email_verification_sessions','user_id'],
  ['user_welcome_status','user_uid'], ['user_read_announcements','user_uid'],
  ['daily_starter_usage','uid'], ['daily_test_starts','uid'], ['daily_practice_completions','uid'], ['arena_attempt_sessions','user_uid'], ['user_plus_badge','user_id'], ['user_pro_badge','user_id'],
  ['user_koban_style','user_id'], ['user_stickers','user_id'],
  ['user_usernames','uid'], ['guest_accounts','uid'], ['user_roles','uid'],
] as const;

export async function handleAdminAccountDeletion(request: Request, env: RewardsEnv): Promise<Response> {
  const url = new URL(request.url);
  if (request.method !== 'POST') return deny('Method not allowed.',405);
  if (url.protocol !== 'https:' || !['boardly.cfd','www.boardly.cfd'].includes(url.hostname) ||
      request.headers.get('origin') !== url.origin) return deny('Account deletion requires the production Boardly site.');
  if (!env.DB) return deny('Account storage unavailable.',503);
  const token = await verifyFirebaseIdToken(request.headers.get('authorization'),env.FIREBASE_PROJECT_ID || DEFAULT_FIREBASE_PROJECT_ID,env).catch(()=>null);
  if (!token) return deny('Authentication required.',401);
  const gate = await requireSuperAdmin({request,env,tokenVerifierOverride:async()=>token});
  if (!gate.ok || !gate.caller) return gate.blockedResponse || deny('Super Admin access required.');
  const raw = await request.json().catch(()=>({})) as Record<string,unknown>;
  const uid=String(raw.targetUid || '').trim();
  if (!/^[\w-]{1,128}$/.test(uid) || uid===gate.caller.uid || uid.startsWith('guest_')) return deny('Choose a registered student account.',400);
  const account=inspectServiceAccountForCustomToken(env);
  if (!account.ok) return deny('Firebase account storage credentials unavailable.',503);
  try {
    const session = await readStrictAdminSession(env.DB, token, request, resolveConfiguredAuthHmacSecret(env));
    if (session.status === 'revoked') return reply({ok:false,error:'This admin session was revoked. Sign in again to continue.',code:'SESSION_REVOKED'},401);
    if (session.status === 'factor_required') return reply({ok:false,error:'Verify your admin sign-in before deleting an account.',code:'ADMIN_VERIFICATION_REQUIRED'},403);
    if (session.status !== 'verified') return deny('Verify the email address on your admin account before deleting an account.');
    const actorStatus = await checkFirebaseAdminAccount(account.sa, token);
    if (actorStatus === 'revoked') return reply({ok:false,error:'This admin session was revoked. Sign in again to continue.',code:'SESSION_REVOKED'},401);
    if (actorStatus !== 'active') return deny('Firebase could not verify the admin account.',503);
    const db=env.DB;
    const roleRow=await db.prepare('SELECT role,email FROM user_roles WHERE uid=?1').bind(uid).first<{role:string;email:string}>();
    if (roleRow && (['admin','superadmin','super_admin'].includes(String(roleRow.role).toLowerCase()) ||
      String(roleRow.email || '').trim().toLowerCase()===resolveConfiguredOwnerEmail(env))) return deny('Protected administrator account.');
    // Optional tables differ by deployment. Verify their exact known columns before
    // issuing a fixed, parameterized deletion; never delete records based on email.
    const statements=[];
    for(const [table,column] of accountRecords) {
      const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?1").bind(table).first();
      if(!exists) continue;
      const fields=await db.prepare(`PRAGMA table_info(${table})`).all<{name:string}>();
      if(!fields.results.some(field=>field.name===column)) throw new Error('Unexpected account storage schema');
      statements.push(db.prepare(`DELETE FROM ${table} WHERE ${column}=?1`).bind(uid));
    }
    const bearer=await getServiceAccountAccessToken(account.sa);
    const base=`https://identitytoolkit.googleapis.com/v1/projects/${encodeURIComponent(account.sa.project_id)}`;
    const headers={Authorization:`Bearer ${bearer}`,'Content-Type':'application/json'};
    const lookup=async()=>{
      const res=await fetch(base+'/accounts:lookup',{method:'POST',headers,body:JSON.stringify({localId:[uid]})});
      if(!res.ok) throw new Error('Firebase lookup failed');
      const data=await res.json() as {users?:Array<{localId:string;email?:string;customAttributes?:string}>};
      if(!data || (data.users!==undefined && !Array.isArray(data.users))) throw new Error('Invalid lookup response');
      return data.users?.find(user=>user.localId===uid) ?? null;
    };
    const target=await lookup();
    if(target) {
      const claims=JSON.parse(target.customAttributes || '{}');
      if(claims.superAdmin===true || claims.admin===true || ['admin','superadmin','super_admin'].includes(String(claims.role || '').toLowerCase()) ||
        String(target.email || '').trim().toLowerCase()===resolveConfiguredOwnerEmail(env)) return deny('Protected administrator account.');
      const deleted=await fetch(base+'/accounts:delete',{method:'POST',headers,body:JSON.stringify({localId:uid})});
      if(!deleted.ok) throw new Error('Firebase account deletion failed');
    }
    if(await lookup()) throw new Error('Firebase account is still present');
    if(statements.length) {
      const results=await db.batch(statements);
      if(results.some(result=>!result.success)) throw new Error('D1 cleanup failed');
    }
    for(const [table,column] of accountRecords) {
      const exists=await db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?1").bind(table).first();
      if(exists && await db.prepare(`SELECT 1 FROM ${table} WHERE ${column}=?1 LIMIT 1`).bind(uid).first()) throw new Error('Account record remains');
    }
    return reply({ok:true,firebaseAuthDeleted:true,cloudflareD1Deleted:true});
  } catch {
    return deny('Account cleanup could not be fully verified. Retry the same account deletion.',503);
  }
}
