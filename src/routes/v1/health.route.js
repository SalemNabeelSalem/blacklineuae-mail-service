// src/routes/v1/health.route.js

/**
 * Fastify plugin registering liveness endpoints.
 * In Fastify, every route group is just an async plugin function receiving `(fastify, opts)`.
 */
export async function healthRoutes(fastify) {
  fastify.get(
    '/health',
    {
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
    async () => {
      return {
        success: true,
        status: 'ok',
        service: 'blackline-mail-service',
        uptime: Math.floor(process.uptime()), // uptime in seconds
      };
    }
  );
}
