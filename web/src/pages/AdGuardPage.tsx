import { useEffect, useState } from "react";
import { api, apiData } from "../lib/api";

interface AdGuardConfig {
  url: string;
  username: string;
  password: string;
}

interface AdGuardStatus {
  protection_enabled: boolean;
  num_dns_queries: number;
  num_blocked_filtering: number;
  replaced_safebrowsing: number;
  replaced_parental: number;
  version?: string;
}

interface AdGuardStats {
  dns_queries: number;
  blocked_filtering: number;
  replaced_safebrowsing: number;
  replaced_parental: number;
  top_queried_domains: { [domain: string]: number }[];
  top_blocked_domains: { [domain: string]: number }[];
  top_clients: { [client: string]: number }[];
}

interface AdGuardQueryEntry {
  time: string;
  question: { name: string; type: number };
  answer?: { value: string; ttl: number }[];
  reason?: string;
  elapsedMs?: string;
  client?: string;
  client_ip?: string;
  blocked?: boolean;
}

interface AdGuardFilter {
  url: string;
  name: string;
  enabled: boolean;
  rules_count: number;
  whitelist?: boolean;
}

type Tab = "status" | "querylog" | "filters" | "settings";

const QTYPES: Record<number, string> = {
  1: "A", 28: "AAAA", 5: "CNAME", 2: "NS", 6: "SOA", 12: "PTR",
  15: "MX", 16: "TXT", 65: "HTTPS", 257: "CAA", 255: "ANY",
};

export function AdGuardPage() {
  const [tab, setTab] = useState<Tab>("status");
  const [config, setConfig] = useState<AdGuardConfig>({ url: "", username: "", password: "" });
  const [configured, setConfigured] = useState(false);
  const [hasPassword, setHasPassword] = useState(false);
  const [status, setStatus] = useState<AdGuardStatus | null>(null);
  const [stats, setStats] = useState<AdGuardStats | null>(null);
  const [logs, setLogs] = useState<AdGuardQueryEntry[]>([]);
  const [filters, setFilters] = useState<AdGuardFilter[]>([]);
  const [whitelist, setWhitelist] = useState<AdGuardFilter[]>([]);
  const [newFilterUrl, setNewFilterUrl] = useState("");
  const [newFilterName, setNewFilterName] = useState("");
  const [msg, setMsg] = useState("");
  const [busy, setBusy] = useState(false);

  const loadConfig = async () => {
    try {
      const res = await api("/api/v1/adguard/config");
      const cfg = apiData<{ url: string; username: string; hasPassword?: boolean }>(res);
      if (cfg && cfg.url) {
        setConfig({ url: cfg.url, username: cfg.username, password: "" });
        setConfigured(true);
      }
      setHasPassword(Boolean(cfg?.hasPassword));
    } catch {
      /* ignore */
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const showError = (err: unknown) => setMsg(err instanceof Error ? err.message : String(err));

  const loadStatus = async () => {
    setMsg("");
    try {
      const [s, st] = await Promise.all([
        api("/api/v1/adguard/status"),
        api("/api/v1/adguard/stats"),
      ]);
      setStatus(apiData<AdGuardStatus>(s));
      setStats(apiData<AdGuardStats>(st));
    } catch (err) {
      showError(err);
    }
  };

  const loadQueryLog = async () => {
    setMsg("");
    try {
      const res = await api("/api/v1/adguard/querylog?limit=200");
      setLogs(apiData<{ logs: AdGuardQueryEntry[] }>(res).logs ?? []);
    } catch (err) {
      showError(err);
    }
  };

  const loadFilters = async () => {
    setMsg("");
    try {
      const res = await api("/api/v1/adguard/filters");
      const data = apiData<{ filters: AdGuardFilter[]; whitelist: AdGuardFilter[] }>(res);
      setFilters(data.filters ?? []);
      setWhitelist(data.whitelist ?? []);
    } catch (err) {
      showError(err);
    }
  };

  useEffect(() => {
    if (!configured) return;
    if (tab === "status") loadStatus();
    else if (tab === "querylog") loadQueryLog();
    else if (tab === "filters") loadFilters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, configured]);

  const saveConfig = async () => {
    setMsg("");
    setBusy(true);
    try {
      await api("/api/v1/adguard/config", {
        method: "PUT",
        body: JSON.stringify(config),
      });
      setConfigured(true);
      setMsg("配置已保存");
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const testConnection = async () => {
    setMsg("");
    setBusy(true);
    try {
      const res = await api("/api/v1/adguard/test", {
        method: "POST",
        body: JSON.stringify(config),
      });
      const data = apiData<{ connected: boolean; version: string }>(res);
      setMsg(`连接成功，AdGuard Home 版本 ${data.version}`);
    } catch (err) {
      showError(err);
    } finally {
      setBusy(false);
    }
  };

  const toggleProtection = async () => {
    if (!status) return;
    setMsg("");
    try {
      await api("/api/v1/adguard/protection", {
        method: "POST",
        body: JSON.stringify({ enabled: !status.protection_enabled }),
      });
      await loadStatus();
    } catch (err) {
      showError(err);
    }
  };

  const clearLogs = async () => {
    try {
      await api("/api/v1/adguard/querylog/clear", { method: "POST" });
      await loadQueryLog();
    } catch (err) {
      showError(err);
    }
  };

  const addFilter = async (whitelistFlag = false) => {
    const url = newFilterUrl.trim();
    if (!url) return;
    setMsg("");
    try {
      await api("/api/v1/adguard/filters/add", {
        method: "POST",
        body: JSON.stringify({ url, name: newFilterName.trim() || url, whitelist: whitelistFlag }),
      });
      setNewFilterUrl("");
      setNewFilterName("");
      await loadFilters();
    } catch (err) {
      showError(err);
    }
  };

  const removeFilter = async (url: string, whitelistFlag = false) => {
    try {
      await api("/api/v1/adguard/filters/remove", {
        method: "POST",
        body: JSON.stringify({ url, whitelist: whitelistFlag }),
      });
      await loadFilters();
    } catch (err) {
      showError(err);
    }
  };

  return (
    <>
      <div className="page-header">
        <h1>AdGuard Home</h1>
        <p>去广告与 DNS 过滤控制</p>
      </div>

      <div className="flex gap-sm" style={{ marginBottom: 16, flexWrap: "wrap" }}>
        {([
          ["status", "状态与统计"],
          ["querylog", "查询日志"],
          ["filters", "过滤规则"],
          ["settings", "连接设置"],
        ] as [Tab, string][]).map(([k, label]) => (
          <button key={k} className={`btn ${tab === k ? "primary" : ""}`} onClick={() => setTab(k)}>
            {label}
          </button>
        ))}
      </div>

      {msg && <p className="mt-sm">{msg}</p>}

      {!configured && tab !== "settings" && (
        <div className="card">
          <p className="text-muted">尚未配置 AdGuard Home 连接，请先在「连接设置」中填写地址与账号。</p>
          <button className="btn primary mt-sm" onClick={() => setTab("settings")}>
            前往配置
          </button>
        </div>
      )}

      {tab === "status" && configured && (
        <>
          <div className="card">
            <div className="flex-between">
              <div>
                <h2 style={{ margin: 0 }}>运行状态</h2>
                <span className={`badge ${status?.protection_enabled ? "running" : "stopped"}`}>
                  {status?.protection_enabled ? "保护已开启" : "保护已关闭"}
                </span>
                {status?.version && <span className="text-muted" style={{ marginLeft: 8 }}>v{status.version}</span>}
              </div>
              <button className={`btn ${status?.protection_enabled ? "danger" : "success"}`} onClick={toggleProtection}>
                {status?.protection_enabled ? "关闭保护" : "开启保护"}
              </button>
            </div>
          </div>

          {stats && (
            <div className="grid-2">
              <div className="card">
                <h2>DNS 统计（24h）</h2>
                <table>
                  <tbody>
                    <tr><td>DNS 查询总数</td><td>{stats.dns_queries}</td></tr>
                    <tr><td>过滤拦截</td><td>{stats.blocked_filtering}</td></tr>
                    <tr><td>安全浏览拦截</td><td>{stats.replaced_safebrowsing}</td></tr>
                    <tr><td>家长控制拦截</td><td>{stats.replaced_parental}</td></tr>
                  </tbody>
                </table>
              </div>
              <div className="card">
                <h2>热门查询域名</h2>
                <table>
                  <tbody>
                    {stats.top_queried_domains.slice(0, 10).map((item) => {
                      const [domain, count] = Object.entries(item)[0];
                      return <tr key={domain}><td>{domain}</td><td>{count}</td></tr>;
                    })}
                    {stats.top_queried_domains.length === 0 && <tr><td className="text-muted">暂无数据</td></tr>}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </>
      )}

      {tab === "querylog" && configured && (
        <div className="card">
          <div className="flex-between">
            <h2 style={{ margin: 0 }}>查询日志</h2>
            <div className="flex gap-sm">
              <button className="btn" onClick={loadQueryLog}>刷新</button>
              <button className="btn danger" onClick={clearLogs}>清空</button>
            </div>
          </div>
          <div className="mt-md">
            <table>
              <thead>
                <tr>
                  <th>时间</th>
                  <th>客户端</th>
                  <th>域名</th>
                  <th>类型</th>
                  <th>结果</th>
                  <th>耗时</th>
                </tr>
              </thead>
              <tbody>
                {logs.map((entry, i) => (
                  <tr key={i}>
                    <td style={{ whiteSpace: "nowrap" }}>{formatTime(entry.time)}</td>
                    <td>{entry.client_ip || entry.client || "-"}</td>
                    <td>{entry.question.name}</td>
                    <td>{QTYPES[entry.question.type] ?? entry.question.type}</td>
                    <td>
                      <span className={`badge ${entry.blocked ? "missing" : "running"}`}>
                        {entry.blocked ? "已拦截" : "已放行"}
                      </span>
                      {entry.answer?.[0] && <span className="text-muted" style={{ marginLeft: 6 }}>{entry.answer[0].value}</span>}
                    </td>
                    <td>{entry.elapsedMs}</td>
                  </tr>
                ))}
                {logs.length === 0 && (
                  <tr><td colSpan={6} className="text-muted">暂无日志</td></tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "filters" && configured && (
        <>
          <div className="card">
            <h2>添加过滤规则</h2>
            <div className="flex gap-sm" style={{ alignItems: "end", flexWrap: "wrap" }}>
              <div style={{ flex: 2, minWidth: 200 }}>
                <label>规则名称（可选）</label>
                <input type="text" value={newFilterName} onChange={(e) => setNewFilterName(e.target.value)} placeholder="自定义规则名" />
              </div>
              <div style={{ flex: 3, minWidth: 260 }}>
                <label>规则 URL</label>
                <input type="text" value={newFilterUrl} onChange={(e) => setNewFilterUrl(e.target.value)} placeholder="https://example.com/filter.txt" />
              </div>
              <button className="btn primary" onClick={() => addFilter(false)}>添加黑名单规则</button>
              <button className="btn" onClick={() => addFilter(true)}>添加白名单规则</button>
            </div>
          </div>

          <div className="card">
            <h2>黑名单规则</h2>
            <table>
              <thead>
                <tr><th>名称</th><th>URL</th><th>规则数</th><th>状态</th><th>操作</th></tr>
              </thead>
              <tbody>
                {filters.map((f) => (
                  <tr key={f.url}>
                    <td>{f.name}</td>
                    <td className="text-muted" style={{ fontSize: 12 }}>{f.url}</td>
                    <td>{f.rules_count}</td>
                    <td><span className={`badge ${f.enabled ? "running" : "stopped"}`}>{f.enabled ? "启用" : "禁用"}</span></td>
                    <td><button className="btn danger sm" onClick={() => removeFilter(f.url, false)}>删除</button></td>
                  </tr>
                ))}
                {filters.length === 0 && <tr><td colSpan={5} className="text-muted">暂无规则</td></tr>}
              </tbody>
            </table>
          </div>

          <div className="card">
            <h2>白名单规则</h2>
            <table>
              <thead>
                <tr><th>名称</th><th>URL</th><th>规则数</th><th>状态</th><th>操作</th></tr>
              </thead>
              <tbody>
                {whitelist.map((f) => (
                  <tr key={f.url}>
                    <td>{f.name}</td>
                    <td className="text-muted" style={{ fontSize: 12 }}>{f.url}</td>
                    <td>{f.rules_count}</td>
                    <td><span className={`badge ${f.enabled ? "running" : "stopped"}`}>{f.enabled ? "启用" : "禁用"}</span></td>
                    <td><button className="btn danger sm" onClick={() => removeFilter(f.url, true)}>删除</button></td>
                  </tr>
                ))}
                {whitelist.length === 0 && <tr><td colSpan={5} className="text-muted">暂无规则</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "settings" && (
        <div className="card">
          <h2>连接设置</h2>
          <div className="form-row">
            <label>AdGuard Home 地址（含端口）</label>
            <input type="text" value={config.url} onChange={(e) => setConfig({ ...config, url: e.target.value })} placeholder="http://127.0.0.1:3000" />
          </div>
          <div className="form-row">
            <label>用户名</label>
            <input type="text" value={config.username} onChange={(e) => setConfig({ ...config, username: e.target.value })} placeholder="admin" />
          </div>
          <div className="form-row">
            <label>密码</label>
            <input
              type="password"
              value={config.password}
              onChange={(e) => setConfig({ ...config, password: e.target.value })}
              placeholder={hasPassword ? "已设置密码，留空表示不修改" : "输入 AdGuard Home 密码"}
            />
          </div>
          <div className="flex gap-sm">
            <button className="btn primary" onClick={saveConfig} disabled={busy}>保存</button>
            <button className="btn" onClick={testConnection} disabled={busy}>测试连接</button>
          </div>
        </div>
      )}
    </>
  );
}

function formatTime(iso: string): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getMonth() + 1}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
