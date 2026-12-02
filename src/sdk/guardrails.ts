/**
 * Guardrails: validations that run alongside an agent (input) or on its final answer (output).
 * If `tripwireTriggered` is true the SDK aborts the run by throwing a *TripwireTriggered error.
 */
import type { PMContext } from "./context.js";

export interface GuardrailOut { tripwireTriggered: boolean; outputInfo: unknown }

export const INPUT_GUARDRAILS = {
  /** Reject empty / meaningless briefs before spending tokens (runs in parallel with the agent). */
  brief_quality: {
    name: "brief_quality",
    execute: async ({ context }: { context: { context: PMContext } }): Promise<GuardrailOut> => {
      const brief = (context.context?.brief ?? "").trim();
      const words = brief.split(/\s+/).filter(Boolean).length;
      return { tripwireTriggered: words < 8, outputInfo: { words, reason: "A project brief needs at least 8 words (goal, team, timeline)." } };
    },
  },
};

export const OUTPUT_GUARDRAILS = {
  /** Reject absurd plans: no tasks, duplicate keys, non-positive or huge estimates, missing roles. */
  plan_sanity: {
    name: "plan_sanity",
    execute: async ({ agentOutput }: { agentOutput: unknown }): Promise<GuardrailOut> => {
      const tasks = (agentOutput as { tasks?: Array<{ key: string; estimated_hours: number; role_required: string }> })?.tasks;
      if (!Array.isArray(tasks)) return { tripwireTriggered: false, outputInfo: "not a plan" };
      const problems: string[] = [];
      if (!tasks.length) problems.push("plan has no tasks");
      const keys = new Set<string>();
      for (const t of tasks) {
        if (keys.has(t.key)) problems.push(`duplicate key ${t.key}`);
        keys.add(t.key);
        if (!(t.estimated_hours > 0 && t.estimated_hours <= 200)) problems.push(`${t.key}: estimated_hours ${t.estimated_hours} is outside (0, 200]`);
        if (!t.role_required?.trim()) problems.push(`${t.key}: missing role_required`);
      }
      return { tripwireTriggered: problems.length > 0, outputInfo: problems };
    },
  },
};
