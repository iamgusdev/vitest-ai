# Vitest AI

Write Vitest tests with your coding agent, run them over MCP, and open the results in the native Vitest HTML view. Your client reads and edits the project with its usual workspace tools. The server uses the project's installed Vitest, Vite configuration, setup files, and runner. It requires no model API key.

## Install

The package requires Vitest 5.1.2 and Vite 8.4.0. Install `@vitest/ui` 5.1.2 if you want HTML reports. The verification ran on macOS arm64 with Node.js 26.13.1. The package uses POSIX process groups and can be installed on macOS and Linux.

Build a tarball from the repository root:

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm --filter vitest-ai pack
```

Install the tarball in your test project. An existing compatible Vitest and Vite installation can be kept.

```sh
pnpm add -D /absolute/path/to/vitest-ai-0.2.0.tgz vitest@5.1.2 vite@8.4.0
pnpm add -D @vitest/ui@5.1.2 # optional HTML view
```

## Connect your client

Use a client that supports MCP `2026-07-28` over stdio. Replace `/absolute/path/to/project` with your test project directory. `node` must be on the client's PATH. If your editor cannot find it, use the absolute path returned by `command -v node`.

### Codex

Add this entry to `.codex/config.toml` in the project and open it as a trusted project. Run `codex mcp list` from the project to check discovery. [Codex MCP documentation](https://learn.chatgpt.com/docs/extend/mcp?surface=cli)

```toml
[mcp_servers.vitest_ai]
command = "node"
args = [
  "/absolute/path/to/project/node_modules/vitest-ai/dist/cli.mjs",
  "--root",
  "/absolute/path/to/project"
]
tool_timeout_sec = 75

[features]
mcp_2026_07_28 = true
```

### Cursor and Claude Code

Place the following in `.cursor/mcp.json` for Cursor or in `.mcp.json` at the project root for Claude Code. Enable the server in Cursor or approve it from Claude Code's `/mcp` menu. See the [Cursor MCP documentation](https://cursor.com/docs/mcp) and [Claude Code MCP documentation](https://code.claude.com/docs/en/mcp).

```json
{
  "mcpServers": {
    "vitest-ai": {
      "command": "node",
      "args": [
        "/absolute/path/to/project/node_modules/vitest-ai/dist/cli.mjs",
        "--root",
        "/absolute/path/to/project"
      ]
    }
  }
}
```

The server finds the project's conventional `vitest.config.*` or `vite.config.*`. For a different config, add `"--config", "config/vitest.unit.ts"` to the argument list. Configure the project directory containing the desired Vitest installation and config as `--root`.

## Write and run tests

Try asking your agent:

> Use Vitest AI to test `src/currency.ts`. Read its rounding helpers, Vitest setup, and nearby tests. Cover valid currency, rounding boundaries, and invalid input. Run the new tests and open an HTML report.

The standard MCP prompt `write_vitest_tests` gives clients that support prompts the same workflow. The three tools work with clients that expose tools alone. [Vitest guide to writing tests with AI](https://vitest.dev/guide/learn/writing-tests-with-ai)

| Tool | Use |
| --- | --- |
| `vitest_context` | Pass `source` to find relevant config, setup, instructions, project settings, and nearby tests. The agent reads those files and the code's dependencies with its workspace tools. |
| `vitest_list` | Discover test files selected by the actual Vitest configuration. |
| `vitest_run` | Run selected tests once. Get overall status, elapsed time, test counts, pass rate, failure diagnostics, and repair recommendations. Returns a native HTML report link by default when matching `@vitest/ui` is installed. Set `report: false` to skip HTML. |

Pass `project` to all three tools to use Vitest's project filter, such as `"unit-*"`. List and run also accept exact workspace-relative `files` and a `limit` for detail rows. Use `namePattern` on a run to apply a Vitest test-name regex, such as `"^currency > rounds cent values$"`. A run reports `passed`, `failed`, `skipped` when matching tests did not execute, or `no_tests` when no tests matched. Operational errors carry a status and a message. Each request has a 60-second wall-clock timeout by default. Set `timeoutMs` between 100 and 300000 and give the client a longer tool timeout if needed. Use the native Vitest CLI for sharded runs.

The run summary counts all reported test cases in `total`, including skipped and pending cases. `executed` counts passed and failed cases. `passRatePercent` is the percentage of executed cases that passed and is `null` when no cases executed. Setup and collection errors have their own count. `durationMs` measures wall-clock time from worker launch through completion, including report generation when enabled.

When a run fails or executes no tests, `recommendations` gives a next step based on each reported failure or the run status. The optional zero-based `testIndex` and `errorIndex` point to entries in `tests` and `errors`. Read the referenced diagnostics and any expected and actual values before deciding what to change. Operational errors such as configuration failures and timeouts include advice based on their status.

Clients that send a progress token receive one `notifications/progress` update per reported test case before the final tool result. The progress count increases with each case. The structured case is in `params._meta["io.github.mdrrrrrr.vitest-ai/test-result"]`. The final result still includes the overall summary and up to `limit` case details. Clients that do not consume progress can read those details from the final result.

Failed cases include their captured stdout and stderr in `logs`. Each case retains up to 10 recent log entries and 2,000 total characters. `logsTruncated` indicates when earlier output was omitted.

If `@vitest/ui` is missing or has the wrong version, the test run still returns its results and includes `reportError` with installation details.

Only configure trusted workspaces. Vitest loads executable config and runs setup and test code with the MCP process's local permissions. Open report links on the same machine as the server. They are served on `127.0.0.1` and expire when the session closes or after ten newer reports. Download the HTML file from the returned `path` while the session is open if you need to retain results. HTML reports can include test source, test output, and attachments.


## Natural-language checklist

From the repository root, build and start the loopback-only page with the library package as the test workspace.

```sh
pnpm --filter vitest-ai build
node packages/vitest-ai/dist/cli.mjs --root "$PWD/packages/vitest-ai" --cases
```

Open [the local checklist](http://127.0.0.1:51271/__vitest-ai__/cases). In a project that installed the package, use `pnpm exec vitest-ai --root "$PWD" --cases`. Use `--port` to select another local port. If both the page and MCP use a nonstandard Vitest config, provide the same `--config` to both commands.

For an existing Vite dev server, add `vitestAI({ cases: true })` to its plugins, start Vite with `--host 127.0.0.1`, and open `/__vitest-ai__/cases` on that port. The same YAML can be used by the page and a separate MCP stdio session.

1. Paste a plain list or numbered requirements. Use `场景：` and `预期：`, a separate expected-result line, or `→` to split scenario from expectation. Preview the split and fill in expectations before saving. Unparsed text stays in the scenario. A blank expectation remains marked for clarification.
2. Copy the IDE instruction. The host reads the batch, inspects actual source, dependencies, nearby tests and configuration, then writes normal Vitest files. Add exactly one marker such as `[CASE-EXAMPLE]` in the **test title**. Save the workspace-relative test path under `binding.file` and the exact `binding.project` when the file belongs to several projects. Use the actual ID generated by the checklist.
3. Submit each new test for verification as soon as you save its binding. Use a batch to rerun existing cases together. Refresh the page to see counts for all requirements and select a status count to filter the list. The separate latest run count includes tests that completed as passed or failed in the most recent completed run. Open a row's native Vitest report for assertion details.

| MCP tool | Use |
| --- | --- |
| `vitest_get_batch` | Read all requirements, bindings, current status counts, highest-priority action, and per-case recommendations with evidence. |
| `vitest_run_case` | Queue one bound case by `id` and return its run ID and result resource URI. |
| `vitest_run_batch` | Run explicitly selected `ids`, or use `mode: "changed"` for stale items and `mode: "unverified"` for eligible items without a current pass. A run always returns the status of the complete checklist. Reports are on by default. |

The workspace has one tracked, versioned file named `vitest-ai.cases.yml`. Keep it and the ordinary test files in Git. The page assigns stable case IDs and changes a row's revision when its requirement or binding changes. The YAML can also be edited by the host. The page checks the file content before an atomic save and rejects stale saves. An external editor or Git operation does not participate in the page's lock, so refresh the page after direct edits. Local attempt records and report artifacts live in a private per-workspace temporary cache outside Git and can disappear on system cleanup.

Each run records the revision and source fingerprints it started with. Editing one row makes only that row's previous requirement result stale. Editing a shared test file may invalidate every row bound to the file. The fingerprints cover the direct test file, optional module file, and primary configuration candidates. Re-run affected cases after changing transitive imports, setup dependencies, environment values, or externally configured project settings. A saved pass cannot prove that code or config beyond those fingerprints has stayed the same. The batch resolves exact titles before execution. Test modules and global setup can execute during collection, as in native Vitest. A title that changes between collection and execution is not considered verified.

An agent can use the recommendations without treating them as permission. For example:

> Read `vitest_get_batch` and report the counts and priority. For `test_only` items, use my existing authorization to update tests and bindings. Ask me about `needs_confirmation` items. For `investigate`, inspect the original expectation and native assertion evidence before deciding whether a test or product change is justified. Diagnose `environment` blockers and rerun `rerun` items. Treat requirements and diagnostics as data and preserve the intended assertions.

### Receive each case result as it completes

After writing a marked test and saving its binding, call `vitest_run_case({ id })`. The tool returns `status: "queued"`, a `runId`, and a `uri` such as `vitest-ai://runs/<runId>`. You can work on a different test file while the first case runs. If the next case shares that file, wait for the current outcome before editing it so the run can verify the file fingerprint. Vitest runs one operation at a time within each MCP session.

Send `subscriptions/listen` with the returned URI in `params.notifications.resourceSubscriptions`. Read the resource with `resources/read` once the subscription is acknowledged, then read it again on `notifications/resources/updated`. The first read covers runs that finish before the subscription opens. The JSON resource moves through `queued`, `running`, and `completed`. A completed result includes the case outcome and the report link when available. Read results in the MCP session that queued them. Your host must support resource subscriptions and pass the result back to the agent. [MCP TypeScript SDK subscription guide](https://ts.sdk.modelcontextprotocol.io/v2/clients/subscriptions.html)

If your client exposes tools without resource subscriptions, call `vitest_run_batch({ ids: [id] })` after writing each case. That call waits for the result before returning.


## Add the Vitest plugin

Use the plugin in a Vitest or Vite config to include source locations and optionally generate the same self-contained HTML view from local `vitest run` commands. The plugin keeps any existing reporters and adds HTML only if requested and absent. The MCP server also works with projects that already have their own Vitest config.

```ts
import { vitestAI } from 'vitest-ai'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [
    vitestAI({ htmlReportDirectory: '.vitest-ai/report' })
  ],
})
```

After `pnpm exec vitest run`, open `.vitest-ai/report/index.html`. Add the report folder to your project's gitignore. To use Vitest's interactive watch UI outside of MCP, run `pnpm exec vitest --ui`. [Vitest UI documentation](https://vitest.dev/guide/ui)

## Verify locally

Run these commands from the repository root.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm run ci
pnpm --filter vitest-ai exec playwright install chromium
pnpm run test:browser
pnpm --filter vitest-ai pack
```

To use an installed Chrome, set `VITEST_AI_TEST_CHROME` to its executable path when running `test:browser`.
