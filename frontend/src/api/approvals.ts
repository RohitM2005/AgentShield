import { apiClient } from './client';
import { ApiClientError } from './errors';
import type {
  ApprovalDecisionRequest,
  RequestListResponse,
  RequestRecord,
} from '../types/api';

const UUID_V4_REGEX =
  /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$/;

export interface ListPendingRequestsParams {
  page?: number;
  size?: number;
  search?: string;
  signal?: AbortSignal;
}

export async function listPendingRequests(
  params: ListPendingRequestsParams = {},
): Promise<RequestListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.search && params.search.trim()) {
    query.search = params.search.trim().slice(0, 100);
  }

  const response = await apiClient.get<RequestListResponse>('/requests/pending', {
    params: query,
    signal: params.signal,
  });
  return response.data;
}

export async function submitApprovalDecision(
  requestId: string,
  payload: ApprovalDecisionRequest,
): Promise<RequestRecord> {
  if (!UUID_V4_REGEX.test(requestId)) {
    throw new ApiClientError({
      kind: 'validation',
      status: 400,
      code: 'INVALID_REQUEST_ID',
      message: 'Request ID must be a valid UUID v4.',
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    });
  }

  if (payload.comment.length < 2 || payload.comment.length > 500) {
    throw new ApiClientError({
      kind: 'validation',
      status: 400,
      code: 'INVALID_COMMENT_LENGTH',
      message: 'Comment must contain between 2 and 500 characters.',
      requestId,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    });
  }

  const body: ApprovalDecisionRequest = {
    decision: payload.decision,
    comment: payload.comment,
  };

  const response = await apiClient.post<RequestRecord>(
    `/approvals/${encodeURIComponent(requestId)}/decision`,
    body,
  );
  return response.data;
}
