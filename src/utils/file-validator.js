// src/utils/file-validator.js

import path from 'node:path';
import { fileTypeFromBuffer } from 'file-type';
import { sanitizeFilename } from './sanitize.js';

// 5 MB hard cap per uploaded attachment (also shared with `plugins/multipart.js`)
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

// Permitted attachment MIME types (PDF, Word DOC/DOCX, and common web images)
export const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'image/jpeg',
  'image/png',
  'image/webp',
]);

// Magic byte headers for formats requiring manual/container inspection
const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]); // Legacy .doc (CFB)
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]); // PK\x03\x04 (.docx ZIP container)

/**
 * Inspects binary magic bytes (using `file-type` plus strict container checks for DOC/DOCX)
 * so spoofed file extensions or Content-Type headers are rejected.
 */
export async function detectVerifiedMime(buffer, originalFilename = '') {
  // Require at least 4 bytes to inspect any file header
  if (!buffer || buffer.length < 4) return null;

  const ext = path.extname(originalFilename).toLowerCase();
  const detected = await fileTypeFromBuffer(buffer);

  // Fast path: `file-type` directly matched an allowed format
  if (detected && ALLOWED_MIME_TYPES.has(detected.mime)) {
    return detected.mime;
  }

  // Legacy .doc uses a generic OLE2/CFB container (shared with .xls/.ppt), so require `.doc` extension
  if (
    (detected?.mime === 'application/x-cfb' ||
      (buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE2_MAGIC))) &&
    ext === '.doc'
  ) {
    return 'application/msword';
  }

  // .docx is a ZIP archive; require `.docx` extension and a `word/` entry so arbitrary ZIPs are rejected
  if (
    (detected?.mime === 'application/zip' ||
      (buffer.length >= 4 && buffer.subarray(0, 4).equals(ZIP_MAGIC))) &&
    ext === '.docx' &&
    buffer.includes(Buffer.from('word/'))
  ) {
    return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  }

  // Fallback header checks for minimal/synthetic buffers that `file-type` may not classify
  if (buffer.length >= 5 && buffer.subarray(0, 5).toString('ascii') === '%PDF-') {
    return 'application/pdf';
  }
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(PNG_MAGIC)) {
    return 'image/png';
  }
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return 'image/jpeg';
  }
  // WebP uses a RIFF container: bytes 0-3 = "RIFF", bytes 4-7 = file size, bytes 8-11 = "WEBP"
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'image/webp';
  }

  return null;
}

/**
 * Validates size, binary signature, and sanitizes filename for an uploaded attachment.
 * Returns `null` for empty buffers; throws an Error with `.statusCode = 400` on invalid attachments.
 */
export async function validateAttachment({ buffer, filename = 'attachment', truncated = false }) {
  // Reject if multipart stream was truncated at the limit or buffer exceeds 5 MB
  if (truncated || (buffer && buffer.length > MAX_ATTACHMENT_BYTES)) {
    const err = new Error('File size exceeds limit.');
    err.statusCode = 400;
    throw err;
  }

  // Treat empty file inputs (0 bytes) as no attachment
  if (!buffer || buffer.length === 0) {
    return null;
  }

  const verifiedMime = await detectVerifiedMime(buffer, filename);

  if (!verifiedMime) {
    const err = new Error('Invalid file format.');
    err.statusCode = 400;
    throw err;
  }

  // Return sanitized metadata + verified MIME type for Nodemailer
  return {
    filename: sanitizeFilename(filename),
    mimeType: verifiedMime,
    buffer,
    size: buffer.length,
  };
}
