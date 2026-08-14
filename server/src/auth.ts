import crypto from "node:crypto";
import type { Database, UserRow } from "./db.js";

// 简单会话令牌：HMAC 签名，无需引入 JWT 依赖
const TOKEN_TTL_MS = 24 * 60 * 60 * 1000; // 24h

export interface Session {
  userId: number;
  username: string;
  role: string;
  exp: number;
}

function sign(data: string, secret: string): string {
  return crypto.createHmac("sha256", secret).update(data).digest("hex");
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [salt, hash] = stored.split(":");
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64).toString("hex");
  return crypto.timingSafeEqual(Buffer.from(hash, "hex"), Buffer.from(candidate, "hex"));
}

export class Auth {
  private secret: string;

  constructor(secret: string) {
    this.secret = secret;
  }

  issue(user: UserRow): string {
    const payload: Session = {
      userId: user.id,
      username: user.username,
      role: user.role,
      exp: Date.now() + TOKEN_TTL_MS,
    };
    const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
    const sig = sign(body, this.secret);
    return `${body}.${sig}`;
  }

  verify(token: string): Session | null {
    const idx = token.lastIndexOf(".");
    if (idx <= 0) return null;
    const body = token.slice(0, idx);
    const sig = token.slice(idx + 1);
    if (sign(body, this.secret) !== sig) return null;
    try {
      const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Session;
      if (payload.exp < Date.now()) return null;
      return payload;
    } catch {
      return null;
    }
  }
}

export function ensureSecret(db: Database, dataDir: string): string {
  let secret = db.getSetting("auth.secret", "");
  if (!secret) {
    secret = crypto.randomBytes(32).toString("hex");
    db.setSetting("auth.secret", secret);
  }
  return secret;
}
