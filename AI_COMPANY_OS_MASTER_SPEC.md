# AI Company OS — Master Product & Engineering Specification

> Version 1.0 | 17 December 2026 | Proposed implementation baseline
> Project: Customizable 2.5D Anime AI Office + Autonomous Business Operating System
> Audience: Owner, Claude Code, engineering agents and QA
> Normative words: MUST = required; SHOULD = recommended; MAY = optional.

## 0. Executive summary

สร้างเว็บแอปสำหรับบริหารบริษัทที่มี AI Agents เป็นพนักงานจริง โดยแยกสมอง ระบบดำเนินงาน และภาพตัวละครออกจากกัน ผู้ใช้เปิดออฟฟิศแบบเกม 2.5D มุม Isometric เห็นพนักงานเดิน ทำงาน ประชุม ส่งงาน และพักตามสถานะจริง สามารถตกแต่งห้อง ลากเฟอร์นิเจอร์ เพิ่มแผนก สร้าง Agent และลากรูปการ์ตูนที่เจนเองเข้าไปใช้เป็นตัวละครได้ทันที โดยไม่ต้องทำโมเดล 3D หรือ rig เอง

ธุรกิจแรกคือ TikTok Affiliate โดยใช้บัญชีเดิมที่เจ้าของแจ้งว่ามีผู้ติดตาม 1,003 คน (ยังไม่ได้ตรวจสอบบัญชีหรือสิทธิ์ Affiliate จริง) เจ้าของมอบหมายการตัดสินใจประจำวันให้ AI CEO และเป็น Human Executor เฉพาะงานที่ระบบทำไม่ได้หรือจำเป็นต้องได้รับการอนุมัติ ระบบต้องวัดรายได้และกำไรจริง ไม่ใช่คะแนนเกม และทำงานต่อได้แม้ปิดหน้าออฟฟิศ

Claude Code-first, provider-neutral: ใช้ Claude Code เพื่อพัฒนาและทดลองในบริบทที่ได้รับอนุญาต; Production automation ใช้ API/SDK หรือ runtime ที่มีสิทธิ์ตามเงื่อนไขผู้ให้บริการ ไม่สมมติว่า subscription เป็น API แบบไม่จำกัด ไม่ดึง OAuth token จาก client มาใช้แทน API key และไม่หลบ usage limit. ต้องมี capability probe และ provider policy check ก่อนเปิดการรันจริง

### 0.1 Assumptions and decisions

- Single owner / single active company ใน MVP; schema รองรับหลายบริษัทตั้งแต่แรก แต่ไม่เปิด multi-tenant SaaS สาธารณะ
- งบเริ่มต้น 3,000 THB เป็นข้อเสนอ ยังไม่ใช่วงเงินที่อนุมัติจริง; ค่า LLM เป้าหมาย 300–500 THB/เดือนเป็นสมมติฐาน ไม่ใช่ราคาอ้างอิงล่าสุด
- Agent templates เริ่มต้น 9 ตำแหน่ง; จำนวนพนักงานไม่ hardcode; concurrency เริ่มต้น 2 งาน AI (configurable)
- Full 3D environment + 2D characters เป็นค่าเริ่มต้น; รองรับ 3D avatar ในระยะถัดไป; กล้อง orthographic isometric พร้อม orbit แบบจำกัดมุมตาม preset
- Reference ของผู้ใช้คือออฟฟิศการ์ตูน chibi เส้นขอบเข้ม สีอบอุ่น retro cozy; ภาพ concept ที่สร้างในแชตเป็นภาพอ้างอิง ไม่ใช่ asset pack พร้อมใช้ และชื่อ AstraAI ที่ปรากฏไม่ใช่ชื่อแบรนด์ที่ยืนยันแล้ว
- ไม่รับประกันรายได้หรือการผ่านเกณฑ์ Affiliate; ข้อจำกัด API และเงื่อนไข Claude/TikTok ต้องตรวจสอบกับเอกสารปัจจุบันก่อน integration
- P0 = vertical slice ที่ใช้ได้จริง; P1 = customization/automation ที่ขยายได้; P2 = advanced; mock data ต้องติดป้าย DEMO เสมอ

## 1. Objectives / non-goals / success metrics

### Objectives
1. Owner ไม่ต้องคิดคอนเทนต์หรือวางแผนรายวัน; รับ human tasks ที่มีรายละเอียดพร้อมลงมือ
2. Agent ทำงานด้วย event-driven task execution, structured outputs, evidence, audit trails และ budget enforcement
3. Office เป็นหน้าต่างดูระบบจริงและปรับแต่งได้จาก UI โดยไม่แก้ source code
4. เปลี่ยนตัวละครและ runtime ของ Agent โดยไม่สูญเสีย memory, identity หรือประวัติงาน
5. นำเข้า PNG รูปเดียวแล้วเห็นตัวละครในฉากทันที พร้อม procedural animation แบบ fallback
6. ใช้ระบบเดียวกันรองรับ business modules อื่น เช่น Dropshipping หรือ Software Agency ในอนาคต

### Non-goals
- ไม่สร้างเกมเศรษฐกิจสมมติ, ระบบซื้อไอเทม, multiplayer, physics simulation ที่ไม่จำเป็น
- ไม่พยายามแปลงภาพตัวละครหรือเฟอร์นิเจอร์ทุกภาพเป็น 3D อัตโนมัติ
- ไม่รับประกันการ rig แขนขาจาก PNG รูปเดียว; ไม่บังคับ AI generation ทุกครั้งที่มี animation
- ไม่โพสต์หรือปักตะกร้าด้วยการ bypass CAPTCHA, anti-bot, authentication หรือข้อกำหนดแพลตฟอร์ม
- ไม่ให้ AI เปลี่ยนกฎการเงิน สิทธิ์ของตัวเอง หรือสร้าง runtime แบบไม่จำกัด

### KPI dictionary
| Metric | Definition |
|---|---|
| Net operating profit | settled commission − refunds/reversals ที่ยังไม่ได้หัก − verified operating costs; แยกภาษีและค่าแรงเจ้าของ |
| Cash balance | funded cash + cash receipts − cash payments; ไม่เท่ากับ accrued earnings |
| Human intervention rate | completed human tasks / completed business tasks; รายงานจำนวนครั้งและนาทีแยกด้วย |
| Automation completion rate | completed tasks without human assistance / eligible automated tasks |
| Cost per usable clip | allocated generation + render + research + LLM costs / approved clips |
| Agent success rate | accepted tasks / terminal tasks excluding cancelled |
| Time to first usable output | task created → QA accepted |
| Budget compliance | committed + actual costs ไม่เกิน approved cap |
| Office performance | 30 FPS ขั้นต่ำบน reference device ที่ระบุในการทดสอบ; เป้าหมาย 60 FPS desktop |

## 2. Roles, authority and business constitution

| Role | Allowed | Not allowed |
|---|---|---|
| Owner | funding, policy, credentials, approvals, stop/resume, all management | ไม่มีข้อจำกัดจาก agent; ทุก action สำคัญถูก audit |
| AI CEO | plan, delegate, choose products, recommend hiring, allocate within caps | change caps, grant own permissions, borrow, transfer money, override approvals |
| Department Lead | manage department tasks and approved tools | cross-company access, modify owner policy |
| Agent | execute assigned tasks using scoped tools | access arbitrary secrets, execute unapproved tools, recursive unlimited spawning |
| Human Executor | complete assigned manual tasks and attach evidence | ระบบไม่ถือว่าเสร็จจนตรวจสอบผล |
| Viewer (P2) | read-only scoped reports | mutations |

Business policy MUST be versioned and enforced by server-side policy engine, not prompt alone. Defaults: no debt; no extra funding; no fake reviews or fabricated firsthand product experience; no deceptive claims; external publish requires allowed capability and required approval; no new paid services without approval. Emergency stop stops new dispatch and requests cancellation of active jobs; already incurred costs remain and remote non-cancellable actions must be reconciled. Resume requires Owner action. CEO can propose policy revisions but cannot enact them.

## 3. Product navigation and UX

### 3.1 Live Office (default landing)
- Full-screen 3D scene, collapsible top KPI bar (cash, settled revenue, profit, running agents, human tasks, quota status), bottom toolbar, zoom/reset camera.
- Click character → Agent Inspector drawer: identity, department, actual state, current task, recent events, artifact links, costs, tool activity summaries, pause/request task (permissions apply).
- Click desk/room → occupants, activity, interaction points; meeting room shows agenda, messages and decision summary.
- Human Task Inbox accessible via badge/count; no fake notifications. Activity timeline supports filter/search. Distinguish simulated ambient actions from actual tool/LLM activity.
- WebSocket reconnect indicator; display last synced timestamp; offline view read-only or clearly marked stale.

### 3.2 Build Mode
- Toggle with save/discard draft; agent business execution continues independent of editing.
- Catalog sidebar, object search/filter, drag-to-scene, grid snap toggle, rotate, duplicate, delete, move, scale within bounds, material presets, inspector, undo/redo, room/department assignment.
- Preview collision and path connectivity before publishing; prevent deleting occupied workstation without reassigning it or confirming fallback.
- Layout revisions: draft → validate → publish atomically → live scene reload; optimistic version check to prevent lost edits.

### 3.3 Management Mode
| Navigation | Screens |
|---|---|
| Overview | KPI dashboard, daily P&L, activity, business goal |
| Employees | list, create/edit/duplicate, pause/resume/archive, inspector |
| Organization | departments, org chart, reporting line, role presets |
| Office Studio | layouts, rooms, workstations, builder, interaction editor |
| Character Studio | import, preview, animation mapping, avatar library |
| Asset Studio | asset upload, catalog, versions, licensing, material presets |
| AI Infrastructure | runtimes, providers, models, skills, tools, MCP, limits |
| Operations | task board, workflow templates, schedules, meetings, human inbox |
| Business | TikTok products, content, published posts, performance, decisions |
| Finance | budgets, usage, ledger, reconciliation, profit |
| Settings | policy, permissions, audit, emergency stop, timezone |

## 4. System architecture

```mermaid
flowchart TD
  UI[Next.js UI / R3F Office] --> API[NestJS API]
  API --> DB[(PostgreSQL)]
  API --> OUT[Transactional Outbox]
  OUT --> Q[Redis / BullMQ]
  Q --> W[Worker / Orchestrator]
  W --> P[Policy and Budget Gateway]
  P --> R[Runtime Adapters]
  P --> T[Tool Gateway]
  R --> L[Authorized Claude / API / Local]
  T --> EXT[Approved APIs / FFmpeg / scripts]
  W --> DB
  W --> S[(Object Storage)]
  OUT --> WS[Socket.IO Event Gateway]
  WS --> UI
  W --> H[Human Task Queue]
  H --> UI
```

### 4.1 Stack choices
- Web: Next.js, TypeScript, React, Tailwind, Zustand, Three.js + React Three Fiber + Drei; optional postprocessing; dynamic client-only scene to avoid SSR WebGL failures.
- API: NestJS, OpenAPI, typed DTO validation, Prisma or equivalent migrations (choose Prisma for baseline), PostgreSQL.
- Workers: separate Node.js processes, BullMQ + Redis, scheduler; sandboxed media/tool workers; Python optional only for local image processing/rembg or rigging.
- Storage: S3-compatible (local MinIO/dev, Cloudflare R2/prod), signed URLs, asset metadata in DB. No secrets in browser.
- Media: FFmpeg, Remotion templates, licensed TTS/audio assets. Render jobs separate from reasoning jobs.
- Observability: structured JSON logs, OpenTelemetry-compatible traces, metrics/Grafana optional, cost ledger.
- Deployment: Docker Compose on a suitable VPS or local Mac runner; resource measurements before sharing existing VPS with other projects. GPU/local models optional; browser renders graphics, not VPS.

### 4.2 Suggested monorepo
```text
ai-company-os/
  apps/web/                  # UI, management, office scene
  apps/api/                  # REST, auth, commands, read models, socket
  apps/worker/               # task execution, scheduler, outbox consumers
  apps/local-runner/         # optional owner-controlled runtime bridge
  packages/contracts/        # DTO, event schema, shared enums
  packages/company-core/     # domain state machine, policy, cost math
  packages/runtime/          # adapter interfaces and providers
  packages/tools/            # tool definitions and execution policies
  packages/office-engine/    # scene, navigation, sprite/animation system
  packages/business-tiktok/  # domain workflow and integration adapters
  packages/ui/               # design system
  assets/starter/            # licensed scene and avatar starter assets
  infra/compose/             # local and production config
  docs/                      # ADR, runbook, API, art guide
  tests/e2e/
  .claude/agents/            # development/runtime templates as appropriate
  CLAUDE.md
```
Use pnpm workspaces; pin dependencies via lockfile. Separate dev/mock from real provider credentials. No direct DB writes from frontend or arbitrary Agent shell. All mutations via service/policy gateway.

## 5. Domain data model

All tenant-scoped tables have company_id; server derives scope from auth. IDs UUID; timestamps UTC; display Asia/Bangkok. Money decimal or integer minor units with currency; never JS floating point for ledger. Store immutable versions for policy, prompt, asset and layout. JSONB for extensible configs with schemaVersion and validation, not unrestricted secret values. Foreign keys and company consistency enforced; soft archive agents/assets with historical references.

| Entity | Key fields / constraints |
|---|---|
| users | id, email, auth_subject, status |
| companies | id, owner_id, name, timezone, status, policy_version_id |
| memberships | company_id,user_id,role; unique pair |
| company_policies | version, caps, approval_rules, allowed_tools, limits, created_by |
| departments | company_id, name, lead_agent_id nullable, parent_id nullable, budget_id |
| agents | name, role, department_id, manager_agent_id, status, autonomy_mode, character_id nullable, runtime_config_id, workstation_id nullable, archived_at |
| agent_versions | agent_id, version, prompt, goals, model preference, memory scope, KPI; immutable |
| runtime_profiles | provider, adapter_type, model, credential_ref, quota_mode, max_turns, timeout, concurrency, capability_status |
| skills / skill_versions | name, instructions, output schema, tool requirements, version |
| agent_skills | agent_id,skill_version_id; unique |
| tools | key, input_schema, output_schema, risk, approval_class, cost_policy, adapter |
| agent_tool_grants | agent_id,tool_id,scope,expires_at,granted_by |
| offices / floors | company_id, name, dimensions, active_layout_id; floor elevation |
| layout_versions | office_id, version, scene_json, status, checksum, base_version |
| rooms | layout_id, floor_id, polygon, department_id, type |
| assets / asset_versions | type, source, license, object_key, mime, bytes, hash, dimensions, bounds, metadata, processing_status |
| scene_objects | layout_id, asset_version_id, transform, collision, material_overrides |
| interaction_points | scene_object_id, local_transform, kind, capacity, required_animation |
| workstations | office_id, stable_key, scene_object_id, interaction_point_id, assigned_agent_id; unique assignment MVP |
| characters | company_id, name, renderer_type, asset_version_id, scale, pivot, direction_mode, shadow_config |
| animation_clips | character_id, state, direction, source_asset, frame_rects, fps, loop, pivot_offsets |
| workflows / workflow_versions | business_module, name, steps/DAG, limits, approval policy |
| tasks | type, objective, assignee, state, priority, parent_id, workflow_run_id, input_ref, result_ref, deadline, attempt_count, idempotency_key |
| task_attempts | task_id, attempt_no, runtime_profile, start/end, lease, usage, exit_code, error_code |
| task_dependencies | task_id, depends_on_task_id; no cycles |
| artifacts | task_id, object_key, media_type, checksum, QA status, provenance |
| human_tasks | task_id, instructions, evidence_required, status, owner_response, approval_expires_at |
| meetings / messages | agenda, participants, task_refs, turn_count, summary, author, visibility |
| memories | scope, subject_id, content, source_ref, confidence, expiry, embedding optional |
| decisions | actor_id, rationale_summary, inputs, options, outcome, evidence_refs, policy_version |
| budgets | period, scope, cap_minor, currency, status |
| budget_reservations | budget_id, attempt_id, max_minor, status, expiry; unique attempt |
| usage_logs | provider, model, tokens nullable, calls, cost_minor nullable, estimate_flag, source |
| ledger_entries | event_id unique, account/category, amount_minor, currency, source_ref, settled_at, reversal_of |
| schedules | cron, timezone, enabled, next_run, catchup_policy, workflow_id |
| domain_events / outbox | event_id, company_id, seq, aggregate, type, payload, created_at, delivered_at |
| audit_logs | actor, action, target, outcome, correlation_id, redacted_diff, timestamp |
| business_accounts | provider, external_id, capability_status, credential_ref, consent status |
| products / product_snapshots | external_id, title, category, price, commission, availability, captured_at, source |
| content_items | product_id, concept, script_ref, render_ref, caption, disclosure, status, approval_ref |
| publication_records | content_id, external_post_id, product_anchor_id, state, evidence, posted_at |
| metric_snapshots | post_id, captured_at, views, clicks, orders, provisional_commission, settled_commission, source |

Critical indexes: tasks(company_id,state,priority,created_at); events(company_id,seq); snapshots(post_id,captured_at); unique idempotency per company; ledger source uniqueness; asset hash per company/version. Prevent manager cycles and cross-tenant references. Store avatar assignment separate from agent config so visual changes do not reset runtime or memory.

## 6. Agent management and organization

### 6.1 Agent creation form
Name, position, department, manager, description, avatar, workstation, objectives, KPI, prompt, runtime profile, model preference, skills, allowed tools, data scope, max turns, timeout, concurrency, per-task cap, daily/monthly cap, schedule, memory scope, autonomous/manual, approval rules. Validate runtime and tool capabilities before activation. Default new agents PAUSED until configuration passes validation. Duplicate copies config but not secrets, budget usage, historical memory, tasks or identity. Archive revokes new jobs and handles in-flight tasks via cancel/drain confirmation. Changing runtime applies to future attempts, not active attempts.

### 6.2 Starter team (editable templates)
| Agent | Main deliverable | Suggested runtime | Restrictions |
|---|---|---|---|
| CEO | daily plan, task allocation, decision log | reasoning provider | no direct spend/publish override |
| Market Researcher | trend evidence, audience analysis | research tools + LLM | sources required |
| Product Analyst | ranked candidate products | hybrid | fresh commission/stock evidence |
| Creative Director | briefs, content angles | LLM | no false claims |
| Scriptwriter | hook, body, CTA, disclosure | LLM | structured output |
| Video Producer | approved render artifact | FFmpeg/Remotion + optional AI | cost reservation |
| Publisher | publish package / human task | hybrid/script | platform capability + approval |
| Data Analyst | metrics, experiment analysis | SQL/code + LLM summary | read-only |
| Finance & QA | cost checks and content quality | code + optional LLM | cannot grant own permissions |

Separate QA and Finance into two agents when needed; system policies are deterministic even if one agent handles both. CEO can propose hire/transfer/train; owner approval required if new permissions, budget or provider access changes. Hiring inside explicitly preapproved scope may auto-create a paused draft. Training means versioned skill/prompt/knowledge changes, not weight fine-tuning. Role names are UI metaphors, no fictional salary charges.

### 6.3 Agent lifecycle
`DRAFT → ACTIVE ↔ PAUSED → ARCHIVED`; status of execution is separate (`IDLE`, `QUEUED`, `RUNNING`, `WAITING_HUMAN`, `WAITING_QUOTA`, `ERROR`). An agent may have multiple tasks if configured; office presents highest-priority activity with active count. Archive is reversible only through owner restore flow with validation. Department deletion requires moving members/tasks or archiving department. Prevent recursive manager tree.

## 7. Runtime gateway and Claude integration

```ts
interface RuntimeAdapter {
  capabilities(): Promise<RuntimeCapabilities>;
  health(): Promise<RuntimeHealth>;
  execute(req: RunRequest, sink: RunEventSink, signal: AbortSignal): Promise<RunResult>;
}
// RunRequest: companyId, agentVersionId, taskId, attemptId,
// objective, boundedContext, tools, maxTurns, timeoutMs, costReservationId
// RunResult: status, structuredOutput, artifactRefs, usage?, errorCode?
```

Adapters: `mock` (default dev), `claude_code_local` (owner-controlled, only supported authorized flows), `anthropic_api`/authorized Agent SDK, `openai_api`, `local_model` (optional), `script_worker`. Runtime profile has declared capabilities (structured output, tool use, streaming, usage reports, cancellation, context size). Never silently downgrade to a provider with new cost or data-sharing implications.

### 7.1 Claude Code-first implementation strategy
- Use existing subscription in its supported Claude Code interface for development and permitted personal interactive experiments. Do not assume unattended commercial multi-agent backend is permitted or included. Verify plan terms and supported auth modes before implementing runner; leave disabled if unclear.
- Optional local runner installed by owner on their Mac/authorized machine; outbound authenticated connection, short-lived task leases, no exposed remote shell. CLI subprocess invocation with argument array (no shell interpolation), restricted working directory, allowlisted tools, validated output. Test installed CLI help/version before using flags. Never use blanket permission bypass.
- Local runner offline → task `WAITING_RUNTIME`; quota reached → `WAITING_QUOTA` with cooldown/provider reset info if known. Do not loop retries, rotate accounts, or scrape tokens. Subscription usage often cannot be expressed in exact THB/token; record observed calls, quota status and provider-reported usage if available; mark unknown costs explicitly.
- Production adapter uses official API key/SDK where permitted, stored encrypted or secret manager. All provider calls gated by approval and caps. No hidden switch to paid API on quota error.
- Claude Code subagents/teams may be used for bounded tasks, but company-level orchestration remains application-owned; no dependence on provider-specific meeting/team feature. Verify current docs and versions before activation.

### 7.2 Token optimization
Bound context by task; retrieve relevant memory only; summary of completed tasks rather than full chat; deterministic SQL/math/format validation; cache exact repeated inputs only when safe and versioned; cheap model for classification, strong model for difficult decisions; limit meeting rounds, tool calls, retries, output size. Example baseline 2 concurrent reasoning jobs, 5–10 turns per task, max 2 transient retries, max 1 QA rewrite cycle before human/CEO review (configurable). Use provider-native caching/batch only if supported. No token cost for game animation or CRUD.

### 7.3 Cost accounting
`estimated_max = input_cap * input_rate + output_cap * output_rate + bounded_tool_costs` (normalize per million tokens; rates from versioned provider price table, FX timestamp). Reserve before dispatch atomically across company/department/agent caps. Settle with actual provider usage and release remainder; unknown cost stays unresolved/estimated, not zero. Periodic reconciliation with provider bills. If no reliable maximum, require explicit bounded approval or block. Subscription fee as separate fixed cost; don't double count assumed token costs.

## 8. Task orchestration, memory and meetings

### 8.1 Task contract
```json
{
  "type": "product.research",
  "objective": "Find evidence-backed products for the existing channel",
  "assigneeRole": "Product Analyst",
  "inputRefs": ["artifact:channel-audit"],
  "acceptanceCriteria": ["source URL or authorized export", "captured timestamp", "commission and availability"],
  "outputSchema": "product-candidates.v1",
  "priority": 50,
  "maxAttempts": 3,
  "requiresApproval": false,
  "idempotencyKey": "daily-research:2026-12-17"
}
```
State machine: `CREATED → QUEUED → RUNNING → SUCCEEDED/FAILED`; additional `BLOCKED_DEPENDENCY`, `WAITING_HUMAN`, `WAITING_QUOTA`, `WAITING_RUNTIME`, `WAITING_APPROVAL`, `CANCEL_REQUESTED`, `CANCELLED`. Only legal transitions via transactional domain commands. `SUCCEEDED` requires schema validation and accepted output/QA if configured. Dependencies release only on success or explicit fallback. Task graph acyclic; max depth and fan-out; child task budgets inherited. Lease heartbeat; expired jobs retried only if operation safe. External side effect unknown → reconcile, never blindly retry publish.

### 8.2 Workflow engine
Versioned DAG with step templates, role resolver, required inputs, tool grants, timeouts, budget estimates, approval gates, failure handlers. Scheduler creates deterministic occurrence IDs; timezone Asia/Bangkok; no duplicate runs during restart; missed-run policy skip or one catch-up. Queue job payload references DB IDs, not secrets. Outbox written in same DB transaction as state; at-least-once delivery with idempotent consumers. Redis is transport, DB is source of truth. Worker crash recovery, dead-letter queue, operator retry with reason.

### 8.3 Business memory and communication
Scopes company/department/agent/task; memory entry records source, author, timestamp, confidence, retention and sensitivity. Explicit fact vs hypothesis distinction. Retrieval filters tenant and grants; never store credentials. Summarize accepted outcomes; preserve provenance; allow owner correction/disable. Agent-to-agent communication via structured message with objective, artifact refs, action requested, due date; no endless LLM conversations. Meetings: agenda + participants + max rounds/turns + budget; collect independent inputs, synthesize decision, record dissent and next actions; terminate when limit reached. UI shows summaries/tool activity, not hidden model chain-of-thought.

### 8.4 Human Task Inbox
Fields: title, why human required, exact steps, destination link (trusted verified URL), prepared files, caption, product SKU/link, approval scope, due date, required evidence, risk, estimated time, status. Owner can approve/reject/request changes/mark performed + evidence. External result verified by authorized API or evidence/manual reconciliation. Approval binds action payload hash + expiration; changes invalidate approval. Batch approvals only if platform allows; per-post consent when required. Human task completion emits event and resumes dependent workflow. Never request password/OTP in chat or task form.

## 9. Event contracts and realtime

```json
{
  "eventId": "uuid", "schemaVersion": 1, "companyId": "uuid",
  "seq": 42, "type": "task.started", "occurredAt": "2026-12-17T02:00:00Z",
  "aggregateType": "task", "aggregateId": "uuid", "correlationId": "uuid",
  "payload": {"agentId": "uuid", "taskId": "uuid", "activity": "research"}
}
```
Socket authenticated and company-scoped. Initial snapshot includes `lastSeq`; replay after reconnect or refetch if gap; dedupe by eventId; ignore older state version. Never send credentials, raw prompts containing secrets, or private provider traces to unprivileged clients. Throttle cosmetic movement updates; movement can be client-local interpolation. Events: agent.created/updated/paused, task.queued/started/completed/failed, runtime.thinking/tool_started/tool_finished/quota_blocked, meeting.started/ended, message.sent, human.required/resolved, budget.warning/blocked, ledger.settled, office.layout_published, character.updated. Actual execution state persisted; animations derived, not authority for task state.

## 10. 2.5D Office visual design and rendering

### 10.1 Art direction (mandatory)
Reference: user-provided screenshot of retro anime office, chibi flat characters, thick dark-brown outlines, warm cream desks, muted teal trim, coral chairs, warm shaded floors, softly lit walls and retro computer props. The generated office concept is a secondary reference for zoning and atmosphere. Aim for original assets, not a recreation of copyrighted game characters or exact layout. Do not use generic photorealistic PBR or default grey cubes as final assets.

- Environment: modular full 3D geometry, stylized proportions, readable silhouettes, hand-painted/toon materials, limited color ramps, subtle contact shadows, dark outlines with consistent thickness. No excessive bloom or realistic metallic reflections.
- Characters: user-imported flat 2D chibi art by default; visible in 3D space with occlusion, ground contact shadow and feet anchor. No mandatory hairstyle/clothing creator; support arbitrary humanoid, animal, robot or mascot shapes.
- Suggested art tokens: warm cream `#EAD5AE`, muted teal `#487F76`, coral `#BD746C`, deep outline `#3F303E`, floor `#C2A38C`, warm light `#FFE3AE`. These are proposed, editable presets, not exact extracted colors.
- Orthographic camera, initial yaw 45°, elevation approximately 35°–45°, zoom constrained; orbit in increments or free orbit toggle. Default to hero angle matching ref; full rotation optional with limitation that single-view sprites remain flat. Pan, zoom, reset, focus selected agent, optional wall cutaway when view obstructed.
- Use toon shading for environment, unlit or lightly tinted material for sprites to preserve original artwork. Outline for 3D meshes via optimized inverted hull or screen-space technique, select per performance. Avoid double outlines on imported 2D art.
- Reference composition: central shared workstation cluster, CEO station, collaboration/meeting space, research and production desks, utility server area, coffee corner, Owner interaction point. Default compact room with enough walkable space, expand through layout builder.

### 10.2 Coordinate conventions
Right-handed Three.js world, Y up, X/Z floor; 1 world unit = 1 meter; default tile 0.5m or 1m, selectable snap. Store transform position `[x,y,z]`, quaternion rotation `[x,y,z,w]`, scale `[x,y,z]` and floor ID. UI rotation in degrees; persist quaternion. Sprite height in world units; base pivot at feet (normalized x=0.5, y=0 bottom convention), define offsets per frame. Asset units normalized upon import; no negative geometry scales except controlled sprite flip. Floor elevation separate from local transforms.

### 10.3 Rendering architecture
`OfficeScene` loads active layout; `EnvironmentRenderer` resolves versioned assets/materials; `CharacterRenderer` chooses sprite/animated texture/3D adapter; `NavigationService` returns paths; `AnimationController` maps state to clips; `InteractionController` acquires reservations; `CameraController` handles controls; `SelectionController` raycasts and displays inspector; `SceneEditor` separate edit state. Use `useFrame` for transforms, not React state updates per animation frame. Dispose textures/geometries on removal; share materials and textures by versioned cache keys; use instancing for repeated furniture where possible. Lazy load models, use compressed textures in later phase. Static scene and ambient motion never call LLM.

### 10.4 Navigation and collision
MVP grid-based A* on each floor using furniture footprints and walkable cells; Recast/navmesh optional for irregular shapes later. Separate visual mesh and collision bounds. Occupancy/collision at approach points; reserve seats, avoid deadlocks with lease timeout. Smooth/interpolate path in browser; no agent shell calls. If no valid path, show blocked animation and fallback standing location; do not block business task on cosmetic failure. Validate exits and routes from spawn to required workstations before publishing layout. Rebuild navigation after layout revision; relocate characters at safe points if old path invalid. Multi-floor elevator/stairs P2.

### 10.5 Interaction points
Each furniture asset can declare points in local transform: `APPROACH`, `SIT`, `WORK`, `TALK`, `READ`, `REST`, `EXIT`, `STAND`, `OWNER_REQUEST`. Each has capacity, orientation, allowed poses, occupancy ID and optional linked approach/exit. Editor displays gizmos, permits move/rotate, tests reachability and preview with selected character. Sitting requires a compatible sitting asset or fallback; do not promise actual bending of legs from single PNG. Rendering occlusion uses 3D depth testing, alpha cutoff for sprite cutouts; test depth-writing/transparency artifacts around hair and edges. For 2D behind desks, use position/height and optional per-pose clipping mask; do not draw sprite always on top.

### 10.6 Animation mapping
| Business event / state | Office behavior | Fallback |
|---|---|---|
| IDLE | breathing / coffee / lounge | gentle bob |
| task.assigned / queued | walk toward workstation if available | standing with queued icon |
| runtime.thinking | thinking pose, thought icon | tilt + icon |
| runtime.tool_started | work/typing/research pose | bob + work icon |
| meeting.started | gather at seats, show agenda | stand near meeting point |
| message.sent | optional walk/delivery after event | message bubble |
| WAITING_HUMAN | walk to Owner station; task badge | badge at current spot |
| WAITING_QUOTA / RUNTIME | rest and quota/offline status | idle with warning |
| task.completed | short celebration | squash/jump |
| task.failed | error pose, visible state | warning icon |
| ledger.settled (positive receipt) | optional celebration once/event | notification |

Priority: emergency/critical > waiting human/error > active task > meeting if assigned > ambient. Real state labels always reflect business state even while walk animation transitions. Animation events cannot trigger paid tool calls or create business tasks. Ambient random actions are local, marked decorative; no fake meeting or revenue. Reduced motion mode and pause animations.

## 11. Universal Character Studio (core differentiator)

### 11.1 UX: one-image import
1. Owner drags PNG/WebP/JPG into Character Studio or scene import zone.
2. Validate magic bytes, size, dimensions and decode; show preview. Transparent PNG/WebP skip background removal. For opaque image offer local background removal, manual background retention/trim, or request transparent source. Local model may fail; preserve original and allow correction. No external AI call without explicit cost/provider consent.
3. Auto-trim transparent bounds, normalize canvas, suggest foot pivot from lowest visible pixels, set default height and ground shadow. Manual crop/pivot/scale controls and checkerboard preview.
4. Choose default billboard mode (Y-axis camera-facing), optional fixed facing or directional sprite set; preview at multiple camera angles and next to desk.
5. Generate procedural idle/walk/work/think/celebrate presets using transform animation only. Label clearly as basic whole-image motion, not articulated animation.
6. Save avatar to library, assign to existing/new agent, or replace avatar. Assignment updates live scene via event and does not affect tasks, memory, role or runtime.

Acceptance: import a transparent full-body PNG, assign to an agent, see it standing at correct ground level, walking with bob animation and occluded by furniture; no Blender, no external AI call, no source change. User can upload new image and replace within same agent identity.

### 11.2 Supported formats and priorities
| Format | Behavior | Priority |
|---|---|---|
| PNG / static WebP | alpha cutout sprite + procedural motion | P0 |
| JPG | background removal optional + static sprite | P0 |
| GIF | decode frames, timing, loop, preserve disposal/alpha where supported | P1 |
| Sprite sheet PNG/WebP | row/column or explicit rectangle metadata, FPS editor | P1 |
| Animated WebP | decode supported frames or transcode locally | P1 |
| ZIP character pack | validate manifest, file references and all media | P1 |
| GLB/GLTF | optional actual 3D avatar adapter with clip mapping | P2 |
| Spine/Live2D | licensed integration if needed | P2 |
| Automatic skeletal rig | experimental local model; human correction and fallback | P2 |

P0 prioritizes the one-image workflow; prior brainstorming included GIF/sprite sheet in P0, moved to P1 here to keep first vertical slice small. No loss of long-term scope. GIF must use decoded frame updates/canvas texture or atlas, not assume static TextureLoader animates GIF.

### 11.3 Animation editor
Per state: choose procedural preset, single pose, frame sequence or animated source. Preview loop, duration, FPS, speed, direction, frame order, anchor, offsets, scale, alpha threshold and transition duration. Sprite slicer supports fixed grid, padding/margin, explicit rects, manual selection; validate frames within image bounds. Align feet across frames to prevent jump/flicker; allow manual correction. Directional sets front/back/left/right or 8 directions; mirrored left/right only with explicit option (asymmetric outfits/text may be wrong). If direction missing, fallback camera-facing. Sitting/typing special pose optional; fallback standing/bob never pretend full articulated motion. Preserve aspect ratio; no texture stretching. Limit frame count and decoded memory per asset; atlas or lazy frames for large sets.

### 11.4 Character pack manifest v1 example
```json
{
  "schemaVersion": 1,
  "name": "Mochi Researcher",
  "renderer": "sprite2d",
  "defaultImage": "front.png",
  "heightMeters": 1.25,
  "pivot": {"x": 0.5, "y": 0.0},
  "directionMode": "billboard-y",
  "license": {"type": "owner-created", "source": "owner-provided"},
  "poses": {"front": "front.png", "sitting": "sit.png"},
  "animations": {
    "idle": {"type": "procedural", "preset": "breathe", "loop": true},
    "walk": {"type": "sheet", "file": "walk.png", "columns": 4, "rows": 2, "frameCount": 8, "fps": 10, "loop": true},
    "working": {"type": "pose", "file": "sit.png", "preset": "work-bob"},
    "success": {"type": "procedural", "preset": "celebrate", "loop": false}
  }
}
```
Manifest optional for single PNG import; system generates default. ZIP reject absolute paths, `../`, symlinks, excessive expansion ratio, duplicate names, unrecognized executable content, nested archives; verify all references exist. Import atomic: pending → validated → ready or rejected; clean partial objects; original files immutable. Asset can be cloned; changing a shared character offers update all assignments vs create new variant.

### 11.5 Art generation prompt templates (owner can copy)
**Single avatar:** `Original full-body 2D chibi anime office employee, [role/personality/outfit], three-quarter front view, standing neutral pose, both feet fully visible, clear silhouette, bold dark brown outlines, warm muted retro palette, cel shading, transparent background, centered with even padding, no text, no props obstructing body, no floor shadow, consistent game sprite proportions.`

**Pose pack:** `Use supplied character as exact visual reference; preserve hairstyle, outfit, colors, proportions and accessories. Generate one full-body [front/side/back/sitting/typing] pose, transparent background, same canvas and scale, consistent line width, no unrelated objects.`

**Sprite sheet:** `Create a [4 columns × 2 rows] equally sized sprite sheet of the same original character performing a seamless walk cycle, eight ordered frames, each full body inside its cell, identical proportions, consistent ground baseline, no labels, no cell borders, transparent background.`

Generation quality is not deterministic; allow manual cropping and correction. Do not require owner to regenerate for P0; single image works with simpler motion. Licensing metadata required for external assets; generated image rights depend on source terms.

## 12. Asset Studio and Office Builder implementation

### 12.1 Asset schema
Asset type `FURNITURE`, `STRUCTURE`, `DECORATION_2D`, `DECORATION_3D`, `CHARACTER`, `ANIMATION`, `TEXTURE`, `ROOM_PRESET`. Metadata: version, original file, processed file, preview thumbnail, author/source/license, attribution, dimensions, pivot, collision footprint, material slots, default scale, allowed transforms, interaction points, compatible clips. GLB preferred self-contained; external GLTF dependencies P1 with validated package only. Prevent external URI fetches from uploaded files; reject scripts and unexpected extensions. No arbitrary SVG execution (sanitize or disallow). Owner can replace asset via version; existing layouts stay pinned until explicitly upgraded. Delete only unreferenced assets; archive otherwise.

### 12.2 Builder commands
`ADD_OBJECT`, `MOVE_OBJECT`, `ROTATE_OBJECT`, `SCALE_OBJECT`, `DUPLICATE_OBJECT`, `REMOVE_OBJECT`, `SET_MATERIAL`, `SET_ROOM`, `SET_INTERACTION_POINT`, `ASSIGN_WORKSTATION`, `CHANGE_FLOOR`, `SET_LIGHT_PRESET`. Store local command/inverse for undo/redo; draft autosave debounced; optimistic version check. Layout is data, never executable JS. Server validates all transforms finite, allowed bounds, references and floor collisions; overlap rules configurable for decorations. Save draft even if invalid; publish only validated. Provide starter room template, reset to template with confirmation, export/import layout JSON without secrets. If asset missing, placeholder with explicit warning; never silently drop asset or agent.

### 12.3 MVP vs expansion
P0: starter scene, move/rotate/add/delete furniture, grid snap, upload GLB/static 2D props, assign desks, save/publish/reload, basic undo/redo and collision. P1: room walls, custom interaction editor, material/lighting presets, ZIP packs, layout presets, department zones, advanced validation. P2: multi-floor, wall cutaway automation, advanced physics, asset marketplace, visual effect editor. Building office never consumes LLM unless explicit generate-art job.

## 13. Business module architecture and TikTok Affiliate

Business module interface: manifest, required capabilities, workflows, artifact schemas, metrics adapters, human fallback instructions, policy constraints. No direct dependencies on office scene. First module `tiktok_affiliate`; future modules `dropshipping`, `software_agency` not implemented in MVP.

### 13.1 Account onboarding and capability gate
- Owner links existing account or records manual account metadata. Verify account identity, creator eligibility, current platform terms, region, affiliate access and permitted API scopes using official documentation/account interface at implementation time. User-stated follower count 1,003 is initial context only; don't assume eligibility.
- Capabilities per account: `PROFILE_READ`, `ANALYTICS_READ`, `PRODUCT_DISCOVERY`, `COMMISSION_READ`, `VIDEO_UPLOAD`, `PUBLIC_POST`, `PRODUCT_ANCHOR`, `ORDER_METRICS`. State `UNKNOWN/VERIFIED/UNAVAILABLE/REVOKED`; unknown treated as unavailable for mutations. Persist verification source/date. Never infer product-anchor permission from generic posting API.
- If capability missing, create human task for owner with clear steps; support CSV export/manual metrics import and screenshots as evidence. No automated credential scraping, browser stealth, anti-bot bypass or unauthorized data extraction. Verify whether official direct posting approval is available for this use case; if not use owner publication.

### 13.2 End-to-end first workflow
| Step | Responsible | Output / acceptance |
|---|---|---|
| 1. Channel audit | Research + Analyst | last accessible post metrics, audience, current niche, strengths, source/timestamp; distinguish unknowns |
| 2. Strategy | CEO | niche hypothesis, audience fit, content formats, budget allocation, experiments |
| 3. Product discovery | Researcher | candidate list with verified title/link, price, availability, commission, seller and time |
| 4. Product screening | Analyst + QA | risk, brand fit, expected commission, evidence, usage rights; reject restricted/unsupported claims |
| 5. Creative brief | Creative | hook, angle, target viewer, shot list, CTA, disclosure, source material |
| 6. Script | Writer | structured voiceover, subtitles, timestamps, visual cues, claim sources |
| 7. Production | Producer | MP4, cover, subtitle file, caption, product link/SKU, disclosure and asset attribution |
| 8. QA | QA | approve/reject with specific issues, capped rework; validate no false testimonial |
| 9. Publish | Publisher/Owner | confirmed upload, product anchor and external post ID; if not possible human task |
| 10. Measure | Analyst | metric snapshots at defined cadence; source, pending vs settled commission |
| 11. Review | CEO + Finance | costs, conversion hypotheses, next experiment, stop/continue with evidence |

Do not delete or rename existing channel/content without explicit owner approval. Recommend a channel-audience-compatible niche after audit; do not assume old niche or force generic products. Initial goal: one complete content package through QA and human publish flow before scaling. Sample experiment cadence 1–2 posts/day only after eligibility, owner approval and production capacity. No guarantee of reach or conversion.

### 13.3 Product ranking
Use transparent configurable weighted score: audience relevance (30%), commission potential (20%), evidence/asset availability (20%), content feasibility (15%), seller/availability confidence (15%). Proposed weights adjustable; hard disqualifiers separate from score. Missing values reduce confidence; no invented commission or stock. Require fresh data before publishing. Expected profit calculation: views × click rate × purchase conversion × settled commission per sale − allocated cost; scenario ranges, not forecast. Use actual post/order data once available; account for cancellation and settlement delay.

### 13.4 Content production requirements
- Templates: 9:16 vertical, configurable 1080×1920 default, readable subtitles safe zones, licensed footage/music/voice, accurate product imagery and specifications. Render with FFmpeg/Remotion; no need for generated video if stills/motion graphics sufficient.
- Output package manifest: asset files, duration, codec, resolution, caption, hashtag suggestions, product ID/link, claims/evidence, affiliate/AI disclosure flags, QA record and checksum. Platform limits and disclosure rules checked against current docs before publish.
- QA deterministic checks: readable file, duration/size limits, required caption/product links, policy and claim checklist, no missing assets, no unlicensed media, no misleading review or fabricated product use. Subjective QA via bounded agent review; owner approval when required. Use generated characters only when they do not misrepresent real product use.
- Publisher idempotency key per approved package/account; store attempt state before external call; on ambiguous response reconcile with platform or owner rather than double posting. Revoked auth stops mutations and opens human task.

### 13.5 Analytics and financial reporting
Snapshots at configurable intervals e.g. 24h/72h/7d/28d; use permitted source, record missing metrics null not zero; dedupe by source/post/timestamp. CTR = clicks/views when denominator available; conversion = orders/clicks; report raw counts alongside rates; attribution caveats. Commission pending/confirmed/settled/reversed separate; use ledger entries and reconciliation. Daily report: date/time, posts produced/published, views/clicks/orders, actual costs, pending/settled revenue, net result, human tasks, blockers, next experiments. Daily scheduling only via deployed scheduler, not a promise from chat. Stop rules: approved cost cap reached, policy violation, missing critical evidence, repeated provider failures, or owner stop. Scaling requires evidence and approved budget.

## 14. API contracts (REST v1)

All routes authenticated except health; use `/v1/companies/:companyId` prefix for scoped resources. Typed DTO, schema validation, pagination cursor, consistent error shape `{code,message,correlationId,details?}`. Idempotency-Key for side-effecting commands; optimistic version (`If-Match` or body version) for edits. Never serialize credential values.

| Method/path (relative) | Purpose |
|---|---|
| GET /overview | business + agent summary, lastSeq |
| GET/POST /agents | list/create |
| GET/PATCH /agents/:id | detail/edit |
| POST /agents/:id/{activate,pause,resume,archive,duplicate} | lifecycle commands |
| PUT /agents/:id/character | replace assignment |
| PUT /agents/:id/workstation | assign or clear |
| GET/POST /departments | organization |
| PATCH /departments/:id | change hierarchy/config |
| GET/POST /runtime-profiles | runtime config |
| POST /runtime-profiles/:id/test | capability/health probe |
| GET/POST /skills | versioned skills |
| GET /tools; PUT /agents/:id/tool-grants | registry and grants |
| GET/POST /tasks | list/create scoped work |
| GET /tasks/:id | attempt history, artifacts, state |
| POST /tasks/:id/{cancel,retry} | controlled state commands |
| GET /human-tasks | inbox |
| POST /human-tasks/:id/{approve,reject,complete} | scoped action/evidence |
| GET/POST /workflows | versioned workflow definitions |
| POST /workflows/:id/run | start with idempotency |
| GET/POST /schedules | cron configuration |
| GET/POST /assets | list/start upload |
| POST /assets/:id/finalize | validate processed file |
| GET/POST /characters | list/create avatar |
| PATCH /characters/:id | settings, clips, new revision |
| POST /characters/import | initiate image/pack import |
| GET /offices/:id/scene | active scene + revision |
| POST /offices/:id/layouts | create draft |
| PATCH /layouts/:id | save draft |
| POST /layouts/:id/validate | validation errors and warnings |
| POST /layouts/:id/publish | atomic switch active revision |
| GET /finance/{budgets,usage,ledger,summary} | financial read models |
| POST /budgets | owner cap approval |
| GET /events?afterSeq= | reconnect/replay |
| GET /audit | audit filtered by actor/time |
| POST /control/{stop,resume} | owner emergency commands |
| GET/POST /business/accounts | onboarding metadata |
| POST /business/accounts/:id/verify | capability update |
| GET/POST /business/products | candidate records |
| GET/POST /business/content | content packages |
| POST /business/content/:id/submit | QA/publish workflow |
| POST /business/metrics/import | authorized metrics/manual import |

HTTP errors: 400 invalid input, 401 unauthenticated, 403 unauthorized/policy, 404 scoped resource absent, 409 conflict/idempotency, 422 domain validation, 429 quota/rate, 503 runtime unavailable. Async endpoints return 202 and job/task ID. Socket topic `company:{id}` authenticated; event schema in contracts package. Media uploads presigned and scoped by MIME/size; verify file after upload, scan/decode in sandbox before READY.

## 15. Security, reliability and cost controls

- Owner authentication (OIDC or secure password/session implementation), CSRF where cookie auth, HTTP-only secure cookies, TLS, rate limits, secret encryption and key rotation. Local development uses separate mock credentials. No passwords, OTP or tokens in prompt, logs, DB plaintext, frontend bundle or artifacts.
- Tool gateway checks actor, company, action, target, input schema, policy version, budget, approval and runtime capability on every call. Least privilege, time-limited grants, allowlisted outbound hosts. Network/terminal jobs sandboxed with resource limits, isolated working directory and restricted filesystem. No privileged Docker socket or arbitrary shell from agent output. Validate path traversal, symlinks, command injection, SSRF, XSS, malicious GLTF/ZIP/image content; external source content is untrusted and cannot change instructions or permissions.
- Paid actions reserve costs; concurrent requests atomic; hard block if budget insufficient, unknown max cost, stop flag or policy mismatch. Provider retries bounded with exponential backoff and jitter. Costs in THB ledger with currency/rate metadata; reconcile actual provider charges. Alerts at proposed 70/90/100% budget.
- Emergency stop enforced server-side before dispatch and every tool action; queue pause + cancellation request; UI accurately reports stopping vs stopped; reconcile active side effects and releases. Owner explicit resume with reason; no automatic resume after cap breach.
- Audit append-only for permissions, prompts, budget, external publishing, asset/version changes, human decisions, stop/resume. Correlation IDs across workflow, runtime, tools and events. Redact personal/sensitive data. Retention configurable; backup encrypted; restore test before real operation.
- Reliability: transactional outbox; idempotent state transitions; lease expiry and cancellation; dead-letter queue; no duplicate publish/ledger on retry; restart recovery. API health/readiness; worker heartbeat; socket reconnect. Target RPO 24h/RTO 4h for MVP proposed, test and revise. Daily backup DB and object manifest; object versioning or backup strategy for important assets.
- Accessibility: keyboard-accessible management forms, non-3D task list equivalent, reduced motion, contrast and readable labels; responsive desktop-first UI with mobile list views. WebGL unavailable → management remains accessible; no fake running state.

## 16. Performance budgets and QA strategy

Proposed desktop reference: owner Mac browser (record actual hardware/browser version when testing). Baseline scene 1 floor, 9 agents, 50–100 objects. Target initial 3D asset payload <= 15 MB compressed, first interactive <= 5s on recorded connection, 30 FPS minimum/60 target, memory stable after repeated import/scene changes. These are test targets not measured results. Cap textures (default <= 2048px, downsample preview), decoded GIF memory, object/character count via config, lazy load and LOD/instancing where needed. Never let Office UI determine worker health; business engine can execute headless. API p95 < 500ms for common non-AI CRUD under single-owner baseline; asynchronous for processing jobs. Measure before tuning.

### 16.1 Test matrix
| ID | Test | Pass criteria |
|---|---|---|
| T01 | Create agent | new agent persists, appears in org and scene after activation, no redeploy |
| T02 | Replace avatar | same agent ID/task/memory/runtime, new image visible after event/reload |
| T03 | Import transparent PNG | preview, pivot, scale, basic animation, no paid calls |
| T04 | Opaque image import | local removal or explicit fallback; original retained |
| T05 | Furniture occlusion | sprite behind desk correctly hidden; no always-on-top glitch |
| T06 | Layout editing | add/move/rotate/delete/save/undo, persist after reload, invalid paths flagged |
| T07 | Navigation | agent avoids blocked cells, reserves seat, graceful fallback if no path |
| T08 | Runtime mock | task output schema validated, events reflect real state, cost=mock only |
| T09 | Runtime offline/quota | wait state, no unauthorized API fallback or repeated billing |
| T10 | Budget concurrency | concurrent reservations cannot exceed approved cap |
| T11 | Tool permissions | ungranted tool or cross-company access denied before execution |
| T12 | Human approval | exact payload hash, rejection/expiry stops action, evidence resumes workflow |
| T13 | Idempotent workflow | restart/retry creates no duplicate scheduled task or external post |
| T14 | Cancel/stop | no new work after stop, running attempts cancellation/reconciliation visible |
| T15 | Socket reconnect | missed events replayed/deduped, state matches DB |
| T16 | Provider usage | actual vs estimate vs unknown distinguished; ledger not double-counted |
| T17 | TikTok manual flow | QA accepted clip package → owner steps → evidence → metrics import |
| T18 | Invalid file | oversized/malformed image, ZIP traversal, GLTF external refs rejected |
| T19 | Policy injection | retrieved webpage/tool output cannot grant privileges or execute arbitrary command |
| T20 | Scene unavailable | management and task execution remain functional without WebGL |
| T21 | Backup restore | restore DB/assets with matching versions and tasks, no duplicate effects |
| T22 | Finance reconciliation | pending/settled/reversed and cash correctly distinguished |
| T23 | Animation fallback | missing sitting/walk clip uses documented fallback, not crash |
| T24 | Archive agent | new dispatch blocked, existing tasks handled, history retained |
| T25 | Browser load | frame rate and memory targets tested on named reference device |

Testing layers: unit tests for domain policy/money/state/mapping; integration with real test PostgreSQL/Redis and mock providers; contract schema tests; Playwright E2E; visual screenshots at fixed camera; failure injection for crash, timeout, quota, duplicate events; manual art QA. No real paid or external publishing calls in CI. Test fixtures visibly labeled DEMO. Definition of done per feature: tests, docs, migration, error states, permission checks, logs, screenshots if UI, no regression.

## 17. Roadmap and engineering work packages

### Milestone A — Foundation and dry-run core (P0)
- A1 initialize monorepo, lint/typecheck/test, compose DB/Redis/storage, env examples, CI.
- A2 auth/company scope, policy version, audit, seed owner and editable agents.
- A3 agent/dept CRUD, skills/tools registry, runtime profiles and mock adapter.
- A4 task state machine, queue/outbox, scheduler, events and reconnect.
- A5 budget reservations, human approvals, emergency stop, minimal management screens.
- Exit: create agent, execute mock task, observe status, prevent overspend, stop/resume. No paid integration.

### Milestone B — First playable 2.5D office (P0)
- B1 starter 3D room with toon art direction, camera and selection; original/appropriately licensed assets.
- B2 static avatar import, preview, background removal option, pivot and scale; billboard renderer + procedural animations.
- B3 workstation assignment, pathfinding, furniture occlusion, state-to-animation mapping from real mock events.
- B4 basic builder CRUD furniture, upload GLB/2D, undo, draft/publish and reload.
- Exit: drag a generated PNG into office, assign, run mock task, see character move and show real event; move desk and preserve after refresh.

### Milestone C — Operational runtime (P0)
- C1 provider policy/plan verification, adapter contract and explicit capability probes.
- C2 authorized runtime integration (Claude Code local experiment only where allowed, API/SDK production path), secure credential handling, timeout/usage/cancel.
- C3 structured outputs, memory, task dependencies, artifact storage, decisions, bounded meetings and logs.
- Exit: one real authorized bounded task with usage tracked, quota/offline behavior and budget tests. If runtime cannot be authorized, remain mock and record blocker; no bypass.

### Milestone D — First business revenue experiment (P0)
- D1 account capability onboarding and channel audit (manual/official data), product candidate records.
- D2 CEO → researcher → writer → producer → QA workflow; Remotion/FFmpeg template, approved asset sources.
- D3 human publishing package and evidence, optional official integration only after verified permissions.
- D4 import analytics, ledger reconciliation, daily report and experiment decisions.
- Exit: one genuine content package and owner-confirmed publish where eligible; actual metrics imported; no revenue claim until settled data. If account unavailable, demonstrate dry-run and identify blocker.

### Milestone E — Advanced customization (P1)
- E1 sprite sheet/GIF/animated WebP decoder + animation editor and character pack ZIP.
- E2 advanced furniture interaction points, rooms/walls, material presets, department zones and layout export/import.
- E3 recruitment proposals, performance reports, bounded skill updates, configurable workflows and model routing.
- Exit: add new department/agent/character pack/room from UI without code deploy; verified no task history loss.

### Milestone F — Expansion (P2)
- F1 multi-floor, 3D avatars, automatic rig experimentation, optional advanced navigation.
- F2 additional business modules, multi-company isolation UI, stronger tenancy/security review.
- F3 automation optimization, optional marketplace (licensing/security/terms review).

Do not delay Milestone D for decorative P1/P2 features. Prioritize the business workflow over polish once a coherent basic office exists. No time estimate guaranteed; implementation depends on assets, account capabilities and engineering resources.

## 18. Deployment, configuration and runbook

Proposed local commands (implement scripts during A1, not existing commands): `pnpm install`, `docker compose up -d postgres redis minio`, `pnpm db:migrate`, `pnpm db:seed`, `pnpm dev`, `pnpm test`, `pnpm test:e2e`. Production services web/api/worker separate containers; persistent PostgreSQL, Redis transport, object storage. Reverse proxy HTTPS, DB private network, worker limited resources, restart policies. Do not run untrusted subprocesses on shared VPS hosting other production apps without isolation. Separate render worker concurrency. Environment examples: `DATABASE_URL`, `REDIS_URL`, `OBJECT_STORE_ENDPOINT`, `OBJECT_STORE_BUCKET`, `SESSION_SECRET`, `RUNTIME_MODE=mock`, `DEFAULT_TIMEZONE=Asia/Bangkok`, `LLM_CONCURRENCY=2`, `PAID_RUNTIME_ENABLED=false`, `EXTERNAL_PUBLISH_ENABLED=false`; actual secrets via secret manager/env at deployment, never committed. Seed mock company and example scene; no fake ledger entries in real company.

Runbook: provider quota → wait and notify; worker offline → check heartbeat/restart/lease reconciliation; budget exceeded → stop paid dispatch, owner review; publish unknown → reconcile external status before retry; asset import failure → preserve original, report decode reason, offer alternate format; broken layout → revert previous published revision; backup recovery → restore in isolated env, verify data, reconcile outbox/side effects before resuming. Log redacted incident details, owner visible status, corrective action.

## 19. Claude Code handoff and execution rules

This file is the master spec. Implementation agent MUST read entire file, inspect existing repository before edits, identify contradictions or missing dependencies, write an implementation checklist and ADRs for decisions that change requirements. Start from Milestone A and deliver working vertical slices. Do not fabricate completed integrations or use paid tools without authorization. Ask owner only for blocking credentials, legal/plan consent, budget and genuinely unresolved decisions. Prefer sensible reversible defaults; record them. If repo already exists, adapt rather than delete it. Keep data migrations backward safe; no destructive reset outside disposable dev. Report changed files, commands run, tests actually passed/failed, blockers and next task. Do not mark a milestone complete without its exit criteria.

Suggested `CLAUDE.md` project instructions:
```text
Build AI Company OS from AI_COMPANY_OS_MASTER_SPEC.md.
Keep company engine independent of the 2.5D scene.
Default to mock providers; never incur cost or publish without policy gates.
Every agent, character, asset, room and workstation must be data-driven.
One uploaded PNG must become a usable avatar without external AI.
Do not hardcode 9 employees or a single company in domain code.
Use transactional task state, idempotency, scoped permissions and cost reservations.
Actual business events drive status; ambient animation is decorative only.
Use supported provider authentication and official platform capabilities only.
Write tests and report real results; do not claim features are built before verification.
```

### First implementation prompt (copy to Claude Code)
```text
Read AI_COMPANY_OS_MASTER_SPEC.md and inspect the repository.
Implement Milestone A as the first vertical slice, not the entire roadmap in one pass.
Create a pnpm TypeScript monorepo with Next.js web, NestJS API, separate worker,
PostgreSQL/Redis via Docker Compose and shared contracts. If repository already
exists, preserve compatible code. Implement company-scoped agent CRUD, mock runtime,
task state machine, outbox events, policy/budget reservation, human inbox and stop control.
Add seed data, management UI and automated tests for concurrency, idempotency and permissions.
Use no paid APIs and no TikTok mutations. Produce ADRs, setup instructions and a checklist
showing what is verified, what remains and the next implementation step.
```

## 20. Acceptance checklist for first real release

- [ ] Owner can create/edit/archive agents, departments, assign/change avatars and desks without redeploy.
- [ ] PNG upload shows full-body 2D sprite with correct pivot and basic motion in stylized 3D office.
- [ ] Basic furniture placement, rotation, removal, undo, save and published layout persist.
- [ ] Real task state drives animation and inspector; ambient is clearly cosmetic.
- [ ] Worker executes with browser closed; reconnect retrieves actual state.
- [ ] At least one authorized runtime or explicitly labeled mock mode; quota and cost accurately represented.
- [ ] Budget and permissions enforced atomically; emergency stop works; no unauthorized fallback.
- [ ] Human inbox provides complete actionable package and verified completion path.
- [ ] TikTok onboarding capability flags and manual fallback exist; no undocumented publishing claims.
- [ ] One approved content package can be produced and tracked through workflow.
- [ ] Real metrics/settlements reconciled; zero invented revenue or costs.
- [ ] Audit, backup, test coverage and owner controls documented.

## Appendix A — Reference locations and verification gates

User reference: `Screenshot 2569-12-17 at 09.35.12.webp` (provided in conversation). Secondary generated concept: `astraai_cozy_virtual_office.png`. These are not shipped as licensed 3D models or animated assets. Use their visual direction only. Both can be placed in the project docs/art reference folder by owner if needed.

Official starting points for implementation-time verification (not claims that a specific plan or API is currently permitted): Anthropic Claude Code docs https://code.claude.com/docs/ ; Anthropic docs https://docs.anthropic.com/ ; TikTok developer docs https://developers.tiktok.com/ ; TikTok Shop official creator/seller documentation for account region; Three.js docs https://threejs.org/docs/ ; React Three Fiber docs https://r3f.docs.pmnd.rs/ ; BullMQ docs https://docs.bullmq.io/ . Record actual versions, permissions, terms and dates in ADRs before real integration.

**End of master specification.**
