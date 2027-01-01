// The same practice material accompanies a brief in the gallery and its guide.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { galleryFilename } from './workflow-download.mjs';
import { imageDimensions } from './image-dimensions.mjs';

export function briefFiles(brief, { root, local, esc, prefix = '' }) {
  const links = [];
  let preview = '';
  for (const item of brief.art.filter(o => o.kind === 'file')) {
    const path = local(item.src);
    const src = prefix + path;
    if (item.open) {
      const href = 'https://nanoodle.com/#g=' + gzipSync(readFileSync(join(root, path))).toString('base64url');
      links.unshift(`<a class="button secondary" href="${href}">${esc(item.open)} ↗</a>`);
    }
    if (item.preview === 'strip') {
      preview = `<img class="brief-strip" src="${src}" alt="${esc(item.alt)}" ${imageDimensions(join(root, path))} loading="lazy">`;
    }
    const mark = item.preview === 'icon' ? `<img src="${src}" alt="" ${imageDimensions(join(root, path))} loading="lazy">` : '';
    links.push(`<a class="button secondary" href="${src}" download${item.open ? `="${galleryFilename(item.src)}"` : ''}>${mark}${esc(item.label)} <span aria-hidden="true">↓</span></a>`);
  }
  return links.length ? `${preview}<div class="actions cta brief-files">${links.join('')}</div>` : '';
}
