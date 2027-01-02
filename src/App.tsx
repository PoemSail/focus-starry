import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  BarChart3,
  ChevronLeft,
  ChevronRight,
  Compass,
  Eye,
  EyeOff,
  Home,
  Minus,
  Moon,
  Settings,
  Sparkles,
  Square,
  Sun,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { AppState, RuntimeStatus, StarRecord } from '@shared/types';
import { CONSTELLATIONS, getGemVariantDef } from '@shared/astronomy';
import { computeStats, createInitialState } from '@shared/syncEngine';
import { getClient } from './lib/clientBridge';
import { cosmicAudio } from './lib/soundscape';
import { StarfieldCanvas } from './components/StarfieldCanvas';
import { CelestialIllustration } from './components/CelestialIllustration';
import { GemStarModal } from './components/GemStarModal';
import { InterceptionOverlayView } from './views/InterceptionOverlayView';
import { FloatingCapsuleView } from './views/FloatingCapsuleView';
import { BreakReminderView } from './views/BreakReminderView';
import { NudgeToastView } from './views/NudgeToastView';
import { FocusView } from './views/FocusView';
import { RulesView } from './views/RulesView';
import { ArchivesView } from './views/ArchivesView';
import { CalendarStatsView } from './views/CalendarStatsView';
import { SyncSettingsView } from './views/SyncSettingsView';

type TabId = 'rules' | 'sky' | 'focus' | 'archives' | 'calendar' | 'settings';
type SkyTheme = 'aurora' | 'midnight';

const THEME_STORAGE_KEY = 'focus_starry_sky_theme_v1';

function formatShortTime(ts: number): string {
  const d = new Date(ts);
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mi = String(d.getMinutes()).padStart(2, '0');
  return `${mm}-${dd} ${hh}:${mi}`;
}

export const App: React.FC = () => {
  const params = useMemo(() => new URLSearchParams(window.location.search), []);
  const viewMode = params.get('view') || 'main';

  if (viewMode === 'interception') {
    return <InterceptionOverlayView />;
  }
  if (viewMode === 'capsule') {
    return <FloatingCapsuleView />;
  }
  if (viewMode === 'break-reminder') {
    return <BreakReminderView />;
  }
  if (viewMode === 'nudge') {
    return <NudgeToastView />;
  }

  return <MainShell />;
};

const MainShell: React.FC = () => {
  const client = useMemo(() => getClient(), []);
  const [state, setState] = useState<AppState>(() => createInitialState('boot'));
  const [runtime, setRuntime] = useState<RuntimeStatus | null>(null);
  const [skyTheme, setSkyTheme] = useState<SkyTheme>(() => {
    try {
      const saved = localStorage.getItem(THEME_STORAGE_KEY);
      return saved === 'midnight' ? 'midnight' : 'aurora';
    } catch {
      return 'aurora';
    }
  });
  const [activeTab, setActiveTab] = useState<TabId>('sky');
  const [skyViewMode, setSkyViewMode] = useState<'showcase' | 'roam'>('showcase');
  const [showcaseIdx, setShowcaseIdx] = useState<number | null>(null);
  const [highlightStarId, setHighlightStarId] = useState<string | null>(null);
  const [selectedStar, setSelectedStar] = useState<StarRecord | null>(null);
  const [gemModalStar, setGemModalStar] = useState<StarRecord | null>(null);
  const [toastStar, setToastStar] = useState<StarRecord | null>(null);
  const [audioPlaying, setAudioPlaying] = useState<boolean>(() => cosmicAudio.isPlaying());
  const [dockNow, setDockNow] = useState<number>(() => Date.now());

  const prevStarCountRef = useRef<number | null>(null);

  useEffect(() => {
    const root = document.documentElement;
    if (skyTheme === 'midnight') {
      root.classList.add('theme-midnight');
    } else {
      root.classList.remove('theme-midnight');
    }
  }, [skyTheme]);

  useEffect(() => {
    const unsubAudio = cosmicAudio.subscribe(setAudioPlaying);
    return () => unsubAudio();
  }, []);

  useEffect(() => {
    if (!state.activeFocus?.running) return;
    setDockNow(Date.now());
    const id = window.setInterval(() => setDockNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [state.activeFocus?.running, state.activeFocus?.paused]);

  const toggleTheme = () => {
    setSkyTheme((prev) => {
      const next: SkyTheme = prev === 'aurora' ? 'midnight' : 'aurora';
      try {
        localStorage.setItem(THEME_STORAGE_KEY, next);
      } catch {}
      return next;
    });
  };

  const toggleAmbientSound = () => {
    if (cosmicAudio.isPlaying()) {
      cosmicAudio.stop();
    } else {
      cosmicAudio.start(state.settings.soundscapeId || 'deep_space', state.settings.soundVolume ?? 0.45);
    }
  };

  useEffect(() => {
    let mounted = true;
    void client.getState().then((s) => {
      if (!mounted) return;
      prevStarCountRef.current = s.stars.length;
      setState(s);
    });
    void client.getRuntimeStatus().then((r) => {
      if (mounted) setRuntime(r);
    });

    const unsubState = client.subscribeState((next) => {
      setState(next);
      if (prevStarCountRef.current !== null && next.stars.length > prevStarCountRef.current) {
        const newest = next.stars[next.stars.length - 1];
        if (newest) {
          setHighlightStarId(newest.id);
          setToastStar(newest);
          window.setTimeout(() => {
            setToastStar((curr) => (curr?.id === newest.id ? null : curr));
          }, 5200);
        }
      }
      prevStarCountRef.current = next.stars.length;
    });

    const unsubRuntime = client.subscribeRuntime((r) => setRuntime(r));
    const unsubNav = client.subscribeNavigateTab((tab) => {
      const normalized = tab === 'sync' ? 'settings' : tab;
      if (['rules', 'sky', 'focus', 'archives', 'calendar', 'settings'].includes(normalized)) {
        setActiveTab(normalized as TabId);
      }
    });

    return () => {
      mounted = false;
      unsubState();
      unsubRuntime();
      unsubNav();
    };
  }, [client]);

  const stats = useMemo(() => computeStats(state), [state]);

  const defaultConstellationIdx = useMemo(() => {
    const idx = CONSTELLATIONS.findIndex((c) => {
      const prog = stats.constellationProgress[c.id];
      return prog && !prog.completed;
    });
    return idx >= 0 ? idx : 0;
  }, [stats]);

  const currentIdx = showcaseIdx ?? defaultConstellationIdx;
  const activeConstellation = CONSTELLATIONS[currentIdx] ?? CONSTELLATIONS[0];
  const activeConstellationProg = stats.constellationProgress[activeConstellation.id] ?? {
    litNodes: [],
    total: activeConstellation.nodes.length,
    completed: false,
  };

  const showConstellationArt = state.settings.showConstellationArt ?? true;
  const companionAnimal = state.settings.companionAnimal ?? 'cat';
  const isLiveSkyBackdrop = activeTab === 'sky' || activeTab === 'focus' || activeTab === 'rules';

  const handleStarSelected = (star: StarRecord) => {
    if (star.isGem) {
      setGemModalStar(star);
    } else {
      setSelectedStar(star);
    }
  };

  const handleStarBorn = (star: StarRecord) => {
    setHighlightStarId(star.id);
    setToastStar(star);
    cosmicAudio.playStarBirthChime(star.isGem);
    window.setTimeout(() => {
      setToastStar((curr) => (curr?.id === star.id ? null : curr));
    }, 5200);
  };

  const stepConstellation = (delta: number) => {
    const next = (currentIdx + delta + CONSTELLATIONS.length) % CONSTELLATIONS.length;
    setShowcaseIdx(next);
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.isComposing || gemModalStar) return;
      const target = e.target as HTMLElement | null;
      const inEditable =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target?.isContentEditable;
      if (inEditable) return;

      if (e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === '1') {
          e.preventDefault();
          setActiveTab('rules');
          return;
        }
        if (e.key === '2') {
          e.preventDefault();
          setActiveTab('sky');
          return;
        }
        if (e.key === '3') {
          e.preventDefault();
          setActiveTab('focus');
          return;
        }
      }

      if (e.key === 'Escape' && selectedStar) {
        setSelectedStar(null);
        return;
      }

      if (activeTab === 'sky' && !e.altKey && !e.ctrlKey && !e.metaKey) {
        if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepConstellation(-1);
        } else if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepConstellation(1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeTab, currentIdx, gemModalStar, selectedStar]);

  const dockFocusClock = useMemo(() => {
    const af = state.activeFocus;
    if (!af?.running) return null;
    const pausedExtra = af.paused && af.pausedAt ? Math.max(0, dockNow - af.pausedAt) : 0;
    const elapsedMs = Math.max(0, dockNow - af.startedAt - af.accumulatedPausedMs - pausedExtra);
    const ms =
      af.mode === 'countdown'
        ? Math.max(0, Math.max(1, af.plannedMinutes) * 60_000 - elapsedMs)
        : elapsedMs;
    const secs = Math.floor(ms / 1000);
    const m = Math.floor(secs / 60);
    const s = secs % 60;
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }, [state.activeFocus, dockNow]);

  // Main navigation: 规则 | 星空 | 专注
  const primaryDockItems: { id: 'rules' | 'sky' | 'focus'; label: string; icon: React.ReactNode }[] = [
    { id: 'rules', label: '规则', icon: <Home className="w-4 h-4" /> },
    { id: 'sky', label: '星空', icon: <Sparkles className="w-4 h-4" /> },
    { id: 'focus', label: '专注', icon: <Timer className="w-4 h-4" /> },
  ];

  const isElectron = client.isElectron;

  return (
    <div
      className={`relative w-full h-full flex flex-col text-white overflow-hidden select-none ${
        skyTheme === 'midnight' ? 'theme-midnight bg-[#07091f]' : 'aurora-backdrop'
      }`}
    >
      {/* Full-Bleed Live 3D Aurora Mirror-Lake & Companion Canvas */}
      <div
        className={`absolute inset-0 transition-opacity duration-700 ${
          isLiveSkyBackdrop ? 'opacity-100' : 'opacity-45'
        } ${activeTab === 'sky' ? 'pointer-events-auto' : 'pointer-events-none'}`}
      >
        <StarfieldCanvas
          stars={state.stars}
          theme={skyTheme}
          companionAnimal={companionAnimal}
          focusConstellationId={activeConstellation.id}
          highlightStarId={highlightStarId}
          show3DConstellations={activeTab === 'sky' && skyViewMode === 'roam'}
          onSelectStar={handleStarSelected}
          compact={false}
          paused={Boolean(gemModalStar)}
          lowPower={!isLiveSkyBackdrop}
        />
      </div>

      {/* Subtle Soft Readability Veil ONLY on Dense Sub-Pages (Archives / Calendar / Settings) */}
      {!isLiveSkyBackdrop && (
        <div
          className={`absolute inset-0 pointer-events-none transition-colors duration-500 ${
            skyTheme === 'midnight'
              ? 'bg-gradient-to-b from-[#06091e]/78 via-[#080d28]/82 to-[#050718]/90 backdrop-blur-[8px]'
              : 'bg-gradient-to-b from-[#1a43a0]/55 via-[#2552b8]/50 to-[#18347a]/68 backdrop-blur-[10px]'
          }`}
        />
      )}

      {/* Minimal Floating Top Window Bar — Zero Dashboard Clutter */}
      <header className="relative z-20 flex items-center justify-between px-4 sm:px-6 h-13 shrink-0 app-drag">
        {/* Top-left utilities */}
        <div className="flex items-center gap-2 app-no-drag">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'settings' ? 'sky' : 'settings')}
            title="偏好设置与备份"
            className={`w-9 h-9 rounded-full flex items-center justify-center transition cursor-pointer ${
              activeTab === 'settings'
                ? 'liquid-pill-active'
                : 'liquid-pill text-white/90 hover:text-white'
            }`}
          >
            <Settings className="w-4 h-4" />
          </button>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'archives' ? 'sky' : 'archives')}
            title="宇宙档案（12 星座 · 八大行星 · 宝石星）"
            className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium transition cursor-pointer ${
              activeTab === 'archives'
                ? 'liquid-pill-active font-semibold'
                : 'liquid-pill text-white/90 hover:text-white'
            }`}
          >
            <Compass className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">档案</span>
          </button>

          {activeTab === 'sky' && (
            <button
              type="button"
              onClick={() =>
                void client.updateSettings({ showConstellationArt: !showConstellationArt })
              }
              title={showConstellationArt ? '隐藏星座线稿（纯粹星空）' : '显示古典星座线稿'}
              className="w-9 h-9 rounded-full liquid-pill text-white/85 hover:text-white flex items-center justify-center transition cursor-pointer"
            >
              {showConstellationArt ? <Eye className="w-4 h-4" /> : <EyeOff className="w-4 h-4" />}
            </button>
          )}
        </div>

        {/* Center Quiet Brand Whisper (Drag Region) */}
        <div className="hidden md:flex items-center gap-2 text-xs tracking-[0.26em] text-white/65 pointer-events-none">
          <span>拾星专注</span>
          <span className="text-[10px] opacity-60">·</span>
          <span className="text-[10px] tracking-[0.32em]">FOCUS STARRY</span>
        </div>

        {/* Top-Right Utility Circles + Frameless Window Controls */}
        <div className="flex items-center gap-2 app-no-drag">
          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'calendar' ? 'sky' : 'calendar')}
            title="专注统计与监督记录"
            className={`h-9 px-3 rounded-full flex items-center gap-1.5 text-xs font-medium transition cursor-pointer ${
              activeTab === 'calendar'
                ? 'liquid-pill-active font-semibold'
                : 'liquid-pill text-white/90 hover:text-white'
            }`}
          >
            <BarChart3 className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">统计</span>
          </button>

          <button
            type="button"
            onClick={toggleAmbientSound}
            title={audioPlaying ? '静音环境声' : '开启星空环境声'}
            className="w-9 h-9 rounded-full liquid-pill text-white/90 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            {audioPlaying ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4 opacity-75" />}
          </button>

          <button
            type="button"
            onClick={toggleTheme}
            title={skyTheme === 'aurora' ? '切换到深色极夜模式' : '切换到浅色极光海模式'}
            className="w-9 h-9 rounded-full liquid-pill text-white/90 hover:text-white flex items-center justify-center transition cursor-pointer"
          >
            {skyTheme === 'aurora' ? (
              <Moon className="w-4 h-4" />
            ) : (
              <Sun className="w-4 h-4 text-amber-200" />
            )}
          </button>

          {isElectron && (
            <div className="flex items-center ml-1 gap-0.5">
              <button
                type="button"
                onClick={() => void client.windowMinimize()}
                title={state.settings.minimizeToTray ? '最小化到系统托盘' : '最小化窗口'}
                className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/15 transition cursor-pointer"
                aria-label={state.settings.minimizeToTray ? '最小化到系统托盘' : '最小化'}
              >
                <Minus className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void client.windowMaximize()}
                title="最大化 / 还原"
                className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-white/15 transition cursor-pointer"
                aria-label="最大化"
              >
                <Square className="w-3 h-3" />
              </button>
              <button
                type="button"
                onClick={() => void client.windowClose()}
                title={state.settings.minimizeToTray ? '收起到系统托盘' : '关闭程序'}
                className="p-1.5 rounded-full text-white/75 hover:text-white hover:bg-rose-500/45 transition cursor-pointer"
                aria-label={state.settings.minimizeToTray ? '收起到系统托盘' : '关闭'}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Stage (Pointer-Transparent in Sky Mode so Canvas Always Receives Orbit Drag!) */}
      <main
        className={`relative z-10 flex-1 min-h-0 overflow-hidden ${
          activeTab === 'sky' ? 'pointer-events-none' : 'pointer-events-auto'
        }`}
      >
        {activeTab === 'sky' && (
          <div className="relative w-full h-full flex flex-col justify-between px-5 sm:px-8 pt-1 pb-24">
            {/* Quiet Floating Constellation Switcher & 3D Roam Pill */}
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSkyViewMode((m) => (m === 'showcase' ? 'roam' : 'showcase'))}
                className={`pointer-events-auto rounded-full px-3 py-1.5 text-[11px] font-medium whitespace-nowrap transition cursor-pointer ${
                  skyViewMode === 'roam'
                    ? 'liquid-pill-active font-semibold'
                    : 'liquid-pill text-white/85 hover:text-white'
                }`}
              >
                {skyViewMode === 'roam' ? '返回画卷' : '3D 星穹'}
              </button>
              <div className="pointer-events-auto liquid-pill rounded-full px-2 py-1 flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => stepConstellation(-1)}
                  className="p-1 rounded-full hover:bg-white/15 text-white/80 hover:text-white transition cursor-pointer"
                  aria-label="上一个星座"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTab('archives')}
                  className="px-1.5 text-xs font-medium text-white/95 hover:text-white whitespace-nowrap cursor-pointer"
                >
                  {activeConstellation.name} ·{' '}
                  <span className="tabular-nums opacity-80">
                    {activeConstellationProg.litNodes.length}/{activeConstellationProg.total}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => stepConstellation(1)}
                  className="p-1 rounded-full hover:bg-white/15 text-white/80 hover:text-white transition cursor-pointer"
                  aria-label="下一个星座"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Center Living Celestial Engraving Floating Above the Mirror Lake */}
            <div className="flex-1 flex flex-col items-center justify-center -mt-4">
              {skyViewMode === 'showcase' && (
                <div className="relative flex flex-col items-center animate-star-float">
                  <CelestialIllustration
                    constellation={activeConstellation}
                    litNodeIndices={activeConstellationProg.litNodes}
                    showArt={showConstellationArt}
                    sizeClassName="w-[270px] h-[202px] sm:w-[390px] sm:h-[292px]"
                  />
                  <div className="mt-1 text-center drop-shadow-[0_2px_10px_rgba(10,24,68,0.5)]">
                    <div className="text-sm sm:text-base font-medium tracking-[0.26em] text-white">
                      {activeConstellation.name}
                    </div>
                    <div className="mt-0.5 text-[10px] tracking-[0.38em] uppercase text-white/75">
                      {activeConstellation.enName}
                    </div>
                  </div>
                </div>
              )}

              {/* Selected Normal Star Detail Popover */}
              {selectedStar && (
                <div className="pointer-events-auto mt-3 max-w-md w-full liquid-glass-strong rounded-3xl px-5 py-3.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{
                          backgroundColor: selectedStar.colorHex,
                          boxShadow: `0 0 12px ${selectedStar.colorHex}`,
                        }}
                      />
                      <span className="text-sm font-semibold text-white truncate">
                        {selectedStar.label}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-white/85 leading-relaxed">
                      “{selectedStar.poeticNote}”
                    </p>
                    <div className="mt-1.5 text-[11px] text-white/65">
                      {formatShortTime(selectedStar.createdAt)} · 光谱 {selectedStar.spectralClass} 型
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setSelectedStar(null)}
                    className="p-1 text-white/70 hover:text-white cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}
            </div>

            {/* Bottom-Center Star Counter Crystal Lozenge + Pure "开始专注" CTA */}
            <div className="flex flex-col items-center gap-3">
              <div className="pointer-events-auto flex items-center gap-3">
                <button
                  type="button"
                  onClick={() => setActiveTab('archives')}
                  title="查看已点亮的星星与星座档案"
                  className="liquid-pill hover:scale-105 transition-transform rounded-full px-5 py-2 flex items-center gap-2.5 cursor-pointer"
                >
                  <svg
                    viewBox="0 0 24 24"
                    className="w-4 h-4 text-white drop-shadow-[0_0_8px_rgba(255,255,255,0.9)]"
                  >
                    <path
                      fill="currentColor"
                      d="M12 2 Q13.4 10.6 22 12 Q13.4 13.4 12 22 Q10.6 13.4 2 12 Q10.6 10.6 12 2 Z"
                    />
                  </svg>
                  <span className="text-base font-semibold tracking-wide tabular-nums text-white">
                    {stats.totalStars}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => setActiveTab('focus')}
                  className="starry-cta text-white px-6 py-2 rounded-full text-sm font-semibold flex items-center gap-2 transition cursor-pointer"
                >
                  <Timer className="w-4 h-4" />
                  <span>{state.activeFocus?.running ? '回到专注' : '开始专注'}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {activeTab === 'focus' && (
          <div className="w-full h-full overflow-y-auto pb-24">
            <FocusView
              state={state}
              runtime={runtime}
              theme={skyTheme}
              onStarBorn={handleStarBorn}
              isMobile={client.isMobileMode}
            />
          </div>
        )}

        {activeTab === 'rules' && (
          <div className="w-full h-full overflow-y-auto pb-24">
            <RulesView
              state={state}
              runtime={runtime}
              onStarBorn={handleStarBorn}
              isMobile={client.isMobileMode}
            />
          </div>
        )}

        {activeTab === 'archives' && (
          <div className="w-full h-full overflow-y-auto pb-24">
            <ArchivesView state={state} stats={stats} onSelectGemStar={setGemModalStar} />
          </div>
        )}

        {activeTab === 'calendar' && (
          <div className="w-full h-full overflow-y-auto pb-24">
            <CalendarStatsView state={state} stats={stats} onSelectGemStar={setGemModalStar} />
          </div>
        )}

        {activeTab === 'settings' && (
          <div className="w-full h-full overflow-y-auto pb-24">
            <SyncSettingsView state={state} runtime={runtime} isMobile={client.isMobileMode} />
          </div>
        )}
      </main>

      {/* Floating bottom dock */}
      <div className="pointer-events-none fixed bottom-5 inset-x-0 z-30 flex justify-center px-4">
        <nav className="pointer-events-auto liquid-pill rounded-full p-1.5 flex items-center gap-1 shadow-[0_18px_46px_rgba(10,24,74,0.35)]">
          {primaryDockItems.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative flex flex-col sm:flex-row items-center justify-center gap-1 sm:gap-2 px-6 sm:px-7 py-2 rounded-full text-xs font-medium whitespace-nowrap transition-all duration-200 cursor-pointer ${
                  active
                    ? 'liquid-pill-active font-semibold'
                    : 'text-white/85 hover:text-white hover:bg-white/12'
                }`}
              >
                {item.icon}
                <span>{item.label}</span>
                {item.id === 'focus' && state.activeFocus?.running && (
                  activeTab !== 'focus' && dockFocusClock ? (
                    <span className="ml-0.5 font-mono text-[10px] tabular-nums opacity-90">
                      {dockFocusClock}
                    </span>
                  ) : (
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                  )
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Non-Overlapping Newly Born Star Floating Toast */}
      {toastStar && (
        <div
          onClick={() => {
            if (toastStar.isGem) setGemModalStar(toastStar);
            setToastStar(null);
          }}
          className="fixed bottom-24 right-5 z-40 max-w-xs liquid-glass-strong rounded-3xl px-4 py-3 cursor-pointer hover:scale-[1.02] transition"
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
              style={{
                background: `radial-gradient(circle, ${toastStar.colorHex}, rgba(255,255,255,0.12) 72%)`,
              }}
            >
              <Sparkles className="w-4 h-4 text-white" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white">
                {toastStar.isGem
                  ? `稀有宝石星 · ${getGemVariantDef(toastStar.gemVariant).name}`
                  : '新星已点亮'}
              </div>
              <div className="text-[11px] text-white/85 truncate">{toastStar.label}</div>
              {toastStar.isGem && (
                <div className="text-[10px] text-amber-100 mt-0.5">点击进入全屏 3D 赏析 →</div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen 3D Gem Star Inspection Modal */}
      <GemStarModal star={gemModalStar} onClose={() => setGemModalStar(null)} />
    </div>
  );
};
