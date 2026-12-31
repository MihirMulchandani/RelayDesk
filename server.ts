import dotenv from 'dotenv';
import express, { type Request, type Response } from 'express';
import { GoogleGenAI } from '@google/genai';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createServer as createViteServer } from 'vite';
import { buildUbuntuKitZip, type ExportAccountConfig } from './server/ubuntuKit.ts';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const INLINE_VIDEO_LIMIT_BYTES = 16 * 1024 * 1024; // 16 MB inline threshold
const MAX_DOWNLOAD_BYTES = 250 * 1024 * 1024; // 250 MB safety cap for AI analysis
const GEMINI_FREE_VIDEO_MODEL = 'gemini-3.5-flash-lite';

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function getBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice(7).trim();
  return token.length > 10 ? token : null;
}

function isValidDriveId(id: unknown): id is string {
  return typeof id === 'string' && /^[a-zA-Z0-9_-]{5,128}$/.test(id);
}

function sanitizeHashtags(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const cleaned = raw
    .map((item) => String(item || '').trim())
    .filter(Boolean)
    .map((tag) => (tag.startsWith('#') ? tag : `#${tag}`))
    .map((tag) => tag.replace(/\s+/g, ''))
    .filter((tag) => tag.length > 1 && tag.length <= 40);
  return Array.from(new Set(cleaned)).slice(0, 15);
}

async function downloadDriveFileToDisk(
  accessToken: string,
  driveFileId: string,
  destPath: string
): Promise<number> {
  const url = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
    driveFileId
  )}?alt=media&supportsAllDrives=true`;

  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => '');
    const statusErr = new Error(
      `Drive download failed (${response.status}): ${errText.slice(0, 200)}`
    ) as Error & { statusCode?: number };
    statusErr.statusCode = response.status;
    throw statusErr;
  }

  if (!response.body) {
    throw new Error('Drive returned an empty response body.');
  }

  const contentLength = Number(response.headers.get('content-length') || 0);
  if (contentLength > MAX_DOWNLOAD_BYTES) {
    throw new Error(
      `Video is ${Math.round(contentLength / (1024 * 1024))} MB, which exceeds the 250 MB web analysis limit. Use the Ubuntu kit for huge files.`
    );
  }

  const writeStream = fs.createWriteStream(destPath);
  let bytesRead = 0;
  const nodeStream = Readable.fromWeb(response.body as import('node:stream/web').ReadableStream);

  nodeStream.on('data', (chunk: Buffer) => {
    bytesRead += chunk.length;
    if (bytesRead > MAX_DOWNLOAD_BYTES) {
      nodeStream.destroy(new Error('Video exceeded the 250 MB web analysis limit.'));
    }
  });

  await pipeline(nodeStream, writeStream);
  return bytesRead;
}

const app = express();
app.use(express.json({ limit: '2mb' }));

app.get('/api/health', (_req: Request, res: Response) => {
  res.json({ ok: true });
});

app.get('/api/youtube/channel', async (req: Request, res: Response) => {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Google OAuth access token.' });
    return;
  }

  try {
    const ytRes = await fetch(
      'https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true',
      {
        headers: { Authorization: `Bearer ${token}` },
      }
    );

    const data = await ytRes.json();
    if (!ytRes.ok) {
      res.status(ytRes.status).json({
        error: data?.error?.message || `YouTube API returned ${ytRes.status}`,
      });
      return;
    }

    const item = data?.items?.[0];
    if (!item) {
      res.json({ channel: null });
      return;
    }

    res.json({
      channel: {
        id: item.id,
        title: item.snippet?.title || 'YouTube Channel',
        customUrl: item.snippet?.customUrl || '',
        thumbnailUrl: item.snippet?.thumbnails?.default?.url || '',
        subscriberCount: item.statistics?.subscriberCount || '0',
        videoCount: item.statistics?.videoCount || '0',
      },
    });
  } catch (err) {
    console.error('YouTube channel lookup failed:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Failed to load YouTube channel.' });
  }
});

app.post('/api/drive/scan', async (req: Request, res: Response) => {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Google OAuth access token.' });
    return;
  }

  const { folderId } = req.body ?? {};
  if (!isValidDriveId(folderId)) {
    res.status(400).json({ error: 'Invalid Google Drive folder ID.' });
    return;
  }

  try {
    // Verify folder exists and fetch its human-readable name
    const folderMetaRes = await fetch(
      `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
        folderId
      )}?fields=id,name,mimeType&supportsAllDrives=true`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    const folderMeta = await folderMetaRes.json();
    if (!folderMetaRes.ok) {
      res.status(folderMetaRes.status).json({
        error:
          folderMeta?.error?.message ||
          'Unable to access this Drive folder. Confirm the folder link and account permissions.',
      });
      return;
    }

    const files: Array<{
      id: string;
      name: string;
      mimeType: string;
      sizeBytes: number;
      durationMillis?: number;
      thumbnailLink?: string;
      createdTime?: string;
    }> = [];

    let pageToken = '';
    do {
      const q = `'${folderId}' in parents and trashed = false and mimeType contains 'video/'`;
      const params = new URLSearchParams({
        q,
        fields:
          'nextPageToken,files(id,name,mimeType,size,createdTime,thumbnailLink,videoMediaMetadata(durationMillis))',
        orderBy: 'createdTime asc',
        pageSize: '100',
        supportsAllDrives: 'true',
        includeItemsFromAllDrives: 'true',
      });
      if (pageToken) params.set('pageToken', pageToken);

      const listRes = await fetch(`https://www.googleapis.com/drive/v3/files?${params.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      const listData = await listRes.json();
      if (!listRes.ok) {
        res.status(listRes.status).json({
          error: listData?.error?.message || 'Failed to list files from Google Drive folder.',
        });
        return;
      }

      for (const f of listData.files || []) {
        if (!isValidDriveId(f.id)) continue;
        files.push({
          id: f.id,
          name: String(f.name || 'Untitled video').slice(0, 300),
          mimeType: String(f.mimeType || 'video/mp4').slice(0, 120),
          sizeBytes: Number(f.size || 0),
          durationMillis: f.videoMediaMetadata?.durationMillis
            ? Number(f.videoMediaMetadata.durationMillis)
            : undefined,
          thumbnailLink: f.thumbnailLink ? String(f.thumbnailLink).slice(0, 1000) : undefined,
          createdTime: f.createdTime ? String(f.createdTime).slice(0, 64) : undefined,
        });
      }

      pageToken = listData.nextPageToken || '';
    } while (pageToken && files.length < 500);

    res.json({
      folderName: folderMeta?.name || folderId,
      files,
    });
  } catch (err) {
    console.error('Drive scan error:', err);
    res.status(500).json({ error: err instanceof Error ? err.message : 'Drive folder scan failed.' });
  }
});

app.post('/api/ai/analyze-video', async (req: Request, res: Response) => {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Google OAuth access token.' });
    return;
  }

  const { driveFileId, fileName, mimeType, sizeBytes, accountName, aiInstructions } = req.body ?? {};
  if (!isValidDriveId(driveFileId)) {
    res.status(400).json({ error: 'Invalid Drive file ID.' });
    return;
  }

  const safeFileName = String(fileName || 'video.mp4').slice(0, 300);
  const safeMimeType = String(mimeType || 'video/mp4').startsWith('video/')
    ? String(mimeType)
    : 'video/mp4';
  const safeSize = Number(sizeBytes || 0);
  const safeInstructions = String(aiInstructions || '').slice(0, 1000);
  const safeAccountName = String(accountName || '').slice(0, 80);

  let tmpDir = '';
  let uploadedFileName: string | null = null;
  let ai: GoogleGenAI | null = null;

  try {
    ai = getGeminiClient();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'relaydesk-'));
    const localVideoPath = path.join(tmpDir, 'source.mp4');

    const promptText = [
      `Analyze the actual visual frames and audio of this video file ("${safeFileName}").`,
      safeAccountName ? `Target YouTube channel: ${safeAccountName}.` : '',
      safeInstructions ? `Channel style & tone guidance: ${safeInstructions}` : '',
      'Generate metadata that accurately reflects what happens and is spoken in the video:',
      '- title: Engaging, accurate YouTube title (max 95 characters, no clickbait lies, no quotes).',
      '- description: Clear, SEO-relevant description (2-3 short paragraphs with a concise viewer call to action).',
      '- caption: Short punchy hook caption (1-2 sentences, max 240 chars).',
      '- hashtags: 5 to 12 specific SEO hashtags (each starting with #).',
      '- analysisSummary: One concise sentence describing what you saw and heard in the video.',
    ]
      .filter(Boolean)
      .join('\n');

    const responseSchema = {
      type: 'object',
      properties: {
        title: { type: 'string' },
        description: { type: 'string' },
        caption: { type: 'string' },
        hashtags: {
          type: 'array',
          items: { type: 'string' },
        },
        analysisSummary: { type: 'string' },
      },
      required: ['title', 'description', 'caption', 'hashtags', 'analysisSummary'],
    };

    let interaction;
    let analysisMode: 'inline_video' | 'files_api_video' = 'inline_video';

    if (safeSize > 0 && safeSize <= INLINE_VIDEO_LIMIT_BYTES) {
      const actualBytes = await downloadDriveFileToDisk(token, driveFileId, localVideoPath);
      if (actualBytes <= INLINE_VIDEO_LIMIT_BYTES) {
        const videoBase64 = fs.readFileSync(localVideoPath).toString('base64');
        interaction = await ai.interactions.create({
          model: GEMINI_FREE_VIDEO_MODEL,
          system_instruction:
            'You are a YouTube metadata editor. Base every claim strictly on the video visuals and audio you observe. Never fabricate events not present in the video.',
          input: [
            {
              type: 'video',
              mime_type: safeMimeType,
              data: videoBase64,
            },
            {
              type: 'text',
              text: promptText,
            },
          ],
          response_format: {
            type: 'text',
            mime_type: 'application/json',
            schema: responseSchema,
          },
          store: false,
        });
      }
    }

    if (!interaction) {
      analysisMode = 'files_api_video';
      if (!fs.existsSync(localVideoPath)) {
        await downloadDriveFileToDisk(token, driveFileId, localVideoPath);
      }
      let uploaded = await ai.files.upload({
        file: localVideoPath,
        config: { mimeType: safeMimeType },
      });
      uploadedFileName = uploaded.name || null;

      let waitAttempts = 0;
      while (uploaded.state === 'PROCESSING' && waitAttempts < 30) {
        await new Promise((r) => setTimeout(r, 2500));
        if (!uploaded.name) break;
        uploaded = await ai.files.get({ name: uploaded.name });
        waitAttempts++;
      }

      if (uploaded.state !== 'ACTIVE' || !uploaded.uri) {
        throw new Error('Gemini video processing timed out or failed for this file.');
      }

      interaction = await ai.interactions.create({
        model: GEMINI_FREE_VIDEO_MODEL,
        system_instruction:
          'You are a YouTube metadata editor. Base every claim strictly on the video visuals and audio you observe. Never fabricate events not present in the video.',
        input: [
          {
            type: 'video',
            uri: uploaded.uri,
            mime_type: uploaded.mimeType || safeMimeType,
          },
          {
            type: 'text',
            text: promptText,
          },
        ],
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: responseSchema,
        },
        store: false,
      });
    }

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      throw new Error('Gemini returned an empty metadata response.');
    }

    const parsed = JSON.parse(rawText);
    res.json({
      title: String(parsed.title || safeFileName).trim().slice(0, 100),
      description: String(parsed.description || '').trim().slice(0, 5000),
      caption: String(parsed.caption || '').trim().slice(0, 500),
      hashtags: sanitizeHashtags(parsed.hashtags),
      analysisSummary: String(parsed.analysisSummary || '').trim().slice(0, 1000),
      analysisMode,
    });
  } catch (err: unknown) {
    console.error('AI video analysis error:', err);
    const status = (err as { statusCode?: number; status?: number })?.statusCode ||
      (err as { status?: number })?.status ||
      500;
    const message = err instanceof Error ? err.message : 'Video analysis failed.';
    res.status(status >= 400 && status < 600 ? status : 500).json({ error: message });
  } finally {
    if (ai && uploadedFileName) {
      ai.files.delete({ name: uploadedFileName }).catch(() => {});
    }
    if (tmpDir) {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  }
});

app.post('/api/youtube/upload', async (req: Request, res: Response) => {
  const token = getBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Missing Google OAuth access token.' });
    return;
  }

  const {
    driveFileId,
    mimeType,
    sizeBytes,
    title,
    description,
    caption,
    hashtags,
    privacy,
    categoryId,
    defaultLanguage,
  } = req.body ?? {};

  if (!isValidDriveId(driveFileId)) {
    res.status(400).json({ error: 'Invalid Drive file ID.' });
    return;
  }

  if (!['private', 'unlisted', 'public'].includes(privacy)) {
    res.status(400).json({ error: 'Invalid YouTube privacy setting.' });
    return;
  }

  const safeTitle = String(title || '').trim().slice(0, 100);
  if (!safeTitle) {
    res.status(400).json({ error: 'A YouTube video title is required before uploading.' });
    return;
  }

  const cleanHashtags = sanitizeHashtags(hashtags);
  const tagList = cleanHashtags.map((t) => t.replace(/^#/, '')).slice(0, 20);
  const fullDescription = [
    String(caption || '').trim(),
    String(description || '').trim(),
    cleanHashtags.join(' '),
  ]
    .filter(Boolean)
    .join('\n\n')
    .slice(0, 5000);

  const safeMimeType = String(mimeType || 'video/mp4').startsWith('video/')
    ? String(mimeType)
    : 'video/mp4';

  let uploadInitiated = false;

  try {
    // Step 1: Fetch Drive stream so we know Content-Length accurately
    const driveUrl = `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(
      driveFileId
    )}?alt=media&supportsAllDrives=true`;
    const driveRes = await fetch(driveUrl, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!driveRes.ok || !driveRes.body) {
      const errText = await driveRes.text().catch(() => '');
      res.status(driveRes.status || 502).json({
        error: `Failed to stream video from Drive (${driveRes.status}): ${errText.slice(0, 180)}`,
        needsReview: false,
      });
      return;
    }

    const totalLength = Number(driveRes.headers.get('content-length') || sizeBytes || 0);

    // Step 2: Initiate YouTube Data API v3 resumable upload session
    const initHeaders: Record<string, string> = {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': safeMimeType,
    };
    if (totalLength > 0) {
      initHeaders['X-Upload-Content-Length'] = String(totalLength);
    }

    const initRes = await fetch(
      'https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status',
      {
        method: 'POST',
        headers: initHeaders,
        body: JSON.stringify({
          snippet: {
            title: safeTitle,
            description: fullDescription,
            tags: tagList,
            categoryId: String(categoryId || '22').replace(/\D/g, '') || '22',
            ...(defaultLanguage ? { defaultLanguage: String(defaultLanguage).slice(0, 16) } : {}),
          },
          status: {
            privacyStatus: privacy,
            selfDeclaredMadeForKids: false,
          },
        }),
      }
    );

    if (!initRes.ok) {
      const initErr = await initRes.json().catch(() => ({}));
      res.status(initRes.status).json({
        error: initErr?.error?.message || `YouTube upload init failed (${initRes.status}).`,
        needsReview: false,
      });
      return;
    }

    const uploadUrl = initRes.headers.get('location');
    if (!uploadUrl) {
      res.status(502).json({
        error: 'YouTube did not return a resumable upload URL.',
        needsReview: false,
      });
      return;
    }

    // Step 3: Stream video bytes directly from Drive to YouTube upload URI
    uploadInitiated = true;
    const putHeaders: Record<string, string> = {
      'Content-Type': safeMimeType,
    };
    if (totalLength > 0) {
      putHeaders['Content-Length'] = String(totalLength);
    }

    const putRes = await fetch(uploadUrl, {
      method: 'PUT',
      headers: putHeaders,
      body: driveRes.body,
      // Required by Node/undici when streaming a ReadableStream body
      duplex: 'half',
    } as RequestInit & { duplex: 'half' });

    const putData = await putRes.json().catch(() => ({}));
    if (!putRes.ok || !putData?.id) {
      res.status(putRes.status >= 400 ? putRes.status : 502).json({
        error:
          putData?.error?.message ||
          `Upload interrupted (${putRes.status}). Check YouTube Studio before retrying.`,
        needsReview: true,
      });
      return;
    }

    const videoId = String(putData.id);
    res.json({
      youtubeVideoId: videoId,
      youtubeUrl: `https://youtu.be/${videoId}`,
      uploadedPrivacy: privacy,
    });
  } catch (err) {
    console.error('YouTube upload error:', err);
    res.status(502).json({
      error: err instanceof Error ? err.message : 'Upload interrupted unexpectedly.',
      needsReview: uploadInitiated,
    });
  }
});

app.post('/api/export/ubuntu-kit', async (req: Request, res: Response) => {
  try {
    const accounts: ExportAccountConfig[] = Array.isArray(req.body?.accounts)
      ? req.body.accounts
      : [];
    const zipBuffer = await buildUbuntuKitZip(accounts);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="ytauto-ubuntu-kit.zip"');
    res.setHeader('Content-Length', String(zipBuffer.length));
    res.send(zipBuffer);
  } catch (err) {
    console.error('Ubuntu kit export failed:', err);
    res.status(500).json({ error: 'Failed to generate Ubuntu export kit.' });
  }
});

async function startServer() {
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`RelayDesk server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
