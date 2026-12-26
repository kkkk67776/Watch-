import {
  CinematicEngineAdapter,
  ENGINEERING_CALLOUTS,
  getSceneAtTime,
  SubtitleMode,
  TOTAL_AD_DURATION_SEC,
} from '../types/cinematic';

export interface DirectorFrameState {
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  watchRotY: number;
  watchRotX: number;
  explode: number;
  exposure: number;
  gearSpeed: number;
  balanceSpeed: number;
  sceneId: string;
  sceneProgress: number; // 0..1 within current scene
}

// Smooth cubic easing helpers
const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const easeInOutCubic = (x: number) => {
  const t = clamp01(x);
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
};
const easeOutCubic = (x: number) => 1 - Math.pow(1 - clamp01(x), 3);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (
  a: [number, number, number],
  b: [number, number, number],
  t: number
): [number, number, number] => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];

/**
 * Deterministic mathematical timeline choreographer for the 56-second
 * NIAPOLOR AM-01 — Abdelkader Bahri Edition 10-scene commercial film.
 */
export function evaluateCinematicFrame(rawTimeSec: number): DirectorFrameState {
  const t = Math.max(0, Math.min(TOTAL_AD_DURATION_SEC, rawTimeSec));

  // SCENE 01 — NIAPOLOR FROM DARKNESS (0.0 – 5.0s)
  if (t < 5.0) {
    const p = t / 5.0;
    const e = easeInOutCubic(p);
    return {
      sceneId: 'intro',
      sceneProgress: p,
      cameraPos: lerp3([0.0, 0.48, 9.8], [1.9, 0.85, 7.1], e),
      // Slightly raised target frames watch comfortably beneath the NIAPOLOR title card
      cameraTarget: [0, 0.56, 0],
      watchRotY: lerp(-0.62, -0.14, e),
      watchRotX: lerp(0.14, 0.04, e),
      explode: 0,
      exposure: lerp(0.06, 1.08, easeOutCubic(Math.min(1, p * 1.4))),
      gearSpeed: lerp(0.35, 1.1, e),
      balanceSpeed: 1.0,
    };
  }

  // SCENE 02 — NEW SILHOUETTE REVEAL (5.0 – 10.0s)
  if (t < 10.0) {
    const p = (t - 5.0) / 5.0;
    const e = easeInOutCubic(p);
    return {
      sceneId: 'silhouette',
      sceneProgress: p,
      cameraPos: lerp3([1.9, 0.85, 7.1], [-2.55, 0.55, 5.65], e),
      cameraTarget: lerp3([0, 0.56, 0], [0, -0.02, 0], easeOutCubic(Math.min(1, p * 1.3))),
      watchRotY: lerp(-0.14, 0.24, e),
      watchRotX: lerp(0.04, 0.02, e),
      explode: 0,
      exposure: lerp(1.08, 1.16, Math.sin(p * Math.PI)),
      gearSpeed: 1.15,
      balanceSpeed: 1.05,
    };
  }

  // SCENE 03 — 360° ARCHITECTURAL ORBIT (10.0 – 15.5s)
  if (t < 15.5) {
    const p = (t - 10.0) / 5.5;
    const e = easeInOutCubic(p);
    const orbitRot = e * Math.PI * 2;
    return {
      sceneId: 'orbit',
      sceneProgress: p,
      cameraPos: lerp3([-2.55, 0.55, 5.65], [1.4, 0.72, 5.8], e),
      cameraTarget: [0, -0.04, 0],
      watchRotY: lerp(0.24, 0.0, clamp01(p * 1.2)) + orbitRot,
      watchRotX: Math.sin(p * Math.PI) * 0.14,
      explode: 0,
      exposure: 1.15,
      gearSpeed: 1.25,
      balanceSpeed: 1.1,
    };
  }

  // SCENE 04 — MACRO CLOSE-UP ON REAL CNC ENGRAVINGS (15.5 – 22.0s)
  // Beat A: Front dial top plaque (`NIAPOLOR`)
  // Beat B: Front dial bottom plaque (`DESIGNED BY ABDELKADER BAHRI`)
  // Beat C: Left case flank (`ABDELKADER BAHRI` facing -X)
  if (t < 22.0) {
    const p = (t - 15.5) / 6.5;
    let camPos: [number, number, number];
    let camTarget: [number, number, number];
    let rotY = 0;

    if (p < 0.36) {
      const sp = easeInOutCubic(p / 0.36);
      camPos = lerp3([1.4, 0.72, 5.8], [0.18, 1.32, 2.25], sp);
      camTarget = lerp3([0, -0.04, 0], [0.0, 1.28, 0.22], sp);
      rotY = lerp(0.0, -0.06, sp);
    } else if (p < 0.68) {
      const sp = easeInOutCubic((p - 0.36) / 0.32);
      camPos = lerp3([0.18, 1.32, 2.25], [-0.22, -1.3, 2.15], sp);
      camTarget = lerp3([0.0, 1.28, 0.22], [0.0, -1.28, 0.22], sp);
      rotY = lerp(-0.06, 0.08, sp);
    } else {
      const sp = easeInOutCubic((p - 0.68) / 0.32);
      camPos = lerp3([-0.22, -1.3, 2.15], [-4.55, 0.12, 1.05], sp);
      camTarget = lerp3([0.0, -1.28, 0.22], [-2.02, 0.0, 0.0], sp);
      rotY = lerp(0.08, -0.06, sp);
    }

    return {
      sceneId: 'engravings',
      sceneProgress: p,
      cameraPos: camPos,
      cameraTarget: camTarget,
      watchRotY: rotY,
      watchRotX: 0.02,
      explode: 0,
      exposure: 1.18,
      gearSpeed: 0.9,
      balanceSpeed: 1.0,
    };
  }

  // SCENE 05 — THE MECHANICAL HEART (22.0 – 28.0s)
  if (t < 28.0) {
    const p = (t - 22.0) / 6.0;
    const e = easeInOutCubic(p);
    const pos =
      p < 0.5
        ? lerp3([-4.55, 0.08, 1.05], [0.42, 0.14, 2.7], easeInOutCubic(p * 2))
        : lerp3([0.42, 0.14, 2.7], [0.34, -0.9, 2.18], easeInOutCubic((p - 0.5) * 2));
    const target =
      p < 0.5
        ? lerp3([-1.92, 0.0, 0.0], [0.0, 0.02, 0.02], easeInOutCubic(p * 2))
        : lerp3([0.0, 0.02, 0.02], [0.0, -0.82, 0.04], easeInOutCubic((p - 0.5) * 2));

    return {
      sceneId: 'heart',
      sceneProgress: p,
      cameraPos: pos,
      cameraTarget: target,
      watchRotY: Math.sin(p * Math.PI) * 0.14,
      watchRotX: 0.02,
      explode: 0,
      exposure: 1.08,
      gearSpeed: lerp(1.1, 2.5, e),
      balanceSpeed: 1.35,
    };
  }

  // SCENE 06 — SEQUENTIAL EXPLODED VIEW (28.0 – 34.0s)
  if (t < 34.0) {
    const p = (t - 28.0) / 6.0;
    const camPull = easeInOutCubic(Math.min(1, p * 1.12));
    const exp = easeInOutCubic(Math.max(0, Math.min(1, (p - 0.08) / 0.68)));
    const orbitAngle = lerp(0.55, 1.24, easeInOutCubic(p));
    const dist = lerp(2.25, 8.65, camPull);
    return {
      sceneId: 'exploded',
      sceneProgress: p,
      cameraPos: [
        Math.sin(orbitAngle) * dist,
        lerp(-0.4, 2.35, camPull),
        Math.cos(orbitAngle) * dist,
      ],
      cameraTarget: lerp3([0, -0.6, 0], [0, -0.1, 0], camPull),
      watchRotY: 0,
      watchRotX: 0,
      explode: exp,
      exposure: 1.12,
      gearSpeed: lerp(2.4, 0.22, easeOutCubic(Math.min(1, p * 1.6))),
      balanceSpeed: lerp(1.3, 0.45, easeOutCubic(Math.min(1, p * 1.6))),
    };
  }

  // SCENE 07 — INTERNAL ENGINEERING EXPLORATION (34.0 – 40.5s)
  if (t < 40.5) {
    const p = (t - 34.0) / 6.5;
    const orbitAngle = lerp(1.24, 0.72, easeInOutCubic(p));
    const dist = 8.9;
    return {
      sceneId: 'explanation',
      sceneProgress: p,
      cameraPos: [Math.sin(orbitAngle) * dist, lerp(2.35, 1.35, p), Math.cos(orbitAngle) * dist],
      cameraTarget: [0, -0.12, 0],
      watchRotY: 0,
      watchRotX: 0,
      explode: 1.0,
      exposure: 1.1,
      gearSpeed: 0.26,
      balanceSpeed: 0.68,
    };
  }

  // SCENE 08 — AUTOMATIC REASSEMBLY (40.5 – 45.5s)
  if (t < 45.5) {
    const p = (t - 40.5) / 5.0;
    const e = easeInOutCubic(p);
    const orbitAngle = lerp(0.72, 0.24, e);
    const dist = lerp(8.9, 6.2, e);
    return {
      sceneId: 'reassembly',
      sceneProgress: p,
      cameraPos: [Math.sin(orbitAngle) * dist, lerp(1.35, 0.55, e), Math.cos(orbitAngle) * dist],
      cameraTarget: [0, -0.12, 0],
      watchRotY: 0,
      watchRotX: 0,
      explode: 1.0 - easeInOutCubic(Math.min(1, p * 1.15)),
      exposure: 1.12,
      gearSpeed: lerp(0.26, 1.4, easeInOutCubic(Math.max(0, (p - 0.52) / 0.48))),
      balanceSpeed: lerp(0.68, 1.08, e),
    };
  }

  // SCENE 09 — ENGRAVED EXHIBITION CASEBACK REVEAL (45.5 – 50.5s)
  if (t < 50.5) {
    const p = (t - 45.5) / 5.0;
    const e = easeInOutCubic(p);
    const flipAngle = lerp(0.0, Math.PI, easeInOutCubic(Math.min(1, p * 1.35)));
    const camPos = lerp3([1.45, 0.55, 6.05], [0.0, 0.28, 4.95], e);
    return {
      sceneId: 'caseback',
      sceneProgress: p,
      cameraPos: camPos,
      cameraTarget: [0, -0.02, 0],
      watchRotY: flipAngle + Math.sin(Math.max(0, p - 0.45) * Math.PI * 1.8) * 0.14,
      watchRotX: lerp(0.0, 0.04, e),
      explode: 0,
      exposure: 1.24,
      gearSpeed: 1.2,
      balanceSpeed: 1.05,
    };
  }

  // SCENE 10 — FINAL SHOT & DESIGNER SIGNATURE (50.5 – 56.0s)
  const p = (t - 50.5) / 5.5;
  const e = easeInOutCubic(p);
  return {
    sceneId: 'signature',
    sceneProgress: p,
    cameraPos: lerp3([0.0, 0.28, 4.95], [0.0, 0.12, 7.6], e),
    cameraTarget: [0, -0.02, 0],
    watchRotY: lerp(Math.PI, Math.PI * 2 + 0.18, easeInOutCubic(Math.min(1, p * 1.2))),
    watchRotX: 0,
    explode: 0,
    exposure: lerp(1.22, 0.3, easeOutCubic(Math.min(1, p * 1.35))),
    gearSpeed: 0.72,
    balanceSpeed: 0.85,
  };
}

function fadeEnvelope(p: number, fadeIn = 0.15, fadeOut = 0.18): number {
  const a = clamp01(p / fadeIn);
  const b = clamp01((1 - p) / fadeOut);
  return Math.min(a, b);
}

/**
 * Renders a complete cinema-grade composited frame (real 3D WebGL frame + vignettes +
 * Scene 01/04/09/10 luxury typography + Scene 07 live 3D-projected engineering leader lines +
 * Arabic/English subtitles) onto any 2D Canvas (live preview OR 1080p/4K MP4 export!).
 */
export function drawCompositedFrame(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  engine: CinematicEngineAdapter,
  timeSec: number,
  subtitleMode: SubtitleMode
): void {
  const state = evaluateCinematicFrame(timeSec);
  const scene = getSceneAtTime(timeSec);
  const isPortrait = h > w;
  const scale = Math.min(w, h) / 1080;

  // 1. Background warm-obsidian clear + draw live WebGL watch canvas centered
  ctx.fillStyle = '#09080a';
  ctx.fillRect(0, 0, w, h);

  const glCanvas = engine.getCanvas();
  const srcW = glCanvas.width || w;
  const srcH = glCanvas.height || h;
  const srcAspect = srcW / srcH;
  const dstAspect = w / h;

  let drawW = w;
  let drawH = h;
  let drawX = 0;
  let drawY = 0;
  if (srcAspect > dstAspect) {
    drawH = h;
    drawW = h * srcAspect;
    drawX = (w - drawW) * 0.5;
  } else {
    drawW = w;
    drawH = w / srcAspect;
    drawY = (h - drawH) * 0.5;
  }
  ctx.drawImage(glCanvas, drawX, drawY, drawW, drawH);

  // 2. Subtle cinema edge vignette for deep studio drama
  const vig = ctx.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.34,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.72
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(9,8,10,0.6)');
  ctx.fillStyle = vig;
  ctx.fillRect(0, 0, w, h);

  // Subtle gold hairline cinema letterbox frame
  ctx.strokeStyle = 'rgba(220, 184, 126, 0.16)';
  ctx.lineWidth = Math.max(1, 1.5 * scale);
  const pad = 28 * scale;
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Small unobtrusive scene index kicker top-start (except intro & signature)
  if (state.sceneId !== 'signature' && state.sceneId !== 'intro') {
    const kAlpha = fadeEnvelope(state.sceneProgress, 0.12, 0.12) * 0.88;
    ctx.save();
    ctx.globalAlpha = kAlpha;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#dcb87e';
    ctx.font = `600 ${Math.round(20 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillText(`SCENE ${scene.index}`, pad + 26 * scale, pad + 22 * scale);

    ctx.fillStyle = 'rgba(241, 243, 246, 0.88)';
    ctx.font = `500 ${Math.round(22 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText(scene.title.en, pad + 26 * scale, pad + 50 * scale);
    ctx.restore();
  }

  // 3. SCENE 01 — Opening Brand Title Card (clean top backdrop so title never clashes with bezel)
  if (state.sceneId === 'intro') {
    const alpha = fadeEnvelope(state.sceneProgress, 0.22, 0.22);
    ctx.save();
    ctx.globalAlpha = alpha;
    const titleGrad = ctx.createLinearGradient(0, 0, 0, h * 0.34);
    titleGrad.addColorStop(0, 'rgba(5, 7, 11, 0.88)');
    titleGrad.addColorStop(0.65, 'rgba(5, 7, 11, 0.46)');
    titleGrad.addColorStop(1, 'rgba(5, 7, 11, 0)');
    ctx.fillStyle = titleGrad;
    ctx.fillRect(0, 0, w, h * 0.34);

    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const titleY = isPortrait ? h * 0.14 : h * 0.13;
    ctx.fillStyle = '#f5f7fa';
    ctx.font = `600 ${Math.round((isPortrait ? 58 : 76) * scale)}px "Cinzel", Georgia, serif`;
    ctx.fillText('NIAPOLOR', w * 0.5, titleY);

    ctx.fillStyle = '#dcb87e';
    ctx.font = `500 ${Math.round(20 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('AM-01  ·  A DISTINCTIVE MECHANICAL CREATION', w * 0.5, titleY + 52 * scale);

    // Thin animated gold rule
    const lineW = (isPortrait ? 200 : 280) * scale * easeOutCubic(state.sceneProgress * 1.4);
    ctx.strokeStyle = 'rgba(220, 184, 126, 0.65)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - lineW * 0.5, titleY + 84 * scale);
    ctx.lineTo(w * 0.5 + lineW * 0.5, titleY + 84 * scale);
    ctx.stroke();
    ctx.restore();
  }

  // 4. SCENE 04 — Subtle engraving beat indicator for dial & flank close-ups
  if (state.sceneId === 'engravings') {
    const p = state.sceneProgress;
    const tag =
      p < 0.36
        ? 'ENGRAVED DIAL · NIAPOLOR'
        : p < 0.68
          ? 'ENGRAVED DIAL · DESIGNED BY ABDELKADER BAHRI'
          : 'LEFT CASE FLANK · ABDELKADER BAHRI';
    const localAlpha =
      p < 0.36
        ? fadeEnvelope(p / 0.36, 0.18, 0.18)
        : p < 0.68
          ? fadeEnvelope((p - 0.36) / 0.32, 0.18, 0.18)
          : fadeEnvelope((p - 0.68) / 0.32, 0.18, 0.18);

    ctx.save();
    ctx.globalAlpha = localAlpha * 0.9;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const y = h * 0.13;
    const fSize = Math.round(17 * scale);
    ctx.font = `500 ${fSize}px "JetBrains Mono", monospace`;
    const mW = ctx.measureText(tag).width + 38 * scale;
    ctx.fillStyle = 'rgba(6, 9, 14, 0.72)';
    ctx.fillRect(w * 0.5 - mW * 0.5, y - 18 * scale, mW, 36 * scale);
    ctx.fillStyle = '#dcb87e';
    ctx.fillText(tag, w * 0.5, y);
    ctx.restore();
  }

  // 5. SCENE 07 — Live 3D-Projected Engineering Leader Lines & Labels
  if (state.sceneId === 'explanation') {
    const masterAlpha = fadeEnvelope(state.sceneProgress, 0.12, 0.12);
    const labelLang = subtitleMode === 'ar' ? 'ar' : 'en';

    // Subtle kinematic dashed line linking barrel -> center -> tourbillon
    const pBarrel = engine.getPartScreenAnchor('barrel', w, h);
    const pCenter = engine.getPartScreenAnchor('center', w, h);
    const pTourb = engine.getPartScreenAnchor('tourbillon', w, h);
    if (pBarrel && pCenter && pTourb) {
      ctx.save();
      ctx.globalAlpha = masterAlpha * 0.55;
      ctx.strokeStyle = '#5298ff';
      ctx.lineWidth = Math.max(1.5, 2 * scale);
      ctx.setLineDash([8 * scale, 6 * scale]);
      ctx.beginPath();
      ctx.moveTo(pBarrel.x, pBarrel.y);
      ctx.lineTo(pCenter.x, pCenter.y);
      ctx.lineTo(pTourb.x, pTourb.y);
      ctx.stroke();
      ctx.restore();
    }

    ENGINEERING_CALLOUTS.forEach((callout, idx) => {
      const revealStart = idx * 0.08;
      const itemAlpha = masterAlpha * easeOutCubic((state.sceneProgress - revealStart) / 0.18);
      if (itemAlpha <= 0.02) return;

      const anchor = engine.getPartScreenAnchor(callout.anchorKey, w, h);
      if (!anchor) return;

      const marginX = (isPortrait ? 52 : 96) * scale;
      const targetX =
        callout.side === 'left'
          ? marginX + (isPortrait ? 190 : 285) * scale
          : w - marginX - (isPortrait ? 190 : 285) * scale;
      const targetY = h * callout.slotY;
      const textX = callout.side === 'left' ? marginX : w - marginX;

      ctx.save();
      ctx.globalAlpha = itemAlpha;

      // Anchor dot
      ctx.fillStyle = '#dcb87e';
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 4.5 * scale, 0, Math.PI * 2);
      ctx.fill();

      // Subtle glowing halo
      ctx.strokeStyle = 'rgba(220, 184, 126, 0.5)';
      ctx.lineWidth = Math.max(1, 1.5 * scale);
      ctx.beginPath();
      ctx.arc(anchor.x, anchor.y, 9 * scale, 0, Math.PI * 2);
      ctx.stroke();

      // Leader polyline
      ctx.strokeStyle = 'rgba(220, 184, 126, 0.72)';
      ctx.lineWidth = Math.max(1, 1.6 * scale);
      ctx.beginPath();
      ctx.moveTo(anchor.x, anchor.y);
      ctx.lineTo(targetX, targetY);
      ctx.lineTo(textX, targetY);
      ctx.stroke();

      // Callout typography with crisp dark backing plate for guaranteed legibility
      const maxLabelW = (isPortrait ? 300 : 330) * scale;
      const titleFontSize = Math.round((isPortrait ? 20 : 23) * scale);
      const detailFontSize = Math.round((isPortrait ? 15 : 17) * scale);
      const fontFamily =
        labelLang === 'ar' ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif';

      ctx.font = `600 ${titleFontSize}px ${fontFamily}`;
      const wTitle = Math.min(maxLabelW, ctx.measureText(callout.label[labelLang]).width);
      ctx.font = `400 ${detailFontSize}px ${fontFamily}`;
      const wDetail = Math.min(maxLabelW, ctx.measureText(callout.detail[labelLang]).width);
      const boxW = Math.max(wTitle, wDetail) + 22 * scale;
      const boxH = titleFontSize + detailFontSize + 24 * scale;
      const boxX = callout.side === 'left' ? textX - 10 * scale : textX - boxW + 10 * scale;
      const boxY = targetY - titleFontSize - 13 * scale;

      ctx.fillStyle = 'rgba(6, 9, 14, 0.78)';
      ctx.fillRect(boxX, boxY, boxW, boxH);

      ctx.direction = labelLang === 'ar' ? 'rtl' : 'ltr';
      ctx.textAlign = callout.side === 'left' ? 'left' : 'right';
      ctx.textBaseline = 'bottom';
      ctx.fillStyle = '#f5f7fa';
      ctx.font = `600 ${titleFontSize}px ${fontFamily}`;
      ctx.fillText(callout.label[labelLang], textX, targetY - 6 * scale, maxLabelW);

      ctx.textBaseline = 'top';
      ctx.fillStyle = 'rgba(218, 224, 235, 0.92)';
      ctx.font = `400 ${detailFontSize}px ${fontFamily}`;
      ctx.fillText(callout.detail[labelLang], textX, targetY + 6 * scale, maxLabelW);

      ctx.restore();
    });
  }

  // 6. SCENE 09 — Engraved Exhibition Caseback Label
  if (state.sceneId === 'caseback') {
    const alpha = fadeEnvelope(state.sceneProgress, 0.28, 0.16);
    if (alpha > 0.01) {
      ctx.save();
      ctx.globalAlpha = alpha * 0.92;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const label = 'EXHIBITION CASEBACK · SILVER TITANIUM GR.5';
      ctx.font = `500 ${Math.round(17 * scale)}px "JetBrains Mono", monospace`;
      const mW = ctx.measureText(label).width + 40 * scale;
      ctx.fillStyle = 'rgba(9, 8, 10, 0.74)';
      ctx.fillRect(w * 0.5 - mW * 0.5, h * 0.13 - 18 * scale, mW, 36 * scale);
      ctx.fillStyle = '#e6b082';
      ctx.fillText(label, w * 0.5, h * 0.13);
      ctx.restore();
    }
  }

  // 7. SCENE 10 — FINAL DESIGNER SIGNATURE (ABDELKADER BAHRI)
  if (state.sceneId === 'signature') {
    const p = state.sceneProgress;
    // Deepen dark scrim cleanly behind typography
    ctx.fillStyle = `rgba(5, 7, 11, ${lerp(0.18, 0.76, easeOutCubic(p * 1.35))})`;
    ctx.fillRect(0, 0, w, h);

    const alpha = easeOutCubic(Math.min(1, p * 2.1));
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const cy = h * 0.5;
    ctx.fillStyle = '#f6f7fa';
    ctx.font = `600 ${Math.round((isPortrait ? 60 : 80) * scale)}px "Cinzel", Georgia, serif`;
    ctx.fillText('NIAPOLOR', w * 0.5, cy - 140 * scale);

    ctx.fillStyle = '#dcb87e';
    ctx.font = `500 ${Math.round(30 * scale)}px "JetBrains Mono", monospace`;
    ctx.fillText('AM-01', w * 0.5, cy - 78 * scale);

    ctx.fillStyle = 'rgba(214, 222, 236, 0.9)';
    ctx.font = `500 ${Math.round((isPortrait ? 16 : 19) * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('A DISTINCTIVE MECHANICAL CREATION', w * 0.5, cy - 28 * scale);

    // Signature gold flourish rule
    const lw = (isPortrait ? 200 : 300) * scale * easeOutCubic(Math.min(1, p * 1.8));
    ctx.strokeStyle = 'rgba(220, 184, 126, 0.78)';
    ctx.lineWidth = Math.max(1, 2 * scale);
    ctx.beginPath();
    ctx.moveTo(w * 0.5 - lw * 0.5, cy + 16 * scale);
    ctx.lineTo(w * 0.5 + lw * 0.5, cy + 16 * scale);
    ctx.stroke();

    ctx.fillStyle = 'rgba(186, 195, 210, 0.9)';
    ctx.font = `500 ${Math.round(18 * scale)}px "Plus Jakarta Sans", sans-serif`;
    ctx.fillText('DESIGNED BY', w * 0.5, cy + 62 * scale);

    ctx.fillStyle = '#ffffff';
    ctx.font = `600 ${Math.round((isPortrait ? 40 : 54) * scale)}px "Cinzel", Georgia, serif`;
    ctx.fillText('ABDELKADER BAHRI', w * 0.5, cy + 120 * scale);

    ctx.restore();
  }

  // 8. Synchronized Burned-in Subtitles (AR or EN)
  if (subtitleMode !== 'off' && state.sceneId !== 'signature') {
    const subAlpha = fadeEnvelope(state.sceneProgress, 0.14, 0.14);
    const subText = scene.subtitle[subtitleMode];
    ctx.save();
    ctx.globalAlpha = subAlpha;
    const subY = h - (isPortrait ? 130 : 78) * scale;
    const fontSize = Math.round((isPortrait ? 25 : 27) * scale);
    ctx.font = `500 ${fontSize}px ${
      subtitleMode === 'ar' ? '"Cairo", sans-serif' : '"Plus Jakarta Sans", sans-serif'
    }`;
    ctx.direction = subtitleMode === 'ar' ? 'rtl' : 'ltr';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    // Measured dark translucent strip behind subtitle for guaranteed WCAG contrast
    const maxW = w - 120 * scale;
    const metrics = ctx.measureText(subText);
    const boxW = Math.min(maxW, metrics.width + 48 * scale);
    const boxH = fontSize * 1.9;
    ctx.fillStyle = 'rgba(6, 8, 12, 0.7)';
    ctx.fillRect(w * 0.5 - boxW * 0.5, subY - boxH * 0.5, boxW, boxH);

    ctx.fillStyle = '#f5f7fa';
    ctx.fillText(subText, w * 0.5, subY, maxW - 20 * scale);
    ctx.restore();
  }
}
