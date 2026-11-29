// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiKeysPanel } from "@/components/settings/api-keys-panel";
import { apiKeyStatus } from "@/components/settings/api-key-status";
import type { ApiKey } from "@/src/modules/api-keys/schema";

const ME = "11111111-1111-4111-8111-111111111111";
const OTHER = "22222222-2222-4222-8222-222222222222";
const future = new Date(Date.now() + 30 * 864e5).toISOString();
const past = new Date(Date.now() - 864e5).toISOString();

const key = (over: Partial<ApiKey>): ApiKey => ({
  id: "33333333-3333-4333-8333-333333333333",
  workspaceId: "44444444-4444-4444-8444-444444444444",
  userId: ME,
  name: "Jira sync",
  prefix: "abcdefgh",
  scope: "read",
  createdAt: "2026-11-01T10:00:00.000Z",
  lastUsedAt: null,
  expiresAt: future,
  revokedAt: null,
  ...over,
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("apiKeyStatus", () => {
  it("lets revoked win over expired", () => {
    expect(apiKeyStatus({ revokedAt: past, expiresAt: past })).toBe("revoked");
    expect(apiKeyStatus({ revokedAt: null, expiresAt: past })).toBe("expired");
    expect(apiKeyStatus({ revokedAt: null, expiresAt: future })).toBe("active");
  });
});

describe("ApiKeysPanel", () => {
  it("explains that a key acts as its creator when there are none", () => {
    render(
      <ApiKeysPanel
        initialKeys={[]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    expect(screen.getByText(/acts as you/i)).toBeTruthy();
  });

  it("labels another member's key and marks revoked and expired keys", () => {
    render(
      <ApiKeysPanel
        initialKeys={[
          key({ id: "a", name: "Mine" }),
          key({ id: "b", name: "Theirs", userId: OTHER }),
          key({ id: "c", name: "Old", revokedAt: past }),
          key({ id: "d", name: "Lapsed", expiresAt: past }),
        ]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys
      />,
    );
    expect(screen.getByText(/Another member's key — Member 22222222/)).toBeTruthy();
    expect(screen.getByText("Revoked")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.getAllByText(/Never used/).length).toBe(4);
  });

  it("names the member when one is recorded, and falls back to a short id when not (PF-089)", () => {
    const LEFT = "33333333-3333-4333-8333-333333333333";
    render(
      <ApiKeysPanel
        initialKeys={[
          key({ id: "b", name: "Theirs", userId: OTHER }),
          key({ id: "e", name: "Orphan", userId: LEFT }),
        ]}
        // Only OTHER is named: LEFT is a member who has left, or whose row predates the column.
        initialMembers={{ [OTHER]: "Priya Raman" }}
        currentUserId={ME}
        seesWorkspaceKeys
      />,
    );
    expect(screen.getByText(/Another member's key — Priya Raman/)).toBeTruthy();
    expect(screen.getByText(/Another member's key — Member 33333333/)).toBeTruthy();
    // The name replaces the id, rather than appearing next to it.
    expect(screen.queryByText(/Member 22222222/)).toBeNull();
  });

  it("shows the plaintext once and not again after a refetch or dismissal", async () => {
    const created = key({ name: "CI" });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ key: created, plaintext: "pf_test_abcdefgh_SECRET" }, { status: 201 })
        : Response.json({ keys: [created] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ApiKeysPanel
        initialKeys={[]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "CI" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    expect((await screen.findByTestId("api-key-plaintext")).textContent).toBe(
      "pf_test_abcdefgh_SECRET",
    );
    expect(screen.getByText(/will not be shown again/i)).toBeTruthy();
    await waitFor(() => expect(screen.getByText("CI", { selector: "span" })).toBeTruthy());
    fireEvent.click(screen.getByRole("button", { name: /saved it/i }));
    expect(screen.queryByText(/SECRET/)).toBeNull();
  });

  it("asks before revoking and says it stops working at once", async () => {
    const fetchMock = vi.fn(async () => Response.json({ keys: [] }));
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ApiKeysPanel
        initialKeys={[key({})]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Revoke" }));
    expect(screen.getByText(/immediately/)).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Revoke key" }));
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        "/api/workspace/api-keys/33333333-3333-4333-8333-333333333333",
        { method: "DELETE" },
      ),
    );
  });

  it("offers no Revoke on a key that is already revoked or expired", () => {
    // Only an active key can be revoked (api-key-list.tsx), and nothing tested that (PF-086).
    render(
      <ApiKeysPanel
        initialKeys={[
          key({ id: "aaaaaaaa-1111-4111-8111-111111111111", name: "Gone", revokedAt: past }),
          key({ id: "bbbbbbbb-2222-4222-8222-222222222222", name: "Stale", expiresAt: past }),
        ]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    expect(screen.getByText("Revoked")).toBeTruthy();
    expect(screen.getByText("Expired")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Revoke" })).toBeNull();
  });

  it("replaces the first plaintext when a second key is created, never stacks them", async () => {
    const first = key({ id: "aaaaaaaa-1111-4111-8111-111111111111", name: "CI" });
    const second = key({ id: "bbbbbbbb-2222-4222-8222-222222222222", name: "Deploy" });
    let posts = 0;
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) => {
      if (init?.method !== "POST") return Response.json({ keys: [] });
      posts += 1;
      return posts === 1
        ? Response.json({ key: first, plaintext: "pf_test_aaaaaaaa_FIRST" }, { status: 201 })
        : Response.json({ key: second, plaintext: "pf_test_bbbbbbbb_SECOND" }, { status: 201 });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(
      <ApiKeysPanel
        initialKeys={[]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "CI" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    expect((await screen.findByTestId("api-key-plaintext")).textContent).toBe(
      "pf_test_aaaaaaaa_FIRST",
    );

    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Deploy" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    await waitFor(() =>
      expect(screen.getByTestId("api-key-plaintext").textContent).toBe("pf_test_bbbbbbbb_SECOND"),
    );
    expect(screen.queryByText(/FIRST/)).toBeNull();
  });

  it("brings no plaintext back after the panel is unmounted", async () => {
    // The secret is component state and nowhere else (api-keys-panel.tsx): a fresh panel has none.
    const created = key({ name: "CI" });
    const fetchMock = vi.fn(async (_url: string, init?: RequestInit) =>
      init?.method === "POST"
        ? Response.json({ key: created, plaintext: "pf_test_abcdefgh_SECRET" }, { status: 201 })
        : Response.json({ keys: [created] }),
    );
    vi.stubGlobal("fetch", fetchMock);
    const view = render(
      <ApiKeysPanel
        initialKeys={[]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "CI" } });
    fireEvent.click(screen.getByRole("button", { name: "Create key" }));
    await screen.findByTestId("api-key-plaintext");

    view.unmount();
    render(
      <ApiKeysPanel
        initialKeys={[created]}
        initialMembers={{}}
        currentUserId={ME}
        seesWorkspaceKeys={false}
      />,
    );
    expect(screen.queryByTestId("api-key-plaintext")).toBeNull();
    expect(screen.queryByText(/SECRET/)).toBeNull();
  });
});
