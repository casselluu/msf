import { DatabaseSync } from "node:sqlite";
import fs from "node:fs";
import path from "node:path";

export interface SetupRow {
  id: number;
  timezone: string;
  web_port: string;
  selected_interface: string;
  dns_on: string;
  dns_off: string;
  enable_ipv6: number;
  proxy_mode: string;
  nft_proxy_policy: string;
  mosdns_enabled: number;
  subscription_urls: string;
  mihomo_proxies: string;
  is_initialized: number;
}

export interface UserRow {
  id: number;
  username: string;
  password: string;
  role: string;
  is_active: number;
  last_login: string | null;
}

export class Database {
  readonly db: DatabaseSync;

  constructor(dbFile: string) {
    fs.mkdirSync(path.dirname(dbFile), { recursive: true });
    this.db = new DatabaseSync(dbFile);
    this.db.exec("PRAGMA journal_mode = WAL");
    this.db.exec("PRAGMA busy_timeout = 5000");
    this.migrate();
  }

  private migrate(): void {
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS users (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT NOT NULL UNIQUE,
        password TEXT NOT NULL,
        role TEXT DEFAULT 'operator',
        is_active INTEGER DEFAULT 1,
        last_login TEXT,
        created_at TEXT,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS system_setups (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        created_at TEXT,
        updated_at TEXT,
        timezone TEXT DEFAULT 'Asia/Shanghai',
        web_port TEXT DEFAULT '7777',
        selected_interface TEXT DEFAULT 'eth0',
        dns_on TEXT DEFAULT '127.0.0.1',
        dns_off TEXT DEFAULT '223.5.5.5',
        enable_ipv6 INTEGER DEFAULT 1,
        proxy_mode TEXT DEFAULT 'nft',
        nft_proxy_policy TEXT DEFAULT 'direct_default',
        mosdns_enabled INTEGER DEFAULT 1,
        subscription_urls TEXT DEFAULT '',
        mihomo_proxies TEXT DEFAULT '',
        is_initialized INTEGER DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS settings (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL,
        updated_at TEXT
      );

      CREATE TABLE IF NOT EXISTS audit_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        username TEXT,
        action TEXT,
        target TEXT,
        detail TEXT,
        success INTEGER,
        ip_address TEXT,
        created_at TEXT
      );
    `);
  }

  close(): void {
    this.db.close();
  }

  getSetting(key: string, fallback = ""): string {
    const row = this.db
      .prepare("SELECT value FROM settings WHERE key = ?")
      .get(key) as { value: string } | undefined;
    return row?.value ?? fallback;
  }

  setSetting(key: string, value: string): void {
    this.db
      .prepare(
        "INSERT INTO settings(key, value, updated_at) VALUES(?, ?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value, updated_at=excluded.updated_at"
      )
      .run(key, value, new Date().toISOString());
  }

  latestSetup(): SetupRow | undefined {
    return this.db
      .prepare("SELECT * FROM system_setups ORDER BY id DESC LIMIT 1")
      .get() as SetupRow | undefined;
  }

  upsertSetup(row: Omit<SetupRow, "id">): void {
    const now = new Date().toISOString();
    this.db
      .prepare(
        `INSERT INTO system_setups(
          created_at, updated_at, timezone, web_port, selected_interface,
          dns_on, dns_off, enable_ipv6, proxy_mode, nft_proxy_policy,
          mosdns_enabled, subscription_urls, mihomo_proxies, is_initialized
        ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`
      )
      .run(
        now, now, row.timezone, row.web_port, row.selected_interface,
        row.dns_on, row.dns_off, row.enable_ipv6, row.proxy_mode, row.nft_proxy_policy,
        row.mosdns_enabled, row.subscription_urls, row.mihomo_proxies, row.is_initialized
      );
  }

  userByUsername(username: string): UserRow | undefined {
    return this.db
      .prepare("SELECT * FROM users WHERE username = ?")
      .get(username) as UserRow | undefined;
  }

  userById(id: number): UserRow | undefined {
    return this.db
      .prepare("SELECT * FROM users WHERE id = ?")
      .get(id) as UserRow | undefined;
  }

  upsertAdmin(username: string, passwordHash: string): void {
    const now = new Date().toISOString();
    const existing = this.userByUsername(username);
    if (existing) {
      this.db
        .prepare("UPDATE users SET password = ?, updated_at = ? WHERE username = ?")
        .run(passwordHash, now, username);
    } else {
      this.db
        .prepare(
          `INSERT INTO users(username, password, role, is_active, created_at, updated_at)
           VALUES(?,?, 'admin', 1, ?, ?)`
        )
        .run(username, passwordHash, now, now);
    }
  }

  addAudit(
    username: string,
    action: string,
    target: string,
    detail: string,
    success: number,
    ip: string
  ): void {
    this.db
      .prepare(
        `INSERT INTO audit_logs(username, action, target, detail, success, ip_address, created_at)
         VALUES(?,?,?,?,?,?,?)`
      )
      .run(username, action, target, detail, success, ip, new Date().toISOString());
  }
}
