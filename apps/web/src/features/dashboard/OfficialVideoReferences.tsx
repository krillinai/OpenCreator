import { LoaderCircle, Plus, X } from 'lucide-react';
import { useState } from 'react';
import { isPublicErrorFacts, sanitizePublicErrorFacts, type GatewayModel, type PublicErrorFacts, type VideoGenerationReference } from '@opencreator/protocol';
import type { LocalizeCopy } from '../../i18n/localized-copy.js';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { officialGatewayWorkspaceError } from '../issues/issue-catalog.js';
import { useOptionalCreatorSession } from './creator-session-store.js';

export function readVideoReferences(value: unknown): VideoGenerationReference[] {
  if (!Array.isArray(value)) return [];
  return value.filter((ref): ref is VideoGenerationReference => !!ref && typeof ref === 'object'
    && ['image','video','audio','firstFrame','lastFrame'].includes(ref.role)
    && typeof ref.assetId === 'string' && /^ocasset_[a-f0-9]{48}$/.test(ref.assetId) && typeof ref.fileName === 'string');
}

export function videoImageLimit(model: GatewayModel): number {
  const options = model.videoOptions;
  if (!options) return model.capabilities.includes('image_to_video') ? 1 : 0;
  return options.profile === 'sd' ? Math.min(Math.max(0, options.maxImages), 12) : Math.max(0, options.maxImages);
}

export function videoReferenceIssue(model: GatewayModel | undefined, refs: VideoGenerationReference[], legacyImage = false): 'limits' | 'frames' | 'mixed' | 'audio' | undefined {
  const options = model?.videoOptions;
  const count = (role: VideoGenerationReference['role']) => refs.filter(ref => ref.role === role).length;
  const images = count('image') + Number(legacyImage);
  const frames = count('firstFrame') + count('lastFrame');
  if (!options) {
    if (!model) return refs.length ? 'limits' : undefined;
    if (count('video') > 0 || count('audio') > 0 || frames > 0) return 'limits';
    return images > videoImageLimit(model) ? 'limits' : undefined;
  }
  if (images > options.maxImages || count('video') > options.maxVideos || count('audio') > options.maxAudios || count('firstFrame') > 1 || count('lastFrame') > 1 || frames && !options.firstLastFrames) return 'limits';
  if (count('lastFrame') && !count('firstFrame')) return 'frames';
  if (frames && options.framesExclusive && images + count('video') + count('audio') > 0) return 'mixed';
  if (frames && images && ['google', 'wan'].includes(options.profile)) return 'mixed';
  if (options.profile === 'kling' && images + frames > options.maxImages || options.profile === 'sd' && images + count('video') + count('audio') > 12) return 'limits';
  if (options.profile === 'minimax' && count('audio') && !images) return 'audio';
  if (options.profile === 'omni' && count('video') === 1 && !images) return 'mixed';
  return undefined;
}

export default function OfficialVideoReferences(props: {
  model: GatewayModel; references: VideoGenerationReference[]; disabled: boolean; imagesOnly?: boolean;
  onBusyChange(busy: boolean): void; onError(message: string): void;
}) {
  const l = useLocalizedCopy();
  const session = useOptionalCreatorSession();
  const [uploading, setUploading] = useState(false);
  const options = props.model.videoOptions!;
  const baseReferences = props.imagesOnly ? props.references.filter(ref => ref.role === 'image') : props.references;
  const imageAccept = options.profile === 'google' ? 'image/jpeg,image/png' : 'image/jpeg,image/png,image/webp';
  const frames = !props.imagesOnly && (
    (options.firstLastFrames && session?.state.videoReferenceMode === 'frames')
    || baseReferences.some(ref => ref.role === 'firstFrame' || ref.role === 'lastFrame')
  );
  const roles: Array<{ role: VideoGenerationReference['role']; label: string; limit: number; accept: string; maxBytes: number }> = frames ? [
    { role: 'firstFrame', label: l('首帧', 'First frame'), limit: 1, accept: imageAccept, maxBytes: 5 * 1024 * 1024 },
    { role: 'lastFrame', label: l('尾帧', 'Last frame'), limit: 1, accept: imageAccept, maxBytes: 5 * 1024 * 1024 }
  ] : [
    { role: 'image', label: l('参考图片', 'Reference images'), limit: videoImageLimit(props.model), accept: imageAccept, maxBytes: 5 * 1024 * 1024 },
    { role: 'video', label: l('参考视频', 'Reference videos'), limit: options.maxVideos, accept: 'video/mp4,video/webm,video/quicktime', maxBytes: 50_000_000 },
    { role: 'audio', label: l('参考音频', 'Reference audio'), limit: options.maxAudios, accept: 'audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/flac', maxBytes: 15_000_000 }
  ];
  const disabled = props.disabled || uploading;

  async function upload(files: File[], role: typeof roles[number]) {
    if (!session?.uploadVideoReference || disabled || !files.length) return;
    const selected = baseReferences.filter(ref => ref.role === role.role);
    if (files.length + selected.length > role.limit) { props.onError(l(`最多添加 ${role.limit} 个${role.label}`, `Maximum ${role.limit} files for ${role.label.toLowerCase()}`)); return; }
    if (files.some(file => !role.accept.split(',').includes(file.type) || file.size < 1 || file.size > role.maxBytes)) {
      props.onError(l(`文件格式不支持或超过 ${Math.floor(role.maxBytes / 1_000_000)}MB`, `Unsupported file format or file exceeds ${Math.floor(role.maxBytes / 1_000_000)} MB`)); return;
    }
    setUploading(true); props.onBusyChange(true); props.onError('');
    let next = [...baseReferences];
    try {
      for (const file of files) {
        const receipt = await session.uploadVideoReference(file);
        next = [...next, { role: role.role, fileName: file.name, assetId: receipt.assetId }];
        session.updateDraft({ videoReferences: next }, { semantic: true });
      }
    } catch (error) {
      const message = formatReferenceUploadError(error, l);
      props.onError(message);
      session.captureCreatorFailure('video-generation.upload-reference', error, message, 'upload');
    } finally { setUploading(false); props.onBusyChange(false); }
  }

  function setMode(nextFrames: boolean) {
    session?.updateDraft({ videoReferenceMode: nextFrames ? 'frames' : 'references', videoReferences: [] }, { semantic: true });
  }

  return <div className="official-video-references">
    {!props.imagesOnly && (options.firstLastFrames || frames) ? <div className="official-video-modes" role="group" aria-label={l('参考模式', 'Reference mode')}>
      <button type="button" aria-pressed={!frames} disabled={disabled} onClick={() => setMode(false)}>{l('参考素材', 'References')}</button>
      <button type="button" aria-pressed={frames} disabled={disabled || !options.firstLastFrames} onClick={() => setMode(true)}>{l('首尾帧', 'First and last frames')}</button>
    </div> : null}
    <div className="official-video-reference-fields">
      {roles.filter(role => !props.imagesOnly || role.role === 'image').filter(role => role.limit > 0 || baseReferences.some(ref => ref.role === role.role)).map(role => <div className="official-video-reference-field" key={role.role}>
        <span>{role.label} <small>{baseReferences.filter(ref => ref.role === role.role).length}/{role.limit}</small></span>
        <ul>{baseReferences.filter(ref => ref.role === role.role).map(ref => <li key={ref.assetId}>
          <span title={ref.fileName}>{ref.fileName}</span>
          <button type="button" title={l('移除素材', 'Remove reference')} aria-label={l(`移除 ${ref.fileName}`, `Remove ${ref.fileName}`)} disabled={disabled}
            onClick={() => session?.updateDraft({ videoReferences: baseReferences.filter(item => item.assetId !== ref.assetId) }, { semantic: true })}><X size={14} /></button>
        </li>)}</ul>
        <label className="official-video-reference-add" aria-disabled={disabled || !session?.uploadVideoReference || baseReferences.filter(ref => ref.role === role.role).length >= role.limit}>
          <input type="file" accept={role.accept} multiple={role.limit > 1} disabled={disabled || !session?.uploadVideoReference || baseReferences.filter(ref => ref.role === role.role).length >= role.limit}
            aria-label={l(`上传${role.label}`, `Upload ${role.label.toLowerCase()}`)} onChange={event => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void upload(files, role); }} />
          {uploading ? <LoaderCircle size={15} className="smart-dubbing-spinner" /> : <Plus size={15} />}
          {l('添加', 'Add')}
        </label>
      </div>)}
    </div>
  </div>;
}

function formatReferenceUploadError(error: unknown, l: LocalizeCopy): string {
  const record = typeof error === 'object' && error !== null
    ? error as { code?: unknown; status?: unknown; publicFacts?: unknown }
    : undefined;
  const rawFacts = record?.publicFacts;
  const suppliedFacts = typeof rawFacts === 'object' && rawFacts !== null
    ? sanitizePublicErrorFacts(rawFacts as PublicErrorFacts)
    : undefined;
  if (suppliedFacts && isPublicErrorFacts(suppliedFacts)) {
    const gatewayMessage = officialGatewayWorkspaceError(suppliedFacts, l);
    if (gatewayMessage !== undefined) return gatewayMessage;
  }
  const code = typeof record?.code === 'string' ? record.code : '';
  const status = typeof record?.status === 'number' ? record.status : undefined;
  if (code === 'GATEWAY_AUTH_REQUIRED' || code === 'VIDEO_GENERATION_CONFIG_REQUIRED' || status === 401 || status === 403) {
    return l(
      '请先登录官方服务后再上传参考素材',
      'Sign in to the official service before uploading references.',
      'Logga in på den officiella tjänsten innan du laddar upp referenser.'
    );
  }
  if (code === 'ATTACHMENT_TOO_LARGE' || code === 'RUNTIME_PAYLOAD_TOO_LARGE' || status === 413) {
    return l(
      '参考素材超过上传大小限制，请更换较小的文件后重试',
      'The reference file exceeds the upload size limit. Choose a smaller file and retry.',
      'Referensfilen överskrider storleksgränsen för uppladdning. Välj en mindre fil och försök igen.'
    );
  }
  if (code === 'VALIDATION_FAILED' || status === 400) {
    return l(
      '参考素材格式或内容无效，请更换文件后重试',
      'The reference file format or content is invalid. Choose another file and retry.',
      'Referensfilens format eller innehåll är ogiltigt. Välj en annan fil och försök igen.'
    );
  }
  return l('参考素材上传失败，请重试', 'Reference upload failed. Retry.', 'Referensuppladdningen misslyckades. Försök igen.');
}
