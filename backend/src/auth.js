// src/auth.js
import jwt from "jsonwebtoken";

const isProd = process.env.NODE_ENV === "production";

function secret() {
  const s = process.env.JWT_SECRET;
  if (s && s.length >= 16) return s;
  if (isProd) throw new Error("JWT_SECRET must be set (16+ chars) in production.");
  return "dev-only-insecure-secret-change-me";
}

export function assertAuthConfig() {
  secret(); // throws in production when misconfigured
}

export function signToken(user) {
  return jwt.sign({ sub: user.id, email: user.email }, secret(), { expiresIn: "30d" });
}

export function requireAuth(req, res, next) {
  const header = req.headers.authorization || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) return res.status(401).json({ error: "UNAUTHORIZED", message: "Please sign in." });
  try {
    const payload = jwt.verify(token, secret());
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch {
    res.status(401).json({ error: "UNAUTHORIZED", message: "Your session expired. Please sign in again." });
  }
}
