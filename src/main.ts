import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { loadSettings } from "./config.js";
import { buildServices } from "./container.js";
import { buildGraph } from "./graph/workflow.js";
import { makeLlm } from "./llm/client.js";
import { PMTools } from "./tools/pmTools.js";

const { values: v, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    db: { type: "string" }, "brief-file": { type: "string" }, brief: { type: "string" },
    "plan-only": { type: "boolean" }, "mock-sdk": { type: "boolean" }, backend: { type: "string" }, simulate: { type: "boolean" }, "simulate-days": { type: "string" }, seed: { type: "string" },
    mock: { type: "boolean" }, "mock-overplan": { type: "boolean" }, "project-id": { type: "string" }, "as-of": { type: "string" },
    "task-id": { type: "string" }, percent: { type: "string" }, status: { type: "string" }, hours: { type: "string" }, note: { type: "string" },
  },
});

const settings = loadSettings();
if (v.db) settings.dbPath = v.db;
const services = buildServices(settings);
const tools = new PMTools(services, settings);
const cmd = positionals[0];
const llmOpts = () => ({ mock: v.mock, mockSdk: v["mock-sdk"], mockOverplan: v["mock-overplan"], backend: v.backend as "agents" | "openai" | undefined });
const num = (s: string | undefined) => (s === undefined ? undefined : Number(s));

async function main() {
  await services.db.ensureReady();
  try {
    if (cmd === "run") {
      const brief = v.brief ?? (v["brief-file"] ? readFileSync(v["brief-file"], "utf-8") : "");
      if (!brief) throw new Error("Provide --brief-file or --brief");
      const app = buildGraph(await makeLlm(settings, tools, llmOpts()), tools, settings);
      const out = await app.invoke(
        { brief, mode: v["plan-only"] ? "plan_only" : "full", simulate: !!v.simulate, simulate_days: num(v["simulate-days"]) ?? 21, seed: num(v.seed) ?? 7 },
        { recursionLimit: 60 });
      console.log("\n=== AGENT TRACE ===\n" + out.trace.join("\n"));
      console.log(`\nProject id: ${out.project_id}   Report: ${out.report_path}`);
    } else if (cmd === "monitor") {
      const app = buildGraph(await makeLlm(settings, tools, llmOpts()), tools, settings);
      const out = await app.invoke({ mode: "monitor", project_id: Number(v["project-id"]), as_of: v["as-of"] ?? "" }, { recursionLimit: 40 });
      console.log(out.trace.join("\n") + `\n\nReport: ${out.report_path}`);
    } else if (cmd === "update") {
      const t = await tools.recordProgress(Number(v["task-id"]), { percent_complete: num(v.percent), status: v.status as any, hours_spent: num(v.hours) ?? 0, note: v.note ?? "" });
      console.log(`Task ${t.id} '${t.title}': ${t.status} ${t.percent_complete}%`);
    } else if (cmd === "show") {
      const pid = Number(v["project-id"]);
      const names = new Map((await tools.listMembers(pid)).map((m) => [m.id, m.name]));
      for (const t of await tools.listTasks(pid))
        console.log(`${String(t.id).padStart(3)} ${t.is_critical ? "*" : " "} ${t.title.slice(0, 48).padEnd(48)} ${(names.get(t.assignee_id ?? -1) ?? "-").padEnd(14)} ${t.start_date} -> ${t.end_date}  ${t.status.padEnd(11)} ${t.percent_complete.toFixed(0)}%`);
    } else {
      console.log("Usage: npm start -- <run|monitor|update|show> [options]   (see README)");
    }
  } finally {
    await services.db.ensureReady();
  }
}
main().catch((e) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
