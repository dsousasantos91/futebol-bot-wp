@echo off
chcp 65001 >nul
cd /d "%~dp0"
title Futebol Bot

if not exist node_modules (
    echo Instalando dependências...
    call npm install || goto erro
)

call npm start || goto erro
call npm run logs
goto fim

:erro
echo.
echo Não foi possível iniciar o bot. Veja a mensagem acima.

:fim
pause
