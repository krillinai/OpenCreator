export const thumbnailByteLimit = 15_000;

// A detached decoder leaves the Studio playhead and the source URL untouched.
export async function videoThumbnail(file: File, signal: AbortSignal): Promise<Blob | undefined> {
  if (signal.aborted) return;
  const video = document.createElement('video');
  const url = URL.createObjectURL(file);
  try {
    const ready = await new Promise<boolean>(resolve => {
      const fail = () => finish(false);
      const timeout = window.setTimeout(fail, 5000);
      function finish(ok: boolean) {
        clearTimeout(timeout);
        signal.removeEventListener('abort', fail);
        video.onloadeddata = video.onseeked = video.onerror = null;
        resolve(ok);
      }
      signal.addEventListener('abort', fail, { once: true });
      // Fragmented MP4 can report loadeddata before Chromium decodes a frame at t=0.
      video.onloadeddata = () => {
        video.onseeked = () => finish(true);
        try { video.currentTime = 0.001; } catch { fail(); }
      };
      video.onerror = fail;
      video.muted = true;
      video.src = url;
    });
    if (!ready || !video.videoWidth || !video.videoHeight || signal.aborted) return;
    const canvas = document.createElement('canvas');
    const scale = Math.min(1, 320 / Math.max(video.videoWidth, video.videoHeight));
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    for (const quality of [0.78, 0.56, 0.35]) {
      const jpeg = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/jpeg', quality));
      if (signal.aborted) return;
      if (jpeg?.type === 'image/jpeg' && jpeg.size && jpeg.size < thumbnailByteLimit) return jpeg;
    }
  } finally {
    video.removeAttribute('src');
    // Stop outstanding range requests before Chromium loses the blob URL.
    video.load();
    URL.revokeObjectURL(url);
  }
}
