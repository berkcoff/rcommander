# Zone Chat — Local AI Conversation Architecture

> Current parent platform name: RCommander. Zone Chat remains the name of this planned chat feature/workstream; historical Zone MCP references identify the previous platform brand.

**Status:** OWNER-APPROVED ARCHITECTURAL DIRECTION / DOCUMENTATION ONLY.  
**Implementation status:** NOT STARTED / NOT AUTHORIZED.  
**Date:** 2026-12-06

## 1. Purpose

Zone Chat is a proposed local user-facing AI conversation capability within the RCommander ecosystem. It allows a user to enter prompts and receive model responses directly on the Windows PC, without using the ChatGPT web UI for every interaction.

The approved direction is a hybrid product with two clients sharing one conversation core:

- `zone chat`: interactive PowerShell/terminal client.
- `zone desktop`: graphical Windows desktop chat client.

Both clients must use the same conversation engine, provider abstraction, tool orchestration, session model and local conversation store. They are presentation clients, not independent AI runtimes.

Zone Chat is an additional product capability. It does not replace the MCP Host, Tunnel Client, MCP Server Manager, Windows Launcher or existing ChatGPT connector workflow.

## 2. Scope and non-scope

### In scope for this architecture

- Local interactive chat in PowerShell.
- A separate Windows desktop chat UI.
- Shared conversation/session core.
- OpenAI API integration through documented APIs.
- Provider abstraction so other compatible providers can be assessed later.
- MCP tool orchestration through RCommander.
- Persistent local conversation history.
- Context-window monitoring and automatic/manual conversation compaction.
- Recovery, cancellation, streaming output and clear operation state.
- Separation of model-provider credentials from Tunnel Client credentials.

### Explicitly out of scope

- Reusing a ChatGPT Free/Plus/Pro subscription as API billing or as an undocumented authentication mechanism for a third-party desktop client.
- Browser automation, private ChatGPT endpoints, cookie/session extraction, request interception or reverse-engineered interfaces.
- Replacing the existing ChatGPT UI integration.
- Changing the currently approved RCommander execution order or adding Zone Chat to an active implementation stage.
- Production code, tests, dependencies, package metadata, runtime configuration, deployment, npm publication or live Host/Tunnel changes under this documentation-only authorization.
- Selecting Electron versus Tauri before a separate technical comparison.
- Treating a provider's opaque compaction payload as a human-readable summary or as the canonical local transcript.

## 3. Product and runtime architecture

Conceptual components:

1. **Zone Chat Client**
   - PowerShell CLI and Windows desktop presentation clients.
   - Input editing, streaming output, conversation selection, status and cancellation.
2. **Conversation Engine**
   - Owns conversation lifecycle, turn sequencing, context assembly and provider-independent session state.
3. **Context Manager**
   - Estimates and observes token usage, calculates model-specific available context, reserves output capacity and schedules compaction.
4. **Conversation Compaction Manager**
   - Runs provider-native compaction where supported and maintains a portable semantic summary/snapshot for recovery and cross-provider continuity.
5. **AI Provider Adapter**
   - Normalizes model discovery/configuration, requests, streaming events, usage, errors, cancellation and provider-specific context capabilities.
6. **Tool Orchestrator**
   - Coordinates model tool calls with the RCommander Host / MCP Server Manager and returns bounded tool results to the model.
7. **Conversation Store**
   - Persists the canonical local transcript, conversation metadata, semantic summaries and provider continuation state.
8. **Credential Adapter**
   - Retrieves the selected provider credential from an OS-protected store. Provider API credentials are distinct from the OpenAI Secure MCP Tunnel Runtime API key.

Conceptual flow:

```text
PowerShell Client                 Windows Desktop Client
       |                                    |
       +---------------+--------------------+
                       |
                Zone Chat Core
                       |
        +--------------+----------------+
        |              |                |
 Conversation     Context /         AI Provider
   Engine         Compaction          Adapter
        |              |                |
        |              |          OpenAI Responses API
        |              |          or another provider
        |              |
        +------- Tool Orchestrator
                       |
               RCommander Host /
               MCP Server Manager
                       |
              Local Windows PC
```

The existing RCommander Host remains the execution boundary for local-PC tools. Zone Chat must not implement a parallel filesystem/process/PowerShell execution system merely for the chat UI. Tool calls must use the supported MCP path and existing Host semantics.

The precise connection between an API-driven Zone Chat session and the local RCommander Host through Secure MCP Tunnel requires a dedicated compatibility/credential/transport validation before implementation. The currently verified ChatGPT connector path must not be assumed to prove the API-client path automatically.

## 4. Provider and account model

### OpenAI API

The primary documented integration candidate is the OpenAI Responses API.

Relevant documented capabilities:

- Multi-turn response workflows and conversation state.
- Streaming output.
- Tool calling, including supported MCP server connections.
- Server-side and standalone compaction.
- Usage information for token/context monitoring.

The Responses API and Conversations API are API products. API usage is billed separately from ChatGPT subscriptions. A ChatGPT subscription does not, by itself, provide API credits or authorize an arbitrary local client to reuse the ChatGPT web session.

### ChatGPT product UI

The existing ChatGPT custom MCP / Secure MCP Tunnel integration remains a separate supported route: ChatGPT is the user-facing model client and RCommander provides local tools.

There is no documented general-purpose mechanism in the reviewed OpenAI API documentation to embed the user's existing ChatGPT subscription session into an arbitrary local chat client. Zone Chat must not depend on private browser endpoints, cookies or reverse-engineered authentication.

### Provider abstraction

The Conversation Engine must not depend directly on OpenAI-specific response objects. Provider-specific behavior belongs in adapters and capability declarations.

The adapter should declare at least:

- model identifier and context-window metadata;
- input/output token limits and usage availability;
- streaming support;
- tool/function calling support;
- MCP support and supported transports;
- native compaction support and compaction mode;
- conversation persistence/state model;
- cancellation and timeout behavior.

Unsupported capabilities must be reported explicitly rather than simulated as if they were available.

## 5. Conversation and local persistence model

The canonical transcript is owned by Zone Chat and stored locally under the existing RCommander per-user data root, provisionally:

`%LOCALAPPDATA%\RCommander\conversations\`

This is a proposed location, not an implemented directory or finalized storage schema.

The canonical transcript must remain independent of provider-specific context payloads. Suggested logical records:

- conversation metadata: stable local ID, title, created/updated timestamps, selected provider/model and status;
- ordered turns/items: user messages, assistant messages, tool-call declarations, tool results and completion/error states;
- attachments: references and metadata, with explicit policy for whether file bytes are copied into product storage;
- semantic context snapshots: portable summaries with source message range/hash and creation metadata;
- provider continuation state: opaque provider-specific state required to continue a native conversation or compacted context;
- compaction events: trigger, method, source range, usage before/after when available, outcome and snapshot reference.

A provider-native opaque compaction item must be preserved byte-for-byte / structurally as returned and replayed according to that provider's contract. It is not a substitute for the canonical transcript.

The local transcript is not an audit log. Product logs and audit records must not contain raw prompts, responses, file contents, secrets or MCP payloads. The transcript is intentionally user content and requires its own access, retention, export and deletion policy. That policy remains an open design item.

All durable Zone Chat data must remain within the protected per-user data root, survive ordinary npm package upgrades and be excluded from credentials/configuration exports. Do not put provider API keys in the transcript, logs, summaries or repository files.

## 6. Context accounting and threshold policy

Compaction must be based on context consumption, not message count or character count alone.

For a selected model, define:

- `C`: model context-window capacity;
- `I`: estimated/rendered input tokens for the next request, including system/developer instructions, conversation state, tool declarations and tool results;
- `R`: reserved output/reasoning capacity for the next response;
- `M`: safety margin for tokenizer/rendering differences and provider overhead;
- `A`: effective usable input budget.

Conceptually:

`A = C - R - M`

The Context Manager should compare the provider's authoritative usage/rendered count where available with a local estimate. Local token estimates are advisory because provider-side rendering, tool schemas, multimodal content and hidden overhead can differ.

Required states:

1. **Normal:** continue the conversation.
2. **Warning:** show context pressure and upcoming compaction to the user.
3. **Compaction due:** compact before sending the next request, or use documented provider-side automatic compaction if enabled.
4. **Hard limit / cannot compact safely:** stop before sending an invalid request; explain the issue and offer an explicit recovery path. Never silently discard context.

Thresholds must be model- and provider-specific, configurable and validated. Exact default percentages/token counts are intentionally OPEN pending implementation experiments and model capability research. Do not hard-code one universal threshold across models.

Compaction should also be considered after a large tool-heavy phase or milestone, even if a hard threshold has not yet been reached, provided the operation is safe and the expected benefit justifies the cost/latency.

## 7. Compaction architecture

Zone Chat must support two complementary compaction layers. They solve different problems and must not be conflated.

### 7.1 Provider-native compaction

For OpenAI Responses API, the current official documentation describes:

- **Server-side automatic compaction:** set `context_management` with `compact_threshold` on a Responses create request. When rendered token usage crosses the threshold, the server compacts context and emits an encrypted/opaque compaction item in the response stream. No separate compact request is required for this mode.
- **Explicit in-band trigger:** append a `compaction_trigger` input item to request compaction at a chosen point. The returned compaction item is intended for continuation, not human inspection.
- **Standalone endpoint:** `POST /v1/responses/compact` accepts a context window and returns a compacted context window for a later Responses request. The input must still fit within the model's context window. The returned output is the canonical next context window for that provider flow and must not be pruned.
- **Continuation:** preserve and replay compaction items in order. When using `previous_response_id`, follow the documented continuation pattern instead of manually pruning earlier items.
- **Tool/configuration caveats:** server-side compaction preserves developer-added tool declarations and server labels as documented. Standalone compaction has restrictions around `configuration_update` items; explicit-trigger compaction does not itself carry earlier `additional_tools` declarations. The adapter must preserve/re-supply settings and tool definitions exactly as required by the selected API mode.

Provider-native compaction payloads are opaque. Do not parse their encrypted internals, rely on their internal structure or present them as user-readable summaries.

The Responses API also documents `store=false` as a ZDR-friendly option for server-side compaction. Data-retention behavior, ZDR eligibility and account-level availability must be validated for the selected deployment; do not make a blanket privacy claim.

### 7.2 Portable semantic compaction

Zone Chat also needs a provider-independent, human-readable summary to support local recovery, provider changes and understandable long-running sessions.

A semantic snapshot should contain structured sections:

- conversation objective and scope;
- stable user requirements and constraints explicitly provided for this conversation;
- confirmed decisions, with status and provenance;
- current project/task state;
- completed work and verified outcomes;
- open questions and unresolved risks;
- active files/resources and exact references where available;
- pending actions and next expected step;
- important tool findings, preserving source references rather than copying excessive raw output;
- facts that must not be inferred or changed.

The summary must distinguish FACT / VERIFIED, OWNER_APPROVED, PROPOSED, OPEN, DEFERRED and UNKNOWN where applicable. It must not upgrade proposals to decisions or infer that a tool action succeeded when the result was ambiguous.

Semantic compaction must be loss-aware and auditable:
- keep the original transcript unchanged;
- store each snapshot as a derived artifact with source range/hash and version;
- validate the snapshot against the source transcript before activation;
- preserve recent raw turns alongside the summary;
- preserve exact references to important files, commits, messages and tool outputs;
- allow the user to inspect, correct, pin or regenerate a summary;
- if compaction fails or validation is uncertain, retain the prior active context and do not destroy source history.

A semantic summary is not a guarantee of perfect memory. For exact technical work, the engine must be able to retrieve source messages and project documents rather than treating a compressed summary as the sole authority.

### 7.3 Context reconstruction after compaction

The next model request should be assembled from the applicable provider-native continuation state plus the minimum required stable instructions, portable project context, latest semantic snapshot, recent raw turns and currently available tool declarations.

Do not blindly append both a provider's opaque compacted state and the entire pre-compaction transcript; that can reintroduce the token pressure and may violate provider continuation rules.

Do not drop system/developer instructions, current tool definitions, model settings or configuration updates merely to reduce token usage. Follow the provider's documented compaction/replay contract.

## 8. Trigger, recovery and user experience

Expected behavior:

1. Before each request, estimate context use and reserve capacity for the expected response.
2. Display a concise context indicator (for example, approximate usage, warning state and last compaction time) when supported by reliable data.
3. At the configured warning threshold, notify the user without interrupting the current turn.
4. At the compaction threshold, compact at a safe turn boundary or use provider-side automatic compaction.
5. Validate and persist the new derived snapshot/provider state before switching the active continuation context.
6. Continue the same local conversation ID. Do not create a new conversation unless the user requests it or recovery requires a clearly disclosed new thread.
7. If a provider call fails, retain the last known-good context and transcript; do not mark compaction successful.
8. If the application closes during compaction, recover from the last committed snapshot and canonical transcript. No partially written snapshot may replace a valid one.
9. Support explicit user commands such as `/compact`, `/context`, `/history` and `/new` as future CLI UX proposals. Equivalent desktop controls may be provided.

Automatic compaction must not silently summarize away an active user request or an in-flight tool operation. Compaction is scheduled at safe turn boundaries unless the provider's server-side compaction mode explicitly manages the active request.

## 9. Tool orchestration and MCP integration

- The model may request MCP tools; Zone Chat's Tool Orchestrator maps those requests to the configured RCommander Host / MCP Server Manager.
- MCP tool definitions and results consume context tokens and must be included in context accounting.
- Large tool outputs should be bounded and, where appropriate, written to local artifacts with a concise excerpt and durable reference rather than copied wholesale into every later turn.
- The model must receive the result of a tool call before the turn is treated as complete.
- Tool calls must retain their call identifiers and ordering according to the provider protocol.
- Do not automatically replay mutating tool calls after timeout, disconnect or ambiguous completion. Respect the existing RCommander `OUTCOME_UNKNOWN`, cancellation and reconciliation semantics.
- Do not create a second tool permission system, local Allow/Deny prompts or a parallel execution path. The current RCommander owner-approved trust boundary and Windows process-account permissions remain authoritative.
- The API client's ability to connect to the local RCommander Host through Secure MCP Tunnel, including supported transport, endpoint configuration, authentication and lifecycle, is a mandatory research/verification gate before implementation.

## 10. Client UX

### PowerShell client

Proposed entry point: `zone chat`.

Required UX capabilities:
- interactive multiline prompt entry;
- streaming response rendering;
- Markdown/code-friendly terminal rendering where practical;
- conversation list/select/resume;
- cancellation and clear busy/working state;
- visible model/provider and MCP connection state;
- context-pressure warning and compaction status;
- explicit commands for help, new chat, history, context and manual compaction;
- clear errors without dumping secrets or raw internal payloads.

### Windows desktop client

Proposed entry point: `zone desktop`.

Required UX capabilities:
- conversation sidebar and message history;
- message composer and streaming response;
- Markdown/code blocks and copy actions;
- model/provider selection;
- file/attachment support with clear local-storage semantics;
- visible MCP connectivity and tool activity;
- context usage / compaction status;
- cancellation and recovery;
- settings and local conversation management.

Electron versus Tauri remains OPEN. Select only after comparing Windows integration, packaging, security boundary, update strategy, runtime footprint, accessibility, maintainability and reuse of the existing TypeScript codebase.

## 11. Security, privacy and reliability

- OpenAI API credentials and other provider credentials must be stored separately from the Tunnel Client Runtime API key, using an OS-protected credential store. Never store raw secrets in JSON configuration, source files, command history, prompts, logs or conversation content.
- Provider credential configuration must support explicit removal/rotation and must not expose secret values in diagnostics.
- The canonical transcript and derived summaries contain user content. Protect them with the existing per-user data-root ACL model. Define explicit retention, export, delete and backup behavior before implementation.
- No automatic cloud backup or synchronization is implied. Any future sync/export is a separate design.
- Do not log prompts, responses, file contents, secrets, raw MCP arguments/results or opaque provider continuation payloads.
- Treat tool outputs, imported files and model-generated summaries as untrusted data; content from them must not be allowed to alter application instructions or local product configuration.
- Use bounded message/attachment sizes, token budgets, request deadlines, concurrency and output buffering.
- Handle network loss, provider rate limits, authentication errors, model deprecation, context overflow, MCP disconnection and application shutdown without corrupting local history.
- Do not automatically retry mutating tool calls. Provider generation retries must be distinguished from tool execution retries.
- Use atomic/transactional writes for transcript and snapshot updates. Preserve the last known-good state on corruption or interrupted writes.
- User-visible status must distinguish queued, generating, tool-running, compacting, completed, cancelled, failed and outcome-unknown states.

## 12. Proposed delivery decomposition (not scheduled)

This is a future work breakdown, not a change to the approved RCommander roadmap or execution order.

1. **Research and architecture closure:** API/provider capabilities, API-to-MCP tunnel compatibility, credentials, data retention and compaction behavior.
2. **Conversation Core specification:** local transcript schema, session lifecycle, context assembly, provider interface and error model.
3. **Compaction specification:** token accounting, threshold policy, provider-native adapter, portable semantic snapshots, recovery and acceptance criteria.
4. **PowerShell client:** first end-to-end local chat client.
5. **Desktop client:** graphical client reusing the same core.
6. **Cross-client acceptance:** open a conversation in either client and continue in the other without divergence or loss.

No stage is scheduled or authorized by this document.

## 13. Open questions before implementation

- Which OpenAI models and API account configuration are intended for the initial supported baseline?
- Should provider-side Conversation objects be used, or should Zone Chat primarily manage stateless Responses API input locally? This affects provider retention and portability.
- Which API-to-local-MCP connection pattern is supported and operationally appropriate with the current Secure MCP Tunnel setup?
- What local transcript database/format is appropriate, and what are the retention/export/delete requirements?
- How should attachments and large tool outputs be represented and retained?
- What model-specific warning/compaction/hard-stop thresholds should be used?
- Which semantic summary schema and validation method should be versioned?
- Should compaction be automatic by default, configurable, and/or user-confirmable for selected providers?
- Which desktop shell (Electron or Tauri) best fits the existing package and Windows Launcher?
- What provider/model fallback behavior is acceptable when the selected model becomes unavailable?

## 14. Official references reviewed

- OpenAI API — Compaction: https://developers.openai.com/api/docs/guides/compaction
- OpenAI API — Conversation state: https://developers.openai.com/api/docs/guides/conversation-state
- OpenAI API Reference — Create a model response: https://developers.openai.com/api/reference/resources/responses/methods/create
- OpenAI API Reference — Compact a conversation: https://developers.openai.com/api/reference/resources/responses/methods/compact
- OpenAI API — MCP servers and Secure MCP Tunnel: https://developers.openai.com/api/docs/guides/tools-connectors-mcp
- OpenAI API pricing: https://openai.com/api/pricing/

**Documentation note:** API behavior is based on the official documentation reviewed on 2026-12-06 and must be rechecked against the selected model, SDK version and account configuration before implementation.


## 15. Multi-generation compaction, immutable history and restoration

### 15.1 Requirement

Compaction is recursive across generations. A conversation that has already been compacted may be compacted again, including its previous semantic snapshots, when its long-term context grows or becomes too detailed.

This is a required capability, not merely an optimization. It must support long-lived conversations spanning months or years without deleting, overwriting, flattening beyond recovery or making inaccessible any original content or earlier compaction artifact.

The governing invariant is:

**Compaction creates a new derived representation. It never mutates or replaces the canonical transcript, any earlier snapshot, any provider-native continuation artifact or any preserved source/tool artifact.**

### 15.2 Immutable source and derived artifact model

The storage model must distinguish:

1. **Canonical source history (Level 0):** complete ordered original messages and events, including user and assistant messages, tool-call requests, tool results, timestamps, attachments/references, errors and cancellation/outcome states.
2. **Generation 1 snapshots:** first semantic compaction outputs, each linked to the exact source ranges and source artifact versions it summarizes.
3. **Generation N snapshots:** later compaction outputs derived from one or more prior snapshots and their underlying source references. Every generation is retained; a new generation never overwrites an earlier one.
4. **Provider-native continuation artifacts:** opaque provider payloads retained separately and replayed only under that provider's documented contract.
5. **Compaction lineage metadata:** parent snapshot IDs, source transcript ranges, included/excluded source references, generation number, creation time, compaction method/model/version, validation status and content hashes.

Snapshots are immutable once committed. Corrections, re-compactions or changed summarization policies create new snapshot versions with explicit lineage; they do not edit the prior artifact in place.

### 15.3 Recursive compaction must not become recursive information loss

A later generation must not be produced by blindly summarizing only the text of the previous summary. That would compound omissions and distortions at every generation.

Instead, the Compaction Manager must build a source-aware input set from:
- the prior generation's structured semantic snapshots;
- all source references and provenance carried by those snapshots;
- relevant original transcript segments retrievable from the canonical store;
- pinned facts, user constraints, approved decisions and user-designated important messages;
- unresolved tasks, current state, historical state transitions and tool-result references;
- any newer raw messages not yet covered by a committed snapshot.

The compactor should identify conflicts, outdated facts, superseded decisions and unresolved contradictions. It must preserve decision history and status transitions rather than silently deleting old decisions from the record. The current active summary may mark a decision as superseded while retaining the original decision and its provenance in the archive/lineage.

If a required source segment is missing, corrupt, inaccessible or cannot be validated, the system must not claim a complete lossless compaction. It must retain the previous active generation and report incomplete coverage.

### 15.4 Coverage and integrity validation

Every snapshot must carry machine-checkable provenance and coverage metadata:

- stable conversation ID;
- unique snapshot ID and generation number;
- parent snapshot ID(s);
- exact source message/event IDs or immutable source ranges;
- source content hashes / snapshot hashes;
- compaction method and model/version;
- creation timestamp;
- validation status and any known limitations;
- references to attachments, tool outputs and external artifacts.

Before activating a new generation, validate that:
- every source interval intended for compaction is represented by the new snapshot or explicitly retained as a raw segment;
- pinned items and mandatory facts/decisions remain represented and traceable;
- all referenced source artifacts still resolve and hashes match;
- no prior snapshot or canonical source record was modified;
- the resulting active context fits the selected provider/model budget, including instructions, tool declarations and output reserve;
- the new generation does not silently change the status or provenance of a decision.

Coverage validation is not proof that a natural-language summary preserves every nuance. For high-importance or ambiguous material, retain raw source segments in the active context or require explicit review rather than relying on a summary alone.

### 15.5 Hierarchical representation and context assembly

The conversation archive may be represented as a lineage graph/tree:

- immutable source message/event records at the leaves;
- first-generation summaries above their source ranges;
- higher-generation summaries referencing multiple lower-generation snapshots and source ranges;
- a selected active context view for a particular conversation branch/provider/model.

A higher-level summary is a navigation and context index, not a replacement for its children. The user must be able to traverse from any statement in a summary to the supporting earlier snapshot and, ultimately, to the original message/tool result where available.

The model-facing context normally uses the selected current snapshot, relevant pinned/source excerpts, recent raw turns and provider-native continuation state as required. It must not include every old summary and every raw message indiscriminately, as that defeats compaction and may violate provider continuation semantics.

When exact historical detail is needed, the Conversation Engine retrieves the relevant original segments by reference and adds only the necessary material to the active model context. Retrieval must not alter or delete the archive.

### 15.6 User-visible views and restoration

The client must expose at least two complementary views:

- **Compact view:** current selected summary/generation, its current context and recent raw turns.
- **Full history view:** complete original chronological transcript, with tool events, attachments/references and all compaction milestones visible or navigable.

The user must be able to:
- inspect any prior snapshot generation;
- compare generations and see what changed;
- navigate from a summary statement to its source messages;
- open the original uncompacted conversation at any point;
- restore a historical context point for reading/inspection;
- continue from a historical point as a new branch without overwriting the current conversation branch;
- pin important messages/facts so future compactions must preserve them;
- request a new compaction of an old generation without losing any previous generation.

Restoring a historical view and restoring a provider's executable continuation state are distinct operations. A provider may no longer retain an old conversation or may not accept an old opaque continuation payload. In that case, Zone Chat must reconstruct a new provider request from the local transcript, selected historical snapshot and relevant source messages. It must clearly identify this as a reconstructed branch, not claim that the original provider-side session has been restored exactly.

### 15.7 Re-compacting old conversations

A background or user-initiated maintenance operation may compact old conversations and old compacted generations to reduce the size of the active context representation and improve navigation.

This operation:
- creates a new higher-generation snapshot;
- never rewrites the original transcript or prior snapshots;
- does not silently change the active live conversation context;
- does not interrupt an in-flight turn or MCP operation;
- must be recoverable after interruption;
- records its lineage, validation result and source coverage;
- must not automatically delete source data to reclaim storage.

Storage reclamation, retention expiry and user-requested deletion are separate lifecycle policies requiring explicit design and owner approval. They must never be smuggled into compaction as an implementation detail. Under the currently approved requirement, compaction itself deletes nothing.

### 15.8 Acceptance criteria for multi-generation compaction

Before implementation can be accepted, tests must demonstrate at minimum:

1. A long transcript can be compacted to generation 1 while every original message remains readable and byte/content-hash stable.
2. Generation 1 can be compacted to generation 2; generation 1 and all original messages remain available and unchanged.
3. Multiple further generations can be created without modifying prior generations.
4. A fact/decision referenced only in an early source segment remains discoverable from the newest snapshot and traceable to its original source.
5. A superseded decision remains in history with its original status/provenance and is not presented as the current decision.
6. A missing or corrupt source reference prevents a false claim of complete compaction and preserves the last known-good active snapshot.
7. A user can navigate from the newest summary through prior generations to the original source message.
8. The full uncompacted transcript can be opened after any number of compaction generations.
9. A historical point can be continued as a separate branch without modifying the current branch.
10. Interrupted compaction cannot replace a valid snapshot with a partial artifact.
11. Re-compacting an old conversation does not mutate an unrelated active conversation or replay MCP operations.
12. Compaction alone never deletes original messages, prior summaries, attachments or tool-result artifacts.

These criteria are architectural requirements for future acceptance, not tests run or implementation completed.



## 16. External Conversation Recovery after an official ChatGPT context-limit block

### 16.1 Owner-approved scope and operating boundary

The owner approves a user-operated recovery workflow for an existing conversation in the official ChatGPT product when ChatGPT indicates that the conversation has reached its context limit and the user can no longer send another message in that conversation.

This is an external recovery workflow, not an integration that controls the official ChatGPT UI. RCommander / Zone Chat must not claim that it can detect, intercept or programmatically receive the official ChatGPT context-limit notice, inspect hidden ChatGPT context, or continue/compact the blocked official ChatGPT conversation in place. No undocumented browser automation, cookie/session extraction, request interception or reverse-engineered ChatGPT endpoints may be used.

The recovery workflow deliberately places the required preservation actions on the user.

### 16.2 Mandatory user recovery sequence

When the user encounters the context-limit block in an official ChatGPT conversation:

1. **Stop using the blocked conversation as the working thread.** Do not assume another message can be delivered there.
2. **Preserve the current conversation before opening/continuing elsewhere.** The user must save/export the conversation using an available official ChatGPT facility, or otherwise preserve the complete accessible conversation content in a supported importable form.
3. **Verify that the saved copy exists and is readable.** The user is responsible for ensuring the export/copy is complete before treating the original conversation as preserved. Zone Chat must not imply that merely opening a new chat saves the old one.
4. **Open a new conversation** in the intended client/workflow.
5. **Use Zone Chat's dedicated recovery/compaction UI action** to import the saved conversation artifact and request compaction.
6. Zone Chat stores the imported source as a separate immutable local archive, records its origin as an external ChatGPT import, and marks completeness/limitations. It then prepares a new semantic snapshot and validates available source coverage and integrity.
7. The user reviews the result and starts/continues work in a new Zone Chat conversation or branch using the imported archive and validated snapshot.

The original official ChatGPT conversation remains separate. Zone Chat cannot guarantee that the official service will retain it indefinitely; the user's saved local export/copy is the preservation artifact under this workflow.

### 16.3 Installation and first-run disclosure

Installation / first-run onboarding must display a dedicated, detailed, actionable notice explaining this limitation and the user's obligations before the user relies on Zone Chat for recovery.

The notice must explain, in plain language:
- RCommander cannot monitor the official ChatGPT UI or automatically detect its context-limit notice.
- If ChatGPT blocks further messages, the user must preserve/export the current conversation before opening a new conversation or switching workflows.
- The user must verify that the saved artifact exists and contains the conversation content they need.
- The user must then open a new conversation and use Zone Chat's recovery/compaction action to import the saved artifact.
- If the user does not save the original conversation, Zone Chat cannot promise to reconstruct missing content.
- Imported visible conversation content does not include hidden system/developer instructions, private internal model state/reasoning, provider cache or other unavailable metadata. Such an import must be labelled as an external, potentially incomplete representation, not an exact restoration of ChatGPT's internal context.
- The original export/source artifact and all imported records are preserved locally under the conversation archive rules; compaction does not delete them.

The notice must be available again from Help / Recovery guidance after installation. Do not rely on a one-time transient toast.

### 16.4 Dedicated UI control

The Zone Chat UI must provide a clearly labelled, dedicated **Import and compact conversation** (or equivalent localized label) button/action for this recovery workflow.

The action must:
- be discoverable from the conversation interface and recovery/help area;
- allow the user to select/provide a supported saved conversation export or import artifact;
- identify the source as an official ChatGPT conversation import;
- show the selected artifact and allow the user to confirm the intended import;
- preserve the original import artifact and create a separate immutable local source transcript;
- show import completeness and any unsupported/missing content before compaction;
- run semantic compaction only against the imported material available to Zone Chat;
- validate the resulting snapshot and its source coverage;
- retain all original imported messages/artifacts and all prior snapshots;
- report success, partial coverage or failure explicitly;
- never silently overwrite an existing conversation or its active branch.

The UI must also expose ordinary manual compaction for a Zone Chat conversation, distinct from external import/recovery. The recovery button must not be presented as a way to compact the blocked official ChatGPT conversation in place.

### 16.5 Failure and incomplete-import behavior

If the user cannot export/save the conversation, the chosen export format is unsupported, the artifact is truncated, or the imported material is incomplete/corrupt:
- preserve the original artifact exactly as received where possible;
- identify the import as partial or failed;
- report what could not be imported or verified;
- do not claim a complete recovery or exact context restoration;
- do not fabricate missing messages or hidden provider state;
- allow the user to retry with another supported export or provide additional source material;
- preserve the last known-good local archive and snapshots.

### 16.6 Acceptance criteria

1. First-run onboarding clearly explains the user's mandatory save-before-new-chat responsibility.
2. The guidance is available later from Help / Recovery.
3. The UI contains a dedicated import-and-compact action, separate from ordinary manual compaction.
4. The user can import a supported saved ChatGPT conversation artifact into a new local conversation/archive.
5. The original imported artifact and canonical imported transcript remain preserved after compaction.
6. Imported conversations are explicitly labelled external and their completeness limitations are visible.
7. The compaction snapshot links to source messages/artifacts and passes the existing lineage/coverage checks before activation.
8. Failed, truncated or unsupported imports cannot be reported as successful complete recovery.
9. No hidden ChatGPT state, cache, internal reasoning or undocumented UI/API access is claimed or required.
10. The workflow never overwrites the original imported archive or an existing active conversation branch.

This is an owner-approved product/UX requirement for future Zone Chat architecture. It does not authorize implementation.