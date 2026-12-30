import { useRef, useState, type DragEvent } from 'react';
import { Link2, UploadCloud } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import type { VideoMetadataResponse } from '@opencreator/protocol';
import type { VideoMetadataService } from '../../services/video-metadata-service.js';
import VideoSourcePreview, { type SourcePlaybackPreview } from './VideoSourcePreview.js';
import SupportedVideoSources from './SupportedVideoSources.js';

export default function VideoSourceInput(props: {
  file: File | null;
  registeredFile?: { name: string; size: number; mime: string };
  registeredThumbnail?: string;
  sourceType: 'url' | 'file';
  url: string;
  hasSource: boolean;
  disabled?: boolean;
  invalid?: boolean;
  showSupportedPlatforms?: boolean;
  metadataService?: VideoMetadataService;
  metadata?: VideoMetadataResponse;
  previewEnabled?: boolean;
  playbackPreview?: SourcePlaybackPreview;
  onFileChange(file: File | null): void;
  onUrlChange(url: string): void;
  onUrlBlur?(): void;
  onUrlPaste?(pasted: string): void;
  onClear(): void;
  onDimensions?(width: number, height: number): void;
  onMetadata?(url: string, metadata: VideoMetadataResponse): void;
}) {
  const l = useLocalizedCopy();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [dragActive, setDragActive] = useState(false);

  function openFilePicker() {
    if (props.disabled || !fileInputRef.current) return;
    fileInputRef.current.value = '';
    fileInputRef.current.click();
  }

  function dropVideo(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragActive(false);
    if (!props.disabled) props.onFileChange(event.dataTransfer.files[0] ?? null);
  }

  return (
    <section
      className="video-translation-step-panel video-translation-source-step"
      aria-label={props.hasSource ? l('视频预览', 'Video preview') : undefined}
      aria-labelledby={props.hasSource ? undefined : 'add-video-title'}
    >
      <div
        className={props.hasSource ? 'video-translation-preview-drop-target' : 'video-translation-dropzone'}
        data-dragging={dragActive}
        onDragEnter={event => { event.preventDefault(); setDragActive(true); }}
        onDragOver={event => event.preventDefault()}
        onDragLeave={event => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragActive(false);
        }}
        onDrop={dropVideo}
      >
        <input
          ref={fileInputRef}
          type="file"
          disabled={props.disabled}
          accept="video/*,audio/*,.mp4,.mov,.m4v,.webm,.mkv,.avi,.mp3,.wav,.m4a,.aac,.flac,.ogg"
          onChange={event => props.onFileChange(event.target.files?.[0] ?? null)}
          aria-label={l('上传本地视频', 'Upload a local video')}
        />
        {props.hasSource ? (
          <VideoSourcePreview
            file={props.file}
            registeredFile={props.registeredFile}
            registeredThumbnail={props.registeredThumbnail}
            sourceType={props.sourceType}
            url={props.url}
            metadataService={props.metadataService}
            metadata={props.metadata}
            previewEnabled={props.previewEnabled}
            readOnly={props.disabled}
            playbackPreview={props.playbackPreview}
            onChooseFile={openFilePicker}
            onClear={props.onClear}
            onDimensions={props.onDimensions}
            onMetadata={props.onMetadata}
          />
        ) : (
          <>
            <span className="video-translation-dropzone-icon" aria-hidden="true">
              <UploadCloud size={25} strokeWidth={1.6} />
            </span>
            <h2 id="add-video-title">{l('拖放视频到这里', 'Drop a video here')}</h2>
            <p>{l('支持常见视频与音频格式', 'Supports common video and audio formats')}</p>
            <button className="video-translation-browse" type="button" disabled={props.disabled} onClick={openFilePicker}>
              {l('选择本地视频', 'Choose a local video')}
            </button>
          </>
        )}
      </div>

      {!props.hasSource ? (
        <>
          <div className="video-translation-or"><span>{l('或', 'or')}</span></div>

          <label className="video-translation-field video-translation-url-field">
            <span>{l('视频链接', 'Video link')}</span>
            <div>
              <Link2 size={17} strokeWidth={1.7} aria-hidden="true" />
              <input
                type="url"
                disabled={props.disabled}
                value={props.url}
                onChange={event => props.onUrlChange(event.target.value)}
                onBlur={() => props.onUrlBlur?.()}
                onPaste={event => {
                  const pasted = event.clipboardData?.getData('text');
                  if (typeof pasted === 'string' && pasted.trim()) props.onUrlPaste?.(pasted);
                }}
                placeholder={props.showSupportedPlatforms ? l('粘贴视频链接', 'Paste a video URL') : l(
                  '粘贴 YouTube 标准链接、youtu.be 分享链接或 Bilibili 链接',
                  'Paste a YouTube URL, youtu.be share link, or Bilibili URL'
                )}
                aria-invalid={props.invalid}
              />
            </div>
          </label>
          {props.showSupportedPlatforms ? <SupportedVideoSources compact /> : null}
        </>
      ) : null}
    </section>
  );
}
