import axios from 'axios';
import { runtimeConfig } from './config';
import { ApiClientError, normalizeApiError } from './errors';

let inMemoryTokenProvider: () => string | null = () => null;
let unauthorizedHandler: ((reason?: string) => void) | null = null;

export function registerTokenProvider(provider: () => string | null): void {
  inMemoryTokenProvider = provider;
}

export function registerUnauthorizedHandler(handler: ((reason?: string) => void) | null): void {
  unauthorizedHandler = handler;
}

export const apiClient = axios.create({
  baseURL: runtimeConfig.baseUrl || undefined,
  timeout: 10000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use((config) => {
  if (runtimeConfig.configError) {
    return Promise.reject(
      new ApiClientError({
        kind: 'config',
        status: null,
        code: 'CONFIG_ERROR',
        message: runtimeConfig.configError,
        requestId: null,
        isNetworkError: false,
        isAuthError: false,
        isForbiddenError: false,
      }),
    );
  }

  const requestUrl = config.url ?? '';
  const isLoginEndpoint = requestUrl === '/auth/login' || requestUrl.endsWith('/auth/login');
  const token = inMemoryTokenProvider();

  if (token && !isLoginEndpoint) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: unknown) => {
    const normalized = normalizeApiError(error);

    if (axios.isAxiosError(error) && error.response?.status === 401) {
      const reqUrl = error.config?.url ?? '';
      const isLoginEndpoint = reqUrl === '/auth/login' || reqUrl.endsWith('/auth/login');
      if (!isLoginEndpoint && unauthorizedHandler) {
        unauthorizedHandler('Your authentication session expired or was rejected (HTTP 401). Please sign in again.');
      }
    }

    // Note: HTTP 403 Forbidden never logs out the user; callers render an unauthorized notice.
    return Promise.reject(new ApiClientError(normalized));
  },
);
