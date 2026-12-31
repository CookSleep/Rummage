# rummage-core CLI Reference

You can invoke `rummage-core` directly only if "Add to PATH" was checked during installation (reopen your terminal after PATH changes); otherwise use the full path to `rummage-core.exe` inside the installation directory.

Every subcommand accepts `--data-dir <dir>` to specify the data folder (usually unnecessary; defaults to Rummage's current data folder) and `--lang <auto|zh-CN|en|ru>` to choose the output language (when omitted, follows the app's saved language preference or falls back to your system language; pass `--lang auto` to always follow the system language; affects plain-text output, error messages, and setting labels/descriptions). Use `-h` / `--help` to show usage.

## search

```
rummage-core search [<query>] [--image <image>] [--type <type,…>] [--folder <folder>]
                    [--since <date>] [--until <date>] [--limit <count>] [--include-weak]
                    [--output <file>] [--json]
```

| Flag | Description |
|---|---|
| `<query>` | Natural-language description or keywords; multiple words can be written without quotes. Required when `--image` is omitted |
| `--image <image>` | Search by image using a local image path (relative paths resolve from the current directory). The image is read only to compute the query embedding. Can be combined with `<query>` as additional text |
| `--type` | `document`, `image`, `audio`, `video`, or `other` (files indexed by file name only), comma-separated and repeatable |
| `--folder` | An indexed folder (as listed by `status`) or any subfolder inside it; relative paths resolve from the current directory. Repeatable (results are unioned) |
| `--since` / `--until` | `YYYY-MM-DD` in local time, inclusive |
| `--limit` | `1`–`500`, default `20` |
| `--include-weak` | Include low-match results |
| `--output <file>` | Save results to a new file. Format is inferred from extension: `.csv`, `.json`, or `.txt` (one path per line). Fails if the file already exists |
| `--json` | Output JSON |

Plain-text output: one block per result showing index, file name, kind, and match percentage (when calibrated scores are available), followed by path, modified date, size, match mode, location line (page number, time range, etc.), and for documents the hit ID and snippet.

`--json` outputs a single line:

```json
{"protocol":3,"hits":[…],"tookMs":12,"partial":false,"semanticUnavailable":false,"unavailable":null,"weakOmitted":0}
```

- Common fields in `hits[]`: `path`, `name`, `kind`, `size` (bytes), `mtime` (Unix milliseconds), `matchPct` (`0`–`100`, may be `null`), `lowRelevance`, `cloud` (cloud-only placeholder), `offline` (folder inaccessible), `missing` (folder does not exist while drive is connected; when `false` and `offline` is `true`, the drive/device is disconnected), `segments[]` (`segmentId`, `locatorJson`), `nameHit`, `textSegments`, `snippet` (`segmentId` is the hit ID, `text`).
- `partial`: indexing has not finished, so results may be incomplete.
- `semanticUnavailable` / `unavailable`: content recognition is unavailable and why (`paused`, `no_model`, `images_off`, `no_mmproj`, `engine`, `query_too_long`); only file name and exact-text matches are returned.
- `weakOmitted`: lower bound on the number of omitted low-match results.

With `--output`, results are not printed—only the count saved; with `--json`, it outputs `{"protocol":3,"path","count","partial","semanticUnavailable","unavailable","weakOmitted"}`.
Saved files: `.csv` is UTF-8 with BOM and columns `path,name,kind,size,modified,match,status`; `.json` is an array of objects with the same fields; `.txt` has one path per line. `size` is in bytes, `modified` is local time `YYYY-MM-DD HH:MM:SS`, `match` is `0`–`100` (empty when unavailable), and `status` is `local`, `cloud` (cloud-only), `offline` (device disconnected), or `missing` (folder does not exist). CSV values starting with `=`, `+`, `-`, or `@` are prefixed with `'` so Excel does not treat them as formulas.

## status

```
rummage-core status [--json]
```

Shows version, onboarding completion, indexing state and pause reason, per-kind progress, failed count, recognition device, and indexed folders.
JSON: `{"protocol":3,"coreVersion":…,"onboarded":…,"index":{…},"roots":[{"id","path","offline","missing","files","excludes"}]}`.

## context

```
rummage-core context <hit-id> [--json]
```

Prints the hit's file, location, and indexed text before, at, and after the matched segment. Exits with code `1` if the hit is stale (the file was reindexed) or has no indexed text.
JSON: `{"protocol":3,"file":{…}|null,"segment":{"fileId","locatorJson","text","before","after"}}`.

## folders

```
rummage-core folders [--json]
rummage-core folders add <folder> [--types <type,…>] [--exclude <rule>]… [--json]
rummage-core folders set <folder> [--types <type,…>] [--exclude <rule>]… [--no-exclude] [--json]
rummage-core folders remove <folder> [--json]
```

| Flag | Description |
|---|---|
| `<folder>` | Relative paths resolve from the current directory. `add` requires an existing local folder that neither contains nor is inside an already indexed folder; `set` and `remove` require an indexed folder |
| `--types` | File types for content recognition: `document`, `image`, `audio`, `video` (comma-separated). Applies across all folders; unlisted types are indexed by file name only |
| `--exclude` | One exclusion rule using `.gitignore` syntax (`node_modules` matches at any depth, `/drafts` matches only at the folder root, `*.tmp` uses wildcards); repeatable. `set` replaces all existing rules |
| `--no-exclude` | Clear all exclusion rules (Windows PowerShell 5.1 does not pass empty string arguments to executables, so do not use `--exclude ""`) |

`folders` lists content recognition file types, indexing progress, and each folder's file count and exclusion rules; exits with code `1` when no folders are indexed. `remove` removes only the index and never deletes files.
JSON: `folders` returns `{"protocol":3,"kinds":[…],"roots":[{"id","path","offline","missing","files","excludes"}],"index":{…}|null}`; `add` and `set` return `{"protocol":3,"message":…,"root":{…}}`; `remove` returns `{"protocol":3,"message":…}`.

## settings

```
rummage-core settings [<key>] [--json]
rummage-core settings set <key> <value> [--json]
```

Lists each setting's key, current value, default, allowed range or choices, whether changing it triggers reindexing, plus its label and description. Value format: booleans use `true` / `false`; named choices accept either the numeric value or the choice label (for example `settings set video_preset Actions`). Out-of-range values exit with code `2`.
Changing a setting that affects the index triggers background reindexing for the affected file types; the existing index remains searchable in the meantime.
JSON: `settings` returns `{"protocol":3,"settings":[{"key","group","section","kind","default","affectsIndex","indexKinds","label","help","basis","platform","value"}]}`; `settings set` returns `{"protocol":3,"key","value","changed","rebuild":[…],"message"}`.

Device selection, model download/removal, clearing the index, and changing the data folder cannot be performed from the command line.

## pause, resume

```
rummage-core pause [--minutes <minutes>] [--json]
rummage-core resume [--json]
```

Pauses indexing. `--minutes` accepts `1`–`10080` and automatically resumes when the timer expires; omitting it stays paused until `resume`. Searching continues to work while paused, and the pause state persists across restarts. `resume` clears manual pause only; automatic pause rules (battery power, fullscreen, low disk space) still apply according to settings. JSON: `{"protocol":3,"message":…}`.

## failed

```
rummage-core failed [--json]
rummage-core failed retry [--json]
```

`failed` lists up to the 100 most recent files that failed to index along with reasons, total count, and retryable count (encrypted documents cannot be retried); exits with code `1` when there are no failed files.
`failed retry` re-queues all retryable files; exits with code `1` when none are retryable.
JSON: `failed` returns `{"protocol":3,"total","retryable","files":[{"fileId","name","path","kind","reason","failedAt","retryable"}]}`; `failed retry` returns `{"protocol":3,"message":…}`.

## Exit Codes

| Code | Meaning |
|---|---|
| `0` | Results found, or operation succeeded |
| `1` | No results, stale hit, no indexed text, no indexed folders, or no failed files |
| `2` | Error: invalid arguments, not a Rummage data folder, unable to reach the background service, or request rejected; reason is written to stderr |

## Encoding

- Non-ASCII output displays normally in an interactive console.
- When output is piped or captured, it is UTF-8. Windows PowerShell 5.1 defaults to the system code page when capturing stdout, so run `[Console]::OutputEncoding = [Text.Encoding]::UTF8` first; PowerShell 7 and Git Bash do not need this.
- `--json` emits pure ASCII (non-ASCII characters escaped as `\uXXXX`), so `ConvertFrom-Json`, `jq`, and Python's `json` module decode it cleanly under any code page.
