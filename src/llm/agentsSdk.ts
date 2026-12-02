
import {
  Agent, InputGuardrailTripwireTriggered, MCPServerStreamableHttp, OpenAIConversationsSession,
  OutputGuardrailTripwireTriggered, ConsoleSpanExporter, BatchTraceProcessor,
  run, setDefaultOpenAIClient, setDefaultOpenAIKey, setOpenAIAPI, setTracingDisabled,
  setTraceProcessors,
  type Model, type Session,
} from "@openai/agents";
import OpenAI from "openai";
import type { Spec } from "../agents/schemas.js";
import type { Settings } from "../config.js";
import type { PMContext } from "../sdk/context.js";
import { INPUT_GUARDRAILS, OUTPUT_GUARDRAILS } from "../sdk/guardrails.js";
import { TursoSession } from "../sdk/tursoSession.js";
import { buildSpecialist } from "../sdk/specialists.js";
import { SDK_TOOLS } from "../sdk/tools.js";
import type { PMTools } from "../tools/pmTools.js";
import type { CallOptions, LLM } from "./client.js";

export class GuardrailBlocked extends Error {}
export class ApprovalRequired extends Error {}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rateLimitWait = (message: string) =>
  message.match(/"retryDelay"\s*:\s*"(\d+)s"/i)?.[1] ??
  message.match(/retry in (\d+(?:\.\d+)?)s/i)?.[1];

export interface AgentsSdkOptions {
  tools: PMTools;
  settings: Settings;
  /** Inject a custom Model per schema name (used for the offline FakeModel). Omit to use OpenAI. */
  modelFor?: (specName: string) => Model;
}

export class AgentsSdkLLM implements LLM {
  readonly stats = { runs: 0, guardrailRetries: 0 };
  private serverSessions = new Map<string, Session>();

  constructor(private o: AgentsSdkOptions) {
    const s = o.settings;
    setTracingDisabled(!s.tracingEnabled);
    if (s.tracingEnabled)
      setTraceProcessors([new BatchTraceProcessor(new ConsoleSpanExporter())]);
    if (!o.modelFor) {
      if (s.llmProvider === "gemini" && s.geminiApiKey) {
        setDefaultOpenAIClient(new OpenAI({ apiKey: s.geminiApiKey, baseURL: s.geminiBaseUrl }));
        setOpenAIAPI("chat_completions");
      } else if (s.openaiApiKey) {
        if (s.openaiBaseUrl) {
          setDefaultOpenAIClient(new OpenAI({ apiKey: s.openaiApiKey, baseURL: s.openaiBaseUrl }));
          setOpenAIAPI("chat_completions");
        } else setDefaultOpenAIKey(s.openaiApiKey);
      }
    }
  }

  private sessionFor(key: string): Session {
    if (this.o.settings.useServerConversations && this.o.settings.llmProvider !== "gemini") {
      if (!this.serverSessions.has(key)) this.serverSessions.set(key, new OpenAIConversationsSession());
      return this.serverSessions.get(key)!;
    }
    return new TursoSession(this.o.tools.s.sessions, key);
  }

  async structured<T>(system: string, instruction: string, spec: Spec<T>, context?: Record<string, unknown>, opts: CallOptions = {}): Promise<T> {
    const model: string | Model = this.o.modelFor
      ? this.o.modelFor(spec.name)
      : this.o.settings.llmProvider === "gemini"
        ? this.o.settings.geminiModel
        : this.o.settings.openaiModel;
    const mcpServers = this.o.settings.mcpServerUrl
      ? [new MCPServerStreamableHttp({ name: "configured-mcp", url: this.o.settings.mcpServerUrl })]
      : [];
    // Gemini receives this tool data in the prompt context already; exposing the
    // same read-only tools can cause repeated tool calls with the OpenAI-compatible API.
    const agentTools = (this.o.settings.llmProvider === "gemini" ? [] : opts.tools ?? []).map((n) => SDK_TOOLS[n]);
    if (opts.agentsAsTools?.includes("escalation_analyst")) {
      const specialist = buildSpecialist("escalation_analyst", spec.schema, model);
      agentTools.push(specialist.asTool({
        toolName: "consult_escalation_analyst",
        toolDescription: "Ask the escalation analyst for a specialist interpretation.",
      }) as any);
    }
    const agent = new Agent<PMContext, any>({
      name: opts.agent ?? spec.name,
      instructions: system,
      model,
      outputType: spec.schema as any,
      tools: agentTools,
      mcpServers,
      handoffs: (opts.handoffs ?? []).map((n) => buildSpecialist(n, spec.schema, model)),
      inputGuardrails: (opts.inputGuardrails ?? []).map((n) => INPUT_GUARDRAILS[n] as any),
      outputGuardrails: (opts.outputGuardrails ?? []).map((n) => OUTPUT_GUARDRAILS[n] as any),
    });
    agent.on("agent_start", (_ctx, started) => {
      console.log(`[lifecycle] agent_start ${started.name}`);
    });
    agent.on("agent_end", (_ctx, output) => {
      console.log(`[lifecycle] agent_end ${agent.name}: ${typeof output === "string" ? output.slice(0, 120) : ""}`);
    });
    agent.on("agent_tool_start", (_ctx, tool, details) => {
      const callId = "callId" in details.toolCall ? details.toolCall.callId : "id" in details.toolCall ? details.toolCall.id : "";
      console.log(`[lifecycle] tool_start ${tool.name ?? "unknown"} ${callId ?? ""}`);
    });
    agent.on("agent_tool_end", (_ctx, tool, result) => {
      console.log(`[lifecycle] tool_end ${tool.name ?? "unknown"} ${result.slice(0, 120)}`);
    });
    const pmCtx: PMContext = { tools: this.o.tools, projectId: opts.projectId, asOf: opts.asOf, brief: opts.brief };
    const session = opts.session && opts.projectId !== undefined ? this.sessionFor(`p${opts.projectId}:${opts.session}`) : undefined;
    const base = context ? `${instruction}\n\nCONTEXT (JSON):\n${JSON.stringify(context, null, 2)}` : instruction;

    let user = base;
    let last: unknown;
    const max = this.o.settings.openaiMaxRetries;
    for (let attempt = 1; attempt <= max; attempt++) {
      try {
        this.stats.runs++;
        for (const server of mcpServers) await server.connect();
        let res;
        if (opts.stream) {
          const streamed = await run(agent, user, { context: pmCtx, session, maxTurns: this.o.settings.agentsMaxTurns, stream: true });
          for await (const event of streamed) {
            if (event.type === "raw_model_stream_event") {
              const data = (event as any).data;
              const text = typeof data?.delta === "string" ? data.delta : "";
              if (text) process.stdout.write(text);
            }
          }
          res = streamed;
        } else {
          res = await run(agent, user, { context: pmCtx, session, maxTurns: this.o.settings.agentsMaxTurns });
        }
        if (res.interruptions?.length)
          throw new ApprovalRequired(`Human approval is required for ${res.interruptions.map((i) => i.name ?? i.rawItem.type).join(", ")}`);
        for (const server of mcpServers) await server.close();
        if (res.finalOutput == null) throw new Error("Agent returned no final output");
        return spec.schema.parse(res.finalOutput);
      } catch (e) {
        if (e instanceof InputGuardrailTripwireTriggered)
          throw new GuardrailBlocked(`Input guardrail blocked the run: ${JSON.stringify((e as any).result?.output?.outputInfo)}`);
        if (e instanceof OutputGuardrailTripwireTriggered) {
          this.stats.guardrailRetries++;
          const info = JSON.stringify((e as any).result?.output?.outputInfo);
          console.warn(`[guardrail] output rejected (attempt ${attempt}/${max}): ${info}`);
          user = `${base}\n\nYour previous answer was rejected by the output guardrail: ${info}. Fix exactly these problems and answer again.`;
          last = e;
          continue;
        }
        last = e;
        const message = (e as Error).message;
        if (/RESOURCE_EXHAUSTED|429|quota exceeded/i.test(message)) {
          const wait = rateLimitWait(message);
          throw new Error(`LLM rate limit reached.${wait ? ` Retry in about ${wait} seconds.` : ""}`);
        }
        console.warn(`Agent run failed (attempt ${attempt}/${max}): ${message}`);
        await sleep(this.o.modelFor ? 0 : Math.min(2 ** attempt * 1000, 8000));
      }
    }
    throw new Error(`Agent run failed after ${max} attempts: ${(last as Error)?.message}`);
  }
}
