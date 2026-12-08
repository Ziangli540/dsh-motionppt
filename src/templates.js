/**
 * 参数化动画模板：几何与数值都由代码真实计算，输出统一 IR。
 * 模板只负责生成场景对象与效果，不生成图片，不预置渲染结果。
 */

function clampCanvas(canvas) {
  return { width: canvas?.width ?? 1920, height: canvas?.height ?? 1080 };
}

export function functionReveal({ expression = 'quadratic', durationMs = 5000, samples = 60, canvas } = {}) {
  const { width, height } = clampCanvas(canvas);
  const fn = {
    quadratic: (x) => x * x,
    sine: (x) => Math.sin(x * Math.PI),
    exponential: (x) => Math.exp(x) - 1,
    logistic: (x) => 1 / (1 + Math.exp(-6 * x)),
  }[expression];
  if (!fn) throw new Error(`未知函数: ${expression}`);
  const xMin = -1.5;
  const xMax = 1.5;
  const plotTop = height * 0.14;
  const plotBottom = height * 0.9;
  const sampleCount = Math.max(2, samples);
  const xs = Array.from({ length: sampleCount }, (_, i) => xMin + ((xMax - xMin) * i) / (sampleCount - 1));
  const values = xs.map((x) => fn(x));
  // 值域按实算采样取上下界：单调函数、正负交替函数与非单调函数都落在画布内。
  const yMin = Math.min(...values, 0);
  const yMax = Math.max(...values, 0);
  const span = Math.max(yMax - yMin, 1e-6);
  const originX = width / 2;
  const scaleX = (width * 0.28) / xMax;
  const yFor = (value) => plotBottom - ((value - yMin) / span) * (plotBottom - plotTop);
  const zeroY = yFor(0);

  const objects = [
    { object_id: 'axis-x', kind: 'line', geometry: { x: width * 0.1, y: zeroY, w: width * 0.8, h: 0 }, style: { line: '8C9AA8', lineWidth: 2 }, editable: true, layer: 1 },
    { object_id: 'axis-y', kind: 'line', geometry: { x: originX, y: plotTop, w: 0, h: plotBottom - plotTop }, style: { line: '8C9AA8', lineWidth: 2 }, editable: true, layer: 1 },
    { object_id: 'title', kind: 'text', geometry: { x: width * 0.08, y: height * 0.05, w: width * 0.5, h: 70 }, text: `函数演化：${expression}`, style: { fontSize: 36, bold: true, color: '1F3A5F', align: 'l', fill: 'none', line: 'none' }, editable: true, layer: 2 },
    { object_id: 'label-x', kind: 'text', geometry: { x: width * 0.82, y: zeroY + 12, w: 120, h: 40 }, text: 'x', style: { fontSize: 22, color: '8C9AA8', fill: 'none', line: 'none' }, editable: true, layer: 2 },
    { object_id: 'label-y', kind: 'text', geometry: { x: originX + 14, y: plotTop, w: 120, h: 40 }, text: 'y', style: { fontSize: 22, color: '8C9AA8', fill: 'none', line: 'none' }, editable: true, layer: 2 },
  ];
  const animations = [];
  const step = durationMs / sampleCount;
  for (let i = 0; i < sampleCount; i += 1) {
    const x = xs[i];
    const y = values[i];
    const id = `dot-${String(i + 1).padStart(3, '0')}`;
    objects.push({
      object_id: id,
      kind: 'ellipse',
      geometry: {
        x: originX + x * scaleX - 7,
        y: yFor(y) - 7,
        w: 14,
        h: 14,
      },
      style: { fill: '2E8B7A', line: 'none' },
      editable: true,
      layer: 3,
      continuity_key: 'curve-dot',
    });
    animations.push({
      animation_id: `a-${id}`,
      target_id: id,
      type: 'entrance.fade',
      start_ms: Math.round(i * step * 0.9),
      duration_ms: 180,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
  }
  return {
    scene_id: 'scene-function',
    slide_key: 'function_reveal',
    duration_ms: durationMs,
    transition: { kind: 'fade', duration_ms: 400 },
    objects,
    animations,
    computed: { expression, samples: sampleCount, xMin, xMax, yMin, yMax },
  };
}

export function barGrowth({ data = [], durationMs = 4000, canvas } = {}) {
  if (!Array.isArray(data) || data.length < 2) throw new Error('bar_growth 需要至少两个数据点');
  for (const point of data) {
    if (!Number.isFinite(Number(point.value))) throw new Error('数据值必须是数值');
  }
  const { width, height } = clampCanvas(canvas);
  const max = Math.max(...data.map((point) => Number(point.value)));
  const baseY = height * 0.8;
  const areaHeight = height * 0.55;
  const slot = (width * 0.8) / data.length;
  const barWidth = Math.min(slot * 0.6, 120);
  const objects = [
    { object_id: 'axis', kind: 'line', geometry: { x: width * 0.1, y: baseY, w: width * 0.8, h: 0 }, style: { line: '8C9AA8', lineWidth: 2 }, editable: true, layer: 1 },
    { object_id: 'title', kind: 'text', geometry: { x: width * 0.1, y: height * 0.08, w: width * 0.6, h: 70 }, text: '数据增长', style: { fontSize: 36, bold: true, color: '1F3A5F', fill: 'none', line: 'none', align: 'l' }, editable: true, layer: 2 },
  ];
  const animations = [];
  data.forEach((point, index) => {
    const value = Number(point.value);
    const barHeight = Math.max(2, (value / max) * areaHeight);
    const x = width * 0.1 + slot * index + (slot - barWidth) / 2;
    const id = `bar-${index + 1}`;
    objects.push({
      object_id: id,
      kind: 'rect',
      geometry: { x, y: baseY - barHeight, w: barWidth, h: barHeight },
      style: { fill: index % 2 ? '2E8B7A' : '1F3A5F', line: 'none' },
      editable: true,
      layer: 3,
      data_value: value,
    });
    const labelId = `label-${index + 1}`;
    objects.push({
      object_id: labelId,
      kind: 'text',
      geometry: { x, y: baseY - barHeight - 42, w: barWidth, h: 36 },
      text: `${point.label ?? ''}${point.label ? ' ' : ''}${value}`,
      style: { fontSize: 20, color: '33414F', fill: 'none', line: 'none' },
      editable: true,
      layer: 4,
    });
    const start = Math.round((index / data.length) * durationMs * 0.7);
    animations.push({
      animation_id: `a-${id}`,
      target_id: id,
      type: 'entrance.fade',
      start_ms: start,
      duration_ms: 300,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
    animations.push({
      animation_id: `a-${labelId}`,
      target_id: labelId,
      type: 'entrance.fade',
      start_ms: start + 120,
      duration_ms: 260,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
  });
  return {
    scene_id: 'scene-bars',
    slide_key: 'bar_growth',
    duration_ms: durationMs,
    transition: { kind: 'fade', duration_ms: 300 },
    objects,
    animations,
    computed: { max, bars: data.length },
  };
}

export function particleFlow({ count = 12, durationMs = 5000, lane = 'S', canvas } = {}) {
  if (count < 2 || count > 60) throw new Error('count 需在 2–60 之间');
  const { width, height } = clampCanvas(canvas);
  const tracks = {
    S: { from: [width * 0.12, height * 0.5], to: [width * 0.86, height * 0.5] },
    arc: { from: [width * 0.12, height * 0.7], to: [width * 0.86, height * 0.3] },
  }[lane];
  if (!tracks) throw new Error(`未知路径: ${lane}`);
  const objects = [
    { object_id: 'rail', kind: 'line', geometry: { x: tracks.from[0], y: tracks.from[1], w: tracks.to[0] - tracks.from[0], h: tracks.to[1] - tracks.from[1] }, style: { line: 'C7D2DC', lineWidth: 2 }, editable: true, layer: 1 },
    { object_id: 'inlet', kind: 'rect', geometry: { x: tracks.from[0] - 60, y: tracks.from[1] - 40, w: 60, h: 80 }, style: { fill: '1F3A5F', line: 'none' }, editable: true, layer: 2 },
    { object_id: 'outlet', kind: 'rect', geometry: { x: tracks.to[0], y: tracks.to[1] - 50, w: 60, h: 100 }, style: { fill: 'D98E32', line: 'none' }, editable: true, layer: 2 },
  ];
  const animations = [];
  const step = (durationMs * 0.8) / count;
  for (let i = 0; i < count; i += 1) {
    const id = `particle-${String(i + 1).padStart(3, '0')}`;
    objects.push({
      object_id: id,
      kind: 'ellipse',
      geometry: { x: tracks.from[0] - 12, y: tracks.from[1] - 12, w: 24, h: 24 },
      style: { fill: i % 3 === 0 ? 'D98E32' : '2E8B7A', line: 'none' },
      editable: true,
      layer: 3,
      continuity_key: 'particle',
    });
    const start = Math.round(i * step);
    const travel = Math.round(durationMs - start - 300);
    animations.push({
      animation_id: `a-${id}-in`,
      target_id: id,
      type: 'entrance.fade',
      start_ms: start,
      duration_ms: 200,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
    animations.push({
      animation_id: `a-${id}-move`,
      target_id: id,
      type: 'motion.path',
      start_ms: start + 100,
      duration_ms: Math.max(200, travel - 200),
      params: {
        to: {
          x: (tracks.to[0] - tracks.from[0]) / width,
          y: (tracks.to[1] - tracks.from[1]) / height,
        },
      },
      end_state: 'hold',
      mapping_status: 'approximate',
    });
    animations.push({
      animation_id: `a-${id}-out`,
      target_id: id,
      type: 'exit.fade',
      start_ms: Math.max(0, durationMs - 260),
      duration_ms: 240,
      params: {},
      end_state: 'hide',
      mapping_status: 'exact',
    });
  }
  return {
    scene_id: 'scene-particles',
    slide_key: 'particle_flow',
    duration_ms: durationMs,
    transition: { kind: 'fade', duration_ms: 300 },
    objects,
    animations,
    computed: { count, lane },
  };
}

export function objectReveal({ title = '逐层构建', items = ['第一步', '第二步', '第三步'], durationMs = 4500, canvas } = {}) {
  const { width, height } = clampCanvas(canvas);
  const objects = [
    { object_id: 'headline', kind: 'text', geometry: { x: width * 0.1, y: height * 0.16, w: width * 0.7, h: 90 }, text: title, style: { fontSize: 52, bold: true, color: '1F3A5F', fill: 'none', line: 'none', align: 'l' }, editable: true, layer: 3 },
  ];
  const animations = [
    {
      animation_id: 'a-headline',
      target_id: 'headline',
      type: 'entrance.fade',
      start_ms: 0,
      duration_ms: 500,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    },
  ];
  const cardWidth = (width * 0.72) / items.length;
  items.forEach((label, index) => {
    const id = `card-${index + 1}`;
    objects.push({
      object_id: id,
      kind: 'roundRect',
      geometry: { x: width * 0.1 + index * cardWidth + 10, y: height * 0.42, w: cardWidth - 20, h: height * 0.28 },
      style: { fill: index % 2 ? '2E8B7A' : '1F3A5F', line: 'none' },
      editable: true,
      layer: 2,
    });
    objects.push({
      object_id: `card-label-${index + 1}`,
      kind: 'text',
      geometry: { x: width * 0.1 + index * cardWidth + 20, y: height * 0.5, w: cardWidth - 40, h: 80 },
      text: label,
      style: { fontSize: 30, color: 'FFFFFF', fill: 'none', line: 'none' },
      editable: true,
      layer: 4,
    });
    const start = 500 + index * 450;
    animations.push({
      animation_id: `a-${id}`,
      target_id: id,
      type: 'entrance.fade',
      start_ms: start,
      duration_ms: 350,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
    animations.push({
      animation_id: `a-${id}-grow`,
      target_id: id,
      type: 'emphasis.grow',
      start_ms: start + 350,
      duration_ms: 300,
      params: { scale: 1.04 },
      end_state: 'hold',
      mapping_status: 'exact',
    });
    animations.push({
      animation_id: `a-card-label-${index + 1}`,
      target_id: `card-label-${index + 1}`,
      type: 'entrance.fade',
      start_ms: start + 120,
      duration_ms: 300,
      params: {},
      end_state: 'hold',
      mapping_status: 'exact',
    });
  });
  return {
    scene_id: 'scene-reveal',
    slide_key: 'object_reveal',
    duration_ms: durationMs,
    transition: { kind: 'fade', duration_ms: 300 },
    objects,
    animations,
    computed: { items: items.length },
  };
}

export const TEMPLATES = {
  'math.function_reveal': functionReveal,
  'data.bar_growth': barGrowth,
  'science.particle_flow': particleFlow,
  'mg.object_reveal': objectReveal,
};
