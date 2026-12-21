// tests/send-email.test.js

import { describe, it, expect, afterEach, vi } from 'vitest';
import { loadEnv } from '../src/config/env.js';
import { buildApp } from '../src/app.js';
import { MAX_ATTACHMENT_BYTES } from '../src/utils/file-validator.js';

// Test bridge client fixture with a single-recipient allowlist
const CLIENTS_JSON = JSON.stringify({
  'blackline-key-123456': {
    appId: 'blacklineuae',
    brandName: 'Black Line UAE',
    fromEmail: 'info@blacklineuae.com',
    fromName: 'Black Line UAE',
    accentColor: '#84754e',
    allowedRecipients: ['info@blacklineuae.com'],
  },
});

/**
 * Builds a raw `multipart/form-data` payload buffer and matching Content-Type header
 * for in-memory `app.inject()` tests.
 */
function buildMultipartBody({ fields = {}, file } = {}) {
  const boundary = '----VitestBoundary12345'; // boundary for multipart/form-data
  const chunks = [];

  for (const [key, value] of Object.entries(fields)) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="${key}"\r\n\r\n${value}\r\n`
      )
    );
  }

  if (file) {
    chunks.push(
      Buffer.from(
        `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.filename}"\r\nContent-Type: ${file.contentType}\r\n\r\n`
      )
    );
    chunks.push(file.buffer);
    chunks.push(Buffer.from('\r\n'));
  }

  chunks.push(Buffer.from(`--${boundary}--\r\n`));

  return {
    body: Buffer.concat(chunks),
    contentType: `multipart/form-data; boundary=${boundary}`,
  };
}

describe('POST /api/v1/send', () => {
  const apps = [];

  // Close every Fastify instance created during a test to avoid leaked hooks/handles
  afterEach(async () => {
    while (apps.length) {
      await apps.pop().close();
    }
  });

  // Creates an isolated Fastify app with a mocked SMTP transporter and test env config
  async function setupApp({ sendMailImpl, envOverrides = {} } = {}) {
    const sendMail = vi.fn(
      sendMailImpl || (async () => ({ messageId: '<msg-123@blacklineuae.com>', accepted: ['info@blacklineuae.com'] }))
    );

    const close = vi.fn();
    const transporter = {
      sendMail,
      verify: vi.fn(async () => true),
      close,
    };

    const app = await buildApp({
      config: loadEnv({
        NODE_ENV: 'test',
        RATE_LIMIT_MAX: '20',
        RATE_LIMIT_WINDOW_MS: '60000',
        BRIDGE_CLIENTS_JSON: CLIENTS_JSON,
        ...envOverrides,
      }),
      logger: false,
      transporter,
    });

    apps.push(app);
    return { app, sendMail, close };
  }

  it('returns 403 when X-Bridge-Key is missing or invalid', async () => {
    const { app, sendMail } = await setupApp();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      payload: {
        to: 'info@blacklineuae.com',
        subject: 'Test',
        html: '<p>Hello</p>',
      },
    });

    expect(res.statusCode).toBe(403);
    expect(res.json().message).toBe('Unauthorized key.');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('dispatches JSON email and strips CRLF in subject', async () => {
    const { app, sendMail } = await setupApp();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: {
        'x-bridge-key': 'blackline-key-123456',
        'x-request-id': 'trace-json-1',
      },
      payload: {
        to: 'info@blacklineuae.com',
        replyTo: 'buyer@company.com',
        subject: 'Commercial RFQ\r\nBcc: evil@attacker.com',
        html: '<p>Quote items</p>',
        clientIp: '198.51.100.2',
      },
    });

    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      success: true,
      message: 'Message sent successfully.',
      messageId: '<msg-123@blacklineuae.com>',
      requestId: 'trace-json-1',
    });

    // Verify CR/LF was flattened into a space and correlation ID was echoed back
    expect(sendMail).toHaveBeenCalledTimes(1);
    const mailArg = sendMail.mock.calls[0][0];
    expect(mailArg.subject).toBe('Commercial RFQ Bcc: evil@attacker.com');
    expect(mailArg.replyTo).toBe('buyer@company.com');
    expect(mailArg.from).toBe('"Black Line UAE" <info@blacklineuae.com>');
  });

  it('dispatches multipart/form-data email with valid PDF attachment (FormData compatibility)', async () => {
    const { app, sendMail } = await setupApp();

    const { body, contentType } = buildMultipartBody({
      fields: {
        to: 'info@blacklineuae.com',
        replyTo: 'client@example.com',
        subject: 'Contact Form Submission',
        clientIp: '198.51.100.5',
        html: '<p>Hello from contact form</p>',
      },
      file: {
        filename: '../my quote?.pdf',
        contentType: 'application/pdf',
        buffer: Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj'),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: {
        'x-bridge-key': 'blackline-key-123456',
        'content-type': contentType,
      },
      payload: body,
    });

    expect(res.statusCode).toBe(200);
    expect(sendMail).toHaveBeenCalledTimes(1); // ensure mail was sent

    // Verify attachment filename traversal/special chars were sanitized and MIME was verified
    const mailArg = sendMail.mock.calls[0][0];
    expect(mailArg.attachments).toHaveLength(1);
    expect(mailArg.attachments[0].filename).toBe('my_quote_.pdf');
    expect(mailArg.attachments[0].contentType).toBe('application/pdf');
  });

  it('rejects spoofed attachment binary with 400', async () => {
    const { app, sendMail } = await setupApp();

    const { body, contentType } = buildMultipartBody({
      fields: {
        to: 'info@blacklineuae.com',
        subject: 'Spoofed upload',
        message: 'Check attachment',
      },
      file: {
        filename: 'legit.pdf',
        contentType: 'application/pdf',
        // Windows executable header disguised with `.pdf` extension and Content-Type
        buffer: Buffer.from('MZ\x90\x00not-a-pdf'),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: {
        'x-bridge-key': 'blackline-key-123456',
        'content-type': contentType,
      },
      payload: body,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('Invalid file format.');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rejects disallowed recipient with 403 when allowedRecipients is configured', async () => {
    const { app, sendMail } = await setupApp();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload: {
        to: 'unauthorized@external.com',
        subject: 'Relay attempt',
        message: 'Test',
      },
    });

    expect(res.statusCode).toBe(403);
    expect(sendMail).not.toHaveBeenCalled(); // ensure mail was not sent
  });

  it('returns 502 when SMTP transport fails', async () => {
    const { app } = await setupApp({
      sendMailImpl: async () => { // mock SMTP failure
        throw new Error('ECONNREFUSED smtp'); // mock error
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload: {
        to: 'info@blacklineuae.com',
        subject: 'Will fail',
        message: 'Test',
      },
    });

    // In `test` env (unlike `production`), the wrapped 502 message is exposed in the response
    expect(res.statusCode).toBe(502);
    expect(res.json().success).toBe(false);
    expect(res.json().message).toBe('Server failed to dispatch email.');
  });

  it('returns 400 when required fields (to, subject, or body) are missing', async () => {
    const { app, sendMail } = await setupApp();

    const payloads = [
      { subject: 'Missing recipient', message: 'Hello' },
      { to: 'info@blacklineuae.com', message: 'Missing subject' },
      { to: 'info@blacklineuae.com', subject: 'Missing body' },
      { to: 'info@blacklineuae.com', subject: 'Whitespace body', html: '   ' },
    ];

    for (const payload of payloads) {
      const res = await app.inject({
        method: 'POST',
        url: '/api/v1/send',
        headers: { 'x-bridge-key': 'blackline-key-123456' },
        payload,
      });

      expect(res.statusCode).toBe(400);
      expect(res.json().success).toBe(false);
    }

    expect(sendMail).not.toHaveBeenCalled();
  });

  it('rejects oversized multipart attachment (> 5 MB) with 400', async () => {
    const { app, sendMail } = await setupApp();

    const { body, contentType } = buildMultipartBody({
      fields: {
        to: 'info@blacklineuae.com',
        subject: 'Too big',
        message: 'Oversized file test',
      },
      file: {
        filename: 'huge.pdf',
        contentType: 'application/pdf',
        buffer: Buffer.concat([
          Buffer.from('%PDF-1.4\n'),
          Buffer.alloc(MAX_ATTACHMENT_BYTES + 1024, 0x41),
        ]),
      },
    });

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: {
        'x-bridge-key': 'blackline-key-123456',
        'content-type': contentType,
      },
      payload: body,
    });

    expect(res.statusCode).toBe(400);
    expect(res.json().message).toBe('File size exceeds limit.');
    expect(sendMail).not.toHaveBeenCalled();
  });

  it('enforces 429 rate limit directly on POST /api/v1/send using JSON clientIp', async () => {
    const { app, sendMail } = await setupApp({
      envOverrides: { RATE_LIMIT_MAX: '2' },
    });

    const payload = {
      to: 'info@blacklineuae.com',
      subject: 'Rate limit test',
      message: 'Hello',
      clientIp: '198.51.100.77',
    };

    const r1 = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload,
    });
    const r2 = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload,
    });
    const r3 = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload,
    });

    expect(r1.statusCode).toBe(200);
    expect(r2.statusCode).toBe(200);
    expect(r3.statusCode).toBe(429);
    expect(r3.json()).toMatchObject({
      success: false,
      message: 'Rate limit exceeded.',
    });
    expect(sendMail).toHaveBeenCalledTimes(2);
  });

  it('escapes HTML tags inside plain-text `message` field end-to-end', async () => {
    const { app, sendMail } = await setupApp();

    const res = await app.inject({
      method: 'POST',
      url: '/api/v1/send',
      headers: { 'x-bridge-key': 'blackline-key-123456' },
      payload: {
        to: 'info@blacklineuae.com',
        subject: 'XSS test',
        message: 'Price < 10 AED\n<script>alert(1)</script>',
      },
    });

    expect(res.statusCode).toBe(200);
    const renderedHtml = sendMail.mock.calls[0][0].html;
    expect(renderedHtml).toContain('Price &lt; 10 AED<br>&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('closes SMTP transporter pool when Fastify shuts down', async () => {
    const { app, close } = await setupApp();
    apps.pop(); // remove from afterEach so we control close explicitly
    await app.close();
    expect(close).toHaveBeenCalledTimes(1);
  });
});
