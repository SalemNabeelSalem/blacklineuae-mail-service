// src/app.js

import Fastify from 'fastify';
import sensible from '@fastify/sensible';

import { loadEnv } from './config/env.js';
import { healthRoutes } from './routes/v1/health.route.js';

/**
 * Fastify Application Factory (`buildApp`).
 * Keeping `buildApp()` separate from `server.js` (`fastify.listen()`) lets
 * Vitest run fast in-memory HTTP tests via `app.inject()` without opening a TCP port.
 */
export async function buildApp(overrides = {}) {
  const config = overrides.config ?? loadEnv();

  const loggerOption =
    overrides.logger !== undefined
      ? overrides.logger
      : {
          level: config.NODE_ENV === 'test' ? 'silent' : config.LOG_LEVEL,
        };

  const app = Fastify({
    logger: loggerOption,
    trustProxy: true,
  });

  // Decorate the Fastify instance so plugins & routes can read validated config via `fastify.config`
  app.decorate('config', config);

  // `@fastify/sensible` adds standard HTTP error helpers (`fastify.httpErrors.*`)
  await app.register(sensible);

  // Register route modules
  await app.register(healthRoutes);

  return app;
}
