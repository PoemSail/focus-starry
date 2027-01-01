$ErrorActionPreference = "SilentlyContinue"
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)

Add-Type -AssemblyName System.Drawing

$csharpCode = @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;

public static class FocusStarryWin32 {
    public delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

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

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern IntPtr OpenProcess(uint dwDesiredAccess, bool bInheritHandle, uint dwProcessId);

    [DllImport("kernel32.dll", SetLastError = true, CharSet = CharSet.Unicode)]
    public static extern bool QueryFullProcessImageName(IntPtr hProcess, uint dwFlags, StringBuilder lpExeName, ref uint lpdwSize);

    [DllImport("kernel32.dll", SetLastError = true)]
    public static extern bool CloseHandle(IntPtr hObject);

    private const uint PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;
    public const int SW_MINIMIZE = 6;
    public const int SW_RESTORE = 9;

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

    public static bool FocusHwnd(long hwndVal) {
        IntPtr h = new IntPtr(hwndVal);
        if (h == IntPtr.Zero) return false;
        if (IsIconic(h)) ShowWindowAsync(h, SW_RESTORE);
        return SetForegroundWindow(h);
    }
}
"@

Add-Type -TypeDefinition $csharpCode -ReferencedAssemblies System.Drawing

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

Emit-Json @{ type = "ready" }

$lastKey = ""
$lastFgHwnd = [IntPtr]::Zero
$sameHwndTicks = 0
# Non-blocking StreamReader on Console.OpenStandardInput() with 35ms Wait slice:
# stdin commands (minimize/focus) wake in <1ms, while foreground switches are caught in <=35ms.
$rawInStream = [Console]::OpenStandardInput()
$stdinReader = [System.IO.StreamReader]::new($rawInStream, [System.Text.UTF8Encoding]::new($false))
$pendingReadTask = $stdinReader.ReadLineAsync()
$pollTickCount = 0

while ($true) {
    # Drain any pending stdin commands without blocking foreground polling
    while ($pendingReadTask.IsCompleted) {
        $cmdLine = $pendingReadTask.Result
        if ($null -eq $cmdLine) {
            exit 0
        }
        if ($cmdLine.Trim().Length -gt 0) {
            try {
                $msg = $cmdLine | ConvertFrom-Json
                if ($msg.cmd -eq "list_windows") {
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
                } elseif ($msg.cmd -eq "quit") {
                    exit 0
                }
            } catch {
                Emit-Json @{ type = "error"; message = $_.Exception.Message }
            }
        }
        $pendingReadTask = $stdinReader.ReadLineAsync()
    }

    # Fast foreground capture: check HWND every 35ms; inspect title every ~210ms if HWND unchanged
    try {
        $fgHwnd = [FocusStarryWin32]::GetForegroundWindow()
        if ($fgHwnd -ne [IntPtr]::Zero) {
            $hwndChanged = ($fgHwnd -ne $lastFgHwnd)
            if ($hwndChanged) {
                $lastFgHwnd = $fgHwnd
                $sameHwndTicks = 0
            } else {
                $sameHwndTicks++
            }

            if ($hwndChanged -or ($sameHwndTicks % 6 -eq 0)) {
                $item = [FocusStarryWin32]::InspectWindow($fgHwnd, $false)
                if ($null -ne $item) {
                    $key = "$($item.hwnd)|$($item.processName)|$($item.windowTitle)"
                    if ($key -ne $lastKey) {
                        $lastKey = $key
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
            }
        }
        $pollTickCount++
        if ($pollTickCount -eq 1) {
            Emit-Json @{ type = "healthy" }
        }
    } catch {}

    # Wake immediately (<1ms) when Electron sends minimize/focus/list commands, otherwise poll at 35ms
    try {
        $null = $pendingReadTask.Wait(35)
    } catch {
        Start-Sleep -Milliseconds 35
    }
}
