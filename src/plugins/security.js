// src/plugins/security.js

import fp from 'fastify-plugin';
import helmet from '@fastify/helmet';

/**
 * Registers HTTP security headers (@fastify/helmet) and enforces HTTPS
 * in production (skipping internal container liveness/readiness probes).
 */
async function securityPlugin(fastify) {
  await fastify.register(helmet, {
    xFrameOptions: { action: 'deny' }, // means site cannot be embedded in iframes from other sites
    xContentTypeOptions: true, // means browser should not try to guess the content type
    // Keep CSP disabled so Swagger UI (/docs) assets load cleanly in E1.4
    contentSecurityPolicy: false, // Content Security Policy disabled so Swagger UI (/docs) assets load cleanly in E1.4
  });

  fastify.addHook('onRequest', async (request, reply) => {
    const path = request.url.split('?')[0];
    const isProbe = path === '/health' || path === '/ready';

    if (
      fastify.config.NODE_ENV === 'production' &&
      !isProbe &&
      request.protocol !== 'https'
    ) {
      request.log.warn(
        { protocol: request.protocol, path },
        'Rejected non-HTTPS request in production'
      );

      return reply.code(405).send({
        success: false,
        message: 'HTTPS POST required.',
        requestId: request.id,
      });
    }
  });
}

export default fp(securityPlugin, {
  name: 'security-plugin',
});
