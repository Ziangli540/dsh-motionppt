/**
 * MotionPPT｜动演 · DSH 宿主插件
 * 原生可编辑 PPTX 矢量动画工作台：统一时间轴 IR、能力目录、结构化 Patch、OOXML 编译与结构审计。
 * 没有 PowerPoint 桌面环境时，编译与结构审计照常工作，MP4 渲染明确标记为不可用。
 */
import fs from 'node:fs';
import path from 'node:path';
import { MotionStore, resolveRoot, validatePatch, applyPatch, sha256, nowIso } from './src/project.js';
import { validateProject, detectConflicts, timelineOf, projectStats, describeCapabilities } from './src/ir.js';
import { compilePptx } from './src/pptx.js';
import { auditProject, auditPptx, compareMappings } from './src/audit.js';
import { probeEnvironment } from './src/office.js';
import { TEMPLATES } from './src/templates.js';
import { writeZip } from './src/zip.js';

export const inject = ['tools'];

const renderJson = (_args, value) => [{ type: 'text', text: JSON.stringify(value, null, 2) }];
const output = { schema: { type: 'object', additionalProperties: true, properties: {} }, render: renderJson };

function store(config) {
  return new MotionStore(resolveRoot(config));
}

function loadProject(storeRef, projectId) {
  const project = storeRef.load(projectId);
  const validation = validateProject(project);
  return { project, validation };
}

export function apply(ctx, config = {}) {
  ctx.tools.register({
    name: 'motionppt_status',
    description:
      '环境与能力状态：操作系统、是否检测到 PowerPoint 与 FFmpeg、可用的原生效果及其映射状态、已有工程列表。MP4 渲染是否可用据此判定。',
    parameters: { type: 'object', additionalProperties: false, properties: {} },
    output,
    async execute() {
      const s = store(config);
      return {
        data_root: s.root,
        environment: probeEnvironment(),
        capabilities: describeCapabilities(),
        unsupported: describeCapabilities().filter((item) => item.status === 'unsupported').map((item) => item.type),
        templates: Object.keys(TEMPLATES),
        projects: s.list(),
      };
    },
  });

  ctx.tools.register({
    name: 'motionppt_project',
    description:
      '工程管理：创建、列出或读取工程。工程是 revision 递增的 JSON，场景、对象、动画都用稳定 ID，可按版本回退。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['create', 'list', 'get'] },
        project_id: { type: 'string' },
        title: { type: 'string' },
        fps: { type: 'number' },
        canvas: {
          type: 'object',
          properties: { width: { type: 'number' }, height: { type: 'number' } },
        },
        template: { type: 'string', description: '创建时可选：用内置模板生成第一个场景' },
        duration_ms: { type: 'number' },
      },
      required: ['action'],
    },
    output,
    async execute(args) {
      const s = store(config);
      if (args.action === 'list') return { projects: s.list(), root: s.root };
      if (args.action === 'get') {
        const { project, validation } = loadProject(s, args.project_id);
        return {
          project: {
            project_id: project.project_id,
            title: project.title,
            revision: project.revision,
            duration_ms: project.duration_ms,
            fps: project.fps,
            canvas: project.canvas,
            scenes: project.scenes.length,
          },
          stats: projectStats(project),
          validation,
        };
      }
      const project = s.create({
        projectId: args.project_id,
        title: args.title,
        fps: args.fps ?? 30,
        canvas: args.canvas ?? { width: 1920, height: 1080 },
      });
      if (args.template) {
        const factory = TEMPLATES[args.template];
        if (!factory) throw new Error(`未知模板: ${args.template}`);
        const scene = factory({ durationMs: args.duration_ms ?? 5000, canvas: project.canvas });
        const patched = applyPatch(project, {
          patch_id: `patch-template-${args.template}`,
          base_revision: project.revision,
          operations: [{ op: 'scene.add', scene }],
        });
        const saved = s.save(args.project_id, patched);
        return {
          project_id: saved.project_id,
          revision: saved.revision,
          template: args.template,
          scene_id: scene.scene_id,
          duration_ms: saved.duration_ms,
          stats: projectStats(saved),
        };
      }
      const created = s.load(args.project_id);
      return {
        project_id: created.project_id,
        revision: created.revision,
        title: created.title,
        canvas: created.canvas,
        fps: created.fps,
        scenes: created.scenes.length,
      };
    },
  });

  ctx.tools.register({
    name: 'motionppt_template',
    description:
      '用参数化模板追加一个场景：函数曲线呈现、柱状数据增长、粒子流动、逐层构建。几何与数值由代码计算，生成原生对象与对象级效果。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        template: { type: 'string', enum: Object.keys(TEMPLATES) },
        duration_ms: { type: 'number' },
        params: { type: 'object', description: '模板参数：expression / data / count / lane / title / items' },
        replace_scene: { type: 'boolean', description: '同 scene_id 已存在时是否替换' },
      },
      required: ['project_id', 'template'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const project = s.load(args.project_id);
      const factory = TEMPLATES[args.template];
      if (!factory) throw new Error(`未知模板: ${args.template}`);
      const scene = factory({ ...(args.params || {}), durationMs: args.duration_ms ?? 5000, canvas: project.canvas });
      const existing = project.scenes.find((item) => item.scene_id === scene.scene_id);
      const operations = [];
      if (existing) {
        if (!args.replace_scene) throw new Error(`场景 ${scene.scene_id} 已存在，需要 replace_scene=true`);
        operations.push({ op: 'scene.update', scene_id: scene.scene_id, changes: { objects: scene.objects, animations: scene.animations, duration_ms: scene.duration_ms } });
      } else {
        operations.push({ op: 'scene.add', scene });
      }
      const patch = { patch_id: `patch-${args.template}-${Date.now()}`, base_revision: project.revision, operations };
      const check = validatePatch(project, patch);
      if (!check.ok) return { status: 'blocked', errors: check.errors };
      const next = applyPatch(project, patch);
      const saved = s.save(args.project_id, next);
      return {
        status: 'applied',
        scene_id: scene.scene_id,
        revision: saved.revision,
        stats: projectStats(saved),
        scene_objects: scene.objects.length,
        scene_animations: scene.animations.length,
        computed: scene.computed ?? null,
      };
    },
  });

  ctx.tools.register({
    name: 'motionppt_patch',
    description:
      '结构化 Patch：校验或应用局部修改。必须带 base_revision，版本不一致直接拒绝；校验返回受影响场景、冲突与错误，不落到工程文件。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        action: { type: 'string', enum: ['validate', 'apply'] },
        project_id: { type: 'string' },
        patch: {
          type: 'object',
          properties: {
            patch_id: { type: 'string' },
            base_revision: { type: 'number' },
            operations: { type: 'array', items: { type: 'object' } },
          },
          required: ['base_revision', 'operations'],
        },
      },
      required: ['action', 'project_id', 'patch'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const project = s.load(args.project_id);
      const check = validatePatch(project, args.patch);
      if (args.action === 'validate') {
        const preview = check.ok ? applyPatch(project, args.patch) : null;
        return {
          status: check.ok ? 'valid' : 'invalid',
          errors: check.errors,
          affected: check.affected,
          preview: preview
            ? { revision: preview.revision, scenes: preview.scenes.length, stats: projectStats(preview) }
            : null,
        };
      }
      if (!check.ok) return { status: 'rejected', errors: check.errors };
      const next = applyPatch(project, args.patch);
      const saved = s.save(args.project_id, next);
      return { status: 'applied', revision: saved.revision, stats: projectStats(saved), patch: saved.last_patch };
    },
  });

  ctx.tools.register({
    name: 'motionppt_compile',
    description:
      '把工程编译成原生 PPTX：逐场景生成 DrawingML 形状与 p:timing 动画节点，写入 build/rev-N 目录，并回读审计形状数、效果数与目标对应关系。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { project_id: { type: 'string' }, force: { type: 'boolean' } },
      required: ['project_id'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const { project, validation } = loadProject(s, args.project_id);
      if (!validation.ok) return { status: 'blocked', errors: validation.errors };
      const conflicts = detectConflicts(project);
      if (conflicts.length && args.force !== true) {
        return { status: 'blocked', reason: '存在同属性重叠动画', conflicts };
      }
      const compiled = compilePptx(project);
      const audit = auditPptx(compiled.buffer, { objects: projectStats(project).objects, animations: projectStats(project).animations });
      const dir = s.buildDir(args.project_id, project.revision);
      const pptxPath = path.join(dir, 'timeline.pptx');
      fs.writeFileSync(pptxPath, compiled.buffer);
      const report = {
        built_at: nowIso(),
        project_id: project.project_id,
        revision: project.revision,
        stats: projectStats(project),
        conflicts,
        warnings: validation.warnings,
        audit,
        mappings: compareMappings(compiled.mappings, audit.slides),
        checksum: sha256(compiled.buffer),
      };
      fs.writeFileSync(path.join(dir, 'build.json'), `${JSON.stringify(report, null, 2)}\n`, 'utf8');
      fs.writeFileSync(path.join(dir, 'timeline.json'), `${JSON.stringify({ scenes: project.scenes }, null, 2)}\n`, 'utf8');
      return {
        status: audit.ok ? 'compiled' : 'compiled_with_issues',
        pptx: pptxPath,
        bytes: compiled.bytes,
        checksum: report.checksum,
        slides: compiled.slides,
        parts: compiled.parts.length,
        audit: {
          ok: audit.ok,
          totals: audit.totals,
          issues: audit.issues,
          per_slide: audit.slides.map((slide) => ({
            part: slide.part,
            shapes: slide.shapes,
            effects: slide.effects,
            effect_classes: slide.effect_classes,
            auto_advance_ms: slide.auto_advance_ms,
          })),
        },
        playback_verified: false,
        expected_video_ms:
          project.duration_ms + (project.scenes || []).filter((scene) => (scene.transition?.kind ?? 'fade') === 'fade').length * 800,
        duration_note: '实测 fade 转场在 advTm 之外额外占用约 0.8 秒/场景；需要精确总时长时把 transition.kind 设为 none',
        next: '在 PowerPoint 中打开该文件核对选择窗格与动画窗格，再人工导出 MP4（本机环境见 motionppt_status）',
      };
    },
  });

  ctx.tools.register({
    name: 'motionppt_audit',
    description:
      '审计：IR 结构（校验、同属性冲突、不支持效果、场景时间）、工程统计、时间轴轨道，或回读已编译 PPTX 做结构核验。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        target: { type: 'string', enum: ['project', 'pptx', 'both'] },
        pptx_path: { type: 'string' },
        scene_id: { type: 'string' },
      },
      required: ['project_id'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const project = s.load(args.project_id);
      const target = args.target ?? 'project';
      const result = { project_id: project.project_id, revision: project.revision };
      if (target === 'project' || target === 'both') {
        result.project_audit = auditProject(project);
        result.timeline = (project.scenes || [])
          .filter((scene) => !args.scene_id || scene.scene_id === args.scene_id)
          .map((scene) => ({ scene_id: scene.scene_id, tracks: timelineOf(scene) }));
      }
      if (target === 'pptx' || target === 'both') {
        const buildPath = args.pptx_path
          ? path.resolve(args.pptx_path)
          : path.join(s.buildDir(args.project_id, project.revision), 'timeline.pptx');
        if (!fs.existsSync(buildPath)) {
          result.pptx_audit = { ok: false, reason: `未找到已编译文件: ${buildPath}` };
        } else {
          result.pptx_audit = { file: buildPath, ...auditPptx(buildPath) };
        }
      }
      const dir = s.auditDir(args.project_id);
      fs.writeFileSync(path.join(dir, `audit-rev${project.revision}-${Date.now()}.json`), `${JSON.stringify(result, null, 2)}\n`, 'utf8');
      return result;
    },
  });

  ctx.tools.register({
    name: 'motionppt_render',
    description:
      'MP4 渲染：探测环境并给出手动交接步骤。没有可用 PowerPoint 时明确报告不可用，不生成空视频、不用静态图冒充动画。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: {
        project_id: { type: 'string' },
        action: { type: 'string', enum: ['probe', 'handoff'] },
        resolution: { type: 'string' },
        fps: { type: 'number' },
      },
      required: ['project_id'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const project = s.load(args.project_id);
      const environment = probeEnvironment();
      const buildPath = path.join(s.buildDir(args.project_id, project.revision), 'timeline.pptx');
      if (!fs.existsSync(buildPath)) {
        return {
          status: 'blocked',
          reason: '尚未编译：先执行 motionppt_compile',
          environment,
        };
      }
      const steps = [
        `在交互式桌面打开 ${buildPath}`,
        '确认无「修复」提示，检查选择窗格中的对象数量与动画窗格中的效果条',
        '播放检查串行、并行、路径与转场，确认场景未被提前截断',
        `使用 文件 → 导出 → 创建视频，参数 ${args.resolution ?? '1920×1080'} / ${args.fps ?? project.fps} fps`,
        '导出完成后用 ffprobe 核对分辨率、帧率、时长与解码，并回填 motionppt_render 记录',
      ];
      const handoffFile = path.join(s.buildDir(args.project_id, project.revision), 'render-handoff.md');
      fs.writeFileSync(
        handoffFile,
        [`# 渲染交接单`, '', `- 工程：${project.project_id}`, `- 版本：${project.revision}`, `- PPTX：${buildPath}`, '', ...steps.map((step, index) => `${index + 1}. ${step}`), ''].join('\n'),
        'utf8',
      );
      return {
        status: environment.powerpoint_path ? 'awaiting_user' : 'blocked',
        environment,
        pptx: buildPath,
        handoff: handoffFile,
        steps,
        note: '自动化渲染未启用：本机未验证 PowerPoint COM 调用，且 Microsoft 不支持无人值守的 Office 自动化',
        playback_verified: false,
      };
    },
  });

  ctx.tools.register({
    name: 'motionppt_export',
    description: '导出工程包：可读工程 JSON、时间轴、编译产物、审计报告与交接说明打包成 ZIP，便于迁移与复现。',
    parameters: {
      type: 'object',
      additionalProperties: false,
      properties: { project_id: { type: 'string' } },
      required: ['project_id'],
    },
    output,
    async execute(args) {
      const s = store(config);
      const project = s.load(args.project_id);
      const entries = [
        { name: 'project.json', data: `${JSON.stringify(project, null, 2)}\n` },
        { name: 'timeline.json', data: `${JSON.stringify({ scenes: project.scenes, fps: project.fps, canvas: project.canvas }, null, 2)}\n` },
        { name: 'README.md', data: `# ${project.title}\n\n- 工程：${project.project_id}\n- 版本：${project.revision}\n- 时长：${project.duration_ms} ms\n- 画布：${project.canvas.width}×${project.canvas.height} @ ${project.fps}fps\n\n本包由 MotionPPT 导出，时间轴 IR 与 PPTX 一一对应。\n` },
      ];
      const buildDir = path.join(s.projectDir(args.project_id), 'build', `rev-${project.revision}`);
      if (fs.existsSync(path.join(buildDir, 'timeline.pptx'))) {
        entries.push({ name: 'build/timeline.pptx', data: fs.readFileSync(path.join(buildDir, 'timeline.pptx')) });
      }
      if (fs.existsSync(path.join(buildDir, 'build.json'))) {
        entries.push({ name: 'build/build.json', data: fs.readFileSync(path.join(buildDir, 'build.json')) });
      }
      const buffer = writeZip(entries);
      const file = path.join(s.projectDir(args.project_id), 'exports', `motionppt-${project.project_id}-rev${project.revision}.zip`);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, buffer);
      return { file, bytes: buffer.length, entries: entries.map((entry) => entry.name), checksum: sha256(buffer) };
    },
  });
}
