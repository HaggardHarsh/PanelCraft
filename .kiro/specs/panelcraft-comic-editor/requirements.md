# Requirements Document

> **Superseded** by `.kiro/specs/panelcraft-studio`. Kept for history.

## Introduction

PanelCraft is a local-first browser application, built with React and TypeScript, that turns structured dialogue into comics made of independently editable elements. Its defining capability is revising a story without rebuilding its artwork or losing unrelated edits. The release demonstrates this through scene-wide outfit changes, preserved panel overrides, editable lettering, and explicit prop continuity.

The product is inspired by Microsoft Comic Chat, which converted conversation into composed comic panels. PanelCraft keeps that immediate text-to-comic interaction and explains the historical inspiration in onboarding and in the demonstration.

Confirmed decisions: solo developer; one week or longer (planning assumption of 8–10 focused working days); local-first browser application; React and TypeScript; structured script rows with plain-text paste and import; reusable illustrated artwork; code-first interface development; the deterministic editor is complete before live AI is considered. The initial release is useful without AI. Live AI suggestions are a separate extension that is out of release scope.

Release boundaries:

- Authoring: desktop Chrome and Edge, minimum editor viewport width of 1024 pixels.
- Reading: responsive vertical preview, including phone widths.
- Projects: multiple local projects, one scene per project.
- Scene capacity: up to 24 panels, two characters, one tracked prop.
- Demonstration: approximately six panels set in an abandoned railway station.
- Artwork: included modular cast, background, and prop; supported image uploads.
- Export: portable editable project, vertical PNG output, readable script.
- Excluded: accounts, cloud synchronization, collaboration, animation, public publishing, unrestricted generated panels, service-worker offline relaunch, analytics on scripts or artwork.

Library choices from the plan (Vite, Immer, Zod, Dexie, fflate, Vitest, React Testing Library, Playwright) are design decisions and are not restated as requirements. IndexedDB storage, SVG interactive rendering, Canvas 2D export, and ZIP packaging appear only where the plan states them as observable behavior or file-format constraints.

### Open Questions

1. **Project location:** The plan says to create the application under `/home/cloud/Projects/panelcraft`, which is outside the current workspace (`/home/cloud/PanelCraft`). This is unresolved and needs a decision from the user before implementation.
2. **Typing group interval:** The plan groups consecutive typing until a focus change or a "short idle interval" but does not give a value. These requirements refer to it as the Typing_Group_Interval; a value (for example 1000 ms) needs confirmation.
3. **Minimum readable font size:** The plan requires a "readable minimum font size" without a number. These requirements refer to it as the Minimum_Font_Size; a value in output pixels needs confirmation.
4. **Position and scale bounds:** The plan does not set limits for character position or scale values. Bounds need confirmation for numeric controls.
5. **Keyboard nudge step size:** The size of one arrow-key nudge step (Requirement 12.6) is not specified and needs confirmation.
6. **Deleting the only remaining Panel:** It is unresolved whether deleting the only remaining Panel is allowed. If it is, the Editor shows the empty state described in Requirement 12.9.
7. **Duplicating anchored Continuity_Events:** It is unresolved whether duplicating a Panel should clone its anchored Continuity_Events. Current assumption: no (Requirement 7.5).
8. **Definition of a crowded Panel:** Current assumption: a Panel is crowded when the Panel_Render_Layout areas of two or more Bubbles intersect (Requirement 21.5).
9. **Upload limit inside archives:** It is unresolved whether the 8 MiB upload limit applies to Assets inside imported Portable_Project archives.
10. **Redo shortcut keys:** Current assumption: Ctrl+Shift+Z or Ctrl+Y, with Cmd equivalents on macOS (Requirement 14.7).
11. **Suggestion request timeout:** The timeout for suggestion requests in the future AI extension (Requirement 30.11) is not specified.

## Glossary

- **PanelCraft**: The complete local-first browser application described in this document.
- **Domain_Engine**: The PanelCraft module that holds document types, executes commands, validates documents, resolves inheritance, and evaluates continuity. The Domain_Engine has no dependency on user interface code, browser storage, or an AI provider.
- **Script_Importer**: The PanelCraft component that parses pasted or imported plain text into an Import_Preview.
- **Script_Printer**: The PanelCraft component that formats a Scene's beats and script lines as readable plain text in the Import_Format.
- **Script_Editor**: The PanelCraft component that presents structured dialogue rows and stage-direction rows for editing.
- **Editor**: The PanelCraft authoring interface, consisting of the script and beat list, the selected-panel view with compact panel sequence, the controls area, and access to the Reader_Preview.
- **Reader_Preview**: The PanelCraft vertical reading view of the comic.
- **Undo_Manager**: The PanelCraft component that records committed Transactions and performs undo and redo within a session.
- **Asset_Library**: The PanelCraft component that stores and resolves Assets, including the Included_Pack and uploaded images.
- **Upload_Validator**: The PanelCraft component that checks uploaded image files before registration.
- **Inheritance_Resolver**: The part of the Domain_Engine that computes the resolved look of each Character_Instance in a Panel.
- **Continuity_Engine**: The part of the Domain_Engine that computes expected story state and Continuity_Issues.
- **Layout_Engine**: The PanelCraft component that builds a Panel_Render_Layout from a resolved Panel and font metrics.
- **Pacing_Assistant**: The PanelCraft component that deterministically flags overflowing or crowded Panels and offers concrete edits.
- **Autosave_Service**: The PanelCraft component that writes the Project and its Assets to IndexedDB.
- **Project_Library**: The PanelCraft view and storage that lists and opens local Projects.
- **Archive_Exporter**: The PanelCraft component that writes a Portable_Project file.
- **Archive_Importer**: The PanelCraft component that validates and imports a Portable_Project file.
- **Image_Exporter**: The PanelCraft component that renders a Project revision to PNG output.
- **Onboarding**: The PanelCraft first-run example and the About view.
- **Project**: The canonical document containing schema version, ID, title, Document_Revision, one Scene, and entity maps.
- **Scene**: The part of a Project holding the background reference, ordered Beat IDs, default character looks, and the initial prop holder.
- **Beat**: A story unit holding ordered Script_Line IDs and exactly one Panel ID.
- **Script_Line**: An entity with an ID, a type of dialogue or stage direction, a speaker Character ID when the type is dialogue, and text.
- **Stage_Direction**: A Script_Line of type direction. A Stage_Direction is an author note.
- **Character**: An entity with a name, appearance notes, a default look, and supported outfit, pose, and expression variants.
- **Look**: The combination of outfit, pose, and expression for a Character.
- **Asset**: An immutable image record with a content hash, role, MIME type, dimensions, provenance, and alignment metadata.
- **Panel**: An entity with a Beat reference, Framing, height, Following_Gap, Character_Instances, prop placement, and Bubbles.
- **Character_Instance**: A placement of a Character in a Panel with position, scale, facing, and optional look overrides.
- **Bubble**: A lettering element with a dialogue Script_Line reference, position, width, and an optional manual layout override.
- **Continuity_Event**: An entity with a Panel anchor, the fact being changed, a replacement value, and an author note.
- **Continuity_Issue**: A derived advisory warning describing a disagreement between a Panel's explicit value and the expected story state.
- **Tracked_Fact**: One of the facts tracked by the Continuity_Engine: each Character's outfit, and the Letter's holder.
- **Letter**: The one tracked prop in the Included_Pack. The Letter's holder is Mira, Arun, or unheld.
- **Override**: An explicit panel-level value set by the author on a Character_Instance, Bubble, or Panel field.
- **Framing**: The camera setting of a Panel: wide, medium, or close-up.
- **Following_Gap**: The vertical space after a Panel in the vertical layout.
- **Scene_Coordinates**: The artwork coordinate system, 800 units wide.
- **Panel_Coordinates**: The coordinate system of the visible Panel area after Framing is applied, used for lettering.
- **Panel_Render_Layout**: The single derived layout for a Panel containing image transforms, clipping rectangles, bubble paths, and measured text lines.
- **Command**: A validated domain operation that changes the Project.
- **Transaction**: The set of document changes produced by one committed user action.
- **Document_Revision**: A number in the Project that advances on every committed Transaction, including undo and redo.
- **Change_Preview**: A proposed scene change containing the base Document_Revision, affected Panels, preserved Overrides, unavailable variants, and proposed changes.
- **Import_Preview**: The proposed Beats and Script_Lines produced by the Script_Importer before content is added.
- **Import_Format**: The plain-text script format: bracketed lines are Stage_Directions, `Speaker: text` lines are dialogue, and blank lines separate Beats.
- **Included_Pack**: The bundled artwork: Mira and Arun modular characters, one station background, and the Letter prop.
- **Portable_Project**: A `.panelcraft` ZIP file containing `manifest.json`, `project.json`, `assets/<content-hash>.<extension>`, and `script.txt`.
- **Save_Status**: The autosave indicator, one of Unsaved changes, Saving, Saved locally, or Save failed.
- **Typing_Group_Interval**: The idle interval after which consecutive typing in one field is committed as a separate Transaction (value to be confirmed).
- **Minimum_Font_Size**: The smallest lettering font size the Layout_Engine uses (value to be confirmed).
- **Suggestion_Interface**: The reserved typed interface for optional proposals from an AI provider.

## Requirements

### Requirement 1: Platform and Release Scope

**User Story:** As an author, I want PanelCraft to run in my desktop browser without an account, so that I can create comics locally.

#### Acceptance Criteria

1. THE PanelCraft SHALL be implemented as a React and TypeScript browser application.
2. WHILE the editor viewport width is 1024 pixels or greater in the current stable release of desktop Chrome or desktop Edge, THE Editor SHALL display the script and beat list, the selected-panel view with compact panel sequence, and the controls area at the same time, without horizontal scrolling of the Editor.
3. IF the editor viewport width is less than 1024 pixels, THEN THE PanelCraft SHALL display a notice stating that authoring requires a viewport width of at least 1024 pixels, and THE PanelCraft SHALL keep the Reader_Preview available.
4. THE Autosave_Service SHALL store all Projects and Assets in IndexedDB on the author's device.
5. WHEN the author reloads the browser tab or restarts the browser after the Save_Status has shown Saved locally, THE Project_Library SHALL list every saved Project, and THE PanelCraft SHALL open each saved Project with the content of its last saved Document_Revision and all of its Assets.
6. THE PanelCraft SHALL provide every authoring, saving, Portable_Project export, and PNG export capability without displaying a sign-in or account-creation prompt and without depending on a network service or an AI provider.
7. THE PanelCraft SHALL be deployable as a static build that contains all Included_Pack artwork and all fonts used for interface text and lettering.
8. WHILE a Project is open after the application has loaded, THE PanelCraft SHALL complete script editing, autosave to IndexedDB, and PNG export with the browser's network connection disabled, and THE PanelCraft SHALL show no error caused by the missing network.
9. THE PanelCraft SHALL load fonts and artwork only from the static build's own origin and from Assets stored in the Asset_Library, and THE PanelCraft SHALL make no font or image request to any other origin.
10. WHEN an uncaught application error or a failed storage operation occurs, THE PanelCraft SHALL write a record of the error to local browser storage on the author's device and SHALL send no record of the error to any external service.
11. THE PanelCraft SHALL make no network request to any origin other than the static build's own origin, and SHALL transmit no script text, artwork, Asset, Project content, or usage analytics to any external service.

### Requirement 2: Project Library and Scene Capacity

**User Story:** As an author, I want to keep several local projects, so that I can work on more than one comic.

#### Acceptance Criteria

1. WHEN the Project_Library view is displayed, THE Project_Library SHALL show one entry for each Project stored locally in IndexedDB, with each entry showing that Project's title, and the number of entries equal to the number of stored Projects.
2. WHEN the author creates a Project, THE Project_Library SHALL create a Project with an ID different from the ID of every other locally stored Project, containing exactly one Scene, and SHALL add an entry for the new Project to the Project_Library list without changing any other stored Project.
3. WHEN the author opens a Project from the Project_Library, THE Editor SHALL display the Scene of the Project whose entry was selected, and no content from any other Project.
4. WHEN a Command that is otherwise valid results in a Scene containing 24 or fewer Panels, THE Domain_Engine SHALL accept the Command.
5. IF a Command would raise a Scene above 24 Panels, THEN THE Domain_Engine SHALL reject the Command, SHALL leave the Project and its Document_Revision unchanged, SHALL record no Transaction in the Undo_Manager, and SHALL report an error indicating the 24-panel limit.
6. IF a Command would raise a Scene above two Characters, THEN THE Domain_Engine SHALL reject the Command, SHALL leave the Project and its Document_Revision unchanged, SHALL record no Transaction in the Undo_Manager, and SHALL report an error indicating the two-Character limit.
7. WHILE the Project_Library contains no Projects, THE Project_Library SHALL display an empty state offering two actions: create a Project and load the demonstration sample.
8. IF a Command would raise a Scene above one tracked prop, THEN THE Domain_Engine SHALL reject the Command, SHALL leave the Project and its Document_Revision unchanged, SHALL record no Transaction in the Undo_Manager, and SHALL report an error indicating the one-tracked-prop limit.
9. IF the author opens a Project whose stored data cannot be read or fails Domain_Engine validation, THEN THE Project_Library SHALL remain displayed, SHALL show an error message naming the affected Project's title, and SHALL leave that Project's stored data unmodified.
10. IF storing a newly created Project in IndexedDB fails, THEN THE Project_Library SHALL show an error message indicating that the Project was not created, SHALL add no entry to the list, and SHALL leave all existing stored Projects unchanged.

### Requirement 3: Canonical Document and Stable Identity

**User Story:** As an author, I want every story element to keep its identity through edits, so that my decisions attach to the right elements.

#### Acceptance Criteria

1. THE Domain_Engine SHALL store Beats, Script_Lines, Panels, Characters, Character_Instances, Bubbles, Assets, and Continuity_Events in entity maps keyed by ID, where each ID is unique across all entity maps in the Project.
2. WHEN a Command creates an entity, THE Domain_Engine SHALL assign the entity an ID that no current or previously deleted entity in the Project has used.
3. WHEN a Command edits an entity's text, reorders Beats or Script_Lines, or changes any other field of an existing entity, THE Domain_Engine SHALL keep that entity's ID unchanged.
4. THE Domain_Engine SHALL record the reading order of Beats within the Scene, and of Script_Lines within each Beat, as ordered arrays of IDs.
5. THE Domain_Engine SHALL store dialogue text only in the text field of Script_Lines, so that no Bubble, Panel, or Beat holds a copy of that text.
6. WHEN a Command changes a dialogue Script_Line's text, THE Domain_Engine SHALL make the new text the text resolved for every Bubble that references that Script_Line, in the same Transaction.
7. THE Domain_Engine SHALL associate each Bubble with exactly one Script_Line of type dialogue by ID.
8. THE Domain_Engine SHALL associate each Beat with exactly one Panel by ID, and each Panel with exactly one Beat by ID, where the two references point to each other.
9. WHEN a Command reorders the Scene's ordered Beat IDs, THE Domain_Engine SHALL derive both script order and comic order from the new Beat ID order, so that the two orders match after the Transaction.
10. THE Domain_Engine SHALL compute resolved appearance, Continuity_Issues, and Panel_Render_Layouts from the Project each time they are requested, and SHALL NOT store these derived values in the Project.
11. THE PanelCraft SHALL keep selection, zoom, hover, and open-dialog state outside the Project, so that changing any of these states does not advance the Document_Revision or record a Transaction in the Undo_Manager.
12. THE Domain_Engine SHALL store binary image data outside the Project document, and the Project SHALL reference each Asset only by its content hash.
13. THE Project SHALL record a schema version.
14. WHEN a Command is submitted, THE Domain_Engine SHALL commit the Command only if the resulting Project passes schema validation and reference validation, where reference validation means that every ID in the ordered arrays and in every entity reference resolves to an existing entity of the expected type.
15. WHEN the Domain_Engine commits a Command, THE Domain_Engine SHALL advance the Document_Revision by exactly 1 and return a successful CommandResult.
16. IF a Command would produce a Project that fails schema validation or reference validation, THEN THE Domain_Engine SHALL return a failed CommandResult whose reason identifies the failed validation, leave the Project and its Document_Revision unchanged, and record no Transaction in the Undo_Manager.

### Requirement 4: Script Import Parsing

**User Story:** As an author, I want to paste a plain-text conversation and get proposed comic beats, so that I can start a comic from dialogue immediately.

#### Acceptance Criteria

1. WHEN the author pastes or imports plain text containing at least one non-blank line, THE Script_Importer SHALL produce an Import_Preview and SHALL leave the Project's Beats, Script_Lines, Panels, and Document_Revision unchanged until the author accepts the Import_Preview.
2. WHEN the Script_Importer parses input, THE Script_Importer SHALL treat each maximal run of consecutive non-blank lines as one proposed Beat, where a blank line is a line that is empty or contains only whitespace, so that input with no blank lines produces exactly one proposed Beat and two or more consecutive blank lines separate Beats the same way as a single blank line.
3. WHEN a trimmed line starts with "[" and ends with "]" and contains at least one non-whitespace character between the brackets, THE Script_Importer SHALL classify the line as a Stage_Direction whose text is the content between the brackets with leading and trailing whitespace removed.
4. WHEN a trimmed line is not classified as a Stage_Direction under criterion 3 and contains a colon, with at least one non-whitespace character before the first colon and at least one non-whitespace character after the first colon, THE Script_Importer SHALL classify the line as dialogue and split it at the first colon into a speaker name (the text before the colon, trimmed) and dialogue text (the text after the colon, trimmed, including any later colons).
5. WHEN a non-blank line matches neither the Stage_Direction form in criterion 3 nor the dialogue form in criterion 4, THE Script_Importer SHALL keep the line's trimmed text in the Import_Preview, in its original position, marked as unclassified text for the author to classify.
6. WHEN a blank-line-separated group contains more than two dialogue lines, THE Script_Importer SHALL split the group into consecutive proposed Beats in original line order, with every proposed Beat except the last holding exactly two dialogue lines. Each Stage_Direction or unclassified line SHALL stay in the proposed Beat that holds the dialogue line before it, or in the first proposed Beat when no dialogue line comes before it.
7. THE Script_Importer SHALL create Stage_Directions as author notes and SHALL NOT change any Panel's Framing, height, Following_Gap, Character_Instances, prop placement, or Bubbles because of a Stage_Direction.
8. WHEN the Script_Printer formats a Scene, THE Script_Printer SHALL output each Beat's Script_Lines in order, one per line, with a dialogue line as the speaker Character's name followed by ": " and the dialogue text, a Stage_Direction as "[" followed by its text and "]", and unclassified text unchanged, and SHALL separate consecutive Beats with exactly one blank line.
9. FOR ALL valid Scenes whose Beats each hold at most two dialogue lines, where a valid Scene has non-empty Script_Line texts with no line breaks and no leading or trailing whitespace, and speaker names that contain no colon, printing with the Script_Printer then parsing with the Script_Importer SHALL produce the same number of Beats in the same order, and each Beat SHALL have Script_Lines with the same types, speaker names, texts, and order (round-trip property).
10. FOR ALL Import_Format texts, parsing then printing then parsing SHALL produce an Import_Preview equivalent to the first parse. Two Import_Previews are equivalent when they have the same number of proposed Beats in the same order, and each corresponding line has the same classification (dialogue, Stage_Direction, or unclassified), speaker name, text, and position.
11. IF the pasted or imported text is empty or contains only blank lines, THEN THE Script_Importer SHALL show a message saying that no script content was found, SHALL NOT produce an Import_Preview, and SHALL leave the Project unchanged.
12. THE Script_Importer SHALL treat line-feed and carriage-return-plus-line-feed line endings the same, so that the same text with either line ending produces equivalent Import_Previews as defined in criterion 10.

### Requirement 5: Import Review and Speaker Mapping

**User Story:** As an author, I want to review and correct the proposed beats before they enter my comic, so that the import does what I intended.

#### Acceptance Criteria

1. IF a proposed dialogue line in the Import_Preview has a speaker name that is not identical to the name of any Character in the Scene, THEN THE Script_Importer SHALL mark that line as unmapped and offer each Character in the Scene as a mapping target for that speaker name.
2. WHILE the Import_Preview contains at least one unmapped dialogue line, at least one unclassified line, or zero proposed Beats, THE Script_Importer SHALL disable approval and visibly mark each unmapped line and each unclassified line.
3. WHEN the author approves an Import_Preview, THE Domain_Engine SHALL add the proposed Beats, Script_Lines, Panels, and Bubbles as one Transaction that preserves the proposed Beat order and the Script_Line order within each proposed Beat.
4. WHEN the author approves an Import_Preview, THE Domain_Engine SHALL create exactly one Bubble for each dialogue Script_Line in the Panel of that line's Beat and no Bubble for any Stage_Direction.
5. WHEN the author cancels an Import_Preview, THE PanelCraft SHALL discard the Import_Preview and leave the Project content and Document_Revision unchanged.
6. WHEN the author maps a speaker name to a Character, THE Script_Importer SHALL assign that Character as the speaker of every proposed dialogue line with that speaker name and remove the unmapped mark from those lines.
7. WHEN the author classifies an unclassified line as a Stage_Direction or as dialogue with a chosen Character as speaker, THE Script_Importer SHALL apply that classification to the line and remove the unclassified mark from the line.
8. IF approving an Import_Preview would raise the Scene above 24 Panels or would produce a Project that fails schema or reference validation, THEN THE Domain_Engine SHALL reject the approval, report the reason (including the 24-panel limit when it applies), leave the Project unchanged, and keep the Import_Preview open with the author's mappings and classifications intact.

### Requirement 6: Structured Script Editing

**User Story:** As an author, I want the structured script and the comic to stay linked, so that editing either one edits the same story.

#### Acceptance Criteria

1. THE Script_Editor SHALL present Beats in the Scene's Beat order and, within each Beat, present each Script_Line of that Beat in the Beat's Script_Line order as either a dialogue row showing the speaker Character's name and the text, or a Stage_Direction row showing the text.
2. WHEN the author edits a dialogue row's text, THE Editor SHALL display text identical to the edited Script_Line's text in the Bubble that references that Script_Line, without a page reload or a separate refresh action by the author.
3. WHEN the author edits text through a Bubble, THE Domain_Engine SHALL update the text of the Script_Line that the Bubble references, and THE Script_Editor SHALL display the updated text in that Script_Line's dialogue row.
4. WHEN the author edits a Script_Line's text, THE Domain_Engine SHALL leave all entity IDs, all staging values (Character_Instance positions, scales, facings, and look Overrides; Bubble positions, widths, and manual layout overrides; Panel Framing, height, and Following_Gap), the Beat's Script_Line order, and all other Script_Lines unchanged.
5. WHEN the author edits a Script_Line, THE Domain_Engine SHALL apply the change as a Command that updates only that Script_Line, without reparsing the script text and without creating, deleting, or reordering any Beat, Script_Line, Panel, or Bubble.
6. WHEN the author changes a dialogue row's speaker, THE Script_Editor SHALL offer only the Characters in the Scene as choices, and THE Domain_Engine SHALL set that Script_Line's speaker ID to the selected Character while leaving the Script_Line's ID, text, and the referencing Bubble's ID, position, and width unchanged.
7. IF a speaker-change Command references a Character ID that is not a Character in the Scene, or a Script_Line that is not of type dialogue, THEN THE Domain_Engine SHALL reject the Command, report an error indicating the invalid speaker or line type, and leave the Project and its Document_Revision unchanged.
8. WHEN the author edits a Stage_Direction's text, THE Domain_Engine SHALL leave every visual property of every Panel unchanged, because a Stage_Direction is an author note.
9. WHEN a Script_Line text edit or speaker change is committed, THE Undo_Manager SHALL record it as a Transaction according to the typing-grouping rule of Requirement 8 (grouping ends on focus leaving the field or after the Typing_Group_Interval elapses without input), so that one undo restores the Script_Line text or speaker that existed before that Transaction in both the Script_Editor row and the Bubble.

### Requirement 7: Beat and Panel Structure Operations

**User Story:** As an author, I want to insert, duplicate, reorder, and delete panels, so that I can restructure the story.

#### Acceptance Criteria

1. WHEN the author inserts a Beat at a chosen position while the Scene holds fewer than 24 Panels, THE Domain_Engine SHALL create, as one Transaction, a Beat containing no Script_Lines and exactly one Panel containing no Bubbles at that position, and SHALL shift every later Beat one position later in the Scene's ordered Beat IDs.
2. THE Domain_Engine SHALL represent a silent Panel as a Beat containing no dialogue Script_Lines; such a Beat MAY contain Stage_Directions, and its Panel SHALL contain no Bubbles.
3. WHEN the author reorders Panels by drag or by a move-up or move-down control, THE Domain_Engine SHALL reorder the corresponding Beats in one Transaction so that the Scene's ordered Beat IDs match the comic's Panel order, and every Beat SHALL keep its own Script_Lines, Panel, Character_Instances, Bubbles, and Overrides.
4. WHEN the author duplicates a Panel while the Scene holds fewer than 24 Panels, THE Domain_Engine SHALL clone the Beat, its Script_Lines, its Panel, its Character_Instances, its Bubbles, and their Overrides with new IDs in one Transaction. THE Domain_Engine SHALL place the clone immediately after the original and SHALL point each cloned Bubble at the corresponding cloned Script_Line rather than at the original Script_Line.
5. WHEN the author duplicates a Panel, THE Domain_Engine SHALL NOT clone any Continuity_Event anchored to the original Panel; WHEN the author later edits the duplicated Panel or its Script_Lines, THE Domain_Engine SHALL leave the original Panel, its Script_Lines, its Bubbles, and its Character_Instances unchanged, and editing the original SHALL likewise leave the duplicate unchanged.
6. WHEN the author requests deletion of a Panel, THE Editor SHALL show a preview, before any document change, that lists every Script_Line and every Continuity_Event the deletion would remove. IF the Panel has no Script_Lines or no anchored Continuity_Events, THEN THE Editor SHALL state in the preview that none would be removed for that category.
7. WHEN the author requests deletion of a Panel that anchors at least one Continuity_Event, THE Editor SHALL include in the deletion preview every downstream Panel whose expected value for any Tracked_Fact would change as a result of the deletion.
8. WHEN the author confirms a Panel deletion, THE Domain_Engine SHALL remove the Beat, the Panel, its Script_Lines, its Character_Instances, its Bubbles, and its anchored Continuity_Events as one Transaction, so that a single undo restores all of them with their original IDs and position.
9. THE Editor SHALL provide move-up and move-down controls for each Panel in addition to drag reordering. WHILE a Panel is first in the Scene, THE Editor SHALL disable its move-up control, and WHILE a Panel is last in the Scene, THE Editor SHALL disable its move-down control.
10. IF the author attempts to insert a Beat or duplicate a Panel while the Scene already holds 24 Panels, THEN THE Domain_Engine SHALL reject the operation without changing the Project or advancing the Document_Revision, and THE Editor SHALL show a message stating that the 24-Panel scene limit has been reached.
11. IF the author cancels or dismisses the deletion preview, THEN THE Domain_Engine SHALL leave the Project unchanged and SHALL NOT advance the Document_Revision.

### Requirement 8: Commands, Transactions, and Undo

**User Story:** As an author, I want to undo and redo any document change, so that I can experiment safely.

#### Acceptance Criteria

1. WHEN the author commits a user action that changes the Project, THE Domain_Engine SHALL execute the action as exactly one Command and record exactly one Transaction for it.
2. WHEN the author applies a scene-wide update, THE Domain_Engine SHALL record every change to every affected Panel as one Transaction, so that a single undo reverts all of those changes together.
3. WHEN the author releases a drag, THE Editor SHALL commit exactly one Transaction for the drag. Intermediate pointer movements during the drag SHALL create no Transactions, and a single undo SHALL restore the dragged element to its position before the drag started.
4. WHILE the author types consecutively in one field, THE Undo_Manager SHALL group the typing into one Transaction. The group ends when focus leaves the field or when the Typing_Group_Interval elapses with no input in that field, and further typing then starts a new Transaction.
5. THE Undo_Manager SHALL keep the most recent 50 Transactions in memory, excluding binary Asset data. When a 51st Transaction is committed, THE Undo_Manager SHALL discard the oldest Transaction.
6. WHEN the author triggers undo and the undo history contains at least one Transaction, THE Undo_Manager SHALL restore the Project content to its state before the most recent Transaction and move that Transaction to the redo history.
7. WHEN the author triggers redo and the redo history contains at least one Transaction, THE Undo_Manager SHALL reapply the most recently undone Transaction, so that the Project content equals the content that existed before that undo.
8. WHEN the author commits a new Transaction while the redo history contains one or more Transactions, THE Undo_Manager SHALL clear the redo history.
9. WHEN an undo or redo completes, THE Domain_Engine SHALL advance the Document_Revision to a value greater than the Document_Revision before the undo or redo.
10. THE Undo_Manager SHALL retain every Asset blob referenced by a Transaction in the undo or redo history until the session ends, including blobs that the current Project content no longer references.
11. THE Undo_Manager SHALL support undo and redo for every operation that changes the Project through a Command.
12. WHILE focus is in a text field, WHEN the author presses Ctrl+Z or Cmd+Z, THE Editor SHALL apply the browser's native text-field undo and SHALL NOT trigger an Undo_Manager undo.
13. WHILE focus is outside a text field, WHEN the author presses Ctrl+Z or Cmd+Z, THE Undo_Manager SHALL undo the most recent Transaction.
14. THE Undo_Manager SHALL keep undo and redo history in session memory only. After the Project is reopened or the page is reloaded, both the undo history and the redo history SHALL be empty.
15. IF a Command fails validation, THEN THE Domain_Engine SHALL reject the Command, leave the Project content and Document_Revision unchanged, record no Transaction, and leave the redo history unchanged.
16. IF the author triggers undo while the undo history is empty, or triggers redo while the redo history is empty, THEN THE Undo_Manager SHALL leave the Project content and Document_Revision unchanged.

### Requirement 9: Included Artwork Pack

**User Story:** As an author, I want ready-made characters, a background, and a prop, so that I can make a comic without drawing.

#### Acceptance Criteria

1. THE Asset_Library SHALL include exactly two Characters in the Included_Pack, named Mira and Arun, each with a name, appearance notes, and a default Look.
2. THE Asset_Library SHALL provide exactly four expression variants for each included Character (neutral, concerned, suspicious, and surprised), each as a separate head layer, giving 4 head images per Character and 8 head images in the Included_Pack.
3. THE Asset_Library SHALL provide exactly two outfit variants and exactly two body pose variants for each included Character, with each outfit and pose combination as a separate body layer, giving 4 body images per Character and 8 body images in the Included_Pack.
4. THE Asset_Library SHALL allow any head layer of an included Character to be combined with any body layer of the same Character, giving 16 Looks (2 outfits × 2 poses × 4 expressions) per included Character.
5. THE Asset_Library SHALL record, for every included Character layer, the coordinates of a head alignment point, a foot alignment point, and a hand alignment point, and a facing direction of either left or right.
6. THE Asset_Library SHALL give all head layers of one included Character identical pixel dimensions, identical head alignment coordinates, and an identical facing direction, so that changing expression does not move or flip the head.
7. THE Asset_Library SHALL give all body layers of one included Character identical pixel dimensions, identical foot alignment coordinates, and an identical facing direction, so that changing outfit or pose does not move the Character's feet or flip the Character.
8. THE Asset_Library SHALL make every pixel outside the drawn figure in an included Character layer fully transparent, and SHALL use the same transparent margin on each edge for all layers of the same type (head or body) of the same Character.
9. THE Asset_Library SHALL include exactly one background Asset depicting an abandoned railway station, spanning the full 800-unit width of Scene_Coordinates, and exactly one prop Asset depicting the Letter.
10. THE Asset_Library SHALL record, for every Asset, a content hash, a role, a MIME type, pixel dimensions, and a provenance value that is either original or licensed.
11. THE PanelCraft SHALL display only pre-made artwork from the Included_Pack or from uploaded images, and SHALL perform no runtime image generation and send no request to an AI provider or image-generation service.
12. THE PanelCraft SHALL bundle the Included_Pack with the application so that every Included_Pack Asset is available to a new Project without any image upload.
13. IF an Included_Pack Asset fails to load or its content does not match its recorded content hash, THEN THE PanelCraft SHALL show a visible placeholder in place of that Asset, display an error message identifying the affected Asset, and leave the Project document unchanged.

### Requirement 10: Image Uploads

**User Story:** As an author, I want to upload my own images, so that I can use custom backgrounds, props, and characters.

#### Acceptance Criteria

1. WHEN the author uploads a file, THE Upload_Validator SHALL accept the file only if all of these hold: the file is 8 MiB (8,388,608 bytes) or smaller, its content is PNG, JPEG, or WebP image data, it decodes successfully, and its decoded width and height are each 4096 pixels or less.
2. IF an uploaded file is larger than 8 MiB (8,388,608 bytes), THEN THE Upload_Validator SHALL reject the file and display an error message stating the 8 MiB size limit.
3. IF an uploaded image's decoded width or decoded height is greater than 4096 pixels, THEN THE Upload_Validator SHALL reject the file and display an error message stating the 4096-pixel dimension limit.
4. IF an uploaded file's content is not PNG, JPEG, or WebP image data, or the file fails to decode, THEN THE Upload_Validator SHALL reject the file and display an error message that names the reason: either unsupported format or decoding failure.
5. IF the Upload_Validator rejects a file, THEN THE PanelCraft SHALL leave the Project, the Asset_Library, and the Document_Revision unchanged, and SHALL create no Asset.
6. WHEN an upload is accepted, THE Asset_Library SHALL require the author to choose exactly one role for the Asset (background, prop, head, body, or complete character variant) before the Asset is added to the Asset_Library.
7. IF the author cancels role selection for an accepted upload, THEN THE Asset_Library SHALL discard the upload without adding an Asset and SHALL leave the Project and the Document_Revision unchanged.
8. WHEN the author registers a head or body Asset, THE Editor SHALL display the Asset with its alignment points and provide placement and alignment controls that set those points. The Asset_Library SHALL store the values set as the Asset's alignment metadata.
9. WHEN the author registers a complete character variant, THE Asset_Library SHALL make that image available only for the outfit, pose, and expression combinations the author explicitly selects during registration, and for no other combination.
10. WHILE a Look combination has no available artwork, THE Editor SHALL show that combination as disabled in the look controls and display an explanation that names the missing artwork (outfit, pose, or expression).
11. WHEN the Inheritance_Resolver resolves a Character_Instance whose Look combination has no available artwork, THE Inheritance_Resolver SHALL report the combination as unavailable and SHALL NOT substitute artwork from any other combination.
12. THE PanelCraft SHALL describe uploaded character images in all interface text, Onboarding, and the About view only as registered variants. None of this text SHALL state or imply automatic rigging, posing, or generation of other variants.

### Requirement 11: Asset Immutability

**User Story:** As an author, I want replacing an image to leave history intact, so that undo and other references keep working.

#### Acceptance Criteria

1. THE Asset_Library SHALL identify each Asset by a hash of its content, so that images with byte-identical content resolve to the same Asset and images differing in at least one byte resolve to different Assets.
2. WHEN the author replaces an Asset with an image that passes the Upload_Validator checks, THE Asset_Library SHALL register a new Asset with its own content hash and SHALL leave the original Asset's pixels, content hash, and metadata unchanged.
3. WHEN the author replaces an Asset, THE Domain_Engine SHALL update to the new Asset only the references the author selected for replacement, SHALL leave every unselected reference pointing to the original Asset, and SHALL commit all updated references as one Transaction that advances the Document_Revision.
4. WHEN the author undoes an Asset replacement Transaction, THE Undo_Manager SHALL restore every reference updated by that Transaction to the original Asset in a single undo step, and a subsequent redo SHALL point the same references to the new Asset again.
5. IF the replacement image fails the Upload_Validator checks or the replacement Transaction cannot be committed, THEN THE PanelCraft SHALL display an error message indicating the reason for the failure, SHALL leave all Asset references and the Document_Revision unchanged, and SHALL record no Transaction in the Undo_Manager.
6. WHILE an Asset is referenced by the Project or by any Transaction recorded in the Undo_Manager for the current session, THE Asset_Library SHALL keep that Asset resolvable with its original pixels.

### Requirement 12: Editor Layout and Controls

**User Story:** As an author, I want a clear editing workspace, so that I can direct each panel.

#### Acceptance Criteria

1. WHILE the Editor viewport is 1024 pixels wide or wider, THE Editor SHALL display three regions side by side without horizontal page scrolling: the script and Beat list in the left region, the selected Panel with a compact Panel sequence in the center region, and the controls for the current selection in the right region.
2. WHEN the author selects a Character_Instance, THE Editor SHALL display in the right region controls for expression, outfit, pose, facing, position, and scale, each showing the Character_Instance's current resolved value, with the expression, outfit, and pose controls offering only the variants that the Character supports.
3. WHEN the author selects a Panel, THE Editor SHALL display in the right region controls for background, Framing (offering exactly wide, medium, and close-up), height, Following_Gap, duplicate, delete, and reorder, each value control showing the Panel's current value.
4. WHEN the author selects the Letter, THE Editor SHALL display in the right region a holder control offering exactly Mira, Arun, and unheld, and a visibility control showing whether the Letter is visible in the selected Panel.
5. WHEN the author selects a Bubble, THE Editor SHALL display in the right region controls for Bubble text, position, and width, each showing the Bubble's current value.
6. WHILE a Character_Instance or Bubble is selected, THE Editor SHALL let the author change its position in three ways: by dragging it in the center region, by pressing an arrow key to move it one fixed nudge step in that arrow's direction, or by typing values into numeric position inputs, with Character_Instance positions expressed in Scene_Coordinates and Bubble positions expressed in Panel_Coordinates.
7. WHEN the author changes a Character_Instance's expression, THE Domain_Engine SHALL leave that Panel's outfit, pose, dialogue, and placement values unchanged, and SHALL leave every other Panel unchanged.
8. WHEN the author changes an expression, pose, or placement value without explicitly choosing a batch scope, THE Domain_Engine SHALL apply the change to the selected Panel only and SHALL leave every other Panel's values unchanged.
9. WHEN the Editor opens a Project that contains no Beats, or the last Beat is deleted, THE Editor SHALL display an empty state in place of the selected Panel, offering a script import action and a Beat insertion action.
10. WHEN the author completes a single control change, arrow-key nudge, or drag (on pointer release), THE Domain_Engine SHALL commit exactly one Transaction for that action, and the Editor SHALL display the updated value in both the center region and the right region.
11. IF the author enters a value that is not a number into a numeric position, scale, height, Following_Gap, or width input, THEN THE Editor SHALL reject the entry, restore the previously committed value, indicate that the input is invalid, and commit no Transaction.
12. WHILE no Character_Instance, Panel, Letter, or Bubble is selected, THE Editor SHALL display in the right region a prompt to select an element and no editing controls.

### Requirement 13: Coordinates and Framing

**User Story:** As an author, I want framing to act like a camera, so that changing shots keeps my staging and lettering intact.

#### Acceptance Criteria

1. THE Domain_Engine SHALL store the position of every Character_Instance and prop placement in Scene_Coordinates, where the Scene width is 800 units, regardless of the Panel's Framing.
2. WHEN the author changes a Panel's Framing between wide, medium, and close-up, THE Domain_Engine SHALL commit the change as one Transaction that modifies only that Panel's Framing value and leaves the position, scale, and facing of every Character_Instance and prop placement in that Panel unchanged.
3. THE Domain_Engine SHALL store each Bubble's position and width in Panel_Coordinates.
4. WHEN the author changes a Panel's Framing, THE Domain_Engine SHALL leave each Bubble's stored Panel_Coordinates position, width, and manual layout override in that Panel unchanged.
5. WHEN the Layout_Engine builds a Panel_Render_Layout, THE Layout_Engine SHALL compute artwork image transforms and clipping rectangles from the Panel's Framing and the Scene_Coordinates positions, so that Character_Instance and prop artwork outside the visible Panel area is clipped and not repositioned.
6. WHILE a Panel uses close-up Framing, THE Layout_Engine SHALL place every Bubble path, including its tail, entirely within the visible Panel area.
7. IF a Bubble's stored position and measured size would extend beyond the visible Panel area, THEN THE Layout_Engine SHALL shift the rendered Bubble inside the visible Panel area in the Panel_Render_Layout and leave the Bubble's stored position unchanged.
8. WHEN the author drags a Character_Instance, prop, or Bubble, THE Editor SHALL convert pointer coordinates through the current viewport transform into Scene_Coordinates for artwork elements and into Panel_Coordinates for Bubbles, so that the point of the element under the pointer at drag start stays under the pointer during the drag at every editor zoom level and Framing.
9. WHEN the author releases a drag, THE Editor SHALL commit the element's final position as one Transaction, and an undo of that Transaction SHALL restore the position held before the drag started.

### Requirement 14: Accessibility and Keyboard Use

**User Story:** As an author, I want to operate the editor by keyboard, so that I can work efficiently and accessibly.

#### Acceptance Criteria

1. THE Editor SHALL give every interactive control a non-empty accessible name in the browser accessibility tree that states the control's function. Icon-only controls are included.
2. THE Editor SHALL make every interactive control reachable with the Tab and Shift+Tab keys, in an order that follows the visual order of the script and beat list, the selected-panel view with compact panel sequence, and the controls area. Every such control SHALL be operable with the Enter key, the Space key, or the arrow keys.
3. WHEN a focusable control receives keyboard focus, THE Editor SHALL display a visible focus indicator on that control. The indicator SHALL remain displayed until focus leaves the control.
4. WHEN a dialog opens, THE Editor SHALL move keyboard focus to the first focusable element inside the dialog. While the dialog is open, Tab and Shift+Tab SHALL cycle focus only through the dialog's controls.
5. WHEN the author presses the Escape key while a dialog is open, THE Editor SHALL close the dialog without applying the dialog's pending changes.
6. WHEN a dialog closes, THE Editor SHALL return keyboard focus to the control that opened the dialog. If that control no longer exists, focus SHALL go to the main heading of the current view.
7. WHILE focus is outside a text field, WHEN the author presses Ctrl+Z or Cmd+Z, THE Editor SHALL instruct the Undo_Manager to undo the most recent committed Transaction, and WHEN the author presses Ctrl+Shift+Z, Cmd+Shift+Z, Ctrl+Y, or Cmd+Y, THE Editor SHALL instruct the Undo_Manager to redo the most recently undone Transaction. WHILE focus is in a text field, these shortcuts SHALL follow Requirement 8, criteria 12 and 13.
8. IF the author presses an undo or redo shortcut and no Transaction is available to undo or redo, THEN THE Editor SHALL leave the Project and its Document_Revision unchanged.
9. WHEN a Character or Project name is wider than its display area, THE Editor SHALL cut the visible name off with a trailing ellipsis. The full, untruncated name SHALL be shown while the name's element has keyboard focus or pointer hover, and SHALL be its accessible name.

### Requirement 15: Look Inheritance Resolution

**User Story:** As an author, I want panels to inherit looks unless I set them, so that scene-wide changes flow through without erasing my choices.

#### Acceptance Criteria

1. THE Inheritance_Resolver SHALL resolve each Look field (outfit, pose, and expression) of a Character_Instance independently, taking the value from the first source that defines that field in this order: an Override for that field on the Character_Instance, the applicable Continuity_Event, the Scene default look for that Character, and the Character default look.
2. THE Inheritance_Resolver SHALL treat as the applicable Continuity_Event for a Character_Instance's outfit the outfit Continuity_Event for the same Character whose anchor Panel is the Character_Instance's Panel, or the closest earlier Panel in the Scene's Beat order; if no such Continuity_Event exists, no Continuity_Event applies.
3. THE Inheritance_Resolver SHALL treat a Look field as inherited if and only if the Character_Instance has no Override for that field, regardless of whether the Override's value equals the value that would otherwise be inherited.
4. WHEN the author explicitly sets a panel Look field to a value equal to the value that field currently inherits, THE Domain_Engine SHALL record the value as an Override for that field, and a later change to the Scene default, a Continuity_Event, or the Character default SHALL NOT change that field's resolved value.
5. WHEN an Override for a Look field is removed, THE Inheritance_Resolver SHALL resolve that field from the next source in the order defined in criterion 1.
6. WHEN a Transaction changes an Override, a Continuity_Event, a Scene default look, a Character default look, or the Beat order, THE Inheritance_Resolver SHALL recompute the resolved Look of every affected Character_Instance from the Project at the new Document_Revision.
7. THE PanelCraft SHALL use the resolved Looks computed from the same Document_Revision of the Project in the Editor, the Reader_Preview, and the Image_Exporter, so that the same Character_Instance shows the same outfit, pose, and expression in all three.
8. IF the resolved Look of a Character_Instance is a combination with no available artwork, THEN THE Inheritance_Resolver SHALL report that combination as unavailable for that Character_Instance and SHALL NOT substitute artwork from another combination.

### Requirement 16: Outfit Edit Scope and Scene-Wide Preview

**User Story:** As an author, I want to choose whether an outfit change affects one panel or the whole scene, so that I control how far an edit spreads.

#### Acceptance Criteria

1. WHEN the author selects a new outfit for a Character_Instance in the selected Panel, THE Editor SHALL offer exactly two scopes, "This panel" and "Scene default", and SHALL not change the Project until the author picks one of them.
2. WHEN the author applies an outfit change with scope "This panel", THE Domain_Engine SHALL set an explicit outfit Override on that Character_Instance in that Panel only, and SHALL leave the Scene default look and every other Panel's resolved outfit unchanged.
3. WHEN the author chooses scope "Scene default", THE Editor SHALL display a Change_Preview and SHALL not change the Project until the author confirms that Change_Preview.
4. THE Change_Preview SHALL show the number and a thumbnail of each Panel whose resolved outfit would change, and the number and a thumbnail of each Panel containing that Character whose resolved outfit would be preserved, where the two numbers together equal the number of Panels containing that Character.
5. WHEN the author confirms a scene-default outfit change, THE Domain_Engine SHALL change the resolved outfit only in Panels where that Character's Character_Instance has no outfit Override and no outfit Continuity_Event for that Character is anchored at or before that Panel in Beat order.
6. WHEN the author confirms a scene-default outfit change, THE Domain_Engine SHALL keep every existing outfit Override and every outfit Continuity_Event for that Character with the same values and anchors they had before the change.
7. WHEN the author confirms a scene-default outfit change, THE Domain_Engine SHALL leave all Script_Line text and speakers, Beat order, Framing, Bubbles, pose and expression values, and Character_Instance positions, scales, and facing unchanged in every Panel.
8. WHEN the author chooses "Use scene value" on a field that has an Override, THE Domain_Engine SHALL remove that field's Override, and the Inheritance_Resolver SHALL resolve that field from the Scene default or the applicable Continuity_Event.
9. IF a scene-default outfit change would give any Panel a Look combination that has no available artwork, THEN THE Domain_Engine SHALL reject the whole change, leave the Project and Document_Revision unchanged, and identify each affected Panel and its unavailable Look combination in the Change_Preview.
10. WHEN the author cancels a Change_Preview, THE Editor SHALL close the Change_Preview and leave the Project and Document_Revision unchanged.
11. WHEN the author confirms a scene-default outfit change, THE Domain_Engine SHALL commit it as one Transaction, so that a single undo restores the previous Scene default and every Panel's previous resolved outfit.

### Requirement 17: Change Preview Staleness

**User Story:** As an author, I want previews to apply only to the document they describe, so that I never apply an outdated change.

#### Acceptance Criteria

1. WHEN the Domain_Engine generates a Change_Preview, THE Domain_Engine SHALL record in that Change_Preview the Document_Revision of the Project at the moment of generation as its base Document_Revision.
2. IF the author applies a Change_Preview whose base Document_Revision differs from the current Document_Revision, THEN THE Domain_Engine SHALL refuse the change, leave the Project, its Document_Revision, and the Undo_Manager history unchanged, and record no Transaction.
3. IF the Domain_Engine refuses a stale Change_Preview, THEN THE Editor SHALL display a message indicating that the document changed since the preview was generated, keep the author's chosen change and scope selected, and offer an action that generates a refreshed Change_Preview against the current Document_Revision.
4. WHEN any committed Transaction advances the Document_Revision, including a Transaction produced by undo or redo, THE Domain_Engine SHALL treat every Change_Preview whose base Document_Revision differs from the new Document_Revision as stale.
5. WHILE a displayed Change_Preview is stale, THE Editor SHALL show the Change_Preview as out of date and disable its apply action until the author generates a refreshed Change_Preview.
6. WHEN the author applies a Change_Preview whose base Document_Revision equals the current Document_Revision, THE Domain_Engine SHALL commit the proposed changes shown in that Change_Preview as exactly one Transaction and advance the Document_Revision once.

### Requirement 18: Continuity Tracking

**User Story:** As an author, I want the story to remember outfits and who holds the letter, so that I can spot contradictions.

#### Acceptance Criteria

1. THE Continuity_Engine SHALL track exactly two kinds of Tracked_Fact: each Character's outfit and the Letter's holder. It SHALL produce no expected state and no Continuity_Issue for pose, expression, position, scale, facing, Framing, or any other Panel field.
2. THE Continuity_Engine SHALL apply each Continuity_Event immediately before its anchor Panel in Scene Beat order. The event's replacement value SHALL become the expected value of its Tracked_Fact for the anchor Panel and for every later Panel, until a later Continuity_Event for the same Tracked_Fact supersedes it.
3. THE Continuity_Engine SHALL set the Letter's expected holder for the first Panel in Scene Beat order, and for every later Panel before the first Letter-holder Continuity_Event, to the Scene's initial prop holder (Mira, Arun, or unheld).
4. IF a Panel has no explicit Override for a Tracked_Fact, THEN THE Continuity_Engine SHALL resolve that Tracked_Fact for that Panel to the expected story state value and SHALL report no Continuity_Issue for that Tracked_Fact in that Panel.
5. IF a Panel's explicit Override value for a Tracked_Fact differs from the expected story state value for that Panel, THEN THE Continuity_Engine SHALL report exactly one Continuity_Issue for that Panel and Tracked_Fact. The issue SHALL identify the Panel, the Tracked_Fact, the explicit value, and the expected value.
6. IF the Letter is hidden in a Panel, THEN THE Continuity_Engine SHALL report no Letter-holder Continuity_Issue for that Panel, and the Letter's expected holder for later Panels SHALL stay unchanged.
7. IF the Letter's expected holder is a Character with no Character_Instance in a Panel, THEN THE Continuity_Engine SHALL report no Letter-holder Continuity_Issue for that Panel, and the Letter's expected holder for later Panels SHALL stay unchanged.
8. IF a Panel contains two or more visible instances of the Letter, THEN THE Continuity_Engine SHALL report exactly one duplicate-prop Continuity_Issue for that Panel, separate from any Letter-holder Continuity_Issue.
9. WHEN a Transaction is committed that reorders Panels, adds, edits, or removes a Continuity_Event, changes a Tracked_Fact Override, or changes the Scene's default character looks or initial prop holder, THE Continuity_Engine SHALL recompute expected state and Continuity_Issues for all Panels in the resulting Beat order. This includes Transactions committed by undo and redo. Continuity_Issues that no longer apply SHALL be removed.
10. WHEN the author adds a Letter-handoff Continuity_Event anchored at a Panel, THE Continuity_Engine SHALL set the Letter's expected holder to the event's replacement value for that Panel and every later Panel up to the next Letter-holder Continuity_Event. Expected holders for Panels before the anchor Panel SHALL stay unchanged.
11. THE Continuity_Engine SHALL determine expected state and Continuity_Issues only from stored Project data (Scene defaults, Continuity_Events, Overrides, Character_Instances, and prop placements), without image recognition or language-model detection. Identical Project data SHALL always produce identical Continuity_Issues.
12. WHILE one or more Continuity_Issues exist, THE PanelCraft SHALL allow Portable_Project export, PNG export, and readable script export without blocking, without requiring the author to resolve or dismiss the Continuity_Issues, and without modifying the Project.
13. THE Continuity_Engine SHALL set each Character's expected outfit for the first Panel in Scene Beat order, and for every later Panel before that Character's first outfit Continuity_Event, to the outfit of that Character's default look in the Scene.
14. IF a Character has no Character_Instance in a Panel, THEN THE Continuity_Engine SHALL report no outfit Continuity_Issue for that Character in that Panel, and that Character's expected outfit for later Panels SHALL stay unchanged.

### Requirement 19: Continuity Mismatch Resolution

**User Story:** As an author, I want one-step fixes for continuity warnings, so that I can decide whether a difference is a mistake or a story event.

#### Acceptance Criteria

1. WHEN the author opens a Continuity_Issue that reports a difference between a Panel's explicit Tracked_Fact value and the expected story state, THE Editor SHALL display the affected Panel, the Tracked_Fact, the Panel's explicit value, and the expected value, and SHALL offer two actions: "Match the story" and "Make this change intentional".
2. WHEN the author chooses "Match the story", THE Domain_Engine SHALL remove the Override for that Tracked_Fact on that Panel as one Transaction, so that the Panel's resolved value equals the expected story state and the Continuity_Issue is no longer reported for that Panel.
3. WHEN the author chooses "Match the story", THE Domain_Engine SHALL leave all other Overrides, Continuity_Events, Script_Lines, Bubbles, Framing, and Character_Instance placements unchanged.
4. WHEN the author chooses "Make this change intentional", THE Editor SHALL display a downstream preview that records the base Document_Revision, shows the count of affected Panels, and lists in reading order each Panel from the anchor Panel up to the next Continuity_Event for the same Tracked_Fact (or the end of the Scene if no later event exists) whose expected value for that Tracked_Fact would change.
5. WHEN the author confirms "Make this change intentional", THE Domain_Engine SHALL create, as one Transaction, a Continuity_Event anchored at that Panel for the same Tracked_Fact, with the Panel's explicit value as the replacement value and any author note entered in the preview, after which the Continuity_Engine SHALL no longer report the Continuity_Issue for that Panel.
6. IF the author cancels the downstream preview before confirming, THEN THE Domain_Engine SHALL leave the Project and its Document_Revision unchanged.
7. IF the author confirms "Make this change intentional" when the preview's base Document_Revision differs from the current Document_Revision, THEN THE Domain_Engine SHALL refuse to create the Continuity_Event, leave the Project unchanged, and THE Editor SHALL require a refreshed downstream preview.
8. WHEN the author triggers undo immediately after either resolution action, THE Undo_Manager SHALL revert that action in a single undo step and the Continuity_Engine SHALL report the original Continuity_Issue again.

### Requirement 20: Shared Layout and Lettering

**User Story:** As an author, I want the editor and the export to letter identically, so that what I see is what I export.

#### Acceptance Criteria

1. WHEN a Transaction commits that changes a Panel, its Character_Instances, its prop placement, its Bubbles, or the text of a Script_Line referenced by its Bubbles, THE Layout_Engine SHALL produce exactly one Panel_Render_Layout for that Panel for the new Document_Revision, containing image transforms, clipping rectangles, Bubble paths, and measured text lines.
2. THE Editor, THE Reader_Preview, and THE Image_Exporter SHALL render a Panel at a given Document_Revision from the single Panel_Render_Layout that the Layout_Engine produced for that Panel and Document_Revision, without recomputing line breaks, positions, or clipping separately.
3. THE PanelCraft SHALL bundle a lettering font whose license permits redistribution, and SHALL include that font's license text in the bundled application.
4. WHILE the lettering font or any Asset image referenced by a Panel has not finished loading, THE Layout_Engine SHALL withhold text measurement for that Panel, and SHALL measure the Panel's text only after all of them have finished loading.
5. THE Layout_Engine SHALL wrap Bubble text at word boundaries using text widths measured with the bundled lettering font, so that no measured text line of a non-overflowing Bubble is wider than that Bubble's width in Panel_Coordinates.
6. THE Layout_Engine SHALL include the complete dialogue text of every Bubble in the Panel_Render_Layout, with no characters truncated, omitted, or replaced by an ellipsis, including when the Bubble is overflowing.
7. THE Layout_Engine SHALL letter every Bubble at a font size greater than or equal to the Minimum_Font_Size.
8. IF, at the font size the Layout_Engine uses, any measured text line of a Bubble is wider than the Bubble's width, or the total height of the Bubble's measured lines exceeds the Bubble's height, or the Bubble path extends outside the Panel's clipping rectangle, THEN THE Layout_Engine SHALL mark that Bubble as overflowing in the Panel_Render_Layout.
9. WHILE a Bubble is marked as overflowing in the current Panel_Render_Layout, THE Editor SHALL display an overflow indicator on that Bubble in the selected-panel view.
10. WHEN the author selects an overflowing Bubble, THE Editor SHALL offer three actions: enlarge the Bubble, increase the Panel height, or split the dialogue into two Script_Lines. THE Editor SHALL apply a chosen action, including a dialogue split at an author-approved position, only after the author confirms it, as a single Transaction that the Undo_Manager can undo.
11. FOR ALL Projects and Document_Revisions, THE Image_Exporter SHALL render Bubble text line breaks, lettering positions, image positions, clipping rectangles, and Panel order equal to the values in the Panel_Render_Layouts that the Editor displays for the same Document_Revision.
12. IF the bundled lettering font fails to load, THEN THE Layout_Engine SHALL not produce text measurements with a substitute font, and THE Editor SHALL display an error message indicating that lettering could not be laid out, leaving the Project and its Document_Revision unchanged.
13. WHEN a recomputed Panel_Render_Layout no longer meets any overflow condition in criterion 8 for a Bubble, THE Layout_Engine SHALL clear that Bubble's overflowing mark, and THE Editor SHALL remove the overflow indicator from that Bubble.
14. THE Reader_Preview and THE Image_Exporter SHALL exclude the overflow indicator from their rendered output.

### Requirement 21: Panel Dimensions and Pacing

**User Story:** As an author, I want control over panel heights and gaps, with suggestions when panels are too full, so that the comic reads well.

#### Acceptance Criteria

1. THE Domain_Engine SHALL accept Panel heights from 400 to 1200 output pixels inclusive.
2. THE Domain_Engine SHALL accept Following_Gap values from 24 to 160 output pixels inclusive.
3. IF the author enters a Panel height or Following_Gap that is outside its range, empty, or not a number, THEN THE Editor SHALL reject the value, keep the field's previously committed value, commit no Transaction, leave the Document_Revision unchanged, and display the allowed range for that field.
4. WHEN a committed Transaction leaves a Panel containing at least one Bubble that the Layout_Engine marks as overflowing, THE Pacing_Assistant SHALL flag the Panel, identify each overflowing Bubble, and offer these edits: a larger Bubble, a taller Panel (offered only while the Panel height is below 1200 output pixels), and an author-approved split of the dialogue.
5. WHEN a committed Transaction leaves a Panel in which the Panel_Render_Layout areas of two or more Bubbles intersect, THE Pacing_Assistant SHALL flag the Panel as crowded, identify the intersecting Bubbles, and offer at least one edit that names the Bubble or Panel field to change and the proposed value.
6. WHEN the author applies an edit offered by the Pacing_Assistant, THE Domain_Engine SHALL commit the edit as one Transaction that the Undo_Manager can undo in a single step. THE Pacing_Assistant SHALL change the Project only when the author applies an edit.
7. WHEN a committed Transaction, including undo or redo, removes every overflow and crowding condition from a flagged Panel, THE Pacing_Assistant SHALL remove the Panel's flag.
8. THE Pacing_Assistant SHALL compute flags and offered edits with deterministic rules, so that the same Project at the same Document_Revision always produces the same flags and the same offered edits. THE Pacing_Assistant SHALL make no AI requests and SHALL present flags and edits with no AI label.

### Requirement 22: Autosave

**User Story:** As an author, I want my work saved automatically, so that I don't lose it.

#### Acceptance Criteria

1. WHEN 500 ms elapse after the most recent committed Transaction without another Transaction being committed in that interval, THE Autosave_Service SHALL start a save of the Project, together with any Assets not yet stored, to IndexedDB.
2. WHILE a save is in progress, THE Autosave_Service SHALL hold any further save request in its single queue and start the held save only after the in-progress save completes or fails, so that no two saves write to IndexedDB at the same time.
3. THE Editor SHALL display exactly one Save_Status value at a time, chosen from Unsaved changes, Saving, Saved locally, and Save failed.
4. WHEN a save completes and the stored Document_Revision equals the current Document_Revision, THE Autosave_Service SHALL set the Save_Status to Saved locally, and THE Autosave_Service SHALL NOT display Saved locally in any other case.
5. WHEN a save includes both Project changes and Asset changes, THE Autosave_Service SHALL write all of them in one IndexedDB transaction, so that after the save either all of them are stored or none of them are.
6. IF a save fails, THEN THE Autosave_Service SHALL leave the previously stored Project and its Assets unchanged and readable at the Document_Revision of the last successful save.
7. THE Editor SHALL present the Save_Status indicator and the Portable_Project download control as separate controls with different labels, and activating the Save_Status indicator SHALL NOT start a Portable_Project download.
8. WHEN a Project whose Save_Status was Saved locally is reopened from the Project_Library after a page reload, THE PanelCraft SHALL show the same Document_Revision and the same resolved Scene as before the reload: the same Beat order, Script_Lines, Panels, resolved Looks, Bubbles, Continuity_Events, and Asset references.
9. WHEN a Transaction is committed, THE Autosave_Service SHALL set the Save_Status to Unsaved changes.
10. WHEN a save starts, THE Autosave_Service SHALL set the Save_Status to Saving.
11. IF a save completes and the current Document_Revision is newer than the Document_Revision that save stored, THEN THE Autosave_Service SHALL set the Save_Status to Unsaved changes and queue another save of the current Project.

### Requirement 23: Multi-Tab Conflict Protection

**User Story:** As an author, I want protection when the same project is open in two tabs, so that one tab never silently overwrites the other.

#### Acceptance Criteria

1. WHEN the Autosave_Service prepares a save, THE Autosave_Service SHALL compare the Document_Revision of the stored Project with the Document_Revision that this tab last loaded from or wrote to IndexedDB, before replacing the stored Project.
2. IF the stored Document_Revision differs from the Document_Revision that this tab last loaded from or wrote to IndexedDB, THEN THE Autosave_Service SHALL cancel the pending save, leave the stored Project and its stored Assets unchanged, keep the in-memory Project unchanged, pause autosave for this tab, and offer the author two choices: reopen the stored Project, or save the current work as a copy.
3. WHILE autosave is paused because of a revision conflict, THE Autosave_Service SHALL write no changes to the stored Project, including changes from Transactions committed during the pause, and SHALL display the Save_Status as Unsaved changes.
4. WHEN the author chooses to reopen the stored Project, THE PanelCraft SHALL discard this tab's in-memory Project, load the stored Project into the Editor, clear the Undo_Manager history for this tab, and resume autosave with the loaded Document_Revision as the last-loaded revision.
5. WHEN the author chooses to save the current work as a copy, THE PanelCraft SHALL create a new Project with a new ID in the Project_Library that contains this tab's in-memory Project content and Assets, leave the original stored Project unchanged, open the new Project in this tab, and resume autosave for the new Project.

### Requirement 24: Storage Failure Recovery

**User Story:** As an author, I want to keep my work when storage fails, so that a full disk doesn't cost me my comic.

#### Acceptance Criteria

1. IF a save fails because IndexedDB reports a storage quota error or any other write error, THEN THE Autosave_Service SHALL keep the in-memory Project unchanged, including its Document_Revision, all entities, all Assets, and the Undo_Manager history, and THE Editor SHALL keep all editing controls enabled.
2. IF a save fails, THEN THE Autosave_Service SHALL set the Save_Status to Save failed and display a Portable_Project download action that the author can activate from the Editor without reloading the page or leaving the Project.
3. WHEN the author activates the download action offered after a failed save, THE Archive_Exporter SHALL write a Portable_Project containing the in-memory Project at the current Document_Revision and every Asset that Project references, independent of the stored Project in IndexedDB.
4. WHILE the Save_Status is Save failed, THE Autosave_Service SHALL keep displaying Save failed and the download action until a later save stores a Document_Revision equal to the current Document_Revision.
5. WHEN a save succeeds after a failed save and the stored Document_Revision equals the current Document_Revision, THE Autosave_Service SHALL set the Save_Status to Saved locally and remove the download action offered for the failed save.

### Requirement 25: Portable Project Export

**User Story:** As an author, I want to download a complete editable project file, so that I can back it up or move it to another browser.

#### Acceptance Criteria

1. WHEN the author exports a Portable_Project, THE Archive_Exporter SHALL capture the Project's current Document_Revision, write the content of that revision regardless of edits committed after the export starts, and produce one downloadable `.panelcraft` ZIP file containing `manifest.json`, `project.json`, one `assets/<content-hash>.<extension>` entry per included Asset, and `script.txt`, without advancing the Document_Revision or changing the Project.
2. WHEN the Archive_Exporter writes Assets, THE Archive_Exporter SHALL include every Asset referenced by the captured Project revision, including Included_Pack Assets and uploaded images, exactly once each, with each entry named by the Asset's content hash and an extension matching the Asset's MIME type, and SHALL exclude Assets that the captured revision does not reference.
3. WHEN the Archive_Exporter writes `script.txt`, THE Archive_Exporter SHALL write the output of the Script_Printer for the captured Project revision, so that every Beat, dialogue Script_Line, and Stage_Direction appears in Scene order in the Import_Format.
4. FOR ALL valid Projects, exporting a Portable_Project then importing that Portable_Project with the Archive_Importer SHALL produce a Project that differs from the original only in Project ID, with the same title, Beats, Script_Lines, Characters, Panels, Overrides, Bubbles, and Continuity_Events, the same Inheritance_Resolver result for every Character_Instance, the same Continuity_Issues, and Assets whose content is byte-identical to the original Assets (round-trip property).
5. WHEN the Archive_Exporter writes `manifest.json`, THE Archive_Exporter SHALL record the Project's schema version in `manifest.json`.
6. IF a referenced Asset cannot be read from the Asset_Library during export, THEN THE Archive_Exporter SHALL stop the export, produce no download, identify the unreadable Asset to the author, and leave the stored Project and its Assets unchanged.
7. IF the Portable_Project being exported would exceed any of the Archive_Importer limits in Requirement 26 (100 MiB compressed, 200 MiB expanded, or 200 entries), THEN THE Archive_Exporter SHALL inform the author, before the download is offered, which limit the file exceeds and that the Archive_Importer will reject the file.

### Requirement 26: Portable Project Import Validation

**User Story:** As an author, I want imports to be checked before they are added, so that a bad file cannot damage my library.

#### Acceptance Criteria

1. WHEN the author selects a Portable_Project file for import, THE Archive_Importer SHALL complete every check in criteria 2 through 8 of this requirement before writing any Project or Asset to the Project_Library.
2. IF the archive is larger than 100 MiB compressed, the total expanded size of its entries is larger than 200 MiB, or the archive contains more than 200 entries, THEN THE Archive_Importer SHALL reject the archive and report which limit was exceeded and the value of that limit.
3. IF the file is not a readable ZIP archive, does not contain `manifest.json` and `project.json`, or `project.json` does not conform to the Project schema, THEN THE Archive_Importer SHALL reject the archive and report the reason for the rejection.
4. IF the archive declares a schema version newer than the schema version supported by PanelCraft, THEN THE Archive_Importer SHALL reject the archive and report that the file's schema version is not supported.
5. IF the Project references an Asset content hash that has no matching `assets/<content-hash>.<extension>` entry, or contains an entity reference to an ID that does not exist in the Project, THEN THE Archive_Importer SHALL reject the archive and identify the missing Asset or the entity holding the invalid reference.
6. IF an Asset entry's content does not match the content hash in its file name and Project record, THEN THE Archive_Importer SHALL reject the archive and identify the mismatched Asset.
7. IF an Asset entry is not PNG, JPEG, or WebP, fails decoding, is wider or taller than 4096 pixels, or has decoded dimensions that differ from its declared dimensions, THEN THE Archive_Importer SHALL reject the archive and identify the Asset and the failed check.
8. IF the imported Scene contains more than 24 Panels, more than two Characters, or more than one tracked prop, THEN THE Archive_Importer SHALL reject the archive and report the exceeded scene capacity limit.
9. WHEN an archive passes every check in criteria 2 through 8, THE Archive_Importer SHALL create one Project whose Project ID differs from the ID of every existing Project, keep the archive's title, Scene content, and Assets, and list the new Project in the Project_Library.
10. WHEN the author imports the same valid Portable_Project more than once, THE Archive_Importer SHALL create a separate Project with a distinct Project ID for each import and leave earlier imported Projects unchanged.
11. IF an archive is rejected or the import fails before the Project is fully stored, THEN THE Archive_Importer SHALL leave every existing Project and Asset unchanged, add no Project or Asset to the Project_Library, and display a message indicating that the import did not complete.
12. WHEN a valid Portable_Project is imported into a browser profile with no stored PanelCraft data, THE Archive_Importer SHALL open the imported Project with every referenced Asset resolved from the archive and rendered, without network access.

### Requirement 27: Image Export

**User Story:** As an author, I want to export my comic as a vertical PNG, so that I can share it.

#### Acceptance Criteria

1. WHEN the author starts an image export, THE Image_Exporter SHALL record the Project's current Document_Revision as the export revision and render the Project content as of that revision, so that edits committed after the export starts do not appear in the exported images.
2. WHEN the author starts an image export, THE Image_Exporter SHALL leave the Project's Document_Revision unchanged and add no Transaction to the Undo_Manager.
3. WHEN the author starts an image export, THE Image_Exporter SHALL resolve every Asset and every font referenced by the export revision before rendering any Panel.
4. THE Image_Exporter SHALL render every Panel in the export revision in the Scene's Beat order, at 800 pixels wide, with 1 Scene_Coordinates unit equal to 1 output pixel, using each Panel's height and Following_Gap from the export revision.
5. THE Image_Exporter SHALL render each Panel from the same Panel_Render_Layout that the Layout_Engine produces for that Panel in the export revision.
6. IF the total output height, calculated as the sum of every Panel's height and Following_Gap, exceeds 8000 pixels, THEN THE Image_Exporter SHALL split the output into multiple PNG files, each 800 pixels wide, with the following properties: each file contains only whole Panels with no Panel divided across files; the files are numbered consecutively from 1 in Beat order; and the files are packaged together in one ZIP download.
7. IF the total output height is 8000 pixels or less, THEN THE Image_Exporter SHALL produce exactly one PNG file, 800 pixels wide, with a height equal to the total output height.
8. THE Image_Exporter SHALL exclude selection handles, editor overlays, Continuity_Issue indicators, and Pacing_Assistant warning indicators from every exported image.
9. IF any Bubble in the export revision is overflowing, THEN THE Image_Exporter SHALL render nothing, produce no download, leave the Project unchanged, and show an error message that identifies every Panel containing an overflowing Bubble.
10. IF any Asset or font referenced by the export revision cannot be resolved, THEN THE Image_Exporter SHALL stop the export, produce no download, leave the Project unchanged, and show an error message that identifies each Asset or font that could not be resolved.
11. WHEN the author cancels an image export that is in progress, THE Image_Exporter SHALL stop rendering, discard any partially rendered images, produce no download, and leave the Project unchanged.
12. THE Image_Exporter SHALL include the full text of every dialogue Script_Line referenced by a Bubble in the export revision, with no characters clipped, truncated, or hidden in the exported images.

### Requirement 28: Reader Preview

**User Story:** As a reader, I want a vertical comic view that fits my screen, so that I can read it on a phone.

#### Acceptance Criteria

1. WHEN the Reader_Preview opens, THE Reader_Preview SHALL display every Panel of the Scene exactly once, as a single vertical column, in the order of the Scene's ordered Beat IDs, with each Panel shown below the Panel of the preceding Beat.
2. WHILE the viewport is narrower than 800 pixels, THE Reader_Preview SHALL scale the comic so that its width equals the viewport width, scaling each Panel's height and Following_Gap by the same factor as the width, with no horizontal scrolling required to see any part of a Panel, at every width below 800 pixels including a width of 390 pixels.
3. WHILE the viewport is 800 pixels wide or wider, THE Reader_Preview SHALL display the comic at 800 pixels wide, with each Panel at its stored height and separated from the next Panel by its stored Following_Gap.
4. THE Reader_Preview SHALL omit editing controls, selection handles, Continuity_Issue indicators, and Pacing_Assistant flags, while still displaying every Character_Instance, the prop, every Bubble with its text, and the background for each Panel.
5. THE Reader_Preview SHALL render each Panel from the same Panel_Render_Layout used by the Editor and the Image_Exporter for the current Document_Revision (the shared layout defined in Requirement 20), so that the Panel order, artwork placement, and Bubble line breaks in the Reader_Preview match the image export output of that revision, apart from scale.
6. WHEN a Transaction is committed in the Editor, THE Reader_Preview SHALL show the Project at the new Document_Revision the next time it is displayed.

### Requirement 29: Onboarding and Comic Chat Inspiration

**User Story:** As a first-time author, I want a short introduction, so that I understand the idea and can get started unaided.

#### Acceptance Criteria

1. WHEN PanelCraft starts in a browser profile that has no stored record of the first-run example being completed or dismissed, THE Onboarding SHALL show the first-run example, which displays a set of dialogue Script_Lines next to the comic Panels produced from them.
2. WHEN the author completes or dismisses the first-run example, THE Onboarding SHALL store that outcome in the browser profile and SHALL NOT show the first-run example automatically on later starts in that browser profile.
3. THE Onboarding SHALL provide a control to dismiss the first-run example at every step, and a control at the end of the first-run example to load the demonstration sample or create a new Project.
4. THE Onboarding SHALL name Microsoft Comic Chat as the historical inspiration for PanelCraft and state that Microsoft Comic Chat converted conversation into composed comic panels, in both the first-run example and the About view.
5. THE PanelCraft SHALL make the About view reachable from the Project_Library and from the Editor at any time, including after the first-run example has been completed or dismissed.
6. THE PanelCraft SHALL use its own visual style and SHALL NOT reproduce Windows 95 window chrome, title bars, beveled controls, or Microsoft Comic Chat artwork or icons.
7. WHEN the author chooses to load the demonstration sample, THE PanelCraft SHALL create a new Project in the Project_Library containing the Included_Pack station background, the Characters Mira and Arun, the Letter, approximately six Panels within the 24-Panel Scene limit, and a reference to Microsoft Comic Chat as the inspiration, without modifying or replacing any existing Project.
8. IF Included_Pack artwork or a stored Asset fails to load, THEN THE Editor SHALL display a visible error state in place of that artwork identifying the missing Asset by its role and name, keep the other elements of the affected Panel displayed and editable, and keep the Asset reference in the Project unchanged.

### Requirement 30: Reserved Suggestion Interface (Out of Release)

**User Story:** As the developer, I want a reserved interface for future AI suggestions, so that AI can be added later without changing the document model.

#### Acceptance Criteria

1. THE Domain_Engine SHALL define a typed Suggestion_Interface in which each suggestion contains a base Document_Revision, one or more referenced Beat IDs, one or more proposed changes, and one explanation per proposed change, where each proposed change is exactly one of: Beat split, Framing change, expression change, spacing change, or dialogue change.
2. THE Domain_Engine SHALL define the Suggestion_Interface using only existing Project document types (Beat, Script_Line, Panel, Character_Instance, Bubble, Framing, and Look), so that the Project schema has no fields added for AI suggestions.
3. THE PanelCraft release SHALL display no AI suggestion control in any view, including the Editor, Reader_Preview, Project_Library, and Onboarding, and SHALL include no simulated or placeholder AI controls.
4. THE PanelCraft release SHALL send no network requests to an AI provider or suggestion server during any user action, including authoring, autosave, import, and export.
5. WHERE the AI suggestion extension is enabled, WHEN a suggestion is received, THE Editor SHALL present each proposed change as a before-and-after proposal showing the current value, the proposed value, and the explanation, with separate controls to approve or dismiss the suggestion, and SHALL leave the Project and its Document_Revision unchanged until the author approves.
6. WHERE the AI suggestion extension is enabled, WHEN the author approves a suggestion, THE Domain_Engine SHALL apply all of its proposed changes through Commands as one Transaction that advances the Document_Revision by one and that the Undo_Manager reverts with a single undo.
7. WHERE the AI suggestion extension is enabled, WHEN the author dismisses a suggestion, THE PanelCraft SHALL discard the suggestion and leave the Project and its Document_Revision unchanged.
8. WHERE the AI suggestion extension is enabled, IF a suggestion's base Document_Revision differs from the current Document_Revision, or a suggestion references a Beat ID that does not exist in the Project, THEN THE Domain_Engine SHALL reject the whole suggestion without applying any of its proposed changes, AND THE Editor SHALL display a message indicating that the suggestion is stale or invalid.
9. WHERE the AI suggestion extension is enabled, THE PanelCraft SHALL keep AI provider credentials only on a server, so that no credential is present in browser code, browser storage, or a Portable_Project file.
10. WHERE the AI suggestion extension is enabled, WHEN the author requests a suggestion, THE PanelCraft SHALL send only the Beats and Script_Lines the author selected for that request, and SHALL send no Assets, no unselected Beats or Script_Lines, and no other Project content.
11. WHERE the AI suggestion extension is enabled, IF a suggestion request is rejected, times out, or fails, THEN THE PanelCraft SHALL leave the Project and its Document_Revision unchanged AND THE Editor SHALL display a message indicating that no suggestion was received.

### Requirement 31: Responsiveness Target

**User Story:** As an author, I want edits to show up immediately, so that the tool feels direct.

#### Acceptance Criteria

1. WHILE a six-Panel Project is open in the Editor in desktop Chrome or Edge at a viewport width of at least 1024 pixels, WHEN the author inserts or deletes a character in a dialogue Script_Line in the Script_Editor, THE Editor SHALL display the updated text, re-measured into lines by the Layout_Engine, in the Bubble that references that Script_Line in the selected-panel view within 100 ms, measured from the browser input event to the first rendered frame that shows the change.
2. WHILE a six-Panel Project is open in the Editor in desktop Chrome or Edge at a viewport width of at least 1024 pixels, WHEN the author changes the expression of a Character_Instance, THE Editor SHALL display that Character_Instance with the new expression in the selected-panel view within 100 ms, measured from the browser input event to the first rendered frame that shows the change.
3. WHILE the Save_Status is Saving, WHEN the author makes an edit described in criterion 1 or criterion 2, THE Editor SHALL display the update within the same 100 ms limit, without waiting for the Autosave_Service write to finish.
4. WHEN the author types in a dialogue Script_Line, THE Editor SHALL display each inserted or deleted character within the 100 ms limit of criterion 1, before the Typing_Group_Interval elapses and before the typing group is committed as a Transaction.
5. THE PanelCraft release SHALL record measured dialogue and expression update times on the demonstration machine as reported results; the 100 ms value is a target, not a guaranteed benchmark.

### Requirement 32: Release Gates

**User Story:** As the developer, I want explicit release gates, so that I know when the initial release is complete.

#### Acceptance Criteria

1. WHEN a first-time user, in desktop Chrome or Edge with an editor viewport width of at least 1024 pixels and no stored PanelCraft data, follows only the Onboarding and on-screen labels with no other instructions or help, THE PanelCraft SHALL let the user complete this sequence: load the demonstration sample from the Project_Library, edit the text of one dialogue Script_Line, see the Save_Status show Saved locally, reload the browser tab and reopen the Project from the Project_Library with the edit present, and download both a Portable_Project and a vertical PNG export.
2. WHEN a scene-wide outfit change is applied from a Change_Preview, THE Domain_Engine SHALL leave every Override on every Character_Instance, Bubble, and Panel equal to its value before the change, and SHALL leave every Project field other than the targeted Character's scene default look and the Document_Revision equal to its value before the change.
3. WHEN the author undoes a committed Transaction produced by any supported Command, THE Undo_Manager SHALL restore the Project to a state equal to the state before that Transaction in every field except the Document_Revision, which SHALL advance.
4. WHEN the author redoes an undone Transaction, THE Undo_Manager SHALL restore the Project to a state equal to the state after the original Transaction in every field except the Document_Revision, which SHALL advance.
5. WHEN a valid Portable_Project is opened in a browser profile with no stored PanelCraft data, THE Archive_Importer SHALL open the Project with a resolved Scene equivalent to the exported Project and with every referenced Asset present, displayed, and byte-identical to the exported Asset.
6. WHEN the Image_Exporter renders a Project with 1 to 24 Panels, including the demonstration sample, THE Image_Exporter SHALL include the full text of every dialogue Script_Line, with every glyph drawn entirely inside its Bubble and inside its Panel's clipping rectangle.
7. THE Continuity_Engine SHALL derive every Continuity_Issue shown in the demonstration from stored Project facts.
8. THE PanelCraft SHALL complete the workflows in criteria 1 through 6 with no AI provider configured and no network request to an AI service.
9. IF any of criteria 1 through 8 fails during release verification, THEN THE PanelCraft release SHALL be recorded as incomplete, with the failing criterion identified.
