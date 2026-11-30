import { describe, expect, it } from "vitest";

import { diffWords } from "@/src/modules/requirements/word-diff";

describe("diffWords", () => {
  it("reports identical wording as one unchanged part", () => {
    expect(diffWords("Reports can be exported", "Reports  can be\nexported")).toEqual([
      { kind: "same", text: "Reports can be exported" },
    ]);
  });

  it("marks replaced words as removed on the left and added on the right", () => {
    expect(
      diffWords("Reports download as CSV files", "Reports download as PDF and Excel files"),
    ).toEqual([
      { kind: "same", text: "Reports download as" },
      { kind: "added", text: "PDF and Excel" },
      { kind: "removed", text: "CSV" },
      { kind: "same", text: "files" },
    ]);
  });

  it("keeps the left side and the right side readable on their own", () => {
    const before = "Admins can export an audit log";
    const after = "Admins and auditors can export a full audit log daily";
    const parts = diffWords(before, after);
    const side = (hide: string) =>
      parts
        .filter((p) => p.kind !== hide)
        .map((p) => p.text)
        .join(" ");
    expect(side("added")).toBe(before);
    expect(side("removed")).toBe(after);
  });

  it("handles empty wording on either side", () => {
    expect(diffWords("", "New text")).toEqual([{ kind: "added", text: "New text" }]);
    expect(diffWords("Old text", "")).toEqual([{ kind: "removed", text: "Old text" }]);
    expect(diffWords("", "")).toEqual([]);
  });

  it("lines up repeated words instead of pairing the wrong ones", () => {
    // Both sides start "pay the fee", so only the trailing repeat is dropped.
    expect(diffWords("pay the fee the fee", "pay the fee")).toEqual([
      { kind: "same", text: "pay the fee" },
      { kind: "removed", text: "the fee" },
    ]);
    expect(diffWords("the cat sat", "the cat the cat sat")).toEqual([
      { kind: "same", text: "the cat" },
      { kind: "added", text: "the cat" },
      { kind: "same", text: "sat" },
    ]);
  });

  it("treats punctuation as part of the word it is attached to", () => {
    // Splitting on whitespace only, so a comma makes a different word: the whole word is replaced
    // rather than a comma being added. The added side comes first, which is what the UI renders.
    expect(diffWords("view transactions", "view transactions,")).toEqual([
      { kind: "same", text: "view" },
      { kind: "added", text: "transactions," },
      { kind: "removed", text: "transactions" },
    ]);
    expect(
      diffWords("Customers can view transactions.", "Customers can view and search transactions."),
    ).toEqual([
      { kind: "same", text: "Customers can view" },
      { kind: "added", text: "and search" },
      { kind: "same", text: "transactions." },
    ]);
  });
});
