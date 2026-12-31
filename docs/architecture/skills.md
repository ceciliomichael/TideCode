# Skills

TideCode V2 has a user-managed, provider-independent library at Settings → Skills. It uses the same fixed-height, searchable catalog layout as Models, with enabled checkboxes, per-row editing and native folder opening. The Add/Edit modal edits the primary instructions and metadata; supporting files are untouched.

## On-disk layout

The writable TideCode library is directly under `~/.tidecode/skills`. It is discovered once as the app-managed library. TideCode also discovers existing user-installed global skills in `~/.codex/skills`, `~/.agents/skills` and `~/.claude/skills`. These external sources remain read-only in Skills settings. The table shows the source, supports filtering by source, and offers a read-only review dialog and Open Folder. Import an external folder explicitly to create a separate editable V2 copy.

```text
~/.tidecode/skills/
  .enabled.json
  brand-design/
    SKILL.md
    references/
      colors.md
    scripts/
      generator.js
    assets/
      sample.png
```

Each skill has a lowercase, hyphenated name (the installed folder identity) and description in YAML frontmatter. Additional metadata is preserved when editing. Import Folder copies the entire explicitly selected folder, including nested resources, without overwriting an existing folder. Imported and manually discovered folders are disabled until explicitly enabled; a skill created in the editor is enabled. Existing names remain stable so saved references remain meaningful. Changes are loaded from the filesystem; reopening Settings or returning focus refreshes the catalog. Global discovery is bounded per supported root, skips hidden app-internal folders, dependency directories, links and the resource trees of already discovered skills. Existing folders with invalid names or missing/malformed YAML are reported but remain untouched and cannot be enabled. External skills default to disabled; V2 persists their source-qualified selections in its own catalog. Duplicate names never shadow one another. No remote downloads, automatic script execution, or background directory watcher.

The host validates UTF-8 and YAML, rejects filesystem links/special files and bounds package import to 64 MiB, 2,048 entries, 24 directory levels and 128 KiB per SKILL.md (long instructions can be split into references). It stores enablement atomically and checks a content revision before replacing instructions. A disabled skill's past tool receipts stay in existing chat history; new skill calls check its current enablement.

## Code Mode

The fixed hidden preflight lists one skill function by name and short purpose (no full contracts or installed skill contents in the prefix). Tide describes each needed function on demand:

- `tools.skill_list(query=..., limit=..., cursor=...)`: returns matching enabled names, concise descriptions, total instruction line counts and the exact `@skills/<name>/SKILL.md` path. Limit defaults to five and ranges from 1 to 10, with a query/catalog-bound cursor and output budget.
- `tools.read(path="@skills/brand-design/SKILL.md")`: reads instructions using the normal file contract, including line ranges, totalLines and endLine. When endLine is less than totalLines, continue at endLine + 1. There is no separate load tool.
- `tools.read(path="@skills/brand-design/references/colors.md")` reads supporting files and images; `tools.list` enumerates the package directory. The alias is read-only and scoped to the selected enabled skill. Directory pagination and read results preserve the alias. Importing scripts does not execute them; terminal actions still use the existing terminal and approval policy.

Global callable names include the source and original relative folder, e.g. `codex--brand-design` or `claude--group%2Fbrand-design`; the model should use the exact SKILL.md path returned by skill_list. V2-local names and aliases are unchanged. Model discovery reads only enabled skill identities, not the entire disabled catalog. A global resource read revalidates its registered root and selected folder, and returns the virtual alias rather than the absolute path.

The host makes actual skill operations visible in saved chat activity, without making them new user messages. Preflight is fixed and changes to enablement do not rewrite previous provider history. Skills are instructions for the current user-approved task, not a grant of additional permissions. Historical skill-loaded receipts remain readable; new skill calls use Read. Disabled skills are unavailable to the skill aliases; the native unrestricted terminal is not a filesystem sandbox.

See [Code Mode](code-mode.md) for the existing tool execution, approval and replay model.
