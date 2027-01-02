import type { AppState, WebDavConfig } from '../shared/types';
import { mergeAppStates, omitExecutablePaths, type MergeSummary } from '../shared/syncEngine';

interface WebDavOptions {
  allowLoopbackHttp?: boolean;
  getFreshLocalState?: () => AppState;
}

const MAX_REMOTE_BYTES = 16 * 1024 * 1024;

export function validateWebDavUrl(
  rawUrl: string,
  options?: WebDavOptions
): { ok: true; normalized: string; error?: never } | { ok: false; error: string; normalized?: never } {
  const invalid = { ok: false, error: '请输入有效的 HTTPS WebDAV 服务器地址' } as const;
  try {
    const url = new URL(rawUrl);
    const raw = rawUrl.trim();
    if (!/^https?:\/\/[^/?#]/i.test(raw) || /[\\\s]/.test(raw)) return invalid;
    if (url.username || url.password) {
      return { ok: false, error: '请勿在 WebDAV 地址中嵌入账号或密码' };
    }
    // Check the literal authority too. URL normalizes aliases such as 127.1
    // and integer IPv4 addresses to 127.0.0.1.
    const loopback = options?.allowLoopbackHttp === true &&
      url.protocol === 'http:' &&
      ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
      /^http:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?(?:[/?#]|$)/i.test(raw);
    if (url.protocol !== 'https:' && !loopback) return invalid;
    return { ok: true, normalized: url.href };
  } catch {
    return invalid;
  }
}

async function fetchWebDav(url: string, init: RequestInit): Promise<Response> {
  const response = await fetch(url, {
    ...init,
    redirect: 'error',
    signal: AbortSignal.timeout(15000),
  });
  if (init.method !== 'GET' || response.status !== 200) await response.body?.cancel();
  return response;
}

async function readRemoteState(response: Response): Promise<Partial<AppState>> {
  const tooLarge = 'WebDAV 远端文件超过 16 MB 限制';
  if (Number(response.headers.get('content-length')) > MAX_REMOTE_BYTES) {
    await response.body?.cancel();
    throw new Error(tooLarge);
  }
  // Content-Length can be absent or refer to a compressed body. Bound the
  // actual bytes before decoding each chunk, including chunked transfers.
  if (!response.body) throw new Error('WebDAV 远端文件为空');
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let text = '';
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_REMOTE_BYTES) {
        await reader.cancel();
        throw new Error(tooLarge);
      }
      text += decoder.decode(value, { stream: true });
    }
  } finally {
    reader.releaseLock();
  }
  try {
    const parsed = JSON.parse(text + decoder.decode());
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error();
    return parsed;
  } catch {
    throw new Error('WebDAV 远端文件不是有效的 JSON 对象');
  }
}

function buildAuthHeader(username: string, password: string): string {
  const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
  return `Basic ${token}`;
}

export function resolveRemoteUrl(baseUrl: string, remotePath: string): string {
  const url = new URL(baseUrl);
  const directory = url.pathname.replace(/\/+$/, '');
  url.pathname = directory + '/' + remotePath.trim().replace(/^\/+/, '');
  return url.href;
}

async function ensureParentDirectories(config: WebDavConfig): Promise<void> {
  const auth = buildAuthHeader(config.username, config.password);
  const cleanPath = config.remotePath.trim().replace(/^\/+/, '');
  const segments = cleanPath.split('/').filter(Boolean);
  if (segments.length <= 1) return;

  let current = '';
  for (let i = 0; i < segments.length - 1; i++) {
    current += `/${segments[i]}`;
    const dirUrl = resolveRemoteUrl(config.url, `${current}/`);
    // Some servers report an existing directory as 405. PUT determines success.
    await fetchWebDav(dirUrl, {
      method: 'MKCOL',
      headers: { Authorization: auth },
    });
  }
}

export async function testWebDavConnection(
  config: WebDavConfig,
  options?: WebDavOptions
): Promise<{ ok: boolean; status?: number; message: string }> {
  const url = validateWebDavUrl(config.url, options);
  if (!url.ok) return { ok: false, message: url.error };
  if (!config.username.trim() || !config.password) {
    return { ok: false, message: '请先完整填写 WebDAV 服务器地址、账号和应用密码' };
  }

  try {
    const res = await fetchWebDav(url.normalized, {
      method: 'OPTIONS',
      headers: {
        Authorization: buildAuthHeader(config.username, config.password),
      },
    });
    if (res.ok) {
      return { ok: true, status: res.status, message: `连接成功 (HTTP ${res.status})` };
    }
    if (res.status === 401 || res.status === 403) {
      return { ok: false, status: res.status, message: '认证失败，请检查账号与应用专用密码' };
    }
    return { ok: false, status: res.status, message: `服务器返回状态码 HTTP ${res.status}` };
  } catch (err) {
    return {
      ok: false,
      message: `无法连接 WebDAV 服务器：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

export async function syncWithWebDav(
  config: WebDavConfig,
  localState: AppState,
  options?: WebDavOptions
): Promise<{
  ok: boolean;
  merged?: AppState;
  summary?: MergeSummary;
  remoteCreated?: boolean;
  message: string;
}> {
  const url = validateWebDavUrl(config.url, options);
  if (!url.ok) return { ok: false, message: url.error };
  if (!config.username.trim() || !config.password || !config.remotePath.trim()) {
    return { ok: false, message: 'WebDAV 配置不完整' };
  }

  const targetUrl = resolveRemoteUrl(url.normalized, config.remotePath);
  const auth = buildAuthHeader(config.username, config.password);

  try {
    let remoteState: Partial<AppState> | null = null;
    let remoteCreated = false;

    const getRes = await fetchWebDav(targetUrl, {
      method: 'GET',
      headers: {
        Authorization: auth,
        Accept: 'application/json',
      },
    });

    if (getRes.status === 200) {
      remoteState = await readRemoteState(getRes);
    } else if (getRes.status === 404) {
      remoteCreated = true;
    } else if (getRes.status === 401 || getRes.status === 403) {
      return { ok: false, message: 'WebDAV 认证失败，请核对账号与密码' };
    } else {
      return { ok: false, message: `拉取远端数据失败 (HTTP ${getRes.status})` };
    }

    const baseForMerge = options?.getFreshLocalState ? options.getFreshLocalState() : localState;
    const summary = remoteState
      ? mergeAppStates(baseForMerge, remoteState, { preserveLocalDesktopSettings: true })
      : {
          merged: baseForMerge,
          changed: false,
          addedStars: 0,
          addedSessions: 0,
          addedInterceptions: 0,
          updatedRules: 0,
        };

    await ensureParentDirectories({ ...config, url: url.normalized });

    const putRes = await fetchWebDav(targetUrl, {
      method: 'PUT',
      headers: {
        Authorization: auth,
        'Content-Type': 'application/json; charset=utf-8',
      },
      body: JSON.stringify(omitExecutablePaths(summary.merged), null, 2),
    });

    if (putRes.status < 200 || putRes.status >= 300) {
      return { ok: false, message: `上传合并数据失败 (HTTP ${putRes.status})` };
    }

    const msg = remoteCreated
      ? '已创建云端同步文件并完成首次备份'
      : `同步成功（新增 ${summary.addedStars} 颗星 · ${summary.addedSessions} 条专注）`;

    return {
      ok: true,
      merged: summary.merged,
      summary,
      remoteCreated,
      message: msg,
    };
  } catch (err) {
    return {
      ok: false,
      message: `WebDAV 同步异常：${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
