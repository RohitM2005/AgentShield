import { apiClient } from './client';
import { agentStatusResponse, isAgent, listResponse, registrationResponse } from './validation';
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

  const response = await apiClient.get('/agents', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isAgent);
}

export async function registerAgent(payload: CreateAgentRequest, signal?: AbortSignal): Promise<RegisterAgentResult> {
  const body: CreateAgentRequest = { name: payload.name.trim() };
  const response = await apiClient.post('/agents', body, { signal });
  const value = response.headers['cache-control'];
  const cacheControlHeader = typeof value === 'string' ? value : null;
  const agent = registrationResponse(response.status === 201 ? response.data : null, cacheControlHeader);

  return {
    agent,
    cacheControlNoStore: true,
    cacheControlHeader,
  };
}

export async function updateAgentStatus(
  id: string,
  status: AgentStatus,
  signal?: AbortSignal,
): Promise<Agent> {
  const body: UpdateAgentStatusRequest = { status };
  const response = await apiClient.patch(`/agents/${encodeURIComponent(id)}/status`, body, { signal });
  return agentStatusResponse(response.status === 200 ? response.data : null, id, status);
}
