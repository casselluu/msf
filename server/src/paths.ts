import { homedir } from "node:os";
import path from "node:path";
import fs from "node:fs";

// 解析数据目录。优先显式参数，其次环境变量，最后默认路径。
export function resolveDataDir(explicit?: string): string {
  if (explicit && explicit.trim()) return explicit.trim();
  const env =
    process.env.MSM_DATA_DIR || process.env.MSM_FREE_DATA_DIR;
  if (env && env.trim()) return env.trim();
  if (process.getuid && process.getuid() === 0) return "/opt/msm";
  return path.join(homedir(), ".msm");
}

// 数据目录内关键子目录
export function layoutDirs(dataDir: string): Record<string, string> {
  const d = (rel: string) => path.join(dataDir, rel);
  return {
    root: dataDir,
    configs: d("configs"),
    mosdns: d("configs/mosdns"),
    mosdnsSubConfig: d("configs/mosdns/sub_config"),
    mosdnsRule: d("configs/mosdns/rule"),
    mosdnsGen: d("configs/mosdns/gen"),
    mihomo: d("configs/mihomo"),
    mihomoProxyProviders: d("configs/mihomo/proxy_providers"),
    mihomoUi: d("configs/mihomo/ui"),
    binaries: d("data/binaries"),
    mosdnsBin: d("data/binaries/mosdns"),
    mihomoBin: d("data/binaries/mihomo"),
    logs: d("logs"),
    database: d("database"),
    dbFile: d("database/msm.db"),
  };
}

export function ensureLayout(dataDir: string): Record<string, string> {
  const dirs = layoutDirs(dataDir);
  const needed = [
    "configs/mosdns/sub_config",
    "configs/mosdns/rule",
    "configs/mosdns/gen",
    "configs/mosdns/cache",
    "configs/mosdns/srs",
    "configs/mosdns/webinfo",
    "configs/mihomo/proxy_providers",
    "configs/mihomo/ui",
    "data/binaries/mosdns",
    "data/binaries/mihomo",
    "logs",
    "database",
  ];
  for (const rel of needed) {
    fs.mkdirSync(path.join(dataDir, rel), { recursive: true });
  }
  return dirs;
}
