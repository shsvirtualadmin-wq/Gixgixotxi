#!/usr/bin/env node
/**
 * Pure read-only reconciliation calculator.
 * Given canonical `follows` docs, `users` docs, and `publicProfiles` docs, computes
 * the exact dry-run mismatch report without mutating any input or external state.
 * @param {{followDocs?: Array<Record<string, any>>, userDocs?: Array<Record<string, any>>, publicProfileDocs?: Array<Record<string, any>>}} [options]
 */
export function computeFollowCountAuditReport({ followDocs, userDocs, publicProfileDocs, }?: {
    followDocs?: Array<Record<string, any>>;
    userDocs?: Array<Record<string, any>>;
    publicProfileDocs?: Array<Record<string, any>>;
}): {
    dryRun: boolean;
    mutatedDocuments: number;
    generatedAt: string;
    summary: {
        totalFollowDocs: number;
        validUniqueEdges: number;
        selfFollowAnomalies: number;
        duplicateEdges: number;
        malformedEdges: number;
        usersScanned: number;
        publicProfilesScanned: number;
        mismatchedUsersCount: number;
        mismatchedPublicProfilesCount: number;
        totalAffectedUids: number;
    };
    mismatches: {
        uid: any;
        displayName: string;
        username: string;
        storedUsersFollowers: number | null;
        storedPublicFollowers: number | null;
        actualFollowers: any;
        storedUsersFollowing: number | null;
        storedPublicFollowing: number | null;
        actualFollowing: any;
        usersDocMismatch: boolean;
        publicProfileMismatch: boolean;
        maxDelta: number;
    }[];
};
