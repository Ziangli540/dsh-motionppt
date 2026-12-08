/**
 * 工程存储与结构化 Patch：稳定 ID、乐观版本控制、局部修改、失败不落盘。
 * 工程以可读 JSON 保存，每次提交写一份修订副本，可回退。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

export const PROJECT_ID_RE = /^[a-z0-9][a-z0-9._-]{1,63}$/;
export const OPS = [
  'scene.add',
  'scene.update',
  'scene.reorder',
  'object.add',
  'object.update',
  'animation.add',
  'animation.update',
  'animation.remove',
  'audio.update',
  'caption.update',
];

export function sha256(value) {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function nowIso() {
  return new Date().toISOString();
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function readJson(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw new Error(`无法读取 ${file}: ${error.message}`);
  }
}

function writeJson(file, value) {
  ensureDir(path.dirname(file));
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  fs.renameSync(tmp, file);
  return file;
}

export function defaultRoot() {
  return path.join(os.homedir(), 'DSH-Workbenches', 'motionppt');
}

export function resolveRoot(config) {
  const configured = typeof config?.dataRoot === 'string' ? config.dataRoot.trim() : '';
  return configured ? path.resolve(configured) : defaultRoot();
}

export class MotionStore {
  constructor(root) {
    this.root = ensureDir(path.resolve(root));
    ensureDir(path.join(this.root, 'projects'));
  }

  projectDir(projectId) {
    if (!PROJECT_ID_RE.test(String(projectId))) throw new Error('project_id 必须匹配 ^[a-z0-9][a-z0-9._-]{1,63}$');
    return path.join(this.root, 'projects', projectId);
  }

  list() {
    const dir = path.join(this.root, 'projects');
    const out = [];
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      const project = readJson(path.join(dir, entry.name, 'project.json'));
      if (project) out.push({ project_id: project.project_id, title: project.title, revision: project.revision, updated_at: project.updated_at });
    }
    return out.sort((a, b) => String(b.updated_at).localeCompare(String(a.updated_at)));
  }

  create({ projectId, title, canvas = { width: 1920, height: 1080 }, fps = 30, locale = 'zh-CN' }) {
    if (!PROJECT_ID_RE.test(String(projectId))) throw new Error('project_id 必须匹配 ^[a-z0-9][a-z0-9._-]{1,63}$');
    const dir = this.projectDir(projectId);
    if (fs.existsSync(path.join(dir, 'project.json'))) throw new Error(`工程已存在: ${projectId}`);
    ensureDir(path.join(dir, 'revisions'));
    ensureDir(path.join(dir, 'build'));
    ensureDir(path.join(dir, 'audit'));
    ensureDir(path.join(dir, 'exports'));
    const project = {
      schema_version: 1,
      project_id: projectId,
      title: title || projectId,
      revision: 1,
      canvas,
      fps,
      locale,
      duration_ms: 0,
      created_at: nowIso(),
      updated_at: nowIso(),
      scenes: [],
    };
    this.save(projectId, project, { initial: true });
    return project;
  }

  load(projectId) {
    const project = readJson(path.join(this.projectDir(projectId), 'project.json'));
    if (!project) throw new Error(`工程不存在: ${projectId}`);
    return project;
  }

  save(projectId, project) {
    const dir = this.projectDir(projectId);
    const scenes = project.scenes || [];
    const duration = scenes.reduce((acc, scene) => acc + Number(scene.duration_ms || 0), 0);
    const next = {
      ...project,
      duration_ms: duration,
      updated_at: nowIso(),
      revision: Number(project.revision || 0),
    };
    writeJson(path.join(dir, 'project.json'), next);
    writeJson(path.join(dir, 'revisions', `rev-${next.revision}.json`), next);
    return next;
  }

  nextRevision(project, changes) {
    return {
      ...project,
      ...changes,
      revision: Number(project.revision || 0) + 1,
      updated_at: nowIso(),
    };
  }

  buildDir(projectId, revision) {
    return ensureDir(path.join(this.projectDir(projectId), 'build', `rev-${revision}`));
  }

  auditDir(projectId) {
    return ensureDir(path.join(this.projectDir(projectId), 'audit'));
  }
}

export function validatePatch(project, patch) {
  const errors = [];
  const warnings = [];
  const affected = new Set();
  if (!patch || typeof patch !== 'object') return { ok: false, errors: ['Patch 必须是对象'], warnings, affected: [] };
  if (Number(patch.base_revision) !== Number(project.revision)) {
    errors.push(`版本冲突：工程当前 revision=${project.revision}，Patch 基于 ${patch.base_revision}`);
  }
  if (!Array.isArray(patch.operations) || !patch.operations.length) errors.push('operations 不能为空');

  const scenes = new Map((project.scenes || []).map((scene) => [scene.scene_id, scene]));
  for (const [index, operation] of (patch.operations || []).entries()) {
    if (!OPS.includes(operation.op)) {
      errors.push(`第 ${index + 1} 个操作未知: ${operation.op}`);
      continue;
    }
    if (operation.op === 'scene.add') {
      if (!operation.scene?.scene_id) errors.push('scene.add 需要 scene.scene_id');
      else if (scenes.has(operation.scene.scene_id)) errors.push(`场景已存在: ${operation.scene.scene_id}`);
    }
    if (operation.op === 'scene.update' || operation.op === 'scene.reorder') {
      if (!scenes.has(operation.scene_id)) errors.push(`场景不存在: ${operation.scene_id}`);
      else affected.add(operation.scene_id);
    }
    if (operation.op === 'object.add' || operation.op === 'object.update') {
      const scene = scenes.get(operation.scene_id);
      if (!scene) {
        errors.push(`场景不存在: ${operation.scene_id}`);
        continue;
      }
      const objects = scene.objects || [];
      if (operation.op === 'object.add') {
        if (!operation.object?.object_id) errors.push('object.add 需要 object.object_id');
        else if (objects.some((o) => o.object_id === operation.object.object_id)) {
          errors.push(`对象已存在: ${operation.object.object_id}`);
        }
      } else if (!objects.some((o) => o.object_id === operation.object_id)) {
        errors.push(`对象不存在: ${operation.object_id}`);
      }
      affected.add(operation.scene_id);
      if (operation.object?.geometry) {
        const g = operation.object.geometry;
        for (const key of ['x', 'y', 'w', 'h']) {
          if (g[key] !== undefined && !Number.isFinite(Number(g[key]))) errors.push(`geometry.${key} 必须是数值`);
        }
      }
    }
    if (operation.op === 'animation.add' || operation.op === 'animation.update' || operation.op === 'animation.remove') {
      const scene = scenes.get(operation.scene_id);
      if (!scene) {
        errors.push(`场景不存在: ${operation.scene_id}`);
        continue;
      }
      const animations = scene.animations || [];
      if (operation.op === 'animation.add') {
        if (!operation.animation?.animation_id) errors.push('animation.add 需要 animation.animation_id');
        if (!(scene.objects || []).some((o) => o.object_id === operation.animation?.target_id)) {
          errors.push(`动画目标不存在: ${operation.animation?.target_id}`);
        }
        if (animations.some((a) => a.animation_id === operation.animation?.animation_id)) {
          errors.push(`动画已存在: ${operation.animation.animation_id}`);
        }
      } else if (!animations.some((a) => a.animation_id === operation.animation_id)) {
        errors.push(`动画不存在: ${operation.animation_id}`);
      }
      affected.add(operation.scene_id);
      if (operation.changes?.duration_ms !== undefined && !(Number(operation.changes.duration_ms) > 0)) {
        errors.push('duration_ms 必须为正');
      }
      if (operation.changes?.start_ms !== undefined && !(Number(operation.changes.start_ms) >= 0)) {
        errors.push('start_ms 不能为负');
      }
    }
    if (operation.op === 'audio.update' || operation.op === 'caption.update') {
      if (!scenes.has(operation.scene_id)) errors.push(`场景不存在: ${operation.scene_id}`);
    }
  }
  return { ok: errors.length === 0, errors, warnings, affected: [...affected] };
}

export function applyPatch(project, patch) {
  const check = validatePatch(project, patch);
  if (!check.ok) throw new Error(`Patch 校验失败：${check.errors.join('；')}`);
  const scenes = (project.scenes || []).map((scene) => ({
    ...scene,
    objects: [...(scene.objects || [])],
    animations: [...(scene.animations || [])],
  }));
  for (const operation of patch.operations) {
    const index = scenes.findIndex((scene) => scene.scene_id === operation.scene_id);
    const scene = index >= 0 ? scenes[index] : null;
    switch (operation.op) {
      case 'scene.add':
        scenes.push({
          transition: { kind: 'fade', duration_ms: 0 },
          objects: [],
          animations: [],
          ...operation.scene,
        });
        break;
      case 'scene.update':
        scenes[index] = { ...scene, ...(operation.changes || {}) };
        break;
      case 'scene.reorder': {
        const [moved] = scenes.splice(index, 1);
        scenes.splice(Math.max(0, Number(operation.to_index) || 0), 0, moved);
        break;
      }
      case 'object.add':
        scene.objects.push(operation.object);
        break;
      case 'object.update': {
        const objectIndex = scene.objects.findIndex((o) => o.object_id === operation.object_id);
        scene.objects[objectIndex] = { ...scene.objects[objectIndex], ...(operation.changes || {}) };
        if (operation.changes?.geometry) {
          scene.objects[objectIndex].geometry = {
            ...scene.objects[objectIndex].geometry,
            ...operation.changes.geometry,
          };
        }
        break;
      }
      case 'animation.add':
        scene.animations.push(operation.animation);
        break;
      case 'animation.update': {
        const animationIndex = scene.animations.findIndex((a) => a.animation_id === operation.animation_id);
        scene.animations[animationIndex] = {
          ...scene.animations[animationIndex],
          ...(operation.changes || {}),
        };
        break;
      }
      case 'animation.remove': {
        const before = scene.animations.length;
        scene.animations = scene.animations.filter((a) => a.animation_id !== operation.animation_id);
        if (scene.animations.length === before) throw new Error(`动画不存在: ${operation.animation_id}`);
        break;
      }
      case 'audio.update':
      case 'caption.update':
        scenes[index] = {
          ...scene,
          [operation.op === 'audio.update' ? 'audio' : 'captions']:
            operation.op === 'audio.update' ? operation.audio : operation.captions,
        };
        break;
      default:
        throw new Error(`未实现的操作: ${operation.op}`);
    }
  }
  return {
    ...project,
    scenes,
    revision: Number(project.revision || 0) + 1,
    updated_at: nowIso(),
    last_patch: {
      patch_id: patch.patch_id || `patch-${sha256(JSON.stringify(patch.operations)).slice(0, 8)}`,
      base_revision: patch.base_revision,
      operations: patch.operations.length,
      applied_at: nowIso(),
    },
  };
}
