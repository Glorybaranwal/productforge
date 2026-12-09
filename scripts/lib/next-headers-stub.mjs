/**
 * Stands in for `next/headers`, which plain node cannot resolve (Next 16 exposes it only to the
 * bundler; vitest aliases it). Returns empty request state rather than pretending to have any: a
 * test that actually depends on a header will fail loudly instead of passing for the wrong reason.
 */
const empty = {
  get: () => null,
  has: () => false,
  getAll: () => [],
  entries: () => [][Symbol.iterator](),
  [Symbol.iterator]: () => [][Symbol.iterator](),
};
export const headers = async () => empty;
export const cookies = async () => ({ ...empty, set: () => {}, delete: () => {} });
export const draftMode = async () => ({ isEnabled: false });
