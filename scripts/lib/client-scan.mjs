/**
 * Looks for secrets in what the browser downloads (SEC-04, PF-019 follow-up).
 *
 * The architecture already keeps server-only code out of the client graph, but nothing checked the
 * result. One mis-placed `NEXT_PUBLIC_` or an import that drags a server module into a client
 * component would ship a key to every visitor, and no test would notice.
 *
 * Each pattern is guarded so it cannot fire inside a longer identifier -- a minified class name
 * like `disk-aaaa...` must not read as an OpenAI key.
 *
 * Only value shapes are matched, never variable names: a name is cheap to rename and a bundle
 * legitimately mentions `OPENAI_API_KEY` in a thrown message, while the value itself has no reason
 * to be there. There is deliberately no allow-list. This codebase has no browser Supabase client
 * (ADR-023), so even a public anon JWT reaching the bundle is worth a look rather than an excuse.
 */

/** @type {{ rule: string; what: string; re: RegExp }[]} */
export const PATTERNS = [
  {
    rule: "openai-key",
    what: "an OpenAI secret key",
    re: /(?<![A-Za-z0-9_-])sk-[A-Za-z0-9_-]{20,}/g,
  },
  {
    rule: "jwt",
    what: "a JSON Web Token (a Supabase key or a session)",
    re: /(?<![A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/g,
  },
  {
    rule: "productforge-key",
    what: "a ProductForge API key",
    re: /(?<![A-Za-z0-9_-])pf_[a-z]+_[a-z2-7]{8}_[A-Za-z0-9_-]{10,}/g,
  },
  {
    rule: "supabase-secret",
    what: "a Supabase secret key",
    re: /(?<![A-Za-z0-9_-])sb_secret_[A-Za-z0-9_-]{10,}/g,
  },
  {
    rule: "database-url",
    what: "a database URL carrying a password",
    re: /postgres(?:ql)?:\/\/[^\s'"/]+:[^\s'"@]+@/g,
  },
  {
    rule: "service-role",
    what: "the service_role database role",
    re: /(?<![A-Za-z0-9_])service_role(?![A-Za-z0-9_])/g,
  },
];

/** Enough to identify the match, never enough to use it. */
export function mask(value) {
  return value.length <= 8 ? `${value.slice(0, 2)}…` : `${value.slice(0, 6)}…${value.length} chars`;
}

/**
 * Every pattern that matches `text`, with a masked sample and the line it is on.
 * @returns {{ rule: string; what: string; sample: string; line: number }[]}
 */
export function scanText(text) {
  const found = [];
  for (const { rule, what, re } of PATTERNS) {
    for (const m of text.matchAll(new RegExp(re.source, "g"))) {
      const line = text.slice(0, m.index).split("\n").length;
      found.push({ rule, what, sample: mask(m[0]), line });
    }
  }
  return found;
}
