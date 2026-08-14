import fs from "node:fs";
import path from "node:path";

// AdGuard Home 控制 API 客户端
// 通过 Basic Auth 连接本地/远程 AdGuard Home 实例

export interface AdGuardConfig {
  url: string; // 如 http://127.0.0.1:3000 或 http://192.168.1.1
  username: string;
  password: string;
}

export interface AdGuardStatus {
  protection_enabled: boolean;
  dns_queries: number;
  blocked_filtering: number;
  blocked_queries: number;
  replaced_safebrowsing: number;
  replaced_parental: number;
  num_dns_queries: number;
  num_blocked_filtering: number;
  runtime_version?: string;
}

export interface AdGuardQueryLogEntry {
  time: string;
  question: { name: string; type: number };
  answer?: { value: string; ttl: number }[];
  reason?: string;
  elapsedMs?: string;
  client?: string;
  client_ip?: string;
  client_id?: string;
  blocked?: boolean;
}

export interface AdGuardStats {
  dns_queries: number;
  blocked_filtering: number;
  replaced_safebrowsing: number;
  replaced_parental: number;
  top_queried_domains: { [domain: string]: number }[];
  top_blocked_domains: { [domain: string]: number }[];
  top_clients: { [client: string]: number }[];
}

export interface AdGuardFilterRule {
  url: string;
  name: string;
  enabled: boolean;
  rules_count: number;
  whitelist?: boolean;
}

function authHeader(cfg: AdGuardConfig): string {
  const token = Buffer.from(`${cfg.username}:${cfg.password}`).toString("base64");
  return `Basic ${token}`;
}

async function agRequest(
  cfg: AdGuardConfig,
  method: string,
  pathname: string,
  body?: unknown
): Promise<any> {
  const url = `${cfg.url.replace(/\/$/, "")}${pathname}`;
  const headers: Record<string, string> = {
    Authorization: authHeader(cfg),
    Accept: "application/json",
  };
  const init: RequestInit = { method, headers, signal: AbortSignal.timeout(10_000) };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  const res = await fetch(url, init);
  if (res.status === 401 || res.status === 403) {
    throw new Error("AdGuard Home 认证失败，请检查用户名密码");
  }
  if (!res.ok) {
    throw new Error(`AdGuard Home 请求失败: HTTP ${res.status}`);
  }
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

// 获取运行状态（含保护开关）
export async function getStatus(cfg: AdGuardConfig): Promise<AdGuardStatus> {
  const data = await agRequest(cfg, "GET", "/control/status");
  return {
    protection_enabled: Boolean(data.protection_enabled),
    dns_queries: Number(data.dns_queries ?? 0),
    blocked_filtering: Number(data.blocked_filtering ?? 0),
    blocked_queries: Number(data.blocked_queries ?? 0),
    replaced_safebrowsing: Number(data.replaced_safebrowsing ?? 0),
    replaced_parental: Number(data.replaced_parental ?? 0),
    num_dns_queries: Number(data.num_dns_queries ?? 0),
    num_blocked_filtering: Number(data.num_blocked_filtering ?? 0),
  };
}

// 获取版本信息
export async function getVersion(cfg: AdGuardConfig): Promise<{ version: string }> {
  const data = await agRequest(cfg, "GET", "/control/version.json");
  return { version: String(data.version ?? "") };
}

// 开/关保护
export async function setProtection(cfg: AdGuardConfig, enabled: boolean): Promise<boolean> {
  await agRequest(cfg, "POST", "/control/protection", { enabled, duration: 0 });
  return enabled;
}

// 获取统计（24 小时）
export async function getStats(cfg: AdGuardConfig): Promise<AdGuardStats> {
  const data = await agRequest(cfg, "GET", "/control/stats");
  return {
    dns_queries: Number(data.dns_queries ?? 0),
    blocked_filtering: Number(data.blocked_filtering ?? 0),
    replaced_safebrowsing: Number(data.replaced_safebrowsing ?? 0),
    replaced_parental: Number(data.replaced_parental ?? 0),
    top_queried_domains: Array.isArray(data.top_queried_domains) ? data.top_queried_domains : [],
    top_blocked_domains: Array.isArray(data.top_blocked_domains) ? data.top_blocked_domains : [],
    top_clients: Array.isArray(data.top_clients) ? data.top_clients : [],
  };
}

// 查询日志
export async function getQueryLog(cfg: AdGuardConfig, limit = 100): Promise<AdGuardQueryLogEntry[]> {
  const data = await agRequest(cfg, "GET", `/control/querylog?limit=${limit}`);
  const entries = Array.isArray(data.data) ? data.data : [];
  return entries.map((e: any) => ({
    time: String(e.time ?? ""),
    question: e.question ? { name: String(e.question.name ?? ""), type: Number(e.question.type ?? 0) } : { name: "", type: 0 },
    answer: Array.isArray(e.answer) ? e.answer : [],
    reason: e.reason ? String(e.reason) : "",
    elapsedMs: e.elapsedMs !== undefined ? String(e.elapsedMs) : "",
    client: e.client ? String(e.client) : "",
    client_ip: e.client_ip ? String(e.client_ip) : "",
    client_id: e.client_id ? String(e.client_id) : "",
    blocked: Boolean(e.reason === "FilteredBlackList" || e.reason === "FilteredSafeBrowsing" || e.reason === "FilteredParental"),
  }));
}

// 清空日志
export async function clearQueryLog(cfg: AdGuardConfig): Promise<void> {
  await agRequest(cfg, "POST", "/control/querylog_clear");
}

// 获取过滤规则列表
export async function getFilters(cfg: AdGuardConfig): Promise<{ filters: AdGuardFilterRule[]; whitelist: AdGuardFilterRule[] }> {
  const data = await agRequest(cfg, "GET", "/control/filtering/status");
  const filters = (Array.isArray(data.filters) ? data.filters : []).map((f: any) => ({
    url: String(f.url ?? ""),
    name: String(f.name ?? ""),
    enabled: Boolean(f.enabled),
    rules_count: Number(f.rules_count ?? 0),
  }));
  const whitelist = (Array.isArray(data.whitelist_filters) ? data.whitelist_filters : []).map((f: any) => ({
    url: String(f.url ?? ""),
    name: String(f.name ?? ""),
    enabled: Boolean(f.enabled),
    rules_count: Number(f.rules_count ?? 0),
    whitelist: true,
  }));
  return { filters, whitelist };
}

// 添加过滤规则
export async function addFilter(cfg: AdGuardConfig, name: string, url: string, whitelist = false): Promise<void> {
  await agRequest(cfg, "POST", "/control/filtering/add_url", { name, url, whitelist });
}

// 移除过滤规则
export async function removeFilter(cfg: AdGuardConfig, url: string, whitelist = false): Promise<void> {
  await agRequest(cfg, "POST", "/control/filtering/remove_url", { url, whitelist });
}

// 刷新过滤规则
export async function refreshFilters(cfg: AdGuardConfig): Promise<void> {
  await agRequest(cfg, "POST", "/control/filtering/refresh", { whitelist: false });
}
