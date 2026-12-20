// src/utils/sanitize.js

import path from 'node:path';

/**
 * Removes CR/LF line breaks to prevent SMTP header injection in Subject, From, Reply-To.
 */
export function stripHeaderBreaks(value) {
  // Coerce null/undefined to '' and collapse runs of \r/\n into a single space
  // so untrusted input cannot break out onto a new SMTP header line (e.g. `Bcc:`).
  return String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Escapes HTML special characters to prevent markup/script injection in email templates.
 */
export function escapeHtml(value) {
  // Replace characters that can open tags or break out of quoted HTML attributes
  return String(value ?? '').replace(/[&<>"']/g, (ch) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[ch]);
}

/**
 * Strips directory components and unsafe characters from uploaded filenames
 * using a strict ASCII allowlist (`a-z`, `A-Z`, `0-9`, `.`, `_`, `-`).
 */
export function sanitizeFilename(filename) {
  // `path.basename` strips path traversal segments (e.g. `../../etc/passwd` -> `passwd`)
  const base = path.basename(String(filename ?? 'attachment'));
  // Replace whitespace, Unicode, and punctuation outside the allowlist with '_'
  const safe = base.replace(/[^a-zA-Z0-9._-]/g, '_');
  // Guard against empty results after stripping path components
  return safe || 'attachment';
}

/**
 * Validates email address format without allowing header break characters.
 */
export function isValidEmail(email) {
  if (typeof email !== 'string') return false;
  const trimmed = email.trim();
  // Reject empty strings and CR/LF to block SMTP header injection
  // CR - Carriage Return: move the cursor back to the start of the line
  // LF - Line Feed: move the cursor down to the next line
  if (!trimmed || /[\r\n]/.test(trimmed)) return false;
  // Require `local@domain.tld` with no whitespace or extra `@` symbols
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}
