// src/server.js

import { buildApp } from './app.js';

const app = await buildApp();

try {
  const { HOST, PORT } = app.config;
  await app.listen({ host: HOST, port: PORT });
} catch (error) {
  app.log.error(error, 'Failed to start blackline-mail-bridge-service');
  process.exit(1);
}
