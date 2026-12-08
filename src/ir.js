/**
 * 统一动画时间轴 IR：结构校验、属性冲突检测、时间轴换算与统计。
 * 校验是确定性的；任何不支持的效果在这里被拒绝，不会静默降级。
 */
import { EFFECTS, effectStatus } from './capabilities.js';

export const ANIMATION_PROPERTY = {
  'entrance.appear': 'visibility',
  'entrance.fade': 'visibility',
  'exit.fade': 'visibility',
  'exit.disappear': 'visibility',
  'emphasis.rotate': 'rotation',
  'emphasis.grow': 'scale',
  'motion.path': 'position',
};

export function validateProject(project) {
  const errors = [];
  const warnings = [];
  if (!project || typeof project !== 'object') return { ok: false, errors: ['工程必须是对象'], warnings };
  if (!project.project_id) errors.push('缺少 project_id');
  if (!project.canvas || !(project.canvas.width > 0) || !(project.canvas.height > 0)) {
    errors.push('canvas 需要正数的 width/height');
  }
  if (!(project.fps > 0)) errors.push('fps 必须为正数');
  if (!Array.isArray(project.scenes) || !project.scenes.length) errors.push('scenes 不能为空');

  const sceneIds = new Set();
  for (const scene of project.scenes || []) {
    if (!scene.scene_id) errors.push('场景缺少 scene_id');
    if (sceneIds.has(scene.scene_id)) errors.push(`场景 ID 重复: ${scene.scene_id}`);
    sceneIds.add(scene.scene_id);
    if (!(scene.duration_ms > 0)) errors.push(`场景 ${scene.scene_id} 的 duration_ms 必须为正`);
    const objectIds = new Set();
    for (const object of scene.objects || []) {
      if (!object.object_id) errors.push(`场景 ${scene.scene_id} 存在缺少 object_id 的对象`);
      if (objectIds.has(object.object_id)) errors.push(`对象 ID 重复: ${object.object_id}`);
      objectIds.add(object.object_id);
      if (!object.editable) warnings.push(`对象 ${object.object_id} 标记为不可编辑，需在审计中单独登记`);
      const geometry = object.geometry || {};
      for (const key of ['x', 'y', 'w', 'h']) {
        if (!Number.isFinite(Number(geometry[key]))) errors.push(`对象 ${object.object_id} 的 geometry.${key} 不是数值`);
      }
      const limitX = Number(project.canvas.width) * 4;
      const limitY = Number(project.canvas.height) * 4;
      if (Math.abs(Number(geometry.x)) > limitX || Math.abs(Number(geometry.y)) > limitY) {
        errors.push(`对象 ${object.object_id} 的坐标超出画布四倍范围，编译后会得到 PowerPoint 拒绝的文件`);
      }
      if (Math.abs(Number(geometry.w)) > limitX || Math.abs(Number(geometry.h)) > limitY) {
        errors.push(`对象 ${object.object_id} 的宽高超出画布四倍范围，编译后会得到 PowerPoint 拒绝的文件`);
      }
    }
    for (const animation of scene.animations || []) {
      if (!animation.animation_id) errors.push(`场景 ${scene.scene_id} 存在缺少 animation_id 的动画`);
      if (!objectIds.has(animation.target_id)) {
        errors.push(`动画 ${animation.animation_id} 的目标 ${animation.target_id} 不存在`);
      }
      const status = effectStatus(animation.type);
      if (status === 'unsupported') {
        errors.push(`动画 ${animation.animation_id} 使用未验证效果 ${animation.type}`);
      } else if (status === 'approximate') {
        warnings.push(`动画 ${animation.animation_id} 的 ${animation.type} 为近似映射，需用户确认`);
      }
      if (!(animation.start_ms >= 0)) errors.push(`动画 ${animation.animation_id} 的 start_ms 不能为负`);
      if (!(animation.duration_ms > 0)) errors.push(`动画 ${animation.animation_id} 的 duration_ms 必须为正`);
      const end = Number(animation.start_ms) + Number(animation.duration_ms);
      if (end > Number(scene.duration_ms)) {
        errors.push(`动画 ${animation.animation_id} 结束于 ${end}ms，超出场景时长 ${scene.duration_ms}ms`);
      }
      if (animation.trigger && animation.trigger !== 'auto') {
        errors.push(`动画 ${animation.animation_id} 使用交互触发 ${animation.trigger}，视频输出要求自动播放`);
      }
    }
    if ((scene.transition?.duration_ms ?? 0) > Number(scene.duration_ms)) {
      errors.push(`场景 ${scene.scene_id} 的转场时长超过场景时长`);
    }
  }
  return { ok: errors.length === 0, errors, warnings };
}

export function detectConflicts(project) {
  const conflicts = [];
  for (const scene of project.scenes || []) {
    const byTarget = new Map();
    for (const animation of scene.animations || []) {
      const property = ANIMATION_PROPERTY[animation.type] ?? animation.type;
      const key = `${animation.target_id}|${property}`;
      if (!byTarget.has(key)) byTarget.set(key, []);
      byTarget.get(key).push(animation);
    }
    for (const [key, list] of byTarget.entries()) {
      const sorted = [...list].sort((a, b) => a.start_ms - b.start_ms);
      for (let i = 1; i < sorted.length; i += 1) {
        const prev = sorted[i - 1];
        const curr = sorted[i];
        const prevEnd = prev.start_ms + prev.duration_ms;
        if (curr.start_ms < prevEnd) {
          conflicts.push({
            scene_id: scene.scene_id,
            target_id: curr.target_id,
            property: key.split('|')[1],
            animations: [prev.animation_id, curr.animation_id],
            overlap_ms: prevEnd - curr.start_ms,
            action: '缩短前者、错开起点，或确认原生引擎可并存后再提交',
          });
        }
      }
    }
  }
  return conflicts;
}

export function timelineOf(scene) {
  const tracks = new Map();
  for (const animation of scene.animations || []) {
    if (!tracks.has(animation.target_id)) tracks.set(animation.target_id, []);
    tracks.get(animation.target_id).push({
      animation_id: animation.animation_id,
      type: animation.type,
      start_ms: animation.start_ms,
      end_ms: animation.start_ms + animation.duration_ms,
      property: ANIMATION_PROPERTY[animation.type] ?? animation.type,
    });
  }
  return [...tracks.entries()].map(([targetId, effects]) => ({
    target_id: targetId,
    effects: effects.sort((a, b) => a.start_ms - b.start_ms),
    busy_ms: effects.reduce((acc, effect) => acc + (effect.end_ms - effect.start_ms), 0),
  }));
}

export function projectStats(project) {
  const scenes = project.scenes || [];
  const objects = scenes.flatMap((scene) => scene.objects || []);
  const animations = scenes.flatMap((scene) => scene.animations || []);
  const editable = objects.filter((object) => object.editable !== false);
  const byType = animations.reduce((acc, animation) => {
    acc[animation.type] = (acc[animation.type] || 0) + 1;
    return acc;
  }, {});
  const totalMs = scenes.reduce((acc, scene) => acc + Number(scene.duration_ms || 0), 0);
  return {
    scenes: scenes.length,
    objects: objects.length,
    editable_objects: editable.length,
    animations: animations.length,
    by_type: byType,
    total_ms: totalMs,
    duration_s: Number((totalMs / 1000).toFixed(3)),
    frames_at_fps: Math.round((totalMs / 1000) * Number(project.fps || 30)),
    distinct_targets: new Set(animations.map((a) => a.target_id)).size,
  };
}

export function describeCapabilities() {
  return EFFECTS.map((effect) => ({
    type: effect.type,
    status: effect.status,
    preset: `${effect.presetClass ?? '-'}/${effect.presetID ?? '-'}`,
    params: effect.params ?? {},
    note: effect.note ?? '',
  }));
}
