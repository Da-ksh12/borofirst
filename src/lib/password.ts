/**
 * Generates a strong, readable initial password for an admin to set on
 * someone else's behalf (admin-create-user / admin-create-partner) — no
 * ambiguous characters (0/O, 1/l/I) since this gets read aloud or typed from
 * a screen share, not copy-pasted from an email link.
 */
const UPPER = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const LOWER = "abcdefghijkmnopqrstuvwxyz";
const DIGITS = "23456789";
const SYMBOLS = "!@#$%^&*";
const ALL = UPPER + LOWER + DIGITS + SYMBOLS;

function randomChar(pool: string): string {
  return pool[Math.floor(Math.random() * pool.length)];
}

export function generateStrongPassword(length = 12): string {
  const required = [randomChar(UPPER), randomChar(LOWER), randomChar(DIGITS), randomChar(SYMBOLS)];
  const rest = Array.from({ length: Math.max(0, length - required.length) }, () => randomChar(ALL));
  const chars = [...required, ...rest];
  // Fisher–Yates: `required`'s fixed order would otherwise always start
  // Upper-Lower-Digit-Symbol, a predictable pattern to bake into every
  // admin-issued password.
  for (let i = chars.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join("");
}
