import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createCodexSkillSourceInstaller,
  type SkillInstallerProcessRunner,
} from '../../src/codex/skills/source-installer.js';

let tempDir = '';

afterEach(() => {
  vi.restoreAllMocks();
  if (tempDir) rmSync(tempDir, { recursive: true, force: true });
  tempDir = '';
});

describe('codex skill source installer', () => {
  it('calls the Codex Skill Installer with the catalog repository, path, ref, and skill id', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'opencreator-skill-source-installer-'));
    const codexHome = join(tempDir, 'codex-home');
    const workDir = join(tempDir, 'work');
    const scriptPath = join(tempDir, 'install-skill-from-github.py');
    writeFileSync(scriptPath, '# test installer');
    const runProcess: SkillInstallerProcessRunner = vi.fn(async (_command, args) => {
      const dest = args[args.indexOf('--dest') + 1]!;
      const name = args[args.indexOf('--name') + 1]!;
      mkdirSync(join(dest, name), { recursive: true });
      writeFileSync(join(dest, name, 'SKILL.md'), '---\nname: test-skill\ndescription: test\n---\n');
    });
    const installer = createCodexSkillSourceInstaller({
      codexHome,
      scriptPath,
      pythonBin: 'python-test',
      sslCertFile: '/certifi/cacert.pem',
      runProcess,
    });

    const sourcePath = await installer.install({
      repository: 'owner/repo',
      skillPath: 'skills/test-skill',
      ref: 'develop',
      skillId: 'test-skill',
      workDir,
    });

    expect(runProcess).toHaveBeenCalledWith(
      'python-test',
      [
        scriptPath,
        '--repo',
        'owner/repo',
        '--path',
        'skills/test-skill',
        '--ref',
        'develop',
        '--name',
        'test-skill',
        '--dest',
        workDir,
        '--method',
        'download',
      ],
      expect.objectContaining({
        cwd: workDir,
        env: expect.objectContaining({
          CODEX_HOME: codexHome,
          SSL_CERT_FILE: '/certifi/cacert.pem',
        }),
      })
    );
    expect(sourcePath).toBe(join(workDir, 'test-skill'));
    expect(existsSync(join(sourcePath, 'SKILL.md'))).toBe(true);
  });

  it('preserves the real Codex Skill Installer error message', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'opencreator-skill-source-installer-'));
    const scriptPath = join(tempDir, 'install-skill-from-github.py');
    writeFileSync(scriptPath, '# test installer');
    const runProcess: SkillInstallerProcessRunner = vi.fn(async () => {
      throw Object.assign(new Error('process exited with code 1'), {
        stderr: 'Error: SKILL.md not found in selected skill directory.\n',
      });
    });
    const installer = createCodexSkillSourceInstaller({
      codexHome: join(tempDir, 'codex-home'),
      scriptPath,
      runProcess,
    });

    await expect(
      installer.install({
        repository: 'owner/repo',
        skillPath: '.',
        ref: 'main',
        skillId: 'test-skill',
        workDir: join(tempDir, 'work'),
      })
    ).rejects.toThrow(
      'CODEX_SKILL_MARKET_INSTALL_FAILED: SKILL.md not found in selected skill directory.'
    );
  });

  it('reports a missing Codex Skill Installer script before spawning a process', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'opencreator-skill-source-installer-'));
    const runProcess: SkillInstallerProcessRunner = vi.fn();
    const installer = createCodexSkillSourceInstaller({
      codexHome: join(tempDir, 'codex-home'),
      runProcess,
    });

    await expect(
      installer.install({
        repository: 'owner/repo',
        skillPath: '.',
        ref: 'main',
        skillId: 'test-skill',
        workDir: join(tempDir, 'work'),
      })
    ).rejects.toThrow(/CODEX_SKILL_MARKET_INSTALL_FAILED: Codex Skill Installer script not found/);
    expect(runProcess).not.toHaveBeenCalled();
  });

  it('does not invoke python3 during construction and lazily resolves and caches SSL_CERT_FILE on install', async () => {
    tempDir = mkdtempSync(join(tmpdir(), 'opencreator-skill-source-installer-lazy-'));
    const codexHome = join(tempDir, 'codex-home');
    const scriptPath = join(tempDir, 'install-skill-from-github.py');
    const certPath = join(tempDir, 'cacert.pem');
    const certProbeCountPath = join(tempDir, 'cert-probe-count.txt');
    const fakePythonPath = join(tempDir, 'fake-python.sh');
    writeFileSync(scriptPath, '# test installer');
    writeFileSync(certPath, 'FAKE CERT');
    writeFileSync(
      fakePythonPath,
      [
        '#!/bin/sh',
        'if [ "$1" = "-c" ]; then',
        `  echo "probe" >> "${certProbeCountPath}"`,
        `  echo "${certPath}"`,
        '  exit 0',
        'fi',
        'dest=""',
        'name=""',
        'while [ "$#" -gt 0 ]; do',
        '  if [ "$1" = "--dest" ]; then dest="$2"; shift 2; continue; fi',
        '  if [ "$1" = "--name" ]; then name="$2"; shift 2; continue; fi',
        '  shift',
        'done',
        'mkdir -p "$dest/$name"',
        'printf "cert=%s\\n" "$SSL_CERT_FILE" > "$dest/$name/SKILL.md"',
      ].join('\n')
    );
    chmodSync(fakePythonPath, 0o755);

    const prevSslCert = process.env.SSL_CERT_FILE;
    delete process.env.SSL_CERT_FILE;
    try {
      const installer = createCodexSkillSourceInstaller({
        codexHome,
        scriptPath,
        pythonBin: fakePythonPath,
      });

      // Construction must NEVER spawn python3 synchronously.
      expect(existsSync(certProbeCountPath)).toBe(false);

      const firstPath = await installer.install({
        repository: 'owner/repo',
        skillPath: 'skills/first',
        ref: 'main',
        skillId: 'first-skill',
        workDir: join(tempDir, 'work-1'),
      });
      expect(readFileSync(join(firstPath, 'SKILL.md'), 'utf8')).toContain(`cert=${certPath}`);
      expect(readFileSync(certProbeCountPath, 'utf8').trim().split('\n')).toHaveLength(1);

      const secondPath = await installer.install({
        repository: 'owner/repo',
        skillPath: 'skills/second',
        ref: 'main',
        skillId: 'second-skill',
        workDir: join(tempDir, 'work-2'),
      });
      expect(readFileSync(join(secondPath, 'SKILL.md'), 'utf8')).toContain(`cert=${certPath}`);
      // Cached: still only 1 certifi probe across two installs.
      expect(readFileSync(certProbeCountPath, 'utf8').trim().split('\n')).toHaveLength(1);
    } finally {
      if (prevSslCert === undefined) delete process.env.SSL_CERT_FILE;
      else process.env.SSL_CERT_FILE = prevSslCert;
    }
  });
});
