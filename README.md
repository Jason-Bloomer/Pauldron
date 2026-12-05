# Pauldron

**A free, open-source armor fitter for cosplayers and prop makers.**

![Pauldron fitting starter armor to a mannequin](docs/screenshot.png)
Build a mannequin from your body measurements, place armor on it, scale every piece unevenly until it fits, check that you can still move, and export print-ready STLs.

Pauldron is a **standalone desktop app** for Windows, macOS and Linux, with no Node or npm needed to use it. The same app also runs in any modern browser, and as a single offline HTML file. No account, and your files never leave your computer.

> Pauldron is an independent project. It is inspired by the workflow of classic armor scaling tools such as Armorsmith, so it should feel familiar if you have used one, but it shares no code or assets with them and is not affiliated with them.

---

## Features

**Avatar from measurements**
- 27 body measurements (heights, circumferences, lengths) build a smooth, proportioned mannequin in real time.
- Focus a field and the exact place to measure lights up on the mannequin, with a plain-English tip.
- Masc./fem. presets, "scale to my height" for a quick start, save/load avatar files.
- Built-in sanity checks warn when measurements contradict each other.

**Armor placement and fitting**
- Import **STL, OBJ, 3MF, PLY, GLB/glTF**, one file or a whole set at once (drag-and-drop works). Per-file units (mm/cm/m/in) and up axis, with auto-detection.
- "Keep original positions" for sets that were exported pre-aligned.
- Move / rotate / scale gizmo (W/E/R), local/world space, snapping.
- **Non-uniform scaling**: independent X/Y/Z percentages, or type the real size you want ("make it 320 mm wide"). Number fields accept maths (`320*0.95`).
- **Attach to bone**: parts follow the forearm, thigh, head, etc. when you pose or change measurements. "Auto" picks the nearest body part.
- **Linked mirroring**: Ctrl+M makes a mirrored copy for the other side. Edit either one and both stay symmetric.
- **Snug fit**: computes the smallest scale (uniform, girth-only, X or Z) that keeps your padding gap everywhere.

**Checking the fit**
- **Clearance check**: armor that sits inside the body turns red; anything tighter than your padding allowance turns amber.
- **Posing** with range-of-motion presets (sitting, deep squat, lunge, arms overhead, aiming…) catches armor that would pinch or lock up. The mannequin stays grounded on the floor.
- **Measuring tape**: click any two points on the body or armor. The first click on armor also tells you the gap to the body at that point.
- X-ray armor, adjustable mannequin opacity and colour, orthographic front/side/top views.

**Printing**
- **Print bed check**: every part shows whether it fits your bed and roughly how many pieces it must be split into. A bed-sized box can be shown around the part.
- **Starter blanks**: helmet dome, chest and back plates, belt plate, pauldrons, bicep bands, bracers, thigh plates and shin guards, generated to hug *your* mannequin with your padding gap. They are watertight and printable.
- **Test rings**: one click next to any circumference makes a thin printable band, so you can check the fit in minutes before printing a whole helmet.
- **Export**: binary STL in millimetres, Z-up and sitting on the bed, one file per part (zipped) or combined. Includes a CSV **scale sheet** of every part's scale % and final size.
- Export the mannequin itself as an STL (current or rest pose) for use in Blender or a slicer.

**Projects**
- Save/open `.pauldron` projects (measurements, pose, parts and meshes in one file). In the desktop app, double-clicking a `.pauldron` file opens it.
- Undo/redo (120 steps), autosave with restore on next launch.
- mm / cm / inch display.

## Coming from Armorsmith?

| You did this in Armorsmith | In Pauldron |
|---|---|
| Enter avatar measurements | **Avatar** tab (left). Focus a field to see where it is measured. |
| Import a model, place it on the avatar | **Import** (Ctrl+I) or drag files onto the viewport, then **W** to move, **E** to rotate. |
| Right-click → Scale → Non-uniform scale | Select the part, unlock the 🔗 in **Properties → Transform**, type X/Y/Z %. Or press **R** and drag one axis handle. |
| Parent a part to a body part | **Attached to** in Properties, or **Auto**. |
| Mirror for the other side | **Mirror** (Ctrl+M), which stays linked. |
| Pose the avatar to check movement | **Pose** tab presets, plus **Clearance** (C) to colour problems. |
| Export to print | **Export** (Ctrl+E): zip of STLs plus the scale sheet. |

Pauldron does **not** unfold models into papercraft/foam patterns (the Pepakura-style side of Armorsmith Designer). It focuses on fitting and 3D-print export. See the roadmap.

## Quick start

1. Open the app (see *Running it* below).
2. **Avatar tab**: start from a preset, use *Scale to my height…*, then correct the measurements you have. Measure over the clothes you will wear under the armor.
3. **Import** your armor files, or add a starter blank from the **Parts** tab.
4. Move the part onto the body and set **Attached to**.
5. Scale it: drag the scale gizmo, type percentages, or press **Snug fit**.
6. Turn on **Clearance** and try the poses. Fix anything red.
7. **Mirror** left/right parts, then **Export** STLs.

### Keyboard shortcuts

| Key | Action | Key | Action |
|---|---|---|---|
| Q / W / E / R | Select / Move / Rotate / Scale | Ctrl+Z / Ctrl+Y | Undo / Redo |
| M | Measuring tape | Ctrl+D | Duplicate |
| C | Clearance check | Ctrl+M | Linked mirror |
| X | X-ray armor | Delete | Delete part |
| B | Show print volume | Ctrl+S / Ctrl+O | Save / Open project |
| L | Local / world gizmo | Ctrl+I / Ctrl+E | Import / Export |
| Shift+S | Snapping | F / Shift+F | Frame selection / all |
| 1 / 3 / 7 | Front / Left / Top (Ctrl = opposite) | 5 | Perspective ↔ orthographic |
| H | Hide selected | Esc | Deselect / clear measurements |

## Installing

**Desktop app (recommended)**, with nothing else to install:

| System | Download | Notes |
|---|---|---|
| Windows 10/11 | `Pauldron-x.y.z-portable.exe` | Runs straight away, no install. Or use the `-win-x64.exe` installer for a Start-menu entry and `.pauldron` file association. Windows SmartScreen may warn because the app isn't code-signed yet: choose *More info → Run anyway*. |
| macOS (Intel & Apple silicon) | `Pauldron-x.y.z-mac-universal.dmg` | Drag to Applications. The first time, right-click the app → *Open* (not yet notarised). |
| Linux | `Pauldron-x.y.z-linux-x86_64.AppImage` | `chmod +x` it and run. A `.tar.gz` is also built. |

The desktop app has native Save dialogs and opens `.pauldron` projects by double-click. It also keeps its window size and remembers where you last saved.

**No install at all:** open `release/Pauldron.html` in Chrome, Edge, Firefox or Safari. It is one file with everything inlined, and it works offline.

## Building from source (developers)

You only need Node.js to *build* Pauldron, not to use it.

```bash
npm install
npm run dev            # browser dev server with hot reload
npm run desktop        # build and launch the desktop app
npm test               # geometry checks (watertight blanks, circumference accuracy, STL format…)

npm run dist           # desktop packages for the current OS, in release-desktop/
npm run dist:win       # Windows portable exe, installer and zip (installer needs Windows or Wine)
npm run dist:linux     # AppImage + tar.gz
npm run dist:mac       # dmg + zip (must run on macOS)

npm run build          # static website in dist/ (deploy anywhere)
npm run build:single   # one self-contained HTML file in dist-single/
```

GitHub Actions:
- `.github/workflows/desktop.yml` builds Windows, macOS and Linux apps on their own runners. Push a tag like `v0.2.0` and they are attached to a GitHub Release automatically.
- `.github/workflows/pages.yml` publishes the web version to GitHub Pages on every push to `main`.

The desktop shell is deliberately thin (`electron/main.cjs` and `preload.cjs`): it loads the same single-file build as the web version. It adds only native dialogs and file opening, through a small, explicit bridge with context isolation and sandboxing on. The page gets no Node access.

## How it works

- **Mannequin.** Every body segment is a *loft* of superellipse cross-sections whose widths come from your circumferences (Ramanujan's ellipse perimeter, solved numerically for the chest using your chest depth), placed along a skeleton derived from your heights and lengths. Profiles are interpolated with a monotone cubic, so they stay smooth without bulging. Tests check that modelled circumferences match the input within a few percent.
- **Skeleton and posing.** Segments hang off a bone hierarchy (pelvis → torso → neck/head/arms; pelvis → legs). Armor attached to a bone is parented to it, so it follows both poses and measurement changes.
- **Clearance.** The same loft profiles give an analytic, signed "radial distance to skin" for any point, with no mesh collision library needed. That one function powers the clearance colouring, snug fit (a binary search on scale), auto-attach, and the body-hugging blanks.
- **Snug fit** scales about the axis of the nearest limb rather than the part's own centre, so a front plate grows away from the chest instead of sliding into it.
- **Export** bakes each part's transform in the rest pose, converts Y-up to Z-up, drops it onto the bed and writes binary STL. Mirrored parts get their triangle winding flipped so normals stay outward.

```
electron/                desktop shell: window, native dialogs, file associations (Electron)
build-res/               app icons + Windows exe branding hook
src/
  App.js                 application state, undo/redo, import/export, fitting actions
  main.js                menus, toolbar, shortcuts, drag & drop
  core/                  measurements, poses, units, history
  geo/                   lofts, shells, mesh utilities, STL writer
  mannequin/             parametric body + skeleton + measurement guides
  armor/                 piece manager, starter blanks & test rings, clearance/snug fit
  io/                    importers, downloads (browser + sandboxed hosts), storage
  view/                  three.js viewport, measuring tape
  ui/                    panels, dialogs, widgets, icons
tests/run.mjs            headless geometry tests (node)
```

## Roadmap / ideas

Contributions welcome. These are good first big features:

- Plane cutting to split oversized parts for the print bed, with alignment keys.
- Import a 3D body scan as the mannequin (and fit measurements to it).
- Pepakura-style unfolding for foam templates.
- Lattice / taper deformation for parts that need more than X/Y/Z scaling.
- Multi-select and grouping.
- Per-measurement morphs (shoulder slope, posture, bust shape).
- Localisation.

## Contributing

Issues and pull requests are welcome. Please run `npm test` and check the app in the browser before opening a PR. Keep new features usable without an account or network connection.

## License

MIT, see [LICENSE](LICENSE). Use it, fork it, ship it with your armor files.
