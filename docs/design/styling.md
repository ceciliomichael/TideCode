---
name: DESIGN
description: Record useful, durable knowledge about the product and its design, including user workflows, interface conventions, and meaningful design decisions. Distinguish the implemented experience from confirmed decisions or intended direction. Update this document whenever there is useful information to preserve, whether or not implementation work has occurred.
---

## Styling convention

The default styling approach is plain CSS with shared values in `index.css` and component styles in CSS Modules.

- **`index.css`:** Define shared design values such as colors, spacing, fonts, and border radii as CSS custom properties, usually on `:root`. Keep resets, base fonts, and page defaults here. Load this file once at the app entry point or root layout.
- **CSS Modules (`*.module.css`):** Define each component's layout, appearance, responsive styles, and interaction states here. Use shared values from TideCode's `src/index.css` and the SSUI global stylesheet it imports (`src/components/ui/styles/globals.css`) through `var(--variable-name)`. Modules access these variables through the CSS cascade without importing either stylesheet again.

Keep values local when they belong to only one component. Create global variables for values that are reused or should stay consistent across the app, rather than turning every CSS value into a global variable.

Control borders and shadow rings stay consistent during interaction. The canonical SoftSurfaceUI components now preserve resting hover shadows and keep outlined and ghost fields shadow-free when expanded. Its anchored floating layers direct their shadows away from the trigger and selected dropdown options retain their selection color. TideCode uses official consumer tokens for density, weights, primary colors, menu radius and native input alignment rather than local library patches. Keep background-based hover and keyboard focus feedback, and forced-colors accessibility outlines. Shared SSUI styles prevent accidental text selection on interactive controls while preserving selection in editable fields, Markdown, code and readable content.

For unreleased SoftSurfaceUI changes, regenerate the registry in `D:\templates\softsurface` with `pnpm registry`, then run its local CLI from `apps/desktop` to review `diff` and synchronize `update`. This keeps the installed source and hashes in `softsurface.json` aligned without publishing to npm. Do not update from an older published registry while relying on unreleased local APIs.


Command palettes use the shared SoftSurfaceUI result layout: descriptive rows place their icon beside the title and start the second line at the icon inset; right-side metadata remains aligned, and single-line actions retain their compact geometry. TideCode command palettes use a maximum 720px width and 480px results region, constrained by the viewport. The Lucide MessageCircle glyph identifies conversations in recent/history rows, chat tabs and ordinary conversation empty states; search, archive and compose actions keep their distinct icons.
For custom dropdown or popover triggers, apply the shared cap-height-centered typography class to custom text labels (including status-bar labels and badges). In horizontal toolbars, use a flex-aligned trigger wrapper instead of an inline-block around an inline-flex button: the latter can introduce a descender gap and offset the entire control. Verify both the internal glyph/text center and the control center relative to its neighbors. Keep the existing SSUI primitives and sizing tokens.

**Text-adjacent icons:** use a square 1em glyph (width and height equal to the adjacent label's font size), centered vertically with that label. In a two-line row, align the glyph with the title, not the full row. Apply this convention throughout TideCode, including buttons, menus, selectors, navigation, and status labels. Keep independent icon-only hit targets accessible and preserve intentionally sized logos, file-type artwork, illustrations and diagrams. Do not globally resize every SVG.

Dialog action footers share one compact density: 30px control height, 13px label size, 18px line height, 4px by 10px button padding, and 8px gaps. Keep footer insets aligned with the dialog header and body (including 16px compact Git receipts). Close icons use a separate 28px hit target. Preserve explicit narrow touch-target rules and custom form submit layouts.
