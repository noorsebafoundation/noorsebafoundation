# Noorseba Foundation Admin — setup guide

## What is included
- `admin/index.html`: Bengali username/password admin interface.
- `worker/src/index.js`: Cloudflare Worker API. It verifies a PBKDF2 password hash, issues an HttpOnly/Secure/SameSite session cookie, rate-limits login attempts when KV is bound, and proxies file operations to the configured GitHub repository.
- `worker/wrangler.toml`: deployment configuration template.

The website title/name is intentionally fixed as **Noorseba Foundation**. The panel is designed for one administrator.

## Important current status
This is a deployment-ready starting implementation, **not yet live**. The Worker must be deployed and its secrets configured before the login page can authenticate. The admin UI currently points to a placeholder Worker URL. The GitHub write target is the safety branch `admin-panel-preview`, not `main`.

## 1. Create Cloudflare resources
1. Sign in to Cloudflare and open **Workers & Pages**.
2. Create a KV namespace named `NOORSEBA_ADMIN_RATE_LIMIT`.
3. Replace `REPLACE_WITH_KV_NAMESPACE_ID` in `wrangler.toml` with the namespace ID.
4. From the `worker` folder, deploy with Wrangler: `npx wrangler deploy`.

## 2. Configure Worker secrets
Create a fine-grained GitHub Personal Access Token restricted to this repository only, with **Contents: Read and write** permission. Never paste it into ChatGPT or commit it to this repository.

Set the following Worker secrets using Wrangler prompts:
- `ADMIN_USERNAME`: choose your private admin username.
- `ADMIN_PASSWORD_HASH`: PBKDF2-SHA256 hash in the format `base64(salt):base64(hash)` (310,000 iterations, 32-byte hash).
- `SESSION_SECRET`: a random secret of at least 32 bytes.
- `GITHUB_TOKEN`: the fine-grained token described above.

Example commands (run locally; Wrangler will prompt securely):
```sh
npx wrangler secret put ADMIN_USERNAME
npx wrangler secret put ADMIN_PASSWORD_HASH
npx wrangler secret put SESSION_SECRET
npx wrangler secret put GITHUB_TOKEN
```

Generate the password hash locally with Node.js (never share the password):
```js
// save as make-password-hash.mjs and run: node make-password-hash.mjs
import { randomBytes, pbkdf2Sync } from "node:crypto";
import { createInterface } from "node:readline/promises";
const rl = createInterface({ input: process.stdin, output: process.stdout });
const password = await rl.question("New admin password: ");
const salt = randomBytes(16);
const hash = pbkdf2Sync(password, salt, 310000, 32, "sha256");
console.log(salt.toString("base64") + ":" + hash.toString("base64"));
rl.close();
```
Use the printed hash as the value for `ADMIN_PASSWORD_HASH`. Do not store the plaintext password in the repository.

## 3. Set the Worker URL in the admin page
After deployment, Cloudflare will show a URL like `https://noorseba-admin-api.<your-subdomain>.workers.dev`.
Replace `YOUR-WORKER-NAME.YOUR-SUBDOMAIN` in `admin/index.html` with the exact deployed Worker hostname, then commit the updated file.

## 4. Verify before using
- Visit `https://www.noorsebafoundation.org/admin/` only after the admin page is published.
- Confirm `/api/health` responds.
- Test a failed login, a successful login, file listing, text editing, upload, and logout.
- Keep the Worker branch target on `admin-panel-preview` until the complete site changes have been reviewed.
- Only merge/deploy to `main` after verification and explicit approval.

## Security notes
- The GitHub token and password hash are Worker secrets, not browser code.
- Sessions expire after 8 hours and are HttpOnly, Secure, and SameSite=Strict.
- Login rate limiting uses Cloudflare KV. Keep the KV binding configured.
- Do not share passwords, GitHub tokens, or Cloudflare API tokens in chat.
- The current API allows repository file editing and deletion. Restrict Worker secrets and the GitHub token to the single target repository.
