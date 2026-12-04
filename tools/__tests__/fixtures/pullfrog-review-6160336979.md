Request changes: `f361dc2` fixes the failing-ci finding of my last review. The new tick case fails on the old read and passes at the head, and `node tools/test-tools.mjs --only drive --only work-finder --only locks` exits 0 with 1803 assertions. One finding of my last review is still not fixed at this head: the body says `Remaining: part 2`, but the ticket asks for `Remaining: none`.

## Standards

- none

## Spec

- BLOCKING: Spec, class 6 (a missed acceptance criterion of the linked ticket): "The PR body says `Tracks thomasluizon/orbit-tickets#<this ticket>` and `Remaining: none`." The body still says `Remaining: part 2, remove the 16 constant echo assertions (CODING_STANDARDS.md LIE-1) outside this diff …`, and the ticket comment says "No parts: the ticket body is the whole order." Those 16 assertions are older code in files this ticket does not touch. `closeFinishedTickets` (`tools/drive.mjs:3758`) closes a ticket only when a merged pull request says `Remaining: none`. With `part 2`, the ticket stays open after the merge, and the driver builds a part the ticket never ordered. Smallest fix: set the line to `Remaining: none`. My last review already has a `LIE-1 | lint rule | …` line under `## Class checks`, and that line parses. `classLines` (`tools/lib/github.mjs:263`) reads every review of the pull request, so `classTickets` (`tools/drive.mjs:2205`) files the 16 instances as one class ticket at merge. That follows CLAUDE.md: "A blocking-class bug outside the change goes to a ticket."

<!-- PULLFROG_DIVIDER_DO_NOT_REMOVE_PLZ -->
<sup><a href="https://pullfrog.com"><picture><source media="(prefers-color-scheme: dark)" srcset="https://pullfrog.com/logos/frog-squircle-18px.png"><img src="https://pullfrog.com/logos/frog-green-full-18px.png" width="9px" height="9px" style="vertical-align: middle; " alt="Pullfrog"></picture></a>&nbsp;&nbsp;｜ [Fix it ➔](https://pullfrog.com/trigger/thomasluizon/orbit-ui-mobile/2849?action=fix&review_id=6160336979) ｜ [View workflow run](https://github.com/thomasluizon/orbit-ui-mobile/actions/runs/46986190446/job/143840454609) ｜ Using `claude-opus-5-5` ｜ [𝕏](https://x.com/pullfrogai)</sup>
