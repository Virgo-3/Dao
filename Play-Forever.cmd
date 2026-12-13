@echo off
pushd "%~dp0" || exit /b 1
node cli.js forever
if errorlevel 1 pause
popd
