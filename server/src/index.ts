import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { resolveDataDir, ensureLayout } from "./paths.js";
import { Database } from "./db.js";
import { Auth, ensureSecret } from "./auth.js";
import { ProcessManager } from "./process.js";
import { buildRouter } from "./routes.js";
import { createServer, sendJSON, type AppContext } from "./http.js";
import { PORTS, DEFAULT_ADMIN_USERNAME, DEFAULT_ADMIN_PASSWORD } from "./constants.js";
import { hashPassword } from "./auth.js";
import { materializeTemplates, writeManualProxies, defaultSetupConfig } from "./templates.js";

const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));

function parseArgs(argv: string[]): { dataDir?: string; host: string; port: number } {
  let dataDir: string | undefined;
  let host = "0.0.0.0";
  let port: number = PORTS.web;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "-c" || arg === "--config") dataDir = argv[++i];
    else if (arg.startsWith("--config=")) dataDir = arg.slice("--config=".length);
    else if (arg === "--host") host = argv[++i];
    else if (arg.startsWith("--host=")) host = arg.slice("--host=".length);
    else if (arg === "-p" || arg === "--port") port = Number.parseInt(argv[++i], 10);
    else if (arg.startsWith("--port=")) port = Number.parseInt(arg.slice("--port=".length), 10);
  }
  return { dataDir, host, port };
}

async function main(): Promise<void> {
  const { dataDir: explicit, host, port } = parseArgs(process.argv.slice(2));
  const dataDir = resolveDataDir(explicit);
  const dirs = ensureLayout(dataDir);

  // 初始化数据库与认证
  const db = new Database(dirs.dbFile);
  const secret = ensureSecret(db, dataDir);
  const auth = new Auth(secret);

  // 首次启动：创建默认管理员 + 生成默认配置
  if (!db.latestSetup()) {
    db.upsertAdmin(DEFAULT_ADMIN_USERNAME, hashPassword(DEFAULT_ADMIN_PASSWORD));
    const cfg = defaultSetupConfig();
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
      subscription_urls: "",
      mihomo_proxies: "",
      is_initialized: 0,
    });
    materializeTemplates(dataDir, cfg);
  }

  const processes = new ProcessManager(dataDir);
  const ctx: AppContext = { dataDir, db, auth, processes };
  const router = buildRouter(ctx);

  // 尝试恢复已启用服务（非阻塞）
  const setup = db.latestSetup();
  if (setup && setup.is_initialized === 1) {
    processes.startEnabled().catch((err) => {
      console.warn("启动服务失败:", err instanceof Error ? err.message : err);
    });
  }

  const server = createServer(ctx, router);
  server.listen(port, host, () => {
    console.log(`msm 控制面监听 http://${host}:${port} 数据目录: ${dataDir}`);
  });

  const shutdown = async () => {
    console.log("\n正在停止服务...");
    await processes.stopAll().catch(() => {});
    db.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);
}

main().catch((err) => {
  console.error("启动失败:", err);
  process.exit(1);
});
