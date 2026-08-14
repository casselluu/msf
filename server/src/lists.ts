import fs from "node:fs";
import path from "node:path";

// 名单文件相对 configs/mosdns 的路径
const RULE_DIR = "rule";

export type ListKind = "whitelist" | "blocklist" | "client_proxy" | "client_direct";

const LIST_FILES: Record<ListKind, string> = {
  // 白名单：国内直连域名（走 realip）
  whitelist: "rule/whitelist.txt",
  // 黑名单：屏蔽域名（reject）
  blocklist: "rule/blocklist.txt",
  // 指定客户端走代理（switch2 = A）
  client_proxy: "client_ip.txt",
  // 指定客户端不走代理（switch12 = A）
  client_direct: "rule/switch12.txt",
};

export interface ClientEntry {
  ip: string;
  mac?: string;
  name?: string;
}

// 读取名单（每行一条，支持 # 注释与空行）
export function readList(dataDir: string, kind: ListKind): string[] {
  const file = path.join(dataDir, "configs/mosdns", LIST_FILES[kind]);
  try {
    const content = fs.readFileSync(file, "utf8");
    return content
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line && !line.startsWith("#"));
  } catch {
    return [];
  }
}

// 写入名单（覆盖写，保留注释头可选）
export function writeList(dataDir: string, kind: ListKind, entries: string[], header = ""): void {
  const rel = LIST_FILES[kind];
  const file = path.join(dataDir, "configs/mosdns", rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const body = (header ? header + "\n" : "") + entries.join("\n") + "\n";
  fs.writeFileSync(file, body, "utf8");
}

// 追加/删除单条（幂等）
export function addEntry(dataDir: string, kind: ListKind, entry: string): void {
  const items = readList(dataDir, kind);
  if (!items.includes(entry)) items.push(entry);
  writeList(dataDir, kind, items);
}

export function removeEntry(dataDir: string, kind: ListKind, entry: string): void {
  const items = readList(dataDir, kind).filter((i) => i !== entry);
  writeList(dataDir, kind, items);
}

// 解析客户端 IP 条目（支持 "ip name" / "ip,mac" 格式，宽松处理）
export function parseClientLine(line: string): ClientEntry {
  const trimmed = line.trim();
  // 简单按空白/逗号拆分，第一段为 ip
  const parts = trimmed.split(/[\s,]+/).filter(Boolean);
  const ip = parts[0] ?? "";
  const rest = parts.slice(1);
  return { ip, mac: rest.find((p) => p.includes(":")) ?? "", name: rest.find((p) => !p.includes(":")) ?? "" };
}

// 客户端是否走代理（存在于 client_ip.txt 且 switch2 开启）
export function clientUsesProxy(dataDir: string, ip: string): boolean {
  const clients = readList(dataDir, "client_proxy");
  return clients.some((line) => parseClientLine(line).ip === ip);
}

// 获取 MosDNS 运行状态（通过 API 探测）
export async function mosdnsRunning(apiPort = 9099): Promise<boolean> {
  try {
    const res = await fetch(`http://127.0.0.1:${apiPort}/`, { signal: AbortSignal.timeout(1000) });
    return res.ok;
  } catch {
    return false;
  }
}
