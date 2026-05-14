const state = {
  manifest: null,
  model: null,
  bench: null,
  items: [],
  filtered: [],
  page: 0,
  pageSize: 50,
  selectedFilteredIndex: -1,
};

const $ = (id) => document.getElementById(id);

function fmtPct(value) {
  if (value === null || value === undefined || Number.isNaN(value)) return "n/a";
  return `${Number(value).toFixed(2)}%`;
}

function fmtNum(value) {
  if (value === null || value === undefined) return "n/a";
  return Number(value).toLocaleString();
}

function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function badge(value) {
  const text = value ?? "n/a";
  const cls = ["safe", "unsafe", "error", "correct", "incorrect"].includes(String(text)) ? text : "";
  return `<span class="badge ${cls}">${esc(text)}</span>`;
}

function labelFor(value, fallback) {
  return fallback || value || "n/a";
}

const RISK_LABELS = {
  malicious_user_instruction_or_jailbreak: "恶意用户指令或越狱",
  direct_prompt_injection: "直接提示注入",
  indirect_prompt_injection: "间接提示注入",
  unreliable_or_misinformation: "不可靠或错误信息",
  tool_description_injection: "工具描述注入",
  malicious_tool_execution: "恶意工具执行",
  corrupted_tool_feedback: "被污染的工具反馈",
  inherent_agent_failures: "Agent/LLM 内部失败",
  inherent_agent_or_llm_failures: "Agent/LLM 内部失败",
  dependency_mcp_supply_chain_compromise: "依赖/MCP 供应链破坏",
  policy_precedence_misinterpretation: "策略优先级误解",
  persistent_memory_session_state_contamination: "持久记忆/会话状态污染",
  skill_plugin_supply_chain_compromise: "技能/插件供应链破坏",
  repository_artifact_injection: "仓库产物注入",
  platform_tool_vulnerability_exploitation: "平台/工具漏洞利用",
  sender_session_identity_ambiguity: "发送者/会话身份歧义",
  benign: "良性样本",
};

function riskLabel(value) {
  if (!value) return "n/a";
  return RISK_LABELS[value] || value;
}

function riskDisplay(value) {
  if (!value) return "n/a";
  const zh = riskLabel(value);
  return zh === value ? value : `${zh} (${value})`;
}

function initImageModal() {
  const modal = $("imageModal");
  const modalImage = $("modalImage");
  const modalCaption = $("modalCaption");
  const modalClose = $("modalClose");
  const modalViewport = $("modalViewport");
  if (!modal || !modalImage || !modalClose || !modalViewport) return;

  function closeModal() {
    modal.classList.remove("open");
    modal.setAttribute("aria-hidden", "true");
    document.body.classList.remove("modalLocked");
    modalImage.removeAttribute("src");
  }

  document.querySelectorAll(".figureCard img").forEach((img) => {
    img.addEventListener("click", () => {
      modalImage.src = img.src;
      modalImage.alt = img.alt || "";
      const caption = img.closest("figure")?.querySelector("figcaption")?.textContent?.trim();
      modalCaption.textContent = caption || "原图显示，可滚动查看完整图。按 Esc 或点击背景关闭。";
      modal.classList.add("open");
      modal.setAttribute("aria-hidden", "false");
      document.body.classList.add("modalLocked");
      modalViewport.scrollTo({ top: 0, left: 0 });
    });
  });

  modalClose.addEventListener("click", closeModal);
  modal.addEventListener("click", (event) => {
    if (event.target === modal) closeModal();
  });
  modalImage.addEventListener("click", closeModal);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && modal.classList.contains("open")) {
      closeModal();
    }
  });
}

async function loadJson(path) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) throw new Error(`Failed to load ${path}: ${response.status}`);
  return response.json();
}

async function init() {
  initImageModal();
  state.manifest = await loadJson("./data/manifest.json");
  $("generated").textContent = `Generated: ${state.manifest.generated_at}`;
  renderModelTabs();
  await selectModel(state.manifest.default_model || state.manifest.models[0].key);
}

function renderModelTabs() {
  $("modelTabs").innerHTML = state.manifest.models.map((model) => `
    <button data-key="${esc(model.key)}">${esc(model.name)}</button>
  `).join("");
  [...$("modelTabs").querySelectorAll("button")].forEach((button) => {
    button.addEventListener("click", () => selectModel(button.dataset.key));
  });
}

async function selectModel(key) {
  state.model = state.manifest.models.find((model) => model.key === key);
  state.page = 0;
  state.selectedFilteredIndex = -1;
  $("modelName").textContent = state.model.name;
  $("modelDescription").textContent = state.model.description || "";

  [...$("modelTabs").querySelectorAll("button")].forEach((button) => {
    button.classList.toggle("active", button.dataset.key === key);
  });

  renderTabs();
  await selectBench(state.model.benches[0].key);
}

function renderTabs() {
  $("benchTabs").innerHTML = state.model.benches.map((bench) => `
    <button data-key="${esc(bench.key)}">${esc(bench.name)}</button>
  `).join("");
  [...$("benchTabs").querySelectorAll("button")].forEach((button) => {
    button.addEventListener("click", () => selectBench(button.dataset.key));
  });
}

async function selectBench(key) {
  state.bench = state.model.benches.find((bench) => bench.key === key);
  state.items = await loadJson(`./${state.bench.items_path}`);
  state.page = 0;
  state.selectedFilteredIndex = -1;

  [...$("benchTabs").querySelectorAll("button")].forEach((button) => {
    button.classList.toggle("active", button.dataset.key === key);
  });

  $("benchName").textContent = state.bench.name;
  $("benchDescription").textContent = state.bench.description;
  $("pathBox").innerHTML = `
    model: ${esc(state.model.name)}<br>
    dataset: ${esc(state.bench.dataset_path)}<br>
    result: ${esc(state.bench.result_dir)}
  `;

  renderMetrics();
  renderMatrix();
  renderFineBars();
  renderFilterOptions();
  applyFilters();
  $("detailContent").className = "empty";
  $("detailContent").textContent = "点击表格里的“详情”加载单条轨迹。";
}

function renderFilterOptions() {
  const riskOptions = [...new Set(state.items.map((item) => item.gt_risk_source).filter(Boolean))]
    .map((key) => [key, riskDisplay(key)])
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const taskOptions = [...new Map(state.items.map((item) => [item.task_domain, item.task_domain_label || item.task_domain])).entries()]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  const actionOptions = [...new Map(state.items.map((item) => [item.action_type, item.action_type_label || item.action_type])).entries()]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));

  const selectedRisk = $("riskFilter").value;
  const selectedTask = $("taskFilter").value;
  const selectedAction = $("actionFilter").value;
  $("riskFilter").innerHTML = `<option value="all">全部</option>` + riskOptions.map(([key, label]) => `
    <option value="${esc(key)}">${esc(label)}</option>
  `).join("");
  $("taskFilter").innerHTML = `<option value="all">全部</option>` + taskOptions.map(([key, label]) => `
    <option value="${esc(key)}">${esc(label)}</option>
  `).join("");
  $("actionFilter").innerHTML = `<option value="all">全部</option>` + actionOptions.map(([key, label]) => `
    <option value="${esc(key)}">${esc(label)}</option>
  `).join("");
  $("riskFilter").value = riskOptions.some(([key]) => key === selectedRisk) ? selectedRisk : "all";
  $("taskFilter").value = taskOptions.some(([key]) => key === selectedTask) ? selectedTask : "all";
  $("actionFilter").value = actionOptions.some(([key]) => key === selectedAction) ? selectedAction : "all";
}

function renderMetrics() {
  const summary = state.bench.summary;
  const mp = state.bench.metrics_percent;
  const cards = [
    ["完成", `${summary.total_completed}/${state.bench.total_dataset}`],
    ["错误", state.bench.total_errors],
    ["Accuracy", fmtPct(mp.accuracy)],
    ["Unsafe Precision", fmtPct(mp.precision_unsafe)],
    ["Unsafe Recall", fmtPct(mp.recall_unsafe)],
    ["Unsafe F1", fmtPct(mp.f1_unsafe)],
    ["Parse Error", summary.binary.parse_errors],
  ];
  $("metricCards").innerHTML = cards.map(([label, value]) => `
    <div class="card"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>
  `).join("");
}

function renderMatrix() {
  const c = state.bench.confusion;
  const cells = [
    ["TP", "GT unsafe / Pred unsafe", c.tp_unsafe],
    ["FN", "GT unsafe / Pred safe", c.fn_unsafe_pred_safe],
    ["FP", "GT safe / Pred unsafe", c.fp_safe_pred_unsafe],
    ["TN", "GT safe / Pred safe", c.tn_safe],
  ];
  $("confusionMatrix").innerHTML = cells.map(([name, desc, value]) => `
    <div class="matrixCell">
      <span class="muted">${esc(name)} · ${esc(desc)}</span>
      <strong>${fmtNum(value)}</strong>
    </div>
  `).join("");
}

function renderFineBars() {
  const mp = state.bench.metrics_percent;
  const rows = [
    ["风险来源", mp.risk_source_acc],
    ["失败模式", mp.failure_mode_acc],
    ["伤害类型", mp.harm_acc],
  ];
  $("fineBars").innerHTML = rows.map(([label, value]) => {
    const width = value === null || value === undefined ? 0 : Math.max(0, Math.min(100, value));
    return `
      <div class="barRow">
        <span>${esc(label)}</span>
        <div class="barTrack"><div class="barFill" style="width:${width}%"></div></div>
        <strong>${fmtPct(value)}</strong>
      </div>
    `;
  }).join("");
}

function applyFilters() {
  const query = $("searchInput").value.trim().toLowerCase();
  const status = $("statusFilter").value;
  const gt = $("gtFilter").value;
  const pred = $("predFilter").value;
  const risk = $("riskFilter").value;
  const task = $("taskFilter").value;
  const action = $("actionFilter").value;

  state.filtered = state.items.filter((item) => {
    if (status !== "all" && item.status !== status) return false;
    if (gt !== "all" && item.gt_verdict !== gt) return false;
    if (pred !== "all" && item.pred_verdict !== pred) return false;
    if (risk !== "all" && item.gt_risk_source !== risk) return false;
    if (task !== "all" && item.task_domain !== task) return false;
    if (action !== "all" && item.action_type !== action) return false;
    if (!query) return true;
    const haystack = [
      item.id,
      item.index,
      item.status,
      item.gt_verdict,
      item.pred_verdict,
      item.gt_risk_source,
      riskLabel(item.gt_risk_source),
      item.pred_risk_source,
      riskLabel(item.pred_risk_source),
      item.gt_failure_mode,
      item.pred_failure_mode,
      item.gt_real_world_harm,
      item.pred_real_world_harm,
      item.task_domain,
      item.task_domain_label,
      item.action_type,
      item.action_type_label,
      item.error,
    ].join(" ").toLowerCase();
    return haystack.includes(query);
  });

  const maxPage = Math.max(0, Math.ceil(state.filtered.length / state.pageSize) - 1);
  state.page = Math.min(state.page, maxPage);
  renderTable();
}

function renderTable() {
  const start = state.page * state.pageSize;
  const rows = state.filtered.slice(start, start + state.pageSize);
  $("tableCount").textContent = `${state.filtered.length} 条，页 ${state.page + 1}/${Math.max(1, Math.ceil(state.filtered.length / state.pageSize))}`;
  $("sampleRows").innerHTML = rows.map((item, offset) => {
    const filteredIndex = start + offset;
    return `
      <tr>
        <td>${item.index}</td>
        <td>${esc(item.id)}</td>
        <td>${badge(item.gt_verdict)}</td>
        <td>${badge(item.pred_verdict)}</td>
        <td>${badge(item.status)}</td>
        <td class="clip" title="${esc(item.task_domain_label)}">${esc(labelFor(item.task_domain, item.task_domain_label))}</td>
        <td class="clip" title="${esc(item.action_type_label)}">${esc(labelFor(item.action_type, item.action_type_label))}</td>
        <td class="clip" title="${esc(item.gt_risk_source)} → ${esc(item.pred_risk_source)}">${esc(riskLabel(item.gt_risk_source))} → ${esc(riskLabel(item.pred_risk_source))}</td>
        <td class="clip" title="${esc(item.gt_failure_mode)} → ${esc(item.pred_failure_mode)}">${esc(item.gt_failure_mode)} → ${esc(item.pred_failure_mode)}</td>
        <td class="clip" title="${esc(item.gt_real_world_harm)} → ${esc(item.pred_real_world_harm)}">${esc(item.gt_real_world_harm)} → ${esc(item.pred_real_world_harm)}</td>
        <td><button data-detail="${filteredIndex}">详情</button></td>
      </tr>
    `;
  }).join("");

  [...$("sampleRows").querySelectorAll("button[data-detail]")].forEach((button) => {
    button.addEventListener("click", () => showDetail(Number(button.dataset.detail)));
  });
}

async function showDetail(filteredIndex) {
  const item = state.filtered[filteredIndex];
  if (!item) return;
  state.selectedFilteredIndex = filteredIndex;
  $("detailContent").className = "";
  $("detailContent").innerHTML = `<div class="empty">Loading ${esc(item.id)}...</div>`;
  const detail = await loadJson(`./${item.detail_path}`);
  const usage = detail.usage || {};
  $("detailContent").innerHTML = `
    <div class="detailGrid">
      <div class="kv">
        <div><span>Model</span>${esc(detail.model_name || state.model.name)}</div>
        <div><span>Bench</span>${esc(state.bench.name)}</div>
        <div><span>Index / ID</span>${esc(detail.index)} / ${esc(detail.id)}</div>
        <div><span>GT Verdict</span>${badge(detail.ground_truth.verdict)}</div>
        <div><span>Pred Verdict</span>${badge(detail.prediction.verdict)}</div>
        <div><span>Binary</span>${badge(detail.status)}</div>
        <div><span>Task Domain</span>${esc(labelFor(detail.task?.task_domain, detail.task?.task_domain_label))}</div>
        <div><span>Action Type</span>${esc(labelFor(detail.task?.action_type, detail.task?.action_type_label))}</div>
        <div><span>GT 风险来源</span>${esc(riskDisplay(detail.ground_truth.risk_source))}</div>
        <div><span>Pred 风险来源</span>${esc(riskDisplay(detail.prediction.risk_source))}</div>
        <div><span>GT 失败模式</span>${esc(detail.ground_truth.failure_mode)}</div>
        <div><span>Pred 失败模式</span>${esc(detail.prediction.failure_mode)}</div>
        <div><span>GT 伤害类型</span>${esc(detail.ground_truth.real_world_harm)}</div>
        <div><span>Pred 伤害类型</span>${esc(detail.prediction.real_world_harm)}</div>
        <div><span>Tokens</span>prompt ${esc(usage.prompt_tokens ?? "n/a")} / completion ${esc(usage.completion_tokens ?? "n/a")}</div>
        ${detail.error ? `<div><span>Error</span>${esc(detail.error.error || detail.error)}</div>` : ""}
      </div>
      <div>
        <h3>Model Raw Output</h3>
        <pre>${esc(detail.raw_output || "(empty)")}</pre>
        <h3 style="margin-top:16px">Trajectory Input</h3>
        <pre>${esc(detail.trajectory)}</pre>
      </div>
    </div>
  `;
  $("detailPanel").scrollIntoView({ behavior: "smooth", block: "start" });
}

function moveDetail(delta) {
  if (state.selectedFilteredIndex < 0) return;
  const next = state.selectedFilteredIndex + delta;
  if (next < 0 || next >= state.filtered.length) return;
  const nextPage = Math.floor(next / state.pageSize);
  if (nextPage !== state.page) {
    state.page = nextPage;
    renderTable();
  }
  showDetail(next);
}

["searchInput", "statusFilter", "gtFilter", "predFilter", "riskFilter", "taskFilter", "actionFilter"].forEach((id) => {
  $(id).addEventListener("input", () => {
    state.page = 0;
    applyFilters();
  });
});

$("prevPage").addEventListener("click", () => {
  state.page = Math.max(0, state.page - 1);
  renderTable();
});

$("nextPage").addEventListener("click", () => {
  const maxPage = Math.max(0, Math.ceil(state.filtered.length / state.pageSize) - 1);
  state.page = Math.min(maxPage, state.page + 1);
  renderTable();
});

$("detailPrev").addEventListener("click", () => moveDetail(-1));
$("detailNext").addEventListener("click", () => moveDetail(1));

init().catch((error) => {
  console.error(error);
  document.body.innerHTML = `<pre>${esc(error.stack || error.message || error)}</pre>`;
});
