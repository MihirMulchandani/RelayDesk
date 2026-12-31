import JSZip from 'jszip';

export interface ExportAccountConfig {
  id: string;
  name: string;
  driveFolderId: string;
  driveFolderUrl?: string;
  privacy: 'private' | 'unlisted' | 'public';
  videosPerDay: number;
  timezone: string;
  publishTimes: string[];
  aiInstructions?: string;
  categoryId?: string;
  defaultLanguage?: string;
  autoAnalyzeBeforeUpload?: boolean;
  maxRetries?: number;
}

function safeAccountsPayload(accounts: ExportAccountConfig[]) {
  return accounts.map((acc) => ({
    id: String(acc.id || 'default').replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 64),
    name: String(acc.name || 'YouTube Channel').slice(0, 80),
    drive_folder_id: String(acc.driveFolderId || '').trim(),
    privacy: ['private', 'unlisted', 'public'].includes(acc.privacy) ? acc.privacy : 'private',
    videos_per_day: Math.max(1, Math.min(24, Number(acc.videosPerDay) || 6)),
    timezone: String(acc.timezone || 'Asia/Kolkata').slice(0, 64),
    publish_times: Array.isArray(acc.publishTimes) && acc.publishTimes.length > 0
      ? acc.publishTimes.slice(0, 24)
      : ['00:00', '04:00', '08:00', '12:00', '16:00', '20:00'],
    ai_instructions: String(acc.aiInstructions || '').slice(0, 1000),
    category_id: String(acc.categoryId || '22').slice(0, 8),
    default_language: String(acc.defaultLanguage || 'en').slice(0, 16),
    auto_analyze: acc.autoAnalyzeBeforeUpload !== false,
    max_retries: Math.max(0, Math.min(10, Number(acc.maxRetries) || 3)),
    enabled: false,
  }));
}

const REQUIREMENTS_TXT = `google-api-python-client>=2.150.0
google-auth-oauthlib>=1.2.1
google-auth-httplib2>=0.2.0
google-genai>=1.10.0
python-dotenv>=1.0.1
tzdata>=2024.2
`;

const GITIGNORE = `secrets/
data/
logs/
.venv/
__pycache__/
*.pyc
*.db
`;

const INSTALL_SH = `#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 is required. Run: sudo apt update && sudo apt install -y python3 python3-venv"
  exit 1
fi

if [ ! -d ".venv" ]; then
  python3 -m venv .venv
fi

.venv/bin/pip install --upgrade pip >/dev/null
.venv/bin/pip install -r requirements.txt

mkdir -p secrets data logs ~/.config/systemd/user

if [ ! -f "secrets/env" ]; then
  printf "GEMINI_API_KEY=\\n" > secrets/env
  chmod 600 secrets/env
fi

sed "s|__WORKDIR__|$(pwd)|g" systemd/ytauto.service > ~/.config/systemd/user/ytauto.service
.venv/bin/python ytauto.py init-db

echo ""
echo "Setup complete."
echo "Next steps:"
echo "  1. Run ./start.sh to open the local control panel in your browser."
echo "  2. Follow README.md to add secrets/client_secret.json and your free Gemini API key."
echo "  3. Test with a dry run and a Private upload before clicking Start."
`;

const START_SH = `#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")"

if [ ! -d ".venv" ]; then
  ./install.sh
fi

URL="http://127.0.0.1:8787"
if command -v xdg-open >/dev/null 2>&1; then
  (sleep 1 && xdg-open "$URL" >/dev/null 2>&1 || true) &
fi

echo "RelayDesk Ubuntu GUI running at $URL"
exec .venv/bin/python gui.py
`;

const SYSTEMD_SERVICE = `[Unit]
Description=RelayDesk Automated YouTube Publisher
After=network-online.target
Wants=network-online.target

[Service]
Type=simple
WorkingDirectory=__WORKDIR__
EnvironmentFile=-__WORKDIR__/secrets/env
ExecStart=__WORKDIR__/.venv/bin/python __WORKDIR__/ytauto.py run
Restart=always
RestartSec=30

[Install]
WantedBy=default.target
`;

const README_MD = `# RelayDesk — Ubuntu Automation Kit

This kit runs your multi-account Google Drive to YouTube publishing queue 24/7 in the background on Ubuntu — even with your browser closed.

Your non-secret account profiles from RelayDesk are already pre-filled in \`accounts.json\`. **No API keys or OAuth tokens are included in this download.**

---

## 1. Quick Start on Ubuntu

\`\`\`bash
sudo apt update && sudo apt install -y python3-venv unzip
mkdir -p ~/relaydesk && unzip ~/Downloads/ytauto-ubuntu-kit.zip -d ~/relaydesk
cd ~/relaydesk
chmod +x install.sh start.sh
./install.sh
./start.sh
\`\`\`

The local control panel opens at \`http://127.0.0.1:8787\`.

---

## 2. Create Your Google Cloud OAuth Client (Desktop App)

1. Go to **console.cloud.google.com** and create a project (or select your existing one).
2. Under **APIs & Services → Library**, enable:
   - **Google Drive API**
   - **YouTube Data API v3**
3. Open **Google Auth Platform** (OAuth consent screen):
   - Set an app name and support email.
   - Choose **External** audience.
   - Under **Data Access**, add scopes:
     - \`https://www.googleapis.com/auth/drive.readonly\`
     - \`https://www.googleapis.com/auth/youtube.upload\`
     - \`https://www.googleapis.com/auth/youtube.readonly\`
   - Under **Audience**, click **Publish app** (*In production*) so your login refresh tokens do not expire after 7 days.
4. Under **Clients**, create an OAuth client with type **Desktop app**.
5. Download the JSON file, rename it to \`client_secret.json\`, and place it in:
   \`secrets/client_secret.json\`

---

## 3. Add Your Free Gemini API Key

1. Visit **aistudio.google.com** and create an API key on a project with **billing disabled** to stay on the free tier.
2. Put it in \`secrets/env\`:
   \`\`\`bash
   echo "GEMINI_API_KEY=your-key-here" > secrets/env
   chmod 600 secrets/env
   \`\`\`
   *(Note: Google may use inputs submitted on the Gemini free tier to improve its products.)*

---

## 4. Recommended Verification Order (Per Account)

\`\`\`bash
.venv/bin/python ytauto.py auth --account ACCOUNT_ID
.venv/bin/python ytauto.py scan --account ACCOUNT_ID
.venv/bin/python ytauto.py dry-run --account ACCOUNT_ID
.venv/bin/python ytauto.py test-upload --account ACCOUNT_ID --file DRIVE_FILE_ID
\`\`\`

Always check the test upload in YouTube Studio before turning an account on.

---

## 5. Run 24/7 in the Background with systemd

Enable your accounts in the GUI (or set \`"enabled": true\` in \`accounts.json\`), then run:

\`\`\`bash
systemctl --user daemon-reload
systemctl --user enable --now ytauto
sudo loginctl enable-linger $USER
\`\`\`

Check logs anytime:

\`\`\`bash
journalctl --user -u ytauto -f
\`\`\`

---

## Safety & Operational Notes

- **Never uploads twice**: SQLite enforces a unique primary key on \`(account_id, drive_file_id)\`.
- **Interrupted uploads**: If a network drop happens after YouTube accepts an upload session, the row is marked \`needs_review\` instead of retried automatically, preventing duplicate uploads.
- **No burst catch-up**: If your Ubuntu machine is asleep during a scheduled slot, that slot is skipped rather than dumping multiple videos at once.
- **Duplicate folders across channels**: Using the same Drive folder on multiple YouTube channels is supported, but publishing identical videos across channels may trigger YouTube spam policies.
- **Free tier limits**: \`gemini-3.5-flash-lite\` supports multimodal video analysis on the free tier, subject to daily rate limits.
- **Privacy setting**: YouTube respects your configured \`privacy\` (\`private\`, \`unlisted\`, or \`public\`). Double-check each account before enabling.
`;

const YTAUTO_PY = `#!/usr/bin/env python3
"""RelayDesk Ubuntu automated Google Drive -> Gemini -> YouTube publisher."""

from __future__ import annotations

import argparse
import datetime as dt
import io
import json
import logging
import os
import re
import sqlite3
import tempfile
import time
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

BASE_DIR = Path(__file__).resolve().parent
SECRETS_DIR = BASE_DIR / "secrets"
DATA_DIR = BASE_DIR / "data"
LOGS_DIR = BASE_DIR / "logs"
DB_PATH = DATA_DIR / "ytauto.db"
ACCOUNTS_PATH = BASE_DIR / "accounts.json"
CLIENT_SECRET_PATH = SECRETS_DIR / "client_secret.json"

SCOPES_DRIVE = ["https://www.googleapis.com/auth/drive.readonly"]
SCOPES_YT = [
    "https://www.googleapis.com/auth/youtube.upload",
    "https://www.googleapis.com/auth/youtube.readonly",
]

GEMINI_MODEL = "gemini-3.5-flash-lite"


def _load_env_file(path: Path) -> None:
    if not path.exists():
        return
    for raw_line in path.read_text(encoding="utf-8").splitlines():
        line = raw_line.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        k, v = line.split("=", 1)
        os.environ.setdefault(k.strip(), v.strip().strip('"').strip("'"))


try:
    from dotenv import load_dotenv
    load_dotenv(SECRETS_DIR / "env")
except ImportError:
    _load_env_file(SECRETS_DIR / "env")

DATA_DIR.mkdir(parents=True, exist_ok=True)
LOGS_DIR.mkdir(parents=True, exist_ok=True)
SECRETS_DIR.mkdir(parents=True, exist_ok=True)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    handlers=[
        logging.FileHandler(LOGS_DIR / "ytauto.log"),
        logging.StreamHandler(),
    ],
)
log = logging.getLogger("relaydesk")


def extract_folder_id(raw: str) -> str:
    raw = (raw or "").strip()
    if re.fullmatch(r"[a-zA-Z0-9_-]{5,128}", raw):
        return raw
    match = re.search(r"/folders/([a-zA-Z0-9_-]{5,128})", raw)
    if match:
        return match.group(1)
    match = re.search(r"[?&]id=([a-zA-Z0-9_-]{5,128})", raw)
    if match:
        return match.group(1)
    raise ValueError(f"Could not extract Drive folder ID from: {raw}")


def distribute_times(count: int, start_hour: int = 0) -> list[str]:
    count = max(1, min(24, int(count)))
    step = (24 * 60) / count
    offset = (start_hour % 24) * 60
    result = []
    for i in range(count):
        m = round((offset + i * step) % (24 * 60)) % (24 * 60)
        result.append(f"{m // 60:02d}:{m % 60:02d}")
    return sorted(set(result))


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH)
    conn.row_factory = sqlite3.Row
    return conn


def init_db() -> None:
    with get_db() as conn:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS queue (
                account_id TEXT NOT NULL,
                drive_file_id TEXT NOT NULL,
                file_name TEXT NOT NULL,
                mime_type TEXT NOT NULL,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'pending',
                title TEXT DEFAULT '',
                description TEXT DEFAULT '',
                caption TEXT DEFAULT '',
                hashtags_json TEXT DEFAULT '[]',
                youtube_video_id TEXT DEFAULT '',
                uploaded_privacy TEXT DEFAULT '',
                slot_key TEXT DEFAULT '',
                retry_count INTEGER NOT NULL DEFAULT 0,
                last_error TEXT DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                PRIMARY KEY (account_id, drive_file_id)
            );
            CREATE TABLE IF NOT EXISTS slots_run (
                account_id TEXT NOT NULL,
                slot_key TEXT NOT NULL,
                ran_at TEXT NOT NULL,
                PRIMARY KEY (account_id, slot_key)
            );
            CREATE TABLE IF NOT EXISTS activity_logs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                account_id TEXT,
                level TEXT NOT NULL,
                action TEXT NOT NULL,
                message TEXT NOT NULL,
                created_at TEXT NOT NULL
            );
            """
        )


def log_event(account_id: str | None, level: str, action: str, message: str) -> None:
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    with get_db() as conn:
        conn.execute(
            "INSERT INTO activity_logs (account_id, level, action, message, created_at) VALUES (?, ?, ?, ?, ?)",
            (account_id, level, action, message[:1000], now),
        )
    getattr(log, level if level in ("info", "warning", "error") else "info")(
        f"[{account_id or 'system'}] {action}: {message}"
    )


def load_accounts() -> list[dict[str, Any]]:
    if not ACCOUNTS_PATH.exists():
        return []
    return json.loads(ACCOUNTS_PATH.read_text(encoding="utf-8"))


def save_accounts(accounts: list[dict[str, Any]]) -> None:
    ACCOUNTS_PATH.write_text(json.dumps(accounts, indent=2), encoding="utf-8")


def find_account(account_id: str) -> dict[str, Any]:
    for acc in load_accounts():
        if acc["id"] == account_id:
            return acc
    raise KeyError(f"Account not found: {account_id}")


def token_path(account_id: str, service: str) -> Path:
    return SECRETS_DIR / f"token_{account_id}_{service}.json"


def load_credentials(account_id: str, service: str, scopes: list[str], interactive: bool = False):
    from google.auth.transport.requests import Request
    from google.oauth2.credentials import Credentials
    from google_auth_oauthlib.flow import InstalledAppFlow

    path = token_path(account_id, service)
    creds = None
    if path.exists():
        creds = Credentials.from_authorized_user_file(str(path), scopes)
    if creds and creds.expired and creds.refresh_token:
        creds.refresh(Request())
        path.write_text(creds.to_json(), encoding="utf-8")
        os.chmod(path, 0o600)
    if not creds or not creds.valid:
        if not interactive:
            raise RuntimeError(
                f"Missing valid {service} token for account '{account_id}'. Run: ytauto.py auth --account {account_id}"
            )
        if not CLIENT_SECRET_PATH.exists():
            raise FileNotFoundError(f"Missing {CLIENT_SECRET_PATH}")
        flow = InstalledAppFlow.from_client_secrets_file(str(CLIENT_SECRET_PATH), scopes)
        creds = flow.run_local_server(port=0, prompt="consent", access_type="offline")
        path.write_text(creds.to_json(), encoding="utf-8")
        os.chmod(path, 0o600)
    return creds


def drive_service(account_id: str):
    from googleapiclient.discovery import build
    return build("drive", "v3", credentials=load_credentials(account_id, "drive", SCOPES_DRIVE))


def youtube_service(account_id: str):
    from googleapiclient.discovery import build
    return build("youtube", "v3", credentials=load_credentials(account_id, "youtube", SCOPES_YT))


def cmd_auth(account_id: str) -> None:
    print(f"Step 1/2: Authorizing Google Drive (read-only) for {account_id}...")
    load_credentials(account_id, "drive", SCOPES_DRIVE, interactive=True)
    print(f"Step 2/2: Authorizing YouTube channel upload for {account_id}...")
    load_credentials(account_id, "youtube", SCOPES_YT, interactive=True)
    log_event(account_id, "info", "auth", "Authorized Drive and YouTube accounts")


def cmd_scan(account_id: str) -> int:
    init_db()
    acc = find_account(account_id)
    folder_id = extract_folder_id(acc["drive_folder_id"])
    service = drive_service(account_id)

    added = 0
    page_token = None
    now = dt.datetime.now(dt.timezone.utc).isoformat()
    while True:
        resp = service.files().list(
            q=f"'{folder_id}' in parents and trashed = false and mimeType contains 'video/'",
            fields="nextPageToken, files(id, name, mimeType, size, createdTime)",
            orderBy="createdTime asc",
            pageSize=100,
            supportsAllDrives=True,
            includeItemsFromAllDrives=True,
            pageToken=page_token,
        ).execute()
        for f in resp.get("files", []):
            with get_db() as conn:
                cur = conn.execute(
                    """
                    INSERT OR IGNORE INTO queue
                      (account_id, drive_file_id, file_name, mime_type, size_bytes, status, created_at, updated_at)
                    VALUES (?, ?, ?, ?, ?, 'pending', ?, ?)
                    """,
                    (
                        account_id,
                        f["id"],
                        f["name"],
                        f.get("mimeType", "video/mp4"),
                        int(f.get("size", 0) or 0),
                        now,
                        now,
                    ),
                )
                if cur.rowcount:
                    added += 1
        page_token = resp.get("nextPageToken")
        if not page_token:
            break

    log_event(account_id, "info", "scan", f"Scanned Drive folder; added {added} new video(s)")
    return added


def download_drive_video(account_id: str, file_id: str, dest_path: Path) -> None:
    from googleapiclient.http import MediaIoBaseDownload

    service = drive_service(account_id)
    request = service.files().get_media(fileId=file_id, supportsAllDrives=True)
    with open(dest_path, "wb") as fh:
        downloader = MediaIoBaseDownload(fh, request, chunksize=8 * 1024 * 1024)
        done = False
        while not done:
            _, done = downloader.next_chunk()


def generate_metadata(video_path: Path, file_name: str, instructions: str = "") -> dict[str, Any]:
    from google import genai
    from google.genai import types

    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("Missing GEMINI_API_KEY in secrets/env")

    client = genai.Client(api_key=api_key)
    uploaded = client.files.upload(file=str(video_path))
    try:
        while getattr(uploaded.state, "name", "") == "PROCESSING":
            time.sleep(3)
            uploaded = client.files.get(name=uploaded.name)
        if getattr(uploaded.state, "name", "") == "FAILED":
            raise RuntimeError("Gemini failed to process video file")

        prompt = (
            f"Analyze the actual visuals and audio of this video (filename: {file_name}). "
            "Return strict JSON with keys: title (<=95 chars), description (SEO-friendly summary + CTA), "
            "caption (1-2 punchy lines), hashtags (array of 5-12 relevant '#tag' strings)."
        )
        if instructions.strip():
            prompt += f" Brand/tone instructions: {instructions.strip()}"

        response = client.models.generate_content(
            model=GEMINI_MODEL,
            contents=[uploaded, prompt],
            config=types.GenerateContentConfig(response_mime_type="application/json"),
        )
        data = json.loads(response.text)
        tags = [t if str(t).startswith("#") else f"#{t}" for t in data.get("hashtags", [])][:15]
        return {
            "title": str(data.get("title", file_name))[:100],
            "description": str(data.get("description", ""))[:4900],
            "caption": str(data.get("caption", ""))[:500],
            "hashtags": tags,
        }
    finally:
        try:
            client.files.delete(name=uploaded.name)
        except Exception:
            pass


def upload_to_youtube(
    account_id: str,
    drive_file_id: str,
    privacy_override: str | None = None,
    slot_key: str = "",
) -> dict[str, Any]:
    from googleapiclient.http import MediaFileUpload

    init_db()
    acc = find_account(account_id)
    with get_db() as conn:
        row = conn.execute(
            "SELECT * FROM queue WHERE account_id = ? AND drive_file_id = ?",
            (account_id, drive_file_id),
        ).fetchone()
    if not row:
        raise ValueError(f"Queue item not found: {drive_file_id}")
    if row["status"] == "uploaded":
        raise RuntimeError(f"Duplicate upload blocked for {drive_file_id}")

    privacy = privacy_override or acc.get("privacy", "private")
    if privacy not in ("private", "unlisted", "public"):
        privacy = "private"

    now = dt.datetime.now(dt.timezone.utc).isoformat()
    with tempfile.TemporaryDirectory() as tmpdir:
        video_path = Path(tmpdir) / "video.mp4"
        download_drive_video(account_id, drive_file_id, video_path)

        title = row["title"]
        description = row["description"]
        caption = row["caption"]
        hashtags = json.loads(row["hashtags_json"] or "[]")

        if not title and acc.get("auto_analyze", True):
            meta = generate_metadata(video_path, row["file_name"], acc.get("ai_instructions", ""))
            title = meta["title"]
            description = meta["description"]
            caption = meta["caption"]
            hashtags = meta["hashtags"]
            with get_db() as conn:
                conn.execute(
                    """
                    UPDATE queue SET title=?, description=?, caption=?, hashtags_json=?, status='ready', updated_at=?
                    WHERE account_id=? AND drive_file_id=?
                    """,
                    (title, description, caption, json.dumps(hashtags), now, account_id, drive_file_id),
                )

        if not title:
            title = Path(row["file_name"]).stem[:100]

        full_description = "\\n\\n".join(
            p for p in [caption.strip(), description.strip(), " ".join(hashtags).strip()] if p
        )[:5000]
        tags = [h.lstrip("#") for h in hashtags if h.strip()][:20]

        with get_db() as conn:
            conn.execute(
                "UPDATE queue SET status='uploading', slot_key=?, updated_at=? WHERE account_id=? AND drive_file_id=?",
                (slot_key, now, account_id, drive_file_id),
            )

        yt = youtube_service(account_id)
        body = {
            "snippet": {
                "title": title[:100],
                "description": full_description,
                "tags": tags,
                "categoryId": str(acc.get("category_id", "22")),
            },
            "status": {
                "privacyStatus": privacy,
                "selfDeclaredMadeForKids": False,
            },
        }
        media = MediaFileUpload(str(video_path), chunksize=8 * 1024 * 1024, resumable=True)
        insert_req = yt.videos().insert(part="snippet,status", body=body, media_body=media)

        started_transfer = False
        try:
            response = None
            while response is None:
                _, response = insert_req.next_chunk()
                started_transfer = True
            video_id = response["id"]
            now_done = dt.datetime.now(dt.timezone.utc).isoformat()
            with get_db() as conn:
                conn.execute(
                    """
                    UPDATE queue
                    SET status='uploaded', youtube_video_id=?, uploaded_privacy=?, last_error='', updated_at=?
                    WHERE account_id=? AND drive_file_id=?
                    """,
                    (video_id, privacy, now_done, account_id, drive_file_id),
                )
            log_event(account_id, "info", "upload", f"Uploaded '{title}' ({privacy}) -> https://youtu.be/{video_id}")
            return {"video_id": video_id, "privacy": privacy, "title": title}
        except Exception as exc:
            err_status = "needs_review" if started_transfer else "failed"
            now_err = dt.datetime.now(dt.timezone.utc).isoformat()
            with get_db() as conn:
                conn.execute(
                    """
                    UPDATE queue
                    SET status=?, retry_count=retry_count+1, last_error=?, updated_at=?
                    WHERE account_id=? AND drive_file_id=?
                    """,
                    (err_status, str(exc)[:1000], now_err, account_id, drive_file_id),
                )
            log_event(account_id, "error", "upload", f"Marked {err_status} for {drive_file_id}: {exc}")
            raise


def run_scheduler_loop() -> None:
    init_db()
    log_event(None, "info", "scheduler", "Background scheduler started")
    while True:
        try:
            for acc in load_accounts():
                if not acc.get("enabled"):
                    continue
                account_id = acc["id"]
                tz_name = acc.get("timezone", "UTC")
                now_local = dt.datetime.now(ZoneInfo(tz_name))
                hhmm = now_local.strftime("%H:%M")
                slot_key = f"{now_local.strftime('%Y-%m-%d')}_{hhmm}"
                if hhmm not in acc.get("publish_times", []):
                    continue

                with get_db() as conn:
                    already = conn.execute(
                        "SELECT 1 FROM slots_run WHERE account_id=? AND slot_key=?",
                        (account_id, slot_key),
                    ).fetchone()
                    if already:
                        continue
                    conn.execute(
                        "INSERT INTO slots_run (account_id, slot_key, ran_at) VALUES (?, ?, ?)",
                        (account_id, slot_key, dt.datetime.now(dt.timezone.utc).isoformat()),
                    )
                    next_item = conn.execute(
                        """
                        SELECT drive_file_id FROM queue
                        WHERE account_id=? AND status IN ('ready', 'pending')
                        ORDER BY created_at ASC LIMIT 1
                        """,
                        (account_id,),
                    ).fetchone()

                if not next_item:
                    log_event(account_id, "warning", "schedule", f"No pending videos for slot {slot_key}")
                    continue

                try:
                    upload_to_youtube(account_id, next_item["drive_file_id"], slot_key=slot_key)
                except Exception as exc:
                    log_event(account_id, "error", "schedule", f"Slot {slot_key} failed: {exc}")
        except Exception as exc:
            log.error(f"Scheduler loop error: {exc}")
        time.sleep(25)


def main() -> None:
    parser = argparse.ArgumentParser(description="RelayDesk Ubuntu YouTube Publisher")
    sub = parser.add_subparsers(dest="command", required=True)
    sub.add_parser("init-db")
    p_auth = sub.add_parser("auth")
    p_auth.add_argument("--account", required=True)
    p_scan = sub.add_parser("scan")
    p_scan.add_argument("--account", required=True)
    p_dry = sub.add_parser("dry-run")
    p_dry.add_argument("--account", required=True)
    p_test = sub.add_parser("test-upload")
    p_test.add_argument("--account", required=True)
    p_test.add_argument("--file", required=True)
    sub.add_parser("run")

    args = parser.parse_args()
    if args.command == "init-db":
        init_db()
        print("Database initialized.")
    elif args.command == "auth":
        cmd_auth(args.account)
    elif args.command == "scan":
        print(f"Added {cmd_scan(args.account)} video(s).")
    elif args.command == "dry-run":
        init_db()
        acc = find_account(args.account)
        with get_db() as conn:
            row = conn.execute(
                "SELECT * FROM queue WHERE account_id=? AND status IN ('pending','ready') ORDER BY created_at ASC LIMIT 1",
                (args.account,),
            ).fetchone()
        if not row:
            print("No pending videos in queue.")
            return
        with tempfile.TemporaryDirectory() as tmpdir:
            vp = Path(tmpdir) / "video.mp4"
            download_drive_video(args.account, row["drive_file_id"], vp)
            meta = generate_metadata(vp, row["file_name"], acc.get("ai_instructions", ""))
            print(json.dumps({"drive_file_id": row["drive_file_id"], **meta}, indent=2))
    elif args.command == "test-upload":
        res = upload_to_youtube(args.account, args.file, privacy_override="private")
        print(json.dumps(res, indent=2))
    elif args.command == "run":
        run_scheduler_loop()


if __name__ == "__main__":
    main()
`;

const GUI_PY = `#!/usr/bin/env python3
"""Minimal local web GUI for RelayDesk Ubuntu kit (binds strictly to 127.0.0.1)."""

from __future__ import annotations

import html
import json
import secrets
import threading
import urllib.parse
from http.server import BaseHTTPRequestHandler, HTTPServer

import ytauto

HOST = "127.0.0.1"
PORT = 8787
CSRF_TOKEN = secrets.token_urlsafe(24)
WORKER_THREAD: threading.Thread | None = None


def render_page(notice: str = "") -> bytes:
    accounts = ytauto.load_accounts()
    with ytauto.get_db() as conn:
        queue_rows = conn.execute(
            "SELECT account_id, drive_file_id, file_name, status, title, youtube_video_id FROM queue ORDER BY updated_at DESC LIMIT 50"
        ).fetchall()

    acc_html = ""
    for a in accounts:
        status_label = "Running" if a.get("enabled") else "Paused"
        times = ", ".join(a.get("publish_times", []))
        acc_html += f"""
        <tr>
          <td><strong>{html.escape(a['name'])}</strong><br><small>{html.escape(a['id'])}</small></td>
          <td><code>{html.escape(a['drive_folder_id'])}</code></td>
          <td>{html.escape(a.get('privacy', 'private'))}</td>
          <td>{html.escape(a.get('timezone', 'UTC'))} ({html.escape(times)})</td>
          <td>{status_label}</td>
          <td>
            <form method="post" action="/toggle" style="display:inline">
              <input type="hidden" name="csrf" value="{CSRF_TOKEN}">
              <input type="hidden" name="id" value="{html.escape(a['id'])}">
              <button type="submit">{'Stop' if a.get('enabled') else 'Start'}</button>
            </form>
            <form method="post" action="/scan" style="display:inline">
              <input type="hidden" name="csrf" value="{CSRF_TOKEN}">
              <input type="hidden" name="id" value="{html.escape(a['id'])}">
              <button type="submit">Scan</button>
            </form>
          </td>
        </tr>"""

    q_html = ""
    for q in queue_rows:
        yt_link = (
            f'<a href="https://youtu.be/{html.escape(q["youtube_video_id"])}" target="_blank">Open</a>'
            if q["youtube_video_id"]
            else "—"
        )
        q_html += f"""
        <tr>
          <td>{html.escape(q['account_id'])}</td>
          <td>{html.escape(q['title'] or q['file_name'])}</td>
          <td>{html.escape(q['status'])}</td>
          <td>{yt_link}</td>
        </tr>"""

    banner = f'<p class="notice">{html.escape(notice)}</p>' if notice else ""
    body = f"""<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <title>RelayDesk Ubuntu Control Panel</title>
  <style>
    body {{ font-family: system-ui, sans-serif; background: #fbf9f5; color: #1c1917; max-width: 1040px; margin: 40px auto; padding: 0 24px; }}
    h1 {{ font-family: Georgia, serif; font-weight: 500; }}
    table {{ width: 100%; border-collapse: collapse; margin: 16px 0 32px; background: #fff; border: 1px solid #e7e3dc; }}
    th, td {{ text-align: left; padding: 10px 12px; border-bottom: 1px solid #e7e3dc; font-size: 14px; }}
    button {{ background: #1c1917; color: #fff; border: 0; border-radius: 5px; padding: 6px 12px; cursor: pointer; margin-right: 4px; }}
    input, select {{ padding: 6px 8px; border: 1px solid #d6d0c6; border-radius: 4px; }}
    .notice {{ background: #f4f1ec; border: 1px solid #d6d0c6; padding: 10px 14px; }}
  </style>
</head>
<body>
  <h1>RelayDesk — Ubuntu Control Panel</h1>
  <p>Accounts run on schedule while this service or <code>systemctl --user enable --now ytauto</code> stays active.</p>
  {banner}
  <h2>Accounts</h2>
  <table>
    <tr><th>Channel</th><th>Drive Folder ID</th><th>Privacy</th><th>Schedule</th><th>State</th><th>Actions</th></tr>
    {acc_html or '<tr><td colspan="6">No accounts yet.</td></tr>'}
  </table>
  <h2>Add Account</h2>
  <form method="post" action="/add">
    <input type="hidden" name="csrf" value="{CSRF_TOKEN}">
    <input name="name" placeholder="Channel name" required>
    <input name="folder" placeholder="Drive folder link or ID" required>
    <input name="timezone" value="Asia/Kolkata" required>
    <input name="times" value="00:00,04:00,08:00,12:00,16:00,20:00" required>
    <select name="privacy"><option value="private">Private</option><option value="unlisted">Unlisted</option><option value="public">Public</option></select>
    <button type="submit">Add account</button>
  </form>
  <h2>Queue</h2>
  <table>
    <tr><th>Account</th><th>Video</th><th>Status</th><th>YouTube</th></tr>
    {q_html or '<tr><td colspan="4">Queue empty.</td></tr>'}
  </table>
</body>
</html>"""
    return body.encode("utf-8")


class Handler(BaseHTTPRequestHandler):
    def _send_html(self, content: bytes, status: int = 200) -> None:
        self.send_response(status)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.end_headers()
        self.wfile.write(content)

    def do_GET(self) -> None:
        self._send_html(render_page())

    def do_POST(self) -> None:
        length = int(self.headers.get("Content-Length", "0"))
        raw = self.rfile.read(length).decode("utf-8")
        form = urllib.parse.parse_qs(raw)
        if form.get("csrf", [""])[0] != CSRF_TOKEN:
            self._send_html(render_page("Invalid CSRF token."), 403)
            return

        if self.path == "/toggle":
            acc_id = form.get("id", [""])[0]
            accounts = ytauto.load_accounts()
            for a in accounts:
                if a["id"] == acc_id:
                    a["enabled"] = not a.get("enabled", False)
            ytauto.save_accounts(accounts)
            self._send_html(render_page(f"Toggled account {acc_id}."))
        elif self.path == "/scan":
            acc_id = form.get("id", [""])[0]
            try:
                added = ytauto.cmd_scan(acc_id)
                self._send_html(render_page(f"Scanned {acc_id}: added {added} new video(s)."))
            except Exception as exc:
                self._send_html(render_page(f"Scan error: {exc}"), 500)
        elif self.path == "/add":
            name = form.get("name", [""])[0].strip()
            folder = form.get("folder", [""])[0].strip()
            tz = form.get("timezone", ["UTC"])[0].strip()
            times = [t.strip() for t in form.get("times", [""])[0].split(",") if t.strip()]
            privacy = form.get("privacy", ["private"])[0]
            try:
                folder_id = ytauto.extract_folder_id(folder)
                slug = "".join(c if c.isalnum() else "-" for c in name.lower()).strip("-")[:32] or "acct"
                accounts = ytauto.load_accounts()
                accounts.append({
                    "id": f"{slug}-{secrets.token_hex(2)}",
                    "name": name,
                    "drive_folder_id": folder_id,
                    "privacy": privacy if privacy in ("private", "unlisted", "public") else "private",
                    "videos_per_day": len(times) or 6,
                    "timezone": tz,
                    "publish_times": times or ytauto.distribute_times(6),
                    "ai_instructions": "",
                    "category_id": "22",
                    "default_language": "en",
                    "auto_analyze": True,
                    "max_retries": 3,
                    "enabled": False,
                })
                ytauto.save_accounts(accounts)
                self._send_html(render_page(f"Added account '{name}'."))
            except Exception as exc:
                self._send_html(render_page(f"Error adding account: {exc}"), 400)
        else:
            self._send_html(render_page("Unknown endpoint."), 404)


def main() -> None:
    global WORKER_THREAD
    ytauto.init_db()
    WORKER_THREAD = threading.Thread(target=ytauto.run_scheduler_loop, daemon=True)
    WORKER_THREAD.start()
    server = HTTPServer((HOST, PORT), Handler)
    server.serve_forever()


if __name__ == "__main__":
    main()
`;

const TEST_PY = `import unittest
import ytauto


class TestYtAuto(unittest.TestCase):
    def test_extract_folder_id_url(self):
        url = "https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp?usp=sharing"
        self.assertEqual(ytauto.extract_folder_id(url), "1AbCdEfGhIjKlMnOp")

    def test_extract_folder_id_raw(self):
        self.assertEqual(ytauto.extract_folder_id("1AbCdEfGhIjKlMnOp"), "1AbCdEfGhIjKlMnOp")

    def test_distribute_times_six(self):
        slots = ytauto.distribute_times(6, 0)
        self.assertEqual(slots, ["00:00", "04:00", "08:00", "12:00", "16:00", "20:00"])


if __name__ == "__main__":
    unittest.main()
`;

export async function buildUbuntuKitZip(accounts: ExportAccountConfig[]): Promise<Buffer> {
  const zip = new JSZip();
  const safeAccounts = safeAccountsPayload(accounts);

  zip.file('README.md', README_MD);
  zip.file('requirements.txt', REQUIREMENTS_TXT);
  zip.file('.gitignore', GITIGNORE);
  zip.file('install.sh', INSTALL_SH, { unixPermissions: '755' });
  zip.file('start.sh', START_SH, { unixPermissions: '755' });
  zip.file('ytauto.py', YTAUTO_PY, { unixPermissions: '755' });
  zip.file('gui.py', GUI_PY, { unixPermissions: '755' });
  zip.file('systemd/ytauto.service', SYSTEMD_SERVICE);
  zip.file('tests/test_ytauto.py', TEST_PY);
  zip.file('accounts.json', JSON.stringify(safeAccounts, null, 2) + '\n');
  zip.file('secrets/.gitkeep', '');
  zip.file('data/.gitkeep', '');
  zip.file('logs/.gitkeep', '');

  return zip.generateAsync({ type: 'nodebuffer', platform: 'UNIX' });
}
