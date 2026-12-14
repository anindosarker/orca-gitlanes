# Changelog

All notable changes are listed here.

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
