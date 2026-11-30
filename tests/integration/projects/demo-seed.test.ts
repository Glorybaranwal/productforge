import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { createDemoClient } from "@/src/ai/demo/demo-client";
import { getLLMClient, setLLMClient } from "@/src/ai/llm-client";
import { DEMO_PROJECT_NAME, seedDemoProject } from "@/src/modules/projects/demo-seed";
import { createProject, listProjects } from "@/src/modules/projects/service";
import { getDiscoveryState, runDiscovery } from "@/src/modules/requirements/discovery-service";
import { addSource } from "@/src/modules/sources/service";
import { getPrdState } from "@/src/modules/prd/service";
import { getSprintBoard } from "@/src/modules/sprints/service";
import { getBacklogState } from "@/src/modules/stories/service";
import { AppError } from "@/src/lib/errors";
import { transact } from "@/src/db/store";
import { confirmRequirements } from "@/src/modules/requirements/discovery-service";
import { resolveQuestion } from "@/src/modules/requirements/service";
import { generatePrd } from "@/src/modules/prd/service";
import { sourceRepository } from "@/src/modules/sources/repository";
import { addStory, rejectStory } from "@/src/modules/stories/service";
import { makeContext, resetDb } from "@/tests/helpers/context";

const DEMO_INPUT = {
  name: DEMO_PROJECT_NAME,
  domain: "Fintech",
  audience: "Retail banking customers",
  teamSize: 5,
  sprintLengthDays: 14,
};

beforeEach(() => {
  resetDb();
  setLLMClient(undefined);
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("seedDemoProject", () => {
  it("builds a worked project: approved requirements, PRD and stories, planned sprints", async () => {
    const ctx = await makeContext("owner");
    const { projectId, created } = await seedDemoProject(ctx);
    expect(created).toBe(true);

    const projects = await listProjects(ctx);
    expect(projects).toHaveLength(1);
    expect(projects[0]!.name).toBe(DEMO_PROJECT_NAME);

    const discovery = await getDiscoveryState(ctx, projectId);
    expect(discovery.sources.map((s) => s.name)).toEqual(["Kickoff notes"]);
    expect(discovery.discovery?.status).toBe("confirmed");
    expect(discovery.requirements.length).toBeGreaterThan(0);
    expect(discovery.requirements.every((r) => r.status === "APPROVED")).toBe(true);
    expect(discovery.questions.some((q) => q.state === "open")).toBe(false);

    const prd = await getPrdState(ctx, projectId);
    expect(prd.versions[0]!.status).toBe("APPROVED");

    const backlog = await getBacklogState(ctx, projectId);
    expect(backlog.stories.length).toBeGreaterThan(0);
    expect(backlog.stories.some((s) => s.status === "APPROVED")).toBe(true);

    expect(backlog.stories.every((s) => s.criteria.length > 0 && s.tasks.length > 0)).toBe(true);

    const board = await getSprintBoard(ctx, projectId);
    expect(board.sprints.length).toBeGreaterThan(0);
    expect(board.sprints.some((sp) => sp.stories.length > 0)).toBe(true);
  });

  it("is idempotent: a second call returns the same project and creates nothing", async () => {
    const ctx = await makeContext("owner");
    const first = await seedDemoProject(ctx);
    const second = await seedDemoProject(ctx);
    expect(second).toEqual({ projectId: first.projectId, created: false, completed: [] });
    expect(await listProjects(ctx)).toHaveLength(1);
  });

  it("finishes a half-built project: runs only the missing steps, then changes nothing", async () => {
    const ctx = await makeContext("owner");
    const project = await createProject(ctx, {
      name: DEMO_PROJECT_NAME,
      domain: "Fintech",
      audience: "Retail banking customers",
      teamSize: 5,
      sprintLengthDays: 14,
    });
    await addSource(ctx, project.id, {
      name: "Kickoff notes",
      text: "Customers can view transactions.",
    });

    const resumed = await seedDemoProject(ctx);
    expect(resumed.projectId).toBe(project.id);
    expect(resumed.created).toBe(false);
    expect(resumed.completed).toEqual([
      "run discovery",
      "resolve questions",
      "confirm requirements (Gate 1)",
      "generate PRD",
      "approve PRD (Gate 2)",
      "generate backlog",
      "approve stories",
      "plan sprints",
    ]);
    expect((await getPrdState(ctx, project.id)).versions[0]!.status).toBe("APPROVED");
    const counts = async () => ({
      projects: (await listProjects(ctx)).length,
      requirements: (await getDiscoveryState(ctx, project.id)).requirements.length,
      stories: (await getBacklogState(ctx, project.id)).stories.length,
      sprints: (await getSprintBoard(ctx, project.id)).sprints.length,
    });
    const before = await counts();
    expect(before.stories).toBeGreaterThan(0);
    expect(before.sprints).toBeGreaterThan(0);

    expect(await seedDemoProject(ctx)).toEqual({
      projectId: project.id,
      created: false,
      completed: [],
    });
    expect(await counts()).toEqual(before);
  });

  it("resumes after a discovery run: keeps that discovery and runs every later step", async () => {
    const ctx = await makeContext("owner");
    const { projectId } = await seedDemoProject(ctx);
    // A fresh workspace seeded fully is complete; a second one stopped after Gate 1 resumes after it.
    const ctx2 = await makeContext("owner");
    const p = await createProject(ctx2, {
      name: DEMO_PROJECT_NAME,
      domain: "Fintech",
      audience: "Retail banking customers",
      teamSize: 5,
      sprintLengthDays: 14,
    });
    await addSource(ctx2, p.id, {
      name: "Kickoff notes",
      text: "Customers can view transactions.",
    });
    await runDiscovery(ctx2, p.id, null);
    const out = await seedDemoProject(ctx2);
    expect(out.completed[0]).toBe("resolve questions");
    expect(out.completed).not.toContain("run discovery");
    expect(out.completed).not.toContain("add source");
    expect(projectId).not.toBe(p.id);
  });

  it("needs a manager role", async () => {
    const ctx = await makeContext("developer");
    await expect(seedDemoProject(ctx)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await listProjects(ctx)).toHaveLength(0);
  });

  it("restores the LLM client in effect before the call, on success and on failure", async () => {
    const mine = createDemoClient();
    setLLMClient(mine);
    await seedDemoProject(await makeContext("owner"));
    expect(getLLMClient()).toBe(mine);

    await expect(seedDemoProject(await makeContext("developer"))).rejects.toThrow();
    expect(getLLMClient()).toBe(mine);
  });
});

describe("a step that throws (PF-085)", () => {
  it("names the step and keeps the error's code, so the cause is not flattened to a 500", async () => {
    const ctx = await makeContext("owner");
    vi.spyOn(sourceRepository, "insert").mockRejectedValue(
      new AppError("CONFLICT", "that source is already there", { sourceId: "s1" }),
    );
    const err = await seedDemoProject(ctx).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err).toMatchObject({
      code: "CONFLICT",
      // The step's name, and the original message kept after it.
      message: 'Seed step "add source" failed: that source is already there',
      details: { sourceId: "s1" },
    });
  });

  it("wraps a plain error the same way and keeps the original as its cause", async () => {
    const ctx = await makeContext("owner");
    const cause = new Error("the store went away");
    vi.spyOn(sourceRepository, "insert").mockRejectedValue(cause);
    const err = (await seedDemoProject(ctx).catch((e: unknown) => e)) as Error;
    expect(err).not.toBeInstanceOf(AppError);
    expect(err.message).toBe('Seed step "add source" failed: the store went away');
    expect(err.cause).toBe(cause);
  });
});

describe("resuming (PF-085)", () => {
  it("does not regenerate the backlog because of a rejected story", async () => {
    const ctx = await makeContext("owner");
    const { projectId } = await seedDemoProject(ctx);
    const before = await getBacklogState(ctx, projectId);

    // A story added by hand carries no criteria or tasks, and rejecting it leaves it that way.
    // Counting it in the need-check made every later run regenerate the whole backlog.
    const added = await addStory(ctx, projectId, {
      epicId: before.stories[0]!.epicId,
      title: "Export to PDF",
      asA: "customer",
      iWant: "to export a report as PDF",
      soThat: "I can file it",
      priority: "could",
      requirementCodes: [before.stories[0]!.requirementCodes[0]!],
    });
    const asStored = (await getBacklogState(ctx, projectId)).stories.find(
      (st) => st.id === added.id,
    );
    expect(asStored?.criteria).toHaveLength(0);
    expect(asStored?.tasks).toHaveLength(0);
    await rejectStory(ctx, added.id, { reason: "Out of scope for the demo" });

    const resumed = await seedDemoProject(ctx);
    expect(resumed.completed).toEqual([]);
    // And nothing was regenerated: the live stories are the ones from the first run.
    const after = await getBacklogState(ctx, projectId);
    expect(
      after.stories
        .filter((st) => st.status !== "REJECTED")
        .map((st) => st.id)
        .sort(),
    ).toEqual(before.stories.map((st) => st.id).sort());
  });

  it("approves a PRD that was generated but never approved, and nothing else", async () => {
    const ctx = await makeContext("owner");
    const project = await createProject(ctx, DEMO_INPUT);
    await addSource(ctx, project.id, {
      name: "Kickoff notes",
      text: "Customers view transactions.",
    });
    await runDiscovery(ctx, project.id, null);
    for (const q of (await getDiscoveryState(ctx, project.id)).questions)
      await resolveQuestion(ctx, q.id, { state: "skipped" });
    await confirmRequirements(ctx, project.id);
    await generatePrd(ctx, project.id, null);
    const drafted = await getPrdState(ctx, project.id);
    expect(drafted.versions).toHaveLength(1);
    expect(drafted.versions[0]!.status).not.toBe("APPROVED");

    const resumed = await seedDemoProject(ctx);
    expect(resumed.completed[0]).toBe("approve PRD (Gate 2)");
    expect(resumed.completed).not.toContain("generate PRD");
    expect((await getPrdState(ctx, project.id)).versions[0]!.status).toBe("APPROVED");
  });

  it("plans sprints for a project that has stories but no sprints, and nothing else", async () => {
    const ctx = await makeContext("owner");
    const { projectId } = await seedDemoProject(ctx);
    // The reachable state this covers: the sprints were deleted, the rest of the project stands.
    await transact((state) => {
      state.sprints = state.sprints.filter((sp) => sp.projectId !== projectId);
    });
    expect((await getSprintBoard(ctx, projectId)).sprints).toHaveLength(0);

    const resumed = await seedDemoProject(ctx);
    expect(resumed.completed).toEqual(["plan sprints"]);
    expect((await getSprintBoard(ctx, projectId)).sprints.length).toBeGreaterThan(0);
  });
});
