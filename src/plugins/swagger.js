// src/plugins/swagger.js

import crypto from 'node:crypto';
import fp from 'fastify-plugin';
import swagger from '@fastify/swagger';
import swaggerUi from '@fastify/swagger-ui';

import { sendEmailOpenApiRequestBody } from '../schemas/email.schema.js';

/**
 * Registers OpenAPI 3.0.3 spec generation (`@fastify/swagger`) and
 * interactive Swagger UI (`@fastify/swagger-ui`) at `/docs`.
 * Gated by `ENABLE_SWAGGER` so documentation can be disabled in production.
 *
 * NOTE: Must be registered BEFORE route plugins so `@fastify/swagger`'s
 * `onRoute` hook captures every endpoint into the generated spec.
 */
async function swaggerPlugin(fastify) {
  if (!fastify.config.ENABLE_SWAGGER) {
    fastify.log.info('Swagger UI disabled (ENABLE_SWAGGER=false)');
    return;
  }

  /**
    // Optional HTTP Basic Auth for `/docs` and `/docs/*` when both env vars are set
    const { SWAGGER_USER, SWAGGER_PASS } = fastify.config;
  
    if (SWAGGER_USER && SWAGGER_PASS) {
      const expected = Buffer.from(`${SWAGGER_USER}:${SWAGGER_PASS}`);
  
      fastify.addHook('onRequest', async (request, reply) => {
        const path = request.url.split('?')[0];
        if (path !== '/docs' && !path.startsWith('/docs/')) return;
  
        const header = request.headers.authorization || '';
        const provided = header.startsWith('Basic ')
          ? Buffer.from(header.slice(6), 'base64')
          : null;
  
        const valid =
          provided !== null &&
          provided.length === expected.length &&
          crypto.timingSafeEqual(provided, expected);
  
        if (!valid) {
          reply.header('WWW-Authenticate', 'Basic realm="API Docs"');
          return reply.code(401).send({
            success: false,
            message: 'Authentication required.',
            requestId: request.id,
          });
        }
      });
    }
  */

  // Strip any trailing slash; fall back to local address when PUBLIC_URL is unset
  const serverUrl = (
    fastify.config.PUBLIC_URL || `http://127.0.0.1:${fastify.config.PORT}`
  ).replace(/\/+$/, '');
  const serverDescription =
    fastify.config.NODE_ENV === 'production' ? 'Production Server' : 'Local Development Server';

  await fastify.register(swagger, {
    openapi: {
      openapi: '3.0.3',
      info: {
        title: 'Blackline UAE Mail Service API',
        description:
          'Multi-site transactional email bridge microservice powered by FastifyJS & Nodemailer SMTP.',
        version: 'v1.0.0',
      },
      servers: [
        {
          url: serverUrl,
          description: serverDescription,
        },
      ],
      tags: [
        { name: 'System', description: 'Liveness and SMTP readiness probes' },
        { name: 'Email', description: 'Authenticated transactional email dispatch' },
      ],
      components: {
        // Enables the "Authorize" button in Swagger UI to send `x-bridge-key` on protected calls
        securitySchemes: {
          ApiKeyAuth: {
            type: 'apiKey',
            in: 'header',
            name: 'x-bridge-key',
            description: 'Per-site API bridge key configured via BRIDGE_CLIENTS_JSON',
          },
        },
      },
    },
    // Inject dual JSON + multipart requestBody purely into the OpenAPI document
    // without attaching a rigid AJV body schema that would reject multipart streams.
    transformObject({ openapiObject }) {
      const sendOp = openapiObject.paths?.['/api/v1/send']?.post;
      if (sendOp) {
        sendOp.requestBody = sendEmailOpenApiRequestBody;
      }
      return openapiObject;
    },
  });

  await fastify.register(swaggerUi, {
    routePrefix: '/docs',
    theme: {
      title: 'Blackline UAE Mail Service API',
      css: [
        {
          filename: 'custom.css',
          content: `
            /* Hides the Explore bar in the topbar (keeps the theme toggle icon) */
            .swagger-ui .topbar .download-url-wrapper { display: none !important; }
            /* Hides the /docs/json link under the API title */
            .swagger-ui .info .link { display: none !important; }
          `,
        },
      ],
    },
    uiConfig: {
      docExpansion: 'list', // Show endpoint summaries expanded without opening every body by default
      deepLinking: true, // Allow direct links to specific tags/operations via URL hash
    },
    // CSP is disabled globally in `plugins/security.js` for Swagger UI assets
    staticCSP: false,
  });
}

// Wrap with fastify-plugin so Swagger's `onRoute` hook captures routes in the parent scope
export default fp(swaggerPlugin, {
  name: 'swagger-plugin',
});
