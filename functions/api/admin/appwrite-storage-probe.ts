import { requireSuperAdmin } from '../../_utils/adminRoleGate';
import { readStrictAdminSession, checkFirebaseAdminAccount } from '../../_utils/adminSessionStrict';
import { resolveConfiguredAuthHmacSecret } from '../../_utils/authHmacSecret';
import { verifyFirebaseIdToken, parseServiceAccountFromEnv, DEFAULT_FIREBASE_PROJECT_ID, type RewardsEnv, type VerifiedFirebaseToken } from '../../_utils/firestoreRestAdmin';
import { appwriteOwnerPreflight, appwriteEnabled, type AppwriteMcqEnv } from '../../_utils/appwriteMcqStore';

type Env=RewardsEnv & AppwriteMcqEnv;
const json=(data:unknown,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex'}});
type Dependencies={
 verify:typeof verifyFirebaseIdToken;
 strict:typeof readStrictAdminSession;
 account:typeof checkFirebaseAdminAccount;
 parse:typeof parseServiceAccountFromEnv;
 probe:(env:AppwriteMcqEnv)=>Promise<boolean>;
};
const defaults:Dependencies={
 verify:verifyFirebaseIdToken, strict:readStrictAdminSession, account:checkFirebaseAdminAccount,parse:parseServiceAccountFromEnv,
 probe:env=>appwriteOwnerPreflight(env)
};
export async function handleAppwriteStorageProbe(request:Request,env:Env,deps:Dependencies=defaults){
 const url=new URL(request.url);
 if(url.origin!=='https://boardly.cfd'||request.method!=='POST')return json({ok:false},404);
 if(request.headers.get('Origin')!==url.origin)return json({ok:false},403);
 try{
   let token:VerifiedFirebaseToken|null=null;
   const gate=await requireSuperAdmin({request,env,tokenVerifierOverride:async(header,pid)=>{
     token=await deps.verify(header,pid||env.FIREBASE_PROJECT_ID||DEFAULT_FIREBASE_PROJECT_ID,env);
     return token;
   }});
   if(!gate.ok)return gate.blockedResponse||json({ok:false},403);
   if(!token||!env.DB||env.MCQ_APPWRITE_PREFLIGHT!=='1'||appwriteEnabled(env))return json({ok:false,error:'Staging probe unavailable.'},503);
   const strict=await deps.strict(env.DB,token,request,resolveConfiguredAuthHmacSecret(env));
   if(strict.status!=='verified')return json({ok:false,error:'Verified superadmin session required.'},403);
   const account=deps.parse(env);
   if(!account)return json({ok:false,error:'Account verification unavailable.'},503);
   const active=await deps.account(account,token);
   if(active!=='active')return json({ok:false,error:'Account verification unavailable.'},active==='revoked'?403:503);
   if(!await deps.probe(env))return json({ok:false,error:'Appwrite rollback check failed.'},503);
   return json({ok:true,gate:'staging',rollbackVerified:true,empty:true});
 }catch{return json({ok:false,error:'Appwrite staging check failed. MCQ routing is unchanged.'},503);}
}
export const onRequest=(context:{request:Request;env:Env})=>handleAppwriteStorageProbe(context.request,context.env);
