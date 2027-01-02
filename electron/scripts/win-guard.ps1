$ErrorActionPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -AssemblyName System.Drawing
Add-Type -AssemblyName System.Windows.Forms

$csharpCode = @"
using System;
using System.Collections.Concurrent;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Forms;

public static class FocusStarryWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);
    public delegate void WinEventDelegate(
        IntPtr hWinEventHook,
        uint eventType,
        IntPtr hwnd,
        int idObject,
        int idChild,
        uint dwEventThread,
        uint dwmsEventTime
    );

    [DllImport("user32.dll")]
    public static extern IntPtr SetWinEventHook(
        uint eventMin,
        uint eventMax,
        IntPtr hmodWinEventProc,
        WinEventDelegate lpfnWinEventProc,
        uint idProcess,
        uint idThread,
        uint dwFlags
    );

    [DllImport("user32.dll")]
    public static extern bool UnhookWinEvent(IntPtr hWinEventHook);

    private const uint EVENT_SYSTEM_FOREGROUND = 0x0003;
    private const uint EVENT_SYSTEM_MINIMIZEEND = 0x0017;
    private const uint WINEVENT_OUTOFCONTEXT = 0x0000;

    private static WinEventDelegate _winEventProc;
    private static IntPtr _hookFg = IntPtr.Zero;
    private static IntPtr _hookMinEnd = IntPtr.Zero;
    private static readonly object _watchLock = new object();
    private static readonly HashSet<string> _watchProcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
    private static readonly Dictionary<string, long> _lastAutoMinMs = new Dictionary<string, long>(StringComparer.OrdinalIgnoreCase);
    private static readonly ConcurrentQueue<WindowItem> _eventQueue = new ConcurrentQueue<WindowItem>();
    public static readonly AutoResetEvent EventSignal = new AutoResetEvent(false);

    public static void SetWatchProcesses(string[] procs) {
        lock (_watchLock) {
            _watchProcs.Clear();
            if (procs != null) {
                foreach (var p in procs) {
                    if (!string.IsNullOrWhiteSpace(p)) {
                        _watchProcs.Add(p.Trim().ToLowerInvariant());
                    }
                }
            }
        }
    }

    public static WindowItem TryDequeueEvent() {
        WindowItem item;
        return _eventQueue.TryDequeue(out item) ? item : null;
    }

    public static void StartEventHook() {
        _winEventProc = new WinEventDelegate(OnWinEvent);
        var thread = new Thread(() => {
            try {
                _hookFg = SetWinEventHook(
                    EVENT_SYSTEM_FOREGROUND,
                    EVENT_SYSTEM_FOREGROUND,
                    IntPtr.Zero,
                    _winEventProc,
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT
                );
                _hookMinEnd = SetWinEventHook(
                    EVENT_SYSTEM_MINIMIZEEND,
                    EVENT_SYSTEM_MINIMIZEEND,
                    IntPtr.Zero,
                    _winEventProc,
                    0,
                    0,
                    WINEVENT_OUTOFCONTEXT
                );
                Application.Run();
            } catch {}
        });
        thread.IsBackground = true;
        thread.SetApartmentState(ApartmentState.STA);
        thread.Start();
    }

    public static void StopEventHook() {
        try {
            if (_hookFg != IntPtr.Zero) UnhookWinEvent(_hookFg);
            if (_hookMinEnd != IntPtr.Zero) UnhookWinEvent(_hookMinEnd);
            Application.ExitThread();
        } catch {}
    }

    private static void OnWinEvent(
        IntPtr hWinEventHook,
        uint eventType,
        IntPtr hwnd,
        int idObject,
        int idChild,
        uint dwEventThread,
        uint dwmsEventTime
    ) {
        if (hwnd == IntPtr.Zero || idObject != 0 || idChild != 0) return;
        try {
            var item = InspectWindow(hwnd, false);
            if (item == null || string.IsNullOrEmpty(item.processName)) return;

            bool shouldMinimizeNow = false;
            long nowMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            lock (_watchLock) {
                if (_watchProcs.Contains(item.processName)) {
                    long prevMs;
                    if (!_lastAutoMinMs.TryGetValue(item.processName, out prevMs) || (nowMs - prevMs) > 1200) {
                        _lastAutoMinMs[item.processName] = nowMs;
                        shouldMinimizeNow = true;
                    }
                }
            }
            if (shouldMinimizeNow) {
                ShowWindowAsync(hwnd, SW_MINIMIZE);
            }

            _eventQueue.Enqueue(item);
            EventSignal.Set();
        } catch {}
    }

    [DllImport("user32.dll")]
    public static extern IntPtr GetForegroundWindow();

    [DllImport("user32.dll")]
    public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

    [DllImport("user32.dll")]
    public static extern int GetWindowTextLength(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsWindowVisible(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);

    [DllImport("user32.dll")]
    public static extern bool SetForegroundWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool IsIconic(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool AttachThreadInput(uint idAttach, uint idAttachTo, bool fAttach);

    [DllImport("kernel32.dll")]
    public static extern uint GetCurrentThreadId();

    [DllImport("user32.dll")]
    public static extern bool BringWindowToTop(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr SetActiveWindow(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern IntPtr SetFocus(IntPtr hWnd);

    [DllImport("user32.dll")]
    public static extern bool AllowSetForegroundWindow(int dwProcessId);

    [DllImport("user32.dll")]
    public static extern bool SetProcessDPIAware();

    [DllImport("user32.dll")]
    public static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

    [DllImport("gdi32.dll")]
    public static extern IntPtr CreateRoundRectRgn(
        int nLeftRect,
        int nTopRect,
        int nRightRect,
        int nBottomRect,
        int nWidthEllipse,
        int nHeightEllipse
    );

    [DllImport("gdi32.dll")]
    public static extern bool DeleteObject(IntPtr hObject);

    [DllImport("user32.dll")]
    public static extern int SetWindowRgn(IntPtr hWnd, IntPtr hRgn, bool bRedraw);

    [StructLayout(LayoutKind.Sequential)]
    public struct RECT {
        public int Left;
        public int Top;
        public int Right;
        public int Bottom;
    }

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref uint lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);

    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    public const int SW_SHOW = 5;
    public const int SW_MINIMIZE = 6;
    public const int SW_RESTORE = 9;
    private const int ASFW_ANY = -1;

    public class WindowItem {
        public string hwnd;
        public int pid;
        public string processName;
        public string windowTitle;
        public string executablePath;
        public string iconDataUrl;
    }

    public static string GetExecutablePath(uint pid) {
        IntPtr hProc = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, false, pid);
        if (hProc == IntPtr.Zero) return "";
        try {
            StringBuilder sb = new StringBuilder(1024);
            uint size = (uint)sb.Capacity;
            if (QueryFullProcessImageName(hProc, 0, sb, ref size)) {
                return sb.ToString();
            }
            return "";
        } finally {
            CloseHandle(hProc);
        }
    }

    private static uint ResolveRealPid(IntPtr hWnd, uint parentPid, string procName) {
        if (!string.Equals(procName, "ApplicationFrameHost.exe", StringComparison.OrdinalIgnoreCase)) {
            return parentPid;
        }
        uint realPid = parentPid;
        EnumChildWindows(hWnd, (childHwnd, lParam) => {
            uint childPid = 0;
            GetWindowThreadProcessId(childHwnd, out childPid);
            if (childPid != 0 && childPid != parentPid) {
                realPid = childPid;
                return false;
            }
            return true;
        }, IntPtr.Zero);
        return realPid;
    }

    public static string ExtractIconDataUrl(string exePath) {
        if (string.IsNullOrEmpty(exePath) || !File.Exists(exePath)) return "";
        try {
            using (Icon icon = Icon.ExtractAssociatedIcon(exePath)) {
                if (icon == null) return "";
                using (Bitmap bmp = icon.ToBitmap())
                using (MemoryStream ms = new MemoryStream()) {
                    bmp.Save(ms, ImageFormat.Png);
                    return "data:image/png;base64," + Convert.ToBase64String(ms.ToArray());
                }
            }
        } catch {
            return "";
        }
    }

    public static WindowItem InspectWindow(IntPtr hWnd, bool withIcon) {
        if (hWnd == IntPtr.Zero) return null;
        uint pid = 0;
        GetWindowThreadProcessId(hWnd, out pid);
        if (pid == 0) return null;

        int len = GetWindowTextLength(hWnd);
        StringBuilder sb = new StringBuilder(len + 1);
        if (len > 0) GetWindowText(hWnd, sb, sb.Capacity);
        string title = sb.ToString();

        string exePath = GetExecutablePath(pid);
        string procName = "";
        if (!string.IsNullOrEmpty(exePath)) {
            procName = Path.GetFileName(exePath);
        } else {
            try {
                using (Process p = Process.GetProcessById((int)pid)) {
                    procName = p.ProcessName + ".exe";
                }
            } catch {
                return null;
            }
        }

        uint realPid = ResolveRealPid(hWnd, pid, procName);
        if (realPid != pid) {
            string realExe = GetExecutablePath(realPid);
            if (!string.IsNullOrEmpty(realExe)) {
                exePath = realExe;
                procName = Path.GetFileName(realExe);
                pid = realPid;
            } else {
                try {
                    using (Process rp = Process.GetProcessById((int)realPid)) {
                        procName = rp.ProcessName + ".exe";
                        pid = realPid;
                    }
                } catch {}
            }
        }

        return new WindowItem {
            hwnd = hWnd.ToInt64().ToString(),
            pid = (int)pid,
            processName = procName.ToLowerInvariant(),
            windowTitle = title,
            executablePath = exePath,
            iconDataUrl = withIcon ? ExtractIconDataUrl(exePath) : ""
        };
    }

    public static List<WindowItem> ListVisibleWindows() {
        var results = new List<WindowItem>();
        var seenProcs = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        var ignore = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
            "explorer.exe", "searchhost.exe", "shellexperiencehost.exe",
            "startmenuexperiencehost.exe", "textinputhost.exe", "lockapp.exe",
            "applicationframehost.exe", "systemsettings.exe", "dwm.exe",
            "taskmgr.exe", "powershell.exe", "pwsh.exe", "conhost.exe"
        };

        EnumWindows((hWnd, lParam) => {
            if (!IsWindowVisible(hWnd)) return true;
            if (GetWindowTextLength(hWnd) <= 0) return true;
            var item = InspectWindow(hWnd, true);
            if (item == null || string.IsNullOrEmpty(item.processName)) return true;
            if (ignore.Contains(item.processName)) return true;
            if (seenProcs.Contains(item.processName)) return true;
            seenProcs.Add(item.processName);
            results.Add(item);
            return true;
        }, IntPtr.Zero);

        return results;
    }

    public static bool MinimizeHwnd(long hwndVal) {
        IntPtr h = new IntPtr(hwndVal);
        if (h == IntPtr.Zero) return false;
        return ShowWindowAsync(h, SW_MINIMIZE);
    }

    public static bool ForceFocusHwnd(long hwndVal) {
        IntPtr target = new IntPtr(hwndVal);
        if (target == IntPtr.Zero) return false;
        if (IsIconic(target)) {
            ShowWindowAsync(target, SW_RESTORE);
        } else if (!IsWindowVisible(target)) {
            ShowWindowAsync(target, SW_SHOW);
        }

        IntPtr fg = GetForegroundWindow();
        if (fg == target) {
            BringWindowToTop(target);
            return true;
        }

        uint fgPid = 0;
        uint fgThread = (fg != IntPtr.Zero) ? GetWindowThreadProcessId(fg, out fgPid) : 0;
        uint targetPid = 0;
        uint targetThread = GetWindowThreadProcessId(target, out targetPid);
        uint curThread = GetCurrentThreadId();

        bool attachedCurToFg = false;
        bool attachedTargetToFg = false;
        bool attachedCurToTarget = false;
        try {
            AllowSetForegroundWindow(ASFW_ANY);
            if (fgThread != 0 && fgThread != curThread) {
                attachedCurToFg = AttachThreadInput(curThread, fgThread, true);
            }
            if (fgThread != 0 && targetThread != 0 && targetThread != fgThread) {
                attachedTargetToFg = AttachThreadInput(targetThread, fgThread, true);
            }
            if (targetThread != 0 && targetThread != curThread && targetThread != fgThread) {
                attachedCurToTarget = AttachThreadInput(curThread, targetThread, true);
            }

            BringWindowToTop(target);
            SetForegroundWindow(target);
            SetActiveWindow(target);
            SetFocus(target);
        } finally {
            if (attachedCurToTarget) AttachThreadInput(curThread, targetThread, false);
            if (attachedTargetToFg) AttachThreadInput(targetThread, fgThread, false);
            if (attachedCurToFg) AttachThreadInput(curThread, fgThread, false);
        }

        return GetForegroundWindow() == target;
    }

    public static void EnablePerMonitorDpiAwareness() {
        try {
            if (!SetProcessDpiAwarenessContext(new IntPtr(-4))) {
                SetProcessDPIAware();
            }
        } catch {
            try { SetProcessDPIAware(); } catch {}
        }
    }

    public static bool ClipRoundedRectHwnd(long hwndVal, int radiusPx, int insetPx) {
        IntPtr h = new IntPtr(hwndVal);
        if (h == IntPtr.Zero) return false;
        RECT r;
        if (!GetWindowRect(h, out r)) return false;
        int w = r.Right - r.Left;
        int ht = r.Bottom - r.Top;
        if (w <= 6 || ht <= 6) return false;
        int inset = Math.Max(0, Math.Min(insetPx, Math.Min(w, ht) / 4));
        int innerH = ht - inset * 2;
        int diameter = (radiusPx > 0) ? Math.Min(innerH, radiusPx * 2) : innerH;
        IntPtr rgn = CreateRoundRectRgn(inset, inset, w - inset, ht - inset, diameter, diameter);
        if (rgn == IntPtr.Zero) return false;
        int res = SetWindowRgn(h, rgn, true);
        if (res == 0) {
            DeleteObject(rgn);
            return false;
        }
        return true;
    }

    public static bool FocusHwnd(long hwndVal) {
        return ForceFocusHwnd(hwndVal);
    }
}
"@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies System.Drawing, System.Windows.Forms

function Emit-Json($obj) {
    $line = ($obj | ConvertTo-Json -Compress -Depth 6)
    [Console]::Out.WriteLine($line)
    [Console]::Out.Flush()
}

function Scan-InstalledApps {
    $shell = New-Object -ComObject WScript.Shell
    $results = @{}

    # 1. Currently running visible windows first
    foreach ($w in [FocusStarryWin32]::ListVisibleWindows()) {
        if ($w.processName -and -not $results.ContainsKey($w.processName)) {
            $results[$w.processName] = @{
                pid = $w.pid
                processName = $w.processName
                windowTitle = $w.windowTitle
                executablePath = $w.executablePath
                iconDataUrl = $w.iconDataUrl
                running = $true
            }
        }
    }

    # 2. Scan Start Menu & Desktop shortcuts for installed desktop apps (WeChat, QQ, Bilibili, Steam, etc.)
    $roots = @(
        [Environment]::GetFolderPath('Programs'),
        [Environment]::GetFolderPath('CommonPrograms'),
        [Environment]::GetFolderPath('Desktop'),
        [Environment]::GetFolderPath('CommonDesktopDirectory')
    ) | Where-Object { $_ -and (Test-Path $_) }

    $skipWords = @('uninstall', '卸载', 'update', 'updater', 'help', 'readme', 'setup', 'install', 'repair', 'bugreport', 'crash')
    foreach ($root in $roots) {
        $links = Get-ChildItem -Path $root -Filter '*.lnk' -Recurse -Depth 2 -ErrorAction SilentlyContinue
        foreach ($lnk in $links) {
            try {
                $baseName = $lnk.BaseName
                $lowerName = $baseName.ToLowerInvariant()
                $isSkip = $false
                foreach ($sw in $skipWords) {
                    if ($lowerName.Contains($sw)) { $isSkip = $true; break }
                }
                if ($isSkip) { continue }

                $sc = $shell.CreateShortcut($lnk.FullName)
                $target = $sc.TargetPath
                if (-not $target -or -not $target.ToLowerInvariant().EndsWith('.exe')) { continue }
                if (-not (Test-Path $target)) { continue }

                $proc = [System.IO.Path]::GetFileName($target).ToLowerInvariant()
                if ($proc -in @('cmd.exe','powershell.exe','pwsh.exe','wscript.exe','cscript.exe','explorer.exe','msiexec.exe','electron.exe')) { continue }
                if ($results.ContainsKey($proc)) { continue }

                $icon = [FocusStarryWin32]::ExtractIconDataUrl($target)
                $results[$proc] = @{
                    pid = 0
                    processName = $proc
                    windowTitle = $baseName
                    executablePath = $target
                    iconDataUrl = $icon
                    running = $false
                }
            } catch {}
        }
    }

    # Prioritize WeChat, QQ, Bilibili, Douyin, Steam, then running apps, then alphabetical
    $priority = @('weixin.exe','wechat.exe','qq.exe','qqnt.exe','tim.exe','bilibili.exe','douyin.exe','steam.exe','cloudmusic.exe','feishu.exe','obsidian.exe','zotero.exe','code.exe')
    $ordered = $results.Values | Sort-Object -Property @(
        @{ Expression = { $idx = [Array]::IndexOf($priority, $_.processName); if ($idx -ge 0) { $idx } else { 999 } } },
        @{ Expression = { if ($_.running) { 0 } else { 1 } } },
        @{ Expression = { $_.windowTitle } }
    )
    return @($ordered | Select-Object -First 80)
}

[FocusStarryWin32]::EnablePerMonitorDpiAwareness()
[FocusStarryWin32]::StartEventHook()
Emit-Json @{ type = "ready" }

$lastKey = ""
$lastFgHwnd = [IntPtr]::Zero
# Non-blocking StreamReader + out-of-context Win32 SetWinEventHook (EVENT_SYSTEM_FOREGROUND / MINIMIZEEND):
# WaitHandle.WaitAny wakes in <1ms on either foreground switch or stdin command, and polls every 120ms for browser tab title updates.
$rawInStream = [Console]::OpenStandardInput()
$stdinReader = [System.IO.StreamReader]::new($rawInStream, [System.Text.UTF8Encoding]::new($false))
$pendingReadTask = $stdinReader.ReadLineAsync()
$pollTickCount = 0

function Emit-ForegroundIfChanged($item) {
    if ($null -eq $item) { return }
    $key = "$($item.hwnd)|$($item.processName)|$($item.windowTitle)"
    if ($key -ne $script:lastKey) {
        $script:lastKey = $key
        $script:lastFgHwnd = [IntPtr]::new([long]$item.hwnd)
        Emit-Json @{
            type = "foreground"
            hwnd = $item.hwnd
            pid = $item.pid
            processName = $item.processName
            windowTitle = $item.windowTitle
            executablePath = $item.executablePath
        }
    }
}

while ($true) {
    # 1. Drain any pending stdin commands immediately (<1ms wakeup)
    while ($pendingReadTask.IsCompleted) {
        $cmdLine = $pendingReadTask.Result
        if ($null -eq $cmdLine) {
            [FocusStarryWin32]::StopEventHook()
            exit 0
        }
        if ($cmdLine.Trim().Length -gt 0) {
            try {
                $msg = $cmdLine | ConvertFrom-Json
                if ($msg.cmd -eq "set_watch_procs") {
                    $arr = @()
                    if ($null -ne $msg.procs) {
                        $arr = @($msg.procs | ForEach-Object { [string]$_ })
                    }
                    [FocusStarryWin32]::SetWatchProcesses([string[]]$arr)
                } elseif ($msg.cmd -eq "list_windows") {
                    $list = [FocusStarryWin32]::ListVisibleWindows()
                    Emit-Json @{ type = "windows"; requestId = $msg.requestId; items = @($list) }
                } elseif ($msg.cmd -eq "scan_installed_apps") {
                    $list = Scan-InstalledApps
                    Emit-Json @{ type = "installed_apps"; requestId = $msg.requestId; items = @($list) }
                } elseif ($msg.cmd -eq "minimize") {
                    $ok = [FocusStarryWin32]::MinimizeHwnd([long]$msg.hwnd)
                    Emit-Json @{ type = "ack"; requestId = $msg.requestId; ok = $ok }
                } elseif ($msg.cmd -eq "focus_hwnd") {
                    $ok = [FocusStarryWin32]::FocusHwnd([long]$msg.hwnd)
                    Emit-Json @{ type = "ack"; requestId = $msg.requestId; ok = $ok }
                } elseif ($msg.cmd -eq "force_focus_hwnd") {
                    $ok = [FocusStarryWin32]::ForceFocusHwnd([long]$msg.hwnd)
                    if ($msg.requestId) {
                        Emit-Json @{ type = "ack"; requestId = $msg.requestId; ok = $ok }
                    }
                } elseif ($msg.cmd -eq "clip_rounded_hwnd") {
                    $radiusVal = if ($null -ne $msg.radiusPx) { [int]$msg.radiusPx } else { 0 }
                    $insetVal = if ($null -ne $msg.insetPx) { [int]$msg.insetPx } else { 1 }
                    $ok = [FocusStarryWin32]::ClipRoundedRectHwnd([long]$msg.hwnd, $radiusVal, $insetVal)
                    if ($msg.requestId) {
                        Emit-Json @{ type = "ack"; requestId = $msg.requestId; ok = $ok }
                    }
                } elseif ($msg.cmd -eq "quit") {
                    [FocusStarryWin32]::StopEventHook()
                    exit 0
                }
            } catch {
                Emit-Json @{ type = "error"; message = $_.Exception.Message }
            }
        }
        $pendingReadTask = $stdinReader.ReadLineAsync()
    }

    # 2. Drain real-time Win32 foreground/restore hook events (<1ms latency)
    try {
        $evItem = [FocusStarryWin32]::TryDequeueEvent()
        while ($null -ne $evItem) {
            Emit-ForegroundIfChanged $evItem
            $evItem = [FocusStarryWin32]::TryDequeueEvent()
        }
    } catch {}

    # 3. Periodic fallback check (catches in-window browser tab title changes & initial foreground)
    try {
        $fgHwnd = [FocusStarryWin32]::GetForegroundWindow()
        if ($fgHwnd -ne [IntPtr]::Zero) {
            $item = [FocusStarryWin32]::InspectWindow($fgHwnd, $false)
            Emit-ForegroundIfChanged $item
        }
        $pollTickCount++
        if ($pollTickCount -eq 1) {
            Emit-Json @{ type = "healthy" }
        }
    } catch {}

    # Wait simultaneously on WinEventSignal OR stdin read completion (wakes in <1ms; 120ms idle title slice)
    try {
        $stdinHandle = ([System.IAsyncResult]$pendingReadTask).AsyncWaitHandle
        $null = [System.Threading.WaitHandle]::WaitAny([System.Threading.WaitHandle[]]@([FocusStarryWin32]::EventSignal, $stdinHandle), 120)
    } catch {
        Start-Sleep -Milliseconds 35
    }
}
