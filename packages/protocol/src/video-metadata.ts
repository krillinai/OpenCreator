import { normalizeVideoSourceUrl, parseBilibiliVideoSource, supportedVideoSourcePlatform, type DownloadPlatform } from './creator-download.js';

export { parseBilibiliVideoSource } from './creator-download.js';

export type VideoMetadataPlatform = DownloadPlatform;

export type VideoSourcePart = {
  index: number;
  title: string;
  cid?: number;
  durationSeconds?: number;
  width?: number;
  height?: number;
};

export type VideoMetadataResponse = {
  platform: VideoMetadataPlatform;
  title: string;
  authorName?: string;
  thumbnailUrl?: string;
  previewUrl?: string;
  width?: number;
  height?: number;
  parts?: VideoSourcePart[];
  selectedPart?: VideoSourcePart;
};

export function videoSourceIdentity(value: string): string | null {
  const bilibili = parseBilibiliVideoSource(value);
  if (bilibili !== null) return `bilibili:${bilibili.videoId}:p${bilibili.partIndex ?? 1}`;
  try {
    const source = new URL(normalizeVideoSourceUrl(value));
    if (source.protocol !== 'http:' && source.protocol !== 'https:') return null;
    const host = source.hostname.toLowerCase();
    const videoId = host === 'youtu.be'
      ? source.pathname.split('/').filter(Boolean)[0]
      : host === 'youtube.com' || host.endsWith('.youtube.com')
        ? source.searchParams.get('v') || source.pathname.match(/^\/(?:shorts|embed|live)\/([^/]+)\/?$/)?.[1]
        : undefined;
    if (videoId && /^[A-Za-z0-9_-]+$/.test(videoId)) return `youtube:${videoId}`;
    const platform = supportedVideoSourcePlatform(source.toString());
    if (platform === null || (platform === 'youtube')
      || (platform === 'bilibili' && host !== 'b23.tv')) return null;
    source.hash = '';
    return `${platform}:${source.toString()}`;
  } catch {
    return null;
  }
}
