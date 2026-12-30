const API = "https://api.github.com";
const encoder = new TextEncoder();
const TARGET_BRANCH = "admin-panel-preview";
const REPO_OWNER = "noorsebafoundation";
const REPO_NAME = "noorsebafoundation";

function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }
  });
}
function b64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
function fromB64(s) {
  const raw = atob(s.replace(/\s/g, ""));
  const out = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let n = 0;
  for (let i = 0; i < a.length; i++) n |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return n === 0;
}
async function hmac(secret, value) {
  const key = await crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", key, encoder.encode(value))));
}
async function verifyPassword(password, stored) {
  // Stored format: base64(salt):base64(PBKDF2-SHA256 hash); 310,000 iterations.
  const [salt64, hash64] = (stored || "").split(":");
  if (!salt64 || !hash64) return false;
  const material = await crypto.subtle.importKey("raw", encoder.encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt: fromB64(salt64), iterations: 310000 }, material, 256);
  return safeEqual(b64(new Uint8Array(bits)), hash64);
}
function cookieValue(request, name) {
  const c = request.headers.get("Cookie") || "";
  const item = c.split(";").map(x => x.trim()).find(x => x.startsWith(name + "="));
  return item ? decodeURIComponent(item.slice(name.length + 1)) : "";
}
async function authenticated(request, env) {
  const token = cookieValue(request, "nf_admin");
  const [expiry, nonce, signature] = token.split(".");
  if (!expiry || !nonce || !signature || Number(expiry) < Date.now()) return false;
  const expected = await hmac(env.SESSION_SECRET, env.ADMIN_USERNAME + "|" + expiry + "|" + nonce);
  return safeEqual(signature, expected);
}
function allowedOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "https://www.noorsebafoundation.org,https://noorsebafoundation.org").split(",").map(x => x.trim()).filter(Boolean);
  return allowed.includes(origin);
}
function cors(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "https://www.noorsebafoundation.org,https://noorsebafoundation.org").split(",").map(x => x.trim()).filter(Boolean);
  const headers = { "Vary": "Origin" };
  if (allowed.includes(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
    headers["Access-Control-Allow-Credentials"] = "true";
    headers["Access-Control-Allow-Headers"] = "Content-Type";
    headers["Access-Control-Allow-Methods"] = "GET,POST,PUT,DELETE,OPTIONS";
  }
  return headers;
}
async function rateLimited(request, env) {
  if (!env.RATE_LIMIT) return false;
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  const key = "login:" + ip;
  const current = Number(await env.RATE_LIMIT.get(key) || "0");
  if (current >= 8) return true;
  await env.RATE_LIMIT.put(key, String(current + 1), { expirationTtl: 900 });
  return false;
}
async function github(env, path, init = {}) {
  const response = await fetch(API + path, {
    ...init,
    headers: {
      "Authorization": "Bearer " + env.GITHUB_TOKEN,
      "Accept": "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers || {})
    }
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.message || "GitHub API request failed (" + response.status + ")");
  return body;
}
function isProtectedPath(path) {
  const p = String(path || "").replace(/^\\/+/, "");
  return p === "admin" || p.startsWith("admin/") || p === "worker" || p.startsWith("worker/") || p === ".github" || p.startsWith(".github/") || p === "ADMIN-SETUP.md";
}
function repoPath(env, path) {
  if (typeof path !== "string" || !path || path.startsWith("/") || path.includes("..") || path.includes("\\") || path.length > 500) {
    throw new Error("Invalid file path");
  }
  return "/repos/" + REPO_OWNER + "/" + REPO_NAME + "/contents/" + path.split("/").map(encodeURIComponent).join("/");
}
async function handle(request, env) {
  const url = new URL(request.url);
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors(request, env) });
  if (url.pathname === "/api/health") return json({ ok: true, service: "Noorseba Foundation Admin API" }, 200, cors(request, env));
  if (!allowedOrigin(request, env)) return json({ error: "Origin not allowed" }, 403, cors(request, env));

  if (url.pathname === "/api/login" && request.method === "POST") {
    if (await rateLimited(request, env)) return json({ error: "অনেকবার চেষ্টা হয়েছে। ১৫ মিনিট পরে আবার চেষ্টা করুন।" }, 429, cors(request, env));
    const body = await request.json().catch(() => ({}));
    const usernameOk = typeof body.username === "string" && safeEqual(body.username, env.ADMIN_USERNAME);
    const passwordOk = typeof body.password === "string" && await verifyPassword(body.password, env.ADMIN_PASSWORD_HASH);
    if (!usernameOk || !passwordOk) return json({ error: "ইউজারনেম অথবা পাসওয়ার্ড সঠিক নয়।" }, 401, cors(request, env));
    const expiry = String(Date.now() + 8 * 60 * 60 * 1000);
    const nonce = b64(crypto.getRandomValues(new Uint8Array(24))).replace(/=/g, "");
    const signature = await hmac(env.SESSION_SECRET, env.ADMIN_USERNAME + "|" + expiry + "|" + nonce);
    const cookie = "nf_admin=" + encodeURIComponent(expiry + "." + nonce + "." + signature) + "; HttpOnly; Secure; SameSite=None; Path=/api; Max-Age=28800";
    return json({ ok: true, username: env.ADMIN_USERNAME }, 200, { ...cors(request, env), "Set-Cookie": cookie });
  }
  if (url.pathname === "/api/logout" && request.method === "POST") {
    return json({ ok: true }, 200, { ...cors(request, env), "Set-Cookie": "nf_admin=; HttpOnly; Secure; SameSite=None; Path=/api; Max-Age=0" });
  }
  if (!(await authenticated(request, env))) return json({ error: "সেশন শেষ হয়েছে। আবার লগইন করুন।" }, 401, cors(request, env));

  try {
    if (url.pathname === "/api/me" && request.method === "GET") return json({ ok: true, username: env.ADMIN_USERNAME }, 200, cors(request, env));
    if (url.pathname === "/api/files" && request.method === "GET") {
      const tree = await github(env, "/repos/" + REPO_OWNER + "/" + REPO_NAME + "/git/trees/" + encodeURIComponent(TARGET_BRANCH) + "?recursive=1");
      const files = (tree.tree || []).filter(x => x.type === "blob").map(x => ({ path: x.path, size: x.size || 0 }));
      return json({ files }, 200, cors(request, env));
    }
    if (url.pathname === "/api/file" && request.method === "GET") {
      const path = url.searchParams.get("path") || "";
      const data = await github(env, repoPath(env, path) + "?ref=" + encodeURIComponent(TARGET_BRANCH));
      const bytes = fromB64(data.content || "");
      const text = new TextDecoder("utf-8", { fatal: false }).decode(bytes);
      return json({ path, content: text, sha: data.sha, size: data.size }, 200, cors(request, env));
    }
    if (url.pathname === "/api/file" && request.method === "PUT") {
      const body = await request.json();
      if (isProtectedPath(body.path)) return json({ error: "নিরাপত্তার কারণে অ্যাডমিন/সার্ভার কনফিগারেশন ফাইল এখান থেকে পরিবর্তন করা যাবে না।" }, 403, cors(request, env));
      if (typeof body.path !== "string" || typeof body.content !== "string" || body.content.length > 900000) return json({ error: "ফাইলের তথ্য সঠিক নয় বা ফাইলটি অনেক বড়।" }, 400, cors(request, env));
      const old = await github(env, repoPath(env, body.path) + "?ref=" + encodeURIComponent(TARGET_BRANCH)).catch(() => null);
      const content = b64(encoder.encode(body.content));
      const saved = await github(env, repoPath(env, body.path), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Admin: update " + body.path, content, sha: old && old.sha, branch: TARGET_BRANCH }) });
      return json({ ok: true, commit: saved.commit && saved.commit.sha }, 200, cors(request, env));
    }
    if (url.pathname === "/api/upload" && request.method === "POST") {
      const body = await request.json();
      if (isProtectedPath(body.path)) return json({ error: "নিরাপত্তার কারণে এই স্থানে ফাইল আপলোড করা যাবে না।" }, 403, cors(request, env));
      if (typeof body.path !== "string" || typeof body.base64 !== "string" || body.base64.length > 6_000_000) return json({ error: "ফাইলটি ৪.৫ MB-এর বেশি হতে পারবে না।" }, 400, cors(request, env));
      const old = await github(env, repoPath(env, body.path) + "?ref=" + encodeURIComponent(TARGET_BRANCH)).catch(() => null);
      const saved = await github(env, repoPath(env, body.path), { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Admin: upload " + body.path, content: body.base64, sha: old && old.sha, branch: TARGET_BRANCH }) });
      return json({ ok: true, commit: saved.commit && saved.commit.sha }, 200, cors(request, env));
    }
    if (url.pathname === "/api/file" && request.method === "DELETE") {
      const path = url.searchParams.get("path") || "";
      if (isProtectedPath(path)) return json({ error: "নিরাপত্তার কারণে অ্যাডমিন/সার্ভার কনফিগারেশন ফাইল মুছতে পারবেন না।" }, 403, cors(request, env));
      const old = await github(env, repoPath(env, path) + "?ref=" + encodeURIComponent(TARGET_BRANCH));
      await github(env, repoPath(env, path), { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ message: "Admin: delete " + path, sha: old.sha, branch: TARGET_BRANCH }) });
      return json({ ok: true }, 200, cors(request, env));
    }
    return json({ error: "Not found" }, 404, cors(request, env));
  } catch (error) {
    return json({ error: error.message || "Server error" }, 500, cors(request, env));
  }
}
export default { fetch: handle };
