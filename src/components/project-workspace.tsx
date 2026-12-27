import { useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ChevronRight, Columns3, List, MapPin, Plus, TriangleAlert } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { t, type Locale } from "@/lib/i18n";
import { listWorkers } from "@/lib/server/admin";
import { isFieldRole } from "@/lib/server/types";
import { operations } from "@/lib/server/operations";
import { createBoard, createBoardTask, getBoard, listBoards, moveBoardTask } from "@/lib/server/boards";
import {
  approveQuotationRevision, convertQuotationToProject, createCustomer, createProject,
  createQuotationRevision, linkProjectSite, listProjects,
} from "@/lib/server/projects";

export function columnLabel(locale: Locale, name: string) {
  if (name === "To do") return t(locale, "columnTodo");
  if (name === "In progress") return t(locale, "inProgress");
  if (name === "Done") return t(locale, "columnDone");
  return name;
}

type Props = { locale: Locale; viewOnly: boolean; allBoards?: boolean };
type Board = Awaited<ReturnType<typeof getBoard>>;
type Task = Board["tasks"][number];
type Panel = "project" | "board" | "task" | "site" | "commercial" | number;
const control = "min-h-11 w-full min-w-0 rounded-lg border border-line bg-surface px-3 text-sm text-fg focus:border-accent";

function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="grid gap-1.5 text-sm font-medium">{label}{children}</label>;
}

function projectStatus(ar: boolean, status: string) {
  const labels: Record<string, string> = {
    planned: ar ? "مخطط" : "Planned", active: ar ? "نشط" : "Active",
    completed: ar ? "مكتمل" : "Completed", archived: ar ? "مؤرشف" : "Archived",
    draft: ar ? "مسودة" : "Draft", approved: ar ? "معتمد" : "Approved",
    converted: ar ? "تم التحويل" : "Converted",
  };
  return labels[status] ?? status;
}

export function ProjectWorkspace({ locale, viewOnly, allBoards = false }: Props) {
  const ar = locale === "ar";
  const client = useQueryClient();
  const [projectId, selectProject] = useState<number>();
  const [boardId, selectBoard] = useState<number>();
  const [layout, setLayout] = useState<"list" | "board">(allBoards ? "board" : "list");
  const [panel, setPanel] = useState<Panel>();
  const [search, setSearch] = useState("");
  const projects = useQuery({ queryKey: ["projects"], queryFn: () => listProjects(), enabled: !allBoards });
  const boards = useQuery({ queryKey: ["boards"], queryFn: () => listBoards() });
  const data = projects.data;
  const all = boards.data?.boards ?? [];
  const items = data?.projects ?? [];
  const project = items.find((p) => p.id === projectId)
    ?? items.find((p) => all.some((b) => b.project_id === p.id && !b.archived_at)) ?? items[0];
  const options = allBoards ? all : all.filter((b) => b.project_id === project?.id);
  const selected = options.find((b) => b.id === boardId) ?? options.find((b) => !b.archived_at) ?? options[0];
  const board = useQuery({
    queryKey: ["board", selected?.id],
    queryFn: () => getBoard({ data: { boardId: selected!.id } }),
    enabled: !!selected,
  });
  const sites = useQuery({
    queryKey: ["project-sites"], queryFn: () => operations(), enabled: !!project || panel === "project",
  });
  const workers = useQuery({
    queryKey: ["htn-workers", "boards"],
    queryFn: () => listWorkers({ data: { pageSize: 500, includeInactive: false } }),
    enabled: !viewOnly && panel === "task",
  });
  const linked = data?.links.filter((link) => link.project_id === project?.id) ?? [];
  const blockers = sites.data?.blocks.filter((block) =>
    block.status !== "resolved" && linked.some((link) => link.site_id === block.site_id)) ?? [];
  const customers = data?.customers ?? [];
  const customerName = (id: number | null) => customers.find((c) => c.id === id)?.name;
  const tasks = board.data?.tasks ?? [];
  const columns = board.data?.columns ?? [];
  const task = tasks.find((item) => item.id === panel);
  const completed = tasks.filter((item) => item.status === "done").length;
  const canEdit = !viewOnly && !!selected && !selected.archived_at;
  const unplaced = tasks.filter((item) => !columns.some((column) => column.id === item.column_id));
  const save = useMutation({
    mutationFn: (action: () => Promise<unknown>) => action(),
    onSuccess: async () => {
      await Promise.all(["projects", "boards", "board", "operations"].map((key) =>
        client.invalidateQueries({ queryKey: [key] })));
      toast.success(ar ? "تم الحفظ" : "Saved");
      setPanel(undefined);
    },
    onError: (e) => toast.error(e.message),
  });
  const title = {
    project: ar ? "مشروع جديد" : "New project",
    board: ar ? "لوحة جديدة" : "New board",
    task: t(locale, "addTask"),
    site: ar ? "ربط موقع" : "Link site",
    commercial: ar ? "العملاء وعروض الأسعار" : "Customers & quotes",
  };
  const filtered = tasks.filter((item) =>
    [item.title, item.assignee_name].some((text) => text?.toLowerCase().includes(search.trim().toLowerCase())));
  const due = (item: Task) => item.due_date ? new Intl.DateTimeFormat(ar ? "ar-EG" : "en-GB", {
    day: "numeric", month: "short", year: "numeric", timeZone: "UTC",
  }).format(new Date(item.due_date)) : "—";
  const priority = (item: Task) => ({
    high: t(locale, "priorityHigh"), normal: t(locale, "priorityNormal"),
    urgent: t(locale, "priorityUrgent"), low: t(locale, "priorityLow"),
  }[item.priority] ?? item.priority);
  const status = (item: Task) => columnLabel(locale, columns.find((c) => c.id === item.column_id)?.name ?? item.status);
  const overdue = (item: Task) => item.status !== "done" && item.due_date && item.due_date < (sites.data?.today ?? "");
  const empty = ar ? "لا توجد مهام" : "No tasks yet";
  const searchLabel = ar ? "بحث بالمهمة أو المسؤول" : "Search tasks or assignees";
  const list = ar ? "قائمة" : "List";
  const kanban = ar ? "لوحة" : "Board";
  const date = ar ? "الاستحقاق" : "Due date";
  const stage = ar ? "الحالة" : "Status";
  const owner = ar ? "المسؤول" : "Assignee";
  const missingOwner = ar ? "غير مسندة" : "Unassigned";
  const directory = allBoards ? all : items;
  if (boards.isError || projects.isError) return (
    <Button variant="outline" onClick={() => { void boards.refetch(); if (!allBoards) void projects.refetch(); }}>
      {t(locale, "retry")}
    </Button>
  );
  if (boards.isLoading || projects.isLoading) return <p role="status">{t(locale, "loading")}</p>;
  return (
    <section className="grid min-w-0 gap-5 text-fg">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-display text-2xl font-semibold">{t(locale, allBoards ? "boards" : "projects")}</h1>
        <div className="flex flex-wrap gap-2">
          {!allBoards && <Button variant="outline" onClick={() => setPanel("commercial")}>{title.commercial}</Button>}
          {!viewOnly && <Button onClick={() => setPanel(allBoards ? "board" : "project")}>
            <Plus size={17} />{allBoards ? title.board : title.project}
          </Button>}
        </div>
      </header>
      <div className="grid min-w-0 items-start gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
        <nav className="flex gap-1 overflow-x-auto lg:grid lg:max-h-[72dvh] lg:overflow-y-auto"
          aria-label={t(locale, allBoards ? "boards" : "projects")}>
          {directory.map((entry) => (
            <button type="button" key={entry.id} aria-pressed={entry.id === (allBoards ? selected?.id : project?.id)}
              className="min-w-40 rounded-xl px-3 py-3 text-start text-sm hover:bg-elevated aria-pressed:bg-surface aria-pressed:shadow-sm aria-pressed:text-accent"
              onClick={() => {
                if (allBoards) selectBoard(entry.id);
                else { selectProject(entry.id); selectBoard(undefined); }
                setSearch("");
              }}>
              <span className="block break-words font-semibold">{entry.name}</span>
              <span className="mt-1 block text-xs text-muted">
                {"project_name" in entry ? entry.project_name ?? (ar ? "لوحة مستقلة" : "Standalone")
                  : customerName(entry.customer_id) ?? projectStatus(ar, entry.status)}
              </span>
            </button>
          ))}
        </nav>
        {!directory.length ? <p className="py-6 text-muted">{ar ? "لا توجد سجلات بعد" : "Nothing here yet"}</p> : (
          <div className="min-w-0 rounded-2xl bg-surface p-4 shadow-sm sm:p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0 space-y-1.5">
                <h2 className="break-words font-display text-xl font-semibold">{project?.name ?? selected?.name}</h2>
                {project && <p className="text-sm text-muted">
                  {[customerName(project.customer_id), projectStatus(ar, project.status)].filter(Boolean).join(" · ")}
                </p>}
                {allBoards && selected?.project_name && <p className="text-sm text-muted">{selected.project_name}</p>}
                {project && <div className="flex flex-wrap items-center gap-2 text-sm text-muted">
                  <MapPin size={15} aria-hidden />
                  {linked.length ? linked.map((item) => item.site_name).join(" · ") : ar ? "لا يوجد موقع مرتبط" : "No linked site"}
                  {!viewOnly && <Button size="sm" variant="ghost" className="text-accent" onClick={() => setPanel("site")}>{title.site}</Button>}
                </div>}
              </div>
              {project && !viewOnly && <Button variant="outline" onClick={() => setPanel("board")}><Plus size={16} />{title.board}</Button>}
            </div>
            {sites.isError && <p className="mt-3 text-sm text-bad">{ar ? "تعذر تحميل عوائق المواقع" : "Site blockers unavailable"}</p>}
            {!!blockers.length && <details className="mt-3 rounded-lg bg-warn/10 px-3 py-2 text-sm">
              <summary className="cursor-pointer font-medium text-warn">
                <TriangleAlert size={15} className="me-2 inline" />{ar ? "عوائق المواقع" : "Site blockers"} · {blockers.length}
                {blockers.length === 1 && <> · {blockers[0].title}</>}
              </summary>
              <ul className="mt-2 space-y-2">{blockers.map((block) => (
                <li key={block.id}>{linked.find((link) => link.site_id === block.site_id)?.site_name} · {block.title} · {block.responsible}</li>
              ))}</ul>
            </details>}
            {selected && project && <div className="mt-5 flex items-center gap-3">
              <span className="text-sm text-muted">{t(locale, "boards")}</span>
              {options.length > 1 ? <select className={control} aria-label={t(locale, "boards")} value={selected.id}
                onChange={(e) => { selectBoard(Number(e.target.value)); setSearch(""); }}>
                {options.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select> : <h3 className="font-semibold">{selected.name}</h3>}
            </div>}
            {selected?.archived_at && <p className="mt-3 text-muted">{projectStatus(ar, "archived")}</p>}
            {!selected ? <p className="mt-6 border-t border-line py-5 text-sm text-muted">{ar ? "لا توجد لوحة لهذا المشروع" : "No board for this project yet"}</p>
              : board.isError ? <Button variant="outline" onClick={() => board.refetch()}>{t(locale, "retry")}</Button>
              : !board.data ? <p className="py-6 text-muted">{t(locale, "loading")}</p>
              : <>
                <div className="my-4 flex flex-wrap items-center gap-3 text-sm">
                  <span className="font-medium tabular-nums"><bdi dir="ltr">{completed} / {tasks.length}</bdi> {ar ? "مكتملة" : "complete"}</span>
                  <div className="ops-progress min-w-24 flex-1" role="progressbar" aria-valuenow={completed}
                    aria-valuemax={tasks.length || 1} aria-label={ar ? "تقدم اللوحة" : "Board progress"}>
                    <i style={{ width: tasks.length ? `${completed / tasks.length * 100}%` : "0%" }} />
                  </div>
                  <span className="text-muted tabular-nums">{tasks.length ? Math.round(completed / tasks.length * 100) : 0}%</span>
                </div>
                <div className="mb-3 flex flex-wrap items-center gap-2">
                  <div className="flex rounded-lg bg-elevated p-1">
                    {(["list", "board"] as const).map((key) => (
                      <button key={key} type="button" aria-pressed={key === layout} onClick={() => setLayout(key)}
                        className="flex min-h-9 items-center gap-1.5 rounded-md px-3 text-sm font-medium text-muted aria-pressed:bg-surface aria-pressed:text-fg aria-pressed:shadow-sm">
                        {key === "list" ? <><List size={16} />{list}</> : <><Columns3 size={16} />{kanban}</>}
                      </button>
                    ))}
                  </div>
                  <input type="search" className="h-11 min-w-0 flex-1 basis-44 rounded-lg border border-line px-3 text-sm"
                    placeholder={searchLabel} aria-label={searchLabel} value={search} onChange={(e) => setSearch(e.target.value)} />
                  {canEdit && <Button onClick={() => setPanel("task")}><Plus size={17} />{title.task}</Button>}
                </div>
                {!filtered.length ? <p className="border-t border-line py-6 text-sm text-muted">{search ? (ar ? "لا توجد نتائج" : "No matching tasks") : empty}</p>
                  : layout === "list" ? (
                    <div className="divide-y divide-line text-sm">
                      <div className="hidden grid-cols-[2fr_1.2fr_1fr_1fr_1.2rem] gap-3 bg-elevated px-3 py-2.5 text-xs font-medium text-muted md:grid">
                        <span>{t(locale, "taskTitle")}</span><span>{owner}</span><span>{date}</span><span>{stage}</span>
                      </div>
                      {filtered.map((item) => (
                        <button key={item.id} type="button" onClick={() => setPanel(item.id)}
                          className="grid w-full grid-cols-2 items-center gap-3 px-3 py-4 text-start hover:bg-elevated md:grid-cols-[2fr_1.2fr_1fr_1fr_1.2rem]">
                          <span className="break-words font-semibold">{item.title}</span>
                          <span className="break-words text-muted">{item.assignee_name ?? missingOwner}</span>
                          <span className={overdue(item) ? "font-semibold text-warn" : "text-muted"}>
                            {due(item)}{overdue(item) && <small className="block">{ar ? "متأخر" : "Overdue"}</small>}
                          </span>
                          <span className={item.status === "done" ? "font-medium text-ok" : "font-medium text-accent"}>{status(item)}</span>
                          <ChevronRight size={16} className="hidden text-muted rtl:rotate-180 md:block" />
                        </button>
                      ))}
                    </div>
                  ) : (
                    <div className="grid gap-3 md:grid-cols-3">
                      {(unplaced.length ? [...columns, { id: null, name: ar ? "بلا عمود" : "No column" }] : columns).map((column) => {
                        const entries = filtered.filter((item) => column.id === null ? unplaced.includes(item) : item.column_id === column.id);
                        return (
                          <div key={column.id ?? "unplaced"} className="min-w-0 rounded-xl bg-elevated p-3">
                            <h3 className="mb-3 flex justify-between gap-2 text-sm font-semibold">
                              {columnLabel(locale, column.name)} <span className="text-muted">{entries.length}</span>
                            </h3>
                            {entries.map((item) => (
                              <button key={item.id} type="button" onClick={() => setPanel(item.id)}
                                className="mb-2 grid w-full gap-2 rounded-lg bg-surface p-3 text-start text-sm shadow-sm hover:text-accent">
                                <strong className="break-words">{item.title}</strong>
                                <span className="break-words text-muted">{item.assignee_name ?? missingOwner}</span>
                                <span className={overdue(item) ? "text-xs text-warn" : "text-xs text-muted"}>{due(item)} · {priority(item)}</span>
                              </button>
                            ))}
                            {!entries.length && <p className="text-xs text-muted">{t(locale, "boardEmptyColumn")}</p>}
                          </div>
                        );
                      })}
                    </div>
                  )}
              </>}
          </div>
        )}
      </div>
      <Sheet open={panel !== undefined} onOpenChange={(open) => { if (!open) setPanel(undefined); }}
        title={typeof panel === "string" ? title[panel] : ar ? "تفاصيل المهمة" : "Task details"}>
        {task && (
          <div className="grid gap-5">
            <div>
              <p className="mb-1 text-sm text-muted">{selected?.name}</p>
              <h2 className="break-words text-xl font-semibold">{task.title}</h2>
            </div>
            <dl className="divide-y divide-line text-sm">
              {[[owner, task.assignee_name ?? missingOwner], [date, due(task)], [t(locale, "priority"), priority(task)],
                [t(locale, "site"), task.site_name ?? "—"]].map(([key, value]) => (
                <div key={key} className="flex justify-between gap-3 py-3">
                  <dt className="text-muted">{key}</dt><dd className="break-words font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            {canEdit ? (
              <Field label={stage}>
                <select className={control} value={task.column_id ?? ""} disabled={save.isPending}
                  onChange={(e) => {
                    const columnId = Number(e.target.value);
                    save.mutate(() => moveBoardTask({ data: { taskId: task.id, columnId } }));
                  }}>
                  {task.column_id == null && <option value="" disabled>{t(locale, "none")}</option>}
                  {columns.map((item) => <option key={item.id} value={item.id}>{columnLabel(locale, item.name)}</option>)}
                </select>
              </Field>
            ) : <p>{stage} · {status(task)}</p>}
          </div>
        )}
        {!viewOnly && panel && typeof panel === "string" && panel !== "commercial" && (
          <form className="grid gap-4" onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const name = String(fields.get("name") ?? "").trim();
            const siteId = Number(fields.get("site")) || null;
            if (panel === "project") {
              save.mutate(async () => {
                const created = await createProject({ data: { name, siteId, customerId: Number(fields.get("customer")) || null } });
                selectProject(created.id);
                selectBoard(undefined);
              });
            } else if (panel === "board") {
              save.mutate(async () => {
                const created = await createBoard({ data: { name, projectId: project?.id } });
                selectBoard(created.id);
                setSearch("");
              });
            } else if (panel === "task" && canEdit) {
              save.mutate(async () => {
                await createBoardTask({ data: { title: name, boardId: selected.id, assigneeId: String(fields.get("assignee") || "") || null } });
                setSearch("");
              });
            } else if (panel === "site" && project && siteId) {
              save.mutate(() => linkProjectSite({ data: { projectId: project.id, siteId } }));
            }
          }}>
            {panel !== "site" && (
              <Field label={t(locale, panel === "board" ? "boardName" : panel === "project" ? "projectName" : "taskTitle")}>
                <input name="name" className={control} required autoFocus />
              </Field>
            )}
            {panel === "project" && <Field label={t(locale, "customers")}>
              <select name="customer" className={control}>
                <option value="">{t(locale, "none")}</option>
                {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </Field>}
            {(panel === "project" || panel === "site") && <Field label={t(locale, "site")}>
              <select name="site" className={control} required={panel === "site"}>
                <option value="">{panel === "site" ? title.site : t(locale, "none")}</option>
                {sites.data?.sites.filter((site) => panel === "project" || !linked.some((link) => link.site_id === site.id))
                  .map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
              </select>
            </Field>}
            {panel === "task" && <Field label={owner}>
              <select name="assignee" className={control}>
                <option value="">{missingOwner}</option>
                {workers.data?.rows.filter((row) => isFieldRole(row.role) && row.active).map((row) =>
                  <option key={row.user_id} value={row.user_id}>{row.full_name}</option>)}
              </select>
            </Field>}
            <Button type="submit" disabled={save.isPending}>{t(locale, "save")}</Button>
          </form>
        )}
        {panel === "commercial" && data && (
          <div className="grid gap-4 text-sm">
            <h3 className="font-semibold">{t(locale, "customers")}</h3>
            <ul className="divide-y divide-line">{customers.map((c) => <li className="py-2" key={c.id}>{c.name}</li>)}</ul>
            {!viewOnly && <>
              <form className="grid gap-2" onSubmit={(e) => {
                e.preventDefault();
                const name = String(new FormData(e.currentTarget).get("customer"));
                save.mutate(() => createCustomer({ data: { name } }));
              }}>
                <Field label={t(locale, "customerName")}><input name="customer" className={control} required /></Field>
                <Button disabled={save.isPending} variant="outline">{t(locale, "add")}</Button>
              </form>
              <form className="grid gap-2 border-t border-line pt-4" onSubmit={(e) => {
                e.preventDefault();
                const fields = new FormData(e.currentTarget);
                const customerId = Number(fields.get("customer"));
                const revisionCode = String(fields.get("revision"));
                save.mutate(() => createQuotationRevision({ data: { customerId, revisionCode } }));
              }}>
                <Field label={t(locale, "customers")}>
                  <select className={control} name="customer" required>
                    <option value="">{t(locale, "none")}</option>
                    {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                  </select>
                </Field>
                <Field label={t(locale, "revisionCode")}><input name="revision" className={control} required /></Field>
                <Button disabled={save.isPending || !customers.length}>{t(locale, "addQuote")}</Button>
              </form>
            </>}
            {data.quotes.map((quote) => (
              <div className="grid gap-2 border-t border-line pt-3" key={quote.id}>
                <p>{customerName(quote.customer_id)} · {quote.revision_code} · {projectStatus(ar, quote.status)}</p>
                {!viewOnly && quote.status === "draft" && <Button variant="outline" disabled={save.isPending}
                  onClick={() => save.mutate(() => approveQuotationRevision({ data: { quotationId: quote.id } }))}>
                  {t(locale, "approve")}
                </Button>}
                {!viewOnly && quote.status === "approved" && <Button disabled={save.isPending}
                  onClick={() => save.mutate(async () => {
                    const created = await convertQuotationToProject({ data: { quotationId: quote.id, name: quote.revision_code } });
                    selectProject(created.id);
                    selectBoard(undefined);
                  })}>
                  {t(locale, "convertProject")}
                </Button>}
              </div>
            ))}
          </div>
        )}
      </Sheet>
    </section>
  );
}
