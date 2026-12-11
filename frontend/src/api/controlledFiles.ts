import { apiClient } from './client';
import { ApiClientError } from './errors';
import type {
  ApprovalDecisionRequest,
  ControlledFileRequestListResponse,
  ControlledFileRequestRecord,
  ControlledFileRequestStatus,
  ControlledFileSandboxState,
  RetireSandboxRequest,
} from '../types/api';
import {
  controlledFileApprovalResponse,
  isControlledFileRequest,
  isControlledFileSandbox,
  listResponse,
  UUID_V4_PATTERN,
  verified,
} from './validation';

function assertUuidV4(id: string, code: string, message: string): void {
  if (!UUID_V4_PATTERN.test(id)) {
    throw new ApiClientError({
      kind: 'validation',
      status: 400,
      code,
      message,
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    });
  }
}

export interface ListControlledFilePendingParams {
  page?: number;
  size?: number;
  search?: string;
  signal?: AbortSignal;
}

export async function listPendingControlledFileRequests(
  params: ListControlledFilePendingParams = {},
): Promise<ControlledFileRequestListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.search && params.search.trim()) {
    query.search = params.search.trim().slice(0, 100);
  }
  const response = await apiClient.get('/controlled-files/requests/pending', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isControlledFileRequest);
}

export interface ListControlledFileRequestsParams {
  page?: number;
  size?: number;
  status?: ControlledFileRequestStatus;
  search?: string;
  signal?: AbortSignal;
}

export async function listControlledFileRequests(
  params: ListControlledFileRequestsParams = {},
): Promise<ControlledFileRequestListResponse> {
  const query: Record<string, string | number> = {
    page: params.page ?? 0,
    size: params.size ?? 20,
  };
  if (params.status) {
    query.status = params.status;
  }
  if (params.search && params.search.trim()) {
    query.search = params.search.trim().slice(0, 100);
  }
  const response = await apiClient.get('/controlled-files/requests', {
    params: query,
    signal: params.signal,
  });
  return listResponse(response.status === 200 ? response.data : null, isControlledFileRequest);
}

export async function getControlledFileSandbox(
  signal?: AbortSignal,
): Promise<ControlledFileSandboxState> {
  const response = await apiClient.get('/controlled-files/sandbox', { signal });
  return verified(response.status === 200 ? response.data : null, isControlledFileSandbox);
}

export async function submitControlledFileApprovalDecision(
  original: ControlledFileRequestRecord,
  payload: ApprovalDecisionRequest,
  signal?: AbortSignal,
): Promise<ControlledFileRequestRecord> {
  assertUuidV4(original.id, 'INVALID_REQUEST_ID', 'Request ID must be a valid UUID v4.');
  if (payload.comment.length < 2 || payload.comment.length > 500) {
    throw new ApiClientError({
      kind: 'validation',
      status: 400,
      code: 'INVALID_COMMENT_LENGTH',
      message: 'Comment must contain between 2 and 500 characters.',
      requestId: original.id,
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
    `/controlled-files/approvals/${encodeURIComponent(original.id)}/decision`,
    body,
    { signal },
  );
  return controlledFileApprovalResponse(
    response.status === 200 ? response.data : null,
    original,
    payload.decision,
  );
}

export async function reconcileControlledFileExecution(
  executionId: string,
  signal?: AbortSignal,
): Promise<ControlledFileRequestRecord> {
  assertUuidV4(executionId, 'INVALID_EXECUTION_ID', 'Execution ID must be a valid UUID v4.');
  const response = await apiClient.post(
    `/controlled-files/executions/${encodeURIComponent(executionId)}/reconcile`,
    undefined,
    { signal },
  );
  return verified(response.status === 200 ? response.data : null, isControlledFileRequest);
}

export async function retireControlledFileSandbox(
  sandboxInstanceId: string,
  payload: RetireSandboxRequest,
  signal?: AbortSignal,
): Promise<ControlledFileSandboxState> {
  assertUuidV4(sandboxInstanceId, 'INVALID_SANDBOX_ID', 'Sandbox ID must be a valid UUID v4.');
  if (payload.reason.trim().length < 2 || payload.reason.length > 500) {
    throw new ApiClientError({
      kind: 'validation',
      status: 400,
      code: 'INVALID_REASON_LENGTH',
      message: 'Retirement reason must contain between 2 and 500 characters.',
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    });
  }
  const body: RetireSandboxRequest = { reason: payload.reason.trim() };
  const response = await apiClient.post(
    `/controlled-files/sandboxes/${encodeURIComponent(sandboxInstanceId)}/retire`,
    body,
    { signal },
  );
  return verified(response.status === 200 ? response.data : null, isControlledFileSandbox);
}
