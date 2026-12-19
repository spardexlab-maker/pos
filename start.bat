@echo off
chcp 65001 >nul
title SUPER_POS - نظام الكاشير
cd /d "%~dp0"
echo جاري تشغيل نظام SUPER_POS ...
start /b node server.js
timeout /t 2 /nobreak >nul
if exist "C:\Program Files\Google\Chrome\Application\chrome.exe" (
  start "" "C:\Program Files\Google\Chrome\Application\chrome.exe" --app=http://localhost:3000 --new-window
) else if exist "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" (
  start "" "C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe" --app=http://localhost:3000 --new-window
) else (
  start http://localhost:3000
)
echo النظام يعمل الآن على http://localhost:3000
echo لا تغلق هذه النافذة أثناء استخدام البرنامج.
pause >nul
