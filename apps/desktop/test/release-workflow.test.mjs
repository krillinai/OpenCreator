import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const releaseWorkflow = readFileSync(
  resolve(process.cwd(), '../../.github/workflows/desktop-release.yml'),
  'utf8'
);
const ciWorkflow = readFileSync(
  resolve(process.cwd(), '../../.github/workflows/ci.yml'),
  'utf8'
);

describe('Desktop release workflow', () => {
  it('uses OpenCreator as the release name', () => {
    expect(releaseWorkflow).toContain('name: OpenCreator Release');
    expect(releaseWorkflow).toContain('--title "OpenCreator $TAG"');
    expect(releaseWorkflow).not.toContain('--title "KrillinAI $TAG"');
  });

  it('runs CI on demand, for pull requests, and for master pushes', () => {
    expect(ciWorkflow).toContain('workflow_dispatch:');
    expect(ciWorkflow).toContain('pull_request:');
    expect(ciWorkflow).toContain('\n  push:');
    expect(ciWorkflow).toContain('      - master');
    expect(ciWorkflow).toContain('cancel-in-progress: true');
    expect(ciWorkflow).toContain('classify:');
    expect(ciWorkflow).toContain('release-checks:');
    expect(ciWorkflow).toContain('unit:');
    expect(ciWorkflow).toContain('compile:');
    expect(ciWorkflow).toContain('web-parity:');
    expect(ciWorkflow).toContain("needs.classify.outputs.release-only == 'true'");
    expect(ciWorkflow).toContain('--status success');
    expect(ciWorkflow).toContain("--jq '.[0].headSha // empty'");
    expect(ciWorkflow).toContain('name: Prepare generated build inputs');
  });

  it('runs the dependency audit as a parallel non-blocking CI job', () => {
    const auditCommand =
      'pnpm audit --audit-level high --ignore-registry-errors';
    expect(ciWorkflow).toContain('  dependency-audit:');
    const auditJob = ciWorkflow.split('  dependency-audit:')[1].split('  compile:')[0];
    const unitJob = ciWorkflow.split('  unit:')[1].split('  dependency-audit:')[0];
    expect(auditJob).toContain('continue-on-error: true');
    expect(auditJob).toContain(auditCommand);
    expect(unitJob).not.toContain('pnpm audit');
    expect(unitJob).not.toContain('dependency-audit');
  });

  it('uses the release Environment and requires macOS signing secrets', () => {
    expect(releaseWorkflow).toContain('environment: release');
    expect(releaseWorkflow).toContain('name: 验证 macOS 正式签名凭据');
    expect(releaseWorkflow).toContain('secrets.MACOS_CERTIFICATE');
    expect(releaseWorkflow).toContain('secrets.MACOS_CERTIFICATE_PASSWORD');
    expect(releaseWorkflow).toContain('secrets.APPLE_ID');
    expect(releaseWorkflow).toContain('secrets.APPLE_APP_SPECIFIC_PASSWORD');
    expect(releaseWorkflow).toContain('secrets.APPLE_TEAM_ID');
    expect(releaseWorkflow).toContain(
      'release Environment 缺少 macOS 签名 Secret'
    );
  });

  it('builds signed macOS packages and unsigned Windows packages', () => {
    expect(releaseWorkflow).toContain("if: matrix.platform == 'darwin'");
    expect(releaseWorkflow).toContain(
      'pnpm desktop:release 2>&1 | tee desktop-release.log'
    );
    expect(releaseWorkflow).toContain("if: matrix.platform == 'win32'");
    expect(releaseWorkflow).toContain('run: pnpm desktop:dist');
    expect(releaseWorkflow).not.toContain('secrets.WINDOWS_CERTIFICATE');
    expect(releaseWorkflow).toContain(
      '"artifact":"opencreator-desktop-windows-x64-unsigned"'
    );
    expect(releaseWorkflow).not.toContain('WINDOWS-UNSIGNED.txt');
  });

  it('provides GitHub API authentication to both desktop packaging steps', () => {
    const macStep = releaseWorkflow.split('name: 生成 macOS 正式签名安装包')[1]
      .split('name: 生成 Windows 未签名安装包')[0];
    const windowsStep = releaseWorkflow.split('name: 生成 Windows 未签名安装包')[1]
      .split('name: 生成 KrillinAI Server 与 CLI 独立发布包')[0];
    for (const step of [macStep, windowsStep]) {
      expect(step).toContain('GH_TOKEN: ${{ github.token }}');
    }
  });

  it('keeps tests and CI prerequisites out of packaging and publishing', () => {
    expect(releaseWorkflow).not.toContain('校验同一提交的 CI 已通过');
    expect(releaseWorkflow).not.toContain('--workflow ci.yml');
    expect(releaseWorkflow).not.toContain('e2e:package');
    expect(releaseWorkflow).not.toContain('run: pnpm test');
    expect(releaseWorkflow).not.toContain('run: pnpm typecheck');
    expect(releaseWorkflow).not.toContain('run: pnpm build');
  });

  it('keeps sibling package jobs running while preserving failure diagnostics', () => {
    expect(releaseWorkflow).toContain('fail-fast: false');
    expect(releaseWorkflow).toContain('tail -n 80 desktop-release.log');
    expect(releaseWorkflow).toContain(
      '::error title=macOS release failure details::'
    );
    expect(releaseWorkflow).toContain('desktop-release.log');
  });

  it('supports single-platform validation and only marks complete all-platform candidates', () => {
    expect(releaseWorkflow).toContain('target:');
    expect(releaseWorkflow).toContain('default: all');
    expect(releaseWorkflow).toContain("TARGET: ${{ inputs.target || 'all' }}");
    expect(releaseWorkflow).toContain('matrix: ${{ fromJSON(needs.verify.outputs.matrix) }}');
    expect(releaseWorkflow).toContain(
      '{"include":[{"name":"macos-x64"'
    );
    expect(releaseWorkflow).toContain(
      '{"include":[{"name":"windows-x64"'
    );
    expect(releaseWorkflow).toContain("candidate-ready:");
    expect(releaseWorkflow).toContain("inputs.target == 'all'");
    expect(releaseWorkflow).toContain('name: 确认全部发布附件已上传');
    expect(releaseWorkflow).toContain('validation: "packaging-only"');
    expect(releaseWorkflow).toContain('reuse_run_id:');
    expect(releaseWorkflow).toContain('reused-artifacts:');
    expect(releaseWorkflow).toContain('opencreator-release-candidate-${{ steps.build-input.outputs.digest }}');
  });

  it('promotes an immutable successful master candidate instead of rebuilding a tag', () => {
    expect(releaseWorkflow).toContain("if: github.event_name == 'workflow_dispatch'");
    expect(releaseWorkflow).toContain('name: 查找可复用的完整候选构建');
    expect(releaseWorkflow).toContain('release-build-input.mjs digest');
    expect(releaseWorkflow).toContain('repos/$GH_REPO/compare/$candidate_sha...$RELEASE_SHA');
    expect(releaseWorkflow).toContain('comparison_status');
    expect(releaseWorkflow).toContain('CANDIDATE_BUILD_INPUT_DIGEST');
    expect(releaseWorkflow).toContain('candidate.schemaVersion === 2');
    expect(releaseWorkflow).toContain('candidate.buildInputDigest');
    expect(releaseWorkflow).toContain('当前 tag 没有可复用的完整候选构建');
    expect(releaseWorkflow).toContain('run-id: ${{ steps.candidate.outputs.run-id }}');
    expect(releaseWorkflow).toContain('name: ${{ steps.candidate.outputs.name }}');
    expect(releaseWorkflow).toContain('EXPECTED_SHA: ${{ steps.candidate.outputs.sha }}');
    expect(releaseWorkflow).toContain('name: 校验候选包身份凭据');
    expect(releaseWorkflow).toContain('needs: verify');
    expect(releaseWorkflow).not.toContain("startsWith(github.ref, 'refs/tags/') || inputs.target == 'all'");
  });

  it('republishes an existing tag only from master with matching inputs', () => {
    expect(releaseWorkflow).toContain('          - publish');
    expect(releaseWorkflow).toContain('release_tag:');
    expect(releaseWorkflow).toContain('promotion-target "$RELEASE_TAG"');
    expect(releaseWorkflow).toContain('"$GITHUB_REF" != refs/heads/master');
    expect(releaseWorkflow).toContain("inputs.target != 'publish'");
    expect(releaseWorkflow).toContain('TAG: ${{ needs.verify.outputs.release-tag }}');
    expect(releaseWorkflow).toContain('RELEASE_SHA: ${{ needs.verify.outputs.release-sha }}');
    expect(releaseWorkflow).toContain('pnpm install --filter @opencreator/daemon --frozen-lockfile --ignore-scripts');
    expect(releaseWorkflow).not.toContain('git tag -f');
    expect(releaseWorkflow).not.toContain('git push --force');
  });

  it('keeps build diagnostics separate from validated public release assets', () => {
    expect(releaseWorkflow).toContain(
      'opencreator-desktop-build-manifest-${{ matrix.platform }}-${{ matrix.arch }}.json'
    );
    expect(releaseWorkflow).toContain('pattern: opencreator-desktop-*');
    expect(releaseWorkflow).toContain('merge-multiple: true');
    expect(releaseWorkflow).toContain('name: desktop-build-diagnostics-${{ matrix.name }}');
    expect(releaseWorkflow).toContain('path: ${{ env.OPENCREATOR_DESKTOP_RELEASE_ASSETS }}/*');
    expect(releaseWorkflow).toContain('pattern: krillinai-release-*');
    expect(releaseWorkflow).toContain('path: ${{ env.OPENCREATOR_KRILLINAI_RELEASE_ASSETS }}/*');
    expect(releaseWorkflow).toContain('release-assets.mjs artifacts');
    expect(releaseWorkflow).not.toContain('apps/desktop/release/*.exe');
    expect(releaseWorkflow).not.toContain('apps/desktop/release/krillinai-*');
    expect(releaseWorkflow).toContain('--verify-tag --draft');
    expect(releaseWorkflow).toContain('--draft=false --latest');
  });

  it('publishes separate KrillinAI Server and CLI packages for desktop and Linux targets', () => {
    expect(releaseWorkflow).toContain('run: pnpm krillinai:package');
    expect(releaseWorkflow).toContain(
      'OPENCREATOR_KRILLINAI_TARGET_PLATFORM: ${{ matrix.platform }}'
    );
    expect(releaseWorkflow).toContain(
      'OPENCREATOR_KRILLINAI_TARGET_ARCH: ${{ matrix.arch }}'
    );
    expect(releaseWorkflow).toContain('krillinai-linux-package:');
    expect(releaseWorkflow).toContain('for arch in x64 arm64; do');
    expect(releaseWorkflow).toContain(
      'node scripts/package-krillinai-release.mjs'
    );
    expect(releaseWorkflow).toContain('name: krillinai-release-linux');
    const linuxJob = releaseWorkflow.split('\n  krillinai-linux-package:')[1].split('\n  candidate-ready:')[0];
    const install = linuxJob.indexOf('pnpm install --filter @opencreator/daemon --frozen-lockfile --ignore-scripts');
    expect(linuxJob).toContain('uses: pnpm/action-setup@v4');
    expect(install).toBeGreaterThan(0);
    expect(install).toBeLessThan(linuxJob.indexOf('node scripts/package-krillinai-release.mjs'));
  });

  it('invalidates the Desktop cache when Creator Runtime releases change', () => {
    expect(releaseWorkflow).toContain(
      "'apps/desktop/scripts/creator-runtime-releases.mjs'"
    );
    expect(releaseWorkflow).toContain(
      "'apps/desktop/packaging/daemon-runtime/pnpm-lock.yaml'"
    );
  });

  it('restores reusable tools and caches the version-bound Chromium download', () => {
    expect(releaseWorkflow).toContain(
      'ELECTRON_CACHE: ${{ github.workspace }}/apps/desktop/.cache/electron'
    );
    expect(releaseWorkflow.indexOf('key: desktop-tools-')).toBeLessThan(
      releaseWorkflow.indexOf('run: pnpm install --frozen-lockfile')
    );
    expect(releaseWorkflow).toContain(
      'restore-keys: |\n            desktop-tools-${{ runner.os }}-${{ matrix.arch }}-'
    );
    expect(releaseWorkflow).toContain(
      'restore-keys: |\n            codex-runtime-${{ runner.os }}-${{ matrix.arch }}-'
    );
  });

  it('uploads compressed release archives without recompressing them', () => {
    expect(releaseWorkflow.match(/compression-level: 0/g)).toHaveLength(4);
  });
});
