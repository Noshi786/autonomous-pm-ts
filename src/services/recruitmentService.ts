import type { ProjectService } from "./projectService";
import { NotFoundError, ValidationError } from "./errors";
import type { RecruitmentRepo } from "../repositories/recruitmentRepo";
import type {
  CandidateAssessment,
  CandidateProfile,
  JobAnalysis,
  RecruitmentCandidate,
  RecruitmentCandidateSummary,
  RecruitmentJob,
  RecruitmentReviewStatus,
} from "../recruitment/models";

export interface RecruitmentWorkspace {
  jobs: Array<RecruitmentJob & { candidates: RecruitmentCandidateSummary[] }>;
}

const candidateSummary = ({ resume_text: _resumeText, ...candidate }: RecruitmentCandidate): RecruitmentCandidateSummary => candidate;

export class RecruitmentService {
  constructor(private projects: ProjectService, private repo: RecruitmentRepo) {}

  listProject(projectId: number): RecruitmentWorkspace {
    this.projects.getProject(projectId);
    return {
      jobs: this.repo.listJobs(projectId).map((job) => ({
        ...job,
        candidates: this.repo.listCandidates(job.id).map(candidateSummary),
      })),
    };
  }

  createJob(projectId: number, title: string, description: string): RecruitmentJob {
    this.projects.getProject(projectId);
    const cleanTitle = title.trim();
    const cleanDescription = description.trim();
    if (cleanTitle.length < 2 || cleanTitle.length > 160)
      throw new ValidationError("Job title must be between 2 and 160 characters.");
    if (cleanDescription.length < 30 || cleanDescription.length > 50_000)
      throw new ValidationError("Job description must be between 30 and 50,000 characters.");
    return this.repo.createJob(projectId, cleanTitle, cleanDescription);
  }

  getJob(projectId: number, jobId: number): RecruitmentJob {
    const job = this.repo.getJob(jobId);
    if (!job || job.project_id !== projectId) throw new NotFoundError(`Job description ${jobId} not found.`);
    return job;
  }

  saveJobAnalysis(projectId: number, jobId: number, analysis: JobAnalysis): RecruitmentJob {
    this.getJob(projectId, jobId);
    if (!analysis.summary.trim()) throw new ValidationError("Job analysis summary cannot be empty.");
    return this.repo.saveJobAnalysis(jobId, analysis);
  }

  addCandidate(projectId: number, jobId: number, name: string, resumeText: string): RecruitmentCandidateSummary {
    this.getJob(projectId, jobId);
    const cleanName = name.trim();
    const cleanResume = resumeText.trim();
    if (cleanName.length < 2 || cleanName.length > 120)
      throw new ValidationError("Candidate name must be between 2 and 120 characters.");
    if (cleanResume.length < 40 || cleanResume.length > 50_000)
      throw new ValidationError("Resume text must be between 40 and 50,000 characters.");
    return candidateSummary(this.repo.createCandidate(projectId, jobId, cleanName, cleanResume));
  }

  getCandidate(projectId: number, candidateId: number): RecruitmentCandidate {
    const candidate = this.repo.getCandidate(candidateId);
    if (!candidate || candidate.project_id !== projectId)
      throw new NotFoundError(`Candidate ${candidateId} not found.`);
    return candidate;
  }

  saveCandidateAssessment(
    projectId: number,
    candidateId: number,
    profile: CandidateProfile,
    assessment: CandidateAssessment,
  ): RecruitmentCandidateSummary {
    const candidate = this.getCandidate(projectId, candidateId);
    const job = this.getJob(projectId, candidate.job_id);
    if (!job.analysis) throw new ValidationError("Analyze the job description before assessing candidates.");
    return candidateSummary(this.repo.saveCandidateAssessment(candidateId, profile, assessment));
  }

  setReviewStatus(
    projectId: number,
    candidateId: number,
    status: RecruitmentReviewStatus,
  ): RecruitmentCandidateSummary {
    this.getCandidate(projectId, candidateId);
    return candidateSummary(this.repo.setReviewStatus(candidateId, status));
  }

  deleteCandidate(projectId: number, candidateId: number): void {
    this.getCandidate(projectId, candidateId);
    this.repo.deleteCandidate(candidateId);
  }

  deleteJob(projectId: number, jobId: number): void {
    this.getJob(projectId, jobId);
    this.repo.deleteJob(jobId);
  }
}
