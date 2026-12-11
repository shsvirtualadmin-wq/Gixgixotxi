import { api, type ApiError } from '../lib/api';

type GeneratedPdfScope = 'question-paper' | 'results-report' | 'answer-key';

export class GeneratedPdfQuotaError extends Error {
  constructor(
    readonly code: 'AUTH_REQUIRED' | 'PLAN_REQUIRED' | 'QUOTA_EXCEEDED' | 'QUOTA_UNAVAILABLE',
    readonly used = 0,
    readonly limit = 0,
    readonly nextInMin = 0,
  ) {
    super(code === 'QUOTA_EXCEEDED'
      ? `Hourly PDF limit reached (${limit}/hour). Next download in ${Math.max(1, nextInMin)} min.`
      : code === 'AUTH_REQUIRED' || code === 'PLAN_REQUIRED'
        ? 'PDF downloads require an active Plus, Pro, or Max plan.'
        : 'Could not check your PDF download allowance. Please try again.');
    this.name = 'GeneratedPdfQuotaError';
  }
}

export async function consumeGeneratedPdfQuota(scope: GeneratedPdfScope): Promise<void> {
  try {
    const response = await api.post<{ success?: boolean }>(
      '/api/formulas/pdf-quota/consume',
      { scope },
      { requireAuth: true, silentErrorToast: true },
    );
    if (response?.success !== true) throw new GeneratedPdfQuotaError('QUOTA_UNAVAILABLE');
  } catch (error) {
    if (error instanceof GeneratedPdfQuotaError) throw error;
    const e = error as ApiError;
    const data = e?.data as { used?: number; limit?: number; nextInMin?: number } | undefined;
    if (e?.status === 429 && e?.code === 'QUOTA_EXCEEDED') {
      throw new GeneratedPdfQuotaError('QUOTA_EXCEEDED', data?.used, data?.limit, data?.nextInMin);
    }
    if (e?.status === 401) throw new GeneratedPdfQuotaError('AUTH_REQUIRED');
    if (e?.status === 403) throw new GeneratedPdfQuotaError('PLAN_REQUIRED');
    throw new GeneratedPdfQuotaError('QUOTA_UNAVAILABLE');
  }
}
