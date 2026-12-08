/**
 * 原生效果能力目录。status 只有三种取值：
 * exact —— 已按 OOXML 原生节点实现并有结构证据；
 * approximate —— 语义可近似表达，必须经用户确认；
 * unsupported —— 不生成、不静默替换，编译直接报错。
 * 说明：本机未检测到 PowerPoint，播放层证据仍为未验证，见 office.js。
 */
export const EFFECTS = [
  {
    type: 'entrance.appear',
    status: 'exact',
    presetClass: 'entr',
    presetID: 1,
    params: {},
    note: 'p:set 直接把对象置为可见，零时长',
  },
  {
    type: 'entrance.fade',
    status: 'exact',
    presetClass: 'entr',
    presetID: 10,
    params: {},
    note: 'p:animEffect transition="in" filter="fade"',
  },
  {
    type: 'exit.fade',
    status: 'exact',
    presetClass: 'exit',
    presetID: 10,
    params: {},
    note: 'p:animEffect transition="out"，结束后置隐藏',
  },
  {
    type: 'exit.disappear',
    status: 'exact',
    presetClass: 'exit',
    presetID: 1,
    params: {},
    note: 'p:set style.visibility=hidden',
  },
  {
    type: 'emphasis.rotate',
    status: 'exact',
    presetClass: 'emph',
    presetID: 8,
    params: { degrees: 'number，正负表示方向' },
    note: 'p:animRot by=角度×60000',
  },
  {
    type: 'emphasis.grow',
    status: 'exact',
    presetClass: 'emph',
    presetID: 6,
    params: { scale: 'number，1 为原尺寸' },
    note: 'p:animScale to/a:pt，单位 1/100000',
  },
  {
    type: 'motion.path',
    status: 'approximate',
    presetClass: 'path',
    presetID: 2,
    params: { to: '{x,y} 画布比例的相对位移', path: '自定义 path 字符串' },
    note: '使用 animMotion 相对路径；多段贝塞尔需先在 PowerPoint 实测端点，暂只保证单段直线路径',
  },
  {
    type: 'motion.path.custom_bezier',
    status: 'unsupported',
    note: '任意贝塞尔路径未在本机验证端点与回退状态，不生成',
  },
  {
    type: 'emphasis.pulse',
    status: 'unsupported',
    note: '脉冲需要颜色/尺寸关键帧组合，未验证',
  },
  {
    type: 'text.range_reveal',
    status: 'unsupported',
    note: '文本范围动画不属于当前原生映射范围',
  },
  {
    type: 'chart.dynamic',
    status: 'unsupported',
    note: '原生图表细粒度播放序列未验证',
  },
];

export function effectStatus(type) {
  const found = EFFECTS.find((effect) => effect.type === type);
  return found ? found.status : 'unsupported';
}

export function requireEffect(type) {
  const found = EFFECTS.find((effect) => effect.type === type);
  if (!found) throw new Error(`效果不在能力目录中: ${type}`);
  if (found.status === 'unsupported') throw new Error(`效果未验证，拒绝编译: ${type}`);
  return found;
}
