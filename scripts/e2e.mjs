/**
 * 端到端冒烟：生成 3 场景、≥50 原生对象、≥100 效果的原型工程，编译并回读审计。
 * 只输出结构证据；PowerPoint 播放与 MP4 需在桌面环境人工核验。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MotionStore, applyPatch } from '../src/project.js';
import { TEMPLATES } from '../src/templates.js';
import { compilePptx } from '../src/pptx.js';
import { auditPptx } from '../src/audit.js';
import { projectStats, validateProject, detectConflicts } from '../src/ir.js';
import { probeEnvironment } from '../src/office.js';

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'motionppt-e2e-'));
const store = new MotionStore(root);
let project = store.create({ projectId: 'prototype-15s', title: '15 秒综合原型' });

const scenes = [
  TEMPLATES['math.function_reveal']({ samples: 40, durationMs: 5000, canvas: project.canvas }),
  TEMPLATES['science.particle_flow']({ count: 16, durationMs: 5000, canvas: project.canvas }),
  TEMPLATES['data.bar_growth']({
    data: [12, 18, 26, 22, 34, 41, 38, 47].map((value, index) => ({ label: `Q${index + 1}`, value })),
    durationMs: 5000,
    canvas: project.canvas,
  }),
];

for (const scene of scenes) {
  project = applyPatch(project, { base_revision: project.revision, operations: [{ op: 'scene.add', scene }] });
}
project = store.save('prototype-15s', project);

const stats = projectStats(project);
const validation = validateProject(project);
const conflicts = detectConflicts(project);
const compiled = compilePptx(project);
const audit = auditPptx(compiled.buffer, { objects: stats.objects, animations: stats.animations });

const dir = store.buildDir('prototype-15s', project.revision);
fs.writeFileSync(path.join(dir, 'timeline.pptx'), compiled.buffer);

const report = {
  project: project.project_id,
  revision: project.revision,
  stats,
  validation: { ok: validation.ok, errors: validation.errors, warnings: validation.warnings.length },
  conflicts: conflicts.length,
  pptx: path.join(dir, 'timeline.pptx'),
  bytes: compiled.bytes,
  audit: { ok: audit.ok, totals: audit.totals, issues: audit.issues, slides: audit.slides.map((s) => ({ part: s.part, shapes: s.shapes, effects: s.effects })) },
  environment: (({ platform, powerpoint_path, mp4_render }) => ({ platform, powerpoint_path, mp4_render }))(probeEnvironment()),
  gates: {
    objects_ge_50: stats.objects >= 50,
    effects_ge_100: stats.animations >= 100,
    scenes_eq_3: stats.scenes === 3,
    duration_about_15s: Math.abs(stats.duration_s - 15) < 0.6,
    audit_clean: audit.ok,
    playback_verified: false,
  },
  playback_note: '结构审计通过不等于 PowerPoint 播放通过；本机未验证渲染，需人工打开 PPTX 并导出 MP4',
};
console.log(JSON.stringify(report, null, 2));
if (!report.gates.objects_ge_50 || !report.gates.effects_ge_100 || !report.gates.audit_clean) process.exitCode = 1;
