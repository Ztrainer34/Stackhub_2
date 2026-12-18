/**
 * Reads what someone typed into a website field. A bare domain ("stackhub.me")
 * gets https://; an address that already says http:// or https:// is kept as
 * typed, with or without "www". Returns null if it is not a web address.
 *
 * This is for helpful form errors. The backend's validate.WebURL is the check
 * that protects the stored link.
 */
export function normalizeWebsite(raw: string): string | null {
  const value = raw.trim();
  if (!value || /\s/.test(value)) return null;

  const withScheme = value.includes("://") ? value : `https://${value}`;
  if (!/^https?:\/\//i.test(withScheme)) return null;

  try {
    const { hostname, username, password } = new URL(withScheme);
    // "name@company.com" is an email address, not a website.
    if (username || password) return null;
    // A real domain has a dot inside it: "hello" is not one.
    if (!/[^.]\.[^.]/.test(hostname)) return null;
    return withScheme;
  } catch {
    return null;
  }
}
