/** End-to-end LangGraph run using the offline MockLLM (no API key needed). */
import { readFileSync, existsSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { buildServices } from "../src/container";
import { buildGraph } from "../src/graph/workflow";
import { MockLLM } from "../src/llm/mock";
import { PMTools } from "../src/tools/pmTools";
import { memSettings } from "./helpers";

const BRIEF = readFileSync("briefs/recruitment.txt", "utf-8");
const make = (over = {}) => {
  const s = memSettings(over);
  return { s, tools: new PMTools(buildServices(s), s) };
};

describe("graph (mock LLM)", () => {
  it("runs the full flow with simulated delays", async () => {
    const { s, tools } = make();
    const out = await buildGraph(new MockLLM(), tools, s).invoke({ brief: BRIEF, mode: "full", simulate: true, simulate_days: 21, seed: 7 });
    expect(out.plan_valid).toBe(true);
    expect(existsSync(out.report_path)).toBe(true);
    expect(out.progress.actual_pct).toBeGreaterThan(0);
    expect(out.risks.length).toBeGreaterThan(0);
    expect((await tools.s.logs.listLogs(out.project_id)).length).toBeGreaterThan(0);
    expect(await tools.listMembers(out.project_id)).toHaveLength(4);
  });

  it("replans when the first plan is invalid", async () => {
    const { s, tools } = make();
    const out = await buildGraph(new MockLLM(true), tools, s).invoke({ brief: BRIEF, mode: "plan_only" });
    expect(out.plan_attempts).toBeGreaterThanOrEqual(2);
    expect(out.plan_valid).toBe(true);
  });

  it("re-monitors a saved project", async () => {
    const { s, tools } = make();
    const app = buildGraph(new MockLLM(), tools, s);
    const first = await app.invoke({ brief: BRIEF, mode: "plan_only" });
    const again = await app.invoke({ mode: "monitor", project_id: first.project_id });
    expect(again.report_path).toBeTruthy();
  });

  it("runs recovery when risks exceed the threshold", async () => {
    const { s, tools } = make({ riskReplanThreshold: 1 });
    const out = await buildGraph(new MockLLM(), tools, s).invoke({ brief: BRIEF, mode: "full", simulate: true, simulate_days: 21, seed: 7 });
    expect(out.recovery_attempts).toBe(1);
    expect(out.recovery_actions.length).toBeGreaterThan(0);
  });
});
