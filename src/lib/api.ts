export class ApiError extends Error {
  status: number;
  unauthorized: boolean;
  offline: boolean;

  constructor(message: string, status: number, options?: { unauthorized?: boolean; offline?: boolean }) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.unauthorized = Boolean(options?.unauthorized);
    this.offline = Boolean(options?.offline);
  }
}

export async function apiFetchJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    credentials: 'same-origin',
    redirect: 'manual',
    ...init,
  });

  if (res.type === 'opaqueredirect' || res.status === 401 || res.status === 403) {
    window.__cdNet?.clearAllAuth();
    throw new ApiError('Authentication required.', res.status || 401, { unauthorized: true });
  }

  let data: unknown = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok) {
    const payload = (data && typeof data === 'object' ? data : {}) as {
      error?: string;
      offline?: boolean;
    };
    throw new ApiError(payload.error || `Request failed (${res.status}).`, res.status, {
      offline: res.status === 503 && Boolean(payload.offline),
    });
  }

  return data as T;
}
