import { auth } from './firebase';

// Session token held strictly in memory (never stored in localStorage/sessionStorage)
let memorySessionToken: string | null = null;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token;
}

export function getMemorySessionToken(): string | null {
  return memorySessionToken;
}

export async function resolveBearerToken(): Promise<string | null> {
  if (memorySessionToken) return memorySessionToken;
  try {
    await auth.authStateReady();
    if (auth.currentUser) {
      return await auth.currentUser.getIdToken();
    }
  } catch {
    // Firebase user not signed in
  }
  return null;
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestInit & { requireToken?: boolean } = {},
): Promise<T> {
  const { requireToken = false, headers: initHeaders, ...rest } = options;
  const headers = new Headers(initHeaders);

  const token = await resolveBearerToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  } else if (requireToken) {
    throw new Error('Please sign in to continue.');
  }

  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const response = await fetch(path, { ...rest, headers });
  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await response.json() : await response.text();

  if (!response.ok) {
    const errMsg =
      typeof data === 'object' && data !== null && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${response.status})`;
    throw new Error(errMsg);
  }

  return data as T;
}
