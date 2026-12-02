/**
 * Offline model for the Agents SDK. It behaves like an LLM that:
 *   1. calls a tool first if the agent has tools,
 *   2. hands off to a specialist when SPI < 0.8 and a handoff exists,
 *   3. otherwise answers with JSON produced by MockLLM.
 * This lets us test the real SDK machinery (tools, guardrails, sessions, handoffs) with no API key.
 */
import { Usage, type Model, type ModelRequest, type ModelResponse } from "@openai/agents";
import type { MockLLM } from "./mock.js";

export class FakeStats {
  toolCalls: string[] = [];
  handoffs: string[] = [];
  /** When true, the next PlanOutput answer is deliberately bad (to exercise the output guardrail). */
  badPlanPending = false;
}

const textOf = (item: any): string => {
  const c = item?.content;
  if (typeof c === "string") return c;
  if (Array.isArray(c)) return c.map((p) => p?.text ?? "").join("");
  return "";
};

export class FakeModel implements Model {
  constructor(private specName: string, private mock: MockLLM, private stats: FakeStats = new FakeStats()) {}

  async getResponse(req: ModelRequest): Promise<ModelResponse> {
    const items: any[] = typeof req.input === "string" ? [{ type: "message", role: "user", content: req.input }] : (req.input as any[]);
    let lastUser = -1;
    items.forEach((it, i) => { if (it.role === "user" && it.type !== "function_call_result") lastUser = i; });
    const userText = textOf(items[lastUser]);
    const m = userText.match(/CONTEXT \(JSON\):\n([\s\S]*)$/);
    const ctx = m ? JSON.parse(m[1].split("\n\nYour previous answer was rejected")[0]) : {};
    const after = items.slice(lastUser + 1);
    const out = (o: any[]): ModelResponse => ({ usage: new Usage(), output: o as any, responseId: `fake_${Math.random().toString(36).slice(2)}` });

    const fnTools = (req.tools as any[]).filter((t) => t.type === "function");
    if (fnTools.length && !after.some((i) => i.type === "function_call_result")) {
      this.stats.toolCalls.push(fnTools[0].name);
      return out([{ type: "function_call", callId: `call_${Date.now()}`, name: fnTools[0].name, status: "completed", arguments: "{}" }]);
    }
    if (req.handoffs.length && this.specName === "ProgressInsight" && (ctx.progress?.spi ?? 1) < 0.8) {
      this.stats.handoffs.push(req.handoffs[0].toolName);
      return out([{ type: "function_call", callId: `call_${Date.now()}`, name: req.handoffs[0].toolName, status: "completed", arguments: "{}" }]);
    }

    let answer: any = (this.mock as any)[`h${this.specName}`](ctx);
    if (this.specName === "PlanOutput" && this.stats.badPlanPending) {
      this.stats.badPlanPending = false;
      answer = { ...answer, tasks: answer.tasks.map((t: any, i: number) => (i === 0 ? { ...t, estimated_hours: 0 } : t)) };
    }
    return out([{ type: "message", role: "assistant", status: "completed", content: [{ type: "output_text", text: JSON.stringify(answer) }] }]);
  }

  // eslint-disable-next-line require-yield
  async *getStreamedResponse(): AsyncIterable<any> {
    throw new Error("FakeModel does not support streaming");
  }
}
