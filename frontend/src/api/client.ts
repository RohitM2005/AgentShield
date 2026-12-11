import axios, { type AxiosAdapter } from 'axios';
import { sessionBoundary, type SessionBoundary } from '../auth/session';
import { runtimeConfig, validEndpoint, type FrontendRuntimeConfig } from './config';
import { ApiClientError, normalizeApiError } from './errors';

let unauthorizedHandler: ((reason: string) => void) | null = null;
export function registerUnauthorizedHandler(handler: ((reason: string) => void) | null): void {
  unauthorizedHandler = handler;
}

export class ObsoleteRequest extends Error {
  constructor() { super('The request belongs to a previous view or session.'); }
}

interface RequestOptions {
  params?: Record<string, string | number>;
  signal?: AbortSignal;
}

export function createApiClient(config: FrontendRuntimeConfig, boundary: SessionBoundary,
  onUnauthorized: (reason: string) => void, adapter?: AxiosAdapter) {
  const http = axios.create({
    baseURL: config.baseUrl,
    adapter: adapter ?? 'fetch',
    fetchOptions: { redirect: 'error', credentials: 'omit' },
    withCredentials: false,
    timeout: 10000,
    headers: { 'Content-Type': 'application/json' },
  });

  async function send(method: 'GET' | 'POST' | 'PATCH', path: string, data?: unknown, options?: RequestOptions) {
    if (config.configError || !validEndpoint(path)) {
      throw new ApiClientError({
        kind: 'config', status: null, code: 'CONFIG_ERROR',
        message: config.configError ?? 'The API endpoint path is invalid.',
        requestId: null, isNetworkError: false, isAuthError: false, isForbiddenError: false,
      });
    }
    const generation = boundary.generation;
    const isLogin = method === 'POST' && path === '/auth/login';
    const token = isLogin ? null : boundary.tokenFor(generation);
    if ((!isLogin && !token) || options?.signal?.aborted) throw new ObsoleteRequest();
    const signal = options?.signal ? AbortSignal.any([generation, options.signal]) : generation;
    const current = () => !signal.aborted && boundary.isCurrent(generation);

    try {
      const response = await http.request<unknown>({
        method, url: path, data, params: options?.params, signal,
        headers: token ? { Authorization: `Bearer ${token}` } : undefined,
      });
      if (!current()) throw new ObsoleteRequest();
      return response;
    } catch (error) {
      if (!current() || axios.isCancel(error)) throw new ObsoleteRequest();
      const normalized = normalizeApiError(error);
      if (!isLogin && normalized.status === 401) {
        onUnauthorized('Your authentication session expired or was rejected (HTTP 401). Please sign in again.');
      }
      throw new ApiClientError(normalized);
    }
  }

  return {
    get: (path: string, options?: RequestOptions) => send('GET', path, undefined, options),
    post: (path: string, data: unknown, options?: RequestOptions) => send('POST', path, data, options),
    patch: (path: string, data: unknown, options?: RequestOptions) => send('PATCH', path, data, options),
  };
}

export const apiClient = createApiClient(runtimeConfig, sessionBoundary, reason => unauthorizedHandler?.(reason));
