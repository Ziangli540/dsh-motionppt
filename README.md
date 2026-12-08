# MotionPPT 动演

<p align="center">
  <img src="docs/assets/deck-overview.png" alt="四页真实编译结果：函数演化、数据增长、粒子流动、逐层构建" width="100%">
  <br>
  <sub>上面四页由本插件编译、PowerPoint 打开、逐页导出，没有 PS，也没有贴图。</sub>
</p>

<p align="center">
  <a href="LICENSE"><img alt="license" src="https://img.shields.io/badge/license-MIT-2f7d6b?style=for-the-badge"></a>
  <img alt="node" src="https://img.shields.io/badge/node-%E2%89%A5%2020-1a1f27?style=for-the-badge">
  <img alt="deps" src="https://img.shields.io/badge/runtime_deps-0-1a1f27?style=for-the-badge">
  <img alt="tests" src="https://img.shields.io/badge/tests-11-2f7d6b?style=for-the-badge">
  <img alt="shapes" src="https://img.shields.io/badge/bitmaps-0-d98e32?style=for-the-badge">
</p>

<p align="center">
  <a href="#安装">安装</a> ·
  <a href="#五分钟上手">五分钟上手</a> ·
  <a href="#编译链路">编译链路</a> ·
  <a href="#八个工具">八个工具</a> ·
  <a href="#真实输出">真实输出</a> ·
  <a href="#边界">边界</a> ·
  <a href="#开发与复现">开发与复现</a>
</p>

用一条统一的时间轴 JSON 生成**原生可编辑**的 PowerPoint 矢量动画：对象级效果写进 `p:timing`，形状写进 DrawingML，全程不调用 Office，也不生成整页位图。DeepSeek Harness 独立插件 Bundle，也可以单独当编译器用。

## 安装

前置：DeepSeek Harness，版本需支持插件 Bundle；本机 Node.js ≥ 20。**运行时零依赖**，不需要 `npm install`，不需要装 Office，也不需要联网。

```bash
git clone https://github.com/Ziangli540/dsh-motionppt.git
```

打开 **Plugins → Add plugin**，选中克隆下来的目录；或者让 agent 调 `plugin_manager` 的 `install_bundle`，`target` 传该目录的绝对路径。

装完新开一个会话，看到 8 个 `motionppt_*` 工具即为成功：

```
motionppt_status  motionppt_project  motionppt_template  motionppt_patch
motionppt_compile motionppt_audit    motionppt_render    motionppt_export
```

工程数据默认写到 `~/DSH-Workbenches/motionppt`，要换位置就在插件行的配置里设 `dataRoot`。数据不进插件包，升级插件不动你的稿子。

## 五分钟上手

```text
1. motionppt_status      看环境、能力目录、已有工程
2. motionppt_project     action: create，project_id: demo
3. motionppt_template    template: data.bar_growth，params: {title, data}
4. motionppt_compile     产出 build/rev-N/timeline.pptx
5. motionppt_audit       回读形状数、效果数、目标对应、时长
6. motionppt_render      判定能否自动化导出 MP4，给人工交接单
```

编译返回的是真实审计结果，不是「成功」两个字：

```json
{ "status": "compiled", "slides": 1, "bytes": 6637,
  "audit": { "ok": true, "totals": { "shapes": 8, "effects": 6 }, "issues": [] } }
```

## 编译链路

<p align="center">
  <img src="docs/assets/pipeline.png" alt="时间轴 IR → 结构校验 → DrawingML → p:timing → 回读审计" width="100%">
</p>

五段各有明确的拒绝条件，出错在编译期报，不留到用户打开 PowerPoint 才发现：

| 阶段 | 做什么 | 失败时 |
|:--|:--|:--|
| 结构校验 | 效果是否已验证、目标是否存在、同属性时序是否重叠、时长与坐标是否越界 | 一次列出全部错误，拒绝编译 |
| 形状层 | 每个对象一个原生形状，画布像素换算成 EMU，负宽高折成 `flipH`/`flipV` | 几何不是数值、超出画布四倍范围直接报错 |
| 时间轴层 | 绝对时刻换算成 `withEffect` / `afterEffect`，`grpId` 与 `p:bldLst` 同步写入 | 效果结束时间超出场景时长时报错 |
| 打包 | 重写 zip 时间戳，同输入同字节 | — |
| 回读审计 | 解包核对形状数、效果数、`p:spTgt` 与形状 ID 对应、负尺寸与飞出画布的坐标 | 任一不符即 `ok: false` |

## 八个工具

| 工具 | 作用 | 留下来的东西 |
|:--|:--|:--|
| `motionppt_status` | 探测 PowerPoint、FFmpeg、交互桌面；能力目录；工程列表 | 如实报告哪些能自动、哪些要人工 |
| `motionppt_project` | 建工程、列工程、读工程 | 递增 revision 与修订副本 |
| `motionppt_template` | 追加参数化场景：函数呈现、柱状增长、粒子流动、逐层构建 | 几何与数值由代码算出，不是手搓坐标 |
| `motionppt_patch` | 结构化 Patch 的校验与应用，带 `base_revision` 乐观锁 | 版本不一致直接拒绝 |
| `motionppt_compile` | 编译原生 PPTX 并回读审计 | `timeline.pptx` + `build.json` |
| `motionppt_audit` | IR 审计、时间轴轨道、已编译包回读审计 | 每个对象的忙闲区间 |
| `motionppt_render` | 渲染可行性判定与人工交接单 | 不伪造视频；环境不足时明说 blocked |
| `motionppt_export` | 工程包导出 | 工程 JSON、时间轴、PPTX、构建报告 |

## 真实输出

四页演示稿由 `scripts/readme-assets.mjs` 生成，统计与审计都来自这次编译：

| 页 | 模板 | 原生形状 | IR 效果 | 动画窗格行 |
|:--|:--|--:|--:|--:|
| 1 | `math.function_reveal`（sine，48 采样） | 58 | 48 | 96 |
| 2 | `data.bar_growth`（6 组数据） | 19 | 12 | 24 |
| 3 | `science.particle_flow`（14 个粒子，arc 路径） | 23 | 42 | 70 |
| 4 | `mg.object_reveal`（四张卡片） | 14 | 12 | 20 |

合计 4 场景 / 114 个原生对象 / 114 条 IR 效果 / 18.8 秒，审计 `issues: []`；PowerPoint 打开无修复提示，四页导出 1920×1080 的 PNG，越界形状 0 个。四页各带一条页眉色带与页脚，也是原生形状，不是背景图。
动画窗格行数比 IR 效果数多，是因为每个可见性效果在窗格里表现为「置位 0.001s」加「动画 0.18s」两行，路径效果占单行。

<p align="center">
  <img src="docs/assets/slide-01.png" alt="函数演化：正弦曲线逐点淡入" width="49%">
  <img src="docs/assets/slide-02.png" alt="数据增长：六根柱子依次生长，标签跟随" width="49%">
  <br>
  <img src="docs/assets/slide-03.png" alt="粒子流动：十四颗粒子沿斜向路径淡入、位移、淡出" width="49%">
  <img src="docs/assets/slide-04.png" alt="逐层构建：四张卡片依次出现并轻微放大" width="49%">
</p>

更早的一次原型构建记在 [`audit/evidence-render.json`](audit/evidence-render.json)：3 场景、82 个对象、104 条 IR 效果，动画窗格 192 行（每个可见性效果占「置位 + 动画」两行），fade 转场实测 17.424 秒、cut 转场 15.048 秒，都是 1920×1080 单视频轨。

## 能力目录

`motionppt_status` 会给出当前机器的真实映射状态，编译期只放行 `exact` 与 `approximate`：

| 效果 | 状态 | 说明 |
|:--|:--|:--|
| `entrance.appear` `entrance.fade` `exit.fade` `exit.disappear` | exact | 可见性置位与淡入淡出 |
| `emphasis.rotate` `emphasis.grow` | exact | `animRot` 角度、`animScale` 百分比 |
| `motion.path` | approximate | 单段直线位移；多段贝塞尔端点需先在 PowerPoint 实测 |
| `motion.path.custom_bezier` `emphasis.pulse` `text.range_reveal` `chart.dynamic` | unsupported | 未验证，直接拒绝编译，不静默降级 |

## 边界

- 播放效果不做像素级比对，只做到结构与时序对账；自动导出的 MP4 需要桌面版 PowerPoint 人工执行。
- `motion.path` 是近似映射，路径端点以本机实测为准。
- 音画同步未验证；无音轨工程不生成音频。
- 不注册服务、不常驻 COM。Microsoft 不支持无人值守的 Office 服务端自动化，本插件也不假装支持。

## 开发与复现

```bash
node --test tests/motionppt.test.mjs     # 11 个用例
node scripts/e2e.mjs                    # 端到端：3 场景 / ≥50 对象 / ≥100 效果 / 审计干净
node scripts/readme-assets.mjs          # 生成 README 用的演示稿 build/readme/readme-deck.pptx
powershell -File scripts/export-slides.ps1 -Pptx build/readme/readme-deck.pptx -OutDir docs/assets
python scripts/contact-sheet.py docs/assets docs/assets/deck-overview.png
```

`scripts/export-slides.ps1` 需要桌面版 PowerPoint；没有 Office 的机器上这一步会报错退出，不会生成占位图。配图的 HTML 源在 `scripts/artwork/`，用无头 Chrome 渲染后由 `scripts/trim-image.py` 裁掉多余留白。

## 目录

```
index.js                 插件入口：注册 8 个工具
src/ir.js                时间轴 IR 校验、冲突检测、统计
src/ooxml.js             DrawingML 与 p:timing 片段
src/pptx.js              打包成 PPTX
src/audit.js             回读审计
src/templates.js         四个参数化场景模板
src/project.js           工程存储与 Patch 应用
src/office.js            环境探测
docs/assets/             README 配图
docs/DETAIL.md           插件详情页
audit/evidence-render.json  一次真实构建的证据
scripts/                 配图生成、端到端、Office 导出
tests/                   11 个用例
```

## 许可

MIT，见 [LICENSE](LICENSE)。
