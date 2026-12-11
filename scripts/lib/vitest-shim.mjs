/**
 * Enough of vitest's API to execute a real test file under plain node (see ts-resolve-hooks.mjs for
 * why), so a suite that cannot run locally is still verified before CI sees it. Deliberately
 * strict: deepStrictEqual rather than toEqual's looser matching, so a pass here is a stronger claim
 * than a pass in vitest, never a weaker one.
 *
 * A matcher that is not shimmed throws by name. It must never return undefined: an `expect(p)
 * .rejects.someMatcher()` that silently does nothing leaves the promise unawaited, and the
 * unhandled rejection takes the whole run down instead of failing one test.
 */
import { deepStrictEqual } from "node:assert";

const tests = [];
const path = [];
const before = [];
const after = [];

export function describe(name, fn) {
  path.push(name);
  fn();
  path.pop();
}
export function it(name, fn) {
  tests.push({ name: [...path, name].join(" › "), fn, before: [...before], after: [...after] });
}
/** `it.each(table)("name %s", fn)`: %s/%i/%d/%o positionally, $prop for object rows. */
const eachFor = (register) => (table) => (name, fn) => {
  for (const row of table) {
    const args = Array.isArray(row) ? row : [row];
    let n = 0;
    let label = String(name).replace(/%[sdifjo%]/g, (m) =>
      m === "%%" ? "%" : show(args[n++]).replace(/^"|"$/g, ""),
    );
    if (!Array.isArray(row) && row && typeof row === "object") {
      label = label.replace(/\$(\w+)/g, (_m, k) => String(row[k]));
    }
    register(label, () => fn(...args));
  }
};
it.each = eachFor(it);
it.skip = () => {};
it.skip.each = () => () => {};
describe.each = eachFor((name, fn) => describe(name, fn));
export const test = it;
export function beforeEach(fn) {
  before.push(fn);
}
export function afterEach(fn) {
  after.push(fn);
}
/**
 * beforeAll/afterAll share the per-test hook lists with beforeEach/afterEach, so a hook keeps the
 * scope it was registered in, and `onceBefore`/`onceAfter` mark the ones that must run only once:
 * the first, and after the last, test that carries them. Aliasing them to the per-test hooks
 * rebuilt the whole fixture for every test, which quietly broke any suite whose second test
 * builds on what the first one made (PF-102).
 */
const onceBefore = new Set();
const onceAfter = new Set();

export function beforeAll(fn) {
  onceBefore.add(fn);
  before.push(fn);
}
export function afterAll(fn) {
  onceAfter.add(fn);
  after.push(fn);
}

const show = (v) => {
  if (typeof v === "string") return JSON.stringify(v);
  try {
    return JSON.stringify(v) ?? String(v);
  } catch {
    return String(v);
  }
};

const ASYM = Symbol.for("vitest-shim.asymmetric");
const asym = (label, test) => ({ [ASYM]: test, toString: () => label });
const isAsym = (v) => Boolean(v && typeof v === "object" && ASYM in v);
const anyAsym = (v, seen = new Set()) => {
  if (isAsym(v)) return true;
  if (!v || typeof v !== "object" || seen.has(v)) return false;
  seen.add(v);
  return Object.values(v).some((x) => anyAsym(x, seen));
};

/** Equality that honours asymmetric matchers; used only when one is present in `expected`. */
function equal(actual, expected, at = "value") {
  if (isAsym(expected)) {
    if (!expected[ASYM](actual)) {
      throw new Error(`${at}: ${show(actual)} does not satisfy ${expected}`);
    }
    return;
  }
  if (Array.isArray(expected)) {
    if (!Array.isArray(actual) || actual.length !== expected.length) {
      throw new Error(`${at}: expected an array of ${expected.length}, got ${show(actual)}`);
    }
    expected.forEach((e, i) => equal(actual[i], e, `${at}[${i}]`));
    return;
  }
  if (expected && typeof expected === "object") {
    if (!actual || typeof actual !== "object") {
      throw new Error(`${at}: expected an object, got ${show(actual)}`);
    }
    const a = Object.keys(actual).sort();
    const e = Object.keys(expected).sort();
    if (a.join(",") !== e.join(",")) {
      throw new Error(`${at}: keys [${a}] do not match [${e}]`);
    }
    for (const k of e) equal(actual[k], expected[k], `${at}.${k}`);
    return;
  }
  if (!Object.is(actual, expected)) {
    throw new Error(`${at}: expected ${show(expected)}, got ${show(actual)}`);
  }
}

/** `sub` is a subset of `value`: same rule as toMatchObject, applied recursively. */
function subset(value, sub, at = "") {
  if (isAsym(sub)) {
    if (!sub[ASYM](value)) throw new Error(`${at}: ${show(value)} does not satisfy ${sub}`);
    return;
  }
  if (sub && typeof sub === "object" && !(sub instanceof RegExp)) {
    for (const key of Object.keys(sub)) {
      if (value === null || value === undefined) {
        throw new Error(`expected ${at || "value"} to have ${key}, got ${show(value)}`);
      }
      subset(value[key], sub[key], at ? `${at}.${key}` : key);
    }
    return;
  }
  if (sub instanceof RegExp) {
    if (!sub.test(String(value))) throw new Error(`${at}: ${show(value)} does not match ${sub}`);
    return;
  }
  if (!Object.is(value, sub)) throw new Error(`${at}: expected ${show(sub)}, got ${show(value)}`);
}

function matchers(actual, negated = false) {
  const check = (cond, msg) => {
    if (negated ? cond : !cond) throw new Error(msg);
  };
  const deep = (expected) => {
    let failed = false;
    try {
      if (anyAsym(expected)) equal(actual, expected);
      else deepStrictEqual(actual, expected);
    } catch (e) {
      failed = true;
      if (!negated) throw e;
    }
    if (negated && !failed) throw new Error(`expected ${show(actual)} not to equal`);
  };
  const defined = {
    toBe: (e) => check(Object.is(actual, e), `expected ${show(actual)} to be ${show(e)}`),
    toEqual: deep,
    toStrictEqual: deep,
    toMatchObject: (sub) => {
      if (!negated) return subset(actual, sub);
      try {
        subset(actual, sub);
      } catch {
        return;
      }
      throw new Error(`expected ${show(actual)} not to match`);
    },
    toBeNull: () => check(actual === null, `expected ${show(actual)} to be null`),
    toBeUndefined: () => check(actual === undefined, `expected ${show(actual)} to be undefined`),
    toBeDefined: () => check(actual !== undefined, `expected a value`),
    toBeTruthy: () => check(Boolean(actual), `expected ${show(actual)} to be truthy`),
    toBeFalsy: () => check(!actual, `expected ${show(actual)} to be falsy`),
    toHaveLength: (n) => check(actual?.length === n, `expected length ${n}, got ${actual?.length}`),
    toHaveProperty: (k) => check(actual?.[k] !== undefined, `expected property ${k}`),
    toBeGreaterThan: (n) => check(actual > n, `expected ${show(actual)} > ${n}`),
    // vitest's default is 2 decimal places, i.e. a difference under 0.005.
    toBeCloseTo: (n, digits = 2) =>
      check(
        Math.abs(actual - n) < 10 ** -digits / 2,
        `expected ${show(actual)} to be close to ${n} (${digits} digits)`,
      ),
    toBeGreaterThanOrEqual: (n) => check(actual >= n, `expected ${show(actual)} >= ${n}`),
    toBeLessThan: (n) => check(actual < n, `expected ${show(actual)} < ${n}`),
    toBeLessThanOrEqual: (n) => check(actual <= n, `expected ${show(actual)} <= ${n}`),
    toMatch: (re) =>
      check(
        re instanceof RegExp ? re.test(String(actual)) : String(actual).includes(re),
        `expected ${show(actual)} to match ${re}`,
      ),
    toContain: (v) =>
      check(
        Array.isArray(actual) ? actual.includes(v) : String(actual).includes(v),
        `expected ${show(actual)} to contain ${show(v)}`,
      ),
    toBeInstanceOf: (c) => check(actual instanceof c, `expected a ${c.name}, got ${show(actual)}`),
    toThrow: (re) => {
      let thrown = null;
      try {
        if (typeof actual === "function") actual();
      } catch (e) {
        thrown = e;
      }
      if (negated) {
        if (thrown) throw new Error(`expected no throw, got ${show(thrown.message)}`);
        return;
      }
      if (!thrown) throw new Error("expected it to throw");
      if (re && !(re instanceof RegExp ? re.test(thrown.message) : thrown.message.includes(re))) {
        throw new Error(`threw ${show(thrown.message)}, wanted ${re}`);
      }
    },
    toHaveBeenCalled: () =>
      check(actual?.mock?.calls.length > 0, "expected the spy to have been called"),
    toHaveBeenCalledTimes: (n) =>
      check(
        actual?.mock?.calls.length === n,
        `expected ${n} calls, got ${actual?.mock?.calls.length}`,
      ),
    toHaveBeenCalledOnce: () =>
      check(actual?.mock?.calls.length === 1, `expected 1 call, got ${actual?.mock?.calls.length}`),
    toHaveBeenCalledWith: (...args) =>
      check(
        actual?.mock?.calls.some((c) => {
          try {
            if (anyAsym(args)) equal(c, args);
            else deepStrictEqual(c, args);
            return true;
          } catch {
            return false;
          }
        }),
        `no call matched ${show(args)}; calls were ${show(actual?.mock?.calls)}`,
      ),
    toHaveBeenLastCalledWith: (...args) => {
      const last = actual?.mock?.calls.at(-1);
      if (anyAsym(args)) return equal(last, args);
      return deepStrictEqual(last, args);
    },
  };
  // Anything not shimmed must announce itself rather than evaluate to undefined.
  return new Proxy(defined, {
    get(target, name) {
      if (name in target) return target[name];
      throw new Error(`matcher "${String(name)}" is not shimmed (scripts/lib/vitest-shim.mjs)`);
    },
  });
}

/** Awaits the promise, then applies the ordinary matchers to the rejection (or the value). */
function settled(promise, wantRejection) {
  return new Proxy(
    {},
    {
      get:
        (_t, name) =>
        async (...args) => {
          let error = null;
          let value;
          try {
            value = await promise;
          } catch (e) {
            error = e;
          }
          if (wantRejection && !error) throw new Error("expected a rejection");
          if (!wantRejection && error) throw error;
          const subject = wantRejection ? error : value;
          if (name === "toThrow" || name === "toThrowError") {
            const re = args[0];
            if (
              re &&
              !(re instanceof RegExp ? re.test(subject.message) : subject.message.includes(re))
            ) {
              throw new Error(`rejected with ${show(subject.message)}, wanted ${re}`);
            }
            return;
          }
          return matchers(subject)[name](...args);
        },
    },
  );
}

export function expect(actual) {
  const api = matchers(actual);
  return new Proxy(api, {
    get(target, name) {
      if (name === "not") return matchers(actual, true);
      if (name === "rejects") return settled(actual, true);
      if (name === "resolves") return settled(actual, false);
      return target[name];
    },
  });
}
expect.any = (ctor) =>
  asym(`any(${ctor?.name ?? ctor})`, (v) => {
    if (ctor === String) return typeof v === "string" || v instanceof String;
    if (ctor === Number) return typeof v === "number";
    if (ctor === Boolean) return typeof v === "boolean";
    if (ctor === Function) return typeof v === "function";
    return v instanceof ctor;
  });
expect.anything = () => asym("anything", (v) => v !== null && v !== undefined);
expect.objectContaining = (o) =>
  asym(`objectContaining(${show(o)})`, (v) => {
    try {
      subset(v, o);
      return true;
    } catch {
      return false;
    }
  });
expect.arrayContaining = (items) =>
  asym(
    `arrayContaining(${show(items)})`,
    (v) =>
      Array.isArray(v) &&
      items.every((want) =>
        v.some((got) => {
          try {
            if (anyAsym(want)) equal(got, want);
            else deepStrictEqual(got, want);
            return true;
          } catch {
            return false;
          }
        }),
      ),
  );
expect.stringContaining = (needle) =>
  asym(`stringContaining(${show(needle)})`, (v) => String(v).includes(needle));
expect.stringMatching = (re) =>
  asym(`stringMatching(${re})`, (v) => new RegExp(re).test(String(v)));

// Spies, restored after every test and by vi.restoreAllMocks().
const spies = [];
function stub(impl) {
  const calls = [];
  const fn = (...args) => {
    calls.push(args);
    return fn.__impl?.(...args);
  };
  fn.__impl = impl;
  fn.mock = { calls };
  fn.mockImplementation = (f) => ((fn.__impl = f), fn);
  fn.mockReturnValue = (v) => ((fn.__impl = () => v), fn);
  fn.mockResolvedValue = (v) => ((fn.__impl = () => Promise.resolve(v)), fn);
  fn.mockRejectedValue = (e) => ((fn.__impl = () => Promise.reject(e)), fn);
  fn.mockClear = () => ((calls.length = 0), fn);
  return fn;
}
export const vi = {
  fn: (impl) => stub(impl),
  spyOn(object, key) {
    const original = object[key];
    const fn = stub((...args) => original.apply(object, args));
    spies.push(() => {
      object[key] = original;
    });
    object[key] = fn;
    return fn;
  },
  restoreAllMocks() {
    while (spies.length) spies.pop()();
  },
  clearAllMocks() {},
  resetAllMocks() {
    this.restoreAllMocks();
  },
  // Env stubbing, undone after every test like vitest's own.
  stubEnv(key, value) {
    if (!(key in stubbedEnv)) stubbedEnv[key] = process.env[key];
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  },
  unstubAllEnvs() {
    for (const [key, was] of Object.entries(stubbedEnv)) {
      if (was === undefined) delete process.env[key];
      else process.env[key] = was;
    }
    for (const key of Object.keys(stubbedEnv)) delete stubbedEnv[key];
  },
  hoisted: (fn) => fn(),
  useFakeTimers() {
    throw new Error("vi.useFakeTimers is not shimmed");
  },
  mock() {
    throw new Error("vi.mock is not shimmed: run this suite with vitest");
  },
};
const stubbedEnv = {};

export async function __run() {
  let pass = 0;
  const failed = [];
  const ranOnce = new Set();
  /** The last test carrying this afterAll hook, so it runs once, at the end of its scope. */
  const isLastFor = (hook, index) => !tests.slice(index + 1).some((o) => o.after.includes(hook));
  for (const [index, t] of tests.entries()) {
    try {
      for (const h of t.before) {
        if (onceBefore.has(h)) {
          if (ranOnce.has(h)) continue;
          ranOnce.add(h);
        }
        await h();
      }
      await t.fn();
      pass++;
      console.log("  ok   " + t.name);
    } catch (e) {
      failed.push(t.name);
      console.log(
        `  FAIL ${t.name}\n       ${String(
          process.env.SHIM_STACK ? (e?.stack ?? e) : (e?.message ?? e),
        )
          .split("\n")
          .join("\n       ")}`,
      );
    } finally {
      for (const h of t.after) {
        if (onceAfter.has(h) && !isLastFor(h, index)) continue;
        await h();
      }
      // KNOWN DIVERGENCE: vitest leaves env stubs standing until a suite unstubs them
      // (unstubEnvs defaults to false); this resets after every test. Every suite here re-stubs
      // in beforeEach, so nothing depends on it today — but a suite that stubs only in beforeAll
      // would silently lose the stub from its second test onwards. Fix it when one does.
      vi.restoreAllMocks();
      vi.unstubAllEnvs();
    }
  }
  console.log(`\n${pass}/${tests.length} pass`);
  if (failed.length) process.exitCode = 1;
}
