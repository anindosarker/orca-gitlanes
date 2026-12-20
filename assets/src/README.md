# Store images

The sources of the cover, the screenshots and the demo GIF of GitLanes. Every image shows the two real pages of the plugin, `editor/atlas-view.html` and `panel/index.html`, fed with made-up data. The cover and the screenshots are designed like Tint's store images: a dark gradient with soft glows in the lane colors, and the pages in windows with rounded corners and a soft shadow.

| File | What it is |
| --- | --- |
| `demo-data.mjs` | The made-up data and nothing else: the workspace `acme` with the repos `acme`, `api`, `docs` and `web`, four authors at `example.com`, the commits, branches, tags and linked worktrees of each repo (web has two worktrees on a branch and one with a detached HEAD, api one of each; web and api each have their own top of the graph, and no commit subject repeats in a repo), and the fixed clock (2026-06-15 10:00 UTC). |
| `bridge.js` | The `orca` object the two pages need (`document`, `storage`, `settings`, `locale`, `plugin.request`, `plugin.on`), answered from `demo-data.mjs` instead of the worker, with the worktree lists of `scm.repos` and `scm.log`. |
| `stage.mjs` | What `window.html` and `cover.html` share: the `--orca-*` values of the dark and the light theme, the worker, the loading of the two pages into frames (each frame gets `bridge.js` and the variables before its own script runs) and the steps that drive them. |
| `cover.html` | The cover, 1600 x 1000: the icon, `GitLanes` and the tagline at the top left, then the Commit Graph tab and, in front of it, the sidebar with its repo select open. |
| `window.html` | One Orca window with the two pages as frames. The query picks the scene: `?scene=<commit-graph\|repositories\|with-message\|demo>&theme=<dark\|light>&frame=<n>`. `SCENES` holds what each scene sets: the stored values of the pages, the sidebars that are closed and the headline of a framed screenshot. |
| `render.mjs` | The one command: it runs headless Google Chrome on `cover.html` and `window.html` and writes the images. |

## Make the images again

```sh
node assets/src/render.mjs            # the cover and the three screenshots
node assets/src/render.mjs cover      # one: cover, commit-graph, repositories, with-message or demo
```

It writes `assets/cover.png` and `assets/screenshots/*.png`; `assets/demo.gif` only when `demo` is named. It needs Node 22 or later, the Google Chrome app (`/Applications/Google Chrome.app`, or the path in `CHROME_PATH`) and `ffmpeg` for the GIF. It installs no package and uses a temporary Chrome profile of its own.
