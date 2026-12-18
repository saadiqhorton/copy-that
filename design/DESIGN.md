# Copy That design system: "Hybrid"

The locked visual direction for Copy That. Every value lives in [`tokens.css`](./tokens.css);
use the CSS variables rather than hard-coded values.

Mockups: the "Copy That design directions" canvas, boards 5, 5b, 5c, 6 and 6b.

The full visual system (tokens, 18 live components and 11 screens) is the "Copy That Design System"
artifact: https://claude.ai/artifact/C6hFH3FqGnLs4GpQUvnarh

## Principles

1. **Content first.** Pasted items are the interface. Chrome stays quiet: hairline borders,
   one accent colour, no decorative gradients.
2. **Apple polish, every platform.** It runs in any modern browser on Mac, Windows, Linux,
   ChromeOS, iOS and Android. The look borrows from the Mac: Finder-style file icons, a Quick Look-style preview, the system-like
   Inter typeface and spring-eased motion. All artwork is original, never Apple's.
3. **Keyboard first, mouse friendly, any OS.** Everything is reachable with the keyboard, and the
   shortcuts are shown where they apply. Shortcuts follow the device: ⌘K and ⌘V on Apple devices,
   Ctrl K and Ctrl V on Windows, Linux and ChromeOS. Handlers accept either modifier
   (`e.metaKey || e.ctrlKey`), and keycaps are hidden on touch screens.
4. **Feels instant.** Items appear immediately, overlays open in 220 ms, and nothing blocks on
   the network.
5. **Visibly private.** The "Encrypted" pill is always present, and previews say they were
   decrypted on this device.

## Themes

| | Light (default) | Dark ("Midnight") |
|---|---|---|
| Background | `#fcfdfe` | `#07080a` |
| Surface (cards, palette) | `#ffffff` | `#0c0d10` |
| Tile (preview areas, keycaps) | `#f3f5f8` | `#15161a` |
| Text | `#1a1c1e` | `#ffffff` |
| Muted text | `#5c5f63` | `#9c9c9d` |
| Border | `rgba(26,28,30,.09)` | `#25262a` |
| Accent | `#2e6de9` blue | `#8b9dff` periwinkle |
| Text on accent | white | `#07080a` |
| Success (Encrypted pill) | `#1c6b3c` on `#eaf7ef` | `#7ee2a8` on 10% tint |

The theme follows the system setting by default, with a moon button to override it
(`data-theme="light"` or `"dark"` on `<html>`, saved in local storage). All text pairs pass
WCAG AA (4.5:1 or better).

## Typography

Inter for everything, JetBrains Mono for code and text snippets. Both are free on Google Fonts.

| Role | Size / line height | Weight | Notes |
|---|---|---|---|
| Page title ("Clipboard") | 26 / 32 | 700 | letter-spacing −0.4px |
| App name | 16 / 22 | 700 | |
| Search input in the palette | 18 / 24 | 400 | |
| Item name, list row title | 14–15 / 20 | 600 (card), 500 (row) | single line, ellipsis |
| Body, buttons | 14 / 20 | 400–600 | |
| Meta ("PDF · 1.2 MB · 21h left") | 12–13 / 16 | 400 | muted |
| Section label ("Last hour") | 12 / 16 | 500 | muted |
| Snippet text | 13 / 20 | 400 mono | `white-space: pre-wrap` |

## Spacing, radii, layout

- **Spacing:** a 4px base (4, 8, 12, 16, 20, 24, 32, 40).
- **Radii:** keycaps 6, small buttons 8–10, inputs and icon buttons 12, cards 16, palette 18,
  Quick Look 20, pills fully round.
- **Page:** content max width 1120px, padding 20px top and 32px sides.
- **Grid:** a staggered (masonry) layout using CSS columns, 230px minimum column, 16px gap,
  newest first. Four columns on a laptop, one on a phone.

## Components

### Header
Logo tile (30px, accent fill, clipboard icon), the app name, the **search trigger**, the
**Encrypted pill** and the **theme toggle** (40px icon button). Wraps on small screens.

### Search trigger and command palette (⌘K / Ctrl K)
- The trigger looks like an input (40px tall, radius 12, ⌘K or Ctrl K keycap) but is a button
  that opens the palette. The same shortcut does it from anywhere.
- The **palette** drops in 96px from the top over a blurred scrim: 700px max width, radius 18,
  palette shadow.
  - Top: a 62px input row (search icon, 18px placeholder "Search, or press ⌘V to paste" (Ctrl V off Apple),
    Esc keycap).
  - Body: rows grouped under "Last hour" and "Earlier today", 470px max height with a thin
    themed scrollbar.
  - Row: 40px thumbnail, title and meta, 10px radius. The selected row has the accent-soft
    fill, an inset accent ring and an action hint ("Copy image ↵").
  - Footer: keyboard hints (↑↓ Move, ↵ Copy, Space Preview, ⌫ Delete on Mac; Enter and Del
    elsewhere) on the footer colour.
- Choosing a row opens Quick Look and closes the palette.

### Filter (segmented control)
All, Images, Files, Text. 3px padded track on `--tile`; the active segment is `--surface` with
a 1px shadow.

### Item card
A button with 16px radius, a `--surface` fill and a 1px border. On hover it lifts 2px over
200ms. Click or Space opens Quick Look, and ↵ copies. Variants:
- **Image:** the decrypted thumbnail fills the top at its natural aspect ratio (160–280px tall).
- **Document or file:** a 160px `--tile` area with a centred **file icon** (84px wide).
- **Text or snippet:** a mono block on `--tile` (12px inset, radius 10) showing up to 6 lines.
- **Secret text:** grey pills in place of the text, with an eye-off icon and "Hidden until you
  reveal it".
- **Footer:** the name (14/600) and meta (12, muted) with the time left. The time left turns
  `--warning` in the final hour.

### File icon
A white page with a folded top-right corner (clip-path plus a gradient fold), faint text
lines and a coloured band showing the extension (`--file-*`). It has a two-layer drop shadow
and comes in three sizes: 26px (palette rows), 84px (cards), 200px (Quick Look).

### Quick Look
Centred over a blurred scrim: 680px max width, radius 20, sheet shadow. Opens over 220ms,
scaling from 0.96 and fading in.
- Header: name, meta, the primary action (Copy text / Copy image / Download) and a close button.
- Body: 380px on `--tile` showing the image, a large file icon, or text in 16/26 mono.
- Footer: "Decrypted on this device only" and "Space or Esc to close".

### Keycap
22px tall (at least 22px wide), 6px radius, 1px border, 12px text.
Labels come from one helper, never hard-coded: ⌘K, ⌘V, ↵, ⌫ on Mac, iPhone and iPad; Ctrl K,
Ctrl V, Enter, Del everywhere else.

### Encrypted pill
28px tall and fully round, with a lock icon and "Encrypted" in 12/600 using the success
colours.

### Toast
For short confirmations such as "Downloaded": bottom centre, `--surface`, radius 12, palette
shadow, removed after 2.2 seconds.

## Motion

- Overlays (palette, Quick Look): 220ms, `cubic-bezier(.2,.8,.2,1)`, scale 0.96 → 1 and fade.
- Card hover lift: 200ms.
- New item arriving: fade and slide in by 8px.
- With reduced motion turned on, every duration is 0, so changes are instant.

## Accessibility

- Cards and rows are real `<button>`s, and icon-only buttons have `aria-label`.
- The palette and Quick Look are dialogs with focus trapped inside, Esc closes them, and focus
  returns to where it came from.
- Visible focus ring: a 2px `--accent-ring` outline offset by 2px.
- Touch targets are at least 40px (44px on touch devices).

## Themes on every screen

Every screen and component ships in both Light and Midnight. The design system shows each screen
with Light above Midnight.

## Sign-in and unlock screens
- **Sign in:** an email and password form. A "Continue with Google" button sits above it only when
  Google is configured. The note "You only do this once on each device. After that, your
  passphrase is all you need." is shown on the sign-in screen.
- **Create passphrase:** first time only.
- **Welcome back (unlock):** the logo, "Welcome back", the linked account (avatar, email,
  "Signed in on this device", Switch), a passphrase field with focus, "Keep unlocked on this device"
  (off by default), a primary Unlock button and "Forgot your passphrase?".
- The header's **Lock** button returns here; unlocking again never asks for Google.

