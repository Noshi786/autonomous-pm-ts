/** Exercises the REAL OpenAI Agents SDK machinery (tools, guardrails, sessions, handoffs) with an offline FakeModel. */
import { readFileSync } from "node:fs";
import { beforeAll, describe, expect, it } from "vitest";
import { buildServices } from "../src/container";
import { buildGraph } from "../src/graph/workflow";
import { AgentsSdkLLM, GuardrailBlocked } from "../src/llm/agentsSdk";
import { FakeModel, FakeStats } from "../src/llm/fakeModel";
import { MockLLM } from "../src/llm/mock";
import { PMTools } from "../src/tools/pmTools";
import { memSettings } from "./helpers";

const BRIEF = readFileSync("briefs/recruitment.txt", "utf-8");
beforeAll(() => { process.env.OPENAI_AGENTS_DISABLE_TRACING = "1"; });

function make(over = {}, overplan = false) {
  const settings = memSettings(over);
  const tools = new PMTools(buildServices(settings), settings);
  const stats = new FakeStats();
  const llm = new AgentsSdkLLM({ tools, settings, modelFor: (n) => new FakeModel(n, new MockLLM(overplan), stats) });
  return { settings, tools, stats, llm, app: buildGraph(llm, tools, settings) };
}
const run = (app: ReturnType<typeof make>["app"], extra = {}) =>
  app.invoke({ brief: BRIEF, mode: "full", simulate: true, simulate_days: 21, seed: 7, ...extra }, { recursionLimit: 80 });

describe("Agents SDK backend", () => {
  it("runs the whole graph through Agent + run()", async () => {
    const e = make();
    const out = await run(e.app);
    expect(out.plan_valid).toBe(true);
    expect(out.report_path).toBeTruthy();
    expect(e.llm.stats.runs).toBeGreaterThanOrEqual(6);
  });

  it("agents call function tools (agent -> tool -> service -> Turso)", async () => {
    const e = make();
    await run(e.app);
    expect(e.stats.toolCalls).toContain("get_capacity_summary"); // planner
    expect(e.stats.toolCalls).toContain("get_workload"); // allocator
  });

  it("uses supplied context instead of repeatedly calling read-only tools with Gemini", async () => {
    const e = make({ llmProvider: "gemini" });
    const out = await e.app.invoke({ brief: BRIEF, mode: "plan_only" }, { recursionLimit: 80 });
    expect(out.plan_valid).toBe(true);
    expect(e.stats.toolCalls).toEqual([]);
  });

  it("persists chat threads (sessions) in Turso", async () => {
    const e = make();
    const out = await run(e.app);
    const repo = e.tools.s.sessions;
    expect(await repo.count(`p${out.project_id}:planner`)).toBeGreaterThan(0);
    expect(await repo.count(`p${out.project_id}:monitor`)).toBeGreaterThan(0);
    expect(await repo.count(`p${out.project_id}:reporter`)).toBeGreaterThan(0);
  });

  it("the planner remembers earlier attempts when replanning (same session)", async () => {
    const e = make({}, true); // over-plans first -> validator fails -> replan
    const out = await e.app.invoke({ brief: BRIEF, mode: "plan_only" }, { recursionLimit: 80 });
    expect(out.plan_attempts).toBeGreaterThanOrEqual(2);
    const turns = (await e.tools.s.sessions.list(`p${out.project_id}:planner`)).filter((j) => JSON.parse(j).role === "user");
    expect(turns.length).toBeGreaterThanOrEqual(2); // both attempts live in one thread
  });

  it("hands off to the escalation analyst when SPI is very low", async () => {
    const e = make();
    await run(e.app);
    expect(e.stats.handoffs).toContain("transfer_to_escalation_analyst");
  });

  it("input guardrail blocks a meaningless brief before the agent runs", async () => {
    const e = make();
    await expect(e.app.invoke({ brief: "hi", mode: "full" })).rejects.toThrow(GuardrailBlocked);
  });

  it("output guardrail rejects a bad plan and the agent retries", async () => {
    const e = make();
    e.stats.badPlanPending = true; // first plan contains a 0-hour task
    const out = await e.app.invoke({ brief: BRIEF, mode: "plan_only" }, { recursionLimit: 80 });
    expect(e.llm.stats.guardrailRetries).toBe(1);
    expect(out.plan_valid).toBe(true);
  });

  it("memory survives a later monitor run (reporter sees its earlier report)", async () => {
    const e = make();
    const first = await run(e.app);
    const before = await e.tools.s.sessions.count(`p${first.project_id}:reporter`);
    await e.app.invoke({ mode: "monitor", project_id: first.project_id, as_of: first.as_of }, { recursionLimit: 80 });
    expect(await e.tools.s.sessions.count(`p${first.project_id}:reporter`)).toBeGreaterThan(before);
  });
});
