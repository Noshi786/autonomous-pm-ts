/** Thin wrapper around the OpenAI SDK. Agents only see `structured()`. */
import OpenAI from "openai";
import { zodResponseFormat } from "openai/helpers/zod";
import type { Settings } from "../config.js";
import type { Spec } from "../agents/schemas.js";

/** Names of the read-only function tools an agent may call (see src/sdk/tools.ts). */
export type ToolName = "get_capacity_summary" | "get_workload" | "list_tasks" | "get_progress" | "list_risks" | "recover";

/**
 * Declarative per-agent capabilities. Agents say WHAT they need (tools, guardrails, memory, handoffs);
 * the backend decides HOW. The Agents-SDK backend honours all of it; the plain OpenAI and mock backends ignore it.
 */
export interface CallOptions {
  agent?: string;
  projectId?: number;
  asOf?: string;
  brief?: string;
  tools?: ToolName[];
  inputGuardrails?: Array<"brief_quality">;
  outputGuardrails?: Array<"plan_sanity">;
  handoffs?: Array<"escalation_analyst">;
  /** Conversation memory key; same key => the agent remembers earlier turns (persisted in Turso/local DB). */
  session?: string;
  agentsAsTools?: Array<"escalation_analyst">;
  requireRecoveryApproval?: boolean;
  stream?: boolean;
}

export interface LLM {
  structured<T>(system: string, instruction: string, spec: Spec<T>, context?: Record<string, unknown>, opts?: CallOptions): Promise<T>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Calls OpenAI with Structured Outputs (zod schema -> validated object) and retries. */
export class OpenAILLM implements LLM {
  private client: OpenAI;
  constructor(apiKey: string, private model: string, baseURL?: string, private maxRetries = 3) {
    this.client = new OpenAI({ apiKey, baseURL });
  }

  async structured<T>(system: string, instruction: string, spec: Spec<T>, context?: Record<string, unknown>): Promise<T> {
    const user = context ? `${instruction}\n\nCONTEXT (JSON):\n${JSON.stringify(context, null, 2)}` : instruction;
    let last: unknown;
    for (let attempt = 1; attempt <= this.maxRetries; attempt++) {
      try {
        const resp = await this.client.chat.completions.parse({
          model: this.model,
          messages: [{ role: "system", content: system }, { role: "user", content: user }],
          response_format: zodResponseFormat(spec.schema as any, spec.name),
        });
        const msg = resp.choices[0].message;
        if (msg.refusal) throw new Error(`Model refused: ${msg.refusal}`);
        if (!msg.parsed) throw new Error("Model returned no parsed output");
        return msg.parsed as T;
      } catch (e) {
        last = e;
        console.warn(`LLM call failed (attempt ${attempt}/${this.maxRetries}): ${(e as Error).message}`);
        await sleep(Math.min(2 ** attempt * 1000, 8000));
      }
    }
    throw new Error(`LLM call failed after ${this.maxRetries} attempts: ${(last as Error)?.message}`);
  }
}

export interface MakeLlmOptions { mock?: boolean; mockOverplan?: boolean; mockSdk?: boolean; backend?: "agents" | "openai" }

export async function makeLlm(settings: Settings, tools: import("../tools/pmTools.js").PMTools, o: MakeLlmOptions = {}): Promise<LLM> {
  if (o.mock) {
    const { MockLLM } = await import("./mock.js");
    return new MockLLM(o.mockOverplan);
  }
  if (o.mockSdk) {
    // Real Agents SDK pipeline (tools, guardrails, sessions, handoffs) but with an offline fake model.
    process.env.OPENAI_AGENTS_DISABLE_TRACING = "1";
    const { MockLLM } = await import("./mock.js");
    const { FakeModel } = await import("./fakeModel.js");
    const { AgentsSdkLLM } = await import("./agentsSdk.js");
    const mock = new MockLLM(o.mockOverplan);
    return new AgentsSdkLLM({ tools, settings, modelFor: (name) => new FakeModel(name, mock) });
  }
  if (settings.llmProvider === "gemini") {
    if (!settings.geminiApiKey) {
      console.error("GEMINI_API_KEY is not set. Add it to .env or run with --mock.");
      process.exit(1);
    }
  } else if (!settings.openaiApiKey) {
    console.error("OPENAI_API_KEY is not set. Add it to .env or run with --mock.");
    process.exit(1);
  }
  if ((o.backend ?? settings.llmBackend) === "openai") {
    if (settings.llmProvider === "gemini")
      return new OpenAILLM(settings.geminiApiKey!, settings.geminiModel, settings.geminiBaseUrl, settings.openaiMaxRetries);
    return new OpenAILLM(settings.openaiApiKey!, settings.openaiModel, settings.openaiBaseUrl, settings.openaiMaxRetries);
  }
  const { AgentsSdkLLM } = await import("./agentsSdk.js");
  return new AgentsSdkLLM({ tools, settings });
}
