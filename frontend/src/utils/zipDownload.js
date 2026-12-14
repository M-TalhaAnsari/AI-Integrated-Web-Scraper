import { api } from '../services/api.js';

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[i] = c >>> 0;
  }
  return t;
})();

function crc32(bytes) {
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function buildZipBlob(files) {
  const enc = new TextEncoder();
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const { name, data } of files) {
    const nameBytes = enc.encode(name);
    const crc = crc32(data);
    const local = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, data.length, true);
    lv.setUint32(22, data.length, true);
    lv.setUint16(26, nameBytes.length, true);
    local.set(nameBytes, 30);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, data.length, true);
    cv.setUint32(24, data.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);

    localParts.push(local, data);
    centralParts.push(central);
    offset += local.length + data.length;
  }

  const centralSize = centralParts.reduce((s, p) => s + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  return new Blob([...localParts, ...centralParts, eocd], { type: 'application/zip' });
}

function triggerBlobDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function extFromMime(mime) {
  if (mime.includes('png')) return 'png';
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  if (mime.includes('svg')) return 'svg';
  return 'png';
}

async function fetchMediaBytes(img, idx) {
  const baseName = (img.altText || `image-${idx + 1}`).toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 28) || `image-${idx + 1}`;
  if (img.mediaType === 'svg_chart' && img.svgMarkup) {
    return { name: `${idx + 1}-${baseName}.svg`, data: new TextEncoder().encode(img.svgMarkup) };
  }
  const res = await api.get('/scrape/image-proxy', { params: { url: img.imageUrl }, responseType: 'arraybuffer' });
  const ext = extFromMime(res.headers['content-type'] || '');
  return { name: `${idx + 1}-${baseName}.${ext}`, data: new Uint8Array(res.data) };
}

export async function downloadSingleMedia(img, idx) {
  const file = await fetchMediaBytes(img, idx);
  triggerBlobDownload(new Blob([file.data]), file.name);
}

export async function downloadMediaZip(items, onProgress) {
  const files = [];
  let failed = 0;
  for (let i = 0; i < items.length; i++) {
    onProgress?.(`${i + 1}/${items.length}`);
    try {
      files.push(await fetchMediaBytes(items[i], i));
    } catch {
      failed += 1;
    }
  }
  if (files.length === 0) {
    throw new Error('Could not download any of the selected images.');
  }
  triggerBlobDownload(buildZipBlob(files), 'scraped-media.zip');
  return { downloaded: files.length, failed };
}
