import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Maximize2, Orbit, Pause, Play, Sparkles, Star } from 'lucide-react';
import type { ActiveFocusState, AppState, RuntimeStatus, TempUnlockGrant } from '@shared/types';
import { getClient } from '@/lib/clientBridge';
import { cosmicAudio } from '@/lib/soundscape';

function formatCapsuleClock(totalMs: number): string {
  const safeSeconds = Math.max(0, Math.floor(totalMs / 1000));
  const mins = Math.floor(safeSeconds / 60);
  const secs = safeSeconds % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function computeFocusDisplayMs(af: ActiveFocusState, now: number): number {
  const pausedExtra = af.paused && af.pausedAt ? Math.max(0, now - af.pausedAt) : 0;
  const elapsedMs = Math.max(0, now - af.startedAt - af.accumulatedPausedMs - pausedExtra);
  if (af.mode === 'countdown') {
    const totalMs = Math.max(1, af.plannedMinutes) * 60_000;
    return Math.max(0, totalMs - elapsedMs);
  }
  return elapsedMs;
}

interface RewardFlash {
  isGem: boolean;
  label: string;
}

export const FloatingCapsuleView: React.FC = () => {
  const client = useMemo(() => getClient(), []);

  const [state, setState] = useState<AppState | null>(null);
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [now, setNow] = useState<number>(() => Date.now());
  const [endingUnlock, setEndingUnlock] = useState(false);
  const [rewardFlash, setRewardFlash] = useState<RewardFlash | null>(null);

  const flashTimerRef = useRef<number | null>(null);
  const draggingRef = useRef(false);

  const handlePillPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return;
      const target = e.target as HTMLElement | null;
      if (target?.closest('button, a, input, [data-no-drag="true"]')) {
        return;
      }
      draggingRef.current = true;
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {}
      client.startCapsuleDrag();
    },
    [client]
  );

  const handlePillPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      if ((e.buttons & 1) === 0) {
        draggingRef.current = false;
        client.endCapsuleDrag();
        return;
      }
      client.moveCapsuleDrag();
    },
    [client]
  );

  const handlePillPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!draggingRef.current) return;
      draggingRef.current = false;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {}
      client.endCapsuleDrag();
    },
    [client]
  );

  useEffect(() => {
    document.body.classList.add('transparent-window');
    let active = true;

    client
      .getState()
      .then((st) => {
        if (active) setState(st);
      })
      .catch(() => {});

    client
      .getRuntimeStatus()
      .then((rt) => {
        if (active) setRuntime(rt);
      })
      .catch(() => {});

    const unsubState = client.subscribeState((next) => {
      if (active) setState(next);
    });
    const unsubRuntime = client.subscribeRuntime((next) => {
      if (active) setRuntime(next);
    });

    const ticker = window.setInterval(() => {
      setNow(Date.now());
    }, 500);

    return () => {
      active = false;
      window.clearInterval(ticker);
      if (flashTimerRef.current !== null) {
        window.clearTimeout(flashTimerRef.current);
      }
      unsubState();
      unsubRuntime();
      document.body.classList.remove('transparent-window');
    };
  }, [client]);

  const activeUnlock: TempUnlockGrant | null = useMemo(() => {
    const unlocks = runtime?.activeTempUnlocks ?? [];
    const valid = unlocks
      .filter((u) => u.expiresAt > now)
      .sort((a, b) => a.expiresAt - b.expiresAt);
    return valid[0] ?? null;
  }, [runtime, now]);

  const activeFocus: ActiveFocusState | null = useMemo(() => {
    if (!state?.activeFocus?.running) return null;
    return state.activeFocus;
  }, [state]);

  const handleEndUnlockEarly = useCallback(
    async (unlock: TempUnlockGrant) => {
      if (endingUnlock) return;
      setEndingUnlock(true);
      try {
        const res = await client.endTempUnlockEarly(unlock.processName);
        const isGem = Boolean(res.star?.isGem);
        cosmicAudio.playStarBirthChime(isGem);
        setRewardFlash({
          isGem,
          label: isGem ? '+1 ★ 稀有宝石星诞生' : '+1 ★ 放下得星',
        });
        if (flashTimerRef.current !== null) {
          window.clearTimeout(flashTimerRef.current);
        }
        flashTimerRef.current = window.setTimeout(() => {
          setRewardFlash(null);
        }, 1600);
      } catch {
        // Ignore transient IPC errors cleanly
      } finally {
        setEndingUnlock(false);
      }
    },
    [client, endingUnlock]
  );

  const handleTogglePause = useCallback(async () => {
    try {
      await client.togglePauseFocus();
    } catch {}
  }, [client]);

  const handleOpenMain = useCallback(
    async (tab?: string) => {
      try {
        await client.openMainWindow(tab);
      } catch {}
    },
    [client]
  );

  const unlockRemainingMs = activeUnlock ? Math.max(0, activeUnlock.expiresAt - now) : 0;
  const unlockUrgent = activeUnlock !== null && unlockRemainingMs <= 60_000;
  const focusDisplayMs = activeFocus ? computeFocusDisplayMs(activeFocus, now) : 0;

  // Derive Liquid-Glass Dynamic Island appearance for activeFocus + liveMonitor
  const focusVisual = useMemo(() => {
    if (!activeFocus) return null;
    const phase = activeFocus.phase ?? 'focus';
    const lm = runtime?.liveMonitor;

    if (phase === 'break') {
      return {
        label: '护眼小憩',
        dotBg: activeFocus.paused
          ? 'bg-amber-300'
          : 'bg-emerald-300 shadow-[0_0_9px_rgba(52,211,153,0.95)]',
        pulseBg: 'bg-emerald-400',
        borderClass: 'border-emerald-300/38 shadow-[inset_0_1px_0_rgba(209,250,229,0.28)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(52, 211, 153, 0.55), rgba(45, 212, 191, 0.48), transparent)',
        clockClass: 'text-emerald-100',
        labelClass: 'text-emerald-50',
        titleHint: '正在护眼小憩',
      };
    }

    if (phase === 'snooze') {
      return {
        label: '延后冲刺',
        dotBg: activeFocus.paused
          ? 'bg-amber-200'
          : 'bg-amber-300 shadow-[0_0_9px_rgba(251,191,36,0.95)]',
        pulseBg: 'bg-amber-400',
        borderClass: 'border-amber-300/42 shadow-[inset_0_1px_0_rgba(254,243,199,0.3)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.58), rgba(253, 224, 71, 0.42), transparent)',
        clockClass: 'text-amber-100',
        labelClass: 'text-amber-50',
        titleHint: '延后冲刺中，结束后请尽快休息',
      };
    }

    // phase === 'focus' with Live Supervision indicator dot & tint
    if (activeFocus.paused) {
      return {
        label: activeFocus.tagName,
        dotBg: 'bg-amber-300/90',
        pulseBg: '',
        borderClass: 'border-indigo-200/24 shadow-[inset_0_1px_0_rgba(255,255,255,0.16)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.35), transparent)',
        clockClass: 'text-amber-100/90',
        labelClass: 'text-slate-100',
        titleHint: `${activeFocus.tagName}（已暂停）`,
      };
    }

    if (lm?.isDistractedAlert) {
      const current = lm.currentLabel || '分心窗口';
      return {
        label: `已偏离 · ${current}`,
        dotBg: 'bg-rose-400 shadow-[0_0_10px_rgba(251,113,133,1)]',
        pulseBg: 'bg-rose-500',
        borderClass: 'border-rose-400/65 shadow-[inset_0_1px_0_rgba(255,228,230,0.36)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(251, 113, 133, 0.8), rgba(244, 63, 94, 0.6), transparent)',
        clockClass: 'text-rose-100',
        labelClass: 'text-rose-100 font-semibold',
        titleHint: `检测到偏离至「${current}」`,
      };
    }

    if (lm?.inGraceBuffer) {
      return {
        label: `缓冲 ${lm.streakSeconds}/${lm.graceSeconds}s`,
        dotBg: 'bg-amber-300 shadow-[0_0_9px_rgba(251,191,36,0.95)]',
        pulseBg: 'bg-amber-400',
        borderClass: 'border-amber-300/48 shadow-[inset_0_1px_0_rgba(254,243,199,0.28)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.62), rgba(253, 186, 116, 0.45), transparent)',
        clockClass: 'text-amber-100',
        labelClass: 'text-amber-100',
        titleHint: lm.currentLabel ? `短暂切到「${lm.currentLabel}」缓冲中` : '短暂切换缓冲中',
      };
    }

    if (lm?.active && lm.currentLabel) {
      return {
        label: lm.currentLabel,
        dotBg: 'bg-emerald-300 shadow-[0_0_9px_rgba(52,211,153,0.95)]',
        pulseBg: 'bg-emerald-400',
        borderClass: 'border-emerald-300/36 shadow-[inset_0_1px_0_rgba(209,250,229,0.25)]',
        sheenGradient:
          'linear-gradient(90deg, transparent, rgba(52, 211, 153, 0.52), rgba(56, 189, 248, 0.42), transparent)',
        clockClass: 'text-emerald-50',
        labelClass: 'text-slate-50',
        titleHint: `正在专注 · ${lm.currentLabel}`,
      };
    }

    return {
      label: activeFocus.tagName,
      dotBg: 'bg-sky-300 shadow-[0_0_9px_rgba(125,211,252,0.95)]',
      pulseBg: 'bg-indigo-400',
      borderClass: 'border-sky-200/30 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]',
      sheenGradient:
        'linear-gradient(90deg, transparent, rgba(165, 180, 252, 0.5), rgba(56, 189, 248, 0.5), transparent)',
      clockClass: 'text-sky-100',
      labelClass: 'text-slate-50',
      titleHint: `正在专注 · ${activeFocus.tagName}`,
    };
  }, [activeFocus, runtime]);

  const capsuleBorderClass = rewardFlash
    ? 'border-amber-200/48 shadow-[inset_0_1px_0_rgba(254,243,199,0.35)]'
    : activeUnlock
      ? unlockUrgent
        ? 'border-amber-300/52 shadow-[inset_0_1px_0_rgba(254,243,199,0.32)]'
        : 'border-amber-200/34 shadow-[inset_0_1px_0_rgba(255,255,255,0.22)]'
      : focusVisual?.borderClass ??
        'border-sky-200/26 shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]';

  const topSheenGradient = rewardFlash
    ? 'linear-gradient(90deg, transparent, rgba(253, 224, 71, 0.65), rgba(103, 232, 249, 0.55), transparent)'
    : activeUnlock
      ? 'linear-gradient(90deg, transparent, rgba(251, 191, 36, 0.62), rgba(253, 224, 71, 0.4), transparent)'
      : focusVisual?.sheenGradient ??
        'linear-gradient(90deg, transparent, rgba(165, 180, 252, 0.42), rgba(56, 189, 248, 0.42), transparent)';

  return (
    <div className="w-screen h-screen flex items-center justify-center bg-transparent select-none overflow-hidden">
      <style>{`
        @keyframes capsulePulseRing {
          0% { transform: scale(0.9); opacity: 0.72; }
          72% { transform: scale(2.15); opacity: 0; }
          100% { transform: scale(2.15); opacity: 0; }
        }
        @keyframes capsuleRewardPop {
          0% { opacity: 0; transform: scale(0.92); }
          30% { opacity: 1; transform: scale(1.03); }
          100% { opacity: 1; transform: scale(1); }
        }
      `}</style>

      <div
        onPointerDown={handlePillPointerDown}
        onPointerMove={handlePillPointerMove}
        onPointerUp={handlePillPointerUp}
        onPointerCancel={handlePillPointerUp}
        className={`relative flex h-full w-full items-center gap-2 rounded-full px-3 border transition-colors duration-300 overflow-hidden cursor-grab active:cursor-grabbing ${capsuleBorderClass}`}
        style={{
          background:
            'linear-gradient(155deg, #101c42 0%, #080f26 58%, #060b1c 100%)',
        }}
      >
        {/* Luminous Top Liquid-Glass Specular Sheen */}
        <div
          className="pointer-events-none absolute inset-x-6 top-0 h-[1.5px] transition-all duration-300"
          style={{ background: topSheenGradient }}
        />

        {rewardFlash ? (
          /* Immediate +1 ★ Celebration Feedback */
          <div
            className="flex w-full items-center justify-center gap-2 text-amber-100"
            style={{ animation: 'capsuleRewardPop 0.32s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
          >
            <Sparkles
              className={`w-4 h-4 shrink-0 ${
                rewardFlash.isGem ? 'text-cyan-300' : 'text-amber-300'
              }`}
            />
            <span className="text-xs font-medium tracking-wide truncate">{rewardFlash.label}</span>
          </div>
        ) : activeUnlock ? (
          /* =============================================================
             PRIORITY 1 — ACTIVE TEMP UNLOCK
             ============================================================= */
          <>
            <div className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
              <span
                className="absolute inset-0 rounded-full bg-amber-400"
                style={{ animation: 'capsulePulseRing 2s ease-out infinite' }}
              />
              <span
                className={`relative h-2 w-2 rounded-full ${
                  unlockUrgent
                    ? 'bg-amber-300 shadow-[0_0_10px_rgba(251,191,36,1)]'
                    : 'bg-amber-300/95 shadow-[0_0_8px_rgba(251,191,36,0.85)]'
                }`}
              />
            </div>

            <div className="flex flex-1 min-w-0 items-center gap-1.5">
              <span className="truncate text-[12.5px] font-medium text-slate-50">
                {activeUnlock.displayName}
              </span>
              {activeFocus && (
                <button
                  type="button"
                  data-no-drag="true"
                  onClick={() => void handleOpenMain('focus')}
                  title={`同时专注中：${activeFocus.tagName}`}
                  className="shrink-0 inline-flex items-center gap-0.5 rounded-full border border-indigo-300/28 bg-indigo-500/22 px-1.5 py-0.5 text-[10px] text-indigo-100 hover:bg-indigo-500/38 transition cursor-pointer"
                >
                  <Orbit className="w-2.5 h-2.5" />
                </button>
              )}
            </div>

            <span
              className={`shrink-0 text-[13px] font-semibold tabular-nums tracking-tight ${
                unlockUrgent ? 'text-amber-200' : 'text-amber-100/95'
              }`}
            >
              {formatCapsuleClock(unlockRemainingMs)}
            </span>

            <button
              type="button"
              data-no-drag="true"
              onClick={() => void handleEndUnlockEarly(activeUnlock)}
              disabled={endingUnlock}
              className="shrink-0 inline-flex items-center gap-1 rounded-full border border-amber-300/42 bg-gradient-to-r from-amber-400/24 via-sky-400/20 to-indigo-400/28 px-2.5 py-1 text-[11px] font-medium text-amber-100 transition-all hover:border-amber-200/65 hover:brightness-110 active:scale-95 cursor-pointer disabled:opacity-50"
            >
              <Star className="w-3 h-3 text-amber-300 fill-amber-300/75" />
              <span>放下得星</span>
            </button>
          </>
        ) : activeFocus && focusVisual ? (
          /* =============================================================
             PRIORITY 2 — ACTIVE FOCUS / SNOOZE / BREAK WITH LIVE SUPERVISION
             ============================================================= */
          <>
            <div
              className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center"
              title={focusVisual.titleHint}
            >
              {!activeFocus.paused && focusVisual.pulseBg && (
                <span
                  className={`absolute inset-0 rounded-full ${focusVisual.pulseBg}`}
                  style={{ animation: 'capsulePulseRing 2.2s ease-out infinite' }}
                />
              )}
              <span className={`relative h-2 w-2 rounded-full ${focusVisual.dotBg}`} />
            </div>

            <div className="flex flex-1 min-w-0 items-center gap-1.5" title={focusVisual.titleHint}>
              <span className={`truncate text-[12.5px] font-medium ${focusVisual.labelClass}`}>
                {focusVisual.label}
              </span>
              {activeFocus.paused && (
                <span className="shrink-0 rounded-full bg-amber-400/18 border border-amber-300/25 px-1.5 py-0.5 text-[9.5px] text-amber-200">
                  暂停
                </span>
              )}
            </div>

            <span
              className={`shrink-0 text-[13px] font-semibold tabular-nums tracking-tight mr-0.5 ${focusVisual.clockClass}`}
            >
              {formatCapsuleClock(focusDisplayMs)}
            </span>

            <div data-no-drag="true" className="flex shrink-0 items-center gap-1">
              <button
                type="button"
                data-no-drag="true"
                onClick={() => void handleTogglePause()}
                title={activeFocus.paused ? '继续' : '暂停'}
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/18 bg-white/[0.07] text-slate-100 transition hover:border-sky-300/45 hover:bg-sky-400/22 hover:text-white cursor-pointer"
              >
                {activeFocus.paused ? (
                  <Play className="w-3.5 h-3.5 translate-x-[0.5px]" />
                ) : (
                  <Pause className="w-3.5 h-3.5" />
                )}
              </button>

              <button
                type="button"
                data-no-drag="true"
                onClick={() => void handleOpenMain('focus')}
                title="展开拾星专注"
                className="flex h-7 w-7 items-center justify-center rounded-full border border-white/18 bg-white/[0.07] text-slate-200 transition hover:border-indigo-200/45 hover:bg-indigo-400/22 hover:text-white cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          /* Serene Idle Fallback */
          <>
            <Sparkles className="w-3.5 h-3.5 shrink-0 text-sky-300" />
            <span className="flex-1 truncate text-xs text-slate-200/90">拾星专注 · 温柔守护中</span>
            <button
              type="button"
              data-no-drag="true"
              onClick={() => void handleOpenMain('sky')}
              title="打开拾星专注"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-white/18 bg-white/[0.07] text-slate-200 transition hover:bg-indigo-400/22 hover:text-white cursor-pointer"
            >
              <Maximize2 className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
    </div>
  );
};

export default FloatingCapsuleView;
