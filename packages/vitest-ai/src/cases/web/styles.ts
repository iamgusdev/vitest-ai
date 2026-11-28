export const caseStyles = `* { box-sizing: border-box; }
:root {
  color-scheme: light;
  font-family: system-ui, "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 100%;
  line-height: 1.55;
  color: #1b2522;
  background: #f5f8f6;
  --surface: #fff;
  --subtle: #f6f9f7;
  --border: #dee7e1;
  --control-border: #76877d;
  --muted: #52635b;
  --accent: #008039;
  --accent-dark: #005f3b;
  --accent-soft: #e6f6ee;
  --success: #166534;
  --success-soft: #e6f5e8;
  --danger: #9a3149;
  --danger-soft: #faeaf0;
  --warning: #805418;
  --warning-soft: #fff2d8;
  --warning-line: #a36e21;
  --radius-control: .55rem;
  --radius-panel: .95rem;
  --gutter: clamp(1rem, 4vw, 2.5rem);
  --content-width: 76rem;
}
body { margin: 0; }
.app-bar { background: var(--surface); border-block-end: 1px solid var(--border); }
.app-bar-inner, main { max-inline-size: var(--content-width); margin-inline: auto; padding-inline: var(--gutter); }
.app-bar-inner { display: flex; align-items: center; justify-content: space-between; min-block-size: 4rem; }
.brand { display: inline-flex; align-items: center; gap: .65rem; font-size: 1rem; font-weight: 700; }
.brand-mark {
  display: grid;
  place-items: center;
  inline-size: 2rem;
  block-size: 2rem;
  background: #103127;
  color: #22ff84;
  border-radius: .65rem;
}
.brand-mark::before {
  content: "";
  display: block;
  inline-size: .5rem;
  block-size: .9rem;
  border: solid currentColor;
  border-width: 0 .15rem .15rem 0;
  transform: rotate(42deg) translate(-.1rem, -.08rem);
}
main { padding-block: clamp(1.25rem, 4vw, 2.5rem) 4rem; }
.page-heading { display: flex; align-items: center; justify-content: space-between; gap: 1rem 2rem; flex-wrap: wrap; margin-block-end: 1.5rem; }
.page-heading h1 { margin: 0; font-size: clamp(1.9rem, 1.45rem + 1.6vw, 2.65rem); line-height: 1.2; letter-spacing: -.04em; }
.page-heading p { margin: .55rem 0 0; color: var(--muted); max-inline-size: 35em; }
h2, h3 { margin: 0; line-height: 1.35; font-size: 1rem; }
.muted { color: var(--muted); font-size: .875rem; }
button, input, select, textarea { font: inherit; color: inherit; }
button, select, textarea, input:not([type=checkbox]) {
  border: 1px solid var(--control-border);
  border-radius: var(--radius-control);
  background: var(--surface);
}
button, select { min-block-size: 2.5rem; padding: .42rem .8rem; font-size: .875rem; }
button { display: inline-flex; align-items: center; justify-content: center; gap: .45rem; border-color: #bccdc3; font-weight: 700; cursor: pointer; }
button:hover { border-color: var(--accent); background: var(--subtle); }
button:disabled, select:disabled { opacity: .6; cursor: default; }
button.primary { background: var(--accent); color: var(--surface); border-color: var(--accent); }
button.primary:hover { background: var(--accent-dark); border-color: var(--accent-dark); }
button.quiet { background: transparent; border-color: transparent; color: var(--muted); }
button.quiet:hover { background: var(--accent-soft); color: var(--accent-dark); }
.icon { font-size: 1.2em; line-height: 1; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 3px; }
a { color: var(--accent-dark); text-underline-offset: .2em; }
#status-title { margin-block-end: .75rem; }
.metrics { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 10rem), 1fr)); gap: .75rem; }
.metric {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: .3rem;
  padding: .7rem 1rem;
  border-color: var(--border);
  border-radius: .75rem;
  text-align: start;
}
.metric-label { display: flex; align-items: center; gap: .4rem; color: var(--muted); font-weight: 400; }
.metric-value { font-size: 1.65rem; line-height: 1.2; font-variant-numeric: tabular-nums; }
.metric[aria-pressed=true], .status-filters button[aria-pressed=true] {
  color: var(--accent-dark);
  background: var(--accent-soft);
  border-color: var(--accent);
  box-shadow: inset 0 -.15rem var(--accent);
}
.metric[aria-pressed=true] .metric-label { color: var(--accent-dark); }
.metric[data-status] .metric-label::before, .status::before {
  content: "";
  display: inline-block;
  inline-size: .42rem;
  block-size: .42rem;
  flex: none;
  border-radius: 50%;
  background: currentColor;
}
.metric[data-status=passed] .metric-label::before { color: var(--success); }
.metric[data-status=failed] .metric-label::before { color: var(--danger); }
.metric[data-status=needs_clarification] .metric-label::before, .metric[data-status=stale] .metric-label::before { color: var(--warning); }
.status-filters { display: flex; flex-wrap: wrap; gap: .4rem; margin-block-start: .75rem; }
.status-filters button { min-block-size: 2rem; padding: .25rem .65rem; border-color: var(--border); border-radius: 2rem; }
.priority {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: .65rem 1rem;
  padding: .85rem 1rem;
  margin-block-start: 1.25rem;
  border: 1px solid #e7ca91;
  border-inline-start: 3px solid var(--warning-line);
  border-radius: .65rem;
  background: var(--warning-soft);
  color: var(--warning);
}
.priority p { margin: .2rem 0 0; font-size: .875rem; }
.priority button { color: var(--warning); border-color: var(--warning-line); }
.priority button:hover { background: var(--warning-soft); }
.priority button[aria-pressed=true] { background: var(--warning); color: var(--surface); border-color: var(--warning); }
.workspace { margin-block-start: 1.25rem; background: var(--surface); border: 1px solid var(--border); border-radius: var(--radius-panel); }
.workspace-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .85rem 1rem;
  flex-wrap: wrap;
  padding: 1rem 1.25rem;
}
.workspace-heading p { margin: .25rem 0 0; }
.ide-actions { display: flex; align-items: center; gap: .65rem; flex-wrap: wrap; }
.scope-field { display: inline-flex; align-items: center; gap: .5rem; color: var(--muted); font-size: .875rem; }
#selected-scope:empty { display: none; }
.copy-notice { margin: 0; }
.copy-notice:not(:empty) { padding: 0 1.25rem .7rem; }
.clipboard-fallback { padding: 0 1.25rem 1rem; }
.clipboard-fallback textarea { margin-block-start: .35rem; }
.selection {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: .5rem;
  min-block-size: 2.65rem;
  padding: .15rem 1.25rem;
  border-block-start: 1px solid var(--border);
}
.check-field, .row-check { display: inline-flex; align-items: center; gap: .5rem; min-block-size: 2.25rem; cursor: pointer; }
.row-check { justify-content: center; min-inline-size: 2.25rem; }
input[type=checkbox] { inline-size: 1rem; block-size: 1rem; margin: 0; accent-color: var(--accent); cursor: pointer; }
.table-wrap { container-type: inline-size; }
table { width: 100%; table-layout: fixed; border-collapse: collapse; text-align: start; }
.check-col { width: 3.25rem; }
.scenario-col { width: 38%; }
.binding-col { width: 23%; }
.action-col { width: 7.5rem; }
thead { background: var(--subtle); color: var(--muted); font-size: .8125rem; }
th, td { padding: .85rem .65rem; text-align: start; vertical-align: top; border-block-start: 1px solid var(--border); }
thead th { padding-block: .6rem; font-weight: 700; }
tr > :first-child { padding-inline: .35rem; text-align: center; }
tr > :last-child { padding-inline-end: 1.25rem; }
tbody tr:hover { background: var(--subtle); }
tbody th { font-weight: 400; }
.case-id { color: var(--muted); font: .75rem ui-monospace, "SF Mono", monospace; letter-spacing: .015em; }
.scenario, .expected, .message, .advice p { white-space: pre-wrap; overflow-wrap: anywhere; }
.scenario { margin-block: .25rem; font-weight: 700; }
.expected, .binding, .message { color: var(--muted); font-size: .875rem; }
.expected { margin: .25rem 0 0; }
.binding { margin: 0; }
.binding + .binding { margin-block-start: .55rem; }
.binding a { display: block; overflow-wrap: anywhere; font-family: ui-monospace, "SF Mono", monospace; font-size: .8125rem; }
.binding-kind { display: block; font-size: .75rem; }
.status {
  display: inline-flex;
  align-items: center;
  gap: .4rem;
  padding: .18rem .6rem;
  border-radius: 2rem;
  background: var(--subtle);
  color: var(--muted);
  font-size: .8125rem;
}
.status[data-status=passed] { background: var(--success-soft); color: var(--success); }
.status[data-status=failed], .status[data-status=error] { background: var(--danger-soft); color: var(--danger); }
.status[data-status=stale], .status[data-status=needs_clarification], .status[data-status=timeout] { background: var(--warning-soft); color: var(--warning); }
.advice, .report-link, .message { margin-block-start: .45rem; font-size: .8125rem; }
.report-link { display: block; width: fit-content; }
.advice summary { width: fit-content; color: var(--accent-dark); cursor: pointer; }
.advice p { margin: .35rem 0 0; }
.edit-action { min-block-size: 2.25rem; white-space: nowrap; }
.empty { padding: 2.5rem 1rem 3rem; border-block-start: 1px solid var(--border); text-align: center; }
.empty-mark {
  display: grid;
  place-items: center;
  inline-size: 3rem;
  block-size: 3rem;
  margin: 0 auto .85rem;
  border-radius: .85rem;
  background: var(--accent-soft);
  color: var(--accent);
}
.empty-mark::before {
  content: "";
  inline-size: .9rem;
  block-size: 1.2rem;
  border: 1.5px solid currentColor;
  border-radius: .2rem;
  background: linear-gradient(currentColor 0 0) center .35rem / .45rem 1px no-repeat,
    linear-gradient(currentColor 0 0) center .65rem / .45rem 1px no-repeat;
}
.empty p { max-inline-size: 32em; margin: .4rem auto 0; color: var(--muted); font-size: .875rem; }
.notice:empty { margin: 0; padding: 0; border: 0; }
.notice {
  margin-block-end: 1rem;
  padding: .65rem .85rem;
  border: 1px solid #bbdfcc;
  border-radius: var(--radius-control);
  background: var(--accent-soft);
  color: var(--accent-dark);
  font-size: .875rem;
  overflow-wrap: anywhere;
}
.notice[data-error] { background: var(--danger-soft); border-color: #f1ccd6; color: var(--danger); }
dialog {
  inline-size: min(43rem, calc(100% - 2rem));
  max-block-size: calc(100dvh - 2rem);
  padding: 1.5rem;
  border: 1px solid var(--border);
  border-radius: var(--radius-panel);
  background: var(--surface);
  color: inherit;
  box-shadow: 0 1rem 3rem #15281f33;
}
dialog:modal { overscroll-behavior: contain; }
dialog::backdrop { background: #15281f68; overflow: hidden; overscroll-behavior: contain; }
dialog h1 { margin: 0 0 1rem; font-size: 1.35rem; line-height: 1.25; }
label, legend { font-size: .875rem; }
.field-hint { margin: .25rem 0 .65rem; max-inline-size: 35em; }
input:not([type=checkbox]), textarea { display: block; inline-size: 100%; padding: .6rem .75rem; }
textarea { resize: vertical; }
.form-field + .form-field { margin-block-start: .85rem; }
.form-field textarea, .field-grid input, .preview-row textarea { margin-block-start: .35rem; }
fieldset { min-inline-size: 0; margin: 1rem 0 0; padding: .65rem 0 0; border: 0; border-block-start: 1px solid var(--border); }
legend { padding: 0 .6rem 0 0; font-weight: 700; }
.field-grid, .preview-row { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: .85rem; }
.preview-row { grid-template-columns: repeat(2, minmax(0, 1fr)); padding: .7rem 0; border-block-end: 1px solid var(--border); }
#preview-list { max-block-size: min(24rem, 48dvh); overflow: auto; padding-inline: .25rem; }
.form-actions { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: .5rem; margin-block-start: 1rem; }
.visually-hidden { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
[hidden] { display: none !important; }
@media (max-width: 49rem) {
  .metrics { grid-template-columns: repeat(3, minmax(0, 1fr)); }
}
@container (max-width: 44rem) {
  table, tbody { display: block; }
  thead, colgroup, .binding-cell.is-empty { display: none; }
  tbody tr {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr) auto;
    gap: .45rem .5rem;
    align-items: start;
    padding: .85rem .7rem;
    border-block-start: 1px solid var(--border);
  }
  tbody tr > th, tbody tr > td { padding: 0; border: 0; }
  tbody tr > :first-child, tbody tr > :last-child { padding-inline: 0; }
  .row-check { min-inline-size: 2rem; }
  .scenario-cell, .binding-cell { grid-column: 2 / -1; }
  .result-cell { grid-column: 2; }
}
@media (max-width: 31rem) {
  .app-bar-inner { min-block-size: 3.35rem; }
  .page-heading { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: .45rem .65rem; margin-block-end: 1.25rem; }
  .page-heading > div { display: contents; }
  .page-heading p { grid-column: 1 / -1; grid-row: 2; margin: 0; font-size: .875rem; }
  .page-heading button { grid-column: 2; grid-row: 1; }
  .metric { padding: .65rem; }
  .metric-value { font-size: 1.35rem; }
  .metrics { gap: .45rem; }
  .workspace-heading, .selection { padding-inline: .85rem; }
  .field-grid, .preview-row { grid-template-columns: minmax(0, 1fr); gap: .6rem; }
  dialog { padding: 1.1rem; }
}
@media (pointer: coarse) {
  button, select, .check-field, .row-check { min-block-size: 2.75rem; }
}
@media (forced-colors: active) {
  .metric[aria-pressed=true], .status-filters button[aria-pressed=true], .priority button[aria-pressed=true] {
    border-color: Highlight;
    border-style: dashed;
  }
  :focus-visible { outline-color: Highlight; }
}
`
