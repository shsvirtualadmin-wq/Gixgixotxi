// Server-only staging transport. Never use a database owner credential or KV
// cache for authentication, and never silently fall back to D1 on a failed query.
import { Client } from 'pg';
import { AuthStoreUnavailable, type AuthPostgresConnection, type AuthPostgresSession } from './authPostgresTypes';

export type AuthHyperdriveBinding = { connectionString: string };
type Row = Record<string,unknown>;
type ClientLike = {
 connect():Promise<void>;
 query(sql:string,values?:unknown[]):Promise<{rows:Row[];rowCount:number|null}>;
 end():Promise<void>;
};
type ClientFactory=(configuration:{connectionString:string;connectionTimeoutMillis:number;query_timeout:number})=>ClientLike;
const defaultFactory:ClientFactory=configuration=>new Client(configuration) as unknown as ClientLike;

export class AuthHyperdriveConnection implements AuthPostgresConnection {
 constructor(private readonly binding:AuthHyperdriveBinding, private readonly factory:ClientFactory=defaultFactory){}
 private async use<T>(action:(client:ClientLike)=>Promise<T>):Promise<T>{
   if(!this.binding?.connectionString)throw new AuthStoreUnavailable('Authentication connection unavailable');
   let client:ClientLike|undefined;
   try {
     try {
       client=this.factory({connectionString:this.binding.connectionString,connectionTimeoutMillis:6000,query_timeout:8000});
       await client.connect();
     } catch {
       throw new AuthStoreUnavailable('Authentication database request failed');
     }
     // Domain errors (invalid username, rate limit, etc.) still reach the caller.
     return await action(client);
   } finally {
     if(client)await client.end().catch(()=>{});
   }
 }
 private async safeQuery(client:ClientLike,sql:string,values:unknown[]=[]){
   try { return await client.query(sql,values); }
   catch { throw new AuthStoreUnavailable('Authentication database request failed'); }
 }
 private session(client:ClientLike):AuthPostgresSession{
   return {query:async <T extends Row>(sql:string,values:readonly unknown[])=>{
     const r=await this.safeQuery(client,sql,[...values]);
     return {rows:r.rows as T[],rowCount:r.rowCount??0};
   }};
 }
 async query<T extends Row>(sql:string,values:readonly unknown[]){
   return this.use(client=>this.session(client).query<T>(sql,values));
 }
 async transaction<T>(action:(tx:AuthPostgresSession)=>Promise<T>){
   return this.use(async client=>{
     await this.safeQuery(client,'BEGIN');
     try {
       await this.safeQuery(client,"SET LOCAL statement_timeout = '7s'");
       const result=await action(this.session(client));
       await this.safeQuery(client,'COMMIT');
       return result;
     }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
   });
 }
}

// This proof uses only database role and schema state, not student data. No
// routing is enabled by a successful probe. It must be guarded by superadmin
// session verification before exposing any status.
export async function verifyAuthHyperdriveStaging(connection:AuthPostgresSession){
 const r=await connection.query<{restricted:boolean;gate_write_denied:boolean;rls_active:boolean;state:string}>(`
 SELECT current_user='boardly_auth_runtime' AND NOT rolbypassrls AND NOT rolsuper
   AND NOT rolcreatedb AND NOT rolcreaterole AND NOT pg_has_role(current_user,'neon_superuser','MEMBER') AS restricted,
   NOT has_table_privilege(current_user,'boardly_auth.auth_migration_gate','UPDATE') AS gate_write_denied,
   row_security_active('boardly_auth.login_rate_limits') AS rls_active,
   (SELECT state FROM boardly_auth.auth_migration_gate WHERE singleton=1) AS state
 FROM pg_roles WHERE rolname=current_user`,[]);
 const row=r.rows[0];
 if(r.rows.length!==1||row.restricted!==true||row.gate_write_denied!==true||row.rls_active!==true||row.state!=='staging')
   throw new AuthStoreUnavailable('Authentication staging connection not verified');
 return {connected:true,restricted:true,gate:'staging' as const};
}

// Fixed synthetic probe: the restricted role must not read the owner-seeded
// fixture or insert a row while staging. The transaction aborts if an insert
// unexpectedly succeeds, so even a misconfigured RLS policy cannot leave data.
export async function runAuthStagingPermissionProbe(connection:AuthPostgresConnection) {
 return connection.transaction(async tx=>{
   const proof=await verifyAuthHyperdriveStaging(tx);
   const check=await tx.query<{visible:boolean;active_count:string|number}>(`
     SELECT EXISTS(SELECT 1 FROM boardly_auth.login_rate_limits WHERE key='__boardly_staging_read_probe_20261224__') AS visible,
       (SELECT count(*) FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
        WHERE n.nspname='boardly_auth' AND c.relkind='r' AND c.relname<>'auth_migration_gate'
          AND c.relrowsecurity AND row_security_active(c.oid)) AS active_count`,[]);
   if(check.rows.length!==1||check.rows[0].visible!==false||Number(check.rows[0].active_count)!==26)
     throw new AuthStoreUnavailable('Authentication staging read policy not verified');
   await tx.query(`DO $probe$ BEGIN
      BEGIN
        INSERT INTO boardly_auth.login_rate_limits(key,attempts,window_start,blocked_until,updated_at)
        VALUES('__boardly_staging_write_probe_20261224__',1,0,0,0);
      EXCEPTION WHEN insufficient_privilege THEN RETURN;
      END;
      RAISE EXCEPTION 'Staging unexpectedly allowed a runtime write';
   END $probe$`,[]);
   return {...proof, protectedTables:26, fixtureHidden:true, insertDenied:true, routing:'D1' as const};
 });
}
