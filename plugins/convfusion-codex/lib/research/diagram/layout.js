import { LAYOUT, FONT_SIZE } from './styles.js';
import { measureText, polylineIntersectsRect, r3, rectBottom, rectsOverlap, rectRight, simplifyPolyline, textBlockHeight, unionRects, wrapText, } from './geometry.js';
import { leafNodesOf, } from './normalize.js';
import { warning } from './types.js';
export function measureNodeBox(node, showDescriptions, maxTextWidth = LAYOUT.nodeMaxLabelWidth) {
    const labelLines = wrapText(node.label, maxTextWidth, FONT_SIZE.nodeLabel);
    const descriptionLines = showDescriptions && node.description ? wrapText(node.description, maxTextWidth, FONT_SIZE.nodeDescription) : [];
    const refText = node.refs !== undefined && node.refs.length > 0 ? `[${node.refs.join(' · ')}]` : undefined;
    const refLines = refText !== undefined ? wrapText(refText, maxTextWidth, FONT_SIZE.nodeRef) : [];
    const widest = Math.max(...labelLines.map((l) => measureText(l, FONT_SIZE.nodeLabel)), ...descriptionLines.map((l) => measureText(l, FONT_SIZE.nodeDescription)), ...refLines.map((l) => measureText(l, FONT_SIZE.nodeRef)), 0);
    const w = Math.max(LAYOUT.nodeMinWidth, Math.min(maxTextWidth, widest) + 2 * LAYOUT.nodePaddingX);
    const labelH = textBlockHeight(labelLines.length, FONT_SIZE.nodeLabel, LAYOUT.lineHeightRatio);
    const descH = textBlockHeight(descriptionLines.length, FONT_SIZE.nodeDescription, LAYOUT.lineHeightRatio);
    const refH = textBlockHeight(refLines.length, FONT_SIZE.nodeRef, LAYOUT.lineHeightRatio);
    const gap = descriptionLines.length > 0 ? 4 : 0;
    const refGap = refLines.length > 0 ? 3 : 0;
    const h = 2 * LAYOUT.nodePaddingY + labelH + gap + descH + refGap + refH;
    return {
        w: r3(w),
        h: r3(h),
        labelLines,
        descriptionLines,
        ...(refText !== undefined ? { refText } : {}),
        refLines,
    };
}
export function buildCardRow(cards, flowBounds) {
    const out = [];
    if (cards.length === 0)
        return out;
    const textW = LAYOUT.cardWidth - 2 * LAYOUT.cardPaddingX;
    const heights = [];
    const prepared = cards.map((card) => {
        const titleLines = wrapText(card.title, textW, FONT_SIZE.cardTitle);
        const bodyLines = card.body !== undefined ? wrapText(card.body, textW, FONT_SIZE.cardBody) : [];
        const refText = card.refs !== undefined && card.refs.length > 0 ? `[${card.refs.join(' · ')}]` : undefined;
        const titleH = textBlockHeight(titleLines.length, FONT_SIZE.cardTitle, LAYOUT.lineHeightRatio);
        const bodyH = textBlockHeight(bodyLines.length, FONT_SIZE.cardBody, LAYOUT.lineHeightRatio);
        const refH = refText !== undefined ? textBlockHeight(1, FONT_SIZE.nodeRef, LAYOUT.lineHeightRatio) : 0;
        const h = 2 * LAYOUT.cardPaddingY + titleH + (bodyLines.length > 0 ? 4 + bodyH : 0) + (refText !== undefined ? 4 + refH : 0);
        heights.push(h);
        return { card, titleLines, bodyLines, refText, h };
    });
    const rowH = Math.max(...heights);
    const y = flowBounds.y + flowBounds.h + LAYOUT.cardPanelGap;
    let x = flowBounds.x;
    for (const item of prepared) {
        out.push({
            id: item.card.id,
            titleLines: item.titleLines,
            bodyLines: item.bodyLines,
            ...(item.refText !== undefined ? { refText: item.refText } : {}),
            rect: { x: r3(x), y: r3(y), w: LAYOUT.cardWidth, h: r3(rowH) },
        });
        x += LAYOUT.cardWidth + LAYOUT.cardGap;
    }
    return out;
}
export function buildCardPanel(cards, flowBounds) {
    const out = [];
    if (cards.length === 0)
        return out;
    const panelX = flowBounds.x + flowBounds.w + LAYOUT.cardPanelGap;
    const textW = LAYOUT.cardWidth - 2 * LAYOUT.cardPaddingX;
    let cursor = flowBounds.y;
    for (const card of cards) {
        const titleLines = wrapText(card.title, textW, FONT_SIZE.cardTitle);
        const bodyLines = card.body !== undefined ? wrapText(card.body, textW, FONT_SIZE.cardBody) : [];
        const refText = card.refs !== undefined && card.refs.length > 0 ? `[${card.refs.join(' · ')}]` : undefined;
        const titleH = textBlockHeight(titleLines.length, FONT_SIZE.cardTitle, LAYOUT.lineHeightRatio);
        const bodyH = textBlockHeight(bodyLines.length, FONT_SIZE.cardBody, LAYOUT.lineHeightRatio);
        const refH = refText !== undefined ? textBlockHeight(1, FONT_SIZE.nodeRef, LAYOUT.lineHeightRatio) : 0;
        const h = 2 * LAYOUT.cardPaddingY + titleH + (bodyLines.length > 0 ? 4 + bodyH : 0) + (refText !== undefined ? 4 + refH : 0);
        out.push({
            id: card.id,
            titleLines,
            bodyLines,
            ...(refText !== undefined ? { refText } : {}),
            rect: { x: r3(panelX), y: r3(cursor), w: LAYOUT.cardWidth, h: r3(h) },
        });
        cursor += h + LAYOUT.cardGap;
    }
    return out;
}
export function layoutDiagram(diagram, options = {}) {
    const diagnostics = [];
    const horizontal = diagram.direction === 'LR' || diagram.direction === 'RL';
    const showDescriptions = options.showDescriptions ?? diagram.showDescriptions === true;
    const layerGap = diagram.layerGap ?? LAYOUT.layerGap;
    const arrange = diagram.arrange ?? 'auto';
    const groupGap = diagram.groupGap ?? 110;
    const edgeGap = diagram.edgeGap ?? 0;
    let laneCorridor = null;
    const routeStep = edgeGap > 0 ? Math.max(4, edgeGap * 1.25) : 6;
    const sizes = new Map();
    for (const node of diagram.nodes) {
        sizes.set(node.id, measureNodeBox(node, showDescriptions));
    }
    const nodeById0 = new Map(diagram.nodes.map((n) => [n.id, n]));
    const groupById0 = new Map(diagram.groups.map((g) => [g.id, g]));
    const resolveEndpoints = (layerHint) => {
        const out = new Map();
        for (const e of diagram.edges) {
            for (const [ref, role] of [
                [e.source, 'source'],
                [e.target, 'target'],
            ]) {
                if (nodeById0.has(ref)) {
                    out.set(`${e.id}:${role}`, ref);
                    continue;
                }
                if (!groupById0.has(ref))
                    continue;
                const leaves = leafNodesOf(diagram, ref);
                if (leaves.length === 0)
                    continue;
                const sorted = [...leaves].sort((a, b) => {
                    const la = layerHint?.get(a.id) ?? 0;
                    const lb = layerHint?.get(b.id) ?? 0;
                    return role === 'source' ? lb - la || b.order - a.order : la - lb || a.order - b.order;
                });
                out.set(`${e.id}:${role}`, sorted[0].id);
            }
        }
        return out;
    };
    const toLayeringEdges = (resolved) => diagram.edges
        .map((e) => ({ id: e.id, source: resolved.get(`${e.id}:source`), target: resolved.get(`${e.id}:target`) }))
        .filter((e) => e.source !== undefined && e.target !== undefined);
    let endpointOf = resolveEndpoints();
    let layered = computeLayers(diagram, toLayeringEdges(endpointOf));
    endpointOf = resolveEndpoints(layered.layer);
    layered = computeLayers(diagram, toLayeringEdges(endpointOf));
    const resolveEndpoint = (id, role) => endpointOf.get(`${id}:${role}`) ?? (nodeById0.has(id) ? id : null);
    if (layered.backEdges.size > 0 && diagram.type !== 'lifecycle') {
        diagnostics.push(warning('CYCLE_DETECTED', `${layered.backEdges.size} edge(s) form a cycle in the flow graph.`, [...layered.backEdges].sort().join(', '), 'Cycles are allowed (feedback/residual), but check that the direction is what the text claims.'));
    }
    if (layered.unlayerable) {
        diagnostics.push(warning('UNLAYERABLE_STRUCTURE', 'The graph could not be fully layered; some nodes were placed in declaration order.', undefined, 'Check for contradictory edge directions.'));
    }
    const layerOf = new Map();
    for (const node of diagram.nodes)
        layerOf.set(node.id, layered.layer.get(node.id) ?? 0);
    if (diagram.algorithm === 'grid') {
        const cols = Math.max(1, Math.ceil(Math.sqrt(diagram.nodes.length)));
        diagram.nodes.forEach((n, i) => layerOf.set(n.id, Math.floor(i / cols)));
    }
    const uExtent = (id) => {
        const s = sizes.get(id);
        return horizontal ? s.w : s.h;
    };
    const vExtent = (id) => {
        const s = sizes.get(id);
        return horizontal ? s.h : s.w;
    };
    const layers = new Map();
    for (const node of diagram.nodes) {
        const l = layerOf.get(node.id) ?? 0;
        const bucket = layers.get(l);
        if (bucket === undefined)
            layers.set(l, [node]);
        else
            bucket.push(node);
    }
    const layerIndexes = [...layers.keys()].sort((a, b) => a - b);
    for (const l of layerIndexes) {
        ;
        layers.get(l).sort((a, b) => a.order - b.order);
    }
    const nodeByOrder = new Map(diagram.nodes.map((n) => [n.id, n]));
    const orderOf = (id) => nodeByOrder.get(id).order;
    const minOrderOfLane = (lane) => {
        if (lane.subgroup !== undefined) {
            const leaves = leafNodesOf(diagram, lane.subgroup);
            return leaves.length > 0 ? Math.min(...leaves.map((n) => n.order)) : Number.MAX_SAFE_INTEGER;
        }
        return lane.packed.length > 0 ? Math.min(...lane.packed.map(orderOf)) : Number.MAX_SAFE_INTEGER;
    };
    const needsLane = (groupId) => {
        const group = diagram.groups.find((g) => g.id === groupId);
        if (group === undefined)
            return true;
        const memberIsGroup = group.members.some((m) => diagram.groups.some((g) => g.id === m));
        if (group.parent !== undefined || memberIsGroup)
            return true;
        if (group.members.length === 0)
            return false;
        const members = new Set(group.members);
        const ls = group.members.map((id) => layerOf.get(id) ?? 0);
        const first = Math.min(...ls);
        const last = Math.max(...ls);
        for (const l of layerIndexes) {
            if (l < first || l > last)
                continue;
            const bucket = layers.get(l);
            if (bucket.some((n) => !members.has(n.id)))
                return true;
        }
        return false;
    };
    const buildLanes = (owner) => {
        const isRoot = owner === '__root__';
        const subGroups = diagram.groups.filter((g) => (isRoot ? g.parent === undefined : g.parent === owner)).map((g) => g.id);
        const packed = diagram.nodes.filter((n) => (isRoot ? n.group === undefined : n.group === owner)).map((n) => n.id);
        const lanes = [];
        const flatten = (gid) => {
            for (const n of diagram.nodes)
                if (n.group === gid)
                    packed.push(n.id);
            for (const child of diagram.groups) {
                if (child.parent !== gid)
                    continue;
                if (needsLane(child.id))
                    lanes.push({ owner, subgroup: child.id, packed: [], children: buildLanes(child.id), size: 0, offset: 0 });
                else
                    flatten(child.id);
            }
        };
        for (const gid of subGroups) {
            if (needsLane(gid))
                lanes.push({ owner, subgroup: gid, packed: [], children: buildLanes(gid), size: 0, offset: 0 });
            else
                flatten(gid);
        }
        if (packed.length > 0)
            lanes.unshift({ owner, packed, children: [], size: 0, offset: 0 });
        lanes.sort((a, b) => minOrderOfLane(a) - minOrderOfLane(b));
        return lanes;
    };
    const rootLanes = buildLanes('__root__');
    const GROUP_CHROME = 2 * LAYOUT.groupPadding + LAYOUT.groupLabelBand;
    const contentHeight = (lane, layer) => {
        if (lane.subgroup !== undefined) {
            return lane.children.reduce((sum, c) => sum + c.size, 0) + LAYOUT.nodeGap * Math.max(0, lane.children.length - 1);
        }
        const present = lane.packed.filter((id) => layer === null || (layerOf.get(id) ?? 0) === layer).sort((a, b) => orderOf(a) - orderOf(b));
        if (present.length === 0)
            return 0;
        return present.reduce((sum, id) => sum + vExtent(id), 0) + LAYOUT.nodeGap * Math.max(0, present.length - 1);
    };
    const measureLanes = (lanes) => {
        for (const lane of lanes)
            if (lane.subgroup !== undefined)
                measureLanes(lane.children);
        for (const lane of lanes) {
            lane.size =
                lane.subgroup !== undefined
                    ? contentHeight(lane, null) + GROUP_CHROME
                    : Math.max(0, ...layerIndexes.map((l) => contentHeight(lane, l)));
        }
    };
    measureLanes(rootLanes);
    {
        let v = 0;
        for (const lane of rootLanes) {
            lane.offset = v;
            v += lane.size + LAYOUT.nodeGap;
        }
        const assignInner = (lanes) => {
            let cursor2 = 0;
            for (const lane of lanes) {
                lane.offset = cursor2;
                cursor2 += lane.size + LAYOUT.nodeGap;
                if (lane.subgroup !== undefined)
                    assignInner(lane.children);
            }
        };
        for (const lane of rootLanes)
            if (lane.subgroup !== undefined)
                assignInner(lane.children);
    }
    const flowVEnd = rootLanes.reduce((sum, l) => sum + l.size, 0) + LAYOUT.nodeGap * Math.max(0, rootLanes.length - 1);
    const bandWidth = new Map();
    for (const l of layerIndexes) {
        const bucket = layers.get(l);
        bandWidth.set(l, Math.max(...bucket.map((n) => uExtent(n.id))));
    }
    const flowChrome = Math.max(0, LAYOUT.groupPadding - layerGap);
    const chromeBefore = new Set();
    const chromeAfter = new Set();
    if (flowChrome > 0) {
        for (const g of diagram.groups) {
            if (needsLane(g.id))
                continue;
            const leaves = leafNodesOf(diagram, g.id);
            if (leaves.length === 0)
                continue;
            const ls = leaves.map((n) => layerOf.get(n.id) ?? 0);
            chromeBefore.add(Math.min(...ls));
            chromeAfter.add(Math.max(...ls));
        }
    }
    const bandStart = new Map();
    let cursor = 0;
    for (const l of layerIndexes) {
        if (chromeBefore.has(l))
            cursor += flowChrome;
        bandStart.set(l, cursor);
        cursor += bandWidth.get(l) + layerGap + (chromeAfter.has(l) ? flowChrome : 0);
    }
    const flowUEnd = Math.max(0, cursor - layerGap);
    const nodeV = new Map();
    const placeLanes = (lanes, baseV) => {
        for (const lane of lanes) {
            const laneTop = baseV + lane.offset;
            if (lane.subgroup !== undefined) {
                placeLanes(lane.children, laneTop + LAYOUT.groupPadding + LAYOUT.groupLabelBand);
                continue;
            }
            for (const l of layerIndexes) {
                const present = lane.packed.filter((id) => (layerOf.get(id) ?? 0) === l).sort((a, b) => orderOf(a) - orderOf(b));
                if (present.length === 0)
                    continue;
                const height = present.reduce((sum, id) => sum + vExtent(id), 0) + LAYOUT.nodeGap * Math.max(0, present.length - 1);
                let v = laneTop + (lane.size - height) / 2;
                for (const id of present) {
                    nodeV.set(id, v);
                    v += vExtent(id) + LAYOUT.nodeGap;
                }
            }
        }
    };
    placeLanes(rootLanes, 0);
    const flowBoxes = [];
    for (const l of layerIndexes) {
        const bucket = layers.get(l);
        const band = bandWidth.get(l);
        for (const n of bucket) {
            const uSize = uExtent(n.id);
            const vSize = vExtent(n.id);
            flowBoxes.push({ node: n, u: bandStart.get(l) + (band - uSize) / 2, v: nodeV.get(n.id) ?? 0, uSize, vSize });
        }
    }
    if (arrange === 'lanes' && flowBoxes.length > 0) {
        if (diagram.direction !== 'LR' && diagram.direction !== 'TB') {
            diagnostics.push(warning('UNSUPPORTED_IN_MODE', `layout.arrange "lanes" supports LR and TB only; "${diagram.direction}" falls back to "auto".`, undefined, 'Use direction LR or TB, or drop arrange.'));
        }
        else {
            const xAxis = diagram.direction === 'LR' ? 'u' : 'v';
            const yAxis = diagram.direction === 'LR' ? 'v' : 'u';
            const gx = (b) => (xAxis === 'u' ? b.u : b.v);
            const gy = (b) => (yAxis === 'u' ? b.u : b.v);
            const sx = (b) => (xAxis === 'u' ? b.uSize : b.vSize);
            const sy = (b) => (yAxis === 'u' ? b.vSize : b.uSize);
            const moveX = (b, v) => { if (xAxis === 'u')
                b.u = v;
            else
                b.v = v; };
            const moveY = (b, v) => { if (yAxis === 'u')
                b.u = v;
            else
                b.v = v; };
            const boxByNode = new Map(flowBoxes.map((b) => [b.node.id, b]));
            const collectNodes = (rootId) => {
                const out = [];
                const walk = (id) => {
                    const g = diagram.groups.find((x) => x.id === id);
                    if (g === undefined) {
                        if (boxByNode.has(id))
                            out.push(id);
                        return;
                    }
                    for (const m of g.members)
                        walk(m);
                };
                walk(rootId);
                return out;
            };
            const topGroups = diagram.groups.filter((g) => g.parent === undefined).sort((a, b) => a.order - b.order);
            const clustered = new Set();
            const clusters = [];
            for (const g of topGroups) {
                const ids = collectNodes(g.id);
                if (ids.length === 0)
                    continue;
                for (const id of ids)
                    clustered.add(id);
                clusters.push(ids);
            }
            const loose = diagram.nodes.map((n) => n.id).filter((id) => !clustered.has(id) && boxByNode.has(id));
            if (clusters.length > 1) {
                const metrics = clusters.map((ids) => {
                    const boxes = ids.map((id) => boxByNode.get(id));
                    const x0 = Math.min(...boxes.map(gx));
                    const x1 = Math.max(...boxes.map((b) => gx(b) + sx(b)));
                    const y0 = Math.min(...boxes.map(gy));
                    return { x0, y0, w: x1 - x0 + 2 * LAYOUT.groupPadding };
                });
                let cursor = 0;
                clusters.forEach((ids, i) => {
                    const m = metrics[i];
                    const dx = cursor + LAYOUT.groupPadding - m.x0;
                    const dy = LAYOUT.groupPadding + LAYOUT.groupLabelBand - m.y0;
                    for (const id of ids) {
                        const b = boxByNode.get(id);
                        moveX(b, gx(b) + dx);
                        moveY(b, gy(b) + dy);
                    }
                    cursor += m.w + groupGap;
                });
                if (loose.length > 0) {
                    const bottom = Math.max(...[...clustered].map((id) => gy(boxByNode.get(id)) + sy(boxByNode.get(id)))) +
                        LAYOUT.groupPadding;
                    const top = Math.min(...loose.map((id) => gy(boxByNode.get(id))));
                    const busBand = Math.max(layerGap * 2, 6 * routeStep + 20);
                    const dy = bottom + busBand - top;
                    for (const id of loose) {
                        const b = boxByNode.get(id);
                        moveY(b, gy(b) + dy);
                    }
                }
                if (diagram.direction === 'LR') {
                    const rects = clusters.map((ids, i) => {
                        const boxes = ids.map((id) => boxByNode.get(id));
                        const x0 = Math.min(...boxes.map(gx)) - LAYOUT.groupPadding;
                        const x1 = Math.max(...boxes.map((b) => gx(b) + sx(b))) + LAYOUT.groupPadding;
                        const y0 = Math.min(...boxes.map(gy)) - LAYOUT.groupPadding - LAYOUT.groupLabelBand;
                        const y1 = Math.max(...boxes.map((b) => gy(b) + sy(b))) + LAYOUT.groupPadding;
                        return { id: `cluster${i}`, x0, x1, y0, y1, ids: new Set(ids) };
                    });
                    rects.sort((a, b) => a.x0 - b.x0);
                    const corridorX = [];
                    corridorX.push(rects[0].x0 - layerGap * 1.2);
                    for (let i = 0; i + 1 < rects.length; i++) {
                        corridorX.push((rects[i].x1 + rects[i + 1].x0) / 2);
                    }
                    corridorX.push(rects[rects.length - 1].x1 + layerGap * 1.2);
                    const clusterBottom = Math.max(...rects.map((r) => r.y1));
                    const looseTop = loose.length > 0
                        ? Math.min(...loose.map((id) => gy(boxByNode.get(id))))
                        : clusterBottom + layerGap;
                    const nodeCluster = new Map();
                    for (const n of diagram.nodes) {
                        const idx = rects.findIndex((r) => r.ids.has(n.id));
                        if (idx >= 0)
                            nodeCluster.set(n.id, idx);
                    }
                    const busY = clusterBottom + Math.max(8, (looseTop - clusterBottom) * 0.25);
                    if (process.env.DBG_LANES === '1') {
                        console.log('[lanes]', JSON.stringify({ clusterBottom, looseTop, busY, busMaxY: looseTop - 10, corridorX: corridorX.map((v) => Math.round(v)) }));
                    }
                    laneCorridor = {
                        clusters: rects,
                        corridorX,
                        busY,
                        busMaxY: looseTop - 10,
                        nodeCluster,
                    };
                }
                for (const l of layerIndexes) {
                    const bucket = flowBoxes.filter((b) => (layerOf.get(b.node.id) ?? 0) === l);
                    if (bucket.length === 0)
                        continue;
                    const u0 = Math.min(...bucket.map((b) => b.u));
                    const u1 = Math.max(...bucket.map((b) => b.u + b.uSize));
                    bandStart.set(l, u0);
                    bandWidth.set(l, u1 - u0);
                }
            }
        }
    }
    const mapPoint = (u, v) => {
        switch (diagram.direction) {
            case 'LR':
                return { x: u, y: v };
            case 'RL':
                return { x: flowUEnd - u, y: v };
            case 'TB':
                return { x: v, y: u };
            case 'BT':
                return { x: v, y: flowUEnd - u };
        }
    };
    const mapRect = (u, v, uSize, vSize) => {
        const a = mapPoint(u, v);
        const b = mapPoint(u + uSize, v + vSize);
        return { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(b.x - a.x), h: Math.abs(b.y - a.y) };
    };
    const nodes = flowBoxes.map((box) => {
        const size = sizes.get(box.node.id);
        return {
            id: box.node.id,
            type: box.node.type,
            style: box.node.style,
            label: box.node.label,
            labelLines: size.labelLines,
            descriptionLines: size.descriptionLines,
            rect: mapRect(box.u, box.v, box.uSize, box.vSize),
            layer: layerOf.get(box.node.id) ?? 0,
            refLines: size.refLines,
            ...(size.refText !== undefined ? { refText: size.refText } : {}),
            traced: box.node.evidence.length > 0 || box.node.group !== undefined,
        };
    });
    const nodeById = new Map(nodes.map((n) => [n.id, n]));
    const flowOf = new Map(flowBoxes.map((b) => [b.node.id, b]));
    const groups = [];
    const groupFlowRect = new Map();
    const deepFirst = [...diagram.groups].sort((a, b) => b.depth - a.depth || a.order - b.order);
    for (const g of deepFirst) {
        const memberRects = [];
        for (const m of g.members) {
            const child = groupFlowRect.get(m);
            if (child !== undefined)
                memberRects.push(child);
            const flow = flowOf.get(m);
            if (flow !== undefined)
                memberRects.push({ x: flow.u, y: flow.v, w: flow.uSize, h: flow.vSize });
        }
        const union = unionRects(memberRects);
        if (union === null)
            continue;
        const rect = {
            x: r3(union.x - LAYOUT.groupPadding),
            y: r3(union.y - LAYOUT.groupPadding - LAYOUT.groupLabelBand),
            w: r3(union.w + 2 * LAYOUT.groupPadding),
            h: r3(union.h + 2 * LAYOUT.groupPadding + LAYOUT.groupLabelBand),
        };
        groupFlowRect.set(g.id, rect);
        const refText = g.refs !== undefined && g.refs.length > 0 ? `[${g.refs.join(' · ')}]` : undefined;
        groups.push({
            id: g.id,
            label: g.label,
            style: g.style,
            rect: mapRect(rect.x, rect.y, rect.w, rect.h),
            depth: g.depth,
            members: g.members,
            ...(refText !== undefined ? { refText } : {}),
        });
    }
    const groupById = new Map(groups.map((g) => [g.id, g]));
    const groupRectsFlow = [...groupFlowRect.values()];
    const vTop = Math.min(...flowBoxes.map((b) => b.v), ...groupRectsFlow.map((r) => r.y));
    const vBottom = Math.max(...flowBoxes.map((b) => b.v + b.vSize), ...groupRectsFlow.map((r) => r.y + r.h));
    const nudgeUnit = edgeGap > 0 ? Math.max(2, edgeGap / 1.5) : 2;
    const laneNudge = (order) => (((order % 4) - 1.5) * nudgeUnit);
    const laneBefore = (l) => {
        const idx = layerIndexes.indexOf(l);
        if (idx <= 0)
            return bandStart.get(l) - layerGap / 2;
        const prev = layerIndexes[idx - 1];
        return (bandStart.get(prev) + bandWidth.get(prev) + bandStart.get(l)) / 2;
    };
    const laneAfter = (l) => {
        const idx = layerIndexes.indexOf(l);
        if (idx < 0 || idx >= layerIndexes.length - 1) {
            return bandStart.get(l) + bandWidth.get(l) + layerGap / 2;
        }
        const next = layerIndexes[idx + 1];
        return (bandStart.get(l) + bandWidth.get(l) + bandStart.get(next)) / 2;
    };
    const ancestorsOf = (nodeId) => {
        const out = new Set();
        let gid = diagram.nodes.find((n) => n.id === nodeId)?.group;
        while (gid !== undefined && !out.has(gid)) {
            out.add(gid);
            gid = diagram.groups.find((g) => g.id === gid)?.parent;
        }
        return out;
    };
    const obstacles = (sourceId, targetId) => {
        const allowed = new Set([...ancestorsOf(sourceId), ...ancestorsOf(targetId)]);
        const rects = flowBoxes
            .filter((b) => b.node.id !== sourceId && b.node.id !== targetId)
            .map((b) => ({ x: b.u, y: b.v, w: b.uSize, h: b.vSize }));
        for (const g of diagram.groups) {
            if (allowed.has(g.id))
                continue;
            const r = groupFlowRect.get(g.id);
            if (r !== undefined)
                rects.push(r);
        }
        return rects;
    };
    const isClear = (path, sourceId, targetId) => {
        const rects = obstacles(sourceId, targetId);
        for (const r of rects)
            if (polylineIntersectsRect(path, r, 1.5))
                return false;
        return true;
    };
    const plans = [];
    for (const edge of diagram.edges) {
        const sourceId = resolveEndpoint(edge.id, 'source');
        const targetId = resolveEndpoint(edge.id, 'target');
        if (sourceId === null || targetId === null)
            continue;
        const sBox = flowOf.get(sourceId);
        const tBox = flowOf.get(targetId);
        if (sBox === undefined || tBox === undefined)
            continue;
        const ls = layerOf.get(sourceId) ?? 0;
        const lt = layerOf.get(targetId) ?? 0;
        const sSide = ls > lt ? 'start' : 'end';
        const tSide = ls < lt ? 'start' : 'end';
        plans.push({ edge, sourceId, targetId, sBox, tBox, ls, lt, sSide, tSide, sV: 0, tV: 0 });
    }
    const anchorGroups = new Map();
    const pushAnchor = (plan, role) => {
        const side = role === 's' ? plan.sSide : plan.tSide;
        const nodeId = role === 's' ? plan.sourceId : plan.targetId;
        const other = role === 's' ? plan.tBox : plan.sBox;
        const key = `${nodeId}|${side}`;
        const arr = anchorGroups.get(key);
        const item = { plan, role, otherV: other.v + other.vSize / 2 };
        if (arr === undefined)
            anchorGroups.set(key, [item]);
        else
            arr.push(item);
    };
    for (const plan of plans) {
        pushAnchor(plan, 's');
        pushAnchor(plan, 't');
    }
    for (const [key, arr] of anchorGroups) {
        const nodeId = key.slice(0, key.lastIndexOf('|'));
        const side = key.slice(key.lastIndexOf('|') + 1);
        const box = flowOf.get(nodeId);
        if (box === undefined)
            continue;
        const k = arr.length;
        arr.sort((a, b) => a.otherV - b.otherV || a.plan.edge.order - b.plan.edge.order);
        arr.forEach((item, i) => {
            const v = box.v + (box.vSize * (i + 1)) / (k + 1);
            if (item.role === 's')
                item.plan.sV = v;
            else
                item.plan.tV = v;
        });
    }
    let topLaneUse = 0;
    let bottomLaneUse = 0;
    const corridorUse = new Map();
    const busUse = { n: 0 };
    const loosePortUse = new Map();
    const placedLabelRects = [];
    const edges = [];
    for (const plan of plans) {
        const { edge, sourceId, targetId, sBox, tBox, ls, lt, sV, tV } = plan;
        const candidates = [];
        const srcCluster = laneCorridor?.nodeCluster.get(sourceId) ?? -1;
        const tgtCluster = laneCorridor?.nodeCluster.get(targetId) ?? -1;
        if (laneCorridor !== null && sourceId !== targetId && srcCluster !== tgtCluster) {
            const lc = laneCorridor;
            const laneSide = (nodeId, box, clusterIdx) => {
                const c = lc.clusters[clusterIdx];
                return box.u + box.uSize / 2 < (c.x0 + c.x1) / 2 ? -1 : 1;
            };
            const step = routeStep;
            const laneOffset = (use, lanes) => ((use % lanes) - (lanes - 1) / 2) * step;
            const CORRIDOR_LANES = 6;
            const corridor = (idx, side) => {
                const key = idx + (side > 0 ? 1 : 0);
                const used = corridorUse.get(key) ?? 0;
                corridorUse.set(key, used + 1);
                return lc.corridorX[key] + laneOffset(used, CORRIDOR_LANES);
            };
            const loosePort = (nodeId, box) => {
                const used = loosePortUse.get(nodeId) ?? 0;
                loosePortUse.set(nodeId, used + 1);
                const k = Math.ceil(used / 2);
                const dir = used === 0 ? 0 : used % 2 === 1 ? 1 : -1;
                return box.u + box.uSize / 2 + dir * k * Math.max(6, step);
            };
            const srcSide = srcCluster >= 0 ? laneSide(sourceId, sBox, srcCluster) : 1;
            const tgtSide = tgtCluster >= 0 ? laneSide(targetId, tBox, tgtCluster) : 1;
            const srcX = srcCluster >= 0 ? corridor(srcCluster, srcSide) : loosePort(sourceId, sBox);
            const tgtX = tgtCluster >= 0 ? corridor(tgtCluster, tgtSide) : loosePort(targetId, tBox);
            const busLanes = Math.max(1, Math.floor((lc.busMaxY - lc.busY) / step) + 1);
            const bus = lc.busY + laneOffset(busUse.n++, Math.min(busLanes, 6));
            const srcInLane = srcCluster >= 0;
            const tgtInLane = tgtCluster >= 0;
            const bottomRowFree = srcInLane &&
                ![...lc.clusters[srcCluster].ids].some((id) => {
                    const b = flowBoxes.find((x) => x.node.id === id);
                    return b !== undefined && b.node.id !== sourceId && b.v > sBox.v + sBox.vSize + 1;
                });
            const pts = [];
            if (srcInLane && !tgtInLane && bottomRowFree) {
                const x = loosePort(sourceId, sBox);
                pts.push({ x, y: sBox.v + sBox.vSize });
                pts.push({ x, y: bus });
                pts.push({ x: tgtX, y: bus });
                pts.push({ x: tgtX, y: tBox.v });
            }
            else if (!srcInLane && tgtInLane) {
                pts.push({ x: srcX, y: sBox.v });
                pts.push({ x: srcX, y: bus });
                pts.push({ x: tgtX, y: bus });
                pts.push({ x: tgtX, y: tV });
                pts.push({ x: tBox.u + (tgtSide > 0 ? tBox.uSize : 0), y: tV });
            }
            else if (srcInLane && tgtInLane) {
                pts.push({ x: sBox.u + (srcSide > 0 ? sBox.uSize : 0), y: sV });
                pts.push({ x: srcX, y: sV });
                pts.push({ x: srcX, y: tV });
                pts.push({ x: tBox.u + (tgtSide > 0 ? tBox.uSize : 0), y: tV });
            }
            else if (srcInLane && !tgtInLane) {
                pts.push({ x: sBox.u + (srcSide > 0 ? sBox.uSize : 0), y: sV });
                pts.push({ x: srcX, y: sV });
                pts.push({ x: srcX, y: bus });
                pts.push({ x: tgtX, y: bus });
                pts.push({ x: tgtX, y: tBox.v });
            }
            else {
                pts.push({ x: srcX, y: sBox.v });
                pts.push({ x: srcX, y: bus });
                pts.push({ x: tgtX, y: bus });
                pts.push({ x: tgtX, y: tBox.v });
            }
            candidates.push(pts);
        }
        else if (laneCorridor !== null &&
            srcCluster >= 0 &&
            srcCluster === tgtCluster &&
            (tBox.u >= sBox.u + sBox.uSize || sBox.u >= tBox.u + tBox.uSize) &&
            Math.min(sBox.v + sBox.vSize, tBox.v + tBox.vSize) - Math.max(sBox.v, tBox.v) > 0 &&
            (() => {
                const rightward = tBox.u > sBox.u;
                const mid = rightward
                    ? (sBox.u + sBox.uSize + tBox.u) / 2
                    : (tBox.u + tBox.uSize + sBox.u) / 2;
                const vLo = Math.min(sV, tV) - 2;
                const vHi = Math.max(sV, tV) + 2;
                return !flowBoxes.some((b) => b.node.id !== sourceId &&
                    b.node.id !== targetId &&
                    b.u <= mid + 2 &&
                    b.u + b.uSize >= mid - 2 &&
                    b.v < vHi &&
                    b.v + b.vSize > vLo);
            })()) {
            const rightward = tBox.u > sBox.u;
            const mid = rightward
                ? (sBox.u + sBox.uSize + tBox.u) / 2
                : (tBox.u + tBox.uSize + sBox.u) / 2;
            candidates.push([
                { x: rightward ? sBox.u + sBox.uSize : sBox.u, y: sV },
                { x: mid, y: sV },
                { x: mid, y: tV },
                { x: rightward ? tBox.u : tBox.u + tBox.uSize, y: tV },
            ]);
        }
        else if (sourceId === targetId) {
            const uOut = sBox.u + sBox.uSize;
            const uBack = uOut + LAYOUT.selfLoopW;
            candidates.push([
                { x: uOut, y: sV },
                { x: uBack, y: sV },
                { x: uBack, y: tV },
                { x: uOut, y: tV },
            ]);
        }
        else if (ls < lt) {
            const uOut = sBox.u + sBox.uSize;
            const uIn = tBox.u;
            const lane = laneAfter(ls) + laneNudge(edge.order);
            candidates.push([
                { x: uOut, y: sV },
                { x: lane, y: sV },
                { x: lane, y: tV },
                { x: uIn, y: tV },
            ]);
            for (const vLane of [vTop - LAYOUT.detourGap * (1 + topLaneUse), vBottom + LAYOUT.detourGap * (1 + bottomLaneUse)]) {
                candidates.push([
                    { x: uOut, y: sV },
                    { x: lane, y: sV },
                    { x: lane, y: vLane },
                    { x: uIn, y: vLane },
                    { x: uIn, y: tV },
                ]);
            }
        }
        else if (ls > lt) {
            const uOut = sBox.u;
            const uIn = tBox.u + tBox.uSize;
            const lane = laneBefore(ls) + laneNudge(edge.order);
            candidates.push([
                { x: uOut, y: sV },
                { x: lane, y: sV },
                { x: lane, y: tV },
                { x: uIn, y: tV },
            ]);
            for (const vLane of [vTop - LAYOUT.detourGap * (1 + topLaneUse), vBottom + LAYOUT.detourGap * (1 + bottomLaneUse)]) {
                candidates.push([
                    { x: uOut, y: sV },
                    { x: lane, y: sV },
                    { x: lane, y: vLane },
                    { x: uIn, y: vLane },
                    { x: uIn, y: tV },
                ]);
            }
        }
        else {
            const uOut = sBox.u + sBox.uSize;
            const uIn = tBox.u + tBox.uSize;
            const lane = laneAfter(ls) + laneNudge(edge.order);
            candidates.push([
                { x: uOut, y: sV },
                { x: lane, y: sV },
                { x: lane, y: tV },
                { x: uIn, y: tV },
            ]);
            for (const vLane of [vTop - LAYOUT.detourGap * (1 + topLaneUse), vBottom + LAYOUT.detourGap * (1 + bottomLaneUse)]) {
                candidates.push([
                    { x: uOut, y: sV },
                    { x: lane, y: sV },
                    { x: lane, y: vLane },
                    { x: uIn, y: vLane },
                    { x: uIn, y: tV },
                ]);
            }
        }
        let chosen = null;
        let detoured = false;
        let picked = 0;
        for (let i = 0; i < candidates.length; i++) {
            const cand = candidates[i];
            if (isClear(cand, sourceId, targetId)) {
                chosen = cand;
                detoured = i > 0;
                picked = i;
                break;
            }
        }
        if (picked === 1)
            topLaneUse += 1;
        else if (picked === 2)
            bottomLaneUse += 1;
        const crosses = chosen === null;
        if (chosen === null)
            chosen = candidates[0];
        let points = simplifyPolyline(chosen.map((p) => mapPoint(p.x, p.y)));
        const declaredSource = groupById0.has(edge.source) ? edge.source : sourceId;
        const declaredTarget = groupById0.has(edge.target) ? edge.target : targetId;
        const srcGroup = declaredSource !== sourceId ? groupById.get(declaredSource) : undefined;
        const tgtGroup = declaredTarget !== targetId ? groupById.get(declaredTarget) : undefined;
        if (srcGroup !== undefined)
            points = clipAtRect(points, srcGroup.rect, 'start');
        if (tgtGroup !== undefined)
            points = clipAtRect(points, tgtGroup.rect, 'end');
        points = simplifyPolyline(points);
        const routed = {
            id: edge.id,
            source: sourceId,
            target: targetId,
            declaredSource,
            declaredTarget,
            type: edge.type,
            ...(edge.label !== undefined ? { label: edge.label } : {}),
            points,
            labelAnchor: 'middle',
            crossesNode: crosses,
            detoured,
        };
        if (edge.label !== undefined && points.length >= 2) {
            const segs = points.slice(0, -1).map((a, i) => ({ a, b: points[i + 1] }));
            const segLen = (a, b) => Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
            const ordered = [...segs].sort((x, y) => segLen(y.a, y.b) - segLen(x.a, x.b));
            const boxRects = [
                ...nodes.map((n) => n.rect),
                ...groups.map((g) => g.rect),
            ];
            const labelW = measureText(edge.label, FONT_SIZE.edgeLabel);
            const candidates = [];
            for (const seg of ordered) {
                const horizontal = Math.abs(seg.a.y - seg.b.y) < 0.5;
                for (const t of [0.5, 0.35, 0.65, 0.25, 0.75]) {
                    const p = { x: seg.a.x + (seg.b.x - seg.a.x) * t, y: seg.a.y + (seg.b.y - seg.a.y) * t };
                    for (const off of [6, 18, 30, -12]) {
                        candidates.push(horizontal
                            ? { pos: { x: p.x, y: p.y - off }, anchor: 'middle' }
                            : { pos: { x: p.x + off, y: p.y }, anchor: 'start' });
                    }
                }
            }
            const fits = (c) => {
                const x0 = c.anchor === 'middle' ? c.pos.x - labelW / 2 : c.pos.x;
                const rect = { x: x0 - 3, y: c.pos.y - FONT_SIZE.edgeLabel, w: labelW + 6, h: FONT_SIZE.edgeLabel * 1.3 };
                for (const b of boxRects)
                    if (rectsOverlap(rect, b, 1))
                        return false;
                for (const placed of placedLabelRects)
                    if (rectsOverlap(rect, placed, 1))
                        return false;
                return true;
            };
            const pick = candidates.find(fits) ?? candidates[0];
            {
                const x0 = pick.anchor === 'middle' ? pick.pos.x - labelW / 2 : pick.pos.x;
                placedLabelRects.push({ x: x0 - 3, y: pick.pos.y - FONT_SIZE.edgeLabel, w: labelW + 6, h: FONT_SIZE.edgeLabel * 1.3 });
            }
            routed.labelPos = { x: r3(pick.pos.x), y: r3(pick.pos.y) };
            routed.labelAnchor = pick.anchor;
        }
        edges.push(routed);
    }
    const labels = [];
    for (const label of diagram.labels) {
        const node = nodeById.get(label.anchor);
        if (node !== undefined) {
            labels.push({ id: label.id, text: label.text, x: r3(node.rect.x + node.rect.w / 2), y: r3(rectBottom(node.rect) + 15), anchor: 'middle' });
            continue;
        }
        const group = groupById.get(label.anchor);
        if (group !== undefined) {
            labels.push({ id: label.id, text: label.text, x: r3(rectRight(group.rect) - 8), y: r3(group.rect.y + 14), anchor: 'end' });
            continue;
        }
        const edge = edges.find((e) => e.id === label.anchor);
        if (edge?.labelPos !== undefined) {
            labels.push({ id: label.id, text: label.text, x: r3(edge.labelPos.x), y: r3(edge.labelPos.y), anchor: edge.labelAnchor });
        }
    }
    const flowBounds = unionRects([
        ...nodes.map((n) => n.rect),
        ...groups.map((g) => g.rect),
        ...edges.map((e) => unionRects(e.points.map((pt) => ({ x: pt.x, y: pt.y, w: 0, h: 0 })))).filter((r) => r !== null),
    ]) ?? { x: 0, y: 0, w: 0, h: 0 };
    const cards = buildCardPanel(diagram.cards, flowBounds);
    const title = diagram.title;
    const titleBand = title !== undefined ? LAYOUT.titleBand : 0;
    const boundsList = [
        ...nodes.map((n) => n.rect),
        ...groups.map((g) => g.rect),
        ...cards.map((c) => c.rect),
        ...edges.map((e) => unionRects(e.points.map((p) => ({ x: p.x, y: p.y, w: 0, h: 0 })))).filter((r) => r !== null),
    ];
    const bounds = unionRects(boundsList) ?? { x: 0, y: 0, w: 0, h: 0 };
    const dx = LAYOUT.canvasMargin - bounds.x;
    const dy = LAYOUT.canvasMargin + titleBand - bounds.y;
    const shift = (p) => ({ x: r3(p.x + dx), y: r3(p.y + dy) });
    for (const n of nodes)
        n.rect = { x: r3(n.rect.x + dx), y: r3(n.rect.y + dy), w: n.rect.w, h: n.rect.h };
    for (const g of groups)
        g.rect = { x: r3(g.rect.x + dx), y: r3(g.rect.y + dy), w: g.rect.w, h: g.rect.h };
    for (const c of cards)
        c.rect = { x: r3(c.rect.x + dx), y: r3(c.rect.y + dy), w: c.rect.w, h: c.rect.h };
    for (const e of edges) {
        e.points = e.points.map(shift);
        if (e.labelPos !== undefined)
            e.labelPos = shift(e.labelPos);
    }
    for (const l of labels) {
        l.x = r3(l.x + dx);
        l.y = r3(l.y + dy);
    }
    const contentW = bounds.w + 2 * LAYOUT.canvasMargin;
    const contentH = bounds.h + 2 * LAYOUT.canvasMargin + titleBand;
    const requestedW = diagram.canvas.width ?? 0;
    const requestedH = diagram.canvas.height ?? 0;
    if (requestedW > 0 && requestedW + 0.5 < contentW) {
        diagnostics.push(warning('CANVAS_TOO_SMALL', `Requested canvas width ${requestedW} is smaller than the content (${r3(contentW)}).`, undefined, 'Omit canvas to let the renderer size it, or raise the value.'));
    }
    if (requestedH > 0 && requestedH + 0.5 < contentH) {
        diagnostics.push(warning('CANVAS_TOO_SMALL', `Requested canvas height ${requestedH} is smaller than the content (${r3(contentH)}).`, undefined, 'Omit canvas to let the renderer size it, or raise the value.'));
    }
    const width = r3(Math.max(requestedW, contentW));
    const height = r3(Math.max(requestedH, contentH));
    return {
        width,
        height,
        ...(title !== undefined ? { title } : {}),
        titleX: LAYOUT.canvasMargin,
        titleY: LAYOUT.canvasMargin + FONT_SIZE.title,
        nodes,
        nodeById,
        groups,
        groupById,
        edges,
        labels,
        cards,
        layerBands: layerIndexes.map((l) => ({ start: bandStart.get(l), end: bandStart.get(l) + bandWidth.get(l) })),
        diagnostics,
    };
}
function computeLayers(diagram, edges) {
    const outgoing = new Map();
    for (const node of diagram.nodes)
        outgoing.set(node.id, []);
    for (const e of edges) {
        if (e.source === e.target)
            continue;
        outgoing.get(e.source)?.push({ id: e.id, target: e.target });
    }
    const color = new Map();
    for (const node of diagram.nodes)
        color.set(node.id, 0);
    const backEdges = new Set();
    const forward = new Map();
    for (const root of diagram.nodes) {
        if (color.get(root.id) !== 0)
            continue;
        const stack = [{ id: root.id, next: 0 }];
        color.set(root.id, 1);
        while (stack.length > 0) {
            const frame = stack[stack.length - 1];
            const children = outgoing.get(frame.id) ?? [];
            if (frame.next >= children.length) {
                color.set(frame.id, 2);
                stack.pop();
                continue;
            }
            const child = children[frame.next];
            frame.next += 1;
            const c = color.get(child.target) ?? 0;
            if (c === 1) {
                backEdges.add(child.id);
                continue;
            }
            const list = forward.get(frame.id);
            if (list === undefined)
                forward.set(frame.id, [child.target]);
            else
                list.push(child.target);
            if (c === 0) {
                color.set(child.target, 1);
                stack.push({ id: child.target, next: 0 });
            }
        }
    }
    const indegree = new Map();
    for (const node of diagram.nodes)
        indegree.set(node.id, 0);
    for (const targets of forward.values())
        for (const t of targets)
            indegree.set(t, (indegree.get(t) ?? 0) + 1);
    const layer = new Map();
    for (const node of diagram.nodes)
        layer.set(node.id, 0);
    const queue = diagram.nodes.filter((n) => (indegree.get(n.id) ?? 0) === 0).map((n) => n.id);
    let processed = 0;
    while (queue.length > 0) {
        const id = queue.shift();
        processed += 1;
        for (const t of forward.get(id) ?? []) {
            layer.set(t, Math.max(layer.get(t) ?? 0, (layer.get(id) ?? 0) + 1));
            const d = (indegree.get(t) ?? 1) - 1;
            indegree.set(t, d);
            if (d === 0)
                queue.push(t);
        }
    }
    return { layer, backEdges, unlayerable: processed < diagram.nodes.length };
}
export function clipAtRect(points, rect, side) {
    if (points.length < 2)
        return [...points];
    const seq = side === 'end' ? [...points] : [...points].reverse();
    let k = -1;
    for (let i = 0; i < seq.length; i++) {
        if (!insideRect(seq[i], rect))
            k = i;
    }
    if (k < 0 || k + 1 >= seq.length)
        return [...points];
    const hit = segmentEntryPoint(seq[k], seq[k + 1], rect);
    if (hit === null)
        return [...points];
    const trimmedSeq = [...seq.slice(0, k + 1), hit];
    return side === 'end' ? trimmedSeq : trimmedSeq.reverse();
}
function insideRect(p, r) {
    return p.x > r.x && p.x < rectRight(r) && p.y > r.y && p.y < rectBottom(r);
}
function segmentEntryPoint(a, b, r) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (Math.abs(dy) < 0.001) {
        const y = a.y;
        if (y <= r.y || y >= rectBottom(r))
            return null;
        const lo = Math.min(a.x, b.x);
        const hi = Math.max(a.x, b.x);
        if (hi <= r.x || lo >= rectRight(r))
            return null;
        const x = dx > 0 ? Math.max(lo, r.x) : Math.min(hi, rectRight(r));
        return { x: r3(x), y: r3(y) };
    }
    if (Math.abs(dx) < 0.001) {
        const x = a.x;
        if (x <= r.x || x >= rectRight(r))
            return null;
        const lo = Math.min(a.y, b.y);
        const hi = Math.max(a.y, b.y);
        if (hi <= r.y || lo >= rectBottom(r))
            return null;
        const y = dy > 0 ? Math.max(lo, r.y) : Math.min(hi, rectBottom(r));
        return { x: r3(x), y: r3(y) };
    }
    return null;
}
//# sourceMappingURL=layout.js.map