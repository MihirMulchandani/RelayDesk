import { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import type { Account } from '../types';
import { downloadUbuntuExportKit } from '../lib/api';

interface UbuntuKitViewProps {
  accounts: Account[];
}

const INSTALL_CMD =
  'sudo apt update && sudo apt install -y python3-venv unzip && mkdir -p ~/relaydesk && unzip ~/Downloads/ytauto-ubuntu-kit.zip -d ~/relaydesk && cd ~/relaydesk && chmod +x install.sh start.sh && ./install.sh && ./start.sh';

const SYSTEMD_CMD =
  'systemctl --user daemon-reload && systemctl --user enable --now ytauto && sudo loginctl enable-linger $USER';

const LOGS_CMD = 'journalctl --user -u ytauto -f';

export function UbuntuKitView({ accounts }: UbuntuKitViewProps) {
  const [downloading, setDownloading] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleDownload = async () => {
    setDownloading(true);
    setError(null);
    try {
      await downloadUbuntuExportKit(accounts);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloading(false);
    }
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1800);
    } catch {
      // Clipboard unavailable
    }
  };

  return (
    <div className="space-y-10 max-w-4xl">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-6 border-b border-[#E7E3DC]">
        <div>
          <h2 className="font-serif text-3xl font-medium text-[#1C1917] mb-2">
            Ubuntu 24/7 automation kit
          </h2>
          <p className="text-sm text-[#57534E] leading-relaxed max-w-2xl">
            Run your multi-account schedules continuously in the background on Ubuntu — even
            when your browser is closed. This download bundles Python, SQLite duplicate
            tracking, Gemini free-tier video analysis, a local web GUI, and a systemd service
            pre-filled with your non-secret account profiles.
          </p>
        </div>
        <button
          type="button"
          onClick={handleDownload}
          disabled={downloading}
          className="inline-flex items-center gap-2 px-5 py-2.5 text-sm font-medium bg-[#1C1917] text-[#FBF9F5] rounded-md hover:bg-[#292524] transition-colors whitespace-nowrap shrink-0 disabled:opacity-60"
        >
          <Download className="w-4 h-4" />
          {downloading ? 'Preparing archive…' : 'Download Ubuntu kit (.zip)'}
        </button>
      </div>

      {error && (
        <p className="text-sm text-[#991B1B]" role="alert">
          {error}
        </p>
      )}

      <section className="bg-white border border-[#E7E3DC] p-6">
        <h3 className="font-serif text-lg font-medium text-[#1C1917] mb-4">
          Included profiles ({accounts.length})
        </h3>
        {accounts.length === 0 ? (
          <p className="text-sm text-[#57534E]">
            No accounts configured yet. The kit still downloads ready to use — you can add
            accounts directly inside its local web GUI.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b border-[#E7E3DC] text-left text-xs text-[#78716C]">
                  <th className="py-2 pr-4 font-medium">Account</th>
                  <th className="py-2 pr-4 font-medium">Drive folder ID</th>
                  <th className="py-2 pr-4 font-medium">Schedule</th>
                  <th className="py-2 font-medium">Privacy</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E7E3DC]">
                {accounts.map((acc) => (
                  <tr key={acc.id}>
                    <td className="py-3 pr-4 font-medium text-[#1C1917]">{acc.name}</td>
                    <td className="py-3 pr-4 font-mono text-xs text-[#57534E]">
                      {acc.driveFolderId}
                    </td>
                    <td className="py-3 pr-4 text-xs font-mono tabular-nums text-[#57534E]">
                      {acc.publishTimes.length}/day · {acc.timezone}
                    </td>
                    <td className="py-3 text-xs capitalize text-[#57534E]">{acc.privacy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-[#78716C] mt-4">
          No API keys, passwords, or OAuth tokens are ever included in the ZIP archive. All
          exported accounts start paused until you verify a test upload on Ubuntu.
        </p>
      </section>

      <section className="space-y-6">
        <h3 className="font-serif text-xl font-medium text-[#1C1917]">
          Setup guide
        </h3>

        <div className="divide-y divide-[#E7E3DC] border-t border-b border-[#E7E3DC]">
          <div className="py-5 space-y-3">
            <h4 className="text-sm font-medium text-[#1C1917]">
              01. Unzip, install, and launch the local GUI
            </h4>
            <div className="flex items-start justify-between gap-3 bg-white border border-[#E7E3DC] p-3.5">
              <code className="text-xs font-mono text-[#1C1917] break-all leading-relaxed">
                {INSTALL_CMD}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('install', INSTALL_CMD)}
                aria-label="Copy install command"
                className="p-1.5 text-[#78716C] hover:text-[#1C1917] shrink-0"
              >
                {copiedId === 'install' ? <Check className="w-4 h-4 text-[#14532D]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>

          <div className="py-5 space-y-2">
            <h4 className="text-sm font-medium text-[#1C1917]">
              02. Create your Google Cloud OAuth Desktop client
            </h4>
            <ol className="text-sm text-[#57534E] space-y-1.5 list-decimal list-inside leading-relaxed">
              <li>Open <span className="font-mono text-xs text-[#1C1917]">console.cloud.google.com</span> and enable <strong>Google Drive API</strong> and <strong>YouTube Data API v3</strong>.</li>
              <li>In <strong>Google Auth Platform</strong>, fill in your app name, choose <strong>External</strong>, and add scopes <span className="font-mono text-xs">drive.readonly</span>, <span className="font-mono text-xs">youtube.upload</span>, and <span className="font-mono text-xs">youtube.readonly</span>.</li>
              <li>Set publishing status to <strong>In production</strong> so your login refresh tokens do not expire after 7 days.</li>
              <li>Create a <strong>Desktop app</strong> client, download the JSON, and save it as <span className="font-mono text-xs text-[#1C1917]">secrets/client_secret.json</span>.</li>
            </ol>
          </div>

          <div className="py-5 space-y-2">
            <h4 className="text-sm font-medium text-[#1C1917]">
              03. Add your free Gemini API key
            </h4>
            <p className="text-sm text-[#57534E] leading-relaxed">
              Create a key in Google AI Studio with billing kept off to stay on the free tier
              (<span className="font-mono text-xs text-[#1C1917]">gemini-3.5-flash-lite</span>), then save{' '}
              <span className="font-mono text-xs text-[#1C1917]">GEMINI_API_KEY=your-key</span> inside{' '}
              <span className="font-mono text-xs text-[#1C1917]">secrets/env</span>.
              Note that free-tier submissions may be used by Google to improve its products.
            </p>
          </div>

          <div className="py-5 space-y-3">
            <h4 className="text-sm font-medium text-[#1C1917]">
              04. Run unattended with systemd
            </h4>
            <div className="flex items-start justify-between gap-3 bg-white border border-[#E7E3DC] p-3.5">
              <code className="text-xs font-mono text-[#1C1917] break-all leading-relaxed">
                {SYSTEMD_CMD}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('systemd', SYSTEMD_CMD)}
                aria-label="Copy systemd command"
                className="p-1.5 text-[#78716C] hover:text-[#1C1917] shrink-0"
              >
                {copiedId === 'systemd' ? <Check className="w-4 h-4 text-[#14532D]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
            <div className="flex items-start justify-between gap-3 bg-white border border-[#E7E3DC] p-3.5">
              <code className="text-xs font-mono text-[#1C1917] break-all leading-relaxed">
                {LOGS_CMD}
              </code>
              <button
                type="button"
                onClick={() => handleCopy('logs', LOGS_CMD)}
                aria-label="Copy logs command"
                className="p-1.5 text-[#78716C] hover:text-[#1C1917] shrink-0"
              >
                {copiedId === 'logs' ? <Check className="w-4 h-4 text-[#14532D]" /> : <Copy className="w-4 h-4" />}
              </button>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
