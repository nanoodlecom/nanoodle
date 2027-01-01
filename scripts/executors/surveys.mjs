import { createHash } from "node:crypto";

// The provider must reject this request before Face Rig generates any poses.
export const faceRequest = "media/face#fit-request";

// Independently specify the text and layout sent by Animated, Face Rig and Skeleton.
// Native system fonts vary between machines, even with the same browser.
export const surveys = {
  [faceRequest]: {
    request: 0, width: 720, height: 784, background: "#171d36", font: "bold 16px system-ui", quality: 0.93,
    captions: [["+Z", 0, 0], ["+X", 360, 0], ["-Z", 0, 392], ["-X", 360, 392]],
    x: 10, y: 22, labelWidth: 56, labelHeight: 28,
  },
  "media/animated#build-and-bow": {
    request: 1, width: 774, height: 284, background: "#3a4152", font: "14px sans-serif", quality: 0.86,
    captions: [["Front, side, back", 0, 0]],
    x: 8, y: 20, labelWidth: 160, labelHeight: 25,
  },
  "media/humanoid#fit-below-the-collar": {
    request: 0, width: 1248, height: 346, background: "#17252e", font: "bold 16px sans-serif", quality: 0.91,
    captions: [["+Z", 0, 0], ["+X", 312, 0], ["-Z", 624, 0], ["-X", 936, 0]],
    x: 14, y: 23, labelWidth: 56, labelHeight: 28, color: "#f7fafb",
    // The standing fixture is taller than it is wide. Each 312 px view
    // spans 113% of its height under a 34 px caption.
    ruler: Array.from({ length: 11 }, (_, i) => [String(i * 10), 34 + 312 * (0.5 + (0.5 - i / 10) / 1.13)]),
  },
};

// Run on the blank local page before the editor loads.
export function renderLabels(layouts) {
  return Object.fromEntries(Object.entries(layouts).map(([id, layout]) => {
    const canvas = document.createElement("canvas");
    canvas.width = layout.width;
    canvas.height = layout.height;
    const pen = canvas.getContext("2d");
    pen.fillStyle = layout.background;
    pen.fillRect(0, 0, canvas.width, canvas.height);
    pen.font = layout.font;
    pen.fillStyle = layout.color ?? "#fff";
    for (const [text, left, top] of layout.captions) pen.fillText(text, left + layout.x, top + layout.y);
    if (layout.ruler) {
      // Only the narrow margin behind the digits is compared. Use a
      // gradient to approximate the 48 steps of the rendered sky.
      const sky = pen.createLinearGradient(0, 34, 0, canvas.height);
      sky.addColorStop(0, "#e5edf1");
      sky.addColorStop(1, "#b8c6d2");
      pen.font = "12px sans-serif";
      for (const [, left] of layout.captions) {
        pen.fillStyle = sky;
        pen.fillRect(left + 2, 34, 310, 312);
        pen.fillStyle = layout.background;
        for (const [text, y] of layout.ruler) pen.fillText(text, left + 6, y + 4);
      }
    }
    return [id, canvas.toDataURL("image/jpeg", layout.quality)];
  }));
}

export function surveySignature(layout, { width, height, data }, labels, check) {
  check("dimensions", { width: layout.width, height: layout.height }, { width, height });
  if (width !== layout.width || height !== layout.height) return { width, height };
  const pixels = Buffer.from(data);
  for (const [text, left, top] of layout.captions) {
    let ink = 0, error = 0;
    for (let y = top; y < top + layout.labelHeight; y++) {
      for (let x = left; x < left + layout.labelWidth; x++) {
        const p = 4 * (y * width + x);
        if (labels[p] > 160) ink++;
        for (let c = p; c < p + 3; c++) error = Math.max(error, Math.abs(pixels[c] - labels[c]));
      }
    }
    // Small differences from compressing the adjoining image are normal.
    // Compare the caption locally, then mask its JPEG blocks and chroma fringe.
    check("label." + text, true, ink > 0 && error <= 24);
    for (let y = Math.max(0, top - 1); y < top + 33; y++) {
      pixels.fill(0, 4 * (y * width + Math.max(0, left - 1)), 4 * (y * width + left + layout.labelWidth + 1));
    }
    if (layout.ruler) {
      const start = Math.max(0, Math.floor(left / 16) * 16 - 1);
      for (const [mark, y] of layout.ruler) {
        let ink = 0, error = 0;
        for (let row = Math.floor(y) - 7; row <= y + 7; row++) {
          for (let col = left + 4; col < left + 28; col++) {
            const p = 4 * (row * width + col);
            if (labels[p] < 105) ink++;
            for (let c = p; c < p + 3; c++) error = Math.max(error, Math.abs(data[c] - labels[c]));
          }
        }
        check("ruler." + text + "." + mark, true, ink > 0 && error <= 24);
        // Reserve eight pixels per digit at 12px, plus the left inset.
        // Mask just the affected 16px JPEG blocks and one chroma pixel
        // on either side so shorter marks leave the grid visible.
        const end = Math.ceil((left + 8 + 8 * mark.length) / 16) * 16 + 1;
        for (let row = Math.floor((y - 8) / 16) * 16 - 1; row <= Math.ceil((y + 7) / 16) * 16; row++) {
          pixels.fill(0, 4 * (row * width + start), 4 * (row * width + end));
        }
      }
    }
  }
  return { mime: "image/jpeg", width, height, rgba: createHash("sha256").update(pixels).digest("hex") };
}

// Wait until raw JPEG hashes have been compared across CLIs and flag replays.
// Only replace the hash in the persisted trace that must work on another host.
export async function verifySurveys(result, traces, labels, decode, compare) {
  for (const [id, layout] of Object.entries(surveys)) {
    if (!traces[id]) continue;
    const { results } = result.cases.find(c => c.id === id);
    const first = result.commands.find(c => results[c.name]?.status === "pass");
    const check = (key, a, b) => compare(id + "." + key, a, b);
    const image = obj => obj.requests[layout.request]?.body?.messages?.[1]?.content?.[1]?.image_url;
    const raw = image(results[first.name].detail)?.url;
    const jpeg = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(raw || "");
    if (!jpeg?.[1].startsWith("/9j/")) {
      check("jpeg", "image/jpeg", "missing or invalid JPEG");
      continue;
    }
    let sheet;
    try {
      sheet = await decode(Buffer.from(jpeg[1], "base64"));
    } catch (error) {
      check("jpeg", "decodable", error.message);
      continue;
    }
    const expected = await decode(Buffer.from(labels[id].split(",")[1], "base64"));
    image(traces[id]).url = surveySignature(layout, sheet, expected.data, check);
  }
}
