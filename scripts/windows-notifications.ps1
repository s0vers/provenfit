# Shows a Windows notification when the daily search finds new matches.
#
#   powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Install   # once
#   powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Remove
#   powershell -ExecutionPolicy Bypass -File scripts/windows-notifications.ps1 -Test
#
# -Install copies this script to %USERPROFILE%\.provenfit and registers a hidden scheduled task that runs it at
# sign-in and every hour. Each run asks Provenfit which daily runs finished since the last one it announced, so a
# run is announced once, and does nothing while Docker or Provenfit is not running.
param([switch]$Install, [switch]$Remove, [switch]$Test, [int]$Port = 7586)

$ErrorActionPreference = "Stop"
$name = "Provenfit"
$taskName = "$name notifications"
# Not AppData: Windows redirects AppData files and HKCU keys that packaged apps create, so a task run outside
# that package would not see them. The task registers the app id itself on each run for the same reason.
$home_ = Join-Path $env:USERPROFILE ".$($name.ToLower())"
$state = Join-Path $home_ "last-notified.txt"
$appId = "$name.JobSearch"

function Register-AppId {
  # A toast needs a registered app id; this one carries Provenfit's name and icon instead of PowerShell's.
  $key = "HKCU:\Software\Classes\AppUserModelId\$appId"
  New-Item -Path $key -Force | Out-Null
  New-ItemProperty -Path $key -Name DisplayName -Value $name -PropertyType String -Force | Out-Null
  $icon = Join-Path $home_ "icon.png"
  if (Test-Path $icon) { New-ItemProperty -Path $key -Name IconUri -Value $icon -PropertyType String -Force | Out-Null }
}

function Show-Toast([string]$title, [string]$body, [string]$url) {
  [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime] | Out-Null
  [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime] | Out-Null
  $esc = { param($s) [System.Security.SecurityElement]::Escape($s) }
  $xml = New-Object Windows.Data.Xml.Dom.XmlDocument
  $xml.LoadXml(@"
<toast activationType="protocol" launch="$(& $esc $url)">
  <visual><binding template="ToastGeneric">
    <text>$(& $esc $title)</text>
    <text>$(& $esc $body)</text>
  </binding></visual>
</toast>
"@)
  [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($appId).Show([Windows.UI.Notifications.ToastNotification]::new($xml))
}

if ($Remove) {
  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  Remove-Item -Path "HKCU:\Software\Classes\AppUserModelId\$appId" -Recurse -ErrorAction SilentlyContinue
  Write-Output "Removed the $name notifications task."
  exit 0
}

if ($Install) {
  New-Item -ItemType Directory -Path $home_ -Force | Out-Null
  Copy-Item -Path $PSCommandPath -Destination (Join-Path $home_ "notify.ps1") -Force
  $icon = Join-Path $PSScriptRoot "..\public\icon.png"
  if (Test-Path $icon) { Copy-Item -Path $icon -Destination (Join-Path $home_ "icon.png") -Force }
  Register-AppId
  $script = Join-Path $home_ "notify.ps1"
  # conhost --headless runs PowerShell with no console window at all, so nothing flashes on screen each hour.
  $action = New-ScheduledTaskAction -Execute "conhost.exe" `
    -Argument "--headless powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$script`" -Port $Port"
  $hourly = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
  $logon = New-ScheduledTaskTrigger -AtLogOn -User $env:USERNAME
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit (New-TimeSpan -Minutes 5)
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $hourly, $logon -Settings $settings -Principal $principal `
    -Description "Shows a Windows notification when the $name daily search finds new matches." -Force | Out-Null
  Write-Output "Installed. $name will notify you when the daily search finds new matches."
  exit 0
}

if ($Test) {
  Register-AppId
  Show-Toast "$name notifications work" "You will see one like this when the daily search finds new matches." "http://localhost:$Port/search"
  exit 0
}

Register-AppId
# Provenfit is on this machine; skipping proxy discovery saves a long wait in a background task.
[System.Net.WebRequest]::DefaultWebProxy = $null
$since = if (Test-Path $state) { (Get-Content $state -Raw).Trim() } else { "" }
$query = if ($since) { "?since=" + [uri]::EscapeDataString($since) } else { "" }
try {
  # Basic parsing: the default needs Internet Explorer's engine, which a background task does not have.
  $response = Invoke-RestMethod -Uri "http://127.0.0.1:$Port/api/notifications$query" -TimeoutSec 20 -UseBasicParsing
} catch {
  # Docker or Provenfit is not running. Keep the reason for anyone wondering why nothing arrived.
  New-Item -ItemType Directory -Path $home_ -Force | Out-Null
  Set-Content -Path (Join-Path $home_ "last-error.txt") -Value "$(Get-Date -Format o) $($_.Exception.Message)"
  exit 0
}
foreach ($notice in $response.notices) {
  Show-Toast $notice.title $notice.body "http://localhost:$Port$($notice.path)"
  New-Item -ItemType Directory -Path $home_ -Force | Out-Null
  Set-Content -Path $state -Value $notice.at -NoNewline
}
