import type {
  ActiveFocusState,
  AppState,
  FocusTag,
  GuardRule,
  InterceptionEvent,
  PositiveApp,
  ScheduleShield,
  StarRecord,
  SupervisionSettings,
  TempUnlockGrant,
} from './types';
import { CONSTELLATIONS, PLANETS } from './astronomy';
import { sanitizeLaunchUrl } from './security';
import {
  getAllAliasesForRule,
  getCanonicalIdentity,
  isSameCanonicalApp,
  normalizeProcessName,
} from './guardApps';

export const DEFAULT_POSITIVE_APPS: PositiveApp[] = [
  { id: 'pos-vscode', displayName: 'VS Code', executablePath: 'code.exe', updatedAt: 1 },
  { id: 'pos-obsidian', displayName: 'Obsidian 笔记', executablePath: 'obsidian.exe', updatedAt: 1 },
  { id: 'pos-wikipedia', displayName: '维基百科', launchUrl: 'https://zh.wikipedia.org/', updatedAt: 1 },
  { id: 'pos-arxiv', displayName: 'arXiv 论文库', launchUrl: 'https://arxiv.org/', updatedAt: 1 },
];

export const DEFAULT_SCHEDULES: ScheduleShield[] = [
  {
    id: 'sched-sleep',
    name: '深夜睡眠守护',
    startHHMM: '23:30',
    endHHMM: '07:30',
    weekdays: [0, 1, 2, 3, 4, 5, 6],
    enabled: false,
    updatedAt: 1,
  },
];

export const PROCESS_ALIAS_GROUPS: Record<string, string[]> = {
  'wechat.exe': ['wechat.exe', 'weixin.exe', 'wechat', 'weixin', 'wechat-universal'],
  'weixin.exe': ['weixin.exe', 'wechat.exe', 'weixin', 'wechat', 'wechat-universal'],
  'qq.exe': ['qq.exe', 'qqnt.exe', 'tim.exe', 'qq', 'linuxqq', 'qqnt'],
  'qqnt.exe': ['qqnt.exe', 'qq.exe', 'tim.exe', 'qq', 'linuxqq', 'qqnt'],
  'bilibili.exe': ['bilibili.exe', 'bilibili'],
  'steam.exe': ['steam.exe', 'steamwebhelper.exe', 'steam', 'steamwebhelper'],
};

function stripExe(name: string): string {
  const clean = name.trim().toLowerCase();
  return clean.endsWith('.exe') ? clean.slice(0, -4) : clean;
}

export function matchesGuardRule(rule: GuardRule, processName: string): boolean {
  if (rule.deleted) return false;
  const target = processName.trim().toLowerCase();
  if (!target) return false;
  const targetBare = stripExe(target);
  const primary = rule.processName.trim().toLowerCase();
  if (primary === target || stripExe(primary) === targetBare) return true;
  if (
    rule.processAliases?.some((a) => {
      const al = a.trim().toLowerCase();
      return al === target || stripExe(al) === targetBare;
    })
  ) {
    return true;
  }
  const builtIn = PROCESS_ALIAS_GROUPS[primary] ?? PROCESS_ALIAS_GROUPS[`${stripExe(primary)}.exe`];
  if (builtIn && (builtIn.includes(target) || builtIn.includes(targetBare))) return true;
  return false;
}

export function findActiveScheduleShield(
  schedules: ScheduleShield[] | undefined,
  now = Date.now()
): ScheduleShield | null {
  if (!schedules || schedules.length === 0) return null;
  const d = new Date(now);
  const weekday = d.getDay();
  const prevWeekday = (weekday + 6) % 7;
  const curMins = d.getHours() * 60 + d.getMinutes();

  for (const s of schedules) {
    if (!s.enabled || s.deleted) continue;
    const [sh, sm] = s.startHHMM.split(':').map(Number);
    const [eh, em] = s.endHHMM.split(':').map(Number);
    if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) continue;
    const startMins = sh * 60 + sm;
    const endMins = eh * 60 + em;
    if (startMins <= endMins) {
      if (s.weekdays.includes(weekday) && curMins >= startMins && curMins < endMins) return s;
    } else {
      // Crosses midnight e.g. 23:30 -> 07:30: pre-midnight uses today's weekday, post-midnight uses yesterday's
      if (
        (curMins >= startMins && s.weekdays.includes(weekday)) ||
        (curMins < endMins && s.weekdays.includes(prevWeekday))
      ) {
        return s;
      }
    }
  }
  return null;
}

export const STARTER_GUARD_RULES: GuardRule[] = [
  {
    id: 'starter-wechat',
    processName: 'weixin.exe',
    processAliases: ['wechat.exe', 'weixin.exe'],
    displayName: '微信',
    enabled: false,
    interceptOnOpen: true,
    dailyLimitMinutes: 30,
    dailyMaxOpens: 8,
    breathingSeconds: 3,
    customPrompt: '打开微信是为了回复重要消息，还是下意识点进来了？',
    strictDuringFocus: true,
    updatedAt: 1,
  },
  {
    id: 'starter-qq',
    processName: 'qq.exe',
    processAliases: ['qq.exe', 'qqnt.exe', 'tim.exe'],
    displayName: 'QQ',
    enabled: false,
    interceptOnOpen: true,
    dailyLimitMinutes: 30,
    dailyMaxOpens: 8,
    breathingSeconds: 3,
    customPrompt: '现在是必须打开 QQ 吗？',
    strictDuringFocus: false,
    updatedAt: 1,
  },
  {
    id: 'starter-bilibili',
    processName: 'bilibili.exe',
    displayName: '哔哩哔哩',
    enabled: false,
    interceptOnOpen: true,
    dailyLimitMinutes: 30,
    dailyMaxOpens: 5,
    breathingSeconds: 3,
    customPrompt: '先刷 2 分钟视频？还记得上次一晃过了多久吗？',
    strictDuringFocus: true,
    updatedAt: 1,
  },
  {
    id: 'starter-steam',
    processName: 'steam.exe',
    processAliases: ['steam.exe', 'steamwebhelper.exe'],
    displayName: 'Steam',
    enabled: false,
    interceptOnOpen: true,
    dailyLimitMinutes: 60,
    dailyMaxOpens: 3,
    breathingSeconds: 4,
    customPrompt: '手头的正事收尾了吗？不如先专注一轮再放松。',
    strictDuringFocus: true,
    updatedAt: 1,
  },
];

export const DEFAULT_CHECKLIST_ITEMS: string[] = [
  '喝一杯温水（约 200 ml）',
  '远眺窗外或 6 米外 20 秒，放松眼肌',
  '去趟洗手间，避免久坐憋着',
  '起身走动一分钟，拉伸肩颈与手腕',
];

export function createDefaultSupervisionSettings(): SupervisionSettings {
  return {
    focusMinutes: 45,
    breakMinutes: 5,
    snoozeMinutes: 5,
    monitorEnabled: true,
    distractionGraceSeconds: 15,
    nudgeEnabled: true,
    nudgeCooldownSeconds: 60,
    mixedPlatformsByTitle: true,
    privacyRedactTitles: false,
    fullscreenBreakTakeover: true,
    customFocusRules: [],
    customDistractRules: [],
    checklistItems: [...DEFAULT_CHECKLIST_ITEMS],
    updatedAt: 1,
  };
}

export const DEFAULT_FOCUS_TAGS: FocusTag[] = [
  { id: 'tag-study', name: '深度自学', color: '#60a5fa', icon: 'BookOpen', updatedAt: 1 },
  { id: 'tag-code', name: '代码工程', color: '#34d399', icon: 'Code2', updatedAt: 1 },
  { id: 'tag-paper', name: '论文科研', color: '#c084fc', icon: 'FlaskConical', updatedAt: 1 },
  { id: 'tag-read', name: '安静阅读', color: '#fbbf24', icon: 'Sparkles', updatedAt: 1 },
  { id: 'tag-write', name: '思考写作', color: '#fb7185', icon: 'PenTool', updatedAt: 1 },
];

export const DEFAULT_PROMPTS = [
  '现在是必须打开吗？',
  '打开是为了做什么？',
  '此刻停下来深呼吸一次，再决定要不要继续。',
  '你是刻意打开，还是肌肉记忆滑了进来？',
  '先刷 2 分钟？还记得上次一晃过了多久吗？',
  '刷完这 10 分钟后，你会比现在更平静吗？',
  '屏幕对面有无数算法，屏幕正面我来帮你拦一下。',
  '深呼吸三秒，把决定权还给理性的自己。',
  '放下这一次，今晚的极光海就多一颗星。',
  '真正让你充实的目标，藏在放下屏幕之后。',
];

export function generatePin(): string {
  // Rejection sampling keeps all six-digit values equally likely in Node and the browser.
  const sample = new Uint32Array(1);
  const limit = Math.floor(2 ** 32 / 900000) * 900000;
  do {
    globalThis.crypto.getRandomValues(sample);
  } while (sample[0] >= limit);
  return String(100000 + sample[0] % 900000);
}

export function createInitialState(deviceId: string, now = Date.now()): AppState {
  return {
    schemaVersion: 1,
    deviceId,
    stars: [],
    sessions: [],
    interceptions: [],
    rules: STARTER_GUARD_RULES.map((r) => ({ ...r })),
    positiveApps: DEFAULT_POSITIVE_APPS.map((a) => ({ ...a })),
    schedules: DEFAULT_SCHEDULES.map((s) => ({ ...s })),
    tags: DEFAULT_FOCUS_TAGS.map((t) => ({ ...t })),
    restDays: {
      weekdays: [],
      skipInterceptionOnRestDay: false,
      updatedAt: 1,
    },
    settings: {
      defaultPrompt: '现在是必须打开吗？',
      breathingSeconds: 3,
      soundscapeId: 'deep_space',
      soundVolume: 0.45,
      showFloatingCapsule: true,
      minimizeToTray: true,
      launchOnStartup: false,
      companionAnimal: 'cat',
      showConstellationArt: true,
      updatedAt: 1,
    },
    supervision: createDefaultSupervisionSettings(),
    activeFocus: null,
    lastModifiedAt: now,
  };
}

export interface MergeSummary {
  merged: AppState;
  changed: boolean;
  addedStars: number;
  addedSessions: number;
  addedInterceptions: number;
  updatedRules: number;
}

function mergeByIdGrowOnly<T extends { id: string }>(
  local: T[],
  remote: T[],
  sortKey: (item: T) => number
): { items: T[]; addedCount: number } {
  const map = new Map<string, T>();
  for (const item of local) {
    map.set(item.id, item);
  }
  let addedCount = 0;
  for (const item of remote) {
    if (!map.has(item.id)) {
      map.set(item.id, item);
      addedCount++;
    }
  }
  const items = Array.from(map.values()).sort((a, b) => sortKey(a) - sortKey(b));
  return { items, addedCount };
}

function mergeByIdLWW<T extends { id: string; updatedAt: number }>(
  local: T[],
  remote: T[]
): { items: T[]; updatedCount: number } {
  const map = new Map<string, T>();
  for (const item of local) {
    map.set(item.id, item);
  }
  let updatedCount = 0;
  for (const item of remote) {
    const prev = map.get(item.id);
    if (!prev || item.updatedAt > prev.updatedAt) {
      map.set(item.id, item);
      updatedCount++;
    }
  }
  return { items: Array.from(map.values()), updatedCount };
}

/** Keep machine-specific paths and obsolete connection details out of portable JSON. */
export function omitExecutablePaths(state: AppState): AppState {
  const { lanSyncPort, lanSyncPin, selectedLanIp, ...settings } = state.settings;
  return {
    ...state,
    settings,
    rules: state.rules.map(({ executablePath, ...rule }) => rule),
    positiveApps: state.positiveApps?.map(({ executablePath, ...app }) => app),
  };
}

function sanitizeAppEntries<T extends GuardRule | PositiveApp>(local: T[], incoming: T[]): T[] {
  const paths = new Map(local.map((item) => [item.id, item.executablePath]));
  return incoming.map((item) => {
    const clean = { ...item };
    delete clean.executablePath;
    const localPath = paths.get(item.id);
    if (localPath) clean.executablePath = localPath;
    // The Windows helper and native picker only emit embedded PNG icons.
    if (typeof clean.iconDataUrl !== 'string' || !clean.iconDataUrl.startsWith('data:image/png;base64,')) {
      delete clean.iconDataUrl;
    }
    if ('launchUrl' in clean) clean.launchUrl = sanitizeLaunchUrl(clean.launchUrl);
    return clean;
  });
}

function validateRemoteCollections(remote: Partial<AppState>): void {
  if (!remote || typeof remote !== 'object' || Array.isArray(remote)) {
    throw new Error('无效的同步数据');
  }
  for (const key of ['stars', 'sessions', 'interceptions', 'rules', 'positiveApps', 'schedules', 'tags'] as const) {
    const rows = remote[key];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || rows.some((row) => typeof row?.id !== 'string' || !row.id)) {
      throw new Error('备份记录格式无效');
    }
  }
  // These fields feed the foreground classifier immediately after a merge and on every startup.
  const strings = (value: unknown) =>
    value === undefined || (Array.isArray(value) && value.every((item) => typeof item === 'string'));
  const sup = remote.supervision;
  if (!strings(sup?.customFocusRules) || !strings(sup?.customDistractRules) || !strings(sup?.checklistItems) ||
      remote.rules?.some((rule) => typeof rule.processName !== 'string' || !strings(rule.processAliases))) {
    throw new Error('备份中的监督规则格式无效');
  }
}

/**
 * Deterministic merge with device-local settings and launch permissions.
 * - Stars, Sessions, Interceptions: G-Set union by UUID (never lose earned stars or focus history).
 * - Rules & Tags: Per-item LWW with soft-delete tombstones.
 * - Settings: Preserves local desktop-only network settings (LAN port/pin/tray/startup) while syncing shared preferences.
 * - ActiveFocus: Latest updatedAt wins so Start/Pause/Stop syncs cleanly across PC & Mobile.
 */
export function mergeAppStates(
  local: AppState,
  remote: Partial<AppState>,
  options?: { preserveLocalDesktopSettings?: boolean }
): MergeSummary {
  const preserveDesktop = options?.preserveLocalDesktopSettings ?? true;
  validateRemoteCollections(remote);

  const effectiveResetAt = Math.max(local.starsResetAt ?? 0, remote.starsResetAt ?? 0);
  const resetChanged = effectiveResetAt !== (local.starsResetAt ?? 0);

  const localStars = effectiveResetAt > 0
    ? local.stars.filter((s) => s.createdAt > effectiveResetAt)
    : local.stars;
  const remoteStars = effectiveResetAt > 0
    ? (remote.stars ?? []).filter((s) => s.createdAt > effectiveResetAt)
    : remote.stars ?? [];
  const localInterceptions = effectiveResetAt > 0
    ? local.interceptions.filter((e) => e.timestamp > effectiveResetAt)
    : local.interceptions;
  const remoteInterceptions = effectiveResetAt > 0
    ? (remote.interceptions ?? []).filter((e) => e.timestamp > effectiveResetAt)
    : remote.interceptions ?? [];

  const starsRes = mergeByIdGrowOnly(localStars, remoteStars, (s) => s.createdAt);
  const sessionsRes = mergeByIdGrowOnly(local.sessions, remote.sessions ?? [], (s) => s.startedAt);
  const interceptionsRes = mergeByIdGrowOnly(
    localInterceptions,
    remoteInterceptions,
    (e) => e.timestamp
  );
  const rulesRes = mergeByIdLWW(local.rules, sanitizeAppEntries(local.rules, remote.rules ?? []));
  const apps = local.positiveApps ?? [];
  const positiveRes = mergeByIdLWW(apps, sanitizeAppEntries(apps, remote.positiveApps ?? []));
  const schedulesRes = mergeByIdLWW(local.schedules ?? [], remote.schedules ?? []);
  const tagsRes = mergeByIdLWW(local.tags, remote.tags ?? []);

  let restDays = local.restDays;
  let restChanged = false;
  if (remote.restDays && remote.restDays.updatedAt > local.restDays.updatedAt) {
    restDays = { ...remote.restDays };
    restChanged = true;
  }

  let settings = local.settings;
  let settingsChanged = false;
  if (remote.settings && remote.settings.updatedAt > local.settings.updatedAt) {
    settings = preserveDesktop
      ? {
          ...local.settings,
          ...remote.settings,
          lanSyncPort: local.settings.lanSyncPort,
          lanSyncPin: local.settings.lanSyncPin,
          selectedLanIp: local.settings.selectedLanIp,
          minimizeToTray: local.settings.minimizeToTray,
          launchOnStartup: local.settings.launchOnStartup,
          showFloatingCapsule: local.settings.showFloatingCapsule,
        }
      : { ...remote.settings };
    settingsChanged = true;
  }

  let supervision = local.supervision ?? createDefaultSupervisionSettings();
  let supervisionChanged = false;
  if (remote.supervision && remote.supervision.updatedAt > supervision.updatedAt) {
    supervision = {
      ...supervision,
      ...remote.supervision,
      // Sync and backup imports cannot silently change how this device records titles.
      privacyRedactTitles: supervision.privacyRedactTitles ?? false,
      customFocusRules: Array.isArray(remote.supervision.customFocusRules)
        ? [...remote.supervision.customFocusRules]
        : supervision.customFocusRules,
      customDistractRules: Array.isArray(remote.supervision.customDistractRules)
        ? [...remote.supervision.customDistractRules]
        : supervision.customDistractRules,
      checklistItems:
        Array.isArray(remote.supervision.checklistItems) &&
        remote.supervision.checklistItems.length > 0
          ? [...remote.supervision.checklistItems]
          : supervision.checklistItems,
    };
    supervisionChanged = true;
  }

  let activeFocus: ActiveFocusState | null = local.activeFocus;
  let focusChanged = false;
  if (remote.activeFocus !== undefined) {
    const localTs = local.activeFocus?.updatedAt ?? 0;
    const remoteTs = remote.activeFocus?.updatedAt ?? 0;
    if (remote.activeFocus && remoteTs > localTs) {
      activeFocus = { ...remote.activeFocus };
      focusChanged = true;
    } else if (
      remote.activeFocus === null &&
      local.activeFocus !== null &&
      (remote.lastModifiedAt ?? 0) > localTs + 1500
    ) {
      // Remote explicitly cleared active focus later
      activeFocus = null;
      focusChanged = true;
    }
  }

  const changed =
    resetChanged ||
    starsRes.items.length !== local.stars.length ||
    interceptionsRes.items.length !== local.interceptions.length ||
    starsRes.addedCount > 0 ||
    sessionsRes.addedCount > 0 ||
    interceptionsRes.addedCount > 0 ||
    rulesRes.updatedCount > 0 ||
    positiveRes.updatedCount > 0 ||
    schedulesRes.updatedCount > 0 ||
    tagsRes.updatedCount > 0 ||
    restChanged ||
    settingsChanged ||
    supervisionChanged ||
    focusChanged;

  const merged: AppState = {
    schemaVersion: 1,
    deviceId: local.deviceId,
    stars: starsRes.items,
    sessions: sessionsRes.items,
    interceptions: interceptionsRes.items,
    rules: rulesRes.items,
    positiveApps: positiveRes.items,
    schedules: schedulesRes.items,
    tags: tagsRes.items,
    ...(effectiveResetAt > 0 ? { starsResetAt: effectiveResetAt } : {}),
    restDays,
    settings,
    supervision,
    activeFocus,
    lastModifiedAt: Math.max(local.lastModifiedAt, remote.lastModifiedAt ?? 0),
  };

  return {
    merged,
    changed,
    addedStars: starsRes.addedCount,
    addedSessions: sessionsRes.addedCount,
    addedInterceptions: interceptionsRes.addedCount,
    updatedRules: rulesRes.updatedCount,
  };
}

export function toDateKey(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function getAppTodayUsage(
  interceptions: InterceptionEvent[],
  processName: string,
  now = Date.now(),
  extraAliases?: string[]
): { todayOpens: number; todayMinutes: number; todayResisted: number; streakDays: number } {
  const key = toDateKey(now);
  const aliasSet = new Set(
    getAllAliasesForRule({ processName, processAliases: extraAliases })
  );
  const targetCanonical = getCanonicalIdentity(processName);

  let todayOpens = 0;
  let todayMinutes = 0;
  let todayResisted = 0;
  const resistedDays = new Set<string>();

  for (const ev of interceptions) {
    const evProc = normalizeProcessName(ev.processName);
    const sameApp =
      aliasSet.has(evProc) || isSameCanonicalApp(evProc, processName) || getCanonicalIdentity(evProc) === targetCanonical;
    if (!sameApp) continue;
    const evKey = toDateKey(ev.timestamp);
    if (ev.outcome === 'resisted' || ev.outcome === 'timeout_resisted') {
      resistedDays.add(evKey);
      if (evKey === key) todayResisted += 1;
    } else if (ev.outcome === 'allowed_timed' || ev.outcome === 'timeout_extended') {
      if (evKey === key) {
        todayOpens += 1;
        todayMinutes += ev.grantedMinutes ?? 0;
      }
    }
  }

  // Consecutive days resisting this app (honest daily streak)
  let streakDays = 0;
  const todayMid = new Date(`${key}T00:00:00`).getTime();
  let checkMs = resistedDays.has(key) ? todayMid : todayMid - 86400000;
  while (resistedDays.has(toDateKey(checkMs))) {
    streakDays += 1;
    checkMs -= 86400000;
  }

  return { todayOpens, todayMinutes, todayResisted, streakDays };
}

export type GuardDecision =
  | { shouldIntercept: false; reason: 'disabled' | 'rest_day' | 'temp_unlocked' | 'not_configured' }
  | {
      shouldIntercept: true;
      triggerReason: 'open_pause' | 'daily_time_limit' | 'daily_open_limit' | 'focus_guard' | 'schedule_shield';
      todayOpens: number;
      todayMinutes: number;
      activeScheduleName?: string;
    };

export function evaluateGuardPolicy(
  rule: GuardRule,
  state: AppState,
  activeUnlock: TempUnlockGrant | undefined,
  now = Date.now()
): GuardDecision {
  if (!rule.enabled || rule.deleted) {
    return { shouldIntercept: false, reason: 'disabled' };
  }

  const isFocusRunning = Boolean(state.activeFocus?.running && !state.activeFocus?.paused);
  const usage = getAppTodayUsage(state.interceptions, rule.processName, now, rule.processAliases);

  // Active focus guard takes highest priority when enabled on rule
  if (isFocusRunning && rule.strictDuringFocus) {
    return {
      shouldIntercept: true,
      triggerReason: 'focus_guard',
      todayOpens: usage.todayOpens,
      todayMinutes: usage.todayMinutes,
    };
  }

  // If user currently has a valid temporary unlock window, let them work uninterrupted
  if (activeUnlock && activeUnlock.expiresAt > now) {
    return { shouldIntercept: false, reason: 'temp_unlocked' };
  }

  // Scheduled Shield window (e.g. 23:30-07:30 sleep shield) overrides rest day
  const activeSchedule = findActiveScheduleShield(state.schedules, now);
  if (activeSchedule) {
    return {
      shouldIntercept: true,
      triggerReason: 'schedule_shield',
      todayOpens: usage.todayOpens,
      todayMinutes: usage.todayMinutes,
      activeScheduleName: activeSchedule.name,
    };
  }

  // Check Rest Day exemption
  const weekday = new Date(now).getDay();
  if (state.restDays.skipInterceptionOnRestDay && state.restDays.weekdays.includes(weekday)) {
    return { shouldIntercept: false, reason: 'rest_day' };
  }

  if (rule.dailyLimitMinutes > 0 && usage.todayMinutes >= rule.dailyLimitMinutes) {
    return {
      shouldIntercept: true,
      triggerReason: 'daily_time_limit',
      todayOpens: usage.todayOpens,
      todayMinutes: usage.todayMinutes,
    };
  }

  if (rule.dailyMaxOpens > 0 && usage.todayOpens >= rule.dailyMaxOpens) {
    return {
      shouldIntercept: true,
      triggerReason: 'daily_open_limit',
      todayOpens: usage.todayOpens,
      todayMinutes: usage.todayMinutes,
    };
  }

  if (rule.interceptOnOpen) {
    return {
      shouldIntercept: true,
      triggerReason: 'open_pause',
      todayOpens: usage.todayOpens,
      todayMinutes: usage.todayMinutes,
    };
  }

  return { shouldIntercept: false, reason: 'not_configured' };
}

export interface ComputedStats {
  totalStars: number;
  todayStars: number;
  totalGemStars: number;
  totalFocusMinutes: number;
  todayFocusMinutes: number;
  totalResisted: number;
  todayResisted: number;
  totalAllowedOpens: number;
  resistRatePercent: number;
  currentStreakDays: number;
  bestStreakDays: number;
  completedConstellations: number;
  unlockedPlanetsCount: number;
  constellationProgress: Record<string, { litNodes: number[]; total: number; completed: boolean }>;
  planetUnlocks: Record<string, { unlocked: boolean; starProgress: number; focusProgress: number }>;
  dailyMap: Record<
    string,
    {
      dateKey: string;
      stars: StarRecord[];
      focusMinutes: number;
      resistedCount: number;
      allowedCount: number;
    }
  >;
  last7Days: {
    dateKey: string;
    label: string;
    stars: number;
    focusMinutes: number;
    resisted: number;
  }[];
  tagBreakdown: { tagId: string; tagName: string; color: string; minutes: number }[];
  appBreakdown: { processName: string; displayName: string; resisted: number; allowed: number; minutes: number }[];
}

export function computeStats(state: AppState, now = Date.now()): ComputedStats {
  const todayKey = toDateKey(now);
  const dailyMap: ComputedStats['dailyMap'] = {};

  const ensureDay = (dateKey: string) => {
    if (!dailyMap[dateKey]) {
      dailyMap[dateKey] = {
        dateKey,
        stars: [],
        focusMinutes: 0,
        resistedCount: 0,
        allowedCount: 0,
      };
    }
    return dailyMap[dateKey];
  };

  let todayStars = 0;
  let totalGemStars = 0;
  const activeDayKeys = new Set<string>();

  for (const s of state.stars) {
    const k = toDateKey(s.createdAt);
    ensureDay(k).stars.push(s);
    activeDayKeys.add(k);
    if (k === todayKey) todayStars++;
    if (s.isGem) totalGemStars++;
  }

  let totalFocusMinutes = 0;
  let todayFocusMinutes = 0;
  const tagMap = new Map<string, { tagId: string; tagName: string; color: string; minutes: number }>();
  const tagColorById = new Map(state.tags.map((t) => [t.id, t.color]));

  for (const sess of state.sessions) {
    const mins = Math.max(0, sess.actualMinutes);
    totalFocusMinutes += mins;
    const k = toDateKey(sess.startedAt);
    ensureDay(k).focusMinutes += mins;
    if (mins > 0) activeDayKeys.add(k);
    if (k === todayKey) todayFocusMinutes += mins;

    const existing = tagMap.get(sess.tagId);
    if (existing) {
      existing.minutes += mins;
    } else {
      tagMap.set(sess.tagId, {
        tagId: sess.tagId,
        tagName: sess.tagName,
        color: tagColorById.get(sess.tagId) ?? '#818cf8',
        minutes: mins,
      });
    }
  }

  let totalResisted = 0;
  let todayResisted = 0;
  let totalAllowedOpens = 0;
  const appMap = new Map<
    string,
    { processName: string; displayName: string; resisted: number; allowed: number; minutes: number }
  >();

  for (const ev of state.interceptions) {
    const k = toDateKey(ev.timestamp);
    const day = ensureDay(k);
    const procKey = ev.processName.toLowerCase();
    let appEntry = appMap.get(procKey);
    if (!appEntry) {
      appEntry = {
        processName: procKey,
        displayName: ev.displayName,
        resisted: 0,
        allowed: 0,
        minutes: 0,
      };
      appMap.set(procKey, appEntry);
    }

    if (ev.outcome === 'resisted' || ev.outcome === 'timeout_resisted') {
      totalResisted++;
      day.resistedCount++;
      appEntry.resisted++;
      if (k === todayKey) todayResisted++;
    } else {
      totalAllowedOpens++;
      day.allowedCount++;
      appEntry.allowed++;
      appEntry.minutes += ev.grantedMinutes ?? 0;
    }
  }

  const totalInterceptions = totalResisted + totalAllowedOpens;
  const resistRatePercent =
    totalInterceptions === 0 ? 100 : Math.round((totalResisted / totalInterceptions) * 100);

  // Streak calculation
  const sortedDays = Array.from(activeDayKeys).sort();
  let bestStreakDays = 0;
  let run = 0;
  let prevMs: number | null = null;
  for (const dk of sortedDays) {
    const ms = new Date(`${dk}T00:00:00`).getTime();
    if (prevMs !== null && Math.round((ms - prevMs) / 86400000) === 1) {
      run++;
    } else {
      run = 1;
    }
    if (run > bestStreakDays) bestStreakDays = run;
    prevMs = ms;
  }

  let currentStreakDays = 0;
  const todayMid = new Date(`${todayKey}T00:00:00`).getTime();
  let checkMs = activeDayKeys.has(todayKey) ? todayMid : todayMid - 86400000;
  while (activeDayKeys.has(toDateKey(checkMs))) {
    currentStreakDays++;
    checkMs -= 86400000;
  }

  // Constellation progress
  const constellationProgress: ComputedStats['constellationProgress'] = {};
  let completedConstellations = 0;
  for (const c of CONSTELLATIONS) {
    const litSet = new Set<number>();
    for (const s of state.stars) {
      if (s.constellationId === c.id && s.constellationNodeIndex >= 0) {
        litSet.add(s.constellationNodeIndex);
      }
    }
    const litNodes = Array.from(litSet).sort((a, b) => a - b);
    const completed = litNodes.length >= c.nodes.length;
    if (completed) completedConstellations++;
    constellationProgress[c.id] = { litNodes, total: c.nodes.length, completed };
  }

  // Planet unlocks
  const planetUnlocks: ComputedStats['planetUnlocks'] = {};
  let unlockedPlanetsCount = 0;
  for (const p of PLANETS) {
    const unlocked =
      state.stars.length >= p.unlockStars && totalFocusMinutes >= p.unlockFocusMinutes;
    if (unlocked) unlockedPlanetsCount++;
    planetUnlocks[p.id] = {
      unlocked,
      starProgress: Math.min(1, p.unlockStars === 0 ? 1 : state.stars.length / p.unlockStars),
      focusProgress: Math.min(
        1,
        p.unlockFocusMinutes === 0 ? 1 : totalFocusMinutes / p.unlockFocusMinutes
      ),
    };
  }

  // Last 7 days chart
  const last7Days: ComputedStats['last7Days'] = [];
  for (let i = 6; i >= 0; i--) {
    const ts = todayMid - i * 86400000;
    const dk = toDateKey(ts);
    const dObj = new Date(ts);
    const entry = dailyMap[dk];
    last7Days.push({
      dateKey: dk,
      label: `${dObj.getMonth() + 1}/${dObj.getDate()}`,
      stars: entry?.stars.length ?? 0,
      focusMinutes: entry?.focusMinutes ?? 0,
      resisted: entry?.resistedCount ?? 0,
    });
  }

  return {
    totalStars: state.stars.length,
    todayStars,
    totalGemStars,
    totalFocusMinutes,
    todayFocusMinutes,
    totalResisted,
    todayResisted,
    totalAllowedOpens,
    resistRatePercent,
    currentStreakDays,
    bestStreakDays,
    completedConstellations,
    unlockedPlanetsCount,
    constellationProgress,
    planetUnlocks,
    dailyMap,
    last7Days,
    tagBreakdown: Array.from(tagMap.values()).sort((a, b) => b.minutes - a.minutes),
    appBreakdown: Array.from(appMap.values()).sort(
      (a, b) => b.resisted + b.allowed - (a.resisted + a.allowed)
    ),
  };
}
