import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Cloud,
  Download,
  RefreshCw,
  RotateCcw,
  Save,
  Shield,
  Sliders,
  Sparkles,
  Upload,
  AlertCircle,
} from 'lucide-react';
import type { AppState, CompanionAnimal, RuntimeStatus, WebDavConfig } from '@shared/types';
import { MAX_BACKUP_BYTES } from '@shared/security';
import { DEFAULT_PROMPTS } from '@shared/syncEngine';
import { getClient } from '../lib/clientBridge';

export interface SyncSettingsViewProps {
  state: AppState;
  runtime: RuntimeStatus | null;
  isMobile?: boolean;
}

const DEFAULT_WEBDAV_PATH = '/FocusStarry/focus-starry-sync.json';

const COMPANION_OPTIONS: Array<{ id: CompanionAnimal; name: string; desc: string; emoji: string }> = [
  { id: 'cat', name: '湖畔小猫', desc: '经典静谧守望，轻摇尾巴陪你仰望星空', emoji: '🐱' },
  { id: 'shiba', name: '星光柴犬', desc: '元气忠实陪伴，提醒你守住每一段专注', emoji: '🐕' },
  { id: 'fox', name: '极光小狐狸', desc: '灵动蓬松长尾，与极光湖面相映成趣', emoji: '🦊' },
  { id: 'rabbit', name: '月影小兔子', desc: '竖起长耳静听夜空，温柔治愈心绪', emoji: '🐰' },
  { id: 'owl', name: '夜空猫头鹰', desc: '深夜科研与阅读的最佳安静守夜人', emoji: '🦉' },
];

function formatDateTime(ts?: number): string {
  if (!ts) return '尚未同步';
  const d = new Date(ts);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const SyncSettingsView: React.FC<SyncSettingsViewProps> = ({ state, runtime }) => {
  const client = useMemo(() => getClient(), []);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // WebDAV state
  const [webDavUrl, setWebDavUrl] = useState(runtime?.webDav.url ?? 'https://dav.jianguoyun.com/dav/');
  const [webDavUser, setWebDavUser] = useState(runtime?.webDav.username ?? '');
  const [webDavPass, setWebDavPass] = useState('');
  const [webDavPath, setWebDavPath] = useState(
    runtime?.webDav.remotePath ?? DEFAULT_WEBDAV_PATH
  );
  const [webDavAutoMins, setWebDavAutoMins] = useState(runtime?.webDav.autoSyncMinutes ?? 10);
  const [webDavEnabled, setWebDavEnabled] = useState(runtime?.webDav.enabled ?? false);
  const [webDavBusy, setWebDavBusy] = useState(false);
  const [webDavMsg, setWebDavMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Backup & reset state
  const [backupMsg, setBackupMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [confirmResetStars, setConfirmResetStars] = useState(false);

  // Preferences draft
  const [defaultPrompt, setDefaultPrompt] = useState(state.settings.defaultPrompt);
  const [breathingSeconds, setBreathingSeconds] = useState(state.settings.breathingSeconds);

  useEffect(() => {
    setDefaultPrompt(state.settings.defaultPrompt);
    setBreathingSeconds(state.settings.breathingSeconds);
  }, [state.settings.defaultPrompt, state.settings.breathingSeconds]);

  useEffect(() => {
    if (!runtime?.webDav) return;
    setWebDavUrl(runtime.webDav.url);
    setWebDavUser(runtime.webDav.username);
    setWebDavPath(runtime.webDav.remotePath);
    setWebDavAutoMins(runtime.webDav.autoSyncMinutes);
    setWebDavEnabled(runtime.webDav.enabled);
  }, [
    runtime?.webDav.url,
    runtime?.webDav.username,
    runtime?.webDav.remotePath,
    runtime?.webDav.autoSyncMinutes,
    runtime?.webDav.enabled,
  ]);

  const activeAnimal: CompanionAnimal = state.settings.companionAnimal ?? 'cat';
  const showConstellationArt = state.settings.showConstellationArt ?? true;
  const privacyRedactTitles = state.supervision.privacyRedactTitles ?? false;
  const isLinux = runtime?.platform === 'linux';
  const sessionOnlyPassword = runtime?.webDav.hasPassword && !runtime.webDav.encryptionAvailable;
  const [promptSavedToast, setPromptSavedToast] = useState(false);

  const buildWebDavPatch = (): Partial<WebDavConfig> => ({
    enabled: webDavEnabled,
    url: webDavUrl.trim(),
    username: webDavUser.trim(),
    ...(webDavPass ? { password: webDavPass } : {}),
    remotePath: webDavPath.trim() || DEFAULT_WEBDAV_PATH,
    autoSyncMinutes: webDavAutoMins,
  });

  const handleWebDav = async (action: 'test' | 'save' | 'sync') => {
    setWebDavBusy(true);
    setWebDavMsg(null);
    try {
      if (action === 'test') {
        const res = await client.testWebDav(buildWebDavPatch());
        setWebDavMsg({ ok: res.ok, text: res.message });
        return;
      }
      const saved = await client.saveWebDavConfig(buildWebDavPatch());
      if (!saved) {
        setWebDavMsg({ ok: false, text: '请在原生桌面端保存 WebDAV 配置' });
        return;
      }
      setWebDavPass('');
      if (!saved.url) {
        setWebDavMsg({ ok: false, text: saved.lastStatus || '请填写有效的 HTTPS 地址' });
      } else if (action === 'sync') {
        const res = await client.syncWebDavNow();
        setWebDavMsg({ ok: res.ok, text: res.message });
      } else {
        setWebDavMsg({ ok: true, text: 'WebDAV 设置已更新' });
      }
    } catch {
      setWebDavMsg({ ok: false, text: 'WebDAV 操作失败，请检查配置后重试' });
    } finally {
      setWebDavBusy(false);
    }
  };

  const handleExport = async () => {
    const res = await client.exportBackupJson();
    setBackupMsg({ ok: res.ok, text: res.message });
  };

  const handleImportDesktop = async () => {
    if (client.isElectron) {
      const res = await client.importBackupJson();
      setBackupMsg({ ok: res.ok, text: res.message });
    } else {
      fileInputRef.current?.click();
    }
  };

  const handleFileSelected = async (ev: React.ChangeEvent<HTMLInputElement>) => {
    const file = ev.target.files?.[0];
    if (!file) return;
    ev.target.value = '';
    if (file.size > MAX_BACKUP_BYTES) {
      setBackupMsg({ ok: false, text: '备份文件大小不能超过 10 MB' });
      return;
    }
    try {
      const res = await client.importBackupJson(await file.text());
      setBackupMsg({ ok: res.ok, text: res.message });
    } catch {
      setBackupMsg({ ok: false, text: '无法读取备份文件，请检查文件后重试' });
    }
  };

  const handleResetStars = async () => {
    await client.resetStarsZero();
    setConfirmResetStars(false);
    setBackupMsg({ ok: true, text: '星空已归零（已保留你的历史专注记录与守护规则）' });
  };

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-8 py-5 sm:py-6 space-y-6 pb-20">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white tracking-tight">
          星空偏好与数据备份
        </h1>
        <p className="text-xs sm:text-sm text-white/75 mt-1">
          自定义湖畔陪伴小动物、星座线稿显示、桌面守护习惯，以及本地 / WebDAV 云端备份
        </p>
      </div>

      {/* Section 1: 5 Glowing Horizon Companion Animals & Sky Art Toggle */}
      <section className="liquid-glass-strong rounded-[28px] p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl liquid-pill flex items-center justify-center">
              <Sparkles className="w-4 h-4 text-amber-100" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">湖畔陪伴与星空展示</h2>
              <p className="text-xs text-white/70">选择坐在极光镜湖边陪你仰望星空的发光小伙伴</p>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void client.updateSettings({ showConstellationArt: !showConstellationArt })}
            className={`px-4 py-1.5 rounded-full text-xs font-medium transition cursor-pointer ${
              showConstellationArt ? 'liquid-pill-active font-semibold' : 'liquid-pill text-white/85'
            }`}
          >
            {showConstellationArt ? '星座古典线稿：已开启' : '纯粹星空模式：已开启'}
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
          {COMPANION_OPTIONS.map((item) => {
            const selected = activeAnimal === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => void client.updateSettings({ companionAnimal: item.id })}
                className={`rounded-2xl p-3.5 text-left transition-all cursor-pointer ${
                  selected
                    ? 'liquid-pill-active shadow-lg scale-[1.01]'
                    : 'liquid-glass text-white hover:bg-white/15'
                }`}
              >
                <div className="text-2xl leading-none">{item.emoji}</div>
                <div
                  className={`mt-2.5 text-xs font-semibold ${
                    selected ? 'text-[#163372]' : 'text-white'
                  }`}
                >
                  {item.name}
                </div>
                <div
                  className={`mt-1 text-[11px] leading-snug ${
                    selected ? 'text-[#254b96]/85' : 'text-white/65'
                  }`}
                >
                  {item.desc}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Section 2: Desktop Interception & Window Preferences */}
      <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-5">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-2xl liquid-pill flex items-center justify-center">
            <Sliders className="w-4 h-4 text-sky-100" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-white">桌面守护与交互默认项</h2>
            <p className="text-xs text-white/70">拦截页会在多套视觉风格与警句中轮换，避免习惯麻木</p>
          </div>
        </div>

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <label className="text-xs font-medium text-white/85">默认拦截警醒文案</label>
            {promptSavedToast && (
              <span className="text-[11px] text-emerald-200 flex items-center gap-1">
                <CheckCircle2 className="w-3.5 h-3.5" />
                已保存
              </span>
            )}
          </div>
          <div className="flex gap-2">
            <input
              type="text"
              value={defaultPrompt}
              onChange={(e) => setDefaultPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  void client
                    .updateSettings({ defaultPrompt: defaultPrompt.trim() || '现在是必须打开吗？' })
                    .then(() => {
                      setPromptSavedToast(true);
                      window.setTimeout(() => setPromptSavedToast(false), 1800);
                    });
                }
              }}
              className="flex-1 rounded-2xl bg-white/10 border border-white/25 px-3.5 py-2.5 text-sm text-white placeholder:text-white/45 focus:outline-none focus:border-white/60"
            />
            <button
              type="button"
              onClick={() =>
                void client
                  .updateSettings({ defaultPrompt: defaultPrompt.trim() || '现在是必须打开吗？' })
                  .then(() => {
                    setPromptSavedToast(true);
                    window.setTimeout(() => setPromptSavedToast(false), 1800);
                  })
              }
              className="liquid-pill hover:bg-white/25 px-4 py-2 rounded-2xl text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              保存
            </button>
          </div>
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {DEFAULT_PROMPTS.slice(0, 6).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => {
                  setDefaultPrompt(p);
                  void client.updateSettings({ defaultPrompt: p });
                }}
                className="text-[11px] px-2.5 py-1 rounded-full bg-white/10 hover:bg-white/20 border border-white/15 text-white/85 transition cursor-pointer"
              >
                {p}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-white/85 font-medium">默认呼吸缓冲秒数</span>
            <span className="font-mono text-white font-semibold">{breathingSeconds} 秒</span>
          </div>
          <input
            type="range"
            min={0}
            max={10}
            value={breathingSeconds}
            onChange={(e) => {
              const v = Number(e.target.value);
              setBreathingSeconds(v);
              void client.updateSettings({ breathingSeconds: v });
            }}
            className="w-full accent-sky-300 cursor-pointer"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
          {[
            {
              key: 'showFloatingCapsule' as const,
              title: '顶部灵动胶囊',
              desc: '专注与定时放行时显示迷你置顶倒计时',
              value: state.settings.showFloatingCapsule,
            },
            {
              key: 'minimizeToTray' as const,
              title: '收起到系统托盘',
              desc: '点右上角 − 或 × 均收起到托盘，继续后台守护',
              value: state.settings.minimizeToTray,
            },
            {
              key: 'launchOnStartup' as const,
              title: '开机自动启动',
              desc: isLinux
                ? 'Linux 桌面登录时自动拉起守护（~/.config/autostart）'
                : '系统登录时静默拉起守护',
              value: state.settings.launchOnStartup,
            },
          ].map((opt) => (
            <button
              key={opt.key}
              type="button"
              onClick={() => void client.updateSettings({ [opt.key]: !opt.value })}
              className={`rounded-2xl p-3.5 text-left border transition cursor-pointer ${
                opt.value
                  ? 'bg-white/16 border-white/40 text-white'
                  : 'bg-white/[0.06] border-white/15 text-white/75'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold">{opt.title}</span>
                <span
                  className={`text-[10px] px-2 py-0.5 rounded-full font-medium ${
                    opt.value ? 'bg-emerald-400/25 text-emerald-100' : 'bg-white/10 text-white/60'
                  }`}
                >
                  {opt.value ? '已开启' : '已关闭'}
                </span>
              </div>
              <p className="mt-1.5 text-[11px] text-white/65 leading-relaxed">{opt.desc}</p>
            </button>
          ))}
        </div>
      </section>

      {/* Section 3: Local JSON Backup & Star Reset */}
      <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl liquid-pill flex items-center justify-center">
              <Shield className="w-4 h-4 text-emerald-200" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">隐私与本地备份</h2>
              <p className="text-xs text-white/70">
                本机共 {state.stars.length} 颗星 · {state.sessions.length} 轮专注记录
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport()}
              className="liquid-pill hover:bg-white/25 px-4 py-2 rounded-full text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              导出备份 (.json)
            </button>
            <button
              type="button"
              onClick={() => void handleImportDesktop()}
              className="liquid-pill hover:bg-white/25 px-4 py-2 rounded-full text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5" />
              导入并合并 (.json)
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".json"
              onChange={(e) => void handleFileSelected(e)}
              className="hidden"
            />
            {!confirmResetStars ? (
              <button
                type="button"
                onClick={() => setConfirmResetStars(true)}
                className="px-3.5 py-2 rounded-full text-xs font-medium bg-rose-500/20 hover:bg-rose-500/35 border border-rose-300/35 text-rose-100 flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                清空星星
              </button>
            ) : (
              <div className="flex items-center gap-1.5 bg-rose-950/60 border border-rose-300/45 rounded-full px-3 py-1">
                <span className="text-[11px] text-rose-100">确认归零星空？</span>
                <button
                  type="button"
                  onClick={() => void handleResetStars()}
                  className="px-2.5 py-0.5 rounded-full bg-rose-500 text-white text-[11px] font-semibold cursor-pointer"
                >
                  确认
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmResetStars(false)}
                  className="px-2 py-0.5 text-[11px] text-white/75 hover:text-white cursor-pointer"
                >
                  取消
                </button>
              </div>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 border-t border-white/15 pt-4">
          <div>
            <p id="privacy-title" className="text-sm font-medium text-white">
              隐私保护模式（不保存具体网页标题）
            </p>
            <p id="privacy-note" className="mt-1 text-xs leading-relaxed text-white/70">
              标题仅在本机用于判断学习或分心。开启后，新记录只显示平台或类别，已有记录保持不变。
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={privacyRedactTitles}
            aria-labelledby="privacy-title"
            aria-describedby="privacy-note"
            onClick={() => void client.updateSupervision({ privacyRedactTitles: !privacyRedactTitles })}
            className={`shrink-0 px-4 py-2 rounded-full text-xs font-medium transition cursor-pointer ${
              privacyRedactTitles ? 'liquid-pill-active font-semibold' : 'liquid-pill text-white/85'
            }`}
          >
            {privacyRedactTitles ? '已开启' : '已关闭'}
          </button>
        </div>

        {backupMsg && (
          <div
            className={`rounded-2xl px-4 py-2.5 text-xs flex items-center gap-2 ${
              backupMsg.ok
                ? 'bg-emerald-500/20 border border-emerald-300/35 text-emerald-100'
                : 'bg-rose-500/20 border border-rose-300/35 text-rose-100'
            }`}
          >
            {backupMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{backupMsg.text}</span>
          </div>
        )}
      </section>

      {/* Section 4: Optional WebDAV Cloud Backup */}
      <section className="liquid-glass rounded-[28px] p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl liquid-pill flex items-center justify-center">
              <Cloud className="w-4 h-4 text-sky-100" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white">WebDAV 私人云备份（可选）</h2>
              <p className="text-xs text-white/70">
                支持坚果云 / Nextcloud / Alist · 上次同步：{formatDateTime(runtime?.webDav.lastSyncedAt)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setWebDavUrl('https://dav.jianguoyun.com/dav/')}
              className="text-[11px] px-3 py-1 rounded-full bg-white/10 hover:bg-white/20 text-white/90 border border-white/20 cursor-pointer"
            >
              坚果云预设
            </button>
            <button
              type="button"
              onClick={() => setWebDavEnabled((v) => !v)}
              className={`px-3.5 py-1 rounded-full text-xs font-medium cursor-pointer ${
                webDavEnabled ? 'liquid-pill-active font-semibold' : 'liquid-pill text-white/80'
              }`}
            >
              {webDavEnabled ? '定时同步已开启' : '仅手动同步'}
            </button>
          </div>
        </div>

        <p className="text-xs leading-relaxed text-white/75">
          {isLinux
            ? '仅支持 HTTPS。应用密码优先通过系统钥匙串（GNOME Keyring / KWallet）加密保存在本机；若当前环境无钥匙串，仅驻留本次会话内存，绝不明文落盘。'
            : '仅支持 HTTPS。应用密码通过系统加密服务（Windows DPAPI / Linux 钥匙串）加密后保存在本机，更换服务器或账号时请重新输入。'}
        </p>
        {sessionOnlyPassword && (
          <p role="status" className="text-xs text-amber-100">
            系统加密不可用，应用密码仅在本次运行期间有效，退出后需重新输入。
          </p>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <input
            type="text"
            value={webDavUrl}
            onChange={(e) => setWebDavUrl(e.target.value)}
            placeholder="WebDAV 服务器地址（https://）"
            className="rounded-2xl bg-white/10 border border-white/20 px-3.5 py-2.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/55"
          />
          <input
            type="text"
            value={webDavPath}
            onChange={(e) => setWebDavPath(e.target.value)}
            placeholder={`远端路径（默认 ${DEFAULT_WEBDAV_PATH}）`}
            className="rounded-2xl bg-white/10 border border-white/20 px-3.5 py-2.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/55"
          />
          <input
            type="text"
            value={webDavUser}
            onChange={(e) => setWebDavUser(e.target.value)}
            placeholder="WebDAV 账号邮箱"
            className="rounded-2xl bg-white/10 border border-white/20 px-3.5 py-2.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/55"
          />
          <input
            type="password"
            value={webDavPass}
            onChange={(e) => setWebDavPass(e.target.value)}
            placeholder={runtime?.webDav.hasPassword ? '留空沿用当前应用密码' : '应用专用密码'}
            className="rounded-2xl bg-white/10 border border-white/20 px-3.5 py-2.5 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/55"
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs text-white/80">
            <span>自动同步间隔：</span>
            {[0, 5, 10, 30].map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setWebDavAutoMins(m)}
                className={`px-2.5 py-1 rounded-full text-[11px] cursor-pointer ${
                  webDavAutoMins === m ? 'liquid-pill-active font-semibold' : 'bg-white/10 text-white/80'
                }`}
              >
                {m === 0 ? '关闭' : `${m} 分钟`}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={webDavBusy}
              onClick={() => void handleWebDav('test')}
              className="liquid-pill hover:bg-white/25 px-3.5 py-2 rounded-full text-xs text-white cursor-pointer disabled:opacity-50"
            >
              测试连接
            </button>
            <button
              type="button"
              disabled={webDavBusy}
              onClick={() => void handleWebDav('save')}
              className="liquid-pill hover:bg-white/25 px-3.5 py-2 rounded-full text-xs text-white cursor-pointer disabled:opacity-50"
            >
              保存配置
            </button>
            <button
              type="button"
              disabled={webDavBusy}
              onClick={() => void handleWebDav('sync')}
              className="starry-cta px-4 py-2 rounded-full text-xs font-semibold text-white flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${webDavBusy ? 'animate-spin' : ''}`} />
              立即双向同步
            </button>
          </div>
        </div>

        {webDavMsg && (
          <div
            className={`rounded-2xl px-4 py-2.5 text-xs flex items-center gap-2 ${
              webDavMsg.ok
                ? 'bg-emerald-500/20 border border-emerald-300/35 text-emerald-100'
                : 'bg-rose-500/20 border border-rose-300/35 text-rose-100'
            }`}
          >
            {webDavMsg.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{webDavMsg.text}</span>
          </div>
        )}
      </section>

      <footer className="text-center text-xs leading-relaxed text-white/70 space-y-1">
        <p>拾星专注（FocusStarry）为独立非商业开源项目，与任何商业软件均无隶属关系。</p>
        <p>默认 100% 纯本地运行、零遥测、零开放网络端口。仅在使用 WebDAV 同步时向指定 HTTPS 服务器传输备份。</p>
      </footer>
    </div>
  );
};
