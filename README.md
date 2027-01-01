# 拾星专注 · FocusStarry（Windows 纯本地开源桌面端）

> 将每一次克制分心与深度专注，化作极光湖面上的漫天星辰。

[![Windows](https://img.shields.io/badge/Windows-10%2F11%20x64-0ea5e9)](#快速安装与使用)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e)](./LICENSE)
[![Local-First](https://img.shields.io/badge/Privacy-Zero%20Telemetry%20%26%20Zero%20Open%20Ports-6366f1)](./PRIVACY.md)

---

## 知识产权、独立性与非商业合规声明

1. **完全独立开源实现**：**拾星专注（FocusStarry）** 是一款面向 Windows 桌面的 100% 独立开源效率工具，所有前后端代码、Three.js/GLSL 极光镜湖着色器、12 星座程序化线稿、本地番茄专注监督与多屏护眼系统均为原创编写。
2. **创意致谢与非官方边界**：本项目在“打开高频娱乐软件前温和停顿、克制分心点亮星空”的抽象理念上，受到了业界同类创意分享（包括何同学工作室的相关创意启发）的鼓舞，在此表示感谢。但本项目在产品命名、源代码、视觉实现与 Windows 桌面功能上均为独立设计，**与何同学工作室、杭州几盒数字文化创意有限公司及任何商业软件产品均无任何隶属、授权、合作或背书关系，绝非任何商业软件的官方 Windows 版本**。
3. **严格非商业与合规使用范围**：
   - 本项目基于 [MIT License](./LICENSE) 免费开源，**仅限个人学习、效率自律与开源技术交流使用，严禁任何组织或个人用于商业售卖、付费打包、引流带货或冒充官方软件二次分发**。
   - **仅限本人设备自用**：本软件的本地窗口守护与专注监督功能仅限用户安装在自己拥有合法使用权的个人电脑上辅助自我管理，**严禁部署于他人设备或用于任何未经授权的终端监控**。
   - 本软件不注入、不修改、不强杀任何第三方软件进程；所有应用拦截规则默认全部关闭（`enabled: false`），仅在用户主动配置并开启后通过标准 Windows API 弹出本地确认界面。
4. **免责声明与权利人快速响应**：
   - 本软件按“现状（AS-IS）”免费提供，不附带任何明示或默示担保，作者不对使用过程中的数据丢失、杀毒软件误报或间接损失承担赔偿责任（请定期通过内置 JSON 导出功能做好个人数据备份）。
   - 如任何权利人认为本项目的名称、表述、视觉元素或任何内容存在不当或可能引发混淆之处，请通过本仓库 **Issues** 或维护者公开联系通道告知，经核实后我们将在 **48 小时内** 配合修改、更名或下架。

---

## 核心特性

1. **极光镜湖 3D 星穹与宝石星收藏（Three.js + GLSL）**
   - 内置「极光海 · 经典」与「极夜深空」双主题，支持「星座画卷」与「3D 自由漫游」双视图，搭配 5 种湖畔发光陪伴小动物与随机流星倒影。
   - 每累计点亮 5 颗星，或完成单次 `≥ 45 分钟` 深度专注，将诞育稀有 3D 光学折射宝石星（6 种晶变）。
2. **Windows 桌面应用温和暂停与规则守护（本地 Win32 API）**
   - 一键扫描本机常用桌面软件并提取原生图标，按每日使用时长、打开次数、专注时段与睡眠时段进行温和提醒（默认全部规则关闭，由用户按需启用）。
   - 6 套视觉风格轮换，支持两段式呼吸确认、定额限时放行与顶部迷你灵动胶囊倒计时；放弃打开即可点亮一颗新星。
3. **45/5 番茄专注台 + 纯本地屏幕专注监督 + 多屏护眼休息**
   - 内置 `45/5`、`45/10`、`25/5`、`60/10`、`90/15` 与心流正计时模式，以及 6 套 100% 离线 Web Audio 程序化白噪音。
   - 纯本地实时区分学习类窗口与分心软件，支持 15 秒宽容缓冲、不抢焦点轻提醒气泡、多显示器护眼休息提示，以及一键开启的 **「隐私保护模式（成绩单不保存具体网页标题）」**。
4. **隐私优先与纵深安全架构（详读 [PRIVACY.md](./PRIVACY.md) 与 [SECURITY.md](./SECURITY.md)）**
   - **100% 纯本地运行**：默认零联网、零遥测、零崩溃上报、**零开放网络端口**（已彻底移除局域网 HTTP/WebSocket 监听服务）。
   - **零截屏、零键鼠记录**：前台检测脚本 [electron/scripts/win-guard.ps1](./electron/scripts/win-guard.ps1) 全文开源仅 ~350 行，随时可自行审计。
   - **系统级凭证加密**：可选 WebDAV 私人云备份密码经 Windows DPAPI (`safeStorage`) 加密落盘，强制 HTTPS 传输、禁止重定向与跨主机凭据复用。
   - **Electron 全沙箱隔离**：全部窗口启用 `sandbox: true`、`contextIsolation: true`、`nodeIntegration: false`、离线严格 CSP、导航锁定与受控 `.exe` 启动校验。

---

## 快速安装与使用

### 方式一：下载云端可验证安装包（推荐普通用户）

前往本仓库 **Releases** 页面下载由 GitHub Actions 在干净云端环境自动构建的产物（均附带 `SHA256SUMS.txt` 校验文件）：

- **标准安装版（推荐）**：`FocusStarry-Setup-<version>-win-x64.exe`
- **免安装便携版**：`FocusStarry-Portable-<version>-win-x64.zip`（解压后双击 `FocusStarry.exe` 运行）

#### 关于 Windows SmartScreen 与杀毒软件误报说明

由于个人免费开源项目未购买商业 EV 代码签名证书，且前台窗口守护功能需调用本地脚本 [electron/scripts/win-guard.ps1](./electron/scripts/win-guard.ps1) 读取当前前台窗口进程名与标题，**首次运行 `.exe` 可能会触发 Windows SmartScreen 提示或部分国内安全软件的启发式拦截**。

你可以通过以下三步自行核验软件完全透明无害：
1. 对照 Release 中的 `SHA256SUMS.txt` 与本仓库公开的 **GitHub Actions** 构建日志，确认安装包完全由当前公开源码构建、未做任何修改；
2. 直接审阅 [electron/scripts/win-guard.ps1](./electron/scripts/win-guard.ps1) 与 [electron/main.ts](./electron/main.ts)，确认零外联、零键鼠记录、零截屏、零监听端口；
3. 如果你更倾向 100% 自主构建，可直接采用下方「方式二」在本地自行编译运行。

### 方式二：从源码本地编译运行（最透明可控）

环境要求：Windows 10 / 11 (x64)、Node.js `>= 20`。

```powershell
git clone https://github.com/PoemSail/focus-starry.git
cd focus-starry
npm install
npm start
```

### 常用开发与验证命令

```powershell
npm run typecheck      # TypeScript 严格类型检查
npm test               # 运行单元测试与安全/隐私回归测试
npm run build          # 构建渲染层与 Electron 主进程
npm run audit:release  # 发布前隐私、安全与合规红线自动化扫描
npm run dist:win       # 打包 Windows NSIS 安装包与便携 ZIP（输出至 release/）
```

---

## 本地数据存储位置

所有个人数据均只保存在你自己的电脑本地目录中（作者不运营任何后端服务器，无法访问你的任何数据）：

```text
%APPDATA%\focus-starry\data\focus-starry-state.json
%APPDATA%\focus-starry\data\webdav-config.json   (仅配置 WebDAV 后生成，密码经 Windows DPAPI 加密)
```

如需彻底清除全部数据，退出软件后直接删除 `%APPDATA%\focus-starry\` 文件夹即可。

## 开源许可

本项目采用 [MIT License](./LICENSE) 开源（内置第三方开源组件遵循各自许可证，详见 Electron 打包随附的 `LICENSE.electron.txt` 与 `LICENSES.chromium.html`）。
