param(
  [string]$PublicDomain = "",
  [string]$TunnelName = "gemini-hub",
  [string[]]$AllowedRoots = @($env:USERPROFILE),
  [string]$AgyStandardModel = "",
  [string]$AgyHeavyModel = "",
  [switch]$AllowAllPaths,
  [switch]$RegisterTask
)

$ErrorActionPreference = "Stop"
$RepoRoot = Split-Path -Parent $PSScriptRoot
$HubDir = Join-Path $RepoRoot "hub"
$ConfigPath = Join-Path $HubDir "config.json"

Write-Host "[1/4] Installing Node.js dependencies in $HubDir..."
Push-Location $HubDir
npm install --no-fund --no-audit
Pop-Location

Write-Host "[2/4] Ensuring hub/config.json exists with strong random secretPath..."
if (-not (Test-Path $ConfigPath)) {
  $bytes16 = New-Object byte[] 16
  $bytes24 = New-Object byte[] 24
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes16)
  [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes24)
  $secretHex = ($bytes16 | ForEach-Object { $_.ToString("x2") }) -join ""
  $tokenHex = ($bytes24 | ForEach-Object { $_.ToString("x2") }) -join ""

  $cfg = [ordered]@{
    host = "127.0.0.1"
    port = 28790
    secretPath = "/mcp-$secretHex"
    bearerToken = $tokenHex
    requireBearerHeader = $false
    allowAllPaths = [bool]$AllowAllPaths
    allowedRoots = $AllowedRoots
    defaultWorkspaceDir = $AllowedRoots[0]
    publicDomain = $PublicDomain
    tunnelName = $TunnelName
    tunnelProtocol = "http2"
    agyPath = "$env:LOCALAPPDATA\agy\bin\agy.exe"
    agyStandardModel = $AgyStandardModel
    agyHeavyModel = $AgyHeavyModel
    geminiCliPath = "gemini.cmd"
    geminiCliDefaultModel = ""
    geminiCliApiKey = ""
    cuaDriverPath = "$env:LOCALAPPDATA\Programs\Cua\cua-driver\bin\cua-driver.exe"
    chromeDevtoolsScript = ""
    chromeDevtoolsBrowserUrl = "auto"
    chromeDevtoolsWsEndpoint = ""
    chromeDevtoolsAutoConnect = $false
    chromeDevtoolsChannel = ""
    chromeDevtoolsUserDataDir = ""
    chromeDevtoolsIsolated = $false
    pythonPath = ""
    cocosCreatorPath = ""
    safeCleanupScript = ""
    memoryFilePath = ""
    geminiApiKey = ""
    visionGeminiApiKey = ""
    disableUpdateCheck = $false
    maxOutputChars = 32000
  }
  $json = $cfg | ConvertTo-Json -Depth 4
  [System.IO.File]::WriteAllText($ConfigPath, $json, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "  Created $ConfigPath (UTF-8 without BOM)"
  Write-Host "  Your private secretPath: /mcp-$secretHex (KEEP SECRET!)"
} else {
  Write-Host "  Keeping existing $ConfigPath"
}

Write-Host "[3/4] Writing hidden interactive launchers..."
$cmdFile = Join-Path $HubDir "start-hub-daemon.cmd"
$vbsFile = Join-Path $HubDir "start-hub-daemon.vbs"
@"
@echo off
cd /d "$HubDir"
node "$HubDir\run-all.mjs" >> "$HubDir\hub-daemon.log" 2>&1
"@ | Set-Content -Path $cmdFile -Encoding ASCII

@"
Set sh = CreateObject("WScript.Shell")
sh.CurrentDirectory = "$HubDir"
sh.Run """$cmdFile""", 0, False
"@ | Set-Content -Path $vbsFile -Encoding ASCII

if ($RegisterTask) {
  Write-Host "[4/4] Registering interactive Windows Scheduled Task 'GeminiLocalMasterHub' (WinSta0\Default)..."
  $action = New-ScheduledTaskAction -Execute "wscript.exe" -Argument "`"$vbsFile`"" -WorkingDirectory $HubDir
  $trigger = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Highest
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Days 0)
  Register-ScheduledTask -TaskName "GeminiLocalMasterHub" -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
  Start-ScheduledTask -TaskName "GeminiLocalMasterHub"
  Write-Host "  Scheduled Task started on interactive desktop!"
} else {
  Write-Host "[4/4] Skipping Scheduled Task registration. Re-run with -RegisterTask to start on real interactive desktop."
}

Write-Host "`n[Tip] Antigravity Model Selection (Optional & Changeable Anytime):" -ForegroundColor Cyan
Write-Host "  Run 'agy models' to inspect available Antigravity model IDs on this machine."
Write-Host "  Set 'agyStandardModel' (routine tasks) and 'agyHeavyModel' (complex tasks) in hub/config.json."
Write-Host "  Leave them empty to use your local agy.exe default model — you can change them anytime in config.json or per-task in chat."
Write-Host "`nDone! Run 'node scripts/verify.mjs' after starting the daemon to verify all tools."
