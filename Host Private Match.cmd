@echo off
setlocal
title Bannerfall - Private Match
cd /d "%~dp0"
echo.
echo   B A N N E R F A L L    /    PRIVATE MATCH
echo.
echo   This window hosts the game. Closing it ends the session.
echo   You only need to send your opponent the invite from the game.
echo.
set "BF_TOOLS=%LOCALAPPDATA%\Bannerfall\Tools"
echo   Checking the hosting tools. First launch downloads Node.js and
echo   Cloudflare's tunnel client from their publishers.
echo   For a match code instead, open index.html and choose Private match.
echo.
powershell.exe -NoLogo -NoProfile -NonInteractive -Command "$ErrorActionPreference='Stop'; $base=$env:BF_TOOLS; [void][IO.Directory]::CreateDirectory($base); function Get-BannerfallTool([string]$file,[string]$url,[string]$digest){$target=Join-Path $base $file; if((Test-Path -LiteralPath $target) -and (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $digest){return}; Write-Host ('  Downloading '+$file+' ...'); $temp=Join-Path $base ([IO.Path]::GetRandomFileName()); & curl.exe --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --retry 2 --connect-timeout 15 --max-time 360 --output $temp $url; if($LASTEXITCODE -ne 0 -or (Get-FileHash -LiteralPath $temp -Algorithm SHA256).Hash -ne $digest){throw ('Cannot verify '+$file+'. Check your connection and try again.')}; Move-Item -LiteralPath $temp -Destination $target -Force}; Get-BannerfallTool 'node-v24.24.0.exe' 'https://nodejs.org/dist/v24.24.0/win-x64/node.exe' '48d1892809ac34d21aed7b21b3fbf6d6a4273b34a6637215e02f2d8fcefcb38e'; Get-BannerfallTool 'cloudflared-2026.12.0.exe' 'https://github.com/cloudflare/cloudflared/releases/download/2026.12.0/cloudflared-windows-amd64.exe' 'd0e5ea55d46d0d28e5b55029f5a960b08751594634eb75e43652aeeb0082bcba'"
if errorlevel 1 goto failed
set "BANNERFALL_TUNNEL=%BF_TOOLS%\cloudflared-2026.12.0.exe"
if /i "%~1"=="--check" goto check
"%BF_TOOLS%\node-v24.24.0.exe" "host\start.cjs"
if errorlevel 1 goto failed
exit /b 0
:check
"%BF_TOOLS%\node-v24.24.0.exe" --version
"%BANNERFALL_TUNNEL%" --version
exit /b %ERRORLEVEL%
:failed
echo.
echo   Unable to start a match. Read the message above for details.
echo   To play by code, both players open index.html and choose Private match.
pause
exit /b 1
