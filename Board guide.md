# Grifmaps 2.1.1

Open `index.html` directly for the tactics board. The Next.js root route serves the same file. The other league, game, and learning pages retain their original implementation.

## Using the board

Choose **Move**, click a player, and use the player inspector to change their role or thrust. A circle denotes a Tank, a diamond denotes a Runner, and a yellow lightning badge denotes thrust. Every player starts with thrust enabled. Arrow pieces use a small diamond on the arrow for a Runner. The dashed selection outline follows the selected player. Team colors and labels remain configurable in **Arena settings → Team roster**.

**Save Position** stores player coordinates and court orientation in this browser. Loading a position preserves the current player names and attributes, including when the entry was saved with an earlier version. Use the trash icon beside a position to delete that entry.

**Red roster** in the player inspector applies the Silent Theory, Its Raw, or MenZ Fan Club lineup. The new names autosave with the current board, and you can still rename each player manually.

Double-click a player to open the name editor. Enter saves and Escape cancels. Reset Dots enables thrust for all eight players. Infinite Sigma aligns the centers of its two painted goal plates with the gameplay goal markers. The stadium scales uniformly and turns with the court. The horizontal Sigma court expands vertically to show both sidelines.

## Automatic sessions

Grifmaps resumes the current board when you reopen it in the same browser profile at the same address. It stores player state, routes, drawings, the selected player, arena, theme, active tool, and board settings in localStorage. Changes save after a short pause in editing and when the page is hidden or closed.

**Reset Dots** updates the current session. **Reset to Default** clears the automatic session and restores the original board and settings. Named formations keep their own storage entry. Undo and redo history starts fresh on each page load. If browser storage is unavailable or a drawing exceeds the available space, the saved positions panel displays the save status.

## Controls

| Context | Input | Action |
|---|---|---|
| Tools | M / D / A | Move / Draw / Live Move |
| Drawing | C | Clear the drawing |
| Players | Click or Tab to a marker | Select for inspection |
| Players | Middle-click | Switch Tank and Runner |
| Players | T | Toggle selected player’s thrust |
| Players | Double-click | Rename a player |
| Arena | Left-drag | Move a player, draw, or plot a live route with the active tool |
| Arena | Right-drag on a player | Rotate in Move or Live Move |
| History | Ctrl+Z | Undo |
| History | Ctrl+Shift+Z or Ctrl+Y | Redo |

Use Command in place of Ctrl on macOS. Shortcuts yield to text fields and other form controls. **Send Players** plays the plotted routes. **Clear Drawing** preserves player positions. **Reset Dots** restores initial positions and clears live routes.

## Themes

All 47 themes use their own palette for the arena frame, toolbar, inspector, settings, formation library, and shortcut reference. Active controls use the theme’s foreground with a contrasting label. Marker colors remain player-configurable in every theme, and role and thrust have shape cues. RGB and Cafe were defined in the supplied stylesheet and are now available in the picker. Light uses a cooler blue-gray court. GrifballHub and Earthsong use brighter text on their dark panels.

| Theme | Panel surface (RGB) | Panel text | Arena fill |
|---|---|---|---|
| RGB | `#0f172a` | `#f8fafc` | `#0f172a` |
| Cafe | `#f3e8d3` | `#4b2e1a` | `#fef6e7` |
| Light | `#fcfdff` | `#20364b` | `#d9e3ec` |
| Bingsu | `#f1f5f9` | `#334155` | `#f8fafc` |
| IV Clover | `#e2e8f0` | `#1e293b` | `#e2e8f0` |
| Macroblank | `#e2e8f0` | `#1e293b` | `#f1f5f9` |
| Fruit Chew | `#ffffff` | `#4c1d95` | `#f8fafc` |
| Peaches | `#fff7ed` | `#9a3412` | `#fff7ed` |
| Hanok | `#fdf6e3` | `#3f2f24` | `#f5f5f4` |
| Retro | `#fef9c3` | `#92400e` | `#fffbeb` |
| Pastel | `#fdf2f8` | `#6b21a8` | `#fdf4ff` |
| Frozen Llama | `#ccfbf1` | `#0f766e` | `#ecfeff` |
| Mizu | `#e0f2fe` | `#1e3a8a` | `#eff6ff` |
| Tiramisu | `#fef3c7` | `#78350f` | `#fffbeb` |
| Bubblegum | `#ffecf8` | `#831843` | `#fdf2f8` |
| Cheesecake | `#fff7ed` | `#9d174d` | `#fff1f2` |
| Strawberry | `#ffe4e6` | `#9f1239` | `#fff1f2` |
| Pink Lemonade | `#fff1f2` | `#9f1239` | `#fff7ed` |
| Lavender | `#f5f3ff` | `#4c1d95` | `#f5f3ff` |
| Grape | `#ede9fe` | `#4c1d95` | `#f5f3ff` |
| SNES | `#e5e7eb` | `#312e81` | `#f3f4f6` |
| Vaporwave | `#f0abfc` | `#312e81` | `#eef2ff` |
| Fleuriste | `#fce7f3` | `#9d174d` | `#fdf2f8` |
| Iceberg | `#e0f2fe` | `#1e3a8a` | `#eff6ff` |
| Retrocast | `#ffffff` | `#0f172a` | `#e0f2fe` |
| Honey | `#fffbeb` | `#92400e` | `#fff7ed` |
| Mexican | `#ffedd5` | `#7c2d12` | `#fff7ed` |
| Creamsicle | `#fff7ed` | `#7c2d12` | `#fff7ed` |
| Menthol | `#dcfce7` | `#14532d` | `#ecfdf5` |
| Trance | `#ffffff` | `#0f172a` | `#eef2ff` |
| Earthsong | `#296942` | `#ceffda` | `#1F2E1E` |
| Nexus | `#0f172a` | `#f8fafc` | `#0f172a` |
| Drowning | `#0f172a` | `#e0f2fe` | `#0b1e34` |
| Night Runner | `#020617` | `#e0f2fe` | `#0b1120` |
| Shadow | `#111827` | `#e5e7eb` | `#111827` |
| Phantom | `#0f172a` | `#e2e8f0` | `#0f172a` |
| Glitch | `#0f172a` | `#fdf2f8` | `#111827` |
| Antimatter | `#020617` | `#e0e7ff` | `#0b1120` |
| Godspeed | `#111827` | `#fef3c7` | `#111827` |
| Red Samurai | `#0f172a` | `#fee2e2` | `#111827` |
| For Rage | `#450a0a` | `#ffe4e6` | `#3f1111` |
| Spiderman | `#0f172a` | `#55ddff` | `#0d1e41` |
| GrifballHub | `#060e1e` | `#bddcff` | `#040c1c` |
| War | `#351b44` | `#fee2e2` | `#111827` |
| Rainbow Trail | `#0f172a` | `#f8fafc` | `#0f172a` |
| Christmas | `#102c22` | `#fff9ed` | `#203b32` |
| Dark | `#0f172a` | `#e2e8f0` | `#1f2937` |

## Verification

Run `node tests/board.mjs` with Node 22 or newer and a local Chromium browser. The test defaults to the standard Windows Chrome path. Set `CHROME_BIN` for a different local installation. The suite opens an isolated browser profile, exercises native keyboard and mouse input, selects every theme, checks save/reload and legacy formation loading, and checks horizontal overflow at 390, 768, 1024, and 1440 pixels. It also exercises route playback, rotation, orientation, spawns, drawing history, and PNG rendering.

The production build passed with the supplied dependency versions and local placeholder service configuration. The original project defines no lint script. Hosted league data and sign-in were outside the local board verification.

A next feature worth considering is a named play that saves a formation together with its routes and annotations.
