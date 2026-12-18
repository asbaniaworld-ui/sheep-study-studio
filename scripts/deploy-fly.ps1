# Sheep Study Studio · 一键部署到 Fly.io（手机随时访问）
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent (Split-Path -Parent $MyInvocation.MyCommand.Path)
Set-Location $Root

$env:Path = "$env:USERPROFILE\.fly\bin;" + $env:Path

if (-not (Get-Command fly -ErrorAction SilentlyContinue)) {
  Write-Host "正在安装 flyctl..."
  iwr https://fly.io/install.ps1 -useb | iex
  $env:Path = "$env:USERPROFILE\.fly\bin;" + $env:Path
}

fly auth whoami 2>$null
if ($LASTEXITCODE -ne 0) {
  Write-Host "请先完成登录：浏览器打开后批准即可"
  fly auth login
}

$app = (Select-String -Path fly.toml -Pattern '^app\s*=\s*"([^"]+)"').Matches[0].Groups[1].Value
Write-Host "应用名: $app"

$apps = fly apps list --json 2>$null | ConvertFrom-Json
if (-not ($apps | Where-Object { $_.Name -eq $app })) {
  fly apps create $app
}

$vols = fly volumes list -a $app --json 2>$null | ConvertFrom-Json
if (-not ($vols | Where-Object { $_.Name -eq "sheep_data" })) {
  fly volumes create sheep_data --region nrt --size 3 -a $app -y
}

$envPath = Join-Path $Root ".env"
if (Test-Path $envPath) {
  $keyLine = Get-Content $envPath | Where-Object { $_ -match '^DEEPSEEK_API_KEY=(.+)$' } | Select-Object -First 1
  if ($keyLine -match '^DEEPSEEK_API_KEY=(.+)$') {
    $key = $Matches[1].Trim().Trim('"').Trim("'")
    if ($key) {
      fly secrets set "DEEPSEEK_API_KEY=$key" -a $app
    }
  }
}

fly deploy -a $app
fly status -a $app
Write-Host ""
Write-Host "手机打开: https://$app.fly.dev"
