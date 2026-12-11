import { apiClient } from './client';
import { ApiClientError } from './errors';
import type {
  ApprovalDecisionRequest,
  RequestListResponse,
  RequestRecord,
} from '../types/api';

import { approvalResponse, listResponse, isRequest, UUID_V4_PATTERN } from './validation';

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

  const response = await apiClient.get('/requests/pending', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isRequest);
}

export async function submitApprovalDecision(
  original: RequestRecord,
  payload: ApprovalDecisionRequest,
  signal?: AbortSignal,
): Promise<RequestRecord> {
  const requestId = original.id;
  if (!UUID_V4_PATTERN.test(requestId)) {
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

  const response = await apiClient.post(
    `/approvals/${encodeURIComponent(requestId)}/decision`,
    body,
    { signal },
  );
  return approvalResponse(response.status === 200 ? response.data : null, original, payload.decision);
}
