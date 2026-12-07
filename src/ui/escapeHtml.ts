const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

const HTML_ESCAPE_RE = /[&<>"']/g;

/**
 * Safely escape arbitrary values for HTML text nodes and attribute values.
 * Converts `&`, `<`, `>`, `"`, `'` into HTML entities; `null`/`undefined` become `""`.
 */
export function escapeHtml(value: unknown): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(HTML_ESCAPE_RE, (ch) => HTML_ESCAPE_MAP[ch] ?? ch);
}

/**
 * Escape arbitrary values for safe interpolation inside double- or single-quoted HTML attributes.
 */
export function escapeAttr(value: unknown): string {
  return escapeHtml(value);
}
