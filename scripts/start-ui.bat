@echo off
cd /d "%~dp0\..\hub"
node run-all.mjs --open-ui %*
