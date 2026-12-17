# DESIGN.md — Design System & UI Component Specification (`collegedebt.app`)

Visual design, color tokens, typography, layout metrics, and component parameters for the **College Debt SMP** website, wiki, Paintings Studio, Music Discs & Goat Horns Studios, and companion properties. Derived from WordPress **Twenty Twenty-Four (TT4)** with custom Minecraft pixel accents, Onyx dark mode, and a 12-dye user personalization system.

---

## 1. Color System & Personalization Tokens

### A. Surface & Text Tokens
Defined in [`static/css/wp-theme.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/wp-theme.css) and adapted for dark mode in [`static/css/theme-dark.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/theme-dark.css) (activated automatically via `@media (prefers-color-scheme: dark)` when `data-theme="auto"`, or explicitly via `html[data-theme="dark"]`):

| Token | Light | Dark (Onyx) | Role |
|---|---|---|---|
| `--wp--preset--color--base` | `#f0efed` | `#131416` | Page canvas, subtle recessed inputs (`pt-input`, `pt-stepper`) |
| `--wp--preset--color--base-2` | `#ffffff` | `#1c1e22` | Elevated surfaces (cards, popovers, dialogs, footer, buttons) |
| `--wp--preset--color--contrast` | `#111111` | `#f0f1f3` | Primary copy & headings |
| `--wp--preset--color--contrast-2` | `#636363` | `#9ca3af` | Secondary copy, field labels, dates, author metadata |
| `--wp--preset--color--contrast-3` | `#a4a4a4` | `#374151` | Rules (`<hr>`), pager separators |
| `--wp--preset--color--accent` | `#cfcabe` | `#2a2e35` | Card borders and dividers |
| `--control-border` | `#7a756e` | `#767e8c` | Text field, select, and dropdown borders (3:1 against the field fill and the card) |
| `--wp--preset--color--accent-2` | `#c2a990` | `#d4bba2` | Warm parchment accent |
| `--header-bg` | `#f0efedc9` | `rgba(19, 20, 22, 0.85)` | Translucent sticky header background |
| `--backdrop-scrim` | `rgba(240, 239, 237, 0.75)` | `rgba(10, 11, 13, 0.75)` | Frosted modal & lightbox backdrop |

### B. Brand Accent Tokens & 12-Dye Palette (`data-accent`)
Declared in [`static/css/theme-personalize.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/theme-personalize.css) and exposed as `--brand-accent`, `--brand-accent-hover`, `--brand-accent-muted`, `--brand-accent-gradient`, and `--brand-accent-contrast` (`--brand-teal*` aliases `--brand-accent*`):

| Attribute | Light Solid | Light Hover | Light Muted | Dark Solid | Dark Hover | Dark Muted | Dark Contrast Text |
|---|---|---|---|---|---|---|---|
| `cyan` (default) | `#0e7490` | `#007fa0` | `rgba(14, 116, 144, 0.12)` | `#22d3ee` | `#67e8f9` | `rgba(34, 211, 238, 0.16)` | `#111111` |
| `red` | `#b02e26` | `#c83830` | `rgba(176, 46, 38, 0.12)` | `#c93f39` | `#ca474b` | `rgba(201, 63, 57, 0.18)` | `#ffffff` |
| `orange` | `#bd4f00` | `#c65000` | `rgba(189, 79, 0, 0.12)` | `#f9801d` | `#fb923c` | `rgba(249, 128, 29, 0.18)` | `#111111` |
| `yellow` | `#956900` | `#9e6b00` | `rgba(234, 179, 8, 0.18)` | `#facc15` | `#fde047` | `rgba(250, 204, 21, 0.18)` | `#111111` |
| `lime` | `#517c00` | `#548100` | `rgba(81, 124, 0, 0.12)` | `#80c71f` | `#a3e635` | `rgba(128, 199, 31, 0.18)` | `#111111` |
| `green` | `#3c6114` | `#4d7a1a` | `rgba(60, 97, 20, 0.12)` | `#5e7c16` | `#418400` | `rgba(94, 124, 22, 0.18)` | `#ffffff` |
| `light-blue` | `#007abd` | `#0369a1` | `rgba(0, 122, 189, 0.13)` | `#38bdf8` | `#7dd3fc` | `rgba(56, 189, 248, 0.18)` | `#111111` |
| `blue` | `#2b3fa3` | `#374fc7` | `rgba(43, 63, 163, 0.12)` | `#5460ed` | `#636ad3` | `rgba(84, 96, 237, 0.18)` | `#ffffff` |
| `purple` | `#742da3` | `#8a38c2` | `rgba(116, 45, 163, 0.12)` | `#9843e5` | `#9458cc` | `rgba(152, 67, 229, 0.18)` | `#ffffff` |
| `pink` | `#b8326a` | `#cf3e7c` | `rgba(184, 50, 106, 0.12)` | `#f472b6` | `#f9a8d4` | `rgba(244, 114, 182, 0.18)` | `#111111` |
| `gray` | `#4b5563` | `#374151` | `rgba(75, 85, 99, 0.13)` | `#9ca3af` | `#d1d5db` | `rgba(156, 163, 175, 0.18)` | `#111111` |
| `jeb` | `oklch(0.52 0.18 H)` | `oklch(0.44 0.18 H+45deg)` | `oklch(0.55 0.16 H / 0.14)` | `oklch(0.76 0.16 H)` | `oklch(0.84 0.14 H+45deg)` | `oklch(0.76 0.16 H / 0.18)` | `#ffffff` / `#111111` |

*Light `--brand-accent-contrast` is `#ffffff` across all 12 dyes. `jeb` animates `--jeb-hue` over an 8s linear cycle and stops under `prefers-reduced-motion: reduce`.*

### C. Persistence & Zero-FOUC Initialization
- `localStorage` keys: `collegedebt_theme` (`auto` | `light` | `dark`), `collegedebt_accent` (12 dyes above), `collegedebt_font` (`default` | `sans` | `serif` | `mojangles`), and `collegedebt_avatar_cache` (JSON `{ email, status, dataUrl?, ts }`, `24h` hit / `1h` miss TTL so page navigations reuse the `112px` cached profile photo synchronously without re-fetching `/api/session/avatar`).
- `sessionStorage` hint: `collegedebt_auth_hint` (`"1"` | `"0"`) drives `data-account="signed-in"` on initial load so the Key/Profile/Avatar header icon does not flicker before `/cdn-cgi/access/get-identity` resolves.
- An inline script in `<head>` ([`layouts/_default/baseof.html`](file:///Users/cherryquartzio/Repos/college-debt.github.io/layouts/_default/baseof.html)) applies `data-theme`, `data-accent`, `data-font`, and `data-account` synchronously before first paint.

---

## 2. Typography & Spacing

### A. Font Families
1. **Minecraft (`'Minecraft', monospace`)** — `/assets/fonts/minecraft/Minecraft.otf` (`400`) & `/assets/fonts/minecraft/Minecraft-Bold.otf` (`700`), bundled from [`IdreesInc/Minecraft-Font`](https://github.com/IdreesInc/Minecraft-Font) (SIL OFL 1.1; see `/assets/fonts/minecraft/LICENSE`) with `size-adjust: 90%` in `@font-face` (`18 unitsPerEm`, matching the prior `0.700 em` cap height / `0.500 em` x-height and keeping `20px` nav/title pixels aligned to the `18px` grid).
   Used for primary page titles (`h1`, `h2`) and header navigation in `default` mode, and globally in `mojangles` mode. All page `h1` titles share a standardized scale token `--h1-font-size` (`--wp--preset--font-size--x-large`: `clamp(1.85rem, 1.85rem + ((1vw - 0.2rem) * 1.083), 2.5rem)`). Always disable smoothing to keep pixel edges sharp:
   ```css
   font-family: 'Minecraft', monospace !important;
   -webkit-font-smoothing: none !important;
   -moz-osx-font-smoothing: unset !important;
   font-smooth: never !important;
   text-rendering: geometricPrecision !important;
   ```
2. **Inter (`'Inter', sans-serif`)** — `/assets/fonts/inter/Inter-VariableFont_slnt,wght.woff2` (300–900) with `size-adjust: 95%` in `@font-face` (`capHeight` `0.691 em`, `xHeight` `0.518 em`, scaled to match Minecraft `90%` and Noto Serif `97%`).
   Body copy, subheadings (`h3`–`h6`), controls, buttons, inputs, tables, search, popovers, and cards.
3. **Noto Serif (`'Noto Serif', Georgia, serif`)** — `/assets/fonts/noto-serif/` with `size-adjust: 97%` in `@font-face` (`capHeight` `0.693 em`, `xHeight` `0.520 em`, matching Inter `95%` within `<0.4%`).
   Long-form reading typography for `data-font="serif"`.
4. **Cardo (`'Cardo', Georgia, serif`)** — `/assets/fonts/cardo/`.
   Used wherever `.has-heading-font-family` is explicitly set.

*(UI icon fonts such as Font Awesome `i[class*="fa-"]` and monospace `<code>`/`<pre>` blocks retain their own font stacks regardless of `data-font`.)*

### B. Spacing Scale, Layout Containers & Corner Radius
- Spacing tokens: `--wp--preset--spacing--10` (`1rem`), `--20` (`min(1.5rem, 2vw)`), `--30` (`min(2.5rem, 3vw)`), `--40` (`min(4rem, 5vw)`), `--50` (`min(6.5rem, 8vw)`).
- Editorial width classes: `.is-layout-constrained` (~`620px`), `.alignwide` (~`1280px`), `.alignfull` (`100vw`).
- Chrome alignment container: `.site-header-row` and `.site-footer-row` share `max-width: 1440px` and `max(1.25rem, env(safe-area-inset-*))` horizontal padding (`viewport-fit=cover` on `<meta name="viewport">` with `env(safe-area-inset-top/bottom)` applied to header/footer, mobile nav/wiki drawers, lightbox dock, and standalone views so edge-to-edge PWAs extend cleanly under the system gesture pill on Android and iOS/iPadOS). Desktop site logo width is `180px` (`height: 38px` proportional to SVG viewBox); mobile `<= 600px` hides the header logo globally (keeping `155px` inside the open mobile nav drawer) and replaces it with `.site-pwa-page-title` (`20px`, `text-overflow: ellipsis`) alongside single-row non-wrapping action icons.
- Sticky header: `.site-header-group` (`10px` vertical padding, `backdrop-filter: blur(12px)`, `.is-scrolled` bottom border), with `.site-header-row` enforcing `min-height: 33px` sitewide (matching mobile header height so hiding the site logo on tight/PWA viewports never shrinks the header below `53px`), exposing `--site-header-height: 59px` desktop / `56px` mobile (`<= 600px`). Desktop header navigation (`.site-header-nav`) stays centered within `.site-header-row` with the site logo visible whenever `>= 24px` clearance exists on both sides; when space tightens above `600px` (`.is-nav-tight`) or in standalone PWA windows (`data-pwa="standalone"`), the desktop site logo hides (preserving `.wiki-mobile-sidebar-toggle` up to `820px`) and `.site-header-nav` aligns left opposite `.site-header-actions`.
- Sticky footer layout: `main`, `.wp-site-blocks > main` sets `min-height: calc(100vh - 83px)`.
- **Default Popover Inset (`--popover-inset: 14px`)** — Shared horizontal/vertical inset and divider spacing applied across floating popovers (`.site-personalize-dialog`, `.site-account-dialog`), mobile outer clamp (`calc(100vw - 2 * var(--popover-inset))`), and Search modal (`.site-search-modal`, `.site-search-fallback-form`, `.pagefind-ui__search-input` margin, `.pagefind-ui__drawer` side/bottom padding, `.site-search-footer` horizontal padding).
- **Corner Radius Scale** (declared on `:root` in [`static/css/custom.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/custom.css)):
  - **Default (`--radius-default: 8px`)** — Shared baseline derived from sitewide image framing (`.wp-block-image img`, `.wiki-cover-banner`, `.wiki-article-body img`) and applied uniformly to buttons (`.pt-btn`, `.pt-tab-btn`, `.au-transport-btn`, `.error-404-btn`, `.pagefind-ui__button`, `.site-account-btn-action`, `.site-account-link-item`, `.pt-stage-icon-btn`, `.wiki-mobile-toc-toggle`, `.skip-link`, `:focus-visible` rings), form controls (`.pt-input`, `.pt-dropdown-trigger`, `.pt-stepper`), content/studio cards (`.post-entry-card`, `.wiki-pager-card`, `.pt-card`, `.pt-gallery-card`, `.au-pack-banner`, `.au-waveform-wrap`, `.au-disc-visual-box`, `.au-lib-card`, `.wiki-hint`, `.wiki-tabs`), and compact modal/dropdown option tiles (`.home-wiki-button` and `.pt-btn-sharp` intentionally retain `0px` sharp corners to match `--wp--preset--shadow--sharp`).
  - **Popovers & Floating Overlays (`--radius-popover: 12px`)** — Slightly rounder container radius used for floating header popovers (`.site-personalize-dialog`, `.site-account-dialog`), overlay dialogs (`.site-search-dialog`), the floating lightbox command bar (`.site-lightbox-bar`), custom dropdown menus (`.pt-dropdown-menu`), `.pt-tablist`, `.wiki-sidebar-card`, and off-screen wiki drawers.
  - **Specialized / Micro Radii**: Inline `<kbd>`, `<code>`, `<mark>`, badges/chips (`4px`–`6px`), and circular swatches/badges (`50%` / `999px`).

---

## 3. Common Elements & Standard Parameters

### A. Standalone Buttons (`40px` Standard)
All individual labeled buttons share a **`40px`** standard height so controls align cleanly across the site regardless of active `data-font`:

| Control | Selector(s) | Height / Box | Padding | Typography | Surface & Border | Hover State |
|---|---|---|---|---|---|---|
| **Neutral Standalone Button** | `.error-404-btn`, `#site-search-container .pagefind-ui__button`, `.pt-btn` | `min-height: 40px`, `box-sizing: border-box` | `0.45rem 1rem` | `Inter`, `0.9rem`, `font-weight: 400`, `line-height: 1.2` | `base-2` fill, `1px solid accent`, `border-radius: 8px`, `contrast` text | Border & text shift to `--brand-accent` (`.pagefind-ui__button` renders shadowless; others use subtle shadow) |
| **Primary CTA Button** | `.pt-btn-primary`, `.site-account-btn-primary` | `min-height: 40px` | `0.45rem 1rem` (`0.45rem 0.9rem` in popover) | `0.9rem`, `font-weight: 400`, `line-height: 1.2` | `--brand-accent` fill & `1px` border, `8px` radius, `--brand-accent-contrast` text | `--brand-accent-hover` fill & border |
| **Workspace Tabs** | `.pt-tab-btn` | `min-height: 40px` | `0.45rem 1rem` | `0.92rem`, `400` (`500` active), `line-height: 1.2` | `transparent` inside `.pt-tablist` (`12px` radius, `0.3rem` padding); `8px` tab radius | `--brand-accent-muted` hover; `--brand-accent` fill + `--brand-accent-contrast` text when `.is-active` |
| **Danger Buttons** | `.pt-btn-danger-outline`, `.pt-btn-danger` | Matches `.pt-btn` / `.pt-btn-xs` | Matches `.pt-btn` / `.pt-btn-xs` | `font-weight: 400` | `#b91c1c` text (light) / `#f87171` (dark) for outline; `#dc2626` solid white-text fill | `#dc2626` / `#b91c1c` |
| **Sharp Block CTAs** | `.home-wiki-button`, `.offline-retry-btn`, `.pt-btn-sharp` (`#pt-publish-btn`, `#md-publish-btn`, `#gh-publish-btn`) | `min-height: 40px !important` | `0.45rem 1.1rem` | `0.9rem` (`1.05rem` on home/offline), `font-weight: 400`, `line-height: 1.2` | Solid fill (base white on home gradient; `--brand-accent` fill & `--brand-accent-contrast` text on `/offline/` retry and Publish card), zero border, `0px` sharp corners, `6px 6px 0` sharp shadow (`0.2` light / `0.6` dark) | `--brand-accent` text on white (home) / `--brand-accent-hover` fill (offline retry & Studio) |

**Intentional Exceptions (Non-40px Controls)**:
- **Compact card & inline controls (`.pt-btn-xs`)**: `min-height: 30px`, `padding: 0.25rem 0.55rem`, `0.78rem` text, `8px` radius (used for `Reset crop` and `Edit`/`Delete`/`Save`/`Cancel` inside dense `245px` gallery cards).
- **Stage overlay icon buttons (`.pt-stage-icon-btn`)**: `30px × 30px`, `8px` radius (Download PNG & Trash icons on Studio cards).
- **Header utility triggers (`.site-personalize-btn`, `.site-search-btn`, `.site-account-btn`, `.site-mobile-nav-close`, `.wiki-mobile-sidebar-toggle`)**: `24px × 24px` hit target, borderless transparent background, `20×20` (`24×24` mobile close/menu) SVG icons. Matches desktop navigation highlight behavior: icons tint to `--brand-accent` **only when their popover/drawer/modal is open** (`[aria-expanded="true"]`, `.has-search-open`, `.has-wiki-sidebar-open`) or keyboard-focused (`:focus-visible`), and darken/lighten to neutral gray (`--wp--preset--color--contrast-2`) on closed `:hover`. When signed in with a Microsoft profile picture loaded (`.site-account-btn.has-avatar`), the trigger expands to a `28px × 28px` circular avatar (`999px` radius) with a `2px solid var(--brand-accent)` ring when its popover is open (or neutral `--wp--preset--color--contrast-2` ring on closed hover).
- **Wiki TOC mobile toggle (`.wiki-mobile-toc-toggle`)**: `34px × 34px`, `8px` radius, `1px solid accent`.
- **Wiki sidebar nav rows & Account quick links / Sign out (`.wiki-nav-item`, `.site-account-link-item`)**: Excluded from the `40px` button rule to match compact navigation density (`0.42rem 0.65rem` padding, `6px` radius, `0.92rem` / `line-height: 1.35`, `16×16` secondary icons, subtle neutral hover `rgba(0, 0, 0, 0.04)` light / `rgba(255, 255, 255, 0.05)` dark).
- **Multi-line navigation & post cards (`.wiki-pager-card`, `.wiki-content-ref-link`, `.post-entry-card`)**: `.wiki-pager-card` and `.wiki-content-ref-link` use `base-2` surface, `8px` radius, `1rem 1.25rem` padding with auto height; `.post-entry-card` uses a clear (`transparent`) background, `1px solid var(--wp--preset--color--contrast-3)` outline, `8px` radius, normal-weight title with a full-card stretched post link (`z-index: 1`), and individually clickable author/category links (`z-index: 2`). Both Wiki (`wiki/single.html`, `list.html`) and Posts (`posts/single.html` via `.post-pager-wrap`) enforce identical pager spacing (`3.5rem` desktop / `2.5rem` mobile `<= 820px` top margin above divider, and `2rem` total bottom clearance before `<footer>`).

### B. Inputs, Selects & Steppers
- **Universal Focus Rule** ([`assets/css/components.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/assets/css/components.css)): Links, buttons, summaries, and `[tabindex]` controls use a two-tone `:focus-visible` ring (`box-shadow: 0 0 0 2px var(--wp--preset--color--base)` inside `outline: 2px solid var(--wp--preset--color--contrast)` at `outline-offset: 2px`). Text `<input>` and `<textarea>` controls remove outer focus outlines (`outline: none !important`) and highlight solely via `border-color: var(--brand-accent) !important`. Non-focus clicks keep outlines suppressed (`:focus:not(:focus-visible)`).
- **Studio Form Fields & Custom Dropdowns (`.pt-input`, `.pt-dropdown`)**:
  - Height: `38px`, `8px` radius (`--radius-default`), `background: var(--wp--preset--color--base)`, `1px solid var(--control-border)`, `0.9rem` font size.
  - `.pt-input`: `padding: 0.45rem 0.75rem`. Compact inline variant (`.pt-input-compact`): `34px` height, `0.84rem`.
  - `.pt-dropdown`: Site-themed ARIA `listbox` replacement (zero browser-native `<select>` popups) rendered for Detail Scale, Canvas Scaling, Audible Range, and Gallery Filters. Trigger button aligns label left (`0.75rem`) and `16×16` chevron SVG right (`rotate(-180deg)` counterclockwise when `.is-open`); border highlights to `--brand-accent` whenever `.is-open` (plus keyboard `:focus-visible`) and clears cleanly upon closing. Floating `.pt-dropdown-menu` uses `base-2` surface, `12px` popover radius, `6px` padding, `4px` option gap, and `8px` option tiles; selected entries (`.is-selected`) keep `--brand-accent-muted` fill, `--brand-accent` text (`font-weight: 500`), and checkmark `.pt-dropdown-option-check`, while hovering or arrow-navigating non-selected entries uses neutral sidebar-matched gray (`rgba(0, 0, 0, 0.05)` light / `rgba(255, 255, 255, 0.06)` dark).
- **Increment Steppers (`.pt-stepper`)**:
  - `38px` height, `8px` radius (`30px 1fr 30px` CSS Grid for `-`, `.pt-stepper-val`, `+`), paired in a 2-row stack (`8px` gap) beside the `104px × 104px` square painting grid picker (`38 + 8 + 20 + 38 = 104px` total alignment height).
  - **Editable Inline Variant (`.au-stepper-full` + `input.au-stepper-input`)**: Full-width variant for Audio Studio Start/End trim bounds (`0.01s` centisecond `<input type="number">` precision replacing static `.pt-stepper-val`, plus `.au-stepper-wide` min-width `48px`). Follows the universal text-input focus rule: zero outer focus ring (`outline: none`), highlighting only via `border-color: var(--brand-accent)` on the `.pt-stepper` container.
- **Search Modal Input (`.pagefind-ui__search-input`, `.site-search-fallback-input`)**:
  - `48px` height, `1.5px solid accent` border, `8px` radius, `20×20` magnifying glass icon at `left: calc(14px + 0.85rem)` and `26×26` clear `✕` button `0.75rem` inside the `14px` outer inset.

### C. Floating Header Popovers & Overlays
1. **Popover Card Pattern (`.site-personalize-dialog`, `.site-account-dialog`)**:
   - Anchored beneath the triggering header icon on desktop; fixed centered below the sticky header (`top: calc(var(--site-header-height, 56px) + 10px)`) at `<= 600px`.
   - `14px` default padding & divider rhythm (`--popover-inset`), `12px` radius (`--radius-popover`), `1px solid accent`, `base-2` surface, standardized drop-shadow opacity `--shadow-popover-opacity` (`0.14` light via `--shadow-popover: 0 16px 40px rgba(0, 0, 0, 0.14)`, `0.55` dark across `.site-personalize-dialog`, `.site-account-dialog`, `.site-search-dialog`, `.site-lightbox-bar`, and `.pt-dropdown-menu`).
   - **Personalize Popover** (`width: min(360px, calc(100vw - 28px))`): 3 theme circles (`34px` dia.), `6 × 2` accent swatch grid (`32px` dia.), 4 font `Ag` tiles (`8px` radius).
   - **Account Popover** (`width: min(320px, calc(100vw - 28px))`):
     - *Signed-out*: Explanatory note (`is-compact`) + full-width `40px` primary `Sign in` CTA (no redundant header).
     - *Signed-in*: `38px` circular `.site-account-avatar` (displaying the member's Microsoft profile picture when available, falling back to the person icon) + display name + optional `.site-account-admin-badge` (hidden unless admin) + lowercase email, divider, consolidated wiki-row quick link (`My College Debt` → `/account/`, `Manage Account` with `16×16` Microsoft 4-square logo and `↗`), divider, separate section containing `Sign out` as a matching `.site-account-link-item` with a `16×16` logout icon.
2. **Search Modal (`#site-search-modal`, [`layouts/partials/search_modal.html`](file:///Users/cherryquartzio/Repos/college-debt.github.io/layouts/partials/search_modal.html))**:
   - Bounded by `height: 100dvh; max-height: 100dvh;` with `calc(var(--site-header-height, 59px) + 12px)` top clearance and `env(safe-area-inset-bottom)` bottom padding so it sits cleanly below the sticky header and above mobile browser bars without locking page `overflow` (keeping the sticky header pinned). Centered `min(680px, 100%)` card, `12px` radius (`--radius-popover`), `14px` internal margin/padding inset (`--popover-inset`), `max-height: min(82dvh, 100%)`, transparent click-outside backdrop (no blur or scrim, matching popovers while `.site-search-btn` stays accented), scrollable `.pagefind-ui__drawer`, keyboard-navigation footer (`↵` / `↑↓` / `ESC`, hidden at `<= 600px`).
3. **Universal Lightbox (`#site-lightbox`, [`layouts/partials/lightbox_modal.html`](file:///Users/cherryquartzio/Repos/college-debt.github.io/layouts/partials/lightbox_modal.html))**:
   - Shared frosted backdrop (`backdrop-filter: blur(12px)`) over `rgba(240, 239, 237, 0.75)` / `--backdrop-scrim`.
   - Borderless `40×40` top-right close button (`✕`) and centered bottom dock (`.site-lightbox-dock`) holding the floating command bar (`.site-lightbox-bar`, `12px` popover radius) with left/right library arrows (`32×32`), zoom `-` / `%` / `+` (`32px` height), and an `i` info toggle button (`#site-lightbox-info`) when the active image has a description, zero borders on inner controls.
   - Clicking `i` opens `#site-lightbox-info-popover` directly above `#site-lightbox-bar` displaying the image description (`#site-lightbox-info-text`), synced across prev/next navigation and dismissed first by `Escape`.
   - Stage `.site-lightbox-stage` (`padding: 20px 20px 84px`) and `lightbox.js:updateLayout()` dynamically reserve bottom clearance above `.site-lightbox-bar` (`window.innerHeight - barRect.top + 20`) and subtract computed stage padding so the image centers in the visible canvas above the bar without overlap. Supports drag-to-pan and `image-rendering: pixelated` on pixel-art images.

---

## 4. Section-Specific Components

### A. Wiki Layout & Shortcodes ([`static/css/wiki.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/wiki.css))
- **3-Column Grid**: `270px` left sidebar card (`base-2`, `12px` popover radius), flexible center article, `230px` sticky right TOC rail (`scrollbar-gutter: stable` on both rails).
- **Responsive Drawers**: `<= 820px` moves left sidebar to offscreen slide drawer (`0 12px 12px 0` radius) toggled by top-left split-panel icon; `<= 1100px` moves TOC to offscreen right drawer (`12px 0 0 12px` radius) toggled by breadcrumb button when 2+ headings exist.
- **Shortcodes**:
  - `hint`: `8px` radius, `base-2` surface, `1px` border + `4px` left border (`--brand-accent` info, `#fcb900` warning, `#cf2e2e` danger, `#00d084` tip) and `.sr-only` severity prefix.
  - `tabs` / `tab`: `base-2` container, `1px solid accent` border, `8px` radius, horizontal tab header strip (`#faf9f7` light), active tab underlined (`2px solid var(--brand-accent)`).
  - `stepper` / `step`: `26×26px` circular numbered badges in `--brand-accent`.
  - `content-ref`: `wiki-pager-card`-style card (`base-2`, `1px solid accent`, `8px` radius) with leading icon and trailing `↗`/`→` cue.
  - `embed`: Responsive `16:9` container, `8px` radius, fallback external card.

### B. My College Debt Player Dashboard (`/account/`, [`static/css/account-dashboard.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/account-dashboard.css), [`static/css/paintings.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/paintings.css), [`static/css/audio-studio.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/audio-studio.css))
- **2-Column Wiki-Matched Shell (`.account-grid`)**: Uses `.wiki-container` (`max-width: 1440px`) and a sticky `270px` left `.wiki-sidebar-card` (`<= 820px` offscreen mobile drawer via `.wiki-mobile-sidebar-toggle`) grouped into **Account** (`Overview`, `Profile Registration`) and **Custom Content** (`Paintings`, `Music Discs`, `Goat Horns`).
- **Studio Cards (`.pt-card`)**: 2-column grid (`1-col` at `<= 1100px` in Paintings, `<= 960px` in Audio Studios), `base-2` surface, `1px solid accent`, `8px` radius, `1.1rem` (`1.15rem 1.2rem` in `.au-panel-card`) padding. `.au-studio-layout` uses `1.35fr : 1fr` with `align-items: stretch` so the audio trimmer panel and details panel match heights whenever rendered side by side.
- **Preview Stage (`.pt-preview-stage`)**: `248px` height pixelated checkerboard canvas, `8px` radius, `30×30` download & trash icon buttons top-right, `.pt-chip` dimension badges bottom row.
- **Size & Frame Controls**: Left half holds `38px` Width/Height steppers + `104×104` grid picker (`8px` radius); right half holds `38px` Detail Scale & Canvas Scaling custom dropdowns; below sits wrapped `32×32` Minecraft wood frame swatches (`8px` radius, plus Charcoal and Frameless).
- **Gallery Cards (`.pt-gallery-card`)**: Auto-fill `minmax(245px, 1fr)` grid with `1:1` pixelated thumbnail button (`cursor: zoom-in` into `#site-lightbox`), `font-weight: 400` size badge, and compact `30px` inline edit/delete controls.
- **Audio Studios (`/account/music-discs/`, `/account/goat-horns/`)**:
  - **Pack Quota Banner (`.au-pack-banner` / `.au-pack-meter`)**: Status bar tracking combined `audio-pack` + `resource-pack` footprint against the automatic client-sync cap (`250 MiB`), hydrated immediately from `localStorage['collegedebt_audio_pack_cache']` and refreshed in parallel with session identity; enters `.is-warning` amber state and links to standalone pack downloads when exceeded.
  - **Waveform Stage & External Seek Pin (`.au-waveform-stage`)**: `132px` HiDPI `<canvas>` inside `8px`-rounded `.au-waveform-wrap` displaying `--brand-accent` selection bars (updated live on theme/accent changes) and `#d97706` trim handles. Above it sits `.au-seek-rail` (`15px` height, `margin: 0 1px -1px`) carrying the draggable/keyboard (`ArrowLeft`/`ArrowRight`/`Home`/`End`) `14×15px` red `#dc2626` pentagon `.au-seek-pin` flush against the canvas top edge. `.au-seek-line-layer` (`top: 14px`, square top corners `0px`, rounded bottom corners `8px`) draws the `2px` red vertical seekline straight down from the pin tip across the top rounded corners without clipping, while still respecting bottom corner rounding.
  - **Millisecond Readout & Rounded-Square Transport Bar**: `.au-trim-readout` (`0.25rem` below waveform) renders `m:ss.mmm` current/selection/source/limit timestamps. `.au-transport-row` centers five `40×40px` rounded-square `.au-transport-btn` icon buttons (**Step Back**, **Rewind**, **Play/Pause**, **Forward**, **Repeat** `.is-active`), wired to editor keyboard shortcuts (`J` rewind, `K`/`Space` play/pause, `L` forward, `R` repeat, `0`–`9` seek `0%`–`90%` of trimmed selection).
  - **Trim & Volume Controls**: Full-width editable `.au-stepper-full` Start/End steppers (`1.0s` / `0.2s` steps), `.au-label-row` placing live dB value opposite the label above full-width `.au-full-slider`, and `.au-checks-row` checkboxes (`Auto-normalize loudness`, `Anti-click edge fade`, optional stereo/mono).
  - **Disc Center Preview & Circular Swatches (`.au-disc-section`)**: `96×96px` preview container (`.au-disc-visual-box`, `base` surface, `8px` radius) framing a crisp `64×64` pixelated vanilla-style music disc `<canvas>`, paired externally with `.au-swatch-grid`: `9` randomized preset circles + `1` independent custom color picker circle (`.au-swatch-btn`, `.au-picker-swatch`). Swatches adopt the personalization popover's `32×32px` circle geometry (`1px` subtle border, `scale(1.08)` hover animation, double-ring `--brand-accent` active shadow); the custom swatch initializes at the active `--brand-accent` color, retains its chosen color when presets are clicked, and displays a centered `16×16` monochrome SVG outline palette icon (contrasting automatically on dark vs. light fills via `.is-light-bg`).
  - **Audio Library Cards (`.au-lib-card`)**: `minmax(310px, 1fr)` card grid with `64×64` disc preview (Music Discs), inline HTML `<audio>` players (single active playback enforced), metadata tags, and inline edit/delete actions.

### C. Galleria Photo Album (`/galleria/`, [`static/css/galleria.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/galleria.css))
- **Full-Span Container**: Uses `max-width: 1440px` (`1.25rem` desktop / `1rem` mobile horizontal padding) matching `.wiki-container`, with `68ch` prose width on descriptive paragraphs and `h2` category headings in `'Minecraft', monospace`.
- **Responsive Grid (`.galleria-grid`)**: `4` columns (`>= 1101px`) -> `3` (`<= 1100px`) -> `2` (`<= 820px`) -> `1` (`<= 520px`). Consecutive Markdown images (adjacent or blank-line separated) automatically group into `.galleria-grid` before first paint while preserving document order.
- **16:9 Cards (`.galleria-card`)**: `base-2` surface, `1px solid accent`, `8px` radius, `aspect-ratio: 16 / 9` `object-fit: cover` media frame inside a full-card `<button type="button">` (`cursor: zoom-in` into `#site-lightbox` at full uncropped natural dimensions). No captions are rendered inside the grid; optional Markdown image `title` descriptions pass into `#site-lightbox` (`data-caption`) and open via the bar's `i` info button.

### D. Native Status Page (`/status/`, [`static/css/status.css`](file:///Users/cherryquartzio/Repos/college-debt.github.io/static/css/status.css)) & `status.collegedebt.app`
- **Layout & Cards**: Centered `1120px` container (`.status-container`), `<h1>` and group `<h2>` headings in `'Minecraft', monospace`, `40px` neutral Refresh `.status-btn`, summary `.status-overall-card` with status dot (`is-up`/`is-maint`/`is-down`/`is-pending`), and 2-column `.status-grid` monitor cards (`1-col` at `<= 860px`) built from `.status-card` (`base-2` surface, `1px solid accent`, `8px` radius, zero hover shadows).
- **Tags & Heartbeat Bar**: Kuma `tags` (`Players`, `Version`, `Modpack`, `Host`, `Platform`) render as semantic `.status-tag` chips (`--brand-accent-muted` for active `Players`, amber for `Maintenance`, neutral `base` otherwise), paired with one `24px`-tall `.status-hb-bar` slider (`role="slider"`) of `50` `3px`-rounded ticks. Arrow keys and pointer clicks select a sample, the inline readout (`.status-hb-meta`) states that sample, and non-up ticks add a stripe or dash pattern beside their color.
- **Classic Kuma Parity (`status.collegedebt.app`)**: Custom CSS injected into Uptime Kuma loads `Minecraft` and `Inter` from `https://collegedebt.app/assets/fonts/`, applies the same light/Onyx dark surfaces (`#f0efed`/`#131416`), flush description margins, and instant (no-transition) group collapse toggles.
