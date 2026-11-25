# Ngrok development preview repair

The app listens on `PORT` (3000 by default). The existing public tunnel was first corrected from `localhost:8080` to `http://127.0.0.1:3000`.

The subsequent blank/loading screen had separate causes:

- Next.js 16.4.6 rejected the public Origin on internal developer assets and the HMR WebSocket because only `FIGMA_PUBLIC_URL` contributed to `allowedDevOrigins`.
- A browser-like manifest request without cookies returned ngrok's warning HTML (`ERR_NGROK_6024`, HTTP 200, `text/html`) instead of JSON. The source manifest itself was valid.
- `NEXT_PUBLIC_SITE_URL` still described localhost, so authenticated public-origin requests would be rejected by the existing origin checks.

`next.config.ts` now derives exact development hostnames and Server Action hosts from the explicitly configured `FIGMA_PUBLIC_URL`, `APP_PUBLIC_URL` and `NEXT_PUBLIC_SITE_URL`. No wildcard ngrok domain is trusted. Figma's provisioned preview remains supported. Hostname matching and host-with-port matching follow the installed Next.js guides.

The root layout renders one manifest link with `crossOrigin="use-credentials"`, allowing the browser to include the already accepted ngrok warning cookie. See the [MDN manifest credential requirements](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/crossorigin#web_manifest_with_credentials). A first visit can still show ngrok's own warning; this change does not disable that warning.

Local configuration: set `NEXT_PUBLIC_SITE_URL` and `APP_PUBLIC_URL` in ignored `.env.local` to the existing HTTPS tunnel origin. These two public settings were updated; provider credentials and database records were preserved. Changing the public URL requires the Next.js server to reload its environment/configuration. The running development server reloaded successfully.

The unavailable `nextjs-docs` skill was replaced using the project-authorized fallback: installed Next.js `allowedDevOrigins`, `serverActions`, and Server/Client Component guides, actual cross-site enforcement source, existing origin validation and Better Auth configuration. No Payload or auth implementation was changed.

Verification:

- Three origin-configuration tests pass, covering standalone tunnels, Figma preview, port semantics, deduplication and invalid URLs.
- All 29 JavaScript/CSS URLs advertised by the public page returned HTTP 200 with the public Origin header; no HTML error page was returned as an asset.
- The developer font request that reproduced HTTP 403 now returns HTTP 200.
- Public HMR WebSocket handshake returns HTTP 101.
- The page contains exactly one credentialed manifest link; the manifest parses as JSON when the ngrok warning is bypassed for the protocol probe. An actual browser's cookie behavior remains a manual check.
- `/`, `/superadmin` and `/voice-test` return HTTP 200 through ngrok. Signed-out session lookup returns HTTP 401 promptly. An empty public-origin sign-in request reaches HTTP 422 validation, without submitting credentials or modifying records.
- An unconfigured Origin remains HTTP 403.
- `pnpm typecheck`, `pnpm build`, changed-file `oxfmt --check`, and `git diff --check`: pass. The build route table keeps `/`, `/superadmin`, and `/voice-test` static (`○`). Initial checks exposed a generated-type collision when build and typecheck ran together and an overly broad environment type in the new test helper; the helper type was corrected and the successful final checks ran sequentially.

- [ ] Verify production delivery: `figma make verify-deploy` is unavailable (`figma: command not found`). The browser access host is also unavailable, so the user's console, rendered UI and accepted-warning cookie could not be inspected directly. Public HTTP and WebSocket probes are not visual or device verification. No deployment was performed.

After the fix, reload the public page with Cmd+Shift+R (Ctrl+Shift+R on Windows/Linux) to replace previously loaded dev assets. If ngrok displays its warning, visit the site before retrying the app.
