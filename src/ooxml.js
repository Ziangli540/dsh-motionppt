/**
 * DrawingML 与 PresentationML 片段构造。只生成原生形状、文本与对象级动画时间节点。
 * 坐标单位：画布像素；1 px = 6350 EMU（12192000 EMU / 1920 px 的 16:9 版面）。
 */

export const EMU_PER_PX = 6350;
export const NS_A = 'http://schemas.openxmlformats.org/drawingml/2006/main';
export const NS_R = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
export const NS_P = 'http://schemas.openxmlformats.org/presentationml/2006/main';
export const NS_CT = 'http://schemas.openxmlformats.org/package/2006/content-types';
export const NS_REL = 'http://schemas.openxmlformats.org/package/2006/relationships';

export function px(value) {
  return Math.round(Number(value) * EMU_PER_PX);
}

export function xmlEscape(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function hexColor(value, fallback = 'FFFFFF') {
  const text = String(value ?? '').replace('#', '').trim();
  return /^[0-9a-fA-F]{6}$/.test(text) ? text.toUpperCase() : fallback;
}

function xfrm(geometry) {
  const rot = geometry.rot ? ` rot="${Math.round(Number(geometry.rot) * 60000)}"` : ' rot="0"';
  // 负的宽高在 OOXML 里不合法：折算成左上角加 flipH/flipV，连接线与任意方向位移都能正常画。
  const w = Number(geometry.w ?? 0);
  const h = Number(geometry.h ?? 0);
  const flip = `${w < 0 ? ' flipH="1"' : ''}${h < 0 ? ' flipV="1"' : ''}`;
  const x = px(w < 0 ? Number(geometry.x ?? 0) + w : geometry.x);
  const y = px(h < 0 ? Number(geometry.y ?? 0) + h : geometry.y);
  return `<a:xfrm${rot}${flip}><a:off x="${x}" y="${y}"/><a:ext cx="${px(Math.abs(w))}" cy="${px(Math.abs(h))}"/></a:xfrm>`;
}

function fillXml(style) {
  if (!style || style.fill === null || style.fill === 'none') return '<a:noFill/>';
  return `<a:solidFill><a:srgbClr val="${hexColor(style.fill)}"/></a:solidFill>`;
}

function lineXml(style) {
  if (!style || style.line === null || style.line === 'none') return '<a:ln><a:noFill/></a:ln>';
  const width = Math.max(0, Math.round(Number(style.lineWidth ?? 1) * 12700));
  return `<a:ln w="${width}"><a:solidFill><a:srgbClr val="${hexColor(style.line, '000000')}"/></a:solidFill></a:ln>`;
}

function paragraphXml(text, style) {
  const size = Math.round(Number(style?.fontSize ?? 24) * 100);
  const bold = style?.bold ? ' b="1"' : '';
  const align = style?.align ?? 'ctr';
  const color = hexColor(style?.color ?? '1F1F1F', '1F1F1F');
  const lines = String(text ?? '').split('\n');
  return lines
    .map(
      (line) =>
        `<a:p><a:pPr algn="${align}"/><a:r><a:rPr lang="zh-CN" sz="${size}"${bold} dirty="0"><a:solidFill><a:srgbClr val="${color}"/></a:solidFill></a:rPr><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`,
    )
    .join('');
}

/** 单个逻辑对象 → 一个原生形状。kind=line 使用连接线，其余使用预设几何。 */
export function shapeXml(object, nativeId) {
  const prst = object.kind === 'line' ? 'line' : object.kind === 'text' ? 'rect' : object.kind;
  const geometry = object.geometry || { x: 0, y: 0, w: 100, h: 100 };
  const style = object.style || {};
  const name = `${object.object_id}`;
  const isText = object.kind === 'text' || (object.text && String(object.text).length > 0);

  if (object.kind === 'line') {
    return `<p:cxnSp><p:nvCxnSpPr><p:cNvPr id="${nativeId}" name="${xmlEscape(name)}"/><p:cNvCxnSpPr/><p:nvPr/></p:nvCxnSpPr><p:spPr>${xfrm(geometry)}<a:prstGeom prst="line"><a:avLst/></a:prstGeom>${lineXml(style)}</p:spPr></p:cxnSp>`;
  }

  const txBody = isText
    ? `<p:txBody><a:bodyPr wrap="square" anchor="${style.anchor ?? 'ctr'}" lIns="0" tIns="0" rIns="0" bIns="0"><a:noAutofit/></a:bodyPr><a:lstStyle/>${paragraphXml(object.text ?? '', style)}</p:txBody>`
    : '<p:txBody><a:bodyPr/><a:lstStyle/><a:p/></p:txBody>';

  return `<p:sp><p:nvSpPr><p:cNvPr id="${nativeId}" name="${xmlEscape(name)}"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>${xfrm(geometry)}<a:prstGeom prst="${prst}"><a:avLst/></a:prstGeom>${object.kind === 'text' ? '<a:noFill/>' : fillXml(style)}${lineXml(style)}</p:spPr>${txBody}</p:sp>`;
}

function visibilitySet(id, spid, value) {
  return `<p:set><p:cBhvr><p:cTn id="${id}" dur="1" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst></p:cTn><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr><p:to><p:strVal val="${value}"/></p:to></p:set>`;
}

function effectBody(animation, spid, nextId) {
  const dur = Math.max(1, Math.round(Number(animation.duration_ms) || 1));
  const params = animation.params || {};
  switch (animation.type) {
    case 'entrance.appear':
      return { presetClass: 'entr', presetID: 1, xml: visibilitySet(nextId(), spid, 'visible') };
    case 'exit.disappear':
      return { presetClass: 'exit', presetID: 1, xml: visibilitySet(nextId(), spid, 'hidden') };
    case 'entrance.fade':
      return {
        presetClass: 'entr',
        presetID: 10,
        xml: `${visibilitySet(nextId(), spid, 'visible')}<p:animEffect transition="in" filter="fade"><p:cBhvr><p:cTn id="${nextId()}" dur="${dur}"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:animEffect>`,
      };
    case 'exit.fade':
      return {
        presetClass: 'exit',
        presetID: 10,
        xml: `<p:animEffect transition="out" filter="fade"><p:cBhvr><p:cTn id="${nextId()}" dur="${dur}"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl></p:cBhvr></p:animEffect>${visibilitySet(nextId(), spid, 'hidden')}`,
      };
    case 'emphasis.rotate': {
      const degrees = Number(params.degrees ?? 360);
      return {
        presetClass: 'emph',
        presetID: 8,
        xml: `<p:animRot by="${Math.round(degrees * 60000)}"><p:cBhvr><p:cTn id="${nextId()}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>r</p:attrName></p:attrNameLst></p:cBhvr></p:animRot>`,
      };
    }
    case 'emphasis.grow': {
      const scale = Number(params.scale ?? 1.5);
      const pct = Math.round(scale * 100000);
      // p:to 的百分比是属性，不是子元素；写成子节点会让 PowerPoint 判整份文件损坏。
      return {
        presetClass: 'emph',
        presetID: 6,
        xml: `<p:animScale><p:cBhvr><p:cTn id="${nextId()}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_w</p:attrName><p:attrName>ppt_h</p:attrName></p:attrNameLst></p:cBhvr><p:to x="${pct}" y="${pct}"/></p:animScale>`,
      };
    }
    case 'motion.path': {
      const to = params.to || { x: 0, y: 0 };
      const path = params.path || `M 0 0 L ${Number(to.x ?? 0).toFixed(4)} ${Number(to.y ?? 0).toFixed(4)}`;
      return {
        presetClass: 'path',
        presetID: 2,
        xml: `<p:animMotion origin="layout" path="${xmlEscape(path)}" pathEditMode="relative" ptsTypes="AA"><p:cBhvr><p:cTn id="${nextId()}" dur="${dur}" fill="hold"/><p:tgtEl><p:spTgt spid="${spid}"/></p:tgtEl><p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>`,
      };
    }
    default:
      throw new Error(`未实现的原生映射: ${animation.type}`);
  }
}

/**
 * 时间轴 → p:timing。按开始时间排序，逐个效果计算相对前一效果的触发方式：
 * 与前一效果重叠用 withEffect，接在其后结束用 afterEffect，并对 delay 取整毫秒。
 */
export function timingXml(animations, idByObject, sceneDurationMs) {
  if (!animations.length) return '';
  const ordered = [...animations].sort((a, b) => a.start_ms - b.start_ms || String(a.animation_id).localeCompare(String(b.animation_id)));
  let counter = 2;
  const nextId = () => {
    counter += 1;
    return counter;
  };
  const effects = [];
  let prevStart = 0;
  let prevEnd = 0;
  for (const animation of ordered) {
    const spid = idByObject.get(animation.target_id);
    if (!spid) throw new Error(`动画目标不存在: ${animation.target_id}`);
    const start = Math.max(0, Math.round(Number(animation.start_ms) || 0));
    const body = effectBody(animation, spid, nextId);
    let nodeType;
    let delay;
    if (start >= prevEnd) {
      nodeType = 'afterEffect';
      delay = start - prevEnd;
    } else if (start >= prevStart) {
      nodeType = 'withEffect';
      delay = start - prevStart;
    } else {
      nodeType = 'withEffect';
      delay = 0;
    }
    if (Number(start) + Number(animation.duration_ms || 0) > sceneDurationMs) {
      throw new Error(
        `动画 ${animation.animation_id} 的结束时间 ${start + Number(animation.duration_ms || 0)}ms 超出场景时长 ${sceneDurationMs}ms`,
      );
    }
    effects.push(
      `<p:par><p:cTn id="${nextId()}" presetID="${body.presetID}" presetClass="${body.presetClass}" fill="hold" grpId="0" nodeType="${nodeType}"><p:stCondLst><p:cond delay="${delay}"/></p:stCondLst><p:childTnLst>${body.xml}</p:childTnLst></p:cTn></p:par>`,
    );
    prevStart = start;
    prevEnd = Math.max(prevEnd, start + Number(animation.duration_ms || 0));
  }
  return `<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst><p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst><p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/></p:stCondLst><p:childTnLst>${effects.join('')}</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn><p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst><p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq></p:childTnLst></p:cTn></p:par></p:tnLst></p:timing>`;
}

export function slideXml({ objects, animations, durationMs, transition = 'fade' }) {
  const idByObject = new Map();
  let native = 1;
  const shapes = objects
    .slice()
    .sort((a, b) => (Number(a.layer ?? 0) - Number(b.layer ?? 0)) || String(a.object_id).localeCompare(String(b.object_id)))
    .map((object) => {
      native += 1;
      idByObject.set(object.object_id, native);
      return shapeXml(object, native);
    })
    .join('');
  const transitionXml =
    transition === 'fade'
      ? `<p:transition spd="med" advTm="${Math.max(1, Math.round(durationMs))}"><p:fade/></p:transition>`
      : `<p:transition advTm="${Math.max(1, Math.round(durationMs))}"/>`;
  return {
    xml: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><p:sld xmlns:a="${NS_A}" xmlns:r="${NS_R}" xmlns:p="${NS_P}"><p:cSld><p:spTree><p:nvGrpSpPr><p:cNvPr id="1" name=""/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="0" cy="0"/><a:chOff x="0" y="0"/><a:chExt cx="0" cy="0"/></a:xfrm></p:grpSpPr>${shapes}</p:spTree></p:cSld><p:clrMapOvr><a:masterClrMapping/></p:clrMapOvr>${transitionXml}${timingXml(animations, idByObject, durationMs)}</p:sld>`,
    idByObject,
  };
}
