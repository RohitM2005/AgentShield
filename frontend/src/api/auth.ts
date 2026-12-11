
import { apiClient } from './client';
import { loginResponse } from './validation';

export async function loginWithCredentials(credentials: { email: string; password: string }, signal?: AbortSignal) {
  const response = await apiClient.post('/auth/login', {
    email: credentials.email.trim(),
    password: credentials.password,
  }, { signal });
  return loginResponse(response.status === 200 ? response.data : null);
}
