import { apiClient } from './client';
import type { PolicyListResponse } from '../types/api';

export async function listPolicies(signal?: AbortSignal): Promise<PolicyListResponse> {
  const response = await apiClient.get<PolicyListResponse>('/policies', { signal });
  return response.data;
}
