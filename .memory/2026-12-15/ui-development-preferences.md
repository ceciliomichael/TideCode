---
name: user-preferences
description: Use this file for durable information the AI should carry forward: the user's preferences for how the AI should work and respond (including writing, explanations, tone, and format) and other long-term lessons the user wants remembered. Keep entries concise, actionable, and clear about what is a confirmed preference versus context. Don't treat one-off requests as lasting preferences or present uncertain inferences as facts. Do not record sensitive personal information or secrets. Follow the latest explicit instruction when preferences conflict.
---

## UI development

- The user wants TideCode V2 standardized on SoftSurfaceUI whenever possible. Reuse and customize its source-owned components before implementing new UI primitives; use project-specific composition for TideCode behavior.
- Keep control borders visually consistent across default, hover, pressed, and expanded states. Do not add thicker shadow rings on interaction. Preserve accessible keyboard focus and high-contrast feedback.
- Co-develop TideCode V2 with the canonical SoftSurfaceUI project at `D:\templates\softsurface`. Prefer documented props, theme tokens and scoped customization. When the existing API cannot express a needed reusable style or behavior, improve SoftSurfaceUI itself and consume its registry update instead of accumulating consumer-only component patches. Follow each project's planning, verification and release rules; keep TideCode-specific composition and colors in TideCode.
