# Security Policy

## Security Design

R34V Player is a local-first Tauri v2 application built on the platform's native WebView (WebView2 on Windows, WKWebView on macOS/iOS, WebKitGTK on Linux, Android WebView on Android). Its security posture:

- **Least-privilege capabilities.** Tauri v2 capability manifests (`src-tauri/capabilities/`) grant only the commands and scopes the app needs: HTTP requests to `rule34video.com` and its media hosts, app-data and Downloads filesystem access, user-selected folders via the native dialog picker, and external `http(s)` links opened in the system browser.
- **No credential storage.** Account sign-in submits your username and password directly over HTTPS to `rule34video.com` and immediately discards the password. Only the active session cookie in the app's private storage and your display username are retained.
- **Hashed launch PIN.** Optional privacy PINs are derived with PBKDF2-SHA256 and a per-device salt; the plaintext PIN is never written to disk or exposed in logs.
- **Signed-out content lock.** When signed out, thumbnails remain blurred with no hover reveal and clicking outside Settings routes directly to the Account sign-in card.
- **Local-only state.** Library, watch history, queue, filters, API cache, and downloads live on-device in the per-OS application data directory (`SQLite` store via a dedicated Rust background worker thread).

## Supported Versions

Security fixes are applied on `main` and shipped in the next tagged release.

## Reporting a Vulnerability

Please report responsibly:

- Open a **Private Security Advisory** on [GitHub Security Advisories](https://github.com/HELIX-Origin-Dev/r34v-player/security/advisories/new).
- Do not publicly disclose issues before a fix is available.
- Include your OS, R34V Player version, reproduction steps, and expected vs. actual behaviour.
