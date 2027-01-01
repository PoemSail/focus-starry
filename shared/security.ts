export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

/** Only a file name or a drive-qualified Windows path, never a command line. */
export function validateExecutableLaunchTarget(rawExe: string): boolean {
  if (typeof rawExe !== 'string' || !rawExe || rawExe !== rawExe.trim()) return false;
  if (rawExe.includes('..') || /[\/\x00-\x1f\x7f<>|"?*&;^%!\x60$']/u.test(rawExe)) return false;
  if (/^[a-z0-9._-]+\.exe$/i.test(rawExe)) return true;
  if (!/^[a-z]:\\[^:]+\.exe$/i.test(rawExe)) return false;
  return rawExe.slice(3).split('\\').every((part) =>
    part.length > 0 && !/[. ]$/.test(part) && !/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(part)
  );
}

export function sanitizeLaunchUrl(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const value = raw.trim();
  if (!/^https?:\/\/[^/\\\s]/i.test(value) || /[\\\x00-\x1f\x7f]/.test(value)) return undefined;
  try {
    const url = new URL(value);
    return url.username || url.password ? undefined : value;
  } catch {
    return undefined;
  }
}
