import { describe, expect, it } from "vitest";
import { RecruitmentAgent } from "../src/agents/recruitment";
import type { LLM } from "../src/llm/client";
import type { CandidateAssessment, CandidateProfile, JobAnalysis } from "../src/recruitment/models";
import { setup } from "./helpers";

const description = "Build APIs for a hiring platform; requires TypeScript, REST API design, SQL, and clear documentation.";
const resume = "Backend engineer with four years of TypeScript, REST API, and SQL experience delivering production services.";
const analysis: JobAnalysis = {
  summary: "Build and maintain backend APIs for a hiring platform.",
  required_skills: ["TypeScript", "REST APIs", "SQL"],
  preferred_skills: ["Recruitment software"],
  responsibilities: ["Design and maintain backend services"],
};
const profile: CandidateProfile = {
  summary: "Backend engineer with production API experience.",
  skills: [{ skill: "TypeScript", evidence: "Built production services with TypeScript." }],
  relevant_experience: ["Four years building backend services."],
};
const assessment: CandidateAssessment = {
  match_score: 82,
  matched_skills: [{ skill: "TypeScript", evidence: "Built production services with TypeScript." }],
  missing_skills: ["Recruitment software"],
  rationale: "The resume provides relevant evidence for core backend requirements.",
  interview_questions: [{ question: "How do you design a versioned REST API?", competency: "API design", rationale: "Explore directly relevant experience." }],
  evaluation_report: {
    summary: "Relevant backend experience; verify SQL depth.",
    strengths: ["Production TypeScript services"],
    gaps: ["SQL depth is not clear"],
    follow_up_points: ["Ask for a concrete SQL optimization example"],
  },
};

function fakeLlm(outputs: unknown[]): LLM {
  return {
    async structured<T>() {
      const output = outputs.shift();
      if (output === undefined) throw new Error("No prepared recruitment output.");
      return output as T;
    },
  };
}

describe("recruitment workflow", () => {
  it("validates job and candidate input, scopes access, and excludes resume text from summaries", async () => {
    const { svc, project } = await setup();
    const job = await svc.recruitment.createJob(project.id, "Backend Engineer", description);
    const candidate = await svc.recruitment.addCandidate(project.id, job.id, "Candidate A", resume);
    const workspace = await svc.recruitment.listProject(project.id);

    expect(candidate).not.toHaveProperty("resume_text");
    expect(workspace.jobs[0].candidates[0]).not.toHaveProperty("resume_text");
    await expect(svc.recruitment.createJob(project.id, "x", description)).rejects.toThrow(/title/);
    await expect(svc.recruitment.addCandidate(project.id, job.id, "A", resume)).rejects.toThrow(/name/);

    const otherProject = await svc.projects.createProject({ name: "Other", start_date: "2026-01-05", deadline: "2026-02-13" });
    await expect(svc.recruitment.getJob(otherProject.id, job.id)).rejects.toThrow(/not found/);
    await expect(svc.recruitment.getCandidate(otherProject.id, candidate.id)).rejects.toThrow(/not found/);
  });

  it("analyzes a role and assesses candidates through the LLM while retaining human review", async () => {
    const { svc, project } = await setup();
    const job = await svc.recruitment.createJob(project.id, "Backend Engineer", description);
    const candidate = await svc.recruitment.addCandidate(project.id, job.id, "Candidate A", resume);
    const llm = fakeLlm([analysis, { ...profile, ...assessment }]);
    const agent = new RecruitmentAgent(llm, svc.recruitment);

    await expect(svc.recruitment.saveCandidateAssessment(project.id, candidate.id, profile, assessment))
      .rejects.toThrow(/Analyze the job description/);

    const analyzedJob = await agent.analyzeJob(project.id, job.id);
    expect(analyzedJob.analysis).toEqual(analysis);
    const assessed = await agent.assessCandidate(project.id, candidate.id);
    expect(assessed.profile).toEqual(profile);
    expect(assessed.assessment).toEqual(assessment);
    expect(assessed.review_status).toBe("pending");
    expect(assessed).not.toHaveProperty("resume_text");

    const reviewed = await svc.recruitment.setReviewStatus(project.id, candidate.id, "reviewed");
    expect(reviewed.review_status).toBe("reviewed");
  });

  it("deletes jobs together with their candidates and assessments", async () => {
    const { svc, project } = await setup();
    const job = await svc.recruitment.createJob(project.id, "Backend Engineer", description);
    await svc.recruitment.addCandidate(project.id, job.id, "Candidate A", resume);

    await svc.recruitment.deleteJob(project.id, job.id);

    expect((await svc.recruitment.listProject(project.id)).jobs).toEqual([]);
    await expect(svc.recruitment.deleteJob(project.id, job.id)).rejects.toThrow(/not found/);
  });
});
