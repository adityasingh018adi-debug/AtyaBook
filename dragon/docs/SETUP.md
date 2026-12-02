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
* **CI:** `.github/workflows/dragon-windows.yml` builds on `windows-latest` when you run it from the Actions tab or push a tag such as `dragon-v1.0.1`. Download the installer from the run's **Artifacts** section (**Dragon-PRO-Windows**).

### Icons
`build/icon.svg` is the source. Run `npm run icons` to regenerate `icon.png` (512 px) and the multi‑size `icon.ico`.

## 3. Updates (from your own website)

The app checks a folder on your website for `latest.yml`. The address is fixed when the installer is built.

**One-time setup**
1. Choose an HTTPS folder on your site, for example `https://yourdomain.com/dragon/`.
2. In GitHub, go to **Settings → Secrets and variables → Actions → Variables** and add a repository variable `DRAGON_UPDATE_URL` with that address. For local builds, set the environment variable instead: `DRAGON_UPDATE_URL=https://… npm run dist:win`.
3. Rebuild the installer and give users that build. Installers built without the variable have updates turned off and show "Automatic updates are not configured".

**Publishing an update**
1. Bump `version` in `package.json` and commit.
2. Run the Windows build workflow, or push a tag `dragon-v<version>`.
3. From the run's **Artifacts**, upload **both** `Dragon-PRO-Setup-<version>.exe` and `latest.yml` to the folder on your website, replacing the old `latest.yml`.
4. Installed apps check on start and from **DRAGON ▾ → Check for updates**. The user downloads the update and picks *Restart & install*.

The folder must be reachable over HTTPS without a login. The exe file name inside `latest.yml` must match the uploaded file name, so upload the files exactly as built.

## 4. Licences (Tokens screen)

Licences are JSON files signed with Ed25519. The app contains only the public key.

```bash
npm run license:issue -- --keygen                       # once: creates release/license-private.pem + updates src/main/license-pubkey.ts
npm run build                                           # rebuild with your public key
npm run license:issue -- --account ACC-001 --credits 100 --days 30 > ACC-001.lic
```
Users install the licence with **Tokens → Import**. Keep `license-private.pem` secret and never commit it. `release/` is git‑ignored. Sandbox runs are free. Each `AUTHORIZED_API` run consumes 1 credit.

> The app ships with the production public key generated on 2026-12-02. Keep the matching private key (`license-private.pem`) safe: without it you cannot issue licences. If it is lost or leaked, run `--keygen` again and rebuild.

## 5. Code signing (removes the SmartScreen warning)

1. Buy a Windows code-signing certificate (OV or EV) from a certificate authority such as Sectigo or DigiCert, and export it as a `.pfx` file with a password.
2. Convert it to base64. On Windows PowerShell: `[Convert]::ToBase64String([IO.File]::ReadAllBytes("cert.pfx")) | Set-Clipboard`.
3. In GitHub, go to **Settings → Secrets and variables → Actions → Secrets** and add `WIN_CSC_LINK` (the base64 text) and `WIN_CSC_KEY_PASSWORD` (the password).
4. Run the Windows build workflow. Its **Check signature** step should show `Status: Valid`.

Without these secrets, the workflow still builds, but the installer is unsigned. EV certificates stored on a hardware token can't be used this way; they need a cloud signing service instead.

## 6. Configuration reference (Settings ▾ → Application preferences)

| Setting | Notes |
|---|---|
| Authorized API base URL / key | Must use HTTPS. The key is stored only inside the encrypted DB and never displayed or exported. |
| Razorpay key ID / secret | `rzp_test_…` for test mode. Checkout opens in a modal window, and the signature is verified with HMAC‑SHA256. |
| Network | System (default), Direct, or one fixed corporate proxy. Rotating proxies are not supported. |
| Backups | Interval in hours and the number of backups to keep. A backup is also taken at every start and before each import. |
| Confirm before launch / auto‑update | Toggles. |
