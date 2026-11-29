---
inclusion: always
---

# PanelCraft domain invariants

These hold for every change. Tests in `src/domain/*.test.ts` enforce them.

## Identity and source of truth
- Entities live in ID-keyed maps. Reading order is an ordered ID array. Never derive identity from text or array position.
- Hierarchy: `chapterOrder → chapter.sceneIds → scene.beatIds → beat.panelId`. One panel per beat. A silent panel is a beat with no dialogue lines.
- Dialogue text is stored only in `lines[id].text`. Lettering layers reference `lineId`; they never copy text.
- Derived data (resolved looks, continuity issues, render plans, layouts) is computed, never stored.
- Editor state (selection, zoom, tool, open dialogs, selection masks) is never stored in the project.

## Commands and history
- Every document change goes through `executeCommand(project, command)`. It validates the result and advances `revision` by exactly 1, or returns `{ ok: false }` and changes nothing.
- One committed user action = one command = one undo step. Strokes commit on pointer-up; cancelled gestures commit nothing. Typing in one field groups for `TYPING_GROUP_MS`.
- Undo/redo restore content but advance the revision, so previews and async results bound to an older revision stay stale.
- Async work (AI jobs, previews, exports) records the revision or target-layer revision it was built from and is refused or re-targeted explicitly when that changes.

## Characters
- A character has a stable ID. References and approved variants are immutable versions; editing creates a new version with `supersedes`.
- Drafts (unapproved AI or work-in-progress results) are separate records from approved variants and are never rendered in panels.
- A linked placement stores the variant version it resolved to when placed. Changing a library default never changes existing placements.
- Inheritance is decided by presence of an override, never by value comparison.
- Scoped replacement keeps explicit overrides and detached copies, preserves transforms, camera, lettering and paint layers, and is one command.

## Assets
- Binary data (images, raster tiles, layer snapshots' tiles) is content-addressed by SHA-256 and immutable. Replacing art creates a new hash.
- Session history keeps every blob it references alive until the session ends.
