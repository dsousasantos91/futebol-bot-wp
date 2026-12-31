module.exports = {
  apps: [
    {
      name: 'futebol-bot',
      script: 'dist/index.js',
      cwd: __dirname,
      // Uma única instância: duas com a mesma sessão derrubam uma à outra.
      instances: 1,
      exec_mode: 'fork',
      exp_backoff_restart_delay: 1000,
      // Código 2: a sessão foi aberta em outro lugar; reiniciar criaria um cabo de guerra.
      stop_exit_codes: [2],
    },
  ],
};
