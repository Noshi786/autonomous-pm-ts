import { createReadStream, existsSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { loadSettings } from "./config.js";
import { buildServices } from "./container.js";
import { RecruitmentAgent } from "./agents/recruitment.js";
import { buildGraph } from "./graph/workflow.js";
import { makeLlm } from "./llm/client.js";
import { today } from "./services/calendar.js";
import { NotFoundError, ValidationError } from "./services/errors.js";
import { PMTools } from "./tools/pmTools.js";

const settings = loadSettings();
const services = buildServices(settings);
const tools = new PMTools(services, settings);
const distDir = resolve("dist");
const mimeTypes: Record<string, string> = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".webp": "image/webp",
};

function json(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  res.end(JSON.stringify(body));
}

async function bodyJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let bytes = 0;
  for await (const chunk of req) {
    const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    bytes += data.length;
    if (bytes > 1_000_000) throw Object.assign(new Error("Request body exceeds 1 MB"), { statusCode: 413 });
    chunks.push(data);
  }
  try {
    const parsed: unknown = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("Expected a JSON object");
    return parsed as Record<string, unknown>;
  } catch (error) {
    throw Object.assign(new Error(error instanceof Error ? error.message : "Invalid JSON"), { statusCode: 400 });
  }
}

function projectIdFrom(path: string): number | undefined {
  const match = path.match(/^\/api\/projects\/(\d+)$/);
  return match ? Number(match[1]) : undefined;
}

function requireProcessingConsent(body: Record<string, unknown>) {
  if (body.consent !== true)
    throw new ValidationError("Explicit consent is required before sending text to the configured AI provider.");
}

async function recruitmentAgent() {
  const configured = settings.llmProvider === "gemini" ? settings.geminiApiKey : settings.openaiApiKey;
  if (!configured)
    throw Object.assign(new Error(`Configure the ${settings.llmProvider.toUpperCase()} API key in .env to analyze recruitment data.`), { statusCode: 503 });
  return new RecruitmentAgent(await makeLlm(settings, tools), services.recruitment);
}

export async function handleApi(req: IncomingMessage, res: ServerResponse, path: string) {
  if (req.method === "GET" && path === "/api/health") {
    json(res, 200, { ok: true });
    return;
  }
  if (req.method === "GET" && path === "/api/projects") {
    json(res, 200, (await services.projects.listProjects()).reverse());
    return;
  }
  const id = projectIdFrom(path);
  if (req.method === "GET" && id !== undefined) {
    const project = await services.projects.getProject(id);
    json(res, 200, {
      project,
      members: await services.projects.listMembers(id),
      tasks: await services.tasks.listTasks(id),
      dependencies: await services.deps.listEdges(id),
      workload: await services.resources.workload(id),
      progress: await services.progress.projectProgress(id, today()),
      risks: await services.risks.listRisks(id),
      activity: (await services.logs.listLogs(id)).slice(-8).reverse(),
    });
    return;
  }
  const reportMatch = path.match(/^\/api\/projects\/(\d+)\/report$/);
  if (req.method === "GET" && reportMatch) {
    const reportId = Number(reportMatch[1]);
    const data = await services.reports.buildReportData(reportId, today());
    json(res, 200, { markdown: services.reports.renderMarkdown(data) });
    return;
  }
  const recruitmentMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment$/);
  if (req.method === "GET" && recruitmentMatch) {
    json(res, 200, await services.recruitment.listProject(Number(recruitmentMatch[1])));
    return;
  }
  const recruitmentJobsMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/jobs$/);
  if (req.method === "POST" && recruitmentJobsMatch) {
    const body = await bodyJson(req);
    const job = await services.recruitment.createJob(
      Number(recruitmentJobsMatch[1]),
      typeof body.title === "string" ? body.title : "",
      typeof body.description === "string" ? body.description : "",
    );
    json(res, 201, job);
    return;
  }
  const jobAnalyzeMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/jobs\/(\d+)\/analyze$/);
  if (req.method === "POST" && jobAnalyzeMatch) {
    const body = await bodyJson(req);
    requireProcessingConsent(body);
    const agent = await recruitmentAgent();
    json(res, 200, await agent.analyzeJob(Number(jobAnalyzeMatch[1]), Number(jobAnalyzeMatch[2])));
    return;
  }
  const jobCandidatesMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/jobs\/(\d+)\/candidates$/);
  if (req.method === "POST" && jobCandidatesMatch) {
    const body = await bodyJson(req);
    const candidate = await services.recruitment.addCandidate(
      Number(jobCandidatesMatch[1]),
      Number(jobCandidatesMatch[2]),
      typeof body.name === "string" ? body.name : "",
      typeof body.resume_text === "string" ? body.resume_text : "",
    );
    json(res, 201, candidate);
    return;
  }
  const candidateAssessmentMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/candidates\/(\d+)\/assess$/);
  if (req.method === "POST" && candidateAssessmentMatch) {
    const body = await bodyJson(req);
    requireProcessingConsent(body);
    const agent = await recruitmentAgent();
    json(res, 200, await agent.assessCandidate(
      Number(candidateAssessmentMatch[1]),
      Number(candidateAssessmentMatch[2]),
    ));
    return;
  }
  const candidateReviewMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/candidates\/(\d+)\/review$/);
  if (req.method === "PATCH" && candidateReviewMatch) {
    const body = await bodyJson(req);
    if (body.status !== "pending" && body.status !== "reviewed")
      throw new ValidationError("Review status must be 'pending' or 'reviewed'.");
    json(res, 200, await services.recruitment.setReviewStatus(
      Number(candidateReviewMatch[1]),
      Number(candidateReviewMatch[2]),
      body.status,
    ));
    return;
  }
  const candidateDeleteMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/candidates\/(\d+)$/);
  if (req.method === "DELETE" && candidateDeleteMatch) {
    await services.recruitment.deleteCandidate(
      Number(candidateDeleteMatch[1]),
      Number(candidateDeleteMatch[2]),
    );
    json(res, 200, { deleted: true });
    return;
  }
  const jobDeleteMatch = path.match(/^\/api\/projects\/(\d+)\/recruitment\/jobs\/(\d+)$/);
  if (req.method === "DELETE" && jobDeleteMatch) {
    await services.recruitment.deleteJob(Number(jobDeleteMatch[1]), Number(jobDeleteMatch[2]));
    json(res, 200, { deleted: true });
    return;
  }
  if (req.method === "POST" && path === "/api/projects/run") {
    const body = await bodyJson(req);
    const brief = typeof body.brief === "string" ? body.brief.trim() : "";
    if (brief.split(/\s+/).filter(Boolean).length < 8)
      throw Object.assign(new Error("Project brief needs at least 8 words."), { statusCode: 400 });
    const llm = await makeLlm(settings, tools);
    const graph = buildGraph(llm, tools, settings);
    const result = await graph.invoke({
      brief,
      mode: body.planOnly === false ? "full" : "plan_only",
      simulate: body.simulate === true,
      simulate_days: 21,
      seed: 7,
    }, { recursionLimit: 60 });
    json(res, 200, { project_id: result.project_id, report_path: result.report_path, trace: result.trace });
    return;
  }
  const taskMatch = path.match(/^\/api\/tasks\/(\d+)\/progress$/);
  if (req.method === "PATCH" && taskMatch) {
    const body = await bodyJson(req);
    const status = body.status;
    if (status !== undefined && !["todo", "in_progress", "done", "blocked"].includes(String(status)))
      throw Object.assign(new Error("Invalid task status."), { statusCode: 400 });
    const updated = await tools.recordProgress(Number(taskMatch[1]), {
      percent_complete: typeof body.percent_complete === "number" ? body.percent_complete : undefined,
      status: status as "todo" | "in_progress" | "done" | "blocked" | undefined,
      hours_spent: typeof body.hours_spent === "number" ? body.hours_spent : 0,
      note: typeof body.note === "string" ? body.note : "",
    });
    json(res, 200, updated);
    return;
  }
  json(res, 404, { error: "API endpoint not found." });
}

function serveBuiltApp(req: IncomingMessage, res: ServerResponse, urlPath: string) {
  if (!existsSync(distDir)) {
    json(res, 503, { error: "Frontend is not built. Run npm run build:web first." });
    return;
  }
  let pathname: string;
  try {
    pathname = decodeURIComponent(urlPath);
  } catch {
    json(res, 400, { error: "Invalid URL path." });
    return;
  }
  let file = resolve(distDir, `.${pathname}`);
  if (file !== distDir && !file.startsWith(`${distDir}${sep}`)) {
    json(res, 400, { error: "Invalid URL path." });
    return;
  }
  if (!existsSync(file) || !statSync(file).isFile()) file = resolve(distDir, "index.html");
  if (!existsSync(file)) {
    json(res, 404, { error: "Frontend entry point not found." });
    return;
  }
  res.writeHead(200, {
    "content-type": mimeTypes[extname(file)] ?? "application/octet-stream",
    "cache-control": file.endsWith("index.html") ? "no-cache" : "public, max-age=31536000, immutable",
  });
  createReadStream(file).pipe(res);
}

const port = Number(process.env.PORT ?? process.env.API_PORT ?? 3001);
const host = process.env.HOST ?? (process.env.PORT ? "0.0.0.0" : "127.0.0.1");
export async function handleRequest(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);
  try {
    if (!url.pathname.startsWith("/api/")) {
      if (req.method === "GET") serveBuiltApp(req, res, url.pathname);
      else json(res, 405, { error: "Method not allowed." });
      return;
    }
    if (process.env.VERCEL && (!settings.tursoDatabaseUrl || !settings.tursoAuthToken))
      throw Object.assign(new Error("Set TURSO_DATABASE_URL and TURSO_AUTH_TOKEN in Vercel Project Environment Variables."), { statusCode: 503 });
    await services.db.ensureReady();
    await handleApi(req, res, url.pathname);
  } catch (error) {
    const status = typeof error === "object" && error !== null && "statusCode" in error
      ? Number((error as { statusCode: unknown }).statusCode)
      : error instanceof NotFoundError ? 404
      : error instanceof ValidationError ? 400
      : error instanceof Error && /LLM rate limit reached/i.test(error.message) ? 429
      : 500;
    json(res, status, { error: error instanceof Error ? error.message : "Unexpected server error." });
  }
}

const server = createServer(handleRequest);
const entryPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === entryPath)
  server.listen(port, host, () => console.log(`Project workspace API: http://${host}:${port}`));
