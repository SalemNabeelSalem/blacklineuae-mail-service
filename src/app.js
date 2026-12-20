// src/app.js

import crypto from 'node:crypto';
import Fastify from 'fastify';
import sensible from '@fastify/sensible';

import { loadEnv } from './config/env.js';
import { buildLoggerConfig } from './config/logger.js';
import securityPlugin from './plugins/security.js';
import authPlugin from './plugins/auth.js';
import rateLimitPlugin from './plugins/rate-limit.js';
import multipartPlugin from './plugins/multipart.js';
import swaggerPlugin from './plugins/swagger.js';
import { createSmtpTransporter, createMailerService } from './services/mailer.service.js';
import { healthRoutes } from './routes/v1/health.route.js';
import { emailRoutes } from './routes/v1/email.route.js';

/**
 * Fastify Application Factory (`buildApp`).
 * Separating app construction from `server.js` allows Vitest to run fast
 * in-memory HTTP tests via `app.inject()` without binding a network port.
 */
export async function buildApp(overrides = {}) {
  const config = overrides.config ?? loadEnv();

  // Use `!== undefined` so tests can explicitly pass `logger: false` to silence output
  const loggerOption =
    overrides.logger !== undefined ? overrides.logger : buildLoggerConfig(config);

  const app = Fastify({
    logger: loggerOption,
    // Trust X-Forwarded-* headers behind reverse proxies so `request.ip` and `request.protocol` reflect the caller
    trustProxy: true,
    requestIdHeader: 'x-request-id',
    // Label log correlation IDs as `requestId` to match the JSON response field
    logController: new Fastify.LogController({ requestIdLogLabel: 'requestId' }),
    // Reuse caller-supplied `x-request-id` when present, otherwise generate a new UUID
    genReqId: (req) => req.headers['x-request-id']?.toString().trim() || crypto.randomUUID(),
  });

  // Allow tests to inject a mock Nodemailer transporter instead of opening real SMTP connections
  const transporter = overrides.transporter ?? createSmtpTransporter(config);
  const mailer = createMailerService(transporter);

  // Expose validated config and mailer service before plugin registration (plugins read `fastify.config`)
  app.decorate('config', config);
  app.decorate('mailer', mailer);

  // Close SMTP transporter pool cleanly on Fastify shutdown (guard for minimal test mocks)
  app.addHook('onClose', async () => {
    if (typeof transporter?.close === 'function') {
      transporter.close();
    }
  });

  // Echo correlation ID on every response for end-to-end tracing
  app.addHook('onSend', async (request, reply, payload) => {
    reply.header('X-Request-Id', request.id);
    return payload;
  });

  // Standardize error envelopes across validation, rate-limit, auth, and runtime failures
  app.setErrorHandler((error, request, reply) => {
    // Preserve explicit 4xx/5xx HTTP status codes (e.g. 400, 403, 429, 502); default unexpected errors to 500
    const statusCode = error.statusCode && error.statusCode >= 400 ? error.statusCode : 500;

    // Log full error details (stack + `cause`) for 5xx so production issues can be traced via `requestId`
    if (statusCode >= 500) {
      request.log.error({ err: error }, 'Unhandled request error');
    } else {
      request.log.warn({ statusCode, message: error.message }, 'Client request error');
    }

    // Mask internal 5xx error details in production; expose messages in dev/test and for 4xx client errors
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

  // Core plugins (order matters: auth runs before rate-limiting so bucket keys include `appId`)
  await app.register(sensible);
  await app.register(securityPlugin);
  await app.register(authPlugin);
  await app.register(rateLimitPlugin);
  await app.register(multipartPlugin);
  // Register Swagger BEFORE routes so its `onRoute` hook captures every endpoint
  await app.register(swaggerPlugin);

  // Public system routes (mounted at root so `/health` matches the HTTPS probe bypass in `security.js`)
  await app.register(healthRoutes);

  // Versioned email bridge routes (`/api/v1/send`)
  await app.register(emailRoutes, { prefix: '/api/v1' });

  return app;
}
