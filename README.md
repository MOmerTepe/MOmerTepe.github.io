# omertepe.com

Personal site of Mehmet Ömer Tepe, served by GitHub Pages (custom domain via `CNAME`).

Plain HTML/CSS/JS.

## Run locally

From this repository's root, run:

```sh
python -m http.server 8080
```

Open `http://localhost:8080/` for the site or `http://localhost:8080/games/` for the games collection. There is no build step. Use an HTTP server rather than opening HTML files directly so the game's JavaScript modules can load.

## Colors and grain

The whole site is drawn from five colors: `#07080F, #1F4BFF, #FFF0DC, #FF8F2B, #E8382C`. They sit with a few numbers (ribbon height, wave time, grain width) in the palette block at the top of `assets/site.css`. `assets/grain.js` reads that block and draws four things from it: the moving ribbon (a WebGL fragment shader), the color drifting behind the page (`--field`), the bars behind the selected projects, and the faint grain on the page. Dark pages run the list from the dark color; light pages walk the same list backwards from the pale one, so the ribbon always fades into the background.

To change the colors, open the debug panel with `?debug` on any URL (for example `http://localhost:8080/?debug`) or with Shift+D. It edits the five colors, the presets, and the ribbon and grain settings live, and text colors are worked out again to stay readable. Changes stay on your device until you press "copy css" and paste the result over the palette block in `assets/site.css`. Then bump the `?v=` on `site.css` in the HTML pages so returning visitors get the new file. Visitors never load the panel unless they ask for it.

The ribbon pauses off screen. Text never sits on it: each page has a `.ribbon` slot, and the band stays inside.

## Motion

Everything appears and changes through one effect: an edge of grain that sweeps across it (`sweep` in `assets/site.css`). Titles, project bars, button hovers, and changing the theme or language all use it. Paragraphs never move.

On the first visit to the home page in a tab, the ribbon fills the screen for about two seconds, then settles into its place (`open()` in `assets/grain.js`). A click, a key or a scroll skips it. The debug panel can play it again.

Animations run only while `<html>` has the class `move`. The small script in each page's `<head>` sets it, unless the device asks for reduced motion. The footer has a switch that overrides this and is remembered (`omt-motion`).

## Words

All page text lives in `assets/site.js`, in English and Turkish. Keep it plain: short sentences, common words, one idea at a time, the most useful thing first.

The page keeps still when the language changes: `holdPlaces()` in `assets/site.js` measures each text in both languages and reserves the larger size, and the menu items have fixed widths in `assets/site.css`.

## Games

The Games tab at `/games/` is the single entry point for both games. It shares the portfolio's theme and language preferences and lists player counts, modes, and direct play links. Secret Hitler uses the same site navigation and game switcher, styled in `assets/games.css`; Istanbul Exchange fills the screen and keeps its own look. Games are kept out of the project catalog; the homepage points to the collection.

Existing play URLs remain `/monopoly/` and `/secret-hitler/`, so saved links and room invitations continue to work. Game engines, room protocols, and assets stay in their existing directories.

### Istanbul Exchange

A browser-based property-trading game for 2–6 friends, built around Istanbul neighborhoods and the site's typography, themes, and English/Turkish controls. Play online or take turns locally, choose from six sculpted pawns and eight colors, and use a 3D board with animated movement and buildings or the keyboard-accessible 2D board. Board palettes, reduced motion, and optional sound are personal viewing preferences.

Hosts can choose Classic, Quick, or Generous rules and customize starting cash, START salary, detour bail, rent, auctions, the Tea Break tax pot, exact-START bonuses, and even building. Every room shares one validated rule set; the bank always has 32 houses and 12 hotels.

The site and all game assets stay on GitHub Pages. Online rooms use WebRTC connections through PeerJS, with no accounts or persistent game server. The host must keep their tab open; refreshing or closing it ends the room. The optional 3D view uses vendored Three.js 0.186.1 under the MIT license.

See [the game README](monopoly/README.md) for rules, online room setup, service dependencies, and tests.

### Secret Hitler

A free, unofficial adaptation for 5–10 players with private roles, simultaneous voting, the complete original rules, table chat, and solo practice bots. The official rulebook and print-and-play PDFs are included with original artwork and CC BY-NC-SA 4.0 attribution. See [the game README](secret-hitler/README.md) for rules, hosting, privacy, and tests.

## Publish

The existing `CNAME` keeps the site at `omertepe.com`. Publish the repository root through the site's existing GitHub Pages branch/workflow; no separate game server or build output is required. The collection is available at `https://omertepe.com/games/`, with direct play routes for both games.

Keep HTTPS enabled in GitHub Pages. Room signaling and WebRTC connectivity depend on external services described in the game README; GitHub Pages serves the files and does not keep live rooms running.

## Structure

- `index.html` - home: about, selected projects, contact
- `projects/` - all projects: "My own" and "At university". They come from the catalog in `assets/site.js`; new public GitHub repos are added by themselves, except forks and the names in `HIDDEN_REPOS`
- `projects/<slug>/` - a page for HexCam and one for VR body tracking, each with an interactive canvas demo (`demo.js`, vanilla JS, no dependencies). The HexCam demo draws the current app window (the iPhone screen on small displays) in the site's colors; when the app's layout changes, update it from the screenshots on hexcam.app
- `resume/` - inline SVG preview (`assets/resume-preview.svg`) + download link (`assets/resume.pdf`)
- `games/` - shared collection page for both games
- `secret-hitler/` - multiplayer social deduction game, official resources, and practice bots
- `assets/games.css` - shared game navigation and collection styling
- `assets/grain.js` - palette roles, the ribbon shader, project bars, and page grain
- `assets/debug.js`, `assets/debug.css` - the debug panel, loaded only on `?debug` or Shift+D
- `monopoly/` - Istanbul Exchange: static multiplayer property-trading game, 3D/2D boards, pawn customization, and shared custom rules
- `404.html` - custom not-found page
- `assets/site.css`, `assets/site.js` - palette, shared styles, i18n (EN/TR), theming, project catalog
