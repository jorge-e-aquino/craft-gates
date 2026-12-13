# Craft Gates

![Craft Gates: real bugs, turned into checks that fail the run before you open a preview.](assets/readme-header.jpg)

Small, runnable quality checks for designers building real web apps with AI (Claude Code, Cursor, Codex).

Prompting an agent to "make sure it looks great on mobile" works maybe 80% of the time. Turning real visual and behavioral bugs into tiny, runnable exit-code checks makes the other 20% impossible to ship by accident.

Each folder is self-contained: one runnable file, a short plain-English guide, and a copy-paste prompt you can hand straight to your AI coding agent.

## Pieces

| # | Piece | What it catches | Status |
| :--- | :--- | :--- | :--- |
| **01** | [`01-fit-check`](./01-fit-check) | Mobile bottom sheets, cards, and toggles overflowing sideways even when `documentElement.scrollWidth` says `0px` | **Live** |
| **02** | `02-contact-sheet` | UI drift hidden by reviewing one screenshot at a time (tiles 390px dark & light screens into one grid) | Coming next |
| **03** | `03-ai-truth-guard` | AI assistants claiming they updated state when no mutation tool actually ran | Coming soon |
| **04** | `04-stage-profiles` | Context bloat from applying 500-user launch checklists to 2-day prototypes (`mvp` / `beta-craft` / `prod-500`) | Coming soon |
| **05** | `05-guard-hooks` | Mechanical `PreToolUse` hooks + a 5-metric OS scorecard to prune rules that never catch anything | Coming soon |
| **06** | [`06-slop-tells`](./06-slop-tells) | Sections that stack three or more of the 20 default AI design tells (eyebrows, pills, gradient blobs, 01/02/03 cards, Instrument Serif accents and more), while one deliberate tell still passes | **Live** |

---

Built by [Jorge Aquino](https://jorgeaquino.com) · Contact: `me@jorgeaquino.com` · MIT License
