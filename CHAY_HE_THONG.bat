@echo off
title Cong an so - Phuong Hoa Binh
cd /d "%~dp0"
echo ============================================================
echo   CONG AN SO - PHUONG HOA BINH
echo ============================================================
where node >nul 2>nul
if errorlevel 1 goto no_node
echo Dang khoi dong may chu tai http://127.0.0.1:4173/ ...
echo Giu cua so nay mo khi dang su dung. Bam X de tat may chu.
start "" http://127.0.0.1:4173/
node backend\server.js
echo.
echo May chu da dung. Bam phim bat ky de dong cua so...
pause >nul
exit /b 0
:no_node
echo [LOI] May tinh chua cai Node.js. Vui long cai tai https://nodejs.org
pause
exit /b 1
