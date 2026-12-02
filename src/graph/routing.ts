/** Supervisor logic: pure routing functions used as LangGraph conditional edges. */
import type { Settings } from "../config.js";
import type { PMState } from "./state.js";

export const routeStart = (s: PMState): "monitor" | "brief_analyzer" =>
  s.mode === "monitor" && s.project_id ? "monitor" : "brief_analyzer";

export function routeAfterValidation(s: PMState, settings: Settings): "planner" | "reporter" | "simulate_progress" | "monitor" {
  if (!s.plan_valid && (s.plan_attempts ?? 0) < settings.maxPlanAttempts) return "planner"; // replan loop
  if ((s.mode ?? "full") === "plan_only") return "reporter";
  return s.simulate ? "simulate_progress" : "monitor";
}

export function routeAfterRisk(s: PMState, settings: Settings): "recovery" | "reporter" {
  const severe = (s.risks ?? []).filter((r) => r.severity === "high" || r.severity === "critical");
  return severe.length >= settings.riskReplanThreshold && (s.recovery_attempts ?? 0) < settings.maxRecoveryAttempts ? "recovery" : "reporter";
}
