import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { ServerResponse, IncomingMessage } from "node:http";
import type { Database } from "./db.js";
import type { Auth } from "./auth.js";
import type { ProcessManager } from "./process.js";

export interface AppContext {
  dataDir: string;
  db: Database;
  auth: Auth;
  processes: ProcessManager;
}

export type Handler = (ctx: AppContext, req: IncomingMessage, res: ServerResponse, params: Record<string, string>, url: URL) => void | Promise<void>;

interface Route {
  method: string;
  pattern: RegExp;
  public?: boolean;
  handler: Handler;
}

export class Router {
  private routes: Route[] = [];

  add(method: string, path: string, handler: Handler, opts?: { public?: boolean }): void {
    const pattern = new RegExp(
      "^" + path.replace(/:[^/]+/g, (m) => `(?<${m.slice(1)}>[^/]+)`) + "$"
    );
    this.routes.push({ method, pattern, handler, public: opts?.public });
  }

  match(method: string, pathname: string): { route: Route; params: Record<string, string> } | null {
    for (const route of this.routes) {
      if (route.method !== method) continue;
      const m = pathname.match(route.pattern);
      if (m) return { route, params: m.groups ?? {} };
    }
    return null;
  }
}

// JSON 工具
export function sendJSON(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Authorization, Content-Type",
    "Access-Control-Allow-Methods": "GET, POST, PUT, DELETE, OPTIONS",
  });
  res.end(payload);
}

export function ok(res: ServerResponse, data: unknown): void {
  sendJSON(res, 200, { success: true, data });
}

export function fail(res: ServerResponse, status: number, error: string, message: string): void {
  sendJSON(res, status, { success: false, error, message });
}

export async function readBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const text = Buffer.concat(chunks).toString("utf8");
  if (!text) return {};
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function createServer(ctx: AppContext, router: Router): http.Server {
  // 前端静态目录：探测多个候选路径（兼容本地开发与部署结构）
  const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
  const webDist = resolveWebDist(SRC_DIR);

  return http.createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    // CORS 预检
    if (req.method === "OPTIONS") {
      sendJSON(res, 204, {});
      return;
    }

    const matched = router.match(req.method ?? "GET", url.pathname);
    if (!matched) {
      // 非 API 路径尝试静态文件
      if (req.method === "GET" && !url.pathname.startsWith("/api/")) {
        serveStatic(res, webDist, url.pathname);
        return;
      }
      fail(res, 404, "not_found", `API endpoint not found: ${req.method} ${url.pathname}`);
      return;
    }

    // 认证（公开路由除外）
    if (!matched.route.public) {
      const authHeader = req.headers.authorization ?? "";
      const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : url.searchParams.get("token") ?? "";
      const session = ctx.auth.verify(token);
      if (!session) {
        fail(res, 401, "unauthorized", "请提供认证令牌");
        return;
      }
    }

    try {
      await matched.route.handler(ctx, req, res, matched.params, url);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      fail(res, 500, "internal_error", message);
    }
  });
}

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function serveStatic(res: ServerResponse, root: string, pathname: string): void {
  // SPA 回退：任何非文件路径回 index.html
  let rel = pathname.replace(/^\/+/, "");
  if (!rel) rel = "index.html";

  let filePath = path.join(root, rel);
  if (!fs.existsSync(filePath) || fs.statSync(filePath).isDirectory()) {
    filePath = path.join(root, "index.html");
  }

  // 路径穿越防护
  const rootAbs = path.resolve(root);
  const fileAbs = path.resolve(filePath);
  if (!fileAbs.startsWith(rootAbs)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  if (!fs.existsSync(fileAbs)) {
    res.writeHead(404);
    res.end("Not Found");
    return;
  }

  const ext = path.extname(fileAbs).toLowerCase();
  res.writeHead(200, { "Content-Type": MIME[ext] ?? "application/octet-stream" });
  res.end(fs.readFileSync(fileAbs));
}

// 解析前端静态目录：探测候选路径，兼容本地开发与生产部署结构
function resolveWebDist(srcDir: string): string {
  // 1. 环境变量显式指定
  if (process.env.MSM_WEB_DIR) {
    return process.env.MSM_WEB_DIR;
  }
  // 2. 候选路径（按可能性排序）
  const candidates = [
    // 部署结构: /usr/local/msm/bin + /usr/local/msm/web/dist
    path.resolve(srcDir, "../web/dist"),
    // 部署结构（旧）: /usr/local/msm/bin + /usr/local/msm/web
    path.resolve(srcDir, "../web"),
    // 本地开发: msf/server/dist + msf/web/dist
    path.resolve(srcDir, "../../web/dist"),
    // 本地开发（旧）: msf/server/src + msf/web/dist
    path.resolve(srcDir, "../../../web/dist"),
  ];
  for (const candidate of candidates) {
    try {
      if (fs.existsSync(path.join(candidate, "index.html"))) {
        return candidate;
      }
    } catch {
      /* ignore */
    }
  }
  // 默认返回第一个候选（可能 404，但保证不崩）
  return candidates[0];
}
