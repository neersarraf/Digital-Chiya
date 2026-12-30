export type SemverTuple = [number, number, number];

export function normalizeVersionString(raw: string | null | undefined): string {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^v/i, '');
  const match = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!match) return '1.0.0';
  return `${Number(match[1] || 0)}.${Number(match[2] || 0)}.${Number(match[3] || 0)}`;
}

export function parseSemver(raw: string | null | undefined): SemverTuple {
  const normalized = normalizeVersionString(raw);
  const [major, minor, patch] = normalized.split('.').map((n) => Number(n) || 0);
  return [major, minor, patch];
}

export function compareSemver(a: string | null | undefined, b: string | null | undefined): -1 | 0 | 1 {
  const va = parseSemver(a);
  const vb = parseSemver(b);
  for (let i = 0; i < 3; i += 1) {
    if (va[i] > vb[i]) return 1;
    if (va[i] < vb[i]) return -1;
  }
  return 0;
}

export function isNewerVersion(remoteVersion: string | null | undefined, currentVersion: string | null | undefined): boolean {
  if (!remoteVersion || !String(remoteVersion).trim()) return false;
  return compareSemver(remoteVersion, currentVersion) === 1;
}

export function isSafeUpdateDownloadUrl(raw: string | null | undefined): boolean {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return true; // empty means no direct APK configured (use PWA Service Worker update)
  if (trimmed.length > 1000) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:') return true;
    if (
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1')
    ) {
      return true;
    }
    return false;
  } catch {
    return false;
  }
}
