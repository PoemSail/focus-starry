# 安全架构与漏洞反馈（Security Policy）

## 安全设计基线

**拾星专注（FocusStarry）** 面向本地 Windows 桌面环境，内置以下纵深防御措施：

1. **零开放网络攻击面**：彻底移除本地 HTTP / WebSocket 局域网监听服务，不绑定任何端口，消除跨站请求伪造（CSRF）及同局域网爆破入口。
2. **Electron 严格进程隔离**：
   - 全部 6 类窗口均强制启用 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、`webSecurity: true`、`allowRunningInsecureContent: false`。
   - 全部窗口绑定 `will-navigate` 与 `setWindowOpenHandler` 守卫，阻止页面跳转到不可信外链；外链仅允许 `https://` / `http://` 通过系统默认浏览器打开。
   - 生产构建注入离线严格 Content-Security-Policy（CSP），禁止内联脚本与外部远端脚本加载。
   - 全部 IPC 处理器校验 `event.senderFrame` 来源，拒绝非本应用本地渲染帧的调用。
3. **凭证与外部通信安全**：
   - 可选 WebDAV 密码通过 Electron `safeStorage`（Windows DPAPI）加密保存；若系统加密服务不可用，拒绝以明文写入磁盘。
   - WebDAV 同步强制要求 `https://`、禁用 HTTP 重定向（`redirect: 'error'`）、禁止跨服务器/跨账号复用已存密码，并实施 15 秒超时与 16 MiB 流式体积上限。
4. **反恶意备份导入与受控程序启动**：
   - 本地 JSON 备份导入强制先校验文件体积（`≤ 10 MiB`）与集合结构；合并远端或导入备份数据时强制剥离外部 `executablePath`、校验 `launchUrl` 仅允许安全 `https://` / `http://`、校验图标仅允许安全图片 `data:` URI，且禁止远端配置覆盖本机隐私保护开关。
   - 导出备份与 WebDAV 上传同样剥离本机 `executablePath`，防止泄露用户本机目录结构与用户名。
   - 正向工具快捷启动严格校验本地 `.exe` 路径（`validateExecutableLaunchTarget`），拒绝 UNC 网络路径（`\\...`）、路径穿越、保留设备名、NTFS 交替数据流及脚本文件（`.bat`/`.ps1`/`.vbs`/`.cmd`），且调用 `spawn(..., { shell: false })`。
5. **非侵入式本地守护边界**：
   - 不注入第三方进程，不修改第三方软件文件，不强杀第三方进程；所有拦截规则默认关闭，仅在用户主动开启后生效。
6. **可验证构建与发布门禁**：
   - 所有官方 Release 产物由 GitHub Actions 在干净云端 Runner 自动构建并附带 `SHA256SUMS.txt`（绝不分发开发者本机直接打包的二进制文件）。
   - CI 与发布前均运行 `npm run audit:release` 对源码进行隐私、安全与合规红线自动化扫描。

## 报告安全漏洞

如果你在使用或审计源码时发现潜在安全问题，请勿直接在公开 Issue 中披露利用细节，请通过 GitHub 仓库的 **Security → Advisories → Report a vulnerability**（Private Vulnerability Reporting）提交报告，说明复现步骤与影响范围。
