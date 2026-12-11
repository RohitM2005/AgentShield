export type ApiMode = 'mock' | 'live';

export interface FrontendRuntimeConfig {
  mode: ApiMode;
  baseUrl: string;
  configError: string | null;
}

function parseUrl(value: string, path: 'api' | 'origin'): URL | null {
  // Check the raw path too. URL would normalize dot segments and several ambiguous host spellings.
  const parts = /^(https?):\/\/([A-Za-z0-9.:[\]-]+)(\/[^?#]*)?$/.exec(value);
  if (!parts) return null;
  const [, , authority, pathname = ''] = parts;
  if (path === 'api' ? !/^\/api\/?$/.test(pathname) : !/^\/?$/.test(pathname)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname;
    const portSuffix = authority.slice(host.length);
    if (authority.slice(0, host.length).toLowerCase() !== host ||
        (portSuffix && !/^:[1-9][0-9]{0,4}$/.test(portSuffix))) return null;
    if (!host.startsWith('[') && !host.split('.').every(label =>
      /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))) return null;
    return url;
  } catch {
    return null;
  }
}

const APPROVED_DEMO_MOCK_ORIGINS = new Set(['http://127.0.0.1:8871', 'http://127.0.0.1:8872']);

export function resolveRuntimeConfig(env: {
  VITE_API_MODE?: string; VITE_API_BASE_URL?: string;
  VITE_APPROVED_LIVE_API_ORIGIN?: string; VITE_APPROVED_DEMO_MOCK_ORIGIN?: string;
}): FrontendRuntimeConfig {
  const requestedMode = env.VITE_API_MODE ?? 'mock';
  const mode = requestedMode === 'live' ? 'live' : 'mock';
  const fail = (configError: string): FrontendRuntimeConfig => ({ mode, baseUrl: '', configError });
  if (requestedMode !== 'mock' && requestedMode !== 'live') return fail('Set VITE_API_MODE to mock or live.');
  const url = parseUrl(env.VITE_API_BASE_URL ?? (mode === 'mock' ? 'http://127.0.0.1:8081/api' : ''), 'api');
  if (!url) return fail('Set VITE_API_BASE_URL to a valid absolute API URL ending in /api.');
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (mode === 'mock') {
    const rawDemoOrigin = env.VITE_APPROVED_DEMO_MOCK_ORIGIN ?? '';
    if (rawDemoOrigin) {
      const demo = parseUrl(rawDemoOrigin, 'origin');
      if (!demo || !APPROVED_DEMO_MOCK_ORIGINS.has(demo.origin) || url.origin !== demo.origin) {
        return fail('Mock mode requires the approved loopback mock endpoint or matching approved demo origin.');
      }
    } else if (url.origin !== 'http://127.0.0.1:8081') {
      return fail('Mock mode requires the approved loopback mock endpoint.');
    }
  } else if (loopback) {
    if (url.port !== '8080') return fail('Local live mode requires the approved loopback live port.');
  } else {
    const approved = parseUrl(env.VITE_APPROVED_LIVE_API_ORIGIN ?? '', 'origin');
    if (url.protocol !== 'https:' || approved?.origin !== url.origin) {
      return fail('Remote live mode requires HTTPS and an explicitly approved API origin.');
    }
  }
  return { mode, baseUrl: url.origin + '/api', configError: null };
}

export function validEndpoint(path: string): boolean {
  return /^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path);
}

const env = import.meta.env;
export const runtimeConfig = resolveRuntimeConfig({
  VITE_API_MODE: env?.VITE_API_MODE,
  VITE_API_BASE_URL: env?.VITE_API_BASE_URL,
  VITE_APPROVED_LIVE_API_ORIGIN: env?.VITE_APPROVED_LIVE_API_ORIGIN,
  VITE_APPROVED_DEMO_MOCK_ORIGIN: env?.VITE_APPROVED_DEMO_MOCK_ORIGIN,
});
