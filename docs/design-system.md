# Design System

## Direction

The client product should feel like a light premium exchanger UI: clear, trustworthy, fast to scan, and focused on the exchange decision.

Merchant and admin surfaces may be denser and more operational. They should prioritize repeated work, comparison, filtering, status visibility, and fast action.

Figma is not required for this project. Use implementation, screenshots, and browser review as the design feedback loop.

## Review Rule

After UI changes, run a screenshot review for affected screens. Check desktop and mobile when the changed surface is responsive or user-facing.

## Color

- Client surfaces: light background, strong text contrast, restrained accents, clear status colors.
- Merchant/admin surfaces: denser information hierarchy, darker or neutral operational palettes are acceptable when they improve scanning.
- Status colors must communicate state consistently:
  - success/completed: green;
  - warning/waiting/manual review: amber or yellow;
  - danger/dispute/cancelled/risk: red;
  - neutral/system/inactive: slate or gray;
  - primary action/accent: blue or a single brand accent.

## Components

- Buttons must have clear hierarchy: primary action, secondary action, dangerous action, disabled state.
- Tables must support scanning: stable columns, visible statuses, clear next action, and no hidden critical information.
- Cards should frame repeated items such as offers, deals, metrics, and payment methods. Avoid nesting cards inside cards.
- Forms must show labels, validation, disabled/loading states, and clear error text.
- Error states must explain what happened and what the user can do next.

## Interface Zones

- Client screens should optimize for comprehension and confidence.
- Merchant screens should optimize for queue handling and operational speed.
- Admin screens should optimize for risk, traceability, and controlled manual intervention.
