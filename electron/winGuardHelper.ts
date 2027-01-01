import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import readline from 'node:readline';
import path from 'node:path';
import type { RunningWindowInfo } from '../shared/types';

const SELF_PROCESSES = new Set(['electron.exe', 'focus-starry.exe', 'focusstarry.exe', '拾星专注.exe']);

export interface ForegroundEvent {
  hwnd: string;
  pid: number;
  processName: string;
  windowTitle: string;
  executablePath: string;
}

export class WinGuardHelper {
  private proc: ChildProcessWithoutNullStreams | null = null;
  private scriptPath: string;
  private onForeground: (ev: ForegroundEvent) => void;
  private pendingRequests = new Map<
    string,
    { resolve: (val: unknown) => void; reject: (err: Error) => void; timer: NodeJS.Timeout }
  >();
  private reqCounter = 0;
  private ready = false;
  private watchProcs: string[] = [];
  private lastSentWatchKey = '';

  constructor(scriptPath: string, onForeground: (ev: ForegroundEvent) => void) {
    this.scriptPath = scriptPath;
    this.onForeground = onForeground;
  }

  start(): void {
    if (this.proc) return;
    const resolved = path.resolve(this.scriptPath);
    this.proc = spawn(
      'powershell.exe',
      [
        '-NoLogo',
        '-NoProfile',
        '-NonInteractive',
        '-ExecutionPolicy',
        'Bypass',
        '-File',
        resolved,
      ],
      {
        windowsHide: true,
        shell: false,
        stdio: ['pipe', 'pipe', 'pipe'],
      }
    );

    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on('line', (line) => {
      if (!line.trim()) return;
      try {
        const msg = JSON.parse(line) as Record<string, unknown>;
        if (msg.type === 'ready') {
          this.ready = true;
          this.flushWatchProcesses(true);
        } else if (msg.type === 'foreground') {
          this.onForeground({
            hwnd: String(msg.hwnd ?? ''),
            pid: Number(msg.pid ?? 0),
            processName: String(msg.processName ?? '').toLowerCase(),
            windowTitle: String(msg.windowTitle ?? ''),
            executablePath: String(msg.executablePath ?? ''),
          });
        } else if (msg.requestId && this.pendingRequests.has(String(msg.requestId))) {
          const id = String(msg.requestId);
          const pending = this.pendingRequests.get(id)!;
          clearTimeout(pending.timer);
          this.pendingRequests.delete(id);
          pending.resolve(msg);
        }
      } catch {
        console.error('[WinGuardHelper] Invalid helper message');
      }
    });

    this.proc.stderr.on('data', (chunk) => {
      const text = chunk.toString('utf8').trim();
      if (text) console.warn('[WinGuardHelper stderr]:', text);
    });

    this.proc.on('exit', () => {
      this.ready = false;
      this.proc = null;
      for (const [, p] of this.pendingRequests) {
        clearTimeout(p.timer);
        p.reject(new Error('WinGuardHelper exited'));
      }
      this.pendingRequests.clear();
    });
  }

  isRunning(): boolean {
    return Boolean(this.proc && !this.proc.killed && this.ready);
  }

  setWatchProcesses(procs: string[]): void {
    const clean = Array.from(
      new Set(procs.map((p) => p.trim().toLowerCase()).filter(Boolean))
    ).sort();
    this.watchProcs = clean;
    this.flushWatchProcesses(false);
  }

  private flushWatchProcesses(force: boolean): void {
    if (!this.proc || this.proc.killed || !this.ready) return;
    const key = this.watchProcs.join('|');
    if (!force && key === this.lastSentWatchKey) return;
    this.lastSentWatchKey = key;
    try {
      this.proc.stdin.write(`${JSON.stringify({ cmd: 'set_watch_procs', procs: this.watchProcs })}\n`, 'utf8');
    } catch {}
  }

  private sendCommand(payload: Record<string, unknown>, timeoutMs = 6000): Promise<Record<string, unknown>> {
    if (!this.proc || this.proc.killed) {
      return Promise.reject(new Error('WinGuardHelper not running'));
    }
    const requestId = `req-${++this.reqCounter}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pendingRequests.delete(requestId);
        reject(new Error(`WinGuardHelper command timed out: ${String(payload.cmd)}`));
      }, timeoutMs);

      this.pendingRequests.set(requestId, {
        resolve: (v) => resolve(v as Record<string, unknown>),
        reject,
        timer,
      });

      this.proc!.stdin.write(`${JSON.stringify({ ...payload, requestId })}\n`, 'utf8');
    });
  }

  async listRunningWindows(): Promise<RunningWindowInfo[]> {
    try {
      const res = await this.sendCommand({ cmd: 'list_windows' }, 8000);
      const items = Array.isArray(res.items) ? res.items : [];
      return items
        .map((raw) => {
          const it = raw as Record<string, unknown>;
          return {
            pid: Number(it.pid ?? 0),
            processName: String(it.processName ?? '').toLowerCase(),
            windowTitle: String(it.windowTitle ?? ''),
            executablePath: String(it.executablePath ?? ''),
            iconDataUrl: String(it.iconDataUrl ?? '') || undefined,
          };
        })
        .filter((it) => it.processName && !SELF_PROCESSES.has(it.processName));
    } catch (err) {
      console.error('[WinGuardHelper] listRunningWindows error:', err);
      return [];
    }
  }

  async listInstalledApps(): Promise<RunningWindowInfo[]> {
    try {
      const res = await this.sendCommand({ cmd: 'scan_installed_apps' }, 14000);
      const items = Array.isArray(res.items) ? res.items : [];
      return items
        .map((raw) => {
          const it = raw as Record<string, unknown>;
          return {
            pid: Number(it.pid ?? 0),
            processName: String(it.processName ?? '').toLowerCase(),
            windowTitle: String(it.windowTitle ?? ''),
            executablePath: String(it.executablePath ?? ''),
            iconDataUrl: String(it.iconDataUrl ?? '') || undefined,
          };
        })
        .filter((it) => it.processName && !SELF_PROCESSES.has(it.processName));
    } catch (err) {
      console.error('[WinGuardHelper] listInstalledApps error:', err);
      return this.listRunningWindows();
    }
  }

  async minimizeWindow(hwnd?: string): Promise<void> {
    if (!hwnd) return;
    try {
      await this.sendCommand({ cmd: 'minimize', hwnd }, 2000);
    } catch {}
  }

  async focusWindow(hwnd?: string): Promise<void> {
    if (!hwnd) return;
    try {
      await this.sendCommand({ cmd: 'focus_hwnd', hwnd }, 2000);
    } catch {}
  }

  stop(): void {
    if (!this.proc) return;
    try {
      this.proc.stdin.write(`${JSON.stringify({ cmd: 'quit' })}\n`, 'utf8');
    } catch {}
    setTimeout(() => {
      try {
        this.proc?.kill();
      } catch {}
      this.proc = null;
    }, 300);
  }
}
