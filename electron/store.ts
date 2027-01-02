import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import type { AppState, WebDavConfig } from '../shared/types';
import { createInitialState } from '../shared/syncEngine';
import { validateWebDavUrl } from './webdavSync';

export interface CredentialCipher {
  isEncryptionAvailable: () => boolean;
  encrypt: (plainText: string) => string;
  decrypt: (cipherBase64: string) => string;
}

type StoredWebDavConfig = Omit<WebDavConfig, 'password'> & { passwordEncrypted?: string };

const DEFAULT_WEBDAV: WebDavConfig = {
  enabled: false,
  url: 'https://dav.jianguoyun.com/dav/',
  username: '',
  password: '',
  remotePath: '/FocusStarry/focus-starry-sync.json',
  autoSyncMinutes: 10,
};

// Whitelist only public fields. Neither credentials nor extra IPC/disk fields
// (including a caller-supplied passwordEncrypted) belong in renderer status.
function publicWebDavFields(config: WebDavConfig): Omit<WebDavConfig, 'password'> {
  const { enabled, url, username, remotePath, autoSyncMinutes, lastSyncedAt, lastStatus } = config;
  return { enabled, url, username, remotePath, autoSyncMinutes, lastSyncedAt, lastStatus };
}

function sameOrigin(current: string, next: string): boolean {
  try {
    return new URL(current).origin === new URL(next).origin;
  } catch {
    return false;
  }
}

function validateServer(config: WebDavConfig): boolean {
  const validation = validateWebDavUrl(config.url);
  if (validation.ok) return true;
  // Never copy an invalid address (which may itself contain credentials) to disk or IPC.
  config.url = '';
  config.password = '';
  config.lastStatus = validation.error;
  return false;
}

function atomicWriteJson(filePath: string, data: unknown, keepBackup = false): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const serialized = JSON.stringify(data, null, 2);
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, serialized, 'utf8');

  if (keepBackup && fs.existsSync(filePath)) {
    try {
      fs.copyFileSync(filePath, `${filePath}.bak`);
    } catch {}
  }

  let lastErr: unknown;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      fs.renameSync(tmpPath, filePath);
      return;
    } catch (err) {
      lastErr = err;
      const code = (err as NodeJS.ErrnoException | undefined)?.code;
      if (code !== 'EPERM' && code !== 'EBUSY' && code !== 'EACCES') break;
    }
  }

  try {
    fs.writeFileSync(filePath, serialized, 'utf8');
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
  } catch {
    try {
      fs.unlinkSync(tmpPath);
    } catch {}
    throw lastErr;
  }
}

export class StateStore {
  private readonly statePath: string;
  private readonly webDavPath: string;
  private state: AppState;
  private webDavConfig: WebDavConfig;
  private encryptionAvailable: boolean;

  constructor(dataDir: string, private readonly cipher?: CredentialCipher) {
    this.statePath = path.join(dataDir, 'focus-starry-state.json');
    this.webDavPath = path.join(dataDir, 'webdav-config.json');
    this.state = this.loadState();
    this.encryptionAvailable = this.canEncrypt();
    this.webDavConfig = this.loadWebDav();
  }

  private hydrateState(parsed: Partial<AppState>): AppState {
    const prefix = process.platform === 'linux' ? 'linux' : 'win';
    const base = createInitialState(parsed.deviceId || `${prefix}-${crypto.randomUUID().slice(0, 8)}`);
    return {
      ...base,
      ...parsed,
      restDays: { ...base.restDays, ...(parsed.restDays ?? {}) },
      settings: { ...base.settings, ...(parsed.settings ?? {}) },
      supervision: { ...base.supervision, ...(parsed.supervision ?? {}) },
      stars: Array.isArray(parsed.stars) ? parsed.stars : [],
      sessions: Array.isArray(parsed.sessions) ? parsed.sessions : [],
      interceptions: Array.isArray(parsed.interceptions) ? parsed.interceptions : [],
      rules: Array.isArray(parsed.rules) ? parsed.rules : base.rules,
      positiveApps: Array.isArray(parsed.positiveApps) ? parsed.positiveApps : base.positiveApps,
      schedules: Array.isArray(parsed.schedules) ? parsed.schedules : base.schedules,
      tags: Array.isArray(parsed.tags) && parsed.tags.length > 0 ? parsed.tags : base.tags,
    };
  }

  private loadState(): AppState {
    const tryRead = (filePath: string): Partial<AppState> | null => {
      if (!fs.existsSync(filePath)) return null;
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('State file root is not a JSON object');
      }
      return parsed as Partial<AppState>;
    };

    try {
      const parsed = tryRead(this.statePath);
      if (parsed) return this.hydrateState(parsed);
    } catch (err) {
      console.error('[StateStore] Failed to load primary state file:', err);
      try {
        const corruptPath = `${this.statePath}.corrupt-${Date.now()}`;
        fs.copyFileSync(this.statePath, corruptPath);
      } catch {}

      try {
        const backup = tryRead(`${this.statePath}.bak`);
        if (backup) {
          const recovered = this.hydrateState(backup);
          atomicWriteJson(this.statePath, recovered, false);
          return recovered;
        }
      } catch (bakErr) {
        console.error('[StateStore] Rolling backup recovery also failed:', bakErr);
      }
    }

    const prefix = process.platform === 'linux' ? 'linux' : 'win';
    const fresh = createInitialState(`${prefix}-${crypto.randomUUID().slice(0, 8)}`);
    this.saveState(fresh);
    return fresh;
  }

  private canEncrypt(): boolean {
    try {
      return this.cipher?.isEncryptionAvailable() === true;
    } catch {
      return false;
    }
  }

  private loadWebDav(): WebDavConfig {
    if (!fs.existsSync(this.webDavPath)) return { ...DEFAULT_WEBDAV };
    let parsed: Partial<StoredWebDavConfig> & { password?: string };
    try {
      parsed = JSON.parse(fs.readFileSync(this.webDavPath, 'utf8'));
      if (!parsed || typeof parsed !== 'object') throw new Error();
    } catch {
      // JSON parse errors may contain fragments of a legacy plaintext password.
      return { ...DEFAULT_WEBDAV, lastStatus: '无法读取 WebDAV 配置，请重新设置' };
    }

    const config = { ...publicWebDavFields({ ...DEFAULT_WEBDAV, ...parsed }), password: '' };
    if (!validateServer(config)) {
      if (parsed.url || Object.hasOwn(parsed, 'password')) this.persistWebDav(config);
      return config;
    }
    if (parsed.passwordEncrypted) {
      if (this.cipher && this.encryptionAvailable) {
        try {
          config.password = this.cipher.decrypt(parsed.passwordEncrypted);
        } catch {
          config.lastStatus = '无法解密 WebDAV 应用密码，请重新输入';
        }
      } else {
        config.lastStatus = '系统加密不可用，无法读取保存的应用密码';
      }
    } else if (typeof parsed.password === 'string') {
      config.password = parsed.password;
    }
    // Immediately replace legacy JSON, even when only session storage is possible.
    if (Object.hasOwn(parsed, 'password')) this.persistWebDav(config);
    return config;
  }

  private persistWebDav(config: WebDavConfig): void {
    const data: StoredWebDavConfig = publicWebDavFields(config);
    this.encryptionAvailable = this.canEncrypt();
    if (config.password && this.cipher && this.encryptionAvailable) {
      try {
        data.passwordEncrypted = this.cipher.encrypt(config.password);
      } catch {
        this.encryptionAvailable = false;
      }
    }
    atomicWriteJson(this.webDavPath, data);
  }

  getState(): AppState {
    return this.state;
  }

  saveState(next: AppState): AppState {
    this.state = next;
    atomicWriteJson(this.statePath, this.state, true);
    return this.state;
  }

  mutateState(updater: (current: AppState) => AppState): AppState {
    const next = updater(this.state);
    next.lastModifiedAt = Date.now();
    return this.saveState(next);
  }

  getWebDavConfig(override: Partial<WebDavConfig> = {}): WebDavConfig {
    const current = this.webDavConfig;
    const fields = publicWebDavFields({ ...current, ...override });
    // A changed server must never receive a saved password via either Test or Save.
    const reusable = sameOrigin(current.url, fields.url) && current.username === fields.username;
    return { ...fields, password: override.password || (reusable ? current.password : '') };
  }

  getSafeWebDavConfig() {
    return {
      ...publicWebDavFields(this.webDavConfig),
      hasPassword: Boolean(this.webDavConfig.password),
      encryptionAvailable: this.encryptionAvailable,
    };
  }

  saveWebDavConfig(patch: Partial<WebDavConfig>): WebDavConfig {
    const next = this.getWebDavConfig(patch);
    validateServer(next);
    this.persistWebDav(next);
    this.webDavConfig = next;
    return this.getWebDavConfig();
  }

  getDataDir(): string {
    return path.dirname(this.statePath);
  }
}
