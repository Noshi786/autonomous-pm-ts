import { useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import {
  AlertTriangle, BriefcaseBusiness, Check, CheckCircle2, FileText, LoaderCircle,
  Plus, ShieldCheck, Sparkles, Trash2, Upload, UserRound, UsersRound,
} from "lucide-react";
import type {
  CandidateAssessment,
  CandidateProfile,
  RecruitmentCandidateSummary,
  RecruitmentJob,
} from "../../src/recruitment/models";

interface RecruitmentJobView extends RecruitmentJob {
  candidates: RecruitmentCandidateSummary[];
}

interface WorkspaceData {
  jobs: RecruitmentJobView[];
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "content-type": "application/json", ...init?.headers },
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload as T;
}

const skillsOf = (profile: CandidateProfile | null) => profile?.skills ?? [];
const assessmentOf = (candidate: RecruitmentCandidateSummary): CandidateAssessment | null => candidate.assessment;

export default function RecruitmentWorkspace({ projectId }: { projectId: number }) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<number | null>(null);
  const [jobTitle, setJobTitle] = useState("");
  const [jobDescription, setJobDescription] = useState("");
  const [candidateName, setCandidateName] = useState("");
  const [resumeText, setResumeText] = useState("");
  const [processingConsent, setProcessingConsent] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const reload = async (preferredId?: number) => {
    const result = await request<WorkspaceData>(`/api/projects/${projectId}/recruitment`);
    setData(result);
    setSelectedJobId((current) => {
      const desired = preferredId ?? current;
      return result.jobs.some((job) => job.id === desired) ? desired : result.jobs[0]?.id ?? null;
    });
  };

  useEffect(() => {
    let active = true;
    setData(null);
    setError("");
    request<WorkspaceData>(`/api/projects/${projectId}/recruitment`)
      .then((result) => {
        if (!active) return;
        setData(result);
        setSelectedJobId((current) =>
          result.jobs.some((job) => job.id === current) ? current : result.jobs[0]?.id ?? null,
        );
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load recruitment data.");
      });
    return () => { active = false; };
  }, [projectId]);

  const selectedJob = data?.jobs.find((job) => job.id === selectedJobId) ?? null;
  const execute = async (
    key: string,
    action: () => Promise<number | void>,
    successMessage: string,
  ) => {
    setBusy(key);
    setError("");
    setNotice("");
    try {
      const preferredId = await action();
      await reload(typeof preferredId === "number" ? preferredId : undefined);
      setNotice(successMessage);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The request failed.");
    } finally {
      setBusy("");
    }
  };

  const createJob = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void execute("create-job", async () => {
      const job = await request<RecruitmentJob>(`/api/projects/${projectId}/recruitment/jobs`, {
        method: "POST",
        body: JSON.stringify({ title: jobTitle, description: jobDescription }),
      });
      setJobTitle("");
      setJobDescription("");
      return job.id;
    }, "Job description saved. Analyze it to extract the role requirements.");
  };

  const analyzeJob = () => {
    if (!selectedJob || !processingConsent) return;
    void execute(`job-${selectedJob.id}`, async () => {
      await request<RecruitmentJob>(`/api/projects/${projectId}/recruitment/jobs/${selectedJob.id}/analyze`, {
        method: "POST",
        body: JSON.stringify({ consent: true }),
      });
    }, "Role requirements analyzed and saved.");
  };

  const addCandidate = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!selectedJob) return;
    void execute("add-candidate", async () => {
      await request<RecruitmentCandidateSummary>(
        `/api/projects/${projectId}/recruitment/jobs/${selectedJob.id}/candidates`,
        {
          method: "POST",
          body: JSON.stringify({ name: candidateName, resume_text: resumeText }),
        },
      );
      setCandidateName("");
      setResumeText("");
    }, "Resume saved locally. Analyze it when you are ready.");
  };

  const assessCandidate = (candidateId: number) => {
    if (!processingConsent) return;
    void execute(`candidate-${candidateId}`, async () => {
      await request<RecruitmentCandidateSummary>(
        `/api/projects/${projectId}/recruitment/candidates/${candidateId}/assess`,
        { method: "POST", body: JSON.stringify({ consent: true }) },
      );
    }, "Candidate profile and evidence-led assessment saved for human review.");
  };

  const setReviewed = (candidate: RecruitmentCandidateSummary) => {
    const status = candidate.review_status === "reviewed" ? "pending" : "reviewed";
    void execute(`review-${candidate.id}`, async () => {
      await request<RecruitmentCandidateSummary>(
        `/api/projects/${projectId}/recruitment/candidates/${candidate.id}/review`,
        { method: "PATCH", body: JSON.stringify({ status }) },
      );
    }, status === "reviewed" ? "Marked as reviewed." : "Returned to the review queue.");
  };

  const deleteCandidate = (candidate: RecruitmentCandidateSummary) => {
    if (!window.confirm(`Permanently delete ${candidate.candidate_name} and their stored resume text?`)) return;
    void execute(`delete-candidate-${candidate.id}`, async () => {
      await request(`/api/projects/${projectId}/recruitment/candidates/${candidate.id}`, { method: "DELETE" });
    }, "Candidate and stored resume text deleted.");
  };

  const deleteJob = () => {
    if (!selectedJob || !window.confirm(`Delete "${selectedJob.title}" and all its candidates and assessments?`)) return;
    void execute(`delete-job-${selectedJob.id}`, async () => {
      await request(`/api/projects/${projectId}/recruitment/jobs/${selectedJob.id}`, { method: "DELETE" });
    }, "Job description and its candidate records deleted.");
  };

  const loadTextFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".txt") || file.size > 200_000) {
      setError("Choose a text (.txt) resume under 200 KB. You can also paste resume text below.");
      event.target.value = "";
      return;
    }
    try {
      const text = await file.text();
      if (text.length > 50_000) {
        setError("Resume text must be 50,000 characters or fewer. Choose a smaller file or paste a shorter version.");
        event.target.value = "";
        return;
      }
      setResumeText(text);
      setError("");
      setNotice(`${file.name} loaded in this browser. Save it to store it locally.`);
      event.target.value = "";
    } catch {
      setError("This text file could not be read. Try pasting the resume text instead.");
    }
  };

  return (
    <section className="recruitment-workspace" aria-labelledby="recruitment-title">
      <header className="recruitment-heading">
        <div>
          <p className="panel-overline">RECRUITMENT WORKFLOW</p>
          <h2 id="recruitment-title">Jobs and candidates</h2>
          <p>Create a role, analyze its requirements, then assess candidates against job-related evidence.</p>
        </div>
        <div className="recruitment-privacy">
          <ShieldCheck size={18} />
          <span>Records are stored in this local workspace. AI analysis sends text to the provider configured in .env.</span>
        </div>
      </header>

      {error && <div className="recruitment-message recruitment-error" role="alert"><AlertTriangle size={17} />{error}</div>}
      {notice && <div className="recruitment-message recruitment-success" role="status"><Check size={17} />{notice}</div>}

      <div className="recruitment-layout">
        <aside className="panel recruitment-jobs">
          <div className="panel-heading">
            <div><p className="panel-overline">OPEN ROLES</p><h3>Job descriptions</h3></div>
            <BriefcaseBusiness size={19} />
          </div>
          <div className="recruitment-job-list">
            {data?.jobs.map((job) => (
              <button
                type="button"
                key={job.id}
                className={`recruitment-job-item ${job.id === selectedJob?.id ? "selected" : ""}`}
                onClick={() => { setSelectedJobId(job.id); setNotice(""); setError(""); }}
              >
                <span className="recruitment-job-icon"><FileText size={16} /></span>
                <span><strong>{job.title}</strong><small>{job.candidates.length} candidate{job.candidates.length === 1 ? "" : "s"} · {job.analysis ? "Analyzed" : "Needs analysis"}</small></span>
              </button>
            ))}
            {data && data.jobs.length === 0 && <p className="recruitment-empty">No roles yet. Add a job description to begin.</p>}
          </div>

          <form className="recruitment-form recruitment-job-form" onSubmit={createJob}>
            <label>
              <span>New job title</span>
              <input value={jobTitle} onChange={(event) => setJobTitle(event.target.value)} minLength={2} maxLength={160} required placeholder="e.g. Backend Developer" />
            </label>
            <label>
              <span>Job description</span>
              <textarea value={jobDescription} onChange={(event) => setJobDescription(event.target.value)} minLength={30} maxLength={50_000} required rows={5} placeholder="Paste responsibilities and required or preferred skills..." />
            </label>
            <button className="button button-primary" type="submit" disabled={!!busy || jobDescription.trim().length < 30}>
              {busy === "create-job" ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Save job
            </button>
          </form>
        </aside>

        <div className="recruitment-main">
          {!data ? (
            <article className="panel recruitment-loading"><LoaderCircle className="spin" size={19} /> Loading recruitment records…</article>
          ) : !selectedJob ? (
            <article className="panel recruitment-empty-state">
              <BriefcaseBusiness size={24} />
              <h3>Create a job description first</h3>
              <p>Save a real role description on the left. The system will analyze it only when you choose to.</p>
            </article>
          ) : (
            <>
              <article className="panel recruitment-role-card">
                <div className="recruitment-role-top">
                  <div>
                    <p className="panel-overline">SELECTED ROLE</p>
                    <h3>{selectedJob.title}</h3>
                  </div>
                  <button className="recruitment-delete-button" type="button" onClick={deleteJob} disabled={!!busy} aria-label={`Delete ${selectedJob.title}`}>
                    <Trash2 size={16} />
                  </button>
                </div>
                <details className="recruitment-description">
                  <summary>View saved job description</summary>
                  <p>{selectedJob.description}</p>
                </details>
                <div className="recruitment-role-actions">
                  <button className="button button-primary" type="button" onClick={analyzeJob} disabled={!!busy || !processingConsent}>
                    {busy === `job-${selectedJob.id}` ? <LoaderCircle className="spin" size={16} /> : <Sparkles size={16} />}
                    {selectedJob.analysis ? "Re-analyze requirements" : "Analyze job requirements"}
                  </button>
                  {!selectedJob.analysis && <span>Analyze the job description before assessing candidates.</span>}
                </div>
                {selectedJob.analysis && (
                  <div className="recruitment-analysis">
                    <p>{selectedJob.analysis.summary}</p>
                    <SkillGroup title="Required skills" skills={selectedJob.analysis.required_skills} />
                    <SkillGroup title="Preferred skills" skills={selectedJob.analysis.preferred_skills} />
                    <div className="recruitment-responsibilities">
                      <strong>Responsibilities</strong>
                      <ul>{selectedJob.analysis.responsibilities.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul>
                    </div>
                  </div>
                )}
              </article>

              <article className="panel recruitment-consent">
                <label>
                  <input type="checkbox" checked={processingConsent} onChange={(event) => setProcessingConsent(event.target.checked)} />
                  <span>I am authorized to process this job/candidate data and understand that AI analysis sends the selected text to the configured model provider.</span>
                </label>
                <small>Analysis is decision support only. A human must review evidence; the system does not accept or reject candidates.</small>
              </article>

              <article className="panel recruitment-add-candidate">
                <div className="panel-heading">
                  <div><p className="panel-overline">CANDIDATE INTAKE</p><h3>Add a candidate</h3></div>
                  <UsersRound size={19} />
                </div>
                <form className="recruitment-form" onSubmit={addCandidate}>
                  <div className="recruitment-form-row">
                    <label>
                      <span>Candidate name or reference</span>
                      <input value={candidateName} onChange={(event) => setCandidateName(event.target.value)} minLength={2} maxLength={120} required placeholder="e.g. Candidate 01" />
                    </label>
                    <label className="recruitment-file-field">
                      <span>Load a plain-text resume</span>
                      <span className="recruitment-file-control"><Upload size={15} /> Choose .txt file<input type="file" accept=".txt,text/plain" onChange={loadTextFile} /></span>
                    </label>
                  </div>
                  <label>
                    <span>Resume text <small>(40–50,000 characters)</small></span>
                    <textarea value={resumeText} onChange={(event) => setResumeText(event.target.value)} minLength={40} maxLength={50_000} required rows={7} placeholder="Paste the candidate's resume text here. Only job-related skills and evidence are used for assessment." />
                  </label>
                  <div className="recruitment-form-footer">
                    <span>{resumeText.length.toLocaleString()} / 50,000 characters · saved only after you submit</span>
                    <button className="button button-primary" type="submit" disabled={!!busy || resumeText.trim().length < 40 || resumeText.length > 50_000}>
                      {busy === "add-candidate" ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />} Save candidate
                    </button>
                  </div>
                </form>
              </article>

              <section className="panel recruitment-candidate-list">
                <div className="panel-heading">
                  <div><p className="panel-overline">CANDIDATE REVIEW</p><h3>Applicants <span className="heading-count">{selectedJob.candidates.length}</span></h3></div>
                  <UserRound size={19} />
                </div>
                {selectedJob.candidates.length ? (
                  <div className="recruitment-candidates">
                    {selectedJob.candidates.map((candidate) => (
                      <CandidateCard
                        key={candidate.id}
                        candidate={candidate}
                        jobAnalyzed={!!selectedJob.analysis}
                        consent={processingConsent}
                        busy={busy}
                        onAssess={assessCandidate}
                        onReview={setReviewed}
                        onDelete={deleteCandidate}
                      />
                    ))}
                  </div>
                ) : <p className="recruitment-empty">No candidates have been added to this role.</p>}
              </section>
            </>
          )}
        </div>
      </div>
    </section>
  );
}

function SkillGroup({ title, skills }: { title: string; skills: string[] }) {
  return (
    <div className="recruitment-skill-group">
      <strong>{title}</strong>
      <div>{skills.length ? skills.map((skill) => <span className="recruitment-chip" key={skill}>{skill}</span>) : <small>None extracted</small>}</div>
    </div>
  );
}

function CandidateCard({ candidate, jobAnalyzed, consent, busy, onAssess, onReview, onDelete }: {
  candidate: RecruitmentCandidateSummary;
  jobAnalyzed: boolean;
  consent: boolean;
  busy: string;
  onAssess: (candidateId: number) => void;
  onReview: (candidate: RecruitmentCandidateSummary) => void;
  onDelete: (candidate: RecruitmentCandidateSummary) => void;
}) {
  const assessment = assessmentOf(candidate);
  return (
    <article className="recruitment-candidate-card">
      <div className="recruitment-candidate-top">
        <div className="recruitment-candidate-identity">
          <span className="recruitment-candidate-avatar"><UserRound size={17} /></span>
          <div><h4>{candidate.candidate_name}</h4><span className={`recruitment-review-status ${candidate.review_status}`}>{candidate.review_status === "reviewed" ? <CheckCircle2 size={13} /> : <FileText size={13} />}{candidate.review_status === "reviewed" ? "Human reviewed" : "Needs human review"}</span></div>
        </div>
        <div className="recruitment-candidate-actions">
          <button
            className="button button-quiet"
            type="button"
            onClick={() => onAssess(candidate.id)}
            disabled={!!busy || !jobAnalyzed || !consent}
            title={!jobAnalyzed ? "Analyze the job description first" : !consent ? "Confirm authorization to process candidate data" : undefined}
          >
            {busy === `candidate-${candidate.id}` ? <LoaderCircle className="spin" size={15} /> : <Sparkles size={15} />}
            {assessment ? "Reassess" : "Analyze & assess"}
          </button>
          <button className="recruitment-delete-button" type="button" onClick={() => onDelete(candidate)} disabled={!!busy} aria-label={`Delete ${candidate.candidate_name}`}>
            <Trash2 size={15} />
          </button>
        </div>
      </div>
      {!jobAnalyzed && <p className="recruitment-inline-note">Analyze the role before assessing this resume.</p>}
      {assessment && (
        <div className="recruitment-assessment">
          <div className="recruitment-score-row">
            <div><strong>{assessment.match_score}%</strong><span>job-related match score · assistive only</span></div>
            <div className="recruitment-score-track"><span style={{ width: `${assessment.match_score}%` }} /></div>
          </div>
          <p className="recruitment-summary">{candidate.profile?.summary}</p>
          <SkillGroup title="Extracted skills (with resume evidence)" skills={skillsOf(candidate.profile).map((skill) => `${skill.skill}: ${skill.evidence}`)} />
          <div className="recruitment-match-grid">
            <div><strong>Matched skills</strong>{assessment.matched_skills.length ? <ul>{assessment.matched_skills.map((item, index) => <li key={`${item.skill}-${index}`}><b>{item.skill}</b> — {item.evidence}</li>)}</ul> : <p>None identified.</p>}</div>
            <div><strong>Skills to verify</strong>{assessment.missing_skills.length ? <ul>{assessment.missing_skills.map((skill) => <li key={skill}>{skill}</li>)}</ul> : <p>No gaps identified by the model.</p>}</div>
          </div>
          <p className="recruitment-rationale">{assessment.rationale}</p>
          <div className="recruitment-report">
            <h5>Evaluation report</h5>
            <p>{assessment.evaluation_report.summary}</p>
            <div className="recruitment-match-grid">
              <div><strong>Evidence-backed strengths</strong><ul>{assessment.evaluation_report.strengths.map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
              <div><strong>Gaps and follow-up points</strong><ul>{[...assessment.evaluation_report.gaps, ...assessment.evaluation_report.follow_up_points].map((item, index) => <li key={`${index}-${item}`}>{item}</li>)}</ul></div>
            </div>
          </div>
          <div className="recruitment-questions">
            <h5>Suggested interview questions</h5>
            {assessment.interview_questions.map((item, index) => (
              <div className="recruitment-question" key={`${index}-${item.question}`}>
                <strong>{index + 1}. {item.question}</strong>
                <span>{item.competency} · {item.rationale}</span>
              </div>
            ))}
          </div>
          <button className="recruitment-review-button" type="button" onClick={() => onReview(candidate)} disabled={!!busy}>
            {candidate.review_status === "reviewed" ? "Return to review queue" : "Mark as human reviewed"}
          </button>
        </div>
      )}
    </article>
  );
}
