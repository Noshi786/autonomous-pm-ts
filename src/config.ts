/** Central configuration. Everything environment-specific comes from .env. */
import "dotenv/config";

export interface Settings {
  llmProvider: "openai" | "gemini";
  geminiApiKey?: string;
  geminiModel: string;
  geminiBaseUrl: string;
  mcpServerUrl?: string;
  tracingEnabled: boolean;
  openaiApiKey?: string;
  openaiModel: string;
  openaiBaseUrl?: string;
  openaiMaxRetries: number;
  dbPath: string;
  tursoDatabaseUrl?: string;
  tursoAuthToken?: string;
  reportsDir: string;
  logLevel: string;
  defaultHoursPerWeek: number;
  maxPlanAttempts: number;
  maxRecoveryAttempts: number;
  riskReplanThreshold: number;
  /** "agents" = OpenAI Agents SDK (tools, guardrails, sessions, handoffs); "openai" = plain Chat Completions */
  llmBackend: "agents" | "openai";
  /** Use OpenAI's server-side Conversations API for agent memory instead of database-backed sessions */
  useServerConversations: boolean;
  agentsMaxTurns: number;
}

export const defaultSettings: Settings = {
  llmProvider: "openai" ,
  geminiModel: "gemini-3.5-flash-lite",
  geminiBaseUrl: "https://generativelanguage.googleapis.com/v1beta/openai/",
  tracingEnabled: true,
  openaiModel: "gpt-4o-mini",
  openaiMaxRetries: 3,
  dbPath: "data/pm.db",
  reportsDir: "reports",
  logLevel: "INFO",
  defaultHoursPerWeek: 30,
  maxPlanAttempts: 3,
  maxRecoveryAttempts: 1,
  riskReplanThreshold: 3,
  llmBackend: "agents",
  useServerConversations: false,
  agentsMaxTurns: 8,
};

export const hoursPerDay = (s: Settings) => s.defaultHoursPerWeek / 5;

export function loadSettings(): Settings {
  const e = process.env;
  const num = (v: string | undefined, d: number) => (v && v.trim() !== "" ? Number(v) : d);
  return {
    llmProvider: (e.LLM_PROVIDER ?? "").toLowerCase() === "gemini" ? "gemini" : "openai",
    geminiApiKey: e.GEMINI_API_KEY || undefined,
    geminiModel: e.GEMINI_MODEL || defaultSettings.geminiModel,
    geminiBaseUrl: e.GEMINI_BASE_URL || defaultSettings.geminiBaseUrl,
    mcpServerUrl: e.MCP_SERVER_URL || undefined,
    tracingEnabled: (e.TRACING_ENABLED ?? "true").toLowerCase() === "true",
    openaiApiKey: e.OPENAI_API_KEY || undefined,
    openaiModel: e.OPENAI_MODEL || defaultSettings.openaiModel,
    openaiBaseUrl: e.OPENAI_BASE_URL || undefined,
    openaiMaxRetries: num(e.OPENAI_MAX_RETRIES, 3),
    dbPath: e.DB_PATH || (e.VERCEL ? "/tmp/autonomous-pm.db" : defaultSettings.dbPath),
    tursoDatabaseUrl: e.TURSO_DATABASE_URL || undefined,
    tursoAuthToken: e.TURSO_AUTH_TOKEN || undefined,
    reportsDir: e.REPORTS_DIR || defaultSettings.reportsDir,
    logLevel: e.LOG_LEVEL || "INFO",
    defaultHoursPerWeek: num(e.DEFAULT_HOURS_PER_WEEK, 30),
    maxPlanAttempts: num(e.MAX_PLAN_ATTEMPTS, 3),
    maxRecoveryAttempts: num(e.MAX_RECOVERY_ATTEMPTS, 1),
    riskReplanThreshold: num(e.RISK_REPLAN_THRESHOLD, 3),
    llmBackend: e.LLM_BACKEND === "openai" ? "openai" : "agents",
    useServerConversations: (e.USE_SERVER_CONVERSATIONS ?? "false").toLowerCase() === "true",
    agentsMaxTurns: num(e.AGENTS_MAX_TURNS, 8),
  };
}
