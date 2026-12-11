// pnpm release:build (S6-5, standard 09): writes dist/northkit-<version>.tar.gz, the one
// artefact a customer installs from, and dist/SHA256SUMS beside it. The archive holds what
// the README's install steps need (deploy/, the source packages the Docker build compiles,
// the root package files, LICENCES) and the buyer docs, and nothing else: no .git, no
// node_modules, no tests, no screenshots, no sprint handovers, no sales kit, no CLAUDE.md
// and no prompts. The version is the root package.json's, kept equal to
// packages/core/src/product.ts by a test. Needs `tar` on the PATH (Git for Windows,
// macOS and Linux all have it); it says so and stops if it is missing.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Plain output, the way the other scripts do it (the lint rule keeps console out of the code).
const log = (...parts) => process.stdout.write(`${parts.join(' ')}\n`);
const fail = (...parts) => process.stderr.write(`${parts.join(' ')}\n`);

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const name = `northkit-${version}`;
const dist = path.join(root, 'dist');
const archive = path.join(dist, `${name}.tar.gz`);

// What goes in. A path listed here that does not exist is reported, not silently skipped:
// a missing buyer doc is a release defect.
const INCLUDE = [
  'deploy',
  'apps',
  'packages',
  'LICENCES',
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'tsconfig.json',
  '.dockerignore',
  'README.md',
  'CHANGELOG.md',
  'LICENCES.md',
  'LICENSE.md',
  'SECURITY.md',
  'docs/user-guide.md',
  'docs/admin-guide.md',
  'docs/compliance',
  'docs/what-northkit-does-and-does-not-do.md',
  'docs/handover-checklist.md',
  'docs/accessibility-statement.md',
];
// Never in the archive, wherever they sit under an included folder.
const EXCLUDE = [
  '.git',
  'node_modules',
  '.next',
  'dist',
  'coverage',
  'playwright-report',
  'test-results',
  'test',
  'e2e',
  '.auth',
  'deploy/backups',
  // The secrets file, and the demo PC's own; .env.example stays, the install script needs it.
  'deploy/.env',
  'deploy/.env.demo',
  'deploy/.env.demo.example',
  'deploy/.env.local',
  '*.test.ts',
  '*.pem',
  '*.key',
  '*.log',
  'apps/web/AGENTS.md',
];

if (spawnSync('tar', ['--version'], { stdio: 'ignore' }).status !== 0) {
  fail('tar is not on the PATH. Install it (Git for Windows ships one) and run again.');
  process.exit(1);
}

const missing = INCLUDE.filter((p) => !fs.existsSync(path.join(root, p)));
if (missing.length) {
  fail(`Not in the repo, so not in the release: ${missing.join(', ')}`);
  if (process.argv.includes('--strict')) process.exit(1);
}
const present = INCLUDE.filter((p) => !missing.includes(p));

fs.mkdirSync(dist, { recursive: true });
fs.rmSync(archive, { force: true });
// A relative archive path and --force-local: GNU tar on Windows would otherwise read a
// drive letter as a remote host.
const args = [
  '--force-local',
  '-czf',
  path.relative(root, archive),
  '-C',
  root,
  // Every path inside the archive starts with northkit-<version>/, as a customer expects.
  `--transform=s,^,${name}/,`,
  ...EXCLUDE.map((e) => `--exclude=${e}`),
  ...present,
];
execFileSync('tar', args, { stdio: 'inherit', cwd: root });

const bytes = fs.readFileSync(archive);
const sha256 = createHash('sha256').update(bytes).digest('hex');
fs.writeFileSync(path.join(dist, 'SHA256SUMS'), `${sha256}  ${path.basename(archive)}\n`);
const count = execFileSync('tar', ['--force-local', '-tzf', path.relative(root, archive)], {
  encoding: 'utf8',
  cwd: root,
})
  .split('\n')
  .filter((l) => l && !l.endsWith('/')).length;
log(
  `${path.relative(root, archive)}: ${(bytes.length / 1024 / 1024).toFixed(1)} MB, ${count} files`,
);
log(`dist/SHA256SUMS: ${sha256}`);
