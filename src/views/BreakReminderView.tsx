import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Clock,
  Coffee,
  Eye,
  Gem,
  Play,
  Sparkles,
  Timer,
} from 'lucide-react';
import type { BreakReminderDecision, BreakReminderPayload } from '@shared/types';
import { CONSTELLATIONS, getGemVariantDef } from '@shared/astronomy';
import { formatDurationCn } from '@shared/activityTracker';
import { DEFAULT_CHECKLIST_ITEMS } from '@shared/syncEngine';
import { getClient } from '@/lib/clientBridge';
import { cosmicAudio } from '@/lib/soundscape';

const FourPointStarSvg: React.FC<{ className?: string; color?: string }> = ({
  className = 'w-5 h-5',
  color = 'currentColor',
}) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill={color}
      d="M12 2 Q13.5 10.5 22 12 Q13.5 13.5 12 22 Q10.5 13.5 2 12 Q10.5 10.5 12 2 Z"
    />
  </svg>
);

const AMBIENT_FOREST_STARS = Array.from({ length: 34 }, (_, i) => ({
  id: i,
  x: ((i * 71 + 17) % 96) + 2,
  y: ((i * 39 + 23) % 94) + 3,
  r: 0.55 + (i % 3) * 0.32,
  delay: (i * 0.42) % 5,
  duration: 3.4 + (i % 4) * 1.1,
}));

export const BreakReminderView: React.FC = () => {
  const client = useMemo(() => getClient(), []);
  const isSecondary = useMemo(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('secondary') === '1';
  }, []);

  const [payload, setPayload] = useState<BreakReminderPayload | null>(null);
  const [checkedIndices, setCheckedIndices] = useState<Set<number>>(() => new Set());
  const [submitting, setSubmitting] = useState(false);

  const lastChimedSignatureRef = useRef<string | null>(null);

  // Add transparent-window class to body
  useEffect(() => {
    document.body.classList.add('transparent-window');
    return () => {
      document.body.classList.remove('transparent-window');
    };
  }, []);

  const applyPayload = useCallback((next: BreakReminderPayload) => {
    setPayload(next);
    setCheckedIndices(new Set());
    setSubmitting(false);

    if (!next.isPreview) {
      const sig = `${next.mode}-${next.isSnoozeFollowup}-${next.earnedStar?.id ?? 'none'}-${next.report?.endedAt ?? 'na'}`;
      if (lastChimedSignatureRef.current !== sig) {
        lastChimedSignatureRef.current = sig;
        cosmicAudio.playStarBirthChime(Boolean(next.earnedStar?.isGem));
      }
    }
  }, []);

  // Primary mode: fetch pending break reminder & subscribe
  useEffect(() => {
    if (isSecondary) return;
    let active = true;

    client
      .getPendingBreakReminder()
      .then((initial) => {
        if (active && initial) applyPayload(initial);
      })
      .catch(() => {});

    const unsub = client.subscribeBreakReminder((next) => {
      if (active) applyPayload(next);
    });

    return () => {
      active = false;
      unsub();
    };
  }, [applyPayload, client, isSecondary]);

  // Prevent accidental Esc / Enter closing in break mode and on secondary monitors
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isSecondary || !payload || payload.mode === 'break') {
        if (e.key === 'Escape' || e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [isSecondary, payload]);

  const handleDecision = useCallback(
    async (action: BreakReminderDecision['action']) => {
      if (submitting) return;
      setSubmitting(true);
      try {
        await client.submitBreakDecision({ action });
      } catch {
        setSubmitting(false);
      }
    },
    [client, submitting]
  );

  const toggleChecklistItem = useCallback((idx: number) => {
    setCheckedIndices((prev) => {
      const next = new Set(prev);
      if (next.has(idx)) {
        next.delete(idx);
      } else {
        next.add(idx);
      }
      return next;
    });
  }, []);

  // Compute report breakdown metrics unconditionally (Rules of Hooks)
  const report = payload?.report ?? null;
  const reportMetrics = useMemo(() => {
    if (!report) return null;
    const focused = Math.max(0, report.focusedSeconds + report.briefGlanceSeconds);
    const neutral = Math.max(0, report.neutralSeconds);
    const distracted = Math.max(0, report.distractedSeconds);
    const total = focused + neutral + distracted;
    if (total <= 0) return null;
    return {
      total,
      focusedPct: (focused / total) * 100,
      neutralPct: (neutral / total) * 100,
      distractedPct: (distracted / total) * 100,
      topThree: report.topItems.slice(0, 3),
      zeroDistraction: report.distractionEvents === 0 && report.distractedSeconds <= 0,
    };
  }, [report]);

  // =========================================================================
  // SECONDARY MONITOR SERENE EYE-CARE VEIL (?secondary=1)
  // =========================================================================
  if (isSecondary) {
    return (
      <div className="fixed inset-0 z-50 flex flex-col items-center justify-center overflow-hidden bg-[#0a1618]/92 backdrop-blur-2xl text-emerald-50 select-none px-6">
        <div
          className="pointer-events-none absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 68% 55% at 50% 42%, rgba(20, 83, 74, 0.34) 0%, rgba(11, 23, 42, 0.48) 58%, rgba(7, 16, 18, 0.78) 100%)',
          }}
        />
        <div className="relative z-10 flex flex-col items-center text-center max-w-md">
          <div className="mb-6 flex h-16 w-16 items-center justify-center rounded-full border border-emerald-200/25 bg-emerald-400/12 shadow-[0_0_38px_rgba(52,211,153,0.22)] animate-cosmic-breathe">
            <FourPointStarSvg className="w-7 h-7 text-emerald-200" />
          </div>
          <p className="whitespace-pre-line font-editorial text-xl sm:text-2xl font-medium leading-relaxed tracking-wider text-emerald-50/95">
            {'专注满时，请先离开屏幕歇一歇\n（点击主屏幕按钮确认后退出全屏）'}
          </p>
        </div>
      </div>
    );
  }

  const checklist =
    payload && payload.checklistItems && payload.checklistItems.length > 0
      ? payload.checklistItems
      : DEFAULT_CHECKLIST_ITEMS;

  const earnedStar = payload?.earnedStar ?? null;
  const earnedGemDef = earnedStar?.isGem ? getGemVariantDef(earnedStar.gemVariant) : null;
  const earnedConstellationName = earnedStar
    ? CONSTELLATIONS.find((c) => c.id === earnedStar.constellationId)?.name ?? '深空星域'
    : '';

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto overflow-x-hidden px-4 py-6 text-slate-50 select-none"
      style={{
        background:
          'radial-gradient(ellipse 74% 58% at 24% 22%, rgba(22, 101, 90, 0.42) 0%, transparent 65%), radial-gradient(ellipse 68% 58% at 78% 76%, rgba(30, 64, 118, 0.38) 0%, transparent 68%), radial-gradient(circle at 50% 45%, #0d2224 0%, #0b172a 66%, #07101c 100%)',
      }}
    >
      <style>{`
        @keyframes brFadeUp {
          0% { opacity: 0; transform: translateY(14px) scale(0.985); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes brTwinkle {
          0%, 100% { opacity: 0.14; }
          50% { opacity: 0.72; }
        }
        @keyframes brCheckPop {
          0% { transform: scale(0.65); }
          60% { transform: scale(1.16); }
          100% { transform: scale(1); }
        }
      `}</style>

      {/* Soothing Eye-Care Forest-Aurora Ambient Layer */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div
          className="absolute -top-24 left-[18%] h-[420px] w-[420px] rounded-full blur-[125px] animate-aurora-drift"
          style={{
            background:
              'radial-gradient(circle, rgba(52, 211, 153, 0.18) 0%, rgba(45, 212, 191, 0.08) 55%, transparent 78%)',
          }}
        />
        <div
          className="absolute -bottom-24 right-[16%] h-[460px] w-[460px] rounded-full blur-[130px] animate-aurora-drift"
          style={{
            animationDelay: '3.2s',
            background:
              'radial-gradient(circle, rgba(56, 189, 248, 0.16) 0%, rgba(16, 185, 129, 0.10) 52%, transparent 76%)',
          }}
        />
        <svg
          className="absolute inset-0 h-full w-full"
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {AMBIENT_FOREST_STARS.map((s) => (
            <circle
              key={s.id}
              cx={s.x}
              cy={s.y}
              r={s.r * 0.14}
              fill="#d1fae5"
              style={{
                animation: `brTwinkle ${s.duration}s ease-in-out ${s.delay}s infinite`,
              }}
            />
          ))}
        </svg>
      </div>

      {!payload ? (
        <div className="relative z-10 flex flex-col items-center gap-3 text-emerald-100/80">
          <div className="h-12 w-12 rounded-full border border-emerald-200/25 bg-emerald-400/12 flex items-center justify-center animate-cosmic-breathe">
            <Sparkles className="w-5 h-5 text-emerald-200" />
          </div>
          <p className="text-xs tracking-[0.2em] text-emerald-100/70">正在准备护眼休息界面…</p>
        </div>
      ) : payload.mode === 'focus_ready' ? (
        /* =================================================================
           MODE: 'focus_ready' — Break Countdown Ended
           ================================================================= */
        <div
          className="relative z-10 w-full max-w-[460px] liquid-glass-strong rounded-[30px] p-7 sm:p-8 text-center"
          style={{
            background:
              'linear-gradient(166deg, rgba(18, 46, 52, 0.78) 0%, rgba(12, 28, 42, 0.84) 60%, rgba(9, 20, 36, 0.90) 100%)',
            borderColor: 'rgba(167, 243, 208, 0.30)',
            animation: 'brFadeUp 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          <div className="mx-auto mb-5 flex h-16 w-16 items-center justify-center rounded-full border border-emerald-200/35 bg-gradient-to-br from-emerald-400/25 via-teal-400/15 to-sky-400/20 shadow-[0_0_32px_rgba(52,211,153,0.28)] animate-star-float">
            <FourPointStarSvg className="w-7 h-7 text-emerald-100" />
          </div>

          <div className="mb-3 inline-flex items-center gap-1.5 rounded-full border border-emerald-200/30 bg-emerald-400/15 px-3.5 py-1 text-xs font-medium text-emerald-100">
            <Coffee className="w-3.5 h-3.5 text-emerald-200" />
            <span>护眼小憩已完成</span>
            {payload.isPreview && (
              <span className="ml-1 rounded-full bg-white/15 px-1.5 py-0.5 text-[10px]">预览</span>
            )}
          </div>

          <h1 className="font-editorial text-2xl sm:text-[26px] font-medium tracking-wide text-white mb-2.5">
            休息结束，准备好开启下一轮了吗？
          </h1>
          <p className="text-xs sm:text-sm text-emerald-100/72 leading-relaxed mb-7">
            眼睛与思绪都已重新充能，随时回到安静专注的心流里。
          </p>

          <div className="flex flex-col gap-3">
            <button
              type="button"
              onClick={() => void handleDecision('start_focus')}
              disabled={submitting}
              className="w-full rounded-full border border-emerald-200/60 bg-gradient-to-r from-emerald-500/90 via-teal-500/90 to-cyan-500/85 px-6 py-3.5 text-sm sm:text-[15px] font-semibold tracking-wide text-white shadow-[0_14px_34px_rgba(16,185,129,0.34),inset_0_1.5px_0_rgba(255,255,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] cursor-pointer disabled:opacity-60 flex items-center justify-center gap-2"
            >
              <Play className="w-4 h-4 fill-white" />
              <span>开始新一轮专注（{payload.focusMinutes} 分钟）</span>
            </button>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleDecision('extend_break')}
                disabled={submitting}
                className="liquid-pill rounded-full px-4 py-2.5 text-xs sm:text-[13px] font-medium text-emerald-50/92 hover:bg-white/20 transition cursor-pointer disabled:opacity-60"
              >
                再休息 {payload.breakMinutes} 分钟
              </button>

              <button
                type="button"
                onClick={() => void handleDecision('dismiss_idle')}
                disabled={submitting}
                className="liquid-pill rounded-full px-4 py-2.5 text-xs sm:text-[13px] font-medium text-slate-200/90 hover:bg-white/20 transition cursor-pointer disabled:opacity-60"
              >
                稍后手动开始
              </button>
            </div>
          </div>
        </div>
      ) : (
        /* =================================================================
           MODE: 'break' — Fullscreen Eye-Care Rest Takeover Card
           ================================================================= */
        <div
          className="relative z-10 w-full max-w-[540px] liquid-glass-strong rounded-[30px] p-6 sm:p-7"
          style={{
            background:
              'linear-gradient(166deg, rgba(19, 48, 52, 0.78) 0%, rgba(12, 30, 42, 0.85) 56%, rgba(10, 22, 35, 0.90) 100%)',
            borderColor: 'rgba(167, 243, 208, 0.28)',
            animation: 'brFadeUp 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards',
          }}
        >
          {/* Top Row: Status Badge + Right Exit Hint */}
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div className="flex items-center gap-2">
              {payload.isSnoozeFollowup ? (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-300/40 bg-amber-400/18 px-3.5 py-1 text-xs font-medium text-amber-100 shadow-[0_0_18px_rgba(251,191,36,0.18)]">
                  <Clock className="w-3.5 h-3.5 text-amber-200" />
                  <span>延后 {payload.snoozeMinutes} 分钟到了 · 别再硬撑</span>
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-300/38 bg-emerald-400/16 px-3.5 py-1 text-xs font-medium text-emerald-100 shadow-[0_0_18px_rgba(52,211,153,0.18)]">
                  <Sparkles className="w-3.5 h-3.5 text-emerald-200" />
                  <span>专注完成 · 已深度专注 {payload.focusMinutes} 分钟</span>
                </span>
              )}
              {payload.isPreview && (
                <span className="inline-flex items-center gap-1 rounded-full border border-sky-200/30 bg-sky-400/15 px-2.5 py-0.5 text-[11px] text-sky-100">
                  <Eye className="w-3 h-3" />
                  预览
                </span>
              )}
            </div>

            <span className="text-[11px] tracking-wide text-emerald-100/60">
              点击下方确认后退出全屏
            </span>
          </div>

          {/* Sleek Luminous Star Birth Ribbon (if earnedStar exists) */}
          {earnedStar && (
            <div
              className="mb-4 flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 backdrop-blur-md"
              style={{
                background: earnedStar.isGem
                  ? 'linear-gradient(120deg, rgba(167, 139, 250, 0.20) 0%, rgba(56, 189, 248, 0.16) 55%, rgba(52, 211, 153, 0.14) 100%)'
                  : 'linear-gradient(120deg, rgba(52, 211, 153, 0.16) 0%, rgba(56, 189, 248, 0.14) 100%)',
                borderColor: earnedStar.isGem
                  ? 'rgba(196, 181, 253, 0.38)'
                  : 'rgba(167, 243, 208, 0.28)',
              }}
            >
              <div
                className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full"
                style={{
                  background: `radial-gradient(circle, ${earnedStar.colorHex}55 0%, rgba(255,255,255,0.08) 72%)`,
                  boxShadow: `0 0 18px ${earnedStar.colorHex}66`,
                }}
              >
                <FourPointStarSvg
                  className="w-4.5 h-4.5"
                  color={earnedStar.isGem ? earnedStar.colorHex : '#fef3c7'}
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-white">
                  {earnedStar.isGem && (
                    <Gem className="w-3.5 h-3.5 shrink-0" style={{ color: earnedStar.colorHex }} />
                  )}
                  <span>
                    {earnedStar.isGem
                      ? `稀有宝石星诞生！${earnedGemDef ? ` · ${earnedGemDef.name}` : ''}`
                      : '已为你点亮新星'}
                  </span>
                </div>
                <div className="text-[11px] text-emerald-100/80 truncate mt-0.5">
                  {earnedStar.label} · {earnedConstellationName}
                </div>
              </div>
            </div>
          )}

          {/* Calm Editorial Headline & Subtitle */}
          <div className="mb-4">
            <h1 className="font-editorial text-2xl sm:text-[28px] font-medium tracking-wide text-white leading-snug mb-1.5">
              该休息啦，离开屏幕歇一歇
            </h1>
            <p className="text-xs sm:text-[13px] text-emerald-50/72 leading-relaxed">
              喝口温水、远眺放松眼睛、去趟洗手间；确认后退出全屏，休息完随时开启下一轮。
            </p>
          </div>

          {/* 本轮专注监督报告卡片 */}
          {report && reportMetrics && (
            <div className="mb-4 rounded-2xl border border-white/14 bg-slate-950/36 p-4 backdrop-blur-md">
              <div className="flex items-center justify-between gap-2 mb-2.5">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-medium text-emerald-100/80">本轮专注率</span>
                  <span className="text-lg font-semibold tabular-nums text-white">
                    {report.focusScorePct}%
                  </span>
                </div>

                {reportMetrics.zeroDistraction ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300/35 bg-emerald-400/16 px-2.5 py-0.5 text-[11px] font-medium text-emerald-100">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300" />
                    全程零分心
                  </span>
                ) : (
                  <span className="inline-flex items-center gap-1 rounded-full border border-rose-300/35 bg-rose-400/16 px-2.5 py-0.5 text-[11px] font-medium text-rose-100 tabular-nums">
                    <span className="h-1.5 w-1.5 rounded-full bg-rose-300" />
                    分心 {report.distractionEvents} 次 · {formatDurationCn(report.distractedSeconds)}
                  </span>
                )}
              </div>

              {/* Crisp 3-Segment Rounded Progress Bar */}
              <div className="h-2.5 w-full overflow-hidden rounded-full bg-white/10 flex gap-0.5 p-[1px] mb-3">
                {reportMetrics.focusedPct > 0 && (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-emerald-400 to-teal-300 transition-all duration-500"
                    style={{ width: `${reportMetrics.focusedPct}%` }}
                    title={`专注 ${Math.round(reportMetrics.focusedPct)}%`}
                  />
                )}
                {reportMetrics.neutralPct > 0 && (
                  <div
                    className="h-full rounded-full bg-slate-400/75 transition-all duration-500"
                    style={{ width: `${reportMetrics.neutralPct}%` }}
                    title={`中性 ${Math.round(reportMetrics.neutralPct)}%`}
                  />
                )}
                {reportMetrics.distractedPct > 0 && (
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-rose-400 to-pink-400 transition-all duration-500"
                    style={{ width: `${reportMetrics.distractedPct}%` }}
                    title={`分心 ${Math.round(reportMetrics.distractedPct)}%`}
                  />
                )}
              </div>

              {/* Top 3 耗时软件行 */}
              {reportMetrics.topThree.length > 0 && (
                <div className="space-y-1.5">
                  {reportMetrics.topThree.map((item, idx) => {
                    const dotColor =
                      item.category === 'focused'
                        ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.7)]'
                        : item.category === 'distracted'
                          ? 'bg-rose-400 shadow-[0_0_8px_rgba(251,113,133,0.7)]'
                          : 'bg-slate-400';
                    return (
                      <div
                        key={`${item.label}-${idx}`}
                        className="flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className={`h-2 w-2 rounded-full shrink-0 ${dotColor}`} />
                          <span className="truncate text-slate-100/92">{item.label}</span>
                        </div>
                        <span className="shrink-0 text-[11px] text-slate-300/85 tabular-nums">
                          {formatDurationCn(item.seconds)}
                        </span>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          {/* 互动式 4 项护眼喝水拉伸清单 */}
          <div className="mb-5">
            <div className="flex items-center justify-between mb-2">
              <span className="text-xs font-medium tracking-wider text-emerald-100/80">
                护眼小憩清单
              </span>
              <span className="text-[11px] tabular-nums text-emerald-200/75">
                已完成 {checkedIndices.size}/{checklist.length}
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2">
              {checklist.map((item, idx) => {
                const checked = checkedIndices.has(idx);
                return (
                  <button
                    key={`${item}-${idx}`}
                    type="button"
                    onClick={() => toggleChecklistItem(idx)}
                    className={`group flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition-all duration-200 cursor-pointer ${
                      checked
                        ? 'border-emerald-300/42 bg-emerald-400/16 text-emerald-50/75'
                        : 'border-white/14 bg-white/[0.05] text-slate-100 hover:border-emerald-200/30 hover:bg-white/[0.09]'
                    }`}
                  >
                    <span
                      className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition-all duration-200 ${
                        checked
                          ? 'border-emerald-300 bg-emerald-400 text-slate-950 shadow-[0_0_12px_rgba(52,211,153,0.55)]'
                          : 'border-white/35 bg-transparent group-hover:border-emerald-200/65'
                      }`}
                    >
                      {checked && (
                        <Check
                          className="w-3.5 h-3.5 stroke-[2.8]"
                          style={{ animation: 'brCheckPop 0.26s cubic-bezier(0.22, 1, 0.36, 1)' }}
                        />
                      )}
                    </span>
                    <span
                      className={`text-xs sm:text-[13px] leading-snug transition-all ${
                        checked ? 'line-through decoration-emerald-300/60 opacity-75' : ''
                      }`}
                    >
                      {item}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Action Buttons */}
          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => void handleDecision('confirm_rest')}
              disabled={submitting}
              className="w-full rounded-full border border-emerald-200/65 bg-gradient-to-r from-emerald-500/90 via-teal-500/90 to-cyan-500/85 px-6 py-3.5 text-sm sm:text-[15px] font-semibold tracking-wide text-white shadow-[0_14px_34px_rgba(16,185,129,0.34),inset_0_1.5px_0_rgba(255,255,255,0.55)] transition-all hover:brightness-105 active:scale-[0.99] cursor-pointer disabled:opacity-60"
            >
              {payload.isPreview ? '确认关闭预览' : '确认，我去休息（退出全屏）'}
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => void handleDecision('start_break_timer')}
                disabled={submitting}
                className="liquid-pill rounded-full px-4 py-2.5 text-xs font-medium text-emerald-50/92 hover:bg-white/20 transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                <Timer className="w-3.5 h-3.5 text-emerald-200 shrink-0" />
                <span>开启 {payload.breakMinutes} 分钟休息倒计时</span>
              </button>

              <button
                type="button"
                onClick={() => void handleDecision('snooze')}
                disabled={submitting}
                className="liquid-pill rounded-full px-4 py-2.5 text-xs font-medium text-amber-100/92 hover:bg-white/20 transition cursor-pointer disabled:opacity-60 flex items-center justify-center gap-1.5"
              >
                <Clock className="w-3.5 h-3.5 text-amber-200 shrink-0" />
                <span>手头正忙，先延后 {payload.snoozeMinutes} 分钟</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export default BreakReminderView;
