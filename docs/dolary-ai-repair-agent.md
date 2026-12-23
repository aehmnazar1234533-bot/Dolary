# Dolary AI Repair Agent

The Dolary AI Repair Agent is a guarded, incident-driven coding agent for the existing Watchdog.

## Flow

Watchdog detects a real incident → GitHub incident issue → AI diagnosis → smallest safe repair → draft PR → existing CI/browser checks → human review.

The agent never merges to main.

## Security model

The agent uses read-only repository permissions and writes only through declared safe outputs. Its PR output is draft-only and protected-file handling falls back to human review. GitHub Agentic Workflows are designed so agent write operations are mediated by safe outputs and protected-file checks.

Automatic repair is explicitly blocked from:
- notification/push code;
- AdMob/AdSense/mediation and ad-placement code;
- signing keys, secrets, credentials, and release configuration;
- privacy policy and branding;
- GitHub workflow files and agent instructions;
- dependency manifests and lock files.

## Activation

The source workflow is:

.github/workflows/dolary-ai-repair-agent.md

GitHub Agentic Workflows require a compiled .lock.yml file to be committed alongside the source workflow. The compiler converts the Markdown workflow into the executable GitHub Actions workflow.

For this personal repository, Copilot inference should use the repository secret COPILOT_GITHUB_TOKEN with a fine-grained personal access token whose Copilot Requests permission is Read. The organization-billed copilot-requests: write path is not available for personal repositories.

The validation workflow intentionally does not push to main. Generate the lock with:

gh aw compile .github/workflows/dolary-ai-repair-agent.md

Then commit both the source .md and generated .lock.yml through the normal reviewed PR flow. This keeps compilation separate from automatic repository writes.

## Human control

Repairs are created as draft pull requests. No automatic merge is enabled.

If the agent cannot establish a concrete root cause, it comments on the incident instead of changing code.

## Current setup state

The agent source and guardrails are prepared in PR #23. The remaining activation prerequisites are:
1. configure COPILOT_GITHUB_TOKEN for the personal repository;
2. compile and commit the generated lock file;
3. review and merge the PR;
4. verify one controlled Watchdog incident reaches the agent and produces either a diagnosis comment or a draft repair PR.

No existing notification or ad implementation is modified by this agent.
