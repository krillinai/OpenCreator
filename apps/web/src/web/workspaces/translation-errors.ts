import type { LocalizeCopy } from '../../i18n/useLocalizedCopy.js';
import { GatewayError } from '../adapters/web-gateway-http.js';

export function formatDiagnosticDetail(error: unknown, l?: LocalizeCopy): string | undefined {
  if (!(error instanceof Error || error instanceof DOMException)) return undefined;
  const { cueIndex, cueId, code, requestId } = error as Error & {
    cueIndex?: number; cueId?: string; code?: string; requestId?: string;
  };
  const line = cueIndex && (l ? l(`第 ${cueIndex} 句`, `Line #${cueIndex}`) : `Line #${cueIndex}`);
  const reason = typeof code === 'string' && code || (error.name !== 'Error' && error.name);
  return [line, cueId, reason, error.message !== reason && error.message,
    error instanceof GatewayError && `HTTP ${error.status}`, requestId && `requestId=${requestId}`,
    code === 'llm_translation_truncated' && 'finish_reason=length'].filter(Boolean).join(' · ') || error.name;
}

export function translationError(error: unknown, l: LocalizeCopy) {
  const code = error instanceof GatewayError ? error.code : error instanceof Error ? error.message : '';
  if (error instanceof GatewayError && error.status === 429) return l('请求频繁，请稍后继续。', 'Rate limited. Try again shortly.');
  switch (code) {
    case 'invalid_transcript': case 'missing_timing': case 'missing_source_text': case 'script_length_changed':
      return l('原文和时间轴无法完整对齐，请检查转录结果。', 'Could not align the complete transcript. Check the transcription.');
    case 'incomplete_translation':
      return l('部分字幕未翻译，请继续翻译。', 'Some lines are missing. Resume translation to retry.');
    case 'invalid_balance': return l('无法核实积分余额，请重试。', 'Could not verify your balance. Try again.');
    case 'account_changed': case 'auth_required': case 'session_changed': case 'csrf_unavailable':
      return l('请使用原账户重新登录。', 'Sign in again with the original account.');
    case 'payment_in_progress': case 'credits_insufficient':
      return l('请确认充值到账后继续。', 'Check your balance before resuming.');
    case 'poll_timeout': case 'request_outcome_unknown': case 'request_already_finished': case 'result_expired':
      return l('无法确认请求结果，请先核对记录再重试。', 'Check your request history before retrying.');
    case 'invalid_srt': case 'duplicate_cue_id': return l('未找到有效字幕，请检查 SRT 格式。', 'Check the SRT format. No valid subtitles found.');
    case 'unsupported_sample': case 'empty_sample': return l('暂时无法加载示例。', 'Sample unavailable.');
    case 'no_media_track': case 'no_video_track': case 'unsupported_file':
      return l('无法读取此文件，请检查格式。', 'Could not read this file. Check its format.');
    case 'no_audio_track': case 'no_speech': return l('未检测到语音，请导入 SRT 字幕。', 'No speech detected. Import SRT subtitles.');
    case 'audio_chunk_too_large': return l('音频片段过大，请缩短素材。', 'Audio chunk too large. Shorten the source file.');
    case 'llm_translation_truncated': return l('译文超出模型输出限制，已保留完成的字幕。请继续翻译。', 'The translation reached the model output limit. Resume to finish the remaining lines.');
    case 'llm_translation_empty_response': return l('模型未返回有效译文，请继续翻译。', 'The model returned no usable translation. Resume to retry.');
    case 'stream_interrupted': return l('翻译连接中断，请检查网络后继续。', 'Translation was interrupted. Check your connection and resume.');
    case 'stream_too_large': return l('模型响应过大，已停止读取。', 'The model response exceeded the size limit.');
    case 'translation_mismatch': case 'Incomplete JSON': return l('译文不完整，请继续翻译。', 'Incomplete translation. Resume to fill missing lines.');
    case 'no_shorter_line': return l('没有更短的等义译文，请手动修改。', 'No shorter equivalent found. Edit this line manually.');
    case 'missing_original_recording': return l('未找到原录音，已保留当前配音，未扣积分。', 'Original recording unavailable. Current audio kept. No credits used.');
    case 'no_voice': return l('未找到可用音色，请切换模型。', 'No voices available. Switch models.');
    case 'empty_line': return l('请先填写空白字幕。', 'Fill in empty lines first.');
    case 'missing_project': return l('本地草稿已失效，请重新选择文件。', 'Local draft unavailable. Select the file again.');
    case 'invalid_wav': case 'invalid_wav_frame': case 'truncated_wav': case 'missing_wav_data':
    case 'stretch_failed': case 'queue_running': case 'invalid_audio_take':
      return l('无法处理配音片段，请重新配音。', 'Could not process the audio. Generate the line again.');
    case 'stream_copy_unsupported': case 'video_decode_unsupported': case 'canvas_unavailable':
    case 'export_worker_unavailable': case 'export_transfer_failed': case 'no_frames': case 'empty_output':
      return l('无法导出视频，请使用支持 WebCodecs 的浏览器或导出字幕。', 'Video export failed. Use a WebCodecs browser or export subtitles.');
  }
  if (error instanceof GatewayError || error instanceof TypeError) return l('服务请求失败，请检查网络后重试。', 'Request failed. Check your connection and retry.');
  return l('处理失败，请检查素材并重试。', 'Processing failed. Check your media and retry.');
}
