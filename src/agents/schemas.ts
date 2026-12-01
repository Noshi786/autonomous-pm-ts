/** Structured-output schemas the LLM must fill in (zod). All fields required: OpenAI strict mode. */
import { z } from "zod";

export interface Spec<T> { name: string; schema: z.ZodType<T> }
const spec = <T>(name: string, schema: z.ZodType<T>): Spec<T> => ({ name, schema });

export const BriefAnalysis = spec("BriefAnalysis", z.object({
  project_name: z.string(),
  goal: z.string(),
  duration_weeks: z.number().describe("Total project duration in weeks"),
  deliverables: z.array(z.string()),
  constraints: z.array(z.string()),
  team: z.array(z.object({
    name: z.string().describe("Individual's name, or 'Role N' if the brief gives no names"),
    role: z.string().describe("Role title, e.g. 'Frontend Developer'"),
    skills: z.array(z.string()),
    hours_per_week: z.number().describe("Productive hours per week; use 30 unless the brief says otherwise"),
  })).describe("One entry per individual person"),
}));

export const PlanOutput = spec("PlanOutput", z.object({
  milestones: z.array(z.string()),
  tasks: z.array(z.object({
    key: z.string().describe("Unique short id such as T1, T2"),
    title: z.string(),
    description: z.string(),
    milestone: z.string(),
    role_required: z.string().describe("Must exactly match one of the team roles"),
    estimated_hours: z.number(),
    priority: z.number().describe("1 = high, 2 = normal, 3 = low"),
  })),
}));

export const AllocationPlan = spec("AllocationPlan", z.object({
  assignments: z.array(z.object({ task_key: z.string(), member_name: z.string().describe("Exact name of a team member"), reason: z.string() })),
}));

export const DependencyPlan = spec("DependencyPlan", z.object({
  dependencies: z.array(z.object({
    task_key: z.string().describe("The task that must wait"),
    depends_on_key: z.string().describe("The task that must finish first"),
    reason: z.string(),
  })),
}));

export const ProgressInsight = spec("ProgressInsight", z.object({ summary: z.string(), concerns: z.array(z.string()) }));

export const RiskMitigationPlan = spec("RiskMitigationPlan", z.object({
  items: z.array(z.object({ risk_id: z.number(), recommendation: z.string() })),
}));

export const ReportNarrative = spec("ReportNarrative", z.object({
  executive_summary: z.string(),
  achievements: z.array(z.string()),
  concerns: z.array(z.string()),
  recommendations: z.array(z.string()),
  next_steps: z.array(z.string()),
}));
