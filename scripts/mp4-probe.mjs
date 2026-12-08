/**
 * 极简 MP4 结构核验：读取 ftyp、mvhd（时长）、tkhd（画面尺寸）、mdat。
 * 只证明容器与轨道头有效，不做解码级视觉核验。
 */
import fs from 'node:fs';

const file = process.argv[2];
if (!file) {
  console.error('用法: node mp4-probe.mjs <file.mp4>');
  process.exit(2);
}
const buffer = fs.readFileSync(file);

function boxes(start, end, out = []) {
  let offset = start;
  while (offset + 8 <= end) {
    let size = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    let header = 8;
    if (size === 1) {
      size = Number(buffer.readBigUInt64BE(offset + 8));
      header = 16;
    }
    if (size < header || offset + size > end) break;
    out.push({ type, offset, size, header });
    offset += size;
  }
  return out;
}

const top = boxes(0, buffer.length);
const info = { file, bytes: buffer.length, boxes: top.map((b) => `${b.type}:${b.size}`) };
const moov = top.find((b) => b.type === 'moov');
const ftyp = top.find((b) => b.type === 'ftyp');

if (ftyp) info.brand = buffer.toString('ascii', ftyp.offset + 8, ftyp.offset + 12);

if (moov) {
  const children = boxes(moov.offset + moov.header, moov.offset + moov.size);
  const mvhd = children.find((b) => b.type === 'mvhd');
  if (mvhd) {
    const version = buffer.readUInt8(mvhd.offset + 8);
    if (version === 1) {
      info.timescale = buffer.readUInt32BE(mvhd.offset + 28);
      info.duration_units = Number(buffer.readBigUInt64BE(mvhd.offset + 32));
    } else {
      info.timescale = buffer.readUInt32BE(mvhd.offset + 20);
      info.duration_units = buffer.readUInt32BE(mvhd.offset + 24);
    }
    info.duration_s = Number((info.duration_units / info.timescale).toFixed(3));
  }
  const traks = children.filter((b) => b.type === 'trak');
  info.tracks = traks.length;
  info.track_types = [];
  for (const trak of traks) {
    const tk = boxes(trak.offset + trak.header, trak.offset + trak.size);
    const mdia = tk.find((b) => b.type === 'mdia');
    const handler = mdia
      ? boxes(mdia.offset + mdia.header, mdia.offset + mdia.size).find((b) => b.type === 'hdlr')
      : null;
    info.track_types.push(handler ? buffer.toString('ascii', handler.offset + 16, handler.offset + 20) : 'unknown');
    const tkhd = tk.find((b) => b.type === 'tkhd');
    if (tkhd) {
      const version = buffer.readUInt8(tkhd.offset + 8);
      const widthOffset = tkhd.offset + tkhd.size - 8;
      info.width = buffer.readUInt32BE(widthOffset) / 65536;
      info.height = buffer.readUInt32BE(widthOffset + 4) / 65536;
      info.tkhd_version = version;
    }
  }
}
const mdat = top.find((b) => b.type === 'mdat');
info.has_media_data = Boolean(mdat);

console.log(JSON.stringify(info, null, 2));
if (!info.has_media_data || !info.duration_s) process.exitCode = 1;
