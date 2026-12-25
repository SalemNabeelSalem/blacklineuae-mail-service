// src/routes/v1/email.route.js

import { sendEmailPayloadSchema, sendEmailResponseSchema } from '../../schemas/email.schema.js';
import { validateAttachment } from '../../utils/file-validator.js';

/**
 * Parses either `multipart/form-data` or `application/json` request bodies
 * into a unified `{ fields, attachment }` structure.
 */
async function extractSendRequest(request) {
  if (!request.isMultipart()) {
    return {
      // Guard against empty or non-object JSON bodies before Zod validation
      fields: request.body && typeof request.body === 'object' ? request.body : {},
      attachment: null,
    };
  }

  const fields = {};
  let attachment = null;

  for await (const part of request.parts()) {
    if (part.type === 'file') {
      const buffer = await part.toBuffer();
      // Validates size/magic bytes and throws a 400 error on invalid files;
      // only one attachment is supported (last valid file wins).
      const validated = await validateAttachment({
        buffer,
        filename: part.filename,
        truncated: part.file.truncated,
      });
      if (validated) {
        attachment = validated;
      }
    } else {
      // Coerce multipart field values to strings so they match the JSON Zod schema
      fields[part.fieldname] = typeof part.value === 'string' ? part.value : String(part.value ?? '');
    }
  }

  return { fields, attachment };
}

/**
 * Registers email dispatch routes under `/api/v1`.
 */
export async function emailRoutes(fastify) {
  fastify.post(
    '/send',
    {
      // Verify `X-Bridge-Key`, attach `request.bridgeClient`, and scope request logs to `appId`
      preHandler: [fastify.authenticateBridge],
      // Opt in to route-level rate limiting using the defaults configured in `plugins/rate-limit.js`
      config: {
        rateLimit: {},
      },
      // Body schema is omitted here because multipart/JSON bodies are unified and validated via Zod below
      schema: {
        summary: 'Send transactional email',
        description: 'Send a branded transactional email (JSON or multipart/form-data with optional attachment)',
        tags: ['Email'],
        ...sendEmailResponseSchema,
      },
    },
    async (request, reply) => {
      const { fields, attachment } = await extractSendRequest(request);

      const parsed = sendEmailPayloadSchema.safeParse(fields);

      if (!parsed.success) {
        // Return only the first validation issue to keep error responses concise for bridge clients
        const message = parsed.error.issues[0]?.message || 'Invalid or empty payload.';
        request.log.warn({ message }, 'Rejected invalid email payload');
        return reply.code(400).send({
          success: false,
          message,
          requestId: request.id,
        });
      }

      const { to, replyTo, subject, body, isHtml } = parsed.data;

      // Enforces `allowedRecipients` (403), sanitizes headers, renders template, and sends via SMTP (502 on failure)
      const result = await fastify.mailer.send({
        bridgeClient: request.bridgeClient,
        to,
        replyTo,
        subject,
        body,
        isHtml,
        attachment,
      });

      (request.log.success ?? request.log.info).call(
        request.log,
        {
          to,
          messageId: result.messageId,
          hasAttachment: Boolean(attachment),
          attachmentSize: attachment?.size || 0,
        },
        'Email dispatched successfully'
      );

      return {
        success: true,
        message: 'Message sent successfully.',
        messageId: result.messageId,
        requestId: request.id,
      };
    }
  );
}
