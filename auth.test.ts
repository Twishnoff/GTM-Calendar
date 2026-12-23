import { test } from "node:test";
import assert from "node:assert/strict";
import { SignJWT } from "jose";
import { authUrl, checkClaims } from "./google.ts";
import { MAX_AGE, sign, verify } from "./session.ts";

process.env.SESSION_SECRET = "test-secret-that-is-32-chars-long!";
const NOW = Date.UTC(2026, 11, 21);
const want = { clientId: "client", nonce: "n1", domain: "example.com" };
const good = { iss: "https://accounts.google.com", aud: "client", nonce: "n1", exp: NOW / 1000 + 3600, hd: "example.com", email: "ana@example.com", email_verified: true, name: "Ana Lê" };

test("a verified Workspace account gets in under its own name", () => {
  assert.deepEqual(checkClaims(good, want, NOW), { name: "Ana Lê", email: "ana@example.com" });
  assert.deepEqual(checkClaims({ ...good, name: undefined }, want, NOW), { name: "ana@example.com", email: "ana@example.com" });
});

test("accounts outside the Workspace are refused, even with our domain in the email", () => {
  assert.equal(checkClaims({ ...good, hd: undefined }, want, NOW), "domain");
  assert.equal(checkClaims({ ...good, hd: "other-company.com" }, want, NOW), "domain");
});

test("tokens for another app, another sign-in, expired or unverified are refused", () => {
  for (const bad of [{ iss: "https://evil.example" }, { aud: "other" }, { nonce: "n2" }, { exp: NOW / 1000 }, { exp: undefined }, { email_verified: false }, { email: undefined }]) {
    assert.equal(checkClaims({ ...good, ...bad }, want, NOW), null, JSON.stringify(bad));
  }
  assert.equal(checkClaims(null, want, NOW), null);
  assert.equal(checkClaims({ ...good, nonce: "" }, { ...want, nonce: "" }, NOW), null);
});

test("the Google link carries the state, nonce and return address", () => {
  const q = new URL(authUrl({ clientId: "client", redirectUri: "https://x.test/api/login/callback", state: "s1", nonce: "n1", domain: "example.com" })).searchParams;
  assert.equal(q.get("state"), "s1");
  assert.equal(q.get("nonce"), "n1");
  assert.equal(q.get("redirect_uri"), "https://x.test/api/login/callback");
});

test("a login lasts until it expires and can't be altered", async () => {
  const user = { name: "Ana Lê", email: "ana@example.com" };
  const c = await sign(user, NOW);
  assert.deepEqual(await verify(c, NOW + (MAX_AGE - 1) * 1000), user);
  assert.equal(await verify(c, NOW + MAX_AGE * 1000), null);
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const [header, , sig] = c.split(".");
  const forged = part({ name: "Riley", email: "riley@example.com", exp: 9e9 });
  assert.equal(await verify(`${header}.${forged}.${sig}`, NOW), null);
  assert.equal(await verify(`${part({ alg: "none" })}.${forged}.`, NOW), null);
  const noExpiry = await new SignJWT(user).setProtectedHeader({ alg: "HS256" }).sign(new TextEncoder().encode(process.env.SESSION_SECRET));
  assert.equal(await verify(noExpiry, NOW), null);
  for (const junk of [undefined, "", "Alex.abc", "a.b.c", "%.%"]) assert.equal(await verify(junk, NOW), null);
});

test("nobody is signed in when the secret is missing or short", async () => {
  const c = await sign({ name: "Ana", email: "ana@example.com" });
  const secret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "short";
  assert.equal(await verify(c), null);
  await assert.rejects(sign({ name: "Ana", email: "ana@example.com" }));
  process.env.SESSION_SECRET = secret;
});
