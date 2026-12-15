// src/plugins/auth.js

import crypto from 'node:crypto'; // is used to hash the incoming API key and perform constant-time comparison.
import fp from 'fastify-plugin'; //  is a Fastify utility that allows you to wrap a plugin so it can safely share the parent server instance.

/**
 * Multi-site API key authentication plugin.
 * Compares X-Bridge-Key against configured client SHA-256 digests using
 * `crypto.timingSafeEqual` and attaches `request.bridgeClient`.
 */
async function authPlugin(fastify) {
  fastify.decorateRequest('bridgeClient', null);

  fastify.decorate('authenticateBridge', async function authenticateBridge(request, reply) {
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

    const incomingDigest = crypto.createHash('sha256').update(cleanKey).digest();

    let matchedClient = null;
    for (const entry of clients) {
      // Check every configured client without early break to avoid leaking key index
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

    request.bridgeClient = matchedClient;
    request.log = request.log.child({ appId: matchedClient.appId });
  });
}

export default fp(authPlugin, {
  name: 'auth-plugin',
});
