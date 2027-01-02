import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');

const IGNORED_DIRS = new Set(['node_modules', 'dist-electron', 'dist-renderer', 'release', '.git']);
const BINARY_EXTS = new Set(['.ico', '.png', '.jpg', '.jpeg', '.webp', '.woff', '.woff2', '.ttf', '.exe', '.zip', '.asar', '.deb', '.AppImage', '.gz']);

const FORBIDDEN_FILES = [
  'electron/lanServer.ts',
  'scripts/migrate-pomodoro.ts',
  'scripts/migrate-pomodoro.mjs',
  'tests/lanServer.test.ts',
  '启动专注星空.bat',
  '启动专注星空.vbs',
  'assets/starpause.ico',
  'webdav-config.json',
  'starpause-state.json',
  'focus-starry-state.json',
];

const SELF_SCRIPT = path.resolve(__dirname, 'audit-release.mjs');

const PRIVACY_PATTERNS = [
  { name: 'Personal handle (poem)', regex: /\bpoem\b/i },
  { name: 'Local Windows drive path (D:\\Anything)', regex: /d:\\+anything/i },
  { name: 'Local Windows user directory (C:\\Users\\...)', regex: /c:\\+users\\+[^\\/\s"']+/i },
  { name: 'Personal university/internal domain', regex: /(sqz\.ac\.cn|10\.220\.)/i },
  { name: 'Legacy personal app reference', regex: /(pomodoro-timer|番茄小憩)/i },
  { name: 'Personal default QQ whitelist', regex: /customFocusRules\s*:\s*\[\s*['"]qq\.exe['"]\s*\]/i },
];

const IP_HYGIENE_PATTERNS = [
  { name: 'Third-party brand identifier (StarPause)', regex: /starpause/i, ignoreFiles: new Set(['.gitignore']) },
  { name: 'Reference screenshot comment (ipad/ios)', regex: /\b(ipad|ios)\d+\b/i },
  { name: 'Matches-official comment', regex: /matches\s+official/i },
  { name: 'Third-party app title in code (专注星空)', regex: /专注星空/, ignoreFiles: new Set(['README.md']) },
  { name: 'Verbatim third-party slogan', regex: /这次，需要打开吗/ },
];

const SECURITY_PATTERNS = [
  { name: 'LAN server binding (0.0.0.0)', regex: /listen\([^)]*['"]0\.0\.0\.0['"]/i },
  { name: 'Wildcard CORS header', regex: /Access-Control-Allow-Origin['"]\s*,\s*['"]\*['"]/i },
  { name: 'Explicit nodeIntegration: true', regex: /nodeIntegration\s*:\s*true/i },
  { name: 'Explicit contextIsolation: false', regex: /contextIsolation\s*:\s*false/i },
  { name: 'Explicit sandbox: false', regex: /sandbox\s*:\s*false/i },
  { name: 'Explicit webSecurity: false', regex: /webSecurity\s*:\s*false/i },
];

function walkFiles(dir) {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (IGNORED_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...walkFiles(full));
    } else if (entry.isFile()) {
      if (path.resolve(full) === SELF_SCRIPT) continue;
      if (entry.name === 'package-lock.json') continue;
      const ext = path.extname(entry.name).toLowerCase();
      if (!BINARY_EXTS.has(ext)) out.push(full);
    }
  }
  return out;
}

const failures = [];

// 1. Forbidden files check
for (const rel of FORBIDDEN_FILES) {
  if (fs.existsSync(path.join(root, rel))) {
    failures.push(`[FORBIDDEN FILE] ${rel} must not exist in open-source release`);
  }
}

// 2. Pattern checks across all source files
const files = walkFiles(root);
for (const filePath of files) {
  const rel = path.relative(root, filePath).replace(/\\/g, '/');
  const content = fs.readFileSync(filePath, 'utf8');
  const lines = content.split(/\r?\n/);

  for (const check of [...PRIVACY_PATTERNS, ...IP_HYGIENE_PATTERNS, ...SECURITY_PATTERNS]) {
    if (check.ignoreFiles?.has(rel)) continue;
    lines.forEach((line, idx) => {
      if (check.regex.test(line)) {
        failures.push(`[${check.name}] ${rel}:${idx + 1} -> ${line.trim().slice(0, 120)}`);
      }
    });
  }
}

// 3. Structural security checks in electron/main.ts
const mainTsPath = path.join(root, 'electron/main.ts');
if (fs.existsSync(mainTsPath)) {
  const mainSrc = fs.readFileSync(mainTsPath, 'utf8');
  const bwCount = (mainSrc.match(/new BrowserWindow\(/g) || []).length;
  const sandboxCount = (mainSrc.match(/sandbox\s*:\s*true/g) || []).length;
  if (bwCount === 0 || sandboxCount < bwCount) {
    failures.push(
      `[SANDBOX] electron/main.ts has ${bwCount} BrowserWindow(s) but only ${sandboxCount} 'sandbox: true' declarations`
    );
  }
  if (/LanSyncServer|lanServer/i.test(mainSrc)) {
    failures.push('[LAN_DISABLED] electron/main.ts still references LanSyncServer/lanServer');
  }
  if (!/will-navigate/.test(mainSrc)) {
    failures.push('[NAVIGATION_GUARD] electron/main.ts is missing will-navigate navigation guard');
  }
  if (!/safeStorage/.test(mainSrc)) {
    failures.push('[CREDENTIAL_ENCRYPTION] electron/main.ts does not wire Electron safeStorage');
  }
  if (!/basic_text/.test(mainSrc)) {
    failures.push('[LINUX_KEYRING_GUARD] electron/main.ts must reject Linux safeStorage basic_text backend');
  }
} else {
  failures.push('[MISSING] electron/main.ts not found');
}

// 3b. Linux guard helper shell-injection prevention check
const linuxGuardPath = path.join(root, 'electron/linuxGuardHelper.ts');
if (fs.existsSync(linuxGuardPath)) {
  const linuxSrc = fs.readFileSync(linuxGuardPath, 'utf8');
  const hasChildExec =
    /shell\s*:\s*true/.test(linuxSrc) ||
    /import[^;\n]*\bexec\b[^;\n]*from\s+['"]node:child_process['"]/.test(linuxSrc) ||
    /(?<![.\w])exec\s*\(/.test(linuxSrc) ||
    /\bexecSync\s*\(/.test(linuxSrc) ||
    /\bsh\s+-c\b/.test(linuxSrc);
  if (hasChildExec) {
    failures.push('[LINUX_SHELL_INJECTION] electron/linuxGuardHelper.ts must use execFile without shell invocation');
  }
} else {
  failures.push('[MISSING] electron/linuxGuardHelper.ts not found');
}

// 4. Plaintext password protection check in electron/store.ts
const storeTsPath = path.join(root, 'electron/store.ts');
if (fs.existsSync(storeTsPath)) {
  const storeSrc = fs.readFileSync(storeTsPath, 'utf8');
  if (!/passwordEncrypted/.test(storeSrc)) {
    failures.push('[STORE_ENCRYPTION] electron/store.ts must persist encrypted credentials (passwordEncrypted), not plaintext password');
  }
}

if (failures.length > 0) {
  console.error(`\n[audit:release] FAILED with ${failures.length} issue(s):\n`);
  for (const f of failures) {
    console.error(`  - ${f}`);
  }
  process.exit(1);
}

console.log(`[audit:release] PASSED (${files.length} source files scanned, 0 privacy/IP/security violations).`);
