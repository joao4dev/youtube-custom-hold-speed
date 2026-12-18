# YouTube Custom Hold-to-Speed

A userscript that replaces YouTube's native **hold-for-2x** gesture (left mouse button or Spacebar) with a custom absolute playback speed — faster *or* slower than your current rate — complete with an in-player settings panel and an instant `Alt+S` toggle back to native behavior.

<!-- TODO: Replace with your demo GIF -->
<!-- ![Demo](demo.gif) -->

## Features

- **Custom absolute hold speed** — Set any target speed from `0.1x` to `16x` (default `1.35x`). Works in both directions: if you're already watching at `2x`, holding lowers playback to `1.35x`, for example.
- **Exact speed restoration** — Returns to the exact playback rate active before the hold, without overwriting your normal speed setting.
- **Taps stay native** — Quick clicks and Spacebar taps still pause/play normally; double-clicks still toggle fullscreen.
- **Matches YouTube's native UI** — Reuses YouTube's own pill indicator (supporting both the modern `ytp-unified-seek` overlay and the legacy `ytp-speedmaster-overlay`) and adds a matching control-bar button and dark settings panel.
- **Instant native toggle** — Press `Alt+S` at any time (or switch inside the panel) to flip between Custom and Native `2x` behavior.
- **Separate trigger toggles** — Enable or disable mouse hold and Spacebar hold independently.
- **Persistent settings** — Preferences are saved locally via `GM_getValue` / `GM_setValue`.

## Installation

1. Install a userscript manager such as [Tampermonkey](https://www.tampermonkey.net/) or [Violentmonkey](https://violentmonkey.github.io/).
2. Install the script:
   - **Recommended:** [Install from Greasy Fork](https://greasyfork.org/en/scripts/611635-youtube-custom-hold-to-speed)
   - **Direct:** [Install from GitHub (raw)](https://raw.githubusercontent.com/joao4dev/youtube-custom-hold-speed/main/yt-hold-speed.user.js)
3. Reload any open YouTube tab.

## Usage

| Action | Result |
| --- | --- |
| **Click button next to Settings** (`1.35x` / `2x`) | Open the in-player settings panel |
| **Hold left mouse button on video** | Temporarily switch to your custom speed |
| **Hold `Space`** | Temporarily switch to your custom speed |
| **Quick click / tap `Space`** | Normal play/pause |
| **`Alt+S`** | Toggle between Custom and Native (`2x`) |
| **`Esc` or click outside panel** | Close the settings panel |

### Settings Panel

- **Mode:** Switch between `Custom` and `Native (2x)`.
- **Speed slider:** Fine-tune from `0.25x` to `4x` in `0.05x` steps (presets: `1x`, `1.25x`, `1.35x`, `1.5x`, `1.75x`, `2.5x`).
- **Triggers:** Toggle **Hold with mouse** and **Hold with spacebar** independently.

## Compatibility

- Works on YouTube watch pages, Shorts, live streams, and embeds (`https://www.youtube.com/*`).
- Supports both Chromium-based browsers and Firefox.
- Handles YouTube SPA navigation, theater mode, and fullscreen mode.
- Ignores triggers when typing in search bars, comments, or live chat.

## Known Limitations

- Because this script hooks into YouTube's player DOM and CSS classes (like `ytp-unified-seek-*`), future YouTube UI updates may occasionally require selector adjustments. If something breaks, please open an issue.
- Speeds outside the slider's `0.25x–4x` range can still be set by editing the stored `holdSpeed` value in your userscript manager (`0.1` to `16`).

## License

[MIT](LICENSE)

---

*Portions of this userscript were written and debugged with the assistance of LLMs, and tested manually in the browser (Firefox and Chrome).*
