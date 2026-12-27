# Image studio

Open **Studio** on an Image input that already holds a picture, or on an image result. Upload a photo, draw a tile with **Texture**, or run **Lettering**. Lettering opens straight into drawing on the picture. A material from the Texture maker shelf opens with an editable material hint when one is available.

Each tool works locally. Opening a studio tool requests its code and weights from this site. Inference needs no key, account or model API. A linked picture must already be open and readable by the browser. An image result at a remote address must allow cross-origin reads.

## Try it

From the repository root run `node scripts/studio-preview.mjs 8463`. Open [the local example](http://localhost:8463/studio). The preview host redirects to a normal editor workflow with a Red brick recipe wired to Lettering. **Run** makes the lettering on this device. It is also fine to work directly from the brick.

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

### Camera

Open **Studio → Camera** on an image or a new poster card. Choose a box, book or framed print, adjust the backdrop and edge, and set the turn, camera height, starting side and final distance. **Next take** or a take number selects a different learned pace and duration. Use the preview controls to play or scrub. **Save MP4** and **Add video card** use Nanoodle’s existing local H.264 encoder. The movie is silent, at 24 frames per second. Encoding needs a browser with H.264 WebCodecs support.

The clock was fit to camera pose timestamps, independently of the renderer. The studio applies its 12 interval speeds to distance along a designed 3D camera path. The original product geometry, perspective projection, tabletop shadows and lighting are rendered in the browser. No Objectron model or imagery is packaged. Square output is 768 × 768. The landscape and story formats are 1280 × 720 and 720 × 1280. Preview frames use half resolution. Very detailed images or longer shots can produce large files. Use the existing Trim video card to prepare a smaller clip if a later upload needs it.

## Workflows, editing and sharing

Each result is a snapshot on an ordinary input card. Adding one leaves the original picture and wires alone. Connect the new card to any compatible input. Use **Edit lighting**, **Edit poster** or **Edit camera** on that card to change its settings against the current source. Choose **Update card** to keep its wires or add another variant. The earlier image must still be available on its source card. If it was a generated result, you may need to reopen that result first. Changing the source does not automatically rerender a snapshot.

The editor’s local backup includes the PNG or MP4 and a small versioned `studio` object on the result node. This holds a source node ID, mode and settings. Replacing the media resets the settings. Sharing a workflow and exporting an app use Nanoodle’s existing input privacy rules. The private media, poster text, drawing and editing settings are omitted. A recipient supplies their own input. Standalone apps run the ordinary connected steps, without the studio or its weights. Always keep a local Save file for a project with large inputs.

## Integration and checks

The editor loads `studio.mjs` on demand. A module worker computes the full paired-map model with eight orientations. A small SIMD WebAssembly kernel can be rebuilt from `materials/conv.c` using `materials/build-kernel.sh`. A portable JavaScript implementation is available where SIMD is unavailable. The two kernels give identical map bytes on the test crop. Rendering a different material cancels unfinished work. The worker holds its parameter readers, one scratch space and a bounded result cache for the open tool. Closing it releases the worker.

The study files keep the original float32 values. Material payloads and the optional kernel use base64 inside text files. The other six model packs are the original portable JSON files. The layout, ink, gesture and material readers come from their corresponding ParticleGAN studies. The adapters add browser controls and validation, expose convolution progress, isolate the timing reader for the new camera path and retain only the self-contained pen utilities. The editor uses its existing Righteous and Manrope fonts. [Sources, adaptations and reuse](credits.txt) and the [training library notice](ParticleGAN-MIT.txt) accompany the assets. Review permissions before publishing the research-derived packs.

Use Node for `node scripts/check-image-studio.mjs`. It verifies the eight pinned study outputs and the small transfer fixture from Nanoodle’s generated Red brick tile, both CPU paths, layout bounds, color and stroke variation, camera timing and share privacy. Other useful checks are `node scripts/check-texture-card.mjs`, `node scripts/check-i18n-coverage.mjs` and `node scripts/check-graph-persistence.mjs`.

Run `node scripts/smoke-image-studio.mjs` with Playwright Core and Chromium available as external development tools. `PLAYWRIGHT_MODULE` may point to Playwright Core’s `index.mjs` and `NANOODLE_CHROMIUM` to an H.264-capable Chromium binary. Set `NANOODLE_SMOKE_ARTIFACTS` to keep screenshots, PNG, ZIP, local workflow backup, MP4 and downloaded standalone app. The smoke test blocks external requests.
