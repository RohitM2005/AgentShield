import { apiClient } from './client';
import type { AuditEventListResponse } from '../types/api';

export const UUID_V4_PATTERN =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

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

  const response = await apiClient.get<AuditEventListResponse>('/audit', {
    params: query,
    signal: params.signal,
  });
  return response.data;
}
