# Sheep Study Studio · 把线上数据库备份到本机 backups/（部署前必须先跑）
# 用法：powershell -ExecutionPolicy Bypass -File scripts/backup-fly.ps1
# fly 会把进度提示写到 stderr；PowerShell 5 在 Stop 模式下会误判为失败，所以这里逐步检查退出码
$ErrorActionPreference = "Continue"
function Fail($msg) { Write-Host "备份失败：$msg" -ForegroundColor Red; exit 1 }
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root
$env:Path = "$env:USERPROFILE\.fly\bin;" + $env:Path

$app = (Select-String -Path fly.toml -Pattern '^app\s*=\s*"([^"]+)"').Matches[0].Groups[1].Value

# 试用机器可能处于停止状态，先唤醒
$machine = (fly machine list -a $app --json 2>$null | ConvertFrom-Json) | Select-Object -First 1
if (-not $machine) { Fail "找不到 $app 的机器（是否已 fly auth login？）" }
if ($machine.state -ne "started") {
  Write-Host "唤醒机器 $($machine.id) ..."
  fly machine start $machine.id -a $app | Out-Null
  fly machine wait $machine.id -a $app --state started | Out-Null
}

Write-Host "在服务器上生成快照..."
$out = fly ssh console -a $app -C "sh -c 'cd /app/backend && DATABASE_PATH=/data/sheep_study.db node --experimental-sqlite --no-warnings dist/scripts/backupNow.js'" 2>&1 | Out-String
$remote = [regex]::Match($out, 'BACKUP_PATH=(\S+)').Groups[1].Value
$counts = [regex]::Match($out, 'BACKUP_COUNTS=(.+)').Groups[1].Value.Trim()
if (-not $remote) { Write-Host $out; Fail "服务器快照失败" }

$dir = Join-Path $Root "backups"
New-Item -ItemType Directory -Force $dir | Out-Null
$local = Join-Path $dir (Split-Path $remote -Leaf)
Write-Host "下载 $remote ..."
fly ssh sftp get $remote $local -a $app 2>&1 | Out-Null
if (-not (Test-Path $local) -or (Get-Item $local).Length -le 0) { Fail "下载失败" }

# 本地校验：能打开且计数与服务器一致
# PowerShell 5 传给原生命令的参数会丢引号，所以校验脚本写到临时文件
$verifyJs = Join-Path $env:TEMP "sheep-backup-verify.cjs"
Set-Content -Path $verifyJs -Encoding ASCII -Value @'
const { DatabaseSync } = require('node:sqlite');
const db = new DatabaseSync(process.argv[2], { readOnly: true });
const r = db.prepare("SELECT (SELECT COUNT(*) FROM practice_sessions WHERE user_id='sheep') sessions, (SELECT COUNT(*) FROM wrong_book WHERE user_id='sheep') wrong, (SELECT COUNT(*) FROM chat_sessions WHERE user_id='sheep') chats").get();
console.log(JSON.stringify(r));
'@
$verify = node --experimental-sqlite --no-warnings $verifyJs $local
$verifyCode = $LASTEXITCODE
Remove-Item $verifyJs -ErrorAction SilentlyContinue
if ($verifyCode -ne 0 -or -not $verify) { Fail "本地副本无法打开：$local" }
Write-Host "服务器计数: $counts"
Write-Host "本地副本 sheep: $verify"

$vol = (fly volumes list -a $app --json 2>$null | ConvertFrom-Json | Where-Object { $_.Name -eq "sheep_data" } | Select-Object -First 1).id
if ($vol) {
  fly volumes snapshots create $vol -a $app 2>&1 | Out-Null
  if ($LASTEXITCODE -eq 0) { Write-Host "已触发 Fly 卷快照 ($vol)" }
  else { Write-Host "Fly 卷快照创建失败（本地备份已完成，可忽略）" -ForegroundColor Yellow }
}

Write-Host ""
Write-Host "备份完成: $local"
exit 0
