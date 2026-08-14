const TOKEN_KEY = "msm_token";

export function getToken(): string {
  return window.localStorage.getItem(TOKEN_KEY) || "";
}

export function setToken(token: string): void {
  window.localStorage.setItem(TOKEN_KEY, token);
}

export function clearToken(): void {
  window.localStorage.removeItem(TOKEN_KEY);
}

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface ApiOptions extends RequestInit {
  skipAuth?: boolean;
}

export async function api<T = any>(path: string, options: ApiOptions = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (options.body && !(options.body instanceof FormData) && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const token = getToken();
  if (token && !options.skipAuth && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${token}`);
  }

  const res = await fetch(path, { ...options, headers });
  let payload: any = null;
  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    payload = await res.json().catch(() => null);
  } else {
    payload = await res.text().catch(() => "");
  }

  if (!res.ok) {
    if (res.status === 401) {
      clearToken();
      window.dispatchEvent(new Event("msm-auth-expired"));
    }
    const msg =
      payload && typeof payload === "object"
        ? payload.message || payload.error || res.statusText
        : res.statusText;
    throw new ApiError(res.status, payload?.error ?? res.statusText, msg);
  }

  return payload as T;
}

// 从 { success, data } 中取 data
export function apiData<T>(payload: any, fallback?: T): T {
  if (payload && typeof payload === "object" && "data" in payload) {
    return payload.data as T;
  }
  return (fallback ?? payload) as T;
}
