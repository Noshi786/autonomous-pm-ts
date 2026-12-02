import type { ProjectService } from "./projectService.js";
import { NotFoundError, ValidationError } from "./errors.js";
import type { RecruitmentRepo } from "../repositories/recruitmentRepo.js";
import type {
  CandidateAssessment,
  CandidateProfile,
  JobAnalysis,
  RecruitmentCandidate,
  RecruitmentCandidateSummary,
  RecruitmentJob,
  RecruitmentReviewStatus,
} from "../recruitment/models.js";

export interface RecruitmentWorkspace {
  jobs: Array<RecruitmentJob & { candidates: RecruitmentCandidateSummary[] }>;
}

const candidateSummary = ({ resume_text: _resumeText, ...candidate }: RecruitmentCandidate): RecruitmentCandidateSummary => candidate;

export class RecruitmentService {
  constructor(private projects: ProjectService, private repo: RecruitmentRepo) {}

  async listProject(projectId: number): Promise<RecruitmentWorkspace> {
    await this.projects.getProject(projectId);
    const jobs = await this.repo.listJobs(projectId);
    return {
      jobs: await Promise.all(jobs.map(async (job) => ({
        ...job,
        candidates: (await this.repo.listCandidates(job.id)).map(candidateSummary),
      }))),
    };
  }

  async createJob(projectId: number, title: string, description: string): Promise<RecruitmentJob> {
    await this.projects.getProject(projectId);
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160)
      throw new ValidationError("Job title must be between 2 and 160 characters.");
    if (cleanDescription.length < 30 || cleanDescription.length > 50_000)
      throw new ValidationError("Job description must be between 30 and 50,000 characters.");
    return this.repo.createJob(projectId, cleanTitle, cleanDescription);
  }

  async getJob(projectId: number, jobId: number): Promise<RecruitmentJob> {
    const job = await this.repo.getJob(jobId);
    if (!job || job.project_id !== projectId) throw new NotFoundError(`Job description ${jobId} not found.`);
    return job;
  }

  async saveJobAnalysis(projectId: number, jobId: number, analysis: JobAnalysis): Promise<RecruitmentJob> {
    await this.getJob(projectId, jobId);
    if (!analysis.summary.trim()) throw new ValidationError("Job analysis summary cannot be empty.");
    return this.repo.saveJobAnalysis(jobId, analysis);
  }

  async addCandidate(projectId: number, jobId: number, name: string, resumeText: string): Promise<RecruitmentCandidateSummary> {
    await this.getJob(projectId, jobId);
    const cleanName = name.trim();
    const cleanResume = resumeText.trim();
    if (cleanName.length < 2 || cleanName.length > 120)
      throw new ValidationError("Candidate name must be between 2 and 120 characters.");
    if (cleanResume.length < 40 || cleanResume.length > 50_000)
      throw new ValidationError("Resume text must be between 40 and 50,000 characters.");
    return candidateSummary(await this.repo.createCandidate(projectId, jobId, cleanName, cleanResume));
  }

  async getCandidate(projectId: number, candidateId: number): Promise<RecruitmentCandidate> {
    const candidate = await this.repo.getCandidate(candidateId);
    if (!candidate || candidate.project_id !== projectId)
      throw new NotFoundError(`Candidate ${candidateId} not found.`);
    return candidate;
  }

  async saveCandidateAssessment(
    projectId: number,
    candidateId: number,
    profile: CandidateProfile,
    assessment: CandidateAssessment,
  ): Promise<RecruitmentCandidateSummary> {
    const candidate = await this.getCandidate(projectId, candidateId);
    const job = await this.getJob(projectId, candidate.job_id);
    if (!job.analysis) throw new ValidationError("Analyze the job description before assessing candidates.");
    return candidateSummary(await this.repo.saveCandidateAssessment(candidateId, profile, assessment));
  }

  async setReviewStatus(
    projectId: number,
    candidateId: number,
    status: RecruitmentReviewStatus,
  ): Promise<RecruitmentCandidateSummary> {
    await this.getCandidate(projectId, candidateId);
    return candidateSummary(await this.repo.setReviewStatus(candidateId, status));
  }

  async deleteCandidate(projectId: number, candidateId: number): Promise<void> {
    await this.getCandidate(projectId, candidateId);
    await this.repo.deleteCandidate(candidateId);
  }

  async deleteJob(projectId: number, jobId: number): Promise<void> {
    await this.getJob(projectId, jobId);
    await this.repo.deleteJob(jobId);
  }
}
