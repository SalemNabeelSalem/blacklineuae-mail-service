// src/plugins/rate-limit.js

import net from 'node:net';
import fp from 'fastify-plugin';
import rateLimit from '@fastify/rate-limit';

/**
 * Configures `@fastify/rate-limit` with opt-in per-route rate limiting.
 * Runs in `preHandler` (after auth and body parsing) and scopes limits per app + client IP.
 */
async function rateLimitPlugin(fastify) {
  await fastify.register(rateLimit, {
    global: false, // Routes opt in explicitly instead of applying globally
    hook: 'preHandler', // Run after authPlugin and body parsing so appId and body.clientIp are available
    max: fastify.config.RATE_LIMIT_MAX,
    timeWindow: fastify.config.RATE_LIMIT_WINDOW_MS,

    // Build a bucket key scoped to "<appId>:<clientIp>"
    keyGenerator(request) {
      // Prefer forwarded client IP from header or parsed body, falling back to socket IP if invalid/missing
      const candidateIp =
        request.headers['x-client-ip']?.toString().trim() ||
        (request.body && typeof request.body === 'object'
          ? request.body.clientIp?.toString().trim()
          : '');
      // Accept candidate only if it is a valid IPv4/IPv6 address; otherwise fall back to `request.ip`
      const clientIp = candidateIp && net.isIP(candidateIp) ? candidateIp : request.ip;
      // Scope bucket per authenticated client app (`public` if called without bridge auth)
      const appId = request.bridgeClient?.appId || 'public';
      return `${appId}:${clientIp}`;
    },

    // Format 429 Too Many Requests responses consistently with the rest of the API
    errorResponseBuilder(request, context) {
      return {
        statusCode: 429,
        success: false,
        message: 'Rate limit exceeded.',
        retryAfter: Math.ceil(context.ttl / 1000), // Round up remaining ms to whole seconds
        requestId: request.id,
      };
    },
  });
}

// Wrap with fastify-plugin so rate-limit configuration is shared with the parent scope
export default fp(rateLimitPlugin, {
  name: 'rate-limit-plugin',
});
