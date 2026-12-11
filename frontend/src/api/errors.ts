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
    // Network errors and authentication responses can carry sensitive server text.
    const code = `HTTP_${status}`;
    const requestId = null;

    if (status === 400) {
      return {
        kind: 'validation',
        status,
        code,
        message: 'The request payload or parameters were rejected.',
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
        message: 'Authentication failed or your session has expired.',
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
        message: 'You do not have permission to perform this operation.',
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
        message: 'The requested record was not found.',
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
        message: 'This operation conflicts with the current record state.',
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
        message: 'This approval window has expired.',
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
      message: 'The server reported an unexpected result. Refresh to verify the current state.',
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
      message: 'An unexpected client error occurred.',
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
