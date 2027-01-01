import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Sparkles, X } from 'lucide-react';
import type { DistractionNudge } from '@shared/types';
import { getClient } from '@/lib/clientBridge';

export const NudgeToastView: React.FC = () => {
  const client = useMemo(() => getClient(), []);
  const [nudge, setNudge] = useState<DistractionNudge | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.body.classList.add('transparent-window');
    let active = true;

    client
      .getPendingNudge()
      .then((initial) => {
        if (active && initial) {
          setNudge(initial);
          setBusy(false);
        }
      })
      .catch(() => {});

    const unsub = client.subscribeNudge((next) => {
      if (active) {
        setNudge(next);
        setBusy(false);
      }
    });

    return () => {
      active = false;
      unsub();
      document.body.classList.remove('transparent-window');
    };
  }, [client]);

  const handleDismiss = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    try {
      await client.dismissNudge();
    } catch {
      setBusy(false);
    }
  }, [busy, client]);

  const handleWhitelist = useCallback(async () => {
    if (busy || !nudge?.ruleToken) return;
    setBusy(true);
    try {
      await client.addWhitelistRule(nudge.ruleToken);
      if (nudge.isPreview) {
        await client.dismissNudge();
      }
    } catch {
      setBusy(false);
    }
  }, [busy, client, nudge]);

  if (!nudge) {
    return <div className="w-full h-full bg-transparent" />;
  }

  const hasRuleToken = Boolean(nudge.ruleToken && nudge.ruleToken.trim().length > 0);

  return (
    <div className="w-full h-full p-2.5 flex items-center justify-center bg-transparent select-none overflow-hidden">
      <style>{`
        @keyframes nudgeSlideIn {
          0% { opacity: 0; transform: translateY(10px) scale(0.97); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes nudgePulseRing {
          0% { transform: scale(0.9); opacity: 0.78; }
          75% { transform: scale(2.2); opacity: 0; }
          100% { transform: scale(2.2); opacity: 0; }
        }
      `}</style>

      <div
        className="relative w-full rounded-[22px] border border-rose-300/32 bg-[#0a1226]/92 px-4 py-3.5 text-slate-50 shadow-[0_18px_42px_rgba(4,8,24,0.68),0_0_24px_rgba(244,63,94,0.16),inset_0_1px_0_rgba(255,255,255,0.18)] overflow-hidden"
        style={{
          backdropFilter: 'blur(26px) saturate(160%)',
          WebkitBackdropFilter: 'blur(26px) saturate(160%)',
          animation: 'nudgeSlideIn 0.28s cubic-bezier(0.22, 1, 0.36, 1) forwards',
        }}
      >
        {/* Subtle Warm Coral-Rose Top Rim Glow */}
        <div
          className="pointer-events-none absolute inset-x-4 top-0 h-[1.5px]"
          style={{
            background:
              'linear-gradient(90deg, transparent, rgba(251, 113, 133, 0.85), rgba(253, 164, 175, 0.7), transparent)',
          }}
        />
        <div
          className="pointer-events-none absolute -top-10 left-1/2 -translate-x-1/2 h-16 w-48 rounded-full blur-2xl opacity-45"
          style={{
            background: 'radial-gradient(circle, rgba(251, 113, 133, 0.55) 0%, transparent 72%)',
          }}
        />

        {/* Top Row: Pulsing Rose Dot + Status + Dismiss Button */}
        <div className="relative z-10 flex items-center justify-between gap-2 mb-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="relative flex h-2.5 w-2.5 shrink-0 items-center justify-center">
              <span
                className="absolute inset-0 rounded-full bg-rose-400"
                style={{ animation: 'nudgePulseRing 1.9s ease-out infinite' }}
              />
              <span className="relative h-2 w-2 rounded-full bg-rose-300 shadow-[0_0_8px_rgba(251,113,133,0.95)]" />
            </div>
            <span className="text-xs font-semibold tracking-wide text-rose-100 truncate tabular-nums">
              正在专注中 · 已偏离 {nudge.streakSeconds} 秒
            </span>
            {nudge.isPreview && (
              <span className="shrink-0 rounded-full border border-white/20 bg-white/10 px-1.5 py-0.5 text-[10px] text-white/80">
                预览
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleDismiss()}
            disabled={busy}
            aria-label="关闭提醒"
            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-slate-300/80 hover:bg-white/12 hover:text-white transition cursor-pointer disabled:opacity-50"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Detail Line */}
        <p className="relative z-10 text-xs leading-relaxed text-slate-200/92 mb-3 break-words line-clamp-2">
          检测到切换到「<span className="font-medium text-white">{nudge.label}</span>
          」，处理完记得切回学习窗口。
        </p>

        {/* Bottom Actions */}
        <div className="relative z-10 flex items-center justify-end gap-2">
          {hasRuleToken && (
            <button
              type="button"
              onClick={() => void handleWhitelist()}
              disabled={busy}
              className="liquid-pill inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-[11px] font-medium text-slate-100 hover:bg-white/22 transition cursor-pointer disabled:opacity-50"
            >
              <CheckCircle2 className="w-3 h-3 text-emerald-300 shrink-0" />
              <span>这是学习，加白名单</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => void handleDismiss()}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-full border border-rose-200/55 px-3.5 py-1.5 text-[11px] font-semibold text-white shadow-[0_8px_20px_rgba(244,63,94,0.34),inset_0_1px_0_rgba(255,255,255,0.45)] transition hover:brightness-105 active:scale-[0.98] cursor-pointer disabled:opacity-50"
            style={{
              background:
                'linear-gradient(135deg, rgba(244, 63, 94, 0.92) 0%, rgba(251, 113, 133, 0.88) 100%)',
            }}
          >
            <Sparkles className="w-3 h-3 text-rose-50 shrink-0" />
            <span>回到专注</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default NudgeToastView;
