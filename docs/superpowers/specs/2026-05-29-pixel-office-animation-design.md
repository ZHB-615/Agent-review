# Pixel Office 动画系统优化设计

## 概述

本设计用于优化 OpenClaw Pixel Office，重点解决医疗办公室主题中角色走路生硬、状态切换突兀、场景交互不足的问题。

项目当前已经具备自研 Canvas 渲染、theme metadata、reference-image 背景、navigation graph、role sprite profile 和 agent 状态同步。动画观感差的核心原因不是 Canvas 技术路线本身，而是运动、帧动画和交互反馈没有被抽象成稳定层级。

本轮优化采用渐进式方案：保留自研 Canvas，引入独立的 motion、animation 和 interaction 层。第一阶段优先改善医疗办公室，但设计应能复用于金融办公室、科幻办公室和后续主题。

长期目标是把这套医疗办公室视觉/动画能力沉淀为可复用 skill，供所有用户直接使用同一套标准可视化办公室。因此实现不能依赖个人本地临时路径或人工猜测坐标；标准底图、角色、区域标注、交互锚点和导出 JSON 应作为 skill 内置资产/配置交付，用户只使用这套可视化办公室，不提供自定义办公室编辑能力。

本设计和 `docs/superpowers/specs/2026-05-29-hospital-office-design.md` 配套使用。医院办公室设计定义正式底图、角色、科室和素材命名；本设计定义这些素材在运行时如何移动、切帧、停靠和反馈任务状态。另一个工作流如果正在生成底图和角色，应优先保留正式素材，本设计不要求生成或覆盖素材文件。

## 目标

- 让角色移动更流畅自然，减少直线匀速、瞬间转向和到点硬停。
- 让走路帧和实际位移同步，避免脚步频率与移动速度脱节。
- 让角色到达工位或交互点后有短暂停顿、转身和工作动作。
- 让医疗办公室通过病例卡、报告夹、设备波形、检查清单等物件体现任务流转。
- 保持现有 Pixel Office 分层，不破坏 theme、navigation、sprite 和 agent bridge 结构。
- 为后续主题提供可复用的动画配置接口。
- 为后续封装为公开/共享 skill 保留清晰的内置资产契约、校准数据格式和发布流程。

## 非目标

- 不在第一阶段迁移到 Phaser、PixiJS 或其他 game studio 插件。
- 不重写 `OfficeState`、theme registry 或 agent 状态同步。
- 不把 Pixel Office 改造成完整小游戏。
- 不要求一次性补齐所有角色的新 sprite 素材。
- 不引入真实医疗诊疗、患者、伤口或医疗效果表达。
- 不暴露面向普通用户的自定义底图、角色或坐标编辑流程；校准是作者/开发阶段能力。

## 推荐技术路线

采用现有 Canvas 渲染器加动画层的方式。

原因：

- 当前工程的业务状态和主题系统已经围绕 Canvas 建好，直接迁移会扩大风险。
- 影响观感的关键点在运动曲线、帧推进、状态过渡和交互热点，这些可以在现有架构内解决。
- 医疗办公室需要的是产品可视化的空间感，不需要 Phaser 级别的碰撞、物理和游戏场景系统。
- PixiJS 可作为第二阶段选项，等 sprite 数量、粒子、滤镜和层级复杂度明显超过 Canvas 管理成本后再评估。

## 架构设计

新增三类职责边界。

### Motion 层

Motion 层负责角色的位置、朝向、速度和路径进度。

建议新增模块：

- `lib/pixel-office/engine/motion.ts`

核心职责：

- 将 tile path 和 reference-image navigation path 统一成 movement segments。
- 基于距离推进移动，而不是在多个文件里重复手写插值。
- 支持缓入缓出，角色启动和停止不再突兀。
- 支持拐角转向缓冲，角色接近转角时提前切换朝向或短暂过渡。
- 支持轻微路径圆滑，减少 reference-image 路径上的机械折线感。
- 提供到达回调所需的状态，例如 `arrived`、`segmentChanged`、`turning`。

第一阶段不需要复杂曲线库。可先使用轻量函数：

- `smoothstep(t)` 用于启动和停止。
- `lerpPoint(a, b, t)` 用于段内位置。
- `distanceBasedPhase += movedPx / pixelsPerCycle` 用于步态同步。

### Animation 层

Animation 层负责角色 sprite 帧选择和状态节奏。

建议新增模块：

- `lib/pixel-office/engine/animation.ts`

核心职责：

- 将 `getCharacterSprite` 从单纯读取 `ch.state + ch.frame` 扩展为读取 animation intent。
- Walk 帧按实际移动距离推进，而不是只用 `WALK_FRAME_DURATION_SEC`。
- Idle、working、reading、testing、alert 等状态可以有不同 frame profile。
- 支持角色到达工位后的短过渡状态，例如 `arrive-turn`、`settle`、`work-loop`。
- 兼容现有 4 帧 walk sprites；如果某主题有 8 帧 walk sprites，则自动使用更多帧。

第一阶段保留 `CharacterState.IDLE/WALK/TYPE` 的外部语义，不强迫全项目改成复杂状态机。内部可新增可选字段：

- `animationIntent`
- `animationPhase`
- `transitionTimer`
- `lastMovementPx`

这些字段只用于渲染和动效，不改变 agent 业务状态。

实现时应二选一：要么采用扁平字段 `animationIntent`、`animationPhase`，要么采用下方数据结构里的 `animation.intent`、`animation.phase`。第一阶段推荐使用嵌套对象，便于把动画运行时数据和现有角色业务字段分开。

### Interaction 层

Interaction 层负责角色到达热点后的场景反馈。

建议新增模块：

- `lib/pixel-office/engine/interactions.ts`

核心职责：

- 将 theme 中的房间、工位、工具类型映射为交互动作。
- 在角色到达医疗办公室科室时触发轻量 overlay 或 room prop animation。
- 管理交互生命周期：进入、循环、结束。
- 避免把医疗主题逻辑硬编码进 renderer。

医疗办公室第一批交互：

| 角色/状态 | 交互表现 |
| --- | --- |
| `frontdesk` 等待任务 | 分诊台出现病例卡或问号气泡 |
| `main` 工作中 | 主诊室病例卡打开，角色面向桌面 |
| `coordinator` 协调 | 会诊桌出现多个小任务卡片 |
| `researcher` 阅读/搜索 | 影像屏或资料架出现扫描/放大镜动效 |
| `builder` 执行 | 处置终端有工具闪烁或进度条 |
| `tester` 验证 | 检查清单逐项点亮 |
| `writer` 完成 | 病例卡变为报告夹并进入归档区 |
| `gateway_sre` 告警 | 设备屏出现红色波形，角色快步到设备间 |

## 数据结构

`Character` 可增加少量可选字段，保持向后兼容：

```ts
interface Character {
  motion?: {
    segmentIndex: number
    segmentProgress: number
    speedPxPerSec: number
    previousX: number
    previousY: number
    movedPxThisFrame: number
    isTurning: boolean
    arriveTimer: number
  }
  animation?: {
    intent: 'idle' | 'walk' | 'typing' | 'reading' | 'working' | 'testing' | 'alert' | 'settle'
    phase: number
    frame: number
    transitionTimer: number
  }
  activeInteraction?: {
    id: string
    kind: string
    age: number
    duration: number
  }
}
```

如果实现时觉得嵌套对象改动过大，也可以先用扁平字段，但应把读写逻辑集中在新模块中，不继续扩大 `characters.ts` 的职责。

## 渲染适配

`renderer.ts` 应继续负责画面绘制，但不负责决定角色为什么进入某个动画。

建议调整：

- `renderReferenceSpriteAgents` 读取 animation 层输出的 frame index。
- 医疗办公室的病例卡、报告夹、波形、检查清单作为 interaction overlays 渲染。
- Z-sort 仍按角色脚底或交互物件 anchor 排序。
- 不在 Canvas 内放常驻解释性文案，避免画面变成说明书。

## 实施顺序

第一阶段：运行时动画基础

- 新增 `motion.ts`，抽出 reference-image 和 tile-world 的移动推进逻辑。
- 新增距离驱动的 walk phase。
- 增加启动/停止 smoothstep。
- 增加到达后的 `settle` 短暂停顿和转向。

第二阶段：医疗办公室交互

- 新增 `interactions.ts`。
- 给医疗主题配置第一批 interaction hotspot。
- 渲染病例卡、报告夹、设备波形和检查清单 overlay。
- 将 `gateway_sre` 告警速度和目标房间表现做成配置。

第三阶段：素材和验收

- 允许 4 帧和 8 帧角色行走序列共存。
- 为缺少帧的角色提供稳定 fallback。
- 用 Playwright 或截图脚本捕获移动过程，检查角色是否非空、路径是否稳定、overlay 是否在正确位置。

## 测试策略

单元测试：

- Motion segment 进度计算。
- smoothstep 不越界。
- 距离驱动 walk phase 在不同 `dt` 下稳定。
- 到达目标后状态只触发一次。
- interaction 生命周期进入、循环、结束。

集成测试：

- 医疗办公室主题加载后角色能沿 navigation graph 移动。
- 切换 agent 工作状态时不会丢失角色或卡死在路径中。
- 缺失医疗 sprite 帧时 fallback 到已有静态姿态。

视觉验证：

- 捕获角色走路 1 到 2 秒的连续截图。
- 检查脚步频率和速度是否匹配。
- 检查到达工位后是否有停顿和朝向调整。
- 检查病例卡、报告夹、设备波形不遮挡角色标签和主要 UI。

## 验收标准

- 医疗办公室角色移动不再明显硬停硬转。
- 角色走路帧与移动速度保持一致。
- 至少四类医疗办公室交互可见：病例卡、检查清单、报告夹、设备波形。
- `characters.ts` 中的移动逻辑明显减少或集中委托给 motion 层。
- `renderer.ts` 不包含大段医疗业务判断。
- 没有引入 Phaser/PixiJS 依赖。
- 现有 Pixel Office 主题仍可正常渲染。

## 后续评估点

当以下条件出现时，再评估 PixiJS：

- 同屏 sprite 和 overlay 数量明显增加，Canvas 手写 z-sort 和缓存变复杂。
- 需要大量粒子、滤镜、光效或 shader 风格效果。
- 需要更强的 scene graph 和容器层级管理。

Phaser 仅在 Pixel Office 要变成完整游戏化模块时再考虑。
