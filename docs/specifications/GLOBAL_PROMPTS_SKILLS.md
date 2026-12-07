# Global Prompts & Skills

**Status:** LOCAL IMPLEMENTATION AND FULL REGRESSION ACCEPTED. Create/read/update/enable/disable/delete and context rendering for all four adapters were verified. Full local check passed (183 tests passed / 6 skipped), npm audit reported 0 vulnerabilities, and the 83-tool MCP SDK smoke passed. Refreshed live Secure MCP Tunnel registry acceptance remains pending.

## Goal

Provide one global, user-scoped catalog of reusable prompts and Skills for RCommander. The catalog is shared across RCommander clients through the local MCP interface. Prompt and Skill data lives under the protected user-data root and is independent of the npm package directory.

## Data layout

Canonical root: %USERPROFILE%\.RCommander

- prompts/catalog.json — versioned metadata index.
- prompts/items/<id>.json — prompt metadata and Markdown body.
- skills/catalog.json — versioned metadata index.
- skills/items/<id>/manifest.json — Skill metadata and enabled state.
- skills/items/<id>/SKILL.md — Skill definition with YAML frontmatter and Markdown instructions.

The managed-file layer validates path segments, rejects Windows reserved names and reparse points, verifies the user-data ACL, bounds content size, uses exclusive lock files and writes through same-directory temporary files followed by atomic rename. Catalog updates are serialized within the Host process. Prompt and Skill files are not stored in the repository or npm package.

## Metadata and lifecycle

Each catalog entry contains:
- stable lowercase ID (letters, digits and hyphens);
- display name and description;
- enabled boolean;
- normalized tags;
- createdAt and updatedAt ISO timestamps;
- monotonically increasing version.

New prompts and Skills are disabled by default. Enabling or disabling increments the metadata version. Deletion removes the catalog entry and its managed content. Prompt bodies are Markdown. Each Skill is represented by a SKILL.md file with generated name and description frontmatter; the API returns the Markdown body without frontmatter.

Limits:
- maximum 256 prompts and 256 Skills;
- prompt body maximum 64 KiB;
- SKILL.md maximum 128 KiB;
- up to 20 tags per item, each 32 characters;
- IDs are 1–48 lowercase alphanumeric/hyphen characters;
- catalog JSON maximum 256 KiB.

## MCP interface

The Host exposes these tools:

| Tool | Purpose |
|---|---|
| prompt_list | List prompt metadata and enabled state |
| prompt_get | Read one prompt and Markdown body |
| prompt_create | Create a disabled prompt |
| prompt_update | Update prompt metadata and body |
| prompt_set_enabled | Enable or disable a prompt |
| prompt_delete | Delete a prompt and its content |
| skill_list | List Skill metadata and enabled state |
| skill_get | Read Skill metadata and SKILL.md body |
| skill_create | Create a disabled Skill and SKILL.md |
| skill_update | Update Skill metadata and SKILL.md |
| skill_set_enabled | Enable or disable a Skill |
| skill_delete | Delete a Skill, manifest and SKILL.md |
| ai_context_adapter_list | List supported client output adapters |
| ai_context_render | Render selected enabled prompts and Skills for one adapter |

When promptIds or skillIds are omitted or empty, all enabled items are included. Explicit selections are intersected with enabled items; disabled content is never included in an adapter result. Returned sources include item IDs and versions for traceability.

## AI-client adapters

The adapters generate provider-specific instruction fragments; they do not call provider APIs or store API credentials.

- OpenAI Responses: instructions string plus source/version metadata.
- Anthropic Messages: system string plus source/version metadata.
- Google Gemini: systemInstruction.parts text plus source/version metadata.
- Generic MCP: resource descriptors using zone://prompts/<id> and zone://skills/<id>, with Markdown MIME type and source/version metadata.

This is a local formatting/adapter boundary. Provider API invocation, credential management for AI providers, automatic client configuration edits and synchronization are separate capabilities and are not implied by this implementation.

Cursor configuration import/export is explicitly excluded. No Cursor settings or files are read, written or modified.

## Security and integrity

- All persistent data remains under the protected %USERPROFILE%\.RCommander root.
- Managed paths are validated and checked for reparse points; file ACLs are verified against the current Windows user SID.
- File sizes and catalog counts are bounded; malformed catalogs and malformed SKILL.md frontmatter fail closed.
- Writes are atomic and file-lock protected; content is not logged.
- Prompt/Skill text is untrusted user-authored content. Adapter output is data, not an instruction to RCommander itself.
- New content is disabled by default. Only explicitly enabled items are included in adapter rendering.
- Deletion is explicit and limited to the exact managed item files.

## Acceptance

1. Unit tests cover CRUD, defaults, enable/disable, metadata versioning, frontmatter, selection, all adapters, malformed data and concurrent catalog writes.
2. Managed-file tests cover ACL, traversal, reserved names, reparse-point rejection, size bounds, atomic writes and lock contention.
3. MCP SDK smoke verifies tool registration and a temporary create/enable/render/delete lifecycle without leaving user data behind.
4. Full regression, typecheck, build, npm audit (0 vulnerabilities) and SDK smoke (83 native tools) pass locally.
5. The refreshed ChatGPT Secure MCP Tunnel lists and invokes the new tools.

## Non-goals

- Cursor configuration import/export.
- Automatic edits to any AI client configuration file.
- Provider API calls or API key storage.
- Cloud synchronization or cross-device catalog replication.
- Automatically enabling new or imported prompts/Skills.
