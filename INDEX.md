# Markdown index

Inventory date: 2026-12-26. Scope: project folders on `D:\` and `C:\Users\MARWAN`. Skipped `node_modules`, `.git` and `venv`. Also skipped IDE and installer trees (`D:\cursor1`, `D:\apps`, Visual Studio). No files were moved, edited or deleted except this index.

Projects with no `.md` files: `D:\Voice_Agent` (has `venv`, skipped), `D:\github` (empty), `D:\fieldops-fixes` (source only).

Flags used below: **DUP** identical copy, **VARIANT** same name with different content, **OUTDATED** plan or review that no longer matches this FieldOps branch or the code, **VENDOR** third-party docs, **EMPTY** file has no useful content.

## FieldOps — current workspace `D:\HiTechNour-FieldOps`

Branch `codex/platform-architecture`, 3 commits ahead of `origin/main` (`3e7f05c`). Local F01 and F01.1 are not on `origin/main`.

| Path | Project | Summary | Last modified | Flags |
| --- | --- | --- | --- | --- |
| `D:\HiTechNour-FieldOps\AGENTS.md` | FieldOps | Agent rules: Phase 0 discovery only; treat SaaS plan as historical. | 2026-12-26 13:52 | OUTDATED vs F01/F01.1 work already on this branch |
| `D:\HiTechNour-FieldOps\README.md` | FieldOps | Empty placeholder. | 2026-12-22 21:26 | EMPTY; DUP of clone READMEs |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-architecture\SKILL.md` | FieldOps | Trace routes, role apps, server handlers and SQL for change impact. | 2026-12-26 13:52 | |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-backend\SKILL.md` | FieldOps | Review auth, tenant scope, punches and denied-write side effects. | 2026-12-26 13:52 | |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-database\SKILL.md` | FieldOps | Plan schema changes and isolated PGlite/PostgreSQL migration tests. | 2026-12-26 13:52 | OUTDATED: still stops at migrations 0014–0015 |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-frontend-design\SKILL.md` | FieldOps | Review employee/admin parity, Arabic RTL and tenant theming. | 2026-12-26 13:52 | Points at Phase 0 product review |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-mobile\SKILL.md` | FieldOps | Investigate PWA install, GPS, offline attendance and updates. | 2026-12-26 13:52 | OUTDATED: still follows `docs/phase0-pwa.md` queue findings |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-release\SKILL.md` | FieldOps | Assess Vercel release, migration risk and rollback. | 2026-12-26 13:52 | |
| `D:\HiTechNour-FieldOps\.agents\skills\fieldops-testing\SKILL.md` | FieldOps | Select Node, synthetic DB and Playwright checks. | 2026-12-26 13:52 | |
| `D:\HiTechNour-FieldOps\docs\gps-pwa-vs-native-android.md` | FieldOps | PWA geolocation vs native Android; keep server time as payroll clock. | 2026-12-22 21:26 | DUP in three other FieldOps copies |
| `D:\HiTechNour-FieldOps\docs\handoff.md` | FieldOps | Sign-in and worker screenshot handoff; lists Phase 0–2 notes. | 2026-12-26 14:13 | OUTDATED: omits `docs/platform/*` and F01.1 |
| `D:\HiTechNour-FieldOps\docs\phase0.md` | FieldOps | Phase 0 map: hold second-company onboarding; fix isolation and offline first. | 2026-12-26 13:52 | OUTDATED snapshot of `4ac4cfe` |
| `D:\HiTechNour-FieldOps\docs\phase0-product.md` | FieldOps | Product inventory and design criteria at `4ac4cfe`. | 2026-12-26 13:52 | OUTDATED: says no task/expense screens; says tenant config unused |
| `D:\HiTechNour-FieldOps\docs\phase0-data.md` | FieldOps | Data, auth and payroll review at `4ac4cfe`; lists global admin paths. | 2026-12-26 13:52 | OUTDATED vs Phase 1 scoping and F01.1 |
| `D:\HiTechNour-FieldOps\docs\phase0-pwa.md` | FieldOps | Offline queue, cache and install risks at `4ac4cfe`. | 2026-12-26 13:52 | OUTDATED: describes 40-item localStorage queue later replaced |
| `D:\HiTechNour-FieldOps\docs\phase0-verification.md` | FieldOps | Local Phase 0 test results and queue-loss experiments. | 2026-12-26 13:52 | OUTDATED snapshot |
| `D:\HiTechNour-FieldOps\docs\phase1.md` | FieldOps | Tenant isolation, provisioning and daily-report partition work. | 2026-12-26 13:52 | OUTDATED: tests still say local deletion succeeds |
| `D:\HiTechNour-FieldOps\docs\phase2.md` | FieldOps | Offline attendance queue, receipts and PWA recovery. | 2026-12-26 13:52 | Device and real-session checks still open |
| `D:\HiTechNour-FieldOps\docs\worker-reliability.md` | FieldOps | Worker GPS policy, Tasks, Reports and Expenses UI notes. | 2026-12-26 14:21 | |
| `D:\HiTechNour-FieldOps\docs\saas-overhaul-plan.md` | FieldOps | Historical five-step SaaS plan; Step 1 marked done. | 2026-12-22 21:26 | OUTDATED; DUP in temp review copy |
| `D:\HiTechNour-FieldOps\docs\platform\current-state.md` | FieldOps | Static schema and request-path review at `3e7f05c`. | 2026-12-26 19:39 | OUTDATED vs F01.1: still says admin removal can delete punches |
| `D:\HiTechNour-FieldOps\docs\platform\capability-matrix.md` | FieldOps | Built vs partial vs missing product capabilities. | 2026-12-26 19:40 | OUTDATED vs F01.1 account states |
| `D:\HiTechNour-FieldOps\docs\platform\target-architecture.md` | FieldOps | Proposed modular monolith and five future workflows. | 2026-12-26 19:40 | PLAN |
| `D:\HiTechNour-FieldOps\docs\platform\data-model.md` | FieldOps | Proposed memberships, departments, customers and projects. | 2026-12-26 19:41 | PLAN; not in schema |
| `D:\HiTechNour-FieldOps\docs\platform\decisions.md` | FieldOps | Proposed defaults and owner decisions still unconfirmed. | 2026-12-26 19:55 | PLAN |
| `D:\HiTechNour-FieldOps\docs\platform\migration-roadmap.md` | FieldOps | F01–commercial sequence; F01 local result recorded. | 2026-12-26 19:59 | F01.1 section still written as upcoming work |
| `D:\HiTechNour-FieldOps\docs\platform\account-lifecycle.md` | FieldOps | F01.1 local implementation: non-destructive account states. | 2026-12-26 20:20 | Current for this branch only |
| `D:\HiTechNour-FieldOps\docs\platform\pilot-and-knowledge.md` | FieldOps | 300-person pilot, access defaults, knowledge/RAG later. | 2026-12-26 19:54 | OUTDATED vs F01.1; DUP in Codex and Temp |
| `D:\HiTechNour-FieldOps\artifacts\worker-before-redesign\discovery.md` | FieldOps | Phase 2A worker UI discovery and screenshot index. | 2026-12-26 13:52 | Baseline, not current redesign spec |
| `D:\HiTechNour-FieldOps\artifacts\ibm-plex-sans-arabic\package\README.md` | FieldOps | Fontsource IBM Plex Sans Arabic package notes. | 1985-10-26 10:15 | VENDOR |
| `D:\HiTechNour-FieldOps\artifacts\ibm-plex-sans-arabic\package\CHANGELOG.md` | FieldOps | Fontsource IBM Plex Sans Arabic changelog stub. | 1985-10-26 10:15 | VENDOR |
| `D:\HiTechNour-FieldOps\artifacts\variable-geist\package\README.md` | FieldOps | Fontsource Geist package notes. | 1985-10-26 10:15 | VENDOR |
| `D:\HiTechNour-FieldOps\artifacts\variable-geist\package\CHANGELOG.md` | FieldOps | Fontsource Geist changelog stub. | 1985-10-26 10:15 | VENDOR |

## FieldOps copies and leftovers

| Path | Project | Summary | Last modified | Flags |
| --- | --- | --- | --- | --- |
| `C:\Users\MARWAN\HiTechNour-FieldOps\README.md` | FieldOps clone | Empty placeholder. | 2026-11-22 03:33 | EMPTY; DUP; older clone |
| `C:\Users\MARWAN\HiTechNour-FieldOps\docs\gps-pwa-vs-native-android.md` | FieldOps clone | Same GPS comparison as the workspace copy. | 2026-11-22 03:33 | DUP |
| `D:\cursor\HiTechNour-FieldOps\README.md` | FieldOps clone | Empty placeholder. | 2026-10-30 16:07 | EMPTY; DUP; older clone |
| `D:\cursor\HiTechNour-FieldOps\docs\gps-pwa-vs-native-android.md` | FieldOps clone | Same GPS comparison as the workspace copy. | 2026-10-30 16:07 | DUP |
| `D:\MARWAN\Temp\fieldops-review-e7cca098-9e78-44f7-a274-97ff2b538c44\README.md` | FieldOps temp review | Empty placeholder. | 2026-12-25 15:20 | EMPTY; DUP |
| `D:\MARWAN\Temp\fieldops-review-e7cca098-9e78-44f7-a274-97ff2b538c44\docs\gps-pwa-vs-native-android.md` | FieldOps temp review | Same GPS comparison. | 2026-12-25 15:20 | DUP |
| `D:\MARWAN\Temp\fieldops-review-e7cca098-9e78-44f7-a274-97ff2b538c44\docs\saas-overhaul-plan.md` | FieldOps temp review | Same historical SaaS plan. | 2026-12-25 15:20 | DUP; OUTDATED |
| `D:\MARWAN\Temp\codex-file-preview-KLjJg7\pilot-and-knowledge.md` | FieldOps temp preview | Same pilot and knowledge addendum. | 2026-12-26 19:54 | DUP; OUTDATED vs F01.1 |
| `C:\Users\MARWAN\Documents\Codex\2026-12-24\new-chat-4\pilot-and-knowledge.md` | Codex scratch | Same pilot and knowledge addendum. | 2026-12-26 19:52 | DUP; OUTDATED vs F01.1 |
| `D:\CLAUDE.md` | FieldOps notes | Attendance PWA agent notes: commands, map, payroll rules. | 2026-11-26 01:03 | Lives outside the repo; overlaps `AGENTS.md` |
| `C:\Users\MARWAN\hightechnour_frontend_leaflet_map\README_fixed.md` | HighTechNour Attendance predecessor | Older Express/JWT geofenced attendance app. | 2026-08-19 11:57 | OUTDATED predecessor of FieldOps |

## Other software projects

| Path | Project | Summary | Last modified | Flags |
| --- | --- | --- | --- | --- |
| `D:\rag-corrector\frontend\README.md` | rag-corrector | Default Vite React template README. | 2026-05-15 12:25 | |
| `C:\Users\MARWAN\Projects-follow-up\README.md` | Projects-follow-up | Title-only README. | 2026-09-19 23:56 | DUP of nested copy |
| `C:\Users\MARWAN\Projects-follow-up\docs\SPEC.md` | Projects-follow-up | Next.js/Drizzle SaaS slice spec; full owner spec not inlined. | 2026-09-19 23:56 | DUP of nested copy; incomplete spec |
| `C:\Users\MARWAN\Projects-follow-up\Projects-follow-up\README.md` | Projects-follow-up nested | Title-only README. | 2026-09-19 23:57 | DUP |
| `C:\Users\MARWAN\Projects-follow-up\Projects-follow-up\docs\SPEC.md` | Projects-follow-up nested | Same slice spec as parent. | 2026-09-19 23:57 | DUP |
| `D:\langchain\README.md` | langchain clone | Official LangChain agent-engineering platform README. | 2026-06-14 19:02 | VENDOR clone |
| `D:\langchain\AGENTS.md` | langchain clone | LangChain monorepo development guidelines. | 2026-06-14 19:02 | DUP of `CLAUDE.md` |
| `D:\langchain\CLAUDE.md` | langchain clone | Same guidelines as `AGENTS.md`. | 2026-06-14 19:02 | DUP |
| `D:\langchain\.devcontainer\README.md` | langchain clone | Dev container notes. | 2026-06-14 19:02 | VENDOR |
| `D:\langchain\.github\PULL_REQUEST_TEMPLATE.md` | langchain clone | PR template. | 2026-06-14 19:02 | VENDOR |
| `D:\langchain\libs\README.md` | langchain clone | Monorepo libs overview. | 2026-06-14 19:02 | VENDOR |
| `D:\langchain\libs\core\README.md` | langchain clone | langchain-core package README. | 2026-06-14 19:02 | VENDOR |
| `D:\langchain\libs\langchain\README.md` | langchain clone | LangChain Classic package README. | 2026-06-14 19:02 | VENDOR |
| `D:\langchain\libs\langchain_v1\README.md` | langchain clone | LangChain v1 package README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\model-profiles\README.md` | langchain clone | Model profiles package README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\README.md` | langchain clone | Partner packages FAQ. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\anthropic\README.md` | langchain clone | langchain-anthropic README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\chroma\README.md` | langchain clone | langchain-chroma README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\deepseek\README.md` | langchain clone | langchain-deepseek README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\exa\README.md` | langchain clone | langchain-exa README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\fireworks\README.md` | langchain clone | langchain-fireworks README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\groq\README.md` | langchain clone | langchain-groq README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\huggingface\README.md` | langchain clone | langchain-huggingface README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\mistralai\README.md` | langchain clone | langchain-mistralai README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\nomic\README.md` | langchain clone | langchain-nomic README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\ollama\README.md` | langchain clone | langchain-ollama README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\openai\README.md` | langchain clone | langchain-openai README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\openai\scripts\RECORD_CODEX_CASSETTES.md` | langchain clone | How to record OpenAI Codex VCR cassettes. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\openrouter\README.md` | langchain clone | langchain-openrouter README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\perplexity\README.md` | langchain clone | langchain-perplexity README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\qdrant\README.md` | langchain clone | langchain-qdrant README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\partners\xai\README.md` | langchain clone | langchain-xai README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\standard-tests\README.md` | langchain clone | langchain-tests package README. | 2026-06-14 19:03 | VENDOR |
| `D:\langchain\libs\text-splitters\README.md` | langchain clone | Text splitters package README. | 2026-06-14 19:03 | VENDOR |

## Computer vision — `C:\Users\MARWAN\computer vision`

| Path | Project | Summary | Last modified | Flags |
| --- | --- | --- | --- | --- |
| `C:\Users\MARWAN\computer vision\README.md` | computer vision | Egyptian gate CCTV vehicle and plate recognition system. | 2026-10-31 17:50 | |
| `C:\Users\MARWAN\computer vision\CHECKPOINTS.md` | computer vision | Model weight provenance, hashes and license policy. | 2026-10-31 17:50 | |
| `C:\Users\MARWAN\computer vision\docs\ANNOTATION_GUIDE.md` | computer vision | Gate CCTV Egyptian plate annotation guide. | 2026-10-29 23:49 | |
| `C:\Users\MARWAN\computer vision\.pytest_cache\README.md` | computer vision | pytest cache directory notice. | 2026-10-29 13:23 | Generated |
| `C:\Users\MARWAN\computer vision\artifacts\audit_reports\ealpr_audit_report.md` | computer vision | EALPR dataset audit. | 2026-10-29 13:41 | |
| `C:\Users\MARWAN\computer vision\artifacts\audit_reports\mission_005_audit_report.md` | computer vision | Mission 5 evaluation integrity and OCR audit. | 2026-10-29 22:23 | |
| `C:\Users\MARWAN\computer vision\artifacts\benchmark_reports\bench_20261029_102309.md` | computer vision | Benchmark run report. | 2026-10-29 13:23 | |
| `C:\Users\MARWAN\computer vision\artifacts\benchmark_reports\bench_20261029_102315.md` | computer vision | Second benchmark run report. | 2026-10-29 13:23 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation\test_detection_metrics.md` | computer vision | Baseline TEST detection metrics. | 2026-10-29 20:53 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation\val_detection_metrics.md` | computer vision | Baseline VAL detection metrics. | 2026-10-29 20:53 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_existing_weights\test_detection_metrics.md` | computer vision | Cleaned-set TEST metrics, existing weights. | 2026-10-29 21:16 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_existing_weights\val_detection_metrics.md` | computer vision | Cleaned-set VAL metrics, existing weights. | 2026-10-29 21:16 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_existing_weights_conf25\test_detection_metrics.md` | computer vision | Cleaned-set TEST metrics, conf 0.25. | 2026-10-29 21:17 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_existing_weights_conf25\val_detection_metrics.md` | computer vision | Cleaned-set VAL metrics, conf 0.25. | 2026-10-29 21:16 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_retrained\test_detection_metrics.md` | computer vision | Retrained TEST metrics. | 2026-10-29 21:25 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_retrained\val_detection_metrics.md` | computer vision | Retrained VAL metrics. | 2026-10-29 21:24 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_retrained_conf25\test_detection_metrics.md` | computer vision | Retrained TEST metrics, conf 0.25. | 2026-10-29 21:25 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_retrained_conf25\val_detection_metrics.md` | computer vision | Retrained VAL metrics, conf 0.25. | 2026-10-29 21:25 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_verified\test_detection_metrics.md` | computer vision | Verified cleaned TEST metrics. | 2026-10-29 22:15 | |
| `C:\Users\MARWAN\computer vision\artifacts\evaluation_cleaned_verified\val_detection_metrics.md` | computer vision | Verified cleaned VAL metrics. | 2026-10-29 22:15 | |
| `C:\Users\MARWAN\computer vision\artifacts\triage\mission_007f\MISSION_007F_REPORT.md` | computer vision | Ground-truth independence audit and gate baseline freeze. | 2026-10-30 20:35 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_008\MISSION_008_REPORT.md` | computer vision | Gate ALPR performance improvement. | 2026-10-30 21:08 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_008\reproduction_commands.md` | computer vision | Mission 008 reproduction commands. | 2026-10-30 21:03 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_009\MISSION_009_REPORT.md` | computer vision | End-to-end gate pipeline integration. | 2026-10-30 21:33 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_009\reproduction_commands.md` | computer vision | Mission 009 reproduction commands. | 2026-10-30 21:32 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_010\MISSION_010_REPORT.md` | computer vision | Vehicle detection, tracking and plate association. | 2026-10-30 21:58 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_010\reproduction_commands.md` | computer vision | Mission 010 reproduction commands. | 2026-10-30 21:56 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_011\MISSION_011_REPORT.md` | computer vision | Nighttime infrared vehicle detection. | 2026-10-30 22:21 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_011\licensing_notes.md` | computer vision | Vehicle detector licensing audit. | 2026-10-30 22:19 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_011\reproduction_commands.md` | computer vision | Mission 011 reproduction commands. | 2026-10-30 22:22 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012\MISSION_012_REPORT.md` | computer vision | Independent vehicle annotation and detector benchmark. | 2026-10-30 22:40 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012\reproduction_commands.md` | computer vision | Mission 012 reproduction commands. | 2026-10-30 22:39 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012b\mission_012b_report.md` | computer vision | Benchmark integrity correction. | 2026-10-30 22:52 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012b\licensing_matrix.md` | computer vision | Component licensing matrix. | 2026-10-30 22:50 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012b\mission_013_training_readiness.md` | computer vision | Mission 013 training-readiness protocol. | 2026-10-30 22:52 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012b\nms_multi_vehicle_analysis.md` | computer vision | NMS multi-vehicle deduplication audit. | 2026-10-30 22:49 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012b\reproduction_commands.md` | computer vision | Mission 012B reproduction commands. | 2026-10-30 22:52 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012c\mission_012c_report.md` | computer vision | Split reconciliation and Mission 013 authorization. | 2026-10-30 23:03 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012c\mission_012c1_report.md` | computer vision | Event membership and lighting reconciliation. | 2026-10-30 23:18 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012c\external_test_set_protocol.md` | computer vision | External test set protocol. | 2026-10-30 23:02 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_012c\mission_013_authorization.md` | computer vision | Exploratory domain-adaptation authorization. | 2026-10-30 23:02 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_013\mission_013_report.md` | computer vision | Exploratory vehicle domain fine-tuning. | 2026-10-31 00:04 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_013\limitations.md` | computer vision | Mission 013 experimental limitations. | 2026-10-30 23:48 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_013a\mission_013a_report.md` | computer vision | Fine-tuning verification and baseline reconciliation. | 2026-10-31 17:05 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_014\mission_014_report.md` | computer vision | Reproducible install and multi-PC portability. | 2026-10-31 17:37 | |
| `C:\Users\MARWAN\computer vision\artifacts\missions\mission_014a\release_readiness_report.md` | computer vision | Pre-GitHub release safety review. | 2026-10-31 17:52 | |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\README.md` | computer vision vendor | RT-DETR upstream English/Chinese README. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\README_cn.md` | computer vision vendor | RT-DETR Chinese README. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\.github\ISSUE_TEMPLATE\bug_report.md` | computer vision vendor | Upstream bug report template. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\benchmark\README.md` | computer vision vendor | Paper timing tools. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\benchmark\trtexec.md` | computer vision vendor | TensorRT engine build notes. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_paddle\readme.md` | computer vision vendor | Pointer to PaddleDetection. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_pytorch\README.md` | computer vision vendor | RT-DETRv2 PyTorch quick start. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_pytorch\configs\rtdetr\readme.md` | computer vision vendor | RT-DETR config notes. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_pytorch\dataset\readme.md` | computer vision vendor | Dataset config notes. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_pytorch\references\deploy\readme.md` | computer vision vendor | Deployment notes. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetrv2_pytorch\tools\README.md` | computer vision vendor | Training/eval workflow. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetr_paddle\README.md` | computer vision vendor | Paddle RT-DETR model zoo. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetr_paddle\README_cn.md` | computer vision vendor | Paddle RT-DETR Chinese model notes. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetr_paddle\ppdet\modeling\transformers\ext_op\README.md` | computer vision vendor | Deformable attention custom op build. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetr_pytorch\README.md` | computer vision vendor | PyTorch RT-DETR TODO/README. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\computer vision\vendor\rtdetr_upstream\rtdetr_pytorch\tools\README.md` | computer vision vendor | Train/test script examples. | 2026-10-30 23:25 | VENDOR |
| `C:\Users\MARWAN\plate_project\images_raw\EALPR-master\README.md` | plate_project | EALPR Egyptian plate dataset citation. | 2026-10-27 13:36 | VENDOR dataset |

## GOLEM writing drafts

| Path | Project | Summary | Last modified | Flags |
| --- | --- | --- | --- | --- |
| `D:\GOLEM-V2-Reading-Master.md` | GOLEM | Reading master, Version 2, 21 December 2026. | 2026-12-21 13:57 | DUP of Codex new-chat-14 copy |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-14\GOLEM-V2-Reading-Master.md` | GOLEM | Same reading master as `D:\GOLEM-V2-Reading-Master.md`. | 2026-12-21 13:45 | DUP |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\the-text-is-close-this-reads-2\outputs\GOLEM-V2-Reading-Master.md` | GOLEM | Later reading-master variant. | 2026-12-21 14:14 | VARIANT |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-8\outputs\GOLEM-V2-Master.md` | GOLEM | Earlier V2 master draft. | 2026-12-21 04:51 | VARIANT |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-14\GOLEM-V2-Assembly-Notes.md` | GOLEM | Private assembly notes, later copy. | 2026-12-21 13:36 | VARIANT |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-8\outputs\GOLEM-V2-Assembly-Notes.md` | GOLEM | Private assembly notes, earlier copy. | 2026-12-21 04:51 | VARIANT |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-8\outputs\GOLEM-V2-Four-Passages.md` | GOLEM | Four extracted passages. | 2026-12-21 04:51 | |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-6\GOLEM-Handoff.md` | GOLEM | Private handoff for a new chat. | 2026-12-21 03:52 | |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\the-text-is-close-this-reads-2\outputs\GOLEM-Private-Handoff.md` | GOLEM | Later private handoff. | 2026-12-21 14:31 | VARIANT of earlier handoff |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-6\GOLEM-Emphasis-Log.md` | GOLEM | Emphasis/edit log. | 2026-12-21 03:49 | |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-6\GOLEM-Tempering.md` | GOLEM | Tempering notes. | 2026-12-21 03:49 | |
| `C:\Users\MARWAN\Documents\Codex\2026-12-21\new-chat-6\GOLEM-Private-Notes.md` | GOLEM | Private editorial notes. | 2026-12-21 03:36 | |

## Duplicate groups

1. FieldOps `README.md` empty copies: workspace, `C:\Users\MARWAN\HiTechNour-FieldOps`, `D:\cursor\HiTechNour-FieldOps`, temp review.
2. FieldOps `gps-pwa-vs-native-android.md`: same four locations, identical hash.
3. FieldOps `saas-overhaul-plan.md`: workspace and temp review, identical hash.
4. FieldOps `pilot-and-knowledge.md`: workspace, Codex scratch, Temp preview, identical hash.
5. `Projects-follow-up` nested clone duplicates `README.md` and `docs\SPEC.md`.
6. LangChain `AGENTS.md` and `CLAUDE.md` are identical.
7. GOLEM reading master: `D:\` and Codex `new-chat-14` match; two other GOLEM masters differ.

## Outdated FieldOps plans

Treat these as historical unless a later file or the current branch code supersedes them:

- `docs/saas-overhaul-plan.md` — Step 1 “DONE” overclaims isolation; Step 3 names migration `0016` for breaks, but `0016` is daily-report tenants; Step 4 still assumes Leaflet after the MapLibre migration.
- `docs/phase0.md`, `phase0-product.md`, `phase0-data.md`, `phase0-pwa.md`, `phase0-verification.md` — frozen at `4ac4cfe`.
- `docs/phase1.md` — still records successful local deletion.
- `docs/platform/current-state.md`, `capability-matrix.md`, `pilot-and-knowledge.md` — written against `3e7f05c` and still describe permanent deletion.
- `docs/platform/migration-roadmap.md` F01.1 section — still phrased as future work after `docs/platform/account-lifecycle.md` recorded a local implementation.
- `AGENTS.md` — still says Phase 0 is discovery only.
- `docs/handoff.md` — does not point at the platform docs.
- Predecessor `README_fixed.md` — older attendance product, not this PWA.
