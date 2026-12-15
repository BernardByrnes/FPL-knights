# FPL Knights — Matchday workspace

Status: experimental design branch; requires real Chrome/Playwright and production-build review before release.

## Reference and intent
[VoltAgent awesome-design-md](https://github.com/VoltAgent/awesome-design-md) is the reference method. Studied the Linear, Stripe and Notion design analyses: borrow clear hierarchy, purposeful accents, clean numerical presentation and warm neutral surfaces. Do not copy brand identities, proprietary fonts, marketing gradients or landing-page scale. Alternative considered: charcoal matchday broadcast; selected daylight analytical workspace for prolonged reading and dense comparison.

## Visual system
- Canvas #f5f6f2, white cards, text #18291f, secondary #596a60, hairline #dce4dc, forest accent #246346.
- Semantic positive green, warning #94631b, error #9b362e. Charts: forest #276849, ochre #97601d, teal #277d85, plum #7955a1. Use text and patterns as well as color where possible.
- System sans; 29–38px page heading, 19px section headings, 13–14px body, 11px metadata. Tabular numerals in metrics. 8px controls, 12px panels, subtle 1px borders.
- Keep the pitch a dark green field with legible light labels. Bench is a neutral surface. No decorative gradients outside the field's existing mowing pattern.
- Wide overview: squad and gameweek tools left, four compact rankings right. Smaller widths stack sections. Tablet rail and mobile bottom navigation. Preserve table-local horizontal scrolling and phone card layouts.
- Focus indication, visible selected states, readable semantic warnings, mobile touch targets. Keep existing labels and callbacks.

## Non-negotiable functional boundaries
No changes to ingestion, forecast data or licensing, ranking/optimizer logic, null semantics, transfer finder, comparison math, freshness, deadline or sources. Keep all four tabs and existing dialogs, filters, pagination and actions. No new dependencies. No production deployment without visual and functional evidence.

## Acceptance
Compare main and candidate at 1440×900, 1024×768, 834×1112, 390×844 and 320px; inspect actual pixels. Test overview pitch and both tools, rankings, player dialog, filters/pagination, 4-player comparison, forecast list and transfer finder, unavailable/stale states, mobile controls, keyboard and reduced motion. Check contrasts, no page-wide overflow, table-local scrolling, no console errors; run npm ci, typecheck, lint, tests and build. Do not mark approved from CSS inspection alone.
