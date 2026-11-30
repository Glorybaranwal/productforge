/**
 * Stands in for `next/navigation` (see ts-resolve-hooks.mjs). `redirect` and `notFound` work by
 * throwing in real Next, and callers rely on that control flow, so the stub throws the same shape
 * of error rather than returning quietly — a caller that expects the throw must still get it.
 */
const control = (digest) => {
  const error = new Error(digest);
  error.digest = digest;
  return error;
};
export function redirect(url, type = "replace") {
  throw control(`NEXT_REDIRECT;${type};${url};307;`);
}
export function permanentRedirect(url, type = "replace") {
  throw control(`NEXT_REDIRECT;${type};${url};308;`);
}
export function notFound() {
  throw control("NEXT_NOT_FOUND");
}
export function forbidden() {
  throw control("NEXT_FORBIDDEN");
}
export const unstable_rethrow = (error) => {
  throw error;
};
