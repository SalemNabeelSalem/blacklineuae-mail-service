// src/schemas/email.schema.js

import { z } from 'zod';
import { isValidEmail } from '../utils/sanitize.js';

/**
 * Validates and normalizes incoming email payloads (from JSON or multipart forms)
 * into a consistent `{ to, replyTo, subject, body, isHtml }` shape.
 */
export const sendEmailPayloadSchema = z
  .object({
    // Required recipient address; `isValidEmail` blocks malformed addresses and CR/LF header breaks
    to: z
      .string({ required_error: 'Missing [to] required parameters.' })
      .trim()
      .refine(isValidEmail, 'Invalid recipient [to] email address.'),
    // Allow omitted or empty string (common in HTML forms), validating format only when non-empty
    replyTo: z
      .string()
      .trim()
      .optional()
      .or(z.literal(''))
      .refine((v) => !v || isValidEmail(v), 'Invalid [replyTo] email address.'),
    subject: z
      .string({ required_error: 'Missing [subject] required parameters.' })
      .trim()
      .min(1, 'Missing [subject] required parameters.')
      .max(250, 'Subject cannot exceed 250 characters.'),
    // Clients may send the email body under any of these three field names
    html: z.string().optional(),
    message: z.string().optional(),
    text: z.string().optional(),
    // Optional caller/form metadata; `clientIp` is also read by `plugins/rate-limit.js` for per-IP buckets
    name: z.string().trim().optional(),
    email: z.string().trim().optional(),
    clientIp: z.string().trim().optional(),
  })
  // Collapse `html` / `message` / `text` into a single `body` + `isHtml` flag for the mailer
  .transform((data) => {
    // Priority order: `html` -> `message` -> `text` -> empty string
    const body = data.html || data.message || data.text || '';
    return {
      ...data, // keeps all the other validated fields (to, subject, name, email, etc)
      body: body.trim(),
      // Treat as HTML only when `html` contains non-whitespace characters
      isHtml: Boolean(data.html && data.html.trim()),
      // Normalize omitted `replyTo` to '' so downstream code always receives a string
      replyTo: data.replyTo || '',
    };
  })
  // Enforce that at least one body field had non-whitespace content after normalization
  .refine((data) => data.body.length > 0, {
    message: 'Missing [html, message, text] required parameters.',
    path: ['html'],
  });

/**
 * Fastify/OpenAPI schema for request headers and the 200 JSON response.
 * (Body validation is handled separately by `sendEmailPayloadSchema`.)
 */
export const sendEmailResponseSchema = {
  headers: {
    type: 'object',
    properties: {
      'x-bridge-key': { type: 'string', description: 'Per-site API bridge key' },
      'x-client-ip': { type: 'string', description: 'Optional caller IP for rate limiting' },
      'x-request-id': { type: 'string', description: 'Optional trace correlation ID' },
    },
  },
  response: {
    200: {
      type: 'object',
      properties: {
        success: { type: 'boolean' },
        message: { type: 'string' },
        // Nullable because some SMTP transports/mocks do not return a messageId
        messageId: { type: ['string', 'null'] },
        requestId: { type: 'string' },
      },
    },
  },
};
