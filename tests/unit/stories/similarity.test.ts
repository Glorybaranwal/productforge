/**
 * PF-125: the arithmetic behind duplicate detection, which decides whether a PM is shown a warning
 * about their own backlog. Pure, so every rule in it can be checked exactly.
 */
import { describe, expect, it } from "vitest";

import {
  cosine,
  DEFAULT_DUPLICATE_THRESHOLD,
  duplicatePairs,
  duplicateThreshold,
  storyText,
} from "@/src/modules/stories/similarity";

const story = (code: string, embedding: number[] | null | undefined) => ({ code, embedding });

describe("cosine", () => {
  it("is 1 for the same direction and 0 for a right angle", () => {
    expect(cosine([1, 0], [2, 0])).toBe(1);
    expect(cosine([1, 0], [0, 1])).toBe(0);
  });

  it("is 0 for vectors of different lengths, rather than a number that means nothing", () => {
    // A project embedded on the demo engine and then moved to a real provider holds 64-dimension
    // vectors beside 1,536-dimension ones. Comparing them is not possible; pretending otherwise
    // would either crash or invent a score.
    expect(cosine([1, 0, 0], [1, 0])).toBe(0);
    expect(cosine([], [])).toBe(0);
  });

  it("is 0 against a zero vector instead of dividing by zero", () => {
    expect(cosine([0, 0], [1, 1])).toBe(0);
  });
});

describe("duplicatePairs", () => {
  const near = [0.9, 0.436];
  const same = [1, 0];
  const other = [0, 1];

  it("reports a pair once, worst offender first", () => {
    const pairs = duplicatePairs(
      [story("US-001", same), story("US-002", same), story("US-003", near)],
      0.8,
    );
    expect(pairs.map((p) => p.codes)).toEqual([
      ["US-001", "US-002"],
      ["US-001", "US-003"],
      ["US-002", "US-003"],
    ]);
    expect(pairs[0]!.score).toBeGreaterThan(pairs[2]!.score - 1e-9);
  });

  it("says nothing about stories that are not alike", () => {
    expect(duplicatePairs([story("US-001", same), story("US-002", other)], 0.9)).toEqual([]);
  });

  it("skips a story with no embedding rather than treating it as empty", () => {
    // Nobody has checked it, which is not the same as it being unique — and an empty vector would
    // otherwise score 0 against everything and read as a verdict.
    expect(duplicatePairs([story("US-001", same), story("US-002", null)], 0.5)).toEqual([]);
    expect(duplicatePairs([story("US-001", same), story("US-002", undefined)], 0.5)).toEqual([]);
    expect(duplicatePairs([story("US-001", same), story("US-002", [])], 0.5)).toEqual([]);
  });

  it("takes the threshold as a floor, not a strict greater-than", () => {
    expect(duplicatePairs([story("US-001", same), story("US-002", same)], 1)).toHaveLength(1);
  });
});

describe("duplicateThreshold", () => {
  it("falls back to the default for anything unusable", () => {
    for (const value of [undefined, "", "high", "0", "-1", "1.5", "NaN"])
      expect(duplicateThreshold({ STORY_DUPLICATE_THRESHOLD: value })).toBe(
        DEFAULT_DUPLICATE_THRESHOLD,
      );
  });

  it("takes a value inside 0–1", () => {
    expect(duplicateThreshold({ STORY_DUPLICATE_THRESHOLD: "0.75" })).toBe(0.75);
    expect(duplicateThreshold({ STORY_DUPLICATE_THRESHOLD: "1" })).toBe(1);
  });
});

describe("storyText", () => {
  it("compares the title and the whole user-story sentence", () => {
    expect(
      storyText({
        title: "Search payments",
        asA: "analyst",
        iWant: "to search",
        soThat: "I find one",
      }),
    ).toBe("Search payments. As a analyst, I want to search so that I find one.");
  });
});
