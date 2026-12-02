import { Annotation } from "@langchain/langgraph";
import type { Issue } from "../services/validationService.js";
import type { ProgressSummary } from "../services/progressService.js";
import type { Risk } from "../models/schemas.js";

/** Shared graph state. Fields without a reducer are last-write-wins; `trace` accumulates. */
export const PMAnnotation = Annotation.Root({
  // inputs
  brief: Annotation<string>(),
  mode: Annotation<"full" | "plan_only" | "monitor">(),
  simulate: Annotation<boolean>(),
  simulate_days: Annotation<number>(),
  seed: Annotation<number>(),
  start_date: Annotation<string>(),
  as_of: Annotation<string>(),
  // produced by agents
  project_id: Annotation<number>(),
  analysis: Annotation<Record<string, unknown>>(),
  plan_attempts: Annotation<number>(),
  recovery_attempts: Annotation<number>(),
  plan_valid: Annotation<boolean>(),
  issues: Annotation<Issue[]>(),
  progress: Annotation<ProgressSummary>(),
  insight: Annotation<{ summary: string; concerns: string[] }>(),
  risks: Annotation<Risk[]>(),
  risks_history: Annotation<Risk[]>(),
  recovery_actions: Annotation<string[]>(),
  report_path: Annotation<string>(),
  report_markdown: Annotation<string>(),
  // accumulating log of what each agent did
  trace: Annotation<string[]>({ reducer: (a, b) => a.concat(b), default: () => [] }),
});

export type PMState = typeof PMAnnotation.State;
export type PMUpdate = typeof PMAnnotation.Update;
