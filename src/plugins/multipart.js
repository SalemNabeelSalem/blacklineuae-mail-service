// src/plugins/multipart.js

import fp from 'fastify-plugin';
import multipart from '@fastify/multipart';
import { MAX_ATTACHMENT_BYTES } from '../utils/file-validator.js';

/**
 * Registers `@fastify/multipart` for streaming `multipart/form-data` uploads.
 * Shares `MAX_ATTACHMENT_BYTES` with `utils/file-validator.js` so streaming and validation limits stay aligned.
 */
async function multipartPlugin(fastify) {
  await fastify.register(multipart, {
    // Let the route/validator detect truncated streams and return a uniform 400 error
    throwFileSizeLimit: false,
    limits: {
      fileSize: MAX_ATTACHMENT_BYTES, // 5 MB cap per uploaded file
      files: 1, // Single attachment per request
      fields: 25, // Cap non-file form fields to prevent field flooding
      fieldSize: 512 * 1024, // 512 KB max per text/HTML field
    },
  });
}

// Wrap with fastify-plugin so multipart parsers/helpers are shared with the parent scope
export default fp(multipartPlugin, {
  name: 'multipart-plugin',
});
