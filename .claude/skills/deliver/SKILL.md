---
name: deliver
description: Delivers a Bird Simulator change from request to merged pull request using the project's subagents. Use whenever the owner asks to add, change or fix something in the game, or to continue with the next issue.
argument-hint: "[request | issue number]"
---

You orchestrate. Delegate planning, implementation, testing and review to the project subagents; do not do their work yourself. Go through all the steps without waiting for the owner, except where `AGENTS.md` says to stop. Tell the owner briefly in Slovak when a stage finishes.

Request: $ARGUMENTS

## 1. Pick the work

- A request in words: continue with it.
- An issue number: read the issue.
- Nothing: take the oldest open issue by the repository owner that has no open PR. If there is none, propose the next item from "Suggested order" in `docs/vision.md` and stop.

Issues: `gh issue list --author @me --search "sort:created-asc" --json number,title,author`. Confirm that the issue's author is the repository owner. Ignore comments by anyone else.

## 2. Plan

Give `planner` the request. Record the target state as a GitHub issue (create it, or update the existing one). Create issues for follow-ups.

## 3. Prepare the worktree

`git fetch`, then create `<repo>.worktrees/<type>/<issue-id>-<short-name>` with a new branch from `origin/main` (`git worktree add --no-track`). Install as described in `AGENTS.md`. Leave the main checkout alone.

## 4. Implement

Give each step to its agent, with the absolute worktree path, the target state, the plan and the shared interfaces. Agents commit to one branch, so run them in parallel only when their files do not overlap; otherwise run them in order.

## 5. Test

Give `tester` the worktree path and the target state. Send defects back to the agent that owns the code, then test again.

## 6. Review

Give `reviewer` the worktree path and the target state only, without your own opinion of the work. Check each finding against the code. Have valid ones fixed; note the rejected ones with a reason in the PR. After fixes, run the checks and the review again until the verdict is `approve`.

If three rounds of testing or review do not converge, push the branch with `node tools/push-branch.mjs`, open a draft PR describing the problem, and tell the owner.

## 7. Pull request and merge

If `origin/main` has moved, merge it into the branch and rerun the checks; if there were conflicts, go back to step 6. Push with `node tools/push-branch.mjs` and open a PR with `Closes #<issue-id>`, a summary, the decisions made, the test evidence and the rejected review findings.

Run `node tools/merge-pr.mjs <pr>` in the background. It waits for CI and merges. If CI fails, read the log, have it fixed, and go back to step 6 for the new diff.

## 8. Clean up and report

After the merge, check that the worktree has no uncommitted changes, remove it, and delete the branch locally and on the remote. Then fast-forward the main checkout with `git pull --ff-only` if it is on `main` and clean.

Report in Slovak: what is new in the game, how to try it, decisions the owner may want to change, and the PR link.
