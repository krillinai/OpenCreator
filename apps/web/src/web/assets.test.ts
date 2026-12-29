import { afterEach, expect, it, vi } from 'vitest';
import { projectCover } from '../features/projects/ProjectsPage.js';

afterEach(() => vi.unstubAllEnvs());

it.each(['/', '/app/'])('resolves project covers under %s', base => {
  vi.stubEnv('BASE_URL', base);
  expect(projectCover('image-generation')).toBe(`${base}dashboard/templates/image-generation-project-cover.png`);
  expect(projectCover('short-video-script')).toBe(`${base}skill-market/examples/gpt-image-2-info-poster.png`);
});
