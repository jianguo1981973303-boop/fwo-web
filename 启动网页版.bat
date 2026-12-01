@echo off
chcp 65001 >nul
cd /d "%~dp0"
where npm >nul 2>nul
if errorlevel 1 (
  set "PATH=%USERPROFILE%\.workbuddy\binaries\node\versions\22.22.2-6;%PATH%"
)
echo 正在启动 FWO 活化能计算助手网页版（关闭此窗口即停止服务）...
call npm run preview -- --open
pause
