export type RecruitmentReviewStatus = "pending" | "reviewed";

export interface SkillEvidence {
  skill: string;
  evidence: string;
}

export interface JobAnalysis {
  summary: string;
  required_skills: string[];
  preferred_skills: string[];
  responsibilities: string[];
}

export interface CandidateProfile {
  summary: string;
  skills: SkillEvidence[];
  relevant_experience: string[];
}

export interface InterviewQuestion {
  question: string;
  competency: string;
  rationale: string;
}

export interface CandidateAssessment {
  match_score: number;
  matched_skills: SkillEvidence[];
  missing_skills: string[];
  rationale: string;
  interview_questions: InterviewQuestion[];
  evaluation_report: {
    summary: string;
    strengths: string[];
    gaps: string[];
    follow_up_points: string[];
  };
}

export interface RecruitmentJob {
  id: number;
  project_id: number;
  title: string;
  description: string;
  analysis: JobAnalysis | null;
  created_at: string;
}

export interface RecruitmentCandidate {
  id: number;
  project_id: number;
  job_id: number;
  candidate_name: string;
  resume_text: string;
  profile: CandidateProfile | null;
  assessment: CandidateAssessment | null;
  review_status: RecruitmentReviewStatus;
  created_at: string;
}

export type RecruitmentCandidateSummary = Omit<RecruitmentCandidate, "resume_text">;
