import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  CalendarOff,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  ExternalLink,
  Eye,
  FolderOpen,
  Globe,
  Layers,
  Moon,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Search,
  Shield,
  ShieldAlert,
  ShieldCheck,
  SlidersHorizontal,
  Smartphone,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type {
  AppState,
  GuardRule,
  PositiveApp,
  RunningWindowInfo,
  RuntimeStatus,
  ScheduleShield,
  StarRecord,
} from '@shared/types';
import {
  CANONICAL_GUARD_APPS,
  getAllAliasesForRule,
  getCanonicalIdentity,
  normalizeProcessName,
  resolveCanonicalApp,
  type CanonicalGuardAppDef,
} from '@shared/guardApps';
import {
  DEFAULT_PROMPTS,
  findActiveScheduleShield,
  getAppTodayUsage,
  toDateKey,
} from '@shared/syncEngine';
import { sanitizeLaunchUrl, validateExecutableLaunchTarget } from '@shared/security';
import { getClient } from '../lib/clientBridge';

export interface RulesViewProps {
  state: AppState;
  runtime: RuntimeStatus | null;
  onStarBorn?: (star: StarRecord) => void;
  isMobile?: boolean;
}

type RulesSegment = 'apps' | 'schedules' | 'positive';
type PickerMode = 'guard' | 'positive';

interface ScannedAppCandidate {
  canonicalId: string;
  processName: string;
  aliases: string[];
  displayName: string;
  subtitle: string;
  executablePath: string;
  iconDataUrl?: string;
  isRunning: boolean;
  priorityRank: number;
}

interface PresetScheduleDef {
  name: string;
  startHHMM: string;
  endHHMM: string;
  weekdays: number[];
}

interface PresetPositiveAppDef {
  displayName: string;
  executablePath?: string;
  launchUrl?: string;
}

const WEEKDAY_LABELS: { index: number; label: string; full: string }[] = [
  { index: 0, label: '日', full: '周日' },
  { index: 1, label: '一', full: '周一' },
  { index: 2, label: '二', full: '周二' },
  { index: 3, label: '三', full: '周三' },
  { index: 4, label: '四', full: '周四' },
  { index: 5, label: '五', full: '周五' },
  { index: 6, label: '六', full: '周六' },
];

const PRESET_SCHEDULES: PresetScheduleDef[] = [
  {
    name: '深夜睡眠守护',
    startHHMM: '23:30',
    endHHMM: '07:30',
    weekdays: [0, 1, 2, 3, 4, 5, 6],
  },
  {
    name: '上午深度科研',
    startHHMM: '09:00',
    endHHMM: '11:30',
    weekdays: [1, 2, 3, 4, 5],
  },
  {
    name: '晚间高效自习',
    startHHMM: '19:30',
    endHHMM: '22:00',
    weekdays: [0, 1, 2, 3, 4, 5, 6],
  },
];

const PRESET_POSITIVE_APPS: PresetPositiveAppDef[] = [
  { displayName: 'VS Code', executablePath: 'code.exe' },
  { displayName: 'Obsidian 笔记', executablePath: 'obsidian.exe' },
  { displayName: 'Zotero 论文', executablePath: 'zotero.exe' },
  { displayName: 'arXiv 论文库', launchUrl: 'https://arxiv.org/' },
  { displayName: 'GitHub', launchUrl: 'https://github.com/' },
  { displayName: 'Notion', launchUrl: 'https://www.notion.so/' },
  { displayName: 'Anki 记忆卡片', executablePath: 'anki.exe' },
];

function getCanonicalPriority(canonicalId: string): number {
  if (canonicalId === 'wechat') return 0;
  if (canonicalId === 'qq') return 1;
  const idx = CANONICAL_GUARD_APPS.findIndex((c) => c.canonicalId === canonicalId);
  return idx >= 0 ? idx + 2 : 100;
}

function deriveFriendlyAppName(item: RunningWindowInfo): string {
  const canonical = resolveCanonicalApp(item.processName);
  if (canonical) return canonical.displayName;
  const title = (item.windowTitle || '').trim();
  if (title.length > 0 && title.length <= 28) {
    return title;
  }
  const stem = item.processName.replace(/\.exe$/i, '');
  if (!stem) return item.processName;
  return stem.charAt(0).toUpperCase() + stem.slice(1);
}

/**
 * Computes strictly honest progress percentage (0..100) matching the displayed metric.
 * Never applies fake minimum floors (0 usage or unlimited rules ALWAYS yield 0%).
 */
function computeHonestUsageProgress(
  rule: GuardRule,
  todayOpens: number,
  todayMinutes: number
): {
  fillPercent: number;
  limitReached: boolean;
  primaryMetric: 'minutes' | 'opens' | 'unlimited';
} {
  const hasOpensCap = rule.dailyMaxOpens > 0;
  const hasMinutesCap = rule.dailyLimitMinutes > 0;

  if (!hasOpensCap && !hasMinutesCap) {
    return { fillPercent: 0, limitReached: false, primaryMetric: 'unlimited' };
  }

  if (hasMinutesCap && !hasOpensCap) {
    const raw = todayMinutes <= 0 ? 0 : (todayMinutes / rule.dailyLimitMinutes) * 100;
    return {
      fillPercent: Math.min(100, Math.max(0, raw)),
      limitReached: todayMinutes >= rule.dailyLimitMinutes,
      primaryMetric: 'minutes',
    };
  }

  if (hasOpensCap && !hasMinutesCap) {
    const raw = todayOpens <= 0 ? 0 : (todayOpens / rule.dailyMaxOpens) * 100;
    return {
      fillPercent: Math.min(100, Math.max(0, raw)),
      limitReached: todayOpens >= rule.dailyMaxOpens,
      primaryMetric: 'opens',
    };
  }

  // Both caps are configured: match whichever metric has higher honest utilization
  const opensPct = todayOpens <= 0 ? 0 : (todayOpens / rule.dailyMaxOpens) * 100;
  const minsPct = todayMinutes <= 0 ? 0 : (todayMinutes / rule.dailyLimitMinutes) * 100;
  if (minsPct > opensPct) {
    return {
      fillPercent: Math.min(100, Math.max(0, minsPct)),
      limitReached: todayMinutes >= rule.dailyLimitMinutes || todayOpens >= rule.dailyMaxOpens,
      primaryMetric: 'minutes',
    };
  }
  return {
    fillPercent: Math.min(100, Math.max(0, opensPct)),
    limitReached: todayOpens >= rule.dailyMaxOpens || todayMinutes >= rule.dailyLimitMinutes,
    primaryMetric: 'opens',
  };
}

function formatWeekdaysSummary(weekdays: number[]): string {
  if (weekdays.length === 7) return '每天';
  if (weekdays.length === 0) return '未选择日期';
  const sorted = [...weekdays].sort((a, b) => a - b);
  if (sorted.join(',') === '1,2,3,4,5') return '工作日（周一至周五）';
  if (sorted.join(',') === '0,6') return '周末（周六、周日）';
  return sorted
    .map((w) => WEEKDAY_LABELS.find((item) => item.index === w)?.full ?? '')
    .filter(Boolean)
    .join('、');
}

function isCrossMidnight(startHHMM: string, endHHMM: string): boolean {
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  if (!Number.isFinite(sh) || !Number.isFinite(sm) || !Number.isFinite(eh) || !Number.isFinite(em)) {
    return false;
  }
  return sh * 60 + sm > eh * 60 + em;
}

interface RuleDraft {
  displayName: string;
  interceptOnOpen: boolean;
  strictDuringFocus: boolean;
  dailyLimitMinutes: number;
  dailyMaxOpens: number;
  breathingSeconds: number;
  customPrompt: string;
}

interface RuleCardProps {
  rule: GuardRule;
  state: AppState;
  mobileMode: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onToggleEnabled: (enabled: boolean) => void;
  onTest: () => void;
  onSaveDraft: (draft: RuleDraft) => Promise<void>;
  onDelete: () => Promise<void>;
}

const RuleCard: React.FC<RuleCardProps> = ({
  rule,
  state,
  mobileMode,
  expanded,
  onToggleExpand,
  onToggleEnabled,
  onTest,
  onSaveDraft,
  onDelete,
}) => {
  const aliases = useMemo(() => getAllAliasesForRule(rule), [rule]);
  const usage = useMemo(
    () => getAppTodayUsage(state.interceptions, rule.processName, Date.now(), rule.processAliases),
    [state.interceptions, rule.processName, rule.processAliases]
  );

  const [draft, setDraft] = useState<RuleDraft>({
    displayName: rule.displayName,
    interceptOnOpen: rule.interceptOnOpen,
    strictDuringFocus: rule.strictDuringFocus,
    dailyLimitMinutes: rule.dailyLimitMinutes,
    dailyMaxOpens: rule.dailyMaxOpens,
    breathingSeconds: rule.breathingSeconds,
    customPrompt: rule.customPrompt,
  });
  const [saving, setSaving] = useState(false);
  const [savedToast, setSavedToast] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setDraft({
      displayName: rule.displayName,
      interceptOnOpen: rule.interceptOnOpen,
      strictDuringFocus: rule.strictDuringFocus,
      dailyLimitMinutes: rule.dailyLimitMinutes,
      dailyMaxOpens: rule.dailyMaxOpens,
      breathingSeconds: rule.breathingSeconds,
      customPrompt: rule.customPrompt,
    });
  }, [
    rule.id,
    rule.displayName,
    rule.interceptOnOpen,
    rule.strictDuringFocus,
    rule.dailyLimitMinutes,
    rule.dailyMaxOpens,
    rule.breathingSeconds,
    rule.customPrompt,
    expanded,
  ]);

  const isDirty =
    draft.displayName !== rule.displayName ||
    draft.interceptOnOpen !== rule.interceptOnOpen ||
    draft.strictDuringFocus !== rule.strictDuringFocus ||
    draft.dailyLimitMinutes !== rule.dailyLimitMinutes ||
    draft.dailyMaxOpens !== rule.dailyMaxOpens ||
    draft.breathingSeconds !== rule.breathingSeconds ||
    draft.customPrompt !== rule.customPrompt;

  const { fillPercent, limitReached, primaryMetric } = useMemo(
    () => computeHonestUsageProgress(rule, usage.todayOpens, usage.todayMinutes),
    [rule, usage.todayOpens, usage.todayMinutes]
  );

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSaveDraft(draft);
      setSavedToast(true);
      window.setTimeout(() => setSavedToast(false), 1800);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className={`liquid-glass rounded-[26px] overflow-hidden transition-all duration-300 ${
        expanded ? 'md:col-span-2 ring-1 ring-white/45' : 'hover:-translate-y-0.5'
      } ${rule.enabled ? 'opacity-100' : 'opacity-72 hover:opacity-95'}`}
    >
      {/* Dual-Layer Liquid-Glass Header with Honest Progress Fill */}
      <div className="relative overflow-hidden p-4 sm:p-5">
        {fillPercent > 0 && (
          <div
            aria-hidden="true"
            className={`pointer-events-none absolute inset-y-0 left-0 transition-all duration-700 ease-out ${
              limitReached
                ? 'bg-gradient-to-r from-rose-200/32 via-amber-100/22 to-white/8 border-r border-rose-200/50'
                : 'bg-gradient-to-r from-white/26 via-sky-100/16 to-white/6 border-r border-white/40'
            }`}
            style={{ width: `${fillPercent}%` }}
          />
        )}

        <div className="relative z-10 flex flex-col gap-4">
          {/* Top Row: App Identity + Unified Multi-Process Alias Badge + Flame Streak + Toggle */}
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3.5 min-w-0">
              <div className="relative w-12 h-12 rounded-xl bg-white/18 border border-white/40 shadow-md backdrop-blur-md flex items-center justify-center shrink-0 overflow-hidden">
                {rule.iconDataUrl ? (
                  <img
                    src={rule.iconDataUrl}
                    alt={rule.displayName}
                    className="w-7 h-7 object-contain drop-shadow-sm"
                  />
                ) : (
                  <span className="text-sm font-semibold text-white">
                    {rule.displayName.slice(0, 2).toUpperCase()}
                  </span>
                )}
                <span
                  className={`absolute bottom-1 right-1 w-2 h-2 rounded-full ring-2 ring-white/40 ${
                    rule.enabled ? 'bg-emerald-300' : 'bg-white/40'
                  }`}
                />
              </div>

              <div className="min-w-0">
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-base font-semibold text-white tracking-tight truncate drop-shadow-[0_1px_2px_rgba(12,26,72,0.28)]">
                    {rule.displayName}
                  </h3>
                  {!rule.enabled && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/12 border border-white/20 text-white/75 whitespace-nowrap">
                      待开启
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-center gap-1.5 flex-wrap">
                  {aliases.length > 1 ? (
                    <span
                      title={`统一覆盖进程：${aliases.join(', ')}`}
                      className="inline-flex items-center gap-1 text-[10px] font-mono px-2 py-0.5 rounded-full bg-white/12 border border-white/22 text-white/85 max-w-full truncate"
                    >
                      <Layers className="w-2.5 h-2.5 text-sky-200 shrink-0" />
                      <span className="truncate">{aliases.join(' / ')}</span>
                    </span>
                  ) : (
                    <span className="text-[11px] font-mono text-white/70 truncate">
                      {rule.processName}
                    </span>
                  )}
                  {rule.strictDuringFocus && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-white/14 border border-white/25 text-sky-100 whitespace-nowrap">
                      专注严护
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Right: Honest Consecutive Streak Flame Pill + 1-Click Switch */}
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                title={`连续克制 ${usage.streakDays} 天 · 今日成功克制 ${usage.todayResisted} 次`}
                className="liquid-pill px-2.5 py-1 rounded-full text-xs font-semibold tabular-nums text-white inline-flex items-center gap-1 whitespace-nowrap"
              >
                <span aria-hidden="true" className="text-xs leading-none">
                  🔥
                </span>
                <span>{usage.streakDays}</span>
              </span>

              <button
                type="button"
                role="switch"
                aria-checked={rule.enabled}
                aria-label={rule.enabled ? `停用 ${rule.displayName} 守护` : `启用 ${rule.displayName} 守护`}
                onClick={() => onToggleEnabled(!rule.enabled)}
                className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-all cursor-pointer shrink-0 ${
                  rule.enabled
                    ? 'bg-white/85 border-white shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                    : 'bg-white/15 border-white/30'
                }`}
              >
                <span
                  className={`inline-block h-4 w-4 transform rounded-full shadow transition-transform ${
                    rule.enabled
                      ? 'translate-x-6 bg-[#24459c]'
                      : 'translate-x-1 bg-white/85'
                  }`}
                />
              </button>
            </div>
          </div>

          {/* Bottom Row: Honest Usage Metric + Test / Settings / Delete Controls */}
          <div className="flex flex-wrap items-end justify-between gap-3 pt-1">
            <div className="min-w-0">
              {primaryMetric === 'minutes' ? (
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span
                    className={`text-lg sm:text-xl font-semibold tabular-nums tracking-tight ${
                      limitReached ? 'text-rose-100' : 'text-white'
                    }`}
                  >
                    {usage.todayMinutes} / {rule.dailyLimitMinutes} 分钟
                  </span>
                  <span className="text-[11px] text-white/75 tabular-nums">
                    {rule.dailyMaxOpens > 0
                      ? `· ${usage.todayOpens} / ${rule.dailyMaxOpens} 次`
                      : `· 打开 ${usage.todayOpens} 次`}
                  </span>
                </div>
              ) : (
                <div className="flex items-baseline gap-2 flex-wrap">
                  <span
                    className={`text-lg sm:text-xl font-semibold tabular-nums tracking-tight ${
                      limitReached ? 'text-rose-100' : 'text-white'
                    }`}
                  >
                    {usage.todayOpens} / {rule.dailyMaxOpens || '∞'} 次
                  </span>
                  {rule.dailyLimitMinutes > 0 ? (
                    <span className="text-xs text-white/80 tabular-nums">
                      {usage.todayMinutes} / {rule.dailyLimitMinutes} 分钟
                    </span>
                  ) : (
                    <span className="text-[11px] text-white/70">
                      {rule.interceptOnOpen ? `呼吸 ${rule.breathingSeconds}s` : '不限额度'}
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0 flex-wrap">
              {!mobileMode && (
                <button
                  type="button"
                  onClick={onTest}
                  title="预览此软件的温柔拦截界面"
                  className="liquid-pill px-3 py-1.5 rounded-full text-xs font-medium text-white/95 hover:bg-white/25 transition-all inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>测试拦截</span>
                </button>
              )}

              <button
                type="button"
                onClick={onToggleExpand}
                title="展开策略设置"
                className={`px-3 py-1.5 rounded-full text-xs font-medium transition-all inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer ${
                  expanded
                    ? 'liquid-pill-active font-semibold'
                    : 'liquid-pill text-white/95 hover:bg-white/25'
                }`}
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>设置</span>
                {expanded ? (
                  <ChevronUp className="w-3.5 h-3.5" />
                ) : (
                  <ChevronDown className="w-3.5 h-3.5" />
                )}
              </button>

              {confirmDelete ? (
                <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-rose-500/30 border border-rose-200/50 text-xs">
                  <button
                    type="button"
                    onClick={() => void onDelete()}
                    className="font-semibold text-rose-50 hover:text-white px-1 cursor-pointer whitespace-nowrap"
                  >
                    确认删除
                  </button>
                  <span className="text-white/40">|</span>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="text-white/80 hover:text-white px-1 cursor-pointer whitespace-nowrap"
                  >
                    取消
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  title={`删除 ${rule.displayName} 规则`}
                  aria-label={`删除 ${rule.displayName} 规则`}
                  className="liquid-pill p-1.5 rounded-full text-white/75 hover:text-rose-100 hover:bg-rose-500/25 transition-all shrink-0 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Inline Rule Editor */}
      {expanded && (
        <div className="px-4 sm:px-5 pb-5 pt-4 border-t border-white/20 bg-white/[0.06] space-y-5">
          {/* Two Policy Toggles */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 cursor-pointer hover:bg-white/[0.14] transition-colors">
              <div>
                <div className="text-sm font-medium text-white">每次打开温柔拦截</div>
                <div className="text-xs text-white/70 mt-0.5">
                  切换到此软件前先进行呼吸停顿，把选择权还给自己
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.interceptOnOpen}
                onChange={(e) => setDraft((d) => ({ ...d, interceptOnOpen: e.target.checked }))}
                className="w-4 h-4 accent-white rounded cursor-pointer shrink-0"
              />
            </label>

            <label className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 cursor-pointer hover:bg-white/[0.14] transition-colors">
              <div>
                <div className="text-sm font-medium text-white">专注期间严格拦截</div>
                <div className="text-xs text-white/70 mt-0.5">
                  专注计时进行中无视临时放行与休息日豁免，优先守护心流
                </div>
              </div>
              <input
                type="checkbox"
                checked={draft.strictDuringFocus}
                onChange={(e) => setDraft((d) => ({ ...d, strictDuringFocus: e.target.checked }))}
                className="w-4 h-4 accent-white rounded cursor-pointer shrink-0"
              />
            </label>
          </div>

          {/* Numeric Sliders */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
            <div className="p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/90 font-medium">每日使用时长上限</span>
                <span className="font-mono text-sky-100 font-semibold">
                  {draft.dailyLimitMinutes === 0 ? '不限' : `${draft.dailyLimitMinutes} 分钟`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={240}
                step={5}
                value={draft.dailyLimitMinutes}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, dailyLimitMinutes: Number(e.target.value) }))
                }
                className="w-full accent-white cursor-pointer"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-white/60">0 = 不限（最长 240 分钟）</span>
                <input
                  type="number"
                  min={0}
                  max={240}
                  value={draft.dailyLimitMinutes}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(240, Number(e.target.value) || 0));
                    setDraft((d) => ({ ...d, dailyLimitMinutes: v }));
                  }}
                  className="w-16 px-2 py-1 text-xs font-mono text-right rounded-xl bg-white/[0.12] border border-white/25 text-white focus:outline-none focus:border-white/70"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/90 font-medium">每日打开次数上限</span>
                <span className="font-mono text-sky-100 font-semibold">
                  {draft.dailyMaxOpens === 0 ? '不限' : `${draft.dailyMaxOpens} 次`}
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={50}
                step={1}
                value={draft.dailyMaxOpens}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, dailyMaxOpens: Number(e.target.value) }))
                }
                className="w-full accent-white cursor-pointer"
              />
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-white/60">0 = 不限（最高 50 次）</span>
                <input
                  type="number"
                  min={0}
                  max={50}
                  value={draft.dailyMaxOpens}
                  onChange={(e) => {
                    const v = Math.max(0, Math.min(50, Number(e.target.value) || 0));
                    setDraft((d) => ({ ...d, dailyMaxOpens: v }));
                  }}
                  className="w-16 px-2 py-1 text-xs font-mono text-right rounded-xl bg-white/[0.12] border border-white/25 text-white focus:outline-none focus:border-white/70"
                />
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-white/90 font-medium">呼吸缓冲秒数</span>
                <span className="font-mono text-sky-100 font-semibold">
                  {draft.breathingSeconds} 秒
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={10}
                step={1}
                value={draft.breathingSeconds}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, breathingSeconds: Number(e.target.value) }))
                }
                className="w-full accent-white cursor-pointer"
              />
              <div className="flex items-center justify-between text-[11px] text-white/60">
                <span>0s 即时选择</span>
                <span>10s 深度停顿</span>
              </div>
            </div>
          </div>

          {/* Custom Prompt */}
          <div className="space-y-2.5">
            <label className="block text-xs font-medium text-white/85">自定义拦截警句</label>
            <input
              type="text"
              value={draft.customPrompt}
              onChange={(e) => setDraft((d) => ({ ...d, customPrompt: e.target.value }))}
              placeholder="例如：此刻停一停，真的需要现在打开吗？"
              className="w-full px-4 py-2.5 rounded-2xl bg-white/[0.10] border border-white/25 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-white/65 transition-colors"
            />
            <div className="flex flex-wrap gap-1.5">
              {DEFAULT_PROMPTS.map((prompt) => {
                const active = draft.customPrompt === prompt;
                return (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => setDraft((d) => ({ ...d, customPrompt: prompt }))}
                    className={`text-xs px-3 py-1 rounded-full transition-all cursor-pointer ${
                      active
                        ? 'liquid-pill-active font-medium'
                        : 'bg-white/[0.08] border border-white/20 text-white/80 hover:text-white hover:bg-white/[0.15]'
                    }`}
                  >
                    {prompt}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Footer Save Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-white/15">
            <span className="text-xs text-white/75">
              {savedToast ? (
                <span className="inline-flex items-center gap-1 text-emerald-200">
                  <Check className="w-3.5 h-3.5" /> 已保存
                </span>
              ) : isDirty ? (
                <span className="text-amber-100">有未保存的策略更改</span>
              ) : (
                <span>已关联进程：{aliases.join(' / ')}</span>
              )}
            </span>

            <div className="flex items-center gap-2">
              {isDirty && (
                <button
                  type="button"
                  onClick={() =>
                    setDraft({
                      displayName: rule.displayName,
                      interceptOnOpen: rule.interceptOnOpen,
                      strictDuringFocus: rule.strictDuringFocus,
                      dailyLimitMinutes: rule.dailyLimitMinutes,
                      dailyMaxOpens: rule.dailyMaxOpens,
                      breathingSeconds: rule.breathingSeconds,
                      customPrompt: rule.customPrompt,
                    })
                  }
                  className="px-3.5 py-1.5 rounded-full text-xs text-white/80 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
                >
                  还原
                </button>
              )}
              <button
                type="button"
                disabled={saving || !isDirty}
                onClick={() => void handleSave()}
                className={`px-5 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer ${
                  isDirty
                    ? 'starry-cta text-white'
                    : 'bg-white/10 border border-white/15 text-white/45 cursor-not-allowed'
                }`}
              >
                {saving ? '保存中...' : '保存规则'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface ScheduleCardProps {
  schedule: ScheduleShield;
  isLiveNow: boolean;
  onToggleEnabled: () => Promise<void>;
  onSave: (patch: { name: string; startHHMM: string; endHHMM: string; weekdays: number[] }) => Promise<void>;
  onDelete: () => Promise<void>;
}

const ScheduleCard: React.FC<ScheduleCardProps> = ({
  schedule,
  isLiveNow,
  onToggleEnabled,
  onSave,
  onDelete,
}) => {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(schedule.name);
  const [startHHMM, setStartHHMM] = useState(schedule.startHHMM);
  const [endHHMM, setEndHHMM] = useState(schedule.endHHMM);
  const [weekdays, setWeekdays] = useState<number[]>(schedule.weekdays);
  const [saving, setSaving] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    setName(schedule.name);
    setStartHHMM(schedule.startHHMM);
    setEndHHMM(schedule.endHHMM);
    setWeekdays(schedule.weekdays);
  }, [schedule.id, schedule.name, schedule.startHHMM, schedule.endHHMM, schedule.weekdays, editing]);

  const toggleDay = (idx: number) => {
    setWeekdays((prev) =>
      prev.includes(idx) ? prev.filter((d) => d !== idx) : [...prev, idx].sort((a, b) => a - b)
    );
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !startHHMM || !endHHMM) return;
    setSaving(true);
    try {
      await onSave({
        name: name.trim(),
        startHHMM,
        endHHMM,
        weekdays: weekdays.length > 0 ? weekdays : [0, 1, 2, 3, 4, 5, 6],
      });
      setEditing(false);
    } finally {
      setSaving(false);
    }
  };

  const crosses = isCrossMidnight(schedule.startHHMM, schedule.endHHMM);

  return (
    <div
      className={`liquid-glass rounded-[26px] p-5 transition-all ${
        schedule.enabled ? 'opacity-100' : 'opacity-72 hover:opacity-95'
      }`}
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl liquid-pill flex items-center justify-center shrink-0">
            <Moon className={`w-5 h-5 ${isLiveNow ? 'text-amber-200' : 'text-sky-100'}`} />
          </div>
          <div className="min-w-0 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-base font-semibold text-white truncate">{schedule.name}</h3>
              {isLiveNow && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-400/25 border border-emerald-200/45 text-emerald-100 whitespace-nowrap">
                  正在守护
                </span>
              )}
              {crosses && (
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-white/12 border border-white/20 text-white/75 whitespace-nowrap">
                  跨午夜
                </span>
              )}
            </div>
            <div className="flex items-baseline gap-2.5 flex-wrap">
              <span className="text-lg font-semibold font-mono tabular-nums text-sky-100">
                {schedule.startHHMM} – {schedule.endHHMM}
              </span>
              <span className="text-xs text-white/75">
                {formatWeekdaysSummary(schedule.weekdays)}
              </span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0 flex-wrap">
          <button
            type="button"
            onClick={() => setEditing((v) => !v)}
            className={`px-3 py-1.5 rounded-full text-xs font-medium whitespace-nowrap transition cursor-pointer ${
              editing ? 'liquid-pill-active font-semibold' : 'liquid-pill text-white/90 hover:bg-white/25'
            }`}
          >
            {editing ? '收起' : '编辑'}
          </button>

          {confirmDelete ? (
            <div className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-full bg-rose-500/30 border border-rose-200/50 text-xs">
              <button
                type="button"
                onClick={() => void onDelete()}
                className="font-semibold text-rose-50 hover:text-white px-1 cursor-pointer"
              >
                确认
              </button>
              <span className="text-white/40">|</span>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="text-white/80 hover:text-white px-1 cursor-pointer"
              >
                取消
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              aria-label={`删除定时屏蔽 ${schedule.name}`}
              className="liquid-pill p-1.5 rounded-full text-white/75 hover:text-rose-100 hover:bg-rose-500/25 transition cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          )}

          <button
            type="button"
            role="switch"
            aria-checked={schedule.enabled}
            aria-label={schedule.enabled ? `停用 ${schedule.name}` : `启用 ${schedule.name}`}
            onClick={() => void onToggleEnabled()}
            className={`relative inline-flex h-6 w-11 items-center rounded-full border transition-all cursor-pointer shrink-0 ${
              schedule.enabled
                ? 'bg-white/85 border-white shadow-[0_0_16px_rgba(255,255,255,0.45)]'
                : 'bg-white/15 border-white/30'
            }`}
          >
            <span
              className={`inline-block h-4 w-4 transform rounded-full shadow transition-transform ${
                schedule.enabled ? 'translate-x-6 bg-[#24459c]' : 'translate-x-1 bg-white/85'
              }`}
            />
          </button>
        </div>
      </div>

      {/* Compact Weekday Pills Row */}
      {!editing && (
        <div className="mt-3.5 pt-3 border-t border-white/12 flex flex-wrap gap-1.5">
          {WEEKDAY_LABELS.map((d) => {
            const active = schedule.weekdays.includes(d.index);
            return (
              <span
                key={d.index}
                className={`w-7 h-7 rounded-full text-[11px] font-medium inline-flex items-center justify-center ${
                  active
                    ? 'bg-white/22 border border-white/45 text-white'
                    : 'bg-white/[0.05] border border-white/12 text-white/40'
                }`}
              >
                {d.label}
              </span>
            );
          })}
        </div>
      )}

      {/* Inline Editor */}
      {editing && (
        <form onSubmit={(e) => void handleSave(e)} className="mt-4 pt-4 border-t border-white/20 space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-6 space-y-1">
              <label className="text-[11px] text-white/75">时段名称</label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3.5 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs text-white focus:outline-none focus:border-white/70"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] text-white/75">开始时间</label>
              <input
                type="time"
                value={startHHMM}
                onChange={(e) => setStartHHMM(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs font-mono text-white focus:outline-none focus:border-white/70"
              />
            </div>
            <div className="sm:col-span-3 space-y-1">
              <label className="text-[11px] text-white/75">结束时间</label>
              <input
                type="time"
                value={endHHMM}
                onChange={(e) => setEndHHMM(e.target.value)}
                required
                className="w-full px-3 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs font-mono text-white focus:outline-none focus:border-white/70"
              />
            </div>
          </div>

          <div className="space-y-2">
            <div className="text-[11px] text-white/75">生效星期</div>
            <div className="flex flex-wrap gap-2">
              {WEEKDAY_LABELS.map((d) => {
                const active = weekdays.includes(d.index);
                return (
                  <button
                    key={d.index}
                    type="button"
                    onClick={() => toggleDay(d.index)}
                    className={`w-9 h-9 rounded-full text-xs font-semibold transition cursor-pointer ${
                      active
                        ? 'liquid-pill-active'
                        : 'liquid-pill text-white/80 hover:text-white'
                    }`}
                  >
                    {d.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setEditing(false)}
              className="px-4 py-1.5 rounded-full text-xs text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
            >
              取消
            </button>
            <button
              type="submit"
              disabled={saving}
              className="starry-cta px-5 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer"
            >
              {saving ? '保存中...' : '保存时段'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};

export const RulesView: React.FC<RulesViewProps> = ({
  state,
  runtime,
  onStarBorn,
  isMobile,
}) => {
  const client = useMemo(() => getClient(), []);
  const mobileMode = Boolean(isMobile ?? client.isMobileMode);

  // Active non-deleted guard rules (enabled first, prioritizing 微信 & QQ cleanly)
  const activeRules = useMemo(
    () =>
      state.rules
        .filter((r) => !r.deleted)
        .sort((a, b) => {
          const enDiff = Number(b.enabled) - Number(a.enabled);
          if (enDiff !== 0) return enDiff;
          const pA = getCanonicalPriority(getCanonicalIdentity(a.processName));
          const pB = getCanonicalPriority(getCanonicalIdentity(b.processName));
          if (pA !== pB) return pA - pB;
          return b.updatedAt - a.updatedAt;
        }),
    [state.rules]
  );

  const ruleByCanonicalMap = useMemo(() => {
    const map = new Map<string, GuardRule>();
    for (const r of activeRules) {
      map.set(getCanonicalIdentity(r.processName), r);
    }
    return map;
  }, [activeRules]);

  const activeSchedules = useMemo(
    () =>
      (state.schedules ?? [])
        .filter((s) => !s.deleted)
        .sort((a, b) => Number(b.enabled) - Number(a.enabled) || b.updatedAt - a.updatedAt),
    [state.schedules]
  );

  const activePositiveApps = useMemo(
    () =>
      (state.positiveApps ?? [])
        .filter((a) => !a.deleted)
        .sort((a, b) => b.updatedAt - a.updatedAt),
    [state.positiveApps]
  );

  const positiveLookupSet = useMemo(() => {
    const set = new Set<string>();
    for (const app of activePositiveApps) {
      if (app.executablePath) {
        const base = app.executablePath.split(/[\\/]/).pop() ?? app.executablePath;
        set.add(normalizeProcessName(base));
      }
      if (app.launchUrl) {
        set.add(app.launchUrl.trim().toLowerCase());
      }
      set.add(app.displayName.trim().toLowerCase());
    }
    return set;
  }, [activePositiveApps]);

  const activeScheduleNow = useMemo(
    () => findActiveScheduleShield(state.schedules),
    [state.schedules]
  );

  const guardActive = runtime ? runtime.guardActive : true;
  const isLinux = runtime?.platform === 'linux';
  const activeTempUnlocks = runtime?.activeTempUnlocks ?? [];

  // 3-Tab Segmented Switcher
  const [segment, setSegment] = useState<RulesSegment>('apps');
  const [expandedRuleId, setExpandedRuleId] = useState<string | null>(null);
  const [togglingGuard, setTogglingGuard] = useState(false);

  // Installed + Running Windows App Picker Modal (shared for 'guard' & 'positive' modes)
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerMode, setPickerMode] = useState<PickerMode>('guard');
  const [scannedApps, setScannedApps] = useState<ScannedAppCandidate[]>([]);
  const [scanning, setScanning] = useState(false);
  const [scanQuery, setScanQuery] = useState('');
  const [pickingExe, setPickingExe] = useState(false);
  const [pickerFeedback, setPickerFeedback] = useState<string | null>(null);

  // Manual .exe guard form inside modal
  const [manualDisplayName, setManualDisplayName] = useState('');
  const [manualProcessName, setManualProcessName] = useState('');
  const [manualError, setManualError] = useState('');

  // New Schedule Shield Form
  const [newSchedOpen, setNewSchedOpen] = useState(false);
  const [newSchedName, setNewSchedName] = useState('');
  const [newSchedStart, setNewSchedStart] = useState('09:00');
  const [newSchedEnd, setNewSchedEnd] = useState('11:30');
  const [newSchedWeekdays, setNewSchedWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);

  // Manual Positive App Form
  const [posName, setPosName] = useState('');
  const [posTarget, setPosTarget] = useState('');
  const [posError, setPosError] = useState('');
  const [launchingPosId, setLaunchingPosId] = useState<string | null>(null);

  const openPicker = (mode: PickerMode) => {
    setPickerMode(mode);
    setScanQuery('');
    setManualError('');
    setPickerFeedback(null);
    setPickerOpen(true);
  };

  const refreshInstalledAndRunningApps = async () => {
    setScanning(true);
    try {
      const [installedList, runningList] = await Promise.all([
        client.listInstalledApps().catch(() => [] as RunningWindowInfo[]),
        client.listRunningWindows().catch(() => [] as RunningWindowInfo[]),
      ]);

      const runningCanonicalSet = new Set<string>();
      for (const w of runningList) {
        if (w.processName) runningCanonicalSet.add(getCanonicalIdentity(w.processName));
      }

      const byCanonical = new Map<string, ScannedAppCandidate>();

      const ingest = (item: RunningWindowInfo, fromRunningList: boolean) => {
        const proc = normalizeProcessName(item.processName);
        if (!proc || proc === '.exe') return;
        const canonId = getCanonicalIdentity(proc);
        const canonDef = resolveCanonicalApp(proc);
        const isRunning = fromRunningList || item.pid > 0 || runningCanonicalSet.has(canonId);
        const existing = byCanonical.get(canonId);

        const candidateName = canonDef?.displayName || deriveFriendlyAppName(item);
        const aliases = canonDef ? canonDef.aliases : [proc];
        const subtitle =
          canonDef && canonDef.aliases.length > 1
            ? canonDef.aliases.join(' / ')
            : item.windowTitle && item.windowTitle.toLowerCase() !== candidateName.toLowerCase()
              ? `${proc} · ${item.windowTitle}`
              : proc;

        if (!existing) {
          byCanonical.set(canonId, {
            canonicalId: canonId,
            processName: canonDef?.primaryProcess ?? proc,
            aliases,
            displayName: candidateName,
            subtitle,
            executablePath: item.executablePath || '',
            iconDataUrl: item.iconDataUrl,
            isRunning,
            priorityRank: getCanonicalPriority(canonId),
          });
        } else {
          // Merge best icon, executablePath, and running status
          byCanonical.set(canonId, {
            ...existing,
            executablePath: existing.executablePath || item.executablePath || '',
            iconDataUrl: existing.iconDataUrl || item.iconDataUrl,
            isRunning: existing.isRunning || isRunning,
          });
        }
      };

      // Ingest running windows first so active window icons/paths take priority, then installed apps
      for (const w of runningList) ingest(w, true);
      for (const app of installedList) ingest(app, false);

      const sorted = Array.from(byCanonical.values()).sort((a, b) => {
        // Always prioritize 微信 & QQ right at the very top
        const aTopSocial = a.canonicalId === 'wechat' ? 0 : a.canonicalId === 'qq' ? 1 : 2;
        const bTopSocial = b.canonicalId === 'wechat' ? 0 : b.canonicalId === 'qq' ? 1 : 2;
        if (aTopSocial !== bTopSocial) return aTopSocial - bTopSocial;

        // Next prioritize running apps
        if (a.isRunning !== b.isRunning) return a.isRunning ? -1 : 1;

        // Next canonical popular apps
        if (a.priorityRank !== b.priorityRank) return a.priorityRank - b.priorityRank;

        return a.displayName.localeCompare(b.displayName, 'zh-CN');
      });

      setScannedApps(sorted);
    } finally {
      setScanning(false);
    }
  };

  useEffect(() => {
    if (pickerOpen && !mobileMode) {
      void refreshInstalledAndRunningApps();
    }
  }, [pickerOpen, mobileMode]);

  useEffect(() => {
    if (!pickerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPickerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [pickerOpen]);

  const filteredScannedApps = useMemo(() => {
    const q = scanQuery.trim().toLowerCase();
    if (!q) return scannedApps;
    return scannedApps.filter(
      (app) =>
        app.displayName.toLowerCase().includes(q) ||
        app.processName.toLowerCase().includes(q) ||
        app.subtitle.toLowerCase().includes(q) ||
        app.aliases.some((a) => a.toLowerCase().includes(q)) ||
        app.executablePath.toLowerCase().includes(q)
    );
  }, [scannedApps, scanQuery]);

  const showTransientPickerToast = (msg: string) => {
    setPickerFeedback(msg);
    window.setTimeout(() => {
      setPickerFeedback((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleToggleMasterGuard = async () => {
    setTogglingGuard(true);
    try {
      await client.setGuardPaused(guardActive);
    } finally {
      setTogglingGuard(false);
    }
  };

  const handleSelectScannedApp = async (app: ScannedAppCandidate) => {
    if (pickerMode === 'positive') {
      await client.upsertPositiveApp({
        displayName: app.displayName,
        executablePath: app.executablePath || app.processName,
        iconDataUrl: app.iconDataUrl,
      });
      showTransientPickerToast(`已将「${app.displayName}」加入想多用`);
      return;
    }

    const existing = ruleByCanonicalMap.get(app.canonicalId);
    const canonical = resolveCanonicalApp(app.processName);
    await client.upsertRule({
      id: existing?.id,
      processName: existing?.processName ?? canonical?.primaryProcess ?? app.processName,
      processAliases: canonical?.aliases ?? app.aliases,
      displayName: existing?.displayName ?? canonical?.displayName ?? app.displayName,
      executablePath: app.executablePath || existing?.executablePath,
      iconDataUrl: app.iconDataUrl || existing?.iconDataUrl,
      enabled: true,
      interceptOnOpen: existing?.interceptOnOpen ?? true,
      strictDuringFocus: existing?.strictDuringFocus ?? canonical?.defaultStrictDuringFocus ?? true,
      dailyLimitMinutes: existing?.dailyLimitMinutes ?? canonical?.defaultLimitMinutes ?? 30,
      dailyMaxOpens: existing?.dailyMaxOpens ?? canonical?.defaultMaxOpens ?? 8,
      breathingSeconds:
        existing?.breathingSeconds ??
        canonical?.defaultBreathingSeconds ??
        state.settings.breathingSeconds,
      customPrompt:
        existing?.customPrompt ?? canonical?.defaultPrompt ?? state.settings.defaultPrompt,
    });
    showTransientPickerToast(
      existing ? `已开启「${existing.displayName}」守护并更新软件信息` : `已添加「${app.displayName}」到想少用`
    );
  };

  const handleQuickAddCanonical = async (def: CanonicalGuardAppDef) => {
    const existing = ruleByCanonicalMap.get(def.canonicalId);
    await client.upsertRule({
      id: existing?.id,
      processName: def.primaryProcess,
      processAliases: def.aliases,
      displayName: existing?.displayName ?? def.displayName,
      enabled: true,
      interceptOnOpen: existing?.interceptOnOpen ?? true,
      strictDuringFocus: existing?.strictDuringFocus ?? def.defaultStrictDuringFocus,
      dailyLimitMinutes: existing?.dailyLimitMinutes ?? def.defaultLimitMinutes,
      dailyMaxOpens: existing?.dailyMaxOpens ?? def.defaultMaxOpens,
      breathingSeconds: existing?.breathingSeconds ?? def.defaultBreathingSeconds,
      customPrompt: existing?.customPrompt ?? def.defaultPrompt,
    });
    showTransientPickerToast(`已启用「${def.displayName}」守护`);
  };

  const handleBrowseExeFile = async () => {
    if (!client.isElectron || pickingExe) return;
    setPickingExe(true);
    try {
      const picked = await client.pickExecutableApp();
      if (!picked || !picked.processName) return;
      const proc = normalizeProcessName(picked.processName);
      const canon = resolveCanonicalApp(proc);
      const displayName = canon?.displayName || deriveFriendlyAppName(picked);

      if (pickerMode === 'positive') {
        await client.upsertPositiveApp({
          displayName,
          executablePath: picked.executablePath || proc,
          iconDataUrl: picked.iconDataUrl,
        });
        showTransientPickerToast(`已选择并添加「${displayName}」到想多用`);
        return;
      }

      const existing = ruleByCanonicalMap.get(getCanonicalIdentity(proc));
      await client.upsertRule({
        id: existing?.id,
        processName: canon?.primaryProcess ?? proc,
        processAliases: canon?.aliases ?? [proc],
        displayName: existing?.displayName ?? displayName,
        executablePath: picked.executablePath || existing?.executablePath,
        iconDataUrl: picked.iconDataUrl || existing?.iconDataUrl,
        enabled: true,
        interceptOnOpen: existing?.interceptOnOpen ?? true,
        strictDuringFocus: existing?.strictDuringFocus ?? canon?.defaultStrictDuringFocus ?? true,
        dailyLimitMinutes: existing?.dailyLimitMinutes ?? canon?.defaultLimitMinutes ?? 30,
        dailyMaxOpens: existing?.dailyMaxOpens ?? canon?.defaultMaxOpens ?? 8,
        breathingSeconds:
          existing?.breathingSeconds ??
          canon?.defaultBreathingSeconds ??
          state.settings.breathingSeconds,
        customPrompt:
          existing?.customPrompt ?? canon?.defaultPrompt ?? state.settings.defaultPrompt,
      });
      showTransientPickerToast(`已添加「${displayName}」(${proc})`);
    } finally {
      setPickingExe(false);
    }
  };

  const handleManualAddRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const proc = normalizeProcessName(manualProcessName);
    if (!proc || proc === '.exe') {
      setManualError(
        isLinux
          ? '请输入有效的进程名称（如 weixin、qq 或 firefox）'
          : '请输入有效的进程名称（如 weixin.exe 或 qq.exe）'
      );
      return;
    }
    setManualError('');
    const canon = resolveCanonicalApp(proc);
    const existing = ruleByCanonicalMap.get(getCanonicalIdentity(proc));
    const display =
      manualDisplayName.trim() ||
      existing?.displayName ||
      canon?.displayName ||
      proc.replace(/\.exe$/i, '').toUpperCase();

    await client.upsertRule({
      id: existing?.id,
      processName: canon?.primaryProcess ?? proc,
      processAliases: canon?.aliases ?? [proc],
      displayName: display,
      enabled: true,
      interceptOnOpen: existing?.interceptOnOpen ?? true,
      strictDuringFocus: existing?.strictDuringFocus ?? canon?.defaultStrictDuringFocus ?? true,
      dailyLimitMinutes: existing?.dailyLimitMinutes ?? canon?.defaultLimitMinutes ?? 30,
      dailyMaxOpens: existing?.dailyMaxOpens ?? canon?.defaultMaxOpens ?? 8,
      breathingSeconds:
        existing?.breathingSeconds ??
        canon?.defaultBreathingSeconds ??
        state.settings.breathingSeconds,
      customPrompt:
        existing?.customPrompt ?? canon?.defaultPrompt ?? state.settings.defaultPrompt,
    });
    setManualDisplayName('');
    setManualProcessName('');
    showTransientPickerToast(`已添加并启用「${display}」`);
  };

  const handleCreateSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanName = newSchedName.trim() || '自定义定时屏蔽';
    await client.upsertSchedule({
      name: cleanName,
      startHHMM: newSchedStart,
      endHHMM: newSchedEnd,
      weekdays: newSchedWeekdays.length > 0 ? newSchedWeekdays : [0, 1, 2, 3, 4, 5, 6],
      enabled: true,
    });
    setNewSchedName('');
    setNewSchedOpen(false);
  };

  const handleQuickAddPresetSchedule = async (preset: PresetScheduleDef) => {
    await client.upsertSchedule({
      name: preset.name,
      startHHMM: preset.startHHMM,
      endHHMM: preset.endHHMM,
      weekdays: preset.weekdays,
      enabled: true,
    });
  };

  const handleToggleWeekdayRest = async (dayIdx: number) => {
    const current = state.restDays.weekdays;
    const next = current.includes(dayIdx)
      ? current.filter((d) => d !== dayIdx)
      : [...current, dayIdx].sort((a, b) => a - b);
    await client.updateRestDays({ weekdays: next });
  };

  const handleManualAddPositiveApp = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = posName.trim();
    const target = posTarget.trim();
    if (!name) {
      setPosError('请输入应用或网站名称');
      return;
    }
    if (!target) {
      setPosError(
        isLinux
          ? '请输入网址（https://...）或软件路径 / 命令名（如 code）'
          : '请输入网址（https://...）或软件路径 / .exe 名称'
      );
      return;
    }
    setPosError('');
    const isUrl =
      /^https?:\/\//i.test(target) ||
      (!target.startsWith('/') &&
        !target.toLowerCase().endsWith('.exe') &&
        target.includes('.') &&
        !target.includes('\\'));
    const normalizedUrl = isUrl
      ? /^https?:\/\//i.test(target)
        ? target
        : `https://${target}`
      : undefined;
    if (
      isUrl
        ? !sanitizeLaunchUrl(normalizedUrl)
        : !validateExecutableLaunchTarget(target, isLinux ? 'linux' : 'win32')
    ) {
      setPosError(
        isLinux
          ? '请输入 HTTP(S) 网址、本机可执行文件绝对路径（如 /usr/bin/code）或程序命令名'
          : '请输入 HTTP(S) 网址、本机 .exe 绝对路径或程序文件名'
      );
      return;
    }
    await client.upsertPositiveApp({
      displayName: name,
      launchUrl: normalizedUrl,
      executablePath: isUrl ? undefined : target,
    });
    setPosName('');
    setPosTarget('');
  };

  const handleLaunchPositive = async (app: PositiveApp) => {
    setLaunchingPosId(app.id);
    try {
      if (mobileMode) {
        const url = sanitizeLaunchUrl(app.launchUrl);
        if (url) window.open(url, '_blank', 'noopener,noreferrer');
      } else {
        await client.launchPositiveApp(app.id);
      }
    } finally {
      window.setTimeout(() => {
        setLaunchingPosId((cur) => (cur === app.id ? null : cur));
      }, 900);
    }
  };

  const handleEndUnlockEarly = async (processName: string) => {
    const res = await client.endTempUnlockEarly(processName);
    if (res.star) {
      onStarBorn?.(res.star);
    }
  };

  const todayWeekday = new Date().getDay();
  const isTodayRestDay =
    state.restDays.skipInterceptionOnRestDay &&
    state.restDays.weekdays.includes(todayWeekday);

  const enabledRulesCount = activeRules.filter((r) => r.enabled).length;
  const enabledSchedulesCount = activeSchedules.filter((s) => s.enabled).length;

  // Honest open-sky star telemetry (today / total / vs last 7 days)
  const skyTelemetry = useMemo(() => {
    const nowMs = Date.now();
    const todayKey = toDateKey(nowMs);
    const todayMid = new Date(`${todayKey}T00:00:00`).getTime();
    const thisWeekStart = todayMid - 6 * 86_400_000;
    const prevWeekStart = thisWeekStart - 7 * 86_400_000;

    let todayStars = 0;
    let thisWeekStars = 0;
    let prevWeekStars = 0;
    for (const s of state.stars) {
      if (toDateKey(s.createdAt) === todayKey) todayStars += 1;
      if (s.createdAt >= thisWeekStart) {
        thisWeekStars += 1;
      } else if (s.createdAt >= prevWeekStart && s.createdAt < thisWeekStart) {
        prevWeekStars += 1;
      }
    }

    let vsLastWeekLabel: string;
    let vsLastWeekTone: 'positive' | 'negative' | 'neutral' = 'neutral';
    if (prevWeekStars > 0) {
      const pct = Math.round(((thisWeekStars - prevWeekStars) / prevWeekStars) * 100);
      vsLastWeekLabel = pct >= 0 ? `+${pct}%` : `${pct}%`;
      vsLastWeekTone = pct > 0 ? 'positive' : pct < 0 ? 'negative' : 'neutral';
    } else if (thisWeekStars > 0) {
      vsLastWeekLabel = `本周 +${thisWeekStars}`;
      vsLastWeekTone = 'positive';
    } else {
      vsLastWeekLabel = '--';
    }

    return {
      todayStars,
      totalStars: state.stars.length,
      vsLastWeekLabel,
      vsLastWeekTone,
    };
  }, [state.stars]);

  return (
    <div className="w-full max-w-6xl mx-auto px-4 sm:px-8 py-4 sm:py-6 space-y-6 pb-20">
      {/* Open-Sky Airy Telemetry Header over Live Aurora Lake (No Heavy Opaque Wall) */}
      <header className="relative pt-1 pb-2">
        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 px-1">
          <div className="flex items-end gap-6 sm:gap-9 flex-wrap">
            <div className="space-y-0.5">
              <div className="text-[11px] tracking-[0.18em] text-white/65">今日点亮</div>
              <div className="flex items-baseline gap-1.5 text-white drop-shadow-[0_2px_12px_rgba(12,26,72,0.35)]">
                <span className="text-2xl sm:text-3xl font-light tabular-nums">
                  +{skyTelemetry.todayStars}
                </span>
                <span className="text-xs text-white/70">颗星</span>
              </div>
            </div>

            <div className="h-7 w-px bg-white/20 hidden sm:block mb-1" aria-hidden="true" />

            <div className="space-y-0.5">
              <div className="text-[11px] tracking-[0.18em] text-white/65">累计星辰</div>
              <div className="flex items-baseline gap-1.5 text-white drop-shadow-[0_2px_12px_rgba(12,26,72,0.35)]">
                <span className="text-2xl sm:text-3xl font-light tabular-nums">
                  {skyTelemetry.totalStars}
                </span>
                <span className="text-xs text-white/70">✦</span>
              </div>
            </div>

            <div className="h-7 w-px bg-white/20 hidden sm:block mb-1" aria-hidden="true" />

            <div className="space-y-0.5">
              <div className="text-[11px] tracking-[0.18em] text-white/65">较上周</div>
              <div
                className={`text-xl sm:text-2xl font-light tabular-nums drop-shadow-[0_2px_12px_rgba(12,26,72,0.35)] ${
                  skyTelemetry.vsLastWeekTone === 'positive'
                    ? 'text-emerald-200'
                    : skyTelemetry.vsLastWeekTone === 'negative'
                      ? 'text-rose-200'
                      : 'text-white/80'
                }`}
              >
                {skyTelemetry.vsLastWeekLabel}
              </div>
            </div>
          </div>

          {mobileMode && (
            <div className="inline-flex items-center gap-1.5 text-[11px] text-white/75">
              <Smartphone className="w-3.5 h-3.5 text-sky-200 shrink-0" />
              <span>浏览器本地模式 · 规则仅保存在当前设备</span>
            </div>
          )}
        </div>

        {/* Delicate Hairline Architectural Bracket Line */}
        <div className="mt-4 flex items-center" aria-hidden="true">
          <span className="h-2 w-px bg-white/35" />
          <span className="flex-1 h-px bg-gradient-to-r from-white/35 via-white/18 to-white/35" />
          <span className="h-2 w-px bg-white/35" />
        </div>
      </header>

      {/* Top Floating 3-Tab Segmented Switcher & Action Pills */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-3 flex-wrap">
          <div className="liquid-pill p-1 rounded-full inline-flex items-center gap-1 overflow-x-auto max-w-full">
            <button
              type="button"
              onClick={() => setSegment('apps')}
              className={`px-3.5 sm:px-4.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                segment === 'apps'
                  ? 'liquid-pill-active font-semibold'
                  : 'text-white/85 hover:text-white hover:bg-white/12'
              }`}
            >
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>想少用</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${
                  segment === 'apps'
                    ? 'bg-[#163372]/12 text-[#163372]'
                    : 'bg-white/15 text-white/90'
                }`}
              >
                {enabledRulesCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSegment('schedules')}
              className={`px-3.5 sm:px-4.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                segment === 'schedules'
                  ? 'liquid-pill-active font-semibold'
                  : 'text-white/85 hover:text-white hover:bg-white/12'
              }`}
            >
              <Clock className="w-4 h-4 shrink-0" />
              <span>定时屏蔽</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${
                  segment === 'schedules'
                    ? 'bg-[#163372]/12 text-[#163372]'
                    : 'bg-white/15 text-white/90'
                }`}
              >
                {enabledSchedulesCount}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSegment('positive')}
              className={`px-3.5 sm:px-4.5 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-1.5 cursor-pointer ${
                segment === 'positive'
                  ? 'liquid-pill-active font-semibold'
                  : 'text-white/85 hover:text-white hover:bg-white/12'
              }`}
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>想多用</span>
              <span
                className={`text-[11px] font-mono px-1.5 py-0.2 rounded-full ${
                  segment === 'positive'
                    ? 'bg-[#163372]/12 text-[#163372]'
                    : 'bg-white/15 text-white/90'
                }`}
              >
                {activePositiveApps.length}
              </span>
            </button>
          </div>

          {activeScheduleNow && (
            <span className="liquid-pill px-3.5 py-1.5 rounded-full text-xs text-amber-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <Moon className="w-3.5 h-3.5" />
              定时屏蔽中 · {activeScheduleNow.name}
            </span>
          )}

          {isTodayRestDay && !activeScheduleNow && (
            <span className="liquid-pill px-3.5 py-1.5 rounded-full text-xs text-sky-100 inline-flex items-center gap-1.5 whitespace-nowrap shrink-0">
              <CalendarOff className="w-3.5 h-3.5" />
              今日休息日免打扰
            </span>
          )}
        </div>

        {/* Right Desktop Action Pills */}
        {!mobileMode && (
          <div className="flex items-center flex-wrap gap-2.5 shrink-0">
            <button
              type="button"
              disabled={togglingGuard}
              onClick={() => void handleToggleMasterGuard()}
              className="liquid-pill px-3.5 py-2 rounded-full text-xs font-medium text-white hover:bg-white/25 transition-all inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  guardActive ? 'bg-emerald-300 animate-pulse' : 'bg-amber-300'
                }`}
              />
              <span>{guardActive ? '守护中' : '已暂停'}</span>
              <span className="inline-flex items-center gap-0.5 pl-2 border-l border-white/25 text-white/80">
                {guardActive ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              </span>
            </button>

            <button
              type="button"
              onClick={() => void client.testInterception()}
              className="liquid-pill px-4 py-2 rounded-full text-xs font-medium text-white hover:bg-white/25 transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Eye className="w-3.5 h-3.5 text-sky-100" />
              <span>体验拦截</span>
            </button>

            {segment === 'positive' ? (
              <button
                type="button"
                onClick={() => openPicker('positive')}
                className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>选择好应用</span>
              </button>
            ) : segment === 'schedules' ? (
              <button
                type="button"
                onClick={() => setNewSchedOpen(true)}
                className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>新建定时屏蔽</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => openPicker('guard')}
                className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white transition-all inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                <span>选择电脑软件</span>
              </button>
            )}
          </div>
        )}
      </div>

      {/* Linux Wayland / Missing X11 Tools Honest Hint */}
      {!mobileMode && isLinux && !guardActive && (
        <div className="liquid-glass rounded-[22px] px-4 py-3 text-xs text-sky-100/90 leading-relaxed">
          <span className="font-semibold text-white">Linux 窗口守护提示：</span>
          自动前台窗口拦截依赖 X11 协议的 <code className="px-1 py-0.5 rounded bg-white/10 font-mono">xprop</code>（可选配 <code className="px-1 py-0.5 rounded bg-white/10 font-mono">xdotool</code> / <code className="px-1 py-0.5 rounded bg-white/10 font-mono">wmctrl</code>）。若当前使用 Wayland 桌面，番茄计时、3D 星空陪伴、手动点亮星星与 WebDAV/JSON 备份仍可完整使用；需要自动拦截时可切换至 X11/Xorg 会话并点击右上角继续守护。
        </div>
      )}

      {/* Active Temporary Unlocks Strip */}
      {activeTempUnlocks.length > 0 && (
        <div className="liquid-glass rounded-[22px] px-4 py-3 flex flex-wrap items-center gap-2.5">
          <span className="text-xs text-white/85 inline-flex items-center gap-1.5 font-medium">
            <Clock className="w-3.5 h-3.5 text-amber-200" />
            当前限时放行中：
          </span>
          {activeTempUnlocks.map((unlock) => {
            const minsLeft = Math.max(1, Math.ceil((unlock.expiresAt - Date.now()) / 60000));
            return (
              <div
                key={unlock.processName}
                className="liquid-pill inline-flex items-center gap-2.5 px-3.5 py-1 rounded-full text-xs text-white"
              >
                <span className="tabular-nums">
                  {unlock.displayName} · 剩约 {minsLeft} 分钟
                </span>
                <button
                  type="button"
                  onClick={() => void handleEndUnlockEarly(unlock.processName)}
                  className="text-[11px] font-semibold text-amber-100 hover:text-white underline underline-offset-2 cursor-pointer"
                >
                  提前放下点亮星
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 1: 想少用 (Desktop App Interception Rules)                     */}
      {/* ================================================================= */}
      {segment === 'apps' && (
        <div className="space-y-4">
          {activeRules.length === 0 ? (
            <div className="liquid-glass-strong rounded-[30px] p-8 sm:p-12 text-center space-y-6">
              <div className="w-16 h-16 mx-auto rounded-2xl liquid-pill flex items-center justify-center">
                <Shield className="w-8 h-8 text-white" />
              </div>
              <div className="max-w-md mx-auto space-y-2">
                <h2 className="text-lg font-semibold text-white">把想少用的软件交给我守护</h2>
                <p className="text-sm text-white/80 leading-relaxed">
                  每次惯性点开微信、QQ 或视频软件前，先给你几秒温柔停顿；主动放下即可真实点亮一颗星。
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {CANONICAL_GUARD_APPS.map((def) => (
                  <button
                    key={def.canonicalId}
                    type="button"
                    onClick={() => void handleQuickAddCanonical(def)}
                    className="liquid-pill px-4 py-1.5 rounded-full text-xs font-medium text-white hover:bg-white/25 transition-all inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>{def.displayName}</span>
                  </button>
                ))}
              </div>
              {!mobileMode && (
                <div>
                  <button
                    type="button"
                    onClick={() => openPicker('guard')}
                    className="starry-cta px-6 py-2.5 rounded-full text-sm font-semibold text-white transition-all inline-flex items-center gap-2 cursor-pointer"
                  >
                    <Search className="w-4 h-4" />
                    <span>选择电脑软件（自动扫描已安装与运行中应用）</span>
                  </button>
                </div>
              )}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                <p className="text-xs text-white/75">
                  内层冰白进度按真实额度比例推进（0 使用即 0%）· 右上火焰显示连续克制天数 · 微信 3.x/4.x 与 QQ NT 自动统一守护
                </p>
                <span className="text-xs font-mono text-white/75 shrink-0">
                  {enabledRulesCount} / {activeRules.length} 启用
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 items-start">
                {activeRules.map((rule) => (
                  <RuleCard
                    key={rule.id}
                    rule={rule}
                    state={state}
                    mobileMode={mobileMode}
                    expanded={expandedRuleId === rule.id}
                    onToggleExpand={() =>
                      setExpandedRuleId((prev) => (prev === rule.id ? null : rule.id))
                    }
                    onToggleEnabled={(enabled) => void client.toggleRule(rule.id, enabled)}
                    onTest={() => void client.testInterception(rule.id)}
                    onSaveDraft={async (draft) => {
                      await client.upsertRule({
                        id: rule.id,
                        processName: rule.processName,
                        processAliases: rule.processAliases,
                        displayName: draft.displayName.trim() || rule.displayName,
                        interceptOnOpen: draft.interceptOnOpen,
                        strictDuringFocus: draft.strictDuringFocus,
                        dailyLimitMinutes: draft.dailyLimitMinutes,
                        dailyMaxOpens: draft.dailyMaxOpens,
                        breathingSeconds: draft.breathingSeconds,
                        customPrompt: draft.customPrompt.trim() || state.settings.defaultPrompt,
                      });
                    }}
                    onDelete={async () => {
                      await client.deleteRule(rule.id);
                      if (expandedRuleId === rule.id) setExpandedRuleId(null);
                    }}
                  />
                ))}

                {/* Sleek Translucent Glass "+" Tile Directly Inside the 2-Column Grid */}
                {!mobileMode && (
                  <button
                    type="button"
                    onClick={() => openPicker('guard')}
                    className="group liquid-glass rounded-[26px] min-h-[146px] p-5 border border-dashed border-white/38 hover:border-white/75 hover:-translate-y-0.5 transition-all duration-300 flex flex-col items-center justify-center gap-2.5 text-center cursor-pointer"
                  >
                    <div className="w-11 h-11 rounded-full liquid-pill flex items-center justify-center text-white group-hover:scale-110 transition-transform">
                      <Plus className="w-5 h-5" />
                    </div>
                    <div className="space-y-0.5">
                      <div className="text-sm font-semibold text-white">选择电脑软件</div>
                      <div className="text-[11px] text-white/70">
                        扫描运行中与已安装应用 · 或浏览任意 .exe
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 2: 定时屏蔽 (ScheduleShield Windows + Rest Days Exemption)     */}
      {/* ================================================================= */}
      {segment === 'schedules' && (
        <div className="space-y-6">
          {/* Schedule Shields Section */}
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 px-1">
              <div>
                <h2 className="text-base font-semibold text-white">定时屏蔽时段</h2>
                <p className="text-xs text-white/75 mt-0.5">
                  在指定时间段内自动强化拦截所有已开启的「想少用」软件（例如深夜睡眠或上午深度科研时段）
                </p>
              </div>
              <button
                type="button"
                onClick={() => setNewSchedOpen((v) => !v)}
                className="liquid-pill px-4 py-2 rounded-full text-xs font-medium text-white hover:bg-white/25 transition inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{newSchedOpen ? '收起表单' : '添加屏蔽时段'}</span>
              </button>
            </div>

            {/* Quick-Add Preset Schedule Chips */}
            <div className="flex flex-wrap items-center gap-2 px-1">
              <span className="text-[11px] text-white/65">常用模板：</span>
              {PRESET_SCHEDULES.map((preset) => {
                const exists = activeSchedules.some(
                  (s) =>
                    s.name === preset.name &&
                    s.startHHMM === preset.startHHMM &&
                    s.endHHMM === preset.endHHMM
                );
                return (
                  <button
                    key={`${preset.name}-${preset.startHHMM}`}
                    type="button"
                    disabled={exists}
                    onClick={() => void handleQuickAddPresetSchedule(preset)}
                    className={`px-3 py-1 rounded-full text-xs border transition inline-flex items-center gap-1.5 ${
                      exists
                        ? 'bg-emerald-300/15 border-emerald-200/35 text-emerald-100 cursor-default'
                        : 'liquid-pill text-white/90 hover:bg-white/25 cursor-pointer'
                    }`}
                  >
                    {exists ? <Check className="w-3 h-3" /> : <Plus className="w-3 h-3" />}
                    <span>{preset.name}</span>
                    <span className="font-mono text-[10px] text-white/70">
                      {preset.startHHMM}–{preset.endHHMM}
                    </span>
                  </button>
                );
              })}
            </div>

            {/* Inline Create New Schedule Form */}
            {newSchedOpen && (
              <form
                onSubmit={(e) => void handleCreateSchedule(e)}
                className="liquid-glass-strong rounded-[26px] p-5 space-y-4"
              >
                <div className="text-sm font-semibold text-white">新建定时屏蔽时段</div>
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6 space-y-1">
                    <label className="text-[11px] text-white/75">时段名称</label>
                    <input
                      type="text"
                      value={newSchedName}
                      onChange={(e) => setNewSchedName(e.target.value)}
                      placeholder="例如：上午深度科研"
                      className="w-full px-3.5 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/70"
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <label className="text-[11px] text-white/75">开始时间</label>
                    <input
                      type="time"
                      value={newSchedStart}
                      onChange={(e) => setNewSchedStart(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs font-mono text-white focus:outline-none focus:border-white/70"
                    />
                  </div>
                  <div className="sm:col-span-3 space-y-1">
                    <label className="text-[11px] text-white/75">结束时间</label>
                    <input
                      type="time"
                      value={newSchedEnd}
                      onChange={(e) => setNewSchedEnd(e.target.value)}
                      required
                      className="w-full px-3 py-2 rounded-2xl bg-white/[0.12] border border-white/25 text-xs font-mono text-white focus:outline-none focus:border-white/70"
                    />
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="text-[11px] text-white/75">生效星期</div>
                  <div className="flex flex-wrap gap-2">
                    {WEEKDAY_LABELS.map((d) => {
                      const active = newSchedWeekdays.includes(d.index);
                      return (
                        <button
                          key={d.index}
                          type="button"
                          onClick={() =>
                            setNewSchedWeekdays((prev) =>
                              prev.includes(d.index)
                                ? prev.filter((x) => x !== d.index)
                                : [...prev, d.index].sort((a, b) => a - b)
                            )
                          }
                          className={`w-9 h-9 rounded-full text-xs font-semibold transition cursor-pointer ${
                            active ? 'liquid-pill-active' : 'liquid-pill text-white/80 hover:text-white'
                          }`}
                        >
                          {d.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => setNewSchedOpen(false)}
                    className="px-4 py-1.5 rounded-full text-xs text-white/80 hover:text-white hover:bg-white/10 transition cursor-pointer"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    className="starry-cta px-5 py-1.5 rounded-full text-xs font-semibold text-white cursor-pointer"
                  >
                    创建并开启
                  </button>
                </div>
              </form>
            )}

            {/* Schedule Cards */}
            {activeSchedules.length === 0 ? (
              <div className="liquid-glass rounded-[26px] p-8 text-center text-xs text-white/75">
                暂未设置定时屏蔽时段；点击上方常用模板或「添加屏蔽时段」即可快速开启。
              </div>
            ) : (
              <div className="space-y-3.5">
                {activeSchedules.map((sched) => (
                  <ScheduleCard
                    key={sched.id}
                    schedule={sched}
                    isLiveNow={activeScheduleNow?.id === sched.id}
                    onToggleEnabled={async () => {
                      await client.upsertSchedule({
                        ...sched,
                        enabled: !sched.enabled,
                      });
                    }}
                    onSave={async (patch) => {
                      await client.upsertSchedule({
                        id: sched.id,
                        enabled: sched.enabled,
                        ...patch,
                      });
                    }}
                    onDelete={async () => {
                      await client.deleteSchedule(sched.id);
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          {/* Rest Days Exemption Card right below */}
          <div className="liquid-glass-strong rounded-[30px] p-6 sm:p-7 space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3.5">
                <div className="w-12 h-12 rounded-2xl liquid-pill flex items-center justify-center shrink-0">
                  <CalendarOff className="w-6 h-6 text-white" />
                </div>
                <div>
                  <h2 className="text-base sm:text-lg font-semibold text-white">
                    休息日免打扰（Rest Days）
                  </h2>
                  <p className="text-xs sm:text-sm text-white/80 mt-1 leading-relaxed">
                    长久的自律需要有节奏的留白。开启后，在选中的休息日自动跳过常规打开拦截（定时屏蔽与专注严护仍按设定生效）。
                  </p>
                </div>
              </div>

              <button
                type="button"
                role="switch"
                aria-checked={state.restDays.skipInterceptionOnRestDay}
                onClick={() =>
                  void client.updateRestDays({
                    skipInterceptionOnRestDay: !state.restDays.skipInterceptionOnRestDay,
                  })
                }
                className={`relative inline-flex h-7 w-12 items-center rounded-full border transition-all cursor-pointer shrink-0 ${
                  state.restDays.skipInterceptionOnRestDay
                    ? 'bg-white/90 border-white shadow-[0_0_18px_rgba(255,255,255,0.45)]'
                    : 'bg-white/15 border-white/30'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full shadow transition-transform ${
                    state.restDays.skipInterceptionOnRestDay
                      ? 'translate-x-6 bg-[#24459c]'
                      : 'translate-x-1 bg-white/85'
                  }`}
                />
              </button>
            </div>

            <div className="p-5 rounded-[24px] bg-white/[0.08] border border-white/20 space-y-4">
              <div className="text-xs font-medium text-white/80">选择每周免打扰休息日</div>
              <div className="flex flex-wrap items-center gap-3">
                {WEEKDAY_LABELS.map((day) => {
                  const active = state.restDays.weekdays.includes(day.index);
                  const isToday = day.index === todayWeekday;
                  return (
                    <button
                      key={day.index}
                      type="button"
                      onClick={() => void handleToggleWeekdayRest(day.index)}
                      className={`relative w-11 h-11 rounded-full text-sm font-semibold transition-all cursor-pointer flex items-center justify-center ${
                        active
                          ? 'liquid-pill-active scale-105'
                          : 'liquid-pill text-white/85 hover:text-white hover:bg-white/20'
                      }`}
                    >
                      {day.label}
                      {isToday && (
                        <span
                          title="今天"
                          className="absolute -top-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-amber-300 ring-2 ring-white/60"
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              <div className="pt-1 flex flex-wrap items-center justify-between gap-2 text-xs text-white/80">
                <span>
                  {state.restDays.weekdays.length === 0
                    ? '尚未勾选休息日 · 每周 7 天均保持温柔守护'
                    : `已设休息日：${state.restDays.weekdays
                        .map((w) => WEEKDAY_LABELS.find((item) => item.index === w)?.full ?? '')
                        .join(' · ')}`}
                </span>
                <span className="text-white/65">
                  {state.restDays.skipInterceptionOnRestDay ? '免打扰开关已开启' : '免打扰开关已关闭'}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================= */}
      {/* TAB 3: 想多用 (Positive Apps — Productive Redirects)               */}
      {/* ================================================================= */}
      {segment === 'positive' && (
        <div className="space-y-5">
          {/* Clear Explanation Card */}
          <div className="liquid-glass-strong rounded-[26px] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl liquid-pill flex items-center justify-center shrink-0">
                <Sparkles className="w-5 h-5 text-amber-100" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-white">想多用的好应用与学习入口</h2>
                <p className="text-xs sm:text-sm text-white/85 mt-1 leading-relaxed">
                  拦截想少用的软件时，这些好应用会出现在拦截页底部，一点即可直达并点亮星星。
                </p>
              </div>
            </div>

            {!mobileMode && (
              <div className="flex items-center gap-2 shrink-0 flex-wrap">
                <button
                  type="button"
                  onClick={() => openPicker('positive')}
                  className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>从电脑软件挑选</span>
                </button>
              </div>
            )}
          </div>

          {/* Active Positive Apps Grid */}
          {activePositiveApps.length === 0 ? (
            <div className="liquid-glass rounded-[26px] p-8 text-center text-xs text-white/75">
              暂无「想多用」应用，点击下方常用推荐或添加自定义软件/网址即可启用。
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {activePositiveApps.map((app) => {
                const isUrl = Boolean(app.launchUrl);
                const targetLabel = app.launchUrl || app.executablePath || '';
                const launching = launchingPosId === app.id;
                return (
                  <div
                    key={app.id}
                    className="liquid-glass rounded-[24px] p-4 flex items-center justify-between gap-3.5 hover:-translate-y-0.5 transition-all"
                  >
                    <div className="flex items-center gap-3.5 min-w-0">
                      <div className="w-11 h-11 rounded-xl bg-white/18 border border-white/35 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                        {app.iconDataUrl ? (
                          <img
                            src={app.iconDataUrl}
                            alt={app.displayName}
                            className="w-6 h-6 object-contain"
                          />
                        ) : isUrl ? (
                          <Globe className="w-5 h-5 text-sky-100" />
                        ) : (
                          <span className="text-xs font-semibold text-white">
                            {app.displayName.slice(0, 2).toUpperCase()}
                          </span>
                        )}
                      </div>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-white truncate">
                          {app.displayName}
                        </div>
                        <div className="text-[11px] font-mono text-white/70 truncate mt-0.5">
                          {targetLabel || '桌面应用'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        onClick={() => void handleLaunchPositive(app)}
                        className="liquid-pill px-3 py-1.5 rounded-full text-xs font-medium text-white hover:bg-white/25 transition inline-flex items-center gap-1 whitespace-nowrap cursor-pointer"
                      >
                        <ExternalLink className="w-3.5 h-3.5 text-sky-100" />
                        <span>{launching ? '启动中...' : '测试启动'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void client.deletePositiveApp(app.id)}
                        aria-label={`移除 ${app.displayName}`}
                        className="liquid-pill p-1.5 rounded-full text-white/70 hover:text-rose-100 hover:bg-rose-500/25 transition cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Quick-Add Preset Positive Apps + Custom URL/EXE Form */}
          <div className="liquid-glass rounded-[26px] p-5 space-y-5">
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-sky-100">常用学习与创作入口一键添加</div>
              <div className="flex flex-wrap gap-2">
                {PRESET_POSITIVE_APPS.map((preset) => {
                  const key = (preset.launchUrl || preset.executablePath || preset.displayName).toLowerCase();
                  const added =
                    positiveLookupSet.has(key) ||
                    positiveLookupSet.has(preset.displayName.toLowerCase());
                  return (
                    <button
                      key={preset.displayName}
                      type="button"
                      disabled={added}
                      onClick={() =>
                        void client.upsertPositiveApp({
                          displayName: preset.displayName,
                          executablePath: preset.executablePath,
                          launchUrl: preset.launchUrl,
                        })
                      }
                      className={`px-3.5 py-1.5 rounded-full text-xs border transition inline-flex items-center gap-1.5 ${
                        added
                          ? 'bg-emerald-300/18 border-emerald-200/40 text-emerald-100 cursor-default'
                          : 'liquid-pill text-white hover:bg-white/25 cursor-pointer'
                      }`}
                    >
                      {added ? <Check className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                      <span>{preset.displayName}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={(e) => void handleManualAddPositiveApp(e)}
              className="space-y-3 pt-4 border-t border-white/15"
            >
              <div className="text-xs font-semibold text-sky-100">手动添加自定义好应用 / 网址</div>
              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                <input
                  type="text"
                  value={posName}
                  onChange={(e) => setPosName(e.target.value)}
                  placeholder="显示名称（如 飞书文档 / MATLAB）"
                  className="sm:col-span-4 px-4 py-2 rounded-full bg-white/[0.12] border border-white/25 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-white/65"
                />
                <input
                  type="text"
                  value={posTarget}
                  onChange={(e) => setPosTarget(e.target.value)}
                  placeholder={isLinux ? '网址 https://... 或可执行文件路径 / code' : '网址 https://... 或软件路径 / code.exe'}
                  className="sm:col-span-6 px-4 py-2 rounded-full bg-white/[0.12] border border-white/25 text-xs font-mono text-white placeholder:text-white/50 focus:outline-none focus:border-white/65"
                />
                <button
                  type="submit"
                  className="sm:col-span-2 starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white cursor-pointer"
                >
                  添加
                </button>
              </div>
              {posError && (
                <div className="text-xs text-rose-100 flex items-center gap-1.5">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  <span>{posError}</span>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* INSTALLED & RUNNING DESKTOP APP PICKER MODAL (PORTALED TO BODY)     */}
      {/* =================================================================== */}
      {pickerOpen && !mobileMode && createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={pickerMode === 'guard' ? '选择电脑软件加入想少用守护' : '选择电脑软件加入想多用'}
          className="fixed inset-0 z-50 flex items-center justify-center p-4 sm:p-6 bg-[#0b1942]/70 backdrop-blur-md"
          onClick={() => setPickerOpen(false)}
        >
          <div
            className="liquid-glass-strong rounded-[30px] w-full max-w-3xl max-h-[88vh] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal Header */}
            <div className="px-6 py-4 border-b border-white/20 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-white">
                  {pickerMode === 'guard' ? '选择电脑软件 · 加入想少用守护' : '选择电脑软件 · 加入想多用'}
                </h2>
                <p className="text-xs text-white/75 mt-0.5">
                  {isLinux
                    ? '自动扫描当前运行窗口与已安装桌面软件（.desktop），也可直接浏览任意可执行文件'
                    : '自动扫描当前运行窗口与已安装电脑软件（微信、QQ 优先置顶），也可直接浏览任意 .exe 文件'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPickerOpen(false)}
                className="p-2 rounded-full liquid-pill text-white/85 hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Transient Action Toast */}
            {pickerFeedback && (
              <div className="mx-6 mt-3 px-4 py-2 rounded-2xl bg-emerald-400/20 border border-emerald-200/40 text-xs text-emerald-100 flex items-center gap-2">
                <Check className="w-4 h-4 shrink-0" />
                <span>{pickerFeedback}</span>
              </div>
            )}

            {/* Scrollable Body */}
            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-6">
              {/* Top Search + Refresh + Browse .exe Bar */}
              <div className="flex flex-col sm:flex-row sm:items-center gap-2.5">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-white/60 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={scanQuery}
                    onChange={(e) => setScanQuery(e.target.value)}
                    placeholder={
                      isLinux
                        ? '搜索软件名（如 微信、QQ、Steam、VS Code）或进程名'
                        : '搜索软件名（如 微信、QQ、Steam、VS Code）或 .exe 进程名'
                    }
                    className="w-full pl-10 pr-4 py-2.5 rounded-full bg-white/[0.12] border border-white/25 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-white/70"
                  />
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={scanning}
                    onClick={() => void refreshInstalledAndRunningApps()}
                    className="liquid-pill px-3.5 py-2 rounded-full text-xs text-white hover:bg-white/25 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${scanning ? 'animate-spin' : ''}`} />
                    <span>重新扫描</span>
                  </button>

                  {client.isElectron && (
                    <button
                      type="button"
                      disabled={pickingExe}
                      onClick={() => void handleBrowseExeFile()}
                      className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer disabled:opacity-60"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>
                        {pickingExe
                          ? '打开中...'
                          : isLinux
                            ? '浏览选择可执行文件'
                            : '浏览电脑选择任意 .exe 文件'}
                      </span>
                    </button>
                  )}
                </div>
              </div>

              {/* Section A: Scanned Running + Installed Desktop Apps */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-semibold uppercase tracking-wider text-sky-100">
                    {isLinux
                      ? '已发现的电脑软件（运行中 + 系统应用菜单）'
                      : '已发现的电脑软件（运行中 + 开始菜单/桌面安装）'}
                  </div>
                  <span className="text-[11px] font-mono text-white/65">
                    {filteredScannedApps.length} 个应用
                  </span>
                </div>

                {scanning ? (
                  <div className="py-10 text-center text-xs text-white/80 flex flex-col items-center gap-2.5">
                    <RefreshCw className="w-5 h-5 text-white animate-spin" />
                    <span>正在扫描运行窗口与已安装电脑软件并提取图标...</span>
                  </div>
                ) : filteredScannedApps.length === 0 ? (
                  <div className="py-8 text-center rounded-2xl bg-white/[0.08] border border-white/20 text-xs text-white/75 space-y-2">
                    <div>
                      {scannedApps.length === 0
                        ? '暂未扫描到已安装应用列表，可直接使用下方一键添加或手动输入进程名。'
                        : '没有匹配当前关键词的电脑软件。'}
                    </div>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
                    {filteredScannedApps.map((app) => {
                      const existingGuard = ruleByCanonicalMap.get(app.canonicalId);
                      const isGuardActive = pickerMode === 'guard' && Boolean(existingGuard?.enabled);
                      const isGuardStarterDisabled =
                        pickerMode === 'guard' && Boolean(existingGuard && !existingGuard.enabled);
                      const isPositiveAdded =
                        pickerMode === 'positive' &&
                        (positiveLookupSet.has(normalizeProcessName(app.processName)) ||
                          positiveLookupSet.has(app.displayName.toLowerCase()));

                      const alreadyDone = isGuardActive || isPositiveAdded;

                      return (
                        <button
                          key={app.canonicalId}
                          type="button"
                          disabled={alreadyDone}
                          onClick={() => void handleSelectScannedApp(app)}
                          className={`text-left p-3 rounded-2xl border transition-all flex items-center gap-3 ${
                            alreadyDone
                              ? 'bg-emerald-300/15 border-emerald-200/40 cursor-default'
                              : 'bg-white/[0.10] border-white/25 hover:bg-white/[0.18] hover:border-white/55 cursor-pointer'
                          }`}
                        >
                          <div className="relative w-10 h-10 rounded-xl bg-white/18 border border-white/35 flex items-center justify-center shrink-0 overflow-hidden shadow-sm">
                            {app.iconDataUrl ? (
                              <img
                                src={app.iconDataUrl}
                                alt={app.displayName}
                                className="w-6 h-6 object-contain"
                              />
                            ) : (
                              <span className="text-[11px] font-mono text-white">
                                {app.displayName.slice(0, 2).toUpperCase()}
                              </span>
                            )}
                            {app.isRunning && (
                              <span
                                title="运行中"
                                className="absolute bottom-0.5 right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-[#1c3980]"
                              />
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="text-xs font-semibold text-white truncate">
                                {app.displayName}
                              </span>
                              {app.isRunning && (
                                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-emerald-400/20 border border-emerald-300/35 text-emerald-100 whitespace-nowrap shrink-0">
                                  运行中
                                </span>
                              )}
                            </div>
                            <div className="text-[11px] font-mono text-white/70 truncate mt-0.5">
                              {app.subtitle}
                            </div>
                          </div>

                          {alreadyDone ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-emerald-100 shrink-0 font-medium whitespace-nowrap">
                              <Check className="w-3.5 h-3.5" />
                              {pickerMode === 'guard' ? '守护中' : '已添加'}
                            </span>
                          ) : isGuardStarterDisabled ? (
                            <span className="inline-flex items-center gap-1 text-[11px] text-amber-100 shrink-0 font-semibold whitespace-nowrap">
                              <Play className="w-3 h-3" />
                              一键开启
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-0.5 text-[11px] text-white shrink-0 font-medium whitespace-nowrap">
                              <Plus className="w-3.5 h-3.5" /> 添加
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Section B: Common Canonical Guard Apps 1-Click Chips (Guard Mode Only) */}
              {pickerMode === 'guard' && (
                <>
                  <div className="space-y-2.5 pt-3 border-t border-white/15">
                    <div className="text-xs font-semibold uppercase tracking-wider text-sky-100">
                      常见应用一键添加（自动合并多版本进程）
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {CANONICAL_GUARD_APPS.map((def) => {
                        const existing = ruleByCanonicalMap.get(def.canonicalId);
                        const isEnabled = Boolean(existing?.enabled);
                        const isDisabledStarter = Boolean(existing && !existing.enabled);
                        return (
                          <button
                            key={def.canonicalId}
                            type="button"
                            disabled={isEnabled}
                            onClick={() => void handleQuickAddCanonical(def)}
                            className={`px-3.5 py-1.5 rounded-full text-xs border transition-all inline-flex items-center gap-1.5 ${
                              isEnabled
                                ? 'bg-emerald-300/18 border-emerald-200/40 text-emerald-100 cursor-default'
                                : 'liquid-pill text-white hover:bg-white/25 cursor-pointer'
                            }`}
                          >
                            {isEnabled ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : isDisabledStarter ? (
                              <Play className="w-3 h-3 text-amber-200" />
                            ) : (
                              <Plus className="w-3.5 h-3.5" />
                            )}
                            <span>{def.displayName}</span>
                            <span className="font-mono text-[10px] text-white/70">
                              {def.aliases.slice(0, 2).join(' / ')}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>

                  {/* Section C: Manual Process Name Form */}
                  <form
                    onSubmit={(e) => void handleManualAddRule(e)}
                    className="space-y-3 pt-3 border-t border-white/15"
                  >
                    <div className="text-xs font-semibold uppercase tracking-wider text-sky-100">
                      {isLinux ? '手动输入进程名' : '手动输入进程名（.exe）'}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
                      <input
                        type="text"
                        value={manualDisplayName}
                        onChange={(e) => setManualDisplayName(e.target.value)}
                        placeholder="显示名称（如 哔哩哔哩）"
                        className="sm:col-span-5 px-4 py-2 rounded-full bg-white/[0.12] border border-white/25 text-xs text-white placeholder:text-white/50 focus:outline-none focus:border-white/65"
                      />
                      <input
                        type="text"
                        value={manualProcessName}
                        onChange={(e) => setManualProcessName(e.target.value)}
                        placeholder={isLinux ? '进程名（如 bilibili 或 firefox）' : '进程名（如 bilibili.exe）'}
                        className="sm:col-span-5 px-4 py-2 rounded-full bg-white/[0.12] border border-white/25 text-xs font-mono text-white placeholder:text-white/50 focus:outline-none focus:border-white/65"
                      />
                      <button
                        type="submit"
                        className="sm:col-span-2 starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white transition-all cursor-pointer"
                      >
                        添加
                      </button>
                    </div>
                    {manualError && (
                      <div className="text-xs text-rose-100 flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5" />
                        <span>{manualError}</span>
                      </div>
                    )}
                  </form>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}
    </div>
  );
};
