import {
  app,
  BrowserWindow,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  screen,
  session,
  shell,
  Tray,
  type NativeImage,
} from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import zlib from 'node:zlib';
import type {
  ActiveFocusState,
  AppState,
  BreakReminderDecision,
  BreakReminderPayload,
  DevicePlatform,
  DistractionNudge,
  FocusPhase,
  FocusSession,
  FocusTag,
  GuardRule,
  InterceptionDecision,
  InterceptionEvent,
  InterceptionPromptPayload,
  PositiveApp,
  RestDaySettings,
  RunningWindowInfo,
  RuntimeStatus,
  ScheduleShield,
  SessionActivityReport,
  StarRecord,
  SupervisionSettings,
  TempUnlockGrant,
  UserSettings,
  WebDavConfig,
} from '../shared/types';
import { ActivityClassifier } from '../shared/activityClassifier';
import { FocusSessionTracker, createSamplePreviewReport } from '../shared/activityTracker';
import { createStarForReward } from '../shared/astronomy';
import {
  getAllAliasesForRule,
  getCanonicalIdentity,
  normalizeProcessName,
  resolveCanonicalApp,
} from '../shared/guardApps';
import {
  evaluateGuardPolicy,
  getAppTodayUsage,
  matchesGuardRule,
  mergeAppStates,
  omitExecutablePaths,
} from '../shared/syncEngine';
import { MAX_BACKUP_BYTES, sanitizeLaunchUrl, validateExecutableLaunchTarget } from '../shared/security';
import { StateStore, type CredentialCipher } from './store';
import { syncWithWebDav, testWebDavConnection } from './webdavSync';
import { LinuxGuardHelper } from './linuxGuardHelper';
import { WinGuardHelper, type DesktopGuardHelper, type ForegroundEvent } from './winGuardHelper';

type RendererView = 'main' | 'capsule' | 'interception' | 'break-reminder' | 'nudge';

const DIST_RENDERER_DIR = path.resolve(__dirname, '..', 'dist-renderer');
const PRELOAD_PATH = path.resolve(__dirname, 'preload.cjs');
const devScript = path.resolve(__dirname, '..', 'electron', 'scripts', 'win-guard.ps1');
const packagedScript = path.join(process.resourcesPath, 'scripts', 'win-guard.ps1');
const scriptCandidates = app.isPackaged ? [packagedScript, devScript] : [devScript, packagedScript];
const WIN_GUARD_SCRIPT_PATH = scriptCandidates.find((candidate) => fs.existsSync(candidate)) ?? scriptCandidates[0];
const DEV_SERVER_URL = !app.isPackaged && sanitizeLaunchUrl(process.env.VITE_DEV_SERVER_URL);
const OFFLINE_CSP = "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self' data:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none';";

const CAPSULE_WIDTH = 332;
const CAPSULE_HEIGHT = 46;
const NUDGE_WIDTH = 368;
const NUDGE_HEIGHT = 174;
const NUDGE_AUTO_HIDE_MS = 8500;
const NUDGE_PREVIEW_AUTO_HIDE_MS = 6000;
const RESIST_COOLDOWN_MS = 5000;
const ALLOW_COOLDOWN_MS = 3000;
const CURRENT_DEVICE: DevicePlatform = process.platform === 'linux' ? 'linux' : 'windows';
const CURRENT_LAUNCH_PLATFORM: 'win32' | 'linux' = process.platform === 'linux' ? 'linux' : 'win32';

const SELF_PROCESS_NAMES = new Set([
  'electron.exe',
  'electron',
  'focus-starry.exe',
  'focus-starry',
  'focusstarry.exe',
  'focusstarry',
  '拾星专注.exe',
  '拾星专注',
]);

// Core singletons & runtime state
let store: StateStore;
let desktopGuard: DesktopGuardHelper | null = null;
let appIcon: NativeImage | null = null;
let tray: Tray | null = null;

const classifier = new ActivityClassifier();
const tracker = new FocusSessionTracker();
let latestForegroundSample: { processName: string; title: string; isSelf: boolean } = {
  processName: '',
  title: '',
  isSelf: true,
};
let latestForegroundEvent: ForegroundEvent | null = null;
let lastSessionReport: SessionActivityReport | null = null;
let lastEarnedStar: StarRecord | null = null;
let lastFocusTag: { tagId: string; tagName: string } | null = null;
let lastBroadcastLiveKey = '';
let promptCounter = 0;
let interceptionPromptSeq = 0;
let awaitingReadyPromptId: number | null = null;
let pendingOverlayShowTimer: NodeJS.Timeout | null = null;

let mainWindow: BrowserWindow | null = null;
let capsuleWindow: BrowserWindow | null = null;
let interceptionWindow: BrowserWindow | null = null;
let breakReminderWindow: BrowserWindow | null = null;
let secondaryBreakWindows: BrowserWindow[] = [];
let nudgeWindow: BrowserWindow | null = null;

let mainLoaded = false;
let capsuleLoaded = false;
let interceptionLoaded = false;
let breakReminderLoaded = false;
let nudgeLoaded = false;
let pendingNavTab: string | null = null;

let isQuitting = false;
let guardPaused = false;
let lastGuardActive = false;
let capsuleDragState: { cursorX: number; cursorY: number; winX: number; winY: number } | null = null;
let interceptionShortcutsRegistered = false;
let interceptionStage: 'pause' | 'unlock' = 'pause';

const activeTempUnlocks = new Map<string, TempUnlockGrant>();
const lastHwndByProc = new Map<string, string>();
const cooldownUntilByProc = new Map<string, number>();
let pendingInterception: InterceptionPromptPayload | null = null;
let pendingBreakReminder: BreakReminderPayload | null = null;
let breakAllowClose = false;
let pendingNudge: DistractionNudge | null = null;
let nudgeAutoHideTimer: NodeJS.Timeout | null = null;

let tickerTimer: NodeJS.Timeout | null = null;
let webDavTimer: NodeJS.Timeout | null = null;
let webDavSyncInFlight = false;

// ---------------------------------------------------------------------------
// Utilities & Programmatic 32x32 Cosmic Star PNG Icon
// ---------------------------------------------------------------------------

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC32_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makePngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

function createCosmicStarIcon(size = 32): NativeImage {
  const stride = 1 + size * 4;
  const raw = Buffer.alloc(size * stride);
  const cx = (size - 1) / 2;
  const cy = (size - 1) / 2;
  const badgeRadius = size * 0.47;

  const s1x = cx + size * 0.22;
  const s1y = cy - size * 0.22;
  const s2x = cx - size * 0.23;
  const s2y = cy + size * 0.20;

  for (let y = 0; y < size; y++) {
    const rowOffset = y * stride;
    raw[rowOffset] = 0; // PNG filter type: None

    for (let x = 0; x < size; x++) {
      const dx = x - cx;
      const dy = y - cy;
      const dist = Math.hypot(dx, dy);

      // Smooth anti-aliased circular cosmic medallion
      const badgeAlpha = clamp((badgeRadius - dist) / 1.2 + 0.5, 0, 1);
      if (badgeAlpha <= 0) continue;

      const radT = clamp(dist / badgeRadius, 0, 1);
      // Deep space indigo radial backdrop
      let r = 8 + radT * 18;
      let g = 15 + radT * 26;
      let b = 42 + radT * 58;

      // Subtle glowing indigo-cyan rim
      const rimDist = Math.abs(dist - (badgeRadius - 1.15));
      const rimGlow = clamp(1 - rimDist / 1.35, 0, 1) * 0.52;
      r += (96 - r) * rimGlow;
      g += (165 - g) * rimGlow;
      b += (250 - b) * rimGlow;

      // Soft nebula aura around central star
      const aura = Math.exp(-(dist * dist) / (size * size * 0.055)) * 0.72;
      r += (125 - r) * aura;
      g += (211 - g) * aura;
      b += (252 - b) * aura;

      // Crisp 4-pointed celestial star
      const nx = Math.abs(dx) / (size * 0.36);
      const ny = Math.abs(dy) / (size * 0.36);
      const astroid = Math.pow(nx, 0.58) + Math.pow(ny, 0.58);
      const starCore = clamp((1.0 - astroid) * 2.15, 0, 1);
      const innerCore = Math.exp(-(dist * dist) / (size * size * 0.008));

      const starWeight = clamp(starCore * 0.92 + innerCore * 0.55, 0, 1);
      r += (255 - r) * starWeight;
      g += (251 - g) * starWeight;
      b += (235 - b) * starWeight;

      // Warm golden companion sparkle (top-right)
      const d1 = Math.hypot(x - s1x, y - s1y);
      const sp1 = clamp(1 - d1 / (size * 0.075), 0, 1);
      if (sp1 > 0) {
        const w = sp1 * sp1 * 0.95;
        r += (253 - r) * w;
        g += (230 - g) * w;
        b += (138 - b) * w;
      }

      // Cool cyan companion sparkle (bottom-left)
      const d2 = Math.hypot(x - s2x, y - s2y);
      const sp2 = clamp(1 - d2 / (size * 0.065), 0, 1);
      if (sp2 > 0) {
        const w = sp2 * sp2 * 0.85;
        r += (186 - r) * w;
        g += (230 - g) * w;
        b += (253 - b) * w;
      }

      const px = rowOffset + 1 + x * 4;
      raw[px] = Math.round(clamp(r, 0, 255));
      raw[px + 1] = Math.round(clamp(g, 0, 255));
      raw[px + 2] = Math.round(clamp(b, 0, 255));
      raw[px + 3] = Math.round(badgeAlpha * 255);
    }
  }

  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0; // deflate
  ihdr[11] = 0; // adaptive filter
  ihdr[12] = 0; // non-interlaced

  const compressed = zlib.deflateSync(raw, { level: 9 });
  const pngBuffer = Buffer.concat([
    signature,
    makePngChunk('IHDR', ihdr),
    makePngChunk('IDAT', compressed),
    makePngChunk('IEND', Buffer.alloc(0)),
  ]);

  return nativeImage.createFromBuffer(pngBuffer);
}

// ---------------------------------------------------------------------------
// Renderer URL Resolver
// ---------------------------------------------------------------------------

function resolveRendererUrl(view: RendererView, extraParams?: Record<string, string>): string {
  const url = DEV_SERVER_URL
    ? new URL(DEV_SERVER_URL)
    : (() => {
        const indexPath = path.join(DIST_RENDERER_DIR, 'index.html');
        if (!fs.existsSync(indexPath)) {
          console.warn(
            `[Main] Renderer bundle not found at ${indexPath}. Run "npm run build:renderer" first.`
          );
        }
        return pathToFileURL(indexPath);
      })();

  url.searchParams.set('view', view);
  if (extraParams) {
    for (const [k, v] of Object.entries(extraParams)) {
      url.searchParams.set(k, v);
    }
  }
  return url.toString();
}

function isTrustedRendererUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    if (DEV_SERVER_URL) {
      return (url.protocol === 'http:' || url.protocol === 'https:') &&
        url.origin === new URL(DEV_SERVER_URL).origin && !url.username && !url.password;
    }
    if (url.protocol !== 'file:' || url.host) return false;
    // Only the bundled entry point receives the bridge. Query parameters select the view.
    return path.relative(DIST_RENDERER_DIR, fileURLToPath(url)) === 'index.html';
  } catch {
    return false;
  }
}

function hardenWindowNavigation(win: BrowserWindow): void {
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (sanitizeLaunchUrl(url)) void shell.openExternal(url).catch(() => {});
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault();
  });
  win.webContents.on('will-redirect', (event, url) => {
    if (!isTrustedRendererUrl(url)) event.preventDefault();
  });
}

function isTrustedIpcEvent(event: Electron.IpcMainInvokeEvent | Electron.IpcMainEvent): boolean {
  const frame = event.senderFrame;
  return !!frame && frame === event.sender.mainFrame && isTrustedRendererUrl(frame.url);
}

function handleTrustedIpc<Args extends unknown[]>(
  channel: string,
  handler: (event: Electron.IpcMainInvokeEvent, ...args: Args) => unknown
): void {
  ipcMain.handle(channel, (event, ...args: Args) => {
    if (!isTrustedIpcEvent(event)) throw new Error('Untrusted IPC sender');
    return handler(event, ...args);
  });
}

function onTrustedIpc<Args extends unknown[]>(
  channel: string,
  handler: (event: Electron.IpcMainEvent, ...args: Args) => void
): void {
  ipcMain.on(channel, (event, ...args: Args) => {
    if (!isTrustedIpcEvent(event)) return;
    handler(event, ...args);
  });
}

function syncSupervisionEngines(sup?: SupervisionSettings): void {
  const effective = sup ?? store?.getState().supervision;
  if (!effective) return;
  classifier.updateRules(
    effective.customFocusRules,
    effective.customDistractRules,
    effective.mixedPlatformsByTitle,
    effective.privacyRedactTitles === true
  );
  tracker.configure(effective.distractionGraceSeconds, effective.nudgeCooldownSeconds);
}

// ---------------------------------------------------------------------------
// Runtime Status & Broadcast Helpers
// ---------------------------------------------------------------------------

function computeGuardActive(): boolean {
  if (guardPaused) return false;
  if (process.platform !== 'win32' && process.platform !== 'linux') return false;
  return Boolean(desktopGuard?.isRunning());
}

async function buildRuntimeStatus(): Promise<RuntimeStatus> {
  return {
    guardActive: computeGuardActive(),
    activeTempUnlocks: Array.from(activeTempUnlocks.values()),
    liveMonitor: tracker.getLiveState(),
    lanInfo: null,
    webDav: store.getSafeWebDavConfig(),
    platform:
      process.platform === 'linux'
        ? 'linux'
        : process.platform === 'darwin'
          ? 'darwin'
          : 'win32',
  };
}

function sendToAllWindows(channel: string, payload: unknown): void {
  const windows: Array<BrowserWindow | null> = [
    mainWindow,
    capsuleWindow,
    interceptionWindow,
    breakReminderWindow,
    ...secondaryBreakWindows,
    nudgeWindow,
  ];
  for (const win of windows) {
    if (win && !win.isDestroyed()) {
      try {
        win.webContents.send(channel, payload);
      } catch {}
    }
  }
}

function syncInstantWatchProcesses(now = Date.now()): void {
  if (!desktopGuard || !store) return;
  if (guardPaused || pendingInterception !== null || pendingBreakReminder !== null) {
    desktopGuard.setWatchProcesses([]);
    return;
  }
  const state = store.getState();
  const focusRunning = Boolean(state.activeFocus?.running && !state.activeFocus?.paused);
  const procs = new Set<string>();
  for (const rule of state.rules) {
    if (rule.deleted || !rule.enabled) continue;
    const canonicalKey = getCanonicalIdentity(rule.processName);
    if (now < (cooldownUntilByProc.get(canonicalKey) ?? 0)) continue;
    const activeUnlock = activeTempUnlocks.get(canonicalKey);
    if (activeUnlock && activeUnlock.expiresAt > now) {
      if (!focusRunning || activeUnlock.grantedAt >= (state.activeFocus?.startedAt ?? 0)) {
        continue;
      }
    }
    const decision = evaluateGuardPolicy(rule, state, activeUnlock, now);
    if (decision.shouldIntercept) {
      for (const alias of getAllAliasesForRule(rule)) {
        procs.add(alias);
      }
    }
  }
  desktopGuard.setWatchProcesses(Array.from(procs));
}

function broadcastState(state: AppState): void {
  sendToAllWindows('state:changed', state);
  syncCapsuleVisibility();
  syncInstantWatchProcesses();
}

async function broadcastRuntimeStatus(): Promise<RuntimeStatus> {
  const status = await buildRuntimeStatus();
  sendToAllWindows('runtime:changed', status);
  return status;
}

// ---------------------------------------------------------------------------
// Window Management: Main, Floating Capsule & Fullscreen Interception Overlay
// ---------------------------------------------------------------------------

function createMainWindow(): BrowserWindow {
  if (mainWindow && !mainWindow.isDestroyed()) {
    return mainWindow;
  }

  mainLoaded = false;
  const win = new BrowserWindow({
    width: 1240,
    height: 800,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    titleBarStyle: 'hidden',
    backgroundColor: '#040712',
    icon: appIcon ?? undefined,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  hardenWindowNavigation(win);

  mainWindow = win;

  let showFallbackTimer: NodeJS.Timeout | null = setTimeout(() => {
    showFallbackTimer = null;
    if (!win.isDestroyed() && !win.isVisible()) {
      win.show();
      win.focus();
    }
  }, 1500);

  win.once('ready-to-show', () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    if (!win.isDestroyed()) {
      win.show();
      win.focus();
    }
  });

  win.webContents.on(
    'did-fail-load',
    (_event, errorCode, errorDescription, validatedURL, isMainFrame) => {
      console.error(
        `[Main] Main window failed to load (${errorCode}: ${errorDescription}) url=${validatedURL} mainFrame=${isMainFrame}`
      );
      if (isMainFrame && !win.isDestroyed() && !win.isVisible()) {
        win.show();
        win.focus();
      }
    }
  );

  win.webContents.on('did-finish-load', () => {
    mainLoaded = true;
    if (!win.isDestroyed()) {
      win.webContents.send('state:changed', store.getState());
      void buildRuntimeStatus().then((status) => {
        if (!win.isDestroyed()) {
          win.webContents.send('runtime:changed', status);
        }
      });
      if (pendingNavTab) {
        const tab = pendingNavTab;
        pendingNavTab = null;
        win.webContents.send('app:navigateTab', tab);
      }
    }
  });

  win.on('minimize', () => {
    if (!isQuitting && store.getState().settings.minimizeToTray) {
      win.hide();
    }
  });

  win.on('close', (event) => {
    if (!isQuitting && store.getState().settings.minimizeToTray) {
      event.preventDefault();
      win.hide();
      return;
    }
    if (!isQuitting) {
      isQuitting = true;
      app.quit();
    }
  });

  win.on('closed', () => {
    if (showFallbackTimer) {
      clearTimeout(showFallbackTimer);
      showFallbackTimer = null;
    }
    mainWindow = null;
    mainLoaded = false;
  });

  void win.loadURL(resolveRendererUrl('main'));
  return win;
}

function openAndFocusMainWindow(tab?: string): void {
  const win = createMainWindow();
  if (!win.isVisible()) {
    win.show();
  }
  if (win.isMinimized()) {
    win.restore();
  }
  win.focus();

  if (tab) {
    if (mainLoaded && !win.isDestroyed()) {
      win.webContents.send('app:navigateTab', tab);
    } else {
      pendingNavTab = tab;
    }
  }
}

function getNativeWindowHandleString(win: BrowserWindow): string | null {
  try {
    const handleBuf = win.getNativeWindowHandle();
    const hwnd =
      handleBuf.length >= 8
        ? handleBuf.readBigUInt64LE(0).toString()
        : handleBuf.readUInt32LE(0).toString();
    return hwnd && hwnd !== '0' ? hwnd : null;
  } catch {
    return null;
  }
}

function applyCapsulePillRegion(win: BrowserWindow | null = capsuleWindow): void {
  if (process.platform !== 'win32' || !win || win.isDestroyed() || !desktopGuard?.clipWindowRounded) {
    return;
  }
  const hwnd = getNativeWindowHandleString(win);
  if (hwnd) {
    desktopGuard.clipWindowRounded(hwnd, CAPSULE_HEIGHT);
  }
}

function positionCapsuleWindow(win: BrowserWindow): void {
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + (workArea.width - CAPSULE_WIDTH) / 2);
  const y = workArea.y + 12;
  win.setBounds({ x, y, width: CAPSULE_WIDTH, height: CAPSULE_HEIGHT });
}

function ensureCapsuleWindow(): BrowserWindow {
  if (capsuleWindow && !capsuleWindow.isDestroyed()) {
    return capsuleWindow;
  }

  capsuleLoaded = false;
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + (workArea.width - CAPSULE_WIDTH) / 2);
  const y = workArea.y + 12;

  const win = new BrowserWindow({
    x,
    y,
    width: CAPSULE_WIDTH,
    height: CAPSULE_HEIGHT,
    title: '',
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    hasShadow: false,
    focusable: true,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  hardenWindowNavigation(win);

  capsuleWindow = win;
  win.setAlwaysOnTop(true, 'floating');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {}

  win.on('show', () => applyCapsulePillRegion(win));
  win.on('focus', () => applyCapsulePillRegion(win));
  win.on('blur', () => applyCapsulePillRegion(win));

  win.webContents.on('did-finish-load', () => {
    capsuleLoaded = true;
    if (!win.isDestroyed()) {
      win.webContents.send('state:changed', store.getState());
      void buildRuntimeStatus().then((status) => {
        if (!win.isDestroyed()) {
          win.webContents.send('runtime:changed', status);
        }
      });
      applyCapsulePillRegion(win);
      syncCapsuleVisibility();
    }
  });

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      win.hide();
    }
  });

  win.on('closed', () => {
    capsuleDragState = null;
    capsuleWindow = null;
    capsuleLoaded = false;
  });

  void win.loadURL(resolveRendererUrl('capsule'));
  return win;
}

function shouldShowCapsule(): boolean {
  if (!store) return false;
  const state = store.getState();
  return (
    Boolean(state.settings.showFloatingCapsule) &&
    (Boolean(state.activeFocus?.running) || activeTempUnlocks.size > 0)
  );
}

function syncCapsuleVisibility(): void {
  if (isQuitting) return;
  const visible = shouldShowCapsule();

  if (visible) {
    const win = ensureCapsuleWindow();
    if (!win.isDestroyed() && capsuleLoaded) {
      if (!win.isVisible()) {
        positionCapsuleWindow(win);
        win.showInactive();
      }
      win.setAlwaysOnTop(true, 'floating');
      applyCapsulePillRegion(win);
    }
  } else if (capsuleWindow && !capsuleWindow.isDestroyed() && capsuleWindow.isVisible()) {
    capsuleWindow.hide();
  }
}

function getTargetDisplayForCursor(): Electron.Display {
  try {
    return screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  } catch {
    return screen.getPrimaryDisplay();
  }
}

function applyInterceptionDisplayBounds(win: BrowserWindow): void {
  const { bounds } = getTargetDisplayForCursor();
  win.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
}

function clearPendingOverlayReveal(): void {
  if (pendingOverlayShowTimer) {
    clearTimeout(pendingOverlayShowTimer);
    pendingOverlayShowTimer = null;
  }
  awaitingReadyPromptId = null;
}

function unregisterInterceptionShortcuts(): void {
  if (!interceptionShortcutsRegistered) return;
  interceptionShortcutsRegistered = false;
  try {
    globalShortcut.unregister('Escape');
  } catch {}
  try {
    globalShortcut.unregister('Return');
  } catch {}
}

function registerInterceptionShortcuts(): void {
  if (interceptionShortcutsRegistered || !pendingInterception || interceptionStage !== 'pause') {
    return;
  }
  const dispatchResist = () => {
    if (!pendingInterception || interceptionStage !== 'pause') return;
    if (interceptionWindow && !interceptionWindow.isDestroyed() && interceptionWindow.isVisible()) {
      interceptionWindow.webContents.send('interception:hotkey', 'resist');
    }
  };
  let registeredAny = false;
  try {
    if (globalShortcut.register('Escape', dispatchResist)) registeredAny = true;
  } catch {}
  try {
    if (globalShortcut.register('Return', dispatchResist)) registeredAny = true;
  } catch {}
  interceptionShortcutsRegistered = registeredAny;
}

function focusInterceptionWindowStrongly(win: BrowserWindow): void {
  if (win.isDestroyed()) return;
  win.focus();
  win.moveTop();
  win.webContents.focus();
  if (process.platform === 'win32' && desktopGuard?.forceFocusWindow) {
    const hwnd = getNativeWindowHandleString(win);
    if (hwnd) {
      desktopGuard.forceFocusWindow(hwnd);
    }
  }
}

function revealInterceptionWindowNow(win: BrowserWindow): void {
  clearPendingOverlayReveal();
  if (win.isDestroyed() || !pendingInterception) return;
  applyInterceptionDisplayBounds(win);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.show();
  applyInterceptionDisplayBounds(win);
  focusInterceptionWindowStrongly(win);
  if (interceptionStage === 'pause') {
    registerInterceptionShortcuts();
  } else {
    unregisterInterceptionShortcuts();
  }
  setTimeout(() => {
    if (!win.isDestroyed() && win.isVisible() && pendingInterception) {
      focusInterceptionWindowStrongly(win);
    }
  }, 90);
}

function dispatchInterceptionPromptAndReveal(
  win: BrowserWindow,
  payload: InterceptionPromptPayload
): void {
  if (win.isDestroyed()) return;
  clearPendingOverlayReveal();
  awaitingReadyPromptId = payload.promptId ?? null;
  applyInterceptionDisplayBounds(win);
  win.setAlwaysOnTop(true, 'screen-saver');
  win.webContents.send('state:changed', store.getState());
  win.webContents.send('interception:prompt', payload);
  pendingOverlayShowTimer = setTimeout(() => {
    revealInterceptionWindowNow(win);
  }, 48);
}

function ensureInterceptionWindow(): BrowserWindow {
  if (interceptionWindow && !interceptionWindow.isDestroyed()) {
    return interceptionWindow;
  }

  interceptionLoaded = false;
  const { bounds } = getTargetDisplayForCursor();

  const win = new BrowserWindow({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    fullscreen: false,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  hardenWindowNavigation(win);

  interceptionWindow = win;
  win.setAlwaysOnTop(true, 'screen-saver');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {}

  win.webContents.on('did-finish-load', () => {
    interceptionLoaded = true;
    if (!win.isDestroyed()) {
      win.webContents.send('state:changed', store.getState());
      if (pendingInterception) {
        dispatchInterceptionPromptAndReveal(win, pendingInterception);
      }
    }
  });

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      clearPendingOverlayReveal();
      unregisterInterceptionShortcuts();
      interceptionStage = 'pause';
      // Guard against Alt+F4 leaving pendingInterception permanently stuck
      if (pendingInterception && !pendingInterception.isTest) {
        cooldownUntilByProc.set(
          getCanonicalIdentity(pendingInterception.processName),
          Date.now() + RESIST_COOLDOWN_MS
        );
      }
      pendingInterception = null;
      win.hide();
      try {
        win.webContents.send('interception:clear');
      } catch {}
      syncInstantWatchProcesses();
    }
  });

  win.webContents.on('render-process-gone', () => {
    unregisterInterceptionShortcuts();
  });

  win.on('closed', () => {
    clearPendingOverlayReveal();
    unregisterInterceptionShortcuts();
    interceptionStage = 'pause';
    interceptionWindow = null;
    interceptionLoaded = false;
  });

  void win.loadURL(resolveRendererUrl('interception'));
  return win;
}

function showInterceptionOverlay(payload: InterceptionPromptPayload): void {
  hideNudgeWindow(true);
  interceptionStage = 'pause';
  const stamped: InterceptionPromptPayload = {
    ...payload,
    promptId: ++interceptionPromptSeq,
  };
  pendingInterception = stamped;
  const win = ensureInterceptionWindow();
  if (win.isDestroyed()) return;

  if (interceptionLoaded) {
    dispatchInterceptionPromptAndReveal(win, stamped);
  }
  syncInstantWatchProcesses();
}

function hideInterceptionOverlay(): void {
  clearPendingOverlayReveal();
  unregisterInterceptionShortcuts();
  interceptionStage = 'pause';
  if (interceptionWindow && !interceptionWindow.isDestroyed()) {
    if (interceptionWindow.isVisible()) {
      interceptionWindow.hide();
    }
    try {
      interceptionWindow.webContents.send('interception:clear');
    } catch {}
  }
}

// ---------------------------------------------------------------------------
// Multi-Monitor Fullscreen Break Reminder (?view=break-reminder)
// ---------------------------------------------------------------------------

function applyBreakPrimaryBounds(win: BrowserWindow): void {
  const { bounds } = screen.getPrimaryDisplay();
  win.setBounds({
    x: bounds.x,
    y: bounds.y,
    width: bounds.width,
    height: bounds.height,
  });
}

function closeBreakReminderWindows(): void {
  pendingBreakReminder = null;
  breakAllowClose = true;

  if (breakReminderWindow && !breakReminderWindow.isDestroyed()) {
    breakReminderWindow.close();
  }
  breakReminderWindow = null;
  breakReminderLoaded = false;

  const existingSecondaries = secondaryBreakWindows;
  secondaryBreakWindows = [];
  for (const sec of existingSecondaries) {
    if (!sec.isDestroyed()) {
      sec.close();
    }
  }
}

function showBreakReminder(payload: BreakReminderPayload): void {
  if (isQuitting) return;
  hideNudgeWindow();

  pendingBreakReminder = payload;
  breakAllowClose = false;

  const primaryDisplay = screen.getPrimaryDisplay();
  const otherDisplays = screen.getAllDisplays().filter((d) => d.id !== primaryDisplay.id);

  // If already open, refresh payload & bring to front without flicker
  if (breakReminderWindow && !breakReminderWindow.isDestroyed()) {
    applyBreakPrimaryBounds(breakReminderWindow);
    breakReminderWindow.setAlwaysOnTop(true, 'screen-saver');
    if (breakReminderLoaded) {
      breakReminderWindow.webContents.send('state:changed', store.getState());
      breakReminderWindow.webContents.send('break:prompt', payload);
      breakReminderWindow.show();
      breakReminderWindow.focus();
      breakReminderWindow.moveTop();
    }
    for (const sec of secondaryBreakWindows) {
      if (!sec.isDestroyed()) {
        sec.setAlwaysOnTop(true, 'screen-saver');
        try {
          sec.webContents.send('state:changed', store.getState());
          sec.webContents.send('break:prompt', payload);
        } catch {}
        sec.showInactive();
      }
    }
    return;
  }

  // Create interactive primary display fullscreen break reminder window
  breakReminderLoaded = false;
  const primaryWin = new BrowserWindow({
    x: primaryDisplay.bounds.x,
    y: primaryDisplay.bounds.y,
    width: primaryDisplay.bounds.width,
    height: primaryDisplay.bounds.height,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    fullscreen: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  hardenWindowNavigation(primaryWin);

  breakReminderWindow = primaryWin;
  primaryWin.setAlwaysOnTop(true, 'screen-saver');
  applyBreakPrimaryBounds(primaryWin);
  try {
    primaryWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {}

  primaryWin.webContents.on('did-finish-load', () => {
    breakReminderLoaded = true;
    if (!primaryWin.isDestroyed() && pendingBreakReminder) {
      primaryWin.webContents.send('state:changed', store.getState());
      primaryWin.webContents.send('break:prompt', pendingBreakReminder);
      applyBreakPrimaryBounds(primaryWin);
      primaryWin.setAlwaysOnTop(true, 'screen-saver');
      primaryWin.show();
      primaryWin.focus();
      primaryWin.moveTop();
    }
  });

  primaryWin.on('close', (event) => {
    if (!isQuitting && pendingBreakReminder !== null && !breakAllowClose) {
      event.preventDefault();
    }
  });

  primaryWin.on('closed', () => {
    if (breakReminderWindow === primaryWin) {
      breakReminderWindow = null;
      breakReminderLoaded = false;
    }
  });

  void primaryWin.loadURL(resolveRendererUrl('break-reminder'));

  // Create matching cover windows on all secondary displays
  for (const display of otherDisplays) {
    const secBounds = display.bounds;
    const secWin = new BrowserWindow({
      x: secBounds.x,
      y: secBounds.y,
      width: secBounds.width,
      height: secBounds.height,
      frame: false,
      transparent: true,
      backgroundColor: '#00000000',
      fullscreen: false,
      alwaysOnTop: true,
      focusable: false,
      skipTaskbar: true,
      resizable: false,
      movable: false,
      minimizable: false,
      maximizable: false,
      show: false,
      webPreferences: {
        preload: PRELOAD_PATH,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        webSecurity: true,
        allowRunningInsecureContent: false,
        backgroundThrottling: false,
      },
    });
    hardenWindowNavigation(secWin);

    secondaryBreakWindows.push(secWin);
    secWin.setAlwaysOnTop(true, 'screen-saver');
    secWin.setBounds({
      x: secBounds.x,
      y: secBounds.y,
      width: secBounds.width,
      height: secBounds.height,
    });
    try {
      secWin.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    } catch {}

    secWin.webContents.on('did-finish-load', () => {
      if (!secWin.isDestroyed() && pendingBreakReminder) {
        secWin.webContents.send('state:changed', store.getState());
        secWin.webContents.send('break:prompt', pendingBreakReminder);
        secWin.setBounds({
          x: secBounds.x,
          y: secBounds.y,
          width: secBounds.width,
          height: secBounds.height,
        });
        secWin.setAlwaysOnTop(true, 'screen-saver');
        secWin.showInactive();
      }
    });

    secWin.on('close', (event) => {
      if (!isQuitting && pendingBreakReminder !== null && !breakAllowClose) {
        event.preventDefault();
      }
    });

    secWin.on('closed', () => {
      secondaryBreakWindows = secondaryBreakWindows.filter((w) => w !== secWin);
    });

    void secWin.loadURL(resolveRendererUrl('break-reminder', { secondary: '1' }));
  }
}

function triggerBreakPreview(): void {
  const sup = store.getState().supervision;
  const payload: BreakReminderPayload = {
    mode: 'break',
    isSnoozeFollowup: false,
    isPreview: true,
    focusMinutes: sup.focusMinutes,
    breakMinutes: sup.breakMinutes,
    snoozeMinutes: sup.snoozeMinutes,
    checklistItems: [...sup.checklistItems],
    report: createSamplePreviewReport(sup.focusMinutes),
    earnedStar: null,
  };
  showBreakReminder(payload);
}

function handleBreakDecision(decision: BreakReminderDecision): AppState {
  const prompt = pendingBreakReminder;
  closeBreakReminderWindows();

  if (!prompt || prompt.isPreview) {
    return store.getState();
  }

  const state = store.getState();
  const sup = state.supervision;

  switch (decision.action) {
    case 'confirm_rest':
    case 'dismiss_idle':
      return state;

    case 'start_break_timer':
    case 'extend_break':
      return startFocusSessionInternal({
        mode: 'countdown',
        plannedMinutes: Math.max(1, Math.round(sup.breakMinutes)),
        tagId: 'break',
        tagName: '护眼小憩',
        phase: 'break',
      });

    case 'snooze':
      return startFocusSessionInternal({
        mode: 'countdown',
        plannedMinutes: Math.max(1, Math.round(sup.snoozeMinutes)),
        tagId: 'snooze',
        tagName: '延后冲刺',
        phase: 'snooze',
      });

    case 'start_focus': {
      const fallbackTag = state.tags.find((t) => !t.deleted) ?? {
        id: 'tag-study',
        name: '深度自学',
      };
      const tagId = lastFocusTag?.tagId || fallbackTag.id;
      const tagName = lastFocusTag?.tagName || fallbackTag.name;
      return startFocusSessionInternal({
        mode: 'countdown',
        plannedMinutes: Math.max(1, Math.round(sup.focusMinutes)),
        tagId,
        tagName,
        phase: 'focus',
      });
    }

    default:
      return state;
  }
}

// ---------------------------------------------------------------------------
// Bottom-Right Non-Focus-Stealing Nudge Toast (?view=nudge)
// ---------------------------------------------------------------------------

function positionNudgeWindow(win: BrowserWindow): void {
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + workArea.width - (NUDGE_WIDTH + 12));
  const y = Math.round(workArea.y + workArea.height - (NUDGE_HEIGHT + 12));
  win.setBounds({ x, y, width: NUDGE_WIDTH, height: NUDGE_HEIGHT });
}

function ensureNudgeWindow(): BrowserWindow {
  if (nudgeWindow && !nudgeWindow.isDestroyed()) {
    return nudgeWindow;
  }

  nudgeLoaded = false;
  const { workArea } = screen.getPrimaryDisplay();
  const x = Math.round(workArea.x + workArea.width - (NUDGE_WIDTH + 12));
  const y = Math.round(workArea.y + workArea.height - (NUDGE_HEIGHT + 12));

  const win = new BrowserWindow({
    x,
    y,
    width: NUDGE_WIDTH,
    height: NUDGE_HEIGHT,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    alwaysOnTop: true,
    focusable: true,
    skipTaskbar: true,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    hasShadow: false,
    show: false,
    webPreferences: {
      preload: PRELOAD_PATH,
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      backgroundThrottling: false,
    },
  });
  hardenWindowNavigation(win);

  nudgeWindow = win;
  win.setAlwaysOnTop(true, 'floating');
  try {
    win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  } catch {}

  win.webContents.on('did-finish-load', () => {
    nudgeLoaded = true;
    if (!win.isDestroyed() && pendingNudge) {
      positionNudgeWindow(win);
      win.setAlwaysOnTop(true, 'floating');
      win.webContents.send('nudge:show', pendingNudge);
      win.showInactive();
    }
  });

  win.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hideNudgeWindow();
    }
  });

  win.on('closed', () => {
    nudgeWindow = null;
    nudgeLoaded = false;
  });

  void win.loadURL(resolveRendererUrl('nudge'));
  return win;
}

function showNudgeToast(nudge: DistractionNudge): void {
  if (isQuitting) return;
  if (!nudge.isPreview && (pendingBreakReminder !== null || pendingInterception !== null)) {
    return;
  }

  pendingNudge = nudge;

  if (nudgeAutoHideTimer) {
    clearTimeout(nudgeAutoHideTimer);
    nudgeAutoHideTimer = null;
  }
  const autoHideMs = nudge.isPreview ? NUDGE_PREVIEW_AUTO_HIDE_MS : NUDGE_AUTO_HIDE_MS;
  nudgeAutoHideTimer = setTimeout(() => {
    hideNudgeWindow();
  }, autoHideMs);

  const win = ensureNudgeWindow();
  if (win.isDestroyed()) return;

  positionNudgeWindow(win);
  win.setAlwaysOnTop(true, 'floating');

  if (nudgeLoaded) {
    win.webContents.send('nudge:show', nudge);
    win.showInactive();
  }
}

function hideNudgeWindow(onlyNonPreview = false): void {
  if (onlyNonPreview && pendingNudge?.isPreview) {
    return;
  }
  if (nudgeAutoHideTimer) {
    clearTimeout(nudgeAutoHideTimer);
    nudgeAutoHideTimer = null;
  }
  pendingNudge = null;
  if (nudgeWindow && !nudgeWindow.isDestroyed() && nudgeWindow.isVisible()) {
    nudgeWindow.hide();
  }
}

function triggerNudgePreview(): void {
  const sup = store.getState().supervision;
  showNudgeToast({
    label: '微信（预览效果）',
    ruleToken: 'weixin.exe',
    streakSeconds: Math.max(15, sup.distractionGraceSeconds),
    reason: '柔和分心轻提醒预览（不抢占键盘焦点）',
    isPreview: true,
  });
}

// ---------------------------------------------------------------------------
// Focus Lifecycle Helpers (Shared between IPC, 1s Ticker & Break Decisions)
// ---------------------------------------------------------------------------

function startFocusSessionInternal(params: {
  mode: 'countdown' | 'countup';
  plannedMinutes: number;
  tagId: string;
  tagName: string;
  phase?: FocusPhase;
}): AppState {
  const now = Date.now();
  const phase: FocusPhase = params.phase ?? 'focus';
  const plannedMinutes =
    params.mode === 'countdown'
      ? Math.max(1, Math.round(params.plannedMinutes))
      : Math.max(0, Math.round(params.plannedMinutes));

  const sup = store.getState().supervision;
  syncSupervisionEngines(sup);

  if (phase === 'focus') {
    lastFocusTag = { tagId: params.tagId, tagName: params.tagName };
    if (sup.monitorEnabled) {
      tracker.beginSession(Math.max(1, plannedMinutes || sup.focusMinutes));
    } else {
      tracker.reset();
    }
  } else {
    tracker.reset();
    hideNudgeWindow(true);
  }

  const nextState = store.mutateState((current) => {
    const activeFocus: ActiveFocusState = {
      running: true,
      paused: false,
      sessionId: crypto.randomUUID(),
      phase,
      mode: params.mode,
      startedAt: now,
      accumulatedPausedMs: 0,
      plannedMinutes,
      tagId: params.tagId,
      tagName: params.tagName,
      device: CURRENT_DEVICE,
      updatedAt: now,
    };
    return { ...current, activeFocus };
  });

  broadcastState(nextState);
  void broadcastRuntimeStatus();
  return nextState;
}

function completeActiveFocusInternal(
  completed: boolean,
  fromAutoCountdown = false
): { state: AppState; star?: StarRecord } {
  const current = store.getState();
  const af = current.activeFocus;
  if (!af) {
    return { state: current };
  }

  const now = Date.now();
  const phase: FocusPhase = af.phase ?? 'focus';
  const pausedExtra = af.paused && af.pausedAt ? Math.max(0, now - af.pausedAt) : 0;
  const elapsedMs = Math.max(0, now - af.startedAt - af.accumulatedPausedMs - pausedExtra);
  const totalCountdownMs = Math.max(1, af.plannedMinutes) * 60_000;
  const isNaturalCountdownEnd =
    fromAutoCountdown ||
    (completed && af.mode === 'countdown' && elapsedMs >= totalCountdownMs - 1500);

  hideNudgeWindow(true);

  if (phase === 'break') {
    tracker.reset();
    const nextState = store.mutateState((state) => ({
      ...state,
      activeFocus: null,
    }));
    broadcastState(nextState);
    void broadcastRuntimeStatus();

    if (isNaturalCountdownEnd) {
      const sup = nextState.supervision;
      showBreakReminder({
        mode: 'focus_ready',
        isSnoozeFollowup: false,
        isPreview: false,
        focusMinutes: sup.focusMinutes,
        breakMinutes: sup.breakMinutes,
        snoozeMinutes: sup.snoozeMinutes,
        checklistItems: [...sup.checklistItems],
        report: lastSessionReport,
        earnedStar: null,
      });
    }
    return { state: nextState };
  }

  if (phase === 'snooze') {
    const snoozeReport = tracker.isActive() ? tracker.finishSession() : undefined;
    const reportForModal = snoozeReport ?? lastSessionReport;
    const nextState = store.mutateState((state) => ({
      ...state,
      activeFocus: null,
    }));
    broadcastState(nextState);
    void broadcastRuntimeStatus();

    if (isNaturalCountdownEnd && nextState.supervision.fullscreenBreakTakeover) {
      const sup = nextState.supervision;
      showBreakReminder({
        mode: 'break',
        isSnoozeFollowup: true,
        isPreview: false,
        focusMinutes: sup.focusMinutes,
        breakMinutes: sup.breakMinutes,
        snoozeMinutes: sup.snoozeMinutes,
        checklistItems: [...sup.checklistItems],
        report: reportForModal,
        earnedStar: lastEarnedStar,
      });
    }
    return { state: nextState };
  }

  // Standard 'focus' phase completion
  const report = tracker.isActive() ? tracker.finishSession() : undefined;
  if (report) {
    lastSessionReport = report;
  }

  const actualMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
  let earnedStar: StarRecord | undefined;

  const nextState = store.mutateState((state) => {
    if (!state.activeFocus) return state;

    let nextStars = state.stars;
    let primaryStar: StarRecord | undefined;
    if (completed || actualMinutes >= 5) {
      const rewardCount = actualMinutes >= 45 ? 3 : actualMinutes >= 30 ? 2 : 1;
      const accumulated = [...state.stars];
      for (let i = 0; i < rewardCount; i++) {
        const isLast = i === rewardCount - 1;
        const star = createStarForReward(accumulated, {
          id: crypto.randomUUID(),
          createdAt: now + i,
          source: 'focus_completed',
          device: CURRENT_DEVICE,
          label: `专注 · ${af.tagName} ${actualMinutes} 分钟`,
          focusTagId: af.tagId,
          durationMinutes: actualMinutes,
          forceGem: actualMinutes >= 45 && isLast,
        });
        accumulated.push(star);
        primaryStar = star;
      }
      nextStars = accumulated;
      earnedStar = primaryStar;
    }

    const session: FocusSession = {
      id: af.sessionId,
      startedAt: af.startedAt,
      endedAt: now,
      plannedMinutes: af.plannedMinutes,
      actualMinutes,
      mode: af.mode,
      completed: Boolean(completed),
      tagId: af.tagId,
      tagName: af.tagName,
      device: CURRENT_DEVICE,
      starId: primaryStar?.id,
      activityReport: report,
    };

    return {
      ...state,
      stars: nextStars,
      sessions: [...state.sessions, session],
      activeFocus: null,
    };
  });

  lastEarnedStar = earnedStar ?? null;
  broadcastState(nextState);
  void broadcastRuntimeStatus();

  if (isNaturalCountdownEnd && nextState.supervision.fullscreenBreakTakeover) {
    const sup = nextState.supervision;
    showBreakReminder({
      mode: 'break',
      isSnoozeFollowup: false,
      isPreview: false,
      focusMinutes: sup.focusMinutes,
      breakMinutes: sup.breakMinutes,
      snoozeMinutes: sup.snoozeMinutes,
      checklistItems: [...sup.checklistItems],
      report: report ?? null,
      earnedStar: earnedStar ?? null,
    });
  }

  return { state: nextState, star: earnedStar };
}

// ---------------------------------------------------------------------------
// System Tray
// ---------------------------------------------------------------------------

function refreshTrayMenu(): void {
  if (!tray) return;
  const menu = Menu.buildFromTemplate([
    {
      label: '打开拾星专注',
      click: () => openAndFocusMainWindow(),
    },
    {
      label: '立即测试温柔拦截',
      click: () => {
        void triggerTestInterception();
      },
    },
    {
      label: '预览全屏护眼提醒',
      click: () => {
        triggerBreakPreview();
      },
    },
    {
      label: guardPaused ? '恢复守护' : '暂停守护',
      click: () => {
        void setGuardPausedState(!guardPaused);
      },
    },
    {
      label: '立即 WebDAV 同步',
      click: () => {
        void runWebDavSync();
      },
    },
    { type: 'separator' },
    {
      label: '退出程序',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.setToolTip(guardPaused ? '拾星专注（已暂停守护）' : '拾星专注');
}

function initSystemTray(): void {
  if (tray) return;
  const icon = appIcon ?? createCosmicStarIcon(32);
  tray = new Tray(icon);
  tray.on('click', () => openAndFocusMainWindow());
  tray.on('double-click', () => openAndFocusMainWindow());
  refreshTrayMenu();
}

// ---------------------------------------------------------------------------
// Windows Guard & Gentle Interception State Machine
// ---------------------------------------------------------------------------

const DIRECT_SEARCH_URLS: Record<string, (encodedQuery: string) => string> = {
  bilibili: (q) => `https://search.bilibili.com/all?keyword=${q}`,
  zhihu: (q) => `https://www.zhihu.com/search?type=content&q=${q}`,
  xiaohongshu: (q) => `https://www.xiaohongshu.com/search_result?keyword=${q}`,
  github: (q) => `https://github.com/search?q=${q}`,
  scholar: (q) => `https://scholar.google.com/scholar?q=${q}`,
};

async function listGuardApps(installed: boolean): Promise<RunningWindowInfo[]> {
  if (!desktopGuard) return [];
  const items = installed
    ? await desktopGuard.listInstalledApps()
    : await desktopGuard.listRunningWindows();
  // Both helper queries include live windows. Never turn their titles into saved app names.
  if (!store.getState().supervision.privacyRedactTitles) return items;
  return items.map((item) => item.pid ? { ...item, windowTitle: '' } : item);
}

async function openDirectSearchInternal(engine: string, query: string): Promise<void> {
  const cleanQuery = String(query ?? '').trim();
  if (!cleanQuery) return;
  const key = String(engine ?? '').trim().toLowerCase();
  const builder = DIRECT_SEARCH_URLS[key] ?? DIRECT_SEARCH_URLS.bilibili;
  const url = builder(encodeURIComponent(cleanQuery));
  if (!/^https:\/\//i.test(url)) return;
  try {
    await shell.openExternal(url);
  } catch (err) {
    console.error('[Main] openDirectSearch failed:', err);
  }
}

async function launchPositiveAppInternal(appId: string): Promise<void> {
  const state = store.getState();
  const target = (state.positiveApps ?? []).find((a) => !a.deleted && a.id === appId);
  if (!target) return;

  const url = sanitizeLaunchUrl(target.launchUrl);
  if (url) {
    await shell.openExternal(url);
    return;
  }

  let rawExe = target.executablePath?.trim() || '';
  if (process.platform === 'linux') {
    if (rawExe.toLowerCase() === 'code.exe') rawExe = 'code';
    else if (rawExe.toLowerCase() === 'obsidian.exe') rawExe = 'obsidian';
  }
  if (!rawExe || !validateExecutableLaunchTarget(rawExe, CURRENT_LAUNCH_PLATFORM)) return;
  try {
    if (process.platform === 'linux') {
      if (path.posix.isAbsolute(rawExe)) {
        if (!fs.existsSync(rawExe)) return;
        const resolved = fs.realpathSync(rawExe);
        if (!validateExecutableLaunchTarget(resolved, 'linux')) return;
        const stat = fs.statSync(resolved);
        if (!stat.isFile() || (stat.mode & 0o111) === 0) return;
        rawExe = resolved;
      }
    } else if (path.win32.isAbsolute(rawExe) && (!fs.existsSync(rawExe) || !fs.statSync(rawExe).isFile())) {
      return;
    }
    const child = spawn(rawExe, [], { detached: true, stdio: 'ignore', shell: false });
    child.once('error', () => console.warn('[Main] Could not start positive app'));
    child.unref();
  } catch {
    console.warn('[Main] Could not start positive app');
  }
}

async function setGuardPausedState(paused: boolean): Promise<RuntimeStatus> {
  guardPaused = Boolean(paused);
  lastGuardActive = computeGuardActive();
  syncInstantWatchProcesses();
  refreshTrayMenu();
  return broadcastRuntimeStatus();
}

function handleForegroundEvent(ev: ForegroundEvent): void {
  const proc = ev.processName.trim().toLowerCase();
  const isSelf = !proc || SELF_PROCESS_NAMES.has(proc);

  // Always keep latest foreground sample updated for Pomodoro local supervision
  latestForegroundSample = {
    processName: proc,
    title: ev.windowTitle || '',
    isSelf,
  };
  latestForegroundEvent = isSelf
    ? null
    : {
        hwnd: ev.hwnd || '',
        pid: ev.pid || 0,
        processName: proc,
        windowTitle: ev.windowTitle || '',
        executablePath: ev.executablePath || '',
      };

  if (isSelf) return;

  const canonicalKey = getCanonicalIdentity(proc);
  if (ev.hwnd) {
    lastHwndByProc.set(canonicalKey, ev.hwnd);
  }

  if (guardPaused || pendingInterception !== null || pendingBreakReminder !== null) return;

  const state = store.getState();
  const rule = state.rules.find(
    (r) =>
      !r.deleted &&
      r.enabled &&
      (matchesGuardRule(r, proc) || getCanonicalIdentity(r.processName) === canonicalKey)
  );
  if (!rule) return;

  const now = Date.now();
  const cooldownUntil = cooldownUntilByProc.get(canonicalKey) ?? 0;
  if (now < cooldownUntil) return;

  const activeUnlock = activeTempUnlocks.get(canonicalKey);
  // Honor a valid temporary unlock explicitly granted during the current focus session
  // (or outside focus) so restoring the window does not immediately loop back into focus_guard.
  if (activeUnlock && activeUnlock.expiresAt > now) {
    const focusRunning = Boolean(state.activeFocus?.running && !state.activeFocus.paused);
    if (!focusRunning || activeUnlock.grantedAt >= (state.activeFocus?.startedAt ?? 0)) {
      return;
    }
  }

  const decision = evaluateGuardPolicy(rule, state, activeUnlock, now);
  if (!decision.shouldIntercept) return;

  const activeFocusTagName =
    state.activeFocus?.running && !state.activeFocus.paused
      ? state.activeFocus.tagName
      : undefined;

  const payload: InterceptionPromptPayload = {
    ruleId: rule.id,
    processName: proc,
    displayName: rule.displayName,
    executablePath: rule.executablePath || ev.executablePath || undefined,
    iconDataUrl: rule.iconDataUrl,
    promptText: rule.customPrompt?.trim() || state.settings.defaultPrompt,
    breathingSeconds: clamp(rule.breathingSeconds ?? state.settings.breathingSeconds, 0, 10),
    triggerReason: decision.triggerReason,
    todayOpens: decision.todayOpens,
    todayMinutes: decision.todayMinutes,
    dailyLimitMinutes: rule.dailyLimitMinutes,
    dailyMaxOpens: rule.dailyMaxOpens,
    activeFocusTagName,
    activeScheduleName:
      decision.triggerReason === 'schedule_shield' ? decision.activeScheduleName : undefined,
    positiveApps: (state.positiveApps ?? []).filter((a) => !a.deleted),
    styleVariant: (promptCounter++) % 6,
    isTest: false,
    hwnd: ev.hwnd || undefined,
  };

  if (ev.hwnd) {
    void desktopGuard?.minimizeWindow(ev.hwnd);
  }
  showInterceptionOverlay(payload);
}

async function triggerTestInterception(ruleId?: string): Promise<void> {
  const state = store.getState();
  const activeRules = state.rules.filter((r) => !r.deleted);
  const rule =
    (ruleId ? activeRules.find((r) => r.id === ruleId) : undefined) ??
    activeRules.find((r) => r.enabled) ??
    activeRules[0];

  const now = Date.now();
  const usage = rule
    ? getAppTodayUsage(state.interceptions, rule.processName, now, rule.processAliases)
    : { todayOpens: 0, todayMinutes: 0, todayResisted: 0 };

  const activeFocusTagName =
    state.activeFocus?.running && !state.activeFocus.paused
      ? state.activeFocus.tagName
      : undefined;

  const payload: InterceptionPromptPayload = {
    ruleId: rule?.id ?? 'test-preview-rule',
    processName: rule?.processName ?? 'demo-preview.exe',
    displayName: rule?.displayName ?? '短视频 / 社交应用（演示）',
    executablePath: rule?.executablePath,
    iconDataUrl: rule?.iconDataUrl,
    promptText: rule?.customPrompt?.trim() || state.settings.defaultPrompt,
    breathingSeconds: clamp(rule?.breathingSeconds ?? state.settings.breathingSeconds, 0, 10),
    triggerReason: 'test_preview',
    todayOpens: usage.todayOpens,
    todayMinutes: usage.todayMinutes,
    dailyLimitMinutes: rule?.dailyLimitMinutes ?? 0,
    dailyMaxOpens: rule?.dailyMaxOpens ?? 0,
    activeFocusTagName,
    positiveApps: (state.positiveApps ?? []).filter((a) => !a.deleted),
    styleVariant: (promptCounter++) % 6,
    isTest: true,
  };

  showInterceptionOverlay(payload);
}

function handleInterceptionDecision(
  decision: InterceptionDecision
): { state: AppState; star?: StarRecord } {
  const prompt = pendingInterception;
  if (!prompt) {
    hideInterceptionOverlay();
    return { state: store.getState() };
  }

  pendingInterception = null;
  hideInterceptionOverlay();

  // Test preview leaves real stats, stars, and temporary unlock timers untouched.
  if (prompt.isTest) {
    syncInstantWatchProcesses();
    return { state: store.getState() };
  }

  const now = Date.now();
  const proc = prompt.processName.toLowerCase();
  const canonicalKey = getCanonicalIdentity(proc);
  const isExpiredPrompt = prompt.triggerReason === 'temp_unlock_expired';

  if (decision.action === 'resist') {
    cooldownUntilByProc.set(canonicalKey, now + RESIST_COOLDOWN_MS);
    const hwndToMinimize = prompt.hwnd || lastHwndByProc.get(canonicalKey);
    if (hwndToMinimize) {
      void desktopGuard?.minimizeWindow(hwndToMinimize);
    }

    let earnedStar: StarRecord | undefined;
    const nextState = store.mutateState((current) => {
      const star = createStarForReward(current.stars, {
        id: crypto.randomUUID(),
        createdAt: now,
        source: 'interception_resisted',
        device: CURRENT_DEVICE,
        label: isExpiredPrompt
          ? `按时放下 · ${prompt.displayName}`
          : `温柔克制 · ${prompt.displayName}`,
        appName: prompt.displayName,
      });
      earnedStar = star;

      const event: InterceptionEvent = {
        id: crypto.randomUUID(),
        timestamp: now,
        processName: proc,
        displayName: prompt.displayName,
        outcome: isExpiredPrompt ? 'timeout_resisted' : 'resisted',
        reason: decision.reason?.trim() || undefined,
        device: CURRENT_DEVICE,
        starId: star.id,
      };

      return {
        ...current,
        stars: [...current.stars, star],
        interceptions: [...current.interceptions, event],
      };
    });

    broadcastState(nextState);
    return { state: nextState, star: earnedStar };
  }

  // Action === 'allow': grant bounded temporary unlock and gently restore target window
  const grantedMinutes = clamp(Math.round(decision.grantedMinutes ?? 3), 1, 180);
  const reason = decision.reason?.trim() || '临时放行';

  const grant: TempUnlockGrant = {
    processName: proc,
    displayName: prompt.displayName,
    grantedAt: now,
    expiresAt: now + grantedMinutes * 60_000,
    grantedMinutes,
    reason,
    ruleId: prompt.ruleId,
  };
  activeTempUnlocks.set(canonicalKey, grant);
  cooldownUntilByProc.set(canonicalKey, now + ALLOW_COOLDOWN_MS);

  const nextState = store.mutateState((current) => {
    const event: InterceptionEvent = {
      id: crypto.randomUUID(),
      timestamp: now,
      processName: proc,
      displayName: prompt.displayName,
      outcome: isExpiredPrompt ? 'timeout_extended' : 'allowed_timed',
      grantedMinutes,
      reason,
      device: CURRENT_DEVICE,
    };
    return {
      ...current,
      interceptions: [...current.interceptions, event],
    };
  });

  broadcastState(nextState);
  void broadcastRuntimeStatus();

  const hwndToFocus = prompt.hwnd || lastHwndByProc.get(canonicalKey);
  if (hwndToFocus) {
    void desktopGuard?.focusWindow(hwndToFocus);
  }

  return { state: nextState };
}

function handleEndTempUnlockEarly(processName: string): { state: AppState; star?: StarRecord } {
  const proc = processName.trim().toLowerCase();
  const canonicalKey = getCanonicalIdentity(proc);
  const grant = activeTempUnlocks.get(canonicalKey);
  if (!grant) {
    return { state: store.getState() };
  }
  activeTempUnlocks.delete(canonicalKey);

  const now = Date.now();
  cooldownUntilByProc.set(canonicalKey, now + RESIST_COOLDOWN_MS);

  const hwnd = lastHwndByProc.get(canonicalKey);
  if (hwnd) {
    void desktopGuard?.minimizeWindow(hwnd);
  }

  const stateBefore = store.getState();
  const matchedRule = stateBefore.rules.find(
    (r) =>
      !r.deleted &&
      (r.id === grant.ruleId ||
        matchesGuardRule(r, grant.processName) ||
        getCanonicalIdentity(r.processName) === canonicalKey)
  );
  const displayName = grant.displayName || matchedRule?.displayName || processName;
  const resolvedProc = grant.processName || proc;

  let earnedStar!: StarRecord;
  const nextState = store.mutateState((current) => {
    const star = createStarForReward(current.stars, {
      id: crypto.randomUUID(),
      createdAt: now,
      source: 'interception_resisted',
      device: CURRENT_DEVICE,
      label: `提前放下 · ${displayName}`,
      appName: displayName,
    });
    earnedStar = star;

    const event: InterceptionEvent = {
      id: crypto.randomUUID(),
      timestamp: now,
      processName: resolvedProc,
      displayName,
      outcome: 'timeout_resisted',
      reason: '提前结束临时放行',
      device: CURRENT_DEVICE,
      starId: star.id,
    };

    return {
      ...current,
      stars: [...current.stars, star],
      interceptions: [...current.interceptions, event],
    };
  });

  broadcastState(nextState);
  void broadcastRuntimeStatus();
  return { state: nextState, star: earnedStar };
}

function startOneSecondTicker(): void {
  if (tickerTimer) clearInterval(tickerTimer);
  tickerTimer = setInterval(() => {
    const now = Date.now();
    let shouldBroadcastRuntime = false;

    // Sync guard ready status transitions (e.g. once PowerShell Add-Type finishes compiling)
    const currentGuardActive = computeGuardActive();
    if (currentGuardActive !== lastGuardActive) {
      lastGuardActive = currentGuardActive;
      shouldBroadcastRuntime = true;
    }

    // Expire finished temporary unlocks
    const expiredGrants: Array<{ canonicalKey: string; grant: TempUnlockGrant }> = [];
    for (const [canonicalKey, grant] of activeTempUnlocks.entries()) {
      if (now >= grant.expiresAt) {
        activeTempUnlocks.delete(canonicalKey);
        expiredGrants.push({ canonicalKey, grant });
      }
    }

    if (expiredGrants.length > 0) {
      syncCapsuleVisibility();
      shouldBroadcastRuntime = true;

      const currentFgCanonical =
        !latestForegroundSample.isSelf && latestForegroundSample.processName
          ? getCanonicalIdentity(latestForegroundSample.processName)
          : '';
      const activeExpired = expiredGrants.find(
        ({ canonicalKey }) => canonicalKey === currentFgCanonical
      );

      if (activeExpired && !guardPaused && pendingInterception === null && pendingBreakReminder === null) {
        const { canonicalKey, grant } = activeExpired;
        const state = store.getState();
        const rule = state.rules.find(
          (r) =>
            !r.deleted &&
            (r.id === grant.ruleId ||
              matchesGuardRule(r, grant.processName) ||
              getCanonicalIdentity(r.processName) === canonicalKey)
        );
        const usage = getAppTodayUsage(state.interceptions, grant.processName, now, rule?.processAliases);
        const hwnd = lastHwndByProc.get(canonicalKey);
        if (hwnd) {
          void desktopGuard?.minimizeWindow(hwnd);
        }

        const activeFocusTagName =
          state.activeFocus?.running && !state.activeFocus.paused
            ? state.activeFocus.tagName
            : undefined;

        const payload: InterceptionPromptPayload = {
          ruleId: rule?.id ?? grant.ruleId,
          processName: grant.processName,
          displayName: rule?.displayName ?? grant.displayName,
          executablePath: rule?.executablePath,
          iconDataUrl: rule?.iconDataUrl,
          promptText: '预定时间到了，现在可以放下它了吗？',
          breathingSeconds: clamp(
            rule?.breathingSeconds ?? state.settings.breathingSeconds,
            0,
            10
          ),
          triggerReason: 'temp_unlock_expired',
          todayOpens: usage.todayOpens,
          todayMinutes: usage.todayMinutes,
          dailyLimitMinutes: rule?.dailyLimitMinutes ?? 0,
          dailyMaxOpens: rule?.dailyMaxOpens ?? 0,
          activeFocusTagName,
          positiveApps: (state.positiveApps ?? []).filter((a) => !a.deleted),
          styleVariant: (promptCounter++) % 6,
          isTest: false,
          hwnd,
        };

        showInterceptionOverlay(payload);
      }
    }

    // Re-evaluate foreground if a per-app cooldown just expired while that app is still focused
    const expiredCooldownKeys: string[] = [];
    for (const [canonicalKey, until] of cooldownUntilByProc.entries()) {
      if (now >= until) {
        expiredCooldownKeys.push(canonicalKey);
      }
    }
    for (const canonicalKey of expiredCooldownKeys) {
      cooldownUntilByProc.delete(canonicalKey);
    }
    syncInstantWatchProcesses(now);
    if (
      expiredCooldownKeys.length > 0 &&
      !guardPaused &&
      pendingInterception === null &&
      pendingBreakReminder === null &&
      !latestForegroundSample.isSelf &&
      latestForegroundSample.processName
    ) {
      const currentCanonical = getCanonicalIdentity(latestForegroundSample.processName);
      if (expiredCooldownKeys.includes(currentCanonical)) {
        const replayEvent: ForegroundEvent =
          latestForegroundEvent &&
          getCanonicalIdentity(latestForegroundEvent.processName) === currentCanonical
            ? latestForegroundEvent
            : {
                hwnd: lastHwndByProc.get(currentCanonical) ?? '',
                pid: 0,
                processName: latestForegroundSample.processName,
                windowTitle: latestForegroundSample.title,
                executablePath: '',
              };
        handleForegroundEvent(replayEvent);
      }
    }

    // Local Screen Supervision & Main-Driven Countdown Auto-Completion
    const state = store.getState();
    const af = state.activeFocus;
    if (af && af.running && !af.paused) {
      const phase: FocusPhase = af.phase ?? 'focus';
      const elapsedMs = Math.max(0, now - af.startedAt - af.accumulatedPausedMs);
      let completedThisTick = false;

      if (phase === 'focus' && state.supervision.monitorEnabled) {
        if (!tracker.isActive()) {
          tracker.beginSession(Math.max(1, af.plannedMinutes || state.supervision.focusMinutes));
        }

        if (pendingInterception === null && pendingBreakReminder === null) {
          const activity = classifier.classify(latestForegroundSample);
          const nudge = tracker.recordSample(activity, 1);

          if (nudge && state.supervision.nudgeEnabled) {
            showNudgeToast(nudge);
          } else if (activity.category === 'focused' || activity.category === 'neutral') {
            hideNudgeWindow(true);
          }
        }

        shouldBroadcastRuntime = true;
      }

      if (af.mode === 'countdown') {
        const totalMs = Math.max(1, af.plannedMinutes) * 60_000;
        const remainingMs = totalMs - elapsedMs;
        if (remainingMs <= 0) {
          completedThisTick = true;
          completeActiveFocusInternal(true, true);
        }
      }

      if (completedThisTick) {
        shouldBroadcastRuntime = false;
      }
    } else if (tracker.isActive() && (!af || !af.running)) {
      tracker.reset();
      hideNudgeWindow(true);
      shouldBroadcastRuntime = true;
    }

    const liveKey = JSON.stringify(tracker.getLiveState());
    if (liveKey !== lastBroadcastLiveKey) {
      lastBroadcastLiveKey = liveKey;
      shouldBroadcastRuntime = true;
    }

    if (shouldBroadcastRuntime) {
      void broadcastRuntimeStatus();
    }
  }, 1000);
}

// ---------------------------------------------------------------------------
// WebDAV Sync Orchestration
// ---------------------------------------------------------------------------

async function runWebDavSync(): Promise<{ ok: boolean; message: string; state?: AppState }> {
  if (webDavSyncInFlight) {
    return { ok: false, message: 'WebDAV 同步正在进行中，请稍候' };
  }
  webDavSyncInFlight = true;
  try {
    const config = store.getWebDavConfig();
    const res = await syncWithWebDav(config, store.getState(), {
      getFreshLocalState: () => store.getState(),
    });
    const now = Date.now();

    store.saveWebDavConfig({
      lastSyncedAt: res.ok ? now : config.lastSyncedAt,
      lastStatus: res.message,
    });

    if (res.ok && res.merged) {
      // Settings (including privacy) and local paths may change during the network round trip.
      const saved = store.saveState(mergeAppStates(store.getState(), res.merged).merged);
      syncSupervisionEngines(saved.supervision);
      broadcastState(saved);
      await broadcastRuntimeStatus();
      return { ok: true, message: res.message, state: saved };
    }

    await broadcastRuntimeStatus();
    return { ok: res.ok, message: res.message };
  } catch (err) {
    const message = `WebDAV 同步失败：${err instanceof Error ? err.message : String(err)}`;
    store.saveWebDavConfig({ lastStatus: message });
    await broadcastRuntimeStatus();
    return { ok: false, message };
  } finally {
    webDavSyncInFlight = false;
  }
}

function rescheduleWebDavTimer(): void {
  if (webDavTimer) {
    clearInterval(webDavTimer);
    webDavTimer = null;
  }
  const cfg = store.getWebDavConfig();
  if (cfg.enabled && cfg.autoSyncMinutes > 0 && cfg.url.trim() && cfg.username.trim() && cfg.password) {
    const intervalMs = Math.max(1, cfg.autoSyncMinutes) * 60_000;
    webDavTimer = setInterval(() => {
      void runWebDavSync();
    }, intervalMs);
  }
}

function applyLaunchOnStartup(enabled: boolean): void {
  if (process.platform === 'win32' || process.platform === 'darwin') {
    try {
      app.setLoginItemSettings({ openAtLogin: Boolean(enabled) });
    } catch (err) {
      console.warn('[Main] Failed to apply launchOnStartup:', err);
    }
    return;
  }

  if (process.platform === 'linux') {
    try {
      const xdgConfig = process.env.XDG_CONFIG_HOME;
      const configBase =
        xdgConfig && path.posix.isAbsolute(xdgConfig) && !xdgConfig.includes('\0')
          ? xdgConfig
          : path.join(os.homedir(), '.config');
      const autostartDir = path.join(configBase, 'autostart');
      const desktopFile = path.join(autostartDir, 'focus-starry.desktop');

      if (!enabled) {
        if (fs.existsSync(desktopFile)) {
          fs.unlinkSync(desktopFile);
        }
        return;
      }

      const appImagePath = process.env.APPIMAGE?.trim();
      const rawExec =
        appImagePath &&
        path.posix.isAbsolute(appImagePath) &&
        fs.existsSync(appImagePath) &&
        fs.statSync(appImagePath).isFile()
          ? appImagePath
          : process.execPath;

      if (!rawExec || /[\r\n\0"`$\\]/.test(rawExec)) {
        return;
      }

      fs.mkdirSync(autostartDir, { recursive: true });
      const content = [
        '[Desktop Entry]',
        'Type=Application',
        'Version=1.0',
        'Name=FocusStarry',
        'Comment=Local-first focus guardian & cosmic companion',
        `Exec="${rawExec}"`,
        'Terminal=false',
        'X-GNOME-Autostart-enabled=true',
        '',
      ].join('\n');
      fs.writeFileSync(desktopFile, content, { encoding: 'utf8', mode: 0o600 });
    } catch (err) {
      console.warn('[Main] Failed to apply Linux autostart desktop entry:', err);
    }
  }
}

// ---------------------------------------------------------------------------
// IPC Handlers (100% aligned with electron/preload.ts)
// ---------------------------------------------------------------------------

function registerIpcHandlers(): void {
  // State & Runtime
  handleTrustedIpc('state:get', () => store.getState());
  handleTrustedIpc('runtime:get', () => buildRuntimeStatus());

  // Stars & Focus Sessions
  handleTrustedIpc(
    'star:addManual',
    (
      _event,
      params: {
        label: string;
        appName?: string;
        source?: StarRecord['source'];
        durationMinutes?: number;
        forceGem?: boolean;
      }
    ) => {
      let createdStar!: StarRecord;
      const nextState = store.mutateState((current) => {
        const star = createStarForReward(current.stars, {
          id: crypto.randomUUID(),
          source: params.source ?? 'manual_restraint',
          device: CURRENT_DEVICE,
          label: params.label,
          appName: params.appName,
          durationMinutes: params.durationMinutes,
          forceGem: params.forceGem,
        });
        createdStar = star;

        const addInterception = params.source === 'manual_restraint' || !params.source;
        const interceptions = addInterception
          ? [
              ...current.interceptions,
              {
                id: crypto.randomUUID(),
                timestamp: star.createdAt,
                processName: (params.appName || 'manual-restraint').toLowerCase(),
                displayName: params.appName || '主动放下',
                outcome: 'resisted' as const,
                device: CURRENT_DEVICE,
                starId: star.id,
              },
            ]
          : current.interceptions;

        return {
          ...current,
          stars: [...current.stars, star],
          interceptions,
        };
      });

      broadcastState(nextState);
      return { state: nextState, star: createdStar };
    }
  );

  handleTrustedIpc(
    'focus:start',
    (
      _event,
      params: {
        mode: 'countdown' | 'countup';
        plannedMinutes: number;
        tagId: string;
        tagName: string;
        phase?: FocusPhase;
      }
    ) => startFocusSessionInternal(params)
  );

  handleTrustedIpc('focus:togglePause', () => {
    const current = store.getState();
    if (!current.activeFocus) return current;

    const now = Date.now();
    let nowPaused = false;
    const nextState = store.mutateState((state) => {
      const af = state.activeFocus;
      if (!af) return state;
      const nextAf: ActiveFocusState = af.paused
        ? {
            ...af,
            paused: false,
            accumulatedPausedMs:
              af.accumulatedPausedMs + (af.pausedAt ? Math.max(0, now - af.pausedAt) : 0),
            pausedAt: undefined,
            updatedAt: now,
          }
        : {
            ...af,
            paused: true,
            pausedAt: now,
            updatedAt: now,
          };
      nowPaused = nextAf.paused;
      return { ...state, activeFocus: nextAf };
    });

    if (nowPaused) {
      tracker.pauseStreak();
      hideNudgeWindow();
    }

    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  handleTrustedIpc('focus:complete', (_event, completed: boolean) =>
    completeActiveFocusInternal(Boolean(completed), false)
  );

  handleTrustedIpc('focus:cancel', () => {
    tracker.reset();
    hideNudgeWindow();
    const nextState = store.mutateState((current) => ({
      ...current,
      activeFocus: null,
    }));
    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  // Pomodoro Supervision, Nudge Toast & Break Reminder
  handleTrustedIpc('supervision:update', (_event, patch: Partial<SupervisionSettings>) => {
    const now = Date.now();
    const sanitized: Partial<SupervisionSettings> = { ...patch };
    const wasPrivate = store.getState().supervision.privacyRedactTitles;
    if (typeof sanitized.privacyRedactTitles !== 'boolean') delete sanitized.privacyRedactTitles;

    if (sanitized.focusMinutes !== undefined) {
      sanitized.focusMinutes = clamp(Math.round(sanitized.focusMinutes), 1, 240);
    }
    if (sanitized.breakMinutes !== undefined) {
      sanitized.breakMinutes = clamp(Math.round(sanitized.breakMinutes), 1, 60);
    }
    if (sanitized.snoozeMinutes !== undefined) {
      sanitized.snoozeMinutes = clamp(Math.round(sanitized.snoozeMinutes), 1, 30);
    }
    if (sanitized.distractionGraceSeconds !== undefined) {
      sanitized.distractionGraceSeconds = clamp(
        Math.round(sanitized.distractionGraceSeconds),
        3,
        180
      );
    }
    if (sanitized.nudgeCooldownSeconds !== undefined) {
      sanitized.nudgeCooldownSeconds = clamp(
        Math.round(sanitized.nudgeCooldownSeconds),
        15,
        600
      );
    }
    if (Array.isArray(sanitized.customFocusRules)) {
      sanitized.customFocusRules = sanitized.customFocusRules.map((r) => r.trim()).filter(Boolean);
    }
    if (Array.isArray(sanitized.customDistractRules)) {
      sanitized.customDistractRules = sanitized.customDistractRules
        .map((r) => r.trim())
        .filter(Boolean);
    }
    if (Array.isArray(sanitized.checklistItems)) {
      const cleaned = sanitized.checklistItems.map((it) => it.trim()).filter(Boolean);
      sanitized.checklistItems =
        cleaned.length > 0 ? cleaned : store.getState().supervision.checklistItems;
    }

    const nextState = store.mutateState((current) => ({
      ...current,
      supervision: {
        ...current.supervision,
        ...sanitized,
        updatedAt: now,
      },
    }));

    syncSupervisionEngines(nextState.supervision);
    if (!wasPrivate && nextState.supervision.privacyRedactTitles) {
      tracker.redactCurrentLabels();
      hideNudgeWindow(true);
    }
    if (!nextState.supervision.monitorEnabled) {
      tracker.reset();
      hideNudgeWindow(true);
    } else if (!nextState.supervision.nudgeEnabled) {
      hideNudgeWindow(true);
    }

    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  handleTrustedIpc('supervision:addWhitelist', (_event, token: string) => {
    const clean = (token || '').trim();
    if (!clean) return store.getState();
    const cleanLower = clean.toLowerCase();
    const now = Date.now();

    const nextState = store.mutateState((current) => {
      const sup = current.supervision;
      const alreadyInFocus = sup.customFocusRules.some(
        (r) => r.trim().toLowerCase() === cleanLower
      );
      const customFocusRules = alreadyInFocus
        ? [...sup.customFocusRules]
        : [...sup.customFocusRules, clean];
      const customDistractRules = sup.customDistractRules.filter(
        (r) => r.trim().toLowerCase() !== cleanLower
      );
      return {
        ...current,
        supervision: {
          ...sup,
          customFocusRules,
          customDistractRules,
          updatedAt: now,
        },
      };
    });

    syncSupervisionEngines(nextState.supervision);
    tracker.pauseStreak();
    hideNudgeWindow();
    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  handleTrustedIpc('supervision:addDistract', (_event, token: string) => {
    const clean = (token || '').trim();
    if (!clean) return store.getState();
    const cleanLower = clean.toLowerCase();
    const now = Date.now();

    const nextState = store.mutateState((current) => {
      const sup = current.supervision;
      const alreadyInDistract = sup.customDistractRules.some(
        (r) => r.trim().toLowerCase() === cleanLower
      );
      const customDistractRules = alreadyInDistract
        ? [...sup.customDistractRules]
        : [...sup.customDistractRules, clean];
      const customFocusRules = sup.customFocusRules.filter(
        (r) => r.trim().toLowerCase() !== cleanLower
      );
      return {
        ...current,
        supervision: {
          ...sup,
          customFocusRules,
          customDistractRules,
          updatedAt: now,
        },
      };
    });

    syncSupervisionEngines(nextState.supervision);
    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  handleTrustedIpc('supervision:removeRule', (_event, kind: 'focus' | 'distract', token: string) => {
    const target = (token || '').trim().toLowerCase();
    if (!target) return store.getState();
    const now = Date.now();

    const nextState = store.mutateState((current) => {
      const sup = current.supervision;
      const nextSup: SupervisionSettings =
        kind === 'focus'
          ? {
              ...sup,
              customFocusRules: sup.customFocusRules.filter(
                (r) => r.trim().toLowerCase() !== target
              ),
              updatedAt: now,
            }
          : {
              ...sup,
              customDistractRules: sup.customDistractRules.filter(
                (r) => r.trim().toLowerCase() !== target
              ),
              updatedAt: now,
            };
      return { ...current, supervision: nextSup };
    });

    syncSupervisionEngines(nextState.supervision);
    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  handleTrustedIpc('break:preview', () => {
    triggerBreakPreview();
  });

  handleTrustedIpc('nudge:preview', () => {
    triggerNudgePreview();
  });

  handleTrustedIpc('break:getPending', () => pendingBreakReminder);

  handleTrustedIpc('break:decide', (_event, decision: BreakReminderDecision) =>
    handleBreakDecision(decision)
  );

  handleTrustedIpc('nudge:getPending', () => pendingNudge);

  handleTrustedIpc('nudge:dismiss', () => {
    hideNudgeWindow();
  });

  // Rules, Positive Apps, Schedules, Tags, Rest Days & Settings
  handleTrustedIpc(
    'rule:upsert',
    (_event, rule: Partial<GuardRule> & { processName: string; displayName: string }) => {
      const now = Date.now();
      const normProc = normalizeProcessName(rule.processName);
      const canonicalKey = getCanonicalIdentity(normProc);
      const canonicalDef = resolveCanonicalApp(normProc);

      const nextState = store.mutateState((current) => {
        const matchingCanonical = current.rules.filter(
          (r) => !r.deleted && getCanonicalIdentity(r.processName) === canonicalKey
        );
        const existing =
          (rule.id ? current.rules.find((r) => r.id === rule.id) : undefined) ??
          matchingCanonical[0];
        const id = existing?.id || rule.id || crypto.randomUUID();

        const processAliases = getAllAliasesForRule({
          processName: normProc,
          processAliases: [
            ...(existing?.processAliases ?? []),
            ...(rule.processAliases ?? []),
            ...(existing?.processName ? [existing.processName] : []),
            ...matchingCanonical.flatMap((r) => [r.processName, ...(r.processAliases ?? [])]),
          ],
        });

        const built: GuardRule = {
          id,
          processName: normProc,
          processAliases,
          displayName:
            rule.displayName.trim() || existing?.displayName || canonicalDef?.displayName || normProc,
          executablePath: rule.executablePath ?? existing?.executablePath,
          iconDataUrl: rule.iconDataUrl ?? existing?.iconDataUrl,
          enabled: rule.enabled ?? existing?.enabled ?? true,
          interceptOnOpen: rule.interceptOnOpen ?? existing?.interceptOnOpen ?? true,
          dailyLimitMinutes: Math.max(
            0,
            Math.round(rule.dailyLimitMinutes ?? existing?.dailyLimitMinutes ?? 0)
          ),
          dailyMaxOpens: clamp(
            Math.round(rule.dailyMaxOpens ?? existing?.dailyMaxOpens ?? 0),
            0,
            50
          ),
          breathingSeconds: clamp(
            Math.round(
              rule.breathingSeconds ?? existing?.breathingSeconds ?? current.settings.breathingSeconds
            ),
            0,
            10
          ),
          customPrompt: rule.customPrompt ?? existing?.customPrompt ?? current.settings.defaultPrompt,
          strictDuringFocus: rule.strictDuringFocus ?? existing?.strictDuringFocus ?? true,
          updatedAt: now,
          deleted: false,
        };

        const duplicateIds = new Set(
          matchingCanonical.filter((r) => r.id !== id).map((r) => r.id)
        );
        const nextRules = current.rules
          .filter((r) => r.id !== id)
          .map((r) => (duplicateIds.has(r.id) ? { ...r, deleted: true, updatedAt: now } : r));
        nextRules.push(built);

        return {
          ...current,
          rules: nextRules,
        };
      });

      broadcastState(nextState);
      return nextState;
    }
  );

  handleTrustedIpc('rule:delete', (_event, ruleId: string) => {
    const now = Date.now();
    let unlockRemoved = false;

    const nextState = store.mutateState((current) => ({
      ...current,
      rules: current.rules.map((r) => {
        if (r.id === ruleId) {
          const canonicalKey = getCanonicalIdentity(r.processName);
          if (activeTempUnlocks.delete(canonicalKey)) {
            unlockRemoved = true;
          }
          return { ...r, deleted: true, updatedAt: now };
        }
        return r;
      }),
    }));

    broadcastState(nextState);
    if (unlockRemoved) {
      void broadcastRuntimeStatus();
    }
    return nextState;
  });

  handleTrustedIpc('rule:toggle', (_event, ruleId: string, enabled: boolean) => {
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      rules: current.rules.map((r) =>
        r.id === ruleId ? { ...r, enabled: Boolean(enabled), updatedAt: now } : r
      ),
    }));

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc(
    'positive:upsert',
    (_event, item: Partial<PositiveApp> & { displayName: string }) => {
      const now = Date.now();
      const nextState = store.mutateState((current) => {
        const list = current.positiveApps ?? [];
        const id = item.id || `pos-${crypto.randomUUID().slice(0, 8)}`;
        const existing = list.find((a) => a.id === id);
        const rawExe = item.executablePath !== undefined ? item.executablePath.trim() : undefined;
        const safeExe =
          rawExe === undefined
            ? existing?.executablePath
            : rawExe && validateExecutableLaunchTarget(rawExe, CURRENT_LAUNCH_PLATFORM)
              ? rawExe
              : undefined;
        const built: PositiveApp = {
          id,
          displayName: item.displayName.trim() || existing?.displayName || '正向工具',
          executablePath: safeExe,
          launchUrl: sanitizeLaunchUrl(item.launchUrl ?? existing?.launchUrl),
          iconDataUrl: item.iconDataUrl ?? existing?.iconDataUrl,
          updatedAt: now,
          deleted: false,
        };
        return {
          ...current,
          positiveApps: [...list.filter((a) => a.id !== id), built],
        };
      });

      broadcastState(nextState);
      return nextState;
    }
  );

  handleTrustedIpc('positive:delete', (_event, appId: string) => {
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      positiveApps: (current.positiveApps ?? []).map((a) =>
        a.id === appId ? { ...a, deleted: true, updatedAt: now } : a
      ),
    }));

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc(
    'schedule:upsert',
    (
      _event,
      schedule: Partial<ScheduleShield> & { name: string; startHHMM: string; endHHMM: string }
    ) => {
      const now = Date.now();
      const sanitizeHHMM = (raw: string, fallback: string): string => {
        const m = /^(\d{1,2}):(\d{2})$/.exec((raw || '').trim());
        if (!m) return fallback;
        const h = clamp(Number(m[1]), 0, 23);
        const min = clamp(Number(m[2]), 0, 59);
        return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
      };

      const nextState = store.mutateState((current) => {
        const list = current.schedules ?? [];
        const id = schedule.id || `sched-${crypto.randomUUID().slice(0, 8)}`;
        const existing = list.find((s) => s.id === id);
        const rawWeekdays = Array.isArray(schedule.weekdays)
          ? schedule.weekdays
              .map((d) => Math.round(Number(d)))
              .filter((d) => Number.isFinite(d) && d >= 0 && d <= 6)
          : existing?.weekdays ?? [0, 1, 2, 3, 4, 5, 6];
        const weekdays = Array.from(new Set(rawWeekdays)).sort((a, b) => a - b);

        const built: ScheduleShield = {
          id,
          name: schedule.name.trim() || existing?.name || '定时守护',
          startHHMM: sanitizeHHMM(schedule.startHHMM, existing?.startHHMM ?? '23:30'),
          endHHMM: sanitizeHHMM(schedule.endHHMM, existing?.endHHMM ?? '07:30'),
          weekdays,
          enabled: schedule.enabled ?? existing?.enabled ?? true,
          updatedAt: now,
          deleted: false,
        };
        return {
          ...current,
          schedules: [...list.filter((s) => s.id !== id), built],
        };
      });

      broadcastState(nextState);
      return nextState;
    }
  );

  handleTrustedIpc('schedule:delete', (_event, scheduleId: string) => {
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      schedules: (current.schedules ?? []).map((s) =>
        s.id === scheduleId ? { ...s, deleted: true, updatedAt: now } : s
      ),
    }));

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc(
    'tag:upsert',
    (_event, tag: Partial<FocusTag> & { name: string; color: string }) => {
      const now = Date.now();
      const nextState = store.mutateState((current) => {
        const id = tag.id || `tag-${crypto.randomUUID().slice(0, 8)}`;
        const existing = current.tags.find((t) => t.id === id);
        const built: FocusTag = {
          id,
          name: tag.name.trim(),
          color: tag.color,
          icon: tag.icon || existing?.icon || 'Sparkles',
          updatedAt: now,
          deleted: false,
        };
        return {
          ...current,
          tags: [...current.tags.filter((t) => t.id !== id), built],
        };
      });

      broadcastState(nextState);
      return nextState;
    }
  );

  handleTrustedIpc('tag:delete', (_event, tagId: string) => {
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      tags: current.tags.map((t) => (t.id === tagId ? { ...t, deleted: true, updatedAt: now } : t)),
    }));

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc('restdays:update', (_event, patch: Partial<RestDaySettings>) => {
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      restDays: { ...current.restDays, ...patch, updatedAt: now },
    }));

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc('settings:update', async (_event, patch: Partial<UserSettings>) => {
    const prevSettings = store.getState().settings;
    const now = Date.now();

    const sanitizedPatch: Partial<UserSettings> = { ...patch };
    if (sanitizedPatch.breathingSeconds !== undefined) {
      sanitizedPatch.breathingSeconds = clamp(Math.round(sanitizedPatch.breathingSeconds), 0, 10);
    }
    const nextState = store.mutateState((current) => ({
      ...current,
      settings: {
        ...current.settings,
        ...sanitizedPatch,
        updatedAt: now,
      },
    }));

    if (nextState.settings.launchOnStartup !== prevSettings.launchOnStartup) {
      applyLaunchOnStartup(nextState.settings.launchOnStartup);
    }

    broadcastState(nextState);
    return nextState;
  });

  handleTrustedIpc('guard:setPaused', (_event, paused: boolean) => setGuardPausedState(paused));

  // Windows Guard, Installed App Picker, Direct Search & Interception
  handleTrustedIpc('guard:listWindows', () => listGuardApps(false));
  handleTrustedIpc('guard:listInstalledApps', () => listGuardApps(true));

  handleTrustedIpc('guard:pickExe', async (): Promise<RunningWindowInfo | null> => {
    try {
      const parentWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const options: Electron.OpenDialogOptions =
        process.platform === 'linux'
          ? {
              title: '选择 Linux 应用程序可执行文件',
              properties: ['openFile'],
              filters: [{ name: '所有文件', extensions: ['*'] }],
            }
          : {
              title: '选择 Windows 应用程序 (.exe)',
              properties: ['openFile'],
              filters: [
                { name: 'Windows 应用程序', extensions: ['exe'] },
                { name: '所有文件', extensions: ['*'] },
              ],
            };
      const result = parentWin
        ? await dialog.showOpenDialog(parentWin, options)
        : await dialog.showOpenDialog(options);

      if (result.canceled || result.filePaths.length === 0) {
        return null;
      }

      const exePath = result.filePaths[0];
      if (!fs.existsSync(exePath) || !fs.statSync(exePath).isFile()) {
        return null;
      }
      const baseWithExt = path.basename(exePath);
      const processName = normalizeProcessName(baseWithExt);
      const windowTitle = path.basename(exePath, path.extname(exePath)) || baseWithExt;

      let iconDataUrl: string | undefined;
      if (process.platform === 'win32') {
        try {
          const icon = await app.getFileIcon(exePath, { size: 'normal' });
          if (icon && !icon.isEmpty()) {
            iconDataUrl = icon.toDataURL();
          }
        } catch (err) {
          console.warn('[Main] app.getFileIcon failed for', exePath, err);
        }
      }

      return {
        pid: 0,
        processName,
        windowTitle,
        executablePath: exePath,
        iconDataUrl,
      };
    } catch (err) {
      console.error('[Main] guard:pickExe failed:', err);
      return null;
    }
  });

  handleTrustedIpc('guard:directSearch', (_event, engine: string, query: string) =>
    openDirectSearchInternal(engine, query)
  );

  handleTrustedIpc('guard:launchPositive', (_event, appId: string) =>
    launchPositiveAppInternal(appId)
  );

  handleTrustedIpc('interception:test', (_event, ruleId?: string) => triggerTestInterception(ruleId));
  handleTrustedIpc('interception:getPending', () => pendingInterception);
  handleTrustedIpc('interception:ready', (event, promptId: unknown) => {
    if (
      typeof promptId === 'number' &&
      Number.isSafeInteger(promptId) &&
      awaitingReadyPromptId === promptId &&
      interceptionWindow &&
      !interceptionWindow.isDestroyed() &&
      event.sender === interceptionWindow.webContents
    ) {
      revealInterceptionWindowNow(interceptionWindow);
    }
  });
  handleTrustedIpc('interception:setStage', (event, stage: unknown) => {
    if (
      !interceptionWindow ||
      interceptionWindow.isDestroyed() ||
      event.sender !== interceptionWindow.webContents
    ) {
      return;
    }
    const nextStage = stage === 'unlock' ? 'unlock' : 'pause';
    interceptionStage = nextStage;
    if (nextStage === 'pause' && pendingInterception && interceptionWindow.isVisible()) {
      registerInterceptionShortcuts();
    } else {
      unregisterInterceptionShortcuts();
    }
  });
  handleTrustedIpc('interception:decide', (_event, decision: InterceptionDecision) =>
    handleInterceptionDecision(decision)
  );
  handleTrustedIpc('unlock:endEarly', (_event, processName: string) =>
    handleEndTempUnlockEarly(processName)
  );

  // WebDAV Sync
  handleTrustedIpc('webdav:saveConfig', async (_event, patch: Partial<WebDavConfig>) => {
    store.saveWebDavConfig(patch);
    rescheduleWebDavTimer();
    await broadcastRuntimeStatus();
    return store.getSafeWebDavConfig();
  });

  handleTrustedIpc('webdav:test', async (_event, override?: Partial<WebDavConfig>) => {
    const effective = store.getWebDavConfig(override);
    const res = await testWebDavConnection(effective);
    return { ok: res.ok, message: res.message };
  });

  handleTrustedIpc('webdav:syncNow', () => runWebDavSync());

  // Local JSON Backup Export & Smart Merge Import
  handleTrustedIpc('backup:export', async () => {
    try {
      const parentWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const defaultName = `focus-starry-backup-${new Date().toISOString().slice(0, 10)}.json`;
      const options: Electron.SaveDialogOptions = {
        title: '导出拾星专注备份',
        defaultPath: path.join(app.getPath('documents'), defaultName),
        filters: [{ name: '拾星专注 JSON 备份', extensions: ['json'] }],
      };
      const result = parentWin
        ? await dialog.showSaveDialog(parentWin, options)
        : await dialog.showSaveDialog(options);

      if (result.canceled || !result.filePath) {
        return { ok: false, message: '已取消导出' };
      }

      fs.writeFileSync(result.filePath, JSON.stringify(omitExecutablePaths(store.getState()), null, 2), 'utf8');
      return { ok: true, path: result.filePath, message: '已成功导出本地备份文件' };
    } catch (err) {
      return {
        ok: false,
        message: `导出失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });

  handleTrustedIpc('backup:import', async () => {
    try {
      const parentWin = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const options: Electron.OpenDialogOptions = {
        title: '导入并智能合并拾星专注备份',
        properties: ['openFile'],
        filters: [{ name: '拾星专注 JSON 备份', extensions: ['json'] }],
      };
      const result = parentWin
        ? await dialog.showOpenDialog(parentWin, options)
        : await dialog.showOpenDialog(options);

      if (result.canceled || result.filePaths.length === 0) {
        return { ok: false, message: '已取消导入' };
      }

      const file = result.filePaths[0];
      const stat = fs.statSync(file);
      if (!stat.isFile() || stat.size > MAX_BACKUP_BYTES) {
        return { ok: false, message: '请选择不超过 10 MB 的 JSON 备份文件' };
      }
      const raw = fs.readFileSync(file, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return { ok: false, message: '备份文件格式无效' };
      }

      const summary = mergeAppStates(store.getState(), parsed as Partial<AppState>, {
        preserveLocalDesktopSettings: true,
      });
      const saved = store.saveState(summary.merged);
      syncSupervisionEngines(saved.supervision);
      broadcastState(saved);
      void broadcastRuntimeStatus();
      return {
        ok: true,
        state: saved,
        message: `已智能合并备份（新增 ${summary.addedStars} 颗星 · ${summary.addedSessions} 条专注）`,
      };
    } catch (err) {
      return {
        ok: false,
        message: `导入失败：${err instanceof Error ? err.message : String(err)}`,
      };
    }
  });

  handleTrustedIpc('stars:resetZero', () => {
    lastEarnedStar = null;
    const now = Date.now();
    const nextState = store.mutateState((current) => ({
      ...current,
      stars: [],
      interceptions: [],
      starsResetAt: now,
    }));
    broadcastState(nextState);
    void broadcastRuntimeStatus();
    return nextState;
  });

  // Floating Capsule Native-Free Drag (prevents Windows transparent titlebar bleed)
  onTrustedIpc('capsule:dragStart', (event) => {
    if (!capsuleWindow || capsuleWindow.isDestroyed() || event.sender !== capsuleWindow.webContents) {
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    const bounds = capsuleWindow.getBounds();
    capsuleDragState = {
      cursorX: cursor.x,
      cursorY: cursor.y,
      winX: bounds.x,
      winY: bounds.y,
    };
  });

  onTrustedIpc('capsule:dragMove', (event) => {
    if (
      !capsuleDragState ||
      !capsuleWindow ||
      capsuleWindow.isDestroyed() ||
      event.sender !== capsuleWindow.webContents
    ) {
      return;
    }
    const cursor = screen.getCursorScreenPoint();
    const nextX = Math.round(capsuleDragState.winX + (cursor.x - capsuleDragState.cursorX));
    const nextY = Math.round(capsuleDragState.winY + (cursor.y - capsuleDragState.cursorY));
    capsuleWindow.setBounds({ x: nextX, y: nextY, width: CAPSULE_WIDTH, height: CAPSULE_HEIGHT });
  });

  onTrustedIpc('capsule:dragEnd', (event) => {
    if (!capsuleWindow || capsuleWindow.isDestroyed() || event.sender !== capsuleWindow.webContents) {
      return;
    }
    capsuleDragState = null;
    applyCapsulePillRegion(capsuleWindow);
  });

  // Window Controls
  handleTrustedIpc('window:minimize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (store.getState().settings.minimizeToTray) {
      mainWindow.hide();
    } else {
      mainWindow.minimize();
    }
  });

  handleTrustedIpc('window:maximize', () => {
    if (!mainWindow || mainWindow.isDestroyed()) return;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  });

  handleTrustedIpc('window:close', () => {
    mainWindow?.close();
  });

  handleTrustedIpc('window:openMain', (_event, tab?: string) => {
    openAndFocusMainWindow(tab);
  });
}

// ---------------------------------------------------------------------------
// Application Bootstrap & Clean Shutdown
// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock();

if (!gotSingleInstanceLock) {
  app.quit();
} else {
  if (process.platform === 'win32') {
    app.setAppUserModelId('io.github.focus-starry.desktop');
  }

  app.on('second-instance', () => {
    openAndFocusMainWindow();
  });

  app.whenReady().then(async () => {
    if (!DEV_SERVER_URL) {
      session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
        callback({
          responseHeaders: { ...details.responseHeaders, 'Content-Security-Policy': [OFFLINE_CSP] },
        });
      });
    }

    const { safeStorage } = require('electron') as typeof import('electron');
    const isStrongSafeStorageAvailable = (): boolean => {
      if (!safeStorage.isEncryptionAvailable()) return false;
      if (process.platform === 'linux' && typeof safeStorage.getSelectedStorageBackend === 'function') {
        const backend = safeStorage.getSelectedStorageBackend();
        if (backend === 'basic_text' || backend === 'unknown') {
          return false;
        }
      }
      return true;
    };
    const cipher: CredentialCipher = {
      isEncryptionAvailable: isStrongSafeStorageAvailable,
      encrypt: (text) => safeStorage.encryptString(text).toString('base64'),
      decrypt: (b64) => safeStorage.decryptString(Buffer.from(b64, 'base64')),
    };
    const dataDir = path.join(app.getPath('userData'), 'data');
    store = new StateStore(dataDir, cipher);
    syncSupervisionEngines(store.getState().supervision);
    const bootFocus = store.getState().activeFocus;
    if (bootFocus && (bootFocus.phase ?? 'focus') === 'focus') {
      lastFocusTag = { tagId: bootFocus.tagId, tagName: bootFocus.tagName };
    }
    appIcon = createCosmicStarIcon(32);

    registerIpcHandlers();
    initSystemTray();
    createMainWindow();
    syncCapsuleVisibility();

    // Start native foreground monitor helper (Windows or Linux X11)
    if (process.platform === 'win32') {
      if (fs.existsSync(WIN_GUARD_SCRIPT_PATH)) {
        desktopGuard = new WinGuardHelper(
          WIN_GUARD_SCRIPT_PATH,
          (ev) => {
            handleForegroundEvent(ev);
          },
          () => {
            applyCapsulePillRegion();
          }
        );
        desktopGuard.start();
        syncInstantWatchProcesses();
      } else {
        console.warn(`[Main] win-guard.ps1 not found at ${WIN_GUARD_SCRIPT_PATH}`);
      }
    } else if (process.platform === 'linux') {
      desktopGuard = new LinuxGuardHelper(
        (ev) => {
          handleForegroundEvent(ev);
        },
        () => {
          lastGuardActive = computeGuardActive();
          void broadcastRuntimeStatus();
        }
      );
      desktopGuard.start();
      syncInstantWatchProcesses();
    }

    applyLaunchOnStartup(store.getState().settings.launchOnStartup);

    // Start WebDAV periodic sync & 1s runtime ticker
    rescheduleWebDavTimer();
    startOneSecondTicker();

    // Silently pre-warm hidden interception overlay so the first interception has 0ms cold-boot lag
    setTimeout(() => {
      if (!isQuitting) {
        ensureInterceptionWindow();
      }
    }, 900);

    // Reposition capsule, nudge & overlays cleanly on display layout changes
    screen.on('display-metrics-changed', () => {
      if (capsuleWindow && !capsuleWindow.isDestroyed()) {
        positionCapsuleWindow(capsuleWindow);
        applyCapsulePillRegion(capsuleWindow);
      }
      if (interceptionWindow && !interceptionWindow.isDestroyed() && interceptionWindow.isVisible()) {
        applyInterceptionDisplayBounds(interceptionWindow);
      }
      if (
        breakReminderWindow &&
        !breakReminderWindow.isDestroyed() &&
        breakReminderWindow.isVisible()
      ) {
        applyBreakPrimaryBounds(breakReminderWindow);
      }
      if (nudgeWindow && !nudgeWindow.isDestroyed() && nudgeWindow.isVisible()) {
        positionNudgeWindow(nudgeWindow);
      }
    });
  });

  app.on('activate', () => {
    openAndFocusMainWindow();
  });

  app.on('will-quit', () => {
    unregisterInterceptionShortcuts();
  });

  app.on('window-all-closed', () => {
    if (isQuitting || !store?.getState().settings.minimizeToTray) {
      isQuitting = true;
      app.quit();
    }
  });

  app.on('before-quit', () => {
    isQuitting = true;
    breakAllowClose = true;
    unregisterInterceptionShortcuts();

    if (tickerTimer) {
      clearInterval(tickerTimer);
      tickerTimer = null;
    }
    if (webDavTimer) {
      clearInterval(webDavTimer);
      webDavTimer = null;
    }
    if (nudgeAutoHideTimer) {
      clearTimeout(nudgeAutoHideTimer);
      nudgeAutoHideTimer = null;
    }

    desktopGuard?.stop();
    desktopGuard = null;

    if (capsuleWindow && !capsuleWindow.isDestroyed()) {
      capsuleWindow.destroy();
    }
    if (interceptionWindow && !interceptionWindow.isDestroyed()) {
      interceptionWindow.destroy();
    }
    if (breakReminderWindow && !breakReminderWindow.isDestroyed()) {
      breakReminderWindow.destroy();
    }
    for (const sec of secondaryBreakWindows) {
      if (!sec.isDestroyed()) {
        sec.destroy();
      }
    }
    secondaryBreakWindows = [];
    if (nudgeWindow && !nudgeWindow.isDestroyed()) {
      nudgeWindow.destroy();
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
  });
}
