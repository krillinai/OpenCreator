import { describe, expect, it } from 'vitest';
import {
  creatorPresetWorkspaces,
  creatorRuntimeWorkspaces,
  creatorTemplateForWorkspace,
  creatorTemplateVersionForWorkspace,
  creatorWorkspaceForTemplate,
  creatorWorkspaces,
  isVisibleCreatorWorkspace,
  visibleCreatorWorkspaces
} from './creator-workspace.js';

describe('creator workspace contract', () => {
  it('uses the shared public preset workspace identity', () => {
    expect(creatorPresetWorkspaces).toEqual([
      'video-translation',
      'video-download',
      'image-generation',
      'video-generation',
      'cover-generator',
      'smart-dubbing',
      'transcription'
    ]);
    expect(creatorTemplateForWorkspace('cover-generator')).toBe('cover');
    expect(creatorTemplateVersionForWorkspace('video-translation')).toBe(2);
    expect(creatorTemplateVersionForWorkspace('video-download')).toBe(2);
    expect(creatorTemplateVersionForWorkspace('auto-clips')).toBe(3);
    expect(creatorTemplateVersionForWorkspace('image-generation')).toBe(2);
    expect(creatorTemplateVersionForWorkspace('cover-generator')).toBe(2);
    expect(creatorTemplateVersionForWorkspace('video-generation')).toBe(1);
    expect(creatorTemplateVersionForWorkspace('smart-dubbing')).toBe(1);
    expect(creatorWorkspaceForTemplate('cover')).toBe('cover-generator');
  });

  it.each(['image-generation', 'video-generation'] as const)('keeps the %s history mapping without a creation entry', workspace => {
    expect(isVisibleCreatorWorkspace(workspace)).toBe(false);
    expect(creatorWorkspaceForTemplate(workspace)).toBe(workspace);
  });

  it('hides cover-generator and short-video-script from visible new-task entries while preserving persisted workspace mappings', () => {
    expect(visibleCreatorWorkspaces).not.toContain('cover-generator');
    expect(visibleCreatorWorkspaces).not.toContain('short-video-script');
    expect(isVisibleCreatorWorkspace('cover-generator')).toBe(false);
    expect(isVisibleCreatorWorkspace('short-video-script')).toBe(false);
    expect(isVisibleCreatorWorkspace('auto-clips')).toBe(true);

    expect(creatorWorkspaces).toContain('cover-generator');
    expect(creatorWorkspaces).toContain('short-video-script');
    expect(creatorRuntimeWorkspaces).toContain('cover-generator');
    expect(creatorRuntimeWorkspaces).toContain('short-video-script');
    expect(creatorTemplateForWorkspace('cover-generator')).toBe('cover');
    expect(creatorTemplateForWorkspace('short-video-script')).toBe('short-video-script');
    expect(creatorWorkspaceForTemplate('cover')).toBe('cover-generator');
    expect(creatorWorkspaceForTemplate('short-video-script')).toBe('short-video-script');
  });
});
