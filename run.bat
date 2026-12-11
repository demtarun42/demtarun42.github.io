@echo off
setlocal
if not exist .env (
  echo Missing .env. Copy .env.example to .env and configure the local keys first.
  exit /b 1
)
if exist backend\.venv\Scripts\activate.bat call backend\.venv\Scripts\activate.bat
if exist .venv\Scripts\activate.bat call .venv\Scripts\activate.bat
if not exist node_modules (
  echo Installing root npm dependencies...
  call npm install
  if errorlevel 1 exit /b 1
)
if not exist frontend\node_modules (
  echo Installing frontend npm dependencies...
  call npm --prefix frontend install
  if errorlevel 1 exit /b 1
)
call npm run dev
