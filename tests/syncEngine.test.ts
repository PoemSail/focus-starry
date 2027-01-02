import { describe, expect, it } from 'vitest';
import {
  computeStats,
  createInitialState,
  evaluateGuardPolicy,
  findActiveScheduleShield,
  getAppTodayUsage,
  matchesGuardRule,
  mergeAppStates,
} from '../shared/syncEngine';
import { CONSTELLATIONS, createStarForReward, PLANETS } from '../shared/astronomy';
import type { GuardRule, TempUnlockGrant } from '../shared/types';

describe('astronomy & star progression', () => {
  it('assigns stars sequentially into constellations and awards Gem Stars every 5th star or >=45m focus', () => {
    let stars = [];
    for (let i = 1; i <= 7; i++) {
      const s = createStarForReward(stars, {
        id: `star-${i}`,
        createdAt: 1700000000000 + i * 1000,
        source: 'interception_resisted',
        device: 'windows',
        label: `克制 #${i}`,
      });
      stars.push(s);
    }

    // First 7 stars fill Orion completely
    expect(stars.every((s) => s.constellationId === CONSTELLATIONS[0].id)).toBe(true);
    expect(stars[4].isGem).toBe(true); // 5th star is Gem Star
    expect(stars[4].gemVariant).toBeTruthy();

    // 8th star automatically flows to Ursa Major
    const star8 = createStarForReward(stars, {
      id: 'star-8',
      createdAt: 1700000099000,
      source: 'focus_completed',
      device: 'mobile',
      label: '深度专注 50 分钟',
      durationMinutes: 50,
    });
    expect(star8.constellationId).toBe(CONSTELLATIONS[1].id);
    expect(star8.constellationNodeIndex).toBe(0);
    expect(star8.isGem).toBe(true); // >= 45m focus guarantees Gem Star
  });
});

describe('syncEngine CRDT/LWW deterministic merge', () => {
  it('merges stars, sessions, and interceptions without loss or duplication across Windows & Mobile', () => {
    const win = createInitialState('win-1', 1000);
    const mob = createInitialState('mob-1', 1000);

    const winStar = createStarForReward(win.stars, {
      id: 's-win-1',
      createdAt: 2000,
      source: 'interception_resisted',
      device: 'windows',
      label: '克制打开 Steam',
    });
    win.stars.push(winStar);
    win.settings.lanSyncPort = 18888;
    win.settings.lanSyncPin = '654321';

    const mobStar = createStarForReward(mob.stars, {
      id: 's-mob-1',
      createdAt: 3000,
      source: 'manual_restraint',
      device: 'mobile',
      label: '手机放下抖音',
    });
    mob.stars.push(mobStar);
    mob.settings.defaultPrompt = '此刻放下，星河为你亮起';
    mob.settings.updatedAt = 5000;
    mob.settings.lanSyncPort = 9999; // should NOT overwrite Windows desktop port!

    const res1 = mergeAppStates(win, mob, { preserveLocalDesktopSettings: true });
    expect(res1.changed).toBe(true);
    expect(res1.addedStars).toBe(1);
    expect(res1.merged.stars.map((s) => s.id)).toEqual(['s-win-1', 's-mob-1']);
    expect(res1.merged.settings.defaultPrompt).toBe('此刻放下，星河为你亮起');
    expect(res1.merged.settings.lanSyncPort).toBe(18888);
    expect(res1.merged.settings.lanSyncPin).toBe('654321');

    // Idempotent second merge produces no spurious changes
    const res2 = mergeAppStates(res1.merged, mob, { preserveLocalDesktopSettings: true });
    expect(res2.changed).toBe(false);
    expect(res2.merged.stars.length).toBe(2);
  });

  it('resolves GuardRule LWW with soft-delete tombstone cleanly', () => {
    const local = createInitialState('win-1', 1000);
    const rule: GuardRule = {
      id: 'r-steam',
      processName: 'steam.exe',
      displayName: 'Steam',
      enabled: true,
      interceptOnOpen: true,
      dailyLimitMinutes: 30,
      dailyMaxOpens: 5,
      breathingSeconds: 3,
      customPrompt: '此刻真的需要现在打开吗？',
      strictDuringFocus: true,
      updatedAt: 2000,
    };
    local.rules.push(rule);

    const remote = createInitialState('win-2', 3000);
    remote.rules.push({ ...rule, deleted: true, updatedAt: 3500 });

    const merged = mergeAppStates(local, remote);
    expect(merged.updatedRules).toBe(1);
    expect(merged.merged.rules.find((r) => r.id === 'r-steam')?.deleted).toBe(true);
  });
});

describe('guard policy & analytics engine', () => {
  const baseRule: GuardRule = {
    id: 'r-wechat',
    processName: 'wechat.exe',
    displayName: '微信',
    enabled: true,
    interceptOnOpen: true,
    dailyLimitMinutes: 20,
    dailyMaxOpens: 3,
    breathingSeconds: 3,
    customPrompt: '此刻真的需要现在打开吗？',
    strictDuringFocus: true,
    updatedAt: 1000,
  };

  it('allows during valid temp unlock, intercepts during active focus or after daily budget', () => {
    const now = new Date('2027-01-04T14:00:00').getTime(); // Monday (weekday 1)
    const state = createInitialState('win-1', now);
    state.rules.push(baseRule);

    // Normal open triggers open_pause
    const d1 = evaluateGuardPolicy(baseRule, state, undefined, now);
    expect(d1.shouldIntercept).toBe(true);
    if (d1.shouldIntercept) expect(d1.triggerReason).toBe('open_pause');

    // Valid temporary unlock suppresses interception
    const unlock: TempUnlockGrant = {
      processName: 'wechat.exe',
      displayName: '微信',
      grantedAt: now - 60_000,
      expiresAt: now + 240_000,
      grantedMinutes: 5,
      reason: '回消息',
      ruleId: baseRule.id,
    };
    const d2 = evaluateGuardPolicy(baseRule, state, unlock, now);
    expect(d2.shouldIntercept).toBe(false);

    // Active focus overrides temp unlock when strictDuringFocus is true
    state.activeFocus = {
      running: true,
      paused: false,
      sessionId: 'fs-1',
      mode: 'countdown',
      startedAt: now - 10_000,
      accumulatedPausedMs: 0,
      plannedMinutes: 25,
      tagId: 'tag-study',
      tagName: '深度自学',
      device: 'windows',
      updatedAt: now,
    };
    const d3 = evaluateGuardPolicy(baseRule, state, unlock, now);
    expect(d3.shouldIntercept).toBe(true);
    if (d3.shouldIntercept) expect(d3.triggerReason).toBe('focus_guard');

    // Rest day exemption skips interception when not focusing
    state.activeFocus = null;
    state.restDays = { weekdays: [1], skipInterceptionOnRestDay: true, updatedAt: now };
    const d4 = evaluateGuardPolicy(baseRule, state, undefined, now);
    expect(d4.shouldIntercept).toBe(false);
    if (!d4.shouldIntercept) expect(d4.reason).toBe('rest_day');
  });

  it('computes streaks, resist rate, and planetary unlocks accurately', () => {
    const day1 = new Date('2027-01-01T10:00:00').getTime();
    const day2 = new Date('2027-01-02T10:00:00').getTime();
    const state = createInitialState('win-1', day2);

    const s1 = createStarForReward(state.stars, {
      id: 'st-1',
      createdAt: day1,
      source: 'interception_resisted',
      device: 'windows',
      label: 'Day 1',
    });
    state.stars.push(s1);
    const s2 = createStarForReward(state.stars, {
      id: 'st-2',
      createdAt: day2,
      source: 'focus_completed',
      device: 'windows',
      label: 'Day 2',
      durationMinutes: 45,
    });
    state.stars.push(s2);

    state.sessions.push({
      id: 'sess-1',
      startedAt: day2 - 45 * 60000,
      endedAt: day2,
      plannedMinutes: 45,
      actualMinutes: 45,
      mode: 'countdown',
      completed: true,
      tagId: 'tag-study',
      tagName: '深度自学',
      device: 'windows',
      starId: s2.id,
    });

    state.interceptions.push(
      { id: 'i-1', timestamp: day1, processName: 'steam.exe', displayName: 'Steam', outcome: 'resisted', device: 'windows' },
      { id: 'i-2', timestamp: day2, processName: 'steam.exe', displayName: 'Steam', outcome: 'resisted', device: 'windows' },
      { id: 'i-3', timestamp: day2, processName: 'steam.exe', displayName: 'Steam', outcome: 'allowed_timed', grantedMinutes: 10, device: 'windows' }
    );

    const stats = computeStats(state, day2);
    expect(stats.totalStars).toBe(2);
    expect(stats.totalGemStars).toBe(1);
    expect(stats.currentStreakDays).toBe(2);
    expect(stats.resistRatePercent).toBe(67);
    expect(stats.planetUnlocks[PLANETS[0].id].unlocked).toBe(true); // Mercury unlocks at 1 star
    expect(stats.planetUnlocks[PLANETS[1].id].unlocked).toBe(false); // Venus needs 5 stars
  });

  it('unifies WeChat (weixin.exe/wechat.exe) and QQ (qq.exe/qqnt.exe) aliases and enforces scheduled shields', () => {
    const wechatRule: GuardRule = {
      ...baseRule,
      processName: 'weixin.exe',
      processAliases: ['weixin.exe', 'wechat.exe'],
    };
    expect(matchesGuardRule(wechatRule, 'WeChat.exe')).toBe(true);
    expect(matchesGuardRule(wechatRule, 'WEIXIN.EXE')).toBe(true);

    const now = new Date('2027-01-01T23:45:00').getTime();
    const usage = getAppTodayUsage(
      [
        {
          id: 'u-1',
          timestamp: now - 1000,
          processName: 'weixin.exe',
          displayName: '微信',
          outcome: 'allowed_timed',
          grantedMinutes: 5,
          device: 'windows',
        },
        {
          id: 'u-2',
          timestamp: now - 500,
          processName: 'wechat.exe',
          displayName: '微信',
          outcome: 'resisted',
          device: 'windows',
        },
      ],
      'wechat.exe',
      now,
      wechatRule.processAliases
    );
    expect(usage.todayOpens).toBe(1);
    expect(usage.todayMinutes).toBe(5);
    expect(usage.todayResisted).toBe(1);
    expect(usage.streakDays).toBe(1);

    // Midnight-crossing schedule shield (23:30 -> 07:30) active at 23:45
    const active = findActiveScheduleShield(
      [
        {
          id: 's-night',
          name: '深夜睡眠守护',
          startHHMM: '23:30',
          endHHMM: '07:30',
          weekdays: [0, 1, 2, 3, 4, 5, 6],
          enabled: true,
          updatedAt: 1,
        },
      ],
      now
    );
    expect(active?.name).toBe('深夜睡眠守护');

    // Cross-midnight weekday-restricted schedule (Mon 23:30 -> Tue 07:30) must stay active at Tue 01:00
    const tueEarly = new Date('2027-01-05T01:00:00').getTime(); // Tuesday (2), yesterday was Monday (1)
    const monNightOnly = findActiveScheduleShield(
      [
        {
          id: 's-mon-night',
          name: '周一深夜守护',
          startHHMM: '23:30',
          endHHMM: '07:30',
          weekdays: [1],
          enabled: true,
          updatedAt: 1,
        },
      ],
      tueEarly
    );
    expect(monNightOnly?.name).toBe('周一深夜守护');
  });

  it('prevents stale remote peers from resurrecting stars deleted before starsResetAt tombstone', () => {
    const local = createInitialState('linux-1', 5000);
    local.starsResetAt = 4000;

    const remote = createInitialState('win-1', 4500);
    remote.stars.push(
      createStarForReward([], {
        id: 'old-star',
        createdAt: 2000,
        source: 'interception_resisted',
        device: 'windows',
        label: '旧星',
      }),
      createStarForReward([], {
        id: 'new-star',
        createdAt: 4200,
        source: 'focus_completed',
        device: 'windows',
        label: '新星',
      })
    );

    const { merged } = mergeAppStates(local, remote);
    expect(merged.starsResetAt).toBe(4000);
    expect(merged.stars.map((s) => s.id)).toEqual(['new-star']);
  });
});
