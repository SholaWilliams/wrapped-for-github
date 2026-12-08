# Daily refresh: the history sync, then the code composition pass.
# Runs from Task Scheduler (see scripts/register-sync-task.ps1) or by hand: powershell -File scripts/sync-daily.ps1
# The CLI prints status codes and counts only, so the log holds no repository names, paths or SHAs.
# A running `npm run serve` picks the new data up by itself about 30-60 s after the sync ends (gap G6).

$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$log = Join-Path $root 'data\sync-log.txt'

function Write-Log([string]$text) {
  Add-Content -Path $log -Value "$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssK') $text" -Encoding utf8
}

foreach ($pass in @('', '--composition')) {
  $name = if ($pass) { 'composition' } else { 'history' }
  Write-Log "$name start"
  # cmd merges stderr as plain text; PowerShell 5.1 would wrap each stderr line in an error record.
  $output = cmd /c "node src/cli.ts $pass 2>&1" | Out-String
  $code = $LASTEXITCODE
  Write-Log "$name exit $code $($output.Trim() -replace '\s+', ' ')"
  # Exit 2 is a partial run: the next day resumes it. Exit 1 stops the chain.
  if ($code -eq 1) { exit 1 }
}
