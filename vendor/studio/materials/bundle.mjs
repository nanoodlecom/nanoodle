// PNG is already compressed. A small ZIP in STORE mode avoids another
// dependency and gives artists a single download for a matched map set.
import { pixels } from "./maps.mjs";

const utf8 = text => new TextEncoder().encode(text);
const table = Uint32Array.from({ length:256 }, (_, x) => {
  for (let j = 0; j < 8; j++) x = (x >>> 1) ^ (x & 1 ? 0xedb88320 : 0);
  return x;
});
function crc32(bytes) {
  let value = -1;
  for (const byte of bytes) value = table[(value ^ byte) & 255] ^ (value >>> 8);
  return ~value >>> 0;
}

export function pack(files) {
  const parts = [], directory = [];
  let offset = 0, length = 0;
  for (const [key, bytes] of files) {
    const name = utf8(key);
    const common = new DataView(new ArrayBuffer(26));
    common.setUint16(0,20,true); // ZIP 2.0
    common.setUint16(8,33,true); // 1980-01-01, the first valid DOS date
    common.setUint32(10,crc32(bytes),true);
    common.setUint32(14,bytes.length,true);
    common.setUint32(18,bytes.length,true);
    common.setUint16(22,name.length,true);
    const tail = new DataView(new ArrayBuffer(14));
    tail.setUint32(10,offset,true);
    parts.push(new Uint8Array([80,75,3,4]), common, name, bytes);
    directory.push(new Uint8Array([80,75,1,2,20,0]), common, tail, name);
    offset += 30 + name.length + bytes.length;
    length += 46 + name.length;
  }
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0,0x06054b50,true);
  end.setUint16(8,files.length,true);
  end.setUint16(10,files.length,true);
  end.setUint32(12,length,true);
  end.setUint32(16,offset,true);
  return new Blob([...parts, ...directory, end], { type:"application/zip" });
}

async function encoded(canvas, image) {
  canvas.getContext("2d").putImageData(image, 0, 0);
  const blob = await new Promise(resolve => canvas.toBlob(resolve, "image/png"));
  return new Uint8Array(await blob.arrayBuffer());
}

export async function mapZip({ maps, source, settings, rooms }) {
  const { width, height, finish } = maps;
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const files = [["base-color.png", await encoded(canvas, source)]];
  for (const [view, file] of [["normal", "normal-gl.png"], ["roughness", "roughness.png"], ["lit", "lit.png"]]) {
    const image = new ImageData(pixels(maps, view, settings, rooms), width, height);
    files.push([file, await encoded(canvas, image)]);
  }
  const manifest = {
    version:1, generator:"Nanoodle Image studio", width, height, finish, settings,
    weightsSHA256:maps.weightsSHA256, base:"base-color.png", preview:"lit.png",
    maps: {
      "normal-gl.png":"Tangent space OpenGL normals, +Y green, linear data",
      "roughness.png":"Linear scalar roughness, black smooth to white rough, repeated in RGB"
    },
    notes:"These maps are estimates from color. The preview uses the edited maps under a single light.",
    training:"Paired CC0 surfaces from Poly Haven (https://polyhaven.com/) and ambientCG (https://ambientcg.com/)."
  };
  const room = rooms?.presets.find(r => r.id === settings.room);
  if (room) {
    const { id, name, author, url, sha256, fill } = room;
    manifest.room = { id, name, author, url, sourceSHA256:sha256, provider:"Poly Haven", license:"CC0-1.0",
      responseVersion:1, horizontalOppositeFill:fill };
    manifest.notes = "Maps estimated from color. The lit preview blends a measured environment with the single light. " +
      "Azimuth, elevation and roll use degrees. Mix ranges from zero to one. Exposure uses stops.";
  }
  files.push(["maps.json", utf8(JSON.stringify(manifest, null, 2) + "\n")]);
  return pack(files);
}
