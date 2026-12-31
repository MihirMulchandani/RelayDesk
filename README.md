# RelayDesk — Automated YouTube Publishing Studio

RelayDesk automates publishing existing Google Drive videos to one or more YouTube channels. It scans your Drive folders, analyzes each video's actual visuals and audio with Gemini (`gemini-3.5-flash-lite`) to write a title, description, caption, and SEO hashtags, tracks every item in a duplicate-safe queue, and uploads on your configured daily schedule.

You can use RelayDesk in two ways:
1. **Web Dashboard** — Sign in with Google, add multiple channel accounts, preview AI metadata, upload manually, and run scheduled uploads while your browser tab is open.
2. **Ubuntu 24/7 Automation Kit** — Download a pre-configured ZIP archive from the **Ubuntu Kit** tab inside the app to run unattended in the background on Ubuntu with Python, SQLite, a local web GUI, and `systemd`.

---

## Quick Start (Web Dashboard)

### Step 1: Sign in with Google
1. Open RelayDesk and click **Sign in with Google**.
2. Choose the Google account that can access your Google Drive video folders and YouTube channel.
3. Grant the requested permissions:
   - **Google Drive (read-only)** — to scan folders and read video files.
   - **YouTube (upload & read-only)** — to display your channel summary and upload scheduled videos.
4. RelayDesk keeps your Google access token strictly in browser memory during your session. If it expires (typically after ~1 hour), an inline **Reconnect Google** banner appears.

### Step 2: Add a Channel Account
1. Click **Add account** in the top bar (or the **+** icon next to **Channels** in the sidebar).
2. Fill in:
   - **Account label** — a friendly name for the channel (e.g., `Main Channel`).
   - **YouTube upload privacy** — choose `Private` (recommended for your first test), `Unlisted`, or `Public`.
   - **Google Drive folder link or ID** — paste either the full Drive link (e.g., `https://drive.google.com/drive/folders/1AbC...xyz?usp=sharing`) or just the folder ID. RelayDesk extracts and verifies the ID automatically.
   - **Videos per day & Start hour** — click **Distribute evenly** to spread uploads across 24 hours (for example, `6` videos starting at `0` produces `00:00, 04:00, 08:00, 12:00, 16:00, 20:00`), or edit the comma-separated `HH:MM` list manually.
   - **Timezone** — select your target timezone (e.g., `Asia/Kolkata`, `UTC`, `America/New_York`).
   - **Category, Language & Max retries** — defaults are ready to use; adjust as needed.
   - **Metadata tone & channel guidance (optional)** — short instructions such as audience, tone, or ending CTA.
   - **Automatically analyze video content with Gemini before scheduled uploads** — leave checked to generate metadata automatically before each scheduled upload.
3. Click **Create account**.

To manage **multiple channels**, repeat **Add account** for each one. Accounts can use separate folders or the same folder (see the duplicate-content caution in [Safety Notes](#safety-notes)).

### Step 3: Scan Your Google Drive Folder
1. Go to **Overview** and click **Scan** next to your account (or select the account in **Queue** and click **Scan Drive folder**).
2. RelayDesk lists all non-trashed video files directly inside that folder and saves new videos as **Pending**.
3. Scanning the same folder again is safe — each item is keyed deterministically by account and Drive file ID, so already-queued or already-uploaded videos are never duplicated.

### Step 4: Preview & Edit AI Metadata (Dry Run)
1. Open the **Queue** tab and click any video row to open the side inspector.
2. Click **Analyze with AI**. RelayDesk downloads the video from Drive, sends it to Gemini (`gemini-3.5-flash-lite`) to inspect the picture and audio, and fills in:
   - **Title** (up to 100 characters)
   - **Caption** (short hook shown above the description)
   - **Description** (SEO-friendly summary and call to action)
   - **SEO hashtags**
3. Review or edit any field inline and click **Save metadata**. The video status updates to **Ready**.

### Step 5: Test One Upload Before Enabling the Schedule
1. In the inspector drawer for a **Ready** video, click **Upload now**.
2. Review the confirmation dialog (account name, video title, privacy setting, file size) and confirm.
3. Once completed, click **Open** to inspect the uploaded video in YouTube Studio.

### Step 6: Start or Stop Your Schedule
1. In **Overview** or **Schedule**, click **Start** on an account to begin automated publishing.
2. Keep the dashboard tab open while running schedules in the web app. The next upcoming slot and countdown appear next to the account.
3. Click **Stop** anytime to pause without losing your queue position.

---

## 24/7 Background Setup on Ubuntu (Optional)

If you want uploads to run automatically around the clock even when your browser is closed, export the **Ubuntu Kit** directly from RelayDesk.

### Step 1: Download the Pre-Configured Kit
1. Inside RelayDesk, open the **Ubuntu Kit** tab.
2. Verify the listed accounts (only non-secret fields are included — no API keys, passwords, or OAuth tokens).
3. Click **Download Ubuntu kit (.zip)**.

### Step 2: Install on Ubuntu
Open Terminal on your Ubuntu machine and run:

```bash
sudo apt update && sudo apt install -y python3-venv unzip
mkdir -p ~/relaydesk
unzip ~/Downloads/ytauto-ubuntu-kit.zip -d ~/relaydesk
cd ~/relaydesk
chmod +x install.sh start.sh
./install.sh
```

`install.sh` creates a Python virtual environment (`.venv`), installs required packages, creates `secrets/`, `data/`, and `logs/` folders, initializes the SQLite database, and generates your `systemd` user service file.

### Step 3: Configure Google Cloud OAuth (Desktop App)
Never paste your OAuth JSON, password, or API keys into public chats or repositories.

1. Open [console.cloud.google.com](https://console.cloud.google.com) and create a new project (or pick an existing one).
2. Under **APIs & Services → Library**, enable both:
   - **Google Drive API**
   - **YouTube Data API v3**
3. Open **Google Auth Platform**:
   - Enter an app name and your support email.
   - Choose **External** as the audience.
   - Under **Data Access**, add these three scopes:
     - `https://www.googleapis.com/auth/drive.readonly`
     - `https://www.googleapis.com/auth/youtube.upload`
     - `https://www.googleapis.com/auth/youtube.readonly`
   - Under **Audience**, click **Publish app** (set status to **In production**). If left in Testing mode, refresh tokens expire after 7 days.
4. Under **Clients**, create an OAuth client with type **Desktop app**.
5. Download the JSON file, rename it to `client_secret.json`, and move it to:
   ```text
   ~/relaydesk/secrets/client_secret.json
   ```

### Step 4: Add Your Free Gemini API Key
1. Go to [aistudio.google.com](https://aistudio.google.com) and create an API key.
2. Keep billing **disabled** on that project if you want to stay on the free tier (`gemini-3.5-flash-lite`).
   - *Note:* Inputs submitted on the Gemini free tier (including video content) may be used by Google to improve its products.
3. Save the key in `secrets/env`:
   ```bash
   echo "GEMINI_API_KEY=your-key-here" > ~/relaydesk/secrets/env
   chmod 600 ~/relaydesk/secrets/env
   ```

### Step 5: Connect Accounts, Scan & Test One Upload
Find your account ID in `accounts.json`, then run these steps in order:

```bash
# 1. Connect Google Drive (read-only) and YouTube channel access
.venv/bin/python ytauto.py auth --account ACCOUNT_ID

# 2. Scan the configured Drive folder into SQLite
.venv/bin/python ytauto.py scan --account ACCOUNT_ID

# 3. Preview AI-generated metadata without uploading (dry run)
.venv/bin/python ytauto.py dry-run --account ACCOUNT_ID

# 4. Upload one video as Private to verify everything works
.venv/bin/python ytauto.py test-upload --account ACCOUNT_ID --file DRIVE_FILE_ID
```

If Google displays *"Google hasn't verified this app"*, that refers to your own personal Cloud project — click **Advanced** and continue. Check the Private video in YouTube Studio before enabling automated runs.

### Step 6: Run the Local GUI or Background `systemd` Service

**Option A — Local Control Panel GUI (runs while open):**
```bash
./start.sh
```
This opens `http://127.0.0.1:8787` where you can add more accounts, scan folders, and toggle **Start** / **Stop**.

**Option B — Always-On Background Service (`systemd`):**
Set `"enabled": true` for your verified accounts in `accounts.json` (or click **Start** in the local GUI), then enable the service:

```bash
systemctl --user daemon-reload
systemctl --user enable --now ytauto
sudo loginctl enable-linger $USER
```

Monitor live logs anytime:
```bash
journalctl --user -u ytauto -f
```

Run the included Ubuntu kit tests anytime:
```bash
python3 -m unittest discover -s tests -v
```

---

## Safety Notes & Operational Behavior

- **No duplicate uploads:** Both the web dashboard (Firestore) and the Ubuntu kit (SQLite) enforce a unique ID per `(account, Drive file ID)`. Once marked **Uploaded**, a video cannot be rolled back or re-uploaded automatically.
- **Interrupted uploads (`Needs review`):** If a connection drop occurs *after* YouTube initiates a resumable upload session, the video is marked **Needs review** instead of automatically retried. Check YouTube Studio first; if it did not upload, click **Return to queue** inside the inspector.
- **No burst catch-up:** If your browser tab is closed or your Ubuntu machine is offline during a scheduled slot, that slot is skipped rather than uploading multiple missed videos back-to-back.
- **Existing manual uploads:** Remove videos from the Drive folder that you have already uploaded manually, since RelayDesk only tracks videos uploaded through the app.
- **Sharing one Drive folder across channels:** Allowed, but posting identical videos to multiple YouTube channels can trigger duplicate-content or spam flags. Separate folders or distinct videos per channel are recommended.
- **Privacy setting:** Uploads strictly use the privacy setting configured on each account (`Private`, `Unlisted`, or `Public`).
- **Security rules:** Before sharing your deployed web app with other users, review and audit `firestore.rules` to make sure it matches your intended access model.

---

## Self-Hosting / Local Development (Web App)

If you want to run the RelayDesk web app itself locally:

1. Copy `.env.example` to `.env` and set:
   ```text
   GEMINI_API_KEY="your-gemini-api-key"
   APP_URL="http://localhost:3000"
   ```
2. Install dependencies and start the server:
   ```bash
   npm install
   npm run dev
   ```
3. Open `http://localhost:3000`.
4. To typecheck or build for production:
   ```bash
   npm run lint
   npm run build
   ```

---

## Troubleshooting

| Symptom | Cause | Fix |
| --- | --- | --- |
| **Reconnect Google** banner appears | Browser OAuth access token expired (~1 hour) | Click **Reconnect Google** and re-select your Google account. |
| **Drive scan returns 403 / 404** | Wrong folder ID or signed into an account without folder access | Confirm the folder URL/ID and make sure the signed-in Google account can open it in Drive. |
| **AI analysis fails on a very large video** | File exceeds the 250 MB web analysis limit | Use the exported Ubuntu Kit, which uploads files directly via the Gemini Files API. |
| **Ubuntu sign-in stops working after 7 days** | Google Cloud OAuth consent screen is still in *Testing* mode | Open Google Auth Platform → **Audience** and set publishing status to **In production**. |
| **Upload marked `Needs review`** | Network dropped after YouTube began receiving video bytes | Open YouTube Studio to confirm whether the video arrived before returning it to the queue. |
| **Video did not upload at scheduled time** | Tab was closed, Ubuntu machine slept, or queue had no `Pending`/`Ready` videos | Check the **Activity** tab or `journalctl --user -u ytauto -f`, and verify the account is toggled **On**. |
