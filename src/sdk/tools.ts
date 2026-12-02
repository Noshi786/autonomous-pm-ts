/**
 * Agents SDK function tools. Each one is a thin wrapper: tool -> PMTools -> service -> repository -> Turso.
 * They take no arguments; project id / date come from the run context, so the model cannot touch other projects.
 */
import { tool } from "@openai/agents";
import { z } from "zod";
import type { ToolName } from "../llm/client.js";
import type { PMContext } from "./context.js";

const noArgs = z.object({});
const mk = (name: ToolName, description: string, fn: (c: PMContext) => Promise<unknown>) =>
  tool({
    name, description, parameters: noArgs,
    execute: async (_input, runCtx) => {
      const c = runCtx?.context as PMContext;
      if (c?.projectId === undefined) return JSON.stringify({ error: "project not created yet" });
      return JSON.stringify(await fn(c));
    },
  });

export const SDK_TOOLS: Record<ToolName, ReturnType<typeof mk>> = {
  get_capacity_summary: mk("get_capacity_summary", "Team roles, headcount and capacity hours for the project window.", (c) => c.tools.getCapacitySummary(c.projectId!)),
  get_workload: mk("get_workload", "Assigned hours vs capacity per team member.", (c) => c.tools.getWorkload(c.projectId!)),
  list_tasks: mk("list_tasks", "All tasks with assignee, dates, status and progress.", (c) => c.tools.listTasks(c.projectId!)),
  get_progress: mk("get_progress", "Planned vs actual progress as of the current date.", (c) => c.tools.getProgress(c.projectId!, c.asOf!)),
  list_risks: mk("list_risks", "Currently flagged risks with severity.", (c) => c.tools.listRisks(c.projectId!)),
  recover: tool({
    name: "recover",
    description: "Rebalance workload and re-baseline the remaining work. Requires human approval.",
    parameters: noArgs,
    needsApproval: true,
    execute: async (_input, runCtx) => {
      const c = runCtx?.context as PMContext;
      if (c?.projectId === undefined || !c.asOf) return JSON.stringify({ error: "project or as-of date not available" });
      return JSON.stringify(await c.tools.recover(c.projectId, c.asOf));
    },
  }),
};
