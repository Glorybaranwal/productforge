// @vitest-environment jsdom
/**
 * The upload path in SourcesPanel (PF-023). It was the one branch of the panel with no test: the
 * server reads PDFs and Word files, so the body has to go as multipart FormData, and a JSON content
 * type here would strip the boundary and break the upload (PF-080).
 */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { SourcesPanel } from "@/components/discovery/sources-panel";

// `useAction` refreshes server data after a call; `refresh` is the only router method it touches.
const { refresh } = vi.hoisted(() => ({ refresh: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

const PROJECT = "55555555-5555-4555-8555-555555555555";
const CHOOSER = "Upload a PDF, Word or text file";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  refresh.mockClear();
});

describe("SourcesPanel upload (PF-023)", () => {
  it("posts the chosen file as FormData, with no content type to break the boundary", async () => {
    const fetchMock = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({}));
    vi.stubGlobal("fetch", fetchMock);
    render(<SourcesPanel projectId={PROJECT} sources={[]} locked={false} />);

    const file = new File(["a brief"], "brief.pdf", { type: "application/pdf" });
    fireEvent.change(screen.getByLabelText(CHOOSER), { target: { files: [file] } });

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`/api/projects/${PROJECT}/sources`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBeInstanceOf(FormData);
    expect((init?.body as FormData).get("file")).toBe(file);
    // multipart sets its own content type, boundary included; apiRequest must not add one.
    expect(init?.headers).not.toHaveProperty("content-type");
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("does nothing when the chooser is dismissed without picking a file", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    render(<SourcesPanel projectId={PROJECT} sources={[]} locked={false} />);

    fireEvent.change(screen.getByLabelText(CHOOSER), { target: { files: [] } });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(refresh).not.toHaveBeenCalled();
  });
});
