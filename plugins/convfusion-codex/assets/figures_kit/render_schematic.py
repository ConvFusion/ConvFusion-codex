#!/usr/bin/env python3
r"""科研论文示意图渲染器：由**实测文字尺寸**驱动的布局 + **程序化出厂校验**。

## 边界（与 Diagram-IR 渲染器同一分工）

> Agent 决定 **画什么**（节点/连线/车道/标注 → JSON），渲染器决定 **怎么画**。

读 stdin 里的 JSON spec，输出到论文的 `figures/` 与 `latex/figures/`。
本文件是 `research_schematic` 的**唯一绘图实现**，随插件发行，
所以任何工作区都用同一套样式，不再出现"某个工作区自己一份 kit"。

## 本课题组固定样式（Paper 1 定稿 2026-10-07）

  · 白底 `#ffffff`、近黑边框 `#1b1b1f`、线宽 1.15、小圆角；
  · 框内两层排版：**粗体标题 8.6pt + 灰描述 7.0pt**（不用一行超长标签）；
  · 强调边框只给关键对象：`accent` 蓝 `#1565c0`、`reject` 红 `#b3261e`；
  · 布局不手填像素坐标：行/列给**比例**，框高由实测文字行数算出；
  · 交付前跑 `assert_clean()`：文字在框内 / 任意两段文字不重叠 / 框不重叠 / 连线不穿非端点框。

## spec（stdin JSON）

```json
{
  "paperId": "paper-d2-method",
  "name": "fig_lhrdp_overview",
  "title": "LH-RDP and Decision Replay",
  "size": [3.30, 1.90],
  "margin": [0.12, 0.10, 0.12, 0.10],
  "grid": { "cols": [0.17, 0.50, 0.83], "rows": [0.28, 0.72] },
  "nodes": [
    { "id": "state", "col": 1, "row": 1, "label": "research state", "desc": "…", "role": "normal" }
  ],
  "edges": [
    { "id": "e1", "from": "state", "to": "decision" },
    { "id": "fb", "from": "replay", "to": "state", "route": "over" }
  ],
  "note": "可选的一行灰字说明"
}
```

`edges[].route`：`auto`（默认，按两框相对位置直接连）/ `v`（上下叠放的框，竖直相接）/ `down`（同列向下）/
`back`（从右侧绕行）/ `over`（`from` 的下边 → 顶部走廊 → `to` 的上边，回边专用）。

**泳道（swimlane）**：声明 `lanes:[{id,label}]` 并给框写 `nodes[].lane` —— 车道矩形与车道高由
**成员框的实测尺寸**推出，画布高度由内容算出（不填坐标）；没有 `lane` 的框构成底部「带」。
车道感知走线：`rowgap`（跨车道间隙，从**朝向目标的那一面**出发，`enterOffset` 可平移入口）、
`outer`（车道外侧走廊 + 顶部反馈带，`side`/`belt` 让两条回路各行其道）；两者的净空都从**车道边框**
起算，因此「车道名压框」「走线贴车道边框」两条出厂断言由构造保证。`points`（英寸）是折点逃生口。
完整样板：`assets/figures_kit/examples/lanes_feedback.json`（8 框 / 2 泳道 / 两条反馈回路）。
"""
from __future__ import annotations

import json
import shutil
import sys
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

sys.path.insert(0, str(Path(__file__).resolve().parent))
try:
    from figures_kit import BOX_PAD, INK, MUT, ACC, ACC2, REJ, ROLES, Sheet, register_roles  # noqa: E402
except ImportError:  # pragma: no cover - 交给上层报错
    raise SystemExit("figures_kit.py 未随包发行：找不到 assets/figures_kit/figures_kit.py")

RESULT_PREFIX = "@@SCHEMATIC@@ "


class RenderError(RuntimeError):
    """结构性错误（IR 不合法），由上层转成工具返回值。"""


def _fail(msg: str) -> None:
    raise RenderError(msg)


def _grid_positions(spec: dict) -> tuple[dict[int, float], dict[int, float]]:
    size = spec.get("size") or [3.3, 1.9]
    margin = spec.get("margin") or [0.12, 0.12, 0.12, 0.12]
    grid = spec.get("grid") or {}
    cols = grid.get("cols") or spec.get("cols")
    rows = grid.get("rows") or spec.get("rows")
    if not cols or not rows:
        if spec.get("lanes"):
            _fail(
                "泳道图需要 cols（列中心比例数组），但**不要**给 rows："
                "车道本身决定每行 y，给了 rows 会切到 grid 摆放模式，"
                "不同车道里同一 col/row 的框会叠在一起。"
                "每条车道放一行，框用 col 定列即可（或用 x/width 绝对定位）。"
            )
        _fail("需要 cols 与 rows（列/行中心的比例数组）")
    W, H = float(size[0]), float(size[1])
    ml, mb, mr, mt = (float(v) for v in margin)
    inner_w, inner_h = W - ml - mr, H - mb - mt
    cx = {}
    for i, frac in enumerate(cols, start=1):
        if not 0.0 < float(frac) < 1.0:
            _fail(f"grid.cols[{i}] 必须是 (0,1) 比例")
        cx[i] = ml + inner_w * float(frac)
    cy = {}
    for i, frac in enumerate(rows, start=1):
        if not 0.0 < float(frac) < 1.0:
            _fail(f"grid.rows[{i}] 必须是 (0,1) 比例")
        cy[i] = H - mt - inner_h * float(frac)
    return cx, cy


def _node_width(spec: dict) -> float:
    size = spec.get("size") or [3.3, 1.9]
    grid = spec.get("grid") or {}
    n = max(1, len(grid.get("cols") or spec.get("cols") or [1]))
    W = float(size[0])
    m = spec.get("margin") or [0.12, 0.12, 0.12, 0.12]
    inner = W - float(m[0]) - float(m[2])
    pitch = inner / n
    return float(spec.get("nodeWidth") or pitch * 0.86)


LANE_SIDE = 0.08
LANE_PAD_T = 0.28
LANE_PAD_B = 0.08
LANE_GAP = 0.35
LANE_BAND_GAP = 0.40
CANVAS_TOP, CANVAS_BOT = 0.56, 0.10
LANE_CLEAR = 0.07
LANE_FRAME_PAD = 0.02
BELT = [0.22, 0.44]


def _node_x(spec: dict, nd: dict, cx: dict) -> float:
    if nd.get("x") is not None:
        return float(nd["x"])
    col = int(nd.get("col", 1))
    if col not in cx:
        _fail(f"节点 {nd.get('id')} 的 col={col} 超出 grid.cols 范围（{len(cx)} 列）")
    return cx[col]


def _lane_layout(spec: dict, s: "Sheet", ninfo: dict, cx: dict) -> dict | None:
    """把 `lanes[]`（成员制）算成矩形，并定出每个节点的行 y 与画布高度。

    返回 {lanes:{id:{x0,y0,x1,y1,label,top,members}}, y:{nid:y}, H}；spec 无 lanes 时返回 None。
    """
    lanes_spec = spec.get("lanes") or []
    if not lanes_spec:
        return None
    W = float((spec.get("size") or [3.3, 1.9])[0])
    ids = {str(l.get("id") or ""): l for l in lanes_spec}
    if "" in ids or len(ids) != len(lanes_spec):
        _fail("lanes[].id 必须唯一且非空")
    members: dict[str, list[str]] = {k: [] for k in ids}
    belt: list[str] = []
    for nd in spec["nodes"]:
        lid = nd.get("lane")
        if lid is None:
            belt.append(str(nd["id"]))
        elif str(lid) in members:
            members[str(lid)].append(str(nd["id"]))
        else:
            _fail(f"节点 {nd.get('id')} 的 lane='{lid}' 未在 lanes[] 中声明")

    # 非空 rows 会切到网格排版。需要按车道自动排行时须省略 rows 或传空数组。
    if spec.get("rows"):
        cx2, cy2 = _grid_positions(spec)
        y: dict[str, float] = {}
        tops: dict[str, list[float]] = {k: [] for k in ids}
        bots: dict[str, list[float]] = {k: [] for k in ids}
        for nd in spec["nodes"]:
            nid = str(nd["id"])
            yy = cy2[int(nd.get("row", 1))]
            y[nid] = yy
            lid = nd.get("lane")
            if lid is not None:
                w, h = ninfo[nid]
                tops[str(lid)].append(yy + h / 2)
                bots[str(lid)].append(yy - h / 2)
        plan = {}
        for lid, l in ids.items():
            if not tops[lid]:
                _fail(f"lane {lid} 没有成员节点（车道高无从推出）")
            _xl = [_node_x(spec, _nd(spec, n), cx2) - ninfo[n][0] / 2 for n in members[lid]]
            _xr = [_node_x(spec, _nd(spec, n), cx2) + ninfo[n][0] / 2 for n in members[lid]]
            plan[lid] = {"label": str(l.get("label", "")), "band": float(l.get("band") or 0.16),
                         "x0": min(_xl) - LANE_SIDE, "x1": max(_xr) + LANE_SIDE,
                         "y0": min(bots[lid]) - LANE_PAD_B, "y1": max(tops[lid]) + LANE_PAD_T,
                         "h": (max(tops[lid]) - min(bots[lid])) + LANE_PAD_T + LANE_PAD_B,
                         "max_h": max(tops[lid]) - min(bots[lid])}
            plan[lid]["top"] = plan[lid]["y1"]
        return {"lanes": plan, "y": y, "H": float((spec.get("size") or [3.3, 1.9])[1]), "belt": []}

    plan: dict[str, dict] = {}
    for lid, l in ids.items():
        ms = members[lid]
        if not ms:
            _fail(f"lane {lid} 没有成员节点（车道高无从推出）")
        left = min(_node_x(spec, _nd(spec, n), cx) - ninfo[n][0] / 2 for n in ms)
        right = max(_node_x(spec, _nd(spec, n), cx) + ninfo[n][0] / 2 for n in ms)
        max_h = max(ninfo[n][1] for n in ms)
        plan[lid] = {"label": str(l.get("label", "")), "band": float(l.get("band") or 0.16),
                     "x0": left - LANE_SIDE, "x1": right + LANE_SIDE,
                     "h": max_h + LANE_PAD_T + LANE_PAD_B, "max_h": max_h}

    belt_h = max((ninfo[n][1] for n in belt), default=0.0)
    H = CANVAS_TOP + sum(p["h"] for p in plan.values()) + LANE_GAP * (len(plan) - 1)
    if belt:
        H += LANE_BAND_GAP + belt_h
    H += CANVAS_BOT

    top = H - CANVAS_TOP
    y: dict[str, float] = {}
    for lid, p in plan.items():
        p["y1"] = top
        p["y0"] = top - p["h"]
        p["top"] = top
        yc = p["y1"] - LANE_PAD_T - p["max_h"] / 2
        for n in members[lid]:
            y[n] = yc
        top = p["y0"] - LANE_GAP
    if belt:
        b_top = top + LANE_GAP - LANE_BAND_GAP if plan else H - CANVAS_TOP - LANE_BAND_GAP
        yc = b_top - belt_h / 2
        for n in belt:
            y[n] = yc
    return {"lanes": plan, "y": y, "H": H, "belt": belt}


def _nd(spec: dict, nid: str) -> dict:
    for nd in spec["nodes"]:
        if str(nd["id"]) == nid:
            return nd
    _fail(f"节点 {nid} 不存在")


def _lane_of(spec: dict, nid: str) -> str | None:
    lid = _nd(spec, nid).get("lane")
    return None if lid is None else str(lid)


def render(spec: dict) -> dict:
    register_roles(spec.get("palette") or {}, overwrite=True)

    nodes = spec.get("nodes") or []
    if not nodes:
        _fail("nodes 为空：没有要画的节点")
    ids = [str(n.get("id") or "") for n in nodes]
    if len(set(ids)) != len(ids) or "" in ids:
        _fail("nodes[].id 必须唯一且非空")

    W = float((spec.get("size") or [3.3, 1.9])[0])
    if any(nd.get("x") is None for nd in nodes):
        cx, _cy_probe = _grid_positions({**spec, "size": [W, 2.0],
                                         "rows": spec.get("rows") or [0.5]})
    else:
        cx = {}
    bw = _node_width(spec)

    probe = Sheet(W, 2.0)
    ninfo: dict[str, tuple[float, float]] = {}
    for nd in nodes:
        nid = str(nd["id"])
        w = float(nd.get("width") or bw)
        ninfo[nid] = (w, probe.size(str(nd.get("label", "")), str(nd.get("desc", "") or ""), w)[1])
    plt.close(probe.fig)

    layout = _lane_layout(spec, None, ninfo, cx)
    if layout is None:
        H = float((spec.get("size") or [3.3, 1.9])[1])
        cx, cy = _grid_positions(spec)
    else:
        H = layout["H"]
        cy = layout["y"]

    s = Sheet(W, H)
    boxes: dict[str, tuple[float, float, float, float, str]] = {}

    if layout is not None:
        for lid, p in layout["lanes"].items():
            p["band_y"] = s.lane(p["x0"], p["y0"], p["x1"], p["y1"], p["label"], label_band=p["band"])

    for nd in nodes:
        nid = str(nd["id"])
        role = str(nd.get("role", "normal"))
        if role not in ROLES:
            _fail(f"节点 {nid} 的 role='{role}' 不支持（{'/'.join(ROLES)}）")
        if layout is None:
            col, row = int(nd.get("col", 1)), int(nd.get("row", 1))
            if col not in cx:
                _fail(f"节点 {nid} 的 col={col} 超出 grid.cols 范围（{len(cx)} 列）")
            if row not in cy:
                _fail(f"节点 {nid} 的 row={row} 超出 grid.rows 范围（{len(cy)} 行）")
            y = cy[row]
        else:
            if nid not in cy:
                _fail(f"节点 {nid} 既不在任何 lane 里，也不在带（belt）里")
            y = cy[nid]
        boxes[nid] = s.node(
            nid,
            str(nd.get("label", "")),
            str(nd.get("desc", "") or ""),
            _node_x(spec, nd, cx),
            y,
            w=ninfo[nid][0],
            hatch_col=ROLES[role],
        )

    def center_x(b):  return b[0] + b[2] / 2.0
    def center_y(b):  return b[1] + b[3] / 2.0

    for ed in spec.get("edges") or []:
        src, dst = str(ed.get("from") or ""), str(ed.get("to") or "")
        if src not in boxes:
            _fail(f"边 {ed.get('id', '?')} 的 from='{src}' 不是已声明节点")
        if dst not in boxes:
            _fail(f"边 {ed.get('id', '?')} 的 to='{dst}' 不是已声明节点")
        a, b = boxes[src], boxes[dst]
        route = str(ed.get("route", "auto"))
        color = ROLES.get(str(ed.get("role", "normal")), INK)
        ls = str(ed.get("ls", "-"))
        if ed.get("points"):
            pts = [(float(p[0]), float(p[1])) for p in ed["points"]]
            if len(pts) < 2:
                _fail(f"边 {ed.get('id', '?')} 的 points 至少两个点")
            s.poly(pts, color=color, ls=ls)
            s.edges[-1] = (list(pts), (str(ed.get("from")), str(ed.get("to"))))
        elif route in ("v", "vertical"):
            xa, xb = center_x(a), center_x(b)
            if center_y(a) < center_y(b):
                p, q = (xa, a[1] + a[3]), (xb, b[1])
            else:
                p, q = (xa, a[1]), (xb, b[1] + b[3])
            s.arrow(p, q, color=color, ls=ls)
            s.edges[-1] = ([p, q], (str(ed.get("from")), str(ed.get("to"))))
        elif route == "rowgap":
            if layout is None:
                _fail("route=rowgap 需要 lanes[]（车道感知走线）")
            la, lb = _lane_of(spec, src), _lane_of(spec, dst)
            if la is None or lb is None:
                _fail("route=rowgap 的两个端点都必须属于某个 lane")
            lanes = layout["lanes"]
            if la == lb:
                y_cor = lanes[la]["y1"] + LANE_FRAME_PAD + LANE_CLEAR
                y_from, y_to = a[1] + a[3], b[1] + b[3]
            elif center_y(a) > center_y(b):
                y_cor = lanes[la]["y0"] - LANE_FRAME_PAD - LANE_CLEAR
                y_from, y_to = a[1], b[1] + b[3]
            else:
                y_cor = lanes[lb]["y0"] - LANE_FRAME_PAD - LANE_CLEAR
                y_from, y_to = a[1] + a[3], b[1]
            x_in = center_x(b) + float(ed.get("enterOffset", 0.0))
            pts = [(center_x(a), y_from), (center_x(a), y_cor),
                   (x_in, y_cor), (x_in, y_to)]
            s.poly(pts, color=color, ls=ls)
            s.edges[-1] = (list(pts), (str(ed.get("from")), str(ed.get("to"))))
        elif route == "outer":
            if layout is None:
                _fail("route=outer 需要 lanes[]")
            side = str(ed.get("side", "right"))
            if side not in ("left", "right"):
                _fail(f"route=outer 的 side='{side}' 不支持（left/right）")
            belt = min(int(ed.get("belt", 0)), len(BELT) - 1)
            lanes = layout["lanes"]
            x_out = (min(p["x0"] for p in lanes.values()) - LANE_FRAME_PAD - LANE_CLEAR
                     if side == "left" else
                     max(p["x1"] for p in lanes.values()) + LANE_FRAME_PAD + LANE_CLEAR)
            y_belt = max(p["y1"] for p in lanes.values()) + LANE_FRAME_PAD + BELT[belt]
            swing = float(ed.get("swing", spec.get("swing", 0.22)))
            x_in = center_x(b) + (swing if side == "right" else -swing)
            x_from = a[0] if side == "left" else a[0] + a[2]
            pts = [(x_from, center_y(a)), (x_out, center_y(a)), (x_out, y_belt),
                   (x_in, y_belt), (x_in, b[1] + b[3])]
            s.poly(pts, color=color, ls=ls)
            s.edges[-1] = (list(pts), (str(ed.get("from")), str(ed.get("to"))))
        elif route == "left":
            y_cor = float(spec.get("corridorY") or (max(a[1] + a[3], b[1] + b[3]) + float(spec.get("corridor", 0.16))))
            x_left = b[0] - float(spec.get("swing", 0.22))
            s.poly([(center_x(a), a[1] + a[3]), (center_x(a), y_cor),
                    (x_left, y_cor), (x_left, center_y(b)),
                    (b[0], center_y(b))], color=color)
        elif route == "lshape":
            assert center_y(b) > center_y(a), "lshape 路由只用于目标在上的回边"
            x_gap = a[0] - float(spec.get("swing", 0.22))
            assert x_gap > 0, "左侧净空不足（缩小 swing 或增大左边距）"
            y_in = center_y(b)
            s.poly([(a[0], center_y(a)), (x_gap, center_y(a)),
                    (x_gap, y_in), (b[0], y_in)], color=color)
        elif route == "around":
            upward = center_y(b) > center_y(a)
            corridor = float(spec.get("corridorY") or (max(a[1] + a[3], b[1] + b[3]) + float(spec.get("corridor", 0.16))))
            swing = float(spec.get("swing", 0.22))
            if upward:
                x_cor = min(a[0], b[0]) - swing
                assert x_cor > 0, "回边外侧净空不足（缩小 swing 或增大左边距）"
                pts = [(a[0], center_y(a)), (x_cor, center_y(a)),
                       (x_cor, center_y(b)), (b[0], center_y(b))]
                s.poly(pts, color=color)
                # 记录端点以区分合法贴合和穿过节点内部。
                s.edges[-1] = (list(pts), (str(ed.get("from")), str(ed.get("to"))))
            else:
                x_out = a[0] + a[2] / 2
                s.poly([(x_out, a[1] + a[3]), (x_out, corridor),
                        (b[0] + b[2] / 2, corridor), (b[0] + b[2] / 2, b[1] + b[3])], color=color)
        elif route == "over":
            y_corridor = max(a[1] + a[3], b[1] + b[3]) + float(spec.get("corridor", 0.16))
            s.poly([(center_x(a), a[1] + a[3]), (center_x(a), y_corridor),
                    (center_x(b), y_corridor), (center_x(b), b[1] + b[3])], color=color)
        elif route == "leftup":
            x_swing = a[0] - float(spec.get("swing", 0.22))
            s.poly([(a[0], center_y(a)), (x_swing, center_y(a)),
                    (x_swing, center_y(b)), (b[0], center_y(b))], color=color)
        elif route == "down":
            x_swing = max(a[0] + a[2], b[0] + b[2]) + float(spec.get("swing", 0.22))
            s.poly([(a[0] + a[2], center_y(a)), (x_swing, center_y(a)),
                    (x_swing, center_y(b)), (b[0] + b[2], center_y(b))], color=color)
        elif route == "back":
            x_corridor = max(a[0] + a[2], b[0] + b[2]) + float(spec.get("corridor", 0.16))
            s.poly([(a[0] + a[2], center_y(a)), (x_corridor, center_y(a)),
                    (x_corridor, center_y(b)), (b[0] + b[2], center_y(b))], color=color)
        else:
            s.edge(a, b, ls=ls)

    if spec.get("debugEdges"):
        for path, _ in s.edges:
            pts = " → ".join(f"({p[0]:.2f},{p[1]:.2f})" for p in path)
            print(f"[edge] {pts}", file=sys.stderr)

    note = spec.get("note")
    if note:
        lowest = min((bb[1] for bb in boxes.values()), default=float(spec.get("noteY", 0.07)))
        gap = float(spec.get("noteGap", 0.14))
        note_w = s.w - 2 * float(spec.get("margin", [0.12])[0])
        # 在 savefig 计算 tight bbox 前测量并插入换行。
        note_lines = s.wrap_desc(str(note), note_w, 7.0, max_lines=max(1, len(str(note))))
        s.ax.text(float(spec.get("margin", [0.12])[0]), lowest - gap, "\n".join(note_lines),
                  ha="left", va="top", fontsize=7.0, color=MUT, zorder=3)

    try:
        stats = s.assert_clean(str(spec.get("name", "schematic")))
    except AssertionError as e:
        if spec.get("lanes") and spec.get("rows"):
            raise AssertionError(
                f"{e}\n\n"
                "提示：这张图声明了 lanes[]，同时提供了 rows。二者同时给会让所有框按 "
                "cols/rows 摆放（grid 模式），车道只当容器 —— 不同车道里同一 col/row 的框"
                "因此落在同一坐标上。泳道图请**去掉 rows**（只留 cols），"
                "每条车道放一行，框用 col 定列即可。"
            ) from e
        raise

    out_dir = Path(str(spec.get("outDir") or ".")).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    name = str(spec.get("name") or "schematic")
    pdf = out_dir / f"{name}.pdf"
    s.fig.savefig(pdf, format="pdf", bbox_inches="tight", pad_inches=0.02)
    plt.close(s.fig)

    written = [str(pdf)]
    latex_dir = spec.get("latexFiguresDir")
    if latex_dir:
        ld = Path(str(latex_dir)).resolve()
        ld.mkdir(parents=True, exist_ok=True)
        shutil.copy2(pdf, ld / pdf.name)
        written.append(str(ld / pdf.name))

    col_pt = float(spec.get("columnWidthPt") or 252.0)
    scale = col_pt / (W * 72.0)
    return {
        "ok": True,
        "name": name,
        "pdf": written[0],
        "copies": written,
        "sizeIn": [W, H],
        "aspect": round(W / H, 3),
        "effectiveNodePt": [round(8.6 * scale, 2), round(7.0 * scale, 2)],
        "legible": 7.0 * scale >= 7.0,
        "stats": stats,
    }


def main() -> int:
    raw = sys.stdin.read()
    try:
        spec = json.loads(raw)
    except json.JSONDecodeError as e:
        print(RESULT_PREFIX + json.dumps({"ok": False, "error": f"spec 不是合法 JSON: {e}"}))
        return 1
    try:
        print(RESULT_PREFIX + json.dumps(render(spec), ensure_ascii=False))
        return 0
    except RenderError as e:
        print(RESULT_PREFIX + json.dumps({"ok": False, "error": str(e)}, ensure_ascii=False))
        return 1
    except AssertionError as e:
        print(RESULT_PREFIX + json.dumps({"ok": False, "error": f"几何校验失败：{e}"}, ensure_ascii=False))
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
