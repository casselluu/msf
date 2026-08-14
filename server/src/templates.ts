import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { FAKE_IP_V4, FAKE_IP_V6, PORTS } from "./constants.js";

// 模板根目录（编译后 dist/templates 与 src/templates 的相对关系）
const SRC_DIR = path.dirname(fileURLToPath(import.meta.url));
const TEMPLATES_DIR = path.resolve(SRC_DIR, "../templates");

function templatePath(...rel: string[]): string {
  return path.join(TEMPLATES_DIR, ...rel);
}

function readTemplate(...rel: string[]): string {
  return fs.readFileSync(templatePath(...rel), "utf8");
}

export interface SetupConfig {
  timezone: string;
  webPort: string;
  selectedInterface: string;
  dnsOn: string;
  dnsOff: string;
  enableIPv6: boolean;
  proxyMode: "nft" | "tun";
  nftProxyPolicy: string;
  mosdnsEnabled: boolean;
  subscriptionUrls: string;
  mihomoProxies: string;
}

export function defaultSetupConfig(): SetupConfig {
  return {
    timezone: "Asia/Shanghai",
    webPort: String(PORTS.web),
    selectedInterface: "eth0",
    dnsOn: "127.0.0.1",
    dnsOff: "223.5.5.5",
    enableIPv6: true,
    proxyMode: "nft",
    nftProxyPolicy: "direct_default",
    mosdnsEnabled: true,
    subscriptionUrls: "",
    mihomoProxies: "",
  };
}

// 递归复制模板目录到目标目录（覆盖结构文件，不覆盖用户数据文件）
export function materializeTemplates(
  dataDir: string,
  cfg: SetupConfig
): { mosdnsConfig: string; mihomoConfig: string } {
  const mosdnsRoot = path.join(dataDir, "configs/mosdns");
  const mihomoRoot = path.join(dataDir, "configs/mihomo");

  // 1. 复制 MosDNS 模板
  copyDir(templatePath("mosdns"), mosdnsRoot);

  // 2. 渲染 fakeip fixip.txt（替换 fakeip 网段）
  renderFixIP(mosdnsRoot, cfg);

  // 3. 渲染 Mihomo 配置
  const mihomoConfig = renderMihomo(dataDir, cfg);
  fs.mkdirSync(path.join(mihomoRoot, "proxy_providers"), { recursive: true });
  fs.writeFileSync(path.join(mihomoRoot, "config.yaml"), mihomoConfig, "utf8");

  return {
    mosdnsConfig: path.join(mosdnsRoot, "config.yaml"),
    mihomoConfig: path.join(mihomoRoot, "config.yaml"),
  };
}

function copyDir(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true });
  for (const entry of fs.readdirSync(src, { withFileTypes: true })) {
    const s = path.join(src, entry.name);
    const d = path.join(dest, entry.name);
    if (entry.isDirectory()) {
      copyDir(s, d);
    } else {
      // 不覆盖已存在的用户数据文件，但覆盖结构模板
      fs.copyFileSync(s, d);
    }
  }
}

function renderFixIP(mosdnsRoot: string, cfg: SetupConfig): void {
  const fixipPath = path.join(mosdnsRoot, "nft/fixip.txt");
  let content = fs.readFileSync(fixipPath, "utf8");
  content = content.replaceAll(FAKE_IP_V4, fakeIPv4RouteCIDR());
  content = content.replaceAll(FAKE_IP_V6, FAKE_IP_V6);
  if (!cfg.enableIPv6) {
    content = content
      .split("\n")
      .filter((line) => !line.includes(":"))
      .join("\n");
  }
  fs.writeFileSync(fixipPath, content, "utf8");
}

function fakeIPv4RouteCIDR(): string {
  // 28.0.0.0/8 -> 28.0.0.0/8 路由网段保持不变
  return FAKE_IP_V4;
}

function renderMihomo(dataDir: string, cfg: SetupConfig): string {
  const template = readTemplate("mihomo/config.yaml");
  let content = template;

  // 网口指定
  content = content.replace(/^interface-name:.*$/m, `interface-name: ${cfg.selectedInterface}`);
  // ipv6 开关
  content = content.replace(/^ipv6: (true|false)$/m, `ipv6: ${cfg.enableIPv6}`);
  // fake-ip 网段
  content = content.replace(/fake-ip-range: .*/m, `fake-ip-range: ${FAKE_IP_V4}`);
  content = content.replace(/fake-ip-range6: .*/m, `fake-ip-range6: ${FAKE_IP_V6}`);

  // external-ui 指向本机数据目录
  const uiPath = path.join(dataDir, "configs/mihomo/ui");
  content = content.replace(/^external-ui: .*$/m, `external-ui: ${uiPath}`);

  // TUN 模式：启用 tun，关闭 redir/tproxy 端口
  if (cfg.proxyMode === "tun") {
    content = content.replace(/^  enable: false$/m, "  enable: true");
    content = content.replace(/^redir-port: .*$/m, "redir-port: 0");
    content = content.replace(/^tproxy-port: .*$/m, "tproxy-port: 0");
  }

  return content;
}

// 生成手动节点 proxy-provider 文件
export function writeManualProxies(dataDir: string, mihomoProxies: string): string {
  const filePath = path.join(dataDir, "configs/mihomo/proxy_providers/msm_manual.yaml");
  const trimmed = mihomoProxies.trim();
  if (!trimmed) {
    // 无手动节点时写空注释，避免无效 provider
    fs.writeFileSync(filePath, "# 无手动节点\n", "utf8");
    return filePath;
  }
  const proxies = trimmed
    .split("\n")
    .map((l) => l.trim())
    .filter(Boolean);
  const body = `proxies:\n${proxies.map((p) => `  - ${p}`).join("\n")}\n`;
  fs.writeFileSync(filePath, body, "utf8");
  return filePath;
}
