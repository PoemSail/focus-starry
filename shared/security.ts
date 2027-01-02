export const MAX_BACKUP_BYTES = 10 * 1024 * 1024;

const BLOCKED_LINUX_BINARIES = new Set([
  'sh', 'bash', 'zsh', 'dash', 'csh', 'tcsh', 'ksh', 'fish',
  'python', 'python2', 'python3', 'perl', 'ruby', 'php', 'lua', 'node', 'nodejs', 'deno', 'bun',
  'env', 'sudo', 'su', 'pkexec', 'doas', 'xdg-open', 'gio', 'curl', 'wget', 'nc', 'ncat', 'socat',
  'awk', 'gawk', 'sed', 'xargs', 'find', 'eval', 'exec',
]);

const BLOCKED_LINUX_SCRIPT_EXT_RE = /\.(sh|bash|zsh|dash|csh|fish|py|pl|rb|js|mjs|cjs|php|lua|desktop|bat|ps1|vbs|cmd)$/i;

/**
 * Validate a local executable target without arguments or shell metacharacters.
 * - Windows ('win32', default): bare `name.exe` or drive-qualified `C:\...\app.exe`.
 * - Linux ('linux'): bare safe binary name or absolute POSIX path (never scripts or shells).
 */
export function validateExecutableLaunchTarget(
  rawExe: string,
  platform: 'win32' | 'linux' | 'darwin' = 'win32'
): boolean {
  if (typeof rawExe !== 'string' || !rawExe || rawExe !== rawExe.trim()) return false;
  if (rawExe.includes('..') || /[\x00-\x1f\x7f<>|"?*&;^%!\x60$'()[\]{}~#]/u.test(rawExe)) {
    return false;
  }

  if (platform === 'linux' || platform === 'darwin') {
    if (rawExe.includes('\\') || /\s/.test(rawExe) || rawExe.includes('//')) return false;
    if (BLOCKED_LINUX_SCRIPT_EXT_RE.test(rawExe)) return false;

    let baseName = '';
    if (rawExe.startsWith('/')) {
      if (rawExe.length <= 1 || rawExe.endsWith('/')) return false;
      const parts = rawExe.slice(1).split('/');
      if (!parts.every((part) => part.length > 0 && /^[a-zA-Z0-9._+-]+$/.test(part))) return false;
      baseName = parts[parts.length - 1].toLowerCase();
    } else {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._+-]{0,63}$/.test(rawExe)) return false;
      baseName = rawExe.toLowerCase();
    }

    if (BLOCKED_LINUX_BINARIES.has(baseName)) return false;
    return true;
  }

  if (rawExe.includes('/')) return false;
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
