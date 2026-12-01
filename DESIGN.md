---
name: PanelCraft Studio
description: A paper-and-ink workbench for making and reading comics.
colors:
  paper: "#f5f1e9"
  sheet: "#fcf8ef"
  ink: "#23221e"
  muted: "#574f47"
  rule: "#27261f"
  stage: "#bdbdbd"
  primary: "#ae3923"
  primary-hover: "#96301c"
  primary-ink: "#fff"
  focus: "#993218"
  dark-paper: "#201e1c"
  dark-sheet: "#272421"
  dark-ink: "#f4efe8"
  dark-muted: "#c3bcb3"
  dark-rule: "#e8ddcf"
  dark-stage: "#383838"
  dark-primary: "#ff8d71"
  dark-primary-ink: "#31180f"
  dark-focus: "#ffad94"
typography:
  heading:
    fontFamily: "Georgia, serif"
    fontSize: "clamp(32px, 4vw, 54px)"
    fontWeight: 650
    lineHeight: 1.07
    letterSpacing: "-0.04em"
  comic-title:
    fontFamily: "Bangers, sans-serif"
    fontSize: "clamp(37px, 5vw, 72px)"
    fontWeight: 400
    lineHeight: 0.98
  lettering:
    fontFamily: "Comic Neue, sans-serif"
    fontSize: "clamp(15px, 1.5vw, 21px)"
    fontWeight: 700
    lineHeight: 1.1
  body:
    fontFamily: "Inter, system-ui, -apple-system, Segoe UI, Roboto, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.4
rounded:
  project-cover: "3px"
  button: "4px"
spacing:
  spread-gutter: "7px"
  action-gap: "12px"
  shelf-gap: "18px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.primary-ink}"
    rounded: "{rounded.button}"
    height: "30px"
    padding: "0 10px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
---

## Overview

Artists can enter the studio by choosing a panel in a credited comic spread. Its lettering, cropping and gutters introduce the same decisions they will make on their own pages. Visitors can reletter the spread, start from a format, or browse credited artwork. Previous Projects shows the three most recent local comics in compact rows.

## Colors

Warm paper and ink frame the home and project shelf. Vermilion identifies the primary action and the current selection. The drawing stage uses neutral gray in both themes so an artist can judge ink and color against a consistent surround. The theme preference covers the interface while the artwork retains its own colors.

## Typography

Use Georgia for the home heading and format and library titles, Bangers for the small panel numbers, and Comic Neue for dialogue on the spread. Use the interface sans serif for controls, attribution, measurements and other instructions.

## Layout

The home header spans the window. Its controls and the project shelf share a 12–24 px side inset. The three panels of the starter share a baseline and read from left to right. The selected panel widens. On phones the strip sits above its lettering controls. On the desktop drawing surface the tool rail, cast or script, canvas, and layer inspector occupy separate columns. At 1100 px and below, tools and inspectors open on demand. At 680 px and below, they open at the bottom and primary buttons have a minimum height of 44 px.

## Elevation & Depth

A fine rule separates adjacent surfaces on the home screen and in the studio. The page, brush-settings popover and compact drawers use a soft shadow to distinguish them from the drawing stage.

## Shapes

Heavy rectangular frames surround story panels. A bordered rectangle holds the caption. Oval balloons with angled tails distinguish speech. Small corner radii on studio controls keep packed tool rows legible.

## Components

- Give each editable starter panel its own visible action and keyboard focus target. Keep the artist credit beside the spread.
- Show formats with proportionate paper diagrams, panel numbers and units. Keep creator-selected reading order visible in the diagram.
- Let each library thumbnail show its silhouette or scene. The selected result expands into a preview with credit, license, source and placement action.
- Keep the three workspace names visible. On phones, group occasional commands under More and keep Open reader beside the output selector.
