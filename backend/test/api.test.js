// Integration test against a real Postgres. Run: DATABASE_URL=postgres://... npm test
import test from "node:test";

// The tests create many accounts from one IP; lift the sign-up limits for them.
process.env.REGISTER_LIMIT = "1000";
process.env.LOGIN_LIMIT = "1000";

import assert from "node:assert/strict";
import { createApp } from "../server.js";
import { initDb, getPool } from "../src/db.js";

let server, base;
const j = (path, { method = "GET", token, body } = {}) =>
  fetch(base + path, {
    method,
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined
  }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) }));

test.before(async () => {
  await initDb();
  await getPool().query("DELETE FROM users WHERE email LIKE '%@test.local'");
  server = createApp().listen(0);
  base = `http://127.0.0.1:${server.address().port}`;
});
test.after(async () => { server.close(); await getPool().end(); });

const doc = (name) => ({ goals: [{ id: "g1", name, phases: [] }] });

test("auth + two-device sync + conflict", async () => {
  const email = `a${Date.now()}@test.local`;
  assert.equal((await j("/api/auth/register", { method: "POST", body: { email, password: "short" } })).status, 400);
  for (const bad of ["no-at.com", "a@b", "a@@b.com", "a b@c.com", "@x.com", "a@x."]) {
    assert.equal((await j("/api/auth/register", { method: "POST", body: { email: bad, password: "hunter2hunter2" } })).status, 400, bad);
  }
  const reg = await j("/api/auth/register", { method: "POST", body: { email, password: "hunter2hunter2" } });
  assert.equal(reg.status, 201);
  assert.equal((await j("/api/auth/register", { method: "POST", body: { email: email.toUpperCase(), password: "hunter2hunter2" } })).status, 409);
  assert.equal((await j("/api/auth/login", { method: "POST", body: { email, password: "wrongwrong" } })).status, 401);

  // "laptop" and "phone" log in separately
  const laptop = (await j("/api/auth/login", { method: "POST", body: { email, password: "hunter2hunter2" } })).body.token;
  const phone = (await j("/api/auth/login", { method: "POST", body: { email, password: "hunter2hunter2" } })).body.token;

  assert.equal((await j("/api/sync")).status, 401);
  const empty = await j("/api/sync", { token: laptop });
  assert.deepEqual([empty.body.data, empty.body.version], [null, 0]);

  assert.equal((await j("/api/sync", { method: "PUT", token: laptop, body: { data: doc("Learn Rust"), baseVersion: 0 } })).body.version, 1);
  const onPhone = await j("/api/sync", { token: phone });
  assert.equal(onPhone.body.data.goals[0].name, "Learn Rust");

  assert.equal((await j("/api/sync", { method: "PUT", token: phone, body: { data: doc("Learn Rust+"), baseVersion: 1 } })).body.version, 2);
  // laptop is stale -> 409 carrying the server copy
  const stale = await j("/api/sync", { method: "PUT", token: laptop, body: { data: doc("stale"), baseVersion: 1 } });
  assert.equal(stale.status, 409);
  assert.equal(stale.body.version, 2);
  assert.equal(stale.body.data.goals[0].name, "Learn Rust+");
  // a second "first push" with baseVersion 0 also conflicts rather than overwriting
  assert.equal((await j("/api/sync", { method: "PUT", token: laptop, body: { data: doc("x"), baseVersion: 0 } })).status, 409);

  assert.equal((await j("/api/sync", { method: "PUT", token: laptop, body: { data: { nope: 1 }, baseVersion: 2 } })).status, 400);
});

test("users cannot see each other's data; AI routes need auth; account delete", async () => {
  const mk = async n => (await j("/api/auth/register", { method: "POST", body: { email: `${n}${Date.now()}@test.local`, password: "hunter2hunter2" } })).body.token;
  const a = await mk("a"), b = await mk("b");
  await j("/api/sync", { method: "PUT", token: a, body: { data: doc("secret"), baseVersion: 0 } });
  assert.equal((await j("/api/sync", { token: b })).body.data, null);

  assert.equal((await j("/api/roadmap/generate", { method: "POST", body: { topic: "x" } })).status, 401);
  assert.equal((await j("/api/tracker/replan", { method: "POST", token: a, body: { goalName: "g", phases: [null] } })).status, 400);

  assert.equal((await j("/api/auth/me", { method: "DELETE", token: a })).status, 200);
  assert.equal((await j("/api/sync", { token: a })).status, 200); // token still valid, but data is gone
  assert.equal((await j("/api/sync", { token: a })).body.data, null);
});
