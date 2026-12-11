import { apiClient } from './client';
import type { AuditEventListResponse } from '../types/api';

import { isAuditEvent, listResponse } from './validation';
export { UUID_V4_PATTERN } from './validation';

export interface ListAuditEventsParams {
  page?: number;
  size?: number;
  requestId?: string;
  eventType?: string;
  search?: string;
  signal?: AbortSignal;
}

export async function listAuditEvents(
  params: ListAuditEventsParams = {},
): Promise<AuditEventListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.requestId && params.requestId.trim()) {
    query.requestId = params.requestId.trim();
  }
  if (params.eventType && params.eventType.trim()) {
    query.eventType = params.eventType.trim().slice(0, 64);
  }
  if (params.search && params.search.trim()) {
    query.search = params.search.trim().slice(0, 100);
  }

  const response = await apiClient.get('/audit', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isAuditEvent);
}
