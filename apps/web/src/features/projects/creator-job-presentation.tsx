import { publicAssetUrl } from '../../app/public-asset-url.js';
import type { CreatorJob } from '@opencreator/protocol';
import { useEffect, useState } from 'react';
import type { CreatorWebService } from '../../services/creator-service.js';

const projectCoverArtifactKinds = new Set([
  'cover_image',
  'generated_image',
  'source_video',
  'horizontal_video',
  'vertical_video',
  'dubbed_video',
  'auto_clip_video',
  'clip_video',
  'generated_video'
]);

export function isMeaningfulCreatorJob(job: CreatorJob, writingPrompts: readonly string[] = []): boolean {
  if (job.status !== 'draft') return true;
  if (job.agentThreadId !== null) return true;
  if (job.stages.length > 0 || job.artifacts.length > 0) return true;
  if (job.activities.some(activity => (
    activity.action !== 'create-job'
    && !activity.action.startsWith('update-settings')
  ))) {
    return true;
  }
  // Older automatic default updates also set __creatorUserEdited; explicit choices have separate provenance.
  if (job.state.__creatorUserSelected === true) return true;
  if (job.state.__creatorUserEdited === false) return false;
  return hasMeaningfulDraftState(job.templateId, job.state, writingPrompts);
}

function hasMeaningfulDraftState(templateId: string, state: CreatorJob['state'], writingPrompts: readonly string[]): boolean {
  const ignoredFields = templateId === 'video-translation' && state.dubbing !== true
    ? new Set(['ttsProvider', 'ttsModel', 'voiceCode', 'voiceName'])
    : templateId === 'smart-dubbing'
      ? new Set(['ttsProvider', 'ttsModel', 'voiceCode', 'voiceName'])
      : templateId === 'transcription'
        ? new Set(['transcriptionProvider', 'transcriptionModel'])
        : undefined;
  if (templateId === 'video-translation') {
    const sourceLanguage = typeof state.sourceLanguage === 'string' ? state.sourceLanguage : 'en';
    const targetLanguage = typeof state.targetLanguage === 'string' ? state.targetLanguage : 'zh_cn';
    const usesDefaultLanguagePair = (
      (sourceLanguage === 'en' && targetLanguage === 'zh_cn')
      || (sourceLanguage === 'zh_cn' && targetLanguage === 'en')
    );
    if (!usesDefaultLanguagePair) return true;
  }
  const defaults = creatorDraftDefaults(templateId, writingPrompts);
  return Object.entries(state).some(([field, value]) => {
    if (field === 'officialModels' || field === '__creatorUserEdited' || field === '__creatorUserSelected'
      || field === 'videoServiceSource') return false;
    if (ignoredFields?.has(field)) return false;
    const alternatives = defaults[field];
    if (alternatives !== undefined) {
      return !alternatives.some(candidate => sameJson(candidate, value));
    }
    return hasJsonContent(value);
  });
}

function creatorDraftDefaults(templateId: string, writingPrompts: readonly string[]): Record<string, unknown[]> {
  if (templateId === 'transcription') {
    return {
      sourceType: ['file'], sourceUrl: [''], sourceArtifactId: [null],
      sourceFileName: [null], sourceFileSize: [null], sourceFileLastModified: [null],
      sourceLanguage: ['zh_cn'], targetLanguage: ['zh_cn'], preferPlatformCaptions: [false],
      currentStep: [0], furthestStep: [0]
    };
  }
  if (templateId === 'smart-dubbing') {
    return { text: [''], style: ['natural'], speed: [1], format: ['mp3'] };
  }
  if (templateId === 'wechat-article') {
    return {
      sourceLinks: [[]], sourceDocumentArtifactIds: [[]], writingPrompt: [''],
      topicCount: [5], topics: [[]], selectedTopicId: [''], outline: [''],
      presetId: [''],
      templatePrompt: ['', ...writingPrompts],
      layoutStyleId: ['minimal'], articleMarkdown: [''],
      autoGenerateImages: [true], articleImageCount: [5], articleImageStyleId: ['editorial'],
      currentStep: [0], furthestStep: [0], workspacePhase: ['compose'], resultTab: ['outputs']
    };
  }
  if (templateId === 'cover') {
    return {
      prompt: [
        '',
        '面向创作者的 AI 视频工作流，主体清晰，高对比标题，专业但有冲击力',
        'An AI video workflow for creators, with a clear subject, high-contrast title, and a professional, bold look'
      ],
      sourceType: ['prompt'],
      ratio: ['16:9'],
      sourceUrl: [''],
      candidateCount: [2, 4],
      quality: ['medium'],
      referenceImageArtifactId: [null],
      currentStep: [0],
      furthestStep: [0],
      workspacePhase: ['configure'],
      resultVersion: [null],
      resultTab: ['options'],
      draftBaseVersion: [null],
      currentStage: [null]
    };
  }
  if (templateId === 'video-download') {
    return {
      sourceUrl: [''],
      downloadFormat: ['mp4'],
      selectedQuality: ['1080p']
    };
  }
  if (templateId === 'image-generation') {
    return {
      prompt: [''],
      provider: ['openai'],
      size: ['1024x1024'],
      quality: ['medium'],
      candidateCount: [2],
      referenceImageArtifactId: [null],
      currentStep: [0],
      furthestStep: [0],
      resultVersion: [null],
      currentStage: [null]
    };
  }
  if (templateId === 'video-generation') {
    return {
      prompt: [''],
      provider: ['seedance'],
      size: ['1280x720'],
      duration: [5],
      referenceImageArtifactId: [null],
      currentStep: [0],
      furthestStep: [0],
      resultVersion: [null],
      currentStage: [null]
    };
  }
  if (templateId === 'auto-clip') {
    return {
      sourceUrl: [''],
      focus: ['balanced'],
      duration: ['30-60'],
      clipCount: [10],
      sourceOrientation: ['landscape'],
      selectedCandidateIds: [['1', '2', '3']]
    };
  }
  if (templateId === 'xiaohongshu-post') {
    return {
      topic: [''],
      audience: [''],
      style: ['experience'],
      length: ['medium'],
      extraRequirements: [''],
      currentStage: [null]
    };
  }
  if (templateId === 'short-video-script') {
    return {
      topic: [''],
      audience: [''],
      platform: ['douyin'],
      targetDurationSeconds: [60],
      tone: ['natural'],
      extraRequirements: [''],
      currentStage: [null]
    };
  }
  if (templateId === 'video-translation') {
    return {
      sourceType: ['url'],
      sourceUrl: [''],
      sourceLanguage: ['en', 'zh_cn'],
      targetLanguage: ['zh_cn', 'en'],
      bilingual: [true],
      subtitlePosition: ['top'],
      preferPlatformCaptions: [true],
      subtitleFont: ['system'],
      subtitleSize: ['medium'],
      subtitleColor: ['#FFFFFF'],
      dubbing: [false],
      composeVideo: [false],
      videoFormat: ['horizontal'],
      subtitleCues: [[]],
      currentStage: [null],
      sourceOrientation: ['landscape'],
      verticalTitle: [''],
      verticalSubtitle: [''],
      currentStep: [0],
      furthestStep: [0],
      workspacePhase: ['configure'],
      resultVersion: [null],
      latestResultVersion: [null],
      resultTab: ['video'],
      resultVersions: [[]],
      draftBaseVersion: [null]
    };
  }
  return {};
}

function sameJson(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function hasJsonContent(value: unknown): boolean {
  if (value === null || value === undefined || value === '' || value === false) return false;
  if (Array.isArray(value)) return value.length > 0;
  if (typeof value === 'object') return Object.keys(value).length > 0;
  return true;
}

export function projectCover(templateId: string): string {
  if (templateId === 'video-translation') {
    return publicAssetUrl('dashboard/templates/video-translation-project-cover.png');
  }
  if (templateId === 'video-download') {
    return publicAssetUrl('dashboard/templates/video-download-project-cover.png');
  }
  if (templateId === 'cover') return publicAssetUrl('dashboard/templates/image-generation-project-cover.png');
  if (templateId === 'image-generation') return publicAssetUrl('dashboard/templates/image-generation-project-cover.png');
  if (templateId === 'video-generation') return publicAssetUrl('dashboard/templates/animated-story.jpg');
  if (templateId === 'auto-clip') return publicAssetUrl('dashboard/templates/animated-story.jpg');
  if (templateId === 'short-video-script') return publicAssetUrl('skill-market/examples/gpt-image-2-info-poster.png');
  return publicAssetUrl('dashboard/templates/digital-presenter.jpg');
}

export function ProjectCoverImage(props: {
  job: CreatorJob;
  youtubeCovers: string[];
  fallback: string;
  service?: Pick<CreatorWebService, 'openProjectCover'> | null;
}) {
  const [youtubeIndex, setYoutubeIndex] = useState(0);
  const [runtimeCover, setRuntimeCover] = useState<string>();
  const runtimeCoverCandidateKey = props.job.artifacts
    .filter(artifact => (
      projectCoverArtifactKinds.has(artifact.kind)
      && artifact.path !== null
      && artifact.status !== 'stale'
    ))
    .map(artifact => `${artifact.id}:${artifact.version}:${artifact.createdAt}`)
    .join('|');

  useEffect(() => {
    if (
      youtubeIndex < props.youtubeCovers.length
      || runtimeCoverCandidateKey.length === 0
      || props.service === null
      || props.service === undefined
    ) return;
    let active = true;
    let objectUrl: string | undefined;
    void props.service.openProjectCover(props.job.id)
      .then(response => response.blob())
      .then(blob => {
        if (!active || blob.size === 0) return;
        objectUrl = URL.createObjectURL(blob);
        setRuntimeCover(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl !== undefined) URL.revokeObjectURL(objectUrl);
    };
  }, [
    props.job.id,
    props.service,
    props.youtubeCovers.length,
    runtimeCoverCandidateKey,
    youtubeIndex
  ]);

  const youtubeCover = props.youtubeCovers[youtubeIndex];
  const source = youtubeCover ?? runtimeCover ?? props.fallback;
  return (
    <img
      src={source}
      alt=""
      onError={() => {
        if (youtubeCover !== undefined) {
          setYoutubeIndex(index => index + 1);
          return;
        }
        if (runtimeCover !== undefined) setRuntimeCover(undefined);
      }}
    />
  );
}

export function youtubeThumbnailUrls(value: string): string[] {
  if (value.length === 0) return [];
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase().replace(/^(?:www\.|m\.)/, '');
    let videoId: string | undefined;
    if (host === 'youtu.be') {
      videoId = url.pathname.split('/').filter(Boolean)[0];
    } else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
      videoId = url.searchParams.get('v') ?? undefined;
      if (videoId === undefined) {
        const parts = url.pathname.split('/').filter(Boolean);
        if (['shorts', 'embed', 'live'].includes(parts[0] ?? '')) videoId = parts[1];
      }
    }
    if (videoId === undefined || !/^[A-Za-z0-9_-]{6,}$/.test(videoId)) return [];
    const encoded = encodeURIComponent(videoId);
    return [
      `https://i.ytimg.com/vi/${encoded}/maxresdefault.jpg`,
      `https://i.ytimg.com/vi/${encoded}/hqdefault.jpg`
    ];
  } catch {
    return [];
  }
}
