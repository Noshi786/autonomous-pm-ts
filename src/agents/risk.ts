import { BaseAgent } from "./base.js";
import { RiskMitigationPlan } from "./schemas.js";
import type { PMState } from "../graph/state.js";

const SYSTEM = `You are the Risk & Delay agent. Risks were detected by rule-based checks. For EACH risk give one
specific, actionable mitigation (who should do what). Do not invent new risks. Return one item per risk_id.`;

export class RiskAgent extends BaseAgent {
  readonly name = "risk";
  async run(state: PMState) {
    const pid = state.project_id;
    let risks = await this.tools.detectRisks(pid, state.as_of);
    if (risks.length) {
      const ctx = { risks: risks.map((r) => ({ id: r.id, category: r.category, severity: r.severity, description: r.description })) };
      const plan = await this.llm.structured(SYSTEM, "Recommend mitigations.", RiskMitigationPlan, ctx, { agent: this.name, projectId: pid });
      await this.tools.setRiskRecommendations(plan.items);
      risks = await this.tools.listRisks(pid);
    }
    const count = (s: string) => risks.filter((r) => r.severity === s).length;
    return { risks, trace: [await this.log(pid, `Detected ${risks.length} risks {critical: ${count("critical")}, high: ${count("high")}, medium: ${count("medium")}, low: ${count("low")}}`)] };
  }
}
