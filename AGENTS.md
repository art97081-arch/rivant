# Rivant Agent Rules

These rules apply to every Codex task in this repository.

## Required Workflow

- Before changing code, read this `AGENTS.md` and the relevant documents in `/docs`.
- Do not finish a task without running the available quality checks:
  - lint;
  - typecheck;
  - build;
  - relevant tests.
- If a requested check is unavailable, report the missing script or blocker explicitly.
- After UI changes, run a screenshot review of the affected screens.
- After user-flow changes, run a Playwright check for the affected scenario.
- After security-sensitive changes, run a security review.
- Do not change deal business logic without describing the consequences.
- Do not change roles, statuses, access rules, or security-critical code without explaining the impact.

## Product Boundaries

- Client, trader/merchant, and admin are separate zones of the system.
- Admin UI must not be mixed into client UI.
- Mock data and `localStorage` are acceptable only for MVP work and must remain easy to replace.
- All amounts, rates, commissions, spreads, and Rivant holds must be calculated on the backend.
- Client, trader, and admin roles must never be enforced only on the frontend.
- Critical actions must be logged.

## Security-Sensitive Areas

Treat these areas as security-sensitive and require extra review:

- deal creation;
- deal status transitions;
- trader selection;
- payment details;
- chat;
- dispute flow;
- admin manual control;
- merchant limits;
- user identity;
- role-based access;
- audit log;
- exchange rate fixation.

## Documentation Map

- `/docs/rivant-product-rules.md` — product roles, zones, and MVP limits.
- `/docs/design-system.md` — UI direction, design system, and screenshot review expectations.
- `/docs/ui-principles.md` — user-facing UI rules and flow clarity.
- `/docs/security-rules.md` — mandatory security rules.
- `/docs/deal-flow.md` — deal lifecycle, statuses, and status-change side effects.
- `/docs/dispatch-system.md` — future trader selection and dispatch model.
- `/docs/economy-model.md` — economic terms and backend-only calculation rules.
