import { readFileSync } from 'node:fs';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { GatewayModel, VideoGenerationReference } from '@opencreator/protocol';
import { beforeEach, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import OfficialVideoReferences, { readVideoReferences, videoImageLimit, videoReferenceIssue } from './OfficialVideoReferences.js';

const mock = vi.hoisted(() => ({ state: {} as Record<string, unknown>, updateDraft: vi.fn(), uploadVideoReference: vi.fn(), captureCreatorFailure: vi.fn() }));
vi.mock('./creator-session-store.js', () => ({ useOptionalCreatorSession: () => mock }));
const assetId = `ocasset_${'a'.repeat(48)}`;
const image: VideoGenerationReference = { role: 'image', assetId, fileName: 'reference.png' };
const frame: VideoGenerationReference = { ...image, role: 'firstFrame' };
function model(profile = 'google', firstLastFrames = true): GatewayModel {
  return { id: 'video-test', modality: 'video', capabilities: ['generate'], videoOptions: { profile, maxImages: 3, maxVideos: 0, maxAudios: 0, firstLastFrames, framesExclusive: false, generateAudio: true, referenceDuration: 8 } };
}
beforeEach(() => { vi.clearAllMocks(); mock.state = {}; mock.uploadVideoReference.mockResolvedValue({ assetId, expiresAt: '2030-01-01T00:00:00Z' }); });
function view(m: GatewayModel, references: VideoGenerationReference[] = []) {
  const onError = vi.fn(); const onBusyChange = vi.fn();
  render(<LanguageProvider initialPreference="zh-CN"><OfficialVideoReferences model={m} references={references} disabled={false} onError={onError} onBusyChange={onBusyChange} /></LanguageProvider>);
  return { onError, onBusyChange };
}

it('validates mixed modes and model-specific reference limits', () => {
  expect(videoReferenceIssue(model(), [image, frame])).toBe('mixed');
  expect(videoReferenceIssue(model('wan'), [image, frame])).toBe('mixed');
  expect(videoReferenceIssue(model(), [{ ...frame, role: 'lastFrame' }])).toBe('frames');
  expect(videoReferenceIssue(model(), [frame, frame])).toBe('limits');
  expect(videoReferenceIssue(model('grok', false), [frame])).toBe('limits');
  expect(readVideoReferences([image, { ...image, assetId: 'https://private.example/image' }, null])).toEqual([image]);
});

it('allows recovery after switching to a model without first/last-frame support', () => {
  mock.state = { videoReferenceMode: 'frames' };
  view(model('grok', false), [frame]);
  expect(screen.getByRole('button', { name: '首尾帧' })).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: '参考素材' }));
  expect(mock.updateDraft).toHaveBeenCalledWith({ videoReferenceMode: 'references', videoReferences: [] }, { semantic: true });
  expect(screen.getByRole('button', { name: '移除 reference.png' })).toBeEnabled();
});

it('uploads image bytes through the service and saves only the opaque reference', async () => {
  const { onBusyChange } = view(model());
  fireEvent.change(screen.getByLabelText('上传参考图片'), { target: { files: [new File(['png'], 'reference.png', { type: 'image/png' })] } });
  await waitFor(() => expect(mock.updateDraft).toHaveBeenCalledWith({ videoReferences: [image] }, { semantic: true }));
  expect(mock.uploadVideoReference).toHaveBeenCalledTimes(1);
  expect(onBusyChange.mock.calls.map(([value]) => value)).toEqual([true, false]);
});

it('rejects unsupported formats before uploading', () => {
  const { onError } = view(model());
  fireEvent.change(screen.getByLabelText('上传参考图片'), { target: { files: [new File(['text'], 'bad.txt', { type: 'text/plain' })] } });
  expect(onError).toHaveBeenCalledWith(expect.stringContaining('文件格式不支持'));
  expect(mock.uploadVideoReference).not.toHaveBeenCalled();
});

it('computes videoImageLimit across sd cap, standard limits, and missing videoOptions', () => {
  expect(videoImageLimit({ id: 'sd-many', modality: 'video', capabilities: ['generate', 'image_to_video'],
    videoOptions: { profile: 'sd', maxImages: 30, maxVideos: 2, maxAudios: 1, firstLastFrames: false, framesExclusive: false, generateAudio: false } })).toBe(12);
  expect(videoImageLimit({ id: 'wan-10', modality: 'video', capabilities: ['generate', 'image_to_video'],
    videoOptions: { profile: 'wan', maxImages: 10, maxVideos: 5, maxAudios: 5, firstLastFrames: true, framesExclusive: true, generateAudio: false } })).toBe(10);
  expect(videoImageLimit({ id: 'legacy-i2v', modality: 'video', capabilities: ['generate', 'image_to_video'] })).toBe(1);
  expect(videoImageLimit({ id: 'legacy-t2v', modality: 'video', capabilities: ['generate'] })).toBe(0);
});

it('aligns videoReferenceIssue with videoImageLimit when videoOptions is undefined', () => {
  const i2vWithoutOptions: GatewayModel = { id: 'legacy-i2v', modality: 'video', capabilities: ['generate', 'image_to_video'] };
  const t2vWithoutOptions: GatewayModel = { id: 'legacy-t2v', modality: 'video', capabilities: ['generate'] };
  const secondImage: VideoGenerationReference = { role: 'image', assetId: `ocasset_${'b'.repeat(48)}`, fileName: 'second.png' };
  const videoRef: VideoGenerationReference = { role: 'video', assetId: `ocasset_${'c'.repeat(48)}`, fileName: 'clip.mp4' };

  expect(videoReferenceIssue(i2vWithoutOptions, [image], false)).toBeUndefined();
  expect(videoReferenceIssue(i2vWithoutOptions, [image], true)).toBe('limits');
  expect(videoReferenceIssue(i2vWithoutOptions, [image, secondImage], false)).toBe('limits');
  expect(videoReferenceIssue(i2vWithoutOptions, [videoRef], false)).toBe('limits');
  expect(videoReferenceIssue(i2vWithoutOptions, [frame], false)).toBe('limits');
  expect(videoReferenceIssue(t2vWithoutOptions, [image], false)).toBe('limits');
  expect(videoReferenceIssue(t2vWithoutOptions, [], false)).toBeUndefined();
});

it('strips hidden non-image references on upload and removal in imagesOnly mode', async () => {
  const secondAsset = `ocasset_${'b'.repeat(48)}`;
  const videoRef: VideoGenerationReference = { role: 'video', assetId: `ocasset_${'c'.repeat(48)}`, fileName: 'clip.mp4' };
  const audioRef: VideoGenerationReference = { role: 'audio', assetId: `ocasset_${'d'.repeat(48)}`, fileName: 'voice.mp3' };
  const multiModel: GatewayModel = {
    id: 'wan-multi', modality: 'video', capabilities: ['generate', 'image_to_video'],
    videoOptions: { profile: 'wan', maxImages: 10, maxVideos: 5, maxAudios: 5, firstLastFrames: true, framesExclusive: true, generateAudio: false }
  };
  mock.uploadVideoReference.mockResolvedValueOnce({ assetId: secondAsset, expiresAt: '2030-01-01T00:00:00Z' });

  const { rerender } = render(
    <LanguageProvider initialPreference="zh-CN">
      <OfficialVideoReferences
        imagesOnly
        model={multiModel}
        references={[image, videoRef, audioRef, frame]}
        disabled={false}
        onError={vi.fn()}
        onBusyChange={vi.fn()}
      />
    </LanguageProvider>
  );

  expect(screen.queryByRole('group', { name: '参考模式' })).not.toBeInTheDocument();
  expect(screen.queryByLabelText('上传参考视频')).not.toBeInTheDocument();
  expect(screen.queryByLabelText('上传参考音频')).not.toBeInTheDocument();
  expect(screen.getByText('1/10')).toBeInTheDocument();

  fireEvent.change(screen.getByLabelText('上传参考图片'), { target: { files: [new File(['png'], 'second.png', { type: 'image/png' })] } });
  await waitFor(() => expect(mock.updateDraft).toHaveBeenCalledWith({
    videoReferences: [image, { role: 'image', assetId: secondAsset, fileName: 'second.png' }]
  }, { semantic: true }));

  mock.updateDraft.mockClear();
  rerender(
    <LanguageProvider initialPreference="zh-CN">
      <OfficialVideoReferences
        imagesOnly
        model={multiModel}
        references={[image, { role: 'image', assetId: secondAsset, fileName: 'second.png' }, videoRef, frame]}
        disabled={false}
        onError={vi.fn()}
        onBusyChange={vi.fn()}
      />
    </LanguageProvider>
  );

  fireEvent.click(screen.getByRole('button', { name: '移除 reference.png' }));
  expect(mock.updateDraft).toHaveBeenCalledWith({
    videoReferences: [{ role: 'image', assetId: secondAsset, fileName: 'second.png' }]
  }, { semantic: true });
});

it('keeps embedded multi-image video references compact and reserves 1fr height for the prompt', () => {
  const embeddedCss = readFileSync('src/features/dashboard/DashboardGenerationComposer.css', 'utf8');
  const workspaceCss = readFileSync('src/features/dashboard/video-generation-workspace.css', 'utf8');
  const officialCss = readFileSync('src/features/dashboard/official-services.css', 'utf8');

  expect(embeddedCss).toMatch(/\.creator-tool-embedded\s+\.video-generation-editor:has\(\.official-video-references\)\s*\{[^}]*grid-template-rows:\s*48px auto minmax\(0,\s*1fr\) auto;/);
  expect(embeddedCss).toMatch(/\.creator-tool-embedded\s+\.video-generation-editor\s+\.official-video-reference-field ul\s*\{[^}]*overflow-y:\s*auto;/);
  expect(workspaceCss).not.toMatch(/\.video-generation-editor\s+\.official-video-references\s*\{[^}]*margin:\s*0 18px 16px;/);
  expect(officialCss).toMatch(/\.official-video-reference-field li button\s*\{[^}]*var\(--text-muted,\s*var\(--muted\)\)/);
});

it.each([
  {
    language: 'zh-CN' as const,
    error: { code: 'VIDEO_GENERATION_UPSTREAM_ERROR', publicFacts: { kind: 'http-rejected', provider: 'opencreator-gateway-video', httpStatus: 502 } },
    expected: '官方服务暂时不可用，请稍后重试。',
    uploadLabel: '上传参考图片'
  },
  {
    language: 'en-US' as const,
    error: { code: 'VIDEO_GENERATION_UPSTREAM_ERROR', publicFacts: { kind: 'http-rejected', provider: 'opencreator-gateway-video', httpStatus: 502 } },
    expected: 'The official service is temporarily unavailable. Try again later.',
    uploadLabel: 'Upload reference images'
  },
  {
    language: 'zh-CN' as const,
    error: { code: 'RUNTIME_PAYLOAD_TOO_LARGE', status: 413 },
    expected: '参考素材超过上传大小限制，请更换较小的文件后重试',
    uploadLabel: '上传参考图片'
  },
  {
    language: 'en-US' as const,
    error: { code: 'RUNTIME_PAYLOAD_TOO_LARGE', status: 413 },
    expected: 'The reference file exceeds the upload size limit. Choose a smaller file and retry.',
    uploadLabel: 'Upload reference images'
  },
  {
    language: 'zh-CN' as const,
    error: new Error('Route POST:/video-generation/assets not found'),
    expected: '参考素材上传失败，请重试',
    uploadLabel: '上传参考图片'
  },
  {
    language: 'en-US' as const,
    error: new Error('Route POST:/video-generation/assets not found'),
    expected: 'Reference upload failed. Retry.',
    uploadLabel: 'Upload reference images'
  }
])('reports localized upload error inline without leaking raw text ($language, $expected)', async ({ language, error, expected, uploadLabel }) => {
  mock.uploadVideoReference.mockRejectedValueOnce(error);
  const onError = vi.fn();
  const onBusyChange = vi.fn();
  render(
    <LanguageProvider initialPreference={language}>
      <OfficialVideoReferences model={model()} references={[]} disabled={false} onError={onError} onBusyChange={onBusyChange} />
    </LanguageProvider>
  );

  fireEvent.change(screen.getByLabelText(uploadLabel), { target: { files: [new File(['png'], 'reference.png', { type: 'image/png' })] } });

  await waitFor(() => expect(mock.captureCreatorFailure).toHaveBeenCalledWith('video-generation.upload-reference', error, expected, 'upload'));
  expect(onError).toHaveBeenCalledWith('');
  expect(onError).toHaveBeenCalledWith(expected);
  expect(onError.mock.calls.flat().join(' ')).not.toContain('Route POST:');
  expect(onBusyChange.mock.calls.map(([value]) => value)).toEqual([true, false]);
  expect(mock.updateDraft).not.toHaveBeenCalled();
});
