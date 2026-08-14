import fs from "node:fs";
import path from "node:path";
import { Router, ok, fail, sendJSON, readBody, type AppContext } from "./http.js";
import { PORTS } from "./constants.js";
import {
  materializeTemplates,
  writeManualProxies,
  defaultSetupConfig,
  type SetupConfig,
} from "./templates.js";
import {
  readList,
  writeList,
  addEntry,
  removeEntry,
  parseClientLine,
  type ListKind,
} from "./lists.js";
import { readLogs, clearLogs, logStats, type LogQuery } from "./logs.js";
import { verifyPassword, hashPassword } from "./auth.js";
import { DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD } from "./constants.js";
import {
  checkUpdate,
  performUpdate,
  currentVersion,
  restartSelf,
  type UpdateKind,
} from "./updater.js";
import * as adguard from "./adguard.js";

export function buildRouter(ctx: AppContext): Router {
  const router = new Router();
  const { dataDir, db, processes } = ctx;

  // ===== 公开路由 =====
  router.add("GET", "/api/v1/version", (_c, _q, res) => {
    ok(res, { name: "msm", version: "1.0.0", platform: `${process.platform}/${process.arch}` });
  }, { public: true });

  router.add("GET", "/api/v1/setup/check", (_c, _q, res) => {
    ok(res, { initialized: isInitialized(db) });
  }, { public: true });

  router.add("POST", "/api/v1/setup/initialize", async (_c, req, res) => {
    const body = await readBody(req);
    await initializeSetup(db, dataDir, body);
    ok(res, { initialized: true });
  }, { public: true });

  router.add("POST", "/api/v1/auth/login", async (_c, req, res) => {
    const body = await readBody(req);
    const username = String(body.username ?? DEFAULT_ADMIN_USERNAME);
    const password = String(body.password ?? "");
    const user = db.userByUsername(username);
    if (!user || !verifyPassword(password, user.password)) {
      fail(res, 401, "invalid_credentials", "用户名或密码错误");
      return;
    }
    const token = ctx.auth.issue(user);
    db.addAudit(username, "login", "auth", "", 1, req.socket.remoteAddress ?? "");
    ok(res, { token, user: { id: user.id, username: user.username, role: user.role } });
  }, { public: true });

  // ===== 认证路由 =====
  router.add("GET", "/api/v1/auth/me", (_c, _q, res) => {
    ok(res, { authenticated: true });
  });

  router.add("POST", "/api/v1/auth/password", async (_c, req, res) => {
    const body = await readBody(req);
    const current = String(body.current ?? "");
    const next = String(body.next ?? "");
    const username = String(body.username ?? DEFAULT_ADMIN_USERNAME);
    const user = db.userByUsername(username);
    if (!user || !verifyPassword(current, user.password)) {
      fail(res, 401, "invalid_credentials", "当前密码错误");
      return;
    }
    db.upsertAdmin(username, hashPassword(next));
    ok(res, { changed: true });
  });

  // ===== 系统设置 =====
  router.add("GET", "/api/v1/settings", (_c, _q, res) => {
    ok(res, loadSetup(db));
  });

  router.add("PUT", "/api/v1/settings", async (_c, req, res) => {
    const body = await readBody(req);
    const cfg = loadSetup(db);
    const merged = applySetupPatch(cfg, body);
    saveSetup(db, merged);
    // 重新生成配置并重启服务
    applySetup(dataDir, merged, processes);
    ok(res, merged);
  });

  // ===== 服务状态与控制 =====
  router.add("GET", "/api/v1/services", (_c, _q, res) => {
    ok(res, processes.list());
  });

  router.add("POST", "/api/v1/services/:name/:action", async (_c, _q, res, params) => {
    const name = params.name;
    const action = params.action;
    if (name !== "mosdns" && name !== "mihomo" && name !== "adguard") {
      fail(res, 400, "bad_request", "unknown service");
      return;
    }
    try {
      if (action === "start") ok(res, processes.start(name));
      else if (action === "stop") {
        await processes.stop(name);
        ok(res, processes.status(name));
      } else if (action === "restart") ok(res, await processes.restart(name));
      else fail(res, 400, "bad_request", "unknown action");
    } catch (err) {
      fail(res, 500, "service_error", err instanceof Error ? err.message : String(err));
    }
  });

  // ===== 日志 =====
  router.add("GET", "/api/v1/logs/:service", (_c, _q, res, params) => {
    const service = normalizeService(params.service);
    const url = new URL(_q.url ?? "/", "http://x");
    const query: LogQuery = {
      service,
      lines: Number.parseInt(url.searchParams.get("lines") ?? "200", 10),
      level: url.searchParams.get("level") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
    };
    ok(res, { logs: readLogs(dataDir, query), stats: logStats(dataDir, service) });
  });

  router.add("DELETE", "/api/v1/logs/:service", (_c, _q, res, params) => {
    const service = normalizeService(params.service);
    clearLogs(dataDir, service);
    ok(res, { cleared: true });
  });

  // ===== 名单管理 =====
  router.add("GET", "/api/v1/lists/:kind", (_c, _q, res, params) => {
    const kind = normalizeKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown list kind");
      return;
    }
    const items = readList(dataDir, kind);
    if (kind === "client_proxy" || kind === "client_direct") {
      ok(res, { clients: items.map(parseClientLine) });
    } else {
      ok(res, { domains: items });
    }
  });

  router.add("PUT", "/api/v1/lists/:kind", async (_c, req, res, params) => {
    const kind = normalizeKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown list kind");
      return;
    }
    const body = await readBody(req);
    const entries = Array.isArray(body.entries)
      ? body.entries.map(String).map((s) => s.trim()).filter(Boolean)
      : [];
    writeList(dataDir, kind, entries);
    ok(res, { saved: true, count: entries.length });
  });

  router.add("POST", "/api/v1/lists/:kind/entry", async (_c, req, res, params) => {
    const kind = normalizeKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown list kind");
      return;
    }
    const body = await readBody(req);
    const entry = String(body.entry ?? "").trim();
    if (!entry) {
      fail(res, 400, "bad_request", "entry is required");
      return;
    }
    addEntry(dataDir, kind, entry);
    ok(res, { added: true });
  });

  router.add("DELETE", "/api/v1/lists/:kind/entry", async (_c, req, res, params) => {
    const kind = normalizeKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown list kind");
      return;
    }
    const body = await readBody(req);
    const entry = String(body.entry ?? "").trim();
    removeEntry(dataDir, kind, entry);
    ok(res, { removed: true });
  });

  // ===== 配置 =====
  router.add("GET", "/api/v1/config/mihomo", (_c, _q, res) => {
    const file = path.join(dataDir, "configs/mihomo/config.yaml");
    try {
      ok(res, { content: fs.readFileSync(file, "utf8") });
    } catch {
      fail(res, 404, "not_found", "mihomo config not found");
    }
  });

  router.add("PUT", "/api/v1/config/mihomo", async (_c, req, res) => {
    const body = await readBody(req);
    const content = String(body.content ?? "");
    const file = path.join(dataDir, "configs/mihomo/config.yaml");
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content, "utf8");
    ok(res, { saved: true });
  });

  router.add("GET", "/api/v1/config/mosdns", (_c, _q, res) => {
    const file = path.join(dataDir, "configs/mosdns/config.yaml");
    try {
      ok(res, { content: fs.readFileSync(file, "utf8") });
    } catch {
      fail(res, 404, "not_found", "mosdns config not found");
    }
  });

  // ===== 更新 =====
  router.add("GET", "/api/v1/updates", (_c, _q, res) => {
    ok(res, {
      self: { current: currentVersion("self", dataDir) },
      mosdns: { current: currentVersion("mosdns", dataDir) },
      mihomo: { current: currentVersion("mihomo", dataDir) },
    });
  });

  router.add("GET", "/api/v1/updates/:kind/check", async (_c, _q, res, params) => {
    const kind = normalizeUpdateKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown update kind");
      return;
    }
    try {
      const info = await checkUpdate(kind, dataDir);
      ok(res, info);
    } catch (err) {
      fail(res, 500, "check_failed", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("POST", "/api/v1/updates/:kind/apply", async (_c, req, res, params) => {
    const kind = normalizeUpdateKind(params.kind);
    if (!kind) {
      fail(res, 400, "bad_request", "unknown update kind");
      return;
    }
    try {
      // 更新组件前先停止对应服务
      if (kind === "mosdns") {
        await processes.stop("mosdns");
      } else if (kind === "mihomo") {
        await processes.stop("mihomo");
      }
      const result = await performUpdate(kind, dataDir);
      // 组件更新后重启服务
      if (kind === "mosdns") {
        processes.start("mosdns");
      } else if (kind === "mihomo") {
        processes.start("mihomo");
      }
      ok(res, result);
      // 本体更新：延迟重启让响应先返回
      if (kind === "self") {
        setTimeout(() => restartSelf(), 500);
      }
    } catch (err) {
      fail(res, 500, "update_failed", err instanceof Error ? err.message : String(err));
    }
  });

  // ===== AdGuard Home 集成 =====
  router.add("GET", "/api/v1/adguard/config", (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      ok(res, { url: "", username: "", hasPassword: false });
      return;
    }
    // 不回传明文密码，只告知是否已设置
    ok(res, { url: cfg.url, username: cfg.username, hasPassword: Boolean(cfg.password) });
  });

  router.add("PUT", "/api/v1/adguard/config", async (_c, req, res) => {
    const body = await readBody(req);
    saveAdGuardConfig(db, body);
    ok(res, { saved: true });
  });

  router.add("POST", "/api/v1/adguard/test", async (_c, req, res) => {
    const body = await readBody(req);
    const cfg = adGuardConfigFromBody(body);
    if (!cfg) {
      fail(res, 400, "bad_request", "AdGuard 连接配置不完整");
      return;
    }
    try {
      const version = await adguard.getVersion(cfg);
      ok(res, { connected: true, version: version.version });
    } catch (err) {
      fail(res, 500, "connect_failed", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("GET", "/api/v1/adguard/status", async (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    try {
      const status = await adguard.getStatus(cfg);
      const version = await adguard.getVersion(cfg).catch(() => ({ version: "" }));
      ok(res, { ...status, version: version.version });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("POST", "/api/v1/adguard/protection", async (_c, req, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    const body = await readBody(req);
    const enabled = Boolean(body.enabled);
    try {
      await adguard.setProtection(cfg, enabled);
      ok(res, { protection_enabled: enabled });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("GET", "/api/v1/adguard/stats", async (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    try {
      ok(res, await adguard.getStats(cfg));
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("GET", "/api/v1/adguard/querylog", async (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    const url = new URL(_q.url ?? "/", "http://x");
    const limit = Number.parseInt(url.searchParams.get("limit") ?? "100", 10);
    try {
      const entries = await adguard.getQueryLog(cfg, limit);
      ok(res, { logs: entries });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("POST", "/api/v1/adguard/querylog/clear", async (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    try {
      await adguard.clearQueryLog(cfg);
      ok(res, { cleared: true });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("GET", "/api/v1/adguard/filters", async (_c, _q, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    try {
      ok(res, await adguard.getFilters(cfg));
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("POST", "/api/v1/adguard/filters/add", async (_c, req, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    const body = await readBody(req);
    const name = String(body.name ?? "");
    const url = String(body.url ?? "");
    const whitelist = Boolean(body.whitelist ?? false);
    if (!url) {
      fail(res, 400, "bad_request", "规则 URL 不能为空");
      return;
    }
    try {
      await adguard.addFilter(cfg, name || url, url, whitelist);
      ok(res, { added: true });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  router.add("POST", "/api/v1/adguard/filters/remove", async (_c, req, res) => {
    const cfg = loadAdGuardConfig(db);
    if (!cfg) {
      fail(res, 400, "not_configured", "尚未配置 AdGuard Home 连接信息");
      return;
    }
    const body = await readBody(req);
    const url = String(body.url ?? "");
    const whitelist = Boolean(body.whitelist ?? false);
    if (!url) {
      fail(res, 400, "bad_request", "规则 URL 不能为空");
      return;
    }
    try {
      await adguard.removeFilter(cfg, url, whitelist);
      ok(res, { removed: true });
    } catch (err) {
      fail(res, 500, "adguard_error", err instanceof Error ? err.message : String(err));
    }
  });

  return router;
}

// ===== AdGuard 配置存储 =====

function loadAdGuardConfig(db: AppContext["db"]): adguard.AdGuardConfig | null {
  const url = db.getSetting("adguard.url", "");
  const username = db.getSetting("adguard.username", "");
  const password = db.getSetting("adguard.password", "");
  if (!url || !username) return null;
  return { url, username, password };
}

function saveAdGuardConfig(db: AppContext["db"], body: Record<string, unknown>): void {
  const url = String(body.url ?? "").trim();
  const username = String(body.username ?? "").trim();
  if (url) db.setSetting("adguard.url", url.replace(/\/$/, ""));
  if (username) db.setSetting("adguard.username", username);
  // 仅当密码字段非空时才更新（空串表示保留已保存的密码）
  if ("password" in body && String(body.password) !== "") {
    db.setSetting("adguard.password", String(body.password));
  }
}

function adGuardConfigFromBody(body: Record<string, unknown>): adguard.AdGuardConfig | null {
  const url = String(body.url ?? "").trim();
  const username = String(body.username ?? "").trim();
  const password = String(body.password ?? "");
  if (!url || !username) return null;
  return { url, username, password };
}

// ===== 辅助函数 =====

function isInitialized(db: AppContext["db"]): boolean {
  const setup = db.latestSetup();
  return Boolean(setup && setup.is_initialized === 1);
}

function loadSetup(db: AppContext["db"]): SetupConfig {
  const row = db.latestSetup();
  if (!row) return defaultSetupConfig();
  return {
    timezone: row.timezone,
    webPort: row.web_port,
    selectedInterface: row.selected_interface,
    dnsOn: row.dns_on,
    dnsOff: row.dns_off,
    enableIPv6: row.enable_ipv6 === 1,
    proxyMode: (row.proxy_mode === "tun" ? "tun" : "nft") as SetupConfig["proxyMode"],
    nftProxyPolicy: row.nft_proxy_policy,
    mosdnsEnabled: row.mosdns_enabled === 1,
    subscriptionUrls: row.subscription_urls,
    mihomoProxies: row.mihomo_proxies,
  };
}

function saveSetup(db: AppContext["db"], cfg: SetupConfig): void {
  db.upsertSetup({
    timezone: cfg.timezone,
    web_port: cfg.webPort,
    selected_interface: cfg.selectedInterface,
    dns_on: cfg.dnsOn,
    dns_off: cfg.dnsOff,
    enable_ipv6: cfg.enableIPv6 ? 1 : 0,
    proxy_mode: cfg.proxyMode,
    nft_proxy_policy: cfg.nftProxyPolicy,
    mosdns_enabled: cfg.mosdnsEnabled ? 1 : 0,
    subscription_urls: cfg.subscriptionUrls,
    mihomo_proxies: cfg.mihomoProxies,
    is_initialized: 1,
  });
}

function applySetupPatch(cfg: SetupConfig, patch: Record<string, unknown>): SetupConfig {
  const out = { ...cfg };
  const str = (v: unknown, fallback: string) => (typeof v === "string" && v.trim() ? v.trim() : fallback);
  const bool = (v: unknown, fallback: boolean) => (typeof v === "boolean" ? v : fallback);
  if ("timezone" in patch) out.timezone = str(patch.timezone, out.timezone);
  if ("webPort" in patch) out.webPort = str(patch.webPort, out.webPort);
  if ("selectedInterface" in patch) out.selectedInterface = str(patch.selectedInterface, out.selectedInterface);
  if ("dnsOn" in patch) out.dnsOn = str(patch.dnsOn, out.dnsOn);
  if ("dnsOff" in patch) out.dnsOff = str(patch.dnsOff, out.dnsOff);
  if ("enableIPv6" in patch) out.enableIPv6 = bool(patch.enableIPv6, out.enableIPv6);
  if ("proxyMode" in patch && (patch.proxyMode === "nft" || patch.proxyMode === "tun")) {
    out.proxyMode = patch.proxyMode;
  }
  if ("mosdnsEnabled" in patch) out.mosdnsEnabled = bool(patch.mosdnsEnabled, out.mosdnsEnabled);
  if ("subscriptionUrls" in patch) out.subscriptionUrls = str(patch.subscriptionUrls, out.subscriptionUrls);
  if ("mihomoProxies" in patch) out.mihomoProxies = str(patch.mihomoProxies, out.mihomoProxies);
  return out;
}

async function initializeSetup(db: AppContext["db"], dataDir: string, body: Record<string, unknown>): Promise<void> {
  const cfg = defaultSetupConfig();
  const merged = applySetupPatch(cfg, body);
  saveSetup(db, merged);
  // 创建默认管理员
  const username = String(body.username ?? DEFAULT_ADMIN_USERNAME);
  const password = String(body.password ?? DEFAULT_ADMIN_PASSWORD);
  db.upsertAdmin(username, hashPassword(password));
  // 生成配置
  materializeTemplates(dataDir, merged);
  writeManualProxies(dataDir, merged.mihomoProxies);
}

async function applySetup(dataDir: string, cfg: SetupConfig, processes: AppContext["processes"]): Promise<void> {
  materializeTemplates(dataDir, cfg);
  writeManualProxies(dataDir, cfg.mihomoProxies);
  await processes.restart("mosdns");
  await processes.restart("mihomo");
}

function normalizeService(value: string): LogQuery["service"] {
  const v = value.toLowerCase();
  if (v === "mosdns" || v === "mihomo") return v;
  return "msm";
}

function normalizeUpdateKind(value: string): UpdateKind | null {
  const v = value.toLowerCase();
  if (v === "self" || v === "mosdns" || v === "mihomo") return v;
  return null;
}

function normalizeKind(value: string): ListKind | null {
  const v = value.toLowerCase();
  if (v === "whitelist" || v === "blocklist" || v === "client_proxy" || v === "client_direct") {
    return v as ListKind;
  }
  return null;
}
