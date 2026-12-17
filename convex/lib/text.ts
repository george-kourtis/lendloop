import { LIMITS } from "./constants";

/**
 * Text that other people see (tool names, descriptions, display names) ends
 * up on their screens and in their emails, so invisible characters that can
 * disguise it are rejected: control characters (Cc) and format characters
 * (Cf) such as bidi overrides ("Drill‮evil") and zero-width spaces.
 *
 * Allowed exceptions:
 *  - U+200D zero-width joiner, which emoji sequences need (👨‍👩‍👧, 🏳️‍🌈)
 *  - tab and line breaks, in multi-line text only (descriptions)
 */
const HIDDEN = /[\p{Cc}\p{Cf}]/u;
const ALLOWED_INLINE = /‍/g;
const ALLOWED_MULTILINE = /[‍\t\n\r]/g;

export function hasHiddenChars(
  text: string,
  { multiline = false }: { multiline?: boolean } = {},
): boolean {
  return HIDDEN.test(
    text.replace(multiline ? ALLOWED_MULTILINE : ALLOWED_INLINE, ""),
  );
}

/**
 * Whether text holds something a mail client would turn into a link: a
 * scheme ("https://"), "www.", an email address or a bare domain
 * ("evil.com"). Names go into LendLoop's own emails, so a link there
 * would borrow LendLoop's trust. Deliberately broad: "Drill.Pro" is
 * refused too, which is a small price for a name field.
 */
const LINK_LIKE =
  /:\/\/|\bwww\.|[^\s@]@[^\s@]+\.[^\s@]|[\p{L}\p{N}-]\.\p{L}{2,}(?![\p{L}\p{N}])/iu;

export function looksLikeLink(text: string): boolean {
  return LINK_LIKE.test(text);
}

/** Line breaks as plain "\n", whatever the client sent. */
export function normaliseNewlines(text: string): string {
  return text.replace(/\r\n?/g, "\n");
}

/**
 * The name other users see, from the Clerk profile. Unlike a listing it
 * can't be rejected (it comes with sign-in), so unsafe names (hidden
 * characters, or something that would become a link in an email) fall back
 * to "Neighbour" and long ones are shortened.
 */
export function cleanDisplayName(raw: string | undefined): string {
  const name = (raw ?? "").trim();
  if (name.length === 0 || hasHiddenChars(name) || looksLikeLink(name)) {
    return "Neighbour";
  }
  const chars = Array.from(name); // don't split emoji or surrogate pairs
  return chars.length > LIMITS.displayName
    ? `${chars
        .slice(0, LIMITS.displayName - 1)
        .join("")
        .trimEnd()}…`
    : name;
}

/** What the admin member search matches against: name and email. */
export function memberSearchText(name: string, email: string): string {
  return `${name} ${email}`.trim();
}
