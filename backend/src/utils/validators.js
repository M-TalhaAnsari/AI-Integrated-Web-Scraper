export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
export const COLOR_RE = /^#[0-9a-f]{3,6}$/i;

export function isValidUuid(value) {
  return UUID_RE.test(String(value || ''));
}
