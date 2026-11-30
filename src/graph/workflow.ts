/** LangGraph wiring. Nodes only call agents; routing lives in routing.ts; no business logic here. */
import { END, START, StateGraph } from "@langchain/langgraph";
import { AllocatorAgent } from "../agents/allocator";
import { BriefAnalyzerAgent } from "../agents/briefAnalyzer";
import { DependencyAgent } from "../agents/dependency";
import { MonitorAgent } from "../agents/monitor";
import { PlannerAgent } from "../agents/planner";
import { RecoveryAgent } from "../agents/recovery";
import { ReporterAgent } from "../agents/reporter";
import { RiskAgent } from "../agents/risk";
import { SchedulerAgent } from "../agents/scheduler";
import { ProgressSimulatorAgent } from "../agents/simulator";
import { ValidatorAgent } from "../agents/validator";
import type { Settings } from "../config";
import type { LLM } from "../llm/client";
import type { PMTools } from "../tools/pmTools";
import { routeAfterRisk, routeAfterValidation, routeStart } from "./routing";
import { PMAnnotation, type PMState } from "./state";

export function buildGraph(llm: LLM, tools: PMTools, settings: Settings) {
  const node = (agent: { run(s: PMState): Promise<any> }) => (s: PMState) => agent.run(s);
  return new StateGraph(PMAnnotation)
    .addNode("brief_analyzer", node(new BriefAnalyzerAgent(llm, tools)))
    .addNode("planner", node(new PlannerAgent(llm, tools)))
    .addNode("allocator", node(new AllocatorAgent(llm, tools)))
    .addNode("dependency", node(new DependencyAgent(llm, tools)))
    .addNode("scheduler", node(new SchedulerAgent(llm, tools)))
    .addNode("validator", node(new ValidatorAgent(llm, tools)))
    .addNode("simulate_progress", node(new ProgressSimulatorAgent(llm, tools)))
    .addNode("monitor", node(new MonitorAgent(llm, tools)))
    .addNode("risk", node(new RiskAgent(llm, tools)))
    .addNode("recovery", node(new RecoveryAgent(llm, tools)))
    .addNode("reporter", node(new ReporterAgent(llm, tools)))
    .addConditionalEdges(START, routeStart, ["brief_analyzer", "monitor"])
    .addEdge("brief_analyzer", "planner")
    .addEdge("planner", "allocator")
    .addEdge("allocator", "dependency")
    .addEdge("dependency", "scheduler")
    .addEdge("scheduler", "validator")
    .addConditionalEdges("validator", (s) => routeAfterValidation(s, settings), ["planner", "simulate_progress", "monitor", "reporter"])
    .addEdge("simulate_progress", "monitor")
    .addEdge("monitor", "risk")
    .addConditionalEdges("risk", (s) => routeAfterRisk(s, settings), ["recovery", "reporter"])
    .addEdge("recovery", "monitor")
    .addEdge("reporter", END)
    .compile();
}
