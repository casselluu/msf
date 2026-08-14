import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { PORTS } from "./constants.js";

// 更新类型：本体（MSM）、MosDNS、Mihomo
export type UpdateKind = "self" | "mosdns" | "mihomo";

export interface UpdateInfo {
  kind: UpdateKind;
  current: string;
  latest: string;
  hasUpdate: boolean;
  releaseNotes?: string;
  assetName?: string;
  assetSize?: number;
}

export interface UpdateResult {
  kind: UpdateKind;
  from: string;
  to: string;
  ok: boolean;
  needsRestart: boolean;
  message: string;
}

// 更新源配置
const GITHUB_API = "https://api.github.com";
const REPO_SELF = "casselluu/msf";
const REPO_MOSDNS = "IrineSistiana/mosdns";
const REPO_MIHOMO = "MetaCubeX/mihomo";

function repoFor(kind: UpdateKind): string {
  switch (kind) {
    case "self":
      return REPO_SELF;
    case "mosdns":
      return REPO_MOSDNS;
    case "mihomo":
      return REPO_MIHOMO;
  }
}

function arch(): string {
  return process.arch === "x64" ? "amd64" : process.arch === "arm64" ? "arm64" : process.arch;
}

function goos(): string {
  return process.platform === "linux" ? "linux" : process.platform;
}

// GitHub API 请求（带 User-Agent，GitHub 要求）
async function githubRequest(url: string): Promise<any> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": "msm-updater",
      Accept: "application/vnd.github+json",
    },
    signal: AbortSignal.timeout(30_000),
  });
  if (!res.ok) {
    throw new Error(`GitHub API 请求失败: HTTP ${res.status}`);
  }
  return res.json();
}

// 获取最新 release 信息
export async function latestRelease(kind: UpdateKind): Promise<{
  tag: string;
  notes: string;
  assets: { name: string; url: string; size: number }[];
}> {
  const repo = repoFor(kind);
  const data = await githubRequest(`${GITHUB_API}/repos/${repo}/releases/latest`);
  return {
    tag: String(data.tag_name ?? ""),
    notes: String(data.body ?? ""),
    assets: (data.assets ?? []).map((a: any) => ({
      name: String(a.name),
      url: String(a.browser_download_url),
      size: Number(a.size ?? 0),
    })),
  };
}

// 根据类型匹配资产
function matchAsset(kind: UpdateKind, assets: { name: string; url: string; size: number }[]): { name: string; url: string; size: number } | null {
  const a = arch();
  if (kind === "self") {
    // 本体为纯 Node 产物，跨平台通用：优先匹配无架构后缀的 msm-linux-<version>.tar.gz
    return (
      assets.find((x) => /^msm-linux-v?[0-9].*\.tar\.gz$/.test(x.name)) ??
      assets.find((x) => x.name.includes(`msm-linux-${a}`) && x.name.endsWith(".tar.gz")) ??
      null
    );
  }
  if (kind === "mosdns") {
    // mosdns-linux-amd64.zip
    return assets.find((x) => x.name.includes(`mosdns-linux-${a}`) && x.name.endsWith(".zip")) ?? null;
  }
  // mihomo: 优先 compatible 版本（兼容更多 CPU），否则普通版本
  const mihomoAssets = assets.filter((x) => x.name.includes(`mihomo-linux-${a}`) && x.name.endsWith(".gz"));
  return (
    mihomoAssets.find((x) => x.name.includes("compatible")) ??
    mihomoAssets.find((x) => !x.name.includes("compatible")) ??
    null
  );
}

// 下载文件
async function downloadFile(url: string, dest: string): Promise<void> {
  const res = await fetch(url, {
    headers: { "User-Agent": "msm-updater" },
    signal: AbortSignal.timeout(10 * 60_000),
  });
  if (!res.ok) throw new Error(`下载失败: HTTP ${res.status}`);
  const buf = Buffer.from(await res.arrayBuffer());
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, buf);
}

// 校验 SHA256（可选）
export function sha256File(file: string): string {
  const buf = fs.readFileSync(file);
  return createHash("sha256").update(buf).digest("hex");
}

// 当前版本
export function currentVersion(kind: UpdateKind, dataDir: string): string {
  if (kind === "self") {
    return "1.0.0"; // 本体版本（与 package.json 同步）
  }
  if (kind === "mosdns") {
    const bin = path.join(dataDir, "data/binaries/mosdns/mosdns");
    if (!fs.existsSync(bin)) return "";
    try {
      const out = execFileSync(bin, ["version"], { timeout: 3000 }).toString().trim();
      return out.split("\n")[0];
    } catch {
      return "unknown";
    }
  }
  const bin = path.join(dataDir, "data/binaries/mihomo/mihomo");
  if (!fs.existsSync(bin)) return "";
  try {
    const out = execFileSync(bin, ["-v"], { timeout: 3000 }).toString().trim();
    return out.split("\n")[0];
  } catch {
    return "unknown";
  }
}

// 检查更新
export async function checkUpdate(kind: UpdateKind, dataDir: string): Promise<UpdateInfo> {
  const current = currentVersion(kind, dataDir);
  let latest = "";
  let assetName = "";
  let assetSize = 0;
  let releaseNotes = "";
  try {
    const release = await latestRelease(kind);
    latest = release.tag.replace(/^v/, "");
    releaseNotes = release.notes;
    const asset = matchAsset(kind, release.assets);
    if (asset) {
      assetName = asset.name;
      assetSize = asset.size;
    }
  } catch (err) {
    return {
      kind,
      current,
      latest,
      hasUpdate: false,
      releaseNotes: err instanceof Error ? err.message : String(err),
    };
  }
  return {
    kind,
    current,
    latest,
    hasUpdate: Boolean(current && latest && current !== latest),
    releaseNotes,
    assetName,
    assetSize,
  };
}

// 安装目录推断：从启动脚本或环境变量
function detectPrefix(): string {
  const env = process.env.MSM_PREFIX;
  if (env && env.trim()) return env.trim();
  // 默认与 install.sh 一致
  return "/usr/local/msm";
}

// 执行更新
export async function performUpdate(
  kind: UpdateKind,
  dataDir: string,
  onProgress?: (msg: string) => void
): Promise<UpdateResult> {
  const report = (msg: string) => onProgress?.(msg);
  const from = currentVersion(kind, dataDir);

  const release = await latestRelease(kind);
  const to = release.tag.replace(/^v/, "");
  const asset = matchAsset(kind, release.assets);
  if (!asset) {
    throw new Error(`未找到适合 ${goos()}/${arch()} 的更新资产`);
  }

  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "msm-update-"));
  const dest = path.join(tmp, asset.name);
  try {
    report(`下载 ${asset.name} ...`);
    await downloadFile(asset.url, dest);

    if (kind === "self") {
      // 本体：解压 tarball 并替换安装目录
      const prefix = detectPrefix();
      report(`解压并安装到 ${prefix} ...`);
      installSelf(dest, prefix);
      return { kind, from, to, ok: true, needsRestart: true, message: "本体更新完成，正在重启..." };
    }

    if (kind === "mosdns") {
      const binDir = path.join(dataDir, "data/binaries/mosdns");
      report(`解压 MosDNS 到 ${binDir} ...`);
      installMosdns(dest, binDir);
      return { kind, from, to, ok: true, needsRestart: false, message: "MosDNS 更新完成，重启服务生效" };
    }

    // mihomo: gz 解压为单文件
    const binDir = path.join(dataDir, "data/binaries/mihomo");
    report(`解压 Mihomo 到 ${binDir} ...`);
    installMihomo(dest, binDir);
    return { kind, from, to, ok: true, needsRestart: false, message: "Mihomo 更新完成，重启服务生效" };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

// 安装本体：解压 tarball 覆盖安装目录
function installSelf(tarball: string, prefix: string): void {
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), "msm-self-"));
  try {
    execFileSync("tar", ["-xzf", tarball, "-C", extractDir], { stdio: "ignore" });
    // tarball 内结构: msm-x.y.z-linux/{server,web,install.sh,...}
    const entries = fs.readdirSync(extractDir);
    const pkgDir = entries.find((e) => fs.statSync(path.join(extractDir, e)).isDirectory());
    if (!pkgDir) throw new Error("tarball 结构异常");
    const src = path.join(extractDir, pkgDir);

    // 备份旧版本（失败可回滚）
    const backup = `${prefix}.bak-${Date.now()}`;
    if (fs.existsSync(prefix)) {
      fs.renameSync(prefix, backup);
    }
    try {
      fs.mkdirSync(prefix, { recursive: true });
      for (const sub of ["server", "web", "install.sh", "uninstall.sh", "README.md"]) {
        const s = path.join(src, sub);
        if (fs.existsSync(s)) {
          fs.cpSync(s, path.join(prefix, sub), { recursive: true });
        }
      }
      // 保留旧数据目录的引用（数据目录独立于安装目录，无需迁移）
      fs.rmSync(backup, { recursive: true, force: true });
    } catch (err) {
      // 回滚
      if (fs.existsSync(backup)) {
        fs.rmSync(prefix, { recursive: true, force: true });
        fs.renameSync(backup, prefix);
      }
      throw err;
    }
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

// 安装 MosDNS：解压 zip
function installMosdns(zipFile: string, binDir: string): void {
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), "msm-mosdns-"));
  try {
    execFileSync("unzip", ["-o", zipFile, "-d", extractDir], { stdio: "ignore" });
    const bin = findBinary(extractDir, "mosdns");
    fs.mkdirSync(binDir, { recursive: true });
    fs.copyFileSync(bin, path.join(binDir, "mosdns"));
    fs.chmodSync(path.join(binDir, "mosdns"), 0o755);
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }
}

// 安装 Mihomo：解压 gz 为单文件
function installMihomo(gzFile: string, binDir: string): void {
  const binPath = path.join(binDir, "mihomo");
  fs.mkdirSync(binDir, { recursive: true });
  const tmpBin = binPath + ".new";
  try {
    const gz = fs.readFileSync(gzFile);
    const out = gunzipSync(gz);
    fs.writeFileSync(tmpBin, out);
    fs.chmodSync(tmpBin, 0o755);
    fs.renameSync(tmpBin, binPath);
  } catch {
    // 回退：使用 gunzip 命令
    execFileSync("sh", ["-c", `gunzip -c "${gzFile}" > "${tmpBin}"`], { maxBuffer: 512 * 1024 * 1024 });
    fs.chmodSync(tmpBin, 0o755);
    fs.renameSync(tmpBin, binPath);
  }
}

function findBinary(dir: string, name: string): string {
  const walk = (d: string): string | null => {
    for (const entry of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, entry.name);
      if (entry.isDirectory()) {
        const r = walk(p);
        if (r) return r;
      } else if (entry.name === name) {
        return p;
      }
    }
    return null;
  };
  const found = walk(dir);
  if (!found) throw new Error(`压缩包中未找到 ${name} 二进制`);
  return found;
}

// 触发本体重启（通过 systemd 或进程信号）
export function restartSelf(): void {
  // 让当前进程优雅退出，systemd 会自动拉起
  process.kill(process.pid, "SIGTERM");
}
