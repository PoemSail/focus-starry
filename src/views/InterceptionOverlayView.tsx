import React, { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import {
  AppWindow,
  ArrowLeft,
  ArrowUpRight,
  Clock,
  Compass,
  Eye,
  Gem,
  Globe,
  Hourglass,
  Moon,
  Orbit,
  Pause,
  Search,
  Sparkles,
  Timer,
} from 'lucide-react';
import type {
  AppState,
  InterceptionPromptPayload,
  PositiveApp,
  StarRecord,
} from '@shared/types';
import {
  CONSTELLATIONS,
  GEM_VARIANTS,
  POETIC_NOTES,
  findNextConstellationSlot,
  getGemVariantDef,
} from '@shared/astronomy';
import { CONSTELLATION_ART } from '@shared/constellationArt';
import { getClient } from '@/lib/clientBridge';
import { cosmicAudio } from '@/lib/soundscape';

const DURATION_PRESETS = [5, 10, 15, 30] as const;
const PURPOSE_CHIPS = ['处理正事', '回复消息', '查资料', '短暂放松'] as const;

const DIRECT_SEARCH_ENGINES = [
  { id: 'bilibili', label: 'B站' },
  { id: 'zhihu', label: '知乎' },
  { id: 'xiaohongshu', label: '小红书' },
  { id: 'github', label: 'GitHub' },
  { id: 'scholar', label: '学术' },
] as const;

type DirectSearchEngineId = (typeof DIRECT_SEARCH_ENGINES)[number]['id'];
type OverlayStage = 'shield' | 'unlock' | 'unlocked' | 'ceremony';

interface DustStar {
  id: number;
  x: number;
  y: number;
  r: number;
  color: string;
  delay: number;
  duration: number;
}

const TWILIGHT_STARS: DustStar[] = Array.from({ length: 56 }, (_, i) => {
  const x = ((i * 67 + 13) % 98) + 1 + ((i * 11) % 7) * 0.1;
  const y = ((i * 43 + 29) % 96) + 1.5 + ((i * 17) % 5) * 0.1;
  const palette = ['#ffffff', '#e0f2fe', '#dbeafe', '#e9d5ff', '#fce7f3', '#fef3c7'];
  return {
    id: i,
    x: Math.min(99, x),
    y: Math.min(98.5, y),
    r: 0.55 + (i % 4) * 0.34,
    color: palette[i % palette.length],
    delay: (i * 0.31) % 4.8,
    duration: 2.6 + (i % 5) * 0.85,
  };
});

/**
 * 6 Anti-Habituation Visual Palettes rotated automatically across interceptions
 * so the brain never builds muscle memory to blindly dismiss the shield.
 */
interface OverlayPalette {
  id: number;
  name: string;
  isLight: boolean;
  backdropStyle: React.CSSProperties;
  veilStyle: React.CSSProperties;
  pillarLeftBg: string;
  pillarRightBg: string;
  bottomGlowBg: string;
  starTint: string;
  starOpacity: number;
  starAccent: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  pillSurface: string;
  pillActiveSurface: string;
  capsuleSurface: string;
  inputSurface: string;
  counterBadge: string;
  counterDot: string;
  primaryCtaClass: string;
  primaryCtaStyle?: React.CSSProperties;
  secondaryCtaClass: string;
  unlockCtaClass: string;
  unlockCtaStyle?: React.CSSProperties;
  constellationStroke: string;
  constellationAccentStroke: string;
}

const OVERLAY_PALETTES: OverlayPalette[] = [
  // 0: Cerulean Light Glass (cerulean sky + violet stardust CTA)
  {
    id: 0,
    name: '晴空极光蓝',
    isLight: false,
    backdropStyle: {
      background: 'linear-gradient(180deg, #1d5bcc 0%, #2a6cd8 46%, #3981e8 78%, #2764cf 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(24, 78, 186, 0.42) 0%, rgba(36, 98, 212, 0.30) 48%, rgba(44, 112, 224, 0.36) 78%, rgba(22, 68, 170, 0.56) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(147, 197, 253, 0.38) 0%, rgba(186, 230, 253, 0.24) 55%, rgba(224, 242, 254, 0.16) 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(196, 181, 253, 0.32) 0%, rgba(147, 197, 253, 0.22) 50%, rgba(219, 234, 254, 0.18) 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(191, 219, 254, 0.32) 0%, rgba(125, 211, 252, 0.22) 52%, transparent 76%)',
    starTint: '#ffffff',
    starOpacity: 1,
    starAccent: '#e0f2fe',
    textPrimary: 'text-white',
    textSecondary: 'text-white/90',
    textMuted: 'text-white/70',
    pillSurface:
      'bg-white/22 border border-white/55 text-white shadow-[0_10px_28px_rgba(16,52,132,0.22),inset_0_1px_0_rgba(255,255,255,0.65)] backdrop-blur-2xl hover:bg-white/30',
    pillActiveSurface:
      'bg-white/92 text-[#1b4699] border border-white shadow-[0_8px_22px_rgba(16,52,132,0.22)] font-semibold',
    capsuleSurface:
      'bg-gradient-to-b from-white/34 via-white/22 to-sky-100/18 border border-white/60 shadow-[0_24px_60px_rgba(15,48,125,0.28),inset_0_1.5px_0_rgba(255,255,255,0.75)] backdrop-blur-2xl',
    inputSurface:
      'border-white/45 bg-blue-950/24 text-white placeholder:text-white/65 focus:border-white/80 focus:bg-blue-950/34',
    counterBadge: 'border-white/55 bg-white/82 text-slate-800 shadow-[0_8px_24px_rgba(16,52,132,0.18)]',
    counterDot: 'bg-sky-500',
    primaryCtaClass:
      'text-white shadow-[0_16px_38px_rgba(67,56,202,0.42),inset_0_1.5px_0_rgba(255,255,255,0.68)] hover:brightness-105',
    primaryCtaStyle: {
      background:
        'radial-gradient(circle at 20% 35%, rgba(255,255,255,0.26) 0%, transparent 28%), radial-gradient(circle at 80% 68%, rgba(216,180,254,0.34) 0%, transparent 32%), linear-gradient(135deg, #4b47b8 0%, #6a5cd4 48%, #8b6fe6 100%)',
      border: '1.5px solid rgba(243, 232, 255, 0.78)',
    },
    secondaryCtaClass:
      'bg-gradient-to-b from-white/35 to-sky-200/20 border border-white/65 text-white shadow-[0_12px_30px_rgba(16,52,132,0.22),inset_0_1px_0_rgba(255,255,255,0.7)] backdrop-blur-2xl hover:from-white/42 hover:to-sky-200/28',
    unlockCtaClass:
      'text-white shadow-[0_12px_30px_rgba(16,52,132,0.26),inset_0_1.5px_0_rgba(255,255,255,0.72)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, rgba(160, 212, 255, 0.72) 0%, rgba(76, 152, 240, 0.84) 100%)',
      border: '1.5px solid rgba(255, 255, 255, 0.78)',
    },
    constellationStroke: 'rgba(255, 255, 255, 0.68)',
    constellationAccentStroke: 'rgba(224, 242, 254, 0.45)',
  },
  // 1: Dawn Ivory Clean Shield (serene soft-warm ivory with coral primary pill)
  {
    id: 1,
    name: '晨曦象牙白',
    isLight: true,
    backdropStyle: {
      background:
        'linear-gradient(165deg, #fbf8f4 0%, #f5efe8 46%, #f0e8e3 78%, #ebe3df 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(255, 252, 248, 0.88) 0%, rgba(250, 245, 238, 0.82) 55%, rgba(244, 236, 230, 0.90) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(253, 186, 156, 0.34) 0%, rgba(254, 215, 170, 0.22) 60%, transparent 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(251, 182, 206, 0.28) 0%, rgba(196, 181, 253, 0.16) 60%, transparent 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(253, 164, 175, 0.22) 0%, rgba(253, 224, 186, 0.18) 55%, transparent 78%)',
    starTint: '#e8795f',
    starOpacity: 0.32,
    starAccent: '#fb923c',
    textPrimary: 'text-slate-900',
    textSecondary: 'text-slate-700',
    textMuted: 'text-slate-500',
    pillSurface:
      'bg-white/80 border border-stone-300/80 text-slate-700 shadow-[0_8px_22px_rgba(120,96,80,0.10)] backdrop-blur-xl hover:bg-white',
    pillActiveSurface:
      'bg-slate-900 text-white border border-slate-900 shadow-md font-semibold',
    capsuleSurface:
      'bg-white/82 border border-stone-200/90 shadow-[0_24px_60px_rgba(128,104,88,0.16)] backdrop-blur-2xl',
    inputSurface:
      'border-stone-300/85 bg-white/90 text-slate-800 placeholder:text-slate-400 focus:border-rose-400 focus:bg-white',
    counterBadge: 'border-rose-200 bg-rose-50/95 text-rose-700',
    counterDot: 'bg-rose-500',
    primaryCtaClass: 'text-white shadow-[0_14px_34px_rgba(239,83,80,0.34)] hover:brightness-105',
    primaryCtaStyle: {
      background: 'linear-gradient(135deg, #f56c5d 0%, #ef5350 52%, #e64556 100%)',
      border: '1.5px solid rgba(255, 228, 225, 0.8)',
    },
    secondaryCtaClass:
      'bg-white/80 border border-stone-300/85 text-slate-700 shadow-[0_8px_24px_rgba(120,96,80,0.10)] hover:bg-white hover:text-slate-900',
    unlockCtaClass: 'text-white shadow-[0_12px_28px_rgba(59,103,186,0.28)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, #5687dc 0%, #3b67ba 100%)',
      border: '1.5px solid rgba(255, 255, 255, 0.65)',
    },
    constellationStroke: 'rgba(100, 116, 139, 0.55)',
    constellationAccentStroke: 'rgba(148, 163, 184, 0.42)',
  },
  // 2: Deep Obsidian Zen (minimalist pure night with champagne starlight)
  {
    id: 2,
    name: '玄曜静夜',
    isLight: false,
    backdropStyle: {
      background: 'linear-gradient(180deg, #06070b 0%, #0d1018 52%, #05060a 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(5, 7, 12, 0.90) 0%, rgba(11, 13, 22, 0.84) 55%, rgba(4, 5, 10, 0.94) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(245, 208, 138, 0.16) 0%, rgba(217, 179, 108, 0.08) 60%, transparent 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(253, 230, 138, 0.12) 0%, rgba(180, 145, 86, 0.07) 60%, transparent 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(245, 208, 138, 0.15) 0%, rgba(161, 128, 72, 0.08) 55%, transparent 76%)',
    starTint: '#fef3c7',
    starOpacity: 0.95,
    starAccent: '#fcd34d',
    textPrimary: 'text-amber-50',
    textSecondary: 'text-amber-100/80',
    textMuted: 'text-stone-400',
    pillSurface:
      'bg-white/[0.07] border border-amber-200/22 text-amber-50/90 backdrop-blur-xl shadow-[0_10px_28px_rgba(0,0,0,0.45)] hover:bg-amber-200/15',
    pillActiveSurface:
      'bg-amber-100 text-stone-950 border border-amber-50 shadow-md font-semibold',
    capsuleSurface:
      'bg-stone-950/76 border border-amber-200/25 shadow-[0_24px_60px_rgba(0,0,0,0.65)] backdrop-blur-2xl',
    inputSurface:
      'border-amber-200/25 bg-black/45 text-amber-50 placeholder:text-stone-400 focus:border-amber-200/65 focus:bg-black/60',
    counterBadge: 'border-amber-300/30 bg-amber-500/14 text-amber-100',
    counterDot: 'bg-amber-300',
    primaryCtaClass:
      'text-stone-950 shadow-[0_14px_36px_rgba(217,168,78,0.34)] hover:brightness-105',
    primaryCtaStyle: {
      background: 'linear-gradient(135deg, #f3d48c 0%, #e4b85e 52%, #d49d3f 100%)',
      border: '1.5px solid rgba(255, 247, 224, 0.85)',
    },
    secondaryCtaClass:
      'bg-white/[0.07] border border-amber-200/25 text-amber-50/90 backdrop-blur-xl hover:bg-amber-100/14',
    unlockCtaClass: 'text-amber-50 shadow-[0_12px_28px_rgba(0,0,0,0.45)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, rgba(84, 72, 52, 0.92) 0%, rgba(48, 42, 32, 0.95) 100%)',
      border: '1.5px solid rgba(253, 230, 138, 0.42)',
    },
    constellationStroke: 'rgba(253, 230, 138, 0.55)',
    constellationAccentStroke: 'rgba(253, 230, 138, 0.32)',
  },
  // 3: Nordic Mist Jade (calm sea-glass emerald-teal veil)
  {
    id: 3,
    name: '北欧翡雾',
    isLight: false,
    backdropStyle: {
      background: 'linear-gradient(170deg, #0b3238 0%, #114b50 48%, #0e3842 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(7, 34, 38, 0.82) 0%, rgba(12, 56, 58, 0.72) 50%, rgba(8, 30, 36, 0.88) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(45, 212, 191, 0.28) 0%, rgba(110, 231, 183, 0.16) 58%, transparent 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(56, 189, 248, 0.22) 0%, rgba(52, 211, 153, 0.14) 55%, transparent 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(94, 234, 212, 0.20) 0%, rgba(16, 185, 129, 0.12) 55%, transparent 76%)',
    starTint: '#ccfbf1',
    starOpacity: 0.9,
    starAccent: '#5eead4',
    textPrimary: 'text-teal-50',
    textSecondary: 'text-teal-100/85',
    textMuted: 'text-teal-200/60',
    pillSurface:
      'bg-teal-950/48 border border-teal-200/32 text-teal-50/95 backdrop-blur-xl shadow-[0_10px_28px_rgba(4,28,32,0.36)] hover:bg-teal-200/18',
    pillActiveSurface:
      'bg-teal-50 text-teal-950 border border-white shadow-md font-semibold',
    capsuleSurface:
      'bg-teal-950/58 border border-teal-200/34 shadow-[0_24px_56px_rgba(4,28,32,0.44)] backdrop-blur-2xl',
    inputSurface:
      'border-teal-200/30 bg-teal-950/50 text-teal-50 placeholder:text-teal-200/50 focus:border-teal-200/70',
    counterBadge: 'border-emerald-200/35 bg-emerald-400/18 text-emerald-100',
    counterDot: 'bg-emerald-300',
    primaryCtaClass:
      'text-white shadow-[0_14px_34px_rgba(16,185,129,0.36)] hover:brightness-105',
    primaryCtaStyle: {
      background: 'linear-gradient(135deg, #0f766e 0%, #0d9488 50%, #10b981 100%)',
      border: '1.5px solid rgba(204, 251, 241, 0.72)',
    },
    secondaryCtaClass:
      'bg-teal-950/48 border border-teal-200/32 text-teal-50/95 backdrop-blur-xl hover:bg-teal-200/18',
    unlockCtaClass: 'text-white shadow-[0_12px_28px_rgba(6,78,99,0.36)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, rgba(56, 189, 248, 0.78) 0%, rgba(14, 116, 144, 0.86) 100%)',
      border: '1.5px solid rgba(207, 250, 254, 0.65)',
    },
    constellationStroke: 'rgba(204, 251, 241, 0.56)',
    constellationAccentStroke: 'rgba(153, 246, 228, 0.34)',
  },
  // 4: Blush Horizon Twilight (soft pastel rose-violet sunset veil)
  {
    id: 4,
    name: '绯霞暮紫',
    isLight: false,
    backdropStyle: {
      background: 'linear-gradient(170deg, #3a1d54 0%, #6d3668 48%, #472459 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(44, 20, 66, 0.80) 0%, rgba(88, 38, 82, 0.68) 48%, rgba(42, 18, 56, 0.86) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(244, 114, 182, 0.28) 0%, rgba(251, 146, 60, 0.16) 58%, transparent 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(192, 132, 252, 0.28) 0%, rgba(249, 168, 212, 0.18) 58%, transparent 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(253, 186, 116, 0.22) 0%, rgba(244, 114, 182, 0.18) 54%, transparent 76%)',
    starTint: '#fce7f3',
    starOpacity: 0.92,
    starAccent: '#f9a8d4',
    textPrimary: 'text-rose-50',
    textSecondary: 'text-rose-100/85',
    textMuted: 'text-rose-200/60',
    pillSurface:
      'bg-fuchsia-950/42 border border-pink-200/32 text-rose-50/95 backdrop-blur-xl shadow-[0_10px_28px_rgba(44,12,48,0.36)] hover:bg-pink-200/18',
    pillActiveSurface:
      'bg-rose-50 text-fuchsia-950 border border-white shadow-md font-semibold',
    capsuleSurface:
      'bg-fuchsia-950/52 border border-pink-200/34 shadow-[0_24px_56px_rgba(44,12,48,0.44)] backdrop-blur-2xl',
    inputSurface:
      'border-pink-200/30 bg-fuchsia-950/45 text-rose-50 placeholder:text-pink-200/55 focus:border-pink-200/75',
    counterBadge: 'border-amber-200/40 bg-amber-300/16 text-amber-100',
    counterDot: 'bg-amber-200',
    primaryCtaClass:
      'text-white shadow-[0_14px_34px_rgba(219,39,119,0.40)] hover:brightness-105',
    primaryCtaStyle: {
      background: 'linear-gradient(135deg, #be185d 0%, #db2777 52%, #9333ea 100%)',
      border: '1.5px solid rgba(252, 231, 243, 0.72)',
    },
    secondaryCtaClass:
      'bg-fuchsia-950/42 border border-pink-200/32 text-rose-50/95 backdrop-blur-xl hover:bg-pink-200/18',
    unlockCtaClass: 'text-white shadow-[0_12px_28px_rgba(109,40,217,0.34)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, rgba(192, 132, 252, 0.80) 0%, rgba(126, 34, 206, 0.84) 100%)',
      border: '1.5px solid rgba(243, 232, 255, 0.68)',
    },
    constellationStroke: 'rgba(252, 231, 243, 0.56)',
    constellationAccentStroke: 'rgba(249, 168, 212, 0.34)',
  },
  // 5: Crisp Starlight Monochrome (editorial silver-blue high-contrast stillness)
  {
    id: 5,
    name: '银蓝极简静域',
    isLight: false,
    backdropStyle: {
      background: 'linear-gradient(180deg, #0f1724 0%, #1c2738 52%, #0c121c 100%)',
    },
    veilStyle: {
      background:
        'linear-gradient(180deg, rgba(12, 18, 28, 0.88) 0%, rgba(24, 34, 49, 0.80) 52%, rgba(10, 15, 24, 0.92) 100%)',
    },
    pillarLeftBg:
      'linear-gradient(180deg, rgba(226, 232, 240, 0.18) 0%, rgba(148, 163, 184, 0.10) 60%, transparent 100%)',
    pillarRightBg:
      'linear-gradient(180deg, rgba(203, 213, 225, 0.16) 0%, rgba(148, 163, 184, 0.08) 60%, transparent 100%)',
    bottomGlowBg:
      'radial-gradient(ellipse, rgba(226, 232, 240, 0.14) 0%, rgba(148, 163, 184, 0.08) 55%, transparent 76%)',
    starTint: '#f1f5f9',
    starOpacity: 0.9,
    starAccent: '#cbd5e1',
    textPrimary: 'text-slate-50',
    textSecondary: 'text-slate-200/85',
    textMuted: 'text-slate-400',
    pillSurface:
      'bg-slate-800/60 border border-slate-300/28 text-slate-100 backdrop-blur-xl shadow-[0_10px_28px_rgba(2,6,23,0.45)] hover:bg-slate-700/65',
    pillActiveSurface:
      'bg-white text-slate-950 border border-white shadow-md font-semibold',
    capsuleSurface:
      'bg-slate-900/76 border border-slate-300/26 shadow-[0_24px_60px_rgba(2,6,23,0.58)] backdrop-blur-2xl',
    inputSurface:
      'border-slate-400/32 bg-slate-950/60 text-slate-50 placeholder:text-slate-400 focus:border-slate-200/75',
    counterBadge: 'border-slate-300/32 bg-slate-200/12 text-slate-100',
    counterDot: 'bg-slate-200',
    primaryCtaClass:
      'text-slate-950 shadow-[0_14px_34px_rgba(255,255,255,0.22)] hover:brightness-95',
    primaryCtaStyle: {
      background: 'linear-gradient(180deg, #ffffff 0%, #e2e8f0 100%)',
      border: '1.5px solid #ffffff',
    },
    secondaryCtaClass:
      'bg-slate-800/60 border border-slate-300/30 text-slate-100 backdrop-blur-xl hover:bg-slate-700/65',
    unlockCtaClass: 'text-white shadow-[0_12px_28px_rgba(2,6,23,0.45)]',
    unlockCtaStyle: {
      background: 'linear-gradient(180deg, rgba(71, 85, 105, 0.92) 0%, rgba(51, 65, 85, 0.95) 100%)',
      border: '1.5px solid rgba(226, 232, 240, 0.45)',
    },
    constellationStroke: 'rgba(226, 232, 240, 0.56)',
    constellationAccentStroke: 'rgba(148, 163, 184, 0.36)',
  },
];

interface CeremonySnapshot {
  starIndex: number;
  isGem: boolean;
  gemName?: string;
  constellationId: string;
  constellationName: string;
  constellationEnName: string;
  nodeName: string;
  nodeBayer?: string;
  litAfterCount: number;
  totalNodes: number;
  remainingNodes: number;
  accentColor: string;
  poeticNote: string;
  dateText: string;
  actionSummary: string;
  isPreview?: boolean;
}

function formatChineseDate(ts = Date.now()): string {
  const d = new Date(ts);
  return `${d.getFullYear()} 年 ${d.getMonth() + 1} 月 ${d.getDate()} 日`;
}

function getTriggerContext(
  payload: InterceptionPromptPayload,
  isLight: boolean
): {
  label: string;
  dotClass: string;
  icon: React.ReactNode;
} {
  switch (payload.triggerReason) {
    case 'daily_time_limit':
      return {
        label: '今日已达时长上限',
        dotClass: isLight ? 'bg-amber-500' : 'bg-amber-300',
        icon: <Clock className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-200'}`} />,
      };
    case 'daily_open_limit':
      return {
        label: '今日已达打开上限',
        dotClass: isLight ? 'bg-amber-500' : 'bg-amber-300',
        icon: <Hourglass className={`w-3.5 h-3.5 ${isLight ? 'text-amber-600' : 'text-amber-200'}`} />,
      };
    case 'focus_guard':
      return {
        label: payload.activeFocusTagName
          ? `深度专注保护中 · ${payload.activeFocusTagName}`
          : '深度专注保护中',
        dotClass: isLight ? 'bg-sky-500' : 'bg-cyan-300',
        icon: <Orbit className={`w-3.5 h-3.5 ${isLight ? 'text-sky-600' : 'text-cyan-200'}`} />,
      };
    case 'schedule_shield':
      return {
        label: payload.activeScheduleName
          ? `定时屏蔽守护中 · ${payload.activeScheduleName}`
          : '定时屏蔽守护中',
        dotClass: isLight ? 'bg-indigo-500' : 'bg-indigo-300',
        icon: <Moon className={`w-3.5 h-3.5 ${isLight ? 'text-indigo-600' : 'text-indigo-200'}`} />,
      };
    case 'temp_unlock_expired':
      return {
        label: '预定时间到了',
        dotClass: isLight ? 'bg-violet-500' : 'bg-violet-300',
        icon: <Timer className={`w-3.5 h-3.5 ${isLight ? 'text-violet-600' : 'text-violet-200'}`} />,
      };
    case 'test_preview':
      return {
        label: '拦截效果预览',
        dotClass: isLight ? 'bg-emerald-500' : 'bg-emerald-300',
        icon: <Eye className={`w-3.5 h-3.5 ${isLight ? 'text-emerald-600' : 'text-emerald-200'}`} />,
      };
    case 'open_pause':
    default:
      return {
        label: '温柔打断 · 暂停一秒',
        dotClass: isLight ? 'bg-rose-400' : 'bg-sky-200',
        icon: <Pause className={`w-3.5 h-3.5 ${isLight ? 'text-rose-500' : 'text-sky-100'}`} />,
      };
  }
}

function getConstellationLitNodes(stars: StarRecord[], constellationId: string): number[] {
  const litSet = new Set<number>();
  for (const s of stars) {
    if (s.constellationId === constellationId && s.constellationNodeIndex >= 0) {
      litSet.add(s.constellationNodeIndex);
    }
  }
  return Array.from(litSet).sort((a, b) => a - b);
}

function predictCeremony(
  state: AppState | null,
  payload: InterceptionPromptPayload,
  actionSummary: string
): CeremonySnapshot {
  const existingStars = state?.stars ?? [];
  const nextSlot = findNextConstellationSlot(existingStars);
  const nextIndex = existingStars.length + 1;
  const isGem = nextIndex % 5 === 0;
  const gemDef = isGem ? GEM_VARIANTS[nextIndex % GEM_VARIANTS.length] : undefined;
  const noteIdx = (existingStars.length + payload.displayName.length) % POETIC_NOTES.length;

  if (nextSlot) {
    const litBefore = getConstellationLitNodes(existingStars, nextSlot.constellation.id);
    const alreadyLit = litBefore.includes(nextSlot.nodeIndex);
    const litAfterCount = Math.min(
      nextSlot.constellation.nodes.length,
      litBefore.length + (alreadyLit ? 0 : 1)
    );
    const totalNodes = nextSlot.constellation.nodes.length;
    const node = nextSlot.constellation.nodes[nextSlot.nodeIndex];
    return {
      starIndex: nextIndex,
      isGem,
      gemName: gemDef?.name,
      constellationId: nextSlot.constellation.id,
      constellationName: nextSlot.constellation.name,
      constellationEnName: nextSlot.constellation.enName,
      nodeName: node.name,
      nodeBayer: node.bayer,
      litAfterCount,
      totalNodes,
      remainingNodes: Math.max(0, totalNodes - litAfterCount),
      accentColor: isGem ? gemDef?.coreColor ?? '#67e8f9' : nextSlot.constellation.accentColor,
      poeticNote: POETIC_NOTES[noteIdx],
      dateText: formatChineseDate(),
      actionSummary,
      isPreview: payload.isTest || payload.triggerReason === 'test_preview',
    };
  }

  return {
    starIndex: nextIndex,
    isGem,
    gemName: gemDef?.name,
    constellationId: 'deep_space',
    constellationName: '深空星域',
    constellationEnName: 'Deep Space',
    nodeName: '自由之星',
    litAfterCount: nextIndex,
    totalNodes: nextIndex,
    remainingNodes: 0,
    accentColor: isGem ? gemDef?.coreColor ?? '#67e8f9' : '#bae6fd',
    poeticNote: POETIC_NOTES[noteIdx],
    dateText: formatChineseDate(),
    actionSummary,
    isPreview: payload.isTest || payload.triggerReason === 'test_preview',
  };
}

function buildCeremonyFromStar(
  star: StarRecord,
  nextState: AppState,
  actionSummary: string,
  isPreview?: boolean
): CeremonySnapshot {
  const constellation = CONSTELLATIONS.find((c) => c.id === star.constellationId);
  const node =
    constellation && star.constellationNodeIndex >= 0
      ? constellation.nodes[star.constellationNodeIndex]
      : undefined;
  const gemDef = star.isGem ? getGemVariantDef(star.gemVariant) : undefined;
  const litAfter = constellation
    ? getConstellationLitNodes(nextState.stars, constellation.id).length
    : nextState.stars.length;
  const totalNodes = constellation ? constellation.nodes.length : nextState.stars.length;

  return {
    starIndex: Math.max(1, nextState.stars.length),
    isGem: star.isGem,
    gemName: gemDef?.name,
    constellationId: constellation?.id ?? 'deep_space',
    constellationName: constellation?.name ?? '深空星域',
    constellationEnName: constellation?.enName ?? 'Deep Space',
    nodeName: node?.name ?? '自由之星',
    nodeBayer: node?.bayer,
    litAfterCount: litAfter,
    totalNodes,
    remainingNodes: constellation ? Math.max(0, totalNodes - litAfter) : 0,
    accentColor: star.colorHex,
    poeticNote: star.poeticNote,
    dateText: formatChineseDate(star.createdAt),
    actionSummary,
    isPreview,
  };
}

/** Iridescent 4-Pointed Crystal Star centerpiece SVG */
const CrystalFourPointStar: React.FC<{
  size?: number;
  accentColor?: string;
  radiant?: boolean;
  isLight?: boolean;
}> = ({ size = 92, accentColor = '#bae6fd', radiant = false, isLight = false }) => {
  const uid = useId();
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      className="overflow-visible select-none"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id={`${uid}-halo`} cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor={isLight ? '#fff5f2' : '#ffffff'} stopOpacity="0.95" />
          <stop offset="34%" stopColor={accentColor} stopOpacity={radiant ? '0.62' : '0.45'} />
          <stop
            offset="68%"
            stopColor={isLight ? '#fda4af' : '#c4b5fd'}
            stopOpacity={radiant ? '0.30' : '0.18'}
          />
          <stop offset="100%" stopColor="#6366f1" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${uid}-prismA`} x1="15%" y1="10%" x2="85%" y2="90%">
          {isLight ? (
            <>
              <stop offset="0%" stopColor="#fff7ed" />
              <stop offset="36%" stopColor="#fdba74" />
              <stop offset="72%" stopColor="#fb7185" />
              <stop offset="100%" stopColor="#f43f5e" />
            </>
          ) : (
            <>
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="35%" stopColor="#e0f2fe" />
              <stop offset="68%" stopColor="#ddd6fe" />
              <stop offset="100%" stopColor="#fbcfe8" />
            </>
          )}
        </linearGradient>
        <linearGradient id={`${uid}-prismB`} x1="85%" y1="15%" x2="15%" y2="85%">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="50%" stopColor={accentColor} stopOpacity="0.72" />
          <stop offset="100%" stopColor={isLight ? '#fda4af' : '#a5b4fc'} stopOpacity="0.82" />
        </linearGradient>
        <filter id={`${uid}-glow`} x="-45%" y="-45%" width="190%" height="190%">
          <feGaussianBlur stdDeviation={radiant ? '4.5' : '3'} result="blur" />
          <feMerge>
            <feMergeNode in="blur" />
            <feMergeNode in="SourceGraphic" />
          </feMerge>
        </filter>
      </defs>

      <circle cx="60" cy="60" r={radiant ? 54 : 46} fill={`url(#${uid}-halo)`} />

      <path
        d="M60 28 Q62.2 57.8 92 60 Q62.2 62.2 60 92 Q57.8 62.2 28 60 Q57.8 57.8 60 28 Z"
        fill={`url(#${uid}-prismB)`}
        opacity={radiant ? '0.62' : '0.45'}
        transform="rotate(45 60 60) scale(0.68) translate(28 28)"
      />

      <g filter={`url(#${uid}-glow)`}>
        <path
          d="M60 10 C62.5 41 79 57.5 110 60 C79 62.5 62.5 79 60 110 C57.5 79 41 62.5 10 60 C41 57.5 57.5 41 60 10 Z"
          fill={`url(#${uid}-prismA)`}
        />
        <path d="M60 10 L65.5 54.5 L60 60 Z" fill="#ffffff" opacity={isLight ? '0.6' : '0.72'} />
        <path d="M110 60 L65.5 65.5 L60 60 Z" fill="#e0f2fe" opacity="0.45" />
        <path d="M60 110 L54.5 65.5 L60 60 Z" fill="#f5d0fe" opacity="0.42" />
        <path d="M10 60 L54.5 54.5 L60 60 Z" fill="#ffffff" opacity="0.58" />
      </g>

      <circle cx="60" cy="60" r={radiant ? 7.5 : 5.5} fill="#ffffff" opacity="0.96" />
    </svg>
  );
};

const FourPointGlyph: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
    <path
      fill="currentColor"
      d="M12 2 Q13.5 10.5 22 12 Q13.5 13.5 12 22 Q10.5 13.5 2 12 Q10.5 10.5 12 2 Z"
    />
  </svg>
);

export const InterceptionOverlayView: React.FC = () => {
  const client = useMemo(() => getClient(), []);

  const [payload, setPayload] = useState<InterceptionPromptPayload | null>(null);
  const [appState, setAppState] = useState<AppState | null>(null);
  const [iconError, setIconError] = useState(false);

  // 3-Stage Flow: Stage 1 Shield -> Stage 2 Timed Unlock -> Stage 3 Star Birth Ceremony
  const [stage, setStage] = useState<OverlayStage>('shield');
  const [submitting, setSubmitting] = useState(false);
  const [ceremony, setCeremony] = useState<CeremonySnapshot | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

  // Breathing gate countdown (runs from overlay mount, controls Stage 2 unlock button)
  const [breathingTotalMs, setBreathingTotalMs] = useState(0);
  const [breathingRemainingMs, setBreathingRemainingMs] = useState(0);
  const promptStartRef = useRef<number>(0);

  // Stage 2 Timed Unlock & Direct Search selections
  const [selectedMinutes, setSelectedMinutes] = useState<number>(5);
  const [isCustomDuration, setIsCustomDuration] = useState(false);
  const [customMinutes, setCustomMinutes] = useState<string>('20');
  const [selectedPurpose, setSelectedPurpose] = useState<string>('');
  const [customPurpose, setCustomPurpose] = useState<string>('');
  const [directEngine, setDirectEngine] = useState<DirectSearchEngineId>('bilibili');
  const [directQuery, setDirectQuery] = useState('');

  // Transactional refs to prevent double-submit or stuck overlays
  const submittingRef = useRef(false);
  const resistSubmittedRef = useRef(false);
  const pendingResistReasonRef = useRef<string | undefined>(undefined);
  const ceremonyTimerRef = useRef<number | null>(null);
  const appStateRef = useRef<AppState | null>(null);
  appStateRef.current = appState;

  const clearCeremonyTimer = useCallback(() => {
    if (ceremonyTimerRef.current !== null) {
      window.clearTimeout(ceremonyTimerRef.current);
      ceremonyTimerRef.current = null;
    }
  }, []);

  const resetForPayload = useCallback(
    (nextPayload: InterceptionPromptPayload) => {
      clearCeremonyTimer();
      const totalMs = Math.max(0, Math.round((nextPayload.breathingSeconds ?? 0) * 1000));
      promptStartRef.current = performance.now();
      submittingRef.current = false;
      resistSubmittedRef.current = false;
      unlockSubmittedRef.current = false;
      pendingResistReasonRef.current = undefined;
      pendingUnlockRef.current = null;

      setPayload(nextPayload);
      setIconError(false);
      setStage('shield');
      setSubmitting(false);
      setCeremony(null);
      setSubmitError(null);
      setSelectedMinutes(5);
      setIsCustomDuration(false);
      setCustomMinutes('20');
      setSelectedPurpose('');
      setCustomPurpose('');
      setDirectQuery('');
      setBreathingTotalMs(totalMs);
      setBreathingRemainingMs(totalMs);

      client
        .getState()
        .then((st) => setAppState(st))
        .catch(() => {});
    },
    [clearCeremonyTimer, client]
  );

  // Body transparency & IPC prompt subscription
  useEffect(() => {
    document.body.classList.add('transparent-window');
    let active = true;

    client
      .getState()
      .then((st) => {
        if (active) setAppState(st);
      })
      .catch(() => {});

    client
      .getPendingInterception()
      .then((initial) => {
        if (active && initial) {
          resetForPayload(initial);
        }
      })
      .catch(() => {});

    const unsubPrompt = client.subscribeInterceptionPrompt((nextPayload) => {
      if (active) resetForPayload(nextPayload);
    });

    const unsubState = client.subscribeState((nextState) => {
      if (active) setAppState(nextState);
    });

    return () => {
      active = false;
      clearCeremonyTimer();
      unsubPrompt();
      unsubState();
      document.body.classList.remove('transparent-window');
    };
  }, [clearCeremonyTimer, client, resetForPayload]);

  // Smooth rAF breathing gate countdown
  useEffect(() => {
    if (!payload || stage === 'ceremony' || breathingTotalMs <= 0) {
      return;
    }

    let rafId = 0;
    const tick = () => {
      const elapsed = performance.now() - promptStartRef.current;
      const left = Math.max(0, breathingTotalMs - elapsed);
      setBreathingRemainingMs(left);
      if (left > 0) {
        rafId = window.requestAnimationFrame(tick);
      }
    };
    rafId = window.requestAnimationFrame(tick);

    return () => {
      if (rafId) window.cancelAnimationFrame(rafId);
    };
  }, [payload, stage, breathingTotalMs]);

  const palette = useMemo(() => {
    const raw = payload?.styleVariant ?? 0;
    const idx = ((Math.floor(raw) % OVERLAY_PALETTES.length) + OVERLAY_PALETTES.length) % OVERLAY_PALETTES.length;
    return OVERLAY_PALETTES[idx];
  }, [payload?.styleVariant]);

  const positiveApps = useMemo<PositiveApp[]>(() => {
    const source =
      payload?.positiveApps && payload.positiveApps.length > 0
        ? payload.positiveApps
        : appState?.positiveApps ?? [];
    return source.filter((a) => !a.deleted).slice(0, 6);
  }, [payload?.positiveApps, appState?.positiveApps]);

  const breathingUnlocked = breathingRemainingMs <= 0;
  const breathingRemaining = Math.ceil(breathingRemainingMs / 1000);
  const breathingProgress =
    breathingTotalMs > 0 ? Math.min(1, Math.max(0, 1 - breathingRemainingMs / breathingTotalMs)) : 1;

  // Active constellation info for Stage 2 floating SVG silhouette
  const activeConstellationInfo = useMemo(() => {
    const stars = appState?.stars ?? [];
    const nextSlot = findNextConstellationSlot(stars);
    const constellation = nextSlot?.constellation ?? CONSTELLATIONS[0];
    const litNodes = getConstellationLitNodes(stars, constellation.id);
    const nextNodeIndex = nextSlot ? nextSlot.nodeIndex : -1;
    const art = CONSTELLATION_ART[constellation.id];
    return { constellation, litNodes, nextNodeIndex, art };
  }, [appState]);

  const effectiveMinutes = useMemo(() => {
    if (isCustomDuration) {
      const parsed = Number.parseInt(customMinutes.trim(), 10);
      if (!Number.isNaN(parsed)) {
        return Math.min(120, Math.max(1, parsed));
      }
      return 15;
    }
    return selectedMinutes;
  }, [customMinutes, isCustomDuration, selectedMinutes]);

  const effectiveReason = useMemo(() => {
    const typed = customPurpose.trim();
    if (typed) return typed;
    if (selectedPurpose) return selectedPurpose;
    return '临时使用';
  }, [customPurpose, selectedPurpose]);

  // Transactional IPC resist submission with safety timeout so overlay NEVER locks up
  const flushResistDecision = useCallback(
    async (reason?: string, actionSummary?: string) => {
      if (resistSubmittedRef.current) return;
      resistSubmittedRef.current = true;
      clearCeremonyTimer();

      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          window.setTimeout(() => reject(new Error('IPC decision timeout')), 4500);
        });
        const res = await Promise.race([
          client.submitInterceptionDecision({ action: 'resist', reason }),
          timeoutPromise,
        ]);
        if (res.star) {
          setCeremony(
            buildCeremonyFromStar(
              res.star,
              res.state,
              actionSummary ?? '已为你守住此刻',
              payload?.isTest || payload?.triggerReason === 'test_preview'
            )
          );
        }
      } catch {
        // Fallback so the overlay can never get stuck on IPC failure
        resistSubmittedRef.current = false;
        submittingRef.current = false;
        setSubmitting(false);
        setSubmitError('同步返回较慢，可点击下方立即退出遮罩');
      }
    },
    [clearCeremonyTimer, client, payload?.isTest, payload?.triggerReason]
  );

  // Stage 3 — Star Birth Feedback + Transactional Resist Commit
  const triggerResistFlow = useCallback(
    (options?: {
      reason?: string;
      actionSummary?: string;
      sideEffect?: () => Promise<void>;
    }) => {
      if (!payload || submittingRef.current || stage === 'ceremony') return;
      submittingRef.current = true;
      resistSubmittedRef.current = false;
      pendingResistReasonRef.current = options?.reason;
      setSubmitting(true);
      setSubmitError(null);

      const actionSummary = options?.actionSummary ?? '已为你守住此刻';
      const preview = predictCeremony(appStateRef.current, payload, actionSummary);
      setCeremony(preview);
      setStage('ceremony');
      cosmicAudio.playStarBirthChime(preview.isGem);

      if (options?.sideEffect) {
        void options.sideEffect().catch(() => {});
      }

      clearCeremonyTimer();
      ceremonyTimerRef.current = window.setTimeout(() => {
        void flushResistDecision(options?.reason, actionSummary);
      }, 1080);
    },
    [clearCeremonyTimer, flushResistDecision, payload, stage]
  );

  const handleLightStar = useCallback(() => {
    triggerResistFlow({ actionSummary: '已为你守住此刻' });
  }, [triggerResistFlow]);

  // Direct Search: jump straight to search results, skip recommendation feed, AND light a star
  const handleDirectSearch = useCallback(
    (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      const q = directQuery.trim();
      if (!q || !payload || submittingRef.current) return;
      const engineMeta = DIRECT_SEARCH_ENGINES.find((item) => item.id === directEngine);
      const engineLabel = engineMeta?.label ?? directEngine;
      triggerResistFlow({
        reason: `直达搜索 · ${engineLabel}: ${q}`,
        actionSummary: `已为你直达 ${engineLabel} 搜索并守住此刻`,
        sideEffect: () => client.openDirectSearch(directEngine, q),
      });
    },
    [client, directEngine, directQuery, payload, triggerResistFlow]
  );

  // Positive App Redirect: launch productive app AND resist distracting app
  const handleChoosePositiveApp = useCallback(
    (app: PositiveApp) => {
      if (!payload || submittingRef.current) return;
      triggerResistFlow({
        reason: `转向好应用 · ${app.displayName}`,
        actionSummary: `已为你转向「${app.displayName}」并点亮星星`,
        sideEffect: () => client.launchPositiveApp(app.id),
      });
    },
    [client, payload, triggerResistFlow]
  );

  const unlockSubmittedRef = useRef(false);
  const pendingUnlockRef = useRef<{ grantedMinutes: number; reason: string } | null>(null);

  const flushAllowDecision = useCallback(async () => {
    if (unlockSubmittedRef.current || !pendingUnlockRef.current) return;
    unlockSubmittedRef.current = true;
    clearCeremonyTimer();
    const { grantedMinutes, reason } = pendingUnlockRef.current;
    try {
      const timeoutPromise = new Promise<never>((_, reject) => {
        window.setTimeout(() => reject(new Error('IPC allow timeout')), 4500);
      });
      await Promise.race([
        client.submitInterceptionDecision({
          action: 'allow',
          grantedMinutes,
          reason,
        }),
        timeoutPromise,
      ]);
    } catch {
      unlockSubmittedRef.current = false;
      submittingRef.current = false;
      setSubmitting(false);
      setSubmitError('放行请求未响应，请重试或点击「知道了」');
    }
  }, [clearCeremonyTimer, client]);

  // Confirm Timed Unlock from Stage 2 -> show luminous Hourglass "应用将解锁 X 分钟 / 知道了" card
  const handleConfirmUnlock = useCallback(() => {
    if (!payload || submittingRef.current || !breathingUnlocked) return;
    submittingRef.current = true;
    unlockSubmittedRef.current = false;
    pendingUnlockRef.current = { grantedMinutes: effectiveMinutes, reason: effectiveReason };
    setSubmitting(true);
    setSubmitError(null);
    setStage('unlocked');

    clearCeremonyTimer();
    ceremonyTimerRef.current = window.setTimeout(() => {
      void flushAllowDecision();
    }, 1250);
  }, [breathingUnlocked, clearCeremonyTimer, effectiveMinutes, effectiveReason, flushAllowDecision, payload]);

  // Keyboard shortcuts (ignore Enter inside text/number inputs so Direct Search & Purpose forms work naturally)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || !payload) return;
      const target = e.target as HTMLElement | null;
      const inInput =
        target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;

      if (stage === 'ceremony' && e.key === 'Escape') {
        e.preventDefault();
        void flushResistDecision(pendingResistReasonRef.current);
        return;
      }

      if (stage === 'unlocked' && (e.key === 'Escape' || e.key === 'Enter')) {
        e.preventDefault();
        void flushAllowDecision();
        return;
      }

      if (submittingRef.current) return;

      if (stage === 'shield' && (e.key === 'Escape' || (!inInput && e.key === 'Enter'))) {
        e.preventDefault();
        handleLightStar();
      } else if (stage === 'unlock' && e.key === 'Escape') {
        e.preventDefault();
        setStage('shield');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [flushResistDecision, handleLightStar, payload, stage]);

  const ceremonyConstellation = useMemo(() => {
    if (!ceremony || ceremony.constellationId === 'deep_space') return null;
    const def = CONSTELLATIONS.find((c) => c.id === ceremony.constellationId);
    const art = CONSTELLATION_ART[ceremony.constellationId];
    if (!def || !art) return null;
    return { def, art };
  }, [ceremony]);

  const triggerCtx = payload ? getTriggerContext(payload, palette.isLight) : null;

  const renderPositiveAppsShelf = (compact = false) => {
    if (positiveApps.length === 0) return null;
    return (
      <div className={`w-full ${compact ? 'mt-3.5' : 'mt-6'} flex flex-col items-center`}>
        <div
          className={`flex items-center gap-1.5 text-[11px] font-medium tracking-wider mb-2 ${palette.textMuted}`}
        >
          <Compass className="w-3.5 h-3.5" />
          <span>想多用 · 转去更有价值的事</span>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2 max-w-lg">
          {positiveApps.map((app) => (
            <button
              key={app.id}
              type="button"
              disabled={submitting}
              onClick={() => handleChoosePositiveApp(app)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-medium transition-all inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer active:scale-[0.97] disabled:opacity-50 ${palette.pillSurface}`}
            >
              {app.iconDataUrl ? (
                <img
                  src={app.iconDataUrl}
                  alt={app.displayName}
                  className="w-3.5 h-3.5 rounded object-contain shrink-0"
                />
              ) : app.launchUrl ? (
                <Globe className="w-3.5 h-3.5 opacity-80 shrink-0" />
              ) : (
                <Sparkles className="w-3.5 h-3.5 opacity-80 shrink-0" />
              )}
              <span className="max-w-[110px] truncate">{app.displayName}</span>
              <ArrowUpRight className="w-3 h-3 opacity-65 shrink-0" />
            </button>
          ))}
        </div>
      </div>
    );
  };

  return (
    <div
      className={`fixed inset-0 z-50 flex flex-col items-center justify-center overflow-y-auto overflow-x-hidden select-none transition-colors duration-500 ${palette.textPrimary}`}
      style={palette.backdropStyle}
    >
      <style>{`
        @keyframes spTwinkle {
          0%, 100% { opacity: 0.16; transform: scale(0.85); }
          50% { opacity: 0.92; transform: scale(1.22); }
        }
        @keyframes spFadeUp {
          0% { opacity: 0; transform: translateY(14px) scale(0.985); }
          100% { opacity: 1; transform: translateY(0) scale(1); }
        }
        @keyframes spStarIgnite {
          0% { opacity: 0; transform: scale(0.28) rotate(-18deg); }
          48% { opacity: 1; transform: scale(1.12) rotate(5deg); }
          100% { opacity: 1; transform: scale(1) rotate(0deg); }
        }
        @keyframes spHaloPulse {
          0% { transform: scale(0.82); opacity: 0.18; }
          50% { transform: scale(1.06); opacity: 0.62; }
          100% { transform: scale(0.92); opacity: 0.32; }
        }
        @keyframes spRingExpand {
          0% { transform: scale(0.45); opacity: 0.78; }
          100% { transform: scale(1.75); opacity: 0; }
        }
      `}</style>

      {/* Dynamic Anti-Habituation Atmospheric Veil & Aurora Pillars */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute inset-0 backdrop-blur-2xl" style={palette.veilStyle} />

        <div
          className="absolute -top-24 left-[14%] h-[78%] w-[260px] rounded-full blur-[110px] animate-aurora-drift"
          style={{ background: palette.pillarLeftBg }}
        />
        <div
          className="absolute -top-16 right-[16%] h-[72%] w-[290px] rounded-full blur-[120px] animate-aurora-drift"
          style={{ animationDelay: '2.8s', background: palette.pillarRightBg }}
        />
        <div
          className="absolute bottom-[-18%] left-1/2 -translate-x-1/2 h-[340px] w-[760px] rounded-full blur-[130px]"
          style={{ background: palette.bottomGlowBg }}
        />

        {/* Twinkling Micro-Stars */}
        <svg
          className="absolute inset-0 h-full w-full"
          style={{ opacity: palette.starOpacity }}
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          {TWILIGHT_STARS.map((s) => (
            <circle
              key={s.id}
              cx={s.x}
              cy={s.y}
              r={s.r * 0.15}
              fill={palette.isLight ? palette.starTint : s.color}
              style={{
                transformOrigin: `${s.x}% ${s.y}%`,
                animation: `spTwinkle ${s.duration}s ease-in-out ${s.delay}s infinite`,
              }}
            />
          ))}
        </svg>
      </div>

      {/* Loading Fallback Before Initial IPC Payload */}
      {!payload ? (
        <div className={`relative z-10 flex flex-col items-center gap-4 ${palette.textSecondary}`}>
          <div className={`h-14 w-14 rounded-full flex items-center justify-center animate-cosmic-breathe ${palette.pillSurface}`}>
            <Sparkles className="w-6 h-6" />
          </div>
          <p className="text-sm tracking-[0.2em]">暂停一秒，倾听此刻…</p>
        </div>
      ) : stage === 'unlocked' ? (
        /* ================================================================
           STAGE 2.5 — LUMINOUS HOURGLASS UNLOCK CONFIRMATION ("应用将解锁 X 分钟")
           ================================================================ */
        <div
          className="relative z-10 flex flex-col items-center justify-center px-6 py-8 text-center max-w-md w-full"
          style={{ animation: 'spFadeUp 0.34s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          <div
            className={`relative overflow-hidden w-[290px] sm:w-[320px] rounded-[36px] px-7 py-10 mb-6 flex flex-col items-center ${palette.capsuleSurface}`}
          >
            {/* Glowing curved atmospheric horizon inside the frosted hourglass card */}
            <div
              className="pointer-events-none absolute -bottom-24 left-1/2 -translate-x-1/2 w-[380px] h-[230px] rounded-[50%] border border-white/45"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 0%, rgba(125, 211, 252, 0.35) 0%, rgba(37, 99, 235, 0.42) 55%, rgba(23, 55, 138, 0.65) 100%)',
              }}
            />

            <div className="relative z-10 mb-5 flex h-16 w-16 items-center justify-center rounded-2xl bg-white/18 border border-white/55 shadow-[0_12px_28px_rgba(15,48,125,0.22),inset_0_1px_0_rgba(255,255,255,0.75)] backdrop-blur-xl">
              <Hourglass className="w-8 h-8 text-white drop-shadow-[0_4px_12px_rgba(255,255,255,0.55)]" />
            </div>

            <div className={`relative z-10 text-sm font-medium tracking-wider mb-1 ${palette.textSecondary}`}>
              应用将解锁
            </div>
            <div className={`relative z-10 text-3xl font-semibold tracking-wide tabular-nums ${palette.textPrimary}`}>
              {effectiveMinutes} 分钟
            </div>
            <div className={`relative z-10 mt-2 text-xs ${palette.textMuted}`}>
              {payload.displayName} · 计时结束自动温和提醒
            </div>
          </div>

          {submitError && (
            <p className="mb-3 text-xs text-rose-200 text-center">{submitError}</p>
          )}

          <button
            type="button"
            onClick={() => void flushAllowDecision()}
            style={palette.unlockCtaStyle}
            className={`w-[260px] rounded-full px-8 py-3.5 text-base font-semibold tracking-widest transition-all duration-200 hover:brightness-105 active:scale-[0.98] cursor-pointer ${palette.unlockCtaClass}`}
          >
            知道了
          </button>
        </div>
      ) : stage === 'ceremony' && ceremony ? (
        /* ================================================================
           STAGE 3 — HONEST STAR-BIRTH CEREMONY WITH TRANSACTIONAL SAFETY
           ================================================================ */
        <div
          className="relative z-10 flex flex-col items-center justify-center px-6 py-8 text-center max-w-xl w-full"
          style={{ animation: 'spFadeUp 0.4s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          {ceremonyConstellation && (
            <svg
              viewBox={ceremonyConstellation.art.viewBox}
              className="pointer-events-none absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-[66%] w-[360px] sm:w-[440px] h-auto opacity-38"
              aria-hidden="true"
            >
              {ceremonyConstellation.def.edges.map(([a, b], idx) => {
                const ptA = ceremonyConstellation.art.starPoints[a];
                const ptB = ceremonyConstellation.art.starPoints[b];
                if (!ptA || !ptB) return null;
                return (
                  <line
                    key={`ce-${idx}`}
                    x1={ptA[0]}
                    y1={ptA[1]}
                    x2={ptB[0]}
                    y2={ptB[1]}
                    stroke={palette.constellationStroke}
                    strokeWidth="0.95"
                    strokeDasharray="2 3"
                  />
                );
              })}
              {ceremonyConstellation.art.starPoints.map(([sx, sy], idx) => {
                const isLit = idx < ceremony.litAfterCount;
                return (
                  <circle
                    key={`cn-${idx}`}
                    cx={sx}
                    cy={sy}
                    r={isLit ? 2.8 : 1.7}
                    fill={
                      isLit
                        ? palette.isLight
                          ? '#e64556'
                          : '#ffffff'
                        : palette.constellationAccentStroke
                    }
                  />
                );
              })}
            </svg>
          )}

          {/* Radiant 4-Pointed Diamond Star Inside a Luminous Circular Halo Ring */}
          <div className="relative flex items-center justify-center w-52 h-52 mb-5">
            <div
              className="absolute inset-4 rounded-full blur-3xl opacity-75"
              style={{
                background: ceremony.isGem
                  ? `radial-gradient(circle, ${ceremony.accentColor}dd 0%, rgba(167, 139, 250, 0.35) 55%, transparent 78%)`
                  : palette.isLight
                    ? 'radial-gradient(circle, rgba(251, 146, 60, 0.45) 0%, rgba(251, 113, 133, 0.25) 55%, transparent 78%)'
                    : 'radial-gradient(circle, rgba(224, 242, 254, 0.85) 0%, rgba(125, 211, 252, 0.42) 52%, transparent 78%)',
              }}
            />
            <div
              className={`absolute w-32 h-32 rounded-full border ${
                palette.isLight ? 'border-rose-400/55' : 'border-white/60'
              }`}
              style={{ animation: 'spRingExpand 1.15s cubic-bezier(0.16, 1, 0.3, 1) forwards' }}
            />
            <div
              className={`absolute w-40 h-40 rounded-full border ${
                palette.isLight
                  ? 'border-rose-300/65 shadow-[0_0_28px_rgba(244,114,182,0.22)]'
                  : 'border-white/55 shadow-[0_0_32px_rgba(224,242,254,0.45),inset_0_0_24px_rgba(224,242,254,0.22)]'
              }`}
              style={{ animation: 'spHaloPulse 2.6s ease-in-out infinite' }}
            />

            <div
              className="relative z-10"
              style={{ animation: 'spStarIgnite 0.68s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
            >
              <CrystalFourPointStar
                size={108}
                accentColor={ceremony.accentColor}
                radiant
                isLight={palette.isLight}
              />
            </div>
          </div>

          <div className="mb-1.5 inline-flex items-center gap-2 rounded-full px-3.5 py-1 text-xs font-medium tracking-wider opacity-95">
            {ceremony.isGem && (
              <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/20 border border-amber-300/45 px-2.5 py-0.5 text-[11px]">
                <Gem className="w-3 h-3" style={{ color: ceremony.accentColor }} />
                {ceremony.gemName || '稀有宝石星'}
              </span>
            )}
            <span className={`font-mono tabular-nums ${palette.textSecondary}`}>
              #No.{ceremony.starIndex}
            </span>
            {ceremony.isPreview && (
              <span className="rounded-full bg-emerald-400/20 border border-emerald-300/40 px-2 py-0.5 text-[10px]">
                预览模式
              </span>
            )}
          </div>

          <p className={`text-sm font-medium tracking-wide mb-1.5 ${palette.textSecondary}`}>
            {ceremony.actionSummary}
          </p>

          <h2 className={`font-editorial text-3xl sm:text-4xl font-medium tracking-[0.14em] mb-2 ${palette.textPrimary}`}>
            {ceremony.nodeName}
            {ceremony.nodeBayer && (
              <span className={`ml-2.5 font-sans text-sm font-light tracking-[0.18em] ${palette.textMuted}`}>
                {ceremony.nodeBayer}
              </span>
            )}
          </h2>

          <div className={`text-sm font-medium tracking-wider mb-1 ${palette.textSecondary}`}>
            {ceremony.constellationName}{' '}
            <span className="tabular-nums">
              {ceremony.litAfterCount}/{ceremony.totalNodes}
            </span>
          </div>

          <p className={`text-xs sm:text-sm tracking-wide mb-3 ${palette.textMuted}`}>
            {ceremony.constellationId === 'deep_space'
              ? '深空星河又多了一颗由清醒点亮的自由星辰。'
              : ceremony.remainingNodes > 0
                ? `距离点亮完整${ceremony.constellationName}还差 ${ceremony.remainingNodes} 颗星星。`
                : `恭喜！${ceremony.constellationName}已全部点亮！`}
          </p>

          <div className={`text-[11px] tracking-[0.22em] mb-5 tabular-nums ${palette.textMuted}`}>
            {ceremony.dateText}
          </div>

          <div className={`inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs sm:text-sm font-medium ${palette.pillSurface}`}>
            <span className="opacity-80">退出</span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-black/10 px-2.5 py-0.5">
              {payload.iconDataUrl && !iconError ? (
                <img
                  src={payload.iconDataUrl}
                  alt={payload.displayName}
                  className="h-4 w-4 rounded object-contain"
                  onError={() => setIconError(true)}
                />
              ) : (
                <AppWindow className="h-3.5 w-3.5" />
              )}
              <span className="max-w-[140px] truncate">{payload.displayName}</span>
            </span>
            <span className="opacity-80">获得</span>
          </div>

          {submitError ? (
            <div className="mt-5 flex flex-col items-center gap-2">
              <p className="text-xs text-rose-400">{submitError}</p>
              <button
                type="button"
                onClick={() => void flushResistDecision(pendingResistReasonRef.current)}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer ${palette.pillSurface}`}
              >
                重试并退出遮罩
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void flushResistDecision(pendingResistReasonRef.current)}
              className={`mt-5 text-[11px] tracking-wider underline underline-offset-4 opacity-70 hover:opacity-100 cursor-pointer ${palette.textMuted}`}
            >
              立即完成并返回
            </button>
          )}
        </div>
      ) : stage === 'shield' ? (
        /* ================================================================
           STAGE 1 — SERENE INSTANT PAUSE SHIELD (6 ANTI-HABITUATION STYLES)
           ================================================================ */
        <div
          className="relative z-10 flex flex-col items-center justify-center w-full max-w-xl px-6 py-7 text-center"
          style={{ animation: 'spFadeUp 0.42s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          {/* Top Translucent Trigger Context Pill */}
          {triggerCtx && (
            <div className={`mb-8 inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium tracking-wider ${palette.pillSurface}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${triggerCtx.dotClass} animate-pulse`} />
              {triggerCtx.icon}
              <span>{triggerCtx.label}</span>
            </div>
          )}

          {/* Centerpiece Crystal Star Hovering Above App Badge */}
          <div className="relative flex flex-col items-center mb-5">
            <div className="relative flex items-center justify-center w-24 h-24 sm:w-28 sm:h-28 mb-3.5 animate-star-float">
              <div
                className="absolute inset-0 rounded-full blur-2xl animate-cosmic-breathe"
                style={{
                  background: palette.isLight
                    ? 'radial-gradient(circle, rgba(251, 146, 60, 0.35) 0%, rgba(251, 113, 133, 0.22) 58%, transparent 78%)'
                    : 'radial-gradient(circle, rgba(224, 242, 254, 0.50) 0%, rgba(167, 139, 250, 0.25) 55%, transparent 78%)',
                }}
              />
              <CrystalFourPointStar
                size={88}
                accentColor={palette.starAccent}
                isLight={palette.isLight}
              />
            </div>

            {/* App Identity Badge */}
            <div className={`inline-flex items-center gap-2.5 rounded-full px-4 py-1.5 ${palette.pillSurface}`}>
              <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-black/10 shrink-0">
                {payload.iconDataUrl && !iconError ? (
                  <img
                    src={payload.iconDataUrl}
                    alt={payload.displayName}
                    className="h-4.5 w-4.5 rounded object-contain"
                    onError={() => setIconError(true)}
                  />
                ) : (
                  <AppWindow className="h-4 w-4" />
                )}
              </div>
              <span className="text-sm font-medium tracking-wide max-w-[220px] truncate">
                {payload.displayName}
              </span>
            </div>
          </div>

          {/* Editorial Reflection Headline */}
          <h1
            className={`font-editorial text-3xl sm:text-[36px] font-medium leading-snug tracking-wider mb-4 max-w-md ${palette.textPrimary}`}
          >
            {payload.promptText || '现在是必须打开吗？'}
          </h1>

          {/* Today Usage Counter Pill */}
          <div
            className={`mb-8 inline-flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-full border px-4 py-1.5 text-xs font-medium backdrop-blur-md ${palette.counterBadge}`}
          >
            <span className={`h-1.5 w-1.5 rounded-full shrink-0 ${palette.counterDot}`} />
            <span className="tabular-nums">
              今天已经打开 {payload.todayOpens}
              {payload.dailyMaxOpens > 0 ? `/${payload.dailyMaxOpens}` : ''} 次
            </span>
            {payload.todayMinutes > 0 && (
              <>
                <span className="opacity-60">·</span>
                <span className="tabular-nums">累计 {payload.todayMinutes} 分钟</span>
              </>
            )}
          </div>

          {/* Two Signature Rounded-Full Buttons Stacked Vertically */}
          <div className="flex flex-col items-center gap-3.5 w-full max-w-xs">
            <button
              type="button"
              onClick={handleLightStar}
              disabled={submitting}
              style={palette.primaryCtaStyle}
              className={`w-full rounded-full px-6 py-3.5 text-[15px] font-semibold tracking-wider transition-all duration-300 active:scale-[0.98] cursor-pointer disabled:opacity-60 ${palette.primaryCtaClass}`}
            >
              <span className="relative z-10 flex items-center justify-center gap-2">
                <FourPointGlyph className="w-4 h-4" />
                <span>点亮星星</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => setStage('unlock')}
              disabled={submitting}
              className={`w-full rounded-full px-6 py-3.5 text-[15px] font-medium tracking-wider transition-all duration-300 active:scale-[0.98] cursor-pointer disabled:opacity-60 ${palette.secondaryCtaClass}`}
            >
              申请使用
            </button>
          </div>

          {/* Productive Positive Apps Redirect Chips */}
          {renderPositiveAppsShelf(false)}

          <p className={`mt-5 text-[11px] tracking-wider ${palette.textMuted}`}>
            按{' '}
            <kbd className="rounded border border-current/25 bg-current/10 px-1.5 py-0.5 text-[10px]">
              Esc
            </kbd>{' '}
            或{' '}
            <kbd className="rounded border border-current/25 bg-current/10 px-1.5 py-0.5 text-[10px]">
              Enter
            </kbd>{' '}
            立即点亮星星
          </p>
        </div>
      ) : (
        /* ================================================================
           STAGE 2 — DIRECT SEARCH + TIMED UNLOCK CAPSULE + POSITIVE APPS
           ================================================================ */
        <div
          className="relative z-10 flex flex-col items-center justify-center w-full max-w-md px-5 py-5"
          style={{ animation: 'spFadeUp 0.36s cubic-bezier(0.22, 1, 0.36, 1) forwards' }}
        >
          {/* Compact Top Return Row */}
          <div className="w-full flex items-center justify-between mb-2">
            <button
              type="button"
              onClick={() => setStage('shield')}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition cursor-pointer ${palette.pillSurface}`}
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>返回</span>
            </button>

            <div className={`inline-flex items-center gap-2 rounded-full px-3.5 py-1.5 text-xs ${palette.pillSurface}`}>
              {payload.iconDataUrl && !iconError ? (
                <img
                  src={payload.iconDataUrl}
                  alt={payload.displayName}
                  className="h-3.5 w-3.5 rounded object-contain"
                  onError={() => setIconError(true)}
                />
              ) : (
                <AppWindow className="h-3.5 w-3.5" />
              )}
              <span className="max-w-[150px] truncate font-medium">{payload.displayName}</span>
            </div>
          </div>

          {/* Faint Glowing SVG Silhouette of Currently Active Constellation */}
          {activeConstellationInfo.art && (
            <div className="relative flex flex-col items-center mb-2 pointer-events-none">
              <svg
                viewBox={activeConstellationInfo.art.viewBox}
                className="w-[175px] h-[112px] overflow-visible animate-star-float"
                aria-hidden="true"
              >
                <g fill="none" strokeLinecap="round" strokeLinejoin="round">
                  {activeConstellationInfo.art.paths.map((d, i) => (
                    <path
                      key={`sp2-p-${i}`}
                      d={d}
                      stroke={palette.constellationStroke}
                      strokeWidth="1.3"
                    />
                  ))}
                  {activeConstellationInfo.art.accentPaths.map((d, i) => (
                    <path
                      key={`sp2-a-${i}`}
                      d={d}
                      stroke={palette.constellationAccentStroke}
                      strokeWidth="0.9"
                    />
                  ))}
                </g>

                {activeConstellationInfo.constellation.edges.map(([a, b], idx) => {
                  const ptA = activeConstellationInfo.art.starPoints[a];
                  const ptB = activeConstellationInfo.art.starPoints[b];
                  if (!ptA || !ptB) return null;
                  const bothLit =
                    activeConstellationInfo.litNodes.includes(a) &&
                    activeConstellationInfo.litNodes.includes(b);
                  return (
                    <line
                      key={`sp2-e-${idx}`}
                      x1={ptA[0]}
                      y1={ptA[1]}
                      x2={ptB[0]}
                      y2={ptB[1]}
                      stroke={
                        bothLit
                          ? palette.isLight
                            ? '#e64556'
                            : 'rgba(255,255,255,0.9)'
                          : palette.constellationAccentStroke
                      }
                      strokeWidth={bothLit ? '1.2' : '0.75'}
                      strokeDasharray={bothLit ? undefined : '2.2 2.8'}
                    />
                  );
                })}

                {activeConstellationInfo.art.starPoints.map(([sx, sy], idx) => {
                  const isLit = activeConstellationInfo.litNodes.includes(idx);
                  const isNext = idx === activeConstellationInfo.nextNodeIndex;
                  const sz = isLit ? 5.2 : isNext ? 4.2 : 2.5;
                  return (
                    <g key={`sp2-n-${idx}`} transform={`translate(${sx}, ${sy})`}>
                      <path
                        d={`M 0 ${-sz} Q 0.7 -0.7 ${sz} 0 Q 0.7 0.7 0 ${sz} Q -0.7 0.7 ${-sz} 0 Q -0.7 -0.7 0 ${-sz} Z`}
                        fill={
                          isLit
                            ? palette.isLight
                              ? '#ef5350'
                              : '#ffffff'
                            : isNext
                              ? '#f59e0b'
                              : palette.constellationStroke
                        }
                      />
                    </g>
                  );
                })}
              </svg>
              <div className={`-mt-1 text-[11px] tracking-[0.2em] ${palette.textMuted}`}>
                {activeConstellationInfo.constellation.name} ·{' '}
                <span className="tabular-nums">
                  {activeConstellationInfo.litNodes.length}/
                  {activeConstellationInfo.constellation.nodes.length}
                </span>
              </div>
            </div>
          )}

          {/* Direct Search Frosted Bar (Skip Recommendation Feed -> Search Directly + Light Star!) */}
          <form
            onSubmit={handleDirectSearch}
            className={`w-full rounded-[24px] p-3.5 mb-3 text-left ${palette.capsuleSurface}`}
          >
            <div className="flex items-center justify-between gap-2 mb-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold">
                <Search className="w-3.5 h-3.5 opacity-85" />
                <span>直达搜索</span>
              </div>
              <span className={`text-[10px] ${palette.textMuted}`}>
                跳过推荐流 · 搜完即走并点亮星
              </span>
            </div>

            <div className="flex flex-wrap gap-1.5 mb-2">
              {DIRECT_SEARCH_ENGINES.map((eng) => {
                const active = directEngine === eng.id;
                return (
                  <button
                    key={eng.id}
                    type="button"
                    onClick={() => setDirectEngine(eng.id)}
                    className={`rounded-full px-2.5 py-0.5 text-[11px] transition cursor-pointer whitespace-nowrap ${
                      active ? palette.pillActiveSurface : palette.pillSurface
                    }`}
                  >
                    {eng.label}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                value={directQuery}
                onChange={(e) => setDirectQuery(e.target.value)}
                placeholder="只查想看的内容，输入关键词直达..."
                className={`flex-1 rounded-full border px-3.5 py-1.5 text-xs outline-none transition ${palette.inputSurface}`}
              />
              <button
                type="submit"
                disabled={!directQuery.trim() || submitting}
                style={palette.primaryCtaStyle}
                className={`rounded-full px-4 py-1.5 text-xs font-semibold whitespace-nowrap shrink-0 transition cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${palette.primaryCtaClass}`}
              >
                直达
              </button>
            </div>
          </form>

          {/* Centerpiece Liquid-Glass Timed Unlock Capsule */}
          <div className={`w-full rounded-[28px] p-4.5 sm:p-5 mb-3.5 text-left ${palette.capsuleSurface}`}>
            <div className="flex items-center justify-between mb-3.5">
              <h2 className="text-sm sm:text-base font-semibold tracking-wide">
                设置本次使用时长
              </h2>
              <span className={`rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${palette.pillSurface}`}>
                {effectiveMinutes} 分钟
              </span>
            </div>

            {/* Duration Pills */}
            <div className="grid grid-cols-5 gap-1.5 mb-3">
              {DURATION_PRESETS.map((mins) => {
                const active = !isCustomDuration && selectedMinutes === mins;
                return (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => {
                      setIsCustomDuration(false);
                      setSelectedMinutes(mins);
                    }}
                    className={`rounded-full py-2 text-xs font-medium tracking-tight whitespace-nowrap transition-all duration-200 cursor-pointer ${
                      active ? `${palette.pillActiveSurface} scale-[1.02]` : palette.pillSurface
                    }`}
                  >
                    {mins}分钟
                  </button>
                );
              })}

              <button
                type="button"
                onClick={() => setIsCustomDuration(true)}
                className={`rounded-full py-2 text-xs font-medium tracking-tight whitespace-nowrap transition-all duration-200 cursor-pointer ${
                  isCustomDuration ? `${palette.pillActiveSurface} scale-[1.02]` : palette.pillSurface
                }`}
              >
                自定义
              </button>
            </div>

            {isCustomDuration && (
              <div className="mb-3 flex items-center justify-between rounded-2xl border border-current/20 bg-current/[0.06] px-3.5 py-2">
                <span className={`text-xs ${palette.textSecondary}`}>自定义时长（1–120 分钟）</span>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={customMinutes}
                    onChange={(e) => setCustomMinutes(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing && breathingUnlocked) {
                        e.preventDefault();
                        void handleConfirmUnlock();
                      }
                    }}
                    className={`w-16 rounded-lg border px-2 py-1 text-center text-xs font-semibold outline-none tabular-nums ${palette.inputSurface}`}
                  />
                  <span className={`text-xs ${palette.textSecondary}`}>分钟</span>
                </div>
              </div>
            )}

            {/* Compact Purpose Chips + Optional Custom Input */}
            <div className="pt-3 border-t border-current/15">
              <div className={`text-[11px] font-medium tracking-wider mb-2 ${palette.textMuted}`}>
                本次用途（选填）
              </div>
              <div className="flex flex-wrap gap-1.5 mb-2">
                {PURPOSE_CHIPS.map((chip) => {
                  const active = customPurpose.trim() === '' && selectedPurpose === chip;
                  return (
                    <button
                      key={chip}
                      type="button"
                      onClick={() => {
                        setSelectedPurpose(active ? '' : chip);
                        setCustomPurpose('');
                      }}
                      className={`rounded-full px-3 py-1 text-xs transition-all cursor-pointer ${
                        active ? palette.pillActiveSurface : palette.pillSurface
                      }`}
                    >
                      {chip}
                    </button>
                  );
                })}
              </div>

              <input
                type="text"
                maxLength={40}
                value={customPurpose}
                onChange={(e) => setCustomPurpose(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing && breathingUnlocked) {
                    e.preventDefault();
                    void handleConfirmUnlock();
                  }
                }}
                placeholder="或输入一句本次打开的目的…"
                className={`w-full rounded-2xl border px-3.5 py-2 text-xs outline-none transition ${palette.inputSurface}`}
              />
            </div>
          </div>

          {submitError && (
            <p className="mb-2 text-xs text-rose-400 text-center">{submitError}</p>
          )}

          {/* Two Iconic Wide Rounded-Full Pills Below the Capsule */}
          <div className="flex flex-col items-center gap-2.5 w-full max-w-xs">
            <button
              type="button"
              onClick={handleLightStar}
              disabled={submitting}
              style={palette.primaryCtaStyle}
              className={`w-full rounded-full px-6 py-3 text-[15px] font-semibold tracking-wider transition-all duration-300 active:scale-[0.98] cursor-pointer disabled:opacity-60 ${palette.primaryCtaClass}`}
            >
              <span className="relative z-10 flex items-center justify-center gap-2">
                <FourPointGlyph className="w-4 h-4" />
                <span>点亮星星</span>
              </span>
            </button>

            <button
              type="button"
              onClick={() => void handleConfirmUnlock()}
              disabled={!breathingUnlocked || submitting}
              style={palette.unlockCtaStyle}
              className={`relative overflow-hidden w-full rounded-full px-6 py-3 text-[15px] font-semibold tracking-wider transition-all duration-300 ${palette.unlockCtaClass} ${
                breathingUnlocked && !submitting
                  ? 'hover:brightness-105 active:scale-[0.98] cursor-pointer'
                  : 'opacity-65 cursor-not-allowed'
              }`}
            >
              {!breathingUnlocked && breathingTotalMs > 0 && (
                <span
                  className="pointer-events-none absolute inset-y-0 left-0 bg-white/20 transition-[width] duration-75"
                  style={{ width: `${Math.round(breathingProgress * 100)}%` }}
                />
              )}
              <span className="relative z-10 tabular-nums">
                {breathingUnlocked
                  ? `解锁 ${effectiveMinutes} 分钟`
                  : `${breathingRemaining} 秒可操作`}
              </span>
            </button>
          </div>

          {/* Productive Positive Apps Redirect Chips */}
          {renderPositiveAppsShelf(true)}
        </div>
      )}
    </div>
  );
};

export default InterceptionOverlayView;
