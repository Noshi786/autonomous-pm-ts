import type { AgentInputItem, Session } from "@openai/agents";
import type { SessionRepo } from "../repositories/repos.js";

/**
 * A custom Agents SDK Session backed by Turso (table: session_items).
 * Same idea as the SDK's MemorySession / OpenAIConversationsSession, but the chat thread survives restarts,
 * so a later `monitor` run still remembers what the agent said before.
 */
export class TursoSession implements Session {
  constructor(private repo: SessionRepo, private id: string) {}
  async getSessionId() { return this.id; }
  async getItems(limit?: number): Promise<AgentInputItem[]> {
    return (await this.repo.list(this.id, limit)).map((j) => JSON.parse(j) as AgentInputItem);
  }
  async addItems(items: AgentInputItem[]) {
    for (const it of items) await this.repo.add(this.id, JSON.stringify(it));
  }
  async popItem(): Promise<AgentInputItem | undefined> {
    const j = await this.repo.pop(this.id);
    return j ? (JSON.parse(j) as AgentInputItem) : undefined;
  }
  async clearSession() { await this.repo.clear(this.id); }
}
