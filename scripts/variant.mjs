/**
 * 生成对照变体：把每个场景的转场改为 cut（仅保留 advTm），用于核对视频时长口径。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { MotionStore } from '../src/project.js';
import { compilePptx } from '../src/pptx.js';

const source = process.argv[2];
if (!source) {
  console.error('用法: node variant.mjs <project.json 路径>');
  process.exit(2);
}
const project = JSON.parse(fs.readFileSync(source, 'utf8'));
const variant = {
  ...project,
  scenes: project.scenes.map((scene) => ({ ...scene, transition: { kind: 'none', duration_ms: 0 } })),
};
const compiled = compilePptx(variant);
const out = path.join(path.dirname(path.resolve(source)), 'variant-cut.pptx');
fs.writeFileSync(out, compiled.buffer);
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'motionppt-variant-'));
new MotionStore(scratch);
console.log(JSON.stringify({ out, bytes: compiled.bytes, scenes: variant.scenes.length }, null, 2));
