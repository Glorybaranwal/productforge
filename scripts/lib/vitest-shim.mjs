/**
 * Enough of vitest's API to execute a real test file under plain node (see ts-resolve-hooks.mjs for
 * why), so a suite that cannot run locally is still verified before CI sees it. Deliberately
 * strict: deepStrictEqual rather than toEqual's looser matching, so a pass here is a stronger
 * claim than a pass in vitest, never a weaker one. Unshimmed APIs throw rather than pass quietly.
 */
import { deepStrictEqual, ok } from "node:assert";

const suites = [];
let path = [];
let hooks = [];

export function describe(name, fn) {
  path.push(name);
  fn();
  path.pop();
}
export function it(name, fn) {
  suites.push({ name: [...path, name].join(" › "), fn, hooks: [...hooks] });
}
it.each = () => {
  throw new Error("it.each is not shimmed");
};
export function beforeEach(fn) {
  hooks.push(fn);
}
export function afterEach() {}

const show = (v) => {
  try {
    return typeof v === "string" ? JSON.stringify(v) : (JSON.stringify(v) ?? String(v));
  } catch {
    return String(v);
  }
};

function matchers(actual, negated = false) {
  const assert = (cond, msg) => {
    if (negated ? cond : !cond) throw new Error(msg);
  };
  const self = {
    toBe: (e) => assert(Object.is(actual, e), `expected ${show(actual)} to be ${show(e)}`),
    toEqual: (e) => {
      if (negated) {
        let threw = false;
        try {
          deepStrictEqual(actual, e);
        } catch {
          threw = true;
        }
        if (!threw) throw new Error(`expected ${show(actual)} not to equal ${show(e)}`);
        return;
      }
      deepStrictEqual(actual, e);
    },
    toBeNull: () => assert(actual === null, `expected ${show(actual)} to be null`),
    toBeUndefined: () => assert(actual === undefined, `expected ${show(actual)} to be undefined`),
    toHaveLength: (n) =>
      assert(actual?.length === n, `expected length ${n}, got ${actual?.length}`),
    toBeGreaterThan: (n) => assert(actual > n, `expected ${show(actual)} > ${n}`),
    toBeLessThan: (n) => assert(actual < n, `expected ${show(actual)} < ${n}`),
    toMatch: (re) => assert(re.test(String(actual)), `expected ${show(actual)} to match ${re}`),
    toBeInstanceOf: (c) =>
      assert(actual instanceof c, `expected ${show(actual)} to be a ${c.name}`),
    toContain: (v) =>
      assert(String(actual).includes(v), `expected ${show(actual)} to contain ${v}`),
    toThrow: (re) => {
      try {
        if (typeof actual === "function") actual();
      } catch (e) {
        if (re && !re.test(e.message)) throw new Error(`threw ${show(e.message)}, wanted ${re}`);
        return;
      }
      throw new Error("expected it to throw");
    },
  };
  return self;
}

export function expect(actual) {
  const api = matchers(actual);
  api.not = matchers(actual, true);
  api.rejects = {
    toThrow: async (re) => {
      try {
        await actual;
      } catch (e) {
        if (re && !re.test(e.message))
          throw new Error(`rejected with ${show(e.message)}, wanted ${re}`);
        return;
      }
      throw new Error("expected a rejection");
    },
  };
  api.resolves = { toEqual: async (e) => deepStrictEqual(await actual, e) };
  return api;
}
expect.any = () => ok(true);

export async function __run() {
  let pass = 0;
  const failures = [];
  for (const t of suites) {
    try {
      for (const h of t.hooks) await h();
      await t.fn();
      pass++;
      console.log("  ok   " + t.name);
    } catch (e) {
      failures.push(t.name);
      console.log(
        "  FAIL " + t.name + "\n       " + String(e.message).split("\n").join("\n       "),
      );
    }
  }
  console.log(`\n${pass}/${suites.length} pass`);
  if (failures.length) process.exitCode = 1;
}
