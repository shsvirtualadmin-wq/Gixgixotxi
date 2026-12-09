import { api } from '@/lib/api';

export type MockRegistration = {
  id: string;
  title: string;
  subject: string;
  startsAt: number;
  opensAt: number;
  closesAt: number;
  registered?: boolean;
};
type RegistrationState = { mock: MockRegistration | null; serverTimeMs: number };
type RegistrationSettings = { opensAt: number | null; closesAt: number | null; startsAt: number | null };
const base = '/api/grand-line-registration';
const opts = { requireAuth: true, silentErrorToast: true };
const url = (id: string) => `${base}?testId=${encodeURIComponent(id)}`;
export const listOpenMockRegistrations = () =>
  api.get<{ mocks: MockRegistration[]; serverTimeMs: number }>(base, opts);
export const getMockRegistration = (id: string) => api.get<RegistrationState>(url(id), opts);
export const registerForMock = (id: string) => api.post<RegistrationState>(url(id), {}, opts);
export const getMockRegistrationSettings = (id: string) =>
  api.get<RegistrationSettings>(`${url(id)}&view=settings`, opts);
export const saveMockRegistrationSettings = (id: string, value: { enabled: false } | {
  enabled: true; opensAt: number; closesAt: number
}) => api.post<RegistrationSettings>(`${url(id)}&view=settings`, value, opts);
