@echo off
rem Frontend hot reload: runs the Next dev server on this machine and forwards
rem /api to the ORCUS backend running in Docker (host port 17887).
rem Open http://localhost:5173 — edits under web/ show up without rebuilding.
chcp 65001 >nul 2>&1
cd /d "%~dp0web"

curl -s -o nul http://localhost:17887/api/health 2>nul
if errorlevel 1 (
    echo [orcus] The Docker backend is not reachable on port 17887. Run start-docker.bat first.
    pause
    exit /b 1
)

set AUTOPENTEST_API=http://localhost:17887
echo [orcus] Frontend: http://localhost:5173   (Ctrl-C to stop)
npx next dev -p 5173
pause
