# Changelog

All notable changes are listed here.

## [Unreleased]

### Changed
- **Worktrees in the Repo Select**: the repo select of the Repositories row lists the linked worktrees of each repository, indented under it with a thin guide line, in the order `git worktree list` gives them: each with its branch (or `detached @<hash>`) and its folder name, also a worktree outside the workspace folder. A click on a worktree row, or `Enter` on it, shows that worktree in the panel as a pick of a repository does: the select names its repository, the branch chip the worktree's branch, and its row has the check mark. A worktree folder inside the workspace folder is no longer listed as a repository of its own. The list has two icons only, the codicon `repo` for every repository (also on the Repositories row) and the codicon `worktree` for every worktree. The Repositories section is one row, the repository or worktree shown, with its tools; the linked worktree rows under it are gone, and the More menu keeps the worktree actions. A repository with linked worktrees gets the select even when it is the only one.
- **Worktree Actions in the More Menu**: the More menu (`…`) of the Repositories row acts on the repository or worktree picked in the repo select, with the actions the worktree rows had: Pull, Push, Sync and Fetch, Open in Orca (greyed out when Orca has no workspace for it, left out for the one Orca shows), Reveal in File Explorer, Copy Path, Unlock Worktree (a locked worktree only) and Delete Worktree… (a linked worktree only, never the main checkout; the panel then shows its repository). Create Worktree… and the Worktrees submenu stay as they were.
- **Worktree and Current Branch Chips**: in the full-width Commit Graph tab a branch that is checked out in a linked worktree starts its chip with the worktree icon and a thin divider, before the branch icon and name; a hover on the worktree part shows `Worktree: <folder>` and the folder path. A linked worktree with a detached HEAD gets a chip of its own, the worktree icon and its folder name. The current branch is a filled blue chip with white text; every other chip stays outlined. The marks follow the worktrees after Refresh.
- **Details Pane Closed on Open**: a Commit Graph tab opens with the commit details pane closed and no commit selected, so the graph takes the whole width; a click on a commit opens the pane, and Refresh, a search, a repo pick or a branch scope change keep the pane open or closed as the user left it.
- **Plugin Icon**: the plugin icon is the Git logo (Font Awesome `git-alt`), in white on the dark rounded square.
- **Full Text on Hover**: every text that GitLanes cuts with "…" shows its full text in a tooltip on hover, in the panel and in the Commit Graph tab: the rows of both repo selects, the repo name and branch chip of the Repositories row, the branch and tag chips, commit messages, and file names and paths. A row of a repo select shows the name, then the path on a second line. A text that fits shows no tooltip, so the branch chips of the Commit Graph and a one-line commit message there no longer repeat their own text on hover; a tooltip that says more, such as a commit message with a body, stays.
- **Sidebar Tab Icon**: the GitLanes tab in Orca's right sidebar shows the Git logo (Font Awesome `git-alt`) in the theme color, in place of the branch icon. GitLanes now needs Orca 1.4.274 or later.

### Fixed
- **Refs Filter**: a pick in the `Refs` list of the full-width Commit Graph tab now shows clearly. The list puts the current branch at the top, then the branches it does not hold yet, then a dimmed group `Merged into <current branch>` (a pick there still works), then the tags; before, the first branches on screen were merged ones, whose pick barely changed the list. The list keeps its scroll place and the picked ref after each pick, where it jumped back to its top and left another ref under the pointer, and it closes on `Escape` or a click outside it. The line over the list names the filter and the count, such as `2 refs · 57 commits`.
- **All Branches and Current Branch Switch**: a click on `All branches` or `Current branch` in the full-width Commit Graph tab now shows a clear change. The active button is filled in the blue of the current branch chip, with white text, and a line over the list says what the list shows and how many commits it holds, such as `Current branch · 57 commits` or `All branches · 120+ commits` (with `+` while more can load); a picked refs filter or a search is named there too. Before, the only sign was a faint highlight, and in a repository whose other branches are older than the current one, their commits came only after the rows of the current branch, below the first screen. A reply of an older load still never replaces the newer list.
- **Keyboard on Commit Graph Rows**: a row of the full-width Commit Graph tab takes the keyboard focus with Tab and shows the theme's focus ring; one row is in the Tab order, the selected commit or else the first row. `Enter` or Space on the focused row selects that commit and opens the commit details pane, as a click does. With the pane closed, Arrow Up and Arrow Down move the focus between rows and select nothing; with the pane open they change the selected commit and the focus follows it. A screen reader reads the commit subject of the focused row.
- **Whole Branch Chips in the Commits List**: a branch or tag chip of a commit row in the panel's Commits list shows its whole name, such as `release/2.4`, where it was cut to 11 characters (`release/2.…`) before. When the row has no room, the commit message is cut first; a chip is cut with "…" only when it alone is wider than the row, and then its full name shows on hover.
- **Branch Chips in Light Mode**: in a light theme the branch and tag chips of the full-width Commit Graph tab show their names in a darker shade of their lane color, and the current branch, remote branch and tag chips in darker blue, violet and brown, so the names can be read on a light background. Both layouts, `Column` and `With message`, and the `+N` list. A dark theme looks as before.
- **Narrow Commit Graph Rows**: a narrow Commit Graph tab keeps the date, author and hash of each row in view, where they were cut off at the right edge before. The message shrinks first, down to 120 px, then the `Branches / Tags` column, down to 80 px, for that view only: the stored width stays, and the column takes it again when the tab is wider. When the row still does not fit, the hash hides, then the author; the date always shows, and the commit details pane keeps all three. The `With message` layout keeps the date in view the same way.

## [2.0.1] - 2026-12-19

### Changed
- The README credits both projects GitLanes is built on: Git Atlas by apple-ouyang, and GitScope by Hackoak, which Git Atlas extends. GitLanes now lives in its own repository, `anindosarker/orca-gitlanes`.

## [2.0.0] - 2026-12-19

### Added
- **Store Images**: a new cover, three screenshots (the Commit Graph with its `Branches / Tags` column, the Repositories select with nested repositories, and the `With message` layout in light mode) and a demo GIF of a repository switch and commits that load on scroll, in the plugin manifest and the README. All of them show the real sidebar and Commit Graph pages with made-up data, and `node assets/src/render.mjs` makes them again from `assets/src/`.
- **Nested Repositories**: GitLanes finds every Git repository inside the workspace folder (the folder itself, then folders with a `.git` entry up to 5 levels down; no hidden folders, no symlinked folders, no `node_modules`; at most 50). The repository name in the Repositories row is a select of them (name and relative path, the workspace folder first as `/`; click or keyboard), and every view works on the one picked. The full-width Commit Graph tab has the same select in its header, in sync with the sidebar both ways: a pick in either one switches the sidebar and every open Commit Graph tab. The active repository of each workspace is kept across restarts. A workspace with one repository shows the plain name, as before. Diff, blame and file history tabs keep the repository they were opened for.
- **Close the Commit Details Pane**: the commit details pane of the full-width Commit Graph tab has a `×` button (`Close details`), and `Escape` closes it too when no menu, select, list, prompt or text field takes the key. With the pane closed the graph fills the tab and no commit is selected; the pane stays closed across reloads of the graph until a click on a commit opens it again. A new tab starts with the pane open.
- **Branches / Tags Column**: the full-width Commit Graph tab shows branch and tag names in a column of their own, `Branches / Tags`, between the graph and the message, under a header row `Graph`, `Branches / Tags`, `Message` that stays at the top. The graph cell has the width of the widest lane drawing, so the column starts at the same place in every row. Each label is a chip with an icon for a local branch, a remote branch or a tag, in the color of its row's lane, with no `tag: ` or `HEAD -> ` prefix; the current branch keeps its mark. The chips that fit show, and a `+N` chip counts the others. Drag the right edge of the header cell to set the width (80 to 600 px, 220 px at the start; a double click resets it). A `Column` / `With message` switch in the toolbar puts the names in the column or before the message, as before. The layout and the width are stored for the plugin, so every tab and every workspace uses them, also after a restart.
- **Every Branch Label in the Commit Graph**: a row of the full-width Commit Graph tab shows its first 3 labels in a fixed order (the current branch, local branches, remote branches, tags, then other refs) and a `+N` chip for the others; a click on the chip lists every label of that row, and `Escape`, a click outside or a scroll closes the list. A label cut by the width ends with `…` and shows its full name on hover. The worker gives the kind of each label (`refKinds` of `scm.log`), so a local branch with a `/` in its name, such as `feature/x`, no longer looks like a remote branch.
- **Commits Load on Scroll**: the full-width Commit Graph tab loads the next 120 commits by itself when you scroll to within one view height of the end of the list. A `Loading commits…` row shows at the end while they load, and the `Load more commits` button is still there for a click.

### Changed
- **Full Graph Opens With All Branches**: the `Full graph` button of the sidebar's Graph section opens the Commit Graph tab with no branch mode, as the command does: a new tab shows All branches, also when the Graph section is in its `Auto` mode, and an open tab keeps the mode you set in it. The `Auto` / `All` mode of the Graph section is for its own short list only.
- **Renamed GitLanes**: the fork is now the plugin GitLanes, with the plugin id `gitlanes`, so it runs beside the catalog plugin it was forked from. Its tabs are `.gitlanes` files in `.git/gitlanes/` (`.gitlanes/` in a linked worktree or a folder with no repository), which only GitLanes opens. A tab opened by an older build (the catalog Git Atlas, or the dev builds Repo Atlas and Git Lanes) stays a tab of that build: open it again from GitLanes. Settings and stored state start fresh under the new id.
- **One Commit Graph Tab per Workspace**: the Commit Graph tab is named after the workspace (`Commit Graph _ <workspace folder>`), not a repository, so its title never names a repository it no longer shows. A workspace has one such tab: opening the graph for another repository or the other branch mode goes to that tab and makes that repository active. In a workspace folder that is no Git repository, the tab's file is kept in `.gitlanes/`.

### Fixed
- **Commit Graph Keeps Its Place**: `Load more commits` no longer puts the list of the full-width Commit Graph tab back at its top: the commit at the top of the view stays where it is. Refresh, a branch mode, a search, the refs filter and a switch of repository still start at the top.
- **Open Commit Graph Keeps the Branch Mode**: the command `GitLanes: Open Commit Graph` no longer switches an open Commit Graph tab back to All branches: it shows the tab with its All branches or Current branch choice, its list and its selected commit. With no tab open, the command opens one with All branches, as before.
- **Commit Graph in a Folder With No Repository**: the command `GitLanes: Open Commit Graph` opens the Commit Graph tab in a workspace folder with no Git repository, where it failed before, and the tab says `No Git repository in this folder.` When a repository is made there, the tab shows its graph once it comes back into view.
- **Commit Graph Past 500 Commits**: the full-width Commit Graph tab no longer stops at 500 commits: `Load more commits` and a scroll near the end load the next 120 commits as one page, to the end of the history. A search loads past 200 results the same way. Refresh, a branch mode, a search, the refs filter and a switch of repository start again at the first page.
- **No Command From a Nested Repository's Config**: every git command GitLanes runs in a nested repository (and the `gh` and `claude` tools it starts there) has `core.fsmonitor` off, so a cloned or unpacked repository cannot make GitLanes run the command its config names. The workspace folder you opened in Orca keeps its own config.

## [1.2.2] - 2026-12-15

### Fixed
- **Auto-dismiss Commit Message Popover After Copy or Clicking Outside Panel**: Clicking **Copy** / **Copy Selection** (button or context menu) now immediately closes the popover and clears selection; pressing `Cmd/Ctrl+C` unlocks auto-dismiss on mouseleave; clicking outside the sidebar iframe (`window.blur` / `visibilitychange`) or anywhere outside the popover (`mousedown` capture phase) immediately dismisses the popover and clears selection.

## [1.2.1] - 2026-12-15

### Added
- **Interactive Stay-Open Commit Message Hover Popover**: Hovering commit messages in Commits, Search & Compare, Sidebar Graph, and Full-Width Commit Graph now opens a scrollable, stay-open popover with hover-bridge grace timing so moving your pointer onto the message never dismisses it. Supports mouse partial text selection, scoped `Cmd/Ctrl+A` select-all (inside the message only), `Cmd/Ctrl+C` and worker clipboard copy, quick `Select All` / `Copy` (`Copy Selection`) buttons, and an in-popover right-click menu (`Copy Selection` / `Select All` / `Copy Message`).
- **Top-Level Copy Message in Commit Context Menus**: Promoted **Copy Message** (`复制提交消息`) and **Copy SHA** (`复制 SHA`) directly to the top level of the commit right-click menu (while keeping `Copy As` submenu), added right-click copy menus to Search & Compare and Sidebar Graph commit rows, added a **Copy Commit Message** button in the full-width Commit Graph inspector, and fixed Commit Graph's right-click **Copy Commit Message** to copy the full multi-line commit message instead of only the subject line.

## [1.2.0] - 2026-12-14

### Added
- **Changes Live Filter & Multi-Select Batch Actions**: Filter changed/staged/conflicted files by filename right inside the sidebar; toggle multi-select mode (or use `Cmd/Ctrl+Click` / `Shift+Click`) to batch Stage, Unstage, selectively Stash chosen files, or Discard with confirmation.
- **Diff Context Expansion, Change Jump & Syntax Highlighting**: Expand unchanged context lines (`↕ +20` / `↕ All`) on any hunk header, jump across change blocks with `↑`/`↓` buttons or `Alt+ArrowUp`/`Alt+ArrowDown`, and read code/Markdown/JSON/YAML/SQL with zero-dependency theme-adaptive syntax highlighting.
- **Per-Block Merge Conflict Resolver**: Detect 2-way and `diff3` conflict markers in working-tree files and resolve each conflict block in one click (`Accept Current`, `Accept Incoming`, `Accept Both`) with auto-save, undo support, and a one-click `Stage Resolved File` button once cleared.
- **Full-Width Commit Graph Refs Filter & Context Menu**: Filter the commit graph by multiple checked branches/tags and right-click any graph row for full GitLens actions (Cherry-pick, Revert, Soft/Mixed/Hard Reset, Rebase, Interactive Rebase, Create Branch/Tag, Compare with Working Tree, Checkout Detached).
- **File History Two-Revision Compare & Restore**: Pick any two commits (or Working Tree) in File History to view their direct file diff, and restore any file to an earlier revision with confirmation.
- **Visual Interactive Rebase Editor & Reflog Recovery**: Reorder commits via drag-and-drop or `↑`/`↓` buttons, choose `pick` / `reword` (with inline message editor) / `squash` / `fixup` / `drop`, and browse the new **Reflog** tab in Explorer to recover from resets or rebases.
- **Complete Bilingual UI (`en` / `zh-CN`)**: Completed Simplified Chinese translations across sidebar headers, commit box, menus, dialogs, diff summaries, PR tabs, conflict resolver, and rebase editor.

## [1.1.2] - 2026-12-14

### Fixed
- **Long Filenames Clipping Hover Action Buttons**: Added `overflow: hidden; text-overflow: ellipsis; min-width: 0; flex: 0 1 auto` to `.file .fname` and `.cfile .cfname`, plus `flex: none` on `.file .acts`, `.file .ficon`, `.folder .count`, and `.xrow .acts`, so hovering long filenames in the sidebar always keeps the right-side `+` (Stage) / Discard / Open / Hunks buttons and status letter visible.

## [1.1.1] - 2026-12-14

### Added
- **Open File Button in Diff & Graph Views**: Added an **Open File** (`打开原文`) button in the working-tree/staged diff header (next to Refresh), on every non-deleted file header in Commit / Compare / Range / PR diffs, and in the Commit Graph inspector. Clicking it flushes any pending working-tree auto-save first and opens the actual file in Orca's native editor.

## [1.1.0] - 2026-12-14

### Added
- **Editable Working-Tree Diff with Auto-Save**: Unstaged working-tree files opened from **Changes** (or **Merge Conflicts**) can now be edited directly in place in Split and Inline diff views (right-side / current lines), or switched to the built-in **Edit File** full-file editor mode. Changes auto-save after a short pause (plus on blur, `Cmd/Ctrl+S`, mode switch, or tab hide) with optimistic disk-hash conflict protection, LF/CRLF preservation, undo/redo, and immediate sidebar status refresh.
- **Strict Read-Only Enforcement for Staged & Committed Views**: Staged diffs, commit diffs, branch/range comparisons, pull requests, blame, and commit graph views remain strictly read-only in both UI and worker RPCs.

## [1.0.0] - 2026-12-08

Initial public release of **Git Atlas** (extended from MIT-licensed `Hackoak/GitScope`).

### Added
- **Search & Compare** sidebar section: GitLens-style commit search (`message:`, `author:`/`@`, `file:`, `change:`/`~`, `#sha`), arbitrary reference comparison (branches, remote branches, tags, `HEAD`, working tree), and tracked-file quick picker for Blame and File History.
- **Line Blame & File History** editor view: per-line `git blame --porcelain` with recency heatmap, commit card, `Earlier change` walk-back, and `--follow` single-file history with expandable inline diffs.
- **Full-Width Commit Graph** editor tab (`Git Atlas: Open Commit Graph` command and sidebar button): colored multi-lane graph side by side with the Commit Inspector and inline file diff so opening files never replaces the graph.
- **Bilingual UI (`uiLanguage`)**: automatic `en` / `zh-CN` switching following Orca's locale, with manual override in plugin settings.

### Improved
- Moved the lower-pane resize sash directly above `Commits` with full-height dragging, double-click reset, keyboard resize, and zero blank gap when `Changes` is collapsed.
- Deduplicated outer `Changes` header buttons, aligned group actions to VS Code / GitLens order, and replaced double-press discard arming with explicit confirmation menus on file, folder, hunk, and group discards.
