# Image studio

Open **Studio** on an Image input that already holds a picture, or on an image result. Upload a photo, draw a tile with **Texture**, or run **Lettering**. Lettering opens straight into drawing on the picture. A material from the Texture maker shelf opens with an editable material hint when one is available.

Each tool works locally. Opening a studio tool requests its code and weights from this site. Inference needs no key, account or model API. A linked picture must already be open and readable by the browser. An image result at a remote address must allow cross-origin reads.

## Try it

From the repository root run `node scripts/studio-preview.mjs 8463`. These links open ordinary editor workflows on the local preview host.

- [Brick and lettering](http://localhost:8463/studio) connects Red brick to Lettering. Select **Run** to make the lettering or open **Studio** on the brick.
- [Daybreak](http://localhost:8463/draw-on) opens a stationery design with 14 pen and pencil marks. Select **Animate marks** on the right card, then **Play preview**.
- [Mark a detail](http://localhost:8463/draw-on) uses the same Daybreak design. Select **Mark up** on the right card. Drag around the sun, type a note and choose **Preview**.
- [Draw from scratch](http://localhost:8463/draw) opens a blank Video input. Choose **Draw-on** and try **Sunrise** or **Blank page**.

### Lighting

1. Open **Studio** on the brick. The model estimates tangent normals and roughness from the colors. Drag across the image to move the light, or adjust the direction and height sliders.
2. Try **Stronger relief** and a named finish such as **Bricks037**. The finish changes the inferred maps. The depth and roughness sliders then edit them without another inference.
3. Choose **Lit**, **Normal** or **Roughness** to inspect and save a single PNG. **Original** shows the input at the working resolution. **Save map set (.zip)** includes the aligned base color, normal, roughness, lit preview and a JSON record with settings, finish and model hash.
4. **Add both maps** places two separate Image input cards together. One Undo removes both. **Add image card** places the current view only. To put an edited texture into lettering, wire the lit image to the Lettering card’s material or background input.

Use OpenGL tangent normals with green pointing up. Read both normal and roughness files as linear data. The roughness value repeats in all RGB channels, from smooth black to rough white. Base color and lit images retain the source alpha. Fully transparent pixels get flat normals and white roughness. Images are scaled down to fit the selected 256 or 512 pixel limit. Small inputs keep their original resolution. Periodic padding meets the model stride and is cropped from all outputs.

Both models learned from published, co-registered material maps on 570 training surfaces. The 271 named finishes have usable training information for both maps. Color alone cannot determine a physical surface. The default favors lower directional error. On 54 independently reserved surfaces, **Stronger relief** brought mean tilt closer to the reference (7.37° compared with 7.54°, versus 2.12° for Subtle). Its mean normal error increased from 7.80° to 10.50°. A strong gain adjustment also performed competitively. Use stronger relief as an artistic option, particularly on an evenly lit repeating tile.

### Measured environments

The **Environment** menu in Lighting and Camera offers 18 measured [Poly Haven](https://polyhaven.com/) panoramas in addition to the original light. Try **De Balie** for an amber interior, **Hamburg Canal** for cool skylight, **Hochsal Field** for direct sun or **Rostock Arches** for soft fill. The percentage compares the two sides of a rotating vertical patch. The small strip shows its measured color and brightness around the horizon, centered on its brightest heading.

The preview uses the whole sphere of light. Light direction and height aim the strongest measured diffuse direction. **Room rotation** turns the rest of the environment around it. **Room mix** blends with the previous single light or product studio. **Exposure** adjusts the displayed intensity in stops. Select a different room without recomputing the maps or changing the camera path. **Save map set (.zip)** records the settings, source URL and HDR digest. Edits to lighting leave the normal and roughness files intact.

Each small table in `lightrooms/rooms.json` encodes diffuse light and three filtered reflections from one 1K linear HDR panorama. The directional response uses a 4% dielectric share and approximate gamma of two. In the product shot the print, sides and top sample the room in fixed world directions. The reflection follows the camera. Contact shadows and background gradients are still drawn by the scene. The preview cannot restore clipped illumination or remove light already in the source.

The 193,235-byte lighting pack works entirely from local measurements. There is no learned lighting model. Compared with direct 1K integration on six scenes reserved for an accuracy check, the compact sampler averaged 0.00447 absolute error in peak-normalized linear diffuse RGB over 128 sphere directions. This measures compression accuracy. The presets represent those specific places. [Lighting credits](lightrooms/CREDITS.md) lists every source and author.

### Poster

Type a headline and an optional caption. **Next layout** samples new placements. The square comes from the composition model. Portrait, story and wide formats use a second model that reformats the square proposal. The editor checks glyph widths and spacing, then offers editable paper, title and caption colors. **Try new inks** samples a pair with a contrast check and a high-contrast fallback. Review the final placement and colors, especially after manual adjustments.

- **Move** lets you drag the picture or text. **Reset positions** returns them to the proposed positions.
- **Pencil line** draws between two endpoints. The pencil model predicts a centerline, spread and visible pigment. It also shapes the headline underline.
- **Pen** uses a pressure model with the actual speed and shape of your stroke. Lift to see the finished width. The local backup keeps the resulting shape and width information and discards the original timing samples. Up to 48 freehand strokes can be edited as a group or undone from the end.
- **Picture only** lets you annotate the original without typesetting. It retains the input shape up to 1440 pixels on the longer side.

### Mark up

Paste a screenshot onto the editor canvas, open a loaded Image input or choose one thumbnail on an image result. Select **Mark up**. Tap a detail for an arrow or drag around an area. Drag a number to reposition its label. Drag the target itself to move it. **Reset label** restores automatic placement. Select a number to edit its note or remove the mark. Use up to six marks.

- **For a person** makes a PNG. An arrow alone keeps the original frame. Add a note for a caption and a close-up from the clean image. **Focus on marks** crops around the annotations. Check the preview for private content before copying or saving. Nearby details can still be visible. **Add image card** keeps the original and adds an editable copy.
- **For a model** turns the same selections into instructions. Describe each change. Mark a similar detail **Keep as is** if it should stay untouched. Check the prompt and **Clean source**. The default sends no guide when you run. For models that accept another reference, turn on **Include the numbered guide as image 2**. Red numbers show changes and green numbers show details to preserve. A guide gives visual hints. Use Inpaint for a brush mask.
- **Copy prompt** puts the instructions on the clipboard. **Add edit draft** appends a clean snapshot, optional guide, Text and Edit cards with their own wires. The clean frame goes to image 1. Review the model and instructions before you run. Adding the draft is local. Running the Edit card or the whole workflow can incur charges. Shared workflows include ordinary Text cards, including these instructions. Upload pixels and the editable mark settings stay out of share links and exported apps.

**Edit marks** checks the source dimensions and decoded pixels, including when two results have the same dimensions. Reopen the original thumbnail if the selection has changed. A local backup can contain only a reduced preview of a large upload. Keep the original file if you move between browsers or clear site storage. On the clean copy or guide, **Edit marks** can make a new draft. It leaves the earlier instructions and wires intact. In the canvas, Enter adds a point in the center, arrow keys nudge it by one pixel and Shift moves ten. Use Delete to remove a point. Press Ctrl+Z or ⌘Z to undo. Add Shift to redo.

The mark positions and extents always come from your selections. Straight leaders and numbered labels use geometry and local contrast. Only **Sketch ink** requests the three DIDI models (968,747 bytes total). They draw the connector, tip and loop from observed pen strokes. The renderer falls back to plain lines where the sketch would obscure another mark or leave the frame. Guides always use plain lines. A model may still misunderstand a location or change other details. Inspect its output before using it.

Use a still image on localhost or a secure connection. Mark up accepts up to 8,192 pixels per side and 16,777,216 pixels in total. The editor keeps uploads up to 4,096 pixels on the long edge in the current browser. The browser re-encodes snapshots as PNG. Metadata and color profiles can change.

### Draw-on

1. Select **Draw-on** on an empty Video input, or open **Studio → Draw-on** on a picture. Use **Animate marks** from Poster or on a poster card to carry the original pen widths, pencil texture and underline into the animation. The editor rebuilds the backing without the strokes so each mark appears only once. A flattened image alone has no editable stroke order.
2. Pick an example, draw with **Pen** or choose **Load paths**. The five examples are original centerlines made for the editor. Choose **Move**, then drag a stroke or select its number. Adjust its width or ink, move it **Earlier** or **Later**, or remove it. **Undo** and **Redo** keep up to 20 drawing changes.
3. Press **Play preview** or scrub through the reveal. Colored bars show the strokes in order. Gaps are time spent with the pen up. Compare **Even speed** with **Learned timing** at the same duration. **Next take** resamples the timing while preserving the vertices. **Duration** runs from 0.5 to 12 seconds in quarter seconds.
4. The editor starts with full timing strength, 80% variation and 65% pen lifts. The shorter gaps keep dense marks moving. At four seconds the opening take, 53, gives even the shortest stroke of every example at least one frame. **Model timing** restores full strength, variation and lifts. A zero lift setting removes the pauses. The clock divides the selected duration among the strokes and gaps.
5. **Save MP4** includes the backdrop. The silent H.264 movie runs at 24 fps, with the long edge between 768 and 1440 pixels. **Use video** fills an empty Video input. **Add video card** keeps the source and creates a separate snapshot. Use **Edit draw-on** to reopen a saved clip in the original workflow.

The model learned how quickly people advanced along strokes and how long they paused between them from 324,232 timestamped [Quick, Draw!](https://github.com/googlecreativelab/quickdraw-dataset) sketches comprising 885,969 training strokes. It sees the ordered geometry. It does not infer a person's identity, recover original drawing times from a photograph or generate drawings. A dot receives a short dwell. Single-point marks and long, detailed illustrations are editing conveniences outside the main evaluation. Detailed diagrams can acquire long pauses. Try decreasing **Pen lifts** or extending **Duration** when short strokes pass in a single frame.

#### Exchanging strokes

**Save paths** exports JSON. **Save SVG** exports a script-free animated drawing with the same JSON inside `<metadata id="nanoodle-paths">`. Both exports carry only the strokes and timing, excluding poster text, photos and paper color. Use a viewer that supports SVG animation or reopen either file with **Load paths**. A local workflow backup also keeps the backdrop and the editable card settings.

For plain JSON, provide an ordered array of polylines. A stroke contains one to 1,024 pairs of x and y coordinates. The editor accepts one to 64 strokes. The following example draws a check and a dot.

```json
[
  [[12, 46], [31, 67], [82, 18]],
  [[86, 62]]
]
```

The full `nanoodle-draw-on-v1` sheet stores `paths`, `viewBox`, `styles`, `timing` and `strokes`. A style has a six-digit hex color and a width in drawing units. An optional pen or pencil profile stores a width multiplier and opacity per segment. Each stroke clock has `start`, `end`, `dot` and ordered `keys` of absolute seconds paired with local distance fractions. Recorded keys survive a save and reload, including a comparison with even timing. Changing timing or geometry creates a new clock. Changing only the ink or backdrop preserves the original.

Plain SVG imports support groups, transforms, lines, polylines, polygons, plain rectangles, circles, ellipses and single-contour paths in document order. Split compound paths first. Curves are sampled into straight segments once during import. Use stroke attributes directly. Stylesheets, inline CSS, external references, embedded pictures and scripts are unsupported. A fill becomes an outline. The loader reads coordinates from an inert document and never attaches imported elements to the editor.

### Camera

Open **Studio → Camera** on an image or a new poster card. Choose a box, book or framed print, adjust the backdrop and edge, and set the turn, camera height, starting side and final distance. **Next take** or a take number selects a different learned pace and duration. Use the preview controls to play or scrub. **Save MP4** and **Add video card** use Nanoodle’s existing local H.264 encoder. The movie is silent, at 24 frames per second. Encoding needs a browser with H.264 WebCodecs support.

The clock was fit to camera pose timestamps, independently of the renderer. The studio applies its 12 interval speeds to distance along a designed 3D camera path. The original product geometry, perspective projection, tabletop shadows and lighting are rendered in the browser. No Objectron model or imagery is packaged. Square output is 768 × 768. The landscape and story formats are 1280 × 720 and 720 × 1280. Preview frames use half resolution. Very detailed images or longer shots can produce large files. Use the existing Trim video card to prepare a smaller clip if a later upload needs it.

## Workflows, editing and sharing

Each result is a snapshot on an ordinary input card. Adding one leaves the original picture and wires alone. Connect the new card to any compatible input. Use **Edit lighting**, **Edit poster**, **Edit marks**, **Edit draw-on** or **Edit camera** on that card to change its settings against the current source. Choose **Update card** to keep its wires or add another variant. Drawings started on a blank Video input are self-contained. For a picture-based project, keep the earlier image available on its source card. If it was a generated result, you may need to reopen that result first. Changing the source does not automatically rerender a snapshot.

The editor’s local backup includes the PNG or MP4 and a small versioned `studio` object on the result node. This holds a source node ID, mode and settings. Replacing the media resets the settings. Sharing a workflow and exporting an app use Nanoodle’s existing input privacy rules. The private media, poster text, drawing and editing settings are omitted. A recipient supplies their own input. Standalone apps run the ordinary connected steps, without the studio or its weights. Always keep a local Save file for a project with large inputs.

## Integration and checks

The editor loads `studio.mjs` on demand. A module worker computes the full paired-map model with eight orientations. A small SIMD WebAssembly kernel can be rebuilt from `materials/conv.c` using `materials/build-kernel.sh`. A portable JavaScript implementation is available where SIMD is unavailable. The two kernels give identical map bytes on the test crop. Rendering a different material cancels unfinished work. The worker holds its parameter readers, one scratch space and a bounded result cache for the open tool. Closing it releases the worker.

The study files keep the original float32 values. Material payloads and the optional kernel use base64 inside text files. The other ten model packs use the original portable JSON files. The adapters add browser controls and validation, expose convolution progress, isolate the timing reader for the new camera path and share the pen utilities between drawing and markup. The drawing clock runs from the three unmodified study files in `drawon/`. The editor uses its existing Righteous and Manrope fonts. [Sources, adaptations and reuse](credits.txt) and the [training library notice](ParticleGAN-MIT.txt) accompany the assets. Review permissions before publishing the research-derived packs.

Run `node scripts/check-image-studio.mjs` to verify the nine pinned study outputs, the small transfer fixture from Nanoodle’s generated Red brick tile, both CPU paths, layout bounds, color and stroke variation, camera timing and share privacy. Run `node scripts/check-draw-on.mjs` for the drawn examples, Daybreak profiles, seeded timelines, fractional controls, exact imported clocks and invalid data checks. Other useful checks are `node scripts/check-texture-card.mjs`, `node scripts/check-i18n-coverage.mjs` and `node scripts/check-graph-persistence.mjs`.

Run `node scripts/check-markup.mjs` for the three pinned sketch files, layout and draft checks. Run `node scripts/smoke-markup.mjs` and `node scripts/smoke-image-studio.mjs` with Playwright Core and Chromium available as external development tools. `PLAYWRIGHT_MODULE` may point to Playwright Core’s `index.mjs` and `NANOODLE_CHROMIUM` to an H.264-capable Chromium binary. Set `NANOODLE_SMOKE_ARTIFACTS` to keep screenshots, PNG, ZIP, local workflow backups, MP4s and downloaded standalone apps. Set `NANOODLE_DRAWON_IMPORT_DIR` to a directory with external `draw-on.json` and `draw-on.svg` exports for a two-way compatibility check. Without this setting the smoke test uses its own exports. The test blocks external requests.
