import type { GuardRule } from './types';

export interface CanonicalGuardAppDef {
  canonicalId: string;
  displayName: string;
  primaryProcess: string;
  aliases: string[];
  defaultLimitMinutes: number;
  defaultMaxOpens: number;
  defaultBreathingSeconds: number;
  defaultPrompt: string;
  defaultStrictDuringFocus: boolean;
}

export const CANONICAL_GUARD_APPS: CanonicalGuardAppDef[] = [
  {
    canonicalId: 'wechat',
    displayName: '微信',
    primaryProcess: 'weixin.exe',
    aliases: ['weixin.exe', 'wechat.exe', 'weixin', 'wechat', 'wechat-universal'],
    defaultLimitMinutes: 30,
    defaultMaxOpens: 8,
    defaultBreathingSeconds: 3,
    defaultPrompt: '打开微信是为了回复重要消息，还是下意识点进来了？',
    defaultStrictDuringFocus: true,
  },
  {
    canonicalId: 'qq',
    displayName: 'QQ',
    primaryProcess: 'qq.exe',
    aliases: ['qq.exe', 'qqnt.exe', 'tim.exe', 'qq', 'linuxqq', 'qqnt'],
    defaultLimitMinutes: 30,
    defaultMaxOpens: 8,
    defaultBreathingSeconds: 3,
    defaultPrompt: '现在是必须打开 QQ 吗？',
    defaultStrictDuringFocus: false,
  },
  {
    canonicalId: 'bilibili',
    displayName: '哔哩哔哩',
    primaryProcess: 'bilibili.exe',
    aliases: ['bilibili.exe', 'bilibili'],
    defaultLimitMinutes: 30,
    defaultMaxOpens: 5,
    defaultBreathingSeconds: 3,
    defaultPrompt: '先刷 2 分钟视频？还记得上次一晃过了多久吗？',
    defaultStrictDuringFocus: true,
  },
  {
    canonicalId: 'douyin',
    displayName: '抖音',
    primaryProcess: 'douyin.exe',
    aliases: ['douyin.exe', 'douyin'],
    defaultLimitMinutes: 20,
    defaultMaxOpens: 5,
    defaultBreathingSeconds: 4,
    defaultPrompt: '屏幕对面有无数算法，屏幕正面我先帮你拦一下。',
    defaultStrictDuringFocus: true,
  },
  {
    canonicalId: 'steam',
    displayName: 'Steam',
    primaryProcess: 'steam.exe',
    aliases: ['steam.exe', 'steamwebhelper.exe', 'steam', 'steamwebhelper'],
    defaultLimitMinutes: 60,
    defaultMaxOpens: 3,
    defaultBreathingSeconds: 4,
    defaultPrompt: '手头的正事收尾了吗？不如先专注一轮再放松。',
    defaultStrictDuringFocus: true,
  },
  {
    canonicalId: 'cloudmusic',
    displayName: '网易云音乐',
    primaryProcess: 'cloudmusic.exe',
    aliases: ['cloudmusic.exe', 'netease-cloud-music', 'cloudmusic'],
    defaultLimitMinutes: 45,
    defaultMaxOpens: 6,
    defaultBreathingSeconds: 2,
    defaultPrompt: '切首歌就回来，还是打算逛评论区了？',
    defaultStrictDuringFocus: false,
  },
  {
    canonicalId: 'lol',
    displayName: '英雄联盟',
    primaryProcess: 'leagueclientux.exe',
    aliases: ['leagueclientux.exe', 'leagueclient.exe', 'league of legends.exe'],
    defaultLimitMinutes: 60,
    defaultMaxOpens: 2,
    defaultBreathingSeconds: 5,
    defaultPrompt: '开一局至少 40 分钟，现在是合适的时机吗？',
    defaultStrictDuringFocus: true,
  },
];

const ALIAS_TO_DEF = new Map<string, CanonicalGuardAppDef>();
for (const def of CANONICAL_GUARD_APPS) {
  for (const alias of def.aliases) {
    const lower = alias.toLowerCase();
    ALIAS_TO_DEF.set(lower, def);
    const bare = lower.endsWith('.exe') ? lower.slice(0, -4) : lower;
    if (bare) ALIAS_TO_DEF.set(bare, def);
  }
}

function stripExeSuffix(raw: string): string {
  const clean = (raw || '').trim().toLowerCase();
  return clean.endsWith('.exe') ? clean.slice(0, -4) : clean;
}

export function normalizeProcessName(raw: string): string {
  const clean = (raw || '').trim().toLowerCase();
  if (!clean) return '';
  return clean.endsWith('.exe') ? clean : `${clean}.exe`;
}

export function resolveCanonicalApp(processName: string): CanonicalGuardAppDef | null {
  const clean = (processName || '').trim().toLowerCase();
  if (!clean) return null;
  return ALIAS_TO_DEF.get(clean) ?? ALIAS_TO_DEF.get(stripExeSuffix(clean)) ?? null;
}

export function getCanonicalIdentity(processName: string): string {
  const def = resolveCanonicalApp(processName);
  return def ? def.canonicalId : normalizeProcessName(processName);
}

export function getAllAliasesForRule(rule: Pick<GuardRule, 'processName' | 'processAliases'>): string[] {
  const set = new Set<string>();
  const addBoth = (name: string) => {
    const norm = normalizeProcessName(name);
    if (norm) set.add(norm);
    const bare = stripExeSuffix(name);
    if (bare) set.add(bare);
  };
  addBoth(rule.processName);
  if (rule.processAliases) {
    for (const a of rule.processAliases) {
      addBoth(a);
    }
  }
  const canonical = resolveCanonicalApp(rule.processName);
  if (canonical) {
    for (const a of canonical.aliases) addBoth(a);
  }
  return Array.from(set);
}

export function isSameCanonicalApp(procA: string, procB: string): boolean {
  const idA = getCanonicalIdentity(procA);
  const idB = getCanonicalIdentity(procB);
  return Boolean(idA && idB && idA === idB);
}
