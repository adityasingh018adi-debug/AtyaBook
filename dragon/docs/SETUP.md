# Dragon PRO: Setup guide

## 1. Install (end users)

1. Run `Dragon-PRO-Setup-<version>.exe`. It installs per user (no admin rights) to `%LOCALAPPDATA%\Programs\Dragon PRO`.
2. The installer creates a **Desktop shortcut** and a Start‑menu entry. Tick "Start Dragon PRO" on the last page.
3. The installer is not code‑signed, so Windows SmartScreen may warn on first run. Choose **More info → Run anyway**, or sign the installer (see §5).

### First run
1. **Create the administrator account.** The password is hashed with scrypt and needs at least 8 characters.
2. **IRCTC ID** → add an account reference with environment `SANDBOX` → **Authorize**.
3. **Payment** → choose a gateway (`SANDBOX` for testing) → **Save**.
4. **New Ticket** → fill in the form → **SAVE** → **Launch**.
5. During a run, type the verification characters yourself, then tick *I authorize a payment* and click **Approve & pay**.

### Where data lives
| What | Path |
|---|---|
| Encrypted database | `%APPDATA%\Dragon PRO\dragon.db.enc` |
| Database key (DPAPI‑protected) | `%APPDATA%\Dragon PRO\dragon.key` |
| Automatic backups (encrypted) | `%APPDATA%\Dragon PRO\backups\` |
| Logs (14 days, secrets redacted) | `%APPDATA%\Dragon PRO\logs\` |

**Restore a backup:** quit the app, copy a `backups\dragon-*.db.enc` over `dragon.db.enc`, then start the app. Backups decrypt only with the key on the same Windows account. To move data to another PC, use **Settings → Export / Import**, which writes JSON without secrets.

**Uninstall:** use *Apps & features → Dragon PRO*. User data in `%APPDATA%\Dragon PRO` is kept on purpose. Delete that folder by hand to remove everything.

## 2. Build from source

Requirements: Node.js 20+ (22 recommended) and Git.

```bash
git clone <repo> && cd AtyaBook/dragon
npm install
npm run dev            # development
npm run typecheck && npm test
```

### Windows installer
* **On Windows (recommended):** `npm run dist:win`. This runs electron-builder NSIS and writes `release/Dragon-PRO-Setup-<v>.exe` and `latest.yml`.
* **On Linux/macOS without wine:** `npm run dist:win:nowine`. This packages with electron-builder (`--dir`), stamps the icon and version with `resedit`, compiles `scripts/nsis/dragon-installer.nsi` with `makensis`, and writes `latest.yml`.
* **CI:** `.github/workflows/dragon-windows.yml` builds on `windows-latest`. You can run it manually, or push a tag `dragon-v1.0.1` to also publish a GitHub Release.

### Icons
`build/icon.svg` is the source. Run `npm run icons` to regenerate `icon.png` (512 px) and the multi‑size `icon.ico`.

## 3. Updates

`electron-updater` checks GitHub Releases of the repository named in `package.json` (`build.publish`):
1. Bump `version` in `package.json`.
2. Build the installer and upload **both** `Dragon-PRO-Setup-<v>.exe` and `latest.yml` to a GitHub Release. The tag workflow does this for you.
3. Installed apps check on start, and from **DRAGON ▾ → Check for updates**. The user then downloads the update and picks *Restart & install*.

> If the repository is **private**, the updater cannot read its releases anonymously. Either publish releases in a public repository (change `build.publish`), or use a `generic` provider that points to your own HTTPS server hosting `latest.yml` and the exe.

## 4. Licences (Tokens screen)

Licences are JSON files signed with Ed25519. The app contains only the public key.

```bash
npm run license:issue -- --keygen                       # once: creates release/license-private.pem + updates src/main/license-pubkey.ts
npm run build                                           # rebuild with your public key
npm run license:issue -- --account ACC-001 --credits 100 --days 30 > ACC-001.lic
```
Users install the licence with **Tokens → Import**. Keep `license-private.pem` secret and never commit it. `release/` is git‑ignored. Sandbox runs are free. Each `AUTHORIZED_API` run consumes 1 credit.

> The app ships with the production public key generated on 2026-12-02. Keep the matching private key (`license-private.pem`) safe: without it you cannot issue licences. If it is lost or leaked, run `--keygen` again and rebuild.

## 5. Code signing (recommended for distribution)

Set `CSC_LINK` (a .pfx file or base64) and `CSC_KEY_PASSWORD` in CI, and remove `"signAndEditExecutable": false` from `package.json → build.win`. electron-builder then signs the app and installer, which removes the SmartScreen warnings.

## 6. Configuration reference (Settings ▾ → Application preferences)

| Setting | Notes |
|---|---|
| Authorized API base URL / key | Must use HTTPS. The key is stored only inside the encrypted DB and never displayed or exported. |
| Razorpay key ID / secret | `rzp_test_…` for test mode. Checkout opens in a modal window, and the signature is verified with HMAC‑SHA256. |
| Network | System (default), Direct, or one fixed corporate proxy. Rotating proxies are not supported. |
| Backups | Interval in hours and the number of backups to keep. A backup is also taken at every start and before each import. |
| Confirm before launch / auto‑update | Toggles. |
