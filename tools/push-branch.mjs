// Pushes the current task branch to the same name on origin. It cannot push to main or force-push.
// Usage: node tools/push-branch.mjs
import { execFileSync } from 'node:child_process';

const branch = execFileSync('git', ['branch', '--show-current'], { encoding: 'utf8' }).trim();
if (process.argv.length > 2 || !/^(feature|bug)\/\d+-[a-z0-9-]+$/.test(branch)) {
  console.error(`Refusing to push "${branch}". Expected no arguments and a branch like feature/12-short-name.`);
  process.exit(1);
}
execFileSync('git', ['push', '-u', 'origin', `refs/heads/${branch}:refs/heads/${branch}`], { stdio: 'inherit' });
