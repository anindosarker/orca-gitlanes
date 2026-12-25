# GitLanes for Orca

![GitLanes: every Git repo in your workspace, one graph away](assets/cover.png)

GitLanes works on every Git repository inside a workspace folder. It started as a fork of [Git Atlas](https://github.com/apple-ouyang/orca-git-atlas) by apple-ouyang, which itself extends [GitScope](https://github.com/Hackoak/GitScope) by Hackoak. GitLanes keeps that history and now lives in its own repository.

![Picking another repository and loading more commits](assets/demo.gif)

GitLens-style Source Control, Commit Graph, File History, Line Blame, Search & Compare, Stashes, Worktrees, and GitHub Pull Requests inside [Orca](https://orca.dev) — with English and Simplified Chinese (`简体中文`) UI support.

## Highlights

- **Source Control, Filtering & Batch Actions**: Filter large changed-file lists in real time, multi-select files (`Cmd/Ctrl+Click`, `Shift+Click`, or checkbox mode) for batch Stage / Unstage / selective Stash / Discard, and stage or unstage whole files, folders, hunks, or individual lines from VS Code's split-diff centre gutter with explicit confirmation on every destructive discard.
- **Editable Working-Tree Diff, Conflict Resolver & Auto-Save**: Edit unstaged working-tree files directly in place inside Split/Inline diff views or via the **Edit File** tab mode (with debounced auto-save, disk-hash conflict protection, LF/CRLF preservation, context expansion `↕ +20 / All`, change jump `↑/↓`, and syntax highlighting), plus per-block **Accept Current / Incoming / Both** conflict resolution and one-click **Open File**. Staged and committed diffs remain strictly read-only.
- **Visual Interactive Rebase & Reflog**: Drag-and-drop visual `git rebase -i` editor (`pick` / `reword` / `squash` / `fixup` / `drop`) plus an Explorer **Reflog** tab for instant recovery from resets or rebases.
- **Resizable Sidebar Layout**: Drag the horizontal sash directly above `Commits` to resize the lower pane across the full sidebar height (double-click to reset, keyboard `ArrowUp`/`ArrowDown` supported). Collapsing `Changes` automatically expands `Commits` into the freed space.
- **Search & Compare**:
  - **Search Commits** with GitLens query qualifiers: `message:`, `author:` / `@name`, `file:` / `path:`, `change:` / `~code` (pickaxe `-S`), and `#sha`.
  - **Compare References** between any local branch, remote branch, tag, `HEAD`, or the working tree.
  - **Tracked Files Picker** to jump straight to any file's **Line Blame** or **File History**.
- **Line Blame & File History View**: Open from any changed file, commit file, or the Files tab to inspect per-line blame with a recency heatmap, click any line for its commit card, walk backward with **Earlier change**, or switch to `--follow` **File History** with inline diffs.
- **Full-Width Commit Graph Tab**: Open from the `Graph` section, the `GitLanes` button in the status bar, or the command palette (`GitLanes: Open Commit Graph`). Keeps the multi-lane commit graph beside the Commit Inspector and inline file diff so inspecting files never replaces the graph. The top bar is one short row: the repository select, the search box (it takes the free width), the branches menu (`All branches ▾`, `Current branch ▾` or `2 refs ▾`, with `Choose branches and tags…` for the Refs list), Refresh and a Settings menu (the gear) that holds the layout of the branch and tag names, `Split` / `Inline` for diffs and the UI language, with a check mark on each current choice. `Split` / `Inline` are also in the header of the file diff in the details pane. The commit details pane closes with its `×` button or with `Escape`, and the graph then fills the tab; a click on a commit opens the pane again. The list keeps its place when more commits load: the commit at the top of the view stays where it is. The next commits load by themselves when you scroll near the end of the list. A new tab opens with All branches, so the head of every branch shows; an open tab keeps the mode you set in it. Branch and tag names show in a `Branches / Tags` column between the graph and the message, each as a chip with the icon of its kind (local branch, remote branch, tag) in the color of its row's lane; the current branch comes first and keeps its bold blue mark. Drag the right edge of the column header to set its width (80 to 600 px; a double click sets 220 px again). The header row of the list is always shown; the button at the right edge of its `Branches / Tags` cell (`Group Branches / Tags with Message`) puts the names before the message, where a row shows its first 3, and the header then reads `Branches / Tags + Message`; a second click (`Ungroup Branches / Tags from Message`) puts them back in their column. The layout and the width are kept for every tab and every workspace. Names that do not fit are counted in a `+N` chip: a click on it lists every label of that row.
- **Stashes, Worktrees, Explorer & GitHub PRs**: Manage stashes, switch linked worktrees, browse branches/remotes/tags/contributors, and review or create GitHub pull requests without leaving Orca.
- **Bilingual UI**: `uiLanguage` setting supports `auto` (follows Orca's locale), `en`, and `zh-CN`; it is in Orca's Settings and in the Settings menu of the Commit Graph tab.

![Every branch, worktree and tag at a glance: the Commit Graph tab with commit lanes and a Branches / Tags column](assets/screenshots/commit-graph.png)

![Read a commit beside the graph: the Commit Graph in light mode, with branch names before each message and a diff in the commit details pane](assets/screenshots/with-message.png)

## Nested repositories

GitLanes works on every Git repository inside the workspace folder, like the Repositories view of VS Code.

- GitLanes scans the workspace folder: the folder itself when it is a Git repository, then every folder with a `.git` entry (a folder, or a file for a submodule) up to 5 levels down, also inside a repository it found. A linked worktree of a repository it found is not a repository of its own: it is listed under that repository.
- The scan skips hidden folders (a name that starts with `.`), symlinked folders and `node_modules`, and lists at most 50 repositories.
- The repository name in the Repositories row is a select of every repository the scan found: the workspace folder first, shown as `/`, then each nested repository with its name and its relative path. Under each repository its linked worktrees are indented, in the order `git worktree list` gives them, each with its branch (or `detached @<hash>`) and its folder name, also a worktree outside the workspace folder. A repository row has the codicon `repo`, a worktree row the codicon `worktree`. Open it with a click or from the keyboard (focus it, then an arrow key or `Enter`; arrows move over repository and worktree rows, `Enter` picks, `Escape` closes). The one you pick is active, and Source Control, Commits, the graph, search, stashes and worktrees work on it; for a worktree the select names its repository and the branch chip the worktree's branch. The More menu (`…`) of the row acts on the repository or worktree you picked: Pull, Push, Sync and Fetch, Open in Orca, Reveal in File Explorer, Copy Path, Unlock Worktree (a locked worktree only) and Delete Worktree… (a linked worktree only, never the main checkout); its Worktrees submenu has Create Worktree… and Delete Worktree… for the other worktrees.
- The full-width Commit Graph tab has the same select at the start of its top bar. A pick there changes only the graph: the sidebar keeps its repository, and a pick in the sidebar does not change an open Commit Graph tab. `GitLanes: Open Commit Graph` shows the sidebar's repository in the tab again. GitLanes keeps the active repository of each workspace across restarts of Orca.
- A workspace with one repository and no linked worktree shows the plain repository name, as before, with no select.
- A diff, blame or file history tab keeps the repository it was opened for. A workspace has one Commit Graph tab, named after the workspace (`Commit Graph _ <workspace folder>`), and it opens on the active repository.

![Every repo and worktree in the folder: the repo select of the Commit Graph tab with the nested repositories and their worktrees](assets/screenshots/repositories.png)

## Install

In Orca, open **Settings → Plugins**, search for **GitLanes**, and install it. Or run:

```sh
orca plugin install anindosarker/orca-gitlanes
```

Requires Orca `>= 1.4.274` and `git` on your `PATH` (optional `gh` CLI for GitHub Pull Requests).

## Permissions

- `workspace:read` — read open repositories, worktrees, and branches.
- `workspace:write` — switch worktrees and open diff/blame/graph views in editor tabs.
- `storage:own` — remember panel height, view mode, diff layout, and the active repository of each workspace.
- `settings:own` — read the `uiLanguage` setting, and write it from the Settings menu of the Commit Graph tab.

## Verification

```sh
npm test                  # jsdom panel + editor smoke tests
orca plugin test .        # worker & git integration tests
npx tsc -p . --noEmit     # TypeScript type check
orca plugin validate .    # manifest & asset validation
```

## Attribution & License

MIT License. Built on [apple-ouyang/orca-git-atlas](https://github.com/apple-ouyang/orca-git-atlas) (Git Atlas), which is built on the MIT-licensed [Hackoak/GitScope](https://github.com/Hackoak/GitScope); see [LICENSE](LICENSE).

The icon is the Font Awesome Free `git-alt` icon (CC BY 4.0), https://fontawesome.com.
