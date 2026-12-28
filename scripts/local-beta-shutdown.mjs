// Carregado com --import na API e no worker. O Windows não tem SIGTERM entre processos: o
// supervisor pede o encerramento por IPC (e, se ele morrer, o canal fecha e o filho também encerra).
let requested = false;
const shutdown = () => {
  if (requested) return;
  requested = true;
  if (!process.emit('SIGTERM', 'SIGTERM')) process.exit(0);
};
process.on('message', (message) => message === 'shutdown' && shutdown());
process.on('disconnect', shutdown);
process.channel?.unref();
