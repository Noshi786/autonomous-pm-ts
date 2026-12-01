import { describe, expect, it } from "vitest";
import type { Task } from "../src/models/schemas";
import { layoutTaskGraph } from "../web/src/TaskDependencyGraph";
import { setup } from "./helpers";

const task = (id: number): Task => ({
  id,
  project_id: 1,
  ref_key: `T${id}`,
  title: `Task ${id}`,
  description: "",
  milestone: "",
  role_required: "Developer",
  estimated_hours: 8,
  priority: 2,
  assignee_id: null,
  start_date: null,
  end_date: null,
  status: "todo",
  percent_complete: 0,
  actual_hours: 0,
  is_critical: false,
});

describe("task dependency graph", () => {
  it("lays out prerequisites before dependent tasks and preserves independent work", async () => {
    const { svc, project } = await setup();
    const first = await svc.tasks.createTask(project.id, { title: "Design API", estimated_hours: 8 });
    const next = await svc.tasks.createTask(project.id, { title: "Implement API", estimated_hours: 16 });
    const last = await svc.tasks.createTask(project.id, { title: "Integrate UI", estimated_hours: 12 });
    const independent = await svc.tasks.createTask(project.id, { title: "Write docs", estimated_hours: 4 });
    await svc.deps.addDependency(next.id, first.id);
    await svc.deps.addDependency(last.id, next.id);

    const graph = layoutTaskGraph(await svc.tasks.listTasks(project.id), await svc.deps.listEdges(project.id));
    const position = (id: number) => graph.nodes.find((node) => node.task.id === id)!;

    expect(graph.hasCycle).toBe(false);
    expect(position(first.id).x).toBeLessThan(position(next.id).x);
    expect(position(next.id).x).toBeLessThan(position(last.id).x);
    expect(position(independent.id).level).toBe(0);
    expect(graph.edges).toHaveLength(2);
    expect(graph.edges.map((edge) => [edge.depends_on_id, edge.task_id])).toEqual([
      [first.id, next.id],
      [next.id, last.id],
    ]);
    expect(graph.edges.every((edge) => edge.from.x < edge.to.x)).toBe(true);
  });

  it("avoids drawing arrows when malformed dependency data contains a cycle", () => {
    const graph = layoutTaskGraph(
      [task(1), task(2)],
      [{ task_id: 1, depends_on_id: 2 }, { task_id: 2, depends_on_id: 1 }],
    );

    expect(graph.hasCycle).toBe(true);
    expect(graph.edges).toEqual([]);
    expect(graph.nodes.every((node) => node.level === 0)).toBe(true);
  });
});
