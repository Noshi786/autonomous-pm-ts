import {
  CandidateAssessmentSchema,
  CandidateProfileSchema,
  JobAnalysisSchema,
} from "../recruitment/schemas";
import type {
  CandidateAssessment,
  CandidateProfile,
  JobAnalysis,
  RecruitmentCandidate,
  RecruitmentJob,
  RecruitmentReviewStatus,
} from "../recruitment/models";
import type { Db } from "./db";

const parseJson = <T>(value: string | null, schema: { parse(input: unknown): T }): T | null =>
  value === null ? null : schema.parse(JSON.parse(value));

export class RecruitmentRepo {
  constructor(private db: Db) {}

  private mapJob(row: any): RecruitmentJob {
    return {
      id: row.id,
      project_id: row.project_id,
      title: row.title,
      description: row.description,
      analysis: parseJson<JobAnalysis>(row.analysis_json, JobAnalysisSchema),
      created_at: row.created_at,
    };
  }

  private mapCandidate(row: any): RecruitmentCandidate {
    const reviewStatus = row.review_status;
    if (reviewStatus !== "pending" && reviewStatus !== "reviewed")
      throw new Error(`Unknown recruitment review status '${reviewStatus}'`);
    return {
      id: row.id,
      project_id: row.project_id,
      job_id: row.job_id,
      candidate_name: row.candidate_name,
      resume_text: row.resume_text,
      profile: parseJson<CandidateProfile>(row.profile_json, CandidateProfileSchema),
      assessment: parseJson<CandidateAssessment>(row.assessment_json, CandidateAssessmentSchema),
      review_status: reviewStatus as RecruitmentReviewStatus,
      created_at: row.created_at,
    };
  }

  createJob(projectId: number, title: string, description: string): RecruitmentJob {
    const id = this.db.run(
      "INSERT INTO recruitment_jobs(project_id,title,description) VALUES(?,?,?)",
      projectId, title, description,
    );
    return this.getJob(id)!;
  }

  getJob(id: number): RecruitmentJob | undefined {
    const row = this.db.get<any>("SELECT * FROM recruitment_jobs WHERE id=?", id);
    return row ? this.mapJob(row) : undefined;
  }

  listJobs(projectId: number): RecruitmentJob[] {
    return this.db.all<any>(
      "SELECT * FROM recruitment_jobs WHERE project_id=? ORDER BY id DESC",
      projectId,
    ).map((row) => this.mapJob(row));
  }

  saveJobAnalysis(id: number, analysis: JobAnalysis): RecruitmentJob {
    this.db.run("UPDATE recruitment_jobs SET analysis_json=? WHERE id=?", JSON.stringify(analysis), id);
    return this.getJob(id)!;
  }

  deleteJob(id: number): void {
    this.db.run("DELETE FROM recruitment_jobs WHERE id=?", id);
  }

  createCandidate(projectId: number, jobId: number, name: string, resumeText: string): RecruitmentCandidate {
    const id = this.db.run(
      "INSERT INTO recruitment_candidates(project_id,job_id,candidate_name,resume_text) VALUES(?,?,?,?)",
      projectId, jobId, name, resumeText,
    );
    return this.getCandidate(id)!;
  }

  getCandidate(id: number): RecruitmentCandidate | undefined {
    const row = this.db.get<any>("SELECT * FROM recruitment_candidates WHERE id=?", id);
    return row ? this.mapCandidate(row) : undefined;
  }

  listCandidates(jobId: number): RecruitmentCandidate[] {
    return this.db.all<any>(
      "SELECT * FROM recruitment_candidates WHERE job_id=? ORDER BY id DESC",
      jobId,
    ).map((row) => this.mapCandidate(row));
  }

  saveCandidateAssessment(
    id: number,
    profile: CandidateProfile,
    assessment: CandidateAssessment,
  ): RecruitmentCandidate {
    this.db.run(
      `UPDATE recruitment_candidates
       SET profile_json=?, assessment_json=?, review_status='pending', updated_at=CURRENT_TIMESTAMP
       WHERE id=?`,
      JSON.stringify(profile), JSON.stringify(assessment), id,
    );
    return this.getCandidate(id)!;
  }

  setReviewStatus(id: number, status: RecruitmentReviewStatus): RecruitmentCandidate {
    this.db.run(
      "UPDATE recruitment_candidates SET review_status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      status, id,
    );
    return this.getCandidate(id)!;
  }

  deleteCandidate(id: number): void {
    this.db.run("DELETE FROM recruitment_candidates WHERE id=?", id);
  }
}
