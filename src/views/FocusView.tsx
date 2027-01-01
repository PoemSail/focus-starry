import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Check,
  CheckCircle2,
  CloudRain,
  Coffee,
  Eye,
  Flame,
  Gem,
  Hourglass,
  ListChecks,
  Minus,
  Music,
  Orbit,
  Pause,
  Play,
  Plus,
  Radio,
  RotateCcw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  Timer,
  Volume2,
  VolumeX,
  Waves,
  Wind,
  X,
} from 'lucide-react';
import type {
  ActiveFocusState,
  AppState,
  FocusPhase,
  RuntimeStatus,
  StarRecord,
  SupervisionSettings,
} from '@shared/types';
import { CONSTELLATIONS, getGemVariantDef } from '@shared/astronomy';
import {
  DEFAULT_CHECKLIST_ITEMS,
  createDefaultSupervisionSettings,
  toDateKey,
} from '@shared/syncEngine';
import { getClient } from '@/lib/clientBridge';
import { SOUNDSCAPES, cosmicAudio } from '@/lib/soundscape';
import { StarTrailsCanvas } from '../components/StarTrailsCanvas';

export interface FocusViewProps {
  state: AppState;
  runtime?: RuntimeStatus | null;
  theme?: 'aurora' | 'midnight';
  onStarBorn?: (star: StarRecord) => void;
  isMobile?: boolean;
}

type OverlayPanel = 'none' | 'supervision' | 'sound' | 'duration' | 'tags';

interface RhythmPreset {
  focus: number;
  breakMins: number;
  label: string;
  recommended?: boolean;
}

const RHYTHM_PRESETS: readonly RhythmPreset[] = [
  { focus: 45, breakMins: 5, label: '45/5 护眼推荐', recommended: true },
  { focus: 45, breakMins: 10, label: '45/10' },
  { focus: 25, breakMins: 5, label: '25/5' },
  { focus: 60, breakMins: 10, label: '60/10' },
  { focus: 90, breakMins: 15, label: '90/15' },
];

const COSMIC_TAG_COLORS = [
  { hex: '#7dd3fc', name: '冰川蓝' },
  { hex: '#6ee7b7', name: '极光绿' },
  { hex: '#c4b5fd', name: '星云紫' },
  { hex: '#fcd34d', name: '琥珀金' },
  { hex: '#fda4af', name: '绯霞粉' },
  { hex: '#5eead4', name: '潮汐青' },
] as const;

const DISPLAY_LABEL_TOKEN_MAP: Record<string, string> = {
  哔哩哔哩客户端: 'bilibili.exe',
  抖音网页版: '抖音',
  百度贴吧: '贴吧',
  'X / Twitter': 'twitter',
  斗鱼直播: '斗鱼',
  虎牙直播: '虎牙',
  腾讯视频: 'qqlive.exe',
  爱奇艺: 'iqiyi.exe',
  优酷: 'youku.exe',
  'Steam 商店': 'steam',
  网络小说: '小说',
};

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function deriveWhitelistTokenFromLabel(label: string): string {
  const trimmed = label.trim();
  if (!trimmed) return '';
  if (DISPLAY_LABEL_TOKEN_MAP[trimmed]) {
    return DISPLAY_LABEL_TOKEN_MAP[trimmed];
  }
  const stripped = trimmed
    .replace(/^(?:B站|YouTube|知乎|网页)\s*·\s*/i, '')
    .replace(/(?:…|\.\.\.)\s*$/, '')
    .trim();
  return stripped || trimmed;
}

function splitClockDigits(totalSeconds: number): { mm: string; ss: string } {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return {
    mm: String(mins).padStart(2, '0'),
    ss: String(secs).padStart(2, '0'),
  };
}

function getSoundscapeIcon(id: string): React.ReactNode {
  switch (id) {
    case 'deep_space':
      return <Orbit className="w-4 h-4" />;
    case 'night_rain':
      return <CloudRain className="w-4 h-4" />;
    case 'warm_hearth':
      return <Flame className="w-4 h-4" />;
    case 'ocean_tide':
      return <Waves className="w-4 h-4" />;
    case 'pine_wind':
      return <Wind className="w-4 h-4" />;
    case 'cosmic_pink':
    default:
      return <Radio className="w-4 h-4" />;
  }
}

function padChecklistToFour(items: string[] | undefined): string[] {
  const source = Array.isArray(items) && items.length > 0 ? items : DEFAULT_CHECKLIST_ITEMS;
  return Array.from({ length: 4 }, (_, idx) => source[idx] ?? DEFAULT_CHECKLIST_ITEMS[idx] ?? '');
}

function computeActiveTiming(activeFocus: ActiveFocusState, nowMs: number) {
  const pausedExtra =
    activeFocus.paused && activeFocus.pausedAt
      ? Math.max(0, nowMs - activeFocus.pausedAt)
      : 0;
  const elapsedMs = Math.max(
    0,
    nowMs - activeFocus.startedAt - activeFocus.accumulatedPausedMs - pausedExtra
  );

  if (activeFocus.mode === 'countdown') {
    const totalMs = Math.max(1, activeFocus.plannedMinutes) * 60_000;
    const remainingMs = Math.max(0, totalMs - elapsedMs);
    const progress = Math.min(1, Math.max(0, elapsedMs / totalMs));
    return {
      elapsedMs,
      remainingMs,
      displaySeconds: Math.ceil(remainingMs / 1000),
      progress,
      canEarlyComplete: elapsedMs >= 60_000,
    };
  }

  // Count-up / flow mode completes one smooth celestial orbit per 60 minutes
  const orbitProgress = (elapsedMs % 3_600_000) / 3_600_000;
  return {
    elapsedMs,
    remainingMs: 0,
    displaySeconds: Math.floor(elapsedMs / 1000),
    progress: orbitProgress,
    canEarlyComplete: true,
  };
}

interface CeremonyData {
  star: StarRecord;
  tagName: string;
  durationMinutes: number;
}

interface GlassToggleProps {
  checked: boolean;
  label: string;
  hint?: string;
  onChange: (next: boolean) => void;
}

const GlassToggleRow: React.FC<GlassToggleProps> = ({ checked, label, hint, onChange }) => (
  <button
    type="button"
    role="switch"
    aria-checked={checked}
    onClick={() => onChange(!checked)}
    className="w-full flex items-center justify-between gap-3 rounded-2xl border border-white/16 bg-white/[0.06] hover:bg-white/[0.11] px-3.5 py-2.5 text-left transition-colors cursor-pointer"
  >
    <div className="min-w-0">
      <div className="text-xs font-medium text-white/95 leading-snug">{label}</div>
      {hint && <div className="text-[10.5px] text-white/60 mt-0.5 leading-snug">{hint}</div>}
    </div>
    <span
      className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full border transition-all ${
        checked
          ? 'border-sky-200/70 bg-gradient-to-r from-sky-400/90 to-indigo-400/90 shadow-[0_0_12px_rgba(125,211,252,0.45)]'
          : 'border-white/25 bg-slate-950/35'
      }`}
    >
      <span
        className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[3px]'
        }`}
      />
    </span>
  </button>
);

interface NumericStepperCardProps {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onCommit: (next: number) => void;
}

const NumericStepperCard: React.FC<NumericStepperCardProps> = ({
  label,
  unit,
  value,
  min,
  max,
  step,
  onCommit,
}) => {
  const [draft, setDraft] = useState<string>(String(value));

  useEffect(() => {
    setDraft(String(value));
  }, [value]);

  const commitValue = (raw: number) => {
    const clamped = clampInt(raw, min, max);
    setDraft(String(clamped));
    if (clamped !== value) {
      onCommit(clamped);
    }
  };

  return (
    <div className="rounded-2xl border border-white/16 bg-white/[0.06] px-3 py-2.5 flex flex-col gap-2">
      <div className="flex items-center justify-between gap-1">
        <span className="text-[11px] font-medium text-white/80 truncate">{label}</span>
        <span className="text-[10px] text-white/50 tabular-nums">
          {min}~{max}
          {unit}
        </span>
      </div>
      <div className="flex items-center justify-between gap-1.5">
        <button
          type="button"
          onClick={() => commitValue(value - step)}
          disabled={value <= min}
          aria-label={`减少${label}`}
          className="h-7 w-7 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Minus className="w-3 h-3" />
        </button>
        <div className="flex items-baseline justify-center gap-1 flex-1 min-w-0">
          <input
            type="number"
            min={min}
            max={max}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={() => {
              const parsed = Number(draft);
              if (Number.isFinite(parsed)) {
                commitValue(parsed);
              } else {
                setDraft(String(value));
              }
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                (e.currentTarget as HTMLInputElement).blur();
              }
            }}
            aria-label={label}
            className="w-12 bg-transparent text-center text-sm font-semibold text-white tabular-nums outline-none [appearance:textfield] [&::-webkit-outer-spin-button]:appearance-none [&::-webkit-inner-spin-button]:appearance-none"
          />
          <span className="text-[11px] text-white/65">{unit}</span>
        </div>
        <button
          type="button"
          onClick={() => commitValue(value + step)}
          disabled={value >= max}
          aria-label={`增加${label}`}
          className="h-7 w-7 rounded-xl border border-white/20 bg-white/10 hover:bg-white/20 text-white flex items-center justify-center transition cursor-pointer disabled:opacity-35 disabled:cursor-not-allowed"
        >
          <Plus className="w-3 h-3" />
        </button>
      </div>
    </div>
  );
};

export const FocusView: React.FC<FocusViewProps> = ({
  state,
  runtime = null,
  theme = 'aurora',
  onStarBorn,
  isMobile = false,
}) => {
  const client = useMemo(() => getClient(), []);
  const activeFocus = state.activeFocus?.running ? state.activeFocus : null;
  const isRunning = Boolean(activeFocus);
  const isPaused = Boolean(activeFocus?.paused);
  const activePhase: FocusPhase = activeFocus?.phase ?? 'focus';

  const supervision: SupervisionSettings = useMemo(
    () => ({
      ...createDefaultSupervisionSettings(),
      ...(state.supervision ?? {}),
    }),
    [state.supervision]
  );

  const activeTags = useMemo(() => state.tags.filter((t) => !t.deleted), [state.tags]);

  // Idle setup state — initialized from supervision.focusMinutes (default 45 min)
  const [mode, setMode] = useState<'countdown' | 'countup'>('countdown');
  const [plannedMinutes, setPlannedMinutes] = useState<number>(() =>
    clampInt(supervision.focusMinutes || 45, 5, 120)
  );
  const [selectedTagId, setSelectedTagId] = useState<string>(
    () => activeTags[0]?.id ?? 'tag-study'
  );

  // Single mutually-exclusive overlay drawer/popover controller
  const [activeOverlay, setActiveOverlay] = useState<OverlayPanel>('none');

  const draggingSliderRef = useRef(false);
  const lastSyncedSupervisionAtRef = useRef<number>(supervision.updatedAt);
  const focusMinSaveTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (supervision.updatedAt !== lastSyncedSupervisionAtRef.current) {
      lastSyncedSupervisionAtRef.current = supervision.updatedAt;
      if (!draggingSliderRef.current) {
        setPlannedMinutes(clampInt(supervision.focusMinutes || 45, 5, 120));
      }
    }
  }, [supervision.focusMinutes, supervision.updatedAt]);

  // Close idle-only popovers when a session starts
  useEffect(() => {
    if (activeFocus) {
      setActiveOverlay((cur) => (cur === 'duration' || cur === 'tags' ? 'none' : cur));
    }
  }, [activeFocus]);

  // Escape closes any active drawer/popover
  useEffect(() => {
    if (activeOverlay === 'none') return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setActiveOverlay('none');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeOverlay]);

  // Inline "+ 新建标签" state inside Tag popover
  const [showNewTag, setShowNewTag] = useState(false);
  const [newTagName, setNewTagName] = useState('');
  const [newTagColor, setNewTagColor] = useState<string>(COSMIC_TAG_COLORS[0].hex);
  const [savingTag, setSavingTag] = useState(false);

  // Smooth rAF-driven live clock & Honest Zero-Idle progress (0 when idle!)
  const [liveSnapshot, setLiveSnapshot] = useState<{
    nowMs: number;
    visualProgress: number;
  }>(() => ({
    nowMs: Date.now(),
    visualProgress: activeFocus ? computeActiveTiming(activeFocus, Date.now()).progress : 0,
  }));

  const [busyAction, setBusyAction] = useState(false);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [ceremony, setCeremony] = useState<CeremonyData | null>(null);
  const [breakDoneBanner, setBreakDoneBanner] = useState(false);
  const [whitelistFeedback, setWhitelistFeedback] = useState<string | null>(null);

  const autoCompletedSessionIdRef = useRef<string | null>(null);
  const completingRef = useRef(false);
  const cancelResetTimerRef = useRef<number | null>(null);
  const prevActiveFocusRef = useRef<ActiveFocusState | null>(null);
  const manualStopRef = useRef(false);

  // Ambient soundscape state synced with settings & cosmicAudio singleton
  const [soundscapeId, setSoundscapeId] = useState<string>(
    () => cosmicAudio.getCurrentId() || state.settings.soundscapeId || 'deep_space'
  );
  const [soundVolume, setSoundVolume] = useState<number>(
    () => state.settings.soundVolume ?? 0.45
  );
  const [isAudioPlaying, setIsAudioPlaying] = useState<boolean>(() => cosmicAudio.isPlaying());
  const volumeSaveTimerRef = useRef<number | null>(null);

  // Supervision drawer form states
  const [whitelistInput, setWhitelistInput] = useState('');
  const [distractInput, setDistractInput] = useState('');
  const [checklistDraft, setChecklistDraft] = useState<string[]>(() =>
    padChecklistToFour(supervision.checklistItems)
  );
  const [checklistSavedHint, setChecklistSavedHint] = useState(false);
  const [previewBusy, setPreviewBusy] = useState<'break' | 'nudge' | null>(null);
  const lastChecklistSyncRef = useRef<number>(supervision.updatedAt);

  useEffect(() => {
    if (supervision.updatedAt !== lastChecklistSyncRef.current) {
      lastChecklistSyncRef.current = supervision.updatedAt;
      setChecklistDraft(padChecklistToFour(supervision.checklistItems));
    }
  }, [supervision.checklistItems, supervision.updatedAt]);

  // Keep selectedTagId valid if tags sync/update
  useEffect(() => {
    if (activeTags.length > 0 && !activeTags.some((t) => t.id === selectedTagId)) {
      setSelectedTagId(activeTags[0].id);
    }
  }, [activeTags, selectedTagId]);

  // Sync audio state in case top shell bar toggled sound
  useEffect(() => {
    const syncAudioState = () => {
      const playing = cosmicAudio.isPlaying();
      setIsAudioPlaying((prev) => (prev === playing ? prev : playing));
      const curId = cosmicAudio.getCurrentId();
      if (playing && curId) {
        setSoundscapeId((prev) => (prev === curId ? prev : curId));
      }
    };
    syncAudioState();
    const timer = window.setInterval(syncAudioState, 900);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (state.settings.soundscapeId && !cosmicAudio.isPlaying()) {
      setSoundscapeId(state.settings.soundscapeId);
    }
  }, [state.settings.soundscapeId]);

  useEffect(() => {
    if (typeof state.settings.soundVolume === 'number') {
      setSoundVolume(state.settings.soundVolume);
      cosmicAudio.setVolume(state.settings.soundVolume);
    }
  }, [state.settings.soundVolume]);

  // Cleanup timers on unmount (keep ambient audio playing across tab switches)
  useEffect(() => {
    return () => {
      if (cancelResetTimerRef.current !== null) {
        window.clearTimeout(cancelResetTimerRef.current);
      }
      if (volumeSaveTimerRef.current !== null) {
        window.clearTimeout(volumeSaveTimerRef.current);
      }
      if (focusMinSaveTimerRef.current !== null) {
        window.clearTimeout(focusMinSaveTimerRef.current);
      }
    };
  }, []);

  // Continuous requestAnimationFrame loop while running & unpaused;
  // strictly resets visualProgress to 0 when idle (Honest Zero-Idle Progress!)
  useEffect(() => {
    if (!activeFocus) {
      setConfirmCancel(false);
      setLiveSnapshot({ nowMs: Date.now(), visualProgress: 0 });
      return;
    }

    const immediateNow = Date.now();
    const immediateTiming = computeActiveTiming(activeFocus, immediateNow);
    setLiveSnapshot({
      nowMs: immediateNow,
      visualProgress: immediateTiming.progress,
    });

    if (activeFocus.paused) {
      return;
    }

    let rafId = 0;
    let lastDisplaySeconds = immediateTiming.displaySeconds;
    let lastCommittedProgress = immediateTiming.progress;
    let lastReachedZero =
      activeFocus.mode === 'countdown' && immediateTiming.remainingMs <= 0;

    const tick = () => {
      const nowMs = Date.now();
      const timing = computeActiveTiming(activeFocus, nowMs);
      const reachedZero = activeFocus.mode === 'countdown' && timing.remainingMs <= 0;

      if (
        timing.displaySeconds !== lastDisplaySeconds ||
        Math.abs(timing.progress - lastCommittedProgress) >= 0.001 ||
        (reachedZero && !lastReachedZero)
      ) {
        lastDisplaySeconds = timing.displaySeconds;
        lastCommittedProgress = timing.progress;
        lastReachedZero = reachedZero;
        setLiveSnapshot({ nowMs, visualProgress: timing.progress });
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [activeFocus]);

  // Desktop: when Main Process completes a countdown at 00:00 and clears activeFocus
  // (or switches into break phase for Break Reminder), gently fade out ambient audio.
  useEffect(() => {
    const prev = prevActiveFocusRef.current;
    prevActiveFocusRef.current = activeFocus;

    if (isMobile || !prev) {
      manualStopRef.current = false;
      return;
    }

    const prevPhase = prev.phase ?? 'focus';
    const endedNaturally =
      !activeFocus ||
      (prev.sessionId !== activeFocus.sessionId && (activeFocus.phase ?? 'focus') === 'break');

    if (
      endedNaturally &&
      !manualStopRef.current &&
      prev.mode === 'countdown' &&
      prevPhase !== 'break'
    ) {
      const pausedExtra =
        prev.paused && prev.pausedAt ? Math.max(0, Date.now() - prev.pausedAt) : 0;
      const elapsedMs = Math.max(
        0,
        Date.now() - prev.startedAt - prev.accumulatedPausedMs - pausedExtra
      );
      const totalMs = Math.max(1, prev.plannedMinutes) * 60_000;
      if (elapsedMs >= totalMs - 3000 && cosmicAudio.isPlaying()) {
        cosmicAudio.stop();
        setIsAudioPlaying(false);
      }
    }
    manualStopRef.current = false;
  }, [activeFocus, isMobile]);

  const selectedTag = useMemo(
    () => activeTags.find((t) => t.id === selectedTagId) ?? activeTags[0] ?? null,
    [activeTags, selectedTagId]
  );

  const activeTagColor = useMemo(() => {
    if (activeFocus) {
      if (activePhase === 'break') return '#34d399';
      if (activePhase === 'snooze') return '#fbbf24';
      return activeTags.find((t) => t.id === activeFocus.tagId)?.color ?? '#7dd3fc';
    }
    return selectedTag?.color ?? '#7dd3fc';
  }, [activeFocus, activePhase, activeTags, selectedTag]);

  // Today's gentle stats (shown subtly inside the ⌛ drawer)
  const todayStats = useMemo(() => {
    const todayKey = toDateKey(liveSnapshot.nowMs);
    let focusMinutes = 0;
    let sessionsCount = 0;
    let stars = 0;
    for (const s of state.sessions) {
      if (toDateKey(s.startedAt) === todayKey) {
        focusMinutes += Math.max(0, s.actualMinutes);
        sessionsCount += 1;
      }
    }
    for (const st of state.stars) {
      if (toDateKey(st.createdAt) === todayKey) {
        stars += 1;
      }
    }
    return { focusMinutes, sessionsCount, stars };
  }, [state.sessions, state.stars, liveSnapshot.nowMs]);

  // Focus elapsed / remaining / display metrics
  const focusMetrics = useMemo(() => {
    if (!activeFocus) {
      return {
        elapsedMs: 0,
        remainingMs: mode === 'countdown' ? plannedMinutes * 60_000 : 0,
        displaySeconds: mode === 'countdown' ? plannedMinutes * 60 : 0,
        visualProgress: 0,
        canEarlyComplete: false,
      };
    }
    const timing = computeActiveTiming(activeFocus, liveSnapshot.nowMs);
    return {
      elapsedMs: timing.elapsedMs,
      remainingMs: timing.remainingMs,
      displaySeconds: timing.displaySeconds,
      visualProgress: liveSnapshot.visualProgress,
      canEarlyComplete: timing.canEarlyComplete,
    };
  }, [activeFocus, mode, plannedMinutes, liveSnapshot]);

  // Honest Zero-Idle Progress: 0 when idle; quantized smoothly for StarTrailsCanvas exposure plate
  // so StarTrailsCanvas rotates at 60/120fps on GPU compositor without repainting 260 conic gradients every frame.
  const visualProgress = isRunning ? focusMetrics.visualProgress : 0;
  const trailProgress = isRunning ? Math.round(visualProgress * 360) / 360 : 0;

  const { mm, ss } = useMemo(
    () => splitClockDigits(focusMetrics.displaySeconds),
    [focusMetrics.displaySeconds]
  );

  // Live supervision state (Desktop only)
  const liveMonitor = runtime?.liveMonitor ?? null;
  const showLiveMonitorPill =
    !isMobile &&
    Boolean(activeFocus) &&
    activePhase === 'focus' &&
    Boolean(supervision.monitorEnabled);

  const isDistractedAlert = Boolean(
    showLiveMonitorPill && !activeFocus?.paused && liveMonitor?.isDistractedAlert
  );
  const inGraceBuffer = Boolean(
    showLiveMonitorPill &&
      !activeFocus?.paused &&
      !isDistractedAlert &&
      liveMonitor?.inGraceBuffer
  );

  // Shared focus completion handler
  const runCompleteFocus = useCallback(
    async (tagNameHint: string, minutesHint: number) => {
      if (completingRef.current) return;
      completingRef.current = true;
      manualStopRef.current = true;
      setBusyAction(true);
      try {
        const res = await client.completeFocus(true);
        if (res.star) {
          cosmicAudio.playStarBirthChime(Boolean(res.star.isGem));
          onStarBorn?.(res.star);
          setCeremony({
            star: res.star,
            tagName: tagNameHint,
            durationMinutes: res.star.durationMinutes ?? Math.max(1, minutesHint),
          });
        }
      } finally {
        completingRef.current = false;
        setBusyAction(false);
      }
    },
    [client, onStarBorn]
  );

  // Mobile-only auto-completion at 00:00
  // (Desktop Electron Main owns 00:00 so it attaches SessionActivityReport + launches Fullscreen Multi-Monitor Break Takeover)
  useEffect(() => {
    if (!isMobile) return;
    if (!activeFocus || activeFocus.paused || activeFocus.mode !== 'countdown') return;
    if (focusMetrics.remainingMs > 0) return;
    if (autoCompletedSessionIdRef.current === activeFocus.sessionId) return;

    autoCompletedSessionIdRef.current = activeFocus.sessionId;
    if ((activeFocus.phase ?? 'focus') === 'break') {
      void (async () => {
        setBusyAction(true);
        try {
          await client.completeFocus(true);
          cosmicAudio.playStarBirthChime(false);
          setBreakDoneBanner(true);
        } finally {
          setBusyAction(false);
        }
      })();
      return;
    }

    void runCompleteFocus(activeFocus.tagName, activeFocus.plannedMinutes);
  }, [activeFocus, client, focusMetrics.remainingMs, isMobile, runCompleteFocus]);

  // Preset & duration handlers
  const handleSelectRhythmPreset = useCallback(
    (preset: RhythmPreset) => {
      setMode('countdown');
      setPlannedMinutes(preset.focus);
      if (focusMinSaveTimerRef.current !== null) {
        window.clearTimeout(focusMinSaveTimerRef.current);
      }
      void client.updateSupervision({
        focusMinutes: preset.focus,
        breakMinutes: preset.breakMins,
      });
    },
    [client]
  );

  const handleSliderChange = useCallback(
    (nextMins: number) => {
      const clamped = clampInt(nextMins, 5, 120);
      setPlannedMinutes(clamped);
      if (focusMinSaveTimerRef.current !== null) {
        window.clearTimeout(focusMinSaveTimerRef.current);
      }
      focusMinSaveTimerRef.current = window.setTimeout(() => {
        void client.updateSupervision({ focusMinutes: clamped });
      }, 360);
    },
    [client]
  );

  const handleStartFocus = useCallback(async () => {
    if (busyAction || activeFocus) return;
    setBusyAction(true);
    setActiveOverlay('none');
    setCeremony(null);
    setBreakDoneBanner(false);
    try {
      const tagId = selectedTag?.id ?? 'tag-study';
      const tagName = selectedTag?.name ?? '深度自学';
      await client.startFocus({
        mode,
        plannedMinutes: mode === 'countdown' ? plannedMinutes : 0,
        tagId,
        tagName,
        phase: 'focus',
      });
    } finally {
      setBusyAction(false);
    }
  }, [activeFocus, busyAction, client, mode, plannedMinutes, selectedTag]);

  const handleStartQuickBreak = useCallback(async () => {
    if (busyAction || activeFocus) return;
    setBusyAction(true);
    setActiveOverlay('none');
    setCeremony(null);
    setBreakDoneBanner(false);
    try {
      await client.startFocus({
        mode: 'countdown',
        plannedMinutes: clampInt(supervision.breakMinutes || 5, 1, 30),
        tagId: 'break-eye-care',
        tagName: '护眼小憩',
        phase: 'break',
      });
    } finally {
      setBusyAction(false);
    }
  }, [activeFocus, busyAction, client, supervision.breakMinutes]);

  const handleTogglePause = useCallback(async () => {
    if (busyAction || !activeFocus) return;
    setBusyAction(true);
    try {
      await client.togglePauseFocus();
    } finally {
      setBusyAction(false);
    }
  }, [activeFocus, busyAction, client]);

  const handleEarlyComplete = useCallback(async () => {
    if (!activeFocus || !focusMetrics.canEarlyComplete) return;
    autoCompletedSessionIdRef.current = activeFocus.sessionId;
    const elapsedMins = Math.max(1, Math.round(focusMetrics.elapsedMs / 60_000));
    await runCompleteFocus(activeFocus.tagName, elapsedMins);
  }, [activeFocus, focusMetrics.canEarlyComplete, focusMetrics.elapsedMs, runCompleteFocus]);

  const handleEndBreak = useCallback(async () => {
    if (!activeFocus || busyAction) return;
    manualStopRef.current = true;
    setBusyAction(true);
    try {
      await client.cancelFocus();
    } finally {
      setBusyAction(false);
    }
  }, [activeFocus, busyAction, client]);

  const handleCancelFocus = useCallback(async () => {
    if (!activeFocus || busyAction) return;
    if (!confirmCancel) {
      setConfirmCancel(true);
      if (cancelResetTimerRef.current !== null) {
        window.clearTimeout(cancelResetTimerRef.current);
      }
      cancelResetTimerRef.current = window.setTimeout(() => {
        setConfirmCancel(false);
      }, 3200);
      return;
    }

    manualStopRef.current = true;
    setBusyAction(true);
    setConfirmCancel(false);
    try {
      await client.cancelFocus();
    } finally {
      setBusyAction(false);
    }
  }, [activeFocus, busyAction, client, confirmCancel]);

  const handleCreateTag = useCallback(async () => {
    const trimmed = newTagName.trim();
    if (!trimmed || savingTag) return;
    setSavingTag(true);
    try {
      const updated = await client.upsertTag({
        name: trimmed,
        color: newTagColor,
        icon: 'Sparkles',
      });
      const created = updated.tags
        .filter((t) => !t.deleted && t.name === trimmed)
        .sort((a, b) => b.updatedAt - a.updatedAt)[0];
      if (created) {
        setSelectedTagId(created.id);
      }
      setNewTagName('');
      setShowNewTag(false);
    } finally {
      setSavingTag(false);
    }
  }, [client, newTagColor, newTagName, savingTag]);

  // Quick whitelist from live distracted pill
  const handleQuickWhitelistCurrent = useCallback(async () => {
    const rawLabel = liveMonitor?.currentLabel?.trim() ?? '';
    const token = deriveWhitelistTokenFromLabel(rawLabel);
    if (!token) return;
    await client.addWhitelistRule(token);
    setWhitelistFeedback(`已将「${token}」加入学习白名单`);
    window.setTimeout(() => {
      setWhitelistFeedback((curr) => (curr?.includes(token) ? null : curr));
    }, 3000);
  }, [client, liveMonitor?.currentLabel]);

  // Ambient soundscape controls
  const handleToggleAudio = useCallback(() => {
    if (isAudioPlaying) {
      cosmicAudio.stop();
      setIsAudioPlaying(false);
    } else {
      cosmicAudio.start(soundscapeId, soundVolume);
      setIsAudioPlaying(true);
    }
  }, [isAudioPlaying, soundVolume, soundscapeId]);

  const handleSelectSoundscape = useCallback(
    (id: string) => {
      if (soundscapeId === id && isAudioPlaying) {
        cosmicAudio.stop();
        setIsAudioPlaying(false);
        return;
      }
      setSoundscapeId(id);
      cosmicAudio.start(id, soundVolume);
      setIsAudioPlaying(true);
      void client.updateSettings({ soundscapeId: id });
    },
    [client, isAudioPlaying, soundVolume, soundscapeId]
  );

  const handleVolumeChange = useCallback(
    (nextVol: number) => {
      const clamped = Math.max(0, Math.min(1, nextVol));
      setSoundVolume(clamped);
      cosmicAudio.setVolume(clamped);

      if (volumeSaveTimerRef.current !== null) {
        window.clearTimeout(volumeSaveTimerRef.current);
      }
      volumeSaveTimerRef.current = window.setTimeout(() => {
        void client.updateSettings({ soundVolume: Number(clamped.toFixed(2)) });
      }, 240);
    },
    [client]
  );

  // Supervision drawer actions
  const patchSupervision = useCallback(
    (patch: Partial<SupervisionSettings>) => {
      void client.updateSupervision(patch);
    },
    [client]
  );

  const handleAddWhitelistInput = useCallback(async () => {
    const clean = whitelistInput.trim();
    if (!clean) return;
    setWhitelistInput('');
    await client.addWhitelistRule(clean);
  }, [client, whitelistInput]);

  const handleAddDistractInput = useCallback(async () => {
    const clean = distractInput.trim();
    if (!clean) return;
    setDistractInput('');
    await client.addDistractRule(clean);
  }, [client, distractInput]);

  const handleSaveChecklist = useCallback(
    async (items: string[]) => {
      const normalized = items.map((s) => s.trim()).filter(Boolean);
      const finalItems = normalized.length > 0 ? normalized : [...DEFAULT_CHECKLIST_ITEMS];
      await client.updateSupervision({ checklistItems: finalItems });
      setChecklistSavedHint(true);
      window.setTimeout(() => setChecklistSavedHint(false), 1800);
    },
    [client]
  );

  const handleResetChecklist = useCallback(async () => {
    const defaults = [...DEFAULT_CHECKLIST_ITEMS];
    setChecklistDraft(defaults);
    await client.updateSupervision({ checklistItems: defaults });
    setChecklistSavedHint(true);
    window.setTimeout(() => setChecklistSavedHint(false), 1800);
  }, [client]);

  const handlePreviewBreak = useCallback(async () => {
    setPreviewBusy('break');
    try {
      await client.previewBreakReminder();
    } finally {
      window.setTimeout(() => setPreviewBusy(null), 500);
    }
  }, [client]);

  const handlePreviewNudge = useCallback(async () => {
    setPreviewBusy('nudge');
    try {
      await client.previewNudge();
    } finally {
      window.setTimeout(() => setPreviewBusy(null), 500);
    }
  }, [client]);

  const toggleOverlay = useCallback((panel: Exclude<OverlayPanel, 'none'>) => {
    setActiveOverlay((cur) => (cur === panel ? 'none' : panel));
  }, []);

  const activeSoundscapeDef =
    SOUNDSCAPES.find((s) => s.id === soundscapeId) ?? SOUNDSCAPES[0];

  const ceremonyConstellation = ceremony
    ? CONSTELLATIONS.find((c) => c.id === ceremony.star.constellationId)
    : undefined;
  const ceremonyNode =
    ceremony && ceremonyConstellation && ceremony.star.constellationNodeIndex >= 0
      ? ceremonyConstellation.nodes[ceremony.star.constellationNodeIndex]
      : undefined;
  const ceremonyGemDef = ceremony?.star.isGem
    ? getGemVariantDef(ceremony.star.gemVariant)
    : undefined;

  const isGemEligible = activeFocus
    ? activePhase !== 'break' &&
      (activeFocus.mode === 'countdown'
        ? activeFocus.plannedMinutes >= 45
        : focusMetrics.elapsedMs >= 45 * 60_000)
    : mode === 'countdown' && plannedMinutes >= 45;

  const checklistIsDirty = useMemo(() => {
    const saved = padChecklistToFour(supervision.checklistItems);
    return checklistDraft.some((item, idx) => item.trim() !== saved[idx].trim());
  }, [checklistDraft, supervision.checklistItems]);

  const clockGradientClass = useMemo(() => {
    if (isRunning && activePhase === 'break') {
      return 'from-white via-[#dcfff1] to-[#84efcb]';
    }
    if (isRunning && activePhase === 'snooze') {
      return 'from-white via-[#fff4d6] to-[#ffc583]';
    }
    if (isDistractedAlert) {
      return 'from-white via-[#ffe4ec] to-[#fda4af]';
    }
    return 'from-white via-[#e6f0ff] to-[#a9c8ff]';
  }, [activePhase, isDistractedAlert, isRunning]);

  return (
    <div
      className={`relative w-full min-h-full flex flex-col justify-between overflow-x-hidden ${
        isMobile ? 'px-4 pt-2 pb-6' : 'px-6 sm:px-9 pt-2 pb-6'
      }`}
    >
      <style>{`
        @keyframes clockDotPulse {
          0%, 100% { opacity: 0.42; transform: scale(0.88); }
          50% { opacity: 1; transform: scale(1.12); }
        }
        @keyframes soundBarBounce {
          0%, 100% { transform: scaleY(0.28); }
          50% { transform: scaleY(1); }
        }
        @keyframes popoverRise {
          0% { opacity: 0; transform: translateY(10px) scale(0.985); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        .aurora-slider {
          -webkit-appearance: none;
          appearance: none;
          height: 5px;
          border-radius: 999px;
          outline: none;
        }
        .aurora-slider::-webkit-slider-thumb {
          -webkit-appearance: none;
          appearance: none;
          width: 17px;
          height: 17px;
          border-radius: 999px;
          background: linear-gradient(180deg, #ffffff 0%, #dbeafe 100%);
          border: 2px solid rgba(125, 211, 252, 0.95);
          box-shadow: 0 2px 12px rgba(56, 189, 248, 0.55), inset 0 1px 0 #ffffff;
          cursor: pointer;
          transition: transform 0.15s ease;
        }
        .aurora-slider::-webkit-slider-thumb:hover {
          transform: scale(1.16);
        }
      `}</style>

      {/* Circumpolar Polaris Star-Trails Layer — feathers smoothly above the aurora mirror lake */}
      <div
        aria-hidden="true"
        className={`pointer-events-none fixed inset-0 z-0 transition-opacity duration-700 ${
          isRunning ? 'opacity-100' : 'opacity-25'
        }`}
        style={{
          WebkitMaskImage: isRunning
            ? 'linear-gradient(to bottom, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.88) 54%, rgba(0,0,0,0.34) 74%, transparent 92%)'
            : 'linear-gradient(to bottom, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.32) 40%, transparent 66%)',
          maskImage: isRunning
            ? 'linear-gradient(to bottom, rgba(0,0,0,0.96) 0%, rgba(0,0,0,0.88) 54%, rgba(0,0,0,0.34) 74%, transparent 92%)'
            : 'linear-gradient(to bottom, rgba(0,0,0,0.72) 0%, rgba(0,0,0,0.32) 40%, transparent 66%)',
        }}
      >
        <StarTrailsCanvas
          running={isRunning}
          paused={isPaused}
          progress={trailProgress}
          phase={activePhase}
          theme={theme}
          className="pointer-events-none fixed inset-0 z-0 opacity-90"
        />
      </div>

      {/* ================================================================= */}
      {/* TOP CORNER MINIMAL FROSTED GLASS CIRCLE BUTTONS (⌛ & 🎵)          */}
      {/* ================================================================= */}
      <div className="relative z-20 flex items-center justify-between w-full max-w-6xl mx-auto">
        {/* Top-Left: Timer Mode & Pomodoro Supervision Settings Drawer Trigger */}
        <button
          type="button"
          onClick={() => toggleOverlay('supervision')}
          aria-label="番茄监督与护眼护航设置"
          aria-expanded={activeOverlay === 'supervision'}
          title="番茄监督与护眼护航"
          className={`relative w-11 h-11 rounded-full flex items-center justify-center transition cursor-pointer ${
            activeOverlay === 'supervision'
              ? 'liquid-pill-active'
              : 'liquid-pill text-white/90 hover:text-white'
          }`}
        >
          <Hourglass className="w-[18px] h-[18px]" />
          {supervision.monitorEnabled && (
            <span
              className={`absolute top-1.5 right-1.5 w-2 h-2 rounded-full ring-2 ring-[#10265c]/70 ${
                isDistractedAlert
                  ? 'bg-rose-400 animate-ping'
                  : inGraceBuffer
                    ? 'bg-amber-300 animate-pulse'
                    : isRunning && !isPaused
                      ? 'bg-emerald-300 animate-pulse'
                      : 'bg-emerald-300/90'
              }`}
            />
          )}
        </button>

        {/* Center Top Whisper — Visible ONLY While Running (keeps idle sky 100% pure!) */}
        <div className="flex items-center justify-center min-h-[28px]">
          {isRunning && (
            <div
              className={`liquid-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-[11.5px] font-medium ${
                activePhase === 'break'
                  ? 'text-emerald-100 border-emerald-200/45'
                  : activePhase === 'snooze'
                    ? 'text-amber-100 border-amber-200/45'
                    : isDistractedAlert
                      ? 'text-rose-100 border-rose-200/55'
                      : 'text-white/95'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  isPaused
                    ? 'bg-amber-200'
                    : activePhase === 'break'
                      ? 'bg-emerald-300 animate-pulse'
                      : activePhase === 'snooze'
                        ? 'bg-amber-300 animate-pulse'
                        : isDistractedAlert
                          ? 'bg-rose-300 animate-ping'
                          : 'bg-sky-200 animate-pulse'
                }`}
              />
              <span>
                {activePhase === 'break'
                  ? '护眼小憩中'
                  : activePhase === 'snooze'
                    ? '延后收尾冲刺'
                    : activeFocus?.mode === 'countdown'
                      ? '番茄倒计时'
                      : '心流正计时'}
              </span>
              {isPaused && <span className="text-amber-100/90">· 已暂停</span>}
            </div>
          )}
        </div>

        {/* Top-Right: 6-Track Ambient Soundscapes Drawer Trigger */}
        <button
          type="button"
          onClick={() => toggleOverlay('sound')}
          aria-label="星空环境白噪音"
          aria-expanded={activeOverlay === 'sound'}
          title={
            isAudioPlaying
              ? `星空环境音 · 正在播放 ${activeSoundscapeDef.name}`
              : '星空环境白噪音'
          }
          className={`relative w-11 h-11 rounded-full flex items-center justify-center transition cursor-pointer ${
            activeOverlay === 'sound'
              ? 'liquid-pill-active'
              : 'liquid-pill text-white/90 hover:text-white'
          }`}
        >
          {isAudioPlaying ? (
            <span className="inline-flex items-end gap-[3px] h-4" aria-hidden="true">
              {[0, 1, 2].map((bar) => (
                <span
                  key={bar}
                  className="w-[2.5px] h-full rounded-full origin-bottom"
                  style={{
                    backgroundColor:
                      activeOverlay === 'sound' ? '#142e62' : activeSoundscapeDef.accent,
                    animation: `soundBarBounce ${0.72 + bar * 0.16}s ease-in-out ${
                      bar * 0.13
                    }s infinite`,
                  }}
                />
              ))}
            </span>
          ) : (
            <Music className="w-[18px] h-[18px]" />
          )}
        </button>
      </div>

      {/* ================================================================= */}
      {/* CENTERPIECE — OPEN SKY GIANT STACKED EDITORIAL CLOCK STAGE        */}
      {/* ================================================================= */}
      <div className="relative z-10 flex-1 flex flex-col items-center justify-center py-4 sm:py-6">
        {/* Inline Focus Complete Star Ceremony Card */}
        {ceremony && !isRunning && (
          <div
            className="w-full max-w-md mb-6 rounded-[28px] liquid-glass-strong p-4 sm:p-5 overflow-hidden relative"
            style={{ animation: 'popoverRise 0.36s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
          >
            <div
              className="pointer-events-none absolute -right-10 -top-10 w-40 h-40 rounded-full blur-3xl opacity-45"
              style={{ backgroundColor: ceremony.star.colorHex }}
            />
            <div className="relative flex items-start gap-3.5">
              <div
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-white/30 bg-white/15 shadow-inner"
                style={{ boxShadow: `0 0 24px ${ceremony.star.colorHex}66` }}
              >
                {ceremony.star.isGem ? (
                  <Gem className="w-5 h-5" style={{ color: ceremony.star.colorHex }} />
                ) : (
                  <Star className="w-5 h-5 fill-amber-100 text-amber-100" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-sm font-semibold text-white">
                    {ceremony.star.isGem
                      ? `稀有宝石星诞生 · ${ceremonyGemDef?.name ?? '星晶'}`
                      : '专注完成 · 已点亮一颗新星'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCeremony(null)}
                    aria-label="关闭"
                    className="rounded-full p-1 text-white/70 hover:bg-white/15 hover:text-white transition cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-xs text-sky-100/95 mb-1.5">
                  <span>
                    {ceremony.tagName} · {ceremony.durationMinutes} 分钟
                  </span>
                  <span className="text-white/45">·</span>
                  <span>
                    {ceremonyConstellation
                      ? `${ceremonyConstellation.name}${
                          ceremonyNode ? ` · ${ceremonyNode.name}` : ''
                        }`
                      : '深空星域'}
                  </span>
                </div>
                <p className="text-xs leading-relaxed text-white/85 mb-3">
                  “{ceremony.star.poeticNote}”
                </p>
                <button
                  type="button"
                  onClick={() => setCeremony(null)}
                  className="liquid-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-white hover:bg-white/25 transition cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-200" />
                  <span>收进星空</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Mobile Break Completed Gentle Banner */}
        {breakDoneBanner && !isRunning && (
          <div className="w-full max-w-md mb-5 rounded-full liquid-pill border-emerald-200/45 bg-emerald-400/20 px-4 py-2 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-emerald-50">
              <Coffee className="w-4 h-4 text-emerald-200 shrink-0" />
              <span>护眼小憩已完成，随时开启下一轮专注。</span>
            </div>
            <button
              type="button"
              onClick={() => setBreakDoneBanner(false)}
              aria-label="关闭提示"
              className="p-1 text-emerald-100/80 hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

        {/* Giant Stacked Editorial Gradient Numerals (MM / • • / SS) Floating Over Open Sky */}
        <div
          onClick={!isRunning ? () => toggleOverlay('duration') : undefined}
          role={!isRunning ? 'button' : undefined}
          tabIndex={!isRunning ? 0 : undefined}
          onKeyDown={
            !isRunning
              ? (e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggleOverlay('duration');
                  }
                }
              : undefined
          }
          aria-label={
            !isRunning
              ? `当前设定 ${mm} 分 ${ss} 秒，点击修改时间`
              : `专注计时 ${mm} 分 ${ss} 秒`
          }
          className={`flex flex-col items-center select-none ${
            !isRunning ? 'cursor-pointer group' : ''
          }`}
        >
          <span
            className={`text-[88px] sm:text-[112px] font-bold leading-[0.88] tracking-tight tabular-nums bg-gradient-to-b ${clockGradientClass} bg-clip-text text-transparent drop-shadow-[0_10px_28px_rgba(14,36,102,0.35)] transition-transform duration-300 ${
              !isRunning ? 'group-hover:scale-[1.015]' : ''
            }`}
          >
            {mm}
          </span>

          {/* Two Delicate Luminous Separator Dots (• •) */}
          <div className="flex items-center justify-center gap-4 my-2.5 sm:my-3" aria-hidden="true">
            {[0, 1].map((dot) => (
              <span
                key={dot}
                className={`w-2 h-2 sm:w-2.5 sm:h-2.5 rounded-full bg-white/95 shadow-[0_0_14px_rgba(230,240,255,0.95)] ${
                  isDistractedAlert
                    ? 'bg-rose-200 shadow-[0_0_14px_rgba(253,164,175,0.95)]'
                    : activePhase === 'break' && isRunning
                      ? 'bg-emerald-100 shadow-[0_0_14px_rgba(167,243,208,0.95)]'
                      : ''
                }`}
                style={{
                  animation:
                    isRunning && !isPaused
                      ? `clockDotPulse 2.2s ease-in-out ${dot * 0.35}s infinite`
                      : 'none',
                  opacity: isPaused ? 0.45 : 0.92,
                }}
              />
            ))}
          </div>

          <span
            className={`text-[88px] sm:text-[112px] font-bold leading-[0.88] tracking-tight tabular-nums bg-gradient-to-b ${clockGradientClass} bg-clip-text text-transparent drop-shadow-[0_10px_28px_rgba(14,36,102,0.35)] transition-transform duration-300 ${
              !isRunning ? 'group-hover:scale-[1.015]' : ''
            }`}
          >
            {ss}
          </span>
        </div>

        {/* Directly Beneath Giant Clock: Idle Controls OR Running Status + Supervision Pill */}
        <div className="mt-5 sm:mt-6 flex flex-col items-center gap-2.5 max-w-md w-full">
          {!isRunning ? (
            <>
              {/* Clickable "点击修改时间" Frosted Pill */}
              <button
                type="button"
                onClick={() => toggleOverlay('duration')}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition cursor-pointer inline-flex items-center gap-1.5 ${
                  activeOverlay === 'duration'
                    ? 'liquid-pill-active font-semibold'
                    : 'liquid-pill text-white/90 hover:text-white'
                }`}
              >
                <span>
                  {mode === 'countdown' ? '点击修改时间' : '心流正计时 · 点击切换'}
                </span>
                {isGemEligible && (
                  <Gem
                    className={`w-3 h-3 ${
                      activeOverlay === 'duration' ? 'text-indigo-600' : 'text-violet-200'
                    }`}
                  />
                )}
              </button>

              {/* Tag Selector Pill: ● {selectedTag.name} */}
              <button
                type="button"
                onClick={() => toggleOverlay('tags')}
                className={`rounded-full px-4 py-1.5 text-xs font-medium transition cursor-pointer inline-flex items-center gap-2 ${
                  activeOverlay === 'tags'
                    ? 'liquid-pill-active font-semibold'
                    : 'liquid-pill text-white/95 hover:text-white'
                }`}
              >
                <span
                  className="w-2 h-2 rounded-full shrink-0"
                  style={{
                    backgroundColor: activeTagColor,
                    boxShadow: `0 0 8px ${activeTagColor}`,
                  }}
                />
                <span>{selectedTag?.name ?? '深度自学'}</span>
              </button>
            </>
          ) : (
            <>
              {/* Active Tag & Subtle Progress Whisper */}
              <div className="flex items-center justify-center flex-wrap gap-2">
                <div className="liquid-pill inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-medium text-white/95">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: activeTagColor,
                      boxShadow: `0 0 8px ${activeTagColor}`,
                    }}
                  />
                  <span>
                    {activePhase === 'break' ? '护眼小憩' : activeFocus?.tagName ?? '专注中'}
                  </span>
                </div>

                {activeFocus?.mode === 'countdown' && (
                  <span className="text-xs text-white/80 tabular-nums drop-shadow-[0_1px_6px_rgba(8,22,64,0.55)]">
                    {!isMobile && focusMetrics.remainingMs <= 0
                      ? activePhase === 'break'
                        ? '小憩即将结束…'
                        : '正在生成专注报告…'
                      : `${Math.round(visualProgress * 100)}%`}
                  </span>
                )}
              </div>

              {/* Subtle Break Hint */}
              {activePhase === 'break' && (
                <p className="text-xs text-emerald-100/90 text-center drop-shadow-[0_1px_6px_rgba(6,28,44,0.55)]">
                  远眺窗外 · 喝口温水 · 放松双肩
                </p>
              )}

              {/* Crisp Live Local Screen Supervision Pill (Desktop with monitorEnabled) */}
              {showLiveMonitorPill && (
                <div className="w-full flex flex-col items-center gap-1.5 mt-1">
                  {isPaused ? (
                    <div className="liquid-pill inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs text-white/85">
                      <Shield className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                      <span>本地监督同步暂休</span>
                    </div>
                  ) : isDistractedAlert && liveMonitor ? (
                    <div className="liquid-glass inline-flex flex-wrap items-center justify-center gap-2 rounded-full border-rose-300/60 bg-rose-500/25 px-4 py-1.5 shadow-[0_8px_28px_rgba(244,63,94,0.28)] max-w-full">
                      <div className="inline-flex items-center gap-1.5 min-w-0">
                        <ShieldAlert className="w-3.5 h-3.5 text-rose-200 shrink-0 animate-pulse" />
                        <span className="text-xs font-medium text-rose-50 truncate max-w-[210px] sm:max-w-[260px]">
                          已偏离 · {liveMonitor.currentLabel || '非学习窗口'}{' '}
                          <span className="tabular-nums">{liveMonitor.streakSeconds}s</span>
                        </span>
                      </div>
                      {liveMonitor.currentLabel.trim() && (
                        <button
                          type="button"
                          onClick={() => void handleQuickWhitelistCurrent()}
                          className="shrink-0 rounded-full border border-white/45 bg-white/20 hover:bg-white/32 px-2.5 py-0.5 text-[11px] font-semibold text-white transition cursor-pointer"
                        >
                          加白名单
                        </button>
                      )}
                    </div>
                  ) : inGraceBuffer && liveMonitor ? (
                    <div className="liquid-glass inline-flex flex-col items-center gap-1 rounded-2xl border-amber-200/50 bg-amber-400/20 px-4 py-1.5 max-w-full">
                      <div className="inline-flex items-center gap-1.5 text-xs font-medium text-amber-50">
                        <Eye className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                        <span className="truncate max-w-[240px] sm:max-w-[300px]">
                          宽容缓冲 · {liveMonitor.currentLabel || '检测中'}{' '}
                          <span className="tabular-nums">
                            {liveMonitor.streakSeconds}/{liveMonitor.graceSeconds}s
                          </span>
                        </span>
                      </div>
                      <div className="h-1 w-40 rounded-full bg-white/20 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber-200 to-rose-300 transition-all duration-300"
                          style={{
                            width: `${Math.min(
                              100,
                              Math.round(
                                (liveMonitor.streakSeconds /
                                  Math.max(1, liveMonitor.graceSeconds)) *
                                  100
                              )
                            )}%`,
                          }}
                        />
                      </div>
                    </div>
                  ) : liveMonitor?.active && liveMonitor.category === 'focused' ? (
                    <div className="liquid-pill inline-flex items-center gap-1.5 rounded-full border-emerald-200/45 bg-emerald-400/18 px-4 py-1.5 text-xs font-medium text-emerald-50 max-w-full">
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                      <span className="truncate max-w-[260px]">
                        认真学习中 · {liveMonitor.currentLabel || '学习窗口'}
                      </span>
                    </div>
                  ) : liveMonitor?.active && liveMonitor.category === 'neutral' ? (
                    <div className="liquid-pill inline-flex items-center gap-1.5 rounded-full border-sky-200/40 bg-sky-400/16 px-4 py-1.5 text-xs text-sky-50 max-w-full">
                      <Shield className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                      <span className="truncate max-w-[260px]">
                        中性窗口 · {liveMonitor.currentLabel || '常规窗口'}
                      </span>
                    </div>
                  ) : (
                    <div className="liquid-pill inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs text-white/85">
                      <ShieldCheck className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                      <span>本地监督守护中</span>
                    </div>
                  )}

                  {whitelistFeedback && (
                    <div className="text-[11px] text-emerald-100 bg-emerald-500/25 border border-emerald-200/40 rounded-full px-3 py-0.5">
                      {whitelistFeedback}
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* ================================================================= */}
      {/* LOWER CENTER OVER MIRROR LAKE — PRIMARY CTA / MINIMAL CONTROLS    */}
      {/* ================================================================= */}
      <div className="relative z-10 flex flex-col items-center justify-end pb-2 sm:pb-3">
        {!isRunning ? (
          <button
            type="button"
            onClick={() => void handleStartFocus()}
            disabled={busyAction}
            className="liquid-glass-strong group rounded-full px-10 py-3.5 text-[15px] sm:text-base font-semibold tracking-wider text-white ring-1 ring-white/45 hover:ring-white/75 shadow-[0_14px_40px_rgba(10,32,96,0.42)] transition-all inline-flex items-center justify-center gap-2.5 cursor-pointer disabled:opacity-50"
          >
            <Play className="w-4 h-4 fill-white text-white transition-transform group-hover:scale-110" />
            <span>开始专注</span>
          </button>
        ) : activePhase === 'break' ? (
          <div className="flex items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => void handleTogglePause()}
              disabled={busyAction}
              className="liquid-pill inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-white hover:bg-white/25 transition cursor-pointer disabled:opacity-50"
            >
              {isPaused ? (
                <>
                  <Play className="w-4 h-4 fill-current" />
                  <span>继续小憩</span>
                </>
              ) : (
                <>
                  <Pause className="w-4 h-4" />
                  <span>暂停小憩</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => void handleEndBreak()}
              disabled={busyAction}
              className="liquid-pill-active inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition hover:brightness-105 cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>结束小憩</span>
            </button>
          </div>
        ) : (
          <div className="flex flex-col items-center gap-2.5">
            <div className="flex items-center justify-center flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void handleTogglePause()}
                disabled={busyAction}
                className="liquid-pill inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-medium text-white hover:bg-white/25 transition cursor-pointer disabled:opacity-50"
              >
                {isPaused ? (
                  <>
                    <Play className="w-4 h-4 fill-current" />
                    <span>继续</span>
                  </>
                ) : (
                  <>
                    <Pause className="w-4 h-4" />
                    <span>暂停</span>
                  </>
                )}
              </button>

              <button
                type="button"
                onClick={() => void handleEarlyComplete()}
                disabled={!focusMetrics.canEarlyComplete || busyAction}
                title={
                  focusMetrics.canEarlyComplete
                    ? '结束本次专注并点亮星辰'
                    : '专注满 1 分钟后可提前完成并点星'
                }
                className={`inline-flex items-center justify-center gap-2 rounded-full px-6 py-3 text-sm font-semibold transition ${
                  focusMetrics.canEarlyComplete
                    ? 'starry-cta text-white cursor-pointer'
                    : 'liquid-pill opacity-50 text-white/70 cursor-not-allowed'
                }`}
              >
                <Star className="w-4 h-4 text-amber-100" />
                <span>
                  {activeFocus?.mode === 'countup'
                    ? '完成并点星'
                    : focusMetrics.canEarlyComplete
                      ? '提前完成并点星'
                      : '满 1 分钟可点星'}
                </span>
              </button>
            </div>

            <button
              type="button"
              onClick={() => void handleCancelFocus()}
              disabled={busyAction}
              className={`rounded-full px-4 py-1 text-xs transition cursor-pointer ${
                confirmCancel
                  ? 'liquid-pill border-amber-200/55 bg-amber-400/24 text-amber-50 font-medium'
                  : 'text-white/65 hover:text-white/95 drop-shadow-[0_1px_4px_rgba(6,18,54,0.55)]'
              }`}
            >
              {confirmCancel ? '再次点击确认放弃（不计入星空）' : '放弃'}
            </button>
          </div>
        )}
      </div>

      {/* ================================================================= */}
      {/* CLICK-OUTSIDE SCRIM FOR FLOATING POPOVERS & DRAWERS               */}
      {/* ================================================================= */}
      {activeOverlay !== 'none' && (
        <div
          aria-hidden="true"
          onClick={() => setActiveOverlay('none')}
          className="fixed inset-0 z-30 bg-[#050e2b]/20"
        />
      )}

      {/* ================================================================= */}
      {/* POPOVER A: DURATION PICKER ("点击修改时间")                        */}
      {/* ================================================================= */}
      {activeOverlay === 'duration' && !isRunning && (
        <div
          role="dialog"
          aria-label="修改专注时间"
          className="fixed left-1/2 -translate-x-1/2 bottom-24 z-40 w-[min(430px,calc(100vw-2rem))] max-h-[calc(100vh-10.5rem)] overflow-y-auto liquid-glass-strong rounded-[30px] p-5 flex flex-col gap-4"
          style={{ animation: 'popoverRise 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-white">设定专注节奏</h3>
              <p className="text-[11px] text-white/65 mt-0.5">
                单次专注 ≥ 45 分钟必得稀有宝石星
              </p>
            </div>
            <button
              type="button"
              onClick={() => setActiveOverlay('none')}
              aria-label="关闭"
              className="w-8 h-8 rounded-full liquid-pill text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* 倒计时 / 正计时 Mode Switch */}
          <div className="liquid-pill inline-grid grid-cols-2 rounded-full p-1 gap-1">
            <button
              type="button"
              onClick={() => setMode('countdown')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition cursor-pointer ${
                mode === 'countdown'
                  ? 'liquid-pill-active font-semibold'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Timer className="w-3.5 h-3.5" />
              <span>倒计时</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('countup')}
              className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition cursor-pointer ${
                mode === 'countup'
                  ? 'liquid-pill-active font-semibold'
                  : 'text-white/85 hover:text-white hover:bg-white/10'
              }`}
            >
              <Orbit className="w-3.5 h-3.5" />
              <span>正计时</span>
            </button>
          </div>

          {mode === 'countdown' ? (
            <>
              {/* Rhythm Preset Chips */}
              <div className="flex flex-wrap items-center gap-2">
                {RHYTHM_PRESETS.map((preset) => {
                  const selected =
                    plannedMinutes === preset.focus &&
                    supervision.breakMinutes === preset.breakMins;
                  return (
                    <button
                      key={preset.label}
                      type="button"
                      onClick={() => handleSelectRhythmPreset(preset)}
                      className={`inline-flex items-center gap-1 rounded-full px-3.5 py-1.5 text-xs transition cursor-pointer tabular-nums ${
                        selected
                          ? 'liquid-pill-active font-semibold'
                          : 'liquid-pill text-white/90 hover:text-white'
                      }`}
                    >
                      <span>{preset.label}</span>
                      {preset.focus >= 45 && (
                        <Gem
                          className={`w-3 h-3 ${
                            selected ? 'text-indigo-600' : 'text-violet-200'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Smooth 5..120 Min Slider */}
              <div className="rounded-2xl border border-white/16 bg-white/[0.06] px-4 py-3">
                <div className="flex items-center justify-between text-xs mb-2.5">
                  <span className="text-white/75">自定义时长</span>
                  <span className="font-semibold text-white tabular-nums">
                    {plannedMinutes} 分钟专注 · {supervision.breakMinutes} 分钟护眼
                  </span>
                </div>
                <input
                  type="range"
                  min={5}
                  max={120}
                  step={1}
                  value={plannedMinutes}
                  onPointerDown={() => {
                    draggingSliderRef.current = true;
                  }}
                  onPointerUp={() => {
                    draggingSliderRef.current = false;
                  }}
                  onPointerCancel={() => {
                    draggingSliderRef.current = false;
                  }}
                  onChange={(e) => handleSliderChange(Number(e.target.value))}
                  aria-label="专注时长（分钟）"
                  className="aurora-slider w-full cursor-pointer"
                  style={{
                    background: `linear-gradient(to right, #bae6fd 0%, #c4b5fd ${
                      ((plannedMinutes - 5) / 115) * 100
                    }%, rgba(255, 255, 255, 0.22) ${
                      ((plannedMinutes - 5) / 115) * 100
                    }%, rgba(255, 255, 255, 0.22) 100%)`,
                  }}
                />
                <div className="flex items-center justify-between text-[10.5px] text-white/55 mt-1.5 tabular-nums">
                  <span>5 分钟</span>
                  <span>45 分钟</span>
                  <span>120 分钟</span>
                </div>
              </div>
            </>
          ) : (
            <div className="rounded-2xl border border-white/16 bg-white/[0.06] px-4 py-3 text-xs text-white/85 leading-relaxed">
              心流正计时不设终点，适合论文精读、代码攻坚与深度研究。随时点击「完成并点星」凝结为星辰，满 45 分钟必得稀有宝石星。
            </div>
          )}

          {/* Quick Eye-Care Break Button */}
          <button
            type="button"
            onClick={() => void handleStartQuickBreak()}
            disabled={busyAction}
            className="liquid-pill w-full rounded-full px-4 py-2.5 text-xs font-medium text-emerald-50 hover:bg-emerald-400/22 border-emerald-200/35 transition flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
          >
            <Coffee className="w-3.5 h-3.5 text-emerald-200" />
            <span>开启 {supervision.breakMinutes} 分钟护眼小憩</span>
          </button>
        </div>
      )}

      {/* ================================================================= */}
      {/* POPOVER B: TAG CHOOSER + "+ 新建标签"                              */}
      {/* ================================================================= */}
      {activeOverlay === 'tags' && !isRunning && (
        <div
          role="dialog"
          aria-label="选择专注标签"
          className="fixed left-1/2 -translate-x-1/2 bottom-24 z-40 w-[min(410px,calc(100vw-2rem))] max-h-[calc(100vh-10.5rem)] overflow-y-auto liquid-glass-strong rounded-[30px] p-5 flex flex-col gap-3.5"
          style={{ animation: 'popoverRise 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-white">专注活动标签</h3>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowNewTag((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs text-sky-100 hover:bg-white/15 transition cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>新建标签</span>
              </button>
              <button
                type="button"
                onClick={() => setActiveOverlay('none')}
                aria-label="关闭"
                className="w-7 h-7 rounded-full liquid-pill text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            {activeTags.map((tag) => {
              const selected = selectedTag?.id === tag.id;
              return (
                <button
                  key={tag.id}
                  type="button"
                  onClick={() => {
                    setSelectedTagId(tag.id);
                    setActiveOverlay('none');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs transition cursor-pointer ${
                    selected
                      ? 'liquid-pill-active font-semibold'
                      : 'liquid-pill text-white/90 hover:text-white'
                  }`}
                >
                  <span
                    className="h-2 w-2 rounded-full shrink-0"
                    style={{
                      backgroundColor: tag.color,
                      boxShadow: selected ? `0 0 8px ${tag.color}` : 'none',
                    }}
                  />
                  <span>{tag.name}</span>
                </button>
              );
            })}
          </div>

          {showNewTag && (
            <div className="rounded-2xl border border-white/18 bg-white/[0.07] p-3.5 flex flex-col gap-3">
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  maxLength={16}
                  value={newTagName}
                  onChange={(e) => setNewTagName(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleCreateTag();
                    } else if (e.key === 'Escape') {
                      setShowNewTag(false);
                    }
                  }}
                  placeholder="输入标签名称，如：算子优化…"
                  className="flex-1 rounded-xl border border-white/25 bg-slate-950/35 px-3 py-1.5 text-xs text-white placeholder:text-white/50 outline-none focus:border-white/60"
                  autoFocus
                />
                <button
                  type="button"
                  onClick={() => void handleCreateTag()}
                  disabled={!newTagName.trim() || savingTag}
                  className="inline-flex items-center gap-1 rounded-xl bg-white/90 hover:bg-white px-3 py-1.5 text-xs font-semibold text-[#163372] transition cursor-pointer disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5" />
                  <span>保存</span>
                </button>
              </div>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-white/75">星光色：</span>
                {COSMIC_TAG_COLORS.map((c) => {
                  const active = newTagColor === c.hex;
                  return (
                    <button
                      key={c.hex}
                      type="button"
                      title={c.name}
                      onClick={() => setNewTagColor(c.hex)}
                      className={`h-5 w-5 rounded-full transition-transform cursor-pointer ${
                        active
                          ? 'scale-115 ring-2 ring-white ring-offset-2 ring-offset-indigo-950'
                          : 'opacity-85 hover:opacity-100'
                      }`}
                      style={{ backgroundColor: c.hex }}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================= */}
      {/* DRAWER 1 (Top-Left ⌛): 番茄监督与护眼护航抽屉                     */}
      {/* ================================================================= */}
      {activeOverlay === 'supervision' && (
        <aside
          role="dialog"
          aria-label="番茄监督与护眼护航"
          className="fixed top-16 left-4 sm:left-6 bottom-24 z-40 w-[min(430px,calc(100vw-2rem))] liquid-glass-strong rounded-[30px] flex flex-col overflow-hidden"
          style={{ animation: 'popoverRise 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          {/* Drawer Header */}
          <div className="px-5 py-4 border-b border-white/15 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Hourglass className="w-4 h-4 text-sky-200 shrink-0" />
                <h2 className="text-sm font-semibold text-white">番茄监督与护眼护航</h2>
              </div>
              <div className="mt-1 flex items-center gap-2 text-[11px] text-white/70 tabular-nums">
                <span>今日专注 {todayStats.focusMinutes}m</span>
                <span className="text-white/35">·</span>
                <span>{todayStats.sessionsCount} 轮</span>
                <span className="text-white/35">·</span>
                <span className="inline-flex items-center gap-0.5 text-amber-100">
                  <Sparkles className="w-3 h-3" />
                  {todayStats.stars} 星
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setActiveOverlay('none')}
              aria-label="关闭抽屉"
              className="w-8 h-8 rounded-full liquid-pill text-white/80 hover:text-white flex items-center justify-center shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Scrollable Drawer Body */}
          <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-5">
            {/* Timer Mode & Rhythm Presets */}
            <div className="flex flex-col gap-2.5">
              <div className="text-[11px] font-medium tracking-wider text-white/65 px-0.5">
                计时模式与番茄节奏
              </div>
              {!isRunning && (
                <div className="liquid-pill inline-grid grid-cols-2 rounded-full p-1 gap-1">
                  <button
                    type="button"
                    onClick={() => setMode('countdown')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition cursor-pointer ${
                      mode === 'countdown'
                        ? 'liquid-pill-active font-semibold'
                        : 'text-white/85 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Timer className="w-3.5 h-3.5" />
                    <span>倒计时</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setMode('countup')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-medium transition cursor-pointer ${
                      mode === 'countup'
                        ? 'liquid-pill-active font-semibold'
                        : 'text-white/85 hover:text-white hover:bg-white/10'
                    }`}
                  >
                    <Orbit className="w-3.5 h-3.5" />
                    <span>正计时</span>
                  </button>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {RHYTHM_PRESETS.map((preset) => {
                  const effectiveFocus = isRunning ? supervision.focusMinutes : plannedMinutes;
                  const selected =
                    effectiveFocus === preset.focus &&
                    supervision.breakMinutes === preset.breakMins;
                  return (
                    <button
                      key={`drawer-${preset.label}`}
                      type="button"
                      onClick={() => handleSelectRhythmPreset(preset)}
                      className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-xs transition cursor-pointer tabular-nums ${
                        selected
                          ? 'liquid-pill-active font-semibold'
                          : 'liquid-pill text-white/90 hover:text-white'
                      }`}
                    >
                      <span>{preset.label}</span>
                      {preset.focus >= 45 && (
                        <Gem
                          className={`w-3 h-3 ${
                            selected ? 'text-indigo-600' : 'text-violet-200'
                          }`}
                        />
                      )}
                    </button>
                  );
                })}
              </div>
              {!isRunning && (
                <button
                  type="button"
                  onClick={() => void handleStartQuickBreak()}
                  disabled={busyAction}
                  className="mt-0.5 liquid-pill w-full rounded-2xl px-3.5 py-2 text-xs font-medium text-emerald-50 hover:bg-emerald-400/22 border-emerald-200/35 transition flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  <Coffee className="w-3.5 h-3.5 text-emerald-200" />
                  <span>开启 {supervision.breakMinutes} 分钟护眼小憩</span>
                </button>
              )}
            </div>

            {/* Supervision & Eye-Care Switches */}
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-medium tracking-wider text-white/65 px-0.5">
                监督与护眼开关
              </div>
              <GlassToggleRow
                checked={supervision.monitorEnabled}
                label="专注期间本地屏幕监督"
                hint="仅读取前台进程与标题，零截屏、零上传"
                onChange={(v) => patchSupervision({ monitorEnabled: v })}
              />
              <GlassToggleRow
                checked={supervision.mixedPlatformsByTitle}
                label="B站 / YouTube / 知乎按标题判学习"
                hint="命中论文、课程、代码等关键词时自动归类为学习"
                onChange={(v) => patchSupervision({ mixedPlatformsByTitle: v })}
              />
              <GlassToggleRow
                checked={supervision.fullscreenBreakTakeover}
                label="满时多屏全屏护眼提醒"
                hint="番茄满时温和接管多屏，展示专注报告与护眼清单"
                onChange={(v) => patchSupervision({ fullscreenBreakTakeover: v })}
              />
              <GlassToggleRow
                checked={supervision.nudgeEnabled}
                label="分心弹出右下角轻提醒"
                hint="超过宽容缓冲时长后弹出不抢焦点的极光气泡"
                onChange={(v) => patchSupervision({ nudgeEnabled: v })}
              />
            </div>

            {/* 4 Precision Steppers */}
            <div className="flex flex-col gap-2">
              <div className="text-[11px] font-medium tracking-wider text-white/65 px-0.5">
                缓冲与休息参数
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <NumericStepperCard
                  label="宽容缓冲秒数"
                  unit="秒"
                  value={supervision.distractionGraceSeconds}
                  min={5}
                  max={60}
                  step={5}
                  onCommit={(v) => patchSupervision({ distractionGraceSeconds: v })}
                />
                <NumericStepperCard
                  label="冷却秒数"
                  unit="秒"
                  value={supervision.nudgeCooldownSeconds}
                  min={15}
                  max={300}
                  step={15}
                  onCommit={(v) => patchSupervision({ nudgeCooldownSeconds: v })}
                />
                <NumericStepperCard
                  label="休息时长"
                  unit="分"
                  value={supervision.breakMinutes}
                  min={1}
                  max={30}
                  step={1}
                  onCommit={(v) => patchSupervision({ breakMinutes: v })}
                />
                <NumericStepperCard
                  label="延后时长"
                  unit="分"
                  value={supervision.snoozeMinutes}
                  min={1}
                  max={30}
                  step={1}
                  onCommit={(v) => patchSupervision({ snoozeMinutes: v })}
                />
              </div>
            </div>

            {/* Custom Whitelist */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-medium tracking-wider text-emerald-100/90">
                  自定义学习白名单（最高优先级）
                </span>
                <span className="text-[10.5px] text-white/55 tabular-nums">
                  {supervision.customFocusRules.length} 项
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {supervision.customFocusRules.length === 0 ? (
                  <span className="text-[11px] text-white/55 px-1">
                    暂无自定义白名单，可添加进程名或课程标题词
                  </span>
                ) : (
                  supervision.customFocusRules.map((token) => (
                    <span
                      key={`wl-${token}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200/40 bg-emerald-400/18 pl-3 pr-2 py-1 text-xs text-emerald-50"
                    >
                      <span className="font-mono text-[11px]">{token}</span>
                      <button
                        type="button"
                        onClick={() => void client.removeSupervisionRule('focus', token)}
                        aria-label={`移除白名单 ${token}`}
                        className="rounded-full p-0.5 hover:bg-white/20 text-emerald-100/80 hover:text-white transition cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={whitelistInput}
                  onChange={(e) => setWhitelistInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleAddWhitelistInput();
                    }
                  }}
                  placeholder="如 qq.exe / Overleaf / 课程关键词…"
                  className="flex-1 rounded-xl border border-white/20 bg-slate-950/30 px-3 py-1.5 text-xs text-white placeholder:text-white/45 outline-none focus:border-emerald-200/60"
                />
                <button
                  type="button"
                  onClick={() => void handleAddWhitelistInput()}
                  disabled={!whitelistInput.trim()}
                  className="inline-flex items-center gap-1 rounded-xl border border-emerald-200/40 bg-emerald-400/22 hover:bg-emerald-400/32 px-3 py-1.5 text-xs font-medium text-emerald-50 transition cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </button>
              </div>
            </div>

            {/* Custom Blacklist */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between px-0.5">
                <span className="text-[11px] font-medium tracking-wider text-rose-100/90">
                  自定义分心黑名单
                </span>
                <span className="text-[10.5px] text-white/55 tabular-nums">
                  {supervision.customDistractRules.length} 项
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {supervision.customDistractRules.length === 0 ? (
                  <span className="text-[11px] text-white/55 px-1">
                    暂无自定义黑名单（已内置微信、抖音、Steam 等）
                  </span>
                ) : (
                  supervision.customDistractRules.map((token) => (
                    <span
                      key={`bl-${token}`}
                      className="inline-flex items-center gap-1.5 rounded-full border border-rose-200/40 bg-rose-400/18 pl-3 pr-2 py-1 text-xs text-rose-50"
                    >
                      <span className="font-mono text-[11px]">{token}</span>
                      <button
                        type="button"
                        onClick={() => void client.removeSupervisionRule('distract', token)}
                        aria-label={`移除黑名单 ${token}`}
                        className="rounded-full p-0.5 hover:bg-white/20 text-rose-100/80 hover:text-white transition cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))
                )}
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="text"
                  value={distractInput}
                  onChange={(e) => setDistractInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      void handleAddDistractInput();
                    }
                  }}
                  placeholder="如 steam.exe / 微博 / 热搜…"
                  className="flex-1 rounded-xl border border-white/20 bg-slate-950/30 px-3 py-1.5 text-xs text-white placeholder:text-white/45 outline-none focus:border-rose-200/60"
                />
                <button
                  type="button"
                  onClick={() => void handleAddDistractInput()}
                  disabled={!distractInput.trim()}
                  className="inline-flex items-center gap-1 rounded-xl border border-rose-200/40 bg-rose-400/22 hover:bg-rose-400/32 px-3 py-1.5 text-xs font-medium text-rose-50 transition cursor-pointer disabled:opacity-40"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>添加</span>
                </button>
              </div>
            </div>

            {/* Editable 4-Item Hydration & Eye-Care Checklist */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2 px-0.5">
                <div className="flex items-center gap-1.5 text-[11px] font-medium tracking-wider text-white/80">
                  <ListChecks className="w-3.5 h-3.5 text-sky-200" />
                  <span>护眼与补水清单（4 项）</span>
                </div>
                <div className="flex items-center gap-2">
                  {checklistSavedHint && (
                    <span className="text-[11px] text-emerald-200">已保存</span>
                  )}
                  {checklistIsDirty && (
                    <button
                      type="button"
                      onClick={() => void handleSaveChecklist(checklistDraft)}
                      className="rounded-full bg-white/90 hover:bg-white px-2.5 py-0.5 text-[11px] font-semibold text-[#163372] transition cursor-pointer"
                    >
                      保存清单
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleResetChecklist()}
                    title="恢复默认护眼清单"
                    className="inline-flex items-center gap-1 text-[11px] text-white/60 hover:text-white transition cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    <span>默认</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                {checklistDraft.map((item, idx) => (
                  <div
                    key={`chk-${idx}`}
                    className="flex items-center gap-2 rounded-xl border border-white/16 bg-slate-950/25 px-3 py-1.5 focus-within:border-sky-200/55"
                  >
                    <span className="flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-white/15 text-[10px] font-semibold text-white/85 tabular-nums">
                      {idx + 1}
                    </span>
                    <input
                      type="text"
                      value={item}
                      onChange={(e) => {
                        const next = [...checklistDraft];
                        next[idx] = e.target.value;
                        setChecklistDraft(next);
                      }}
                      onBlur={() => {
                        if (checklistIsDirty) {
                          void handleSaveChecklist(checklistDraft);
                        }
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          (e.currentTarget as HTMLInputElement).blur();
                        }
                      }}
                      placeholder={DEFAULT_CHECKLIST_ITEMS[idx] ?? '输入护眼小憩习惯…'}
                      className="flex-1 bg-transparent text-xs text-white placeholder:text-white/40 outline-none"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* 1-Click Live Preview Actions (Desktop) */}
            {!isMobile && (
              <div className="grid grid-cols-2 gap-2.5 pt-1 pb-1">
                <button
                  type="button"
                  onClick={() => void handlePreviewBreak()}
                  disabled={previewBusy !== null}
                  className="liquid-pill inline-flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-medium text-white hover:bg-white/24 transition cursor-pointer disabled:opacity-55"
                >
                  <Eye className="w-3.5 h-3.5 text-sky-200 shrink-0" />
                  <span className="truncate">
                    {previewBusy === 'break' ? '唤起中…' : '预览全屏护眼提醒'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => void handlePreviewNudge()}
                  disabled={previewBusy !== null}
                  className="liquid-pill inline-flex items-center justify-center gap-1.5 rounded-2xl px-3 py-2.5 text-xs font-medium text-white hover:bg-white/24 transition cursor-pointer disabled:opacity-55"
                >
                  <Bell className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                  <span className="truncate">
                    {previewBusy === 'nudge' ? '唤起中…' : '预览分心气泡'}
                  </span>
                </button>
              </div>
            )}
          </div>
        </aside>
      )}

      {/* ================================================================= */}
      {/* DRAWER 2 (Top-Right 🎵): 星空环境白噪音抽屉                        */}
      {/* ================================================================= */}
      {activeOverlay === 'sound' && (
        <aside
          role="dialog"
          aria-label="星空环境白噪音"
          className="fixed top-16 right-4 sm:right-6 z-40 w-[min(380px,calc(100vw-2rem))] max-h-[calc(100vh-10.5rem)] liquid-glass-strong rounded-[30px] flex flex-col overflow-hidden"
          style={{ animation: 'popoverRise 0.24s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          {/* Drawer Header */}
          <div className="px-5 py-4 border-b border-white/15 flex items-center justify-between gap-3 shrink-0">
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <Music
                  className="w-4 h-4 shrink-0"
                  style={{ color: activeSoundscapeDef.accent }}
                />
                <h2 className="text-sm font-semibold text-white">星空环境白噪音</h2>
              </div>
              <p className="text-[11px] text-white/70 truncate mt-0.5">
                {isAudioPlaying
                  ? `正在播放 · ${activeSoundscapeDef.name}`
                  : '纯离线合成 6 轨环境声，伴你进入心流'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleToggleAudio}
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                  isAudioPlaying
                    ? 'liquid-pill-active font-semibold'
                    : 'liquid-pill text-white hover:bg-white/25'
                }`}
              >
                {isAudioPlaying ? (
                  <>
                    <Pause className="w-3.5 h-3.5" />
                    <span>暂停</span>
                  </>
                ) : (
                  <>
                    <Play className="w-3.5 h-3.5 fill-current" />
                    <span>播放</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveOverlay('none')}
                aria-label="关闭抽屉"
                className="w-8 h-8 rounded-full liquid-pill text-white/80 hover:text-white flex items-center justify-center cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* 6-Track Soundscapes Grid + Volume Control */}
          <div className="flex-1 overflow-y-auto px-5 py-4 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-2.5">
              {SOUNDSCAPES.map((sc) => {
                const selected = soundscapeId === sc.id;
                const playingThis = selected && isAudioPlaying;
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => handleSelectSoundscape(sc.id)}
                    className={`group relative rounded-2xl border p-3 text-left transition-all cursor-pointer ${
                      selected
                        ? 'border-white/50 bg-white/18 shadow-[0_8px_24px_rgba(12,30,88,0.28)]'
                        : 'border-white/16 bg-white/[0.06] hover:border-white/32 hover:bg-white/12'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span
                        className="flex h-7 w-7 items-center justify-center rounded-xl bg-white/12 border border-white/18"
                        style={{
                          color: sc.accent,
                          boxShadow: playingThis ? `0 0 14px ${sc.accent}66` : 'none',
                        }}
                      >
                        {getSoundscapeIcon(sc.id)}
                      </span>
                      {playingThis ? (
                        <span className="inline-flex items-end gap-[2px] h-2.5" aria-hidden="true">
                          {[0, 1, 2].map((b) => (
                            <span
                              key={b}
                              className="w-[2px] h-full rounded-full origin-bottom"
                              style={{
                                backgroundColor: sc.accent,
                                animation: `soundBarBounce ${0.7 + b * 0.16}s ease-in-out ${
                                  b * 0.14
                                }s infinite`,
                              }}
                            />
                          ))}
                        </span>
                      ) : selected ? (
                        <span
                          className="h-1.5 w-1.5 rounded-full"
                          style={{ backgroundColor: sc.accent }}
                        />
                      ) : null}
                    </div>

                    <div className="text-xs font-medium text-white mb-0.5">{sc.name}</div>
                    <div className="text-[10.5px] leading-snug text-white/65 line-clamp-2">
                      {sc.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            {/* Volume Slider */}
            <div className="rounded-2xl border border-white/16 bg-white/[0.06] px-3.5 py-3 flex items-center gap-3">
              <button
                type="button"
                onClick={() => handleVolumeChange(soundVolume > 0 ? 0 : 0.45)}
                aria-label="静音切换"
                className="text-white/75 hover:text-white transition cursor-pointer"
              >
                {soundVolume <= 0.01 ? (
                  <VolumeX className="w-4 h-4" />
                ) : (
                  <Volume2 className="w-4 h-4" />
                )}
              </button>

              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={soundVolume}
                onChange={(e) => handleVolumeChange(Number(e.target.value))}
                aria-label="白噪音音量"
                className="aurora-slider flex-1 cursor-pointer"
                style={{
                  background: `linear-gradient(to right, ${activeSoundscapeDef.accent} 0%, ${
                    activeSoundscapeDef.accent
                  } ${soundVolume * 100}%, rgba(255, 255, 255, 0.22) ${
                    soundVolume * 100
                  }%, rgba(255, 255, 255, 0.22) 100%)`,
                }}
              />

              <span className="w-9 text-right text-[11px] text-white/80 tabular-nums">
                {Math.round(soundVolume * 100)}%
              </span>
            </div>
          </div>
        </aside>
      )}
    </div>
  );
};

export default FocusView;
