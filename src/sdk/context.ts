import type { PMTools } from "../tools/pmTools";

/**
 * The Agents SDK "context": a plain object you pass to run(). It is NOT sent to the model.
 * Tools and guardrails receive it, which is how they reach our PMTools (-> services -> SQLite).
 */
export interface PMContext {
  tools: PMTools;
  projectId?: number;
  asOf?: string;
  brief?: string;
}
