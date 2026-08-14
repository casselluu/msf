import { useEffect, useState } from "react";
import { api, apiData } from "../lib/api";

interface ClientEntry {
  ip: string;
  mac?: string;
  name?: string;
}

type Tab = "whitelist" | "blocklist" | "client_proxy" | "client_direct";

const TABS: { value: Tab; label: string; desc: string }[] = [
  { value: "whitelist", label: "白名单", desc: "列表内域名走国内直连（realip），不走 fakeip" },
  { value: "blocklist", label: "黑名单", desc: "列表内域名被屏蔽（reject）" },
  { value: "client_proxy", label: "指定客户端代理", desc: "列表内客户端 IP 走 MosDNS 分流 + Mihomo fakeip" },
  { value: "client_direct", label: "指定客户端直连", desc: "列表内客户端 IP 绕过代理，直连上网" },
];

export function ListsPage() {
  const [tab, setTab] = useState<Tab>("whitelist");
  const [domains, setDomains] = useState<string[]>([]);
  const [clients, setClients] = useState<ClientEntry[]>([]);
  const [newEntry, setNewEntry] = useState("");
  const [msg, setMsg] = useState("");
  const [loading, setLoading] = useState(false);

  const isClientTab = tab === "client_proxy" || tab === "client_direct";

  const load = async () => {
    setLoading(true);
    try {
      const res = await api(`/api/v1/lists/${tab}`);
      const data = apiData<any>(res);
      if (isClientTab) {
        setClients(data.clients ?? []);
      } else {
        setDomains(data.domains ?? []);
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setMsg("");
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const save = async (entries: string[]) => {
    setMsg("");
    try {
      const res = await api(`/api/v1/lists/${tab}`, {
        method: "PUT",
        body: JSON.stringify({ entries }),
      });
      if (res.success === false) throw new Error(res.error || "保存失败");
      setMsg("已保存");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const add = async () => {
    const entry = newEntry.trim();
    if (!entry) return;
    try {
      const res = await api(`/api/v1/lists/${tab}/entry`, {
        method: "POST",
        body: JSON.stringify({ entry }),
      });
      if (res.success === false) throw new Error(res.error || "添加失败");
      setNewEntry("");
      setMsg("已添加");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const remove = async (entry: string) => {
    try {
      const res = await api(`/api/v1/lists/${tab}/entry`, {
        method: "DELETE",
        body: JSON.stringify({ entry }),
      });
      if (res.success === false) throw new Error(res.error || "删除失败");
      setMsg("已删除");
      await load();
    } catch (err) {
      setMsg(err instanceof Error ? err.message : String(err));
    }
  };

  const currentTab = TABS.find((t) => t.value === tab)!;

  return (
    <>
      <div className="page-header">
        <h1>名单管理</h1>
        <p>白名单 / 黑名单 / 客户端分流控制</p>
      </div>

      <div className="flex gap-sm" style={{ marginBottom: 16, flexWrap: "wrap" }}>
        {TABS.map((t) => (
          <button
            key={t.value}
            className={`btn ${tab === t.value ? "primary" : ""}`}
            onClick={() => setTab(t.value)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div className="card">
        <h2>{currentTab.label}</h2>
        <p className="text-muted" style={{ fontSize: 13 }}>
          {currentTab.desc}
        </p>

        {msg && <p className="mt-sm">{msg}</p>}

        <div className="flex gap-sm mt-md" style={{ alignItems: "end" }}>
          <div style={{ flex: 1 }}>
            <label>{isClientTab ? "新增客户端（格式：IP [名称]，如 192.168.1.100 客厅电视）" : "新增域名（格式：domain:example.com 或 full:sub.example.com）"}</label>
            <input
              type="text"
              value={newEntry}
              onChange={(e) => setNewEntry(e.target.value)}
              placeholder={isClientTab ? "192.168.1.100" : "domain:example.com"}
            />
          </div>
          <button className="btn primary" onClick={add}>
            添加
          </button>
        </div>

        <div className="mt-md">
          {loading ? (
            <p className="text-muted">加载中…</p>
          ) : isClientTab ? (
            <table>
              <thead>
                <tr>
                  <th>IP</th>
                  <th>MAC</th>
                  <th>名称</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {clients.map((c) => (
                  <tr key={c.ip}>
                    <td>{c.ip}</td>
                    <td>{c.mac || "-"}</td>
                    <td>{c.name || "-"}</td>
                    <td>
                      <button className="btn danger sm" onClick={() => remove(c.ip)}>
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
                {clients.length === 0 && (
                  <tr>
                    <td colSpan={4} className="text-muted">
                      暂无客户端
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          ) : (
            <table>
              <thead>
                <tr>
                  <th>域名规则</th>
                  <th>操作</th>
                </tr>
              </thead>
              <tbody>
                {domains.map((d) => (
                  <tr key={d}>
                    <td>{d}</td>
                    <td>
                      <button className="btn danger sm" onClick={() => remove(d)}>
                        删除
                      </button>
                    </td>
                  </tr>
                ))}
                {domains.length === 0 && (
                  <tr>
                    <td colSpan={2} className="text-muted">
                      暂无规则
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </>
  );
}
