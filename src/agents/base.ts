import type { LLM } from "../llm/client";
import type { PMUpdate, PMState } from "../graph/state";
import type { PMTools } from "../tools/pmTools";

/** Agents hold prompts + orchestration only. All data access goes through `this.tools`. */
export abstract class BaseAgent {
  abstract readonly name: string;
  constructor(protected llm: LLM, protected tools: PMTools) {}

  protected async log(projectId: number | null | undefined, message: string): Promise<string> {
    console.log(`[${this.name}] ${message}`);
    await this.tools.log(projectId ?? null, this.name, message);
    return `${this.name}: ${message}`;
  }

  abstract run(state: PMState): Promise<PMUpdate>;
}
