import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { MotionStore, validatePatch, applyPatch } from '../src/project.js';
import { validateProject, detectConflicts, projectStats, timelineOf } from '../src/ir.js';
import { effectStatus, requireEffect } from '../src/capabilities.js';
import { compilePptx } from '../src/pptx.js';
import { auditProject, auditPptx, checkWellFormed, compareMappings } from '../src/audit.js';
import { writeZip, readZip, crc32 } from '../src/zip.js';
import { TEMPLATES } from '../src/templates.js';
import { probeEnvironment } from '../src/office.js';

function tmpStore() {
  return new MotionStore(fs.mkdtempSync(path.join(os.tmpdir(), 'motionppt-test-')));
}

const TEMPLATE_PARAMS = {
  'math.function_reveal': { samples: 24 },
  'data.bar_growth': { data: [{ label: 'A', value: 10 }, { label: 'B', value: 25 }, { label: 'C', value: 18 }] },
  'science.particle_flow': { count: 6 },
  'mg.object_reveal': {},
};

function projectWith(templateNames = ['math.function_reveal']) {
  const store = tmpStore();
  const project = store.create({ projectId: 'demo', title: '测试工程' });
  let current = project;
  for (const name of templateNames) {
    const scene = TEMPLATES[name]({ ...TEMPLATE_PARAMS[name], durationMs: 5000, canvas: current.canvas });
    current = applyPatch(current, {
      base_revision: current.revision,
      operations: [{ op: 'scene.add', scene }],
    });
  }
  return { store, project: store.save('demo', current) };
}

test('ZIP 打包与回读一致，CRC 正确', () => {
  const entries = [
    { name: 'a.txt', data: 'hello 世界' },
    { name: 'b/c.xml', data: '<x/>' },
  ];
  const buffer = writeZip(entries);
  const back = readZip(buffer);
  assert.equal(back.get('a.txt').toString('utf8'), 'hello 世界');
  assert.equal(back.get('b/c.xml').toString('utf8'), '<x/>');
  assert.equal(crc32(Buffer.from('hello 世界', 'utf8')) > 0, true);
  const stored = readZip(writeZip(entries, { compress: false }));
  assert.equal(stored.get('a.txt').toString('utf8'), 'hello 世界');
});

test('工程创建、保存与修订副本', () => {
  const store = tmpStore();
  const project = store.create({ projectId: 'p1', title: '立项' });
  assert.equal(project.revision, 1);
  assert.ok(fs.existsSync(path.join(store.projectDir('p1'), 'revisions', 'rev-1.json')));
  assert.throws(() => store.create({ projectId: 'p1' }));
  assert.throws(() => store.create({ projectId: '../evil' }));
  assert.equal(store.list().length, 1);
});

test('模板生成真实几何与数据，可直接编译', () => {
  const bars = TEMPLATES['data.bar_growth']({ data: [{ label: 'A', value: 10 }, { label: 'B', value: 30 }, { label: 'C', value: 20 }], durationMs: 4000 });
  assert.equal(bars.objects.filter((o) => o.object_id.startsWith('bar-')).length, 3);
  const heights = bars.objects.filter((o) => o.object_id.startsWith('bar-')).map((o) => o.geometry.h);
  assert.ok(heights[1] > heights[0]);
  assert.ok(heights[2] > heights[0] && heights[1] > heights[2]);
  const points = TEMPLATES['math.function_reveal']({ samples: 30, durationMs: 3000 });
  assert.equal(points.objects.filter((o) => o.object_id.startsWith('dot-')).length, 30);
  assert.equal(points.animations.length, 30);
  const flow = TEMPLATES['science.particle_flow']({ count: 6, durationMs: 4000 });
  assert.equal(flow.objects.filter((o) => o.object_id.startsWith('particle-')).length, 6);
  assert.equal(flow.animations.filter((a) => a.type === 'motion.path').length, 6);
  assert.throws(() => TEMPLATES['data.bar_growth']({ data: [{ value: 1 }] }));
});

test('IR 校验拒绝越界、未验证效果与交互触发', () => {
  const { project } = projectWith();
  assert.equal(validateProject(project).ok, true);
  const broken = JSON.parse(JSON.stringify(project));
  broken.scenes[0].animations[0].type = 'motion.path.custom_bezier';
  const result = validateProject(broken);
  assert.equal(result.ok, false);
  assert.ok(result.errors.some((error) => error.includes('未验证效果')));
  const overrun = JSON.parse(JSON.stringify(project));
  overrun.scenes[0].animations[0].duration_ms = 99999;
  assert.equal(validateProject(overrun).ok, false);
  const trigger = JSON.parse(JSON.stringify(project));
  trigger.scenes[0].animations[0].trigger = 'click';
  assert.equal(validateProject(trigger).ok, false);
  const unknownTarget = JSON.parse(JSON.stringify(project));
  unknownTarget.scenes[0].animations[0].target_id = 'missing';
  assert.ok(validateProject(unknownTarget).errors.some((e) => e.includes('目标')));
});

test('同属性重叠被识别为冲突', () => {
  const project = {
    project_id: 'c',
    canvas: { width: 1920, height: 1080 },
    fps: 30,
    scenes: [
      {
        scene_id: 's1',
        duration_ms: 5000,
        objects: [{ object_id: 'o1', geometry: { x: 0, y: 0, w: 10, h: 10 }, editable: true }],
        animations: [
          { animation_id: 'a1', target_id: 'o1', type: 'entrance.fade', start_ms: 0, duration_ms: 1000 },
          { animation_id: 'a2', target_id: 'o1', type: 'emphasis.rotate', start_ms: 500, duration_ms: 1000, params: { degrees: 90 } },
          { animation_id: 'a3', target_id: 'o1', type: 'exit.fade', start_ms: 500, duration_ms: 1000 },
        ],
      },
    ],
  };
  const conflicts = detectConflicts(project);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].property, 'visibility');
  assert.deepEqual(conflicts[0].animations, ['a1', 'a3']);
});

test('Patch 校验与版本控制', () => {
  const { store, project } = projectWith();
  const bad = { base_revision: 99, operations: [{ op: 'scene.add', scene: { scene_id: 'x', duration_ms: 1000, objects: [], animations: [] } }] };
  const badCheck = validatePatch(project, bad);
  assert.equal(badCheck.ok, false);
  assert.ok(badCheck.errors[0].includes('版本冲突'));
  const good = {
    patch_id: 'p-1',
    base_revision: project.revision,
    operations: [{ op: 'object.add', scene_id: project.scenes[0].scene_id, object: { object_id: 'extra', kind: 'rect', geometry: { x: 1, y: 1, w: 5, h: 5 }, style: { fill: 'FF0000' }, editable: true } }],
  };
  assert.equal(validatePatch(project, good).ok, true);
  const next = applyPatch(project, good);
  assert.equal(next.revision, project.revision + 1);
  assert.ok(next.scenes[0].objects.some((o) => o.object_id === 'extra'));
  const saved = store.save('demo', next);
  assert.equal(saved.revision, next.revision);
  assert.throws(() => applyPatch(project, { base_revision: project.revision, operations: [{ op: 'animation.remove', scene_id: project.scenes[0].scene_id, animation_id: 'nope' }], }));
});

test('编译产出结构完整的原生 PPTX', () => {
  const { project } = projectWith(['math.function_reveal', 'data.bar_growth']);
  const compiled = compilePptx(project);
  assert.ok(compiled.buffer.length > 2000);
  const entries = readZip(compiled.buffer);
  for (const part of ['[Content_Types].xml', '_rels/.rels', 'ppt/presentation.xml', 'ppt/slides/slide1.xml', 'ppt/slides/slide2.xml']) {
    assert.ok(entries.has(part), `缺少 ${part}`);
  }
  const slide1 = entries.get('ppt/slides/slide1.xml').toString('utf8');
  assert.ok(slide1.includes('<p:timing>'));
  assert.ok(slide1.includes('<a:prstGeom prst="ellipse"'));
  const audit = auditPptx(compiled.buffer, { objects: projectStats(project).objects, animations: projectStats(project).animations });
  assert.equal(audit.issues.length, 0);
  assert.equal(audit.slides.length, 2);
  assert.equal(audit.totals.shapes, projectStats(project).objects);
  assert.equal(audit.totals.effects, projectStats(project).animations);
  assert.equal(audit.playback_verified, false);
  const mappings = compareMappings(compiled.mappings, audit.slides);
  assert.ok(mappings.every((row) => row.consistent));
});

test('审计能发现目标丢失与 XML 破损', () => {
  assert.equal(checkWellFormed('<a><b/></a>').ok, true);
  assert.equal(checkWellFormed('<a><b></a>').ok, false);
  const broken = writeZip([
    { name: 'ppt/slides/slide1.xml', data: '<p:sld><p:cSld></p:sld>' },
    { name: 'ppt/presentation.xml', data: '<p:presentation/>' },
  ]);
  const audit = auditPptx(broken);
  assert.equal(audit.ok, false);
  assert.ok(audit.issues.some((issue) => issue.kind === 'xml_malformed'));
  assert.ok(audit.issues.some((issue) => issue.kind === 'missing_part'));
});

test('工程审计报告统计与轨道', () => {
  const { project } = projectWith(['science.particle_flow']);
  const report = auditProject(project);
  assert.equal(report.ok, true);
  assert.equal(report.stats.scenes, 1);
  assert.ok(report.stats.animations >= 18);
  assert.ok(report.approximate.length >= 1);
  const tracks = timelineOf(project.scenes[0]);
  assert.ok(tracks.length >= 6);
  assert.ok(tracks.every((track) => track.effects.length >= 1));
});

test('能力目录区分精确、近似与不支持', () => {
  assert.equal(effectStatus('entrance.fade'), 'exact');
  assert.equal(effectStatus('motion.path'), 'approximate');
  assert.equal(effectStatus('emphasis.pulse'), 'unsupported');
  assert.throws(() => requireEffect('chart.dynamic'));
  assert.equal(requireEffect('emphasis.rotate').presetID, 8);
});

test('环境探测如实报告渲染可用性', () => {
  const env = probeEnvironment();
  assert.ok(['win32', 'linux', 'darwin'].includes(env.platform));
  assert.ok(Array.isArray(env.checks));
  assert.ok(env.mp4_render.includes('unavailable') || env.mp4_render.includes('blocked'));
  assert.equal(env.checks.find((check) => check.id === 'interactive_desktop').ok, false);
});
