# PWA Calculator Fix Implementation Plan

> **For agentic workers:** Execute task-by-task with the approved implementation scope.

**Goal:** Make the Dolary PWA calculator resolve the selected province's rate before calculating, remove duplicate calculator-opening races, and preserve the existing USD/IQD and paper-calculator behavior.

**Architecture:** Keep the existing single-file PWA architecture and calculator engine. Change only calculator rate resolution and calculator screen-entry sequencing; do not refactor unrelated PWA systems.

**Tech Stack:** Vanilla JavaScript, browser/PWA APIs, existing Dolary Worker and XEIQD rate endpoints.

**Spec:** Current approved calculator repair plan from the conversation.

## Global Constraints

- Calculator-only scope.
- Keep the main PWA rate display unchanged.
- Keep Instagram/social publishing untouched.
- Preserve 100-USD rate semantics.
- Preserve paper calculator behavior.
- Support iPhone PWA and Android PWA.
- No unrelated refactoring.

## Review Focus

- Opening the calculator before rates finish loading must eventually show a result.
- A selected non-Baghdad province must never silently use Baghdad's rate.
- Concurrent rate requests must remain coalesced.
- USD→IQD and IQD→USD must retain current math.
- Paper-count/remainder output must remain consistent with the converted USD amount.

### Task 1: Calculator rate-resolution sequencing

**Files:**
- Modify: `docs/dolary/pwa-app.js`

**Interfaces:**
- Consumes existing `appState.selectedSlug`, `rateFor`, `ensureCalculatorRate`, and `calc`.
- Produces a single calculator-screen initialization path.

- [x] Root cause confirmed: calculator screen entry calls `calc()` before guaranteed rate readiness and then starts a second rate-resolution path.
- [x] Minimal implementation: resolve the selected province only, remove silent Baghdad fallback, and make calculator screen entry await rate readiness before calculating.
- [ ] Verify syntax/static integrity and calculator behavior cases.

### Task 2: Verification

**Files:**
- No additional production files.

- [ ] Verify the changed code contains no social-publisher changes.
- [ ] Verify only the calculator-related sections changed.
- [ ] Verify the selected-province and fallback paths are correct.
- [ ] Verify existing conversion and paper-calculator formulas remain unchanged.
