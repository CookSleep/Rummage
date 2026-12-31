# Setting Up Rummage's MCP Server and This Skill

Rummage's MCP server is `rummage-core mcp`, communicating over stdio without opening any network port.

The easiest way to set it up is in Rummage under **Settings → Agent**: detected clients can add the MCP server and install the Skill in one click, and for other clients you can copy a ready-to-use config with the full executable path. Manual setup instructions are below.

- You can write `rummage-core` directly only if "Add to PATH" was checked during installation; otherwise use the full path to `rummage-core.exe` in the installation directory, which defaults to `C:\Users\<username>\AppData\Local\Rummage\rummage-core.exe`.
- PATH changes take effect after installing or uninstalling. Already-open clients (terminals, Claude Code, Claude Desktop, VS Code, etc.) will not see the updated PATH until restarted.

## Claude Code

```
claude mcp add --scope user rummage -- rummage-core mcp
```

- `--scope user` makes the server available in all projects on this PC; use `--scope local` (default) or `--scope project` (writes `.mcp.json` into the project) for a single project.
- Remove with `claude mcp remove rummage --scope user`.
- Tool names take the form `mcp__rummage__search_files`, and similarly for the other tools.

## Claude Desktop

Open `%APPDATA%\Claude\claude_desktop_config.json` (or in Claude Desktop go to **Settings › Developer › Edit Config**) and add under `mcpServers`:

```json
{
  "mcpServers": {
    "rummage": {
      "command": "rummage-core",
      "args": ["mcp"]
    }
  }
}
```

Save the file, then fully quit Claude Desktop (including its tray icon) and reopen it.

## VS Code

Workspace `.vscode/mcp.json` (or user MCP settings) uses the `servers` key rather than `mcpServers`:

```json
{
  "servers": {
    "rummage": {
      "type": "stdio",
      "command": "rummage-core",
      "args": ["mcp"]
    }
  }
}
```

If `rummage-core` is not in PATH, use the full path for `command` with doubled backslashes in JSON, such as `C:\\Users\\<username>\\AppData\\Local\\Rummage\\rummage-core.exe`.

## Installing This Skill

The bundled English Skill is located in `skills\en\rummage\` inside the installation directory (Simplified Chinese is in `skills\rummage\`). Claude Code reads `~\.claude\skills`, Codex reads `~\.agents\skills`, and Cursor, VS Code, and OpenCode read both. To install manually, copy the folder to the target directory named `rummage`, for example:

```powershell
Copy-Item -Recurse "$env:LOCALAPPDATA\Rummage\skills\en\rummage" "$HOME\.claude\skills\rummage"
```

When Rummage updates or when you switch the app language, installed Skills update automatically on startup (or can be updated in **Settings → Agent**).

## Tools

| Tool | Purpose |
|---|---|
| `search_files` | Search by text or image, with optional file type, folder, and modified date filters; defaults to 10 results (max 50) with `offset` pagination |
| `save_search_results` | Run the same search and save all results (up to 500) to a new CSV, JSON, or path-list file |
| `get_hit_context` | Fetch the indexed text and surrounding paragraphs for a document hit by `hit_id` |
| `index_status` | Indexed folders, indexing progress, failed count, recognition device, and pause reason |
| `list_folders` | Indexed folders (file counts and exclusion rules), content recognition file types, and indexing progress |
| `add_folder` | Add a folder with optional exclusion rules and file types |
| `update_folder` | Replace a folder's exclusion rules or update content recognition file types |
| `remove_folder` | Remove a folder's index without deleting files |
| `get_settings` | Current values, defaults, allowed ranges, reindex impact, and descriptions of settings |
| `set_setting` | Update a setting with range validation; reindexes affected types in the background when needed |
| `pause_indexing` / `resume_indexing` | Pause (optionally for a number of minutes) or resume indexing |
| `list_failed_files` / `retry_failed_files` | List failed files and reasons; retry all retryable files |

Management tools modify only Rummage's own index and settings; device selection, models, clearing the index, and changing the data folder are managed in the Rummage app. `save_search_results` only creates new files and never overwrites existing ones. Snippets and document text are returned inside `<snippet>` and `<file_content>` blocks.

## Troubleshooting

- **First call is slow**: if the background service is not running, the MCP server starts it automatically, which takes a few seconds.
- **`rummage-core` not found**: "Add to PATH" was not checked during installation, or the client was opened before installing—see above.
- **"Not a Rummage data folder" or "Data folder not found"**: open Rummage once and complete initial setup.
- **Empty results**: check `index_status` to confirm the folder is added, indexing is complete, and models are downloaded.
