// src/plugins/rate-limit.js

import net from 'node:net';
import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';

/**
 * Configures @fastify/rate-limit with `global: false` so routes opt in explicitly.
 * Runs in `preHandler` (after authentication) and scopes limits per app + client IP.
 */
async function rateLimitPlugin(fastify) {
  await fastify.register(rateLimit, {
    global: false,
    hook: 'preHandler',
    max: fastify.config.RATE_LIMIT_MAX,
    timeWindow: fastify.config.RATE_LIMIT_WINDOW_MS,
    keyGenerator(request) {
      const forwardedClientIp = request.headers['x-client-ip']?.toString().trim();
      const clientIp =
        forwardedClientIp && net.isIP(forwardedClientIp)
          ? forwardedClientIp
          : request.ip;
      const appId = request.bridgeClient?.appId || 'public';
      return `${appId}:${clientIp}`;
    },
    errorResponseBuilder(request, context) {
      return {
        statusCode: 429,
        success: false,
        message: 'Rate limit exceeded.',
        retryAfter: Math.ceil(context.ttl / 1000),
        requestId: request.id,
      };
    },
  });
}

export default fp(rateLimitPlugin, {
  name: 'rate-limit-plugin',
});
