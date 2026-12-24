import { changeControl } from '../../test/select-option.js';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { normalizePageIssue } from '../issues/page-issue-state.js';
import type {
  CreatorActionRequest,
  CreatorArtifact,
  CreatorJob,
  CreatorJson,
  GatewayAccountState,
  GatewayImageCatalog
} from '@opencreator/protocol';
import { createDefaultCreatorServicesConfig } from '@opencreator/protocol';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import type { AppLanguage } from '../../i18n/language.js';
import ImageGenerationWorkspace from './ImageGenerationWorkspace.js';
import { CreatorSessionProvider, useOptionalCreatorSession, type CreatorSessionContextValue } from './creator-session-store.js';
import { OfficialServicesContext } from './official-services.js';

describe('ImageGenerationWorkspace', () => {
  it.each([
    { provider: 'gemini' as const, model: 'gemini-2.5-flash-image', ratios: 10, resolutions: [], qualities: [] },
    { provider: 'gemini' as const, model: 'gemini-3-pro-image-preview', ratios: 10, resolutions: ['1K', '2K', '4K'], qualities: [] },
    { provider: 'gemini' as const, model: 'gemini-3.1-flash-image-preview', ratios: 14, resolutions: ['1K', '2K', '4K', '512'], qualities: [] },
    { provider: 'jimeng' as const, model: 'doubao-seedream-4-0-250828', ratios: 10, resolutions: ['2K', '4K'], qualities: [] },
    { provider: 'kling' as const, model: 'kling-v2-1', ratios: 7, resolutions: [], qualities: [] },
    { provider: 'openai' as const, model: 'gpt-image-2', ratios: 9, resolutions: ['1K', '2K'], qualities: ['low', 'medium', 'high', 'auto'] },
    { provider: 'openai' as const, model: 'gpt-image-2.5-sunburst', ratios: 9, resolutions: ['1K', '2K'], qualities: ['low', 'medium', 'high', 'xhigh', 'max', 'auto'] },
    { provider: 'openai' as const, model: 'custom-model', ratios: 0, resolutions: [], qualities: [] }
  ])('matches manual controls to $model', async ({ provider, model, ratios, resolutions, qualities }) => {
    const fixture = createFixture();
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = provider;
    config.image[provider].model = model;
    const getConfig = vi.fn(async () => ({ config }));
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'A city', provider, providerSource: 'user' } }, { getConfig });
    await act(async () => { await Promise.resolve(); });
    const settings = openImageSettings();
    const format = within(settings).queryByRole('radiogroup', { name: '图片画幅' });
    if (ratios) expect(within(format!).getAllByRole('radio')).toHaveLength(ratios);
    else expect(format).not.toBeInTheDocument();
    for (const [label, values] of [['分辨率', resolutions], ['图片质量', qualities]] as const) {
      const control = within(settings).queryByRole('radiogroup', { name: label });
      if (values.length) expect(within(control!).getAllByRole('radio').map(option => option.getAttribute('data-value'))).toEqual(values);
      else expect(control).not.toBeInTheDocument();
    }
    expect(getConfig).toHaveBeenCalledOnce();
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('submits the configured local Gemini model settings', async () => {
    const fixture = createFixture();
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'gemini';
    config.image.gemini.model = 'gemini-3-pro-image-preview';
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'A city', provider: 'gemini', providerSource: 'user' } }, { getConfig: async () => ({ config }) });
    const settings = openImageSettings();
    await within(settings).findByRole('radiogroup', { name: '分辨率' });
    chooseImageSetting('图片画幅', '21:9');
    chooseImageSetting('分辨率', '4K');
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ action: 'run-stage' })));
    expect(fixture.currentJob().state)
      .toMatchObject({ aspectRatio: '21:9', resolution: '4K', modelQuality: '' });
    expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务');
  });

  it('does not invent a fallback model when the configured Codex service is unavailable', async () => {
    const fixture = createFixture({ pending: true });
    const config = createDefaultCreatorServicesConfig();
    renderWorkspace(fixture, fixture.currentJob(), {
      getConfig: vi.fn(async () => ({ config, configuredCredentials: [] })),
      getCodexImageStatus: vi.fn(async () => ({ ready: false }))
    });

    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('选择模型'));
    expect(screen.queryByText('GPT Image')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: '提示词' }), { target: { value: 'A city' } });
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请先在设置中配置可用的本地生图服务');
    expect(fixture.ensureJob).not.toHaveBeenCalled();
  });

  it('persists an inherited provider together with its model parameters when generating an existing draft', async () => {
    const fixture = createFixture();
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'gemini';
    config.image.gemini.model = 'gemini-3-pro-image-preview';
    renderWorkspace(fixture, fixture.currentJob(), { getConfig: async () => ({ config }) });
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    fireEvent.change(screen.getByRole('textbox', { name: '提示词' }), { target: { value: 'A city' } });
    openImageSettings();
    chooseImageSetting('图片画幅', '16:9');
    chooseImageSetting('分辨率', '4K');
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ action: 'run-stage' })));
    expect(fixture.currentJob().state).toMatchObject({ provider: 'gemini', aspectRatio: '16:9', resolution: '4K' });
  });

  it('uses official image metadata and constrains candidate count to the selected model', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = { source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@test', verified: true }, bindingVersion: '1', models: [{ id: 'vendor/image', modality: 'image', capabilities: [], imageOptions: { aspectRatios: ['16:9', '9:16'], resolutions: ['1K', '2K'], qualities: ['standard', 'hd'], outputFormats: ['jpeg'], maxImages: 1, maxReferences: 0 } }], activationError: null };
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'city', currentStep: 1, furthestStep: 1 } }, { getConfig: vi.fn() }, state);
    const settings = openImageSettings();
    expect(screen.getByRole('radio', { name: '16:9' })).toHaveAttribute('aria-checked', 'true');
    expect(within(settings).getByRole('radiogroup', { name: '图片质量' })).toHaveTextContent('标准高清');
    chooseImageSetting('分辨率', '2K');
    chooseImageSetting('图片质量', '高清');
    expect(screen.queryByRole('radio', { name: '4 张' })).not.toBeInTheDocument();
    expect(screen.getByRole('radio', { name: '1 张' })).toHaveAttribute('aria-checked', 'true');
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalled());
    const update = fixture.applyAction.mock.calls.find(([, request]) => request.action === 'update-settings');
    expect(update?.[1].input.patch).toMatchObject({ aspectRatio: '16:9', resolution: '2K', officialQuality: 'hd', candidateCount: 1 });
  });
  it('keeps image settings accessible when a catalog model has no selectable parameters', () => {
    const fixture = createFixture({ pending: true });
    const state: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'a', email: 'a@test', verified: true }, bindingVersion: '1', activationError: null,
      models: [{ id: 'gpt-image-2.6-flare', catalogSchema: 2, modality: 'image', capabilities: ['generate', 'edit'],
        imageOptions: { imagesPerRequest: 1, maxImages: 1, maxReferences: 1 } }]
    };
    renderWorkspace(fixture, fixture.currentJob(), undefined, state);

    expect(screen.getByRole('button', { name: '选择模型 gpt-image-2.6-flare' })).toHaveAttribute('aria-pressed', 'true');
    const settings = openImageSettings();
    expect(within(settings).getByRole('radio', { name: '1 张' })).toHaveAttribute('aria-checked', 'true');
    expect(within(settings).queryByRole('radiogroup', { name: '图片画幅' })).not.toBeInTheDocument();
    expect(screen.getByRole('complementary', { name: '任务摘要' })).not.toHaveTextContent('默认');
    expect(screen.getByRole('button', { name: '开始生成' })).toBeInTheDocument();
  });

  it('omits unavailable image parameters from the settings summary', () => {
    const fixture = createFixture({ pending: true });
    const state: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'a', email: 'a@test', verified: true }, bindingVersion: '1', activationError: null,
      models: [{ id: 'image-with-format', catalogSchema: 2, modality: 'image', capabilities: ['generate'],
        imageOptions: { aspectRatios: ['1:1', '16:9'], maxImages: 1, maxReferences: 0 } }]
    };
    renderWorkspace(fixture, fixture.currentJob(), undefined, state);

    const trigger = screen.getByRole('button', { name: '图片设置' });
    expect(trigger).toHaveTextContent('1:1');
    expect(trigger).not.toHaveTextContent('默认');
    const settings = openImageSettings();
    expect(within(settings).getByRole('radiogroup', { name: '图片画幅' })).toBeInTheDocument();
    expect(within(settings).queryByRole('radiogroup', { name: '分辨率' })).not.toBeInTheDocument();
    expect(within(settings).queryByRole('radiogroup', { name: '图片质量' })).not.toBeInTheDocument();
  });
  it('shows a four-image batch as four images and clears unsupported references before submission', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = { source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@test', verified: true }, bindingVersion: '1', models: [{ id: 'midjourney-v8.2', catalogSchema: 2, modality: 'image', capabilities: ['generate'], imageOptions: { maxImages: 1, imagesPerRequest: 4, maxReferences: 0 } }], activationError: null };
    const reference = { ...imageArtifact('creator_job_image_ui', 1, new Date().toISOString()), kind: 'reference_image' as const };
    renderWorkspace(fixture, { ...fixture.currentJob(), artifacts: [reference], state: { prompt: 'city', currentStep: 1, furthestStep: 1, referenceImageArtifactId: reference.id } }, { getConfig: vi.fn() }, state);
    const settings = openImageSettings();
    expect(within(settings).getByRole('radio', { name: '4 张' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('complementary', { name: '任务摘要' })).toHaveTextContent('4 张');
    expect(screen.queryByLabelText('上传图像生成参考图')).not.toBeInTheDocument();
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ action: 'update-settings', input: expect.objectContaining({ patch: expect.objectContaining({ referenceImageArtifactId: null }) }) })));
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({ action: 'run-stage' })));
    expect(fixture.currentJob().state.candidateCount).toBe(1);
    expect(fixture.uploadReferenceImage).not.toHaveBeenCalled();
  });
  it('allows only official image choices and submits the task choice without changing defaults', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = { source: 'gateway', authState: 'signed_in', activationState: 'ready', account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1', selectedModels: { image: 'official/first' }, models: [{ id: 'official/first', modality: 'image', capabilities: [] }, { id: 'official/second', modality: 'image', capabilities: ['edit'] }], activationError: null };
    const getConfig = vi.fn();
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'city skyline', provider: 'codex-native', currentStep: 1, furthestStep: 1 } }, { getConfig }, state);
    const model = screen.getByRole('combobox', { name: '图片模型' });
    fireEvent.click(model);
    expect(within(screen.getByRole('listbox', { name: '图片模型' })).getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual(['first', 'second']);
    expect(screen.queryByRole('combobox', { name: '模型' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('option', { name: 'second' }));
    await waitFor(() => expect(model).toHaveValue('second'));
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith('creator_job_image_ui', expect.objectContaining({ action: 'run-stage', input: { stageId: 'generate' } })));
    const update = fixture.applyAction.mock.calls.find(([, request]) => request.action === 'update-settings');
    expect(update?.[1].input.patch).toMatchObject({ provider: 'openai', officialModels: { image: 'official/second' } });
    expect(state.selectedModels?.image).toBe('official/first');
    expect(getConfig).not.toHaveBeenCalled();
  });

  it('defaults a new official image draft to the first listed model without saving it', async () => {
    const fixture = createFixture({ pending: true });
    const state: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1',
      activationError: null, selectedModels: {}, models: [
        { id: 'openai/gpt-image-2', name: 'GPT Image 2', vendor: 'OpenAI', modality: 'image', capabilities: [] },
        { id: 'google/nano-banana', name: 'Nano Banana', vendor: 'Google', modality: 'image', capabilities: [] }
      ]
    };
    renderWorkspace(fixture, fixture.currentJob(), undefined, state);

    const model = screen.getByRole('combobox', { name: '图片模型' });
    expect(model).toHaveValue('GPT Image 2');
    fireEvent.click(model);
    expect(within(screen.getByRole('listbox', { name: '图片模型' })).getAllByRole('option')[0]).toHaveAccessibleName('GPT Image 2');
    await new Promise(resolve => setTimeout(resolve, 400));
    expect(fixture.ensureJob).not.toHaveBeenCalled();
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('keeps the account image model when it differs from the first listed model', () => {
    const fixture = createFixture({ pending: true });
    const state: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1',
      activationError: null, selectedModels: { image: 'google/nano-banana' }, models: [
        { id: 'openai/gpt-image-2', name: 'GPT Image 2', vendor: 'OpenAI', modality: 'image', capabilities: [] },
        { id: 'google/nano-banana', name: 'Nano Banana', vendor: 'Google', modality: 'image', capabilities: [] }
      ]
    };
    renderWorkspace(fixture, fixture.currentJob(), undefined, state);

    expect(screen.getByRole('combobox', { name: '图片模型' })).toHaveValue('Nano Banana');
  });

  it('lets a signed-in user choose a cached image model while the gateway is unavailable', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = {
      source: 'gateway', transport: 'gateway', authState: 'signed_in', activationState: 'blocked',
      account: { id: 'a', email: 'a@example.test', verified: true }, bindingVersion: 'a:1',
      activationError: { code: 'gateway_unavailable', message: 'Connection reset' },
      selectedModels: {}, models: [
        { id: 'official/first', modality: 'image', capabilities: [] },
        { id: 'official/second', modality: 'image', capabilities: [] }
      ]
    };
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'city skyline' } }, undefined, state);

    const model = screen.getByRole('combobox', { name: '图片模型' });
    expect(model).toBeEnabled();
    fireEvent.click(model);
    fireEvent.click(screen.getByRole('option', { name: 'second' }));
    await waitFor(() => expect(fixture.currentJob().state.officialModels).toMatchObject({ image: 'official/second' }));
    expect(screen.getByRole('button', { name: '选择模型 first' })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('alert')).toHaveTextContent('官方图片服务暂不可用');
    expect(fixture.applyAction.mock.calls.every(([, request]) => request.action !== 'run-stage')).toBe(true);
  });

  beforeEach(() => {
    Object.defineProperty(URL, 'createObjectURL', {
      configurable: true,
      value: vi.fn(() => 'blob:image-generation-reference')
    });
    Object.defineProperty(URL, 'revokeObjectURL', {
      configurable: true,
      value: vi.fn()
    });
  });

  it('validates and submits prompt and settings directly without persisting wizard steps', async () => {
    const fixture = createFixture();
    renderWorkspace(fixture);
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请先描述需要生成的画面');
    expect(fixture.applyAction).not.toHaveBeenCalled();
    fireEvent.change(screen.getByRole('textbox', { name: '提示词' }), { target: { value: '  A coastal landscape  ' } });
    openImageSettings();
    chooseImageSetting('图片画幅', '3:2');
    chooseImageSetting('图片质量', '高清');
    fireEvent.click(screen.getByRole('radio', { name: '4 张' }));
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith('creator_job_image_ui', expect.objectContaining({ action: 'run-stage' })));
    const updates = fixture.applyAction.mock.calls.filter(([, request]) => request.action === 'update-settings');
    expect(updates.at(-1)?.[1].input.patch).toMatchObject({ prompt: 'A coastal landscape', aspectRatio: '3:2', modelQuality: 'high', candidateCount: 4 });
    for (const [, request] of updates) {
      expect(request.input.patch).not.toHaveProperty('currentStep');
      expect(request.input.patch).not.toHaveProperty('furthestStep');
    }
  });

  it('previews, removes and reselects the same reference file in the single form', async () => {
    const fixture = createFixture();
    renderWorkspace(fixture);
    const input = screen.getByLabelText('上传图像生成参考图');
    const image = new File([png('reference')], 'reference.png', { type: 'image/png' });
    changeControl(input, { target: { files: [image] } });
    expect(await screen.findByRole('img', { name: '图像生成参考图' })).toBeVisible();
    expect(document.querySelector('.image-generation-reference')).not.toHaveTextContent('reference.png');
    expect(document.querySelector('.image-generation-reference')).toHaveTextContent('1/1');
    fireEvent.click(screen.getByRole('button', { name: '移除参考图' }));
    expect(screen.queryByRole('img', { name: '图像生成参考图' })).not.toBeInTheDocument();
    changeControl(input, { target: { files: [image] } });
    expect(await screen.findByRole('img', { name: '图像生成参考图' })).toBeVisible();
    expect(input).toHaveValue('');
  });

  it('prevents duplicate submissions and settings changes while a reference uploads', async () => {
    const fixture = createFixture();
    let release!: () => void;
    const pendingUpload = new Promise<void>(resolve => { release = resolve; });
    const upload = fixture.uploadReferenceImage.getMockImplementation()!;
    fixture.uploadReferenceImage.mockImplementationOnce(async (...args) => {
      await pendingUpload;
      return upload(...args);
    });
    renderWorkspace(fixture);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    const form = screen.getByRole('form', { name: '图像生成' });
    fireEvent.change(screen.getByRole('textbox', { name: '提示词' }), { target: { value: 'A landscape' } });
    changeControl(screen.getByLabelText('上传图像生成参考图'), {
      target: { files: [new File([png('reference')], 'reference.png', { type: 'image/png' })] }
    });
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.uploadReferenceImage).toHaveBeenCalledOnce());
    expect(screen.getByRole('textbox', { name: '提示词' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '正在生成' })).toBeDisabled();
    expect(screen.getByRole('button', { name: '图片设置' })).toBeDisabled();
    fireEvent.submit(form);
    await act(async () => { release(); });
    await waitFor(() => expect(fixture.applyAction.mock.calls.filter(([, request]) => request.action === 'run-stage')).toHaveLength(1));
    expect(fixture.uploadReferenceImage).toHaveBeenCalledOnce();
    expect(screen.getByRole('button', { name: '开始生成' })).toBeEnabled();
  });

  it.each([
    { language: 'zh-CN' as const, form: '图像生成', prompt: '提示词', format: '图片画幅', settings: '图片设置', generate: '开始生成', clear: '清空提示词', summary: '任务摘要' },
    { language: 'en-US' as const, form: 'Image Generation', prompt: 'Prompt', format: 'Image format', settings: 'Image settings', generate: 'Generate', clear: 'Clear prompt', summary: 'Task summary' },
    { language: 'sv-SE' as const, form: 'Bildgenerering', prompt: 'Prompt', format: 'Bildformat', settings: 'Bildinställningar', generate: 'Generera', clear: 'Rensa prompt', summary: 'Uppgiftssammanfattning' }
  ])('localizes the single-page controls and task summary in $language', copy => {
    const fixture = createFixture();
    renderWorkspace(fixture, fixture.currentJob(), undefined, undefined, copy.language);
    const form = screen.getByRole('form', { name: copy.form });
    expect(within(form).getByRole('textbox', { name: copy.prompt })).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: copy.settings })).toBeInTheDocument();
    expect(within(form).getByRole('button', { name: copy.generate })).toBeEnabled();
    expect(within(form).getByRole('button', { name: copy.clear })).toBeDisabled();
    expect(within(openImageSettings(copy.settings)).getByRole('radiogroup', { name: copy.format })).toBeInTheDocument();
    expect(within(screen.getByRole('complementary', { name: 'OpenCreator' })).getByRole('complementary', { name: copy.summary })).toBeInTheDocument();
  });

  it('places model selection in the bottom toolbar and the reference upload beside the prompt', () => {
    const fixture = createFixture({ pending: true });
    renderWorkspace(fixture);
    const workspace = screen.getByRole('region', { name: '图像生成 操作区' });
    const prompt = within(workspace).getByRole('textbox', { name: '提示词' });
    const referenceUpload = within(workspace).getByLabelText('上传图像生成参考图');
    const editor = prompt.closest('.image-generation-editor');
    const model = within(workspace).getByRole('combobox', { name: '模型' });

    expect(editor).toContainElement(referenceUpload);
    expect(editor).toHaveTextContent('JPG、PNG、WebP，最大 20 MB');
    expect(editor).toHaveTextContent('0/1');
    expect(model.closest('.image-generation-action-bar')).not.toBeNull();
    expect(prompt).toHaveAttribute('rows', '5');
    expect(referenceUpload.compareDocumentPosition(prompt) & Node.DOCUMENT_POSITION_FOLLOWING)
      .not.toBe(0);
  });

  it.each([
    { language: 'zh-CN' as const, model: '模型', login: '登录后使用' },
    { language: 'en-US' as const, model: 'Model', login: 'Sign in to use' },
    { language: 'el-GR' as const, model: 'Μοντέλο', login: 'Sign in to use' }
  ])('searches the public image catalog without submitting in $language', async copy => {
    const fixture = createFixture({ pending: true });
    const catalog = { models: [
      { id: 'openai/image-2', name: 'Image 2', vendor: 'OpenAI', modality: 'image', capabilities: [], imageOptions: { aspectRatios: ['1:1'], resolutions: ['1K'], maxImages: 1, maxReferences: 0 } },
      { id: 'bytedance/seedream', name: 'Seedream', vendor: 'ByteDance', modality: 'image', capabilities: [] }
    ] };
    renderWorkspace(fixture, fixture.currentJob(), undefined, undefined, copy.language, false, { getImageCatalog: async () => catalog });
    const model = screen.getByRole('combobox', { name: copy.model });
    expect(model.tagName).toBe('INPUT');
    fireEvent.click(model);
    await screen.findByRole('option', { name: 'Seedream' });
    const list = screen.getByRole('listbox', { name: copy.model });
    expect(within(list).getAllByRole('option')).toHaveLength(3);
    expect(within(list).queryByRole('group')).not.toBeInTheDocument();
    expect(within(list).getAllByRole('option').map(option => option.getAttribute('aria-label'))).toEqual([
      copy.language === 'zh-CN' ? '本地生图服务' : 'Local image service', 'Image 2', 'Seedream'
    ]);
    expect(within(list).getByRole('option', { name: 'Image 2' }).querySelector('[data-brand="openai"] img')).not.toBeNull();
    const imageCard = screen.getByRole('button', { name: copy.language === 'zh-CN' ? '选择模型 Image 2' : 'Use model Image 2' });
    expect(imageCard).not.toHaveTextContent('1:1');
    expect(imageCard).not.toHaveTextContent('1K');
    const seedream = within(list).getByRole('option', { name: 'Seedream' });
    expect(seedream.querySelector('[data-brand="bytedance"] img')).not.toBeNull();
    expect(list).not.toHaveTextContent(copy.login);
    fireEvent.click(seedream);
    expect(model).toHaveValue('Seedream');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(fixture.ensureJob).not.toHaveBeenCalled();
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('shows the configured local service and public catalog cards without generating', async () => {
    const fixture = createFixture();
    renderWorkspace(fixture, fixture.currentJob(), undefined, undefined, 'zh-CN', false, { getImageCatalog: async () => ({ models: [
      { id: 'grok-imagine-image', name: 'Grok Imagine', vendor: 'xAI', modality: 'image', capabilities: [] },
      { id: 'grok-imagine-image-2.0', name: 'Grok Imagine 2', vendor: 'Others', modality: 'image', capabilities: [] }
    ] }) });
    const popular = screen.getByRole('region', { name: '图片模型' });
    await screen.findByRole('button', { name: '选择模型 本地生图服务' });
    expect(within(popular).getAllByRole('button')).toHaveLength(1);
    fireEvent.click(screen.getByRole('combobox', { name: '模型' }));
    await screen.findByRole('button', { name: '选择模型 Grok Imagine 2' });
    expect(within(popular).getAllByRole('button')).toHaveLength(3);
    expect(within(popular).queryByRole('group')).not.toBeInTheDocument();
    expect(within(popular).getAllByRole('button').map(button => button.getAttribute('aria-label'))).toEqual([
      '选择模型 本地生图服务', '选择模型 Grok Imagine', '选择模型 Grok Imagine 2'
    ]);
    expect(screen.getAllByRole('button', { name: /^使用模版 / })).toHaveLength(6);

    expect(screen.getByRole('button', { name: '选择模型 本地生图服务' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '选择模型 Grok Imagine' })).not.toHaveTextContent('登录后使用');

    fireEvent.click(screen.getByRole('button', { name: '使用模版 雪山小屋' }));
    expect(screen.getByRole<HTMLTextAreaElement>('textbox', { name: '提示词' }).value).toMatch(/^雪山深处的一座红色木屋/);
    await waitFor(() => expect(fixture.currentJob().state.prompt).toMatch(/^雪山深处的一座红色木屋/));
    expect(fixture.currentJob().state.aspectRatio).toBe('16:9');
    expect(fixture.applyAction.mock.calls.every(([, request]) => request.action !== 'run-stage')).toBe(true);
  });

  it('loads the public catalog on model open and retries silently on the next open', async () => {
    const fixture = createFixture();
    const getImageCatalog = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValue({
      models: [{ id: 'vendor/image', name: 'Catalog Image', modality: 'image', capabilities: [] }]
    });
    renderWorkspace(fixture, fixture.currentJob(), undefined, undefined, 'zh-CN', false, { getImageCatalog });
    await screen.findByRole('button', { name: '选择模型 本地生图服务' });
    expect(getImageCatalog).not.toHaveBeenCalled();
    const model = screen.getByRole('combobox', { name: '模型' });
    fireEvent.click(model);
    await waitFor(() => expect(getImageCatalog).toHaveBeenCalledOnce());
    expect(model).toHaveValue('');
    expect(within(screen.getByRole('listbox', { name: '模型' })).getAllByRole('option')).toHaveLength(1);
    await act(async () => { await Promise.resolve(); });
    expect(screen.queryByText('官方图片模型目录加载失败')).not.toBeInTheDocument();
    expect(screen.queryByText('图片模型目录加载失败')).not.toBeInTheDocument();
    fireEvent.keyDown(model, { key: 'Escape' });
    fireEvent.click(model);
    expect(await screen.findByRole('button', { name: '选择模型 Catalog Image' })).toBeInTheDocument();
    expect(getImageCatalog).toHaveBeenCalledTimes(2);
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('shows a cached public image catalog immediately while it refreshes', () => {
    const fixture = createFixture();
    const catalog = { models: [{ id: 'vendor/cached-image', name: 'Cached Image', vendor: 'Vendor', modality: 'image' as const, capabilities: [] }] };
    const getImageCatalog = vi.fn(() => new Promise<typeof catalog>(() => undefined));
    renderWorkspace(fixture, fixture.currentJob(), undefined, undefined, 'zh-CN', false, {
      getCachedImageCatalog: () => catalog, getImageCatalog
    });
    expect(screen.queryByText('正在加载官方图片模型…')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('combobox', { name: '模型' }));
    expect(screen.getByRole('option', { name: 'Cached Image' })).toBeInTheDocument();
    expect(getImageCatalog).toHaveBeenCalledOnce();
  });

  it('keeps an in-flight public catalog request through account state changes', async () => {
    let resolveCatalog!: (catalog: GatewayImageCatalog) => void;
    const catalog = new Promise<GatewayImageCatalog>(resolve => { resolveCatalog = resolve; });
    const getImageCatalog = vi.fn(() => catalog);
    const service = { getImageCatalog };
    const state: GatewayAccountState = {
      source: 'manual', authState: 'signed_out', activationState: 'inactive',
      account: null, bindingVersion: null, activationError: null, selectedModels: {}, models: []
    };
    const content = (gatewayState: GatewayAccountState | null) => (
      <LanguageProvider initialPreference="zh-CN">
        <OfficialServicesContext.Provider value={gatewayState}>
          <ImageGenerationWorkspace onBack={vi.fn()} gatewayAccountService={service as never} />
        </OfficialServicesContext.Provider>
      </LanguageProvider>
    );
    const view = render(content(state));
    fireEvent.click(screen.getByRole('combobox', { name: '模型' }));
    await waitFor(() => expect(getImageCatalog).toHaveBeenCalledOnce());
    expect(screen.queryByText('正在加载官方图片模型…')).not.toBeInTheDocument();
    view.rerender(content(null));
    view.rerender(content(state));
    await act(async () => { resolveCatalog({ models: [{ id: 'vendor/image', name: 'Catalog Image', modality: 'image', capabilities: [] }] }); });
    await screen.findByRole('button', { name: '选择模型 Catalog Image' });
    expect(getImageCatalog).toHaveBeenCalledOnce();
  });

  it('selects an official model from the popular model gallery', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = {
      source: 'gateway', authState: 'signed_in', activationState: 'ready',
      account: { id: 'a', email: 'a@test', verified: true }, bindingVersion: '1', activationError: null,
      selectedModels: { image: 'official/gpt-image' },
      models: [
        { id: 'official/gpt-image', name: 'GPT Image 2', modality: 'image', capabilities: [] },
        { id: 'official/nano-banana', name: 'Nano Banana 2', modality: 'image', capabilities: ['edit'] }
      ]
    };
    renderWorkspace(fixture, fixture.currentJob(), undefined, state);
    fireEvent.click(screen.getByRole('button', { name: '选择模型 Nano Banana 2' }));
    await waitFor(() => expect(fixture.currentJob().state.officialModels).toMatchObject({ image: 'official/nano-banana' }));
    expect(screen.getByRole('button', { name: '选择模型 Nano Banana 2' })).toHaveAttribute('aria-pressed', 'true');
    expect(fixture.applyAction.mock.calls.every(([, request]) => request.action !== 'run-stage')).toBe(true);
  });

  it('keeps the editor at a fixed size without an expand action', () => {
    const fixture = createFixture();
    renderWorkspace(fixture, { ...fixture.currentJob(), state: { prompt: 'A bright studio', provider: 'openai' } });
    const prompt = screen.getByRole('textbox', { name: '提示词' });
    expect(prompt).toHaveAttribute('rows', '5');
    expect(prompt).toHaveValue('A bright studio');
    expect(screen.queryByRole('button', { name: '展开编辑区' })).not.toBeInTheDocument();
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('validates required reference input while typing and blocks generation until uploaded', async () => {
    const fixture = createFixture();
    renderWorkspace(fixture);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    const prompt = screen.getByRole('textbox', { name: '提示词' });
    fireEvent.change(prompt, { target: { value: '以上传的人物照片为唯一主体，生成复古海报' } });
    expect(prompt).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText(/当前提示词需要基于已有图片生成/)).toHaveTextContent('请先上传参考图');
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('textbox', { name: '提示词' })).toBeInTheDocument();
    expect(fixture.uploadReferenceImage).not.toHaveBeenCalled();
    expect(fixture.applyAction).not.toHaveBeenCalled();
    await act(async () => {
      changeControl(screen.getByLabelText('上传图像生成参考图'), { target: { files: [new File([png('reference')], 'reference.png', { type: 'image/png' })] } });
    });
    expect(prompt).toHaveAttribute('aria-invalid', 'false');
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    await waitFor(() => expect(fixture.uploadReferenceImage).toHaveBeenCalledOnce());
  });

  it('blocks generation from a restored settings step with a missing reference', () => {
    const fixture = createFixture();
    renderWorkspace(fixture, { ...fixture.currentJob(), state: {
      ...fixture.currentJob().state, prompt: 'Edit the attached photo', currentStep: 2, furthestStep: 2
    } });
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('textbox', { name: '提示词' })).toBeInTheDocument();
    expect(fixture.applyAction).not.toHaveBeenCalled();
  });

  it('shows the actual stage failure instead of discarding it for a generic service error', () => {
    const fixture = createFixture();
    const job = fixture.currentJob();
    renderWorkspace(fixture, { ...job, status: 'failed', stages: [{
      id: 'stage-failed', jobId: job.id, stageId: 'generate', executor: 'image',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null,
      attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: {},
      errorCode: 'image_generation_failed', errorMessage: 'Codex 无法获取所需的参考图，请先上传图片后重试。 token=private-secret',
      startedAt: job.createdAt, finishedAt: job.createdAt
    }] });
    expect(screen.getByRole('alert')).toHaveTextContent('Codex 无法获取所需的参考图，请先上传图片后重试');
    expect(screen.getByRole('alert')).not.toHaveTextContent('private-secret');
  });

  it('hides generation failure details in the embedded composer while keeping input validation', () => {
    const fixture = createFixture();
    const job = fixture.currentJob();
    renderWorkspace(fixture, { ...job, status: 'failed', stages: [{
      id: 'stage-failed', jobId: job.id, stageId: 'generate', executor: 'image',
      status: 'failed', dispatchStatus: 'finished', claimOwner: null, claimExpiresAt: null,
      attempt: 1, idempotencyKey: null, scopeKey: null, inputFingerprint: null, progress: {},
      errorCode: 'image_generation_failed', errorMessage: 'Image generation did not complete. Check the image provider settings, then retry.',
      startedAt: job.createdAt, finishedAt: job.createdAt
    }] }, undefined, undefined, 'zh-CN', true);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));
    expect(screen.getByRole('alert')).toHaveTextContent('请先描述需要生成的画面');
  });

  it.each([
    ['empty.png', '', 'image/png'],
    ['file.txt', 'text', 'text/plain']
  ])('rejects an invalid reference before uploading (%s)', (name, content, type) => {
    const file = new File([content], name, { type });
    const fixture = createFixture();
    renderWorkspace(fixture);
    changeControl(screen.getByLabelText('上传图像生成参考图'), { target: { files: [file] } });
    expect(screen.getByRole('alert')).toHaveTextContent('参考图必须是非空的 PNG、JPEG 或 WebP 图片，且不超过 20 MB。');
    expect(fixture.uploadReferenceImage).not.toHaveBeenCalled();
  });

  it('keeps preview URLs and image nodes across repeated job snapshots, but reloads changed results', async () => {
    const fixture = createFixture();
    const artifact = imageArtifact(fixture.currentJob().id, 1, fixture.currentJob().createdAt);
    const job: CreatorJob = { ...fixture.currentJob(), status: 'completed', artifacts: [artifact] };
    vi.mocked(URL.createObjectURL).mockImplementationOnce(() => 'blob:result-1').mockImplementationOnce(() => 'blob:result-2');
    const view = renderWorkspace(fixture, job);
    const image = await screen.findByRole('img', { name: '生成图片 1' });
    expect(image).toHaveAttribute('src', 'blob:result-1');
    for (let revision = 1; revision <= 3; revision += 1) {
      await view.pushSnapshot({ ...structuredClone(job), revision });
      expect(screen.getByRole('img', { name: '生成图片 1' })).toBe(image);
      expect(image).toHaveAttribute('src', 'blob:result-1');
    }
    expect(fixture.openArtifact).toHaveBeenCalledTimes(1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    await view.pushSnapshot({ ...job, revision: 4, artifacts: [artifact, imageArtifact(job.id, 2, job.createdAt)] });
    await waitFor(() => expect(screen.getByRole('img', { name: '生成图片 1' })).toHaveAttribute('src', 'blob:result-2'));
    expect(fixture.openArtifact).toHaveBeenCalledTimes(2);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:result-1');
    view.unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:result-2');
  });

  it('releases preview URLs when an in-flight fetch finishes after unmount', async () => {
    const fixture = createFixture();
    let finish!: (response: Response) => void;
    fixture.openArtifact.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const artifact = imageArtifact(fixture.currentJob().id, 1, fixture.currentJob().createdAt);
    const view = renderWorkspace(fixture, { ...fixture.currentJob(), artifacts: [artifact] });
    await waitFor(() => expect(fixture.openArtifact).toHaveBeenCalledOnce());
    view.unmount();
    await act(async () => { finish(new Response(new Blob([png('result')], { type: 'image/png' }))); });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:image-generation-reference');
  });

  it('does not persist an untouched pending project', async () => {
    vi.useFakeTimers();
    try {
      const fixture = createFixture({ pending: true });
      renderWorkspace(fixture);

      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(fixture.ensureJob).not.toHaveBeenCalled();
      expect(fixture.applyAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('inherits Codex and its single-candidate limit from AI service settings', async () => {
    const fixture = createFixture({ pending: true });
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'codex-native';
    renderWorkspace(fixture, fixture.currentJob(), {
      getConfig: vi.fn(async () => ({ config, configuredCredentials: [] })),
      getCodexImageStatus: vi.fn(async () => ({ ready: true }))
    });

    fireEvent.change(screen.getByRole('textbox', { name: '提示词' }), {
      target: { value: '使用默认 Codex 生成一张图片' }
    });
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    openImageSettings();
    expect(screen.getByRole('radio', { name: '1 张' })).toHaveAttribute('aria-checked', 'true');
    expect(fixture.ensureJob).not.toHaveBeenCalled();
  });

  it.each([
    ['gemini', 'Gemini'],
    ['jimeng', '即梦'],
    ['kling', '可灵']
  ] as const)('keeps the preset-selected %s provider', async (provider, label) => {
    vi.useFakeTimers();
    try {
      const fixture = createFixture();
      const initialJob: CreatorJob = {
        ...fixture.currentJob(),
        presetOrigin: {
          module: 'image-generation',
          id: `${provider}-preset`,
          version: 1,
          locale: 'zh-CN',
          title: `${label} 模板`,
          contentHash: 'a'.repeat(64)
        },
        state: {
          ...fixture.currentJob().state,
          provider,
          currentStep: 1,
          furthestStep: 1
        }
      };

      renderWorkspace(fixture, initialJob);
      await act(async () => { await Promise.resolve(); await Promise.resolve(); });
      expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务');
      await act(() => vi.advanceTimersByTimeAsync(500));
      expect(fixture.applyAction).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('opens saved wizard drafts with prompt and settings together and the summary above the conversation', () => {
    const fixture = createFixture();
    const initialJob: CreatorJob = {
      ...fixture.currentJob(),
      state: {
        ...fixture.currentJob().state,
        prompt: '一张产品主视觉',
        currentStep: 1,
        furthestStep: 1
      }
    };

    renderWorkspace(fixture, initialJob);

    const workspace = screen.getByRole('region', { name: '图像生成 操作区' });
    expect(within(workspace).getByRole('textbox', { name: '提示词' })).toHaveValue('一张产品主视觉');
    expect(within(workspace).getByRole('button', { name: '图片设置' })).toBeInTheDocument();
    expect(within(workspace).getByRole('button', { name: '开始生成' })).toBeInTheDocument();
    expect(within(workspace).queryByRole('navigation', { name: '图像生成流程' })).not.toBeInTheDocument();
    expect(within(workspace).queryByRole('button', { name: '继续' })).not.toBeInTheDocument();
    expect(within(workspace).queryByRole('complementary', { name: '任务摘要' })).not.toBeInTheDocument();
    const summary = screen.getByRole('complementary', { name: '任务摘要' });
    const panel = summary.closest('.creator-collaboration-panel')!;
    expect(panel.querySelector('.creator-collaboration-task-summary')).toContainElement(summary);
    expect(summary.compareDocumentPosition(panel.querySelector('.creator-collaboration-messages')!) & Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
    expect(summary).toHaveTextContent('一张产品主视觉');
  });

  it('opens an existing project on its persisted result version', async () => {
    const fixture = createFixture();
    const createdAt = fixture.currentJob().createdAt;
    const versionOne = imageArtifact(fixture.currentJob().id, 1, createdAt);
    const versionTwo = imageArtifact(fixture.currentJob().id, 2, createdAt);
    const initialJob: CreatorJob = {
      ...fixture.currentJob(),
      status: 'completed',
      artifacts: [versionOne, versionTwo],
      state: {
        ...fixture.currentJob().state,
        currentStep: 1,
        furthestStep: 2,
        resultVersion: 1,
        latestResultVersion: 2,
        resultSnapshots: [
          imageResultSnapshot(1, versionOne, createdAt),
          imageResultSnapshot(2, versionTwo, createdAt)
        ]
      }
    };

    renderWorkspace(fixture, initialJob);

    expect(await screen.findByRole('heading', { name: '生成结果' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '项目 V1' })).toBeInTheDocument();
    await waitFor(() => expect(fixture.openArtifact).toHaveBeenCalledWith(
      initialJob.id,
      versionOne.id
    ));
  });

  it('uploads the selected reference before starting image generation', async () => {
    const fixture = createFixture();
    renderWorkspace(fixture);
    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    const workspace = screen.getByRole('region', { name: '图像生成 操作区' });
    const reference = new File([png('reference')], 'reference.png', {
      type: 'image/png',
      lastModified: 123
    });

    fireEvent.change(within(workspace).getByRole('textbox', { name: '提示词' }), {
      target: { value: '参考上传图片的主体和构图生成新画面' }
    });
    changeControl(within(workspace).getByLabelText('上传图像生成参考图'), {
      target: { files: [reference] }
    });
    fireEvent.click(within(workspace).getByRole('button', { name: '开始生成' }));

    await waitFor(() => expect(fixture.uploadReferenceImage).toHaveBeenCalledWith(
      'creator_job_image_ui',
      expect.objectContaining({ file: reference })
    ));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      'creator_job_image_ui',
      expect.objectContaining({
        action: 'run-stage',
        input: { stageId: 'generate' }
      })
    ));
    const uploadOrder = fixture.uploadReferenceImage.mock.invocationCallOrder[0]!;
    const runOrder = fixture.applyAction.mock.invocationCallOrder.at(-1)!;
    expect(uploadOrder).toBeLessThan(runOrder);
  });

  it('keeps the sample guide hidden', () => {
    const fixture = createFixture();
    renderWorkspace(fixture);
    expect(screen.queryByRole('complementary', { name: '图像风格引导' })).not.toBeInTheDocument();
  });

  it.each([
    ['zh-CN', '官方服务暂时不可用，请稍后重试（请求编号：ocreq_test_502）。'],
    ['en-US', 'The official service is temporarily unavailable. Try again later (Request ID: ocreq_test_502).'],
    ['sv-SE', 'Den officiella tjänsten är tillfälligt otillgänglig. Försök igen senare (Begärans-ID: ocreq_test_502).']
  ] as const)('hides internal official gateway supplier quota error in %s banner and diagnosis', (language, expectedBanner) => {
    const fixture = createFixture();
    const job = fixture.currentJob();
    const failedJob: CreatorJob = {
      ...job,
      status: 'failed',
      stages: [{
        id: 'stage-failed-502',
        jobId: job.id,
        stageId: 'generate',
        executor: 'image',
        status: 'failed',
        dispatchStatus: 'finished',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: 'creator_provider_request_failed',
        errorMessage: 'Image generation provider rejected the request with status 502 (pre_consume_token_quota_failed): 令牌额度不足：该令牌剩余 ¥0.07，本次需要预留 ¥0.21。',
        startedAt: job.createdAt,
        finishedAt: job.createdAt
      }],
      issues: [{
        ...normalizePageIssue(
          'runtime',
          'creator.retry-stage',
          new Error('Image generation provider rejected the request with status 502 (pre_consume_token_quota_failed): 令牌额度不足：该令牌剩余 ¥0.07，本次需要预留 ¥0.21。请在控制台「API 密钥」页提高该令牌的额度或设为无限配额。'),
          'The external service request failed.'
        ),
        scope: { kind: 'creator-job', jobId: job.id },
        source: 'provider',
        stageId: 'generate',
        stageRunId: 'stage-failed-502',
        code: 'creator_provider_request_failed',
        summaryKey: 'issue.provider',
        publicFacts: {
          kind: 'unavailable',
          provider: 'opencreator-gateway-image',
          httpStatus: 502,
          upstreamCode: 'pre_consume_token_quota_failed',
          upstreamMessage: '令牌额度不足：该令牌剩余 ¥0.07，本次需要预留 ¥0.21。请在控制台「API 密钥」页提高该令牌的额度或设为无限配额。(request id: [redacted])',
          requestId: 'ocreq_test_502'
        }
      }]
    };
    const view = renderWorkspace(fixture, failedJob, undefined, undefined, language);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(expectedBanner);
    expect(alert).not.toHaveTextContent(/令牌额度不足|¥0\.07|pre_consume_token_quota_failed|API 密钥/);
    if (language !== 'zh-CN') expect(alert.textContent).not.toMatch(/\p{Script=Han}/u);

    const diagnosisMessage = view.container.querySelector('.creator-collaboration-issue .creator-collaboration-bubble > p');
    expect(diagnosisMessage).not.toBeNull();
    expect(diagnosisMessage!).toHaveTextContent('ocreq_test_502');
    expect(diagnosisMessage!).not.toHaveTextContent(/令牌额度不足|¥0\.07|pre_consume_token_quota_failed|API 密钥/);
    if (language !== 'zh-CN') expect(diagnosisMessage!.textContent).not.toMatch(/\p{Script=Han}/u);

    expect(view.container.querySelector('.creator-original-error')).not.toBeNull();
  });

  it('falls back to localized English copy when a stage error without publicFacts contains raw Chinese', () => {
    const fixture = createFixture();
    const job = fixture.currentJob();
    renderWorkspace(fixture, {
      ...job,
      status: 'failed',
      stages: [{
        id: 'stage-failed-zh',
        jobId: job.id,
        stageId: 'generate',
        executor: 'image',
        status: 'failed',
        dispatchStatus: 'finished',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: 'image_generation_failed',
        errorMessage: 'Codex 无法获取所需的参考图，请先上传图片后重试。',
        startedAt: job.createdAt,
        finishedAt: job.createdAt
      }]
    }, undefined, undefined, 'en-US');
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('Image generation failed. Check the service configuration and network, then retry.');
    expect(alert.textContent).not.toMatch(/\p{Script=Han}/u);
  });

  it.each([
    {
      language: 'zh-CN' as const,
      expectedTitle: '图片生成 · 失败',
      expectedBody: '官方服务未能确认本次生成结果，请重试（请求编号：ocreq_pending_123）。',
      checkLabel: '查询原请求状态',
      dismissLabel: '放弃旧请求并继续',
      generateLabel: '开始生成'
    },
    {
      language: 'en-US' as const,
      expectedTitle: 'Image generation · Failed',
      expectedBody: 'The official service could not confirm the generation result. Try again (Request ID: ocreq_pending_123).',
      checkLabel: 'Check request status',
      dismissLabel: 'Dismiss old request',
      generateLabel: 'Generate'
    },
    {
      language: 'sv-SE' as const,
      expectedTitle: 'Bildgenerering · Misslyckades',
      expectedBody: 'Den officiella tjänsten kunde inte bekräfta genereringsresultatet. Försök igen (Begärans-ID: ocreq_pending_123).',
      checkLabel: 'Kontrollera begäransstatus',
      dismissLabel: 'Avbryt gammal begäran',
      generateLabel: 'Generera'
    }
  ] as const)('automatically clears an unresolved unknown_remote_acceptance request when clicking Generate in %s', async ({
    language, expectedTitle, expectedBody, checkLabel, dismissLabel, generateLabel
  }) => {
    const fixture = createFixture();
    const baseJob = fixture.currentJob();
    const gatewayState = readyImageGatewayState();
    const unresolvedJob: CreatorJob = {
      ...baseJob,
      status: 'failed',
      state: {
        ...baseJob.state,
        prompt: 'A city at sunrise',
        currentStage: 'generate',
        officialModels: { image: 'gpt-image-2' }
      },
      stages: [{
        id: 'stage-unknown',
        jobId: baseJob.id,
        stageId: 'generate',
        executor: 'image',
        status: 'failed',
        dispatchStatus: 'finished',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: 'image_generation_failed',
        errorMessage: 'The image result is unconfirmed. Check request status first to avoid duplicate charges.',
        startedAt: baseJob.createdAt,
        finishedAt: baseJob.createdAt
      }],
      providerRequests: [{
        id: 'req_unknown_1',
        jobId: baseJob.id,
        provider: 'opencreator-gateway-image',
        stageRunId: 'stage-unknown',
        scopeKey: null,
        requestKey: 'stage-unknown:candidate:0',
        requestHash: 'hash',
        remoteTaskId: 'ocreq_pending_123',
        generation: 1,
        status: 'unknown_remote_acceptance',
        resubmissionOf: null,
        billingSideEffect: true,
        gateway: {
          accountId: 'acc_1',
          bindingVersion: 'ver_1',
          logicalId: 'stage-unknown:candidate:0'
        },
        resultArtifactId: null,
        createdAt: baseJob.createdAt,
        updatedAt: baseJob.createdAt
      }]
    };
    let currentJob = unresolvedJob;
    fixture.applyAction.mockImplementation(async (_jobId: string, request: CreatorActionRequest) => {
      if (request.action === 'resolve-provider-request' && request.input.decision === 'cancel-scope') {
        currentJob = {
          ...currentJob,
          revision: currentJob.revision + 1,
          providerRequests: currentJob.providerRequests.map(item => (
            item.id === request.input.ledgerId ? { ...item, status: 'canceled' } : item
          ))
        };
      } else {
        currentJob = {
          ...currentJob,
          revision: currentJob.revision + 1
        };
      }
      return {
        job: currentJob,
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: request.action,
          affectedArtifacts: [],
          newRevision: currentJob.revision,
          createdAt: baseJob.createdAt
        }
      };
    });

    renderWorkspace(fixture, unresolvedJob, undefined, gatewayState, language);
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(expectedTitle);
    expect(alert).toHaveTextContent(expectedBody);
    expect(alert).toHaveTextContent('ocreq_pending_123');
    expect(within(alert).queryByRole('button', { name: checkLabel })).not.toBeInTheDocument();
    expect(within(alert).queryByRole('button', { name: dismissLabel })).not.toBeInTheDocument();
    if (language !== 'zh-CN') expect(alert.textContent).not.toMatch(/\p{Script=Han}/u);

    fireEvent.click(screen.getByRole('button', { name: generateLabel }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      baseJob.id,
      expect.objectContaining({
        actor: 'user',
        action: 'resolve-provider-request',
        input: { ledgerId: 'req_unknown_1', decision: 'cancel-scope' }
      })
    ));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      baseJob.id,
      expect.objectContaining({
        actor: 'user',
        action: 'run-stage',
        input: { stageId: 'generate' }
      })
    ));
    const actions = fixture.applyAction.mock.calls.map(([, req]) => req.action);
    expect(actions.indexOf('resolve-provider-request')).toBeGreaterThanOrEqual(0);
    expect(actions.indexOf('run-stage')).toBeGreaterThan(actions.indexOf('resolve-provider-request'));
  });

  it('displays creator_provider_resolution_required instead of silently swallowing run-stage errors', async () => {
    const fixture = createFixture();
    const gatewayState = readyImageGatewayState();
    const job: CreatorJob = {
      ...fixture.currentJob(),
      status: 'failed',
      state: { ...fixture.currentJob().state, prompt: 'A cat on a roof', officialModels: { image: 'gpt-image-2' } },
      stages: [{
        id: 'stage-failed-lock',
        jobId: fixture.currentJob().id,
        stageId: 'generate',
        executor: 'image',
        status: 'failed',
        dispatchStatus: 'finished',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: 'image_generation_failed',
        errorMessage: 'Previous stage error',
        startedAt: fixture.currentJob().createdAt,
        finishedAt: fixture.currentJob().createdAt
      }]
    };
    fixture.applyAction.mockImplementation(async (_jobId: string, request: CreatorActionRequest) => {
      if (request.action === 'run-stage') {
        throw Object.assign(new Error('Resolve the previous paid media request before starting another generation'), {
          code: 'creator_provider_resolution_required'
        });
      }
      return {
        job,
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: request.action,
          affectedArtifacts: [],
          newRevision: job.revision,
          createdAt: job.createdAt
        }
      };
    });

    renderWorkspace(fixture, job, undefined, gatewayState, 'en-US');
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      job.id,
      expect.objectContaining({ action: 'run-stage', input: { stageId: 'generate' } })
    ));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('The official service could not confirm the generation result. Try again.');
    expect(screen.queryByText('Generation started. Results will appear automatically.')).not.toBeInTheDocument();
  });

  it('clears the Generation started status notice when the stage fails', async () => {
    const fixture = createFixture();
    const gatewayState = readyImageGatewayState();
    const baseJob: CreatorJob = {
      ...fixture.currentJob(),
      state: { ...fixture.currentJob().state, prompt: 'Mountains at dawn', officialModels: { image: 'gpt-image-2' } }
    };
    fixture.applyAction.mockImplementation(async (_jobId: string, request: CreatorActionRequest) => {
      const nextJob: CreatorJob = request.action === 'run-stage'
        ? {
            ...baseJob,
            revision: baseJob.revision + 1,
            status: 'failed',
            stages: [{
              id: 'stage-immediate-fail',
              jobId: baseJob.id,
              stageId: 'generate',
              executor: 'image',
              status: 'failed',
              dispatchStatus: 'finished',
              claimOwner: null,
              claimExpiresAt: null,
              attempt: 1,
              idempotencyKey: null,
              scopeKey: null,
              inputFingerprint: null,
              progress: {},
              errorCode: 'image_generation_failed',
              errorMessage: 'Image generation failed',
              startedAt: baseJob.createdAt,
              finishedAt: baseJob.createdAt
            }]
          }
        : baseJob;
      return {
        job: nextJob,
        receipt: {
          actor: 'user' as const,
          action: request.action,
          summary: request.action,
          affectedArtifacts: [],
          newRevision: nextJob.revision,
          createdAt: baseJob.createdAt
        }
      };
    });

    const view = renderWorkspace(fixture, baseJob, undefined, gatewayState, 'en-US');
    fireEvent.click(screen.getByRole('button', { name: 'Generate' }));
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      baseJob.id,
      expect.objectContaining({ action: 'run-stage', input: { stageId: 'generate' } })
    ));
    expect(screen.queryByText('Generation started. Results will appear automatically.')).not.toBeInTheDocument();

    // Also verify running -> failed remote snapshot clears an active status notice.
    await view.pushSnapshot({
      ...baseJob,
      status: 'running',
      stages: [{
        id: 'stage-async',
        jobId: baseJob.id,
        stageId: 'generate',
        executor: 'image',
        status: 'running',
        dispatchStatus: 'claimed',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: null,
        errorMessage: null,
        startedAt: baseJob.createdAt,
        finishedAt: null
      }]
    });
    await view.pushSnapshot({
      ...baseJob,
      status: 'failed',
      stages: [{
        id: 'stage-async',
        jobId: baseJob.id,
        stageId: 'generate',
        executor: 'image',
        status: 'failed',
        dispatchStatus: 'finished',
        claimOwner: null,
        claimExpiresAt: null,
        attempt: 1,
        idempotencyKey: null,
        scopeKey: null,
        inputFingerprint: null,
        progress: {},
        errorCode: 'image_generation_failed',
        errorMessage: 'Image generation failed',
        startedAt: baseJob.createdAt,
        finishedAt: baseJob.createdAt
      }]
    });
    expect(screen.queryByText('Generation started. Results will appear automatically.')).not.toBeInTheDocument();
  });

  it('blocks official image submission before flushing when balance is zero and unlocks after top-up', async () => {
    const fixture = createFixture();
    const state: GatewayAccountState = {
      ...readyImageGatewayState(),
      models: [{
        id: 'gpt-image-2',
        name: 'GPT Image 2',
        catalogSchema: 2,
        modality: 'image',
        capabilities: ['generate'],
        imageOptions: { aspectRatios: ['1:1'], resolutions: ['1K'], qualities: ['medium'], maxImages: 4, maxReferences: 0, imagesPerRequest: 1 },
        price: { version: 'v1', estimates: { image: { creditUnits: '4000000', images: 1 } } }
      }]
    };
    const getBalance = vi.fn(async () => ({
      status: 'ready' as const,
      value: { availableUnits: '0', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    }));
    renderWorkspace(
      fixture,
      { ...fixture.currentJob(), state: { prompt: 'Sunset mountains', candidateCount: 1 } },
      undefined,
      state,
      'zh-CN',
      true,
      { getImageCatalog: vi.fn(), getBalance }
    );

    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));

    expect(await screen.findByText('积分不足，无法提交任务')).toBeInTheDocument();
    expect(fixture.applyAction).not.toHaveBeenCalled();

    getBalance.mockResolvedValueOnce({
      status: 'ready' as const,
      value: { availableUnits: '50000000', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    });
    fireEvent.click(screen.getByRole('button', { name: '刷新余额' }));

    const resumeButton = await screen.findByRole('button', { name: '从断点继续' });
    fireEvent.click(resumeButton);
    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ action: 'run-stage', input: { stageId: 'generate' } })
    ));
  });

  it('never blocks BYOK local image generation even when official balance is zero', async () => {
    const fixture = createFixture();
    const config = createDefaultCreatorServicesConfig();
    config.image.provider = 'openai';
    config.image.openai.model = 'gpt-image-2';
    const getBalance = vi.fn(async () => ({
      status: 'ready' as const,
      value: { availableUnits: '0', reservedUnits: '0', periodEnd: null, asOf: new Date().toISOString() }
    }));
    const signedOutManual: GatewayAccountState = {
      source: 'manual',
      authState: 'signed_out',
      activationState: 'inactive',
      account: null,
      bindingVersion: '0',
      models: [],
      activationError: null
    };
    renderWorkspace(
      fixture,
      { ...fixture.currentJob(), state: { prompt: 'A city', provider: 'openai', providerSource: 'user' } },
      { getConfig: async () => ({ config, configuredCredentials: ['image.openai.apiKey'] }) },
      signedOutManual,
      'zh-CN',
      true,
      { getImageCatalog: vi.fn(), getBalance }
    );

    await waitFor(() => expect(screen.getByRole('combobox', { name: '模型' })).toHaveValue('本地生图服务'));
    fireEvent.click(screen.getByRole('button', { name: '开始生成' }));

    await waitFor(() => expect(fixture.applyAction).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({ action: 'run-stage', input: { stageId: 'generate' } })
    ));
    expect(getBalance).not.toHaveBeenCalled();
    expect(screen.queryByText('积分不足，无法提交任务')).not.toBeInTheDocument();
  });

});

function readyImageGatewayState(): GatewayAccountState {
  return {
    source: 'gateway',
    transport: 'gateway',
    authState: 'signed_in',
    activationState: 'ready',
    account: { id: 'acc_1', email: 'test@example.com', verified: true },
    bindingVersion: 'ver_1',
    models: [{
      id: 'gpt-image-2',
      name: 'GPT Image 2',
      modality: 'image',
      capabilities: ['generate', 'edit'],
      imageOptions: {
        aspectRatios: ['1:1', '16:9'],
        resolutions: ['1K', '2K'],
        qualities: ['low', 'medium', 'high'],
        maxImages: 4,
        maxReferences: 1
      }
    }],
    activationError: null
  };
}

function openImageSettings(label = '图片设置') {
  fireEvent.click(screen.getByRole('button', { name: label }));
  return screen.getByRole('dialog', { name: label });
}

function chooseImageSetting(label: string, value: string) {
  fireEvent.click(within(screen.getByRole('radiogroup', { name: label })).getByRole('radio', { name: value }));
}

function renderWorkspace(
  fixture: ReturnType<typeof createFixture>,
  initialJob = fixture.currentJob(),
  creatorServicesService?: {
    getConfig(): Promise<unknown>;
    getCodexImageStatus?(): Promise<{ ready: boolean }>;
  },
  gatewayState?: GatewayAccountState,
  language: AppLanguage = 'zh-CN',
  embedded = false,
  gatewayService?: {
    getImageCatalog(): Promise<unknown>;
    getCachedImageCatalog?(): unknown;
    getState?(options?: { refreshModels?: boolean }): Promise<GatewayAccountState>;
    getBalance?(): Promise<{ status: 'ready'; value: { availableUnits: string; reservedUnits: string; periodEnd: string | null; asOf: string } }>;
  }
) {
  const defaultConfig = createDefaultCreatorServicesConfig();
  defaultConfig.image.provider = 'openai';
  const fallbackService = { getConfig: async () => ({ config: defaultConfig, configuredCredentials: ['image.openai.apiKey'] }) };
  const selectedService = creatorServicesService ?? fallbackService;
  const readyService = {
    ...selectedService,
    async getConfig() {
      const response = await selectedService.getConfig() as { config: ReturnType<typeof createDefaultCreatorServicesConfig>; configuredCredentials?: string[] };
      if (response.configuredCredentials) return response;
      const provider = response.config.image.provider;
      return { ...response, configuredCredentials: provider === 'kling' ? ['image.kling.accessKey', 'image.kling.secretKey']
        : provider === 'codex-native' ? [] : [`image.${provider}.apiKey`] };
    }
  };
  let currentSession: CreatorSessionContextValue | null = null;
  const view = render(
    <LanguageProvider initialPreference={language}>
      <CreatorSessionProvider
        initialJob={initialJob}
        ensureJob={fixture.ensureJob}
        service={{
          applyAction: fixture.applyAction,
          uploadReferenceImage: fixture.uploadReferenceImage,
          openArtifact: fixture.openArtifact,
          runAgentTurn: vi.fn()
        } as never}
      >
        <OfficialServicesContext.Provider value={gatewayState}>
        <SessionObserver onSession={session => { currentSession = session; }} />
        <ImageGenerationWorkspace
          onBack={vi.fn()}
          embedded={embedded}
          creatorServicesService={readyService as never}
          gatewayAccountService={gatewayService as never}
        />
        </OfficialServicesContext.Provider>
      </CreatorSessionProvider>
    </LanguageProvider>
  );
  return { ...view, async pushSnapshot(job: CreatorJob) {
    await act(async () => { currentSession!.applyRemoteSnapshot(job); });
  } };
}

function SessionObserver(props: { onSession(session: CreatorSessionContextValue | null): void }) {
  props.onSession(useOptionalCreatorSession());
  return null;
}

function imageArtifact(jobId: string, resultVersion: number, createdAt: string): CreatorArtifact {
  return {
    id: `generated_image_v${resultVersion}`,
    jobId,
    kind: 'generated_image',
    version: resultVersion,
    status: 'completed',
    path: `/tmp/generated-image-v${resultVersion}.png`,
    scopeKey: null,
    inputFingerprint: null,
    sha256: null,
    sourceArtifactIds: [],
    metadata: {
      candidate: 1,
      resultVersion,
      fileName: `generated-image-v${resultVersion}.png`,
      mimeType: 'image/png'
    },
    createdAt
  };
}

function imageResultSnapshot(
  version: number,
  artifact: CreatorArtifact,
  createdAt: string
): CreatorJson {
  return {
    version,
    createdAt,
    action: 'stage-succeeded',
    stageId: 'generate',
    description: `生成图片 V${version}`,
    artifactRefs: { generated_image: [artifact.id] },
    changedArtifactIds: [artifact.id],
    staleArtifactIds: [],
    state: {
      prompt: `第 ${version} 版图片`,
      provider: 'openai',
      size: '1024x1024',
      quality: 'medium',
      candidateCount: 1
    }
  };
}

function createFixture(options: { pending?: boolean } = {}) {
  const createdAt = '2026-09-01T08:00:00.000Z';
  let job: CreatorJob = {
    id: options.pending ? 'pending:project_1:image-generation' : 'creator_job_image_ui',
    projectId: 'project_1',
    templateId: 'image-generation',
    templateVersion: options.pending ? 1 : 2,
    status: 'draft',
    revision: 0,
    presetOrigin: null,
    state: options.pending ? {} : {
      prompt: '',
      provider: 'openai',
      size: '1024x1024',
      quality: 'medium',
      candidateCount: 2,
      referenceImageArtifactId: null,
      currentStep: 0,
      furthestStep: 0,
      currentStage: null
    },
    agentThreadId: null,
    stages: [],
    artifacts: [],
    providerRequests: [],
    activities: [],
    createdAt,
    updatedAt: createdAt
  };

  const applyAction = vi.fn(async (_jobId: string, request: CreatorActionRequest) => {
    const patch = request.action === 'update-settings'
      ? request.input.patch as Record<string, CreatorJson>
      : {};
    job = {
      ...job,
      revision: job.revision + 1,
      state: { ...job.state, ...patch }
    };
    return {
      job,
      receipt: {
        actor: 'user' as const,
        action: request.action,
        summary: request.action,
        affectedArtifacts: [],
        newRevision: job.revision,
        createdAt
      }
    };
  });

  const ensureJob = vi.fn(async (state: Record<string, CreatorJson>) => {
    job = {
      ...job,
      id: 'creator_job_image_ui',
      templateVersion: 2,
      state
    };
    return job;
  });

  const uploadReferenceImage = vi.fn(async (_jobId: string, input: {
    file: File;
    expectedRevision: number;
  }) => {
    const artifact: CreatorArtifact = {
      id: 'reference_artifact_image_1',
      jobId: job.id,
      kind: 'reference_image',
      version: 1,
      status: 'completed',
      path: '/tmp/reference.png',
      scopeKey: null,
      inputFingerprint: null,
      sha256: null,
      sourceArtifactIds: [],
      metadata: {
        fileName: input.file.name,
        size: input.file.size,
        lastModified: input.file.lastModified,
        mimeType: input.file.type
      },
      createdAt
    };
    job = {
      ...job,
      revision: job.revision + 1,
      artifacts: [...job.artifacts, artifact],
      state: { ...job.state, referenceImageArtifactId: artifact.id }
    };
    return { job, artifact, deduplicated: false };
  });

  return {
    currentJob: () => job,
    ensureJob,
    applyAction,
    uploadReferenceImage,
    openArtifact: vi.fn(async () => (
      new Response(new Blob([png('reference')], { type: 'image/png' }))
    ))
  };
}

function png(label: string): ArrayBuffer {
  return Uint8Array.from(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    Buffer.from(label.padEnd(24, '.'))
  ])).buffer;
}
