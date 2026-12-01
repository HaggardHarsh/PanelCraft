# Open artwork catalog

PanelCraft ships a starter catalog of human-made artwork that creators can insert into any comic. It is published in `public/catalog/` (manifest, thumbnails, art) and fetched on demand; packs can be downloaded for offline use from the catalog dialog.

## Rules for inclusion

- Licence: CC0 1.0, CC BY 3.0, CC BY 4.0 or verified public domain, stated for the asset itself. BY-SA, NC, ND, GPL, OGA-BY-only and stock licences are rejected, because source art travels inside editable projects.
- Human authorship: published before August 2022, a documented history of earlier hand-made work, editable sources (PSD, SVG, KRA, ORA), or historical artwork. Anything described as AI-generated is rejected.
- Every source records its creator, original page, how the files were retrieved, the licence and its URL, the publication date, the authorship evidence and the SHA-256 of every creator file (`catalog/sources.json`). Rejections and reasons are kept in `catalog/sources.json` and `catalog/candidates.json`.
- PanelCraft's own generated demo art (`src/assets/art/`) is not part of this catalog.

## Contents (manifest 2026.12.01-1)

69 entries from 23 sources: 16 background, 5 character, 8 creature, 16 effect, 12 lettering, 10 prop, 2 texture. Character and creature kits count once, however many poses and expressions they include; single-pose art is marked. Props carry grip anchors; effects and lettering insert as separate transparent layers.

| Source | Creator | Licence | Published | Entries |
|---|---|---|---|---|
| ambientCG Paper001–Paper004 | Lennart Demes (ambientCG) | CC0-1.0 | 2018-01-20 | 2 |
| game-icons.net icons by Delapouite (2 SVGs) | Delapouite | CC-BY-3.0 | 2019-03-03 | 1 |
| game-icons.net icons by Lorc (35 SVGs) | Lorc | CC-BY-3.0 | 2019-03-03 | 13 |
| game-icons.net icons by Skoll (2 SVGs) | Skoll | CC-BY-3.0 | 2019-03-03 | 1 |
| The Fifty-three Stations of the Tōkaidō (Hoeidō edition), Me | Utagawa Hiroshige (1797–1858); images by | CC0-1.0 | 1833 | 3 |
| Ancient Armory | 2D Historical Weapons | JoeRaig | CC0-1.0 | 2023-06-26 | 10 |
| Anime school background | Homunculus | CC-BY-3.0 | 2013-10-16 | 1 |
| Classroom 002 | Midnight68 | CC0-1.0 | 2022-10-06 | 4 |
| Codel Visual Novel Sprite | LisadiKaprio | CC-BY-4.0 | 2019-10-05 | 1 |
| Comic explosion (Kaboom) | Lucas Beyer (OGA user Pompei2) | CC-BY-3.0 | 2013-11-30 | 1 |
| Comic speech balloons | Rawdanitsu | CC0-1.0 | 2013-12-17 | 10 |
| Dragon Portrait | MetaShinryu | CC-BY-3.0 | 2014-07-20 | 1 |
| Hallway (day+night) Background for visual novels | LisadiKaprio | CC-BY-4.0 | 2020-09-13 | 2 |
| Kuudere VIsual novel Sprite | LisadiKaprio | CC-BY-4.0 | 2020-09-13 | 1 |
| Manga-style background | Kutejnikov (Pavel Kutejnikov) | CC0-1.0 | 2023-05-15 | 1 |
| Interior01 | Midnight68 | CC0-1.0 | 2011-06-15 | 1 |
| Monster pack | Ironthunder | CC-BY-4.0 | 2019-09-11 | 4 |
| Oil painting landscapes | JAP | CC0-1.0 | 2011-01-23 | 3 |
| Visual Novel Background: Auditorium | frances | CC-BY-3.0 | 2020-05-21 | 1 |
| VN Characters | Cabbit | CC0-1.0 | 2017-11-19 | 3 |
| Watercolour Monster Pack by Robin Gibson | Robin Gibson (metalsnail); uploaded by S | CC-BY-4.0 | 2019-03-29 | 3 |
| Speech balloons (Conjunto de diferentes bocadillos de texto  | culturalibre | CC0-1.0 | 2021-07-21 | 1 |
| Speech and Thought Bubbles with Punctuation | KimAbbottDesign | CC0-1.0 | 2018-03-31 | 1 |

## In the editor

- **Write:** Scene backdrop opens the catalog on backgrounds. **Draw:** Insert → Open artwork catalog. Search and filter by category, pack, genre, style and colour or monochrome; save favorites.
- Inserting copies the art and its licence record (creator, source, licence, attribution text, changes) into the comic, so it survives catalog updates and `.panelcraft` export.
- **Publish:** the Artwork credits box lists the sources used in the chapter, with Copy credits and Download credits.txt. Exports of chapters that use CC BY art also save a `-CREDITS.txt` file, and project archives include `CREDITS.txt`.

## Rebuilding

The raw creator files live in `catalog/raw/` locally (not in git). `python3 scripts/build_starter_catalog.py` rebuilds `public/catalog/` deterministically, and `python3 scripts/check_catalog.py` checks provenance, licences, duplicates, file hashes, transparency, anchors and previews.
