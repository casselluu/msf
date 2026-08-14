import { NavLink, Outlet, Link } from "react-router-dom";
import { useAuth } from "../lib/auth";

const navItems = [
  { to: "/", label: "仪表盘", end: true },
  { to: "/services", label: "服务管理" },
  { to: "/logs", label: "日志查询" },
  { to: "/lists", label: "名单管理" },
  { to: "/config", label: "配置管理" },
  { to: "/adguard", label: "AdGuard Home" },
  { to: "/updates", label: "更新管理" },
];

export function AppShell() {
  const { user, logout } = useAuth();

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">MSM 控制面</div>
        <nav>
          {navItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) => (isActive ? "active" : "")}
            >
              {item.label}
            </NavLink>
          ))}
        </nav>
        <div className="footer">
          <div className="flex-between">
            <span>{user?.username ?? "admin"}</span>
            <button className="btn sm" onClick={logout}>
              退出
            </button>
          </div>
        </div>
      </aside>
      <main className="main">
        <Outlet />
      </main>
    </div>
  );
}
