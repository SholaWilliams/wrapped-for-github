# Registers (or replaces) the daily "GitHub Wrapped sync" task for the current Windows user.
# Run once: powershell -ExecutionPolicy Bypass -File scripts/register-sync-task.ps1 [-At 03:00]
# Remove:   Unregister-ScheduledTask -TaskName 'GitHub Wrapped sync' -Confirm:$false
# The task runs only while you are logged on, because the GitHub CLI token lives in your user keyring.
param([string]$At = '03:00')

$script = Join-Path $PSScriptRoot 'sync-daily.ps1'
$action = New-ScheduledTaskAction -Execute 'powershell.exe' `
  -Argument "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`"" `
  -WorkingDirectory (Split-Path -Parent $PSScriptRoot)
$trigger = New-ScheduledTaskTrigger -Daily -At $At
# StartWhenAvailable: a run missed while the PC was off starts at the next logon.
$settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -DontStopIfGoingOnBatteries -AllowStartIfOnBatteries `
  -ExecutionTimeLimit (New-TimeSpan -Hours 3) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
Register-ScheduledTask -TaskName 'GitHub Wrapped sync' -Action $action -Trigger $trigger -Settings $settings `
  -Principal $principal -Description 'Daily GitHub history and code composition sync for GitHub Wrapped.' -Force |
  Select-Object TaskName, State
