import type {
  AppState,
  BreakReminderDecision,
  BreakReminderPayload,
  DistractionNudge,
  FocusSession,
  FocusTag,
  GuardRule,
  InterceptionDecision,
  InterceptionPromptPayload,
  PositiveApp,
  RestDaySettings,
  RunningWindowInfo,
  RuntimeStatus,
  ScheduleShield,
  StarRecord,
  SupervisionSettings,
  UserSettings,
  WebDavConfig,
} from '@shared/types';
import { createStarForReward } from '@shared/astronomy';
import { getAllAliasesForRule, getCanonicalIdentity, normalizeProcessName } from '@shared/guardApps';
import { createInitialState, mergeAppStates, omitExecutablePaths } from '@shared/syncEngine';
import { MAX_BACKUP_BYTES, sanitizeLaunchUrl } from '@shared/security';
import type { ElectronFocusStarryAPI } from '../../electron/preload';

declare global {
  interface Window {
    focusStarry?: ElectronFocusStarryAPI;
  }
}

export interface UnifiedClient {
  isElectron: boolean;
  isMobileMode: boolean;

  getState: () => Promise<AppState>;
  subscribeState: (cb: (state: AppState) => void) => () => void;
  getRuntimeStatus: () => Promise<RuntimeStatus | null>;
  subscribeRuntime: (cb: (status: RuntimeStatus) => void) => () => void;

  addManualStar: (params: {
    label: string;
    appName?: string;
    source?: StarRecord['source'];
    durationMinutes?: number;
    forceGem?: boolean;
  }) => Promise<{ state: AppState; star: StarRecord }>;
  startFocus: (params: {
    mode: 'countdown' | 'countup';
    plannedMinutes: number;
    tagId: string;
    tagName: string;
    phase?: 'focus' | 'snooze' | 'break';
  }) => Promise<AppState>;
  togglePauseFocus: () => Promise<AppState>;
  completeFocus: (completed: boolean) => Promise<{ state: AppState; star?: StarRecord }>;
  cancelFocus: () => Promise<AppState>;

  // Pomodoro Supervision & Break Reminder
  updateSupervision: (patch: Partial<SupervisionSettings>) => Promise<AppState>;
  addWhitelistRule: (token: string) => Promise<AppState>;
  addDistractRule: (token: string) => Promise<AppState>;
  removeSupervisionRule: (kind: 'focus' | 'distract', token: string) => Promise<AppState>;
  previewBreakReminder: () => Promise<void>;
  previewNudge: () => Promise<void>;
  getPendingBreakReminder: () => Promise<BreakReminderPayload | null>;
  subscribeBreakReminder: (cb: (payload: BreakReminderPayload) => void) => () => void;
  submitBreakDecision: (decision: BreakReminderDecision) => Promise<AppState>;
  getPendingNudge: () => Promise<DistractionNudge | null>;
  subscribeNudge: (cb: (nudge: DistractionNudge) => void) => () => void;
  dismissNudge: () => Promise<void>;

  upsertRule: (rule: Partial<GuardRule> & { processName: string; displayName: string }) => Promise<AppState>;
  deleteRule: (ruleId: string) => Promise<AppState>;
  toggleRule: (ruleId: string, enabled: boolean) => Promise<AppState>;
  upsertPositiveApp: (app: Partial<PositiveApp> & { displayName: string }) => Promise<AppState>;
  deletePositiveApp: (appId: string) => Promise<AppState>;
  upsertSchedule: (schedule: Partial<ScheduleShield> & { name: string; startHHMM: string; endHHMM: string }) => Promise<AppState>;
  deleteSchedule: (scheduleId: string) => Promise<AppState>;
  upsertTag: (tag: Partial<FocusTag> & { name: string; color: string }) => Promise<AppState>;
  deleteTag: (tagId: string) => Promise<AppState>;
  updateRestDays: (patch: Partial<RestDaySettings>) => Promise<AppState>;
  updateSettings: (patch: Partial<UserSettings>) => Promise<AppState>;
  setGuardPaused: (paused: boolean) => Promise<RuntimeStatus | null>;

  listRunningWindows: () => Promise<RunningWindowInfo[]>;
  listInstalledApps: () => Promise<RunningWindowInfo[]>;
  pickExecutableApp: () => Promise<RunningWindowInfo | null>;
  openDirectSearch: (engine: string, query: string) => Promise<void>;
  launchPositiveApp: (appId: string) => Promise<void>;
  testInterception: (ruleId?: string) => Promise<void>;
  getPendingInterception: () => Promise<InterceptionPromptPayload | null>;
  subscribeInterceptionPrompt: (cb: (payload: InterceptionPromptPayload) => void) => () => void;
  subscribeInterceptionClear: (cb: () => void) => () => void;
  subscribeInterceptionHotkey: (cb: (action: 'resist') => void) => () => void;
  notifyInterceptionReady: (promptId: number) => Promise<void>;
  setInterceptionStage: (stage: 'pause' | 'unlock') => Promise<void>;
  submitInterceptionDecision: (decision: InterceptionDecision) => Promise<{ state: AppState; star?: StarRecord }>;
  endTempUnlockEarly: (processName: string) => Promise<{ state: AppState; star?: StarRecord }>;

  startCapsuleDrag: () => void;
  moveCapsuleDrag: () => void;
  endCapsuleDrag: () => void;

  saveWebDavConfig: (patch: Partial<WebDavConfig>) => Promise<RuntimeStatus['webDav'] | null>;
  testWebDav: (override?: Partial<WebDavConfig>) => Promise<{ ok: boolean; message: string }>;
  syncWebDavNow: () => Promise<{ ok: boolean; message: string; state?: AppState }>;
  exportBackupJson: () => Promise<{ ok: boolean; path?: string; message: string }>;
  importBackupJson: (fileText?: string) => Promise<{ ok: boolean; message: string; state?: AppState }>;
  resetStarsZero: () => Promise<AppState>;

  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  openMainWindow: (tab?: string) => Promise<void>;
  subscribeNavigateTab: (cb: (tab: string) => void) => () => void;
}

const STORAGE_STATE_KEY = 'focus_starry_web_state_v1';

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `id-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

class WebClient implements UnifiedClient {
  isElectron = false;
  isMobileMode = true;
  private stateListeners = new Set<(s: AppState) => void>();
  private state = this.loadLocalState();

  private loadLocalState(): AppState {
    try {
      const raw = localStorage.getItem(STORAGE_STATE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<AppState>;
        const base = createInitialState(parsed.deviceId || `web-${makeUuid().slice(0, 8)}`);
        return {
          ...base,
          ...parsed,
          restDays: { ...base.restDays, ...(parsed.restDays ?? {}) },
          settings: { ...base.settings, ...(parsed.settings ?? {}) },
          supervision: { ...base.supervision, ...(parsed.supervision ?? {}) },
          stars: Array.isArray(parsed.stars) ? parsed.stars : [],
          sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
          interceptions: Array.isArray(parsed.interceptions) ? parsed.interceptions : [],
          rules: Array.isArray(parsed.rules) && parsed.rules.length > 0 ? parsed.rules : base.rules,
          positiveApps: Array.isArray(parsed.positiveApps) && parsed.positiveApps.length > 0 ? parsed.positiveApps : base.positiveApps,
          schedules: Array.isArray(parsed.schedules) && parsed.schedules.length > 0 ? parsed.schedules : base.schedules,
          tags: Array.isArray(parsed.tags) && parsed.tags.length > 0 ? parsed.tags : base.tags,
        };
      }
    } catch {}
    const fresh = createInitialState(`web-${makeUuid().slice(0, 8)}`);
    this.persistState(fresh);
    return fresh;
  }

  private persistState(next: AppState): void {
    this.state = next;
    try {
      localStorage.setItem(STORAGE_STATE_KEY, JSON.stringify(next));
    } catch {}
    for (const cb of this.stateListeners) cb(next);
  }

  getState = async () => this.state;

  subscribeState = (cb: (state: AppState) => void) => {
    this.stateListeners.add(cb);
    return () => this.stateListeners.delete(cb);
  };

  getRuntimeStatus = async () => null;
  subscribeRuntime = () => () => {};

  addManualStar = async (params: {
    label: string;
    appName?: string;
    source?: StarRecord['source'];
    durationMinutes?: number;
    forceGem?: boolean;
  }) => {
    const star = createStarForReward(this.state.stars, {
      id: makeUuid(),
      source: params.source ?? 'manual_restraint',
      device: 'mobile',
      label: params.label,
      appName: params.appName,
      durationMinutes: params.durationMinutes,
      forceGem: params.forceGem,
    });
    const addInterception = params.source === 'manual_restraint' || !params.source;
    const interceptions = addInterception
      ? [
          ...this.state.interceptions,
          {
            id: makeUuid(),
            timestamp: star.createdAt,
            processName: (params.appName || 'manual-restraint').toLowerCase(),
            displayName: params.appName || '主动放下',
            outcome: 'resisted' as const,
            device: 'mobile' as const,
            starId: star.id,
          },
        ]
      : this.state.interceptions;
    const next: AppState = {
      ...this.state,
      stars: [...this.state.stars, star],
      interceptions,
      lastModifiedAt: Date.now(),
    };
    this.persistState(next);
    return { state: next, star };
  };

  startFocus = async (params: {
    mode: 'countdown' | 'countup';
    plannedMinutes: number;
    tagId: string;
    tagName: string;
    phase?: 'focus' | 'snooze' | 'break';
  }) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      activeFocus: {
        running: true,
        paused: false,
        sessionId: makeUuid(),
        phase: params.phase ?? 'focus',
        mode: params.mode,
        startedAt: now,
        accumulatedPausedMs: 0,
        plannedMinutes: params.plannedMinutes,
        tagId: params.tagId,
        tagName: params.tagName,
        device: 'mobile',
        updatedAt: now,
      },
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  togglePauseFocus = async () => {
    const af = this.state.activeFocus;
    if (!af) return this.state;
    const now = Date.now();
    const nextAf = af.paused
      ? {
          ...af,
          paused: false,
          accumulatedPausedMs: af.accumulatedPausedMs + (af.pausedAt ? now - af.pausedAt : 0),
          pausedAt: undefined,
          updatedAt: now,
        }
      : { ...af, paused: true, pausedAt: now, updatedAt: now };
    const next: AppState = { ...this.state, activeFocus: nextAf, lastModifiedAt: now };
    this.persistState(next);
    return next;
  };

  completeFocus = async (completed: boolean) => {
    const af = this.state.activeFocus;
    if (!af) return { state: this.state };
    const now = Date.now();
    if (af.phase === 'break') {
      const next: AppState = { ...this.state, activeFocus: null, lastModifiedAt: now };
      this.persistState(next);
      return { state: next };
    }
    const pausedExtra = af.paused && af.pausedAt ? now - af.pausedAt : 0;
    const elapsedMs = Math.max(0, now - af.startedAt - af.accumulatedPausedMs - pausedExtra);
    const actualMinutes = Math.max(1, Math.round(elapsedMs / 60000));

    let star: StarRecord | undefined;
    const newStars: StarRecord[] = [...this.state.stars];
    if (completed || actualMinutes >= 5) {
      const rewardCount = actualMinutes >= 45 ? 3 : actualMinutes >= 30 ? 2 : 1;
      for (let i = 0; i < rewardCount; i++) {
        const s = createStarForReward(newStars, {
          id: makeUuid(),
          createdAt: now + i,
          source: 'focus_completed',
          device: 'mobile',
          label: `专注 · ${af.tagName} ${actualMinutes} 分钟`,
          focusTagId: af.tagId,
          durationMinutes: actualMinutes,
          forceGem: actualMinutes >= 45 && i === rewardCount - 1,
        });
        newStars.push(s);
        star = s;
      }
    }

    const session: FocusSession = {
      id: af.sessionId,
      startedAt: af.startedAt,
      endedAt: now,
      plannedMinutes: af.plannedMinutes,
      actualMinutes,
      mode: af.mode,
      completed,
      tagId: af.tagId,
      tagName: af.tagName,
      device: 'mobile',
      starId: star?.id,
    };

    const next: AppState = {
      ...this.state,
      stars: newStars,
      sessions: [...this.state.sessions, session],
      activeFocus: null,
      lastModifiedAt: now,
    };
    this.persistState(next);
    return { state: next, star };
  };

  cancelFocus = async () => {
    const now = Date.now();
    const next: AppState = { ...this.state, activeFocus: null, lastModifiedAt: now };
    this.persistState(next);
    return next;
  };

  updateSupervision = async (patch: Partial<SupervisionSettings>) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      supervision: { ...this.state.supervision, ...patch, updatedAt: now },
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  addWhitelistRule = async (token: string) => {
    const clean = token.trim();
    if (!clean) return this.state;
    const focus = Array.from(new Set([...this.state.supervision.customFocusRules, clean]));
    const distract = this.state.supervision.customDistractRules.filter(
      (r) => r.toLowerCase() !== clean.toLowerCase()
    );
    return this.updateSupervision({ customFocusRules: focus, customDistractRules: distract });
  };

  addDistractRule = async (token: string) => {
    const clean = token.trim();
    if (!clean) return this.state;
    const distract = Array.from(new Set([...this.state.supervision.customDistractRules, clean]));
    const focus = this.state.supervision.customFocusRules.filter(
      (r) => r.toLowerCase() !== clean.toLowerCase()
    );
    return this.updateSupervision({ customFocusRules: focus, customDistractRules: distract });
  };

  removeSupervisionRule = async (kind: 'focus' | 'distract', token: string) => {
    const target = token.toLowerCase();
    if (kind === 'focus') {
      return this.updateSupervision({
        customFocusRules: this.state.supervision.customFocusRules.filter(
          (r) => r.toLowerCase() !== target
        ),
      });
    }
    return this.updateSupervision({
      customDistractRules: this.state.supervision.customDistractRules.filter(
        (r) => r.toLowerCase() !== target
      ),
    });
  };

  previewBreakReminder = async () => {};
  previewNudge = async () => {};
  getPendingBreakReminder = async () => null;
  subscribeBreakReminder = () => () => {};
  submitBreakDecision = async () => this.state;
  getPendingNudge = async () => null;
  subscribeNudge = () => () => {};
  dismissNudge = async () => {};

  upsertRule = async (rule: Partial<GuardRule> & { processName: string; displayName: string }) => {
    const now = Date.now();
    const normProc = normalizeProcessName(rule.processName);
    const targetCanon = getCanonicalIdentity(normProc);
    const existing = this.state.rules.find(
      (r) => (rule.id && r.id === rule.id) || (!r.deleted && getCanonicalIdentity(r.processName) === targetCanon)
    );
    const id = rule.id || existing?.id || makeUuid();
    const aliases = getAllAliasesForRule({
      processName: normProc,
      processAliases: rule.processAliases ?? existing?.processAliases,
    });

    const built: GuardRule = {
      id,
      processName: normProc,
      processAliases: aliases,
      displayName: rule.displayName,
      executablePath: rule.executablePath ?? existing?.executablePath,
      iconDataUrl: rule.iconDataUrl ?? existing?.iconDataUrl,
      enabled: rule.enabled ?? existing?.enabled ?? true,
      interceptOnOpen: rule.interceptOnOpen ?? existing?.interceptOnOpen ?? true,
      dailyLimitMinutes: rule.dailyLimitMinutes ?? existing?.dailyLimitMinutes ?? 0,
      dailyMaxOpens: rule.dailyMaxOpens ?? existing?.dailyMaxOpens ?? 0,
      breathingSeconds: rule.breathingSeconds ?? existing?.breathingSeconds ?? this.state.settings.breathingSeconds,
      customPrompt: rule.customPrompt ?? existing?.customPrompt ?? this.state.settings.defaultPrompt,
      strictDuringFocus: rule.strictDuringFocus ?? existing?.strictDuringFocus ?? true,
      updatedAt: now,
      deleted: false,
    };
    const next: AppState = {
      ...this.state,
      rules: [...this.state.rules.filter((r) => r.id !== id), built],
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  deleteRule = async (ruleId: string) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      rules: this.state.rules.map((r) => (r.id === ruleId ? { ...r, deleted: true, updatedAt: now } : r)),
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  toggleRule = async (ruleId: string, enabled: boolean) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      rules: this.state.rules.map((r) => (r.id === ruleId ? { ...r, enabled, updatedAt: now } : r)),
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  upsertPositiveApp = async (app: Partial<PositiveApp> & { displayName: string }) => {
    const now = Date.now();
    const id = app.id || makeUuid();
    const existing = (this.state.positiveApps ?? []).find((a) => a.id === id);
    const built: PositiveApp = {
      id,
      displayName: app.displayName,
      executablePath: app.executablePath ?? existing?.executablePath,
      launchUrl: sanitizeLaunchUrl(app.launchUrl ?? existing?.launchUrl),
      iconDataUrl: app.iconDataUrl ?? existing?.iconDataUrl,
      updatedAt: now,
      deleted: false,
    };
    const next: AppState = {
      ...this.state,
      positiveApps: [...(this.state.positiveApps ?? []).filter((a) => a.id !== id), built],
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  deletePositiveApp = async (appId: string) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      positiveApps: (this.state.positiveApps ?? []).map((a) =>
        a.id === appId ? { ...a, deleted: true, updatedAt: now } : a
      ),
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  upsertSchedule = async (
    schedule: Partial<ScheduleShield> & { name: string; startHHMM: string; endHHMM: string }
  ) => {
    const now = Date.now();
    const id = schedule.id || makeUuid();
    const existing = (this.state.schedules ?? []).find((s) => s.id === id);
    const built: ScheduleShield = {
      id,
      name: schedule.name,
      startHHMM: schedule.startHHMM,
      endHHMM: schedule.endHHMM,
      weekdays: schedule.weekdays ?? existing?.weekdays ?? [0, 1, 2, 3, 4, 5, 6],
      enabled: schedule.enabled ?? existing?.enabled ?? true,
      updatedAt: now,
      deleted: false,
    };
    const next: AppState = {
      ...this.state,
      schedules: [...(this.state.schedules ?? []).filter((s) => s.id !== id), built],
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  deleteSchedule = async (scheduleId: string) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      schedules: (this.state.schedules ?? []).map((s) =>
        s.id === scheduleId ? { ...s, deleted: true, updatedAt: now } : s
      ),
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  upsertTag = async (tag: Partial<FocusTag> & { name: string; color: string }) => {
    const now = Date.now();
    const id = tag.id || `tag-${makeUuid().slice(0, 8)}`;
    const built: FocusTag = {
      id,
      name: tag.name,
      color: tag.color,
      icon: tag.icon || 'Sparkles',
      updatedAt: now,
      deleted: false,
    };
    const next: AppState = {
      ...this.state,
      tags: [...this.state.tags.filter((t) => t.id !== id), built],
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  deleteTag = async (tagId: string) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      tags: this.state.tags.map((t) => (t.id === tagId ? { ...t, deleted: true, updatedAt: now } : t)),
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  updateRestDays = async (patch: Partial<RestDaySettings>) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      restDays: { ...this.state.restDays, ...patch, updatedAt: now },
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  updateSettings = async (patch: Partial<UserSettings>) => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      settings: { ...this.state.settings, ...patch, updatedAt: now },
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  // A standalone browser has no access to the Windows guard or desktop actions.
  setGuardPaused = async () => null;
  listRunningWindows = async () => [];
  listInstalledApps = async () => [];
  pickExecutableApp = async () => null;
  openDirectSearch = async () => {};
  launchPositiveApp = async () => {};
  testInterception = async () => {};
  getPendingInterception = async () => null;
  subscribeInterceptionPrompt = () => () => {};
  subscribeInterceptionClear = () => () => {};
  subscribeInterceptionHotkey = () => () => {};
  notifyInterceptionReady = async () => {};
  setInterceptionStage = async () => {};
  submitInterceptionDecision = async () => ({ state: this.state });
  endTempUnlockEarly = async () => ({ state: this.state });
  startCapsuleDrag = () => {};
  moveCapsuleDrag = () => {};
  endCapsuleDrag = () => {};

  saveWebDavConfig = async () => null;
  testWebDav = async () => ({ ok: false, message: '请在原生桌面窗口内配置 WebDAV' });
  syncWebDavNow = async () => ({ ok: false, message: '请在原生桌面窗口内触发 WebDAV 同步' });

  exportBackupJson = async () => {
    const blob = new Blob([JSON.stringify(omitExecutablePaths(this.state), null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `focus-starry-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    return { ok: true, message: '已下载本地备份文件' };
  };

  importBackupJson = async (fileText?: string) => {
    if (!fileText) return { ok: false, message: '未选择备份文件' };
    if (new Blob([fileText]).size > MAX_BACKUP_BYTES) {
      return { ok: false, message: '备份文件不能超过 10 MB' };
    }
    try {
      const parsed = JSON.parse(fileText) as Partial<AppState>;
      const res = mergeAppStates(this.state, parsed);
      this.persistState(res.merged);
      return {
        ok: true,
        state: res.merged,
        message: `已智能合并备份（新增 ${res.addedStars} 颗星 · ${res.addedSessions} 条专注）`,
      };
    } catch {
      return { ok: false, message: '备份文件 JSON 格式无效' };
    }
  };

  resetStarsZero = async () => {
    const now = Date.now();
    const next: AppState = {
      ...this.state,
      stars: [],
      interceptions: [],
      starsResetAt: now,
      lastModifiedAt: now,
    };
    this.persistState(next);
    return next;
  };

  windowMinimize = async () => {};
  windowMaximize = async () => {};
  windowClose = async () => {};
  openMainWindow = async () => {};
  subscribeNavigateTab = () => () => {};
}

let cachedClient: UnifiedClient | null = null;

export function getClient(): UnifiedClient {
  if (cachedClient) return cachedClient;

  if (typeof window !== 'undefined' && window.focusStarry?.isElectron) {
    const api = window.focusStarry;
    cachedClient = {
      ...api,
      isElectron: true,
      isMobileMode: false,
      importBackupJson: () => api.importBackupJson(),
    };
    return cachedClient;
  }

  cachedClient = new WebClient();
  return cachedClient;
}
