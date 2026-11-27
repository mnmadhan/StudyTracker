// src/routes/sync.js
// One JSON document per user, with optimistic concurrency (version number).
// Clients PUT with the version they last saw; if the server has moved on, they
// get 409 + the current document and merge locally before retrying.
import { Router } from "express";
import { getPool } from "../db.js";
import { requireAuth } from "../auth.js";

const router = Router();
router.use(requireAuth);

function validDoc(d) {
  return d && typeof d === "object" && !Array.isArray(d) && Array.isArray(d.goals) && d.goals.length <= 200;
}

// GET /api/sync -> { data, version, updatedAt } (version 0 + null data when empty)
router.get("/", async (req, res, next) => {
  try {
    const { rows } = await getPool().query("SELECT data, version, updated_at FROM study_docs WHERE user_id = $1", [req.user.id]);
    if (!rows[0]) return res.json({ data: null, version: 0, updatedAt: null });
    res.json({ data: rows[0].data, version: rows[0].version, updatedAt: rows[0].updated_at });
  } catch (err) { next(err); }
});

// PUT /api/sync  { data, baseVersion }
router.put("/", async (req, res, next) => {
  try {
    const { data, baseVersion } = req.body || {};
    if (!validDoc(data)) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "'data' must be an object with a 'goals' array." });
    }
    const base = Number.isInteger(baseVersion) && baseVersion >= 0 ? baseVersion : null;
    if (base === null) {
      return res.status(400).json({ error: "BAD_REQUEST", message: "'baseVersion' must be a non-negative integer." });
    }
    const db = getPool();
    const json = JSON.stringify(data);

    let row;
    if (base === 0) {
      const ins = await db.query(
        "INSERT INTO study_docs (user_id, data, version) VALUES ($1, $2::jsonb, 1) ON CONFLICT (user_id) DO NOTHING RETURNING version, updated_at",
        [req.user.id, json]
      );
      row = ins.rows[0];
    } else {
      const upd = await db.query(
        "UPDATE study_docs SET data = $2::jsonb, version = version + 1, updated_at = now() WHERE user_id = $1 AND version = $3 RETURNING version, updated_at",
        [req.user.id, json, base]
      );
      row = upd.rows[0];
    }
    if (row) return res.json({ version: row.version, updatedAt: row.updated_at });

    const cur = await db.query("SELECT data, version, updated_at FROM study_docs WHERE user_id = $1", [req.user.id]);
    const c = cur.rows[0];
    res.status(409).json({
      error: "CONFLICT",
      message: "Your data changed on another device.",
      data: c ? c.data : null,
      version: c ? c.version : 0,
      updatedAt: c ? c.updated_at : null
    });
  } catch (err) { next(err); }
});

export default router;
