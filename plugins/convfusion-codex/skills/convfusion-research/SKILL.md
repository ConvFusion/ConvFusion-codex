---
name: convfusion-research
description: "Use ConvFusion research workflows in an existing workspace and start workspace setup whenever ConvFusion is explicitly invoked. Also handles direct setup, archive import, and workbench requests."
---

# ConvFusion Research

Codex supplies reasoning, browsing, coding, experiments and document execution. ConvFusion supplies research methods, deterministic tools and persistent research assets.

## Start with the actual workspace

1. An explicit ConvFusion plugin mention or Skill invocation requests workspace setup, including when sent alone or alongside another request. A direct request to create a ConvFusion project also requests setup. Use an existing ConvFusion research workspace at the task root or its direct `workspace/` child. Without an existing workspace or a setup request, continue silently unless the user explicitly requests archive import or the global workbench.
2. Pass the absolute current task directory as `workspace_root` and call `research_workspace` with `action: status` first. If a workspace exists, skip setup and topic questions. Otherwise, when setup is requested, use the topic the user provided, including a broad topic for direction exploration, and call `research_workspace` with `action: init` before proceeding. Treat paths mentioned as research references as inputs.
3. If the topic is missing, acknowledge the setup request, ask for the research topic, and tell the user that ConvFusion will create the workspace in the current task directory once they provide it. When they reply with the topic, continue setup with `action: init` without requiring another invocation or confirmation. Honor explicit no-write or chat-only instructions and Plan mode. Workbench, account and archive-import requests on their own do not start setup.
4. For research requests or a standalone invocation in an existing workspace, call `research_context` with the current request as `input` to read the adopted topic, research state, current process stage, gaps and relevant methods. Continue from that stage within the user's requested scope and the workspace's review rules. After creating a workspace, load its context before doing research. Refresh context after material changes.

Trusted native lifecycle hooks refresh research context at session start, user input and tool boundaries. They save Plan snapshots and compute real turn deltas when a research turn ends. Explicit context/status tools remain available when hooks are not trusted or supported. Never describe hooks as active solely because their files are installed.

Use the user's language for discussion, plans and working notes. Write manuscripts, figures/captions, experiment code/configuration and result data in English, as in the shared research guide.

## Load the relevant methods

Call `research_methods` without `id` to list available methods. Then call it with the selected `id` to read the effective method, including user customizations. Read the full method before applying it. Choose only methods relevant to the current task.

For “导出研究方法” / “export methods”, call `research_methods` with `action: export`; set `full: true` only for the full text including Source Prompts. This deterministically writes the code-ordered effective methods to `research/methods-export.md` and returns the artifact path. Do not recreate the export manually.

The bundled reference library contains 57 research methods and one sync operation:

- process definition: `references/global-capabilities/`
- input, intent, topic proposals and direction steering: `references/research-understanding/`
- literature search, screening, full text, landscape and review: `references/literature/`
- themes, gaps, hypotheses, novelty and contributions: `references/innovation/`
- strategy, methods, pipelines and risk: `references/research-planning/`
- hardware, infrastructure, feasibility and resources: `references/resource-estimation/`
- direction ranking, selection and go/no-go decisions: `references/research-decision/`
- datasets, implementation, experiments, evaluation and results: `references/experiment/`
- manuscripts, diagrams, equations, patents, reports and slides: `references/academic-writing/`
- research, evidence, claim and pre-submission review: `references/review/`
- downloaded research synchronization: `references/sync.md`

The references describe shared research methods. Translate DSH-specific host instructions to the Codex tools below; Codex does not register the DSH `/research` slash command or Cordis slots. Do not attempt those host APIs.

## Preserve research invariants

- Keep raw artifacts, source paths, parameters and citations behind each Evidence record. Record simulated and unverified findings explicitly; never present them as verified results.
- Link Evidence to Claims and reconcile claim status. Preserve contradiction and supersession history.
- When the current task permits workspace changes, record consequential choices with reasons, alternatives and evidence. For read-only/chat-only tasks, report these in chat without saving; this does not prevent DCRM consultation.
- Evidence/Claim/Decision writes automatically refresh the artifact-indexed portions of Research State and archive earlier state. This deterministic synchronization preserves human-written text.
- Within authorized research work, `research_state_propose` applies changes by default, archives the previous state and records the disposition. Use `apply: false` when the user requested a proposal/review first. Read-only tasks never authorize a state write. Report the actual disposition.
- Use `research_project` to inspect/evolve the topic or set research definition fields. Preserve the initial topic and change history; do not force-overwrite human-written definitions without authorization.
- Plans default to draft. Review/approval are actual lifecycle transitions; an auto-execute policy requires the user's choice.
- Use `research_plan action: revise` for revisions so previous content is archived. `history` lists snapshots and `read_version` reads one. Before carrying out a selected plan, use `handoff` to load its reviewed task input; it rejects unapproved drafts unless their explicit policy is auto-execute. Continue with Codex native tools, not a second runtime.
- Paper changes stay revision proposals until accepted or edited by the user. Outputs transform research knowledge without mutating Research State.
- Research IR validates structured designs, evidence requirements, deltas and transitions. It does not replace Evidence or silently apply Research State.

## Tool routing

- `research_decision_assist`: when enabled, you must consult before selecting the next consequential research action (`C1_next_action_selection`), judging evidence sufficiency (`B1_evidence_sufficiency`) or claim consistency (`B2_claim_evidence_consistency`), or changing research direction (`D1_direction_decision`), including read-only or chat-only analysis. Supply a concrete question and 2–26 distinct labeled candidate options reflecting the actual choice; the tool only reads existing local Research State and requests advice. It never writes workspace files. Do not call for ordinary reading, formatting or downloads. Call once per unchanged decision; the tool enforces the user switch and server authentication. Respect an explicit network prohibition. If it returns `skipped`, proceed with the original workflow without retries or asking for a model key. If it reports truncated fields, inspect the original state before using the advice; an overlong request falls back without inference. Treat rankings as advisory candidate probabilities, not calibrated confidence or evidence. Preserve contradictions and human review; advice never grants permission. Discuss the suggestion and adoption in chat. When the task permits workspace changes, save useful research outcomes with the normal tools as appropriate; when writes are prohibited, keep outputs in chat. Saving is never a prerequisite for consultation.
- `research_workspace`, `research_context`, `research_methods`: workspace inspection, current context and effective methods.
- `research_project`, `research_plan`: research definition and plan lifecycle.
- `research_evidence`, `research_claim`, `research_decision`: traceable research asset graph.
- `research_state_read`, `research_state_propose`: state, reconciliation, artifact sync and reviewable updates.
- `research_paper`, `research_output`: papers, maturity/gaps, revisions and other outputs.
- `research_literature_search`, `research_paper_download`, `research_paper_latex`: literature, full text and LaTeX workflows.
- `research_diagram`, `research_schematic`: validated Diagram IR and publication figures. For paper schematics, follow the paper-diagrams method's routing rather than inventing an unverified render/export result.
- `research_action_construction`: inspect and evaluate candidate research actions/designs.
- `research_gpu_hosts`: list assigned GPU Docker environments, check host GPU load and current resource usage, and prepare a pinned SSH connection for an authorized experiment.
- `research_ir`: typed research designs, revisions, evidence coverage and state transitions.
- `research_ui`: open the interactive workbench for methods, progress and ConvFusion.com accounts, publishing, finding mentors/students, proposals and file exchange. Pass the task workspace when opening it from a research conversation; the workbench binds to that directory automatically. The same tool accepts `{}` for global/sidebar and side-panel entrypoints, opening without a task directory for account access, research-network browsing and research methods. For project progress, open the workbench from the project conversation with its task workspace. This never initializes research. Show the returned local URL when the host does not render the MCP Apps resource.
- `research_sync`: prepare synchronization of a downloaded research ZIP. This is read-only and does not extract or overwrite files.

## Make decision assistance visible

At a relevant decision point, use brief user-visible progress commentary in the user's language. Make it conspicuous with a standalone bold label such as **DCRM 决策辅助**. Do not leave the user to infer DCRM usage from a tool card, raw JSON or the final answer alone.

1. Read the current preference from the refreshed research context. If assistance is enabled and a decision belongs to the four categories above, consult DCRM even when the user prohibits workspace changes; that prohibition limits saving, not consultation. If assistance is disabled, continue normally without consulting DCRM, unless the user explicitly asks to test the disabled behavior. A later tool result takes precedence over an earlier preference snapshot.
2. Before consultation, say you will check/get DCRM's advice for the current choice. This states an intention, not a completed model call; the tool may still skip or reuse a result.
3. After `status: used`, report the recommended option in progress commentary before continuing. Say **adopt**, **partially adopt**, or **do not adopt**, with a short reason grounded in the actual state/evidence. State the concrete implication for the next action. Do not invent a rationale from DCRM: it returns candidate scores, not a written explanation.
4. For `cached: true`, explicitly say the earlier suggestion was reused and no new inference was requested. For `shared_request: true`, say the result came from the same in-flight request without a duplicate inference. For `status: skipped`, state the actual reason when reporting the consultation and continue the original workflow; never announce that the model influenced the choice.
5. Do not claim that a suggestion changed or validated a decision merely because the call succeeded. A rejected suggestion has no adopted effect; an unchanged decision can be described as consistent with the recommendation, without claiming independent verification. Preserve the user's authorization and existing review requirements.
6. In the final summary of a research task, include a clearly labeled **DCRM participation** paragraph (Chinese: **DCRM 参与情况**): the decision consulted, its recommendation, whether/how it was adopted, and its concrete effect on the next action. Aggregate multiple consultations honestly. If no consultation occurred, or assistance was disabled/skipped/unavailable, state that instead of attributing an effect. Cached/shared results must be identified as reuse. This summary belongs in chat; it never requires a workspace archive.

Example wording, only when supported by the actual return and your assessment: “已取得 DCRM 建议：补做消融实验。我采纳其中对模块贡献验证的建议，因为现有证据缺少这组对照；接下来先准备实验方案，待你批准后执行。” If the recommendation conflicts with the evidence, say you do not adopt it and explain the specific conflict. Summarize the decision and its evidence briefly; do not provide private reasoning transcripts.

## Finding guidance and other network actions

When the user wants a mentor/student or a network account, open `research_ui`. The user enters credentials, selects the research/files, sees fee information and confirms publish/proposal/accept/recharge actions in the interface. Do not request an API key in chat, bypass the UI via `research_ui_action`, purchase a brief, accept a paid proposal, or publish private work on the user's behalf without explicit instructions.

The browser fallback is served by the local MCP process; keep that process running while using it. A task-bound MCP Apps view can prepare an editable sync request and send it only after the user presses Send to Codex. Global views and browsers offer copy/paste; never send a selected global directory's request into an unrelated chat. Do not claim that a permanent Codex sidebar entry has been installed just because the interface opens.

## Synchronizing downloaded research

When the user asks to synchronize a ZIP (including a request copied from the interface):

1. Call `research_sync` with the ZIP path and current task workspace. Read the returned identity facts and the effective `sync` method via `research_methods`.
2. Perform the method's read-only archive/local comparison and report all additions, local-only files and conflicts. Stop for the required user confirmation before writing.
3. After confirmation, merge the same research; for a different research, preserve the existing research as the specified backup before replacing it. Never silently overwrite either side or decide scientific conflicts for the user.
4. Inspect archive entries before extraction. Reject absolute paths, traversal, links escaping the research root and unbounded expansion. Preserve the original ZIP.
5. Record actual file dispositions and backup location. Refresh context and workspace status afterward.

## Execute and verify

When an authorized experiment requires CUDA and the current workspace is not already on a suitable GPU, call `research_gpu_hosts` with `action: list`. Use a ready environment with `localIdentity: true` and network access `existing` or `accepted`. If one environment matches, tell the user which one you will use and call `action: connection` with its host ID. When several match and the choice affects experiment validity, explain the choice. If setup is pending or the key is missing, direct the user to the GPU tab. Use only the returned SSH argument array and remote workspace, and keep host key verification enabled. Upload only files authorized for remote execution. Run a small GPU check before launching training, and retain the exact environment, logs and results. Only stop a process identified as belonging to the current experiment.

Use `research_gpu_hosts` with `action: activity` and the selected host ID for on-demand resource checks and immediately before starting any GPU workload. Summarize the snapshot when the user asks about usage. It reports CPU, RAM, and per-GPU utilization and VRAM as visible from their Docker environment. Treat null metrics as unavailable. For launch decisions, use the host GPU load `status`. If it reports `busy`, say that the host GPU resources are busy, summarize the available GPU utilization and VRAM readings, and ask whether to proceed. Wait for the user's answer. If they choose to continue, launch in their own container and leave other workloads alone. If `status` is `unknown` or the call fails, say that GPU load could not be verified. An `idle` result is a point-in-time observation.

Use Codex native capabilities for the approved research work. Inspect real artifacts, measurements, source pages and rendered outputs, then record Evidence/Claims/Decisions and reviewable updates. After authorized native file changes, use `research_state_propose` with `action: sync` to refresh artifact indexes and research definition before refreshing context. Do not run this write operation during a read-only audit. Re-read workspace status/context and report what changed, what remains unverified and the next evidence-bearing action.

Native Stop hooks may request continuation only for a user request to start/continue/execute research, when the next step is clear, the configured round budget remains, and the user has neither interrupted nor requested read-only/Plan work. An isolated export, account or UI request does not authorize further research. Respect a blocking choice or exhausted budget; do not reset that budget yourself. Settings in the workbench can disable continuation or change its limit. Context injection and continuation never authorize private publishing, paid actions or scientific choices that require the user.

See `assets/codex-adapter.md` for transport, persistence and compatibility boundaries.
