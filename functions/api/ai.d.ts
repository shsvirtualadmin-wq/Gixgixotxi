import type { RewardsEnv } from '../_utils/firestoreRestAdmin';
export function handleCommonsMentorQuestion(request: Request, env: RewardsEnv): Promise<Response>;
export function handleAiMentorsRequest(request: Request, env: RewardsEnv): Promise<Response>;
export function onRequestOptions(): Promise<Response>;
export function onRequestGet(context: {request:Request;env:RewardsEnv}): Promise<Response>;
export function onRequestPost(context: {request:Request;env:RewardsEnv}): Promise<Response>;
