# 隐私保护声明（Privacy Notice）

**拾星专注（FocusStarry）** 坚持 **Local-First（本地优先）** 原则。本软件无后端服务器、无账号体系、无数据收集，作者无法接触到你的任何个人数据。

## 1. 软件不会做什么

- **零遥测与零统计**：不包含任何第三方分析 SDK、崩溃上报、广告追踪或远程配置拉取。
- **零截屏与零键鼠监听**：不会截取屏幕画面，不会记录键盘输入、剪贴板内容或鼠标轨迹。
- **零默认外网连接**：除非你主动点击拦截页的“直达搜索”外部链接，或手动配置并触发自己的 WebDAV 云同步，否则软件运行全程不发起任何外部网络请求。
- **零开放本地端口**：本开源版本已彻底禁用后台 HTTP / WebSocket 局域网服务，不监听任何 TCP/UDP 端口。
- **零静默监控与零进程注入**：所有应用拦截规则默认全部关闭（`enabled: false`），不注入任何动态库，不修改或强杀第三方软件进程。

## 2. 本地前台检测到底读取了什么？

为实现“应用打开前温柔暂停”和“专注监督”功能，主进程仅在本机使用操作系统标准接口读取当前活动窗口元数据：

- **Windows**：通过开源脚本 [electron/scripts/win-guard.ps1](./electron/scripts/win-guard.ps1) 调用标准 Win32 API（`GetForegroundWindow`、`GetWindowThreadProcessId`、`GetWindowText`、`QueryFullProcessImageName`、`EnumWindows`）。
- **Linux (X11)**：通过开源模块 [electron/linuxGuardHelper.ts](./electron/linuxGuardHelper.ts) 调用标准 `xprop` 与读取 `/proc/<pid>/exe`（以及扫描本机 XDG `.desktop` 清单），全程不经过 Shell；在 Wayland 会话下自动降级且不尝试绕过系统窗口隔离。

具体读取范围如下：
1. **实时前台检测**：仅读取当前前台窗口的进程名（如 `chrome.exe` / `firefox`）、窗口标识、可执行文件路径与窗口标题，全部在内存中即时判定，**不记录历史浏览流水**。
2. **已安装软件列表扫描**：仅在你打开“规则设置”选择待守护软件时，读取本地开始菜单/桌面快捷方式（Windows）或 `.desktop` 应用菜单（Linux）的图标与程序名称，用于界面展示。
3. **专注成绩单汇总**：单轮番茄专注结束后，仅将耗时靠前的应用/类别汇总保存到本机 `focus-starry-state.json`。

### 隐私保护模式（标题脱敏）

如果你不希望专注成绩单或 WebDAV 备份中保留任何具体的网页标题片段，可在应用内 **设置 → 隐私保护模式（不保存具体网页标题）** 一键开启：开启后，系统仍在内存中完成学习/分心分类，但落盘与同步时仅记录通用分类名称（如「B站学习」「网页学习」「普通网页」），不写入任何具体页面标题，并立即脱敏当前会话缓存。

## 3. 数据存储与加密

- **本地数据目录**：
  - Windows：`%APPDATA%\focus-starry\data\`
  - Linux：`~/.config/focus-starry/data/`
- **文件说明**：
  - `focus-starry-state.json`：星图、专注统计、守护规则与偏好设置（同步维护 `.bak` 滚动备份防异常断电损坏）。
  - `webdav-config.json`：仅在你启用可选 WebDAV 备份时创建；应用密码经 Electron `safeStorage`（Windows DPAPI / Linux 系统钥匙串）加密为密文存储，绝不以明文落盘；若系统无强加密钥匙串（含 Linux `basic_text` 后端），密码仅保存在当前内存会话中，不写入磁盘。
- **导出与同步自动剥离本机路径**：本地 JSON 备份导出与 WebDAV 上传会自动移除本机 `executablePath`，避免你的本地磁盘目录结构随备份文件外泄。
- **完全可导出与可清除**：你可随时在「设置」中导出标准 JSON 备份，或退出后直接删除本地数据目录彻底清除全部数据。
