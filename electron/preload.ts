import { contextBridge, ipcRenderer } from 'electron';
import type {
  AppState,
  BreakReminderDecision,
  BreakReminderPayload,
  DistractionNudge,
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
} from '../shared/types';

export interface ElectronFocusStarryAPI {
  isElectron: true;
  getState: () => Promise<AppState>;
  subscribeState: (cb: (state: AppState) => void) => () => void;
  getRuntimeStatus: () => Promise<RuntimeStatus>;
  subscribeRuntime: (cb: (status: RuntimeStatus) => void) => () => void;

  // Star & Focus actions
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

  // Rules, Positive Apps, Schedules, Tags, Rest days & Settings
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
  setGuardPaused: (paused: boolean) => Promise<RuntimeStatus>;

  // Windows Guard, Installed App Picker, Direct Search & Interception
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
  setInterceptionStage: (stage: 'pause' | 'unlock') => Promise<void>;
  notifyInterceptionReady: (promptId: number) => Promise<void>;
  submitInterceptionDecision: (decision: InterceptionDecision) => Promise<{ state: AppState; star?: StarRecord }>;
  endTempUnlockEarly: (processName: string) => Promise<{ state: AppState; star?: StarRecord }>;

  // WebDAV & Local Backup
  saveWebDavConfig: (patch: Partial<WebDavConfig>) => Promise<RuntimeStatus['webDav']>;
  testWebDav: (override?: Partial<WebDavConfig>) => Promise<{ ok: boolean; message: string }>;
  syncWebDavNow: () => Promise<{ ok: boolean; message: string; state?: AppState }>;
  exportBackupJson: () => Promise<{ ok: boolean; path?: string; message: string }>;
  importBackupJson: () => Promise<{ ok: boolean; message: string; state?: AppState }>;
  resetStarsZero: () => Promise<AppState>;

  // Window controls
  windowMinimize: () => Promise<void>;
  windowMaximize: () => Promise<void>;
  windowClose: () => Promise<void>;
  openMainWindow: (tab?: string) => Promise<void>;
  subscribeNavigateTab: (cb: (tab: string) => void) => () => void;
  startCapsuleDrag: () => void;
  moveCapsuleDrag: () => void;
  endCapsuleDrag: () => void;
}

const api: ElectronFocusStarryAPI = {
  isElectron: true,
  getState: () => ipcRenderer.invoke('state:get'),
  subscribeState: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, state: AppState) => cb(state);
    ipcRenderer.on('state:changed', handler);
    return () => ipcRenderer.removeListener('state:changed', handler);
  },
  getRuntimeStatus: () => ipcRenderer.invoke('runtime:get'),
  subscribeRuntime: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, status: RuntimeStatus) => cb(status);
    ipcRenderer.on('runtime:changed', handler);
    return () => ipcRenderer.removeListener('runtime:changed', handler);
  },

  addManualStar: (params) => ipcRenderer.invoke('star:addManual', params),
  startFocus: (params) => ipcRenderer.invoke('focus:start', params),
  togglePauseFocus: () => ipcRenderer.invoke('focus:togglePause'),
  completeFocus: (completed) => ipcRenderer.invoke('focus:complete', completed),
  cancelFocus: () => ipcRenderer.invoke('focus:cancel'),

  updateSupervision: (patch) => ipcRenderer.invoke('supervision:update', patch),
  addWhitelistRule: (token) => ipcRenderer.invoke('supervision:addWhitelist', token),
  addDistractRule: (token) => ipcRenderer.invoke('supervision:addDistract', token),
  removeSupervisionRule: (kind, token) => ipcRenderer.invoke('supervision:removeRule', kind, token),
  previewBreakReminder: () => ipcRenderer.invoke('break:preview'),
  previewNudge: () => ipcRenderer.invoke('nudge:preview'),
  getPendingBreakReminder: () => ipcRenderer.invoke('break:getPending'),
  subscribeBreakReminder: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, payload: BreakReminderPayload) => cb(payload);
    ipcRenderer.on('break:prompt', handler);
    return () => ipcRenderer.removeListener('break:prompt', handler);
  },
  submitBreakDecision: (decision) => ipcRenderer.invoke('break:decide', decision),
  getPendingNudge: () => ipcRenderer.invoke('nudge:getPending'),
  subscribeNudge: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, nudge: DistractionNudge) => cb(nudge);
    ipcRenderer.on('nudge:show', handler);
    return () => ipcRenderer.removeListener('nudge:show', handler);
  },
  dismissNudge: () => ipcRenderer.invoke('nudge:dismiss'),

  upsertRule: (rule) => ipcRenderer.invoke('rule:upsert', rule),
  deleteRule: (ruleId) => ipcRenderer.invoke('rule:delete', ruleId),
  toggleRule: (ruleId, enabled) => ipcRenderer.invoke('rule:toggle', ruleId, enabled),
  upsertPositiveApp: (app) => ipcRenderer.invoke('positive:upsert', app),
  deletePositiveApp: (appId) => ipcRenderer.invoke('positive:delete', appId),
  upsertSchedule: (schedule) => ipcRenderer.invoke('schedule:upsert', schedule),
  deleteSchedule: (scheduleId) => ipcRenderer.invoke('schedule:delete', scheduleId),
  upsertTag: (tag) => ipcRenderer.invoke('tag:upsert', tag),
  deleteTag: (tagId) => ipcRenderer.invoke('tag:delete', tagId),
  updateRestDays: (patch) => ipcRenderer.invoke('restdays:update', patch),
  updateSettings: (patch) => ipcRenderer.invoke('settings:update', patch),
  setGuardPaused: (paused) => ipcRenderer.invoke('guard:setPaused', paused),

  listRunningWindows: () => ipcRenderer.invoke('guard:listWindows'),
  listInstalledApps: () => ipcRenderer.invoke('guard:listInstalledApps'),
  pickExecutableApp: () => ipcRenderer.invoke('guard:pickExe'),
  openDirectSearch: (engine, query) => ipcRenderer.invoke('guard:directSearch', engine, query),
  launchPositiveApp: (appId) => ipcRenderer.invoke('guard:launchPositive', appId),
  testInterception: (ruleId) => ipcRenderer.invoke('interception:test', ruleId),
  getPendingInterception: () => ipcRenderer.invoke('interception:getPending'),
  subscribeInterceptionPrompt: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, payload: InterceptionPromptPayload) => cb(payload);
    ipcRenderer.on('interception:prompt', handler);
    return () => ipcRenderer.removeListener('interception:prompt', handler);
  },
  subscribeInterceptionClear: (cb) => {
    const handler = () => cb();
    ipcRenderer.on('interception:clear', handler);
    return () => ipcRenderer.removeListener('interception:clear', handler);
  },
  subscribeInterceptionHotkey: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, action: 'resist') => cb(action);
    ipcRenderer.on('interception:hotkey', handler);
    return () => ipcRenderer.removeListener('interception:hotkey', handler);
  },
  setInterceptionStage: (stage) => ipcRenderer.invoke('interception:setStage', stage),
  notifyInterceptionReady: (promptId) => ipcRenderer.invoke('interception:ready', promptId),
  submitInterceptionDecision: (decision) => ipcRenderer.invoke('interception:decide', decision),
  endTempUnlockEarly: (processName) => ipcRenderer.invoke('unlock:endEarly', processName),

  saveWebDavConfig: (patch) => ipcRenderer.invoke('webdav:saveConfig', patch),
  testWebDav: (override) => ipcRenderer.invoke('webdav:test', override),
  syncWebDavNow: () => ipcRenderer.invoke('webdav:syncNow'),
  exportBackupJson: () => ipcRenderer.invoke('backup:export'),
  importBackupJson: () => ipcRenderer.invoke('backup:import'),
  resetStarsZero: () => ipcRenderer.invoke('stars:resetZero'),

  windowMinimize: () => ipcRenderer.invoke('window:minimize'),
  windowMaximize: () => ipcRenderer.invoke('window:maximize'),
  windowClose: () => ipcRenderer.invoke('window:close'),
  openMainWindow: (tab) => ipcRenderer.invoke('window:openMain', tab),
  subscribeNavigateTab: (cb) => {
    const handler = (_ev: Electron.IpcRendererEvent, tab: string) => cb(tab);
    ipcRenderer.on('app:navigateTab', handler);
    return () => ipcRenderer.removeListener('app:navigateTab', handler);
  },
  startCapsuleDrag: () => ipcRenderer.send('capsule:dragStart'),
  moveCapsuleDrag: () => ipcRenderer.send('capsule:dragMove'),
  endCapsuleDrag: () => ipcRenderer.send('capsule:dragEnd'),
};

contextBridge.exposeInMainWorld('focusStarry', api);
