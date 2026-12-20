// src/services/template.service.js

import { escapeHtml } from '../utils/sanitize.js';

// Allow only 3- or 6-digit hex colors to prevent CSS injection via `accentColor`
const HEX_COLOR_RE = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/**
 * Wraps email body content in a responsive corporate HTML wrapper branded per bridge client.
 * Plain-text bodies (containing no `<`) are HTML-escaped with line breaks converted to `<br>`.
 */
export function renderEmailTemplate({
  title,
  body,
  isHtml,
  replyTo = '',
  brandName = 'BLACKLINE UAE',
  accentColor = '#0d0d0d',
  footerText,
}) {
  const rawBody = String(body ?? '');
  // Honor explicit `isHtml` flag when provided; otherwise infer HTML from `<` characters
  const treatAsHtml = isHtml !== undefined ? Boolean(isHtml) : rawBody.includes('<');
  // Escape plain text and convert line breaks to <br>; pass trusted/declared HTML bodies through as-is
  const formattedBody = !treatAsHtml
    ? escapeHtml(rawBody).replace(/\r?\n/g, '<br>')
    : rawBody;

  // Escape all interpolated metadata and fall back to default accent if hex check fails
  const safeTitle = escapeHtml(title);
  const safeBrand = escapeHtml(brandName);
  const safeAccent = HEX_COLOR_RE.test(accentColor) ? accentColor : '#0d0d0d';
  const safeFooter = escapeHtml(
    footerText || `This message was routed through ${brandName} Mail Service.`
  );
  const safeReplyTo = replyTo ? escapeHtml(replyTo) : '';

  // Omit the Reply-To footnote when no reply address was provided
  const replyInfo = safeReplyTo
    ? `<p style="margin-top:20px; font-size:12px; color:#888888;">Sender Reply-To: ${safeReplyTo}</p>`
    : '';

  const year = new Date().getFullYear();

  // Use table layout and inline styles for consistent rendering across email clients
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${safeTitle}</title>
</head>
<body style="margin:0; padding:0; background-color:#f4f6f8; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;">
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color:#f4f6f8; padding:40px 10px;">
    <tr>
      <td align="center">
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="max-width:600px; background-color:#ffffff; border-radius:8px; overflow:hidden; box-shadow:0 4px 12px rgba(0,0,0,0.05);">
          <tr>
            <td style="background-color:${safeAccent}; padding:25px 30px;">
              <h1 style="color:#ffffff; margin:0; font-size:20px; font-weight:600;">${safeBrand}</h1>
            </td>
          </tr>
          <tr>
            <td style="padding:30px; font-size:15px; line-height:1.6; color:#333333;">
              <h2 style="margin:0 0 20px 0; color:#111111; font-size:18px; border-bottom:2px solid #f0f0f0; padding-bottom:10px;">${safeTitle}</h2>
              <div style="color:#444444;">${formattedBody}</div>
              ${replyInfo}
            </td>
          </tr>
          <tr>
            <td style="background-color:#fafafa; padding:20px 30px; text-align:center; border-top:1px solid #eeeeee; font-size:12px; color:#888888;">
              <p style="margin:0;">${safeFooter}</p>
              <p style="margin:5px 0 0 0;">&copy; ${year} ${safeBrand}. All rights reserved.</p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
