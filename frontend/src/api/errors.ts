import axios from 'axios';
import { runtimeConfig } from './config';

export type ApiErrorKind =
  | 'config'
  | 'network'
  | 'timeout'
  | 'validation'
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'expired'
  | 'server'
  | 'unknown';

export interface NormalizedApiError {
  kind: ApiErrorKind;
  status: number | null;
  code: string;
  message: string;
  requestId: string | null;
  isNetworkError: boolean;
  isAuthError: boolean;
  isForbiddenError: boolean;
}

interface RawErrorPayload {
  code?: unknown;
  message?: unknown;
  requestId?: unknown;
}

export class ApiClientError extends Error {
  readonly normalized: NormalizedApiError;

  constructor(normalized: NormalizedApiError) {
    super(normalized.message);
    this.name = 'ApiClientError';
    this.normalized = normalized;
  }
}

export function normalizeApiError(error: unknown): NormalizedApiError {
  if (error instanceof ApiClientError) {
    return error.normalized;
  }

  if (runtimeConfig.configError && error instanceof Error && error.message === runtimeConfig.configError) {
    return {
      kind: 'config',
      status: null,
      code: 'CONFIG_ERROR',
      message: runtimeConfig.configError,
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    };
  }

  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED' || error.code === 'ETIMEDOUT') {
      return {
        kind: 'timeout',
        status: null,
        code: 'REQUEST_TIMEOUT',
        message: `Request timed out waiting for ${runtimeConfig.baseUrl || 'the server'}.`,
        requestId: null,
        isNetworkError: true,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    if (!error.response) {
      const target = runtimeConfig.baseUrl || 'configured API endpoint';
      const modeHint =
        runtimeConfig.mode === 'mock'
          ? 'Ensure the mock server is running on http://127.0.0.1:8081.'
          : 'Ensure the live backend server is reachable.';
      return {
        kind: 'network',
        status: null,
        code: 'BACKEND_UNAVAILABLE',
        message: `Cannot connect to AgentShield API at ${target}. ${modeHint}`,
        requestId: null,
        isNetworkError: true,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    const status = error.response.status;
    const rawData = (error.response.data ?? {}) as RawErrorPayload;
    const code = typeof rawData.code === 'string' && rawData.code.trim() ? rawData.code.trim() : `HTTP_${status}`;
    const requestId = typeof rawData.requestId === 'string' ? rawData.requestId : null;
    const serverMsg =
      typeof rawData.message === 'string' && rawData.message.trim() ? rawData.message.trim() : null;

    if (status === 400) {
      return {
        kind: 'validation',
        status,
        code,
        message: serverMsg ?? 'The request payload or parameters were rejected.',
        requestId,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    if (status === 401) {
      return {
        kind: 'unauthorized',
        status,
        code,
        message: serverMsg ?? 'Authentication failed or your session has expired.',
        requestId,
        isNetworkError: false,
        isAuthError: true,
        isForbiddenError: false,
      };
    }

    if (status === 403) {
      return {
        kind: 'forbidden',
        status,
        code,
        message: serverMsg ?? 'You do not have permission to perform this operation.',
        requestId,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: true,
      };
    }

    if (status === 404) {
      return {
        kind: 'not_found',
        status,
        code,
        message: serverMsg ?? 'The requested record was not found.',
        requestId,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    if (status === 409) {
      return {
        kind: 'conflict',
        status,
        code,
        message: serverMsg ?? 'This operation conflicts with the current record state.',
        requestId,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    if (status === 410) {
      return {
        kind: 'expired',
        status,
        code,
        message: serverMsg ?? 'This approval window has expired.',
        requestId,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: false,
      };
    }

    return {
      kind: 'server',
      status,
      code,
      message: serverMsg ?? 'An internal server error occurred. Do not retry state-changing actions blindly.',
      requestId,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    };
  }

  if (error instanceof Error) {
    return {
      kind: 'unknown',
      status: null,
      code: 'CLIENT_ERROR',
      message: error.message,
      requestId: null,
      isNetworkError: false,
      isAuthError: false,
      isForbiddenError: false,
    };
  }

  return {
    kind: 'unknown',
    status: null,
    code: 'UNKNOWN_ERROR',
    message: 'An unexpected error occurred.',
    requestId: null,
    isNetworkError: false,
    isAuthError: false,
    isForbiddenError: false,
  };
}
