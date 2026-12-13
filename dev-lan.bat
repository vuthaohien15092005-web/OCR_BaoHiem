@echo off
set "PATH=%LOCALAPPDATA%\Programs\nodejs;%PATH%"
rem Mo cho dien thoai cung Wi-Fi truy cap de chup chung tu truc tiep.
set HOST=0.0.0.0
echo Dien thoai cung Wi-Fi mo mot trong cac dia chi sau:
for /f "tokens=2 delims=:" %%a in ('ipconfig ^| findstr /c:"IPv4"') do for /f "tokens=*" %%b in ("%%a") do echo    http://%%b:4173/login/
echo Neu dien thoai khong vao duoc: cho phep Node.js qua Windows Firewall (Private network).
node server.js
