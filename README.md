# Vitest AI

Write and run Vitest tests with your coding agent over MCP, then inspect the results in the native Vitest HTML view.

| Path | Purpose |
| --- | --- |
| [`packages/vitest-ai`](./packages/vitest-ai) | Vitest plugin, MCP server, CLI, and natural-language checklist |
| [`apps/test-app`](./apps/test-app) | Vite, Vue 3, and Element Plus workbench for exercising the MCP workflow |

The [Vitest AI guide](./packages/vitest-ai/README.md) covers package installation, MCP client configuration, and reporting.

## Run the test app

Use a Node.js version supported by `package.json` and pnpm 12.23.0.

```sh
pnpm install --frozen-lockfile --ignore-scripts
pnpm dev
```

Open the app at [localhost:5173](http://127.0.0.1:5173/) and its [Vitest AI checklist](http://127.0.0.1:5173/__vitest-ai__/cases). The app loads four sample tickets into memory at startup.

## Run the natural-language cases over MCP

```sh
pnpm --filter @vitest-ai/test-app test:browser:install
pnpm cases:run
```

The [case manifest](./apps/test-app/vitest-ai.cases.yml) pairs each scenario and expected result with a marked [Vitest Browser Mode test](./apps/test-app/test/tickets.browser.test.ts). The runner calls `vitest_get_batch` and `vitest_run_batch` on the local stdio server and saves the self-contained native HTML report to `apps/test-app/.vitest-ai/report/index.html`.

For an MCP client, build with `pnpm --filter vitest-ai build` and use the CLI at `packages/vitest-ai/dist/cli.mjs` with `--root` set to the absolute path to `apps/test-app`. The [client configuration guide](./packages/vitest-ai/README.md#connect-your-client) has examples.

## Verify and pack

```sh
pnpm run ci
pnpm test:browser
pnpm --filter vitest-ai pack
```

Set `VITEST_AI_TEST_CHROME` to use an installed Chrome for the library's browser tests. The test app uses the Chromium installed by Playwright.
