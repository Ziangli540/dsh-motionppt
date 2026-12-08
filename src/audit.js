/**
 * 审计：IR 层结构审计 + 实际 PPTX 回读审计。
 * 回读检查 XML 良构、形状与动画目标对应、时间节点存在与数量，不把结构存在当成播放正确。
 */
import fs from 'node:fs';
import { readZip } from './zip.js';
import { validateProject, detectConflicts, projectStats } from './ir.js';
import { effectStatus } from './capabilities.js';

export function checkWellFormed(xml) {
  const errors = [];
  const stack = [];
  let i = 0;
  while (i < xml.length) {
    const lt = xml.indexOf('<', i);
    if (lt < 0) break;
    if (xml.startsWith('<?', lt)) {
      const gt = xml.indexOf('?>', lt);
      if (gt < 0) {
        errors.push('未闭合的处理指令');
        break;
      }
      i = gt + 2;
      continue;
    }
    if (xml.startsWith('<!--', lt)) {
      const gt = xml.indexOf('-->', lt);
      if (gt < 0) {
        errors.push('未闭合的注释');
        break;
      }
      i = gt + 3;
      continue;
    }
    let j = lt + 1;
    let quote = null;
    while (j < xml.length) {
      const ch = xml[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        break;
      }
      j += 1;
    }
    if (j >= xml.length) {
      errors.push('标签未闭合');
      break;
    }
    const raw = xml.slice(lt + 1, j);
    const name = raw.replace(/^\//, '').split(/[\s/>]/)[0];
    if (!name) {
      errors.push('空标签名');
      break;
    }
    if (raw.startsWith('/')) {
      const top = stack.pop();
      if (top !== name) errors.push(`标签不匹配：</${name}> 对应 <${top ?? '无'}>`);
    } else if (!raw.endsWith('/')) {
      stack.push(name);
    }
    i = j + 1;
  }
  if (stack.length) errors.push(`未闭合标签：${stack.join(', ')}`);
  return { ok: errors.length === 0, errors };
}

export function auditProject(project) {
  const validation = validateProject(project);
  const conflicts = detectConflicts(project);
  const stats = projectStats(project);
  const issues = [];
  for (const error of validation.errors) issues.push({ kind: 'ir_error', detail: error });
  for (const conflict of conflicts) issues.push({ kind: 'property_conflict', detail: conflict });
  const unsupported = (project.scenes || []).flatMap((scene) =>
    (scene.animations || [])
      .filter((animation) => effectStatus(animation.type) === 'unsupported')
      .map((animation) => ({ scene_id: scene.scene_id, animation_id: animation.animation_id, type: animation.type })),
  );
  for (const item of unsupported) issues.push({ kind: 'unsupported_effect', detail: item });
  const approximate = (project.scenes || []).flatMap((scene) =>
    (scene.animations || [])
      .filter((animation) => effectStatus(animation.type) === 'approximate')
      .map((animation) => ({ scene_id: scene.scene_id, animation_id: animation.animation_id, type: animation.type })),
  );
  return {
    ok: validation.ok && conflicts.length === 0 && unsupported.length === 0,
    stats,
    warnings: validation.warnings,
    approximate,
    issues,
    timeline: (project.scenes || []).map((scene) => ({
      scene_id: scene.scene_id,
      duration_ms: scene.duration_ms,
      objects: (scene.objects || []).length,
      animations: (scene.animations || []).length,
      last_end_ms: (scene.animations || []).reduce(
        (acc, animation) => Math.max(acc, animation.start_ms + animation.duration_ms),
        0,
      ),
    })),
  };
}

export function auditPptx(input, expected) {
  const buffer = Buffer.isBuffer(input) ? input : fs.readFileSync(input);
  const entries = readZip(buffer);
  const issues = [];
  const required = [
    '[Content_Types].xml',
    '_rels/.rels',
    'ppt/presentation.xml',
    'ppt/slideMasters/slideMaster1.xml',
    'ppt/slideLayouts/slideLayout1.xml',
    'ppt/theme/theme1.xml',
  ];
  for (const part of required) if (!entries.has(part)) issues.push({ kind: 'missing_part', part });

  const slides = [...entries.keys()].filter((name) => /^ppt\/slides\/slide\d+\.xml$/.test(name)).sort();
  if (!slides.length) issues.push({ kind: 'no_slides' });

  const slideReports = [];
  for (const name of slides) {
    const xml = entries.get(name).toString('utf8');
    const wellFormed = checkWellFormed(xml);
    if (!wellFormed.ok) issues.push({ kind: 'xml_malformed', part: name, errors: wellFormed.errors });
    const shapeIds = [...xml.matchAll(/<p:cNvPr id="(\d+)"/g)].map((m) => Number(m[1]));
    const sp = (xml.match(/<p:sp>/g) || []).length;
    const cxn = (xml.match(/<p:cxnSp>/g) || []).length;
    const pic = (xml.match(/<p:pic>/g) || []).length;
    const timings = (xml.match(/<p:timing>/g) || []).length;
    const effects = [...xml.matchAll(/presetClass="(entr|exit|emph|path)"/g)].map((m) => m[1]);
    const targets = [...xml.matchAll(/<p:spTgt spid="(\d+)"/g)].map((m) => Number(m[1]));
    const advTm = /advTm="(\d+)"/.exec(xml);
    const missingTargets = targets.filter((id) => !shapeIds.includes(id));
    if (missingTargets.length) issues.push({ kind: 'dangling_animation_target', part: name, ids: missingTargets });
    if (effects.length && !timings) issues.push({ kind: 'effects_without_timing', part: name });
    // 几何回归闸：负的 cx/cy 与飞出画布数十倍的坐标都会让 PowerPoint 直接判文件损坏。
    const negativeExtents = [...xml.matchAll(/<a:ext cx="(-?\d+)" cy="(-?\d+)"\/>/g)].filter(
      (m) => Number(m[1]) < 0 || Number(m[2]) < 0,
    ).length;
    if (negativeExtents) issues.push({ kind: 'negative_extent', part: name, count: negativeExtents });
    const slideLimit = 12192000 * 4;
    const wildCoordinates = [...xml.matchAll(/<a:off x="(-?\d+)" y="(-?\d+)"\/>/g)].filter(
      (m) => Math.abs(Number(m[1])) > slideLimit || Math.abs(Number(m[2])) > slideLimit,
    ).length;
    if (wildCoordinates) issues.push({ kind: 'coordinate_out_of_range', part: name, count: wildCoordinates });
    slideReports.push({
      part: name,
      shapes: sp + cxn + pic,
      shapes_with_txbody: sp,
      connectors: cxn,
      pictures: pic,
      shape_ids: shapeIds.length,
      effects: effects.length,
      effect_classes: effects.reduce((acc, cls) => {
        acc[cls] = (acc[cls] || 0) + 1;
        return acc;
      }, {}),
      unique_targets: [...new Set(targets)].length,
      timing_nodes: timings,
      auto_advance_ms: advTm ? Number(advTm[1]) : null,
      well_formed: wellFormed.ok,
    });
  }

  const totalShapes = slideReports.reduce((acc, s) => acc + s.shapes, 0);
  const totalEffects = slideReports.reduce((acc, s) => acc + s.effects, 0);

  if (expected) {
    if (expected.objects !== undefined && totalShapes !== expected.objects) {
      issues.push({ kind: 'object_count_mismatch', expected: expected.objects, actual: totalShapes });
    }
    if (expected.animations !== undefined && totalEffects !== expected.animations) {
      issues.push({ kind: 'animation_count_mismatch', expected: expected.animations, actual: totalEffects });
    }
  }

  return {
    ok: issues.length === 0,
    parts: entries.size,
    slides: slideReports,
    totals: { shapes: totalShapes, effects: totalEffects },
    issues,
    playback_verified: false,
    playback_note: '本报告只证明包结构与时间节点存在，不证明 PowerPoint 实际播放效果；播放需在桌面 Office 环境人工核验',
  };
}

export function compareMappings(mappings, slideReports) {
  const rows = [];
  for (const mapping of mappings) {
    const report = slideReports.find((slide) => slide.part === `ppt/slides/slide${mapping.slide_index}.xml`);
    const objectCount = Object.keys(mapping.objects).length;
    rows.push({
      scene_id: mapping.scene_id,
      slide_index: mapping.slide_index,
      objects: objectCount,
      native_ids: Object.values(mapping.objects),
      slide_shapes: report ? report.shapes : 0,
      consistent: report ? report.shapes === objectCount : false,
    });
  }
  return rows;
}
