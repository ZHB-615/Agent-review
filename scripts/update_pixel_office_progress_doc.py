# -*- coding: utf-8 -*-
from pathlib import Path

from docx import Document
from docx.shared import Pt


def find_target_doc() -> Path:
    desktop = Path.home() / "Desktop"
    candidates = [
        path
        for path in desktop.glob("*.docx")
        if ("openclaw" in path.name.lower() or "datatable" in path.name.lower())
        and "backup-before" not in path.name
    ]
    if not candidates:
        raise SystemExit("target docx not found")
    return candidates[0]


def restore_backup(target_path: Path) -> Path:
    backup_path = target_path.with_name(
        target_path.stem + "-backup-before-20260603-pixel-office.docx"
    )
    if backup_path.exists():
        target_path.write_bytes(backup_path.read_bytes())
    else:
        backup_path.write_bytes(target_path.read_bytes())
    return backup_path


def append_section(doc: Document) -> None:
    if len(doc.paragraphs) > 1 and "性质：滚动日志" in doc.paragraphs[1].text:
        doc.paragraphs[1].text = (
            "性质：滚动日志（2026-05-27 起）｜最近更新：2026-06-03｜"
            "测试数据：/home/su/Downloads/ToDesk｜补充：像素办公室公网演示与医院工作流优化"
        )

    section_title = "七、2026-06-03 像素办公室公网演示与医院工作流优化"
    existing_text = "\n".join(para.text for para in doc.paragraphs)
    if section_title in existing_text:
        return

    doc.add_paragraph("")
    title_para = doc.add_paragraph(section_title)
    title_para.style = "Heading 1"

    sections = [
        (
            "1. 背景与问题",
            [
                "目标从单纯远程部署 datatable/OpenClaw，扩展为面向用户演示的可视化产品：在 /pixel-office 中用医院办公室展示多 agent 协作、房间分配、角色身份与运行状态。",
                "用户侧 Linux / cpolar 公网页面暴露的问题包括：main 与 datatable 等角色形象混淆、横向移动朝向异常、医院主题加载慢或空白、小助手穿墙/卡顿、以及公网下人物精灵偶发不显示。",
                "这些问题对最终用户不可解释，不能只停留在诊断报告，需要在产品层直接修正：默认打开即可看到医院办公室、角色形象正确、小助手动线可见且不污染真实 agent 数据。",
            ],
        ),
        (
            "2. 完全自适应 Agent 视觉分配",
            [
                "建立并强化 AgentVisualProfileResolver 思路：不依赖固定 main/datable/researcher 命名，而是综合 agentId、displayName/name、description、tools、capabilities、systemRoleType 与可选用户配置。",
                "身份归一化支持 openclaw:datable、runtime:db-agent 等运行时前缀；保留原始 id 用于显示，canonical id 用于匹配与稳定分配。",
                "优先级调整为：用户显式配置、systemRoleType、canonical agentId 精确匹配、工具/能力/描述证据、未知 agent 稳定分配池。后续强调不能只靠名字判断，未知业务也要稳定分散到不同形象和房间。",
                "房间路由和 renderer 统一使用 resolver 输出，避免导航一套逻辑、渲染一套逻辑造成 main/datatable 混用形象。",
            ],
        ),
        (
            "3. 医院主题与演示工作流",
            [
                "医院办公室被设置为当前演示默认主题，使用优化后的 4K WebP 背景资源 hospital-office-v3-4k.webp，减少公网加载压力。",
                "新增医院主题工作流演示层：小助手不进入真实 characters agent 列表，只作为表现层 courier/assistant，避免污染真实 runtime、调试数据和 agent 数量。",
                "main 未工作时，小助手在各自房间内巡检、查资料、看屏幕、核对药品/检验/影像/处置记录；main 工作时，小助手从各房间沿预设可走路线向 main 房间传递信息。",
                "根据用户标注的路线和导出的遮挡/可走区域配置，接入 hospitalWorkflowRoutes 与 hospitalWorkflowPatrolStops，让小助手可从 imaging、lab、pharmacy、treatment 等房间到达 main 房间。",
                "后续又优化了小助手在房间内的活动范围：从两点徘徊改为多个准确停靠点，并加入和房间场景交互的停顿动作。",
            ],
        ),
        (
            "4. 动线、遮挡与性能修复",
            [
                "针对小助手穿墙、重叠、停在不可走区域的问题，结合用户两次导出的遮挡区与可走区配置，维护 hospitalOfficeV2Mask.json，并在 map runtime 中使用可走点、遮挡层和巡检停靠点。",
                "针对小助手去 main 途中卡顿，优化移动逻辑，避免每个 waypoint 停顿；采集状态下避免重路径计算，派送状态使用预设线路，减少公网演示时的随机卡顿。",
                "针对 cpolar 公网角色不显示，定位到医院主题一次性请求 170+ 个精灵 PNG，公网下部分失败导致 sprites.length === 0。修复为按角色渐进加载：先加载 front/side/back 三核心视图，成功即显示；walk/working/seated 作为后台补充；去掉 walk-*-0/1/2/3 批量帧加载；失败最多重试 3 次。",
                "补充资源版本号 PIXEL_OFFICE_GENERATED_ASSET_VERSION，强制刷新 generated 资源，避免 Edge/cpolar 继续展示旧 sprite 或旧背景。",
            ],
        ),
        (
            "5. 今日最终问题与快速修复",
            [
                "用户在 cpolar 页面发现 main 显示为深绿色 SRE 人物。排查发现 hospital-main 素材本身是白大褂，问题来自渲染链路没有把统一解析后的 agentRoleKey 传入 sprite resolver，以及浏览器可能缓存旧资源。",
                "已修复 renderer -> resolveThemeAgentSpriteId 调用，新增 agentRoleKey 输入，并让 resolver 优先使用 agentRoleKey，再考虑 legacy profileId 和 label。新增测试覆盖“main 即使带有旧 spriteId，也应解析为 hospital-main”。",
                "重启本地 3000 后，cpolar /pixel-office 与 hospital-main-front.png 均返回 200。当前公网地址仍为 https://6a3a60a3.r6.cpolar.cn/pixel-office。",
            ],
        ),
        (
            "6. 验证记录",
            [
                "通过 node --test tests/pixel-office/agentIdentity.test.ts，覆盖 main/datatable 区分、运行时前缀归一化、未知 agent 稳定分配、agentRoleKey 优先级。",
                "通过 node tests/pixel-office-themes.test.mjs，覆盖医院办公室默认主题、WebP 背景、医院角色 sprite 目录和主题映射。",
                "通过 node tests/pixel-office-hospital-workflow-demo.test.mjs 与 node tests/pixel-office-hospital-runtime.test.mjs，验证医院工作流演示与 runtime 行为。",
                "通过 npx tsc --noEmit 与 npm run build；Next.js build 成功后已启动生产服务到本机 3000。",
                "本地 http://127.0.0.1:3000/pixel-office 返回 200；公网 https://6a3a60a3.r6.cpolar.cn/pixel-office 返回 200；关键医院精灵资源返回 200。",
            ],
        ),
        (
            "7. 当前结论与后续建议",
            [
                "今日重点不只是修 UI，而是把像素办公室从固定命名 demo 推向用户产品：不同用户、不同 agent 命名和不同业务下，仍应稳定分配角色形象、房间、朝向和演示动线。",
                "公网演示应继续控制资源请求量：医院角色优先使用核心三视图渐进显示，避免大量 PNG 帧并发；必要时后续可合并 spritesheet 或改 WebP/atlas。",
                "演示前建议刷新浏览器缓存（Ctrl+F5），确认 cpolar 仍转发本机 3000；如换端口或重启 cpolar，需要重新验证 /pixel-office、背景 WebP 和 hospital-main-front.png。",
                "下一步可继续做两类优化：一是把小助手信息交付动作做得更清晰（到达 main 后短暂停顿、气泡、淡出再回房间）；二是为 Claude Code engine 接入真实事件源，目前可先使用 demo 事件池。",
            ],
        ),
    ]

    for heading, items in sections:
        heading_para = doc.add_paragraph(heading)
        heading_para.style = "Heading 2"
        for item in items:
            item_para = doc.add_paragraph(item)
            try:
                item_para.style = "List Bullet"
            except Exception:
                pass


def main() -> None:
    target_path = find_target_doc()
    backup_path = restore_backup(target_path)
    doc = Document(target_path)
    append_section(doc)
    for paragraph in doc.paragraphs:
        for run in paragraph.runs:
            if run.font.size is None:
                run.font.size = Pt(10.5)
    doc.save(target_path)
    print(f"updated={target_path}")
    print(f"backup={backup_path}")


if __name__ == "__main__":
    main()
