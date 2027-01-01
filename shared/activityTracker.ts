import type {
  ActivityBreakdownItem,
  ActivityCategory,
  DistractionNudge,
  LiveMonitorState,
  SessionActivityReport,
} from './types';
import type { ClassifiedActivity } from './activityClassifier';

export function formatDurationCn(seconds: number): string {
  const secs = Math.max(0, Math.round(seconds));
  if (secs < 60) return `${secs} 秒`;
  const mins = Math.floor(secs / 60);
  const rem = secs % 60;
  if (mins < 60) return rem ? `${mins} 分 ${rem} 秒` : `${mins} 分钟`;
  const hours = Math.floor(mins / 60);
  const remM = mins % 60;
  return remM ? `${hours} 小时 ${remM} 分` : `${hours} 小时`;
}

export function createIdleMonitorState(graceSeconds = 15): LiveMonitorState {
  return {
    active: false,
    category: 'ignored',
    currentLabel: '',
    inGraceBuffer: false,
    isDistractedAlert: false,
    streakSeconds: 0,
    graceSeconds,
  };
}

export function createSamplePreviewReport(focusMinutes = 45): SessionActivityReport {
  const totalS = Math.max(60, focusMinutes * 60);
  const f1 = Math.round(totalS * 0.56);
  const f2 = Math.round(totalS * 0.28);
  const n1 = Math.round(totalS * 0.06);
  const d1 = Math.round(totalS * 0.10);
  return {
    startedAt: new Date(Date.now() - totalS * 1000).toISOString(),
    endedAt: new Date().toISOString(),
    plannedMinutes: focusMinutes,
    focusedSeconds: f1 + f2,
    neutralSeconds: n1,
    distractedSeconds: d1,
    briefGlanceSeconds: 0,
    distractionEvents: 1,
    focusScorePct: 84,
    topItems: [
      { label: 'VS Code', category: 'focused', seconds: f1, ruleToken: 'code.exe' },
      { label: 'arXiv 论文', category: 'focused', seconds: f2, ruleToken: 'arxiv' },
      { label: '微信', category: 'distracted', seconds: d1, ruleToken: 'weixin.exe' },
    ],
  };
}

export class FocusSessionTracker {
  private graceSeconds: number;
  private cooldownSeconds: number;

  private startedAt = '';
  private plannedMinutes = 45;
  private active = false;

  private focusedSeconds = 0;
  private neutralSeconds = 0;
  private distractedSeconds = 0;
  private briefGlanceSeconds = 0;
  private distractionEvents = 0;

  private itemTotals = new Map<string, { category: Exclude<ActivityCategory, 'ignored'>; label: string; seconds: number; ruleToken: string }>();

  private distractStreak = 0;
  private streakConfirmed = false;
  private pendingBuffer: Array<{ label: string; token: string; secs: number }> = [];
  private sinceLastNudge = 0;

  private liveState: LiveMonitorState;

  constructor(graceSeconds = 15, cooldownSeconds = 60) {
    this.graceSeconds = Math.max(3, Math.round(graceSeconds));
    this.cooldownSeconds = Math.max(15, Math.round(cooldownSeconds));
    this.liveState = createIdleMonitorState(this.graceSeconds);
  }

  configure(graceSeconds: number, cooldownSeconds: number): void {
    this.graceSeconds = Math.max(3, Math.round(graceSeconds));
    this.cooldownSeconds = Math.max(15, Math.round(cooldownSeconds));
    this.liveState = { ...this.liveState, graceSeconds: this.graceSeconds };
  }

  isActive(): boolean {
    return this.active;
  }

  getLiveState(): LiveMonitorState {
    return { ...this.liveState };
  }

  /** Drop pre-toggle titles without losing durations or restarting the grace period. */
  redactCurrentLabels(): void {
    const labels = { focused: '专注活动', distracted: '分心活动', neutral: '其他活动', ignored: '' };
    const previous = Array.from(this.itemTotals.values());
    this.itemTotals.clear();
    for (const { category, seconds } of previous) {
      this.addItem(category, labels[category], '', seconds);
    }
    this.pendingBuffer = this.pendingBuffer.map(({ secs }) => ({ label: labels.distracted, token: '', secs }));
    this.liveState.currentLabel = labels[this.liveState.category];
  }

  beginSession(plannedMinutes: number, nowIso?: string): void {
    this.reset();
    this.active = true;
    this.plannedMinutes = Math.max(1, Math.round(plannedMinutes));
    this.startedAt = nowIso || new Date().toISOString();
    this.liveState = { ...createIdleMonitorState(this.graceSeconds), active: true };
  }

  reset(): void {
    this.active = false;
    this.startedAt = '';
    this.focusedSeconds = 0;
    this.neutralSeconds = 0;
    this.distractedSeconds = 0;
    this.briefGlanceSeconds = 0;
    this.distractionEvents = 0;
    this.itemTotals.clear();
    this.resetDistractionStreak(false);
    this.liveState = createIdleMonitorState(this.graceSeconds);
  }

  pauseStreak(): void {
    this.resetDistractionStreak(true);
    this.liveState = {
      active: this.active,
      category: 'ignored',
      currentLabel: '',
      inGraceBuffer: false,
      isDistractedAlert: false,
      streakSeconds: 0,
      graceSeconds: this.graceSeconds,
    };
  }

  private addItem(
    category: Exclude<ActivityCategory, 'ignored'>,
    label: string,
    ruleToken: string,
    dt: number
  ): void {
    if (dt <= 0 || !label) return;
    const key = `${category}|${label}`;
    const existing = this.itemTotals.get(key);
    if (!existing) {
      this.itemTotals.set(key, { category, label, seconds: dt, ruleToken });
    } else {
      existing.seconds += dt;
      if (ruleToken && !existing.ruleToken) existing.ruleToken = ruleToken;
    }
  }

  private flushPendingAsDistracted(): void {
    for (const item of this.pendingBuffer) {
      this.distractedSeconds += item.secs;
      this.addItem('distracted', item.label, item.token, item.secs);
    }
    this.pendingBuffer = [];
  }

  private resetDistractionStreak(forgiveBuffer: boolean): void {
    if (forgiveBuffer && this.pendingBuffer.length > 0 && !this.streakConfirmed) {
      for (const item of this.pendingBuffer) {
        this.briefGlanceSeconds += item.secs;
      }
    }
    this.pendingBuffer = [];
    this.distractStreak = 0;
    this.streakConfirmed = false;
    this.sinceLastNudge = 0;
  }

  recordSample(activity: ClassifiedActivity, dtSeconds: number): DistractionNudge | null {
    if (!this.active || dtSeconds <= 0) return null;
    const dt = Math.min(dtSeconds, 10);

    if (activity.category === 'ignored') return null;

    if (activity.category === 'distracted') {
      this.distractStreak += dt;
      if (!this.streakConfirmed) {
        this.pendingBuffer.push({
          label: activity.displayLabel,
          token: activity.ruleToken,
          secs: dt,
        });
        if (this.distractStreak >= this.graceSeconds) {
          this.streakConfirmed = true;
          this.distractionEvents += 1;
          this.flushPendingAsDistracted();
          this.sinceLastNudge = 0;
          this.liveState = {
            active: true,
            category: 'distracted',
            currentLabel: activity.displayLabel,
            inGraceBuffer: false,
            isDistractedAlert: true,
            streakSeconds: Math.floor(this.distractStreak),
            graceSeconds: this.graceSeconds,
          };
          return {
            label: activity.displayLabel,
            ruleToken: activity.ruleToken,
            streakSeconds: Math.floor(this.distractStreak),
            reason: activity.reason,
          };
        }
        this.liveState = {
          active: true,
          category: 'distracted',
          currentLabel: activity.displayLabel,
          inGraceBuffer: true,
          isDistractedAlert: false,
          streakSeconds: Math.floor(this.distractStreak),
          graceSeconds: this.graceSeconds,
        };
        return null;
      }

      // Already confirmed distracted
      this.distractedSeconds += dt;
      this.addItem('distracted', activity.displayLabel, activity.ruleToken, dt);
      this.sinceLastNudge += dt;
      this.liveState = {
        active: true,
        category: 'distracted',
        currentLabel: activity.displayLabel,
        inGraceBuffer: false,
        isDistractedAlert: true,
        streakSeconds: Math.floor(this.distractStreak),
        graceSeconds: this.graceSeconds,
      };
      if (this.sinceLastNudge >= this.cooldownSeconds) {
        this.sinceLastNudge = 0;
        return {
          label: activity.displayLabel,
          ruleToken: activity.ruleToken,
          streakSeconds: Math.floor(this.distractStreak),
          reason: activity.reason,
        };
      }
      return null;
    }

    // Returned to focused or neutral window
    this.resetDistractionStreak(true);
    if (activity.category === 'focused') {
      this.focusedSeconds += dt;
      this.addItem('focused', activity.displayLabel, activity.ruleToken, dt);
    } else {
      this.neutralSeconds += dt;
      this.addItem('neutral', activity.displayLabel, activity.ruleToken, dt);
    }

    this.liveState = {
      active: true,
      category: activity.category,
      currentLabel: activity.displayLabel,
      inGraceBuffer: false,
      isDistractedAlert: false,
      streakSeconds: 0,
      graceSeconds: this.graceSeconds,
    };
    return null;
  }

  snapshotReport(nowIso?: string, topN = 8): SessionActivityReport {
    const extraBrief = !this.streakConfirmed
      ? this.pendingBuffer.reduce((sum, item) => sum + item.secs, 0)
      : 0;
    const focused = Math.round(this.focusedSeconds * 10) / 10;
    const neutral = Math.round(this.neutralSeconds * 10) / 10;
    const distracted = Math.round(this.distractedSeconds * 10) / 10;
    const brief = Math.round((this.briefGlanceSeconds + extraBrief) * 10) / 10;
    const total = focused + neutral + distracted + brief;
    const focusScorePct =
      total <= 0 ? 100 : Math.max(0, Math.min(100, Math.round(((focused + brief) / total) * 100)));

    const topItems: ActivityBreakdownItem[] = Array.from(this.itemTotals.values())
      .filter((it) => it.seconds >= 1)
      .sort((a, b) => b.seconds - a.seconds)
      .slice(0, topN)
      .map((it) => ({
        label: it.label,
        category: it.category,
        seconds: Math.round(it.seconds * 10) / 10,
        ruleToken: it.ruleToken,
      }));

    return {
      startedAt: this.startedAt || new Date().toISOString(),
      endedAt: nowIso || new Date().toISOString(),
      plannedMinutes: this.plannedMinutes,
      focusedSeconds: focused,
      neutralSeconds: neutral,
      distractedSeconds: distracted,
      briefGlanceSeconds: brief,
      distractionEvents: this.distractionEvents,
      focusScorePct,
      topItems,
    };
  }

  finishSession(nowIso?: string, topN = 8): SessionActivityReport {
    this.resetDistractionStreak(true);
    const report = this.snapshotReport(nowIso, topN);
    this.active = false;
    this.liveState = createIdleMonitorState(this.graceSeconds);
    return report;
  }
}
