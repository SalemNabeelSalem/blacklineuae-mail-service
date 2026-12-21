// src/routes/v1/health.route.js

/**
 * Fastify plugin registering liveness endpoints.
 * In Fastify, every route group is just an async plugin function receiving `(fastify, opts)`.
 * Mounted at root (no prefix) in `app.js` so `/health` matches the HTTPS probe bypass in `plugins/security.js`.
 */
export async function healthRoutes(fastify) {
  // Intentionally unauthenticated and unthrottled so orchestrators/load balancers can probe freely
  fastify.get(
    '/health',
    {
      // OpenAPI documentation and Fastify response serialization schema
      schema: {
        summary: 'Health check endpoint',
        description: 'Basic liveness probe for container orchestration',
        tags: ['System'],
        response: {
          200: {
            type: 'object',
            properties: {
              success: { type: 'boolean' },
              status: { type: 'string' },
              service: { type: 'string' },
              uptime: { type: 'number' },
            },
          },
        },
      },
    },
    // Lightweight liveness response (does not check SMTP connectivity)
    async () => {
      return {
        success: true,
        status: 'ok',
        service: 'blacklineuae-mail-service',
        uptime: Math.floor(process.uptime()), // whole seconds since process start
      };
    }
  );

  // Readiness probe: verifies active SMTP connectivity via Nodemailer `verify()`.
  // Intentionally unauthenticated and matched by the `/ready` HTTPS probe bypass in `plugins/security.js`.
  fastify.get(
    '/ready',
    {
      // OpenAPI documentation and Fastify response serialization schemas (200 ready / 503 not ready)
      schema: {
        summary: 'SMTP readiness check',
        description: 'Readiness probe checking SMTP gateway connectivity',
        tags: ['System'],
        response: {
          200: {
            description: 'Service is ready and SMTP connection succeeded',
            type: 'object',
            properties: {
              success: { type: 'boolean', example: true },
              status: { type: 'string', example: 'ready' },
              service: { type: 'string', example: 'blacklineuae-mail-service' },
              smtp: { type: 'string', example: 'connected' },
              requestId: { type: 'string' },
            },
          },
          503: {
            description: 'SMTP gateway is unreachable',
            type: 'object',
            properties: {
              success: { type: 'boolean', example: false },
              status: { type: 'string', example: 'not_ready' },
              service: { type: 'string', example: 'blacklineuae-mail-service' },
              smtp: { type: 'string', example: 'unreachable' },
              message: { type: 'string', example: 'SMTP gateway unavailable.' },
              requestId: { type: 'string' },
            },
          },
        },
      },
    },
    async (request, reply) => {
      try {
        await fastify.mailer.verifyConnection();

        return {
          success: true,
          status: 'ready',
          service: 'blacklineuae-mail-service',
          smtp: 'connected',
          requestId: request.id,
        };
      } catch (error) {
        // Log full SMTP failure for tracing via `requestId`; return 503 so load balancers stop routing traffic
        request.log.error({ err: error }, 'SMTP readiness check failed');

        return reply.code(503).send({
          success: false,
          status: 'not_ready',
          service: 'blacklineuae-mail-service',
          smtp: 'unreachable',
          // Safe generic message to avoid exposing internal SMTP host/credential details
          message: 'SMTP gateway unavailable.',
          requestId: request.id,
        });
      }
    }
  );
}
