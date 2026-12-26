import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Empty, Panel } from "@/components/chrome";
import { type Locale, t } from "@/lib/i18n";
import {
  addDepartmentMember,
  addReportingLine,
  addTeamMember,
  archiveDepartment,
  createDepartment,
  createTeam,
  listOrgDirectory,
  previewDepartmentArchive,
  restoreDepartment,
} from "@/lib/server/org-structure";
import { createGrant, listGrants, listScopedAssignments, revokeGrant } from "@/lib/server/grants";
import { listAuditEvents, listDelegations, listModules, setModuleEnabled } from "@/lib/server/platform";
import {
  approveQuotationRevision,
  convertQuotationToProject,
  createCustomer,
  createProject,
  createQuotationRevision,
  linkProjectSite,
  listProjects,
} from "@/lib/server/projects";
import {
  contractAccess,
  createContractCase,
  exportContracts,
  listContractCases,
  listStaffingRequests,
  requestStaffing,
  reviewContractCase,
  reviseContractCase,
  searchContracts,
  submitContractCase,
} from "@/lib/server/contracts";
import {
  addManualRevision,
  approveManualRevision,
  createIncident,
  createManual,
  listIncidents,
  listManuals,
  openIncident,
  openManualRevision,
  resolveIncident,
  searchKnowledge,
} from "@/lib/server/knowledge";
import { cairoDate } from "@/lib/geo";
import { createBoard, createBoardTask, getBoard, listBoards, moveBoardTask } from "@/lib/server/boards";
import { listWorkers } from "@/lib/server/admin";
import { isFieldRole } from "@/lib/server/types";

function columnLabel(locale: Locale, name: string) {
  if (name === "To do") return t(locale, "columnTodo");
  if (name === "In progress") return t(locale, "inProgress");
  if (name === "Done") return t(locale, "columnDone");
  return name;
}

function fail(e: unknown) {
  toast.error(e instanceof Error ? e.message : "Failed");
}

export function OrgDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const dir = useQuery({ queryKey: ["org-directory"], queryFn: () => listOrgDirectory() });
  const [deptName, setDeptName] = useState("");
  const [teamName, setTeamName] = useState("");
  const [memberUser, setMemberUser] = useState("");
  const [memberDept, setMemberDept] = useState("");
  const [teamUser, setTeamUser] = useState("");
  const [teamId, setTeamId] = useState("");
  const [managerId, setManagerId] = useState("");
  const [reportId, setReportId] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["org-directory"] });
  const createDept = useMutation({
    mutationFn: () => createDepartment({ data: { name: deptName } }),
    onSuccess: () => { setDeptName(""); refresh(); },
    onError: fail,
  });
  if (!dir.data) return <p className="text-sm text-muted">{t(locale, "loading")}</p>;
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "departments")}</h2>
        {!viewOnly ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={deptName} onChange={(e) => setDeptName(e.target.value)} placeholder={t(locale, "departmentName")} />
            <Button className="min-h-11" onClick={() => createDept.mutate()} disabled={!deptName.trim()}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        {dir.data.departments.length === 0 ? <Empty>{t(locale, "noDepartments")}</Empty> : (
          <ul className="grid gap-2">
            {dir.data.departments.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2 text-sm">
                <span>{d.name}{d.archived_at ? ` · ${t(locale, "archived")}` : ""}</span>
                {!viewOnly ? (
                  d.archived_at ? (
                    <Button variant="outline" className="min-h-11" onClick={() => restoreDepartment({ data: { departmentId: d.id } }).then(refresh).catch(fail)}>{t(locale, "restore")}</Button>
                  ) : (
                    <Button variant="outline" className="min-h-11" onClick={() => previewDepartmentArchive({ data: { departmentId: d.id } }).then((preview) => {
                      if (window.confirm(`${t(locale, "archivePreview")}: ${preview.members.length}`)) {
                        return archiveDepartment({ data: { departmentId: d.id } }).then(refresh);
                      }
                    }).catch(fail)}>{t(locale, "archive")}</Button>
                  )
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "teams")}</h2>
        {!viewOnly ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={teamName} onChange={(e) => setTeamName(e.target.value)} placeholder={t(locale, "teamName")} />
            <Button className="min-h-11" onClick={() => createTeam({ data: { name: teamName } }).then(() => { setTeamName(""); refresh(); }).catch(fail)} disabled={!teamName.trim()}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        <ul className="grid gap-1 text-sm">{dir.data.teams.map((team) => <li key={team.id}>{team.name}</li>)}</ul>
      </Panel>
      {!viewOnly ? (
        <Panel className="grid gap-2">
          <h2 className="text-start text-lg font-semibold">{t(locale, "memberships")}</h2>
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={memberUser} onChange={(e) => setMemberUser(e.target.value)} placeholder={t(locale, "userId")} />
          <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={memberDept} onChange={(e) => setMemberDept(e.target.value)}>
            <option value="">{t(locale, "departments")}</option>
            {dir.data.departments.filter((d) => !d.archived_at).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select>
          <Button className="min-h-11" onClick={() => addDepartmentMember({ data: { departmentId: Number(memberDept), userId: memberUser } }).then(refresh).catch(fail)}>{t(locale, "addMember")}</Button>
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={teamUser} onChange={(e) => setTeamUser(e.target.value)} placeholder={t(locale, "userId")} />
          <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={teamId} onChange={(e) => setTeamId(e.target.value)}>
            <option value="">{t(locale, "teams")}</option>
            {dir.data.teams.filter((team) => !team.archived_at).map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
          </select>
          <Button className="min-h-11" onClick={() => addTeamMember({ data: { teamId: Number(teamId), userId: teamUser } }).then(refresh).catch(fail)}>{t(locale, "addMember")}</Button>
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={managerId} onChange={(e) => setManagerId(e.target.value)} placeholder={t(locale, "managerId")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={reportId} onChange={(e) => setReportId(e.target.value)} placeholder={t(locale, "memberId")} />
          <Button className="min-h-11" onClick={() => addReportingLine({ data: { managerId, memberId: reportId } }).then(refresh).catch(fail)}>{t(locale, "addReporting")}</Button>
        </Panel>
      ) : null}
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "unmatchedPeople")}</h2>
        {dir.data.unmatched.length === 0 ? <p className="text-sm text-muted">{t(locale, "none")}</p> : (
          <ul className="grid gap-1 text-sm">{dir.data.unmatched.map((p) => <li key={p.user_id}>{p.full_name}</li>)}</ul>
        )}
      </Panel>
    </div>
  );
}

export function AccessDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const grants = useQuery({ queryKey: ["scoped-grants"], queryFn: () => listGrants() });
  const today = cairoDate();
  const scoped = useQuery({
    queryKey: ["scoped-assignments", today],
    queryFn: () => listScopedAssignments({ data: { from: today, to: today } }),
  });
  const delegations = useQuery({ queryKey: ["delegations"], queryFn: () => listDelegations() });
  const [userId, setUserId] = useState("");
  const [kind, setKind] = useState("department_assignments_read");
  const [departmentId, setDepartmentId] = useState("");
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "scopedAssignments")}</h2>
        <p className="mb-2 text-sm text-muted">{t(locale, "rowCount")}: {scoped.data?.count ?? 0}</p>
        <ul className="grid gap-1 text-sm">{(scoped.data?.rows ?? []).map((row) => <li key={row.id}>{row.full_name} · {row.site_name}</li>)}</ul>
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "grants")}</h2>
        {!viewOnly ? (
          <div className="mb-3 grid gap-2">
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={userId} onChange={(e) => setUserId(e.target.value)} placeholder={t(locale, "userId")} />
            <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={kind} onChange={(e) => setKind(e.target.value)}>
              <option value="department_assignments_read">department_assignments_read</option>
              <option value="hr_staffing_read">hr_staffing_read</option>
              <option value="contract_presales">contract_presales</option>
              <option value="contract_installation">contract_installation</option>
              <option value="contract_status_read">contract_status_read</option>
              <option value="knowledge_review">knowledge_review</option>
            </select>
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={departmentId} onChange={(e) => setDepartmentId(e.target.value)} placeholder={t(locale, "departmentId")} />
            <Button className="min-h-11" onClick={() => createGrant({ data: { userId, grantKind: kind as "department_assignments_read", departmentId: departmentId ? Number(departmentId) : null } }).then(() => qc.invalidateQueries({ queryKey: ["scoped-grants"] })).catch(fail)}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        <ul className="grid gap-2 text-sm">
          {(grants.data?.rows ?? []).map((g) => (
            <li key={g.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{g.full_name} · {g.grant_kind}{g.revoked_at ? ` · ${t(locale, "revoked")}` : ""}</span>
              {!viewOnly && !g.revoked_at ? <Button variant="outline" className="min-h-11" onClick={() => revokeGrant({ data: { grantId: g.id } }).then(() => qc.invalidateQueries({ queryKey: ["scoped-grants"] })).catch(fail)}>{t(locale, "revoke")}</Button> : null}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "delegations")}</h2>
        <ul className="grid gap-1 text-sm">{(delegations.data?.rows ?? []).map((d) => <li key={d.id}>{d.workflow}: {d.from_user_id} → {d.to_user_id}</li>)}</ul>
      </Panel>
    </div>
  );
}

export function ProjectDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["projects"], queryFn: () => listProjects() });
  const [customer, setCustomer] = useState("");
  const [project, setProject] = useState("");
  const [quote, setQuote] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["projects"] });
  if (!data.data) return <p className="text-sm text-muted">{t(locale, "loading")}</p>;
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "customers")}</h2>
        {!viewOnly ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={customer} onChange={(e) => setCustomer(e.target.value)} placeholder={t(locale, "customerName")} />
            <Button className="min-h-11" onClick={() => createCustomer({ data: { name: customer } }).then(() => { setCustomer(""); refresh(); }).catch(fail)}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        <ul className="grid gap-1 text-sm">{data.data.customers.map((c) => <li key={c.id}>{c.name}</li>)}</ul>
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "projects")}</h2>
        {!viewOnly ? (
          <div className="mb-3 grid gap-2">
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={project} onChange={(e) => setProject(e.target.value)} placeholder={t(locale, "projectName")} />
            <Button className="min-h-11" onClick={() => createProject({ data: { name: project } }).then(() => { setProject(""); refresh(); }).catch(fail)}>{t(locale, "add")}</Button>
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={quote} onChange={(e) => setQuote(e.target.value)} placeholder={t(locale, "revisionCode")} />
            <Button className="min-h-11" variant="outline" onClick={() => {
              const customerId = data.data?.customers[0]?.id;
              if (!customerId) return;
              createQuotationRevision({ data: { customerId, revisionCode: quote } }).then(refresh).catch(fail);
            }}>{t(locale, "addQuote")}</Button>
          </div>
        ) : null}
        <ul className="grid gap-2 text-sm">
          {data.data.quotes.map((q) => (
            <li key={q.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{q.revision_code} · {q.status}</span>
              {!viewOnly && q.status === "draft" ? <Button className="min-h-11" variant="outline" onClick={() => approveQuotationRevision({ data: { quotationId: q.id } }).then(refresh).catch(fail)}>{t(locale, "approve")}</Button> : null}
              {!viewOnly && q.status === "approved" ? <Button className="min-h-11" onClick={() => convertQuotationToProject({ data: { quotationId: q.id, name: q.revision_code } }).then(refresh).catch(fail)}>{t(locale, "convertProject")}</Button> : null}
            </li>
          ))}
        </ul>
        <ul className="mt-3 grid gap-1 text-sm">{data.data.projects.map((p) => <li key={p.id}>{p.name} · {p.status}</li>)}</ul>
        {!viewOnly && data.data.projects[0] ? (
          <Button className="mt-3 min-h-11" variant="outline" onClick={() => linkProjectSite({ data: { projectId: data.data!.projects[0].id, siteId: 1 } }).then(refresh).catch(fail)}>{t(locale, "linkSite")}</Button>
        ) : null}
      </Panel>
    </div>
  );
}

export function ContractDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const data = useQuery({ queryKey: ["contracts"], queryFn: () => listContractCases() });
  const staffing = useQuery({
    queryKey: ["staffing"],
    queryFn: () => listStaffingRequests(),
    enabled: !!data.data?.access.staffing,
  });
  const [title, setTitle] = useState("");
  const [scope, setScope] = useState("");
  const [prerequisites, setPrerequisites] = useState("");
  const [openQuestions, setOpenQuestions] = useState("");
  const [commercialNote, setCommercialNote] = useState("");
  const [siteId, setSiteId] = useState("");
  const [issues, setIssues] = useState("");
  const [reviseScope, setReviseScope] = useState("");
  const [startsOn, setStartsOn] = useState(cairoDate());
  const [endsOn, setEndsOn] = useState(cairoDate());
  const [headcount, setHeadcount] = useState("1");
  const [skills, setSkills] = useState("");
  const [accessRequirements, setAccessRequirements] = useState("");
  const [q, setQ] = useState("");
  const search = useQuery({
    queryKey: ["contract-search", q],
    queryFn: () => searchContracts({ data: { q } }),
    enabled: q.trim().length > 0,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["contracts"] });
    qc.invalidateQueries({ queryKey: ["staffing"] });
    qc.invalidateQueries({ queryKey: ["contract-search"] });
  };
  const access = data.data?.access;
  const canWrite = !viewOnly && !!access?.canWrite;
  const canReview = !viewOnly && !!access?.canReview;
  const canRequestStaffing = !viewOnly && !!access?.canRequestStaffing;
  const hrOnly = !!access?.hr && !access.commercial && !access.installation && !access.status;
  if (!data.data) return <p className="text-sm text-muted">{t(locale, "loading")}</p>;
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "contracts")}</h2>
        {hrOnly ? <p className="mb-2 text-sm text-muted">{t(locale, "hrLimitedHint")}</p> : null}
        {canWrite ? (
          <div className="mb-3 grid gap-2">
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t(locale, "contractTitle")} />
            <textarea className="min-h-20 rounded-lg border border-line bg-elevated px-3 py-2 text-sm" value={scope} onChange={(e) => setScope(e.target.value)} placeholder={t(locale, "contractScope")} />
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={prerequisites} onChange={(e) => setPrerequisites(e.target.value)} placeholder={t(locale, "contractPrerequisites")} />
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={openQuestions} onChange={(e) => setOpenQuestions(e.target.value)} placeholder={t(locale, "contractOpenQuestions")} />
            <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={commercialNote} onChange={(e) => setCommercialNote(e.target.value)} placeholder={t(locale, "commercialNote")} />
            <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={siteId} onChange={(e) => setSiteId(e.target.value)}>
              <option value="">{t(locale, "contractSite")}</option>
              {data.data.sites.map((site) => <option key={site.id} value={site.id}>{site.name}</option>)}
            </select>
            <Button className="min-h-11" onClick={() => createContractCase({ data: { title, siteId: siteId ? Number(siteId) : null, scope, prerequisites, openQuestions, commercialNote } }).then(() => { setTitle(""); setScope(""); setPrerequisites(""); setOpenQuestions(""); setCommercialNote(""); refresh(); }).catch(fail)} disabled={!title.trim() || !scope.trim()}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        <input className="mb-2 h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(locale, "searchContracts")} />
        {q.trim() ? <p className="mb-2 text-sm text-muted">{t(locale, "rowCount")}: {search.data?.count ?? 0}</p> : <p className="mb-2 text-sm text-muted">{t(locale, "rowCount")}: {data.data.count}</p>}
        {((q.trim() ? search.data?.cases : data.data.cases) ?? []).length === 0 ? <Empty>{t(locale, q.trim() ? "noContractMatches" : "noContracts")}</Empty> : (
          <ul className="grid gap-2 text-sm">
            {((q.trim() ? search.data?.cases : data.data.cases) ?? []).map((c) => {
              const revision = data.data?.revisions.find((r) => r.case_id === c.id && r.revision === c.current_revision);
              const review = data.data?.reviews.find((r) => r.case_id === c.id && r.revision === c.current_revision)
                ?? data.data?.reviews.filter((r) => r.case_id === c.id).at(-1);
              const revisionAuthor = revision && "created_by" in revision ? revision.created_by : ("created_by" in c ? c.created_by : undefined);
              const selfReview = data.data?.actorId === revisionAuthor || ("created_by" in c && c.created_by === data.data?.actorId);
              return (
                <li key={c.id} className="grid gap-2 rounded-lg border border-line px-3 py-2">
                  <span>{c.title} · {c.status} · r{c.current_revision}</span>
                  {revision && !hrOnly ? (
                    <p className="text-muted">{revision.scope}{revision.prerequisites ? ` · ${revision.prerequisites}` : ""}{revision.open_questions ? ` · ${revision.open_questions}` : ""}{access?.commercial && revision.commercial_note ? ` · ${revision.commercial_note}` : ""}</p>
                  ) : null}
                  {review?.issues ? <p>{t(locale, "unresolvedIssues")}: {review.issues}</p> : null}
                  {canWrite || canReview || canRequestStaffing ? (
                    <span className="flex flex-wrap gap-2">
                      {canWrite && c.status === "draft" ? (
                        <Button className="min-h-11" variant="outline" onClick={() => submitContractCase({ data: { caseId: c.id } }).then(refresh).catch(fail)}>{t(locale, "submit")}</Button>
                      ) : null}
                      {canReview && c.status === "submitted" && !selfReview ? (
                        <>
                          <Button className="min-h-11" variant="outline" onClick={() => reviewContractCase({ data: { caseId: c.id, decision: "accepted", expectedRevision: c.current_revision, expectedStatus: c.status } }).then(refresh).catch(fail)}>{t(locale, "accept")}</Button>
                          <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={issues} onChange={(e) => setIssues(e.target.value)} placeholder={t(locale, "contractIssues")} />
                          <Button className="min-h-11" variant="outline" onClick={() => reviewContractCase({ data: { caseId: c.id, decision: "returned", issues, expectedRevision: c.current_revision, expectedStatus: c.status } }).then(() => { setIssues(""); refresh(); }).catch(fail)}>{t(locale, "returnReview")}</Button>
                        </>
                      ) : null}
                      {canReview && c.status === "submitted" && selfReview ? (
                        <p className="text-muted">{t(locale, "needsOtherReviewer")}</p>
                      ) : null}
                      {canWrite && c.status !== "submitted" ? (
                        <>
                          <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={reviseScope} onChange={(e) => setReviseScope(e.target.value)} placeholder={t(locale, "contractScope")} />
                          <Button className="min-h-11" variant="outline" onClick={() => reviseContractCase({ data: { caseId: c.id, scope: reviseScope || revision?.scope, prerequisites: revision?.prerequisites, openQuestions: revision?.open_questions, commercialNote: revision?.commercial_note } }).then(() => { setReviseScope(""); refresh(); }).catch(fail)}>{t(locale, "reviseContract")}</Button>
                        </>
                      ) : null}
                      {canRequestStaffing && (c.status === "accepted" || c.status === "staffing_requested") ? (
                        <span className="grid w-full gap-2">
                          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" type="date" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} />
                          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" type="date" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} />
                          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={headcount} onChange={(e) => setHeadcount(e.target.value)} placeholder={t(locale, "staffingHeadcount")} />
                          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={skills} onChange={(e) => setSkills(e.target.value)} placeholder={t(locale, "staffingSkills")} />
                          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={accessRequirements} onChange={(e) => setAccessRequirements(e.target.value)} placeholder={t(locale, "staffingAccess")} />
                          <Button className="min-h-11" onClick={() => requestStaffing({ data: { caseId: c.id, startsOn, endsOn, headcount: Number(headcount), skills, siteId: "site_id" in c && typeof c.site_id === "number" ? c.site_id : null, accessRequirements } }).then(refresh).catch(fail)}>{t(locale, "requestStaffing")}</Button>
                        </span>
                      ) : null}
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
        <Button className="mt-3 min-h-11" variant="outline" onClick={() => exportContracts().then((payload) => {
          const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
          const url = URL.createObjectURL(blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = "contracts.json";
          a.click();
          URL.revokeObjectURL(url);
        }).catch(fail)}>{t(locale, "exportContracts")}</Button>
      </Panel>
      {access?.staffing ? (
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "staffingRequests")}</h2>
        <p className="mb-2 text-sm text-muted">{t(locale, "requestedStaffing")}</p>
        {(staffing.data?.rows ?? []).length === 0 ? <p className="text-sm text-muted">{t(locale, "none")}</p> : (
          <ul className="grid gap-1 text-sm">{(staffing.data?.rows ?? []).map((r) => <li key={r.id}>{r.title} · {r.starts_on}–{r.ends_on} · {r.headcount} · {r.skills} · {r.site_name || r.site_id || "—"} · {r.access_requirements} · {t(locale, "notConfirmedAssignment")}</li>)}</ul>
        )}
      </Panel>
      ) : null}
    </div>
  );
}

export function WorkerContractDesk({ locale }: { locale: Locale }) {
  const access = useQuery({ queryKey: ["contract-access"], queryFn: () => contractAccess() });
  if (!access.data?.allowed) return null;
  return <ContractDesk locale={locale} viewOnly={false} />;
}

function incidentLabel(locale: Locale, status: string) {
  if (status === "verified") return t(locale, "verifiedRemedy");
  if (status === "unresolved") return t(locale, "unresolvedIncident");
  return status;
}

export function KnowledgeDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [language, setLanguage] = useState<"" | "en" | "ar">("");
  const [kind, setKind] = useState<"all" | "manual" | "incident">("all");
  const [title, setTitle] = useState("");
  const [model, setModel] = useState("");
  const [body, setBody] = useState("");
  const [firmware, setFirmware] = useState("");
  const [section, setSection] = useState("");
  const [pageRef, setPageRef] = useState("");
  const [sourceFile, setSourceFile] = useState("");
  const [manualLanguage, setManualLanguage] = useState<"en" | "ar">("en");
  const [accessScope, setAccessScope] = useState<"internal" | "restricted">("internal");
  const [symptom, setSymptom] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [softwareVersion, setSoftwareVersion] = useState("");
  const [observations, setObservations] = useState("");
  const [relatedTaskId, setRelatedTaskId] = useState("");
  const [evidence, setEvidence] = useState("");
  const [openManual, setOpenManual] = useState<Awaited<ReturnType<typeof openManualRevision>> | null>(null);
  const [openCase, setOpenCase] = useState<Awaited<ReturnType<typeof openIncident>> | null>(null);
  const results = useQuery({
    queryKey: ["knowledge", q, language, kind],
    queryFn: () => searchKnowledge({ data: { q, language, kind } }),
    enabled: q.trim().length > 0,
  });
  const catalog = useQuery({ queryKey: ["knowledge-manuals"], queryFn: () => listManuals() });
  const incidents = useQuery({ queryKey: ["knowledge-incidents"], queryFn: () => listIncidents({ data: {} }) });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["knowledge"] });
    qc.invalidateQueries({ queryKey: ["knowledge-manuals"] });
    qc.invalidateQueries({ queryKey: ["knowledge-incidents"] });
  };
  const openRevision = (revisionId: number) =>
    openManualRevision({ data: { revisionId } }).then((row) => { setOpenCase(null); setOpenManual(row); }).catch(fail);
  const openCaseRecord = (incidentId: number) =>
    openIncident({ data: { incidentId } }).then((row) => { setOpenManual(null); setOpenCase(row); }).catch(fail);
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "knowledge")}</h2>
        <input className="h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(locale, "searchKnowledge")} />
        <div className="mt-2 flex flex-wrap gap-2">
          <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={language} onChange={(e) => setLanguage(e.target.value as "" | "en" | "ar")}>
            <option value="">{t(locale, "filterAll")}</option>
            <option value="en">EN</option>
            <option value="ar">AR</option>
          </select>
          <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={kind} onChange={(e) => setKind(e.target.value as "all" | "manual" | "incident")}>
            <option value="all">{t(locale, "filterAll")}</option>
            <option value="manual">{t(locale, "manuals")}</option>
            <option value="incident">{t(locale, "incidents")}</option>
          </select>
        </div>
        <p className="mt-2 text-sm text-muted">{t(locale, "rowCount")}: {results.data?.count ?? 0}</p>
        {(results.data?.count ?? 0) === 0 && q.trim() ? <Empty>{t(locale, "noKnowledgeResults")}</Empty> : null}
        <ul className="mt-2 grid gap-2 text-sm">
          {(results.data?.manuals ?? []).map((m) => (
            <li key={m.revision_id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
              <span>{t(locale, "officialManual")} · {m.product_model} · {m.title} · r{m.revision}{m.section ? ` · ${m.section}` : ""}{m.page_ref ? ` · ${t(locale, "pageRef")} ${m.page_ref}` : ""}</span>
              <Button className="min-h-11" variant="outline" onClick={() => openRevision(m.revision_id)}>{t(locale, "openCitation")}</Button>
            </li>
          ))}
          {(results.data?.incidents ?? []).map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line px-3 py-2">
              <span>{t(locale, "fieldExperience")} · {i.error_code || i.symptom} · {incidentLabel(locale, i.resolution_status)}</span>
              <Button className="min-h-11" variant="outline" onClick={() => openCaseRecord(i.id)}>{t(locale, "openCitation")}</Button>
            </li>
          ))}
        </ul>
      </Panel>
      {openManual ? (
        <Panel>
          <h2 className="mb-2 text-start text-lg font-semibold">{openManual.title}</h2>
          <p className="text-sm text-muted">{t(locale, "officialManual")} · {openManual.product_model} · r{openManual.revision} · {openManual.language}{openManual.firmware_or_software ? ` · ${openManual.firmware_or_software}` : ""}</p>
          <p className="mt-1 text-sm text-muted">{openManual.section}{openManual.page_ref ? ` · ${t(locale, "pageRef")} ${openManual.page_ref}` : ""}{openManual.source_file ? ` · ${openManual.source_file}` : ""}</p>
          <p className="mt-3 whitespace-pre-wrap text-sm">{openManual.body}</p>
        </Panel>
      ) : null}
      {openCase ? (
        <Panel className="grid gap-2">
          <h2 className="text-start text-lg font-semibold">{openCase.symptom}</h2>
          <p className="text-sm text-muted">{t(locale, "fieldExperience")} · {incidentLabel(locale, openCase.resolution_status)}</p>
          <p className="text-sm">{openCase.error_code} · {openCase.product_model} · {openCase.software_version}</p>
          {openCase.related_task_id ? <p className="text-sm">{t(locale, "relatedTask")}: {openCase.related_task_id}</p> : null}
          {openCase.observations ? <p className="whitespace-pre-wrap text-sm">{openCase.observations}</p> : null}
          {openCase.verification_evidence ? <p className="whitespace-pre-wrap text-sm">{openCase.verification_evidence}</p> : null}
          {!viewOnly && openCase.resolution_status !== "verified" ? (
            <>
              <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={evidence} onChange={(e) => setEvidence(e.target.value)} placeholder={t(locale, "verificationEvidence")} />
              <div className="flex flex-wrap gap-2">
                <Button className="min-h-11" variant="outline" onClick={() => resolveIncident({ data: { incidentId: openCase.id, status: "resolved", evidence } }).then(() => openCaseRecord(openCase.id)).then(refresh).catch(fail)}>{t(locale, "resolveIncident")}</Button>
                <Button className="min-h-11" onClick={() => resolveIncident({ data: { incidentId: openCase.id, status: "verified", evidence } }).then(() => openCaseRecord(openCase.id)).then(refresh).catch(fail)}>{t(locale, "verifyIncident")}</Button>
              </div>
            </>
          ) : null}
        </Panel>
      ) : null}
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "manuals")}</h2>
        <ul className="grid gap-2 text-sm">
          {(catalog.data?.manuals ?? []).map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{m.product_model} · {m.title} · {m.language} · {m.access_scope === "restricted" ? t(locale, "restricted") : t(locale, "internal")}{m.current_revision ? ` · r${m.current_revision}` : ""}</span>
              {m.current_revision_id ? <Button className="min-h-11" variant="outline" onClick={() => openRevision(m.current_revision_id!)}>{t(locale, "openCitation")}</Button> : null}
            </li>
          ))}
        </ul>
        {(catalog.data?.drafts ?? []).length > 0 ? (
          <ul className="mt-3 grid gap-2 text-sm">
            {catalog.data!.drafts.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{t(locale, "draftRevision")} · {d.product_model} · {d.title} · r{d.revision}</span>
                {!viewOnly ? <Button className="min-h-11" onClick={() => approveManualRevision({ data: { revisionId: d.id } }).then(refresh).catch(fail)}>{t(locale, "approveRevision")}</Button> : null}
              </li>
            ))}
          </ul>
        ) : null}
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "incidents")}</h2>
        <ul className="grid gap-2 text-sm">
          {(incidents.data?.rows ?? []).map((i) => (
            <li key={i.id} className="flex flex-wrap items-center justify-between gap-2">
              <span>{i.error_code || i.symptom} · {incidentLabel(locale, i.resolution_status)}</span>
              <Button className="min-h-11" variant="outline" onClick={() => openCaseRecord(i.id)}>{t(locale, "openCitation")}</Button>
            </li>
          ))}
        </ul>
      </Panel>
      {!viewOnly ? (
        <Panel className="grid gap-2">
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t(locale, "manualTitle")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={model} onChange={(e) => setModel(e.target.value)} placeholder={t(locale, "productModel")} />
          <textarea className="min-h-24 rounded-lg border border-line bg-elevated px-3 py-2 text-sm" value={body} onChange={(e) => setBody(e.target.value)} placeholder={t(locale, "manualBody")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={firmware} onChange={(e) => setFirmware(e.target.value)} placeholder={t(locale, "firmwareVersion")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={section} onChange={(e) => setSection(e.target.value)} placeholder={t(locale, "manualSection")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={pageRef} onChange={(e) => setPageRef(e.target.value)} placeholder={t(locale, "pageRef")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={sourceFile} onChange={(e) => setSourceFile(e.target.value)} placeholder={t(locale, "sourceFile")} />
          <div className="flex flex-wrap gap-2">
            <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={manualLanguage} onChange={(e) => setManualLanguage(e.target.value as "en" | "ar")}>
              <option value="en">EN</option>
              <option value="ar">AR</option>
            </select>
            <select className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={accessScope} onChange={(e) => setAccessScope(e.target.value as "internal" | "restricted")}>
              <option value="internal">{t(locale, "internal")}</option>
              <option value="restricted">{t(locale, "restricted")}</option>
            </select>
          </div>
          <Button className="min-h-11" onClick={() => createManual({ data: { title, productModel: model, language: manualLanguage, accessScope } }).then((created) => addManualRevision({ data: { manualId: created.id, body, firmware, section, pageRef, sourceFile, approve: true } })).then(() => { setTitle(""); setBody(""); refresh(); }).catch(fail)}>{t(locale, "addManual")}</Button>
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={symptom} onChange={(e) => setSymptom(e.target.value)} placeholder={t(locale, "incidentSymptom")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={errorCode} onChange={(e) => setErrorCode(e.target.value)} placeholder={t(locale, "errorCode")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={softwareVersion} onChange={(e) => setSoftwareVersion(e.target.value)} placeholder={t(locale, "softwareVersion")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={observations} onChange={(e) => setObservations(e.target.value)} placeholder={t(locale, "observations")} />
          <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={relatedTaskId} onChange={(e) => setRelatedTaskId(e.target.value)} placeholder={t(locale, "relatedTask")} />
          <Button className="min-h-11" variant="outline" onClick={() => createIncident({ data: { symptom, errorCode, productModel: model, softwareVersion, observations, relatedTaskId: relatedTaskId ? Number(relatedTaskId) : null } }).then(() => { setSymptom(""); setErrorCode(""); setObservations(""); refresh(); }).catch(fail)}>{t(locale, "addIncident")}</Button>
        </Panel>
      ) : null}
    </div>
  );
}

export function PlatformDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const modules = useQuery({ queryKey: ["modules"], queryFn: () => listModules() });
  const audit = useQuery({ queryKey: ["audit-events"], queryFn: () => listAuditEvents() });
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "modules")}</h2>
        <ul className="grid gap-2 text-sm">
          {(modules.data?.modules ?? []).map((m) => (
            <li key={m.key} className="flex items-center justify-between gap-2">
              <span>{m.key}</span>
              {!viewOnly ? (
                <Button className="min-h-11" variant="outline" onClick={() => setModuleEnabled({ data: { key: m.key, enabled: !m.enabled } }).then(() => qc.invalidateQueries({ queryKey: ["modules"] })).catch(fail)}>
                  {m.enabled ? t(locale, "disable") : t(locale, "enable")}
                </Button>
              ) : <span>{m.enabled ? t(locale, "enabled") : t(locale, "disabled")}</span>}
            </li>
          ))}
        </ul>
      </Panel>
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "auditEvents")}</h2>
        <ul className="grid gap-1 text-sm">{(audit.data?.rows ?? []).map((r) => <li key={r.id}>{r.kind} · {r.outcome}</li>)}</ul>
      </Panel>
    </div>
  );
}

export function BoardDesk({ locale, viewOnly }: { locale: Locale; viewOnly: boolean }) {
  const qc = useQueryClient();
  const boards = useQuery({ queryKey: ["boards"], queryFn: () => listBoards() });
  const [name, setName] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [title, setTitle] = useState("");
  const [assignee, setAssignee] = useState("");
  const workers = useQuery({
    queryKey: ["htn-workers", "boards"],
    queryFn: () => listWorkers({ data: { pageSize: 500, includeInactive: false } }),
  });
  const board = useQuery({
    queryKey: ["board", selected],
    queryFn: () => getBoard({ data: { boardId: selected! } }),
    enabled: selected != null,
  });
  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["boards"] });
    qc.invalidateQueries({ queryKey: ["board", selected] });
  };
  return (
    <div className="grid gap-4">
      <Panel>
        <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "boards")}</h2>
        {!viewOnly ? (
          <div className="mb-3 flex flex-wrap gap-2">
            <input className="h-11 min-w-40 flex-1 rounded-lg border border-line bg-elevated px-3 text-sm" value={name} onChange={(e) => setName(e.target.value)} placeholder={t(locale, "boardName")} />
            <Button className="min-h-11" onClick={() => createBoard({ data: { name } }).then((created) => { setName(""); setSelected(created.id); refresh(); }).catch(fail)}>{t(locale, "add")}</Button>
          </div>
        ) : null}
        <ul className="grid gap-2">
          {(boards.data?.boards ?? []).map((item) => (
            <li key={item.id}>
              <button
                type="button"
                className={`min-h-11 w-full rounded-lg border px-3 text-start text-sm ${selected === item.id ? "border-primary bg-elevated" : "border-line"}`}
                onClick={() => setSelected(item.id)}
              >
                <span className="font-medium">{item.name}</span>
                {item.project_name ? (
                  <span className="mt-0.5 block text-xs text-muted">
                    {t(locale, "boardProject")}: {item.project_name}
                  </span>
                ) : null}
              </button>
            </li>
          ))}
        </ul>
      </Panel>
      {board.data ? (
        <Panel>
          <div className="mb-2 flex flex-wrap items-end justify-between gap-2">
            <div>
              <h2 className="text-start text-lg font-semibold">{board.data.board.name}</h2>
              {board.data.board.project_name ? (
                <p className="text-xs text-muted">
                  {t(locale, "boardProject")}: {board.data.board.project_name}
                </p>
              ) : null}
            </div>
            <p className="text-xs text-muted">
              {board.data.count} {t(locale, "boardTaskCount")}
            </p>
          </div>
          {!viewOnly ? (
            <div className="mb-3 grid gap-2">
              <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={title} onChange={(e) => setTitle(e.target.value)} placeholder={t(locale, "taskTitle")} />
              <select className="min-h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={assignee} onChange={(e) => setAssignee(e.target.value)}>
                <option value="">{t(locale, "none")}</option>
                {(workers.data?.rows ?? []).filter((row) => isFieldRole(row.role) && row.active).map((row) => (
                  <option key={row.user_id} value={row.user_id}>{row.full_name}</option>
                ))}
              </select>
              <Button className="min-h-11" onClick={() => createBoardTask({ data: { boardId: board.data!.board.id, title, assigneeId: assignee || null } }).then(() => { setTitle(""); refresh(); }).catch(fail)}>{t(locale, "addTask")}</Button>
            </div>
          ) : null}
          <div className="-mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-2 md:grid md:grid-cols-3 md:overflow-visible">
            {board.data.columns.map((column) => {
              const columnTasks = board.data!.tasks.filter((task) => task.column_id === column.id);
              return (
                <div key={column.id} className="min-w-[16.5rem] snap-start rounded-lg border border-line p-3 md:min-w-0">
                  <div className="mb-2 flex items-center justify-between gap-2">
                    <h3 className="text-start text-sm font-semibold">{columnLabel(locale, column.name)}</h3>
                    <span className="rounded-full bg-elevated px-2 py-0.5 text-[11px] font-semibold text-muted">{columnTasks.length}</span>
                  </div>
                  {columnTasks.length === 0 ? (
                    <p className="text-xs text-muted">{t(locale, "boardEmptyColumn")}</p>
                  ) : (
                    <ul className="grid gap-2">
                      {columnTasks.map((task) => (
                        <li key={task.id} className="rounded-md bg-elevated p-2 text-sm">
                          <p className="font-medium">{task.title}</p>
                          <p className="text-muted">{task.assignee_name ?? t(locale, "none")}</p>
                          <p className="mt-1 text-[11px] text-muted">
                            {[task.priority, task.due_date, task.site_name].filter(Boolean).join(" · ")}
                          </p>
                          {!viewOnly ? (
                            <select className="mt-2 min-h-11 w-full rounded-lg border border-line bg-surface px-2 text-sm" value={task.column_id ?? ""} onChange={(e) => moveBoardTask({ data: { taskId: task.id, columnId: Number(e.target.value) } }).then(refresh).catch(fail)}>
                              {board.data!.columns.map((option) => <option key={option.id} value={option.id}>{columnLabel(locale, option.name)}</option>)}
                            </select>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </Panel>
      ) : null}
    </div>
  );
}

export function WorkerBoards({ locale }: { locale: Locale }) {
  const qc = useQueryClient();
  const boards = useQuery({ queryKey: ["worker-boards"], queryFn: () => listBoards() });
  const [selected, setSelected] = useState<number | null>(null);
  const board = useQuery({
    queryKey: ["worker-board", selected],
    queryFn: () => getBoard({ data: { boardId: selected! } }),
    enabled: selected != null,
  });
  if ((boards.data?.boards.length ?? 0) === 0) return null;
  return (
    <Panel className="mt-4">
      <h2 className="mb-2 text-start text-lg font-semibold">{t(locale, "boards")}</h2>
      <div className="mb-3 flex flex-wrap gap-2">
        {(boards.data?.boards ?? []).map((item) => (
          <Button key={item.id} variant="outline" className="min-h-11" onClick={() => setSelected(item.id)}>{item.name}</Button>
        ))}
      </div>
      {board.data ? (
        <ul className="grid gap-2 text-sm">
          {board.data.tasks.map((task) => (
            <li key={task.id} className="rounded-lg border border-line p-2">
              <p className="font-medium">{task.title}</p>
              <p className="text-muted">{columnLabel(locale, board.data.columns.find((column) => column.id === task.column_id)?.name ?? "")}</p>
              <p className="text-[11px] text-muted">{[task.priority, task.due_date, task.site_name].filter(Boolean).join(" · ")}</p>
              <select className="mt-2 min-h-11 w-full rounded-lg border border-line bg-elevated px-2 text-sm" value={task.column_id ?? ""} onChange={(e) => moveBoardTask({ data: { taskId: task.id, columnId: Number(e.target.value) } }).then(() => qc.invalidateQueries({ queryKey: ["worker-board", selected] })).catch(fail)}>
                {board.data.columns.map((column) => <option key={column.id} value={column.id}>{columnLabel(locale, column.name)}</option>)}
              </select>
            </li>
          ))}
        </ul>
      ) : null}
    </Panel>
  );
}

export function WorkerKnowledge({ locale }: { locale: Locale }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const [symptom, setSymptom] = useState("");
  const [errorCode, setErrorCode] = useState("");
  const [model, setModel] = useState("");
  const [openManual, setOpenManual] = useState<Awaited<ReturnType<typeof openManualRevision>> | null>(null);
  const [openCase, setOpenCase] = useState<Awaited<ReturnType<typeof openIncident>> | null>(null);
  const results = useQuery({
    queryKey: ["worker-knowledge", q],
    queryFn: () => searchKnowledge({ data: { q } }),
    enabled: q.trim().length > 0,
  });
  return (
    <Panel className="mt-4 grid gap-3">
      <h2 className="text-start text-lg font-semibold">{t(locale, "knowledge")}</h2>
      <input className="h-11 w-full rounded-lg border border-line bg-elevated px-3 text-sm" value={q} onChange={(e) => setQ(e.target.value)} placeholder={t(locale, "searchKnowledge")} />
      {(results.data?.count ?? 0) === 0 && q.trim() ? <Empty>{t(locale, "noKnowledgeResults")}</Empty> : null}
      <ul className="grid gap-2 text-sm">
        {(results.data?.manuals ?? []).map((m) => (
          <li key={m.revision_id}>
            <button type="button" className="w-full rounded-lg border border-line px-3 py-2 text-start" onClick={() => openManualRevision({ data: { revisionId: m.revision_id } }).then((row) => { setOpenCase(null); setOpenManual(row); }).catch(fail)}>
              {t(locale, "officialManual")} · {m.product_model} · {m.title} · r{m.revision}
            </button>
          </li>
        ))}
        {(results.data?.incidents ?? []).map((i) => (
          <li key={i.id}>
            <button type="button" className="w-full rounded-lg border border-line px-3 py-2 text-start" onClick={() => openIncident({ data: { incidentId: i.id } }).then((row) => { setOpenManual(null); setOpenCase(row); }).catch(fail)}>
              {t(locale, "fieldExperience")} · {i.symptom} · {incidentLabel(locale, i.resolution_status)}
            </button>
          </li>
        ))}
      </ul>
      {openManual ? (
        <div className="rounded-lg border border-line px-3 py-2 text-sm">
          <p className="font-medium">{openManual.title} · r{openManual.revision}</p>
          <p className="text-muted">{openManual.section}{openManual.page_ref ? ` · ${t(locale, "pageRef")} ${openManual.page_ref}` : ""}{openManual.source_file ? ` · ${openManual.source_file}` : ""}</p>
          <p className="mt-2 whitespace-pre-wrap">{openManual.body}</p>
        </div>
      ) : null}
      {openCase ? (
        <div className="rounded-lg border border-line px-3 py-2 text-sm">
          <p className="font-medium">{openCase.symptom}</p>
          <p className="text-muted">{incidentLabel(locale, openCase.resolution_status)}</p>
          {openCase.observations ? <p className="mt-2 whitespace-pre-wrap">{openCase.observations}</p> : null}
        </div>
      ) : null}
      <div className="grid gap-2">
        <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={symptom} onChange={(e) => setSymptom(e.target.value)} placeholder={t(locale, "incidentSymptom")} />
        <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={errorCode} onChange={(e) => setErrorCode(e.target.value)} placeholder={t(locale, "errorCode")} />
        <input className="h-11 rounded-lg border border-line bg-elevated px-3 text-sm" value={model} onChange={(e) => setModel(e.target.value)} placeholder={t(locale, "productModel")} />
        <Button className="min-h-11" variant="outline" onClick={() => createIncident({ data: { symptom, errorCode, productModel: model } }).then(() => { setSymptom(""); setErrorCode(""); qc.invalidateQueries({ queryKey: ["worker-knowledge"] }); }).catch(fail)}>{t(locale, "addIncident")}</Button>
      </div>
    </Panel>
  );
}
