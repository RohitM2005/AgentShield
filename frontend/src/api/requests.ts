import { apiClient } from './client';
import type { Decision, RequestListResponse, RequestStatus } from '../types/api';
import { isRequest, listResponse } from './validation';

export interface ListRequestsParams {
  page?: number;
  size?: number;
  status?: RequestStatus | '';
  decision?: Decision | '';
  search?: string;
  signal?: AbortSignal;
}

export async function listRequests(params: ListRequestsParams = {}): Promise<RequestListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.status) query.status = params.status;
  if (params.decision) query.decision = params.decision;
  if (params.search && params.search.trim()) query.search = params.search.trim().slice(0, 100);

  const response = await apiClient.get('/requests', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isRequest);
}
