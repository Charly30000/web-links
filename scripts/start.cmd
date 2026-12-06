@echo off
setlocal
pushd "%~dp0.." || exit /b 1
docker compose up --build -d
set "compose_exit=%errorlevel%"
popd
exit /b %compose_exit%
