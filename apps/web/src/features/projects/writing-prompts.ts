import { writingTemplates } from '@opencreator/writing-templates';

export const writingPrompts = writingTemplates.flatMap(template => [
  template.instructions,
  ...Object.values(template.localizations).map(localization => localization.instructions)
]);
