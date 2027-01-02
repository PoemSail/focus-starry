import fs from 'node:fs';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { StateStore, type CredentialCipher } from '../electron/store';
import { validateWebDavUrl } from '../electron/webdavSync';
import { ActivityClassifier } from '../shared/activityClassifier';
import { FocusSessionTracker } from '../shared/activityTracker';
import { validateExecutableLaunchTarget } from '../shared/security';
import { createInitialState, generatePin, mergeAppStates, omitExecutablePaths } from '../shared/syncEngine';

describe('WebDAV credential persistence', () => {
  let dir: string;
  let file: string;
  const password = 'app-password-demo';
  const ciphertext = Buffer.from('opaque-test-value').toString('base64');
  // Exercise the adapter boundary without requiring Electron or a Windows login.
  const cipher: CredentialCipher = {
    isEncryptionAvailable: () => true,
    encrypt: (value) => {
      expect(value).toBe(password);
      return ciphertext;
    },
    decrypt: (value) => {
      expect(value).toBe(ciphertext);
      return password;
    },
  };

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(process.cwd(), '.test-store-'));
    file = path.join(dir, 'webdav-config.json');
  });
  afterEach(() => {
    for (const name of fs.readdirSync(dir)) fs.unlinkSync(path.join(dir, name));
    fs.rmdirSync(dir);
  });

  function readConfig() {
    const raw = fs.readFileSync(file, 'utf8');
    expect(raw).not.toContain(password);
    const config = JSON.parse(raw);
    expect(config).not.toHaveProperty('password');
    return config;
  }

  it('persists only ciphertext and does not expose or replay saved credentials', () => {
    const store = new StateStore(dir, cipher);
    store.saveWebDavConfig({ url: 'https://dav.example.com/dav/', username: 'demo-user', password });
    store.saveWebDavConfig({ lastStatus: 'ok' });
    expect(readConfig()).toMatchObject({
      passwordEncrypted: ciphertext,
      remotePath: '/FocusStarry/focus-starry-sync.json',
    });
    expect(fs.readFileSync(path.join(dir, 'focus-starry-state.json'), 'utf8')).not.toContain(password);
    const reloaded = new StateStore(dir, cipher);
    expect(reloaded.getWebDavConfig().password).toBe(password);
    const safe = reloaded.getSafeWebDavConfig();
    expect(safe).toMatchObject({ encryptionAvailable: true, hasPassword: true });
    expect(safe).not.toHaveProperty('password');
    expect(safe).not.toHaveProperty('passwordEncrypted');
    expect(reloaded.getWebDavConfig({ url: 'https://other.example.com/' }).password).toBe('');
    expect(reloaded.getWebDavConfig({ username: 'other-user' }).password).toBe('');
    reloaded.saveWebDavConfig({ url: 'https://other.example.com/' });
    expect(readConfig()).not.toHaveProperty('passwordEncrypted');
  });

  it.each([
    ['absent', undefined],
    ['unavailable', { ...cipher, isEncryptionAvailable: (): boolean => false }],
    ['failed', { ...cipher, encrypt: (): never => { throw new Error('unavailable'); } }],
  ] as const)('keeps the password only in memory when encryption is %s', (_, adapter) => {
    const store = new StateStore(dir, adapter);
    store.saveWebDavConfig({ password });
    expect(store.getWebDavConfig().password).toBe(password);
    expect(store.getSafeWebDavConfig().encryptionAvailable).toBe(false);
    expect(readConfig()).not.toHaveProperty('passwordEncrypted');
    expect(new StateStore(dir, cipher).getWebDavConfig().password).toBe('');
  });

  it.each([true, false])('removes legacy plaintext on load (encryption available: %s)', (available) => {
    fs.writeFileSync(file, JSON.stringify({ username: 'demo-user', password }));
    const store = new StateStore(dir, { ...cipher, isEncryptionAvailable: () => available });
    expect(store.getWebDavConfig().password).toBe(password);
    expect(readConfig().passwordEncrypted).toBe(available ? ciphertext : undefined);
  });

  it('quarantines corrupt state files and recovers automatically from rolling .bak backup', () => {
    const store = new StateStore(dir, cipher);
    store.mutateState((s) => ({
      ...s,
      settings: { ...s.settings, defaultPrompt: '第一版守望' },
    }));
    store.mutateState((s) => ({
      ...s,
      settings: { ...s.settings, defaultPrompt: '第二版守望' },
    }));
    const stateFile = path.join(dir, 'focus-starry-state.json');
    expect(fs.existsSync(`${stateFile}.bak`)).toBe(true);
    fs.writeFileSync(stateFile, '{corrupt json', 'utf8');

    const recovered = new StateStore(dir, cipher);
    expect(recovered.getState().settings.defaultPrompt).toBe('第一版守望');
    const quarantined = fs.readdirSync(dir).filter((f) => f.includes('.corrupt-'));
    expect(quarantined.length).toBe(1);
  });
});

describe('network and launch boundaries', () => {
  it('accepts HTTPS and only explicitly opted-in loopback HTTP', () => {
    expect(validateWebDavUrl('https://dav.example.com/dav/')).toMatchObject({
      ok: true, normalized: 'https://dav.example.com/dav/',
    });
    for (const url of [
      'http://dav.example.com/dav/', 'file:///C:/Windows/win.ini', 'javascript:alert(1)',
      'ftp://dav.example.com/', 'data:text/plain,demo', 'https://demo-user@dav.example.com/', 'broken',
    ]) {
      expect(validateWebDavUrl(url).ok).toBe(false);
      expect(validateWebDavUrl(url, { allowLoopbackHttp: true }).ok).toBe(false);
    }
    const local = 'http://127.0.0.1:8080/dav';
    expect(validateWebDavUrl(local).ok).toBe(false);
    expect(validateWebDavUrl(local, { allowLoopbackHttp: true }).ok).toBe(true);
  });

  it('accepts a local .exe path or bare name without arguments', () => {
    for (const target of [
      '', '  ', '\\\\evil-server\\share\\payload.exe', '//evil-server/share/payload.exe',
      path.win32.join('C:\\', 'Users', 'test', 'run.bat'), 'C:\\test\\script.ps1', '..\\cmd.exe',
      'C:\\test\\..\\cmd.exe', 'C:\\Apps\\one.exe & two.exe', 'code.exe --flag',
      'C:\\test\\file:other.exe', 'C:\\test\\app.cmd', 'app.vbs', 'demo.js', 'app.msi', 'app.scr', 'app.com',
    ]) {
      expect(validateExecutableLaunchTarget(target), target).toBe(false);
    }
    expect(validateExecutableLaunchTarget('C:\\Program Files\\App\\app.exe')).toBe(true);
    expect(validateExecutableLaunchTarget('code.exe')).toBe(true);
  });

  it('validates Linux launch targets strictly and rejects shells, scripts, and arguments', () => {
    for (const target of [
      '', '  ', '/bin/sh', '/usr/bin/bash', '/usr/bin/zsh', 'sh', 'bash', 'python3', 'node',
      'perl', 'ruby', 'sudo', 'pkexec', 'xdg-open', '/tmp/run.sh', '/opt/app/hack.py',
      '/usr/bin/code --inspect', '/usr/bin/../bin/code', '/usr/bin/code;id',
      'code && whoami', 'C:\\Program Files\\App\\app.exe',
    ]) {
      expect(validateExecutableLaunchTarget(target, 'linux'), target).toBe(false);
    }
    expect(validateExecutableLaunchTarget('/usr/bin/code', 'linux')).toBe(true);
    expect(validateExecutableLaunchTarget('/opt/obsidian/obsidian', 'linux')).toBe(true);
    expect(validateExecutableLaunchTarget('code', 'linux')).toBe(true);
    expect(validateExecutableLaunchTarget('firefox', 'linux')).toBe(true);
  });

  it('generates six-digit PINs for legacy callers', () => {
    expect(generatePin()).toMatch(/^[1-9]\d{5}$/);
  });
});

describe('untrusted remote and backup data', () => {
  it('retains only local paths by ID, safe URLs, and the local privacy preference', () => {
    const local = createInitialState('local');
    local.supervision.privacyRedactTitles = true;
    local.rules[0].executablePath = 'local.exe';
    const rule = { ...local.rules[0], executablePath: 'untrusted.exe', updatedAt: 2 };
    const app = { ...local.positiveApps![0], executablePath: 'untrusted.exe', updatedAt: 2 };
    const remote = {
      rules: [rule, { ...rule, id: 'new-rule' }],
      positiveApps: [
        { ...app, launchUrl: 'file:///C:/example.exe' },
        { ...app, id: 'new-app', launchUrl: ' javascript:alert(1)', iconDataUrl: 'file://example.com/icon.png' },
        { ...app, id: 'web', launchUrl: ' https://example.com/ ' },
      ],
      supervision: { ...local.supervision, privacyRedactTitles: false, updatedAt: 2 },
    };
    const { merged } = mergeAppStates(local, remote);
    expect(merged.rules[0].executablePath).toBe('local.exe');
    expect(merged.rules.find((item) => item.id === 'new-rule')?.executablePath).toBeUndefined();
    expect(merged.positiveApps![0].executablePath).toBe('code.exe');
    expect(merged.positiveApps![0].launchUrl).toBeUndefined();
    const added = merged.positiveApps!.find((item) => item.id === 'new-app');
    expect(added).toBeDefined();
    expect(added?.executablePath).toBeUndefined();
    expect(added?.launchUrl).toBeUndefined();
    expect(added?.iconDataUrl).toBeUndefined();
    expect(merged.positiveApps!.find((item) => item.id === 'web')?.launchUrl).toBe('https://example.com/');
    expect(merged.supervision.privacyRedactTitles).toBe(true);
    expect(JSON.stringify(omitExecutablePaths(merged))).not.toContain('executablePath');
    expect(mergeAppStates(merged, remote).changed).toBe(false);
  });

  it('rejects malformed collections before they reach the live classifier', () => {
    const local = createInitialState('local');
    for (const raw of [
      '{"rules":[null]}', '{"positiveApps":{}}',
      '{"supervision":{"updatedAt":2,"customFocusRules":[123]}}',
    ]) {
      expect(() => mergeAppStates(local, JSON.parse(raw))).toThrow();
    }
  });
});

describe('private title classification', () => {
  it.each([
    ['高等数学微积分精讲', 'focused', 'B站学习'],
    ['搞笑猫猫合集', 'distracted', 'B站'],
  ])('classifies %s before redacting the page title', (title, category, displayLabel) => {
    const classifier = new ActivityClassifier([], [], true, true);
    const result = classifier.classify({ processName: 'chrome.exe', title: title + ' - 哔哩哔哩 - Google Chrome' });
    expect(result).toMatchObject({ category, displayLabel, cleanTitle: '' });
    expect(result.ruleToken).toBeTruthy();
    expect(JSON.stringify(result)).not.toContain(title);
  });

  it('scrubs earlier labels and grace-buffer entries without losing elapsed time', () => {
    const classifier = new ActivityClassifier();
    const tracker = new FocusSessionTracker(3);
    tracker.beginSession(25);
    tracker.recordSample(classifier.classify({ processName: 'chrome.exe', title: '示例课程' }), 5);
    const video = { processName: 'chrome.exe', title: '示例短片 - 哔哩哔哩' };
    tracker.recordSample(classifier.classify(video), 2);
    tracker.redactCurrentLabels();
    expect(tracker.getLiveState().currentLabel).not.toContain('示例');
    classifier.updateRules([], [], true, true);
    tracker.recordSample(classifier.classify(video), 1);
    const report = tracker.finishSession();
    expect(report).toMatchObject({ focusedSeconds: 5, distractedSeconds: 3 });
    expect(JSON.stringify(report)).not.toContain('示例');
  });
});
