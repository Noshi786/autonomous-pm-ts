import {
  CandidateAssessmentSchema,
  CandidateProfileSchema,
  JobAnalysisSchema,
} from "../recruitment/schemas.js";
import type {
  CandidateAssessment,
  CandidateProfile,
  JobAnalysis,
  RecruitmentCandidate,
  RecruitmentJob,
  RecruitmentReviewStatus,
} from "../recruitment/models.js";
import type { Db } from "./db.js";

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

  async createJob(projectId: number, title: string, description: string): Promise<RecruitmentJob> {
    const id = await this.db.run(
      "INSERT INTO recruitment_jobs(project_id,title,description) VALUES(?,?,?)",
      projectId, title, description,
    );
    return (await this.getJob(id))!;
  }

  async getJob(id: number): Promise<RecruitmentJob | undefined> {
    const row = await this.db.get<any>("SELECT * FROM recruitment_jobs WHERE id=?", id);
    return row ? this.mapJob(row) : undefined;
  }

  async listJobs(projectId: number): Promise<RecruitmentJob[]> {
    return (await this.db.all<any>(
      "SELECT * FROM recruitment_jobs WHERE project_id=? ORDER BY id DESC",
      projectId,
    )).map((row) => this.mapJob(row));
  }

  async saveJobAnalysis(id: number, analysis: JobAnalysis): Promise<RecruitmentJob> {
    await this.db.run("UPDATE recruitment_jobs SET analysis_json=? WHERE id=?", JSON.stringify(analysis), id);
    return (await this.getJob(id))!;
  }

  async deleteJob(id: number): Promise<void> {
    await this.db.run("DELETE FROM recruitment_jobs WHERE id=?", id);
  }

  async createCandidate(projectId: number, jobId: number, name: string, resumeText: string): Promise<RecruitmentCandidate> {
    const id = await this.db.run(
      "INSERT INTO recruitment_candidates(project_id,job_id,candidate_name,resume_text) VALUES(?,?,?,?)",
      projectId, jobId, name, resumeText,
    );
    return (await this.getCandidate(id))!;
  }

  async getCandidate(id: number): Promise<RecruitmentCandidate | undefined> {
    const row = await this.db.get<any>("SELECT * FROM recruitment_candidates WHERE id=?", id);
    return row ? this.mapCandidate(row) : undefined;
  }

  async listCandidates(jobId: number): Promise<RecruitmentCandidate[]> {
    return (await this.db.all<any>(
      "SELECT * FROM recruitment_candidates WHERE job_id=? ORDER BY id DESC",
      jobId,
    )).map((row) => this.mapCandidate(row));
  }

  async saveCandidateAssessment(
    id: number,
    profile: CandidateProfile,
    assessment: CandidateAssessment,
  ): Promise<RecruitmentCandidate> {
    await this.db.run(
      `UPDATE recruitment_candidates
       SET profile_json=?, assessment_json=?, review_status='pending', updated_at=CURRENT_TIMESTAMP
       WHERE id=?`,
      JSON.stringify(profile), JSON.stringify(assessment), id,
    );
    return (await this.getCandidate(id))!;
  }

  async setReviewStatus(id: number, status: RecruitmentReviewStatus): Promise<RecruitmentCandidate> {
    await this.db.run(
      "UPDATE recruitment_candidates SET review_status=?, updated_at=CURRENT_TIMESTAMP WHERE id=?",
      status, id,
    );
    return (await this.getCandidate(id))!;
  }

  async deleteCandidate(id: number): Promise<void> {
    await this.db.run("DELETE FROM recruitment_candidates WHERE id=?", id);
  }
}
