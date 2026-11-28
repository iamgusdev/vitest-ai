export const casePage = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Vitest AI · 用例清单</title>
  <link rel="stylesheet" href="/__vitest-ai__/cases/style.css">
  <script type="module" src="/__vitest-ai__/cases/browser.mjs"></script>
</head>
<body>
  <header class="app-bar">
    <div class="app-bar-inner">
      <span class="brand"><span class="brand-mark" aria-hidden="true"></span>Vitest AI</span>
      <button id="refresh" class="quiet" type="button"><span class="icon" aria-hidden="true">↻</span>刷新</button>
    </div>
  </header>
  <main>
    <div class="page-heading">
      <div>
        <h1>用例清单</h1>
        <p>整理测试需求，交给 IDE 编写和运行测试，再回到这里核对结果。</p>
      </div>
      <button id="import-button" class="primary" type="button" aria-haspopup="dialog" disabled><span class="icon" aria-hidden="true">+</span>导入需求</button>
    </div>
    <div id="notice" class="notice" role="status"></div>
    <p id="loading" class="muted">正在读取清单…</p>
    <section id="status-overview" aria-labelledby="status-title" hidden>
      <h2 id="status-title">验证概览</h2>
      <div id="summary" class="metrics" role="group" aria-label="按用例状态筛选"></div>
      <div id="other-statuses" class="status-filters" role="group" aria-label="按其他状态筛选" hidden></div>
    </section>
    <aside id="priority" class="priority" aria-labelledby="priority-title" hidden>
      <div>
        <h2 id="priority-title">优先处理</h2>
        <p id="priority-text"></p>
      </div>
      <button id="priority-button" type="button" aria-pressed="false">查看优先条目</button>
    </aside>

    <section id="case-list" class="workspace" aria-labelledby="list-title" hidden>
      <div class="workspace-heading">
        <div>
          <h2 id="list-title" tabindex="-1">用例列表</h2>
          <p id="latest-run" class="muted" aria-live="polite">最近一次 Vitest 运行：暂无</p>
        </div>
        <div id="ide-actions" class="ide-actions" hidden>
          <label id="scope-field" class="scope-field">指令范围
            <select id="scope">
              <option value="all">全部用例</option>
              <option value="changed">待重跑</option>
              <option value="unverified">未通过验证</option>
            </select>
          </label>
          <span id="selected-scope" class="muted" role="status"></span>
          <button id="copy-instructions" type="button">复制 IDE 指令</button>
        </div>
      </div>

      <p id="copy-notice" class="muted copy-notice" role="status"></p>
      <div id="clipboard-fallback" class="clipboard-fallback" hidden>
        <label for="ide-instructions">IDE 指令</label>
        <textarea id="ide-instructions" rows="4" readonly></textarea>
      </div>
      <div id="selection" class="selection" hidden>
        <label id="select-all-field" class="check-field"><input id="select-all" type="checkbox">选择当前列表</label>
        <button id="clear-selection" class="quiet" type="button" hidden>清除选择</button>
      </div>

      <div id="table-wrap" class="table-wrap" hidden>
        <table aria-label="用例明细" role="table">
          <colgroup><col class="check-col"><col class="scenario-col"><col class="binding-col"><col><col class="action-col"></colgroup>
          <thead><tr><th scope="col"><span class="visually-hidden">选择</span></th><th scope="col">场景与预期</th><th scope="col">关联代码</th><th scope="col">验证结果</th><th scope="col">操作</th></tr></thead>
          <tbody id="cases" role="rowgroup"></tbody>
        </table>
      </div>
      <div id="empty" class="empty" hidden>
        <span class="empty-mark" aria-hidden="true"></span>
        <h3 id="empty-title"></h3>
        <p id="empty-description"></p>
      </div>
    </section>
  </main>

  <dialog id="import-panel" aria-labelledby="import-title">
    <h1 id="import-title">导入需求</h1>
    <div id="import-notice" class="notice" role="status"></div>
    <form id="import-form">
      <label for="intake">需求文本</label>
      <p id="intake-hint" class="muted field-hint">每行写一个场景，用「→」或「预期：」分隔预期结果。可以直接粘贴已有的编号列表。</p>
      <textarea id="intake" rows="7" aria-describedby="intake-hint" placeholder="1. 提交空表单 → 显示必填提示" required maxlength="60000" autofocus></textarea>
      <div class="form-actions">
        <button id="cancel-import" class="quiet" type="button">取消</button>
        <button class="primary" type="submit">预览拆分</button>
      </div>
    </form>
    <form id="preview-form" hidden>
      <p class="muted field-hint">核对场景和预期。预期留空的用例会标记为待澄清。</p>
      <div id="preview-list"></div>
      <div class="form-actions">
        <button id="back-to-intake" class="quiet" type="button">返回编辑</button>
        <button id="cancel-preview" class="quiet" type="button">取消</button>
        <button class="primary" type="submit">确认写入清单</button>
      </div>
    </form>
  </dialog>

  <dialog id="edit-panel" aria-labelledby="edit-title">
    <h1 id="edit-title">编辑用例</h1>
    <div id="edit-notice" class="notice" role="status"></div>
    <form id="edit-form">
      <div class="form-field">
        <label for="edit-scenario">场景</label>
        <textarea id="edit-scenario" rows="3" required maxlength="2000" autofocus></textarea>
      </div>
      <div class="form-field">
        <label for="edit-expected">预期</label>
        <textarea id="edit-expected" rows="3" maxlength="2000"></textarea>
      </div>
      <fieldset>
        <legend>关联代码</legend>
        <p id="paths-hint" class="muted field-hint">路径相对于项目目录。Vitest 项目只在需要区分同一文件所属的项目时填写。</p>
        <div class="field-grid">
          <label>源码路径<input id="edit-module" aria-describedby="paths-hint" placeholder="src/currency.ts" maxlength="500"></label>
          <label>测试文件<input id="edit-file" aria-describedby="paths-hint" placeholder="src/currency.test.ts" maxlength="500"></label>
          <label>Vitest 项目<input id="edit-project" placeholder="unit" maxlength="200"></label>
        </div>
      </fieldset>
      <div class="form-actions">
        <button id="cancel-edit" class="quiet" type="button">取消</button>
        <button class="primary" type="submit">保存用例</button>
      </div>
    </form>
  </dialog>
</body>
</html>`
