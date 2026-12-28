import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { z } from 'zod/v3';
import {
  socialPublishDescriptionMaxLength,
  socialPublishPlatforms,
  socialPublishTiktokPrivacy,
  socialPublishTitleMaxLength,
  socialPublishYoutubePrivacy,
  type CreatorArtifact,
  type SocialPublishConfirmation
} from '@opencreator/protocol';

export const socialPublishStageId = 'social-publish';
export const socialPublishAction = 'confirm-social-publish';
export const uploadPostPublishExecutorId = 'upload-post-publish';

/** Input of the `confirm-social-publish` action. */
export const socialPublishConfirmationInputSchema = z.object({
  platforms: z.array(z.enum(socialPublishPlatforms)).min(1).max(socialPublishPlatforms.length)
    .refine(platforms => new Set(platforms).size === platforms.length, 'platforms must be unique'),
  title: z.string().trim().min(1).max(socialPublishTitleMaxLength),
  description: z.string().max(socialPublishDescriptionMaxLength).default(''),
  youtubePrivacy: z.enum(socialPublishYoutubePrivacy).default('private'),
  tiktokPrivacy: z.enum(socialPublishTiktokPrivacy).default('account-default'),
  aiGenerated: z.boolean().default(false),
  clipArtifactId: z.string().min(1)
}).strict();

const storedConfirmationSchema = socialPublishConfirmationInputSchema.extend({
  id: z.string().uuid(),
  confirmedAt: z.string().min(1)
}).strict();

export function createSocialPublishConfirmation(
  input: z.infer<typeof socialPublishConfirmationInputSchema>,
  now: Date = new Date()
): SocialPublishConfirmation {
  return {
    ...input,
    id: randomUUID(),
    confirmedAt: now.toISOString()
  };
}

export function readSocialPublishConfirmation(value: unknown): SocialPublishConfirmation | undefined {
  const parsed = storedConfirmationSchema.safeParse(value);
  return parsed.success ? parsed.data : undefined;
}

/** Ledger key: one Upload-Post request per user confirmation. */
export function socialPublishRequestKey(jobId: string, confirmationId: string): string {
  return `${jobId}:${socialPublishStageId}:${confirmationId}`;
}

/**
 * The rendered clip a confirmation refers to. Clips of earlier result versions stay
 * selectable after a new run marks them stale, so they can still be published.
 */
export function findPublishableClip(
  artifacts: readonly CreatorArtifact[],
  clipArtifactId: string
): (CreatorArtifact & { path: string }) | undefined {
  const clip = artifacts.find(artifact => artifact.id === clipArtifactId);
  if (
    clip === undefined
    || clip.kind !== 'auto_clip_video'
    || (clip.status !== 'completed' && clip.status !== 'stale')
    || clip.path === null
    || !existsSync(clip.path)
  ) return undefined;
  return { ...clip, path: clip.path };
}
