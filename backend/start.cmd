@echo off
setlocal
cd /d "%~dp0.."
if not exist "backend\.venv\Scripts\python.exe" (
  python -m venv backend\.venv || goto fail
)
set "PY=backend\.venv\Scripts\python.exe"
"%PY%" -c "import fastapi, uvicorn, httpx, dotenv, pydantic; assert pydantic.VERSION.startswith('2.')" >nul 2>&1
if errorlevel 1 (
  "%PY%" -m pip install -r backend\requirements.txt || goto fail
)
echo CET-Study: http://127.0.0.1:8000/docs
"%PY%" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --no-access-log
if errorlevel 1 goto fail
exit /b 0
:fail
echo Check Python 3.11+, dependencies and port 8000.
pause
exit /b 1
