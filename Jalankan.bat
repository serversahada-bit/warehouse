@echo off
title Great Warehouse
cd /d "%~dp0"

netstat -ano | find ":3306 " | find "LISTENING" >nul
if errorlevel 1 (
  echo Menyalakan MySQL XAMPP...
  start "MySQL" /min "C:\xampp\mysql\bin\mysqld.exe" --defaults-file="C:\xampp\mysql\bin\my.ini" --standalone
  timeout /t 5 >nul
)

if not exist ".next\BUILD_ID" (
  echo Build pertama kali...
  call npm run build
)

echo.
echo ================================================================
echo  Great Warehouse berjalan di:
echo    Laptop ini     : http://localhost:3100
for /f "usebackq delims=" %%i in (`powershell -NoProfile -Command "(Get-NetIPAddress -AddressFamily IPv4 -InterfaceAlias 'Wi-Fi*','Ethernet' -ErrorAction SilentlyContinue | Where-Object { $_.IPAddress -notlike '169.254*' }).IPAddress"`) do echo    Sesama Wi-Fi   : http://%%i:3100
echo  (Bagikan link "Sesama Wi-Fi" ke pengguna lain. Jangan tutup jendela ini.)
echo ================================================================
echo.
start "" http://localhost:3100
call npm start
