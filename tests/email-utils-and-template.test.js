// tests/email-utils-and-template.test.js

import { describe, it, expect } from 'vitest';
import {
  stripHeaderBreaks,
  escapeHtml,
  sanitizeFilename,
  isValidEmail,
} from '../src/utils/sanitize.js';
import {
  validateAttachment,
  MAX_ATTACHMENT_BYTES,
} from '../src/utils/file-validator.js';
import { renderEmailTemplate } from '../src/services/template.service.js';

// Unit tests for input/header/filename sanitization helpers
describe('sanitize utilities', () => {
  it('strips CR/LF line breaks to prevent SMTP header injection', () => {
    expect(stripHeaderBreaks('Hello\r\nBcc: evil@attacker.com\n')).toBe(
      'Hello Bcc: evil@attacker.com'
    );
  });

  it('escapes HTML special characters', () => {
    expect(escapeHtml('<script>alert("xss")</script>')).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
    );
  });

  it('sanitizes filenames and strips path traversal', () => {
    expect(sanitizeFilename('../../etc/passwd?name=test file.pdf')).toBe(
      'passwd_name_test_file.pdf'
    );
  });

  it('validates email syntax and rejects CRLF', () => {
    expect(isValidEmail('info@blacklineuae.com')).toBe(true);
    expect(isValidEmail('info@blacklineuae.com\r\nBcc:x@y.com')).toBe(false);
    expect(isValidEmail('not-an-email')).toBe(false);
  });
});

// Unit tests for binary magic-byte MIME verification and size limits
describe('file-validator magic-byte checks', () => {
  it('accepts valid PDF, PNG, JPEG, WebP, DOC, and DOCX binary signatures', async () => {
    // Minimal synthetic buffers carrying each allowed format's real magic-byte header
    const pdf = await validateAttachment({
      buffer: Buffer.from('%PDF-1.7\n1 0 obj\n<<>>\nendobj'),
      filename: 'quote.pdf',
    });
    expect(pdf?.mimeType).toBe('application/pdf');

    const png = await validateAttachment({
      buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0]),
      filename: 'logo.png',
    });
    expect(png?.mimeType).toBe('image/png');

    const jpg = await validateAttachment({
      buffer: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0]),
      filename: 'photo.jpg',
    });
    expect(jpg?.mimeType).toBe('image/jpeg');

    const webp = await validateAttachment({
      buffer: Buffer.from('RIFF\x24\x00\x00\x00WEBPVP8 '),
      filename: 'banner.webp',
    });
    expect(webp?.mimeType).toBe('image/webp');

    // Legacy .doc: OLE2/CFB header + `.doc` extension
    const doc = await validateAttachment({
      buffer: Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0, 0, 0, 0]),
      filename: 'rfq.doc',
    });
    expect(doc?.mimeType).toBe('application/msword');

    // Modern .docx: ZIP header (PK\x03\x04) + `word/` entry + `.docx` extension
    const docx = await validateAttachment({
      buffer: Buffer.concat([
        Buffer.from([0x50, 0x4b, 0x03, 0x04]),
        Buffer.from('word/document.xml'),
      ]),
      filename: 'rfq.docx',
    });
    expect(docx?.mimeType).toBe(
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    );
  });

  it('rejects spoofed executable renamed to .pdf', async () => {
    // `MZ` is the Windows PE/DOS executable header; must be rejected despite `.pdf` extension
    await expect(
      validateAttachment({
        buffer: Buffer.from('MZ\x90\x00fake-executable-payload'),
        filename: 'invoice.pdf',
      })
    ).rejects.toMatchObject({ statusCode: 400, message: 'Invalid file format.' });
  });

  it('rejects files exceeding MAX_ATTACHMENT_BYTES', async () => {
    // Boundary check: 1 byte over the 5 MB limit
    await expect(
      validateAttachment({
        buffer: Buffer.alloc(MAX_ATTACHMENT_BYTES + 1, 0x25),
        filename: 'huge.pdf',
      })
    ).rejects.toMatchObject({ statusCode: 400, message: 'File size exceeds limit.' });
  });

  it('rejects generic ZIP archive disguised as .docx (missing word/ entry)', async () => {
    await expect(
      validateAttachment({
        buffer: Buffer.concat([
          Buffer.from([0x50, 0x4b, 0x03, 0x04]),
          Buffer.from('payload/script.sh'),
        ]),
        filename: 'fake.docx',
      })
    ).rejects.toMatchObject({ statusCode: 400, message: 'Invalid file format.' });
  });

  it('returns null for empty attachment buffer', async () => {
    const result = await validateAttachment({
      buffer: Buffer.alloc(0),
      filename: 'empty.pdf',
    });
    expect(result).toBeNull();
  });
});

// Unit tests for branded HTML email rendering and escaping behavior
describe('template.service renderEmailTemplate', () => {
  it('escapes plain-text bodies and converts newlines to <br>', () => {
    // Explicit `isHtml: false` forces escaping even when the body contains `<script>` tags
    const html = renderEmailTemplate({
      title: 'Contact <Inquiry>',
      body: 'Line 1\n<script>bad</script>',
      isHtml: false,
      replyTo: 'buyer@example.com',
      brandName: 'Sister Brand',
      accentColor: '#123456',
    });

    expect(html).toContain('Contact &lt;Inquiry&gt;');
    expect(html).toContain('Line 1<br>&lt;script&gt;bad&lt;/script&gt;');
    expect(html).toContain('Sender Reply-To: buyer@example.com');
    expect(html).toContain('Sister Brand');
    expect(html).toContain('#123456');
  });

  it('preserves structured HTML bodies while escaping title and brand', () => {
    // Omit `isHtml` so the renderer infers HTML mode from `<` tags in the body
    const html = renderEmailTemplate({
      title: 'RFQ',
      body: '<h3>Commercial RFQ</h3><p>Item 1</p>',
      brandName: 'Black Line UAE',
    });

    expect(html).toContain('<h3>Commercial RFQ</h3><p>Item 1</p>');
    expect(html).toContain('Black Line UAE');
  });

  it('falls back to #0d0d0d when accentColor is not a valid hex color', () => {
    const html = renderEmailTemplate({
      title: 'Safe Color',
      body: 'Hello',
      accentColor: 'red; background:url(javascript:alert(1))',
    });

    expect(html).toContain('background-color:#0d0d0d;');
    expect(html).not.toContain('javascript:');
  });
});
