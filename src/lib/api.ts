// Defaults to whatever host the page itself was loaded from (localhost on desktop,
// the LAN IP when opened from another device) so it works without hardcoding an IP.
const API_URL = import.meta.env.VITE_API_URL ?? `http://${window.location.hostname}:4000/api`;
const API_ORIGIN = API_URL.replace(/\/api\/?$/, "");
const TOKEN_KEY = "sh_token";

/** Resolve a relative upload path (e.g. `/api/uploads/...` or `/uploads/...`) to an absolute URL. */
export function resolveUploadUrl(path: string | null | undefined): string {
  if (!path) return "";
  return /^https?:\/\//.test(path) ? path : `${API_ORIGIN}${path}`;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null) {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const token = getToken();
  const res = await fetch(`${API_URL}${path}`, {
    method,
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  const data = res.status === 204 ? null : await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError((data as { error?: string } | null)?.error ?? res.statusText, res.status);
  }
  return data as T;
}

async function upload<T>(path: string, file: File, extraFields?: Record<string, string>): Promise<T> {
  const token = getToken();
  const form = new FormData();
  form.append("file", file);
  if (extraFields) {
    for (const [key, value] of Object.entries(extraFields)) form.append(key, value);
  }

  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: token ? { Authorization: `Bearer ${token}` } : undefined,
    body: form,
  });

  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError((data as { error?: string } | null)?.error ?? res.statusText, res.status);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>("GET", path),
  post: <T>(path: string, body?: unknown) => request<T>("POST", path, body),
  put: <T>(path: string, body?: unknown) => request<T>("PUT", path, body),
  patch: <T>(path: string, body?: unknown) => request<T>("PATCH", path, body),
  delete: <T>(path: string) => request<T>("DELETE", path),
  upload,
};
