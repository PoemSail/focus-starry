import React, { useMemo, useState } from 'react';
import {
  Activity,
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flame,
  Gem,
  Monitor,
  ShieldCheck,
  Smartphone,
  Sparkles,
  Tag,
  Timer,
  TrendingUp,
} from 'lucide-react';
import type {
  AppState,
  FocusSession,
  InterceptionEvent,
  SessionActivityReport,
  StarRecord,
} from '@shared/types';
import { toDateKey, type ComputedStats } from '@shared/syncEngine';
import { formatDurationCn } from '@shared/activityTracker';

export interface CalendarStatsViewProps {
  state: AppState;
  stats: ComputedStats;
  onSelectGemStar: (star: StarRecord) => void;
}

const WEEKDAY_HEADERS = ['日', '一', '二', '三', '四', '五', '六'];

function formatMinutesReadable(totalMinutes: number): string {
  if (totalMinutes <= 0) return '0 分钟';
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m} 分钟`;
  if (m === 0) return `${h} 小时`;
  return `${h} 小时 ${m} 分`;
}

function splitHoursMinutes(totalMinutes: number): { hours: string; minutes: string } {
  const safe = Math.max(0, Math.round(totalMinutes));
  const h = Math.floor(safe / 60);
  const m = safe % 60;
  return {
    hours: String(h).padStart(2, '0'),
    minutes: String(m).padStart(2, '0'),
  };
}

function formatTimeHHMM(ts: number): string {
  const d = new Date(ts);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function formatDateKeyHeading(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return `${y}年${m}月${d}日`;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function getWeekdayShortFromDateKey(dateKey: string): string {
  const d = new Date(`${dateKey}T00:00:00`);
  return WEEKDAY_HEADERS[d.getDay()] ?? '';
}

/**
 * Finds the exact peak 2-hour window [startHour, (startHour + 1) % 24]
 * matching the displayed caption "HH:00 - HH:00".
 * On equal sums, prefers the window whose leading hour has the larger value
 * so a single isolated spike aligns cleanly at the start of the window.
 */
function findPeakWindow(
  buckets: number[]
): { startHour: number; secondHour: number; endHour: number; value: number } | null {
  const total = buckets.reduce((a, b) => a + b, 0);
  if (total <= 0) return null;
  let bestStart = 0;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    const pairSum = buckets[h] + buckets[(h + 1) % 24];
    if (
      pairSum > bestSum ||
      (pairSum === bestSum && buckets[h] > buckets[bestStart])
    ) {
      bestSum = pairSum;
      bestStart = h;
    }
  }
  return {
    startHour: bestStart,
    secondHour: (bestStart + 1) % 24,
    endHour: (bestStart + 2) % 24,
    value: bestSum,
  };
}

type TimelineItem =
  | { kind: 'star'; ts: number; star: StarRecord }
  | { kind: 'session'; ts: number; session: FocusSession }
  | { kind: 'interception'; ts: number; event: InterceptionEvent };

const SessionSupervisionCard: React.FC<{
  session: FocusSession;
  report: SessionActivityReport;
}> = ({ session, report }) => {
  const focusedTotal = Math.max(0, report.focusedSeconds + report.briefGlanceSeconds);
  const neutralTotal = Math.max(0, report.neutralSeconds);
  const distractedTotal = Math.max(0, report.distractedSeconds);
  const grandTotal = Math.max(1, focusedTotal + neutralTotal + distractedTotal);

  const focusedPct = Math.round((focusedTotal / grandTotal) * 100);
  const neutralPct = Math.round((neutralTotal / grandTotal) * 100);
  const distractedPct = Math.max(0, 100 - focusedPct - neutralPct);

  const scoreTone =
    report.focusScorePct >= 80
      ? 'bg-emerald-300/22 border-emerald-200/45 text-emerald-100'
      : report.focusScorePct >= 60
        ? 'bg-sky-300/22 border-sky-200/45 text-sky-100'
        : 'bg-amber-300/24 border-amber-200/45 text-amber-100';

  const top3 = report.topItems.slice(0, 3);

  return (
    <div className="p-4 rounded-[22px] bg-white/[0.11] border border-white/25 space-y-3">
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-xl bg-white/16 border border-white/30 flex items-center justify-center shrink-0">
            <Timer className="w-4 h-4 text-sky-100" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="text-xs sm:text-sm font-semibold text-white truncate">
                专注 · {session.tagName}（{session.actualMinutes} 分钟）
              </span>
              <span
                className={`text-[11px] font-semibold font-mono px-2.5 py-0.5 rounded-full border whitespace-nowrap ${scoreTone}`}
              >
                专注率 {report.focusScorePct}%
              </span>
            </div>
            <div className="text-[11px] text-white/70 mt-0.5">
              {session.mode === 'countdown' ? '倒计时' : '正计时'} ·{' '}
              {session.completed ? '完整达成' : '提前结算'}
              {report.distractionEvents > 0
                ? ` · 分心提醒 ${report.distractionEvents} 次`
                : ' · 全程零分心告警'}
            </div>
          </div>
        </div>
        <span className="text-[11px] font-mono text-white/75 shrink-0">
          {formatTimeHHMM(session.startedAt)}
        </span>
      </div>

      {/* 3-Segment Focus / Neutral / Distracted Bar */}
      <div className="space-y-1.5">
        <div className="h-2.5 rounded-full bg-white/12 border border-white/20 overflow-hidden flex p-0.5 gap-0.5">
          {focusedPct > 0 && (
            <div
              className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-teal-200 transition-all"
              style={{ width: `${focusedPct}%` }}
              title={`专注 ${formatDurationCn(focusedTotal)}`}
            />
          )}
          {neutralPct > 0 && (
            <div
              className="h-full rounded-full bg-white/65 transition-all"
              style={{ width: `${neutralPct}%` }}
              title={`中性 ${formatDurationCn(neutralTotal)}`}
            />
          )}
          {distractedPct > 0 && (
            <div
              className="h-full rounded-full bg-gradient-to-r from-rose-300 to-amber-200 transition-all"
              style={{ width: `${distractedPct}%` }}
              title={`分心 ${formatDurationCn(distractedTotal)}`}
            />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-white/75">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-300" />
            专注 {formatDurationCn(focusedTotal)}
          </span>
          {neutralTotal > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-white/70" />
              中性 {formatDurationCn(neutralTotal)}
            </span>
          )}
          {distractedTotal > 0 && (
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-rose-300" />
              分心 {formatDurationCn(distractedTotal)}
            </span>
          )}
        </div>
      </div>

      {/* Top 3 Apps / Websites Breakdown */}
      {top3.length > 0 && (
        <div className="pt-2 border-t border-white/15 flex flex-wrap gap-1.5">
          {top3.map((item, idx) => {
            const dotColor =
              item.category === 'focused'
                ? 'bg-emerald-300'
                : item.category === 'distracted'
                  ? 'bg-rose-300'
                  : 'bg-sky-200';
            return (
              <span
                key={`${item.label}-${idx}`}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.10] border border-white/20 text-[11px] text-white/90"
              >
                <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${dotColor}`} />
                <span className="truncate max-w-[140px]">{item.label}</span>
                <span className="font-mono text-white/75 shrink-0">
                  {formatDurationCn(item.seconds)}
                </span>
              </span>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const CalendarStatsView: React.FC<CalendarStatsViewProps> = ({
  state,
  stats,
  onSelectGemStar,
}) => {
  const now = useMemo(() => new Date(), []);
  const todayKey = useMemo(() => toDateKey(now.getTime()), [now]);

  const [heroScope, setHeroScope] = useState<'total' | 'today'>('total');
  const [barMetric, setBarMetric] = useState<'focus' | 'stars'>('focus');
  const [hourlyMode, setHourlyMode] = useState<'focus' | 'distract'>('focus');
  const [hoveredDayIdx, setHoveredDayIdx] = useState<number | null>(null);
  const [hoveredHour, setHoveredHour] = useState<number | null>(null);

  const [viewYear, setViewYear] = useState<number>(now.getFullYear());
  const [viewMonth, setViewMonth] = useState<number>(now.getMonth()); // 0..11
  const [selectedDateKey, setSelectedDateKey] = useState<string>(todayKey);

  // Average Focus Rate (%) across all sessions with activityReport
  const supervisionSummary = useMemo(() => {
    const reported = state.sessions.filter((s) => Boolean(s.activityReport));
    if (reported.length === 0) {
      return { count: 0, avgScorePct: null as number | null };
    }
    const sum = reported.reduce((acc, s) => acc + (s.activityReport?.focusScorePct ?? 0), 0);
    return {
      count: reported.length,
      avgScorePct: Math.round(sum / reported.length),
    };
  }, [state.sessions]);

  // 24-Hour distribution buckets for Focus Minutes & Interceptions/Distractions
  const hourlyStats = useMemo(() => {
    const focusHours = new Array<number>(24).fill(0);
    const distractHours = new Array<number>(24).fill(0);

    for (const sess of state.sessions) {
      const mins = Math.max(0, sess.actualMinutes);
      if (mins <= 0) continue;
      const startDate = new Date(sess.startedAt);
      const startHour = startDate.getHours();
      const startMinInHour = startDate.getMinutes();
      let remaining = mins;
      let cursorHour = startHour;
      let firstSlice = Math.min(remaining, 60 - startMinInHour);
      if (firstSlice <= 0) firstSlice = Math.min(remaining, 60);
      focusHours[cursorHour] += firstSlice;
      remaining -= firstSlice;
      let guard = 0;
      while (remaining > 0 && guard < 24) {
        cursorHour = (cursorHour + 1) % 24;
        const slice = Math.min(remaining, 60);
        focusHours[cursorHour] += slice;
        remaining -= slice;
        guard++;
      }

      if (sess.activityReport && sess.activityReport.distractionEvents > 0) {
        distractHours[startHour] += sess.activityReport.distractionEvents;
      }
    }

    for (const ev of state.interceptions) {
      const h = new Date(ev.timestamp).getHours();
      distractHours[h] += 1;
    }

    const focusPeak = findPeakWindow(focusHours);
    const distractPeak = findPeakWindow(distractHours);
    const focusMax = Math.max(0, ...focusHours);
    const distractMax = Math.max(0, ...distractHours);

    return {
      focusHours,
      distractHours,
      focusPeak,
      distractPeak,
      focusMax,
      distractMax,
    };
  }, [state.sessions, state.interceptions]);

  // 7-day glossy glass bar chart computations
  const chartData = stats.last7Days;
  const max7DayVal = useMemo(() => {
    const vals = chartData.map((d) => (barMetric === 'focus' ? d.focusMinutes : d.stars));
    return Math.max(0, ...vals);
  }, [chartData, barMetric]);

  const peak7DayIdx = useMemo(() => {
    if (max7DayVal <= 0) return -1;
    return chartData.findIndex(
      (d) => (barMetric === 'focus' ? d.focusMinutes : d.stars) === max7DayVal
    );
  }, [chartData, barMetric, max7DayVal]);

  const active7DayPoint =
    hoveredDayIdx !== null
      ? chartData[hoveredDayIdx]
      : peak7DayIdx >= 0
        ? chartData[peak7DayIdx]
        : chartData[chartData.length - 1];

  const handlePrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const handleNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleJumpToday = () => {
    const today = new Date();
    setViewYear(today.getFullYear());
    setViewMonth(today.getMonth());
    setSelectedDateKey(toDateKey(today.getTime()));
  };

  const handleSelectDateKey = (dateKey: string) => {
    const [y, m] = dateKey.split('-').map(Number);
    if (!Number.isNaN(y) && !Number.isNaN(m)) {
      setViewYear(y);
      setViewMonth(m - 1);
    }
    setSelectedDateKey(dateKey);
  };

  // Calendar cells for viewYear / viewMonth
  const calendarCells = useMemo(() => {
    const firstDayWeekday = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: ({ day: number; dateKey: string } | null)[] = [];
    for (let i = 0; i < firstDayWeekday; i++) cells.push(null);
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({
        day: d,
        dateKey: `${viewYear}-${pad2(viewMonth + 1)}-${pad2(d)}`,
      });
    }
    while (cells.length % 7 !== 0) cells.push(null);
    return cells;
  }, [viewYear, viewMonth]);

  // Unified timeline for selectedDateKey
  const selectedDaySummary = stats.dailyMap[selectedDateKey];
  const selectedTimeline = useMemo<TimelineItem[]>(() => {
    const items: TimelineItem[] = [];
    for (const star of state.stars) {
      if (toDateKey(star.createdAt) === selectedDateKey) {
        items.push({ kind: 'star', ts: star.createdAt, star });
      }
    }
    for (const session of state.sessions) {
      if (toDateKey(session.startedAt) === selectedDateKey) {
        items.push({ kind: 'session', ts: session.startedAt, session });
      }
    }
    for (const event of state.interceptions) {
      if (toDateKey(event.timestamp) === selectedDateKey) {
        items.push({ kind: 'interception', ts: event.timestamp, event });
      }
    }
    return items.sort((a, b) => b.ts - a.ts);
  }, [state.stars, state.sessions, state.interceptions, selectedDateKey]);

  const totalTagMinutes = useMemo(
    () => stats.tagBreakdown.reduce((acc, item) => acc + item.minutes, 0),
    [stats.tagBreakdown]
  );

  const heroMinutes = heroScope === 'total' ? stats.totalFocusMinutes : stats.todayFocusMinutes;
  const heroSplit = splitHoursMinutes(heroMinutes);

  const activeHourlyBuckets =
    hourlyMode === 'focus' ? hourlyStats.focusHours : hourlyStats.distractHours;
  const activeHourlyMax =
    hourlyMode === 'focus' ? hourlyStats.focusMax : hourlyStats.distractMax;
  const activeHourlyPeak =
    hourlyMode === 'focus' ? hourlyStats.focusPeak : hourlyStats.distractPeak;

  // Exact peak 2-hour window set [peakStartHour, (peakStartHour + 1) % 24]
  // guarantees the coral .glass-bar-peak highlight matches the bottom caption 100%
  const peakHourSet = useMemo(() => {
    if (!activeHourlyPeak) return null;
    return new Set<number>([activeHourlyPeak.startHour, activeHourlyPeak.secondHour]);
  }, [activeHourlyPeak]);

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-5 sm:py-6 space-y-6 pb-20">
      {/* =================================================================== */}
      {/* HERO LIQUID-GLASS TELEMETRY BANNER */}
      {/* =================================================================== */}
      <section className="liquid-glass-strong rounded-[30px] p-5 sm:p-7 relative overflow-hidden">
        <div className="pointer-events-none absolute -top-24 -right-20 w-72 h-72 rounded-full bg-white/18 blur-3xl" />

        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          {/* Left: Monumental Light-Weight Tabular Focus Readout */}
          <div className="space-y-3">
            <div className="flex items-center gap-3 flex-wrap">
              <div className="liquid-pill p-0.5 rounded-full inline-flex items-center">
                <button
                  type="button"
                  onClick={() => setHeroScope('total')}
                  className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                    heroScope === 'total'
                      ? 'liquid-pill-active font-semibold'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  累计专注
                </button>
                <button
                  type="button"
                  onClick={() => setHeroScope('today')}
                  className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap transition-all cursor-pointer ${
                    heroScope === 'today'
                      ? 'liquid-pill-active font-semibold'
                      : 'text-white/85 hover:text-white'
                  }`}
                >
                  今日专注
                </button>
              </div>
              <span className="text-xs text-white/70">
                {heroScope === 'total'
                  ? `今日已投入 ${stats.todayFocusMinutes} 分钟`
                  : `累计已投入 ${formatMinutesReadable(stats.totalFocusMinutes)}`}
              </span>
            </div>

            <div className="flex items-baseline gap-2 flex-wrap text-white">
              <span className="text-4xl sm:text-5xl font-light tabular-nums tracking-tight drop-shadow-[0_2px_10px_rgba(12,26,72,0.28)]">
                {heroSplit.hours}
              </span>
              <span className="text-sm sm:text-base text-white/75 font-normal mr-1">小时</span>
              <span className="text-4xl sm:text-5xl font-light tabular-nums tracking-tight drop-shadow-[0_2px_10px_rgba(12,26,72,0.28)]">
                {heroSplit.minutes}
              </span>
              <span className="text-sm sm:text-base text-white/75 font-normal">分钟</span>
            </div>
          </div>

          {/* Right: 4 Frosted Telemetry Stat Pods */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 lg:min-w-[540px]">
            <div className="rounded-[22px] bg-white/[0.11] border border-white/25 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/75">
                <span>总点亮星星</span>
                <Sparkles className="w-3.5 h-3.5 text-amber-100" />
              </div>
              <div className="text-2xl font-light tabular-nums text-white">{stats.totalStars}</div>
              <div className="text-[10px] text-white/70 tabular-nums">
                今日 +{stats.todayStars} · 宝石 {stats.totalGemStars}
              </div>
            </div>

            <div className="rounded-[22px] bg-white/[0.11] border border-white/25 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/75">
                <span>拦截克制率</span>
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-200" />
              </div>
              <div className="text-2xl font-light tabular-nums text-emerald-100">
                {stats.resistRatePercent}%
              </div>
              <div className="text-[10px] text-white/70 tabular-nums">
                克制 {stats.totalResisted} · 放行 {stats.totalAllowedOpens}
              </div>
            </div>

            <div className="rounded-[22px] bg-white/[0.11] border border-white/25 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/75">
                <span>连续自律天数</span>
                <Flame className="w-3.5 h-3.5 text-amber-200" />
              </div>
              <div className="text-2xl font-light tabular-nums text-white">
                {stats.currentStreakDays}
                <span className="text-xs text-white/70 ml-1">天</span>
              </div>
              <div className="text-[10px] text-white/70 tabular-nums">
                最长 {stats.bestStreakDays} 天
              </div>
            </div>

            <div className="rounded-[22px] bg-white/[0.11] border border-white/25 p-3.5 space-y-1">
              <div className="flex items-center justify-between text-[11px] text-white/75">
                <span>平均专注率</span>
                <Activity className="w-3.5 h-3.5 text-sky-100" />
              </div>
              <div className="text-2xl font-light tabular-nums text-sky-50">
                {supervisionSummary.avgScorePct !== null ? `${supervisionSummary.avgScorePct}%` : '--'}
              </div>
              <div className="text-[10px] text-white/70 tabular-nums">
                {supervisionSummary.count > 0
                  ? `${supervisionSummary.count} 次监督成绩单`
                  : '待记录监督会话'}
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* =================================================================== */}
      {/* GLASS ANALYTICS ROW (7-Day Capsules + 24h Curve) */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: 3D Glossy Glass Bar Chart (近 7 日) */}
        <section className="lg:col-span-6 liquid-glass rounded-[28px] p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <TrendingUp className="w-4 h-4 text-sky-100" />
              <h2 className="text-base font-semibold text-white">近 7 日专注与星光趋势</h2>
            </div>

            <div className="liquid-pill p-0.5 rounded-full inline-flex items-center">
              <button
                type="button"
                onClick={() => setBarMetric('focus')}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  barMetric === 'focus'
                    ? 'liquid-pill-active font-semibold'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                专注时长
              </button>
              <button
                type="button"
                onClick={() => setBarMetric('stars')}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  barMetric === 'stars'
                    ? 'liquid-pill-active font-semibold'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                点亮星星
              </button>
            </div>
          </div>

          {/* 3D Glossy Glass Capsule Bars with Honest Zero Baseline & Exact Proportionality */}
          <div className="grid grid-cols-7 gap-2.5 sm:gap-3.5 items-end pt-2">
            {chartData.map((d, idx) => {
              const val = barMetric === 'focus' ? d.focusMinutes : d.stars;
              const isPeak = idx === peak7DayIdx && max7DayVal > 0;
              const isHovered = hoveredDayIdx === idx;
              const heightPct =
                max7DayVal > 0 && val > 0 ? Math.min(100, (val / max7DayVal) * 100) : 0;
              const weekdayLabel = getWeekdayShortFromDateKey(d.dateKey);

              return (
                <button
                  key={d.dateKey}
                  type="button"
                  onMouseEnter={() => setHoveredDayIdx(idx)}
                  onMouseLeave={() => setHoveredDayIdx(null)}
                  onClick={() => handleSelectDateKey(d.dateKey)}
                  className="flex flex-col items-center gap-2 group cursor-pointer"
                >
                  {/* Numeric Value Micro-Label */}
                  <span
                    className={`text-[10px] font-mono tabular-nums transition-opacity ${
                      isHovered || isPeak
                        ? 'text-white font-semibold opacity-100'
                        : val > 0
                          ? 'text-white/75 opacity-85'
                          : 'text-white/35 opacity-60'
                    }`}
                  >
                    {barMetric === 'focus' ? `${d.focusMinutes}m` : `★${d.stars}`}
                  </span>

                  {/* Frosted Vertical Track Slot + Honest Bar or Subtle Flat Zero Baseline Dot */}
                  <div
                    className={`w-full max-w-[34px] h-40 rounded-full bg-white/[0.09] border p-1 flex flex-col justify-end items-center transition-all ${
                      isHovered
                        ? 'border-white/55 bg-white/[0.15]'
                        : 'border-white/20'
                    }`}
                  >
                    {val > 0 ? (
                      <div
                        className={`w-full rounded-full transition-all duration-500 ${
                          isPeak ? 'glass-bar-peak' : 'glass-bar-capsule'
                        }`}
                        style={{ height: `${heightPct}%`, minHeight: '4px' }}
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className="w-2.5 h-1 rounded-full bg-white/25 mb-0.5"
                      />
                    )}
                  </div>

                  {/* Crisp Weekday & Short Date Labels */}
                  <div className="text-center leading-tight">
                    <div
                      className={`text-xs font-medium ${
                        d.dateKey === selectedDateKey || isPeak
                          ? 'text-white font-semibold'
                          : 'text-white/80'
                      }`}
                    >
                      {weekdayLabel}
                    </div>
                    <div className="text-[10px] font-mono text-white/55 mt-0.5">{d.label}</div>
                  </div>
                </button>
              );
            })}
          </div>

          {/* Interactive Readout Pill */}
          {active7DayPoint && (
            <div className="liquid-pill px-4 py-2 rounded-full text-xs flex flex-wrap items-center justify-between gap-2 text-white/90">
              <span className="font-mono font-semibold text-white">{active7DayPoint.dateKey}</span>
              <div className="flex items-center gap-3 tabular-nums">
                <span>专注 {active7DayPoint.focusMinutes} 分钟</span>
                <span>点亮 {active7DayPoint.stars} 颗星</span>
                <span>克制 {active7DayPoint.resisted} 次</span>
              </div>
            </div>
          )}
        </section>

        {/* Right: 24-Hour Distribution Card */}
        <section className="lg:col-span-6 liquid-glass rounded-[28px] p-5 sm:p-6 flex flex-col justify-between space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-sky-100" />
              <h2 className="text-base font-semibold text-white">什么时候最投入 / 易分心</h2>
            </div>

            <div className="liquid-pill p-0.5 rounded-full inline-flex items-center">
              <button
                type="button"
                onClick={() => setHourlyMode('focus')}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  hourlyMode === 'focus'
                    ? 'liquid-pill-active font-semibold'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                最投入
              </button>
              <button
                type="button"
                onClick={() => setHourlyMode('distract')}
                className={`px-3 py-1 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all cursor-pointer ${
                  hourlyMode === 'distract'
                    ? 'liquid-pill-active font-semibold'
                    : 'text-white/85 hover:text-white'
                }`}
              >
                易分心
              </button>
            </div>
          </div>

          {/* 24-Bar Hourly Capsule Chart — Exact Peak 2-Hour Window Highlight & Zero Baseline Dots */}
          <div className="space-y-2.5 pt-2">
            <div className="h-44 flex items-end gap-1 sm:gap-1.5 px-1">
              {activeHourlyBuckets.map((val, hour) => {
                const inPeakWindow = Boolean(peakHourSet?.has(hour));
                const isPeakBar = inPeakWindow && val > 0;
                const heightPct =
                  activeHourlyMax > 0 && val > 0
                    ? Math.min(100, (val / activeHourlyMax) * 100)
                    : 0;
                const isHover = hoveredHour === hour;
                return (
                  <div
                    key={hour}
                    onMouseEnter={() => setHoveredHour(hour)}
                    onMouseLeave={() => setHoveredHour(null)}
                    className={`flex-1 h-full rounded-full p-[2px] flex flex-col justify-end items-center transition-colors cursor-pointer ${
                      inPeakWindow
                        ? 'bg-rose-200/[0.12] border border-rose-200/35 hover:border-rose-100/65'
                        : 'bg-white/[0.08] border border-white/15 hover:border-white/50'
                    }`}
                    title={`${pad2(hour)}:00 - ${pad2((hour + 1) % 24)}:00 · ${
                      hourlyMode === 'focus' ? `${Math.round(val)} 分钟` : `${val} 次`
                    }`}
                  >
                    {val > 0 ? (
                      <div
                        className={`w-full rounded-full transition-all duration-500 ${
                          isPeakBar ? 'glass-bar-peak' : 'glass-bar-capsule'
                        } ${isHover ? 'brightness-110' : ''}`}
                        style={{ height: `${heightPct}%`, minHeight: '4px' }}
                      />
                    ) : (
                      <span
                        aria-hidden="true"
                        className={`w-1.5 h-1 rounded-full mb-0.5 ${
                          inPeakWindow ? 'bg-rose-200/50' : 'bg-white/22'
                        }`}
                      />
                    )}
                  </div>
                );
              })}
            </div>

            {/* Clean 24h Time Axis */}
            <div className="flex items-center justify-between text-[10px] font-mono text-white/65 px-1">
              <span>00:00</span>
              <span>06:00</span>
              <span>12:00</span>
              <span>18:00</span>
              <span>24:00</span>
            </div>
          </div>

          {/* Bottom Insight Summary Pill (100% aligned with highlighted coral bars) */}
          <div className="liquid-pill px-4 py-2 rounded-full text-xs text-white/95 flex items-center justify-between gap-2">
            {hoveredHour !== null ? (
              <span className="tabular-nums">
                {pad2(hoveredHour)}:00 - {pad2((hoveredHour + 1) % 24)}:00 ·{' '}
                {hourlyMode === 'focus'
                  ? `累计专注 ${Math.round(activeHourlyBuckets[hoveredHour])} 分钟`
                  : `记录分心/拦截 ${activeHourlyBuckets[hoveredHour]} 次`}
              </span>
            ) : activeHourlyPeak ? (
              <span>
                过去记录中{' '}
                <strong className="font-mono text-white">
                  {pad2(activeHourlyPeak.startHour)}:00 - {pad2(activeHourlyPeak.endHour)}:00
                </strong>{' '}
                {hourlyMode === 'focus' ? '专注最密集' : '最容易触发分心拦截'}
              </span>
            ) : (
              <span className="text-white/75">
                {hourlyMode === 'focus'
                  ? '完成几次专注后，这里会自动发现你的黄金心流时段'
                  : '目前心境很稳，暂无分心高峰时段'}
              </span>
            )}
            <span className="text-[10px] px-2 py-0.5 rounded-full bg-rose-300/25 border border-rose-200/40 text-rose-100 shrink-0 whitespace-nowrap">
              2h 峰值窗口
            </span>
          </div>
        </section>
      </div>

      {/* =================================================================== */}
      {/* MONTHLY STARRY CALENDAR + RICH DAILY TIMELINE (w/ Supervision Cards)*/}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Monthly Starry Calendar */}
        <div className="xl:col-span-7 liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <Calendar className="w-4 h-4 text-sky-100" />
              <h2 className="text-base font-semibold text-white">拾星专注日历</h2>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handlePrevMonth}
                aria-label="上个月"
                className="p-1.5 rounded-full liquid-pill text-white/85 hover:text-white transition-colors cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <span className="px-3 text-sm font-semibold font-mono text-white min-w-[104px] text-center">
                {viewYear}年{viewMonth + 1}月
              </span>
              <button
                type="button"
                onClick={handleNextMonth}
                aria-label="下个月"
                className="p-1.5 rounded-full liquid-pill text-white/85 hover:text-white transition-colors cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleJumpToday}
                className="ml-1 px-3 py-1.5 rounded-full liquid-pill text-xs font-medium text-white hover:bg-white/25 transition-colors whitespace-nowrap cursor-pointer"
              >
                回到今天
              </button>
            </div>
          </div>

          {/* Weekday Header */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2 text-center">
            {WEEKDAY_HEADERS.map((w) => (
              <div key={w} className="text-[11px] font-medium text-white/70 py-1">
                {w}
              </div>
            ))}
          </div>

          {/* Day Cells */}
          <div className="grid grid-cols-7 gap-1.5 sm:gap-2">
            {calendarCells.map((cell, idx) => {
              if (!cell) {
                return <div key={`empty-${idx}`} className="h-16 sm:h-[74px]" />;
              }

              const entry = stats.dailyMap[cell.dateKey];
              const starCount = entry?.stars.length ?? 0;
              const focusMin = entry?.focusMinutes ?? 0;
              const hasGem = Boolean(entry?.stars.some((s) => s.isGem));
              const isToday = cell.dateKey === todayKey;
              const isSelected = cell.dateKey === selectedDateKey;

              const glowBg =
                starCount >= 6
                  ? 'bg-white/28 border-white/55 shadow-[inset_0_1px_0_rgba(255,255,255,0.65)]'
                  : starCount >= 3
                    ? 'bg-white/20 border-white/38'
                    : starCount >= 1
                      ? 'bg-white/13 border-white/26'
                      : 'bg-white/[0.05] border-white/12 hover:bg-white/[0.10]';

              return (
                <button
                  key={cell.dateKey}
                  type="button"
                  onClick={() => setSelectedDateKey(cell.dateKey)}
                  className={`h-16 sm:h-[74px] rounded-2xl p-1.5 sm:p-2 border transition-all flex flex-col justify-between text-left cursor-pointer relative ${glowBg} ${
                    isSelected
                      ? 'ring-2 ring-white border-white shadow-[0_0_24px_rgba(255,255,255,0.34)]'
                      : isToday
                        ? 'ring-1 ring-amber-200/80'
                        : ''
                  }`}
                >
                  <div className="flex items-center justify-between w-full">
                    <span
                      className={`text-xs font-mono ${
                        isSelected
                          ? 'text-white font-bold'
                          : isToday
                            ? 'text-amber-100 font-semibold'
                            : starCount > 0
                              ? 'text-white font-medium'
                              : 'text-white/65'
                      }`}
                    >
                      {cell.day}
                    </span>
                    {hasGem && (
                      <span
                        title="当日诞育宝石星"
                        className="w-2 h-2 rounded-full bg-amber-200 shadow-[0_0_8px_rgba(253,230,138,0.95)]"
                      />
                    )}
                  </div>

                  {/* Star Badges + Focus Minutes */}
                  <div className="space-y-1 w-full">
                    {starCount > 0 && (
                      <div className="flex items-center gap-0.5 flex-wrap">
                        {Array.from({ length: Math.min(4, starCount) }).map((_, dotIdx) => (
                          <span
                            key={dotIdx}
                            className="w-1.5 h-1.5 rounded-full bg-white shadow-[0_0_6px_rgba(255,255,255,0.95)]"
                          />
                        ))}
                        {starCount > 4 && (
                          <span className="text-[9px] font-mono text-white leading-none ml-0.5">
                            +{starCount - 4}
                          </span>
                        )}
                      </div>
                    )}
                    {focusMin > 0 && (
                      <div className="text-[10px] font-mono text-sky-100 leading-none truncate">
                        {focusMin}m
                      </div>
                    )}
                  </div>
                </button>
              );
            })}
          </div>

          {/* Legend */}
          <div className="flex items-center justify-between text-[11px] text-white/70 pt-1">
            <div className="flex items-center gap-2">
              <span>星光密度</span>
              <span className="w-3.5 h-3.5 rounded-md bg-white/[0.06] border border-white/15" />
              <span className="w-3.5 h-3.5 rounded-md bg-white/14 border border-white/25" />
              <span className="w-3.5 h-3.5 rounded-md bg-white/22 border border-white/40" />
              <span className="w-3.5 h-3.5 rounded-md bg-white/32 border border-white/60" />
            </div>
            <div className="flex items-center gap-1.5">
              <span className="w-2 h-2 rounded-full bg-amber-200" />
              <span>含宝石星</span>
            </div>
          </div>
        </div>

        {/* Selected Day Starry Timeline + Focus Supervision Scorecards */}
        <div className="xl:col-span-5 liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="space-y-2">
            <h2 className="text-base font-semibold text-white">
              {formatDateKeyHeading(selectedDateKey)} · 星空时间轴
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="liquid-pill px-3 py-0.5 rounded-full text-white font-mono">
                {selectedDaySummary?.stars.length ?? 0} 颗星
              </span>
              <span className="liquid-pill px-3 py-0.5 rounded-full text-sky-100 font-mono">
                {selectedDaySummary?.focusMinutes ?? 0} 分钟专注
              </span>
              <span className="liquid-pill px-3 py-0.5 rounded-full text-emerald-100 font-mono">
                {selectedDaySummary?.resistedCount ?? 0} 次克制
              </span>
            </div>
          </div>

          {selectedTimeline.length === 0 ? (
            <div className="py-16 text-center space-y-2">
              <Sparkles className="w-6 h-6 text-white/45 mx-auto" />
              <div className="text-sm text-white/80">这一天的夜空很安静</div>
              <div className="text-xs text-white/60">
                点亮星星、专注监督成绩单与守护拦截记录都会按时间呈现在这里
              </div>
            </div>
          ) : (
            <div className="space-y-3 max-h-[500px] overflow-y-auto pr-1">
              {selectedTimeline.map((item) => {
                if (item.kind === 'session') {
                  const sess = item.session;
                  if (sess.activityReport) {
                    return (
                      <SessionSupervisionCard
                        key={`sess-${sess.id}`}
                        session={sess}
                        report={sess.activityReport}
                      />
                    );
                  }
                  return (
                    <div
                      key={`sess-${sess.id}`}
                      className="p-3.5 rounded-[20px] bg-white/[0.09] border border-white/22 flex items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <Timer className="w-4 h-4 text-sky-100 shrink-0" />
                        <div className="min-w-0">
                          <div className="text-xs font-semibold text-white truncate">
                            专注 · {sess.tagName}（{sess.actualMinutes} 分钟）
                          </div>
                          <div className="text-[11px] text-white/70">
                            {sess.mode === 'countdown' ? '倒计时' : '正计时'} ·{' '}
                            {sess.completed ? '完整达成' : '提前结算'}
                          </div>
                        </div>
                      </div>
                      <span className="text-[11px] font-mono text-white/75 shrink-0">
                        {formatTimeHHMM(sess.startedAt)}
                      </span>
                    </div>
                  );
                }

                if (item.kind === 'star') {
                  const s = item.star;
                  return (
                    <div
                      key={`star-${s.id}`}
                      className="p-3.5 rounded-[20px] bg-white/[0.09] border border-white/22 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0"
                            style={{
                              backgroundColor: s.colorHex,
                              boxShadow: `0 0 10px ${s.colorHex}`,
                            }}
                          />
                          <span className="text-xs font-semibold text-white truncate">
                            {s.label}
                          </span>
                          {s.isGem && (
                            <span className="inline-flex items-center gap-0.5 text-[10px] px-2 py-0.5 rounded-full bg-amber-200/22 text-amber-100 border border-amber-100/40 shrink-0">
                              <Gem className="w-2.5 h-2.5" /> 宝石星
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] font-mono text-white/70 shrink-0">
                          {formatTimeHHMM(s.createdAt)}
                        </span>
                      </div>
                      <p className="text-[11px] text-white/75 leading-relaxed pl-4">
                        {s.poeticNote}
                      </p>
                      <div className="flex items-center justify-between pl-4 pt-0.5">
                        <span className="inline-flex items-center gap-1 text-[10px] text-white/60">
                          {s.device === 'mobile' ? (
                            <>
                              <Smartphone className="w-3 h-3" /> 手机端
                            </>
                          ) : (
                            <>
                              <Monitor className="w-3 h-3" /> Windows 端
                            </>
                          )}
                        </span>
                        {s.isGem && (
                          <button
                            type="button"
                            onClick={() => onSelectGemStar(s)}
                            className="text-[11px] text-amber-100 hover:text-white underline underline-offset-2 cursor-pointer"
                          >
                            全屏 3D 赏析
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }

                const ev = item.event;
                const resisted =
                  ev.outcome === 'resisted' || ev.outcome === 'timeout_resisted';
                return (
                  <div
                    key={`ev-${ev.id}`}
                    className={`p-3.5 rounded-[20px] border flex items-center justify-between gap-3 ${
                      resisted
                        ? 'bg-emerald-300/12 border-emerald-200/30'
                        : 'bg-amber-300/12 border-amber-200/30'
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <ShieldCheck
                        className={`w-4 h-4 shrink-0 ${
                          resisted ? 'text-emerald-200' : 'text-amber-200'
                        }`}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          {ev.displayName}{' '}
                          <span
                            className={`text-[11px] font-medium ml-1 ${
                              resisted ? 'text-emerald-100' : 'text-amber-100'
                            }`}
                          >
                            {ev.outcome === 'resisted'
                              ? '· 温柔克制'
                              : ev.outcome === 'timeout_resisted'
                                ? '· 到时放下'
                                : ev.outcome === 'timeout_extended'
                                  ? `· 延长 ${ev.grantedMinutes ?? 0} 分钟`
                                  : `· 限时放行 ${ev.grantedMinutes ?? 0} 分钟`}
                          </span>
                        </div>
                        {ev.reason && (
                          <div className="text-[11px] text-white/75 truncate mt-0.5">
                            理由：{ev.reason}
                          </div>
                        )}
                      </div>
                    </div>
                    <span className="text-[11px] font-mono text-white/70 shrink-0">
                      {formatTimeHHMM(ev.timestamp)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* =================================================================== */}
      {/* DUAL-COLUMN INSIGHTS: Focus Tag Breakdown + Guarded App Ranking     */}
      {/* =================================================================== */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Left: Focus Tag Breakdown */}
        <div className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Tag className="w-4 h-4 text-sky-100" />
              <h2 className="text-base font-semibold text-white">专注标签分布</h2>
            </div>
            <span className="text-xs font-mono text-white/75">
              {formatMinutesReadable(totalTagMinutes)}
            </span>
          </div>

          {stats.tagBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-white/70">
              完成一次专注计时后，这里将呈现你的精力投入分布。
            </div>
          ) : (
            <div className="space-y-3.5">
              {stats.tagBreakdown.map((item) => {
                const pct =
                  totalTagMinutes > 0 ? Math.round((item.minutes / totalTagMinutes) * 100) : 0;
                return (
                  <div key={item.tagId} className="space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0"
                          style={{
                            backgroundColor: item.color,
                            boxShadow: `0 0 10px ${item.color}`,
                          }}
                        />
                        <span className="font-medium text-white truncate">
                          {item.tagName}
                        </span>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 font-mono">
                        <span className="text-white">{formatMinutesReadable(item.minutes)}</span>
                        <span className="text-white/70 w-9 text-right">{pct}%</span>
                      </div>
                    </div>
                    <div className="h-2.5 rounded-full bg-white/12 border border-white/20 overflow-hidden p-0.5">
                      {item.minutes > 0 && (
                        <div
                          className="h-full rounded-full transition-all duration-500"
                          style={{
                            width: `${pct}%`,
                            minWidth: '4px',
                            backgroundColor: item.color,
                            boxShadow: `0 0 14px ${item.color}88`,
                          }}
                        />
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right: Guarded Software Ranking */}
        <div className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-200" />
              <h2 className="text-base font-semibold text-white">守护软件排行</h2>
            </div>
            <span className="text-xs text-white/70">克制 vs 放行</span>
          </div>

          {stats.appBreakdown.length === 0 ? (
            <div className="py-10 text-center text-xs text-white/70">
              尚未产生拦截或克制记录；开启守护后将统计各软件的克制战绩。
            </div>
          ) : (
            <div className="space-y-3.5">
              {stats.appBreakdown.map((app) => {
                const total = app.resisted + app.allowed;
                const resistPct = total > 0 ? Math.round((app.resisted / total) * 100) : 100;
                return (
                  <div
                    key={app.processName}
                    className="p-3.5 rounded-2xl bg-white/[0.09] border border-white/20 space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="font-semibold text-white">{app.displayName}</span>
                        <span className="ml-2 text-[10px] font-mono text-white/60">
                          {app.processName}
                        </span>
                      </div>
                      <span className="font-mono font-semibold text-emerald-100 shrink-0">
                        克制率 {resistPct}%
                      </span>
                    </div>

                    <div className="h-2 rounded-full bg-white/15 overflow-hidden flex p-0.5 gap-0.5">
                      {resistPct > 0 && (
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-emerald-300 to-sky-200 transition-all duration-500"
                          style={{ width: `${resistPct}%` }}
                        />
                      )}
                      {100 - resistPct > 0 && (
                        <div
                          className="h-full rounded-full bg-amber-200/80 transition-all duration-500"
                          style={{ width: `${100 - resistPct}%` }}
                        />
                      )}
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-white/75">
                      <span>
                        克制 <strong className="text-emerald-100 font-mono">{app.resisted}</strong> 次
                        · 放行 <strong className="text-amber-100 font-mono">{app.allowed}</strong> 次
                      </span>
                      <span className="font-mono">累计放行 {app.minutes} 分钟</span>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
