/**
 * The hook contract the test runner must honour (PF-102).
 *
 * Under vitest this is close to a tautology — which is the point. It exists for the stand-in
 * runner in `scripts/run-ts.mjs`, used where vitest's native binary will not install, and it is
 * the regression test for a bug there: `beforeAll` was aliased to `beforeEach`, so every test got
 * a fresh fixture and any suite whose second case built on the first one's work failed or, worse,
 * passed for the wrong reason.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

let setups = 0;
let perTest = 0;
let teardowns = 0;
const order: string[] = [];

beforeAll(() => {
  setups += 1;
  order.push("all");
});
beforeEach(() => {
  perTest += 1;
  order.push("each");
});
afterAll(() => {
  teardowns += 1;
});

describe("the runner's hook lifecycle", () => {
  it("runs beforeAll once, before the first test", () => {
    expect(setups).toBe(1);
    expect(perTest).toBe(1);
    expect(order).toEqual(["all", "each"]);
  });

  it("does not run beforeAll again, and has not torn down yet", () => {
    expect(setups).toBe(1);
    expect(perTest).toBe(2);
    expect(teardowns).toBe(0);
  });

  it("keeps what an earlier test left behind", () => {
    order.push("third");
    expect(setups).toBe(1);
    expect(order.filter((o) => o === "all")).toHaveLength(1);
  });
});
