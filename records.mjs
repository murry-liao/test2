export const storageKey = "niuniu-inspection-v1";
const backupFormat = "niuniu-inspection";
const backupVersion = 2;
const maxAmount = 9_999_999_999;
const moneyFormatter = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
  currencyDisplay: "narrowSymbol",
});

export function dateKey(date = new Date()) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

export function formatAmount(cents) {
  const magnitude = Math.abs(cents);
  const yuan = Math.trunc(magnitude / 100);
  const fraction = String(magnitude % 100).padStart(2, "0");
  const formatted = moneyFormatter.formatToParts(yuan)
    .map((part) => part.type === "fraction" ? fraction : part.value)
    .join("");
  return cents < 0 ? `-${formatted}` : formatted;
}

function parseAmount(value, label) {
  const input = value.trim();
  if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(input)) {
    throw new Error(`请输入有效的${label}，最多保留两位小数。`);
  }
  const [whole, fraction = ""] = input.split(".");
  return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
}

export function parseRecordAmounts(revenue, cost) {
  return {
    amount: parseAmount(revenue, "营收"),
    cost: parseAmount(cost.trim() || "0", "成本"),
  };
}

export function normalizePlate(value) {
  return value.normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
}

function searchKey(value) {
  return value.normalize("NFKC").replace(/\s+/gu, "").toUpperCase();
}

function validDate(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value < "1900-01-01") {
    return false;
  }
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function makeRecord(fields, existing, today) {
  const plate = normalizePlate(fields.plate);
  const name = fields.name.trim();
  if (!plate || plate.length > 16) throw new Error("请输入车辆号牌。");
  if (!name || name.length > 40) throw new Error("请输入姓名。");
  if (!validDate(fields.businessDate)) throw new Error("请选择有效的业务日期。");

  return {
    id: existing?.id ?? crypto.randomUUID(),
    plate,
    name,
    ...parseRecordAmounts(fields.revenue, fields.cost),
    businessDate: fields.businessDate,
    completedOn: fields.completed ? existing?.completedOn ?? today : null,
    note: (fields.note ?? "").trim(),
  };
}

function validRecord(record, legacy) {
  if (record === null || typeof record !== "object") return false;
  const { id, plate, name, amount, cost, businessDate, completedOn, note } = record;
  return typeof id === "string" && id.length > 0 && id.length <= 64
    && typeof plate === "string" && plate.length > 0 && plate.length <= 16 && plate === normalizePlate(plate)
    && typeof name === "string" && name.length > 0 && name.length <= 40 && name === name.trim()
    && validAmount(amount)
    && (validAmount(cost) || (legacy && cost === undefined))
    && validDate(businessDate) && (completedOn === null || validDate(completedOn))
    && (note === undefined || typeof note === "string");
}

function validAmount(amount) {
  return Number.isSafeInteger(amount) && amount >= 0 && amount <= maxAmount;
}

function validateTotals(records) {
  let revenue = 0;
  let cost = 0;
  for (const record of records) {
    revenue += record.amount;
    cost += record.cost;
  }
  if (!Number.isSafeInteger(revenue) || !Number.isSafeInteger(cost)) {
    throw new Error("营收或成本合计超出支持范围。");
  }
}

export function encodeBackup(records) {
  validateTotals(records);
  return JSON.stringify({ format: backupFormat, version: backupVersion, records }, null, 2);
}

export function decodeBackup(json) {
  let backup;
  try {
    backup = JSON.parse(json);
  } catch {
    throw new Error("无法读取备份文件，请选择本应用导出的 JSON 文件。");
  }
  const legacy = backup?.version === 1;
  if (backup?.format !== backupFormat || (!legacy && backup.version !== backupVersion) || !Array.isArray(backup.records)) {
    throw new Error("备份格式有误，请选择本应用导出的 JSON 文件。");
  }
  const ids = new Set();
  const records = backup.records.map((record, index) => {
    if (!validRecord(record, legacy) || ids.has(record.id)) {
      throw new Error(`备份中的第 ${index + 1} 笔记录有误或重复。`);
    }
    ids.add(record.id);
    const { id, plate, name, amount, cost, businessDate, completedOn, note } = record;
    return { id, plate, name, amount, cost: cost ?? 0, businessDate, completedOn, note: note ?? "" };
  });
  validateTotals(records);
  return records;
}

export function inPeriod(record, period, today) {
  if (period === "today") return record.businessDate === today;
  if (period === "month") return record.businessDate.slice(0, 7) === today.slice(0, 7);
  return true;
}

export function summarize(records, period, today) {
  const result = {
    all: { count: 0, amount: 0, cost: 0 },
    completed: { count: 0, amount: 0 },
    pending: { count: 0, amount: 0 },
  };
  for (const record of records) {
    if (!inPeriod(record, period, today)) continue;
    const status = record.completedOn ? "completed" : "pending";
    result[status].count += 1;
    result[status].amount += record.amount;
    result.all.count += 1;
    result.all.amount += record.amount;
    result.all.cost += record.cost;
  }
  return result;
}

export function recentRegistrations(records, today) {
  const firstDay = new Date(today + "T12:00:00");
  firstDay.setDate(firstDay.getDate() - 6);
  const days = new Map();
  for (let index = 0; index < 7; index += 1) {
    const date = dateKey(firstDay);
    days.set(date, { date, count: 0 });
    firstDay.setDate(firstDay.getDate() + 1);
  }
  for (const record of records) {
    const day = days.get(record.businessDate);
    if (day) day.count += 1;
  }
  return [...days.values()];
}

export function selectRecords(records, { status, query, period, today }) {
  const term = searchKey(query);
  return records.filter((record) => {
    const recordStatus = record.completedOn ? "completed" : "pending";
    return (status === "all" || status === recordStatus)
      && inPeriod(record, period, today)
      && (!term || searchKey(record.plate).includes(term) || searchKey(record.name).includes(term));
  }).sort((first, second) => second.businessDate.localeCompare(first.businessDate));
}
