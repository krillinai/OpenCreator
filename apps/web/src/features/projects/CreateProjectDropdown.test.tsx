import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { LanguageProvider } from '../../i18n/LanguageProvider.js';
import { CreateProjectDropdown } from './CreateProjectDropdown.js';

describe('CreateProjectDropdown', () => {
  it.each([
    ['zh-CN', '新建项目', /^(火柴人动画|视频生成|图像生成)/, /^视频翻译/],
    ['en-US', 'New Project', /^(Stick Figure Animation|Video Generation|Image Generation)/, /^Video Translation/]
  ] as const)('excludes retired workspaces from project creation in %s', (language, trigger, hidden, visible) => {
    render(
      <LanguageProvider initialPreference={language}>
        <CreateProjectDropdown onCreate={vi.fn()} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: trigger }));
    expect(screen.getByRole('menuitem', { name: visible })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: hidden })).not.toBeInTheDocument();
  });

  it('creates the selected project type without a dialog', async () => {
    const onCreateProject = vi.fn().mockResolvedValue(true);
    render(
      <LanguageProvider>
        <CreateProjectDropdown onCreate={onCreateProject} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    expect(screen.getByRole('menu', { name: '项目类型' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('menuitem', { name: /视频翻译/ }));

    await waitFor(() => expect(onCreateProject).toHaveBeenCalledOnce());
    expect(onCreateProject).toHaveBeenCalledWith(
      expect.objectContaining({ workspace: 'video-translation' })
    );
    await waitFor(() => expect(screen.queryByRole('menu', { name: '项目类型' }))
      .not.toBeInTheDocument());
  });

  it('keeps the menu open without a duplicate local error when creation fails', async () => {
    const onCreateProject = vi.fn().mockResolvedValue(false);
    render(
      <LanguageProvider>
        <CreateProjectDropdown onCreate={onCreateProject} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));
    fireEvent.click(screen.getByRole('menuitem', { name: /视频翻译/ }));

    await waitFor(() => expect(onCreateProject).toHaveBeenCalledOnce());
    expect(screen.getByRole('menu', { name: '项目类型' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('supports end alignment for right-side triggers', () => {
    render(
      <LanguageProvider>
        <CreateProjectDropdown align="end" onCreate={vi.fn()} />
      </LanguageProvider>
    );

    fireEvent.click(screen.getByRole('button', { name: '新建项目' }));

    expect(screen.getByRole('menu', { name: '项目类型' }))
      .toHaveClass('create-project-menu--end');
  });
});
