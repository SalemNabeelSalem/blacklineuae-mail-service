// src/services/mailer.service.js

import nodemailer from 'nodemailer';
import { renderEmailTemplate } from './template.service.js';
import { stripHeaderBreaks } from '../utils/sanitize.js';

/**
 * Creates a Nodemailer SMTP transporter from validated runtime configuration.
 */
export function createSmtpTransporter(config) {
  return nodemailer.createTransport({
    host: config.SMTP_HOST,
    port: config.SMTP_PORT,
    secure: config.SMTP_SECURE,
    // Omit auth when SMTP_USER is empty (e.g., local or IP-allowlisted relays)
    auth: config.SMTP_USER
      ? {
        user: config.SMTP_USER,
        pass: config.SMTP_PASS,
      }
      : undefined,
  });
}

/**
 * Creates the mail delivery service bound to a Nodemailer transporter.
 */
export function createMailerService(transporter) {
  return {
    /** Verifies SMTP server reachability and credentials. */
    async verifyConnection() {
      return await transporter.verify();
    },

    /**
     * Validates recipient permissions, sanitizes headers, renders the branded HTML template,
     * and dispatches the email through SMTP.
     */
    async send({ bridgeClient, to, replyTo, subject, body, isHtml, attachment }) {
      const normalizedTo = String(to).trim();

      // Enforce per-client recipient allowlist when configured; empty/unset allows any recipient
      if (
        Array.isArray(bridgeClient.allowedRecipients) &&
        bridgeClient.allowedRecipients.length > 0
      ) {
        const allowedSet = new Set(
          bridgeClient.allowedRecipients.map((addr) => addr.toLowerCase())
        );

        // Case-insensitive lookup: reject disallowed recipients with 403 Forbidden
        if (!allowedSet.has(normalizedTo.toLowerCase())) {
          const err = new Error('Recipient is not allowed for this client key.');
          err.statusCode = 403;
          throw err;
        }
      }

      // Prevent SMTP header injection by stripping CR/LF from header fields
      const safeSubject = stripHeaderBreaks(subject);
      const safeReplyTo = replyTo ? stripHeaderBreaks(replyTo) : undefined;
      const safeFromName = stripHeaderBreaks(bridgeClient.fromName);

      // Render responsive HTML body using the authenticated client's branding
      const html = renderEmailTemplate({
        title: safeSubject,
        body,
        isHtml,
        replyTo: safeReplyTo,
        brandName: bridgeClient.brandName,
        accentColor: bridgeClient.accentColor,
        footerText: bridgeClient.footerText,
      });

      const mailOptions = {
        from: `"${safeFromName}" <${bridgeClient.fromEmail}>`,
        to: normalizedTo,
        subject: safeSubject,
        html,
        // Only attach optional headers/files when present so Nodemailer doesn't emit empty fields
        ...(safeReplyTo ? { replyTo: safeReplyTo } : {}),
        ...(attachment
          ? {
            attachments: [
              {
                filename: attachment.filename,
                content: attachment.buffer,
                contentType: attachment.mimeType,
              },
            ],
          }
          : {}),
      };

      try {
        const info = await transporter.sendMail(mailOptions);
        return {
          messageId: info.messageId || null,
          accepted: info.accepted || [],
        };
      } catch (smtpError) {
        // Return a generic 502 to callers while keeping `cause` for internal error logs
        const err = new Error('Server failed to dispatch email.');
        err.statusCode = 502;
        err.cause = smtpError;
        throw err;
      }
    },
  };
}
