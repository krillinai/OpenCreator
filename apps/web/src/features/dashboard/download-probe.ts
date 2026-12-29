import type { CreatorArtifact, CreatorJob, CreatorJson, DownloadOption, DownloadProbe } from '@opencreator/protocol';

export function hasDownloadFormats(job: CreatorJob): boolean {
  const sourceUrl = readString(job.state.sourceUrl);
  if (sourceUrl === undefined) return false;
  const artifact = latestMatchingProbe(job.artifacts, sourceUrl);
  return artifact !== undefined && (readDownloadProbe(artifact.metadata)?.options.length ?? 0) > 0;
}

export function latestMatchingProbe(
  artifacts: CreatorArtifact[],
  sourceUrl: string
): CreatorArtifact | undefined {
  const normalized = sourceUrl.trim();
  const latest = [...artifacts].reverse().find(artifact => (
    artifact.kind === 'download_probe'
    && artifact.status === 'completed'
    && readDownloadProbe(artifact.metadata) !== undefined
  ));
  return readString(latest?.metadata.requestedUrl)?.trim() === normalized
    ? latest
    : undefined;
}

export function readDownloadProbe(
  metadata: Record<string, CreatorJson>
): DownloadProbe | undefined {
  if (
    typeof metadata.id !== 'string'
    || typeof metadata.title !== 'string'
    || typeof metadata.requestedUrl !== 'string'
    || typeof metadata.url !== 'string'
    || (metadata.platform !== 'youtube' && metadata.platform !== 'bilibili' && metadata.platform !== 'x' && metadata.platform !== 'tiktok' && metadata.platform !== 'instagram' && metadata.platform !== 'douyin' && metadata.platform !== 'facebook' && metadata.platform !== 'xiaohongshu' && metadata.platform !== 'pinterest' && metadata.platform !== 'reddit')
    || !Array.isArray(metadata.formats)
    || !Array.isArray(metadata.options)
  ) {
    return undefined;
  }
  const options = metadata.options
    .map(readDownloadOption)
    .filter((option): option is DownloadOption => option !== undefined);
  return {
    id: metadata.id,
    title: metadata.title,
    requestedUrl: metadata.requestedUrl,
    url: metadata.url,
    platform: metadata.platform,
    uploader: readString(metadata.uploader) ?? null,
    thumbnailUrl: readString(metadata.thumbnailUrl) ?? null,
    duration: readNumber(metadata.duration) ?? null,
    width: readNumber(metadata.width) ?? null,
    height: readNumber(metadata.height) ?? null,
    formats: [],
    options
  };
}

function readDownloadOption(value: CreatorJson): DownloadOption | undefined {
  if (value === null || Array.isArray(value) || typeof value !== 'object') {
    return undefined;
  }
  if (
    typeof value.id !== 'string'
    || (value.mediaType !== 'video' && value.mediaType !== 'audio' && value.mediaType !== 'subtitle')
    || !['mp4', 'mp3', 'm4a', 'webm', 'srt'].includes(String(value.container))
  ) {
    return undefined;
  }
  return {
    id: value.id,
    mediaType: value.mediaType,
    container: value.container as DownloadOption['container'],
    ...(typeof value.subtitleLanguage === 'string' ? { subtitleLanguage: value.subtitleLanguage } : {}),
    ...(typeof value.subtitleName === 'string' ? { subtitleName: value.subtitleName } : {}),
    ...(value.subtitleSource === 'manual' || value.subtitleSource === 'automatic' ? { subtitleSource: value.subtitleSource } : {}),
    ...(readString(value.audioLanguage) === undefined
      ? {}
      : { audioLanguage: readString(value.audioLanguage) }),
    ...(readNumber(value.width) === undefined ? {} : { width: readNumber(value.width) }),
    ...(readNumber(value.height) === undefined ? {} : { height: readNumber(value.height) }),
    ...(readNumber(value.fps) === undefined ? {} : { fps: readNumber(value.fps) }),
    ...(readNumber(value.bitrateKbps) === undefined
      ? {}
      : { bitrateKbps: readNumber(value.bitrateKbps) }),
    ...(readNumber(value.estimatedBytes) === undefined
      ? {}
      : { estimatedBytes: readNumber(value.estimatedBytes) }),
    ...(readString(value.videoFormatId) === undefined
      ? {}
      : { videoFormatId: readString(value.videoFormatId) }),
    ...(readString(value.audioFormatId) === undefined
      ? {}
      : { audioFormatId: readString(value.audioFormatId) }),
    ...(Number.isSafeInteger(value.playlistIndex) && Number(value.playlistIndex) > 0
      ? { playlistIndex: Number(value.playlistIndex) }
      : {}),
    ...(value.transcode === 'mp3' ? { transcode: 'mp3' as const } : {})
  };
}

export function formatDuration(duration: number | null): string {
  if (duration === null || !Number.isFinite(duration)) return '--:--';
  const total = Math.max(0, Math.round(duration));
  const hours = Math.floor(total / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  const seconds = total % 60;
  return hours > 0
    ? [hours, minutes, seconds].map(value => String(value).padStart(2, '0')).join(':')
    : [minutes, seconds].map(value => String(value).padStart(2, '0')).join(':');
}

export function readString(value: CreatorJson | undefined): string | undefined {
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function readNumber(value: CreatorJson | undefined): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}
