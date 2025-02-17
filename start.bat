@echo off
title Reiniciando gerenciadorFutebolBot.js

echo Tentando reiniciar o bot...
pm2 restart gerenciadorFutebolBot.js 2>&1 | findstr /I "not found"

IF %ERRORLEVEL% EQU 0 (
    echo Processo não encontrado. Iniciando o bot...
    pm2 start gerenciadorFutebolBot.js --name gerenciadorFutebolBot
) ELSE (
    echo Bot reiniciado com sucesso!
)

pm2 logs gerenciadorFutebolBot
echo.
echo Pressione qualquer tecla para sair...
pause >nul
