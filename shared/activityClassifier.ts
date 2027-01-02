import type { ActivityCategory } from './types';

export interface WindowSample {
  processName: string;
  title: string;
  isSelf?: boolean;
}

export interface ClassifiedActivity {
  category: ActivityCategory;
  displayLabel: string;
  ruleToken: string;
  reason: string;
  processName: string;
  cleanTitle: string;
}

export const BROWSER_PROCESSES = new Set<string>([
  'chrome.exe',
  'msedge.exe',
  'firefox.exe',
  'brave.exe',
  'opera.exe',
  'vivaldi.exe',
  'arc.exe',
  '360chrome.exe',
  '360se.exe',
  'qqbrowser.exe',
  'sogouexplorer.exe',
  // Linux native browser binaries
  'chrome',
  'google-chrome',
  'google-chrome-stable',
  'chromium',
  'chromium-browser',
  'firefox',
  'firefox-esr',
  'firefox-bin',
  'brave',
  'brave-browser',
  'microsoft-edge',
  'microsoft-edge-stable',
  'vivaldi-bin',
  'opera',
  'zen-bin',
]);

export const IGNORED_SYSTEM_PROCESSES = new Set<string>([
  'lockapp.exe',
  'logonui.exe',
  'shellexperiencehost.exe',
  'startmenuexperiencehost.exe',
  'searchhost.exe',
  'searchapp.exe',
  'textinputhost.exe',
  'screensnippinghost.exe',
  'electron.exe',
  'focus-starry.exe',
  'focusstarry.exe',
  '拾星专注.exe',
  // Linux self & desktop shell processes
  'electron',
  'focusstarry',
  'focus-starry',
  'gnome-shell',
  'plasmashell',
  'kwin_x11',
  'kwin_wayland',
  'xfwm4',
  'i3',
  'sway',
  'hyprland',
  'rofi',
  'dmenu',
  'polkit-gnome-authentication-agent-1',
]);

export const FOCUSED_PROCESSES: Record<string, string> = {
  'code.exe': 'VS Code',
  'code': 'VS Code',
  'cursor.exe': 'Cursor',
  'cursor': 'Cursor',
  'windsurf.exe': 'Windsurf',
  'windsurf': 'Windsurf',
  'trae.exe': 'Trae',
  'pycharm64.exe': 'PyCharm',
  'pycharm.exe': 'PyCharm',
  'pycharm': 'PyCharm',
  'idea64.exe': 'IntelliJ IDEA',
  'idea': 'IntelliJ IDEA',
  'clion64.exe': 'CLion',
  'clion': 'CLion',
  'devenv.exe': 'Visual Studio',
  'sublime_text.exe': 'Sublime Text',
  'sublime_text': 'Sublime Text',
  'notepad++.exe': 'Notepad++',
  'vim.exe': 'Vim',
  'vim': 'Vim',
  'nvim.exe': 'Neovim',
  'nvim': 'Neovim',
  'emacs': 'Emacs',
  'typora.exe': 'Typora',
  'typora': 'Typora',
  'windowsterminal.exe': '终端 (Terminal)',
  'wt.exe': '终端 (Terminal)',
  'gnome-terminal-server': '终端 (Terminal)',
  'konsole': 'Konsole 终端',
  'kitty': 'Kitty 终端',
  'tilix': 'Tilix 终端',
  'terminator': 'Terminator 终端',
  'xfce4-terminal': '终端 (Terminal)',
  'foot': 'Foot 终端',
  'powershell.exe': 'PowerShell',
  'pwsh.exe': 'PowerShell',
  'cmd.exe': '命令行',
  'mintty.exe': 'Git Bash',
  'mobaxterm.exe': 'MobaXterm',
  'xshell.exe': 'Xshell',
  'putty.exe': 'PuTTY',
  'tabby.exe': 'Tabby 终端',
  'wezterm-gui.exe': 'WezTerm',
  'wezterm-gui': 'WezTerm',
  'alacritty.exe': 'Alacritty',
  'alacritty': 'Alacritty',
  'wsl.exe': 'WSL 终端',
  'matlab.exe': 'MATLAB',
  'matlab': 'MATLAB',
  'mathematica.exe': 'Mathematica',
  'zotero.exe': 'Zotero 论文阅读',
  'zotero': 'Zotero 论文阅读',
  'obsidian.exe': 'Obsidian 笔记',
  'obsidian': 'Obsidian 笔记',
  'feishu.exe': '飞书',
  'feishu': '飞书',
  'bytedance-feishu': '飞书',
  'lark.exe': '飞书 / Lark',
  'notion.exe': 'Notion',
  'acrobat.exe': 'Adobe PDF 阅读',
  'acrord32.exe': 'Adobe PDF 阅读',
  'sumatrapdf.exe': 'SumatraPDF',
  'okular': 'Okular PDF 阅读',
  'evince': 'Evince PDF 阅读',
  'zathura': 'Zathura PDF 阅读',
  'foxitpdfreader.exe': '福昕 PDF 阅读',
  'foxitreader.exe': '福昕 PDF 阅读',
  'cajviewer.exe': 'CAJ 文献阅读',
  'cajvieweru.exe': 'CAJ 文献阅读',
  'winword.exe': 'Word 文档',
  'excel.exe': 'Excel 表格',
  'powerpnt.exe': 'PowerPoint',
  'soffice.bin': 'LibreOffice',
  'wps.exe': 'WPS 文档',
  'wps': 'WPS 文档',
  'wpp.exe': 'WPS 演示',
  'et.exe': 'WPS 表格',
  'onenote.exe': 'OneNote 笔记',
  'xmind.exe': 'XMind 思维导图',
  'anki.exe': 'Anki 记忆卡片',
  'anki': 'Anki 记忆卡片',
  'draw.io.exe': 'draw.io 绘图',
};

export const DISTRACTED_PROCESSES: Record<string, string> = {
  'wechat.exe': '微信',
  'weixin.exe': '微信',
  'wechat': '微信',
  'weixin': '微信',
  'wechat-universal': '微信',
  'qq.exe': 'QQ',
  'qqnt.exe': 'QQ',
  'qq': 'QQ',
  'linuxqq': 'QQ',
  'tim.exe': 'TIM',
  'douyin.exe': '抖音',
  'douyin': '抖音',
  'bilibili.exe': '哔哩哔哩客户端',
  'bilibili': '哔哩哔哩客户端',
  'kuaishou.exe': '快手',
  'discord.exe': 'Discord',
  'discord': 'Discord',
  'telegram.exe': 'Telegram',
  'telegram-desktop': 'Telegram',
  'steam.exe': 'Steam',
  'steamwebhelper.exe': 'Steam',
  'steam': 'Steam',
  'steamwebhelper': 'Steam',
  'netease-cloud-music': '网易云音乐',
  'epicgameslauncher.exe': 'Epic Games',
  'wegame.exe': 'WeGame',
  'battle.net.exe': '战网',
  'riotclientux.exe': 'Riot Client',
  'yuanshen.exe': '原神',
  'genshinimpact.exe': '原神',
  'iqiyi.exe': '爱奇艺',
  'qqlive.exe': '腾讯视频',
  'youku.exe': '优酷',
};

const MIXED_PLATFORM_MATCHERS: [string, string[]][] = [
  ['B站', ['哔哩哔哩', 'bilibili', '_bilibili']],
  ['YouTube', ['youtube']],
  ['知乎', ['知乎', 'zhihu']],
];

export const STUDY_TITLE_KEYWORDS: string[] = [
  '论文', 'paper', 'arxiv', 'pytorch', 'tensorflow', '机器学习', '大模型',
  '操作系统', '编译原理', '计算机网络', '算法', '数据结构',
  '概率论', '大学物理', '微积分', '线性代数', '高等数学', '数学分析',
  '英语', '写作', '语法', '阅读理解', '单词', '听力', '翻译',
  '课程', '网课', '公开课', '教程', '教学', '讲义', '源码', '原理',
  '剖析', '精讲', '复习', '期末', '习题', '刷题', '考研', '保研', '面试',
  'lecture', 'course', 'tutorial', 'calculus', 'algebra', 'statistics',
  'leetcode', '力扣', 'github', 'python', 'c++', 'rust', 'linux', 'docker',
  'git ', '编程', '代码', '实验', '科研',
];

const BROWSER_FOCUS_KEYWORDS: [string, string][] = [
  ['arxiv', 'arXiv 论文'],
  ['google scholar', 'Google Scholar'],
  ['学术搜索', '学术检索'],
  ['semantic scholar', 'Semantic Scholar'],
  ['openreview', 'OpenReview'],
  ['overleaf', 'Overleaf 论文写作'],
  ['github', 'GitHub'],
  ['gitlab', 'GitLab'],
  ['gitee', 'Gitee'],
  ['hugging face', 'Hugging Face'],
  ['huggingface', 'Hugging Face'],
  ['stack overflow', 'Stack Overflow'],
  ['stackoverflow', 'Stack Overflow'],
  ['飞书', '飞书文档'],
  ['feishu', '飞书文档'],
  ['lark', '飞书文档'],
  ['notion', 'Notion'],
  ['jupyter', 'Jupyter Notebook'],
  ['colab', 'Google Colab'],
  ['kaggle', 'Kaggle'],
  ['leetcode', 'LeetCode'],
  ['力扣', '力扣刷题'],
  ['codeforces', 'Codeforces'],
  ['洛谷', '洛谷'],
  ['知网', '中国知网'],
  ['cnki', '中国知网'],
  ['ieee', 'IEEE 文献'],
  ['acm digital', 'ACM 文献'],
  ['sciencedirect', 'ScienceDirect'],
  ['springer', 'Springer 文献'],
  ['wikipedia', '维基百科'],
  ['维基百科', '维基百科'],
  ['pytorch', 'PyTorch 文档'],
  ['nvidia', 'NVIDIA 开发者文档'],
  ['cppreference', 'C++ 参考文档'],
  ['mdn web docs', 'MDN 文档'],
  ['documentation', '技术文档'],
  ['api reference', 'API 文档'],
  ['docs', '技术文档'],
  ['coursera', 'Coursera'],
  ['中国大学mooc', '中国大学 MOOC'],
  ['学堂在线', '学堂在线'],
  ['雨课堂', '雨课堂'],
  ['学习通', '学习通'],
  ['chatgpt', 'ChatGPT'],
  ['claude', 'Claude'],
  ['gemini', 'Gemini'],
  ['deepseek', 'DeepSeek'],
  ['perplexity', 'Perplexity'],
  ['notebooklm', 'NotebookLM'],
  ['kimi', 'Kimi'],
  ['deepl', 'DeepL 翻译'],
  ['翻译', '翻译工具'],
  ['csdn', 'CSDN 技术博客'],
  ['博客园', '博客园'],
  ['掘金', '掘金技术'],
  ['.pdf', 'PDF 文献'],
  ['pdf', 'PDF 文献'],
];

const BROWSER_DISTRACT_KEYWORDS: [string, string][] = [
  ['小红书', '小红书'],
  ['xiaohongshu', '小红书'],
  ['微博', '微博'],
  ['weibo', '微博'],
  ['抖音', '抖音网页版'],
  ['douyin', '抖音网页版'],
  ['快手', '快手'],
  ['豆瓣', '豆瓣'],
  ['虎扑', '虎扑'],
  ['百度贴吧', '百度贴吧'],
  ['贴吧', '百度贴吧'],
  [' / x', 'X / Twitter'],
  ['twitter', 'X / Twitter'],
  ['reddit', 'Reddit'],
  ['instagram', 'Instagram'],
  ['tiktok', 'TikTok'],
  ['淘宝', '淘宝'],
  ['天猫', '天猫'],
  ['京东', '京东'],
  ['拼多多', '拼多多'],
  ['闲鱼', '闲鱼'],
  ['斗鱼', '斗鱼直播'],
  ['虎牙', '虎牙直播'],
  ['twitch', 'Twitch'],
  ['netflix', 'Netflix'],
  ['爱奇艺', '爱奇艺'],
  ['优酷', '优酷'],
  ['腾讯视频', '腾讯视频'],
  ['芒果tv', '芒果TV'],
  ['steam', 'Steam 商店'],
  ['nga玩家社区', 'NGA 社区'],
  ['热搜', '热搜八卦'],
  ['起点中文', '网络小说'],
  ['晋江文学', '网络小说'],
];

const INVISIBLE_CHARS_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const BROWSER_SUFFIX_RE =
  /\s*(?:-|—|–|\|)\s*(?:Google Chrome|Microsoft\s*Edge|Mozilla Firefox|Brave|Opera|Vivaldi|Arc|个人\s*-\s*Microsoft\s*Edge|Personal\s*-\s*Microsoft\s*Edge)\s*$/i;

export function cleanWindowTitle(title: string): string {
  return (title || '').replace(INVISIBLE_CHARS_RE, '').replace(/\s+/g, ' ').trim();
}

function stripBrowserSuffix(title: string): string {
  let cleaned = cleanWindowTitle(title);
  for (let i = 0; i < 2; i++) {
    const updated = cleaned.replace(BROWSER_SUFFIX_RE, '').trim();
    if (updated === cleaned) break;
    cleaned = updated;
  }
  return cleaned;
}

function shortText(text: string, limit = 24): string {
  if (text.length <= limit) return text;
  return `${text.slice(0, limit - 1).trimEnd()}…`;
}

function extractRuleToken(processName: string, pageTitle: string, fallback: string): string {
  if (BROWSER_PROCESSES.has(processName)) {
    if (pageTitle) {
      const head = pageTitle.split(/\s[-—|–_]\s/)[0]?.trim() || '';
      const candidate = head.length >= 3 ? head : pageTitle;
      return candidate.slice(0, 28).trim();
    }
    return fallback;
  }
  return processName || fallback;
}

function matchesAnyRule(rules: string[], procLower: string, titleLower: string): string | null {
  for (const rule of rules) {
    const token = rule.trim().toLowerCase();
    if (!token) continue;
    if (token === procLower || procLower.includes(token) || (titleLower && titleLower.includes(token))) {
      return rule.trim();
    }
  }
  return null;
}

function stripExe(proc: string): string {
  return proc.endsWith('.exe') ? proc.slice(0, -4) : proc;
}

export class ActivityClassifier {
  private customFocusRules: string[];
  private customDistractRules: string[];
  private mixedPlatformsByTitle: boolean;

  constructor(
    customFocusRules: string[] = [],
    customDistractRules: string[] = [],
    mixedPlatformsByTitle = true,
    private privacyRedactTitles = false
  ) {
    this.customFocusRules = customFocusRules.map((r) => r.trim()).filter(Boolean);
    this.customDistractRules = customDistractRules.map((r) => r.trim()).filter(Boolean);
    this.mixedPlatformsByTitle = mixedPlatformsByTitle;
  }

  updateRules(
    customFocusRules: string[],
    customDistractRules: string[],
    mixedPlatformsByTitle: boolean,
    privacyRedactTitles = this.privacyRedactTitles
  ): void {
    this.customFocusRules = customFocusRules.map((r) => r.trim()).filter(Boolean);
    this.customDistractRules = customDistractRules.map((r) => r.trim()).filter(Boolean);
    this.mixedPlatformsByTitle = mixedPlatformsByTitle;
    this.privacyRedactTitles = privacyRedactTitles;
  }

  classify(sample: WindowSample): ClassifiedActivity {
    // Match the full title locally. Only safe labels and tokens may reach reports or nudges.
    const activity = this.classifyWindow(sample);
    if (!this.privacyRedactTitles) return activity;

    const { category, processName } = activity;
    if (category === 'ignored') return { ...activity, cleanTitle: '' };

    let displayLabel = processName ? activity.displayLabel : '其他窗口';
    let ruleToken = processName;
    if (BROWSER_PROCESSES.has(processName)) {
      const title = activity.cleanTitle.toLowerCase();
      const platform = MIXED_PLATFORM_MATCHERS.find(([, markers]) => markers.some((m) => title.includes(m)));
      if (platform) {
        displayLabel = category === 'focused' ? `${platform[0]}学习` : platform[0];
        ruleToken = platform[1].find((m) => title.includes(m)) ?? processName;
      } else {
        const sites = category === 'focused' ? BROWSER_FOCUS_KEYWORDS : BROWSER_DISTRACT_KEYWORDS;
        const site = sites.find(([kw]) => title.includes(kw));
        displayLabel = site?.[1] ?? (category === 'focused' ? '网页学习' : '普通网页');
        ruleToken = site?.[0] ?? processName;
      }
    } else if (processName === 'bilibili.exe' || processName === 'bilibili') {
      displayLabel = category === 'focused' ? 'B站学习' : 'B站';
    }
    // A custom rule can itself be a fragment of the title, including in the reason.
    return { category, displayLabel, ruleToken, processName, cleanTitle: '', reason: '隐私保护模式' };
  }

  private classifyWindow(sample: WindowSample): ClassifiedActivity {
    const proc = (sample.processName || '').trim().toLowerCase();
    const cleanTitle = cleanWindowTitle(sample.title || '');

    if (sample.isSelf || (!proc && !cleanTitle) || IGNORED_SYSTEM_PROCESSES.has(proc)) {
      return {
        category: 'ignored',
        displayLabel: '系统/拾星专注',
        ruleToken: '',
        reason: 'ignored',
        processName: proc,
        cleanTitle,
      };
    }

    const isBrowser = BROWSER_PROCESSES.has(proc);
    const pageTitle = isBrowser ? stripBrowserSuffix(cleanTitle) : cleanTitle;
    const pageLower = pageTitle.toLowerCase();

    // 1. User custom focus whitelist (highest priority)
    const matchedFocus = matchesAnyRule(this.customFocusRules, proc, pageLower);
    if (matchedFocus) {
      const label =
        isBrowser && pageTitle
          ? `网页 · ${shortText(pageTitle, 20)}`
          : FOCUSED_PROCESSES[proc] ?? (stripExe(proc) || matchedFocus);
      return {
        category: 'focused',
        displayLabel: label,
        ruleToken: matchedFocus,
        reason: `自定义学习规则: ${matchedFocus}`,
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    // 2. User custom distraction blacklist
    const matchedDistract = matchesAnyRule(this.customDistractRules, proc, pageLower);
    if (matchedDistract) {
      const label =
        isBrowser && pageTitle
          ? `网页 · ${shortText(pageTitle, 20)}`
          : DISTRACTED_PROCESSES[proc] ?? (stripExe(proc) || matchedDistract);
      return {
        category: 'distracted',
        displayLabel: label,
        ruleToken: extractRuleToken(proc, pageTitle, matchedDistract),
        reason: `自定义分心规则: ${matchedDistract}`,
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    // 3. Browser tab fine-grained classification
    if (isBrowser) {
      return this.classifyBrowser(proc, pageTitle, pageLower);
    }

    // 4. Built-in focused desktop apps
    if (FOCUSED_PROCESSES[proc]) {
      return {
        category: 'focused',
        displayLabel: FOCUSED_PROCESSES[proc],
        ruleToken: proc,
        reason: '内置学习软件',
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    // 5. Built-in distracted desktop apps
    if (DISTRACTED_PROCESSES[proc]) {
      if (
        (proc === 'bilibili.exe' || proc === 'bilibili') &&
        this.mixedPlatformsByTitle &&
        STUDY_TITLE_KEYWORDS.some((kw) => pageLower.includes(kw))
      ) {
        return {
          category: 'focused',
          displayLabel: `B站学习 · ${shortText(pageTitle, 18)}`,
          ruleToken: extractRuleToken(proc, pageTitle, proc),
          reason: 'B站客户端标题命中学习词',
          processName: proc,
          cleanTitle: pageTitle,
        };
      }
      return {
        category: 'distracted',
        displayLabel: DISTRACTED_PROCESSES[proc],
        ruleToken: proc,
        reason: '内置社交/娱乐软件',
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    // 6. Neutral apps
    let prettyName = proc ? stripExe(proc) : shortText(pageTitle, 18);
    if (proc === 'explorer.exe') prettyName = '文件资源管理器';
    else if (proc === 'cloudmusic.exe' || proc === 'qqmusic.exe' || proc === 'spotify.exe') {
      prettyName = '音乐播放器';
    }
    return {
      category: 'neutral',
      displayLabel: prettyName || '其他窗口',
      ruleToken: proc || prettyName,
      reason: '中性软件',
      processName: proc,
      cleanTitle: pageTitle,
    };
  }

  private classifyBrowser(proc: string, pageTitle: string, pageLower: string): ClassifiedActivity {
    if (!pageLower || ['新标签页', 'new tab', '设置', 'settings', '扩展程序'].includes(pageLower)) {
      return {
        category: 'neutral',
        displayLabel: '浏览器 · 新标签页',
        ruleToken: '',
        reason: '浏览器空白页',
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    // 3a. Mixed platforms (Bilibili / YouTube / Zhihu)
    for (const [platformName, markers] of MIXED_PLATFORM_MATCHERS) {
      if (markers.some((m) => pageLower.includes(m))) {
        if (this.mixedPlatformsByTitle && STUDY_TITLE_KEYWORDS.some((kw) => pageLower.includes(kw))) {
          return {
            category: 'focused',
            displayLabel: `${platformName}学习 · ${shortText(pageTitle, 16)}`,
            ruleToken: extractRuleToken(proc, pageTitle, platformName),
            reason: `${platformName}标题命中学习关键词`,
            processName: proc,
            cleanTitle: pageTitle,
          };
        }
        return {
          category: 'distracted',
          displayLabel: `${platformName} · ${shortText(pageTitle, 16)}`,
          ruleToken: extractRuleToken(proc, pageTitle, platformName),
          reason: `${platformName}未命中学习关键词`,
          processName: proc,
          cleanTitle: pageTitle,
        };
      }
    }

    // 3b. Explicit distraction websites
    for (const [kw, siteLabel] of BROWSER_DISTRACT_KEYWORDS) {
      if (pageLower.includes(kw)) {
        return {
          category: 'distracted',
          displayLabel: siteLabel,
          ruleToken: extractRuleToken(proc, pageTitle, siteLabel),
          reason: `社交/娱乐网页: ${siteLabel}`,
          processName: proc,
          cleanTitle: pageTitle,
        };
      }
    }

    // 3c. Explicit study/research websites
    for (const [kw, siteLabel] of BROWSER_FOCUS_KEYWORDS) {
      if (pageLower.includes(kw)) {
        return {
          category: 'focused',
          displayLabel: siteLabel,
          ruleToken: kw,
          reason: `学习/科研网页: ${siteLabel}`,
          processName: proc,
          cleanTitle: pageTitle,
        };
      }
    }

    // 3d. High-confidence generic study title
    if (STUDY_TITLE_KEYWORDS.some((kw) => pageLower.includes(kw))) {
      return {
        category: 'focused',
        displayLabel: `网页学习 · ${shortText(pageTitle, 16)}`,
        ruleToken: extractRuleToken(proc, pageTitle, pageTitle.slice(0, 16)),
        reason: '网页标题命中学习关键词',
        processName: proc,
        cleanTitle: pageTitle,
      };
    }

    return {
      category: 'neutral',
      displayLabel: `网页 · ${shortText(pageTitle, 18)}`,
      ruleToken: extractRuleToken(proc, pageTitle, pageTitle.slice(0, 16)),
      reason: '未分类网页（中性）',
      processName: proc,
      cleanTitle: pageTitle,
    };
  }
}
