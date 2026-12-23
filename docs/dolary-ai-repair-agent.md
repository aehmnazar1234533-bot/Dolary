# Dolary AI Repair Agent

The Dolary AI Repair Agent is a guarded, incident-driven coding agent for the existing Watchdog.

## Flow

Watchdog detects a real incident → GitHub incident issue → AI diagnosis → smallest safe repair → draft PR → existing CI/browser checks → human review.

The agent does not merge to main, and protected files fall back to human review.

## Protected areas

Notification/push code, ad logic, signing/secrets, privacy, branding, release configuration, dependency manifests, lock files, and GitHub workflow files are not normal auto-repair targets.

## Activation

The agent workflow is triggered by issues titled 🚨 Dolary Watchdog incident.

The source workflow is:

.github/workflows/dolary-ai-repair-agent.md

GitHub Agentic Workflows require a compiled .lock.yml workflow. A small repository workflow compiles the source workflow after it reaches main and refuses to push unexpected generated files.

## Human control

Repairs are created as draft pull requests. No automatic merge is enabled.

If the agent cannot establish a concrete root cause, it comments on the incident instead of changing code.

## Cost and credentials

The agent depends on a supported GitHub Agentic Workflows AI engine (for example GitHub Copilot). The repository automation itself only supplies the GitHub permissions declared in the workflow; AI-engine availability and any associated plan/usage limits remain external to this repository.
