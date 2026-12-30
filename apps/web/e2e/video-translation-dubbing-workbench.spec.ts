import { execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import { basename, dirname, join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import type {
  CreatorActionResponse,
  CreatorDubbingSegment,
  CreatorJob,
  CreatorServicesConfigResponse,
  CreatorSourceUploadResponse
} from '@opencreator/protocol';
import { expect, test, type RuntimeFixture } from './fixtures/runtime.js';

const bundledBinDir = resolve(import.meta.dirname, '../../desktop/.pack/creator-runtime/krillinai/bin');
const bundledFfmpeg = join(bundledBinDir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
const bundledFfprobe = join(bundledBinDir, process.platform === 'win32' ? 'ffprobe.exe' : 'ffprobe');
const ffmpegBin = existsSync(bundledFfmpeg) ? bundledFfmpeg : 'ffmpeg';
const ffprobeBin = existsSync(bundledFfprobe) ? bundledFfprobe : 'ffprobe';

function makeToneWav(hz: number, durationSeconds: number): Buffer {
  return execFileSync(ffmpegBin, [
    '-v', 'error',
    '-f', 'lavfi',
    '-i', `sine=frequency=${hz}:sample_rate=24000:duration=${durationSeconds}`,
    '-f', 'wav',
    'pipe:1'
  ]);
}

async function setupDubbingJobWithUpstream(
  runtime: RuntimeFixture,
  outputPath: (name: string) => string,
  options: { runInitialTts?: boolean } = {}
): Promise<{
  job: CreatorJob;
  reviewVersion: number;
  rewritePrompts: Array<{ system: string; user: Record<string, unknown> }>;
  upstream: Server;
  waitStageDone(timeoutMs?: number): Promise<CreatorJob>;
}> {
  const runInitialTts = options.runInitialTts ?? true;
  const normalWav = makeToneWav(440, 0.55);
  const fastWav = makeToneWav(660, 1.07);
  const overlongWav = makeToneWav(880, 2.6);
  const rewrittenWav = makeToneWav(520, 0.8);

  const rewritePrompts: Array<{ system: string; user: Record<string, unknown> }> = [];
  const upstream = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on('data', (chunk: Buffer) => chunks.push(chunk));
    req.on('end', () => {
      const raw = Buffer.concat(chunks).toString('utf8');
      if (req.url?.startsWith('/v1/models')) {
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ object: 'list', data: [{ id: 'e2e-llm', object: 'model' }] }));
        return;
      }
      if (req.url?.startsWith('/v1/audio/speech')) {
        const body = raw ? JSON.parse(raw) as { input?: string } : {};
        const inputText = body.input ?? '';
        const wav = inputText.includes('故意触发超长草稿')
          ? overlongWav
          : inputText.includes('第二句需要稍微加速')
            ? fastWav
            : inputText.includes('精简后的第三句口播')
              ? rewrittenWav
              : normalWav;
        res.writeHead(200, { 'content-type': 'audio/wav' });
        res.end(wav);
        return;
      }
      if (req.url?.startsWith('/v1/chat/completions')) {
        const body = raw ? JSON.parse(raw) as { messages?: Array<{ role: string; content: string }> } : {};
        const system = body.messages?.find(m => m.role === 'system')?.content ?? '';
        const userRaw = body.messages?.find(m => m.role === 'user')?.content ?? '{}';
        if (system.includes('Rewrite one existing dubbed line')) {
          rewritePrompts.push({ system, user: JSON.parse(userRaw) as Record<string, unknown> });
          res.writeHead(200, { 'content-type': 'application/json' });
          res.end(JSON.stringify({
            choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ target_text: '精简后的第三句口播' }) } }]
          }));
          return;
        }
        let fallbackText = '第二句需要稍微加速。';
        try {
          const parsed = JSON.parse(userRaw) as Record<string, unknown>;
          if (typeof parsed.current_text === 'string') fallbackText = parsed.current_text;
          else if (typeof parsed.target_text === 'string') fallbackText = parsed.target_text;
        } catch {}
        res.writeHead(200, { 'content-type': 'application/json' });
        res.end(JSON.stringify({
          choices: [{ finish_reason: 'stop', message: { content: JSON.stringify({ target_text: fallbackText }) } }]
        }));
        return;
      }
      res.writeHead(404).end();
    });
  }).listen(0, '127.0.0.1');

  await once(upstream, 'listening');
  const address = upstream.address();
  if (!address || typeof address === 'string') {
    upstream.close();
    throw new Error('Upstream fixture server failed to bind');
  }
  const upstreamBaseUrl = `http://127.0.0.1:${address.port}/v1`;

  const { config: existingConfig } = await runtime.api<CreatorServicesConfigResponse>('GET', '/creator-services/config');
  await runtime.api<CreatorServicesConfigResponse>('PATCH', '/creator-services/config', {
    ...existingConfig,
    proxy: '',
    llm: {
      source: 'custom',
      baseUrl: upstreamBaseUrl,
      model: 'e2e-llm',
      apiKey: 'e2e-secret',
      jsonMode: true
    },
    tts: {
      ...existingConfig.tts,
      provider: 'openai',
      openai: {
        ...existingConfig.tts.openai,
        baseUrl: upstreamBaseUrl,
        model: 'tts-1',
        apiKey: 'e2e-secret',
        defaultVoiceId: 'alloy'
      }
    }
  });

  const sourceVideoPath = outputPath('demo-source.mp4');
  execFileSync(ffmpegBin, [
    '-v', 'error', '-y',
    '-f', 'lavfi', '-i', 'color=c=0x1e293b:s=640x360:d=4:r=25',
    '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=24000:duration=4',
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
    '-c:a', 'aac', '-shortest',
    sourceVideoPath
  ]);

  let { job } = await runtime.api<{ job: CreatorJob }>('POST', '/creator/jobs', {
    projectId: runtime.projectId,
    templateId: 'video-translation',
    templateVersion: 2,
    creationKey: `dubbing-workbench-${Date.now()}`,
    state: {
      sourceType: 'file',
      sourceLanguage: 'en',
      targetLanguage: 'zh_cn',
      dubbing: runInitialTts,
      bilingual: true,
      subtitlePosition: 'top',
      composeVideo: false,
      compositionReview: true,
      videoFormat: 'all',
      ttsProvider: 'openai',
      ttsModel: 'tts-1',
      voiceCode: 'alloy'
    }
  });

  const runtimeConfigRes = await fetch(`${runtime.origin}/.opencreator/runtime-config`);
  const { baseUrl } = await runtimeConfigRes.json() as { baseUrl: string };
  const uploadUrl = new URL(
    `${baseUrl.replace(/\/+$/, '')}/creator/jobs/${encodeURIComponent(job.id)}/source-video?${new URLSearchParams({
      expectedRevision: String(job.revision),
      fileName: 'demo-source.mp4',
      mime: 'video/mp4',
      lastModified: String(Date.now())
    }).toString()}`,
    runtime.origin
  );
  const uploadRes = await fetch(uploadUrl, {
    method: 'POST',
    headers: { 'content-type': 'application/vnd.opencreator.creator-source' },
    body: readFileSync(sourceVideoPath)
  });
  expect(uploadRes.ok).toBe(true);
  job = ((await uploadRes.json()) as CreatorSourceUploadResponse).job;

  const sourceSrt = [
    '1\n00:00:00,200 --> 00:00:01,200\nFirst normal line.\n',
    '2\n00:00:01,300 --> 00:00:02,300\nSecond fast line.\n',
    '3\n00:00:02,400 --> 00:00:03,900\nThird editable line.\n'
  ].join('\n');
  const targetSrt = [
    '1\n00:00:00,200 --> 00:00:01,200\n第一句正常台词。\n',
    '2\n00:00:01,300 --> 00:00:02,300\n第二句需要稍微加速。\n',
    '3\n00:00:02,400 --> 00:00:03,900\n第三句初始译文。\n'
  ].join('\n');

  job = (await runtime.api<CreatorActionResponse>('POST', `/creator/jobs/${encodeURIComponent(job.id)}/actions`, {
    action: 'import-subtitle',
    expectedRevision: job.revision,
    input: {
      kind: 'source_subtitle',
      fileName: 'source.srt',
      language: 'en',
      contentBase64: Buffer.from(sourceSrt, 'utf8').toString('base64')
    }
  })).job;

  job = (await runtime.api<CreatorActionResponse>('POST', `/creator/jobs/${encodeURIComponent(job.id)}/actions`, {
    action: 'import-subtitle',
    expectedRevision: job.revision,
    input: {
      kind: 'target_subtitle',
      fileName: 'target.srt',
      language: 'zh_cn',
      contentBase64: Buffer.from(targetSrt, 'utf8').toString('base64')
    }
  })).job;

  if (!runInitialTts) {
    job = (await runtime.api<CreatorActionResponse>('POST', `/creator/jobs/${encodeURIComponent(job.id)}/actions`, {
      action: 'commit-version',
      expectedRevision: job.revision,
      input: {
        baseResultVersion: Number(job.state.resultVersion ?? 1)
      }
    })).job;
  }

  const importedVersion = Number(job.state.resultVersion ?? 1);
  const waitStageDone = async (timeoutMs = 45_000) => {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      const current = (await runtime.api<{ job: CreatorJob }>('GET', `/creator/jobs/${encodeURIComponent(job.id)}`)).job;
      const active = current.stages.some(stage => stage.status === 'queued' || stage.status === 'running');
      if (!active) return current;
      await delay(150);
    }
    throw new Error('Timed out waiting for Creator stage completion');
  };

  if (runInitialTts) {
    job = (await runtime.api<CreatorActionResponse>('POST', `/creator/jobs/${encodeURIComponent(job.id)}/actions`, {
      action: 'run-stage',
      expectedRevision: job.revision,
      input: {
        stageId: 'tts',
        workflow: true,
        baseResultVersion: importedVersion,
        inputResultVersion: importedVersion
      }
    })).job;
    job = await waitStageDone();
    expect(job.stages.at(-1)?.status).toBe('succeeded');
  } else {
    job = (await runtime.api<{ job: CreatorJob }>('GET', `/creator/jobs/${encodeURIComponent(job.id)}`)).job;
  }

  return {
    job,
    reviewVersion: Number(job.state.resultVersion),
    rewritePrompts,
    upstream,
    waitStageDone
  };
}

test('配音审校工作台全链路功能验收：筛选定位、AI改写与撤销、片段联动播放、双画幅预览、台词SRT导出与双画幅成片烧录一致性', async ({ page, runtime }, testInfo) => {
  test.setTimeout(120_000);
  const { job, reviewVersion, upstream, waitStageDone } = await setupDubbingJobWithUpstream(runtime, name => testInfo.outputPath(name));

  try {
    await page.addInitScript(() => localStorage.setItem('opencreator.agent-setup-confirmed.v1', '1'));
    await runtime.openApp(page);
    await page.goto(`${runtime.origin}/#/workbench?tool=video-translation&jobId=${encodeURIComponent(job.id)}`);

    // 1. Default view shows All 3, zero horizontal overflow, and explicit target video summary
    await expect(page.getByRole('button', { name: '全部 3' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '待处理 0' })).toBeVisible();
    await expect(page.getByRole('button', { name: '语速偏快 1' })).toBeVisible();
    await expect(page.getByText('将生成：横屏成片、竖屏成片 · 双语字幕')).toBeVisible();
    const previewSubtitlesGroup = page.getByRole('group', { name: '字幕', exact: true });
    await previewSubtitlesGroup.getByRole('button', { name: '无字幕' }).click();
    await expect(page.getByText('将生成：横屏成片、竖屏成片 · 无字幕')).toBeVisible();
    await previewSubtitlesGroup.getByRole('button', { name: '译文' }).click();
    await expect(page.getByText('将生成：横屏成片、竖屏成片 · 单语字幕')).toBeVisible();
    const confirmCompose = page.getByRole('button', { name: '确认合成' });
    await expect(confirmCompose).toBeEnabled();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(1);

    // 2. Filtering preserves original segment number `02` & Find auto-reveals hidden segment `01`
    await page.getByRole('button', { name: '语速偏快 1' }).click();
    const segmentList = page.getByRole('list', { name: '片段' });
    await expect(segmentList.getByRole('listitem')).toHaveCount(1);
    await expect(segmentList.getByRole('listitem').first()).toContainText('02');
    await expect(page.getByRole('textbox', { name: '第 1 段台词' })).toHaveCount(0);

    await page.getByRole('button', { name: '查找与替换' }).click();
    await page.locator('#subtitle-editor-find-panel input').first().fill('第一句');
    await expect(page.getByRole('button', { name: '全部 3' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('textbox', { name: '第 1 段台词' })).toBeVisible();
    await page.keyboard.press('Escape');

    // 3. Blocking synthesis reason & one-click Locate Issue across filters
    const thirdEditor = page.getByRole('textbox', { name: '第 3 段台词' });
    await thirdEditor.fill('尚未重配的临时草稿');
    await expect(confirmCompose).toBeDisabled();
    await expect(page.getByText('1 段台词修改未更新配音')).toBeVisible();
    await expect(page.getByRole('button', { name: '待处理 1' })).toBeVisible();

    await page.getByRole('button', { name: '语速偏快 1' }).click();
    await expect(thirdEditor).toHaveCount(0);
    await page.getByRole('button', { name: '定位问题' }).click();
    await expect(page.getByRole('button', { name: '全部 3' })).toHaveAttribute('aria-pressed', 'true');
    await expect(thirdEditor).toBeFocused();

    // Reset draft, then test inline AI rewrite -> Undo -> AI rewrite keeping focus in place
    const row3 = segmentList.getByRole('listitem').nth(2);
    await row3.getByRole('button', { name: '撤销台词修改' }).click();
    await expect(thirdEditor).toHaveValue('第三句初始译文。');

    await row3.getByRole('button', { name: 'AI 改写并配音第 3 段' }).click();
    await expect(row3).toContainText('AI 配音已更新');
    await expect(thirdEditor).toHaveValue('精简后的第三句口播');
    await expect(row3).toHaveAttribute('data-selected', 'true');

    await row3.getByRole('button', { name: '撤销第 3 段 AI 改写' }).click();
    await expect(row3).toContainText('已恢复上一版配音');
    await expect(thirdEditor).toHaveValue('第三句初始译文。');

    await row3.getByRole('button', { name: 'AI 改写并配音第 3 段' }).click();
    await expect(row3).toContainText('AI 配音已更新');
    await expect(thirdEditor).toHaveValue('精简后的第三句口播');
    await expect(confirmCompose).toBeEnabled();

    // 4. Synchronized video + dubbing segment context playback & auto-pause
    const playSegmentBtn = page.getByRole('button', { name: '播放当前段' });
    await expect(playSegmentBtn).toBeVisible();
    await playSegmentBtn.click();
    await expect(page.getByRole('group', { name: '音轨' }).getByRole('button', { name: '配音' })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: '播放当前段' })).toHaveAttribute('aria-pressed', 'false', { timeout: 10_000 });

    // 5. Dual-format preview switching (16:9 <-> 9:16) keeps segment review list intact
    const previewRegion = page.getByRole('region', { name: '同步视频预览' });
    const playerFrame = previewRegion.locator('.video-result-player-frame');
    await expect(playerFrame).toHaveAttribute('data-ratio', '16:9');
    await previewRegion.getByRole('group', { name: '预览画幅', exact: true }).getByRole('button', { name: '竖屏 9:16' }).click();
    await expect(playerFrame).toHaveAttribute('data-ratio', '9:16');
    await expect(thirdEditor).toBeVisible();

    const styleToggle = previewRegion.getByRole('button', { name: '字幕样式' });
    if ((await styleToggle.getAttribute('aria-expanded')) !== 'true') {
      await styleToggle.click();
    }
    await previewRegion.getByRole('group', { name: '样式预览画幅', exact: true }).getByRole('button', { name: '横屏 16:9' }).click();
    await expect(playerFrame).toHaveAttribute('data-ratio', '16:9');

    // 6. Subtitle Timing mode warning notice
    const timelineRegion = page.getByRole('region', { name: '字幕时间轴' });
    const timingBtn = timelineRegion.getByRole('button', { name: '字幕时序' });
    await timingBtn.click();
    await expect(timelineRegion.getByText('调整字幕时间窗或拆分/合并字幕后，变更片段的配音需要重新生成。')).toBeVisible();
    await timingBtn.click();
    await expect(thirdEditor).toBeVisible();

    // 7. Download modified Dubbing Script SRT alongside preserved Translated SRT
    const downloadMenu = page.locator('details.subtitle-download-menu').filter({ hasText: '下载字幕' });
    await downloadMenu.locator('summary').click();
    await expect(downloadMenu.getByRole('button', { name: '译文 SRT' })).toBeVisible();
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      downloadMenu.getByRole('button', { name: '配音台词 SRT' }).click()
    ]);
    const downloadedPath = await download.path();
    expect(downloadedPath).toBeTruthy();
    const downloadedSrt = readFileSync(downloadedPath!, 'utf8');
    expect(downloadedSrt).toContain('精简后的第三句口播');
    expect(downloadedSrt).not.toContain('第三句初始译文。');

    await page.screenshot({ path: testInfo.outputPath('dubbing-workbench-ready.png') });

    // 8. Confirm Composition and verify real rendered horizontal & vertical videos + burned subtitle sync
    const stagesBeforeCompose = job.stages.length;
    await confirmCompose.click();
    const waitCompositionDone = async (timeoutMs = 90_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const current = (await runtime.api<{ job: CreatorJob }>('GET', `/creator/jobs/${encodeURIComponent(job.id)}`)).job;
        const active = current.stages.some(stage => stage.status === 'queued' || stage.status === 'running');
        const startedNewStage = current.stages.length > stagesBeforeCompose;
        if (startedNewStage && !active) return current;
        await delay(200);
      }
      throw new Error('Timed out waiting for video composition stages to complete');
    };
    const completedJob = await waitCompositionDone();
    expect(completedJob.status).toBe('completed');
    const finalVersion = Number(completedJob.state.resultVersion);
    expect(finalVersion).toBeGreaterThanOrEqual(reviewVersion);

    const horizontalArtifact = [...completedJob.artifacts].reverse().find(a => a.kind === 'horizontal_video' && a.status === 'completed');
    const verticalArtifact = [...completedJob.artifacts].reverse().find(a => a.kind === 'vertical_video' && a.status === 'completed');
    expect(horizontalArtifact?.path && existsSync(horizontalArtifact.path)).toBe(true);
    expect(verticalArtifact?.path && existsSync(verticalArtifact.path)).toBe(true);

    const probeMedia = (filePath: string) => JSON.parse(execFileSync(ffprobeBin, [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,width,height',
      '-of', 'json',
      filePath
    ], { encoding: 'utf8' })) as { streams: Array<{ codec_type: string; width?: number; height?: number }> };

    const horizontalProbe = probeMedia(horizontalArtifact!.path!);
    expect(horizontalProbe.streams.some(s => s.codec_type === 'video' && (s.width ?? 0) > (s.height ?? 0))).toBe(true);
    expect(horizontalProbe.streams.some(s => s.codec_type === 'audio')).toBe(true);

    const verticalProbe = probeMedia(verticalArtifact!.path!);
    expect(verticalProbe.streams.some(s => s.codec_type === 'video' && (s.height ?? 0) > (s.width ?? 0))).toBe(true);
    expect(verticalProbe.streams.some(s => s.codec_type === 'audio')).toBe(true);

    // Verify `timeline-dubbing.srt` in the render stage workdirs burned the updated spoken dialogue
    let jobWorkRoot = dirname(horizontalArtifact!.path!);
    while (basename(jobWorkRoot) !== job.id && dirname(jobWorkRoot) !== jobWorkRoot) {
      jobWorkRoot = dirname(jobWorkRoot);
    }
    const findFiles = (dir: string, targetName: string): string[] => {
      if (!existsSync(dir)) return [];
      const found: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) found.push(...findFiles(full, targetName));
        else if (entry.name === targetName) found.push(full);
      }
      return found;
    };
    const burnedSrts = findFiles(jobWorkRoot, 'timeline-dubbing.srt');
    expect(burnedSrts.length).toBeGreaterThanOrEqual(1);
    for (const srtFile of burnedSrts) {
      const content = readFileSync(srtFile, 'utf8');
      expect(content).toContain('精简后的第三句口播');
      expect(content).not.toContain('第三句初始译文。');
    }

    // Verify the new result version still retains all dubbing segment mappings (`dubbingSubtitleId` intact)
    const { segments: postRenderSegments } = await runtime.api<{ segments: CreatorDubbingSegment[] }>(
      'GET',
      `/creator/jobs/${encodeURIComponent(job.id)}/dubbing/${finalVersion}`
    );
    expect(postRenderSegments).toHaveLength(3);
    expect(postRenderSegments[2]?.adopted?.text).toBe('精简后的第三句口播');
  } finally {
    await new Promise<void>(resolveClose => upstream.close(() => resolveClose()));
  }
});

test('手改台词超长报错后在界面上一键触发草稿 AI 缩句重配', async ({ browser, runtime }, testInfo) => {
  test.setTimeout(90_000);
  const { job, rewritePrompts, upstream } = await setupDubbingJobWithUpstream(runtime, name => testInfo.outputPath(name));
  // Use an isolated context so Chromium's native 409 network console log on the intentional overlong check can be asserted explicitly.
  const context = await browser.newContext();
  const pageErrors: string[] = [];
  const serverErrors: string[] = [];
  const page = await context.newPage();
  page.on('pageerror', err => pageErrors.push(err.message));
  page.on('response', res => {
    if (res.status() >= 500 && !res.url().endsWith('/creator/yt-dlp/status')) {
      serverErrors.push(`${res.status()} ${res.url()}`);
    }
  });

  try {
    await page.addInitScript(() => localStorage.setItem('opencreator.agent-setup-confirmed.v1', '1'));
    await runtime.openApp(page);
    await page.goto(`${runtime.origin}/#/workbench?tool=video-translation&jobId=${encodeURIComponent(job.id)}`);

    const segmentList = page.getByRole('list', { name: '片段' });
    const thirdEditor = page.getByRole('textbox', { name: '第 3 段台词' });
    await expect(thirdEditor).toBeVisible();
    await thirdEditor.fill('这是一段故意触发超长草稿限制的台词');
    await page.getByRole('button', { name: '重新生成第 3 段配音' }).click();

    const row3 = segmentList.getByRole('listitem').nth(2);
    const alert = row3.getByRole('alert');
    await expect(alert).toContainText('这段配音超出时间窗，请缩短台词。');

    await alert.getByRole('button', { name: 'AI 改写并配音' }).click();
    await expect(row3).toContainText('AI 配音已更新');
    await expect(thirdEditor).toHaveValue('精简后的第三句口播');
    await expect(page.getByRole('button', { name: '确认合成' })).toBeEnabled();

    expect(rewritePrompts.at(-1)?.user.currentText).toBe('这是一段故意触发超长草稿限制的台词');
    expect(rewritePrompts.at(-1)?.system).toContain('Shorten the wording while preserving meaning.');
    expect(pageErrors).toEqual([]);
    expect(serverErrors).toEqual([]);
  } finally {
    await context.close();
    await new Promise<void>(resolveClose => upstream.close(() => resolveClose()));
  }
});

test('仅完成翻译未开启配音时：不展示分段配音空壳，两步直达添加并生成配音后平滑切入审校工作台', async ({ page, runtime }, testInfo) => {
  test.setTimeout(90_000);
  const { job, upstream, waitStageDone } = await setupDubbingJobWithUpstream(
    runtime,
    name => testInfo.outputPath(name),
    { runInitialTts: false }
  );

  try {
    await page.addInitScript(() => localStorage.setItem('opencreator.agent-setup-confirmed.v1', '1'));
    await runtime.openApp(page);
    await page.goto(`${runtime.origin}/#/workbench?tool=video-translation&jobId=${encodeURIComponent(job.id)}`);

    const previewSection = page.getByRole('region', { name: '同步视频预览' });
    await expect(page.getByRole('textbox', { name: '横屏字幕 1' })).toHaveValue('第一句正常台词。');

    // Empty segmented dubbing shell must not appear before dubbing exists
    await expect(page.getByText('分段配音')).toHaveCount(0);
    await expect(page.getByRole('button', { name: /待处理/ })).toHaveCount(0);
    await expect(page.getByRole('button', { name: '确认合成' })).toBeEnabled();

    // Direct entry points are exposed in header, workflow steps, and audio track bar
    const addDubbingBtn = previewSection.getByRole('button', { name: '添加配音' });
    await expect(addDubbingBtn).toBeVisible();
    await expect(page.getByRole('list', { name: '视频翻译进度' }).getByRole('button', { name: '配音' })).toBeEnabled();
    await expect(previewSection.getByRole('group', { name: '音轨' }).getByRole('button', { name: '配音' })).toBeEnabled();

    // Step 1: Click "添加配音" -> drawer opens with "启用配音" already on and "生成配音" CTA inside drawer
    await addDubbingBtn.click();
    const drawer = page.locator('#subtitle-review-settings');
    await expect(drawer.getByRole('switch', { name: '启用配音' })).toBeChecked();
    await expect(page.getByRole('button', { name: '生成配音' })).toHaveCount(1);
    const generateBtn = drawer.getByRole('button', { name: '生成配音' });
    await expect(generateBtn).toBeEnabled();
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth))
      .toBeLessThanOrEqual(1);

    // Step 2: Click "生成配音" inside drawer -> runs TTS without video composition and transitions into segment review
    await generateBtn.click();
    await expect(page.getByRole('button', { name: '全部 3' })).toHaveAttribute('aria-pressed', 'true', { timeout: 30_000 });
    const updatedJob = await waitStageDone();
    expect(updatedJob.stages.at(-1)?.stageId).toBe('tts');
    expect(updatedJob.stages.at(-1)?.status).toBe('succeeded');
    await expect(page.getByRole('button', { name: '待处理 0' })).toBeVisible();
    await expect(page.getByRole('button', { name: '确认合成' })).toBeEnabled();
  } finally {
    await new Promise<void>(resolveClose => upstream.close(() => resolveClose()));
  }
});

test('配音后选择无字幕确认合成：预览与设置抽屉同步隐藏字幕，成片仅替换配音音轨且不生成 ASS 字幕', async ({ page, runtime }, testInfo) => {
  test.setTimeout(120_000);
  const { job, upstream } = await setupDubbingJobWithUpstream(runtime, name => testInfo.outputPath(name));

  try {
    await page.addInitScript(() => localStorage.setItem('opencreator.agent-setup-confirmed.v1', '1'));
    await runtime.openApp(page);
    await page.goto(`${runtime.origin}/#/workbench?tool=video-translation&jobId=${encodeURIComponent(job.id)}`);

    const previewRegion = page.getByRole('region', { name: '同步视频预览' });
    const previewSubtitlesGroup = previewRegion.getByRole('group', { name: '字幕', exact: true });
    await expect(previewRegion.locator('.subtitle-editor-styled-overlay')).toHaveCount(1);

    await previewSubtitlesGroup.getByRole('button', { name: '无字幕' }).click();
    await expect(previewSubtitlesGroup.getByRole('button', { name: '无字幕' })).toHaveAttribute('aria-pressed', 'true');
    await expect(previewRegion.locator('.subtitle-editor-styled-overlay')).toHaveCount(0);
    await expect(page.getByText('将生成：横屏成片、竖屏成片 · 无字幕')).toBeVisible();

    const styleToggle = previewRegion.getByRole('button', { name: '字幕样式' });
    if ((await styleToggle.getAttribute('aria-expanded')) !== 'true') {
      await styleToggle.click();
    }
    const drawer = page.locator('#subtitle-review-settings');
    await expect(drawer.getByRole('group', { name: '成片字幕' }).getByRole('button', { name: '无字幕' }))
      .toHaveAttribute('aria-pressed', 'true');
    await expect(drawer.getByText('合成视频将仅替换配音音轨，不烧录硬字幕；SRT 字幕文件仍可随时下载。')).toBeVisible();

    const stagesBeforeCompose = job.stages.length;
    await page.getByRole('button', { name: '确认合成' }).click();
    const waitCompositionDone = async (timeoutMs = 90_000) => {
      const deadline = Date.now() + timeoutMs;
      while (Date.now() < deadline) {
        const current = (await runtime.api<{ job: CreatorJob }>('GET', `/creator/jobs/${encodeURIComponent(job.id)}`)).job;
        const active = current.stages.some(stage => stage.status === 'queued' || stage.status === 'running');
        if (current.stages.length > stagesBeforeCompose && !active) return current;
        await delay(200);
      }
      throw new Error('Timed out waiting for no-subtitle video composition stages to complete');
    };
    const completedJob = await waitCompositionDone();
    expect(completedJob.status).toBe('completed');
    expect(completedJob.state.embedSubtitles).toBe(false);

    const horizontalArtifact = [...completedJob.artifacts].reverse().find(a => a.kind === 'horizontal_video' && a.status === 'completed');
    const verticalArtifact = [...completedJob.artifacts].reverse().find(a => a.kind === 'vertical_video' && a.status === 'completed');
    expect(horizontalArtifact?.path && existsSync(horizontalArtifact.path)).toBe(true);
    expect(verticalArtifact?.path && existsSync(verticalArtifact.path)).toBe(true);

    const probeMedia = (filePath: string) => JSON.parse(execFileSync(ffprobeBin, [
      '-v', 'error',
      '-show_entries', 'stream=codec_type,width,height',
      '-of', 'json',
      filePath
    ], { encoding: 'utf8' })) as { streams: Array<{ codec_type: string; width?: number; height?: number }> };

    const horizontalProbe = probeMedia(horizontalArtifact!.path!);
    expect(horizontalProbe.streams.some(s => s.codec_type === 'video' && (s.width ?? 0) > (s.height ?? 0))).toBe(true);
    expect(horizontalProbe.streams.some(s => s.codec_type === 'audio')).toBe(true);

    const verticalProbe = probeMedia(verticalArtifact!.path!);
    expect(verticalProbe.streams.some(s => s.codec_type === 'video' && (s.height ?? 0) > (s.width ?? 0))).toBe(true);
    expect(verticalProbe.streams.some(s => s.codec_type === 'audio')).toBe(true);

    let jobWorkRoot = dirname(horizontalArtifact!.path!);
    while (basename(jobWorkRoot) !== job.id && dirname(jobWorkRoot) !== jobWorkRoot) {
      jobWorkRoot = dirname(jobWorkRoot);
    }
    const findAssFiles = (dir: string): string[] => {
      if (!existsSync(dir)) return [];
      const found: string[] = [];
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) found.push(...findAssFiles(full));
        else if (entry.name.endsWith('.ass')) found.push(full);
      }
      return found;
    };
    expect(findAssFiles(jobWorkRoot)).toEqual([]);
  } finally {
    await new Promise<void>(resolveClose => upstream.close(() => resolveClose()));
  }
});
