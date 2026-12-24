export interface AuthPostgresSession {
  query<T extends Record<string, unknown>>(sql: string, values: readonly unknown[]): Promise<{rows:T[];rowCount:number}>;
}
export interface AuthPostgresConnection extends AuthPostgresSession {
  transaction<T>(action:(tx:AuthPostgresSession)=>Promise<T>):Promise<T>;
}
export class AuthStoreUnavailable extends Error {
  readonly code='AUTH_STORE_NOT_ACTIVE';
}
