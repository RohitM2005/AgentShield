import { apiClient } from './client';
import type { Decision, RequestListResponse, RequestStatus } from '../types/api';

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

  const response = await apiClient.get<RequestListResponse>('/requests', {
    params: query,
    signal: params.signal,
  });
  return response.data;
}
