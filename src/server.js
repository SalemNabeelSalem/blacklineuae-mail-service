// src/server.js

import { buildApp } from './app.js';

// Build the configured Fastify instance (plugins, routes, hooks, and validated config)
const app = await buildApp();

// Gracefully drain active requests and close SMTP pool on Docker/Dokploy stop signals
async function shutdown(signal) {
  app.log.info({ signal }, 'Shutting down blacklineuae-mail-service');
  try {
    await app.close();
    process.exit(0);
  } catch (error) {
    app.log.error(error, 'Error during graceful shutdown');
    process.exit(1);
  }
}

process.once('SIGTERM', () => shutdown('SIGTERM'));
process.once('SIGINT', () => shutdown('SIGINT'));

try {
  // Bind to the validated HOST/PORT from `config/env.js`
  const { HOST, PORT } = app.config;
  await app.listen({ host: HOST, port: PORT });
} catch (error) {
  // Log startup failure and exit non-zero so Docker/process managers know the service failed
  app.log.error(error, 'Failed to start blacklineuae-mail-service');
  process.exit(1);
}
