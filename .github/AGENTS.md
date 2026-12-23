# Dolary Engineering Guardrails

## Repository scope
Dolary is a live rate application with a website, PWA, Android app, Cloudflare Worker, scheduled monitoring, ads, and notifications.

## Non-negotiable boundaries
- Never modify notification/push code as part of an unrelated repair.
- Never modify ad/AdMob/AdSense logic as part of an unrelated repair.
- Never commit directly to main.
- Do not change Android signing, credentials, secrets, privacy policy, branding, or release configuration unless the incident explicitly requires it and a human reviews the change.
- Do not add or upgrade dependencies for a narrow bug fix unless the dependency change is itself the incident.
- Prefer the smallest reversible patch over refactoring.

## Repair workflow
1. Reproduce or verify the failure first.
2. Identify the narrowest root cause supported by evidence.
3. Check callers/dependents and existing tests before changing code.
4. Make the smallest patch.
5. Run the most relevant tests plus the browser smoke test when web/PWA code is affected.
6. Open a draft pull request; never merge automatically.
7. Explain evidence, changed files, test results, and remaining uncertainty.

## Rate reliability
Rate data should fail soft: preserve the last known good snapshot rather than returning an empty rate set. Never replace a valid rate with a guessed value.

## Monitoring
The Watchdog may perform guarded rate snapshot/cache recovery. Application-code repairs belong in a reviewable pull request.
