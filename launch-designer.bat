@echo off
cd /d "C:\Users\xMx\progetti\ar-billiards-v2"

echo Avvio server designer...
start "" cmd /k "cd /d C:\Users\xMx\progetti\ar-billiards-v2 && node server.js"

echo Avvio Expo Web...
start "" cmd /k "cd /d C:\Users\xMx\progetti\ar-billiards-v2 && npx expo start --web --port 8081"

timeout /t 8 /nobreak >nul

echo Apertura Designer...
start "" "http://localhost:3333/designer.html"
