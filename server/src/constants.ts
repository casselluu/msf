// 全局常量与默认配置
export const APP_NAME = "msm";

// 端口分配（与 mssb 模板保持一致）
export const PORTS = {
  web: 7777, // Web 管理界面
  dns: 5354, // MosDNS 入口（匹配 AdGuard Home 上游）
  mosdnsApi: 9099, // MosDNS 统计/API
  mihomoController: 9090, // Mihomo 外部控制器
  mihomoDns: 6666, // Mihomo DNS 监听
  mihomoHttp: 7890,
  mihomoSocks: 7891,
  mihomoMixed: 7892,
  mihomoTproxy: 7896,
  mihomoRedirect: 7877,
} as const;

export const FAKE_IP_V4 = "28.0.0.0/8";
export const FAKE_IP_V6 = "f2b0::/18";

export const DEFAULT_SETUP = {
  timezone: "Asia/Shanghai",
  webPort: String(PORTS.web),
  selectedInterface: "eth0",
  dnsOn: "127.0.0.1",
  dnsOff: "223.5.5.5",
  enableIPv6: true,
  proxyMode: "nft", // nft | tun
  nftProxyPolicy: "direct_default",
} as const;

export const DEFAULT_ADMIN_USERNAME = "admin";
export const DEFAULT_ADMIN_PASSWORD = "admin123456";
