import React, { useEffect, useId, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Compass,
  Eye,
  Gem,
  Globe2,
  Lock,
  Move,
  Sparkles,
  Star,
  Telescope,
} from 'lucide-react';
import type { AppState, StarRecord } from '@shared/types';
import type { ComputedStats } from '@shared/syncEngine';
import {
  CONSTELLATIONS,
  GEM_VARIANTS,
  PLANETS,
  getGemVariantDef,
  type GemVariantDef,
} from '@shared/astronomy';
import { getClient } from '@/lib/clientBridge';
import { CelestialIllustration } from '../components/CelestialIllustration';
import { Planet3DCanvas } from '../components/Planet3DCanvas';

export interface ArchivesViewProps {
  state: AppState;
  stats: ComputedStats;
  onSelectGemStar: (star: StarRecord) => void;
}

type ArchiveTab = 'constellations' | 'planets' | 'gems';

function formatDateShort(ts: number): string {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}`;
}

function formatSourceLabel(source: StarRecord['source']): string {
  switch (source) {
    case 'interception_resisted':
      return '拦截克制';
    case 'focus_completed':
      return '深度专注';
    case 'manual_restraint':
      return '主动放下';
    case 'milestone_bonus':
      return '里程碑馈赠';
  }
}

const GemCrystalSvg: React.FC<{ variant: GemVariantDef; size?: number }> = ({
  variant,
  size = 54,
}) => {
  const uid = useId();
  const gradId = `gem-grad-${variant.id}-${uid}`;
  const facetId = `gem-facet-${variant.id}-${uid}`;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className="drop-shadow-[0_0_16px_rgba(255,255,255,0.28)]"
    >
      <defs>
        <linearGradient id={gradId} x1="12" y1="6" x2="52" y2="58" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={variant.facetColor} />
          <stop offset="48%" stopColor={variant.coreColor} />
          <stop offset="100%" stopColor={variant.glowColor} />
        </linearGradient>
        <linearGradient id={facetId} x1="32" y1="4" x2="32" y2="60" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#ffffff" stopOpacity="0.88" />
          <stop offset="100%" stopColor={variant.glowColor} stopOpacity="0.18" />
        </linearGradient>
      </defs>
      <polygon
        points="32,4 52,22 46,52 32,60 18,52 12,22"
        fill={`url(#${gradId})`}
        stroke={variant.facetColor}
        strokeOpacity="0.78"
        strokeWidth="1.2"
      />
      <polygon points="32,4 43,23 32,33 21,23" fill={`url(#${facetId})`} opacity="0.88" />
      <polygon points="32,33 43,23 52,22 46,52" fill={variant.glowColor} opacity="0.35" />
      <polygon points="32,33 21,23 12,22 18,52" fill={variant.facetColor} opacity="0.24" />
      <line x1="32" y1="33" x2="32" y2="60" stroke={variant.facetColor} strokeOpacity="0.52" />
      <circle cx="27" cy="18" r="2.2" fill="#ffffff" opacity="0.95" />
    </svg>
  );
};

export const ArchivesView: React.FC<ArchivesViewProps> = ({
  state,
  stats,
  onSelectGemStar,
}) => {
  const client = useMemo(() => getClient(), []);
  const [activeTab, setActiveTab] = useState<ArchiveTab>('constellations');

  // Constellation tab state
  const [selectedConstellationId, setSelectedConstellationId] = useState<string>(
    CONSTELLATIONS[0].id
  );
  const [hoveredNodeIdx, setHoveredNodeIdx] = useState<number | null>(null);
  const [showArt, setShowArt] = useState<boolean>(
    () => state.settings.showConstellationArt ?? true
  );

  useEffect(() => {
    setShowArt(state.settings.showConstellationArt ?? true);
  }, [state.settings.showConstellationArt]);

  const handleSetShowArt = (next: boolean) => {
    setShowArt(next);
    void client.updateSettings({ showConstellationArt: next });
  };

  // Planets tab state
  const [selectedPlanetId, setSelectedPlanetId] = useState<string>(PLANETS[0].id);
  const [previewAll, setPreviewAll] = useState<boolean>(false);

  // Stars mapped by constellationId -> nodeIndex -> StarRecord
  const starsByConstellationNode = useMemo(() => {
    const outer = new Map<string, Map<number, StarRecord>>();
    for (const star of state.stars) {
      if (star.constellationNodeIndex < 0) continue;
      let inner = outer.get(star.constellationId);
      if (!inner) {
        inner = new Map<number, StarRecord>();
        outer.set(star.constellationId, inner);
      }
      if (!inner.has(star.constellationNodeIndex)) {
        inner.set(star.constellationNodeIndex, star);
      }
    }
    return outer;
  }, [state.stars]);

  const selectedConstellation = useMemo(
    () =>
      CONSTELLATIONS.find((c) => c.id === selectedConstellationId) ?? CONSTELLATIONS[0],
    [selectedConstellationId]
  );

  const selectedPlanet = useMemo(
    () => PLANETS.find((p) => p.id === selectedPlanetId) ?? PLANETS[0],
    [selectedPlanetId]
  );

  const gemStars = useMemo(
    () => state.stars.filter((s) => s.isGem).sort((a, b) => b.createdAt - a.createdAt),
    [state.stars]
  );

  const gemCountsByVariant = useMemo(() => {
    const counts = new Map<string, number>();
    for (const star of gemStars) {
      const vid = star.gemVariant ?? 'sapphire';
      counts.set(vid, (counts.get(vid) ?? 0) + 1);
    }
    return counts;
  }, [gemStars]);

  const starsToNextMilestoneGem = 5 - (state.stars.length % 5);

  return (
    <div className="w-full max-w-7xl mx-auto px-4 sm:px-8 py-5 sm:py-6 space-y-6 pb-20">
      {/* Top Header + Liquid-Glass Segmented Tab Switcher (Zero-Wrap & Zero-Clip!) */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
            星海图鉴 · 天文档案
          </h1>
          <p className="text-xs sm:text-sm text-white/75 mt-1">
            每一次克制与专注都在真实坐标上点亮神话星座、解锁太阳系行星，并凝结稀有宝石星
          </p>
        </div>

        {/* 3-Tab Liquid-Glass Segmented Switcher */}
        <div className="liquid-pill p-1 rounded-full inline-flex items-center gap-1 shrink-0 max-w-full overflow-x-auto">
          <button
            type="button"
            onClick={() => setActiveTab('constellations')}
            className={`px-3.5 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-2 cursor-pointer ${
              activeTab === 'constellations'
                ? 'liquid-pill-active font-semibold'
                : 'text-white/85 hover:text-white hover:bg-white/12'
            }`}
          >
            <Telescope className="w-4 h-4 shrink-0" />
            <span>星座档案</span>
            <span className="text-[11px] font-mono opacity-80">
              {stats.completedConstellations}/{CONSTELLATIONS.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('planets')}
            className={`px-3.5 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-2 cursor-pointer ${
              activeTab === 'planets'
                ? 'liquid-pill-active font-semibold'
                : 'text-white/85 hover:text-white hover:bg-white/12'
            }`}
          >
            <Globe2 className="w-4 h-4 shrink-0" />
            <span>八大行星</span>
            <span className="text-[11px] font-mono opacity-80">
              {stats.unlockedPlanetsCount}/{PLANETS.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('gems')}
            className={`px-3.5 sm:px-4 py-2 rounded-full text-xs sm:text-sm font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-2 cursor-pointer ${
              activeTab === 'gems'
                ? 'liquid-pill-active font-semibold'
                : 'text-white/85 hover:text-white hover:bg-white/12'
            }`}
          >
            <Gem className="w-4 h-4 shrink-0" />
            <span>宝石星馆</span>
            <span className="text-[11px] font-mono opacity-80">{gemStars.length}</span>
          </button>
        </div>
      </div>

      {/* =================================================================== */}
      {/* TAB 1: CONSTELLATIONS (12 神话剪影星座档案)                           */}
      {/* =================================================================== */}
      {activeTab === 'constellations' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left: 12 Luminous Constellation Silhouette Cards */}
          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-4">
            {CONSTELLATIONS.map((constellation) => {
              const prog = stats.constellationProgress[constellation.id] ?? {
                litNodes: [],
                total: constellation.nodes.length,
                completed: false,
              };
              const isSelected = constellation.id === selectedConstellation.id;

              return (
                <button
                  key={constellation.id}
                  type="button"
                  onClick={() => {
                    setSelectedConstellationId(constellation.id);
                    setHoveredNodeIdx(null);
                  }}
                  className={`text-left rounded-[26px] p-4 transition-all duration-300 cursor-pointer group ${
                    isSelected
                      ? 'liquid-glass-strong ring-1 ring-white/70 -translate-y-0.5'
                      : 'liquid-glass hover:bg-white/[0.14] hover:-translate-y-0.5'
                  }`}
                >
                  {/* Top Meta */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-white truncate tracking-wide">
                        {constellation.name}
                      </div>
                      <div className="text-[10px] uppercase tracking-[0.26em] text-white/65 truncate mt-0.5">
                        {constellation.enName}
                      </div>
                    </div>
                    {prog.completed ? (
                      <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-amber-200/25 text-amber-100 border border-amber-100/45 shrink-0 whitespace-nowrap">
                        <Sparkles className="w-2.5 h-2.5" />
                        已点亮
                      </span>
                    ) : (
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/14 text-white/90 border border-white/25 shrink-0 whitespace-nowrap">
                        {prog.litNodes.length}/{prog.total}
                      </span>
                    )}
                  </div>

                  {/* Living 4-Layer Celestial Engraving + ✦ Star Map */}
                  <div className="mt-3 rounded-2xl bg-[#10255c]/32 border border-white/18 overflow-hidden px-1 py-1">
                    <CelestialIllustration
                      constellation={constellation}
                      litNodeIndices={prog.litNodes}
                      showArt={showArt}
                      compact={true}
                      sizeClassName="w-full h-28"
                    />
                  </div>

                  <div className="mt-2.5 flex items-center justify-between text-[11px] text-white/70">
                    <span>{constellation.season}</span>
                    <span
                      className="inline-block w-2 h-2 rounded-full shadow-[0_0_8px_currentColor]"
                      style={{
                        backgroundColor: constellation.accentColor,
                        color: constellation.accentColor,
                      }}
                    />
                  </div>
                </button>
              );
            })}
          </div>

          {/* Right: Flagship Interactive Constellation Showcase */}
          {(() => {
            const prog = stats.constellationProgress[selectedConstellation.id] ?? {
              litNodes: [],
              total: selectedConstellation.nodes.length,
              completed: false,
            };
            const nodeStarMap =
              starsByConstellationNode.get(selectedConstellation.id) ??
              new Map<number, StarRecord>();

            return (
              <div className="lg:col-span-5 liquid-glass-strong rounded-[30px] p-5 sm:p-6 space-y-5 lg:sticky lg:top-6">
                {/* Flagship Centered/Header Caption */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h2 className="text-xl font-semibold text-white tracking-wider">
                        {selectedConstellation.name}
                      </h2>
                      <span className="text-[11px] px-2.5 py-0.5 rounded-full bg-white/14 border border-white/25 text-white/90">
                        {selectedConstellation.season}
                      </span>
                    </div>
                    <div className="mt-1 flex items-center gap-2.5 text-[11px]">
                      <span className="uppercase tracking-[0.34em] text-white/70 font-medium">
                        {selectedConstellation.enName}
                      </span>
                      <span className="text-white/40">·</span>
                      <span className="text-sky-100/90 tabular-nums">
                        {prog.litNodes.length} / {prog.total} 颗主星
                      </span>
                    </div>
                  </div>
                  {prog.completed && (
                    <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold bg-amber-200/25 border border-amber-100/50 text-amber-50 shrink-0 whitespace-nowrap">
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      已点亮
                    </span>
                  )}
                </div>

                {/* Large Interactive Living Celestial Engraving Showcase */}
                <div className="rounded-[24px] bg-gradient-to-b from-[#132a6b]/55 via-[#18347f]/42 to-[#0d1f54]/58 border border-white/25 overflow-hidden px-3 pt-3 pb-4 relative">
                  <div className="flex items-center justify-end mb-1">
                    <div
                      role="group"
                      aria-label="星座线稿显示模式"
                      className="liquid-pill p-0.5 rounded-full inline-flex items-center gap-0.5"
                    >
                      <button
                        type="button"
                        onClick={() => handleSetShowArt(true)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                          showArt
                            ? 'liquid-pill-active font-semibold'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        古典线稿
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSetShowArt(false)}
                        className={`px-2.5 py-1 rounded-full text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                          !showArt
                            ? 'liquid-pill-active font-semibold'
                            : 'text-white/80 hover:text-white'
                        }`}
                      >
                        纯粹星空
                      </button>
                    </div>
                  </div>
                  <CelestialIllustration
                    constellation={selectedConstellation}
                    litNodeIndices={prog.litNodes}
                    showArt={showArt}
                    interactive={true}
                    hoveredNodeIdx={hoveredNodeIdx}
                    onHoverNode={setHoveredNodeIdx}
                    onSelectNode={(idx) =>
                      setHoveredNodeIdx((cur) => (cur === idx ? null : idx))
                    }
                    sizeClassName="w-full h-60 sm:h-64"
                  />
                  {/* Flagship Bottom Centered Caption inside Showcase */}
                  <div className="mt-1 text-center pointer-events-none">
                    <div className="text-[10px] uppercase tracking-[0.42em] text-white/65">
                      {selectedConstellation.enName}
                    </div>
                  </div>
                </div>

                {/* Lore & Astronomy Science Note */}
                <div className="space-y-3">
                  <div className="p-4 rounded-2xl bg-white/[0.10] border border-white/20">
                    <div className="text-[11px] font-semibold text-sky-100 mb-1">星语与寓意</div>
                    <p className="text-xs sm:text-[13px] text-white/90 leading-relaxed">
                      {selectedConstellation.lore}
                    </p>
                  </div>
                  <div className="p-4 rounded-2xl bg-white/[0.08] border border-white/18">
                    <div className="text-[11px] font-semibold text-sky-100/90 mb-1">天文观测志</div>
                    <p className="text-xs text-white/80 leading-relaxed">
                      {selectedConstellation.astronomyNote}
                    </p>
                  </div>
                </div>

                {/* Personal Stars Lighting Each Node */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">主星点亮记录</span>
                    <span className="font-mono text-white/75">
                      {prog.litNodes.length}/{prog.total}
                    </span>
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {selectedConstellation.nodes.map((node, idx) => {
                      const personalStar = nodeStarMap.get(idx);
                      const highlighted = hoveredNodeIdx === idx;
                      return (
                        <div
                          key={node.bayer}
                          onMouseEnter={() => setHoveredNodeIdx(idx)}
                          onMouseLeave={() => setHoveredNodeIdx(null)}
                          className={`p-3 rounded-2xl border transition-all flex items-center justify-between gap-3 ${
                            highlighted
                              ? 'bg-white/22 border-white/55'
                              : personalStar
                                ? 'bg-white/[0.11] border-white/22'
                                : 'bg-white/[0.05] border-white/12 opacity-75'
                          }`}
                        >
                          <div className="flex items-center gap-2.5 min-w-0">
                            <span
                              className="w-2.5 h-2.5 rounded-full shrink-0"
                              style={{
                                backgroundColor: personalStar
                                  ? personalStar.colorHex
                                  : 'rgba(255,255,255,0.35)',
                                boxShadow: personalStar
                                  ? `0 0 10px ${personalStar.colorHex}`
                                  : 'none',
                              }}
                            />
                            <div className="min-w-0">
                              <div className="text-xs font-semibold text-white flex items-center gap-1.5 flex-wrap">
                                <span>{node.name}</span>
                                <span className="text-[10px] font-mono text-white/70">
                                  {node.bayer}
                                </span>
                                <span className="text-[10px] px-1.5 py-0.2 rounded-full bg-white/14 text-white/85">
                                  {node.spectral}型
                                </span>
                              </div>
                              {personalStar ? (
                                <div className="text-[11px] text-white/85 truncate mt-0.5">
                                  {personalStar.label} · {formatDateShort(personalStar.createdAt)}
                                </div>
                              ) : (
                                <div className="text-[11px] text-white/60 mt-0.5">
                                  尚未点亮 · 等待下一次克制或深度专注
                                </div>
                              )}
                            </div>
                          </div>

                          {personalStar?.isGem && (
                            <button
                              type="button"
                              onClick={() => onSelectGemStar(personalStar)}
                              className="liquid-pill px-2.5 py-1 rounded-full text-[11px] font-medium text-white hover:bg-white/25 shrink-0 whitespace-nowrap cursor-pointer"
                            >
                              3D 宝石星
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: PLANETS (八大行星档案 — 零重叠 3D 展示台)                      */}
      {/* =================================================================== */}
      {activeTab === 'planets' && (
        <div className="space-y-5">
          {/* Orbital Planet Selector Strip (Liquid-Glass Chips) */}
          <div className="liquid-glass rounded-[26px] p-3 overflow-x-auto">
            <div className="grid grid-flow-col auto-cols-[minmax(128px,1fr)] lg:grid-cols-8 lg:grid-flow-row gap-2">
              {PLANETS.map((planet) => {
                const unlock = stats.planetUnlocks[planet.id] ?? {
                  unlocked: false,
                  starProgress: 0,
                  focusProgress: 0,
                };
                const selected = planet.id === selectedPlanet.id;
                return (
                  <button
                    key={planet.id}
                    type="button"
                    onClick={() => setSelectedPlanetId(planet.id)}
                    className={`p-3 rounded-2xl border text-left transition-all cursor-pointer flex flex-col items-center gap-2 ${
                      selected
                        ? 'liquid-glass-strong ring-1 ring-white/70 -translate-y-0.5'
                        : 'bg-white/[0.07] border-white/18 hover:bg-white/[0.14]'
                    }`}
                  >
                    {/* Mini Planet Orb */}
                    <div className="relative w-9 h-9 flex items-center justify-center">
                      {planet.hasRings && (
                        <div
                          className="absolute w-12 h-3 rounded-full border opacity-75 -rotate-12 pointer-events-none"
                          style={{
                            borderColor:
                              unlock.unlocked || previewAll
                                ? planet.ringColor
                                : 'rgba(255,255,255,0.45)',
                          }}
                        />
                      )}
                      <div
                        className="w-7 h-7 rounded-full shadow-inner transition-all"
                        style={{
                          background:
                            unlock.unlocked || previewAll
                              ? `radial-gradient(circle at 32% 30%, ${planet.atmosphereColor}, ${planet.primaryColor} 58%, ${planet.secondaryColor})`
                              : 'radial-gradient(circle at 32% 30%, #94a3b8, #475569 60%, #1e293b)',
                          boxShadow:
                            unlock.unlocked || previewAll
                              ? `0 0 14px ${planet.primaryColor}66`
                              : 'none',
                        }}
                      />
                    </div>

                    <div className="text-center">
                      <div className="text-xs font-semibold text-white">{planet.name}</div>
                      {unlock.unlocked ? (
                        <div className="mt-0.5 text-[10px] text-emerald-200 font-medium">
                          已解锁
                        </div>
                      ) : (
                        <div className="mt-0.5 text-[10px] text-white/70 leading-tight tabular-nums">
                          需 {planet.unlockStars}星
                          {planet.unlockFocusMinutes > 0 ? `·${planet.unlockFocusMinutes}m` : ''}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main 3D Planet Showcase Stage */}
          {(() => {
            const unlock = stats.planetUnlocks[selectedPlanet.id] ?? {
              unlocked: false,
              starProgress: 0,
              focusProgress: 0,
            };
            const isUnlocked = unlock.unlocked;

            return (
              <div className="liquid-glass-strong rounded-[30px] overflow-hidden grid grid-cols-1 lg:grid-cols-12">
                {/* Left 3D Stage — Dedicated Header & Footer Bars OUTSIDE Orbital Ring Footprint */}
                <div className="lg:col-span-7 flex flex-col bg-gradient-to-b from-[#081333]/85 via-[#0b1940]/78 to-[#060f29]/88 border-b lg:border-b-0 lg:border-r border-white/20">
                  {/* Top Header Bar: Status + Drag Hint + Free Preview Toggle (Zero Overlap with Saturn's Rings!) */}
                  <div className="px-4 sm:px-5 pt-4 pb-2 flex flex-wrap items-center justify-between gap-2 border-b border-white/10 shrink-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="px-2.5 py-1 rounded-full text-[11px] font-mono bg-white/12 border border-white/25 text-white/90 whitespace-nowrap">
                        0{selectedPlanet.order} / 08
                      </span>
                      {isUnlocked ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-emerald-300/20 border border-emerald-200/45 text-emerald-100 whitespace-nowrap">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          已解锁
                        </span>
                      ) : previewAll ? (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-sky-300/20 border border-sky-200/45 text-sky-100 whitespace-nowrap">
                          <Eye className="w-3.5 h-3.5" />
                          自由预览中
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-medium bg-white/12 border border-white/25 text-white/85 whitespace-nowrap">
                          <Lock className="w-3.5 h-3.5" />
                          需 {selectedPlanet.unlockStars}星
                          {selectedPlanet.unlockFocusMinutes > 0
                            ? ` · ${selectedPlanet.unlockFocusMinutes}m`
                            : ''}
                        </span>
                      )}

                      {/* Drag Hint cleanly placed in the top-left header bar, never touching rings */}
                      <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] bg-white/[0.08] border border-white/18 text-white/80 whitespace-nowrap">
                        <Move className="w-3 h-3 text-sky-200" />
                        拖拽旋转行星
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => setPreviewAll((v) => !v)}
                      className={`px-3.5 py-1.5 rounded-full text-xs font-medium whitespace-nowrap shrink-0 transition-all inline-flex items-center gap-2 cursor-pointer ${
                        previewAll
                          ? 'liquid-pill-active font-semibold'
                          : 'liquid-pill text-white hover:bg-white/25'
                      }`}
                    >
                      <Compass className="w-3.5 h-3.5" />
                      <span>自由探索预览</span>
                    </button>
                  </div>

                  {/* Unobstructed 3D Planet Viewport with Ample Vertical Space */}
                  <div className="relative flex-1 min-h-[340px] sm:min-h-[380px] flex items-center justify-center">
                    <Planet3DCanvas
                      planet={selectedPlanet}
                      locked={!isUnlocked && !previewAll}
                      className="w-full h-[340px] sm:h-[380px] lg:h-[420px]"
                    />
                  </div>

                  {/* Clean Bottom Metadata Bar Outside Orbital Ring Footprint */}
                  <div className="px-5 py-2.5 border-t border-white/10 flex items-center justify-between text-[11px] text-white/70 shrink-0">
                    <span>按住鼠标或手指自由 360° 观察行星表面与自转</span>
                    <span className="font-mono text-white/85">
                      轴倾角 {selectedPlanet.axialTiltDeg}°
                    </span>
                  </div>
                </div>

                {/* Right Astronomical Dossier */}
                <div className="lg:col-span-5 p-5 sm:p-6 flex flex-col justify-between gap-5">
                  <div className="space-y-4">
                    <div>
                      <div className="flex items-baseline gap-2.5 flex-wrap">
                        <h2 className="text-2xl font-semibold text-white">
                          {selectedPlanet.name}
                        </h2>
                        <span className="text-xs uppercase tracking-[0.3em] text-white/70">
                          {selectedPlanet.enName}
                        </span>
                      </div>
                      <p className="text-sm font-medium mt-1 text-sky-100">
                        {selectedPlanet.tagline}
                      </p>
                    </div>

                    <p className="text-xs sm:text-sm text-white/85 leading-relaxed">
                      {selectedPlanet.description}
                    </p>

                    {/* True Unlock Progress Card */}
                    <div className="p-4 rounded-2xl bg-white/[0.10] border border-white/22 space-y-3">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-white">真实解锁进度</span>
                        <span className={isUnlocked ? 'text-emerald-200 font-medium' : 'text-white/75'}>
                          {isUnlocked ? '已达成全部条件' : '继续积累即可永久点亮'}
                        </span>
                      </div>

                      {/* Star progress */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-white/75">点亮星星</span>
                          <span className="font-mono text-white">
                            {Math.min(stats.totalStars, selectedPlanet.unlockStars)} /{' '}
                            {selectedPlanet.unlockStars} 颗
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white/15 overflow-hidden p-0.5">
                          <div
                            className="h-full rounded-full transition-all duration-500"
                            style={{
                              width: `${Math.round(unlock.starProgress * 100)}%`,
                              backgroundColor: selectedPlanet.atmosphereColor,
                            }}
                          />
                        </div>
                      </div>

                      {/* Focus minutes progress */}
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-white/75">累计专注时长</span>
                          <span className="font-mono text-white">
                            {selectedPlanet.unlockFocusMinutes === 0
                              ? '无时长要求'
                              : `${Math.min(
                                  stats.totalFocusMinutes,
                                  selectedPlanet.unlockFocusMinutes
                                )} / ${selectedPlanet.unlockFocusMinutes} 分钟`}
                          </span>
                        </div>
                        <div className="h-2 rounded-full bg-white/15 overflow-hidden p-0.5">
                          <div
                            className="h-full rounded-full transition-all duration-500 bg-gradient-to-r from-white via-sky-200 to-indigo-200"
                            style={{ width: `${Math.round(unlock.focusProgress * 100)}%` }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Astronomical Spec Cards in Liquid Glass */}
                    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-2 gap-2.5">
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">赤道直径</div>
                        <div className="text-sm font-semibold font-mono text-white mt-0.5">
                          {selectedPlanet.diameterKm}
                        </div>
                      </div>
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">日地距离</div>
                        <div className="text-sm font-semibold font-mono text-white mt-0.5">
                          {selectedPlanet.distanceAU}
                        </div>
                      </div>
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">公转周期</div>
                        <div className="text-sm font-semibold text-white mt-0.5">
                          {selectedPlanet.orbitalPeriod}
                        </div>
                      </div>
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">表面温度</div>
                        <div className="text-sm font-semibold text-white mt-0.5">
                          {selectedPlanet.surfaceTemp}
                        </div>
                      </div>
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">已知卫星数</div>
                        <div className="text-sm font-semibold font-mono text-white mt-0.5">
                          {selectedPlanet.moons} 颗
                        </div>
                      </div>
                      <div className="liquid-glass p-3 rounded-2xl">
                        <div className="text-[11px] text-white/70">自转轴倾角</div>
                        <div className="text-sm font-semibold font-mono text-white mt-0.5">
                          {selectedPlanet.axialTiltDeg}°
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: GEM STARS COLLECTION (宝石星馆 — 晶透液态玻璃画廊)              */}
      {/* =================================================================== */}
      {activeTab === 'gems' && (
        <div className="space-y-6">
          {gemStars.length === 0 ? (
            <div className="space-y-6">
              <div className="liquid-glass-strong rounded-[30px] p-8 sm:p-10 text-center relative overflow-hidden">
                <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_50%_0%,rgba(255,255,255,0.22),transparent_60%)]" />
                <div className="relative max-w-xl mx-auto space-y-4">
                  <div className="w-16 h-16 mx-auto rounded-2xl liquid-pill flex items-center justify-center animate-star-float">
                    <Gem className="w-8 h-8 text-white" />
                  </div>
                  <h2 className="text-xl font-semibold text-white">
                    你的宝石星馆正在静候第一束折光
                  </h2>
                  <p className="text-sm text-white/85 leading-relaxed">
                    每累计 <span className="text-white font-semibold">5 颗星</span>，或完成{' '}
                    <span className="text-amber-100 font-semibold">≥ 45 分钟</span>{' '}
                    深度专注，即可诞育一颗稀有宝石星。每一颗都拥有独一无二的 3D 晶体切面与星语。
                  </p>
                  <div className="inline-flex items-center gap-2 px-4 py-2 rounded-full liquid-pill text-xs text-white">
                    <Star className="w-3.5 h-3.5 text-amber-200" />
                    <span>
                      当前已点亮 {state.stars.length} 颗星 · 距离下一颗里程碑宝石星还差{' '}
                      <strong className="font-mono text-amber-100">{starsToNextMilestoneGem}</strong>{' '}
                      颗
                    </span>
                  </div>
                </div>
              </div>

              {/* Preview of all 6 Rare Gem Star Variants */}
              <div className="space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/75 px-1">
                  六大稀有宝石星谱系预览
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {GEM_VARIANTS.map((variant) => (
                    <div
                      key={variant.id}
                      className="liquid-glass rounded-[26px] p-5 flex items-start gap-4"
                    >
                      <div
                        className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 border border-white/35"
                        style={{
                          background: `radial-gradient(circle, ${variant.glowColor}45, rgba(255,255,255,0.12))`,
                        }}
                      >
                        <GemCrystalSvg variant={variant} size={42} />
                      </div>
                      <div className="min-w-0 space-y-1">
                        <div className="text-sm font-semibold text-white">{variant.name}</div>
                        <div className="text-[11px] font-mono text-sky-100/90">
                          {variant.enName}
                        </div>
                        <p className="text-xs text-white/75 leading-relaxed pt-0.5">
                          {variant.caption}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* Progress Bar Header */}
              <div className="liquid-glass rounded-full px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="text-white/90">
                  已珍藏 <strong className="text-white font-semibold tabular-nums">{gemStars.length}</strong>{' '}
                  颗稀有宝石星 · 已集齐{' '}
                  <strong className="text-amber-100 font-semibold tabular-nums">
                    {gemCountsByVariant.size}
                  </strong>{' '}
                  / {GEM_VARIANTS.length} 种谱系
                </div>
                <div className="text-white/75">
                  距下一颗里程碑宝石星还差{' '}
                  <span className="text-white font-mono font-semibold">{starsToNextMilestoneGem}</span>{' '}
                  颗星（或完成一次 ≥45 分钟深度专注）
                </div>
              </div>

              {/* Collected Crystalline Gallery Cards */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                {gemStars.map((star) => {
                  const variant = getGemVariantDef(star.gemVariant);
                  return (
                    <button
                      key={star.id}
                      type="button"
                      onClick={() => onSelectGemStar(star)}
                      className="group relative text-left liquid-glass-strong rounded-[28px] p-5 overflow-hidden transition-all duration-300 hover:-translate-y-1 cursor-pointer"
                    >
                      {/* Soft Crystalline Ambient Halo */}
                      <div
                        className="pointer-events-none absolute -top-14 -right-14 w-40 h-40 rounded-full blur-3xl opacity-35 group-hover:opacity-60 transition-opacity"
                        style={{ backgroundColor: variant.coreColor }}
                      />

                      <div className="relative space-y-4">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3.5 min-w-0">
                            <div
                              className="w-14 h-14 rounded-2xl flex items-center justify-center shrink-0 border border-white/45 transition-transform duration-500 group-hover:scale-105 shadow-md"
                              style={{
                                background: `radial-gradient(circle, ${variant.glowColor}50, rgba(255,255,255,0.16))`,
                              }}
                            >
                              <GemCrystalSvg variant={variant} size={44} />
                            </div>
                            <div className="min-w-0">
                              <div className="text-base font-semibold text-white truncate">
                                {variant.name}
                              </div>
                              <div className="text-[11px] font-mono text-white/75 truncate">
                                {variant.enName}
                              </div>
                            </div>
                          </div>
                          <span className="text-[10px] px-2.5 py-0.5 rounded-full bg-white/16 border border-white/25 text-white shrink-0 whitespace-nowrap">
                            {formatSourceLabel(star.source)}
                          </span>
                        </div>

                        <div className="space-y-1">
                          <div className="text-sm font-medium text-white line-clamp-1">
                            {star.label}
                          </div>
                          <p className="text-xs text-white/80 line-clamp-2 leading-relaxed">
                            {star.poeticNote}
                          </p>
                        </div>

                        <div className="pt-3 border-t border-white/18 flex items-center justify-between text-xs">
                          <span className="text-[11px] font-mono text-white/70">
                            {formatDateShort(star.createdAt)}
                          </span>
                          <span className="inline-flex items-center gap-1 font-semibold text-white group-hover:translate-x-0.5 transition-transform">
                            <Sparkles className="w-3.5 h-3.5 text-amber-100" />
                            3D 全屏赏析
                          </span>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>

              {/* Compact 6-Variant Collection Matrix */}
              <div className="liquid-glass rounded-[26px] p-5 space-y-3">
                <div className="text-xs font-semibold text-white/85">六大宝石星谱系图鉴</div>
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {GEM_VARIANTS.map((variant) => {
                    const count = gemCountsByVariant.get(variant.id) ?? 0;
                    return (
                      <div
                        key={variant.id}
                        className={`p-3 rounded-2xl border text-center space-y-1.5 transition-all ${
                          count > 0
                            ? 'bg-white/[0.14] border-white/35'
                            : 'bg-white/[0.05] border-white/15 opacity-60'
                        }`}
                      >
                        <div className="flex justify-center">
                          <GemCrystalSvg variant={variant} size={32} />
                        </div>
                        <div className="text-xs font-semibold text-white">{variant.name}</div>
                        <div className="text-[10px] font-mono text-white/75">
                          {count > 0 ? `已收集 ×${count}` : '待解锁'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
