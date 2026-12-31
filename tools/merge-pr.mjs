// Merge gate: waits for CI on the PR's current commit and squash-merges exactly that commit.
// Usage: node tools/merge-pr.mjs <pr-number>
import { execFileSync } from 'node:child_process';

const REQUIRED_CHECK = 'check';
const TIMEOUT_MS = 20 * 60_000;
const POLL_MS = 10_000;
const MAX_READ_FAILURES = 5;

const gh = (...args) => execFileSync('gh', args, { encoding: 'utf8' });
const fail = (message) => {
  console.error(message);
  process.exit(1);
};

const number = process.argv[2];
if (!/^\d+$/.test(number ?? '')) fail('Usage: node tools/merge-pr.mjs <pr-number>');

const { owner } = JSON.parse(gh('repo', 'view', '--json', 'owner'));
const deadline = Date.now() + TIMEOUT_MS;
const wait = () => new Promise((resolve) => setTimeout(resolve, POLL_MS));
let readFailures = 0;

for (;;) {
  let pr;
  try {
    pr = JSON.parse(
      gh('pr', 'view', number, '--json', 'state,isDraft,author,baseRefName,isCrossRepository,mergeable,headRefOid,statusCheckRollup'),
    );
    readFailures = 0;
  } catch (error) {
    if (++readFailures >= MAX_READ_FAILURES) fail(`Cannot read the PR: ${error.message}`);
    await wait();
    continue;
  }
  if (pr.state !== 'OPEN') fail(`PR is ${pr.state}.`);
  if (pr.isDraft) fail('PR is a draft.');
  if (pr.author.login !== owner.login || pr.isCrossRepository) fail('PR does not come from the repository owner.');
  if (pr.baseRefName !== 'main') fail('PR does not target main.');
  if (pr.mergeable === 'CONFLICTING') fail('PR has conflicts with main.');

  const checks = pr.statusCheckRollup;
  const required = checks.some((check) => check.name === REQUIRED_CHECK);
  const finished = checks.every((check) => (check.status ? check.status === 'COMPLETED' : check.state !== 'PENDING'));
  if (required && finished && pr.mergeable === 'MERGEABLE') {
    const failed = checks.filter((check) => (check.conclusion ?? check.state) !== 'SUCCESS');
    if (failed.length > 0) fail(`Checks did not pass: ${failed.map((check) => check.name ?? check.context).join(', ')}`);
    gh('pr', 'merge', number, '--squash', '--match-head-commit', pr.headRefOid);
    console.log(`Merged PR #${number} at ${pr.headRefOid}.`);
    break;
  }
  if (Date.now() > deadline) fail('Timed out waiting for CI.');
  await wait();
}
