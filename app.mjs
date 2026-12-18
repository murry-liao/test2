import {
  dateKey, decodeBackup, encodeBackup, formatAmount, makeRecord, parseRecordAmounts,
  recentRegistrations, selectRecords, storageKey, summarize,
} from "./records.mjs";

const byId = (id) => document.getElementById(id);
const editor = byId("editor");
const editorForm = byId("record-form");
const revenueInput = byId("revenue");
const costInput = byId("cost");
const backupDialog = byId("backup");
const confirmDialog = byId("confirm");
const search = byId("search");
const metrics = [...document.querySelectorAll("[data-metric]")];
const periodButtons = [...document.querySelectorAll("[data-period]")];
const statusButtons = [...document.querySelectorAll("[data-status]")];
const periods = { today: "今天", month: "本月", all: "全部" };
const dateFormatter = new Intl.DateTimeFormat("zh-CN", {
  month: "long", day: "numeric", weekday: "long",
});

const percentFormatter = new Intl.NumberFormat("zh-CN", {
  style: "percent", maximumFractionDigits: 1,
});

let today = dateKey();
let statisticsPeriod = "month";
let listPeriod = "all";
let listStatus = "all";
let records = [];
let storageError = "";
let editingRecord = null;
let confirmation = null;
let toastTimer;

function showMessage(element, message) {
  element.textContent = message;
  element.hidden = !message;
}

function readRecords() {
  const stored = localStorage.getItem(storageKey);
  return stored === null ? [] : decodeBackup(stored);
}

function reloadRecords() {
  try {
    records = readRecords();
    storageError = "";
  } catch {
    records = [];
    storageError = "无法读取本机数据。若有备份，可以从备份恢复。";
  }
  render();
}

async function changeRecords(change, { restore = false } = {}) {
  const write = () => {
    let current = [];
    if (!restore) {
      try {
        current = readRecords();
      } catch {
        throw new Error("无法读取本机数据，请先检查数据备份。");
      }
    }
    const updated = change(current);
    const payload = encodeBackup(updated);
    try {
      localStorage.setItem(storageKey, payload);
    } catch {
      throw new Error("保存失败，请检查浏览器的可用储存空间。");
    }
    records = updated;
    storageError = "";
    render();
  };
  if (navigator.locks) {
    await navigator.locks.request(storageKey, write);
  } else {
    write();
  }
}

function requireCurrentRecord(current, original) {
  const match = current.find((record) => record.id === original.id);
  if (!match || JSON.stringify(match) !== JSON.stringify(original)) {
    throw new Error("这条记录已有变动，请关闭后重新打开。");
  }
}

function notify(message) {
  window.clearTimeout(toastTimer);
  const toast = byId("toast");
  toast.textContent = message;
  toastTimer = window.setTimeout(() => { toast.textContent = ""; }, 4000);
}

function render() {
  byId("today-label").textContent = dateFormatter.format(new Date());
  showMessage(byId("storage-error"), storageError);
  byId("add-record").disabled = Boolean(storageError);
  byId("export-backup").disabled = Boolean(storageError);
  byId("statistics-charts").hidden = Boolean(storageError);
  renderStatistics();
  if (!storageError) renderTrendChart();
  renderList();
}

function renderStatistics() {
  const totals = summarize(records, statisticsPeriod, today);
  for (const button of periodButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.period === statisticsPeriod));
  }
  for (const card of metrics) {
    const { count, amount } = totals[card.dataset.metric];
    card.querySelector("[data-amount]").textContent = storageError ? "—" : formatAmount(amount);
    const prefix = card.dataset.metric === "all" ? "登记 " : "";
    card.querySelector("[data-count]").textContent = storageError ? "数据无法读取" : `${prefix}${count} 笔`;
    card.disabled = Boolean(storageError);
  }
  const profit = totals.all.amount - totals.all.cost;
  byId("total-cost").textContent = storageError ? "—" : formatAmount(totals.all.cost);
  const profitTotal = byId("total-profit");
  profitTotal.textContent = storageError ? "—" : formatAmount(profit);
  profitTotal.dataset.loss = String(!storageError && profit < 0);
  if (!storageError) renderCompletionChart(totals);
}

function renderTrendChart() {
  const days = recentRegistrations(records, today);
  const maxCount = Math.max(1, ...days.map(({ count }) => count));
  const total = days.reduce((sum, { count }) => sum + count, 0);
  const lastSevenDays = days.map(({ date, count }) => {
    const day = document.createElement("li");
    day.className = "trend-day";

    const dayLabel = document.createElement("time");
    dayLabel.className = "trend-date";
    dayLabel.dateTime = date;
    dayLabel.textContent = date === today ? "今天" : date.slice(5).replace("-", "/");
    day.title = `${date} · ${count} 笔`;

    const plot = document.createElement("div");
    plot.className = "trend-plot";
    plot.dataset.empty = String(count === 0);
    plot.style.setProperty("--bar-height", `${100 * count / maxCount}%`);
    const bar = document.createElement("span");
    bar.className = "trend-bar";
    bar.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "trend-count";
    label.textContent = count;
    plot.append(bar, label);
    day.append(dayLabel, plot);
    return day;
  });

  byId("trend-total").textContent = `共 ${total} 笔`;
  byId("trend-list").replaceChildren(...lastSevenDays);
}

function renderCompletionChart(totals) {
  const total = totals.all.count;
  const completed = totals.completed.count;
  const pending = totals.pending.count;
  const rate = total ? completed / total : 0;
  const rateLabel = total ? percentFormatter.format(rate) : "—";
  const ring = byId("completion-ring");
  ring.style.setProperty("--completion", `${rate * 100}%`);
  ring.dataset.empty = String(total === 0);
  ring.setAttribute("aria-label", total ? `完成率 ${rateLabel}` : "暂无登记");
  byId("completion-period").textContent = periods[statisticsPeriod];
  byId("completion-rate").textContent = rateLabel;
  byId("chart-completed").textContent = `${completed} 笔`;
  byId("chart-pending").textContent = `${pending} 笔`;
}

function renderList() {
  const query = search.value;
  const listed = selectRecords(records, { status: listStatus, query, period: listPeriod, today });
  const filtered = Boolean(query.trim()) || listStatus !== "all" || listPeriod !== "all";
  for (const button of statusButtons) {
    button.setAttribute("aria-pressed", String(button.dataset.status === listStatus));
  }
  byId("record-count").textContent = storageError ? "" : `共 ${listed.length} 笔`;
  byId("active-period").hidden = listPeriod === "all";
  byId("clear-period").textContent = `${periods[listPeriod]} ×`;
  byId("clear-period").setAttribute("aria-label", `清除${periods[listPeriod]}日期筛选`);
  byId("record-columns").hidden = listed.length === 0;
  byId("record-list").replaceChildren(...listed.map(recordRow));
  byId("empty").hidden = listed.length > 0 || Boolean(storageError);
  byId("empty-title").textContent = filtered ? "没有符合条件的记录" : "还没有审车记录";
  byId("empty-description").textContent = filtered ? "可以调整搜索词或筛选条件。" : "点击「新增记录」，登记第一笔审车业务。";
  byId("reset-filters").hidden = !filtered;
}

function recordRow(record) {
  const item = document.createElement("li");
  item.className = "record-row";
  const button = document.createElement("button");
  button.type = "button";
  button.className = "record-main";
  const complete = Boolean(record.completedOn);
  const status = complete ? "已完成" : "待完成";
  const revenue = formatAmount(record.amount);
  const cost = formatAmount(record.cost);
  const profit = record.amount - record.cost;
  const profitLabel = formatAmount(profit);
  button.setAttribute("aria-label", `编辑 ${record.plate} ${record.name}，${record.businessDate}，营收 ${revenue}，成本 ${cost}，利润 ${profitLabel}，${status}`);
  const cells = [
    ["plate", record.plate],
    ["customer", record.name],
    ["business-date", record.businessDate],
    ["row-money", revenue, "营收"],
    ["row-money", cost, "成本"],
    ["row-money", profitLabel, "利润", profit < 0],
    [`badge ${complete ? "completed" : "pending"}`, status],
  ];
  for (const [className, value, label, loss] of cells) {
    const cell = document.createElement("span");
    cell.className = className;
    cell.textContent = value;
    if (label) cell.dataset.label = label;
    if (loss) cell.dataset.loss = "true";
    button.append(cell);
  }
  button.addEventListener("click", () => openEditor(record));
  item.append(button);
  if (!complete) {
    const action = document.createElement("button");
    action.type = "button";
    action.className = "row-action";
    action.textContent = "标记完成";
    action.setAttribute("aria-label", `标记 ${record.plate} 完成`);
    action.addEventListener("click", async () => {
      action.disabled = true;
      try {
        await changeRecords((current) => {
          requireCurrentRecord(current, record);
          return current.map((entry) => entry.id === record.id
            ? { ...entry, completedOn: dateKey() }
            : entry);
        });
        byId("records-title").focus({ preventScroll: true });
        notify(`已完成 ${record.plate}`);
      } catch (error) {
        action.disabled = false;
        notify(error.message);
      }
    });
    item.append(action);
  }
  return item;
}

function openEditor(record) {
  editingRecord = record;
  editorForm.reset();
  byId("editor-title").textContent = record ? "编辑记录" : "新增记录";
  byId("plate").value = record?.plate ?? "";
  byId("name").value = record?.name ?? "";
  revenueInput.value = record ? (record.amount / 100).toFixed(2) : "";
  costInput.value = record?.cost ? (record.cost / 100).toFixed(2) : "";
  updateProfitPreview();
  byId("business-date").value = record?.businessDate ?? dateKey();
  byId("note").value = record?.note ?? "";
  byId("completed").checked = Boolean(record?.completedOn);
  const completedOn = record?.completedOn;
  showMessage(byId("completion-date"), completedOn ? `完成日期 ${completedOn}` : "");
  showMessage(byId("editor-error"), "");
  byId("delete-record").hidden = !record;
  editor.showModal();
}

function updateProfitPreview() {
  const preview = byId("profit-preview");
  try {
    const { amount, cost } = parseRecordAmounts(revenueInput.value, costInput.value);
    const profit = amount - cost;
    preview.value = formatAmount(profit);
    preview.dataset.loss = String(profit < 0);
  } catch {
    preview.value = "—";
    preview.dataset.loss = "false";
  }
}

function askConfirmation({ title, message, label, run }) {
  confirmation = run;
  byId("confirm-title").textContent = title;
  byId("confirm-message").textContent = message;
  byId("confirm-action").textContent = label;
  showMessage(byId("confirm-error"), "");
  confirmDialog.showModal();
}

for (const dialog of [editor, backupDialog, confirmDialog]) {
  dialog.setAttribute("aria-labelledby", dialog.querySelector("h2").id);
  for (const button of dialog.querySelectorAll("[data-close]")) {
    button.addEventListener("click", () => dialog.close());
  }
}

for (const button of periodButtons) {
  button.addEventListener("click", () => {
    statisticsPeriod = button.dataset.period;
    renderStatistics();
  });
}
for (const card of metrics) {
  card.addEventListener("click", () => {
    listPeriod = statisticsPeriod;
    listStatus = card.dataset.metric;
    search.value = "";
    renderList();
    byId("records-title").focus({ preventScroll: true });
    byId("records-section").scrollIntoView({ block: "start" });
  });
}
for (const button of statusButtons) {
  button.addEventListener("click", () => {
    listStatus = button.dataset.status;
    renderList();
  });
}
search.addEventListener("input", renderList);
byId("clear-period").addEventListener("click", () => {
  listPeriod = "all";
  renderList();
  search.focus();
});
byId("reset-filters").addEventListener("click", () => {
  search.value = "";
  listStatus = "all";
  listPeriod = "all";
  renderList();
  search.focus();
});

byId("add-record").addEventListener("click", () => openEditor(null));
revenueInput.addEventListener("input", updateProfitPreview);
costInput.addEventListener("input", updateProfitPreview);
byId("completed").addEventListener("change", (event) => {
  const completedOn = editingRecord?.completedOn;
  showMessage(byId("completion-date"), completedOn && event.target.checked ? `完成日期 ${completedOn}` : "");
});
editorForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const submit = event.submitter ?? editorForm.querySelector("[type=submit]");
  const original = editingRecord;
  submit.disabled = true;
  showMessage(byId("editor-error"), "");
  try {
    const record = makeRecord({
      plate: byId("plate").value,
      name: byId("name").value,
      revenue: revenueInput.value,
      cost: costInput.value,
      businessDate: byId("business-date").value,
      completed: byId("completed").checked,
      note: byId("note").value,
    }, original, dateKey());
    await changeRecords((current) => {
      if (!original) return [record, ...current];
      requireCurrentRecord(current, original);
      return current.map((entry) => entry.id === record.id ? record : entry);
    });
    editor.close();
    if (original) byId("records-title").focus({ preventScroll: true });
    notify(original ? "记录已保存" : "已新增审车记录");
  } catch (error) {
    showMessage(byId("editor-error"), error.message);
  } finally {
    submit.disabled = false;
  }
});

byId("delete-record").addEventListener("click", () => {
  const original = editingRecord;
  askConfirmation({
    title: "删除这笔记录？",
    message: `${original.plate} · ${original.name}。删除后将从列表与统计中移除。`,
    label: "确认删除",
    run: async () => {
      await changeRecords((current) => {
        requireCurrentRecord(current, original);
        return current.filter((record) => record.id !== original.id);
      });
      confirmDialog.close();
      editor.close();
      byId("records-title").focus({ preventScroll: true });
      notify("记录已删除");
    },
  });
});

byId("open-backup").addEventListener("click", () => {
  showMessage(byId("backup-error"), "");
  backupDialog.showModal();
});
byId("export-backup").addEventListener("click", () => {
  try {
    const backup = encodeBackup(readRecords());
    const objectURL = URL.createObjectURL(new Blob([backup], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = objectURL;
    link.download = `水豚噜噜审车-备份-${dateKey()}.json`;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(objectURL), 1000);
    showMessage(byId("backup-error"), "");
    backupDialog.close();
    notify("已导出备份");
  } catch {
    showMessage(byId("backup-error"), "无法导出备份，请检查本机数据是否可以读取。");
  }
});
byId("choose-backup").addEventListener("click", () => byId("backup-file").click());
byId("backup-file").addEventListener("change", async (event) => {
  const input = event.target;
  const file = input.files[0];
  input.value = "";
  if (!file) return;
  showMessage(byId("backup-error"), "");
  try {
    const imported = decodeBackup((await file.text()).replace(/^\uFEFF/, ""));
    if (!backupDialog.open) return;
    askConfirmation({
      title: "用备份恢复数据？",
      message: `备份包含 ${imported.length} 笔记录。恢复后，备份将覆盖当前浏览器内的记录。`,
      label: "确认恢复",
      run: async () => {
        await changeRecords(() => imported, { restore: true });
        confirmDialog.close();
        backupDialog.close();
        notify(`已恢复 ${imported.length} 笔记录`);
      },
    });
  } catch (error) {
    showMessage(byId("backup-error"), error.message);
  }
});
byId("confirm-action").addEventListener("click", async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  showMessage(byId("confirm-error"), "");
  try {
    await confirmation();
  } catch (error) {
    showMessage(byId("confirm-error"), error.message);
  } finally {
    button.disabled = false;
  }
});

function refreshDay() {
  const currentDay = dateKey();
  if (currentDay === today) return;
  today = currentDay;
  render();
}
window.addEventListener("storage", (event) => {
  if (event.key === storageKey || event.key === null) reloadRecords();
});
window.addEventListener("focus", refreshDay);
document.addEventListener("visibilitychange", () => {
  if (!document.hidden) refreshDay();
});
window.setInterval(refreshDay, 30_000);
reloadRecords();

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch((error) => {
    console.warn("离线缓存初始化失败", error);
  });
}
