/**
 * 生成 README 配图用的演示稿：四个模板各一页，编译成真实 PPTX。
 * 每页额外加一条页眉与页脚（色带、标题、页码），让配图像真实的一面，而不是白底散点。
 * 幻灯片 PNG 由 scripts/export-slides.ps1 在装了桌面 PowerPoint 的机器上导出，
 * 本脚本只产出 PPTX 与结构统计，不生成图片、不伪造渲染结果。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { MotionStore, applyPatch } from '../src/project.js';
import { TEMPLATES } from '../src/templates.js';
import { compilePptx } from '../src/pptx.js';
import { auditPptx } from '../src/audit.js';
import { projectStats, validateProject, detectConflicts } from '../src/ir.js';

const outDir = path.resolve('build/readme');
const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'motionppt-readme-'));
const store = new MotionStore(scratch);
let project = store.create({ projectId: 'readme-deck', title: 'MotionPPT 动演 · 配图演示稿' });
const { canvas } = project;
const { width, height } = canvas;

const NAVY = '1F3A5F';
const AMBER = 'D98E32';
const MUTED = '8C9AA8';

/** 页眉页脚：色带 + 标题 + 页码 + 页脚说明。去掉模板自带的标题，避免与色带重叠。 */
function withChrome(scene, index, total, title) {
  const drop = new Set(['title', 'headline']);
  const objects = scene.objects.filter((object) => !drop.has(object.object_id));
  const keptIds = new Set(objects.map((object) => object.object_id));
  const animations = scene.animations.filter((animation) => keptIds.has(animation.target_id));
  const code = String(index + 1).padStart(2, '0');
  const page = String(total).padStart(2, '0');
  const chromeCount = 6;
  objects.push(
    { object_id: 'chrome-band', kind: 'rect', geometry: { x: 0, y: 0, w: width, h: 120 }, style: { fill: NAVY, line: 'none' }, editable: true, layer: 0 },
    { object_id: 'chrome-accent', kind: 'rect', geometry: { x: 0, y: 120, w: width, h: 4 }, style: { fill: AMBER, line: 'none' }, editable: true, layer: 0 },
    { object_id: 'chrome-title', kind: 'text', geometry: { x: 72, y: 30, w: 1300, h: 64 }, text: title, style: { fontSize: 42, bold: true, color: 'FFFFFF', align: 'l', fill: 'none', line: 'none' }, editable: true, layer: 6 },
    { object_id: 'chrome-page', kind: 'text', geometry: { x: 1420, y: 44, w: 428, h: 40 }, text: `MotionPPT · ${code} / ${page}`, style: { fontSize: 18, color: 'B7C7D9', align: 'r', fill: 'none', line: 'none' }, editable: true, layer: 6 },
    { object_id: 'chrome-foot-left', kind: 'text', geometry: { x: 72, y: 1004, w: 900, h: 36 }, text: '时间轴 IR 编译 · 原生形状 · 对象级动画', style: { fontSize: 16, color: MUTED, align: 'l', fill: 'none', line: 'none' }, editable: true, layer: 6 },
    { object_id: 'chrome-foot-right', kind: 'text', geometry: { x: 1020, y: 1004, w: 828, h: 36 }, text: `${objects.length + chromeCount} 个原生对象 · 0 张位图`, style: { fontSize: 16, color: MUTED, align: 'r', fill: 'none', line: 'none' }, editable: true, layer: 6 },
  );
  return { ...scene, objects, animations };
}

const specs = [
  {
    title: '函数演化：正弦曲线',
    build: () => TEMPLATES['math.function_reveal']({ expression: 'sine', samples: 48, durationMs: 5000, canvas }),
  },
  {
    title: '数据增长：六组季度数值',
    build: () =>
      TEMPLATES['data.bar_growth']({
        data: [
          { label: 'Q1', value: 128 },
          { label: 'Q2', value: 164 },
          { label: 'Q3', value: 211 },
          { label: 'Q4', value: 247 },
          { label: 'Q5', value: 302 },
          { label: 'Q6', value: 358 },
        ],
        durationMs: 4200,
        canvas,
      }),
  },
  {
    title: '粒子流动：斜向路径',
    build: () => TEMPLATES['science.particle_flow']({ count: 14, lane: 'arc', durationMs: 5000, canvas }),
  },
  {
    title: '逐层构建：四张卡片',
    build: () =>
      TEMPLATES['mg.object_reveal']({
        title: '一条时间轴，四类场景',
        items: ['解析 IR', '校验冲突', '写 p:timing', '回读审计'],
        durationMs: 4600,
        canvas,
      }),
  },
];

specs.forEach((spec, index) => {
  const scene = withChrome(spec.build(), index, specs.length, spec.title);
  project = applyPatch(project, {
    base_revision: project.revision,
    operations: [{ op: 'scene.add', scene }],
  });
});

const stats = projectStats(project);
const validation = validateProject(project);
const conflicts = detectConflicts(project);
const compiled = compilePptx(project);
const audit = auditPptx(compiled.buffer, { objects: stats.objects, animations: stats.animations });

fs.mkdirSync(outDir, { recursive: true });
const pptxPath = path.join(outDir, 'readme-deck.pptx');
fs.writeFileSync(pptxPath, compiled.buffer);

console.log(
  JSON.stringify(
    {
      pptx: pptxPath,
      bytes: compiled.bytes,
      canvas,
      stats,
      per_scene: project.scenes.map((scene) => ({
        scene_id: scene.scene_id,
        objects: scene.objects.length,
        animations: scene.animations.length,
      })),
      validation: { ok: validation.ok, issues: validation.errors.length },
      conflicts: conflicts.length,
      audit: { ok: audit.ok, totals: audit.totals, issues: audit.issues.length },
    },
    null,
    2,
  ),
);
