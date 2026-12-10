export type ApiMode = 'mock' | 'live';

export interface FrontendRuntimeConfig {
  mode: ApiMode;
  baseUrl: string;
  configError: string | null;
}

const rawMode = (import.meta.env.VITE_API_MODE ?? 'mock').toString().trim().toLowerCase();
const rawBaseUrl = (import.meta.env.VITE_API_BASE_URL ?? '').toString().trim();

function resolveRuntimeConfig(): FrontendRuntimeConfig {
  if (rawMode !== 'mock' && rawMode !== 'live') {
    return {
      mode: 'mock',
      baseUrl: '',
      configError: `Unsupported VITE_API_MODE "${rawMode}". Expected "mock" or "live".`,
    };
  }

  if (rawMode === 'live') {
    if (!rawBaseUrl) {
      return {
        mode: 'live',
        baseUrl: '',
        configError:
          'VITE_API_BASE_URL must be configured for live mode. Never silently fall back to mock mode.',
      };
    }

    const normalizedLiveUrl = rawBaseUrl.replace(/\/+$/, '');
    if (/:8081(\/|$)/.test(normalizedLiveUrl)) {
      return {
        mode: 'live',
        baseUrl: '',
        configError:
          'VITE_API_MODE=live cannot target the loopback mock server port 8081.',
      };
    }

    return {
      mode: 'live',
      baseUrl: normalizedLiveUrl,
      configError: null,
    };
  }

  return {
    mode: 'mock',
    baseUrl: (rawBaseUrl || 'http://127.0.0.1:8081/api').replace(/\/+$/, ''),
    configError: null,
  };
}

export const runtimeConfig: FrontendRuntimeConfig = resolveRuntimeConfig();
