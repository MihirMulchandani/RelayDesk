import { GoogleSignInButton } from './GoogleSignInButton';

interface SignedOutLandingProps {
  onSignIn: () => void;
  isSigningIn: boolean;
  notice: string | null;
}

export function SignedOutLanding({
  onSignIn,
  isSigningIn,
  notice,
}: SignedOutLandingProps) {
  return (
    <div className="min-h-screen bg-[#FBF9F5] flex flex-col">
      <header className="w-full max-w-6xl mx-auto px-6 md:px-10 py-6 flex items-center justify-between gap-8 border-b border-[#E7E3DC]">
        <span className="font-serif text-xl font-semibold tracking-tight text-[#1C1917] whitespace-nowrap shrink-0">
          RelayDesk
        </span>
        <span className="text-xs text-[#78716C] whitespace-nowrap shrink-0 hidden sm:inline">
          Drive to YouTube Publishing Studio
        </span>
      </header>

      <main className="flex-1 w-full max-w-6xl mx-auto px-6 md:px-10 py-16 md:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 lg:gap-16 items-start">
        <section className="lg:col-span-7">
          <p className="text-xs text-[#78716C] mb-4">
            Google Drive · Gemini Metadata · YouTube Data API
          </p>
          <h1 className="font-serif text-4xl md:text-5xl font-medium tracking-tight text-[#1C1917] leading-[1.12] mb-6 max-w-xl">
            Quiet, dependable video publishing across every channel.
          </h1>
          <p className="text-base text-[#57534E] leading-relaxed max-w-xl mb-10">
            Connect Google Drive and YouTube to scan existing video folders, draft
            accurate titles, descriptions, captions, and SEO hashtags from the actual
            video content, and publish on configurable daily schedules. Take the
            same setup offline anytime with the downloadable Ubuntu automation kit.
          </p>

          <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-6">
            <GoogleSignInButton
              onClick={onSignIn}
              disabled={isSigningIn}
              label={isSigningIn ? 'Connecting Google account…' : 'Sign in with Google'}
            />
          </div>

          {notice && (
            <p className="text-sm text-[#991B1B] mt-3 max-w-md" role="alert">
              {notice}
            </p>
          )}

          <p className="text-xs text-[#78716C] leading-relaxed max-w-lg mt-6">
            With your permission, RelayDesk reads video files from Google Drive folders
            you select, views your YouTube channel summary, and uploads videos only
            with your configured privacy setting. OAuth tokens stay strictly in memory
            during your session.
          </p>
        </section>

        <aside className="lg:col-span-5 bg-white border border-[#E7E3DC] p-8">
          <h2 className="font-serif text-xl font-medium text-[#1C1917] mb-6">
            What connecting unlocks
          </h2>
          <dl className="divide-y divide-[#E7E3DC] text-sm">
            <div className="py-4 first:pt-0">
              <dt className="font-medium text-[#1C1917] mb-1">
                01. Multi-account folder queues
              </dt>
              <dd className="text-[#57534E] leading-relaxed">
                Link multiple YouTube channels and Drive folders in one workspace with
                deterministic duplicate protection per account.
              </dd>
            </div>
            <div className="py-4">
              <dt className="font-medium text-[#1C1917] mb-1">
                02. Real video content analysis
              </dt>
              <dd className="text-[#57534E] leading-relaxed">
                Inspect frames and audio through free-tier Gemini to write titles,
                descriptions, captions, and hashtags that match each clip.
              </dd>
            </div>
            <div className="py-4">
              <dt className="font-medium text-[#1C1917] mb-1">
                03. Flexible daily publishing schedules
              </dt>
              <dd className="text-[#57534E] leading-relaxed">
                Set your own daily count, exact publishing timestamps, timezone, and
                privacy setting (Private, Unlisted, or Public) per channel.
              </dd>
            </div>
            <div className="py-4 last:pb-0">
              <dt className="font-medium text-[#1C1917] mb-1">
                04. Exportable Ubuntu background kit
              </dt>
              <dd className="text-[#57534E] leading-relaxed">
                Download a ready-to-run Python, SQLite, systemd, and local GUI archive
                pre-filled with your non-secret schedules for 24/7 automation.
              </dd>
            </div>
          </dl>
        </aside>
      </main>
    </div>
  );
}
