import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { RunningWindowInfo } from '../shared/types';
import { validateExecutableLaunchTarget } from '../shared/security';
import type { ForegroundEvent } from './winGuardHelper';

const SAFE_XID_RE = /^(?:0x[0-9a-f]{1,16}|[1-9]\d{0,18})$/i;
const MAX_DESKTOP_FILE_BYTES = 64 * 1024;
const MAX_ICON_BYTES = 128 * 1024;
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

const GENERIC_WRAPPERS = new Set([
  'electron',
  'node',
  'python',
  'python3',
  'java',
  'apprun',
  'main',
  'wrapper',
  'flatpak',
  'snap',
  'bwrap',
]);

const IGNORED_DESKTOP_PROCS = new Set([
  'sh',
  'bash',
  'zsh',
  'dash',
  'fish',
  'env',
  'sudo',
  'pkexec',
  'xdg-open',
  'electron',
  'focusstarry',
  'focus-starry',
]);

function execFileText(cmd: string, args: string[], timeoutMs = 1800): Promise<string | null> {
  return new Promise((resolve) => {
    try {
      execFile(
        cmd,
        args,
        {
          timeout: timeoutMs,
          maxBuffer: 1024 * 1024,
          windowsHide: true,
        },
        (err, stdout) => {
          if (err) {
            resolve(null);
            return;
          }
          resolve(typeof stdout === 'string' ? stdout : String(stdout ?? ''));
        }
      );
    } catch {
      resolve(null);
    }
  });
}

function isSafeXid(id?: string): id is string {
  return typeof id === 'string' && SAFE_XID_RE.test(id.trim()) && id.trim().toLowerCase() !== '0x0';
}

function stripExe(name: string): string {
  const clean = name.trim().toLowerCase();
  return clean.endsWith('.exe') ? clean.slice(0, -4) : clean;
}

function readProcInfo(pid: number): { processName: string; executablePath: string } {
  if (!Number.isSafeInteger(pid) || pid <= 0) {
    return { processName: '', executablePath: '' };
  }
  let executablePath = '';
  try {
    executablePath = fs.readlinkSync(`/proc/${pid}/exe`).replace(/\s*\(deleted\)$/, '');
  } catch {}

  let comm = '';
  try {
    comm = fs.readFileSync(`/proc/${pid}/comm`, 'utf8').trim().toLowerCase();
  } catch {}

  const exeBase = executablePath ? path.basename(executablePath).toLowerCase() : '';
  const processName = exeBase || comm;
  return { processName, executablePath };
}

function parseXpropStringValue(raw: string): string {
  const m = /=\s*"((?:[^"\\]|\\.)*)"/.exec(raw);
  if (!m) return '';
  return m[1]
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, '\\')
    .trim();
}

function parseWmClass(raw: string): string {
  const matches = Array.from(raw.matchAll(/"([^"]+)"/g));
  if (matches.length === 0) return '';
  return matches[0][1].trim().toLowerCase();
}

function extractDesktopExecutable(execLine: string): string | null {
  const cleaned = execLine
    .replace(/%[fFuUdDnNickvm]/g, '')
    .trim();
  if (!cleaned) return null;

  // Tokenize quoted or unquoted args without invoking a shell
  const tokens: string[] = [];
  const re = /"([^"]+)"|'([^']+)'|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(cleaned)) !== null) {
    tokens.push(m[1] ?? m[2] ?? m[3]);
  }
  if (tokens.length === 0) return null;

  let idx = 0;
  // Skip leading `env` and `KEY=VALUE` assignments
  if (path.basename(tokens[idx]) === 'env') {
    idx++;
    while (idx < tokens.length && /^[A-Za-z_][A-Za-z0-9_]*=/.test(tokens[idx])) {
      idx++;
    }
  }
  const candidate = tokens[idx];
  if (!candidate) return null;
  return validateExecutableLaunchTarget(candidate, 'linux') ? candidate : null;
}

function loadPngIconDataUrl(iconNameOrPath: string): string | undefined {
  const raw = iconNameOrPath.trim();
  if (!raw || raw.includes('..') || raw.includes('\0')) return undefined;

  const candidates: string[] = [];
  if (path.isAbsolute(raw)) {
    if (raw.toLowerCase().endsWith('.png')) candidates.push(raw);
  } else {
    const cleanName = path.basename(raw).replace(/\.(png|svg|xpm)$/i, '');
    if (!/^[a-zA-Z0-9._+-]+$/.test(cleanName)) return undefined;
    const home = os.homedir();
    const dirs = [
      path.join(home, '.local/share/icons/hicolor/64x64/apps'),
      path.join(home, '.local/share/icons/hicolor/48x48/apps'),
      path.join(home, '.local/share/icons/hicolor/128x128/apps'),
      '/usr/share/icons/hicolor/64x64/apps',
      '/usr/share/icons/hicolor/48x48/apps',
      '/usr/share/icons/hicolor/128x128/apps',
      '/usr/share/icons/hicolor/256x256/apps',
      '/usr/share/pixmaps',
      '/var/lib/flatpak/exports/share/icons/hicolor/64x64/apps',
      '/var/lib/flatpak/exports/share/icons/hicolor/128x128/apps',
    ];
    for (const dir of dirs) {
      candidates.push(path.join(dir, `${cleanName}.png`));
    }
  }

  for (const filePath of candidates) {
    try {
      const stat = fs.statSync(filePath);
      if (!stat.isFile() || stat.size <= 8 || stat.size > MAX_ICON_BYTES) continue;
      const buf = fs.readFileSync(filePath);
      if (buf.subarray(0, 8).equals(PNG_MAGIC)) {
        return `data:image/png;base64,${buf.toString('base64')}`;
      }
    } catch {}
  }
  return undefined;
}

export function parseDesktopEntry(content: string): {
  name: string;
  executablePath: string;
  processName: string;
  iconDataUrl?: string;
} | null {
  const lines = content.split(/\r?\n/);
  let inMainSection = false;
  let typeVal = '';
  let noDisplay = false;
  let hidden = false;
  let nameDefault = '';
  let nameZh = '';
  let execVal = '';
  let iconVal = '';

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('[') && line.endsWith(']')) {
      inMainSection = line === '[Desktop Entry]';
      continue;
    }
    if (!inMainSection) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim();

    if (key === 'Type') typeVal = val;
    else if (key === 'NoDisplay') noDisplay = val.toLowerCase() === 'true';
    else if (key === 'Hidden') hidden = val.toLowerCase() === 'true';
    else if (key === 'Name') nameDefault = val;
    else if (key === 'Name[zh_CN]' || key === 'Name[zh]') nameZh = val;
    else if (key === 'Exec') execVal = val;
    else if (key === 'Icon') iconVal = val;
  }

  if (typeVal !== 'Application' || noDisplay || hidden || !execVal) return null;
  const executablePath = extractDesktopExecutable(execVal);
  if (!executablePath) return null;
  const processName = path.basename(executablePath).toLowerCase();
  if (!processName || IGNORED_DESKTOP_PROCS.has(processName)) return null;

  const displayName = nameZh || nameDefault || processName;
  const lowerDisplay = displayName.toLowerCase();
  if (/(uninstall|卸载|crash|bugreport|setup|updater)/.test(lowerDisplay)) return null;

  return {
    name: displayName,
    executablePath,
    processName,
    iconDataUrl: iconVal ? loadPngIconDataUrl(iconVal) : undefined,
  };
}

export class LinuxGuardHelper {
  private onForeground: (ev: ForegroundEvent) => void;
  private onReady?: () => void;
  private pollTimer: NodeJS.Timeout | null = null;
  private pollInFlight = false;
  private stopped = true;
  private ready = false;
  private hasXprop = false;
  private hasXdotool = false;
  private hasWmctrl = false;
  private watchProcs = new Set<string>();
  private lastAutoMinMs = new Map<string, number>();
  private lastKey = '';

  constructor(onForeground: (ev: ForegroundEvent) => void, onReady?: () => void) {
    this.onForeground = onForeground;
    this.onReady = onReady;
  }

  start(): void {
    if (!this.stopped) return;
    this.stopped = false;
    void this.initAndStartPolling();
  }

  private async initAndStartPolling(): Promise<void> {
    if (this.stopped) return;
    const display = process.env.DISPLAY?.trim();
    if (!display) {
      this.ready = false;
      return;
    }

    const [xpropOut, xdotoolOut, wmctrlOut] = await Promise.all([
      execFileText('xprop', ['-root', '_NET_ACTIVE_WINDOW'], 1200),
      execFileText('xdotool', ['--version'], 1200),
      execFileText('wmctrl', ['-m'], 1200),
    ]);

    if (this.stopped) return;
    this.hasXprop = Boolean(xpropOut && /_NET_ACTIVE_WINDOW/.test(xpropOut));
    this.hasXdotool = Boolean(xdotoolOut);
    this.hasWmctrl = Boolean(wmctrlOut);

    if (!this.hasXprop) {
      this.ready = false;
      return;
    }

    this.ready = true;
    try {
      this.onReady?.();
    } catch {}

    void this.pollOnce();
    this.pollTimer = setInterval(() => {
      void this.pollOnce();
    }, 250);
  }

  isRunning(): boolean {
    return !this.stopped && this.ready && this.hasXprop;
  }

  setWatchProcesses(procs: string[]): void {
    const next = new Set<string>();
    for (const raw of procs) {
      const clean = raw.trim().toLowerCase();
      if (!clean) continue;
      next.add(clean);
      const bare = stripExe(clean);
      if (bare) next.add(bare);
    }
    this.watchProcs = next;
  }

  private async inspectX11Window(xid: string): Promise<ForegroundEvent | null> {
    if (!isSafeXid(xid)) return null;
    const out = await execFileText(
      'xprop',
      ['-id', xid, '_NET_WM_PID', 'WM_CLASS', '_NET_WM_NAME', 'WM_NAME'],
      1000
    );
    if (!out) return null;

    let pid = 0;
    let wmClass = '';
    let utf8Title = '';
    let fallbackTitle = '';

    for (const line of out.split(/\r?\n/)) {
      if (line.startsWith('_NET_WM_PID')) {
        const m = /=\s*(\d+)/.exec(line);
        if (m) pid = Number.parseInt(m[1], 10) || 0;
      } else if (line.startsWith('WM_CLASS')) {
        wmClass = parseWmClass(line);
      } else if (line.startsWith('_NET_WM_NAME')) {
        utf8Title = parseXpropStringValue(line);
      } else if (line.startsWith('WM_NAME')) {
        fallbackTitle = parseXpropStringValue(line);
      }
    }

    const procInfo = readProcInfo(pid);
    let processName = procInfo.processName || wmClass;
    if (GENERIC_WRAPPERS.has(processName) && wmClass && !GENERIC_WRAPPERS.has(wmClass)) {
      processName = wmClass;
    }
    if (!processName) return null;

    return {
      hwnd: xid,
      pid,
      processName: processName.toLowerCase(),
      windowTitle: utf8Title || fallbackTitle,
      executablePath: procInfo.executablePath,
    };
  }

  private async pollOnce(): Promise<void> {
    if (this.stopped || this.pollInFlight || !this.hasXprop) return;
    this.pollInFlight = true;
    try {
      const rootOut = await execFileText('xprop', ['-root', '_NET_ACTIVE_WINDOW'], 1000);
      if (!rootOut || this.stopped) return;
      const match = /window id #\s*(0x[0-9a-f]+)/i.exec(rootOut);
      const xid = match?.[1];
      if (!isSafeXid(xid)) return;

      const ev = await this.inspectX11Window(xid);
      if (!ev || this.stopped) return;

      // Instant minimize for actively watched processes
      const bare = stripExe(ev.processName);
      if (this.watchProcs.has(ev.processName) || this.watchProcs.has(bare)) {
        const now = Date.now();
        const prev = this.lastAutoMinMs.get(bare) ?? 0;
        if (now - prev > 1200) {
          this.lastAutoMinMs.set(bare, now);
          void this.minimizeWindow(ev.hwnd);
        }
      }

      const key = `${ev.hwnd}|${ev.processName}|${ev.windowTitle}`;
      if (key !== this.lastKey) {
        this.lastKey = key;
        this.onForeground(ev);
      }
    } finally {
      this.pollInFlight = false;
    }
  }

  async listRunningWindows(): Promise<RunningWindowInfo[]> {
    if (!this.hasXprop) return [];
    const listOut = await execFileText('xprop', ['-root', '_NET_CLIENT_LIST'], 1500);
    if (!listOut) return [];
    const xids = Array.from(listOut.matchAll(/0x[0-9a-f]+/gi)).map((m) => m[0]);
    const results: RunningWindowInfo[] = [];
    const seen = new Set<string>();

    for (const xid of xids.slice(0, 48)) {
      if (!isSafeXid(xid)) continue;
      const ev = await this.inspectX11Window(xid);
      if (!ev || !ev.processName) continue;
      if (IGNORED_DESKTOP_PROCS.has(ev.processName)) continue;
      if (seen.has(ev.processName)) continue;
      seen.add(ev.processName);
      results.push({
        pid: ev.pid,
        processName: ev.processName,
        windowTitle: ev.windowTitle || ev.processName,
        executablePath: ev.executablePath,
      });
    }
    return results;
  }

  async listInstalledApps(): Promise<RunningWindowInfo[]> {
    const map = new Map<string, RunningWindowInfo & { running?: boolean }>();

    // 1. Running visible windows first
    const running = await this.listRunningWindows();
    for (const item of running) {
      map.set(item.processName, { ...item, running: true });
    }

    // 2. Scan standard XDG desktop entry directories (works on both X11 and Wayland)
    const home = os.homedir();
    const dirs = [
      path.join(home, '.local/share/applications'),
      '/usr/local/share/applications',
      '/usr/share/applications',
      '/var/lib/flatpak/exports/share/applications',
      '/var/lib/snapd/desktop/applications',
    ];

    let filesRead = 0;
    for (const dir of dirs) {
      if (filesRead >= 300) break;
      let entries: fs.Dirent[];
      try {
        entries = fs.readdirSync(dir, { withFileTypes: true });
      } catch {
        continue;
      }
      for (const entry of entries) {
        if (filesRead >= 300) break;
        if (!entry.isFile() || !entry.name.endsWith('.desktop')) continue;
        filesRead++;
        const fullPath = path.join(dir, entry.name);
        try {
          const stat = fs.statSync(fullPath);
          if (!stat.isFile() || stat.size > MAX_DESKTOP_FILE_BYTES) continue;
          const parsed = parseDesktopEntry(fs.readFileSync(fullPath, 'utf8'));
          if (!parsed || map.has(parsed.processName)) continue;
          map.set(parsed.processName, {
            pid: 0,
            processName: parsed.processName,
            windowTitle: parsed.name,
            executablePath: parsed.executablePath,
            iconDataUrl: parsed.iconDataUrl,
            running: false,
          });
        } catch {}
      }
    }

    const priority = [
      'wechat',
      'weixin',
      'qq',
      'linuxqq',
      'bilibili',
      'steam',
      'discord',
      'telegram-desktop',
      'netease-cloud-music',
      'feishu',
      'bytedance-feishu',
      'obsidian',
      'zotero',
      'code',
    ];

    return Array.from(map.values())
      .sort((a, b) => {
        const pa = priority.indexOf(a.processName);
        const pb = priority.indexOf(b.processName);
        const ra = pa >= 0 ? pa : 999;
        const rb = pb >= 0 ? pb : 999;
        if (ra !== rb) return ra - rb;
        if (Boolean(a.running) !== Boolean(b.running)) return a.running ? -1 : 1;
        return a.windowTitle.localeCompare(b.windowTitle);
      })
      .slice(0, 80)
      .map(({ running: _running, ...info }) => info);
  }

  async minimizeWindow(hwnd?: string): Promise<void> {
    if (!isSafeXid(hwnd)) return;
    if (this.hasXdotool) {
      await execFileText('xdotool', ['windowminimize', hwnd.trim()], 1200);
      return;
    }
    if (this.hasWmctrl) {
      await execFileText('wmctrl', ['-i', '-r', hwnd.trim(), '-b', 'add,hidden'], 1200);
    }
  }

  async focusWindow(hwnd?: string): Promise<void> {
    if (!isSafeXid(hwnd)) return;
    if (this.hasWmctrl) {
      await execFileText('wmctrl', ['-i', '-a', hwnd.trim()], 1200);
      return;
    }
    if (this.hasXdotool) {
      await execFileText('xdotool', ['windowactivate', hwnd.trim()], 1200);
    }
  }

  async forceFocusWindow(hwnd?: string): Promise<void> {
    await this.focusWindow(hwnd);
  }

  stop(): void {
    this.stopped = true;
    this.ready = false;
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
  }
}
