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
 * Shared JSON Schema for standardized error responses across API routes.
 */
export const errorResponseJsonSchema = {
  type: 'object',
  properties: {
    success: { type: 'boolean', example: false },
    message: { type: 'string' },
    requestId: { type: 'string' },
  },
};

/**
 * OpenAPI 3.0.3 requestBody describing BOTH `application/json` and `multipart/form-data`
 * payloads for `POST /api/v1/send`. Applied inside `plugins/swagger.js` via
 * `transformObject` so it documents Swagger UI without triggering Fastify AJV body
 * validation on multipart streams.
 */
export const sendEmailOpenApiRequestBody = {
  required: true,
  content: {
    'application/json': {
      schema: {
        type: 'object',
        required: ['to', 'subject'],
        properties: {
          to: { type: 'string', format: 'email', example: 'info@blacklineuae.com' },
          replyTo: { type: 'string', format: 'email', example: 'buyer@example.com' },
          subject: { type: 'string', maxLength: 250, example: 'Commercial Inquiry' },
          html: { type: 'string', description: 'HTML email body (preferred when present)' },
          message: { type: 'string', description: 'Plain-text fallback body (escaped)' },
          text: { type: 'string', description: 'Plain-text fallback body (escaped)' },
          name: { type: 'string', description: 'Optional sender name metadata' },
          email: { type: 'string', format: 'email', description: 'Optional sender email metadata' },
          clientIp: { type: 'string', description: 'Optional end-user IP for per-IP rate limiting' },
        },
      },
    },
    'multipart/form-data': {
      schema: {
        type: 'object',
        required: ['to', 'subject'],
        properties: {
          to: { type: 'string', format: 'email', example: 'info@blacklineuae.com' },
          replyTo: { type: 'string', format: 'email', example: 'buyer@example.com' },
          subject: { type: 'string', maxLength: 250, example: 'Contact Form Submission' },
          html: { type: 'string', description: 'HTML email body' },
          message: { type: 'string', description: 'Plain-text fallback body (escaped)' },
          text: { type: 'string', description: 'Plain-text fallback body (escaped)' },
          clientIp: { type: 'string', description: 'Optional end-user IP for per-IP rate limiting' },
          file: {
            type: 'string',
            format: 'binary',
            description: 'Optional attachment (PDF, DOC, DOCX, JPG, PNG, WebP — max 5 MB)',
          },
        },
      },
    },
  },
};

/**
 * Fastify/OpenAPI schema for request headers, security, and JSON responses.
 * (Body validation is handled separately by `sendEmailPayloadSchema`.)
 */
export const sendEmailResponseSchema = {
  security: [{ ApiKeyAuth: [] }],
  headers: {
    type: 'object',
    properties: {
      'x-client-ip': { type: 'string', description: 'Optional caller IP for rate limiting' },
      'x-request-id': { type: 'string', description: 'Optional trace correlation ID' },
    },
  },
  response: {
    200: {
      description: 'Email dispatched successfully via SMTP',
      type: 'object',
      properties: {
        success: { type: 'boolean', example: true },
        message: { type: 'string', example: 'Message sent successfully.' },
        // Nullable because some SMTP transports/mocks do not return a messageId
        messageId: { type: ['string', 'null'] },
        requestId: { type: 'string' },
      },
    },
    400: {
      description: 'Invalid payload, missing required fields, or disallowed/oversized attachment',
      ...errorResponseJsonSchema,
    },
    403: {
      description: 'Missing/invalid X-Bridge-Key or recipient not allowed for this client key',
      ...errorResponseJsonSchema,
    },
    429: {
      description: 'Rate limit exceeded',
      type: 'object',
      properties: {
        success: { type: 'boolean', example: false },
        message: { type: 'string', example: 'Rate limit exceeded.' },
        retryAfter: { type: 'number', description: 'Seconds until quota resets' },
        requestId: { type: 'string' },
      },
    },
    502: {
      description: 'SMTP gateway failed to dispatch email',
      ...errorResponseJsonSchema,
    },
  },
};
