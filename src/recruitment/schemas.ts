import { z } from "zod";
import type { Spec } from "../agents/schemas.js";
import type { CandidateAssessment, CandidateProfile, JobAnalysis } from "./models.js";

const spec = <T>(name: string, schema: z.ZodType<T>): Spec<T> => ({ name, schema });
const skillEvidence = z.object({ skill: z.string(), evidence: z.string() });

export const JobAnalysisSchema = z.object({
  summary: z.string(),
  required_skills: z.array(z.string()),
  preferred_skills: z.array(z.string()),
  responsibilities: z.array(z.string()),
});
export const CandidateProfileSchema = z.object({
  summary: z.string(),
  skills: z.array(skillEvidence),
  relevant_experience: z.array(z.string()),
});
export const CandidateAssessmentSchema = z.object({
  match_score: z.number().min(0).max(100),
  matched_skills: z.array(skillEvidence),
  missing_skills: z.array(z.string()),
  rationale: z.string(),
  interview_questions: z.array(z.object({
    question: z.string(),
    competency: z.string(),
    rationale: z.string(),
  })),
  evaluation_report: z.object({
    summary: z.string(),
    strengths: z.array(z.string()),
    gaps: z.array(z.string()),
    follow_up_points: z.array(z.string()),
  }),
});

export const JobAnalysisOutput = spec<JobAnalysis>("RecruitmentJobAnalysis", JobAnalysisSchema);

export const CandidateAssessmentOutput = spec<CandidateProfile & CandidateAssessment>("RecruitmentCandidateAssessment", z.object({
  ...CandidateProfileSchema.shape,
  ...CandidateAssessmentSchema.shape,
}));
