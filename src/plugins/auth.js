// src/plugins/auth.js

import crypto from 'node:crypto';
import fp from 'fastify-plugin';

/**
 * Multi-site API key authentication plugin.
 * Validates incoming requests using a shared API key in the `X-Bridge-Key`
 * HTTP header against pre-computed client SHA-256 digests from `config/env.js`.
 */
async function authPlugin(fastify) {
  // Pre-declare request property so Fastify optimizes the request shape
  fastify.decorateRequest('bridgeClient', null);

  /**
   * Fastify hook that validates `X-Bridge-Key` and attaches the matched
   * client context to `request.bridgeClient` and `request.log`.
   */
  fastify.decorate('authenticateBridge', async function authenticateBridge(request, reply) {
    // Normalize header: handle repeated headers and strip accidental quotes/whitespace
    const rawHeader = request.headers['x-bridge-key'];
    const headerValue = Array.isArray(rawHeader) ? rawHeader[0] : rawHeader;
    const cleanKey = typeof headerValue === 'string'
      ? headerValue.replace(/["']/g, '').trim()
      : '';

    const clients = fastify.config.clients || [];

    if (!cleanKey || clients.length === 0) {
      request.log.warn({ ip: request.ip }, 'Rejected request: missing bridge key or no clients configured');
      return reply.code(403).send({
        success: false,
        message: 'Unauthorized key.',
        requestId: request.id,
      });
    }

    // Hash to a fixed 32-byte SHA-256 digest (required by crypto.timingSafeEqual)
    const incomingDigest = crypto.createHash('sha256').update(cleanKey).digest();

    let matchedClient = null;
    for (const entry of clients) {
      // Iterate all clients without an early break to avoid leaking key position via timing
      if (crypto.timingSafeEqual(incomingDigest, entry.digest)) {
        matchedClient = entry.client;
      }
    }

    if (!matchedClient) {
      request.log.warn({ ip: request.ip }, 'Rejected request: invalid X-Bridge-Key');
      return reply.code(403).send({
        success: false,
        message: 'Unauthorized key.',
        requestId: request.id,
      });
    }

    // Attach authenticated client metadata and scope request logs to its appId
    request.bridgeClient = matchedClient;
    request.log = request.log.child({ appId: matchedClient.appId });
  });
}

// Wrap with fastify-plugin so decorators are shared with the parent Fastify scope
export default fp(authPlugin, {
  name: 'auth-plugin',
});
