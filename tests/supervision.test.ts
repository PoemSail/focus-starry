import { describe, expect, it } from 'vitest';
import { ActivityClassifier } from '../shared/activityClassifier';
import { FocusSessionTracker } from '../shared/activityTracker';

describe('Pomodoro local ActivityClassifier', () => {
  it('distinguishes study apps, custom whitelist, distraction apps, and Bilibili title study keywords', () => {
    const cls = new ActivityClassifier(['qq.exe'], [], true);

    expect(cls.classify({ processName: 'Code.exe', title: 'main.ts - Visual Studio Code' }).category).toBe('focused');
    expect(cls.classify({ processName: 'qq.exe', title: '开发讨论' }).category).toBe('focused');
    expect(cls.classify({ processName: 'WeChat.exe', title: '微信' }).category).toBe('distracted');

    // Mixed platform Bilibili with study keyword vs entertainment
    expect(
      cls.classify({
        processName: 'chrome.exe',
        title: '高等数学微积分精讲 - 哔哩哔哩 - Google Chrome',
      }).category
    ).toBe('focused');
    expect(
      cls.classify({
        processName: 'chrome.exe',
        title: '搞笑猫猫合集 2027 - 哔哩哔哩 - Google Chrome',
      }).category
    ).toBe('distracted');

    // Zero-width invisible chars in Feishu Chrome title
    expect(
      cls.classify({
        processName: 'chrome.exe',
        title: '\u200b\u200d第3章 线性代数笔记 - 飞书云文档 - Google Chrome',
      }).category
    ).toBe('focused');
  });

  it('keeps title matching local when privacy mode is enabled during a session', () => {
    const cls = new ActivityClassifier();
    const page = { processName: 'chrome.exe', title: '书签示例 - Google Chrome' };
    expect(cls.classify(page).cleanTitle).toBe('书签示例');

    cls.updateRules(['书签示例'], ['短片示例'], true, true);
    const tracker = new FocusSessionTracker(3, 60);
    tracker.beginSession(25);
    const focused = cls.classify(page);
    expect(focused.category).toBe('focused');
    expect(JSON.stringify(focused)).not.toContain('书签示例');
    tracker.recordSample(focused, 1);
    const nudge = tracker.recordSample(cls.classify({ ...page, title: '短片示例 - Google Chrome' }), 3);
    expect(nudge).not.toBeNull();
    expect(JSON.stringify(nudge)).not.toContain('短片示例');
    expect(JSON.stringify(tracker.finishSession())).not.toContain('示例');

    cls.updateRules([], [], true);
    expect(cls.classify(page)).toMatchObject({ displayLabel: '普通网页', cleanTitle: '' });
    expect(cls.classify({ ...page, title: '英语写作课程' })).toMatchObject({
      displayLabel: '网页学习', cleanTitle: '', category: 'focused',
    });
    expect(cls.classify({ processName: 'bilibili.exe', title: '大学物理讲义' })).toMatchObject({
      displayLabel: 'B站学习', cleanTitle: '', ruleToken: 'bilibili.exe', category: 'focused',
    });
    cls.updateRules([], [], true, false);
    expect(cls.classify(page).cleanTitle).toBe('书签示例');
  });
});

describe('Pomodoro FocusSessionTracker grace buffer & report scoring', () => {
  it('forgives brief distraction under 15s grace buffer and nudges once exceeded', () => {
    const cls = new ActivityClassifier([], [], true);
    const tracker = new FocusSessionTracker(15, 60);
    tracker.beginSession(45);

    const study = cls.classify({ processName: 'code.exe', title: 'VS Code' });
    const wechat = cls.classify({ processName: 'wechat.exe', title: '微信' });

    // 100s focused
    for (let i = 0; i < 100; i++) {
      expect(tracker.recordSample(study, 1)).toBeNull();
    }

    // 10s brief WeChat glance -> forgiven on returning to VS Code
    for (let i = 0; i < 10; i++) {
      expect(tracker.recordSample(wechat, 1)).toBeNull();
    }
    expect(tracker.getLiveState().inGraceBuffer).toBe(true);
    expect(tracker.recordSample(study, 1)).toBeNull();

    // Now 15s continuous WeChat -> triggers DistractionNudge!
    let nudge = null;
    for (let i = 0; i < 15; i++) {
      nudge = tracker.recordSample(wechat, 1);
    }
    expect(nudge).not.toBeNull();
    expect(nudge?.label).toBe('微信');
    expect(tracker.getLiveState().isDistractedAlert).toBe(true);

    const report = tracker.finishSession();
    expect(report.distractionEvents).toBe(1);
    expect(report.briefGlanceSeconds).toBe(10);
    expect(report.distractedSeconds).toBe(15);
    expect(report.focusScorePct).toBe(Math.round(((101 + 10) / (101 + 10 + 15)) * 100));
  });
});
