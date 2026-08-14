import { useEffect, useState } from "react";
import { api, apiData } from "../lib/api";

interface SetupConfig {
  timezone: string;
  webPort: string;
  selectedInterface: string;
  dnsOn: string;
  dnsOff: string;
  enableIPv6: boolean;
  proxyMode: "nft" | "tun";
  mosdnsEnabled: boolean;
  subscriptionUrls: string;
  mihomoProxies: string;
}

type ConfigKind = "settings" | "mihomo" | "mosdns";

export function ConfigPage() {
  const [kind, setKind] = useState<ConfigKind>("settings");
  const [setup, setSetup] = useState<SetupConfig | null>(null);
  const [yamlContent, setYamlContent] = useState("");
  const [msg, setMsg] = useState("");

  useEffect(() => {
    if (kind === "settings") {
      loadSettings();
    } else {
      loadYaml(kind);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const loadSettings = async () => {
    try {
      const res = await api("/api/v1/settings");
      setSetup(apiData<SetupConfig>(res));
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const loadYaml = async (k: "mihomo" | "mosdns") => {
    try {
      const res = await api(`/api/v1/config/${k}`);
      setYamlContent(apiData<{ content: string }>(res).content ?? "");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const saveSettings = async () => {
    if (!setup) return;
    setMsg("");
    try {
      const res = await api("/api/v1/settings", {
        method: "PUT",
        body: JSON.stringify(setup),
      });
      if (res.success === false) throw new Error(res.error || "保存失败");
      setMsg("已保存，服务已重启生效");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const saveYaml = async (k: "mihomo" | "mosdns") => {
    setMsg("");
    try {
      const res = await api(`/api/v1/config/${k}`, {
        method: "PUT",
        body: JSON.stringify({ content: yamlContent }),
      });
      if (res.success === false) throw new Error(res.error || "保存失败");
      setMsg("已保存");
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <div className="page-header">
        <h1>配置管理</h1>
        <p>系统设置、Mihomo / MosDNS 配置</p>
      </div>

      <div className="flex gap-sm" style={{ marginBottom: 16 }}>
        {(["settings", "mihomo", "mosdns"] as ConfigKind[]).map((k) => (
          <button key={k} className={`btn ${kind === k ? "primary" : ""}`} onClick={() => setKind(k)}>
            {k === "settings" ? "系统设置" : k === "mihomo" ? "Mihomo 配置" : "MosDNS 配置"}
          </button>
        ))}
      </div>

      {msg && <p className="mt-sm">{msg}</p>}

      {kind === "settings" && setup && (
        <div className="card">
          <h2>系统设置</h2>
          <div className="grid-2">
            <div className="form-row">
              <label>时区</label>
              <input type="text" value={setup.timezone} onChange={(e) => setSetup({ ...setup, timezone: e.target.value })} />
            </div>
            <div className="form-row">
              <label>Web 端口</label>
              <input type="text" value={setup.webPort} onChange={(e) => setSetup({ ...setup, webPort: e.target.value })} />
            </div>
            <div className="form-row">
              <label>网络接口</label>
              <input type="text" value={setup.selectedInterface} onChange={(e) => setSetup({ ...setup, selectedInterface: e.target.value })} />
            </div>
            <div className="form-row">
              <label>代理模式</label>
              <select value={setup.proxyMode} onChange={(e) => setSetup({ ...setup, proxyMode: e.target.value as "nft" | "tun" })}>
                <option value="nft">nftables（TProxy + Redirect）</option>
                <option value="tun">TUN</option>
              </select>
            </div>
            <div className="form-row">
              <label>国内 DNS（dns_on）</label>
              <input type="text" value={setup.dnsOn} onChange={(e) => setSetup({ ...setup, dnsOn: e.target.value })} />
            </div>
            <div className="form-row">
              <label>国外 DNS（dns_off）</label>
              <input type="text" value={setup.dnsOff} onChange={(e) => setSetup({ ...setup, dnsOff: e.target.value })} />
            </div>
            <div className="form-row">
              <label>
                <input
                  type="checkbox"
                  checked={setup.enableIPv6}
                  onChange={(e) => setSetup({ ...setup, enableIPv6: e.target.checked })}
                  style={{ width: "auto", marginRight: 6 }}
                />
                启用 IPv6
              </label>
            </div>
            <div className="form-row">
              <label>
                <input
                  type="checkbox"
                  checked={setup.mosdnsEnabled}
                  onChange={(e) => setSetup({ ...setup, mosdnsEnabled: e.target.checked })}
                  style={{ width: "auto", marginRight: 6 }}
                />
                启用 MosDNS
              </label>
            </div>
          </div>
          <div className="form-row">
            <label>订阅地址（每行一个，格式：名称|URL）</label>
            <textarea
              rows={4}
              value={setup.subscriptionUrls}
              onChange={(e) => setSetup({ ...setup, subscriptionUrls: e.target.value })}
            />
          </div>
          <div className="form-row">
            <label>手动节点（每行一个 Mihomo 节点定义）</label>
            <textarea
              rows={4}
              value={setup.mihomoProxies}
              onChange={(e) => setSetup({ ...setup, mihomoProxies: e.target.value })}
            />
          </div>
          <button className="btn primary" onClick={saveSettings}>
            保存并重启服务
          </button>
        </div>
      )}

      {kind !== "settings" && (
        <div className="card">
          <h2>{kind === "mihomo" ? "Mihomo 配置" : "MosDNS 配置"}</h2>
          <textarea
            rows={24}
            value={yamlContent}
            onChange={(e) => setYamlContent(e.target.value)}
            style={{ fontFamily: "monospace" }}
          />
          <div className="mt-md">
            <button className="btn primary" onClick={() => saveYaml(kind)}>
              保存
            </button>
          </div>
        </div>
      )}
    </>
  );
}
