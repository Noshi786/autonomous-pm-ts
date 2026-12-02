import { useMemo } from "react";
import { ArrowRight, GitBranch, Link2, Unlink } from "lucide-react";
import type { Task } from "../../src/models/schemas";

export interface DependencyEdge {
  task_id: number;
  depends_on_id: number;
}

interface PositionedTask {
  task: Task;
  level: number;
  order: number;
}

interface GraphNode extends PositionedTask {
  x: number;
  y: number;
}

const NODE_WIDTH = 236;
const NODE_HEIGHT = 140;
const COLUMN_GAP = 92;
const ROW_GAP = 20;
const PADDING = 24;

export function layoutTaskGraph(tasks: Task[], dependencies: DependencyEdge[]) {
  const taskById = new Map(tasks.map((task) => [task.id, task]));
  const prerequisites = new Map(tasks.map((task) => [task.id, [] as number[]]));
  const successors = new Map(tasks.map((task) => [task.id, [] as number[]]));
  for (const edge of dependencies) {
    if (!taskById.has(edge.task_id) || !taskById.has(edge.depends_on_id)) continue;
    prerequisites.get(edge.task_id)!.push(edge.depends_on_id);
    successors.get(edge.depends_on_id)!.push(edge.task_id);
  }

  const indegree = new Map(tasks.map((task) => [task.id, prerequisites.get(task.id)!.length]));
  const ready = tasks.filter((task) => indegree.get(task.id) === 0).map((task) => task.id).sort((a, b) => a - b);
  const levels = new Map(tasks.map((task) => [task.id, 0]));
  const ordered: number[] = [];
  while (ready.length) {
    const taskId = ready.shift()!;
    ordered.push(taskId);
    for (const nextId of successors.get(taskId)!) {
      levels.set(nextId, Math.max(levels.get(nextId)!, levels.get(taskId)! + 1));
      indegree.set(nextId, indegree.get(nextId)! - 1);
      if (indegree.get(nextId) === 0) {
        ready.push(nextId);
        ready.sort((a, b) => a - b);
      }
    }
  }

  const hasCycle = ordered.length !== tasks.length;
  const safeOrder = hasCycle ? tasks.map((task) => task.id) : ordered;
  const byLevel = new Map<number, number[]>();
  safeOrder.forEach((taskId) => {
    const level = hasCycle ? 0 : levels.get(taskId)!;
    byLevel.set(level, [...(byLevel.get(level) ?? []), taskId]);
  });

  const nodes: GraphNode[] = [];
  const positions = new Map<number, { x: number; y: number }>();
  for (const [level, ids] of byLevel) {
    ids.forEach((taskId, order) => {
      const position = {
        x: PADDING + level * (NODE_WIDTH + COLUMN_GAP),
        y: PADDING + order * (NODE_HEIGHT + ROW_GAP),
      };
      positions.set(taskId, position);
      nodes.push({ task: taskById.get(taskId)!, level, order, ...position });
    });
  }

  const columns = Math.max(1, ...[...byLevel.keys()].map((level) => level + 1));
  const rows = Math.max(1, ...[...byLevel.values()].map((ids) => ids.length));
  return {
    nodes,
    edges: hasCycle ? [] : dependencies.flatMap((edge) => {
      const prerequisite = positions.get(edge.depends_on_id);
      const dependent = positions.get(edge.task_id);
      return prerequisite && dependent
        ? [{ ...edge, from: prerequisite, to: dependent }]
        : [];
    }),
    width: PADDING * 2 + columns * NODE_WIDTH + (columns - 1) * COLUMN_GAP,
    height: PADDING * 2 + rows * NODE_HEIGHT + (rows - 1) * ROW_GAP,
    hasCycle,
  };
}

const statusLabel = { todo: "To do", in_progress: "In progress", done: "Complete", blocked: "Blocked" } as const;

export default function TaskDependencyGraph({
  tasks,
  dependencies,
  members,
}: {
  tasks: Task[];
  dependencies: DependencyEdge[];
  members: Array<{ id: number; name: string }>;
}) {
  const graph = useMemo(() => layoutTaskGraph(tasks, dependencies), [tasks, dependencies]);
  const memberNames = useMemo(() => new Map(members.map((member) => [member.id, member.name])), [members]);
  const criticalCount = tasks.filter((task) => task.is_critical).length;

  return (
    <section className="panel dependency-graph-panel" aria-labelledby="dependency-graph-title">
      <div className="dependency-graph-heading">
        <div>
          <p className="panel-overline">PROJECT PLAN</p>
          <h2 id="dependency-graph-title"><GitBranch size={19} /> Task dependencies</h2>
          <p>Arrows show task order.</p>
        </div>
        <div className="dependency-graph-legend">
          <span><i className="dependency-legend-critical" /> Critical path</span>
          <span><i className="dependency-legend-edge" /> Dependency</span>
        </div>
      </div>

      <div className="dependency-graph-summary">
        <span><strong>{tasks.length}</strong> tasks</span>
        <span><strong>{dependencies.length}</strong> dependencies</span>
        <span><strong>{criticalCount}</strong> critical-path tasks</span>
      </div>

      {!tasks.length ? (
        <div className="dependency-graph-empty"><GitBranch size={21} /><p>Create a project plan to see its tasks and dependencies here.</p></div>
      ) : (
        <>
          {dependencies.length === 0 && (
            <div className="dependency-graph-note"><Unlink size={15} /> No task dependencies were identified in this plan yet. Tasks are shown as independent.</div>
          )}
          {graph.hasCycle && <div className="dependency-graph-note">A dependency cycle was detected; showing tasks without dependency arrows.</div>}
          <div className="dependency-graph-scroll" role="region" aria-label="Scrollable task dependency diagram" tabIndex={0}>
            <div className="dependency-graph-canvas" style={{ width: graph.width, height: graph.height }}>
              <svg className="dependency-graph-edges" width={graph.width} height={graph.height} aria-hidden="true">
                <defs>
                  <marker id="dependency-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
                    <path d="M0,0 L8,4 L0,8 z" fill="#9eafa2" />
                  </marker>
                  <marker id="critical-dependency-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="strokeWidth">
                    <path d="M0,0 L8,4 L0,8 z" fill="#d08a50" />
                  </marker>
                </defs>
                {graph.edges.map((edge) => {
                  const from = graph.nodes.find((node) => node.task.id === edge.depends_on_id);
                  const to = graph.nodes.find((node) => node.task.id === edge.task_id);
                  const isCritical = !!from?.task.is_critical && !!to?.task.is_critical;
                  const startX = edge.from.x + NODE_WIDTH;
                  const startY = edge.from.y + NODE_HEIGHT / 2;
                  const endX = edge.to.x;
                  const endY = edge.to.y + NODE_HEIGHT / 2;
                  const controlX = startX + (endX - startX) / 2;
                  return (
                    <path
                      key={`${edge.depends_on_id}-${edge.task_id}`}
                      d={`M ${startX} ${startY} C ${controlX} ${startY}, ${controlX} ${endY}, ${endX - 7} ${endY}`}
                      className={isCritical ? "dependency-edge dependency-edge-critical" : "dependency-edge"}
                      markerEnd={isCritical ? "url(#critical-dependency-arrow)" : "url(#dependency-arrow)"}
                    />
                  );
                })}
              </svg>
              {graph.nodes.map(({ task, x, y }) => (
                <article
                  key={task.id}
                  className={`dependency-node ${task.is_critical ? "dependency-node-critical" : ""} dependency-node-${task.status}`}
                  style={{ left: x, top: y, width: NODE_WIDTH, height: NODE_HEIGHT }}
                  title={task.title}
                >
                  <div className="dependency-node-top">
                    <span>{task.ref_key ?? `Task ${task.id}`}</span>
                    <span className={`dependency-status dependency-status-${task.status}`}>{statusLabel[task.status]}</span>
                  </div>
                  <strong>{task.title}</strong>
                  <div className="dependency-node-footer">
                    <div className="dependency-node-meta">
                      <span>{memberNames.get(task.assignee_id ?? -1) ?? "Unassigned"}</span>
                      <span>{task.estimated_hours}h</span>
                    </div>
                    {task.is_critical && <span className="dependency-critical-label">CRITICAL PATH</span>}
                  </div>
                </article>
              ))}
            </div>
          </div>
          {graph.nodes.length > 1 && <div className="dependency-graph-hint"><ArrowRight size={14} /> Scroll horizontally for more tasks.</div>}
        </>
      )}
    </section>
  );
}
