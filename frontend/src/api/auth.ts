import { apiClient } from './client';
import { ApiClientError } from './errors';
import type { LoginResponse } from '../types/api';

export interface LoginCredentials {
  email: string;
  password: string;
}

function isValidLoginResponse(data: unknown): data is LoginResponse {
  if (!data || typeof data !== 'object') return false;
  const candidate = data as Partial<LoginResponse>;
  if (typeof candidate.token !== 'string' || !candidate.token.trim()) return false;
  if (typeof candidate.expiresAt !== 'string' || Number.isNaN(Date.parse(candidate.expiresAt))) return false;
  if (!candidate.user || typeof candidate.user !== 'object') return false;
  if (typeof candidate.user.id !== 'string' || !candidate.user.id.trim()) return false;
  if (typeof candidate.user.email !== 'string' || !candidate.user.email.trim()) return false;
  if (candidate.user.role !== 'ADMIN' && candidate.user.role !== 'APPROVER') return false;
  return true;
}

export async function loginWithCredentials(credentials: LoginCredentials): Promise<LoginResponse> {
  const response = await apiClient.post<unknown>('/auth/login', {
    email: credentials.email.trim(),
    password: credentials.password,
  });

  if (!isValidLoginResponse(response.data)) {
    throw new ApiClientError({
      kind: 'server',
      status: response.status,
      code: 'INVALID_LOGIN_RESPONSE',
      message: 'Authentication server returned an unexpected response shape.',
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    });
  }

  return response.data;
}
