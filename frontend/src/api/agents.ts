import { apiClient } from './client';
import type {
  Agent,
  AgentListResponse,
  AgentStatus,
  CreateAgentRequest,
  CreateAgentResponse,
  UpdateAgentStatusRequest,
} from '../types/api';

export interface ListAgentsParams {
  page?: number;
  size?: number;
  status?: AgentStatus | '';
  search?: string;
  signal?: AbortSignal;
}

export interface RegisterAgentResult {
  agent: CreateAgentResponse;
  cacheControlNoStore: boolean;
  cacheControlHeader: string | null;
}

export async function listAgents(params: ListAgentsParams = {}): Promise<AgentListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.status) query.status = params.status;
  if (params.search && params.search.trim()) query.search = params.search.trim().slice(0, 100);

  const response = await apiClient.get<AgentListResponse>('/agents', {
    params: query,
    signal: params.signal,
  });
  return response.data;
}

export async function registerAgent(payload: CreateAgentRequest): Promise<RegisterAgentResult> {
  const body: CreateAgentRequest = { name: payload.name.trim() };
  const response = await apiClient.post<CreateAgentResponse>('/agents', body);

  const rawCacheControl = response.headers?.['cache-control'];
  const cacheControlHeader = typeof rawCacheControl === 'string' ? rawCacheControl : null;
  const cacheControlNoStore = Boolean(
    cacheControlHeader && cacheControlHeader.toLowerCase().includes('no-store'),
  );

  return {
    agent: response.data,
    cacheControlNoStore,
    cacheControlHeader,
  };
}

export async function updateAgentStatus(
  id: string,
  status: AgentStatus,
): Promise<Agent> {
  const body: UpdateAgentStatusRequest = { status };
  const response = await apiClient.patch<Agent>(`/agents/${encodeURIComponent(id)}/status`, body);
  return response.data;
}
