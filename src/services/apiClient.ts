const envUrl = (import.meta as ImportMeta & { env?: Record<string, string | undefined> })
  .env?.VITE_AI_API_URL;

export const API_BASE_URL = (envUrl || 'http://127.0.0.1:8000').replace(/\/+$/, '');

export interface BackendDatasetSummary {
  success: boolean;
  source_filename: string | null;
  stats: {
    total_records: number;
    unique_projects: number;
    unique_parcels: number;
    unique_landowners: number;
    total_owner_parcel_records: number;
    delayed_unique_parcels: number;
    non_delayed_unique_parcels: number;
    delay_reason_distribution: Record<string, number>;
  };
}

export class ApiRequestError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
  }
}

export async function fetchWithAuth(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 5000,
): Promise<Response> {
  const token = window.localStorage.getItem('bhoomisetu_auth_token');
  const headers = new Headers(options.headers);

  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  // Do not force JSON Content-Type for FormData so the browser sets multipart boundaries.
  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetch(`${API_BASE_URL}${endpoint}`, {
      ...options,
      headers,
      signal: options.signal ?? controller.signal,
    });

    if (response.status === 401) {
      window.localStorage.removeItem('bhoomisetu_auth_token');
      throw new ApiRequestError('Unauthorized', 401);
    }

    return response;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function apiJson<T>(
  endpoint: string,
  options: RequestInit = {},
  timeoutMs = 5000,
): Promise<T> {
  const response = await fetchWithAuth(endpoint, options, timeoutMs);
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const payload = (await response.json()) as { detail?: string; message?: string };
      detail = payload.detail || payload.message || detail;
    } catch {
      // Ignore non-JSON error bodies.
    }
    throw new ApiRequestError(detail || `HTTP ${response.status}`, response.status);
  }
  return (await response.json()) as T;
}

export async function checkBackendHealth(timeoutMs = 1500): Promise<boolean> {
  try {
    const response = await fetchWithAuth('/health', { method: 'GET' }, timeoutMs);
    if (!response.ok) return false;
    const data = (await response.json()) as { status?: string };
    return data.status === 'healthy';
  } catch {
    return false;
  }
}

export async function getBackendDatasetSummary(
  timeoutMs = 2000,
): Promise<BackendDatasetSummary | null> {
  try {
    return await apiJson<BackendDatasetSummary>('/api/ai/dataset/summary', { method: 'GET' }, timeoutMs);
  } catch (err) {
    if (err instanceof ApiRequestError && err.status === 404) {
      return null;
    }
    return null;
  }
}

export async function getBackendProjectIds(timeoutMs = 2500): Promise<string[]> {
  try {
    const res = await apiJson<{ success: boolean; projects?: string[] }>(
      '/api/ai/dataset/projects',
      { method: 'GET' },
      timeoutMs,
    );
    return res.success && Array.isArray(res.projects) ? res.projects : [];
  } catch {
    return [];
  }
}
