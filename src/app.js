// src/app.js

import crypto from 'node:crypto';
import Fastify from 'fastify';
import sensible from '@fastify/sensible';

import { loadEnv } from './config/env.js';
import { buildLoggerConfig } from './config/logger.js';
import securityPlugin from './plugins/security.js';
import authPlugin from './plugins/auth.js';
import rateLimitPlugin from './plugins/rate-limit.js';
import { healthRoutes } from './routes/v1/health.route.js';

/**
 * Fastify Application Factory (`buildApp`).
 * Separating app construction from `server.js` allows Vitest to run fast
 * in-memory HTTP tests via `app.inject()` without binding a network port.
 */
export async function buildApp(overrides = {}) {
  const config = overrides.config ?? loadEnv();

  const loggerOption =
    overrides.logger !== undefined ? overrides.logger : buildLoggerConfig(config);

  const app = Fastify({
    logger: loggerOption,
    trustProxy: true,
    requestIdHeader: 'x-request-id',
    logController: new Fastify.LogController({ requestIdLogLabel: 'requestId' }),
    genReqId: (req) => req.headers['x-request-id']?.toString().trim() || crypto.randomUUID(),
  });

  // Expose validated config across plugins and route handlers
  app.decorate('config', config);

  // Echo correlation ID on every response for end-to-end tracing
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Request-Id', request.id);
    return payload;
  });

  // Standardize error envelopes across validation, rate-limit, auth, and runtime failures
  app.setErrorHandler((error, request, reply) => {
    const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;

    if (statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled request error');
    } else {
      request.log.warn({ statusCode, message: error.message }, 'Client request error');
    }

    const message =
      statusCode >= 500 && config.NODE_ENV === 'production'
        ? 'Internal server error.'
        : error.message || 'Request failed.';

    return reply.code(statusCode).send({
      success: false,
      message,
      requestId: request.id,
    });
  });

  // Core plugins
  await app.register(sensible);
  await app.register(securityPlugin);
  await app.register(authPlugin);
  await app.register(rateLimitPlugin);

  // Public system routes
  await app.register(healthRoutes);

  return app;
}
