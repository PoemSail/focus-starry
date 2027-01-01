import { afterEach, describe, expect, it, vi } from 'vitest';
import http from 'node:http';
import { syncWithWebDav, testWebDavConnection, validateWebDavUrl } from '../electron/webdavSync';
import { createInitialState } from '../shared/syncEngine';
import { createStarForReward } from '../shared/astronomy';
import type { WebDavConfig } from '../shared/types';

let mockServer: http.Server | null = null;

const demo: WebDavConfig = {
  enabled: true,
  url: 'https://dav.example.com/dav/',
  username: 'demo-user',
  password: 'app-password-demo',
  remotePath: '/FocusStarry/focus-starry-sync.json',
  autoSyncMinutes: 10,
};
const allowTestServer = { allowLoopbackHttp: true };

afterEach(async () => {
  vi.unstubAllGlobals();
  if (mockServer) {
    await new Promise<void>((resolve) => mockServer?.close(() => resolve()));
    mockServer = null;
  }
});

describe('WebDAV bidirectional sync client', () => {
  it('allows only explicit loopback hosts for test HTTP and blocks unsafe targets before fetch', async () => {
    const request = vi.fn();
    vi.stubGlobal('fetch', request);
    for (const host of ['127.0.0.1', '[::1]', 'localhost']) {
      const url = `http://${host}:8080/dav`;
      expect(validateWebDavUrl(url, allowTestServer).ok).toBe(true);
      expect((await testWebDavConnection({ ...demo, url })).ok).toBe(false);
      expect((await syncWithWebDav({ ...demo, url }, createInitialState('local'))).ok).toBe(false);
    }
    for (const url of [
      'http://dav.example.com/', 'http://127.1/', 'http://localhost.example.com/',
      'https://demo-user:app-password-demo@dav.example.com/', 'https:broken',
    ]) {
      const config = { ...demo, url };
      expect((await testWebDavConnection(config, allowTestServer)).ok).toBe(false);
      expect((await syncWithWebDav(config, createInitialState('local'), allowTestServer)).ok).toBe(false);
    }
    expect(request).not.toHaveBeenCalled();
  });

  it.each(['declared', 'streamed'])('rejects an oversized %s response without uploading', async (kind) => {
    const max = 16 * 1024 * 1024;
    const response = kind === 'declared'
      ? new Response('{}', { headers: { 'content-length': String(max + 1) } })
      : new Response(new ReadableStream({
          start(controller) {
            const chunk = new Uint8Array(1024 * 1024).fill(32);
            for (let i = 0; i < 16; i++) controller.enqueue(chunk);
            controller.enqueue(new Uint8Array(1));
            controller.close();
          },
        }));
    const request = vi.fn().mockResolvedValue(response);
    vi.stubGlobal('fetch', request);
    const result = await syncWithWebDav(demo, createInitialState('local'));
    expect(result.ok).toBe(false);
    expect(result.message).toContain('16 MB');
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
      method: 'GET', redirect: 'error', signal: expect.any(AbortSignal),
    }));
  });

  it('authenticates, handles 404 initial upload, and merges remote updates cleanly', async () => {
    const files = new Map<string, string>();
    const expectedAuth = 'Basic ' + Buffer.from('demo-user:app-password-demo').toString('base64');

    mockServer = http.createServer((req, res) => {
      if (req.headers.authorization !== expectedAuth) {
        res.statusCode = 401;
        res.end('Unauthorized');
        return;
      }

      const urlPath = req.url || '/';
      if (req.method === 'OPTIONS') {
        res.statusCode = 200;
        res.end();
        return;
      }
      if (req.method === 'MKCOL') {
        res.statusCode = 201;
        res.end();
        return;
      }
      if (req.method === 'GET') {
        const val = files.get(urlPath);
        if (!val) {
          res.statusCode = 404;
          res.end('Not Found');
        } else {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'application/json');
          res.end(val);
        }
        return;
      }
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        req.on('data', (c: Buffer) => chunks.push(c));
        req.on('end', () => {
          files.set(urlPath, Buffer.concat(chunks).toString('utf8'));
          res.statusCode = 201;
          res.end();
        });
        return;
      }
      res.statusCode = 405;
      res.end();
    });

    await new Promise<void>((resolve) => mockServer!.listen(0, '127.0.0.1', () => resolve()));
    const addr = mockServer.address();
    const port = typeof addr === 'object' && addr ? addr.port : 0;

    const cfg = { ...demo, url: `http://127.0.0.1:${port}/dav` };

    // 1. Test auth failure & success
    const bad = await testWebDavConnection({ ...cfg, password: 'wrong' }, allowTestServer);
    expect(bad.ok).toBe(false);
    expect(bad.status).toBe(401);
    const ok = await testWebDavConnection(cfg, allowTestServer);
    expect(ok.ok).toBe(true);

    // 2. First sync (404 -> creates remote file)
    const deviceA = createInitialState('dev-a', 1000);
    deviceA.positiveApps = [{
      id: 'desktop-demo', displayName: 'Demo', executablePath: 'C:\\Apps\\demo.exe', updatedAt: 1000,
    }];
    deviceA.stars.push(
      createStarForReward([], {
        id: 'star-a',
        createdAt: 1500,
        source: 'focus_completed',
        device: 'windows',
        label: 'A 端专注',
      })
    );

    const first = await syncWithWebDav(cfg, deviceA, allowTestServer);
    expect(first.ok).toBe(true);
    expect(first.remoteCreated).toBe(true);
    const uploaded = files.get('/dav/FocusStarry/focus-starry-sync.json');
    expect(uploaded).toBeDefined();
    expect(uploaded).not.toContain('executablePath');
    expect(first.merged?.positiveApps?.[0].executablePath).toBe('C:\\Apps\\demo.exe');

    // 3. Second device syncs and receives star-a while uploading star-b
    const deviceB = createInitialState('dev-b', 2000);
    deviceB.stars.push(
      createStarForReward([], {
        id: 'star-b',
        createdAt: 2500,
        source: 'interception_resisted',
        device: 'windows',
        label: 'B 端克制',
      })
    );

    const second = await syncWithWebDav(cfg, deviceB, allowTestServer);
    expect(second.ok).toBe(true);
    expect(second.summary?.addedStars).toBe(1);
    expect(second.merged?.stars.map((s) => s.id)).toEqual(['star-a', 'star-b']);
  });
});
