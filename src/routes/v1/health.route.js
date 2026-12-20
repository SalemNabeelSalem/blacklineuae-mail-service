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
}
