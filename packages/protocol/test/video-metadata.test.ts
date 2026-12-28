import { describe, expect, it } from 'vitest';
import { normalizeVideoSourceUrl } from '../src/creator-download.js';
import { parseBilibiliVideoSource, videoSourceIdentity } from '../src/video-metadata.js';

describe('Bilibili video sources', () => {
  it('accepts the localized Bilibili URL for download and metadata', () => {
    const url = 'https://www.bilibili.com/zh-Hans/video/BV15ikQzZET6/?spm_id_from=333.1387.upload.video_card.click';
    const canonical = 'https://www.bilibili.com/video/BV15ikQzZET6';
    expect(normalizeVideoSourceUrl(url)).toBe(canonical);
    expect(parseBilibiliVideoSource(url)).toEqual({ videoId: 'BV15ikQzZET6', url: canonical });
    expect(videoSourceIdentity(url)).toBe('bilibili:BV15ikQzZET6:p1');
    expect(normalizeVideoSourceUrl(url + '&p=3')).toBe(canonical + '?p=3');
  });

  it('preserves the selected part while removing tracking parameters', () => {
    expect(parseBilibiliVideoSource('https://www.bilibili.com/video/BV18E421w7bf/?spm_id_from=share&vd_source=tracking&p=3'))
      .toEqual({ videoId: 'BV18E421w7bf', partIndex: 3, url: 'https://www.bilibili.com/video/BV18E421w7bf?p=3' });
  });

  it('does not silently select P1 when the link has no part', () => {
    expect(parseBilibiliVideoSource('https://www.bilibili.com/video/av123/'))
      .toEqual({ videoId: 'av123', url: 'https://www.bilibili.com/video/av123' });
  });

  it.each(['0', '-1', '1.5', '', 'abc', '9007199254740992', '2&p=3'])(
    'rejects an invalid or ambiguous part: %s', part => {
      expect(parseBilibiliVideoSource(`https://www.bilibili.com/video/BV18E421w7bf?p=${part}`)).toBeNull();
    }
  );

  it('rejects lookalike hosts', () => {
    expect(parseBilibiliVideoSource('https://notbilibili.com/video/BV18E421w7bf?p=3')).toBeNull();
  });
});

describe('video source identity', () => {
  it('ignores tracking but keeps Bilibili parts distinct', () => {
    const source = 'https://www.bilibili.com/video/BV18E421w7bf';
    expect(videoSourceIdentity(`${source}/?spm_id_from=share&p=3`)).toBe(videoSourceIdentity(`${source}?p=3&vd_source=other`));
    expect(videoSourceIdentity(`${source}?p=3`)).not.toBe(videoSourceIdentity(`${source}?p=2`));
    expect(videoSourceIdentity(source)).toBe(videoSourceIdentity(`${source}?p=1`));
    expect(videoSourceIdentity(`${source}?p=invalid`)).toBeNull();
  });

  it.each(['https://youtu.be/demo?si=share', 'https://www.youtube.com/watch?v=demo&t=30',
    'https://www.youtube.com/shorts/demo', 'https://www.youtube.com/embed/demo', 'https://www.youtube.com/live/demo'])('recognizes the same YouTube video: %s', source => {
    expect(videoSourceIdentity(source)).toBe('youtube:demo');
  });

  it.each(['https://notyoutube.com/watch?v=demo', 'https://notbilibili.com/video/BV18E421w7bf', 'file:///tmp/video.mp4', 'not a URL'])('rejects unsupported sources: %s', source => {
    expect(videoSourceIdentity(source)).toBeNull();
  });
});
