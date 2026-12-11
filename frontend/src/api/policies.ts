import { apiClient } from './client';
import type { PolicyListResponse } from '../types/api';
import { isPolicy, listResponse } from './validation';

export async function listPolicies(signal?: AbortSignal): Promise<PolicyListResponse> {
  const response = await apiClient.get('/policies', { signal });
  return listResponse(response.status === 200 ? response.data : null, isPolicy);
}
