# 安全架构与漏洞反馈（Security Policy）

## 安全设计基线

**拾星专注（FocusStarry）** 面向本地 Windows 与 Linux 桌面环境，内置以下纵深防御措施：

1. **零开放网络攻击面**：彻底移除本地 HTTP / WebSocket 局域网监听服务，不绑定任何端口，消除跨站请求伪造（CSRF）及同局域网爆破入口。
2. **Electron 严格进程隔离**：
   - 全部 6 类窗口均强制启用 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`、`allowRunningInsecureContent: false`。
   - Linux 下优先提供 `.deb` 安装包以正确部署 `chrome-sandbox` 权限，不硬编码禁用沙箱（绝不内置 `--no-sandbox`）。
   - 全部窗口绑定 `will-navigate`、`will-redirect` 与 `setWindowOpenHandler` 守卫，阻止页面跳转到不可信外链；外链仅允许 `https://` / `http://` 通过系统默认浏览器打开。
   - 生产构建注入离线严格 Content-Security-Policy（CSP），禁止内联脚本与外部远端脚本加载。
   - 全部 IPC 处理器（包括 `handle` 与 `on` 通道）均校验 `event.senderFrame` 来源，拒绝非本应用本地渲染帧的调用。
3. **跨平台凭证加密与 Linux 弱后端防护**：
   - 可选 WebDAV 密码通过 Electron `safeStorage`（Windows DPAPI / Linux GNOME Keyring 或 KWallet）加密保存。
   - **Linux `basic_text` 防护**：在 Linux 上显式校验 `safeStorage.getSelectedStorageBackend()`，若退化为 `'basic_text'` 或 `'unknown'`（无系统钥匙串），强制拒绝加密落盘，密码仅驻留当前会话内存，绝不写入弱密文或明文到磁盘。
   - WebDAV 同步强制要求 `https://`、禁用 HTTP 重定向（`redirect: 'error'`）、禁止跨服务器/跨账号复用已存密码，并实施 15 秒超时与 16 MiB 流式体积上限。
4. **反命令注入、反恶意备份导入与受控程序启动**：
   - Linux 前台监控（[electron/linuxGuardHelper.ts](./electron/linuxGuardHelper.ts)）100% 使用 `child_process.execFile(..., { shell: false })`，对窗口 ID 执行严格正则白名单校验，禁止任何 Shell 拼接与外部解释器执行。
   - 本地 JSON 备份导入强制先校验文件体积（`≤ 10 MiB`）与集合结构；合并远端或导入备份数据时强制剥离外部 `executablePath`、校验 `launchUrl` 仅允许安全 `https://` / `http://`、校验图标仅允许安全图片 `data:` URI，且禁止远端配置覆盖本机隐私保护开关。
   - 导出备份与 WebDAV 上传同样剥离本机 `executablePath`，防止泄露用户本机目录结构与用户名。
   - 正向工具快捷启动严格校验平台原生可执行目标（`validateExecutableLaunchTarget`）：Windows 拒绝 UNC 路径、路径穿越、保留设备名、ADS 及脚本文件（`.bat`/`.ps1`/`.vbs`/`.cmd`）；Linux 拒绝 Shell/脚本解释器（`sh`/`bash`/`zsh`/`python3`/`node`/`sudo`/`xdg-open` 等）、脚本后缀、符号链接逃逸（校验 `realpathSync` 与可执行位）及命令行参数，且统一调用 `spawn(..., { shell: false })`。
5. **非侵入式本地守护边界**：
   - 不注入第三方进程，不修改第三方软件文件，不强杀第三方进程；所有拦截规则默认关闭，仅在用户主动开启后生效。
6. **可验证构建与发布门禁**：
   - 所有官方 Release 产物由 GitHub Actions 在干净云端 Runner（`windows-latest` 与 `ubuntu-latest`）自动构建并附带统一 `SHA256SUMS.txt`（绝不分发开发者本机直接打包的二进制文件）。
   - CI 与发布前均在 Windows 与 Linux 双平台运行 `npm run typecheck`、`npm test`、`npm run build` 与 `npm run audit:release`。

## 报告安全漏洞

如果你在使用或审计源码时发现潜在安全问题，请勿直接在公开 Issue 中披露利用细节，请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability**（Private Vulnerability Reporting）提交报告，说明复现步骤与影响范围。
