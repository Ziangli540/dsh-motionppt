# 动演 MotionPPT

以 PowerPoint 原生动画为载体的矢量动画工作台。工程是可读 JSON，场景、对象、动画都有稳定 ID；编译产物是真实 OOXML 包，形状与 `p:timing` 都是原生节点，可以在 PowerPoint 的选择窗格与动画窗格里继续编辑。

## 工作流

1. `motionppt_project` 建工程，可直接带模板；
2. `motionppt_template` 追加场景，几何与数值由模板计算；
3. `motionppt_patch` 局部修改，`base_revision` 不匹配即拒绝；
4. `motionppt_compile` 编译 PPTX 并回读审计；
5. 在 PowerPoint 中打开，播放并导出视频；
6. `motionppt_render` 给出交接单与真实环境判定；
7. `motionppt_export` 打包工程。

## 数据契约

| 对象 | 关键字段 |
|---|---|
| Project | project_id、revision、canvas、fps、duration_ms、scenes |
| Scene | scene_id、slide_key、duration_ms、transition、objects、animations |
| Object | object_id、kind、geometry{x,y,w,h,rot}、style、text、layer、continuity_key |
| Animation | animation_id、target_id、type、start_ms、duration_ms、params、end_state、mapping_status |
| Patch | patch_id、base_revision、operations |

时间单位统一为整数毫秒；画布坐标是像素，编译时按 6350 EMU/px 换成 DrawingML 单位。

## 能力目录

精确映射：`entrance.appear`、`entrance.fade`、`exit.fade`、`exit.disappear`、`emphasis.rotate`、`emphasis.grow`。
近似映射：`motion.path`（相对位移的单段路径，需用户确认）。
不支持：`motion.path.custom_bezier`、`emphasis.pulse`、`text.range_reveal`、`chart.dynamic`，编译直接报错。

## 实测结论

- PowerPoint 能直接打开本插件生成的 PPTX，无修复提示；82 个形状与 104 条 IR 效果都在，动画窗格合计 192 行，因为可见性效果各占「置位 + 动画」两行。
- 视频时长：三段 5 秒场景在使用 fade 转场时为 17.424 秒，改用 cut 后为 15.048 秒。转场会在 `advTm` 之外额外占用约 0.8 秒/场景，需要精确时长时用 cut。
- `CreateVideoStatus` 轮询返回 3 时文件已完整生成，不能只凭状态码判断失败。

## 限制

- 未接入 PPT Master，也未做已有 PPTX 的动画反向解析；导入第三方 PPTX 需要另建工程。
- 音轨、字幕、旁白同步未实现，`audio.update` / `caption.update` 只改工程字段。
- 逐帧像素比对、任意曲线路径端点误差、并发叠加的实际观感都未验证，报告里单独列为未验证项。
