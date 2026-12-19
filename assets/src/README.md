# Store images

The sources of the cover, the screenshots and the demo GIF of GitLanes. Every image shows the two real pages of the plugin, `editor/atlas-view.html` and `panel/index.html`, inside a drawing of an Orca window, fed with made-up data.

| File | What it is |
| --- | --- |
| `demo-data.mjs` | The made-up data and nothing else: the workspace `acme` with the repos `acme`, `api`, `docs` and `web`, four authors at `example.com`, the commits, branches, tags and linked worktrees of each repo (web and api each have their own top of the graph, and no commit subject repeats in a repo), and the fixed clock (2026-06-15 10:00 UTC). |
| `bridge.js` | The `orca` object the two pages need (`document`, `storage`, `settings`, `locale`, `plugin.request`, `plugin.on`), answered from `demo-data.mjs` instead of the worker. |
| `window.html` | One Orca window that loads the two pages, unchanged, as frames. The query picks the scene: `?scene=<cover\|commit-graph\|repositories\|with-message\|demo>&theme=<dark\|light>&frame=<n>`. `SCENES` holds what each scene sets: the stored values of the pages and whether the left sidebar is closed. |
| `render.mjs` | The one command: it runs headless Google Chrome on `window.html` for each scene and writes the images. |

## Make the images again

```sh
node assets/src/render.mjs            # every image
node assets/src/render.mjs cover      # one: cover, commit-graph, repositories, with-message or demo
```

It writes `assets/cover.png`, `assets/screenshots/*.png` and `assets/demo.gif`. It needs Node 22 or later, the Google Chrome app (`/Applications/Google Chrome.app`, or the path in `CHROME_PATH`) and `ffmpeg` for the GIF. It installs no package and uses a temporary Chrome profile of its own.
