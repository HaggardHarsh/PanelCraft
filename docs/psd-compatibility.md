# PSD compatibility matrix

PanelCraft writes and reads **8-bit RGB** PSD files through an isolated adapter (`src/interchange/psd.ts`, built on [ag-psd](https://github.com/Agamnentzar/ag-psd)). The `.panelcraft` archive remains the authoritative, fully editable format. PSD is for interchange with other painting tools.

## How this was verified

`e2e/psd.spec.ts` builds a panel containing a group, a multiply layer at 60% opacity with a raster mask, a clipped layer, a hidden layer, characters, a prop and lettering. It exports the panel as PSD and opens the file in an **independent reader, [psd-tools](https://github.com/psd-tools/psd-tools) 1.27.0 (Python)**. It then checks the layer tree and properties and re-imports the PSD into PanelCraft. The last run's reader output is saved as `psd-reader.json` in the test output folder.

## Export (panel or print page; many pages as ZIP)

| Feature | Result in psd-tools 1.27 | Notes |
|---|---|---|
| Colour mode / depth | ✔ RGB, 8 bits | Always RGB 8-bit. |
| Canvas size | ✔ matches native raster (e.g. 1600 × 1200) | Panel: `800 × density` wide. Page: trim + bleed at the layout's PPI. |
| Pixel layers | ✔ | One raster layer per PanelCraft layer. |
| Groups and order | ✔ nesting and order preserved | |
| Visibility | ✔ hidden layers stay hidden | |
| Opacity | ✔ (60% → 153/255) | |
| Blend modes | ✔ multiply verified; all 16 PanelCraft modes map to PSD keys | |
| Clipping | ✔ clipping flag preserved | |
| Raster masks | ✔ layer mask present | Exported as a full-canvas greyscale mask. |
| Characters, props, lettering, shapes, images | ✔ as **named raster layers** | They stay editable in `.panelcraft` only. |
| Layer effects (stroke, shadow, blur) | Baked into pixels | Listed in the export preflight. |
| Adjustment layers | Not exported as layers | Their result is in the embedded composite only. Listed in the preflight. |
| Embedded composite | ✔ | |
| Empty layers (e.g. a hidden prop) | Omitted | Nothing visible is lost. |

## Import

| Feature | Behaviour |
|---|---|
| 8-bit RGB pixel layers, groups, order, visibility, opacity, blend modes, clipping, raster masks | Imported into a new panel as a group of paint layers, scaled to the panel's raster width. |
| Text layers, smart objects | Imported as their rendered pixels; the preflight lists each one. |
| Layer effects | Not imported; the preflight warns that their look is lost. |
| Visible adjustment layers | **Rejected**, because importing would silently drop their effect. Merge or rasterize first. |
| Visible layers without pixel data | **Rejected**, for the same reason. Save the PSD with "Maximize compatibility". |
| CMYK, Lab, greyscale, indexed, 16/32-bit | **Rejected**, with the reason shown. |
| Size limits | 200 MiB file, 256 MiB decoded bitmap memory (checked from the header before decoding pixels). |

## Not yet verified

- Opening exported files in Adobe Photoshop, Krita or Clip Studio Paint. psd-tools is the only independent reader this build was checked with.
- Vector masks and blend-if ranges (not produced on export; ignored on import).
