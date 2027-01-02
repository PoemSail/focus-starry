export type DevicePlatform = 'windows' | 'linux' | 'mobile';

export type StarSource =
  | 'interception_resisted'
  | 'focus_completed'
  | 'manual_restraint'
  | 'milestone_bonus';

export type SpectralClass = 'O' | 'B' | 'A' | 'F' | 'G' | 'K' | 'M';

export type GemVariant =
  | 'sapphire'
  | 'amethyst'
  | 'emerald'
  | 'rose_quartz'
  | 'citrine'
  | 'opal';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface StarRecord {
  id: string;
  createdAt: number;
  source: StarSource;
  device: DevicePlatform;
  label: string;
  appName?: string;
  focusTagId?: string;
  durationMinutes?: number;
  spectralClass: SpectralClass;
  colorHex: string;
  isGem: boolean;
  gemVariant?: GemVariant;
  constellationId: string;
  constellationNodeIndex: number; // -1 for free-field star beyond constellation nodes
  position: Vec3;
  magnitude: number;
  poeticNote: string;
}

export type ActivityCategory = 'focused' | 'distracted' | 'neutral' | 'ignored';

export interface ActivityBreakdownItem {
  label: string;
  category: Exclude<ActivityCategory, 'ignored'>;
  seconds: number;
  ruleToken: string;
}

export interface DistractionNudge {
  label: string;
  ruleToken: string;
  streakSeconds: number;
  reason: string;
  isPreview?: boolean;
}

export interface LiveMonitorState {
  active: boolean;
  category: ActivityCategory;
  currentLabel: string;
  inGraceBuffer: boolean;
  isDistractedAlert: boolean;
  streakSeconds: number;
  graceSeconds: number;
}

export interface SessionActivityReport {
  startedAt: string;
  endedAt: string;
  plannedMinutes: number;
  focusedSeconds: number;
  neutralSeconds: number;
  distractedSeconds: number;
  briefGlanceSeconds: number;
  distractionEvents: number;
  focusScorePct: number;
  topItems: ActivityBreakdownItem[];
}

export interface SupervisionSettings {
  focusMinutes: number; // default 45
  breakMinutes: number; // default 5
  snoozeMinutes: number; // default 5
  monitorEnabled: boolean;
  distractionGraceSeconds: number; // default 15
  nudgeEnabled: boolean;
  nudgeCooldownSeconds: number; // default 60
  mixedPlatformsByTitle: boolean;
  privacyRedactTitles?: boolean;
  fullscreenBreakTakeover: boolean; // default true
  customFocusRules: string[];
  customDistractRules: string[];
  checklistItems: string[];
  updatedAt: number;
}

export interface FocusSession {
  id: string;
  startedAt: number;
  endedAt: number;
  plannedMinutes: number;
  actualMinutes: number;
  mode: 'countdown' | 'countup';
  completed: boolean;
  tagId: string;
  tagName: string;
  device: DevicePlatform;
  starId?: string;
  activityReport?: SessionActivityReport;
}

export type InterceptionOutcome =
  | 'resisted'
  | 'allowed_timed'
  | 'timeout_resisted'
  | 'timeout_extended';

export interface InterceptionEvent {
  id: string;
  timestamp: number;
  processName: string;
  displayName: string;
  outcome: InterceptionOutcome;
  grantedMinutes?: number;
  reason?: string;
  device: DevicePlatform;
  starId?: string;
}

export interface GuardRule {
  id: string;
  processName: string; // normalized lowercase e.g. "wechat.exe"
  processAliases?: string[]; // e.g. ["weixin.exe"] so WeChat 3.x & 4.x are unified
  displayName: string;
  executablePath?: string;
  iconDataUrl?: string;
  enabled: boolean;
  interceptOnOpen: boolean;
  dailyLimitMinutes: number; // 0 = no daily limit
  dailyMaxOpens: number; // 0 = no daily cap, max 50
  breathingSeconds: number; // 0..10
  customPrompt: string;
  strictDuringFocus: boolean;
  updatedAt: number;
  deleted?: boolean;
}

export interface PositiveApp {
  id: string;
  displayName: string;
  executablePath?: string;
  launchUrl?: string;
  iconDataUrl?: string;
  updatedAt: number;
  deleted?: boolean;
}

export interface ScheduleShield {
  id: string;
  name: string; // e.g. "深夜睡眠守护"
  startHHMM: string; // e.g. "23:30"
  endHHMM: string; // e.g. "07:30"
  weekdays: number[]; // 0=Sun..6=Sat
  enabled: boolean;
  updatedAt: number;
  deleted?: boolean;
}

export type CompanionAnimal = 'cat' | 'shiba' | 'fox' | 'rabbit' | 'owl';

export interface FocusTag {
  id: string;
  name: string;
  color: string;
  icon: string;
  updatedAt: number;
  deleted?: boolean;
}

export interface RestDaySettings {
  weekdays: number[]; // 0=Sun .. 6=Sat
  skipInterceptionOnRestDay: boolean;
  updatedAt: number;
}

export type FocusPhase = 'focus' | 'snooze' | 'break';

export interface ActiveFocusState {
  running: boolean;
  paused: boolean;
  sessionId: string;
  phase?: FocusPhase;
  mode: 'countdown' | 'countup';
  startedAt: number;
  pausedAt?: number;
  accumulatedPausedMs: number;
  plannedMinutes: number;
  tagId: string;
  tagName: string;
  device: DevicePlatform;
  updatedAt: number;
}

export interface TempUnlockGrant {
  processName: string;
  displayName: string;
  grantedAt: number;
  expiresAt: number;
  grantedMinutes: number;
  reason: string;
  ruleId: string;
}

export interface WebDavConfig {
  enabled: boolean;
  url: string;
  username: string;
  password: string;
  remotePath: string;
  autoSyncMinutes: number;
  lastSyncedAt?: number;
  lastStatus?: string;
}

export interface UserSettings {
  defaultPrompt: string;
  breathingSeconds: number;
  soundscapeId: string;
  soundVolume: number;
  showFloatingCapsule: boolean;
  minimizeToTray: boolean;
  launchOnStartup: boolean;
  // Retained only for reading older backups.
  lanSyncPort?: number;
  lanSyncPin?: string;
  selectedLanIp?: string;
  companionAnimal?: CompanionAnimal;
  showConstellationArt?: boolean;
  updatedAt: number;
}

export interface AppState {
  schemaVersion: 1;
  deviceId: string;
  stars: StarRecord[];
  sessions: FocusSession[];
  interceptions: InterceptionEvent[];
  rules: GuardRule[];
  positiveApps?: PositiveApp[];
  schedules?: ScheduleShield[];
  tags: FocusTag[];
  restDays: RestDaySettings;
  settings: UserSettings;
  supervision: SupervisionSettings;
  activeFocus: ActiveFocusState | null;
  starsResetAt?: number;
  lastModifiedAt: number;
}

export interface RunningWindowInfo {
  pid: number;
  processName: string;
  windowTitle: string;
  executablePath: string;
  iconDataUrl?: string;
}

export interface InterceptionPromptPayload {
  promptId?: number;
  ruleId: string;
  processName: string;
  displayName: string;
  executablePath?: string;
  iconDataUrl?: string;
  promptText: string;
  breathingSeconds: number;
  triggerReason: 'open_pause' | 'daily_time_limit' | 'daily_open_limit' | 'focus_guard' | 'schedule_shield' | 'temp_unlock_expired' | 'test_preview';
  todayOpens: number;
  todayMinutes: number;
  dailyLimitMinutes: number;
  dailyMaxOpens: number;
  activeFocusTagName?: string;
  activeScheduleName?: string;
  positiveApps?: PositiveApp[];
  styleVariant?: number; // Anti-habituation varied interception style (0..5)
  isTest?: boolean;
  hwnd?: string;
}

export interface InterceptionDecision {
  action: 'resist' | 'allow';
  grantedMinutes?: number;
  reason?: string;
}

export interface BreakReminderPayload {
  mode: 'break' | 'focus_ready';
  isSnoozeFollowup: boolean;
  isPreview: boolean;
  focusMinutes: number;
  breakMinutes: number;
  snoozeMinutes: number;
  checklistItems: string[];
  report?: SessionActivityReport | null;
  earnedStar?: StarRecord | null;
}

export interface BreakReminderDecision {
  action: 'confirm_rest' | 'start_break_timer' | 'snooze' | 'start_focus' | 'extend_break' | 'dismiss_idle';
}

export interface RuntimeStatus {
  guardActive: boolean;
  platform?: 'win32' | 'linux' | 'darwin';
  activeTempUnlocks: TempUnlockGrant[];
  liveMonitor: LiveMonitorState;
  lanInfo: null;
  webDav: Omit<WebDavConfig, 'password'> & { hasPassword: boolean; encryptionAvailable: boolean };
}
