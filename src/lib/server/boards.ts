import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "@/lib/auth/middleware";
import { getSql, withTransaction } from "@/lib/db";
import { requireAdmin } from "./admin-guard";
import { requireActiveMember } from "./access";
import { requireActor } from "./tenant";
import { canSeeAll } from "./types";
import { writeAudit } from "./platform";

const DEFAULT_COLUMNS = ["To do", "In progress", "Done"];

export const listBoards = createServerFn({ method: "GET" })
  .middleware([authMiddleware])
  .handler(async ({ context }) => {
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    if (canSeeAll(actor.role)) {
      const boards = await sql<{ id: number; name: string; project_id: number | null; project_name: string | null; archived_at: string | null }>`
        select b.id, b.name, b.project_id, p.name as project_name, b.archived_at::text as archived_at
        from boards b
        left join projects p on p.tenant_id = b.tenant_id and p.id = b.project_id
        where b.tenant_id = ${actor.tenantId} order by b.id desc`;
      return { boards };
    }
    const boards = await sql<{ id: number; name: string; project_id: number | null; project_name: string | null; archived_at: string | null }>`
      select distinct b.id, b.name, b.project_id, p.name as project_name, b.archived_at::text as archived_at
      from boards b
      join tasks t on t.tenant_id = b.tenant_id and t.board_id = b.id
      left join projects p on p.tenant_id = b.tenant_id and p.id = b.project_id
      where b.tenant_id = ${actor.tenantId} and t.assignee_id = ${actor.userId} and b.archived_at is null
      order by b.id desc`;
    return { boards };
  });

export const getBoard = createServerFn({ method: "GET" })
  .validator((d: { boardId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    const [board] = await sql<{ id: number; name: string; project_id: number | null; project_name: string | null }>`
      select b.id, b.name, b.project_id, p.name as project_name
      from boards b
      left join projects p on p.tenant_id = b.tenant_id and p.id = b.project_id
      where b.tenant_id = ${actor.tenantId} and b.id = ${data.boardId}`;
    if (!board) throw new Error("BOARD_NOT_FOUND");
    if (!canSeeAll(actor.role)) {
      const [assigned] = await sql`select id from tasks
        where tenant_id = ${actor.tenantId} and board_id = ${data.boardId} and assignee_id = ${actor.userId}`;
      if (!assigned) throw new Error("FORBIDDEN");
    }
    const columns = await sql<{ id: number; name: string; position: number }>`
      select id, name, position from board_columns
      where tenant_id = ${actor.tenantId} and board_id = ${data.boardId}
      order by position, id`;
    const tasks = await sql<{
      id: number;
      title: string;
      status: string;
      column_id: number | null;
      assignee_id: string | null;
      assignee_name: string | null;
      board_position: number;
      priority: string;
      due_date: string | null;
      site_name: string | null;
    }>`select t.id, t.title, t.status, t.column_id, t.assignee_id, p.full_name as assignee_name,
        t.board_position, t.priority, t.due_date::text as due_date, s.name as site_name
      from tasks t
      left join profiles p on p.tenant_id = t.tenant_id and p.user_id = t.assignee_id
      left join sites s on s.tenant_id = t.tenant_id and s.id = t.site_id
      where t.tenant_id = ${actor.tenantId} and t.board_id = ${data.boardId} and t.status <> 'cancelled'
        and (${canSeeAll(actor.role)} or t.assignee_id = ${actor.userId})
      order by t.board_position, t.id`;
    return { board, columns, tasks, count: tasks.length };
  });

export const createBoard = createServerFn({ method: "POST" })
  .validator((d: { name: string; projectId?: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const name = data.name.trim();
    if (!name) throw new Error("INVALID_NAME");
    return withTransaction(async (sql) => {
      if (data.projectId) {
        const [project] = await sql`select id from projects
          where tenant_id = ${context.tenantId} and id = ${data.projectId}`;
        if (!project) throw new Error("PROJECT_NOT_FOUND");
      }
      const [board] = await sql<{ id: number }>`
        insert into boards (tenant_id, name, project_id, created_by)
        values (${context.tenantId}, ${name}, ${data.projectId ?? null}, ${context.userId})
        returning id`;
      for (const [position, column] of DEFAULT_COLUMNS.entries()) {
        await sql`insert into board_columns (tenant_id, board_id, name, position)
          values (${context.tenantId}, ${board.id}, ${column}, ${position})`;
      }
      await writeAudit(sql, context.tenantId, context.userId, "board_create", "board", String(board.id), "allowed", name);
      return { id: board.id };
    });
  });

export const createBoardTask = createServerFn({ method: "POST" })
  .validator((d: { boardId: number; title: string; assigneeId?: string | null; columnId?: number | null }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    await requireAdmin(context.userId);
    const title = data.title.trim();
    if (!title) throw new Error("INVALID_NAME");
    return withTransaction(async (sql) => {
      const [board] = await sql`select id from boards
        where tenant_id = ${context.tenantId} and id = ${data.boardId} and archived_at is null`;
      if (!board) throw new Error("BOARD_NOT_FOUND");
      const [column] = data.columnId
        ? await sql<{ id: number }>`select id from board_columns
            where tenant_id = ${context.tenantId} and board_id = ${data.boardId} and id = ${data.columnId}`
        : await sql<{ id: number }>`select id from board_columns
            where tenant_id = ${context.tenantId} and board_id = ${data.boardId}
            order by position, id limit 1`;
      if (!column) throw new Error("COLUMN_NOT_FOUND");
      if (data.assigneeId) await requireActiveMember(sql, context.tenantId, data.assigneeId);
      const [task] = await sql<{ id: number }>`
        insert into tasks (tenant_id, board_id, column_id, title, assignee_id, created_by, status)
        values (${context.tenantId}, ${data.boardId}, ${column.id}, ${title}, ${data.assigneeId ?? null}, ${context.userId}, 'open')
        returning id`;
      await writeAudit(sql, context.tenantId, context.userId, "board_task_create", "task", String(task.id), "allowed", title);
      return { id: task.id };
    });
  });

export const moveBoardTask = createServerFn({ method: "POST" })
  .validator((d: { taskId: number; columnId: number }) => d)
  .middleware([authMiddleware])
  .handler(async ({ context, data }) => {
    const sql = await getSql();
    const actor = await requireActor(sql, context.userId);
    return withTransaction(async (tx) => {
      const [task] = await tx<{ id: number; board_id: number | null; assignee_id: string | null }>`
        select id, board_id, assignee_id from tasks
        where tenant_id = ${actor.tenantId} and id = ${data.taskId} for update`;
      if (!task?.board_id) throw new Error("TASK_NOT_FOUND");
      if (actor.role !== "admin" && task.assignee_id !== actor.userId) throw new Error("FORBIDDEN");
      const [column] = await tx<{ id: number; name: string; position: number }>`
        select id, name, position from board_columns
        where tenant_id = ${actor.tenantId} and board_id = ${task.board_id} and id = ${data.columnId}`;
      if (!column) throw new Error("COLUMN_NOT_FOUND");
      const status = column.position >= 2 ? "done" : column.position === 1 ? "in_progress" : "open";
      await tx`update tasks set column_id = ${column.id}, status = ${status}, updated_at = now(),
          completed_at = case when ${status} = 'done' then coalesce(completed_at, now()) else null end
        where tenant_id = ${actor.tenantId} and id = ${task.id}`;
      return { ok: true };
    });
  });
