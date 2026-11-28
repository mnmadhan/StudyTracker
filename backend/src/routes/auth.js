// src/routes/auth.js
import { Router } from "express";
import bcrypt from "bcryptjs";
import crypto from "node:crypto";
import { getPool } from "../db.js";
import { signToken, requireAuth } from "../auth.js";

const router = Router();

// Plain string checks instead of a regex: no backtracking, so no ReDoS risk.
function isValidEmail(email) {
  if (email.length > 254 || /\s/.test(email)) return false;
  const at = email.indexOf("@");
  if (at < 1 || at !== email.lastIndexOf("@")) return false;
  const domain = email.slice(at + 1);
  const dot = domain.lastIndexOf(".");
  return dot > 0 && dot < domain.length - 1;
}
// A real hash of a random string, used to equalize timing for unknown emails.
const DUMMY_HASH = bcrypt.hashSync(crypto.randomBytes(8).toString("hex"), 10);

function readCreds(body) {
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  const password = typeof body?.password === "string" ? body.password : "";
  return { email, password };
}

// POST /api/auth/register  { email, password }
router.post("/register", async (req, res, next) => {
  try {
    const { email, password } = readCreds(req.body);
    if (!isValidEmail(email)) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Enter a valid email address." });
    }
    if (password.length < 8 || password.length > 72) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Password must be 8–72 characters." });
    }
    const db = getPool();
    const id = crypto.randomUUID();
    const hash = await bcrypt.hash(password, 10);
    const ins = await db.query(
      "INSERT INTO users (id, email, password_hash) VALUES ($1,$2,$3) ON CONFLICT (email) DO NOTHING RETURNING id",
      [id, email, hash]
    );
    if (!ins.rowCount) {
      return res.status(409).json({ error: "EMAIL_TAKEN", message: "An account with that email already exists. Try signing in." });
    }
    const user = { id, email };
    res.status(201).json({ token: signToken(user), user });
  } catch (err) { next(err); }
});

// POST /api/auth/login  { email, password }
router.post("/login", async (req, res, next) => {
  try {
    const { email, password } = readCreds(req.body);
    if (!email || !password) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "Email and password are required." });
    }
    const { rows } = await getPool().query("SELECT id, email, password_hash FROM users WHERE email = $1", [email]);
    const row = rows[0];
    const ok = await bcrypt.compare(password.slice(0, 72), row ? row.password_hash : DUMMY_HASH);
    if (!row || !ok) {
      return res.status(401).json({ error: "BAD_CREDENTIALS", message: "Incorrect email or password." });
    }
    const user = { id: row.id, email: row.email };
    res.json({ token: signToken(user), user });
  } catch (err) { next(err); }
});

// GET /api/auth/me — validates a stored token
router.get("/me", requireAuth, (req, res) => res.json({ user: req.user }));

// DELETE /api/auth/me — delete account and all synced data
router.delete("/me", requireAuth, async (req, res, next) => {
  try {
    await getPool().query("DELETE FROM users WHERE id = $1", [req.user.id]);
    res.json({ ok: true });
  } catch (err) { next(err); }
});

export default router;
