import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { AlertTriangle, Check, ChevronDown, FileText, LoaderCircle } from "lucide-react";
import type { Member, Project, Risk, Task, TaskStatus } from "../../src/models/schemas";
import type { ProgressSummary } from "../../src/services/progressService";
import type { WorkloadRow } from "../../src/services/resourceService";
import TaskDependencyGraph, { type DependencyEdge } from "./TaskDependencyGraph";

interface ActivityItem { id: number; agent: string; message: string; created_at: string }
interface ProjectData {
  project: Project; members: Member[]; tasks: Task[]; dependencies: DependencyEdge[];
  workload: WorkloadRow[]; progress: ProgressSummary; risks: Risk[]; activity: ActivityItem[];
}
interface RunState { active: boolean; step: number; total: number; done: boolean; error: string }
type Page = "home" | "agents" | "run" | "tasks" | "schedule" | "risks" | "report";

const PAGES: Page[] = ["home", "agents", "run", "tasks", "schedule", "risks", "report"];
const PLAN_ONLY_AGENTS = 4; // agents that run when "full monitoring flow" is off
const AGENTS = [
  { name: "Planner", desc: "Breaks your brief into tasks", io: "Brief → task list", duties: ["Reads the project brief", "Creates tasks with clear names", "Estimates effort in hours"] },
  { name: "Dependency Analyzer", desc: "Decides what must come first", io: "Tasks → ordered tasks", duties: ["Finds which tasks depend on others", "Stops work starting too early", "Reveals the critical path"] },
  { name: "Task Assigner", desc: "Picks who does what", io: "Tasks + team → owners", duties: ["Matches tasks to roles and skills", "Balances the workload", "Avoids overloading one person"] },
  { name: "Scheduler", desc: "Sets dates and the finish line", io: "Owners + order → timeline", duties: ["Calculates start and end dates", "Compares the plan to your deadline", "Builds the project timeline"] },
  { name: "Progress Monitor", desc: "Spots delays and risks", io: "Timeline → risk flags", duties: ["Tracks progress against the plan", "Flags overloads and late tasks", "Warns early about missed deadlines"] },
  { name: "Reporter", desc: "Writes the final summary", io: "Everything → report", duties: ["Summarises the whole plan", "Shows if you are on track or at risk", "Suggests what to do next"] },
];
const SAMPLE = "Build a library management web app for a small library. Users can search for books and request to borrow or return them. Librarians can manage books and requests. Finish in 3 weeks. Team: 1 frontend developer, 1 backend developer, and 1 QA tester. Plan a small MVP with milestones, task owners, dependencies, and estimated hours.";
const statusLabel: Record<TaskStatus, string> = { todo: "To do", in_progress: "In progress", done: "Complete", blocked: "Blocked" };
const severityLabel: Record<Risk["severity"], string> = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };

const readPage = (): Page => {
  const hash = window.location.hash.slice(1) as Page;
  return PAGES.includes(hash) ? hash : "home";
};
const go = (page: Page) => { window.location.hash = page; };
const dateLabel = (value: string | null | undefined) => {
  if (!value) return "—";
  const [y, m, d] = value.slice(0, 10).split("-").map(Number);
  return new Intl.DateTimeFormat("en", { month: "short", day: "numeric", year: "numeric" }).format(new Date(y, m - 1, d));
};
const dayNum = (value: string) => { const [y, m, d] = value.slice(0, 10).split("-").map(Number); return Date.UTC(y, m - 1, d) / 86_400_000; };
const startOf = (task: Task) => (task as unknown as { start_date?: string | null }).start_date ?? null;
const initials = (value: string) => value.split(/\s+/).slice(0, 2).map((p) => p[0] ?? "").join("").toUpperCase();
const ownerColor = (name: string) => ["mint", "violet", "amber", "blue", "rose"][[...name].reduce((s, c) => s + c.charCodeAt(0), 0) % 5];

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { ...init, headers: { "content-type": "application/json", ...init?.headers } });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? `Request failed (${response.status})`);
  return payload as T;
}

function App() {
  const [page, setPage] = useState<Page>(readPage);
  const [projects, setProjects] = useState<Project[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [data, setData] = useState<ProjectData | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TaskStatus>("all");
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [toast, setToast] = useState<{
    text: string;
    kind: "success" | "error";
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const [run, setRun] = useState<RunState>({ active: false, step: 0, total: AGENTS.length, done: false, error: "" });
  const reqSeqRef = useRef(0);
  const projectPickerRef = useRef<HTMLDivElement>(null);
  const [projectMenuOpen, setProjectMenuOpen] = useState(false);

  useEffect(() => {
    const onHash = () => { setPage(readPage()); window.scrollTo(0, 0); };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);

  const loadProject = async (id: number, quiet = false): Promise<boolean> => {
    const seq = ++reqSeqRef.current;
    if (!quiet) {
      setLoading(true);
      setData(null);
    }
    setError("");
    try {
      const nextData = await request<ProjectData>(`/api/projects/${id}`);
      if (seq !== reqSeqRef.current) return false;
      setData(nextData);
      setError("");
      setToast((current) => current?.kind === "error" ? null : current);
      return true;
    } catch (e) {
      if (seq !== reqSeqRef.current) return false;
      console.error("Could not load project data.", e);
      setError("Project data is temporarily unavailable.");
      setData(null);
      setToast({
        text: "Couldn't load this project. Please try again.",
        kind: "error",
        action: { label: "Retry", onClick: () => { void loadProject(id, quiet); } },
      });
      return false;
    } finally {
      if (seq === reqSeqRef.current && !quiet) setLoading(false);
    }
  };

  useEffect(() => {
    const seq = ++reqSeqRef.current;
    request<Project[]>("/api/projects")
      .then((items) => {
        if (seq !== reqSeqRef.current) return;
        setProjects(items);
        setError("");
        const stored = Number(localStorage.getItem("orchestra-project"));
        const target = items.find((p) => p.id === stored)?.id ?? items[0]?.id ?? null;
        if (target !== null) {
          setSelectedId(target);
        } else {
          setData(null);
          setLoading(false);
        }
      })
      .catch((e: unknown) => {
        if (seq !== reqSeqRef.current) return;
        console.error("Could not load projects.", e);
        setError("Project data is temporarily unavailable.");
        setToast({
          text: "Couldn't load your projects. Please try again.",
          kind: "error",
          action: { label: "Retry", onClick: () => window.location.reload() },
        });
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    if (selectedId === null) return;
    localStorage.setItem("orchestra-project", String(selectedId));
    void loadProject(selectedId);
  }, [selectedId]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), toast.kind === "error" ? 8000 : 4200);
    return () => window.clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!projectMenuOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (event.target instanceof Node && !projectPickerRef.current?.contains(event.target))
        setProjectMenuOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProjectMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [projectMenuOpen]);

  // While the backend is busy creating a plan, move the highlight through the agents (estimated).
  useEffect(() => {
    if (!run.active) return;
    const t = window.setInterval(() => setRun((r) => ({ ...r, step: Math.min(r.step + 1, r.total - 1) })), 6000);
    return () => window.clearInterval(t);
  }, [run.active]);

  const filteredTasks = useMemo(() => {
    const text = query.trim().toLowerCase();
    return (data?.tasks ?? []).filter((t) => {
      const hit = !text || [t.title, t.milestone, t.role_required, statusLabel[t.status]].some((v) => (v ?? "").toLowerCase().includes(text));
      return hit && (statusFilter === "all" || t.status === statusFilter);
    });
  }, [data, query, statusFilter]);

  const startRun = async (brief: string, fullRun: boolean) => {
    const total = fullRun ? AGENTS.length : PLAN_ONLY_AGENTS;
    setRun({ active: true, step: 0, total, done: false, error: "" });
    go("run");
    try {
      const result = await request<{ project_id: number }>("/api/projects/run", {
        method: "POST",
        body: JSON.stringify({ brief, planOnly: !fullRun }),
      });
      const updatedProjects = await request<Project[]>("/api/projects");
      setProjects(updatedProjects);
      localStorage.setItem("orchestra-project", String(result.project_id));
      if (selectedId === result.project_id) {
        await loadProject(result.project_id, true);
      } else {
        setSelectedId(result.project_id);
      }
      setRun({ active: false, step: total, total, done: true, error: "" });
    } catch (e) {
      setRun((r) => ({ ...r, active: false, error: e instanceof Error ? e.message : "Project creation failed." }));
    }
  };

  const refresh = async () => {
    if (selectedId === null) return;
    setRefreshing(true);
    try {
      const [updatedProjects, projectLoaded] = await Promise.all([
        request<Project[]>("/api/projects"),
        loadProject(selectedId, true),
      ]);
      if (!projectLoaded) return;
      setProjects(updatedProjects);
      setToast({ text: "Data refreshed.", kind: "success" });
    } catch (e) {
      console.error("Could not refresh project data.", e);
      setToast({
        text: "Couldn't refresh project data. Please try again.",
        kind: "error",
        action: { label: "Retry", onClick: () => { void refresh(); } },
      });
    } finally {
      setRefreshing(false);
    }
  };

  const saveProgress = async (task: Task, payload: { percent_complete: number; status: TaskStatus; hours_spent: number; note: string }) => {
    await request<Task>(`/api/tasks/${task.id}/progress`, { method: "PATCH", body: JSON.stringify(payload) });
    if (selectedId === task.project_id) {
      await loadProject(task.project_id, true);
    }
    setEditingTask(null);
    setToast({ text: "Progress update saved.", kind: "success" });
  };

  const downloadReport = async () => {
    if (!data) return;
    try {
      const result = await request<{ markdown: string }>(`/api/projects/${data.project.id}/report`);
      const url = URL.createObjectURL(new Blob([result.markdown], { type: "text/markdown" }));
      const a = document.createElement("a");
      a.href = url; a.download = `project-${data.project.id}-status-report.md`; a.click();
      URL.revokeObjectURL(url);
    } catch (e) { setToast({ text: e instanceof Error ? e.message : "Could not create report.", kind: "error" }); }
  };

  const ready = !!data && data.project.id === selectedId;
  const selectedProject = projects.find((project) => project.id === selectedId) ?? null;
  const chooseProject = (id: number) => {
    setProjectMenuOpen(false);
    if (id === selectedId) return;
    setError("");
    setData(null);
    setSelectedId(id);
  };
  const link = (p: Page, label: string, state?: "ready" | "busy") => (
    <a key={p} href={`#${p}`} className={`or-link ${page === p ? "on" : ""}`}>{label}<i className={`or-dot ${state ?? ""}`} /></a>
  );

  return (
    <div className="or-app">
      <aside className="or-side">
        <div className="or-brand"><div className="or-mark">O</div><div><b>Orchestra</b><small>AI project team</small></div></div>
        <div className="or-label">Your project</div>
        <div className={`or-project-picker ${projectMenuOpen ? "open" : ""}`} ref={projectPickerRef}>
          <button
            type="button"
            className="or-project-trigger"
            aria-expanded={projectMenuOpen}
            aria-controls="or-project-options"
            disabled={projects.length === 0}
            onClick={() => setProjectMenuOpen((open) => !open)}
          >
            <span className="or-project-mark">{selectedProject ? `#${selectedProject.id}` : "—"}</span>
            <span className="or-project-copy">
              <strong title={selectedProject?.name}>{selectedProject?.name ?? "No project selected"}</strong>
              <small>{selectedProject ? `Project #${selectedProject.id}` : "Choose a project"}</small>
            </span>
            <ChevronDown size={16} aria-hidden="true" />
          </button>
          {projectMenuOpen && projects.length > 0 && (
            <div className="or-project-menu" id="or-project-options" role="group" aria-label="Projects">
              {projects.map((project) => (
                <button
                  type="button"
                  aria-pressed={project.id === selectedId}
                  className="or-project-option"
                  key={project.id}
                  onClick={() => chooseProject(project.id)}
                >
                  <span className="or-project-option-mark">{project.name.slice(0, 1).toUpperCase()}</span>
                  <span className="or-project-option-copy">
                    <strong>{project.name}</strong>
                    <small>Project #{project.id} · Due {dateLabel(project.deadline)}</small>
                  </span>
                  {project.id === selectedId && <Check size={16} aria-hidden="true" />}
                </button>
              ))}
            </div>
          )}
        </div>
        <nav className="or-nav">
          {link("home", "Home")}
          {link("agents", "Meet the agents")}
          {link("run", "Live progress", run.active ? "busy" : run.done ? "ready" : undefined)}
          {link("tasks", "Tasks", ready ? "ready" : undefined)}
          {link("schedule", "Schedule", ready ? "ready" : undefined)}
          {link("risks", "Risks & team", ready ? "ready" : undefined)}
          {link("report", "Report", ready ? "ready" : undefined)}
        </nav>
      </aside>

      <main className="or-main">
        {page === "home" && <Home data={ready ? data : null} busy={run.active} onStart={startRun} />}
        {page === "agents" && <AgentsPage />}
        {page === "run" && <RunPage run={run} data={ready ? data : null} />}
        {page !== "home" && page !== "agents" && page !== "run" && (loading || !ready ? (
          !data && error ? (
            <div className="or-card or-empty">
              <span>No project details are loaded.</span>
              <button
                type="button"
                className="or-btn ghost"
                onClick={() => selectedId === null ? window.location.reload() : void loadProject(selectedId)}
              >
                Try again
              </button>
            </div>
          ) : (
            <div className="or-card or-empty"><LoaderCircle className="spin" size={18} /> Loading your project…</div>
          )
        ) : (
          <ProjectPages
            page={page}
            data={data}
            tasks={filteredTasks}
            query={query}
            onQuery={setQuery}
            statusFilter={statusFilter}
            onFilter={setStatusFilter}
            onEdit={setEditingTask}
            onRefresh={refresh}
            refreshing={refreshing}
            onDownload={downloadReport}
          />
        ))}
      </main>

      {editingTask && <ProgressModal task={editingTask} onClose={() => setEditingTask(null)} onSave={saveProgress} />}
      {toast && (
        <div className={`or-toast ${toast.kind}`} role={toast.kind === "error" ? "alert" : "status"}>
          {toast.kind === "success" ? <Check size={16} /> : <AlertTriangle size={16} />}
          <span>{toast.text}</span>
          {toast.action && (
            <button type="button" className="or-toast-action" onClick={toast.action.onClick}>
              {toast.action.label}
            </button>
          )}
          <button type="button" className="or-toast-close" aria-label="Dismiss notification" onClick={() => setToast(null)}>
            ×
          </button>
        </div>
      )}
    </div>
  );
}

function Home({ data, busy, onStart }: { data: ProjectData | null; busy: boolean; onStart: (brief: string, full: boolean) => void }) {
  const [brief, setBrief] = useState("");
  const [full, setFull] = useState(false);
  const [err, setErr] = useState("");
  const words = brief.trim().split(/\s+/).filter(Boolean).length;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (words < 8) { setErr("Add at least 8 words so the agents understand your project."); return; }
    setErr(""); onStart(brief.trim(), full);
  };
  return (
    <div className="or-page">
      <div className="or-hero"><div className="or-orb o1" /><div className="or-orb o2" /><div className="or-orb o3" />
        <h1>Your AI project team,<br /><span>working in sync.</span></h1>
        <p>Describe your project in plain words. Specialist agents plan it, assign it, schedule it and watch for delays.</p>
      </div>
      <form className="or-card" onSubmit={submit}>
        <h2>Tell us about your project</h2>
        <p className="or-hint">What are you building, how long do you have, and who is on the team?</p>
        <textarea className="or-textarea" rows={5} value={brief} onChange={(e) => { setBrief(e.target.value); setErr(""); }} placeholder="For example: Build a customer portal in 10 weeks. The team has 2 frontend engineers, 1 backend engineer and a designer…" />
        <div className="or-row"><span className="or-hint" style={{ margin: 0 }}>{words} words</span>
          <button type="button" className="or-text" onClick={() => { setBrief(SAMPLE); setErr(""); }}>Use a sample brief</button></div>
        <label className="or-check"><input type="checkbox" checked={full} onChange={(e) => setFull(e.target.checked)} />
          <span><b>Run the full monitoring flow</b><small>Also runs risk analysis and the status report (takes longer).</small></span></label>
        {err && <div className="or-err"><AlertTriangle size={15} />{err}</div>}
        <div className="or-row"><button className="or-btn" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={16} /> Agents are working…</> : "Start planning"}</button></div>
      </form>
      <div className="or-steps">
        {[["Describe", "Write your project brief in your own words."], ["Watch", "See the agents work through it, step by step."], ["Review", "Open the tasks, schedule, risks and report."]].map(([t, d], i) => (
          <div className="or-step" key={t}><div className="n">{i + 1}</div><b>{t}</b><span>{d}</span></div>
        ))}
      </div>
      {data && (
        <div className="or-card">
          <p className="or-label dark">Current project</p>
          <h2>{data.project.name}</h2>
          <p className="or-hint">{data.project.goal || data.project.brief}</p>
          <div className="or-pbar"><div style={{ width: `${Math.min(100, data.progress.actual_pct)}%` }} /></div>
          <div className="or-row"><span className="or-hint" style={{ margin: 0 }}>{data.progress.actual_pct}% complete · Due {dateLabel(data.project.deadline)}</span>
            <a className="or-btn ghost" href="#tasks">Open tasks</a><a className="or-btn ghost" href="#report">Open report</a></div>
        </div>
      )}
    </div>
  );
}

function AgentsPage() {
  return (
    <div className="or-page">
      <h1 className="or-h1">Meet the agents</h1><p className="or-sub">Each agent has one clear job. They pass results forward in this order.</p>
      <div className="or-roles">
        {AGENTS.map((a, i) => (
          <div className="or-role" key={a.name}><div className="n">{i + 1}</div><h3>{a.name}</h3><p>{a.desc}</p>
            <ul>{a.duties.map((d) => <li key={d}>{d}</li>)}</ul><div className="io">{a.io}</div></div>
        ))}
      </div>
    </div>
  );
}

function RunPage({ run, data }: { run: RunState; data: ProjectData | null }) {
  const idle = !run.active && !run.done && !run.error;
  const pct = run.done ? 100 : Math.round((run.step / run.total) * 100);
  const state = (i: number) => i >= run.total ? "skip" : run.done || i < run.step ? "done" : run.active && i === run.step ? "work" : "wait";
  const label = { skip: "Not run", done: "Done", work: "Working…", wait: "Waiting" } as const;
  const text = run.error ? `Something went wrong: ${run.error}` : run.done ? "All done! Your project plan is ready."
    : run.active ? `Step ${run.step + 1} of ${run.total} · ${AGENTS[run.step].name} is working…` : "Nothing is running. Describe a project on Home to start.";
  return (
    <div className="or-page">
      <h1 className="or-h1">Live progress</h1><p className="or-sub">Watch the agents work through your project.</p>
      <div className="or-card">
        <b>{text}</b>
        <div className="or-pbar"><div style={{ width: `${pct}%` }} /></div>
        <div className="or-agents">
          {AGENTS.map((a, i) => (
            <div className={`or-ag ${state(i)}`} key={a.name}><div className="n">{i + 1}</div><b>{a.name}</b><small>{a.desc}</small><div className="st">{label[state(i)]}</div></div>
          ))}
        </div>
        {run.active && <p className="or-hint" style={{ margin: "12px 0 0" }}>Plans can take a minute. Please keep this page open.</p>}
      </div>
      {run.done && (
        <div className="or-card or-done"><h2>Your plan is ready</h2>
          <div className="or-row"><a className="or-btn" href="#tasks">Tasks</a><a className="or-btn" href="#schedule">Schedule</a><a className="or-btn" href="#risks">Risks</a><a className="or-btn" href="#report">Report</a></div></div>
      )}
      <div className="or-card"><h2>What the agents did</h2><p className="or-hint">Real activity saved by the agents for this project.</p>
        {data?.activity.length ? (
          <div className="or-feed">{data.activity.slice(0, 12).map((item) => (
            <div className="or-ev" key={item.id}><div className="who">{item.agent.replaceAll("_", " ")}<em>{new Date(item.created_at).toLocaleString()}</em></div><p>{item.message}</p></div>
          ))}</div>
        ) : <div className="or-empty">{idle ? "No activity yet." : "Activity will appear when the plan is saved."}</div>}
      </div>
    </div>
  );
}

function ProjectPages({ page, data, tasks, query, onQuery, statusFilter, onFilter, onEdit, onRefresh, refreshing, onDownload }: {
  page: Page; data: ProjectData; tasks: Task[]; query: string; onQuery: (v: string) => void;
  statusFilter: "all" | TaskStatus; onFilter: (v: "all" | TaskStatus) => void; onEdit: (t: Task) => void;
  onRefresh: () => void; refreshing: boolean; onDownload: () => void;
}) {
  const { project, members, progress, risks, workload } = data;
  const done = progress.status_counts.done ?? 0;
  const health = risks.some((r) => r.severity === "critical") ? "At risk"
    : risks.some((r) => r.severity === "high") || progress.spi < 0.9 ? "Needs attention" : "On track";
  const head = (title: string, sub: string) => (
    <div className="or-top"><div><h1 className="or-h1">{title}</h1><p className="or-sub">{sub}</p></div>
      <button className="or-btn ghost" onClick={onRefresh} disabled={refreshing}>{refreshing ? <LoaderCircle className="spin" size={15} /> : null} Refresh</button></div>
  );
  const ctx = <div className="or-ctx"><b>{project.name}</b><span>Project #{project.id}</span><span>Due {dateLabel(project.deadline)}</span></div>;

  if (page === "tasks") return (
    <div className="or-page">{head("Tasks", "Everything to be done, who does it, and what has to happen first.")}{ctx}
      <TaskDependencyGraph tasks={data.tasks} dependencies={data.dependencies} members={members} />
      <div className="or-card tw">
        <div className="or-filters">
          <input className="or-input" placeholder="Search tasks…" aria-label="Search tasks" value={query} onChange={(e) => onQuery(e.target.value)} />
          <select className="or-input" aria-label="Filter by status" value={statusFilter} onChange={(e) => onFilter(e.target.value as "all" | TaskStatus)}>
            <option value="all">All tasks</option>{Object.entries(statusLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
          </select>
        </div>
        <table className="or-table"><thead><tr><th>Task</th><th>Owner</th><th>Due</th><th>Status</th><th>Progress</th><th /></tr></thead>
          <tbody>{tasks.map((t) => {
            const person = members.find((m) => m.id === t.assignee_id);
            return (
              <tr key={t.id}>
                <td><b>{t.title}</b>{t.is_critical && <span className="or-crit">Critical</span>}<small>{t.milestone || t.role_required}</small></td>
                <td><span className="or-own"><i className={`or-av or-c-${ownerColor(person?.name ?? "x")}`}>{person ? initials(person.name) : "–"}</i>{person?.name ?? "Unassigned"}</span></td>
                <td>{dateLabel(t.end_date)}</td>
                <td><span className={`or-st ${t.status}`}>{statusLabel[t.status]}</span></td>
                <td><div className="or-mini"><span style={{ width: `${Math.min(100, t.percent_complete)}%` }} /></div><small>{Math.round(t.percent_complete)}%</small></td>
                <td><button className="or-btn ghost sm" onClick={() => onEdit(t)}>Update</button></td>
              </tr>
            );
          })}
          {tasks.length === 0 && <tr><td colSpan={6} className="or-empty">{query || statusFilter !== "all" ? "No tasks match these filters." : "No tasks yet."}</td></tr>}</tbody></table>
      </div>
    </div>
  );

  if (page === "schedule") return (
    <div className="or-page">{head("Schedule", "Each bar is a task. The red dashed line is your deadline.")}{ctx}
      <div className="or-card tw"><Gantt tasks={data.tasks} members={members} deadline={project.deadline} /></div></div>
  );

  if (page === "risks") return (
    <div className="or-page">{head("Risks & team", "What the Progress Monitor flagged, and how the work is shared.")}{ctx}
      <div className="or-card"><h2>Risks <span className="or-count">{risks.length}</span></h2>
        {risks.length ? risks.map((r) => (
          <div className="or-risk" key={r.id}><span className={`or-sev ${r.severity}`}>{severityLabel[r.severity]}</span>
            <span><small>{r.category.replaceAll("_", " ")}</small>{r.description}</span></div>
        )) : <div className="or-empty">No risks reported for this plan.</div>}
      </div>
      <div className="or-card"><h2>Team workload</h2><p className="or-hint">Estimated from task assignments.</p>
        {workload.length ? workload.map((p) => (
          <div className="or-person" key={p.member_id}>
            <i className={`or-av or-c-${ownerColor(p.name)}`}>{initials(p.name)}</i>
            <div className="who"><b>{p.name}</b><small>{p.role}</small></div>
            <div className="load"><small>{p.assigned_hours}h / {p.capacity_hours}h · {Math.round(p.utilization_pct)}%</small>
              <div className="or-mini wide"><span className={p.utilization_pct > 100 ? "over" : ""} style={{ width: `${Math.min(100, p.utilization_pct)}%` }} /></div></div>
          </div>
        )) : <div className="or-empty">No team members in this plan.</div>}
      </div>
    </div>
  );

  return (
    <div className="or-page">{head("Report", "The short version of your project plan.")}{ctx}
      <div className="or-card">
        <div className="or-stats">
          <div><span>Tasks</span><b>{data.tasks.length}</b></div>
          <div><span>Completed</span><b>{done}</b></div>
          <div><span>Progress</span><b>{progress.actual_pct}%</b></div>
          <div><span>Status</span><b className={health === "On track" ? "good" : health === "At risk" ? "bad" : "warn"}>{health}</b></div>
        </div>
        <h2 style={{ marginTop: 22 }}>Milestones</h2>
        {Object.entries(progress.milestones).length ? Object.entries(progress.milestones).map(([name, v]) => (
          <div className="or-ms" key={name}><span>{name}</span>
            <div className="or-mini wide"><span style={{ width: `${Math.min(100, v.progress_pct)}%` }} /><i style={{ left: `${Math.min(100, v.planned_pct)}%` }} /></div>
            <b>{v.progress_pct}%</b></div>
        )) : <p className="or-hint">Milestones appear once the project has tasks.</p>}
        <p className="or-hint">The thin marker shows where each milestone should be by now.</p>
        <div className="or-row"><button className="or-btn" onClick={onDownload}><FileText size={16} /> Download report</button></div>
      </div>
    </div>
  );
}

function Gantt({ tasks, members, deadline }: { tasks: Task[]; members: Member[]; deadline: string }) {
  const rows = tasks.filter((t) => startOf(t) && t.end_date);
  if (!rows.length) return <div className="or-empty">Task dates will appear here once the Scheduler has run.</div>;
  const dl = deadline ? dayNum(deadline) : null;
  const min = Math.min(...rows.map((t) => dayNum(startOf(t)!)));
  const max = Math.max(...rows.map((t) => dayNum(t.end_date!)), dl ?? 0);
  const span = max - min + 1;
  const pct = (n: number) => ((n - min) / span) * 100;
  const weeks = Math.ceil(span / 7);
  return (
    <div className="or-gantt" style={{ ["--w" as string]: `${700 / span}%` }}>
      <div className="gh"><div className="gl" /><div className="gt">{Array.from({ length: weeks }, (_, i) => <span key={i}>Week {i + 1}</span>)}</div></div>
      <div className="gbody">
        {rows.map((t, i) => {
          const person = members.find((m) => m.id === t.assignee_id);
          const s = dayNum(startOf(t)!), e = dayNum(t.end_date!);
          return (
            <div className="gr" key={t.id}><div className="gl" title={t.title}>{t.title}</div>
              <div className="gt"><div className={`bar or-c-${ownerColor(person?.name ?? "x")}`} style={{ left: `${pct(s)}%`, width: `${((e - s + 1) / span) * 100}%`, animationDelay: `${i * 60}ms` }} title={`${person?.name ?? "Unassigned"} · ${dateLabel(startOf(t))} → ${dateLabel(t.end_date)}`} /></div></div>
          );
        })}
        {dl !== null && <div className="gdl"><div style={{ left: `${pct(dl)}%` }} /></div>}
      </div>
      <div className="or-legend">{members.map((m) => <span key={m.id}><i className={`or-c-${ownerColor(m.name)}`} />{m.name}</span>)}<span className="red">┆ Deadline</span></div>
    </div>
  );
}

function ProgressModal({ task, onClose, onSave }: {
  task: Task; onClose: () => void;
  onSave: (task: Task, payload: { percent_complete: number; status: TaskStatus; hours_spent: number; note: string }) => Promise<void>;
}) {
  const [percent, setPercent] = useState(task.percent_complete);
  const [status, setStatus] = useState<TaskStatus>(task.status);
  const [hours, setHours] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr("");
    try { await onSave(task, { percent_complete: Number(percent), status, hours_spent: Number(hours || 0), note: note.trim() }); }
    catch (x) { setErr(x instanceof Error ? x.message : "Could not save this update."); }
    finally { setBusy(false); }
  };
  return (
    <div className="or-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !busy) onClose(); }}>
      <form className="or-modal" role="dialog" aria-modal="true" aria-labelledby="or-pt" onSubmit={save}>
        <h2 id="or-pt">Update task progress</h2><p className="or-hint"><b>{task.title}</b></p>
        <div className="or-grid3">
          <label>Progress (%)<input className="or-input" type="number" min={0} max={100} value={percent} onChange={(e) => setPercent(Number(e.target.value))} required /></label>
          <label>Status<select className="or-input" value={status} onChange={(e) => setStatus(e.target.value as TaskStatus)}>{Object.entries(statusLabel).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
          <label>Hours this update<input className="or-input" type="number" min={0} step={0.5} placeholder="0" value={hours} onChange={(e) => setHours(e.target.value)} /></label>
        </div>
        <label>Note (optional)<textarea className="or-textarea" rows={3} placeholder="What changed since the last update?" value={note} onChange={(e) => setNote(e.target.value)} /></label>
        {err && <div className="or-err"><AlertTriangle size={15} />{err}</div>}
        <div className="or-row end"><button type="button" className="or-btn ghost" onClick={onClose} disabled={busy}>Cancel</button>
          <button className="or-btn" disabled={busy}>{busy ? <><LoaderCircle className="spin" size={15} /> Saving…</> : "Save update"}</button></div>
      </form>
    </div>
  );
}

export default App;