#!/usr/bin/env node
export function resolveOwnerEmail(rawEnvEmail?: string | undefined): string;
export function normalizeRoleClaims(claims: any): {};
export function areClaimsEqual(currentClaims: any, targetClaims: any): boolean;
/**
 * Discovers all Captain UIDs and emails across Firestore collections:
 * 1. `captains/{uid}` (status !== 'rejected' && status !== 'revoked')
 * 2. `users/{uid}` (role in ['captain', 'ambassador'] or isCaptain === true or isAmbassador === true)
 * 3. `publicProfiles/{uid}` (role in ['captain', 'ambassador'] or isCaptain === true or isAmbassador === true)
 * 4. `captainApplications/{id}` (status === 'approved')
 */
export function collectFirestoreCaptains(db: any): Promise<{
    captainUids: Set<any>;
    captainEmails: Set<any>;
    sourcesSummary: {
        'captains (collection)': number;
        'users.role/isCaptain': number;
        'publicProfiles.role/isCaptain': number;
        'captainApplications (status==approved)': number;
    };
}>;
export function runResetRoles(options: any): Promise<{
    dryRun: any;
    matchedOwnerEmail: any;
    matchedOwnerUid: any;
    totalAuthUsers: number;
    captainsPreservedCount: number;
    updatedClaimsCount: number;
    revokedCount: number;
    unchangedCount: number;
    sourcesSummary: {
        'captains (collection)': number;
        'users.role/isCaptain': number;
        'publicProfiles.role/isCaptain': number;
        'captainApplications (status==approved)': number;
    };
    userPlanRows: {
        uid: any;
        email: string;
        currentClaims: any;
        targetClaims: {};
        changed: boolean;
    }[];
}>;
export const DEFAULT_OWNER_EMAIL: "shsvirtualadmin@gmail.com";
