import { Agent } from "@openai/agents";
import type { Model } from "@openai/agents";
import type { ZodType } from "zod";

/** Specialist agents a main agent can hand the conversation to (Agents SDK "handoffs"). */
export const SPECIALISTS = {
  escalation_analyst: {
    handoffDescription: "Hand off here when the schedule performance index (SPI) is below 0.8 or critical-path work is slipping badly.",
    instructions: `You are the Escalation Analyst. The project is seriously behind plan. Using the metrics already in the
conversation (do not recompute), explain the most likely root causes and the most urgent actions, naming specific tasks.
Give a summary of 3-4 sentences and a concern list; put urgent actions in the concerns, most urgent first.`,
  },
} as const;

export function buildSpecialist(name: keyof typeof SPECIALISTS, outputType: ZodType, model: string | Model) {
  const s = SPECIALISTS[name];
  return new Agent({ name, instructions: s.instructions, handoffDescription: s.handoffDescription, outputType: outputType as any, model });
}
