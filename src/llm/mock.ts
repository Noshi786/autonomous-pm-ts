/**
 * Offline stand-in for the LLM so the whole graph can run (and be tested) without an API key.
 * Generic: the plan is derived from the roles/headcount in the context, not from a fixed brief.
 */
import type { Spec } from "../agents/schemas.js";
import type { LLM } from "./client.js";

const WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };
const STAGES = ["Foundation", "Build", "Release"];
type Ctx = Record<string, any>;

export class MockLLM implements LLM {
  constructor(private overplanFirst = false) {}

  async structured<T>(_system: string, _instruction: string, spec: Spec<T>, context: Ctx = {}): Promise<T> {
    const handler = (this as any)[`h${spec.name}`] as (c: Ctx) => unknown;
    return handler.call(this, context) as T;
  }

  hBriefAnalysis(c: Ctx) {
    const brief: string = c.brief ?? "";
    const m = brief.match(new RegExp(`(\\d+|${Object.keys(WORDS).join("|")})\\s*[- ]?weeks?`, "i"));
    const weeks = m ? (/^\d+$/.test(m[1]) ? Number(m[1]) : WORDS[m[1].toLowerCase()]) : 6;
    const roles: Array<[string, number, string[]]> = [["Frontend Developer", 2, ["React", "TypeScript"]], ["Backend Developer", 1, ["Node.js", "APIs"]], ["UI/UX Designer", 1, ["Figma", "UX research"]]];
    const team = roles.flatMap(([role, n, skills]) =>
      Array.from({ length: n }, (_, i) => ({ name: n > 1 ? `${role.split(" ")[0]} ${i + 1}` : `${role.split(" ")[0]} Lead`, role, skills, hours_per_week: 30 })));
    return { project_name: (brief.trim().split("\n")[0] || "Project").slice(0, 60), goal: brief.trim().slice(0, 200), duration_weeks: weeks,
             deliverables: ["Working product", "Documentation"], constraints: ["[mock] team inferred"], team };
  }

  hPlanOutput(c: Ctx) {
    const scale = this.overplanFirst && (c.attempt ?? 0) === 0 ? 2.5 : c.feedback?.length ? 0.8 : 1.0;
    const tasks: any[] = [];
    let n = 1;
    for (const r of c.roles) {
      const count = 3 * r.headcount;
      const roleCap = c.members.filter((m: any) => m.role === r.role).reduce((s: number, m: any) => s + m.capacity_hours, 0);
      const hours = Math.max(8, Math.round((roleCap * 0.55 * scale) / count));
      for (let i = 0; i < count; i++) {
        const stage = STAGES[i % 3];
        tasks.push({ key: `T${n++}`, title: `${r.role}: ${stage.toLowerCase()} work ${Math.floor(i / 3) + 1}`, description: `${stage} activities for ${r.role}`,
                     milestone: stage, role_required: r.role, estimated_hours: hours, priority: stage === "Foundation" ? 1 : 2 });
      }
    }
    for (const [i, deliverable] of (c.project?.deliverables ?? []).entries()) {
      tasks[i % tasks.length].description += ` Deliverable: ${deliverable}.`;
    }
    return { milestones: STAGES, tasks };
  }

  hDependencyPlan(c: Ctx) {
    const tasks: any[] = c.tasks;
    const roles = [...new Set(tasks.map((t) => t.role_required))];
    const deps: Array<[string, string]> = [];
    const pick = (role: string, ms: string) => tasks.filter((u) => u.role_required === role && u.milestone === ms);
    for (const t of tasks) {
      if (t.milestone === "Build") {
        deps.push(...pick(t.role_required, "Foundation").map((u): [string, string] => [t.key, u.key]));
        if (t.role_required !== roles[0]) deps.push(...pick(roles[0], "Foundation").map((u): [string, string] => [t.key, u.key]));
      } else if (t.milestone === "Release") deps.push(...pick(t.role_required, "Build").map((u): [string, string] => [t.key, u.key]));
    }
    return { dependencies: deps.map(([a, b]) => ({ task_key: a, depends_on_key: b, reason: "[mock] stage order" })) };
  }

  hAllocationPlan(c: Ctx) {
    const idx: Record<string, number> = {};
    const assignments = c.tasks.map((t: any) => {
      const pool = c.members.filter((m: any) => m.role === t.role_required).map((m: any) => m.name);
      const names = pool.length ? pool : [c.members[0].name];
      const i = idx[t.role_required] ?? 0;
      idx[t.role_required] = i + 1;
      return { task_key: t.key, member_name: names[i % names.length], reason: "[mock] round robin by role" };
    });
    return { assignments };
  }

  hProgressInsight(c: Ctx) {
    const g = c.progress;
    return { summary: `[mock] Actual ${g.actual_pct}% vs planned ${g.planned_pct}% (SPI ${g.spi}).`,
             concerns: g.tasks.filter((t: any) => t.variance_pct <= -25).slice(0, 5).map((t: any) => `${t.title} is ${Math.abs(t.variance_pct).toFixed(0)} points behind plan`) };
  }

  hRiskMitigationPlan(c: Ctx) {
    const rec: Record<string, string> = {
      overdue: "Pair another team member on this task and re-estimate the remaining work.",
      blocked: "Escalate the blocking predecessor and unblock with a stub or interface contract.",
      behind_schedule: "Review scope with the owner and trim non-essential acceptance criteria.",
      overload: "Move not-started tasks to a teammate with spare capacity.",
      deadline: "Cut low-priority scope or negotiate a later deadline with stakeholders.",
      low_spi: "Hold a recovery planning session and re-baseline remaining work.",
    };
    return { items: c.risks.map((r: any) => ({ risk_id: r.id, recommendation: "[mock] " + (rec[r.category] ?? "Review with the team.") })) };
  }

  hReportNarrative(c: Ctx) {
    const d = c.report;
    return {
      executive_summary: `[mock] Project health is ${d.health}; ${d.progress.actual_pct}% done vs ${d.progress.planned_pct}% planned.`,
      achievements: [`${d.progress.status_counts.done} tasks completed`],
      concerns: d.risks.slice(0, 3).map((r: any) => r.description),
      recommendations: d.risks.slice(0, 3).map((r: any) => r.recommendation).filter(Boolean),
      next_steps: ["Review the risk table with the team", "Re-run monitoring after the next progress update"],
    };
  }
}
