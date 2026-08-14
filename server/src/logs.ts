import fs from "node:fs";
import path from "node:path";

export interface LogEntry {
  time: string;
  level: string;
  message: string;
  raw: string;
}

export interface LogQuery {
  service: "msm" | "mosdns" | "mihomo";
  lines?: number;
  level?: string;
  q?: string;
}

const LOG_PATHS: Record<LogQuery["service"], string[]> = {
  msm: ["logs/msm.log", "logs/app.log"],
  mosdns: ["logs/mosdns.out.log", "logs/mosdns.err.log", "logs/mosdns.log"],
  mihomo: ["logs/mihomo.out.log", "logs/mihomo.err.log", "logs/mihomo.log"],
};

// 解析一行日志，尽力提取时间与级别
function parseLine(raw: string): LogEntry {
  let level = "INFO";
  const upper = raw.toUpperCase();
  if (upper.includes("FATAL") || upper.includes("PANIC")) level = "ERROR";
  else if (upper.includes("ERR")) level = "ERROR";
  else if (upper.includes("WARN")) level = "WARN";
  else if (upper.includes("DEBUG")) level = "DEBUG";
  else if (upper.includes("TRACE")) level = "DEBUG";
  else if (upper.includes("INFO")) level = "INFO";

  // 尝试提取时间戳（如 2026-08-13T10:00:00Z 或 [2026-08-13 10:00:00]）
  let time = "";
  const tsMatch = raw.match(/\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}/);
  if (tsMatch) time = tsMatch[0];

  return { time, level, message: raw, raw };
}

// 读取日志（合并多文件、按行截取、过滤级别与关键字）
export function readLogs(dataDir: string, query: LogQuery): LogEntry[] {
  const { lines = 200, level, q } = query;
  const files = LOG_PATHS[query.service] ?? LOG_PATHS.msm;
  const all: LogEntry[] = [];

  for (const rel of files) {
    const file = path.join(dataDir, rel);
    let content = "";
    try {
      content = fs.readFileSync(file, "utf8");
    } catch {
      continue;
    }
    for (const line of content.split("\n")) {
      if (!line.trim()) continue;
      all.push(parseLine(line));
    }
  }

  let result = all.slice(-lines);

  if (level && level !== "all") {
    const lv = level.toUpperCase();
    result = result.filter((e) => e.level === lv || (lv === "ERROR" && e.level === "ERROR"));
  }
  if (q && q.trim()) {
    const keyword = q.trim().toLowerCase();
    result = result.filter((e) => e.message.toLowerCase().includes(keyword));
  }

  return result;
}

export function clearLogs(dataDir: string, service: LogQuery["service"]): void {
  const files = LOG_PATHS[service] ?? [];
  for (const rel of files) {
    try {
      fs.writeFileSync(path.join(dataDir, rel), "", "utf8");
    } catch {
      /* ignore */
    }
  }
}

export function logStats(dataDir: string, service: LogQuery["service"]): Record<string, number> {
  const entries = readLogs(dataDir, { service, lines: 100000 });
  const stats = { total: entries.length, error: 0, warn: 0, info: 0, debug: 0 };
  for (const e of entries) {
    if (e.level === "ERROR") stats.error++;
    else if (e.level === "WARN") stats.warn++;
    else if (e.level === "INFO") stats.info++;
    else stats.debug++;
  }
  return stats;
}
