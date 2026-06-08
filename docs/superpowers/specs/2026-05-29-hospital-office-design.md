# 医院办公室主题设计

## 概述

`医院办公室` 是现有 Pixel Office 产品中的明亮风像素办公室主题。它把 OpenClaw agents 表现为一个医院运营团队：用户任务以病例卡的形式出现，agents 会把病例卡在分诊、主诊、会诊、检验、处置、复核、归档和设备运维等环节之间流转。

这不是一个真实医疗诊疗模拟。它是面向产品用户的多 agent 协作隐喻，让拥有不同 agents 的用户能看懂：谁正在工作、任务处于哪个阶段、系统是否需要关注。

该主题后续计划封装为可复用 skill，面向所有 OpenClaw 用户直接提供同一套标准可视化办公室。用户不自定义底图、角色 sprites、区域标注或交互锚点；这些内容由 skill 内置并随版本发布。本项目中的图片、坐标和校准数据应成为标准资产的一部分，而不是临时本地配置。

## 目标

- 新增一个名为 `医院办公室` 的视觉主题。
- 保持底图明亮、干净、亲和。
- 将现有 agent 功能映射为医院办公室岗位，不改变 agent 行为。
- 通过差异化服装、道具、姿态和移动方式提升角色可读性。
- 用病例卡和报告夹展示任务进度，不出现真实患者。
- 复用当前 Pixel Office 架构：office themes、reference-image backgrounds、role sprite profiles 和 navigation graphs。
- 保持主题资产和校准数据版本化、可验证，便于后续打包为共享 skill。

## 非目标

- 不表现真实患者、病床、治疗、伤口或侵入式医疗场景。
- 不加入医疗建议、诊断或医疗效果宣称。
- 不重设计 Pixel Office engine。
- 不替换现有 `科幻办公室` 或 `金融办公室` 主题。
- 不在本设计步骤中实现该主题。
- 不提供普通用户自定义医院办公室地图、角色和区域坐标的能力。

## 产品概念

面向用户展示的主题名为 `医院办公室`。

产品隐喻如下：

- 用户请求是一张病例卡。
- Agents 是职责不同的医院办公室工作人员。
- Agent 移动表现病例在不同工作阶段之间流转。
- 任务完成后，病例卡转化为报告夹。

整体场景应像一个 AI 运营医院：专业、有序、友好。它应避免急诊室式的昏暗和紧张感。视觉气质应接近明亮现代诊所、医院指挥办公室和运营大厅的结合。

## 布局

使用现有 Pixel Office 主题比例和网格假设。29x21 的办公室网格应继续兼容；参考图建议接近当前金融主题尺寸，例如 1633x963，便于复用 reference-image 渲染和导航机制。

地图应使用一条主环形走廊。Agents 沿走廊移动，并通过清晰的门口或开放式工作区进入各科室。

推荐科室：

| 科室 | Agent 角色 | 产品含义 |
| --- | --- | --- |
| 分诊前台 | `frontdesk` | 接收用户请求并生成病例卡 |
| 主诊室 | `main` | 理解请求、决定策略、负责病例主线 |
| 会诊室 | `coordinator` | 协调 subagents 和任务交接 |
| 检验/影像室 | `researcher` | 阅读、搜索、分析和收集证据 |
| 处置室 | `builder` | 执行修改、创建补丁、落地方案 |
| 复核室 | `tester` | 测试、验证、构建和质量检查 |
| 病历归档区 | `writer` | 总结、文档化并准备最终交付 |
| 设备运维室 | `gateway_sre` | 监控 gateway、model、provider 和 alert 健康状态 |

布局应通过视觉标识暴露每个科室，而不是依赖密集文字。可识别物件包括：接待台、会诊桌、影像屏、处置终端、检查清单、报告架、服务器柜和健康状态屏。

## 视觉风格

底图应保持明亮：

- 主色：白色、浅青、浅蓝和柔和灰。
- 点缀色：薄荷绿用于导视，暖黄用于灯光，克制的红色仅用于告警。
- 地面：干净的瓷砖纹理、轻微科室分区色带和柔和路线线条。
- 墙面：玻璃隔断、浅色边框和可读的科室标识。
- 光照：均匀、友好，避免厚重阴影。

主题不应变成单一蓝绿配色。道具和角色点缀色应带来足够变化，同时保持医院身份一致。

## 角色设计

角色应共享同一套医院系统视觉语言，但根据岗位明显区分。角色不能只靠颜色区分。

OpenClaw 用户的 agents 数量、名称和功能来自用户自己的 OpenClaw 配置，因此医院主题不应把角色设计成固定人物阵容。主题只提供功能模板外观：同一功能类别的 agents 可以复用同一个 sprite；真实 agent 名称、职责和状态通过 hover/选中信息展示。无法识别功能类别的自定义 agent 应使用通用兜底形象 `hospital-assistant`，避免因为用户配置变化导致缺失角色素材。

| 角色 | Sprite 名称 | 视觉方向 |
| --- | --- | --- |
| `frontdesk` | `hospital-frontdesk` | 护士/接待形象，浅蓝制服，站在分诊台旁，附近有排队屏 |
| `main` | `hospital-main` | 主治医生，白大褂、明显胸牌，拿病例夹或听诊器 |
| `coordinator` | `hospital-coordinator` | 会诊负责人，白大褂加平板或调度板 |
| `researcher` | `hospital-researcher` | 检验/影像专员，蓝绿色实验服、护目镜、影像屏或样本托盘 |
| `builder` | `hospital-builder` | 处置/实施专员，薄荷绿色手术服，处置终端或工具托盘 |
| `tester` | `hospital-tester` | 质控检验员，青紫色细节，拿检查清单或检测设备 |
| `writer` | `hospital-writer` | 病历管理员，暖白/浅黄点缀，拿报告夹 |
| `gateway_sre` | `hospital-sre` | 医疗设备工程师，深青工作服，靠近设备控制台和状态屏 |
| 未识别/自定义功能 | `hospital-assistant` | 通用医院办公室助理，轻量制服、胸牌、平板或文件夹，不绑定具体专家身份 |

每个角色在游戏缩放尺寸下都应有可读轮廓。道具应尽量在 idle 或 working 姿态中可见。

## 动画和状态设计

医院主题应使用金融主题已经采用的更平滑的 reference-image character path。新角色 sprite 的目标是每个方向 4 到 8 帧行走动画。3 帧 tile-world fallback 只适合作为开发阶段临时占位。

必要状态：

- Idle：符合角色岗位的站立或坐姿。
- Walking：沿走廊专业步行；正常工作时不奔跑。
- Working：在对应岗位的桌面、设备或操作台前工作。
- Reading/searching：researcher 或对应 agent 查看影像屏、病例记录或资料架。
- Building/executing：builder 操作处置终端或处置台。
- Testing/verifying：tester 检查清单、设备或波形。
- Waiting for user：病例卡显示问号气泡；agent 在分诊台或当前科室附近等待。
- Alert：`gateway_sre` 快步走向设备运维室；设备屏出现小型红色波形或十字，但房间整体保持明亮。
- Completed：writer 将病例移到归档区；病例卡变为报告夹并显示绿色完成标记。

## 页面展示

主题选择器标签为 `医院办公室`。

Hover 和选中状态应保持面向产品用户：

- 第一行：用户可读的岗位名，例如 `主诊 Agent`、`检验 Agent`、`复核 Agent` 或 `设备 Agent`。
- 第二行：当前状态，例如 `正在分析病例`、`正在处置`、`正在复核`、`等待用户补充` 或 `已归档`。
- 技术细节可以保留为次级信息：agent id、current tool 和 last active time。

页面中应展示轻量状态物件：

- 活跃任务使用病例卡。
- 完成任务使用报告夹。
- 等待状态使用问号气泡。
- 验证/完成使用 check mark。
- 基础设施或 gateway 问题使用波形告警。
- 岗位状态使用放大镜、检查清单或工具类图标。

Canvas 内避免常驻解释性文案。主题应通过标签、道具、移动和 hover 详情传达含义。

## 架构适配

当前项目已经具备实现该主题所需的结构：

- `lib/pixel-office/themes/officeThemes.ts` 定义 theme metadata、base reference image、sprite names、role profiles、layout、hotspots 和 navigation settings。
- `lib/pixel-office/navigation/officeNavigation.ts` 提供 reference-image navigation graph 模式，可用于医院走廊和科室导航。
- `lib/pixel-office/rooms/roomRegistry.ts` 将 tools 和 roles 映射到 rooms 和 work points。
- `lib/pixel-office/engine/characters.ts` 已跟踪 walking、typing、reading、idle 和 reference-image movement phase。
- `lib/pixel-office/engine/renderer.ts` 已渲染 reference-image sprites，并支持 role sprite profile mapping。

实现时应把医院主题作为现有主题的并列新增项，而不是替换共享 engine 行为。

运行时动效由独立动画系统设计承接，见 `docs/superpowers/specs/2026-05-29-pixel-office-animation-design.md`。本主题设计定义医院办公室“画什么”和“素材如何命名”；动画设计定义角色“怎么走、怎么停、怎么和病例卡/报告夹/设备波形交互”。两者共同服务最终视觉效果，但不应混成一个大模块。

实现阶段预计新增：

- 医院底图资源，放在 `public/assets/pixel-office/generated/` 下。
- 医院角色 sprites，放在 `public/assets/pixel-office/generated/hospital-agents/views/` 下。
- 医院 navigation graph，可新增文件，也可在现有 navigation module 中单独导出。
- 一个新的 `officeThemes` 条目：
  - `id: 'hospital-office'`
  - `name: '医院办公室'`
  - `referenceBaseImagePath` 指向医院地图
  - `referenceAgentSpriteBasePath` 指向医院 sprites
  - `referenceAgentSpriteNames` 包含全部医院角色
  - `agentSpriteProfiles` 将现有 OpenClaw roles 映射到医院 sprites
  - `enableNavigationMovement: true`

## 素材需求

底图：

- 明亮像素风医院办公室背景。
- 推荐参考尺寸：约 1633x963。
- 必须包含布局章节列出的科室。
- 必须包含连续可行走走廊和清晰入口。
- 必须为 agents 和病例卡 overlay 留出足够空地。

角色 sprites：

- `hospital-main`
- `hospital-coordinator`
- `hospital-researcher`
- `hospital-builder`
- `hospital-tester`
- `hospital-writer`
- `hospital-sre`
- `hospital-frontdesk`

每个角色应提供：

- front、back 和 side 静态姿态。
- front、back 和 side 行走序列，推荐 4 到 8 帧。
- 角色常驻工位所需的 seated 或 desk 姿态。
- 至少一个 working 姿态中可见的岗位道具。

状态图标：

- 病例卡。
- 报告夹。
- 等待问号。
- 完成 check。
- 告警波形。
- 放大镜。
- 检查清单。
- 工具/处置图标。

导航数据：

- 主走廊 loop points。
- 科室 door outside/inside points。
- 每个角色的 safe dock points。
- 如果 `main` 和 `coordinator` 共用会诊区，需要 role-specific dock overrides。

可复用 skill 资产契约：

- Skill 内置一套标准医院办公室底图。
- Skill 内置标准角色 sprites 和 role profile 映射。
- Skill 内置经过作者校准的 `walkable`、`blocked`、`occluder` 和 `interactionAnchors` 数据。
- 校准 UI、标注图导入和 JSON 导出属于作者/开发阶段工具，不作为普通用户自定义入口。
- 交互锚点应使用语义 id，便于维护和测试，例如 `registration-staff-anchor`、`waiting-seat-anchor`、`equipment-monitor-anchor`。

## 验收标准

设计可进入实现阶段的标准：

- 主题名固定为 `医院办公室`。
- 场景不出现真实患者，改用病例卡表达任务。
- 每个现有核心 role 都有医院办公室视觉岗位和科室。
- 地图风格保持明亮、干净、面向产品用户。
- 设计能通过现有 theme、sprite 和 navigation systems 实现。
- 素材需求足够明确，可支持手工制图或图像生成。
