import { useEffect, useState } from 'react';
import type { WebAdapters } from '../adapters/web-adapters.js';
import { budgetClipLimitSec, webFullLengthLimitSec } from '../engine/types.js';

export function fileSizeLimit(file: File) {
  if (file.size > 1024 ** 3) return '1 GiB';
  if (file.size > 512 * 1024 ** 2 && typeof (window as Window & { showSaveFilePicker?: unknown }).showSaveFilePicker !== 'function') return '512 MiB';
}

type Inspection = {
  file: File;
  duration?: number;
  canDecode?: boolean;
  noMp4?: boolean;
  failed?: boolean;
};

export function useTranslationPreflight(file: File | undefined, clipLimit: number | null, adapters: WebAdapters) {
  const [result, setResult] = useState<Inspection>();
  const [consent, setConsent] = useState<File>();
  const limit = file && fileSizeLimit(file);
  const media = file && !limit && !/\.srt$/i.test(file.name) ? file : undefined;
  useEffect(() => {
    setConsent(undefined);
    setResult(undefined);
    if (!media) return;
    let active = true;
    void adapters.loadEngine().then(async engine => {
      const info = await engine.inspectMediaFile(media);
      if (!active) return;
      const caps = info.hasVideo ? await engine.probeWebCodecsSupport(info.target.width, info.target.height) : undefined;
      if (active) setResult({ file: media, duration: info.durationSec, canDecode: info.canDecode,
        noMp4: !!caps && !(caps.avc && caps.aac) });
    }).catch(() => { if (active) setResult({ file: media, failed: true }); });
    return () => { active = false; };
  }, [media, adapters]);
  const current = result?.file === media ? result : undefined;
  const long = (current?.duration ?? 0) > webFullLengthLimitSec;
  const pending = !!media && !current;
  const restricted = !!limit || pending || !!current?.failed || (long && (!current?.canDecode || clipLimit !== budgetClipLimitSec));
  const confirmed = !!file && consent === file;
  return { ...current, limit, pending, long, restricted, confirmed, confirm: (value: boolean) => setConsent(value ? file : undefined),
    blocked: restricted || (!!current?.noMp4 && !confirmed) };
}
