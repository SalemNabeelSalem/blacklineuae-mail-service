// src/plugins/security.js

import fp from 'fastify-plugin';
import helmet from '@fastify/helmet';

/**
 * Registers HTTP security headers (`@fastify/helmet`) and enforces HTTPS
 * in production (skipping internal container liveness/readiness probes).
 */
async function securityPlugin(fastify) {
  await fastify.register(helmet, {
    xFrameOptions: { action: 'deny' }, // Block iframe embedding (clickjacking protection)
    xContentTypeOptions: true, // Prevent MIME-type sniffing (X-Content-Type-Options: nosniff)
    contentSecurityPolicy: false, // Disabled so Swagger UI (/docs) assets load cleanly in E1.4
  });

  // Reject plain HTTP traffic in production, except internal health/readiness probes.
  // Relies on `trustProxy: true` in `app.js` so `request.protocol` reflects `X-Forwarded-Proto`.
  fastify.addHook('onRequest', async (request, reply) => {
    // Strip query string so e.g. `/health?verbose=1` still matches the probe check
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

// Wrap with fastify-plugin so security headers and hooks apply to the parent scope
export default fp(securityPlugin, {
  name: 'security-plugin',
});
