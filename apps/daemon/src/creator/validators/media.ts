import { execFile } from 'node:child_process';
import { stat } from 'node:fs/promises';
import { creatorLanguage } from '@opencreator/protocol';

export type MediaProbe = {
  duration: number;
  width?: number;
  height?: number;
  hasVideo: boolean;
  hasAudio: boolean;
  audioLanguage?: string;
};

export function audioTrackLanguage(tag: unknown): string | undefined {
  if (typeof tag !== 'string' || !tag.trim()) return undefined;
  try {
    const locale = new Intl.Locale(tag.trim().replaceAll('_', '-'));
    if (!locale.language) return undefined;
    const language = creatorLanguage(locale.baseName);
    return language?.speech ? language.code : undefined;
  } catch {
    return undefined;
  }
}

export async function validateMediaFile(
  path: string,
  ffprobe: string,
  ffprobePrefixArgs: string[] = []
): Promise<MediaProbe> {
  const info = await stat(path);
  if (!info.isFile() || info.size === 0) throw new Error('invalid_media: empty file');
  const output = await execFileText(ffprobe, [
    ...ffprobePrefixArgs,
    '-v', 'error',
    '-show_entries', 'format=duration:stream=codec_type,width,height:stream_tags=language',
    '-of', 'json',
    path
  ]);
  const parsed = JSON.parse(output) as {
    format?: { duration?: string };
    streams?: Array<{ codec_type?: string; width?: number; height?: number; tags?: { language?: string } }>;
  };
  const duration = Number(parsed.format?.duration);
  const video = parsed.streams?.find(stream => stream.codec_type === 'video');
  const audio = parsed.streams?.filter(stream => stream.codec_type === 'audio') ?? [];
  const hasAudio = audio.length > 0;
  const languages = new Set(audio.map(stream => audioTrackLanguage(stream.tags?.language)));
  const audioLanguage = languages.size === 1 ? [...languages][0] : undefined;
  if (!Number.isFinite(duration) || duration <= 0 || (video === undefined && !hasAudio)) {
    throw new Error('invalid_media: missing streams or duration');
  }
  return {
    duration,
    ...(video?.width === undefined ? {} : { width: video.width }),
    ...(video?.height === undefined ? {} : { height: video.height }),
    hasVideo: video !== undefined,
    ...(audioLanguage ? { audioLanguage } : {}),
    hasAudio
  };
}

function execFileText(command: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(command, args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024 }, (error, stdout) => {
      if (error) reject(error);
      else resolve(stdout);
    });
  });
}
