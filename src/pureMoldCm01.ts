import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { Language } from './types/watch';
import { ArrayBufferTarget, Muxer } from 'mp4-muxer';
import { CinematicAudio, renderCinematicScoreOffline } from './scene/CinematicAudio';
import { ExportAspect, ExportFps } from './types/cinematic';

/**
 * CM-01 — Industrial 2-Plate Plastic Injection Mold (SolidWorks Digital Twin)
 * Matched 100% to the reference factory video across ALL 6 stages:
 *   1. Workbench Inspection & Mirror Polish (A-Side Cavity & Sliders)
 *   2. Manual Mold Closing & Alignment (5-Plate Steel Stack + Blue IN/OUT Cooling Plugs)
 *   3. Press Machine Mounting (Horizontal Platens, 4x Chrome Tie Bars, Orange Crane Hook, 4x Blue Hydraulic Clamps)
 *   4. Molten Clear PC/TPU Injection & Water-Channel Cooling (Sprue -> Runner -> Fan-Gate -> Cavity + Green Core Baffles)
 *   5. Automatic Mold Opening, Slider Retraction & Ejector Pin Part Release
 *   6. Optical QC Inspection of Crystal-Clear Smartphone Case (Wide Camera Island, Dual Cutouts & Side T-Runner)
 *
 * Every steel plate, slider, riser, ejector plate, locating ring & molded case carries
 * crisp permanent CNC engraving: "ABDELKADER BAHRI • CM-01 • TUNISIA MADE".
 */

const MM = 0.02; // 1 mm = 0.02 scene units (270 mm mold height = 5.4 units)

type MoldModelId = 'am01' | 'am03' | 'cm01';
type PresetId = 'hero' | 'cavity' | 'core' | 'sliders' | 'press' | 'case' | 'exploded';
type StageId = 0 | 1 | 2 | 3 | 4 | 5 | 6; // 0 = manual/idle, 1..6 = exact video factory stages!

export interface PureMoldCm01Options {
  initialLang?: Language;
  onSwitchModel?: (model: MoldModelId, lang: Language) => void;
}

const STAGE_META: Record<StageId, { duration: number; ar: string; en: string; shortAr: string; shortEn: string }> = {
  0: { duration: 0, ar: 'جاهز — اختر مرحلة أو شغّل المحاكاة الكاملة', en: 'Ready — Select a stage or run full simulation', shortAr: 'إيقاف', shortEn: 'Stop' },
  1: { duration: 3.4, ar: '1/6 فحص التجويف المصقول (SPI A-1) على طاولة التجميع', en: '1/6 Workbench Inspection — Mirror Cavity & Sliders', shortAr: '1. الفحص', shortEn: '1. Inspect' },
  2: { duration: 3.0, ar: '2/6 إغلاق ومحاذاة نصفي القالب عبر الأعمدة الكرومية', en: '2/6 Closing & Aligning Mold Halves on Pillars', shortAr: '2. الإغلاق', shortEn: '2. Close' },
  3: { duration: 3.6, ar: '3/6 الرفع بالخطّاف والتثبيت داخل المكبس بالملاقط الزرقاء', en: '3/6 Crane Loading & Blue Hydraulic Clamp Lock', shortAr: '3. المكبس', shortEn: '3. Mount' },
  4: { duration: 10.5, ar: '4/6 عرض شفاف X-Ray — تتبّع حقن البلاستيك وتبريد القالب', en: '4/6 X-Ray Cutaway — Plastic Flow Injection & Cooling', shortAr: '4. الحقن', shortEn: '4. Inject' },
  5: { duration: 3.6, ar: '5/6 فتح القالب، سحب المنزلقات، ودفع الغلاف بالإبر', en: '5/6 Mold Open, Slider Retract & Pin Ejection', shortAr: '5. الدفع', shortEn: '5. Eject' },
  6: { duration: 4.0, ar: '6/6 فحص الغلاف الشفاف مع جزيرة الكاميرا ومجرى التغذية', en: '6/6 Clear Phone Case Optical QC & Runner Tab', shortAr: '6. الغلاف', shortEn: '6. Case QC' },
};

const CAMERA_PRESETS: {
  id: PresetId;
  pos: [number, number, number];
  target: [number, number, number];
  label: { ar: string; en: string };
}[] = [
  { id: 'hero', pos: [7.6, 3.2, 6.8], target: [0.0, 0.0, -0.7], label: { ar: 'منظور رئيسي', en: 'Hero 3/4' } },
  { id: 'cavity', pos: [2.0, 0.55, -5.2], target: [0.0, 0.05, 0.3], label: { ar: 'التجويف (A)', en: 'Cavity (A)' } },
  { id: 'core', pos: [-2.8, 0.9, 6.2], target: [0.0, 0.05, -2.0], label: { ar: 'القلب (B)', en: 'Core (B)' } },
  { id: 'sliders', pos: [6.4, 2.2, 1.4], target: [0.0, 0.4, 0.2], label: { ar: 'المنزلقات والتبريد', en: 'Sliders & Cool' } },
  { id: 'press', pos: [9.8, 3.6, 7.6], target: [0.0, 0.2, -1.0], label: { ar: 'المكبس الصناعي', en: 'Press Machine' } },
  { id: 'case', pos: [1.9, 0.45, 5.0], target: [0.0, 0.0, 0.0], label: { ar: 'الغلاف الشفاف', en: 'Clear Case' } },
  { id: 'exploded', pos: [10.4, 4.8, 9.2], target: [0.0, 0.0, -1.1], label: { ar: 'تفكيك هندسي', en: 'Exploded' } },
];

function createRoundedRectShape(hw: number, hh: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  s.moveTo(-hw + cr, -hh);
  s.lineTo(hw - cr, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + cr);
  s.lineTo(hw, hh - cr);
  s.quadraticCurveTo(hw, hh, hw - cr, hh);
  s.lineTo(-hw + cr, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - cr);
  s.lineTo(-hw, -hh + cr);
  s.quadraticCurveTo(-hw, -hh, -hw + cr, -hh);
  return s;
}

function createRoundedRectPath(cx: number, cy: number, hw: number, hh: number, r: number): THREE.Path {
  const p = new THREE.Path();
  const cr = Math.min(r, hw * 0.9, hh * 0.9);
  // Clockwise hole winding for THREE.Shape.holes
  p.moveTo(cx - hw + cr, cy - hh);
  p.quadraticCurveTo(cx - hw, cy - hh, cx - hw, cy - hh + cr);
  p.lineTo(cx - hw, cy + hh - cr);
  p.quadraticCurveTo(cx - hw, cy + hh, cx - hw + cr, cy + hh);
  p.lineTo(cx + hw - cr, cy + hh);
  p.quadraticCurveTo(cx + hw, cy + hh, cx + hw, cy + hh - cr);
  p.lineTo(cx + hw, cy - hh + cr);
  p.quadraticCurveTo(cx + hw, cy - hh, cx + hw - cr, cy - hh);
  p.closePath();
  return p;
}

function createCirclePath(cx: number, cy: number, r: number, segs = 28): THREE.Path {
  const p = new THREE.Path();
  for (let i = 0; i <= segs; i++) {
    const a = -(i / segs) * Math.PI * 2;
    const x = cx + Math.cos(a) * r;
    const y = cy + Math.sin(a) * r;
    if (i === 0) p.moveTo(x, y);
    else p.lineTo(x, y);
  }
  p.closePath();
  return p;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!];
}

function makeBrushedSteelTexture(baseHex: string, streakAlpha = 0.09): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(512, 512);
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);
  for (let y = 0; y < 512; y += 2) {
    const v = Math.random() > 0.5 ? 255 : 0;
    ctx.fillStyle = `rgba(${v},${v},${v},${(Math.random() * streakAlpha).toFixed(3)})`;
    ctx.fillRect(0, y, 512, 1 + Math.random());
  }
  // Subtle CNC face-mill cross-hatch marks
  ctx.strokeStyle = 'rgba(255,255,255,0.025)';
  ctx.lineWidth = 1.2;
  for (let r = 60; r < 680; r += 44) {
    ctx.beginPath();
    ctx.arc(256, 256, r, 0, Math.PI * 2);
    ctx.stroke();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Creates a recessed, permanent CNC-milled steel engraving texture bearing ABDELKADER BAHRI */
function makeCncEngravingTexture(
  partCode: string,
  subtitle = 'CM-01  •  MADE IN TUNISIA',
  w = 512,
  h = 128,
  bgHex = 'rgba(22, 26, 33, 0.0)',
  transparent = true
): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(w, h);
  if (!transparent) {
    ctx.fillStyle = bgHex;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#6f7c8e';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }
  // Subtle engraved pocket border
  ctx.strokeStyle = 'rgba(220, 232, 248, 0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(4, 4, w - 8, h - 8);

  const drawCut = (text: string, x: number, y: number, font: string, color: string) => {
    ctx.font = font;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    // Highlight lower milled lip (gives authentic CNC depth!)
    ctx.fillStyle = 'rgba(255,255,255,0.45)';
    ctx.fillText(text, x, y + 1.8);
    // Dark recessed pocket groove
    ctx.fillStyle = color;
    ctx.fillText(text, x, y);
  };

  drawCut('ABDELKADER BAHRI', w * 0.5, h * 0.34, `700 ${Math.round(h * 0.27)}px "JetBrains Mono", monospace`, '#0b0e14');
  drawCut(`${partCode}  •  ${subtitle}`, w * 0.5, h * 0.72, `600 ${Math.round(h * 0.17)}px "JetBrains Mono", monospace`, '#162336');

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Bold industrial blue CNC-engraved side-riser nameplate (ABDELKADER BAHRI + MADE IN TUNISIA) */
function makeBoldRiserNameTexture(sideLabel: string): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(768, 192);
  ctx.clearRect(0, 0, 768, 192);
  ctx.font = '800 66px "Plus Jakarta Sans", "Arial Black", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = 'rgba(0,0,0,0.45)';
  ctx.fillText('ABDELKADER BAHRI', 384, 80);
  ctx.fillStyle = '#0e7ae6';
  ctx.fillText('ABDELKADER BAHRI', 384, 76);
  ctx.font = '700 28px "JetBrains Mono", monospace';
  ctx.fillStyle = 'rgba(14, 122, 230, 0.92)';
  ctx.fillText(`CM-01  •  ${sideLabel}  •  MADE IN TUNISIA`, 384, 146);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function makePortMarkTexture(label: 'IN' | 'OUT'): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(128, 64);
  ctx.clearRect(0, 0, 128, 64);
  ctx.fillStyle = 'rgba(255,255,255,0.5)';
  ctx.font = '700 38px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, 64, 34);
  ctx.fillStyle = '#0c1118';
  ctx.fillText(label, 64, 32);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeSafetyDecalTexture(): THREE.CanvasTexture {
  const [c, ctx] = makeCanvas(256, 128);
  ctx.fillStyle = '#7e848d';
  ctx.fillRect(0, 0, 256, 128);
  // Two classic industrial yellow caution stickers matching ref frame 00:05
  ctx.fillStyle = '#f5c400';
  ctx.fillRect(16, 20, 96, 88);
  ctx.fillRect(140, 20, 96, 88);
  ctx.strokeStyle = '#1d1f23';
  ctx.lineWidth = 4;
  ctx.strokeRect(18, 22, 92, 84);
  ctx.strokeRect(142, 22, 92, 84);
  ctx.fillStyle = '#1d1f23';
  ctx.font = '700 18px "JetBrains Mono", monospace';
  ctx.textAlign = 'center';
  ctx.fillText('CAUTION', 64, 54);
  ctx.fillText('180 T', 64, 82);
  ctx.fillText('HOT', 188, 54);
  ctx.fillText('235°C', 188, 82);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function mountPureMoldCm01(container: HTMLElement, options?: PureMoldCm01Options): () => void {
  let lang: Language = options?.initialLang ?? 'ar';
  let destroyed = false;

  // --- Scoped UI Styles ---
  const styleEl = document.createElement('style');
  styleEl.textContent = `
    .cm01-root{position:relative;width:100%;height:100%;overflow:hidden;background:#131b26;font-family:"Cairo","Plus Jakarta Sans",system-ui,sans-serif;color:#eef2f7;user-select:none}
    .cm01-canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
    .cm01-header{position:absolute;top:0;left:0;right:0;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 14px;background:rgba(11,16,24,.92);border-bottom:1px solid rgba(56,209,200,.36);backdrop-filter:blur(10px);z-index:22}
    .cm01-hdr-left{display:flex;flex-direction:column;gap:1px;min-width:0}
    .cm01-hdr-title{font-size:12px;font-weight:700;color:#e8f2ff;letter-spacing:.03em;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .cm01-hdr-sub{font-size:10px;color:#38d1c8;font-family:"JetBrains Mono",monospace;letter-spacing:.05em}
    .cm01-hdr-sig{font-family:"Cinzel",Georgia,serif;font-weight:700;font-size:14px;letter-spacing:.14em;color:#f8fafc;white-space:nowrap;border-inline-start:1px solid rgba(255,255,255,.22);padding-inline-start:12px}
    .cm01-top{position:absolute;top:48px;left:14px;right:14px;display:flex;align-items:flex-start;justify-content:space-between;gap:10px;pointer-events:none;z-index:20}
    .cm01-brand{pointer-events:auto;display:flex;flex-direction:column;gap:2px}
    .cm01-title{font-family:"Cinzel",Georgia,serif;font-weight:700;font-size:16px;letter-spacing:.14em;color:#f4f7fb;line-height:1.1}
    .cm01-sub{font-size:10.5px;color:#7fb7ff;letter-spacing:.03em}
    .cm01-right{pointer-events:auto;display:flex;align-items:center;gap:5px;flex-wrap:wrap;justify-content:flex-end}
    .cm01-btn{cursor:pointer;border:1px solid rgba(255,255,255,.18);background:rgba(15,20,28,.86);color:#e9eef5;border-radius:8px;padding:4px 9px;font-size:10.5px;font-weight:600;transition:all .15s ease;backdrop-filter:blur(8px);white-space:nowrap}
    .cm01-btn:hover{border-color:rgba(77,163,255,.68);color:#fff}
    .cm01-btn.active{background:rgba(30,112,222,.34);border-color:#4da3ff;color:#99ceff}
    .cm01-bottom{position:absolute;left:12px;right:12px;bottom:22px;display:flex;flex-direction:column;gap:5px;pointer-events:none;z-index:20}
    .cm01-footer{position:absolute;left:0;right:0;bottom:0;display:flex;align-items:center;justify-content:space-between;padding:2px 14px;background:rgba(9,13,20,.90);border-top:1px solid rgba(255,255,255,.10);font-family:"JetBrains Mono",monospace;font-size:9.5px;color:#94a3b8;letter-spacing:.06em;z-index:21}
    .cm01-row{display:flex;align-items:center;justify-content:center;gap:5px;flex-wrap:wrap;pointer-events:auto}
    .cm01-dock{display:flex;align-items:center;gap:7px;padding:6px 10px;border-radius:10px;background:rgba(11,15,22,.90);border:1px solid rgba(255,255,255,.14);backdrop-filter:blur(10px);flex-wrap:wrap;justify-content:center;pointer-events:auto}
    .cm01-slider{accent-color:#4da3ff;cursor:pointer;width:105px;height:4px}
    .cm01-badge{font-family:"JetBrains Mono",monospace;font-size:10px;color:#cbd5e1;padding:2px 6px;border-radius:5px;background:rgba(255,255,255,.06);border:1px solid rgba(255,255,255,.1)}
    .cm01-stagebar{display:flex;align-items:center;gap:8px;padding:4px 11px;border-radius:8px;background:rgba(12,18,28,.88);border:1px solid rgba(56,209,200,.36);color:#b7f0ff;font-size:11px;font-weight:600;pointer-events:auto;max-width:96%}
    .cm01-prog{width:84px;height:4px;border-radius:99px;background:rgba(255,255,255,.14);overflow:hidden;flex-shrink:0}
    .cm01-prog>div{height:100%;background:linear-gradient(90deg,#38d1c8,#4da3ff);width:0%}
    .cm01-btn-promo{background:linear-gradient(135deg,rgba(234,108,18,.34),rgba(245,158,11,.24));border-color:#f59e0b;color:#fde68a}
    .cm01-btn-promo:hover{border-color:#fbbf24;color:#fff}
    .cm01-btn-promo.active{background:linear-gradient(135deg,rgba(234,108,18,.62),rgba(245,158,11,.46));border-color:#fbbf24;color:#fff}
    .cm01-btn-rec{background:rgba(220,38,38,.22);border-color:rgba(248,113,113,.65);color:#fecaca}
    .cm01-btn-rec.active{background:rgba(220,38,38,.55);border-color:#ef4444;color:#fff;animation:cm01Pulse 1.1s ease-in-out infinite}
    @keyframes cm01Pulse{0%,100%{box-shadow:0 0 0 0 rgba(239,68,68,.55)}50%{box-shadow:0 0 0 6px rgba(239,68,68,0)}}
    .cm01-cinema{position:absolute;inset:0;background:#05070c;pointer-events:auto;z-index:45;display:none;overflow:hidden}
    .cm01-cinema.open{display:block}
    .cm01-cine-viewport{position:absolute;inset:0;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#05080d;padding:0;margin:0;overflow:hidden}
    .cm01-cine-preview{display:block;border:none;border-radius:0;outline:none;background:#05080d}
    .cm01-cine-bar{position:absolute;left:0;right:0;width:100%;display:flex;align-items:center;justify-content:space-between;padding:12px 18px;box-sizing:border-box;gap:10px;z-index:6;opacity:0;pointer-events:none;transition:opacity .28s ease}
    .cm01-cinema.chrome-on .cm01-cine-bar{opacity:1;pointer-events:auto}
    .cm01-cine-top{top:0;background:linear-gradient(180deg,rgba(4,7,12,.72) 0%,rgba(4,7,12,0) 100%)}
    .cm01-cine-bot{bottom:0;background:linear-gradient(0deg,rgba(4,7,12,.84) 0%,rgba(4,7,12,0) 100%);flex-direction:column;align-items:stretch;gap:8px;padding:18px 18px 14px}
    .cm01-cine-badge{font-family:"JetBrains Mono",monospace;font-size:10px;letter-spacing:.12em;color:#e5c690;text-transform:uppercase;display:flex;align-items:center;gap:8px;min-width:0}
    .cm01-cine-lens{font-family:"JetBrains Mono",monospace;font-size:10px;letter-spacing:.08em;color:#cbd5e1;white-space:nowrap}
    .cm01-rec-dot{width:8px;height:8px;border-radius:50%;background:#ef4444;display:none;flex-shrink:0}
    .cm01-rec-dot.on{display:inline-block;animation:cm01Pulse 1s infinite}
    .cm01-cine-progress-card{position:absolute;bottom:24px;left:50%;transform:translateX(-50%);width:min(430px,90vw);background:rgba(10,14,22,.94);border:1px solid rgba(229,198,144,.38);border-radius:10px;padding:12px 16px;z-index:8;display:none;flex-direction:column;gap:8px}
    .cm01-cine-progress-card.open{display:flex}
    .cm01-cine-prog-track{height:5px;width:100%;background:rgba(255,255,255,.14);border-radius:99px;overflow:hidden}
    .cm01-cine-prog-fill{height:100%;background:linear-gradient(90deg,#e5c690,#38d1c8);width:0%;transition:width .12s linear}
    .cm01-cine-drawer{background:#0e121b;border:1px solid rgba(255,255,255,.12);border-radius:10px;padding:10px 12px;display:none;flex-direction:column;gap:8px;font-size:11px}
    .cm01-cine-drawer.open{display:flex}
    .cm01-cine-seg{display:inline-flex;align-items:center;background:rgba(255,255,255,.06);border-radius:8px;padding:2px;gap:2px}
    .cm01-cine-seg button{border:0;background:transparent;color:#b5bdd0;padding:4px 9px;border-radius:6px;font-size:10.5px;font-weight:600;cursor:pointer;font-family:inherit;white-space:nowrap}
    .cm01-cine-seg button:hover{color:#fff}
    .cm01-cine-seg button.active{background:#e5c690;color:#090c13}
    .cm01-cine-seg.cyan button.active{background:#38d1c8;color:#061217}
    .cm01-cine-chapters{display:flex;align-items:center;gap:4px;overflow-x:auto;padding-bottom:2px;scrollbar-width:none}
    .cm01-cine-chapters::-webkit-scrollbar{display:none}
    .cm01-cine-chap{border:1px solid transparent;background:rgba(255,255,255,.04);color:#9aa3b2;padding:4px 9px;border-radius:6px;font-size:10.5px;font-weight:600;cursor:pointer;white-space:nowrap;flex-shrink:0;font-family:inherit}
    .cm01-cine-chap:hover{color:#fff;background:rgba(255,255,255,.09)}
    .cm01-cine-chap.active{border-color:rgba(229,198,144,.55);background:rgba(229,198,144,.16);color:#f5dfb3}
    .cm01-cine-scrubber{width:100%;height:5px;background:rgba(255,255,255,.16);border-radius:99px;overflow:hidden;cursor:pointer;position:relative}
    .cm01-cine-scrubber>div{height:100%;background:linear-gradient(90deg,#f59e0b,#38d1c8);width:0%}
    .cm01-cine-controls{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap}
    .cm01-cine-grp{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
    .cm01-cine-time{font-family:"JetBrains Mono",monospace;font-size:10.5px;color:#e5c690;white-space:nowrap}
    .cm01-cine-export-btn{cursor:pointer;border:1px solid #e5c690;background:#e5c690;color:#090c13;border-radius:8px;padding:6px 13px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;gap:6px;text-decoration:none;white-space:nowrap}
    .cm01-cine-export-btn:hover{background:#f2d8a8}
    .cm01-cine-export-btn:disabled{opacity:.5;cursor:not-allowed}
    .cm01-root.cinema-mode .cm01-header,.cm01-root.cinema-mode .cm01-top,.cm01-root.cinema-mode .cm01-bottom,.cm01-root.cinema-mode .cm01-footer{opacity:0;pointer-events:none;transition:opacity .25s ease}
  `;
  document.head.appendChild(styleEl);

  const root = document.createElement('div');
  root.className = 'cm01-root';
  root.dir = lang === 'ar' ? 'rtl' : 'ltr';
  const viewport = document.createElement('div');
  viewport.className = 'cm01-canvas';
  root.appendChild(viewport);
  container.appendChild(root);

  // --- Scene, Camera, Renderer, Bright Industrial Factory Lighting ---
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#181f2a');

  const camera = new THREE.PerspectiveCamera(
    36,
    Math.max(1, viewport.clientWidth || window.innerWidth) / Math.max(1, viewport.clientHeight || window.innerHeight),
    0.05,
    140
  );
  camera.position.set(7.6, 3.2, 6.8);

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(viewport.clientWidth || window.innerWidth, viewport.clientHeight || window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;
  viewport.appendChild(renderer.domElement);

  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;

  scene.add(new THREE.HemisphereLight('#f2f6ff', '#2c3440', 0.95));
  const keyLight = new THREE.DirectionalLight('#fffaf0', 2.45);
  keyLight.position.set(9, 12, 10);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(2048, 2048);
  const scSize = 8;
  keyLight.shadow.camera.left = -scSize;
  keyLight.shadow.camera.right = scSize;
  keyLight.shadow.camera.top = scSize;
  keyLight.shadow.camera.bottom = -scSize;
  keyLight.shadow.bias = -0.0005;
  scene.add(keyLight);

  const rimLight = new THREE.DirectionalLight('#8ac4ff', 1.35);
  rimLight.position.set(-10, 7, -8);
  scene.add(rimLight);
  const fillLight = new THREE.DirectionalLight('#e3ecf7', 1.0);
  fillLight.position.set(-6, -3, 9);
  scene.add(fillLight);

  const controls = new OrbitControls(camera, renderer.domElement);
  controls.enableDamping = true;
  controls.dampingFactor = 0.06;
  controls.target.set(0, 0, -0.7);
  controls.minDistance = 1.8;
  controls.maxDistance = 30;
  controls.maxPolarAngle = Math.PI * 0.93;

  // Subtle CAD reference grid (CAD Edges mode)
  const cadGrid = new THREE.GridHelper(22, 44, '#38bdf8', '#22364d');
  cadGrid.position.set(0, -2.78, -0.8);
  cadGrid.visible = false;
  scene.add(cadGrid);

  // --- Shared Industrial Tool-Steel, Press & Polymer Materials ---
  const steelTex = makeBrushedSteelTexture('#9aa4b2', 0.10);
  const plateTex = makeBrushedSteelTexture('#828c9c', 0.12);

  const matSteelPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32 });
  const matAPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32, transparent: true, opacity: 1.0 });
  const matBPlate = new THREE.MeshPhysicalMaterial({ map: plateTex, color: '#a5b0bf', metalness: 0.92, roughness: 0.28, envMapIntensity: 1.32, transparent: true, opacity: 1.0 });
  const matEjectPlate = new THREE.MeshPhysicalMaterial({ color: '#788290', metalness: 0.88, roughness: 0.30, envMapIntensity: 1.25, transparent: true, opacity: 1.0 });
  const matClampPlate = new THREE.MeshPhysicalMaterial({ map: steelTex, color: '#8d98a8', metalness: 0.90, roughness: 0.34, envMapIntensity: 1.2 });
  const matMirrorCavity = new THREE.MeshPhysicalMaterial({ color: '#f2f6fb', metalness: 0.99, roughness: 0.04, clearcoat: 0.9, clearcoatRoughness: 0.03, envMapIntensity: 1.85 });
  const matChromePin = new THREE.MeshPhysicalMaterial({ color: '#f5f8fc', metalness: 0.99, roughness: 0.06, envMapIntensity: 1.7 });
  const matGuideShaft = new THREE.MeshPhysicalMaterial({ color: '#f5f8fc', metalness: 0.98, roughness: 0.08, envMapIntensity: 1.65 });
  const matSliderSteel = new THREE.MeshPhysicalMaterial({ color: '#788290', metalness: 0.90, roughness: 0.26, envMapIntensity: 1.32 });
  const matBushingDark = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.90, roughness: 0.25, envMapIntensity: 1.35 });
  const matBoltCap = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.82, roughness: 0.28, envMapIntensity: 1.3 });
  const matLocRing = new THREE.MeshPhysicalMaterial({ color: '#2b323d', metalness: 0.82, roughness: 0.26, envMapIntensity: 1.35 });
  const matBronze = new THREE.MeshPhysicalMaterial({ color: '#cf984e', metalness: 0.92, roughness: 0.26, envMapIntensity: 1.35 });
  const matGoldWedge = new THREE.MeshPhysicalMaterial({ color: '#f59e0b', metalness: 0.65, roughness: 0.26, clearcoat: 0.45, envMapIntensity: 1.35 });
  const matBluePlug = new THREE.MeshPhysicalMaterial({ color: '#1765d4', metalness: 0.62, roughness: 0.30, envMapIntensity: 1.25 });
  const matBlueCoilSpring = new THREE.MeshPhysicalMaterial({ color: '#1646dc', metalness: 0.42, roughness: 0.28, clearcoat: 0.55, envMapIntensity: 1.25 });
  const matGreenBaffle = new THREE.MeshPhysicalMaterial({ color: '#16a34a', metalness: 0.45, roughness: 0.34, envMapIntensity: 1.15 });
  const matGreenSleeve = new THREE.MeshPhysicalMaterial({ color: '#22c55e', metalness: 0.32, roughness: 0.30, clearcoat: 0.4 });
  const matAmberSpring = new THREE.MeshPhysicalMaterial({ color: '#f5d000', metalness: 0.14, roughness: 0.30, clearcoat: 0.45 });
  const matCraneOrange = new THREE.MeshPhysicalMaterial({ color: '#ea6c12', metalness: 0.55, roughness: 0.34, clearcoat: 0.35 });
  const matPressGray = new THREE.MeshPhysicalMaterial({ color: '#747c86', metalness: 0.42, roughness: 0.48 });
  const matPressBedGreen = new THREE.MeshPhysicalMaterial({ color: '#2b7054', metalness: 0.25, roughness: 0.52 });
  const matBenchSteel = new THREE.MeshPhysicalMaterial({ map: steelTex, color: '#9ca4ae', metalness: 0.72, roughness: 0.42 });
  const matBenchBlue = new THREE.MeshPhysicalMaterial({ color: '#1d72b8', metalness: 0.3, roughness: 0.44 });
  const matCavityDark = new THREE.MeshStandardMaterial({ color: '#090c10', roughness: 0.92, metalness: 0.15 });
  const matThreadSteel = new THREE.MeshPhysicalMaterial({ color: '#ebf1f9', vertexColors: true, metalness: 0.94, roughness: 0.24, envMapIntensity: 1.5 });
  const matTappedBore = new THREE.MeshStandardMaterial({ color: '#788496', vertexColors: true, metalness: 0.62, roughness: 0.52, side: THREE.BackSide });
  const matCoolingGlow = new THREE.MeshStandardMaterial({ color: '#38a3ff', emissive: '#1d8fff', emissiveIntensity: 0.18, roughness: 0.25, transparent: true, opacity: 0.72 });
  const matClearCase = new THREE.MeshPhysicalMaterial({
    color: '#edf5ff',
    metalness: 0.0,
    roughness: 0.035,
    transmission: 0.95,
    ior: 1.51,
    thickness: 0.45,
    transparent: true,
    opacity: 0.97,
    clearcoat: 1.0,
    clearcoatRoughness: 0.025,
    attenuationColor: new THREE.Color('#c8e2ff'),
    attenuationDistance: 2.0,
    side: THREE.DoubleSide,
  });
  const matCadCaseGreen = new THREE.MeshPhysicalMaterial({
    color: '#19d62e',
    metalness: 0.08,
    roughness: 0.22,
    clearcoat: 0.72,
    clearcoatRoughness: 0.14,
    side: THREE.DoubleSide,
  });
  const caseMeshes: THREE.Mesh[] = [];
  const matMoltenResin = new THREE.MeshStandardMaterial({
    color: '#ff9038',
    emissive: '#ff5200',
    emissiveIntensity: 1.65,
    roughness: 0.16,
    metalness: 0.05,
    transparent: true,
    opacity: 0.0,
    side: THREE.DoubleSide,
  });
  const matMoltenFlow = new THREE.MeshStandardMaterial({
    color: '#ffbe66',
    emissive: '#ff5e00',
    emissiveIntensity: 2.0,
    roughness: 0.12,
    transparent: true,
    opacity: 0.95,
  });
  const matHeaterBand = new THREE.MeshPhysicalMaterial({
    color: '#d97706',
    emissive: '#b45309',
    emissiveIntensity: 0.45,
    metalness: 0.72,
    roughness: 0.30,
  });
  const matSafetyDecal = new THREE.MeshStandardMaterial({ map: makeSafetyDecalTexture(), roughness: 0.45, metalness: 0.2 });

  const portInTex = makePortMarkTexture('IN');
  const portOutTex = makePortMarkTexture('OUT');
  const matPortIn = new THREE.MeshBasicMaterial({ map: portInTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
  const matPortOut = new THREE.MeshBasicMaterial({ map: portOutTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });

  /** Places a crisp CNC-engraved "ABDELKADER BAHRI" steel marking decal flush on any component face */
  const addCncMark = (
    parent: THREE.Object3D,
    partCode: string,
    wMM: number,
    hMM: number,
    posMM: [number, number, number],
    rot: [number, number, number] = [0, 0, 0],
    subtitle = 'CM-01  •  TUNISIA MADE',
    solidPlate = false
  ) => {
    const tex = makeCncEngravingTexture(partCode, subtitle, 512, Math.max(96, Math.round(512 * (hMM / wMM))), '#232b36', !solidPlate);
    const mat = new THREE.MeshStandardMaterial({
      map: tex,
      transparent: !solidPlate,
      metalness: solidPlate ? 0.72 : 0.35,
      roughness: 0.38,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(wMM * MM, hMM * MM), mat);
    mesh.position.set(posMM[0] * MM, posMM[1] * MM, posMM[2] * MM);
    mesh.rotation.set(rot[0], rot[1], rot[2]);
    mesh.userData.isDecal = true;
    mesh.raycast = () => {};
    parent.add(mesh);
    return mesh;
  };

  /** Genuine continuous 3D right-hand ISO 60° helical V-thread bolt (filetage) */
  const buildHelicalBolt = (headRMM: number, headHMM: number, shankRMM: number, shankLenMM: number, pitchMM: number): THREE.Group => {
    const g = new THREE.Group();
    const head = new THREE.Mesh(new THREE.CylinderGeometry(headRMM * MM, headRMM * 0.94 * MM, headHMM * MM, 22), matBoltCap);
    head.rotation.x = Math.PI / 2;
    head.position.z = headHMM * 0.5 * MM;
    head.castShadow = true;
    g.add(head);
    const socket = new THREE.Mesh(new THREE.CylinderGeometry(headRMM * 0.46 * MM, headRMM * 0.46 * MM, headHMM * 0.55 * MM, 6), matCavityDark);
    socket.rotation.x = Math.PI / 2;
    socket.position.z = headHMM * 0.78 * MM;
    g.add(socket);

    const radialSegs = 22;
    const zSteps = Math.max(16, Math.round((shankLenMM / pitchMM) * 7));
    const majorR = shankRMM * MM;
    const minorR = majorR * 0.80;
    const neckMM = Math.min(2.0, shankLenMM * 0.14);
    const tipMM = Math.min(pitchMM, shankLenMM * 0.16);
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    const isoTooth = (ph: number) => {
      const p = ph - Math.floor(ph);
      if (p < 0.14) return 0;
      if (p < 0.44) return (p - 0.14) / 0.30;
      if (p < 0.56) return 1;
      if (p < 0.86) return 1 - (p - 0.56) / 0.30;
      return 0;
    };
    for (let iz = 0; iz <= zSteps; iz++) {
      const d = (iz / zSteps) * shankLenMM;
      const z = -d * MM;
      const nFade = THREE.MathUtils.clamp((d - neckMM) / (pitchMM * 0.5), 0, 1);
      const tFade = shankLenMM - d < tipMM ? THREE.MathUtils.clamp((shankLenMM - d) / tipMM, 0, 1) : 1;
      const rScale = THREE.MathUtils.lerp(0.75, 1.0, tFade);
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const th = u * Math.PI * 2;
        const tooth = isoTooth((d - neckMM) / pitchMM - u) * nFade * (0.3 + 0.7 * tFade);
        const r = THREE.MathUtils.lerp(minorR, majorR, tooth) * rScale;
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        const sh = THREE.MathUtils.lerp(0.18, 0.98, tooth);
        col.push(sh, sh * 1.01, sh * 1.04);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    g.add(new THREE.Mesh(geo, matThreadSteel));
    return g;
  };

  /** Machined counterbore pocket liner (inner cylindrical wall + bottom bearing shoulder) */
  const addCounterboreLiner = (
    parent: THREE.Object3D,
    cbRMM: number,
    clearRMM: number,
    seatZMM: number,
    outerZMM: number,
    xMM: number,
    yMM: number
  ) => {
    const depthMM = Math.abs(outerZMM - seatZMM);
    const zMidMM = (seatZMM + outerZMM) * 0.5;
    const faceDir = outerZMM >= seatZMM ? 1 : -1;
    const wall = new THREE.Mesh(
      new THREE.CylinderGeometry((cbRMM - 0.04) * MM, (cbRMM - 0.04) * MM, depthMM * MM, 26, 1, true),
      new THREE.MeshStandardMaterial({ color: '#1b222c', metalness: 0.72, roughness: 0.42, side: THREE.DoubleSide })
    );
    wall.rotation.x = Math.PI / 2;
    wall.position.set(xMM * MM, yMM * MM, zMidMM * MM);
    const shoulder = new THREE.Mesh(
      new THREE.RingGeometry(clearRMM * MM, (cbRMM - 0.02) * MM, 26),
      new THREE.MeshStandardMaterial({ color: '#2b3442', metalness: 0.80, roughness: 0.34, side: THREE.DoubleSide })
    );
    shoulder.position.set(xMM * MM, yMM * MM, (seatZMM + faceDir * 0.04) * MM);
    parent.add(wall, shoulder);
  };

  /** Internal female helical tapped bore sleeve (taraudage) */
  const addTappedHoleSleeve = (parent: THREE.Object3D, boreRMM: number, lenMM: number, xMM: number, yMM: number, zCenterMM: number, pitchMM: number) => {
    const radialSegs = 20;
    const zSteps = Math.max(10, Math.round((lenMM / pitchMM) * 6));
    const majorR = boreRMM * MM;
    const minorR = majorR * 0.87;
    const pos: number[] = [];
    const col: number[] = [];
    const idx: number[] = [];
    for (let iz = 0; iz <= zSteps; iz++) {
      const d = (iz / zSteps) * lenMM;
      const z = (lenMM * 0.5 - d) * MM;
      for (let ia = 0; ia <= radialSegs; ia++) {
        const u = ia / radialSegs;
        const th = u * Math.PI * 2;
        const ph = ((d / pitchMM - u) % 1 + 1) % 1;
        const gr = ph < 0.5 ? ph * 2 : (1 - ph) * 2;
        const r = THREE.MathUtils.lerp(minorR, majorR, gr);
        pos.push(Math.cos(th) * r, Math.sin(th) * r, z);
        const lum = THREE.MathUtils.lerp(0.14, 0.72, 1 - gr);
        col.push(lum, lum * 1.03, lum * 1.1);
      }
    }
    const row = radialSegs + 1;
    for (let iz = 0; iz < zSteps; iz++) {
      for (let ia = 0; ia < radialSegs; ia++) {
        const a = iz * row + ia;
        idx.push(a, a + row, a + 1, a + 1, a + row, a + row + 1);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, matTappedBore);
    m.position.set(xMM * MM, yMM * MM, zCenterMM * MM);
    parent.add(m);
  };

  // --- Shared Mold Dimensions (mm) ---
  const PLATE_W = 220;
  const PLATE_H = 270;
  const CLAMP_W = 264;
  const PILLAR_X = 84;
  const PILLAR_Y = 108;
  const BOLT_X = 62;
  const BOLT_Y = 114;
  const CASE_HW = 39.0;
  const CASE_HH = 81.0;
  const CASE_R = 12.5;
  const CASE_WALL = 1.8;
  const CASE_DEPTH = 11.2;

  // --- Scene Hierarchy ---
  const moldRoot = new THREE.Group();
  moldRoot.name = 'cm01Root';
  scene.add(moldRoot);

  const frontBoltsGroup = new THREE.Group();
  const topClampGroup = new THREE.Group();
  const locatingRingGroup = new THREE.Group();
  const cavityPlateGroup = new THREE.Group();
  const guideBushingsGroup = new THREE.Group();
  const sliderTopGroup = new THREE.Group();
  const sliderRightGroup = new THREE.Group();
  const sliderLeftGroup = new THREE.Group();
  const coolingFittingsGroup = new THREE.Group(); // A-side plugs (stay aligned with CAV-A)
  const coolingFittingsB = new THREE.Group();     // B-side plugs (parented to bSideMaster / CORE-B!)
  const moldedCaseGroup = new THREE.Group();
  const bSideMaster = new THREE.Group();
  const corePlateGroup = new THREE.Group();
  const guidePillarsGroup = new THREE.Group();
  const wearPadsGroup = new THREE.Group();        // Yellow parting-face return pads on CORE-B
  const yellowSpringsGroup = new THREE.Group();   // Blue helical return coil springs (strictly between SUPP-P & EJECT-RET)
  const supportPlateGroup = new THREE.Group();
  const risersGroup = new THREE.Group();
  const ejectorBoxGroup = new THREE.Group();
  const ejectorPinsGroup = new THREE.Group();
  const rearClampGroup = new THREE.Group();
  const rearBoltsGroup = new THREE.Group();

  moldRoot.add(
    frontBoltsGroup, topClampGroup, locatingRingGroup, cavityPlateGroup,
    guideBushingsGroup, sliderTopGroup, sliderRightGroup, sliderLeftGroup,
    coolingFittingsGroup, moldedCaseGroup, bSideMaster
  );
  bSideMaster.add(
    corePlateGroup, coolingFittingsB, guidePillarsGroup, wearPadsGroup,
    yellowSpringsGroup, supportPlateGroup, risersGroup, ejectorBoxGroup,
    rearClampGroup, rearBoltsGroup
  );
  ejectorBoxGroup.add(ejectorPinsGroup);

  const frontBoltMeshes: THREE.Object3D[] = [];
  const rearBoltMeshes: THREE.Object3D[] = [];

  // =========================================================================
  // 1. REALISTIC WORKBENCH (Ref frames 00:00–00:04: brushed stainless + blue trim)
  // =========================================================================
  const workbenchGroup = new THREE.Group();
  const wbTop = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.24, 9.6), matBenchSteel);
  wbTop.position.set(-1.6, -2.82, -1.0);
  wbTop.receiveShadow = true;
  const wbTrim = new THREE.Mesh(new THREE.BoxGeometry(15.3, 0.16, 0.18), matBenchBlue);
  wbTrim.position.set(-1.6, -2.84, 3.85);
  const wbTrimR = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 9.7), matBenchBlue);
  wbTrimR.position.set(6.02, -2.84, -1.0);
  const wbTrimL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.16, 9.7), matBenchBlue);
  wbTrimL.position.set(-9.22, -2.84, -1.0);
  // Subtle workshop copper soft-faced mallet on front-right workbench corner (ref 00:00–00:02!)
  const mallet = new THREE.Group();
  const mHead = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.62, 16), matBronze);
  mHead.rotation.z = Math.PI / 2;
  const mHandle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.10, 1.35, 12), matSliderSteel);
  mHandle.position.set(0, 0, -0.78);
  mHandle.rotation.x = Math.PI / 2;
  mallet.add(mHead, mHandle);
  mallet.position.set(3.45, -2.46, 2.35);
  mallet.rotation.y = -0.45;
  workbenchGroup.add(wbTop, wbTrim, wbTrimR, wbTrimL, mallet);
  scene.add(workbenchGroup);

  // =========================================================================
  // 2. INDUSTRIAL HORIZONTAL INJECTION MOLDING PRESS (Ref frames 00:05–00:09!)
  // =========================================================================
  const pressGroup = new THREE.Group();
  pressGroup.visible = false;
  // Fixed platen (A-side inner face flush with CLAMP-A Z=70.8 mm -> 1.416!) & Moving platen (inner face flush with CLAMP-B Z=-153.2 mm -> -3.064!)
  const fixedPlaten = new THREE.Mesh(new THREE.BoxGeometry(8.8, 7.6, 0.9), matPressGray);
  fixedPlaten.position.set(0, 0, 1.87);
  const movingPlaten = new THREE.Mesh(new THREE.BoxGeometry(8.8, 7.6, 0.9), matPressGray);
  movingPlaten.position.set(0, 0, -3.514);
  // Safety yellow warning decals on fixed platen flank (ref 00:05!)
  const decal = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.75), matSafetyDecal);
  decal.rotation.y = Math.PI / 2;
  decal.position.set(4.42, 0.9, 1.88);
  // 4 huge polished chrome tie bars spanning both platens
  const tieCoords: [number, number][] = [[-3.7, -3.0], [3.7, -3.0], [-3.7, 3.0], [3.7, 3.0]];
  tieCoords.forEach(([tx, ty]) => {
    const tb = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 12.2, 20), matChromePin);
    tb.rotation.x = Math.PI / 2;
    tb.position.set(tx, ty, -1.6);
    pressGroup.add(tb);
  });
  // Industrial green lower machine bed & cyan cooling hoses underneath (ref 00:06, 00:08!)
  const pressBed = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.7, 11.4), matPressBedGreen);
  pressBed.position.set(0, -3.55, -1.5);
  const hoseCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(2.4, -2.1, -0.4),
    new THREE.Vector3(2.65, -2.75, -0.9),
    new THREE.Vector3(2.35, -3.15, -1.8),
  ]);
  const coolHose = new THREE.Mesh(new THREE.TubeGeometry(hoseCurve, 18, 0.085, 10, false), matCoolingGlow);
  const hoseCurveL = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-2.4, -2.1, -0.4),
    new THREE.Vector3(-2.65, -2.75, -0.9),
    new THREE.Vector3(-2.35, -3.15, -1.8),
  ]);
  const coolHoseL = new THREE.Mesh(new THREE.TubeGeometry(hoseCurveL, 18, 0.085, 10, false), matCoolingGlow);
  pressGroup.add(fixedPlaten, movingPlaten, decal, pressBed, coolHose, coolHoseL);

  // 8 vivid blue hydraulic mold clamp straps locking BOTH sides of BOTH clamping plates onto platens (ref 00:05!)
  const blueClamps: THREE.Group[] = [];
  const clampSpecs: { x: number; y: number; z: number; side: -1 | 1; sideZ: -1 | 1 }[] = [
    { x: 2.75, y: 1.45, z: 1.15, side: 1, sideZ: 1 },
    { x: 2.75, y: -1.45, z: 1.15, side: 1, sideZ: 1 },
    { x: -2.75, y: 1.45, z: 1.15, side: -1, sideZ: 1 },
    { x: -2.75, y: -1.45, z: 1.15, side: -1, sideZ: 1 },
    { x: 2.75, y: 1.45, z: -2.85, side: 1, sideZ: -1 },
    { x: 2.75, y: -1.45, z: -2.85, side: 1, sideZ: -1 },
    { x: -2.75, y: 1.45, z: -2.85, side: -1, sideZ: -1 },
    { x: -2.75, y: -1.45, z: -2.85, side: -1, sideZ: -1 },
  ];
  clampSpecs.forEach((cs) => {
    const cg = new THREE.Group();
    const body = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.92), matBluePlug);
    const stud = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.85, 12), matChromePin);
    stud.rotation.x = Math.PI / 2;
    stud.position.set(cs.side * 0.12, 0, cs.sideZ * 0.25);
    const nut = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.18, 0.18, 6), matBushingDark);
    nut.rotation.x = Math.PI / 2;
    nut.position.set(cs.side * 0.12, 0, cs.sideZ * 0.62);
    cg.add(body, stud, nut);
    cg.position.set(cs.x, cs.y, cs.z);
    pressGroup.add(cg);
    blueClamps.push(cg);
  });

  // Overhead orange forged crane hook lowering onto the mold lifting eye-bolt (ref 00:05!)
  const craneHookGroup = new THREE.Group();
  const cBlock = new THREE.Mesh(new THREE.BoxGeometry(0.58, 0.65, 0.42), matCraneOrange);
  cBlock.position.set(0, 4.35, 0.44);
  const cArc = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.09, 12, 22, Math.PI * 1.45), matCraneOrange);
  cArc.position.set(0, 3.72, 0.44);
  cArc.rotation.z = -Math.PI * 0.75;
  const cCable = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 3.0, 10), matBushingDark);
  cCable.position.set(0, 6.1, 0.44);
  craneHookGroup.add(cBlock, cArc, cCable);
  pressGroup.add(craneHookGroup);
  scene.add(pressGroup);

  // =========================================================================
  // 3. A-SIDE: CAVITY PLATE (True LKM/HASCO Bores, Tapped Holes, Heel Blocks & Cooling)
  // =========================================================================
  const cavShape = createRoundedRectShape(PLATE_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  cavShape.holes.push(createRoundedRectPath(0, 0, CASE_HW * MM, CASE_HH * MM, CASE_R * MM));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      cavShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 12.6 * MM)); // Guide bushing bores
      cavShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 6.4 * MM));     // M12 tapped holes
    }
  }
  const cavGeo = new THREE.ExtrudeGeometry(cavShape, { depth: 44 * MM, bevelEnabled: true, bevelThickness: 0.7 * MM, bevelSize: 0.7 * MM, bevelSegments: 2 });
  cavGeo.translate(0, 0, 0.7 * MM);
  const cavMesh = new THREE.Mesh(cavGeo, matAPlate);
  cavMesh.castShadow = true;
  cavMesh.receiveShadow = true;
  cavityPlateGroup.add(cavMesh);

  // Hardened steel heel/locking blocks + machined side guide gib rails for all 3 cam sliders
  const addHeelBlock = (w: number, h: number, d: number, x: number, y: number, z: number) => {
    const hb = new THREE.Mesh(new THREE.BoxGeometry(w * MM, h * MM, d * MM), matBushingDark);
    hb.position.set(x * MM, y * MM, z * MM);
    hb.castShadow = true;
    cavityPlateGroup.add(hb);
  };
  addHeelBlock(66, 12, 26, 0, 123, 14);   // Top slider S-1 heel block
  addHeelBlock(8, 38, 24, -36, 100, 13);   // Top slider left guide rail (gib)
  addHeelBlock(8, 38, 24, 36, 100, 13);    // Top slider right guide rail (gib)
  addHeelBlock(12, 100, 22, 72, -4, 12);   // Right slider heel block
  addHeelBlock(24, 8, 20, 56, 48, 11);     // Right slider upper guide rail
  addHeelBlock(24, 8, 20, 56, -56, 11);    // Right slider lower guide rail
  addHeelBlock(12, 80, 22, -68, 12, 12);   // Left slider heel block
  addHeelBlock(20, 8, 20, -54, 54, 11);    // Left slider upper guide rail
  addHeelBlock(20, 8, 20, -54, -30, 11);   // Left slider lower guide rail

  // Real 20° angled chrome guide (horn) pins oriented by true unit direction vectors + coaxial base retaining collars!
  const addHornPin = (x: number, y: number, z: number, dir: [number, number, number]) => {
    const vDir = new THREE.Vector3(...dir).normalize();
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(4.8 * MM, 4.8 * MM, 42 * MM, 18), matChromePin);
    pin.position.set(x * MM, y * MM, z * MM);
    pin.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vDir);
    cavityPlateGroup.add(pin);
    // Coaxial bronze retaining collar anchored right at the pin base inside CAV-A (never tilted off-axis!)
    const collar = new THREE.Mesh(new THREE.CylinderGeometry(7.2 * MM, 7.2 * MM, 4.2 * MM, 18), matBronze);
    const basePos = new THREE.Vector3(x * MM, y * MM, z * MM).addScaledVector(vDir, -19 * MM);
    collar.position.copy(basePos);
    collar.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), vDir);
    cavityPlateGroup.add(collar);
  };
  const S20 = Math.sin(THREE.MathUtils.degToRad(20));
  const C20 = Math.cos(THREE.MathUtils.degToRad(20));
  addHornPin(0, 102, 16, [0, S20, -C20]);       // Top S-1 true +20° outward in +Y toward parting plane
  addHornPin(54, -4, 16, [S20, 0, -C20]);       // Right slider true +20° outward in +X
  addHornPin(-52, 14, 16, [-S20, 0, -C20]);     // Left slider true -20° outward in -X

  // Mirror-polished cavity floor (SPI A-1 finish) with central runner groove
  const cavFloor = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CASE_HW + 2) * MM, (CASE_HH + 2) * MM, CASE_R * MM), { depth: 32.8 * MM, bevelEnabled: false }),
    matMirrorCavity
  );
  cavFloor.position.z = CASE_DEPTH * MM;
  cavityPlateGroup.add(cavFloor);

  // Wide camera-island pocket inside cavity
  const camIslandRimShape = createRoundedRectShape(29.5 * MM, 18.0 * MM, 6.5 * MM);
  camIslandRimShape.holes.push(createRoundedRectPath(0, 0, 26.8 * MM, 15.2 * MM, 5.2 * MM));
  const camIslandRim = new THREE.Mesh(
    new THREE.ExtrudeGeometry(camIslandRimShape, { depth: 2.2 * MM, bevelEnabled: true, bevelThickness: 0.3 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matMirrorCavity
  );
  camIslandRim.position.set(0, 52 * MM, (CASE_DEPTH - 2.2) * MM);
  cavityPlateGroup.add(camIslandRim);

  // 2 small green locating/dowel rings + 2× brass O-ring cooling junction seals on parting face
  for (const [gx, gy] of [[-78, 86], [78, -86]]) {
    const gRing = new THREE.Mesh(new THREE.TorusGeometry(4.2 * MM, 1.3 * MM, 10, 20), matGreenBaffle);
    gRing.position.set(gx * MM, gy * MM, 0.1 * MM);
    cavityPlateGroup.add(gRing);
  }
  for (const sy of [-1, 1]) {
    const oRing = new THREE.Mesh(new THREE.TorusGeometry(4.8 * MM, 1.1 * MM, 10, 20), matCavityDark);
    oRing.position.set(-72 * MM, sy * 92 * MM, 0.2 * MM);
    cavityPlateGroup.add(oRing);
  }

  // CNC-Engraved ABDELKADER BAHRI + MADE IN TUNISIA markings on A-Plate (front face & BOTH flanks!)
  addCncMark(cavityPlateGroup, 'CAV-A', 76, 18, [0, -104, 0.05], [0, Math.PI, 0], 'MADE IN TUNISIA', false);
  addCncMark(cavityPlateGroup, 'CAV-A', 72, 18, [PLATE_W * 0.5 + 0.85, -48, 22], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  addCncMark(cavityPlateGroup, 'CAV-A', 72, 18, [-(PLATE_W * 0.5 + 0.85), -48, 22], [0, -Math.PI / 2, 0], 'MADE IN TUNISIA', true);

  // IN / OUT laser-etched port labels beside blue cooling plugs
  for (const [side, py, tex] of [[1, 92, matPortIn], [1, -92, matPortOut], [-1, 92, matPortIn], [-1, -92, matPortOut]] as const) {
    const lbl = new THREE.Mesh(new THREE.PlaneGeometry(18 * MM, 9 * MM), tex);
    lbl.rotation.y = side * Math.PI * 0.5;
    lbl.position.set(side * (PLATE_W * 0.5 + 0.88) * MM, (py - 12) * MM, 28 * MM);
    cavityPlateGroup.add(lbl);
  }

  // Internal female M12 tapped bores (taraudage) + cross-drilled cooling tubes & vertical risers
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addTappedHoleSleeve(cavityPlateGroup, 6.3, 24, sx * BOLT_X, sy * BOLT_Y, 31, 1.75);
    }
  }
  for (const sy of [-1, 1]) {
    const chTube = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 224 * MM, 14), matCoolingGlow);
    chTube.rotation.z = Math.PI / 2;
    chTube.position.set(0, sy * 92 * MM, 28 * MM);
    cavityPlateGroup.add(chTube);
    const riserCool = new THREE.Mesh(new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 28 * MM, 12), matCoolingGlow);
    riserCool.rotation.x = Math.PI / 2;
    riserCool.position.set(-72 * MM, sy * 92 * MM, 14 * MM);
    cavityPlateGroup.add(riserCool);
  }

  // 4× Flanged Hardened Guide Bushings
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const bShape = new THREE.Shape();
      bShape.absarc(0, 0, 15.2 * MM, 0, Math.PI * 2, false);
      bShape.holes.push(createCirclePath(0, 0, 10.02 * MM, 32));
      const bMesh = new THREE.Mesh(
        new THREE.ExtrudeGeometry(bShape, { depth: 24 * MM, bevelEnabled: true, bevelThickness: 0.5 * MM, bevelSize: 0.4 * MM, bevelSegments: 2 }),
        matBushingDark
      );
      bMesh.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 0.2 * MM);
      guideBushingsGroup.add(bMesh);
      const flange = new THREE.Mesh(new THREE.TorusGeometry(13.6 * MM, 1.4 * MM, 10, 28), matBronze);
      flange.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 0.35 * MM);
      guideBushingsGroup.add(flange);
    }
  }

  // =========================================================================
  // 4. CAM-ACTION SLIDERS WITH CNC NAME ENGRAVINGS (Ref 00:00–00:02!)
  // =========================================================================
  const buildSlider = (wMM: number, hMM: number, dMM: number, pins: [number, number, number][]) => {
    const g = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.ExtrudeGeometry(createRoundedRectShape(wMM * 0.5 * MM, hMM * 0.5 * MM, 2.2 * MM), { depth: dMM * MM, bevelEnabled: true, bevelThickness: 0.6 * MM, bevelSize: 0.5 * MM, bevelSegments: 2 }),
      matSliderSteel
    );
    body.geometry.translate(0, 0, -dMM * 0.5 * MM);
    body.castShadow = true;
    g.add(body);
    const gib = new THREE.Mesh(new THREE.BoxGeometry((wMM + 1.5) * MM, hMM * 0.35 * MM, dMM * 0.85 * MM), matBronze);
    gib.position.set(0, hMM * 0.2 * MM, dMM * 0.1 * MM);
    g.add(gib);
    for (const [px, py, pz] of pins) {
      const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 12 * MM, 16), matChromePin);
      pin.rotation.x = Math.PI / 2;
      pin.position.set(px * MM, py * MM, pz * MM);
      g.add(pin);
    }
    return g;
  };
  // Top slider S-1 built with true counterbored rear bolt pockets (Z = -1.6 .. 27.6 mm)
  const topSlFrontShape = createRoundedRectShape(31 * MM, 17 * MM, 2.2 * MM);
  for (const bx of [-21, 21]) topSlFrontShape.holes.push(createCirclePath(bx * MM, 0, 3.1 * MM, 16));
  const topSlFront = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topSlFrontShape, { depth: 23.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  topSlFront.position.set(0, 100 * MM, -1.4 * MM); // spans -1.6 .. 21.8 mm
  topSlFront.castShadow = true;
  const topSlRearShape = createRoundedRectShape(31 * MM, 17 * MM, 2.2 * MM);
  for (const bx of [-21, 21]) topSlRearShape.holes.push(createCirclePath(bx * MM, 0, 5.6 * MM, 20));
  const topSlRear = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topSlRearShape, { depth: 5.4 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  topSlRear.position.set(0, 100 * MM, 22.0 * MM); // spans 21.8 .. 27.6 mm
  topSlRear.castShadow = true;
  const topSlGib = new THREE.Mesh(new THREE.BoxGeometry(63.5 * MM, 11.2 * MM, 23.8 * MM), matBronze);
  topSlGib.position.set(0, 111.4 * MM, 13 * MM);
  sliderTopGroup.add(topSlFront, topSlRear, topSlGib);
  for (const [px, py, pz] of [[-12, -18, -2], [0, -18, -2], [12, -18, -2]]) {
    const pin = new THREE.Mesh(new THREE.CylinderGeometry(2.4 * MM, 2.4 * MM, 12 * MM, 16), matChromePin);
    pin.rotation.x = Math.PI / 2;
    pin.position.set(px * MM, (100 + py) * MM, (13 + pz) * MM);
    sliderTopGroup.add(pin);
  }
  // Signature S-1 amber/gold tapered locking wedge block + dual counterbored M6 wedge bolts (0.4 mm sub-flush!)
  const topWedge = new THREE.Mesh(new THREE.BoxGeometry(26 * MM, 22 * MM, 24 * MM), matGoldWedge);
  topWedge.position.set(0, 100 * MM, 15.6 * MM); // spans Z = 3.6..27.6 mm flush with topSl!
  const topLockHole = new THREE.Mesh(new THREE.CylinderGeometry(5.8 * MM, 5.8 * MM, 1.4 * MM, 22), matCavityDark);
  topLockHole.rotation.x = Math.PI / 2;
  topLockHole.position.set(0, 100 * MM, 26.95 * MM); // recessed flush inside topWedge back face
  for (const bx of [-21, 21]) {
    addCounterboreLiner(sliderTopGroup, 5.6, 3.1, 21.8, 27.6, bx, 100);
    const sb = buildHelicalBolt(4.8, 5.4, 2.9, 14, 1.0);
    sb.position.set(bx * MM, 100 * MM, 21.8 * MM); // head spans 21.8..27.2 mm (0.4 mm sub-flush inside topSl!)
    sliderTopGroup.add(sb);
  }
  sliderTopGroup.add(topWedge, topLockHole);
  addCncMark(sliderTopGroup, 'S-1', 46, 12, [0, 91, -1.7], [0, Math.PI, 0], 'SKD61', false);

  const rightSl = buildSlider(24, 96, 22, []);
  rightSl.position.set(54 * MM, -4 * MM, 11 * MM);
  for (const ry of [-28, 28]) {
    const hole = new THREE.Mesh(new THREE.CylinderGeometry(3.8 * MM, 3.8 * MM, 24 * MM, 16), matCavityDark);
    hole.rotation.x = Math.PI / 2;
    hole.position.set(55 * MM, ry * MM, 11 * MM);
    sliderRightGroup.add(hole);
  }
  sliderRightGroup.add(rightSl);
  addCncMark(sliderRightGroup, 'SLD-R', 52, 12, [66.8, -4, 11], [0, Math.PI / 2, Math.PI / 2], 'SKD61', false);

  const leftSl = buildSlider(20, 72, 22, []);
  leftSl.position.set(-52 * MM, 14 * MM, 11 * MM); // Y = -22..+50 mm -> 22 mm clear of runner at Y = -44 mm!
  sliderLeftGroup.add(leftSl);
  addCncMark(sliderLeftGroup, 'SLD-L', 48, 11, [-62.8, 14, 11], [0, -Math.PI / 2, Math.PI / 2], 'SKD61', false);

  // Blue anodized cooling plugs
  const buildCoolingPlug = (xMM: number, yMM: number, zMM: number, side: -1 | 1) => {
    const g = new THREE.Group();
    const hex = new THREE.Mesh(new THREE.CylinderGeometry(6.5 * MM, 6.5 * MM, 6 * MM, 6), matBluePlug);
    hex.rotation.z = Math.PI / 2;
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(3.6 * MM, 3.6 * MM, 6.5 * MM, 14), matCavityDark);
    inner.rotation.z = Math.PI / 2;
    g.add(hex, inner);
    g.position.set((xMM + side * 2.5) * MM, yMM * MM, zMM * MM);
    return g;
  };
  for (const sy of [-1, 1]) {
    coolingFittingsGroup.add(
      buildCoolingPlug(PLATE_W * 0.5, sy * 92, 28, 1),
      buildCoolingPlug(-PLATE_W * 0.5, sy * 92, 28, -1)
    );
    // B-side plugs live strictly inside coolingFittingsB (child of bSideMaster!) so they NEVER float away from CORE-B!
    coolingFittingsB.add(
      buildCoolingPlug(PLATE_W * 0.5, sy * 72, -26, 1),
      buildCoolingPlug(-PLATE_W * 0.5, sy * 72, -26, -1)
    );
  }

  // =========================================================================
  // 5. TOP CLAMPING PLATE, LOCATING RING, SPRUE, LIFTING EYE & M12 BOLTS
  // =========================================================================
  // CLAMP-A seated 0.00 mm flush against CAV-A (Z = 45.4 .. 70.8 mm) with TRUE Ø21×13.0 mm counterbore pockets!
  const topClampInnerShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  topClampInnerShape.holes.push(createCirclePath(0, 0, 16.0 * MM)); // Cleared for tapered sprue bushing Ø31!
  topClampInnerShape.holes.push(createCirclePath(-34 * MM, 0, 4.1 * MM, 16)); // M8 tapped hole for Locating Ring
  topClampInnerShape.holes.push(createCirclePath(34 * MM, 0, 4.1 * MM, 16));  // M8 tapped hole for Locating Ring
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) topClampInnerShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 6.6 * MM));
  const topClampInnerMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topClampInnerShape, { depth: 12.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  topClampInnerMesh.position.z = 45.6 * MM; // spans 45.4..57.8 mm flush on CAV-A (0.0..45.4)!
  topClampInnerMesh.castShadow = true;
  const topClampOuterShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  topClampOuterShape.holes.push(createCirclePath(0, 0, 16.0 * MM));
  topClampOuterShape.holes.push(createCirclePath(-34 * MM, 0, 4.1 * MM, 16));
  topClampOuterShape.holes.push(createCirclePath(34 * MM, 0, 4.1 * MM, 16));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) topClampOuterShape.holes.push(createCirclePath(sx * BOLT_X * MM, sy * BOLT_Y * MM, 10.5 * MM, 26)); // Ø21 mm M12 CBORE!
  const topClampOuterMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(topClampOuterShape, { depth: 12.6 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  topClampOuterMesh.position.z = 58.0 * MM; // spans 57.8..70.8 mm flush with fixedPlaten (70.8 mm)!
  topClampOuterMesh.castShadow = true;
  topClampGroup.add(topClampInnerMesh, topClampOuterMesh);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    addCounterboreLiner(topClampGroup, 10.5, 6.6, 57.8, 70.8, sx * BOLT_X, sy * BOLT_Y);
  }
  for (const bx of [-34, 34]) {
    addTappedHoleSleeve(topClampGroup, 4.0, 17, bx, 0, 62.5, 1.25); // Female M8 tapped sleeves wrapping 55.0..70.8 mm!
  }
  addCncMark(topClampGroup, 'CLAMP-A', 102, 22, [0, -82, 71.1], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(topClampGroup, 'CLAMP-A', 64, 15, [CLAMP_W * 0.5 + 0.85, 0, 58.1], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);

  // Forged lifting eye-bolt mounted directly onto CAV-A (mold center of gravity Z = +22.7 mm!)
  const eyeStem = new THREE.Mesh(new THREE.CylinderGeometry(5.5 * MM, 5.5 * MM, 12 * MM, 16), matChromePin);
  eyeStem.position.set(0, (PLATE_H * 0.5 + 6) * MM, 22.7 * MM);
  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(13 * MM, 4.2 * MM, 14, 30), matChromePin);
  eyeRing.position.set(0, (PLATE_H * 0.5 + 22) * MM, 22.7 * MM);
  cavityPlateGroup.add(eyeStem, eyeRing);

  // LOC-RING with TRUE Ø14.4×8.4 mm counterbore pockets (Z = 70.8 .. 83.4 mm)
  const locInnerShape = new THREE.Shape();
  locInnerShape.absarc(0, 0, 48 * MM, 0, Math.PI * 2, false);
  locInnerShape.holes.push(createCirclePath(0, 0, 16 * MM, 32));
  locInnerShape.holes.push(createCirclePath(-34 * MM, 0, 4.4 * MM, 16));
  locInnerShape.holes.push(createCirclePath(34 * MM, 0, 4.4 * MM, 16));
  const locInner = new THREE.Mesh(
    new THREE.ExtrudeGeometry(locInnerShape, { depth: 3.8 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matLocRing
  );
  locInner.position.z = 71.0 * MM; // spans 70.8..75.0 mm flush on CLAMP-A!
  const locOuterShape = new THREE.Shape();
  locOuterShape.absarc(0, 0, 48 * MM, 0, Math.PI * 2, false);
  locOuterShape.holes.push(createCirclePath(0, 0, 16 * MM, 32));
  locOuterShape.holes.push(createCirclePath(-34 * MM, 0, 7.2 * MM, 22)); // Ø14.4 mm M8 CBORE!
  locOuterShape.holes.push(createCirclePath(34 * MM, 0, 7.2 * MM, 22));
  const locOuter = new THREE.Mesh(
    new THREE.ExtrudeGeometry(locOuterShape, { depth: 8.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matLocRing
  );
  locOuter.position.z = 75.2 * MM; // spans 75.0..83.4 mm!
  locatingRingGroup.add(locInner, locOuter);
  // 2× M8×20 mm SHCS recessed inside counterbore pockets (head 75.0..82.8 mm = 0.6 mm sub-flush!)
  for (const bx of [-34, 34]) {
    addCounterboreLiner(locatingRingGroup, 7.2, 4.4, 75.0, 83.4, bx, 0);
    const lrBolt = buildHelicalBolt(6.2, 7.8, 3.8, 20, 1.25);
    lrBolt.position.set(bx * MM, 0, 75.0 * MM);
    locatingRingGroup.add(lrBolt);
  }
  addCncMark(locatingRingGroup, 'LOC-RING', 58, 13, [0, 32, 83.6], [0, 0, 0], 'H13 • Ø96', false);
  // Continuous tapered Sprue Bushing reaching strictly from parting plane (Z=0.0) to nozzle seat (Z=76.0 mm)!
  const sprue = new THREE.Mesh(new THREE.CylinderGeometry(15.5 * MM, 11.8 * MM, 76 * MM, 28), matLocRing);
  sprue.rotation.x = Math.PI / 2;
  sprue.position.z = 38 * MM;
  // Real injection molding taper: narrow at nozzle (Ø6.4 mm, Z=76) -> wider at cold-slug well (Ø10.4 mm, Z=0)!
  const sprueOrifice = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 5.2 * MM, 77 * MM, 16), matCavityDark);
  sprueOrifice.rotation.x = Math.PI / 2;
  sprueOrifice.position.z = 38 * MM;
  locatingRingGroup.add(sprue, sprueOrifice);

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      // Hardened steel washer seated flush at bottom of Ø21 mm CBORE pocket (Z = 57.8 .. 59.3 mm)
      const washer = new THREE.Mesh(new THREE.CylinderGeometry(9.8 * MM, 9.8 * MM, 1.5 * MM, 24), matChromePin);
      washer.rotation.x = Math.PI / 2;
      washer.position.set(sx * BOLT_X * MM, sy * BOLT_Y * MM, 58.55 * MM);
      frontBoltsGroup.add(washer);
      // M12×35 mm SHCS recessed inside CLAMP-A (head 59.3..70.3 mm = 0.5 mm SUB-FLUSH! Tip 24.3 mm = 1.76×D in CAV-A!)
      const bolt = buildHelicalBolt(9.0, 11.0, 5.8, 35, 1.75);
      bolt.position.set(sx * BOLT_X * MM, sy * BOLT_Y * MM, 59.3 * MM);
      frontBoltsGroup.add(bolt);
      frontBoltMeshes.push(bolt);
    }
  }

  // Exact shared coordinates for EVERY ejector pin, return pin, and riser M12 tie-bolt
  const ejCoords: [number, number][] = [[-26, -64], [26, -64], [-26, -18], [26, -18], [-26, 22], [26, 22], [-26, 62], [26, 62]];
  const REAR_BOLT_X = 88; // DEAD-CENTER inside spacer risers (|X| = 66..110 mm)!
  const REAR_BOLT_Y = 114;

  // =========================================================================
  // 6. B-SIDE: TRUE DRILLED CORE PLATE, SUPPORT PLATE, RISERS, EJECTOR BOX & TIE-BOLTS
  // =========================================================================
  const coreShape = createRoundedRectShape(PLATE_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      coreShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 10.2 * MM));      // Guide pillars
      coreShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM));                    // Return pins Ø11.4
      coreShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.4 * MM));  // B-side M12 tapped
    }
  }
  ejCoords.forEach(([ex, ey]) => coreShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM))); // Ejector pins Ø4.7
  const corePlateMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(coreShape, { depth: 44 * MM, bevelEnabled: true, bevelThickness: 0.7 * MM, bevelSize: 0.7 * MM, bevelSegments: 2 }),
    matBPlate
  );
  corePlateMesh.position.z = -44.7 * MM;
  corePlateMesh.castShadow = true;
  corePlateMesh.receiveShadow = true;
  corePlateGroup.add(corePlateMesh);

  // Female tapped M12 threads (taraudage) inside CORE-B aligned with the 131 mm riser tie-bolts!
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      addTappedHoleSleeve(corePlateGroup, 6.3, 28, sx * REAR_BOLT_X, sy * REAR_BOLT_Y, -30.5, 1.75);
    }
  }

  // 4× vivid green corner guide-sleeve rings recessed cleanly inside B-plate (zero Z-fight at parting line!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const gSleeve = new THREE.Mesh(new THREE.CylinderGeometry(15.4 * MM, 15.4 * MM, 14 * MM, 24, 1, true), matGreenSleeve);
      gSleeve.rotation.x = Math.PI / 2;
      gSleeve.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -7.2 * MM);
      const gFace = new THREE.Mesh(new THREE.RingGeometry(10.2 * MM, 15.4 * MM, 24), matGreenSleeve);
      gFace.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -0.35 * MM);
      corePlateGroup.add(gSleeve, gFace);
    }
  }

  // Cross-drilled B-side internal cooling channels connecting all 4 rear blue hex plugs (y = ±72, z = -26)!
  for (const sy of [-1, 1]) {
    const chB = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 3.2 * MM, 224 * MM, 14), matCoolingGlow);
    chB.rotation.z = Math.PI / 2;
    chB.position.set(0, sy * 72 * MM, -26 * MM);
    corePlateGroup.add(chB);
  }

  // Continuous L-shaped runner path: cold-slug well (0,0) → stem (0,0..−44) → lateral runner (0..−49.2, −44) clear of left slider!
  const coldSlug = new THREE.Mesh(new THREE.CylinderGeometry(5.5 * MM, 4.8 * MM, 8 * MM, 18), matCavityDark);
  coldSlug.rotation.x = Math.PI / 2;
  coldSlug.position.set(0, 0, -4 * MM);
  const runnerStem = new THREE.Mesh(new THREE.CylinderGeometry(2.8 * MM, 2.8 * MM, 44 * MM, 12), matMirrorCavity);
  runnerStem.position.set(0, -22 * MM, -0.4 * MM);
  const runnerGroove = new THREE.Mesh(new THREE.CylinderGeometry(2.8 * MM, 2.8 * MM, 49.2 * MM, 12), matMirrorCavity);
  runnerGroove.rotation.z = Math.PI / 2;
  runnerGroove.position.set(-24.6 * MM, -44 * MM, -0.4 * MM);
  corePlateGroup.add(coldSlug, runnerStem, runnerGroove);

  addCncMark(corePlateGroup, 'CORE-B', 76, 18, [0, -104, 0.15], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(corePlateGroup, 'CORE-B', 72, 18, [PLATE_W * 0.5 + 0.85, -36, -22], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  addCncMark(corePlateGroup, 'CORE-B', 72, 18, [-(PLATE_W * 0.5 + 0.85), -36, -22], [0, -Math.PI / 2, 0], 'MADE IN TUNISIA', true);

  // Mirror-polished raised MALE phone-case core (exact 1.8 mm uniform wall gap!)
  const maleCoreW = CASE_HW - CASE_WALL;
  const maleCoreH = CASE_HH - CASE_WALL;
  const maleCoreDepth = CASE_DEPTH - CASE_WALL;
  const maleCore = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape(maleCoreW * MM, maleCoreH * MM, (CASE_R - 1.5) * MM), { depth: maleCoreDepth * MM, bevelEnabled: true, bevelThickness: 0.8 * MM, bevelSize: 0.6 * MM, bevelSegments: 3 }),
    matMirrorCavity
  );
  maleCore.castShadow = true;
  corePlateGroup.add(maleCore);

  // 2 vivid green circular thermal cooling baffles visible right through the clear phone case
  for (const gy of [-12, 14]) {
    const baffle = new THREE.Mesh(new THREE.CylinderGeometry(11.5 * MM, 11.5 * MM, 1.2 * MM, 24), matGreenBaffle);
    baffle.rotation.x = Math.PI / 2;
    baffle.position.set(0, gy * MM, (maleCoreDepth + 0.3) * MM);
    corePlateGroup.add(baffle);
  }

  // Wide camera-island raised bosses matching lens & flash cutouts
  const camBoss = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape(26.2 * MM, 14.8 * MM, 5.0 * MM), { depth: 2.2 * MM, bevelEnabled: true, bevelThickness: 0.3 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matSliderSteel
  );
  camBoss.position.set(0, 52 * MM, maleCoreDepth * MM);
  corePlateGroup.add(camBoss);
  for (const [lx, ly, lr] of [[-16, 56, 5.2], [-16, 44, 5.2], [16, 52, 4.4]]) {
    const lb = new THREE.Mesh(new THREE.CylinderGeometry(lr * MM, lr * MM, 3.0 * MM, 22), matChromePin);
    lb.rotation.x = Math.PI / 2;
    lb.position.set(lx * MM, ly * MM, (maleCoreDepth + 1.2) * MM);
    corePlateGroup.add(lb);
  }

  // 4× Guide Pillars (SUJ2 Hard Chrome, seated flush inside SUPP-P shoulder counterbore at Z = -45.4..-49.0 mm!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const pLen = 84;
      const pil = new THREE.Mesh(new THREE.CylinderGeometry(9.98 * MM, 9.98 * MM, pLen * MM, 28), matGuideShaft);
      pil.rotation.x = Math.PI / 2;
      pil.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, (-45.4 + pLen * 0.5) * MM);
      pil.castShadow = true;
      const tip = new THREE.Mesh(new THREE.CylinderGeometry(7.2 * MM, 9.98 * MM, 4 * MM, 28), matChromePin);
      tip.rotation.x = Math.PI / 2;
      tip.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, (-45.4 + pLen + 2) * MM);
      const baseCollar = new THREE.Mesh(new THREE.CylinderGeometry(13.8 * MM, 13.8 * MM, 3.6 * MM, 24), matBronze);
      baseCollar.rotation.x = Math.PI / 2;
      baseCollar.position.set(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, -47.2 * MM);
      guidePillarsGroup.add(pil, tip, baseCollar);
    }
  }

  // Real 3D helical coil spring builder (free length 28.5 mm seated 0.00 mm flush between EJECT-RET -95.6 & SUPP-P -67.1!)
  const SPRING_FREE_LEN = 28.5;
  const buildHelicalCoilSpring = (radiusMM: number, lenMM: number, turns: number, wireRMM: number, mat: THREE.Material) => {
    const pts: THREE.Vector3[] = [];
    const steps = turns * 18;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const a = t * turns * Math.PI * 2;
      pts.push(new THREE.Vector3(Math.cos(a) * radiusMM * MM, Math.sin(a) * radiusMM * MM, (t - 0.5) * lenMM * MM));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    return new THREE.Mesh(new THREE.TubeGeometry(curve, steps, wireRMM * MM, 8, false), mat);
  };

  // 4× Bright Yellow Return-Pin Wear Pads on CORE-B parting face + 4× Blue Coil Springs strictly between SUPP-P & EJECT-RET!
  const blueCoilSprings: THREE.Mesh[] = [];
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const yPad = new THREE.Mesh(new THREE.CylinderGeometry(9.0 * MM, 9.0 * MM, 2.8 * MM, 22), matAmberSpring);
      yPad.rotation.x = Math.PI / 2;
      yPad.position.set(sx * 72 * MM, sy * 58 * MM, -1.4 * MM); // Flush inside CORE-B parting face (-2.8..0.0 mm)!
      wearPadsGroup.add(yPad);
      // Strictly between EJECT-RET (-95.6) and SUPP-P (-67.1) -> center -81.35 mm, free length 28.5 mm!
      const coil = buildHelicalCoilSpring(10.5, SPRING_FREE_LEN, 5.5, 2.15, matBlueCoilSpring);
      coil.position.set(sx * 46 * MM, sy * 92 * MM, -81.35 * MM);
      blueCoilSprings.push(coil);
      yellowSpringsGroup.add(coil);
    }
  }

  // Support Plate (-67.1..-45.4 mm FLUSH against CORE-B!) with ALL real holes including Ø14.2 guide-pillar counterbores!
  const suppShape = createRoundedRectShape(PLATE_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      suppShape.holes.push(createCirclePath(sx * PILLAR_X * MM, sy * PILLAR_Y * MM, 14.2 * MM));  // Guide pillar shoulder bore!
      suppShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM));                    // Return pins Ø11.4
      suppShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.6 * MM));  // M12 tie-bolts
    }
  }
  ejCoords.forEach(([ex, ey]) => suppShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM))); // Ejector pins Ø4.7
  const suppMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(suppShape, { depth: 20.5 * MM, bevelEnabled: true, bevelThickness: 0.6 * MM, bevelSize: 0.6 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  suppMesh.position.z = -66.5 * MM; // spans -67.1..-45.4 mm 0.00 mm flush against CORE-B!
  supportPlateGroup.add(suppMesh);

  // Central bronze/gold support pillar spanning 0.00 mm FLUSH between SUPP-P (-67.1) & CLAMP-B (-127.8)
  const suppPillar = new THREE.Mesh(new THREE.CylinderGeometry(11.5 * MM, 11.5 * MM, 60.7 * MM, 24), matBronze);
  suppPillar.rotation.x = Math.PI / 2;
  suppPillar.position.set(0, -18 * MM, -97.45 * MM);
  supportPlateGroup.add(suppPillar);
  addCncMark(supportPlateGroup, 'SUPP-P', 60, 14, [PLATE_W * 0.5 + 0.85, 0, -56.2], [0, Math.PI / 2, 0], 'P20 STEEL', true);
  addCncMark(supportPlateGroup, 'SUPP-P', 60, 14, [-(PLATE_W * 0.5 + 0.85), 0, -56.2], [0, -Math.PI / 2, 0], 'P20 STEEL', true);

  // Spacer Risers (-127.8..-67.1 mm FLUSH between CLAMP-B & SUPP-P!) with real M12 tie-bolt clearance holes
  for (const sx of [-1, 1]) {
    const rShape = createRoundedRectShape(22 * MM, PLATE_H * 0.5 * MM, 2 * MM);
    for (const sy of [-1, 1]) rShape.holes.push(createCirclePath(0, sy * REAR_BOLT_Y * MM, 6.6 * MM));
    const riser = new THREE.Mesh(
      new THREE.ExtrudeGeometry(rShape, { depth: 59.7 * MM, bevelEnabled: true, bevelThickness: 0.5 * MM, bevelSize: 0.5 * MM, bevelSegments: 2 }),
      matSteelPlate
    );
    riser.position.set(sx * 88 * MM, 0, -127.3 * MM); // spans -127.8..-67.1 mm!
    riser.castShadow = true;
    risersGroup.add(riser);
    const rTex = makeBoldRiserNameTexture(sx === 1 ? 'RISER-R' : 'RISER-L');
    const rMat = new THREE.MeshBasicMaterial({ map: rTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
    const rPlane = new THREE.Mesh(new THREE.PlaneGeometry(168 * MM, 42 * MM), rMat);
    rPlane.position.set(sx * (PLATE_W * 0.5 + 0.75) * MM, 0, -97.45 * MM);
    rPlane.rotation.set(0, sx * Math.PI * 0.5, Math.PI * 0.5);
    rPlane.userData.isDecal = true;
    rPlane.raycast = () => {};
    risersGroup.add(rPlane);
  }

  // Ejector Plate (-126.4..-109.6) & Ejector Retainer (-110.4..-95.6) with REAL Ø26 mm pillar bore, return/ejector bores & M8 bolt holes!
  const ejPlateShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejPlateShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24)); // Central bronze support pillar clearance!
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) ejPlateShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 4.1 * MM, 16));
  const ejPlate = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejPlateShape, { depth: 16 * MM, bevelEnabled: true, bevelThickness: 0.4 * MM, bevelSize: 0.4 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejPlate.position.z = -126.0 * MM;

  // EJECT-RET with TRUE Ø13.2×6.6 mm front counterbore pockets so ejBolt heads sit sub-flush (Z = -110.4 .. -95.6 mm)!
  const ejRetRearShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejRetRearShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24)); // Central bronze support pillar clearance!
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ejRetRearShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM, 20)); // Return pins
      ejRetRearShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 4.4 * MM, 16)); // M8 SHCS clearance!
    }
  }
  ejCoords.forEach(([ex, ey]) => ejRetRearShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM, 14))); // Ejector pins
  const ejRetRear = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejRetRearShape, { depth: 7.8 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejRetRear.position.z = -110.2 * MM; // spans -110.4 .. -102.2 mm
  const ejRetFrontShape = createRoundedRectShape(59 * MM, 118 * MM, 3 * MM);
  ejRetFrontShape.holes.push(createCirclePath(0, -18 * MM, 13.0 * MM, 24));
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      ejRetFrontShape.holes.push(createCirclePath(sx * 46 * MM, sy * 92 * MM, 5.7 * MM, 20));
      ejRetFrontShape.holes.push(createCirclePath(sx * 46 * MM, sy * 48 * MM, 6.6 * MM, 20)); // Ø13.2 mm M8 CBORE!
    }
  }
  ejCoords.forEach(([ex, ey]) => ejRetFrontShape.holes.push(createCirclePath(ex * MM, ey * MM, 2.35 * MM, 14)));
  const ejRetFront = new THREE.Mesh(
    new THREE.ExtrudeGeometry(ejRetFrontShape, { depth: 6.2 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matEjectPlate
  );
  ejRetFront.position.z = -102.0 * MM; // spans -102.2 .. -95.6 mm
  ejectorBoxGroup.add(ejPlate, ejRetRear, ejRetFront);
  // 4× Ejector stop buttons (Z=-127.8..-126.4) + 4× counterbored M8 bolts (head -102.2..-96.0 = 0.4 mm sub-flush!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const stopBtn = new THREE.Mesh(new THREE.CylinderGeometry(8 * MM, 8 * MM, 1.4 * MM, 18), matBronze);
      stopBtn.rotation.x = Math.PI / 2;
      stopBtn.position.set(sx * 46 * MM, sy * 68 * MM, -127.1 * MM);
      ejectorBoxGroup.add(stopBtn);
      addCounterboreLiner(ejectorBoxGroup, 6.6, 4.4, -102.2, -95.6, sx * 46, sy * 48);
      const ejBolt = buildHelicalBolt(5.8, 6.2, 3.6, 20, 1.25);
      ejBolt.position.set(sx * 46 * MM, sy * 48 * MM, -102.2 * MM); // 11.8 mm engaged in EJECT-PLT, 6.9 mm clear of SUPP-P at full stroke!
      ejectorBoxGroup.add(ejBolt);
    }
  }
  addCncMark(ejectorBoxGroup, 'EJECT-RET', 78, 18, [0, 38, -95.4], [0, 0, 0], 'S50C STEEL', false);
  addCncMark(ejectorBoxGroup, 'EJECT-PLT', 78, 18, [0, 38, -126.6], [0, Math.PI, 0], 'S50C STEEL', false);

  // 8× REAL Stepped Ejector Pins (Ø8×4 mm retainer head seated at Z = -110, shaft L=119.4 mm flush with maleCore interior Z = +9.4 mm!)
  ejCoords.forEach(([ex, ey]) => {
    const ep = new THREE.Mesh(new THREE.CylinderGeometry(2.1 * MM, 2.1 * MM, 119.4 * MM, 12), matChromePin);
    ep.rotation.x = Math.PI / 2;
    ep.position.set(ex * MM, ey * MM, -50.3 * MM);
    const epHead = new THREE.Mesh(new THREE.CylinderGeometry(4.0 * MM, 4.0 * MM, 4.0 * MM, 14), matChromePin);
    epHead.rotation.x = Math.PI / 2;
    epHead.position.set(ex * MM, ey * MM, -112.0 * MM);
    ejectorPinsGroup.add(ep, epHead);
  });
  // 4× REAL Stepped Return Pins (Ø16×5 mm retainer head seated at Z = -110 mm, shaft runs 110 mm -> Z = 0!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const rp = new THREE.Mesh(new THREE.CylinderGeometry(5.5 * MM, 5.5 * MM, 110 * MM, 16), matChromePin);
      rp.rotation.x = Math.PI / 2;
      rp.position.set(sx * 46 * MM, sy * 92 * MM, -55 * MM);
      const rpHead = new THREE.Mesh(new THREE.CylinderGeometry(8.0 * MM, 8.0 * MM, 5.0 * MM, 18), matChromePin);
      rpHead.rotation.x = Math.PI / 2;
      rpHead.position.set(sx * 46 * MM, sy * 92 * MM, -112.5 * MM);
      ejectorPinsGroup.add(rp, rpHead);
    }
  }

  // Rear Clamping Plate (Z = -153.2 .. -127.8 mm) with KO Ø30 bore & TRUE Ø21×13.0 mm M12 counterbore pockets!
  const rearClampInnerShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  rearClampInnerShape.holes.push(createCirclePath(0, 24 * MM, 15.0 * MM, 28)); // KO press ejector rod bore!
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) rearClampInnerShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 6.6 * MM));
  const rearClampInnerMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rearClampInnerShape, { depth: 12.0 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  rearClampInnerMesh.position.z = -140.0 * MM; // spans -140.2 .. -127.8 mm
  const rearClampOuterShape = createRoundedRectShape(CLAMP_W * 0.5 * MM, PLATE_H * 0.5 * MM, 4 * MM);
  rearClampOuterShape.holes.push(createCirclePath(0, 24 * MM, 15.0 * MM, 28));
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) rearClampOuterShape.holes.push(createCirclePath(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, 10.5 * MM, 26)); // Ø21 mm M12 CBORE!
  const rearClampOuterMesh = new THREE.Mesh(
    new THREE.ExtrudeGeometry(rearClampOuterShape, { depth: 12.6 * MM, bevelEnabled: true, bevelThickness: 0.2 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matClampPlate
  );
  rearClampOuterMesh.position.z = -153.0 * MM; // spans -153.2 .. -140.2 mm flush with movingPlaten (-153.2 mm)!
  rearClampGroup.add(rearClampInnerMesh, rearClampOuterMesh);
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    addCounterboreLiner(rearClampGroup, 10.5, 6.6, -140.2, -153.2, sx * REAR_BOLT_X, sy * REAR_BOLT_Y);
  }
  addCncMark(rearClampGroup, 'CLAMP-B', 102, 22, [0, -82, -153.5], [0, Math.PI, 0], 'MADE IN TUNISIA • KO Ø30', false);
  addCncMark(rearClampGroup, 'CLAMP-B', 64, 15, [CLAMP_W * 0.5 + 0.85, 0, -140.5], [0, Math.PI / 2, 0], 'MADE IN TUNISIA', true);
  // 4× REAL 118 mm Long M12 SHCS Tie-Bolts recessed inside CLAMP-B Ø21×13 mm CBORE (head 0.5 mm SUB-FLUSH!)
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      const washer = new THREE.Mesh(new THREE.CylinderGeometry(9.8 * MM, 9.8 * MM, 1.5 * MM, 24), matChromePin);
      washer.rotation.x = Math.PI / 2;
      washer.position.set(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, -140.95 * MM); // spans -141.7..-140.2 inside CBORE!
      rearBoltsGroup.add(washer);
      const bolt = buildHelicalBolt(9.0, 11.0, 5.8, 118, 1.75);
      bolt.rotation.y = Math.PI;
      bolt.position.set(sx * REAR_BOLT_X * MM, sy * REAR_BOLT_Y * MM, -141.7 * MM); // head -152.7..-141.7 (0.5 mm sub-flush!), tip -23.7 (1.81×D in CORE-B!)
      rearBoltsGroup.add(bolt);
      rearBoltMeshes.push(bolt);
    }
  }

  // =========================================================================
  // 7. CRYSTAL-CLEAR MOLDED PHONE CASE (Ref frames 00:07–00:12!)
  // =========================================================================
  const caseOuter = createRoundedRectShape(CASE_HW * MM, CASE_HH * MM, CASE_R * MM);
  caseOuter.holes.push(createRoundedRectPath(0, 0, (CASE_HW - CASE_WALL) * MM, (CASE_HH - CASE_WALL) * MM, (CASE_R - 1.5) * MM));
  const caseRim = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseOuter, { depth: (CASE_DEPTH - 1.6) * MM, bevelEnabled: true, bevelThickness: 0.65 * MM, bevelSize: 0.45 * MM, bevelSegments: 3 }),
    matClearCase
  );
  moldedCaseGroup.add(caseRim);
  caseMeshes.push(caseRim);

  // Clear/Green rear plate with wide rounded camera cutout + dual optical holes
  const caseBackShape = createRoundedRectShape(CASE_HW * MM, CASE_HH * MM, CASE_R * MM);
  caseBackShape.holes.push(createRoundedRectPath(0, 52 * MM, 26.8 * MM, 15.2 * MM, 5.2 * MM));
  const caseBack = new THREE.Mesh(
    new THREE.ExtrudeGeometry(caseBackShape, { depth: 1.8 * MM, bevelEnabled: true, bevelThickness: 0.35 * MM, bevelSize: 0.25 * MM, bevelSegments: 2 }),
    matClearCase
  );
  caseBack.position.z = (CASE_DEPTH - 2.0) * MM;
  moldedCaseGroup.add(caseBack);
  caseMeshes.push(caseBack);

  const camLipShape = createRoundedRectShape(29.2 * MM, 17.6 * MM, 6.2 * MM);
  camLipShape.holes.push(createRoundedRectPath(0, 0, 26.6 * MM, 15.0 * MM, 5.0 * MM));
  const camLip = new THREE.Mesh(
    new THREE.ExtrudeGeometry(camLipShape, { depth: 2.2 * MM, bevelEnabled: true, bevelThickness: 0.3 * MM, bevelSize: 0.2 * MM, bevelSegments: 2 }),
    matClearCase
  );
  camLip.position.set(0, 52 * MM, (CASE_DEPTH - 0.1) * MM);
  moldedCaseGroup.add(camLip);
  caseMeshes.push(camLip);

  // Tactile side button bumps (left volume/action, right power)
  for (const [bx, by, bh] of [[-CASE_HW - 0.6, 36, 10], [-CASE_HW - 0.6, 18, 12], [-CASE_HW - 0.6, 2, 12], [CASE_HW + 0.6, 18, 18]]) {
    const btn = new THREE.Mesh(new THREE.BoxGeometry(1.4 * MM, bh * MM, 3.2 * MM), matClearCase);
    btn.position.set(bx * MM, by * MM, 5.0 * MM);
    moldedCaseGroup.add(btn);
    caseMeshes.push(btn);
  }
  // Authentic T-runner & fan-gate tab aligned with L-runner at Y = -44 mm (22 mm clear of left slider!)
  const gateTab = new THREE.Mesh(new THREE.BoxGeometry(10 * MM, 4.5 * MM, 1.8 * MM), matClearCase);
  gateTab.position.set(-(CASE_HW + 4.8) * MM, -44 * MM, 4.5 * MM);
  const runnerStub = new THREE.Mesh(new THREE.CylinderGeometry(2.6 * MM, 2.6 * MM, 16 * MM, 12), matClearCase);
  runnerStub.position.set(-(CASE_HW + 10.2) * MM, -44 * MM, 4.5 * MM);
  moldedCaseGroup.add(gateTab, runnerStub);
  caseMeshes.push(gateTab, runnerStub);
  // Crisp CNC-embossed MADE IN TUNISIA + ABDELKADER BAHRI mark on BOTH rear outer face & inner edge of phone case
  addCncMark(moldedCaseGroup, 'CASE-PC', 54, 11, [0, 0, CASE_DEPTH + 0.35], [0, 0, 0], 'MADE IN TUNISIA', false);
  addCncMark(moldedCaseGroup, 'CASE-PC', 48, 9, [0, -68, CASE_DEPTH - 2.15], [0, 0, 0], 'MADE IN TUNISIA', false);

  // Keep reference for raycast exclusion compatibility
  const moltenOverlay = new THREE.Mesh(
    new THREE.ExtrudeGeometry(createRoundedRectShape((CASE_HW - 0.5) * MM, (CASE_HH - 0.5) * MM, CASE_R * MM), { depth: CASE_DEPTH * MM, bevelEnabled: false }),
    matMoltenResin
  );
  moltenOverlay.visible = false;
  moltenOverlay.raycast = () => {};
  moldedCaseGroup.add(moltenOverlay);

  // =========================================================================
  // 8. HEATED INJECTION UNIT (NOZZLE + BARREL + HEATER BANDS) & X-RAY MELT FLOW
  // =========================================================================
  const nozzleUnitGroup = new THREE.Group();
  nozzleUnitGroup.visible = false;
  const injNozzleTip = new THREE.Mesh(new THREE.CylinderGeometry(3.2 * MM, 11.2 * MM, 34 * MM, 28), matChromePin);
  injNozzleTip.rotation.x = Math.PI / 2;
  injNozzleTip.position.z = 93 * MM; // Seats 0.00 mm flush at sprue bushing top Z = +76 mm!
  const injBarrel = new THREE.Mesh(new THREE.CylinderGeometry(20 * MM, 20 * MM, 138 * MM, 32), matPressGray);
  injBarrel.rotation.x = Math.PI / 2;
  injBarrel.position.z = 179 * MM;
  nozzleUnitGroup.add(injNozzleTip, injBarrel);
  for (const bz of [128, 164, 200]) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(21.8 * MM, 21.8 * MM, 19 * MM, 32), matHeaterBand);
    band.rotation.x = Math.PI / 2;
    band.position.z = bz * MM;
    const bandTerm = new THREE.Mesh(new THREE.BoxGeometry(10 * MM, 10 * MM, 10 * MM), matBushingDark);
    bandTerm.position.set(0, 24 * MM, bz * MM);
    nozzleUnitGroup.add(band, bandTerm);
  }
  const hopperNeck = new THREE.Mesh(new THREE.CylinderGeometry(12 * MM, 10 * MM, 26 * MM, 20), matSliderSteel);
  hopperNeck.position.set(0, 30 * MM, 226 * MM);
  const hopperCone = new THREE.Mesh(new THREE.CylinderGeometry(32 * MM, 12 * MM, 38 * MM, 24), matBenchSteel);
  hopperCone.position.set(0, 62 * MM, 226 * MM);
  const hopperGlow = new THREE.Mesh(new THREE.CylinderGeometry(25 * MM, 14 * MM, 8 * MM, 20), matMoltenFlow);
  hopperGlow.position.set(0, 74 * MM, 226 * MM);
  nozzleUnitGroup.add(hopperNeck, hopperCone, hopperGlow);
  moldRoot.add(nozzleUnitGroup);

  // --- Exact-Geometry Progressive Molten Plastic Cavity Fill Shader ---
  // Uses the real hollow phone case meshes (rim, rear wall, camera lip, buttons, fan gate & runner stub)
  // so molten PC/TPU visibly flows around the camera island and fills the true 1.8 mm wall geometry!
  const matCavityMeltShader = new THREE.ShaderMaterial({
    uniforms: {
      uFill: { value: 0.0 },
      uCool: { value: 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.0 },
      uGatePos: { value: new THREE.Vector3(-(CASE_HW + 1.0) * MM, -44.0 * MM, 4.5 * MM) },
      uMaxDist: { value: 2.98 },
    },
    vertexShader: `
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vLocalPos = position;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uFill;
      uniform float uCool;
      uniform float uTime;
      uniform float uOpacity;
      uniform vec3 uGatePos;
      uniform float uMaxDist;
      varying vec3 vLocalPos;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        if (uOpacity <= 0.005 || uFill <= 0.002) discard;
        // Organic anisotropic melt-front distance from fan gate (-39, -44, 4.5 mm)
        vec3 rel = vLocalPos - uGatePos;
        float dist = length(vec3(rel.x * 1.02, rel.y * 0.90, rel.z * 0.45));
        float wave = sin(rel.y * 10.5 - uTime * 3.8) * 0.032 + cos(rel.x * 12.0 + uTime * 2.4) * 0.022;
        float flowCoord = (dist + wave) / max(0.01, uMaxDist);
        float front = uFill * 1.14;
        if (flowCoord > front) discard;

        float edgeDist = front - flowCoord;
        float frontGlow = (1.0 - smoothstep(0.0, 0.11, edgeDist)) * (1.0 - smoothstep(0.95, 1.12, uFill));
        float shear = 0.5 + 0.5 * sin(dist * 18.0 - uTime * 7.5);
        float flowStreak = shear * 0.16 * (1.0 - uCool * 0.85);

        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float fres = pow(1.0 - clamp(abs(dot(n, v)), 0.0, 1.0), 2.2);

        // Thermal cooling ramp: 280°C incandescent orange -> warm amber -> cool optical PC/TPU cyan-white
        vec3 hotCore = vec3(1.00, 0.36, 0.05);
        vec3 hotTip  = vec3(1.00, 0.89, 0.58);
        vec3 warmCol = vec3(0.98, 0.58, 0.12);
        vec3 coolCol = vec3(0.28, 0.78, 0.96);

        vec3 col;
        if (uCool < 0.48) {
          float k = uCool / 0.48;
          col = mix(hotCore, warmCol, k * 0.72);
        } else {
          float k = (uCool - 0.48) / 0.52;
          col = mix(mix(hotCore, warmCol, 0.72), coolCol, k);
        }
        // Brighter hot zone closest to gate & white-hot leading melt front
        float gateHeat = (1.0 - clamp(flowCoord, 0.0, 1.0)) * 0.24 * (1.0 - uCool);
        col += vec3(1.0, 0.55, 0.18) * (flowStreak + gateHeat);
        col = mix(col, hotTip, frontGlow * 0.88);
        // Subtle PBR-like specular contour so walls & camera bezel read sharply in 3D
        float spec = pow(max(0.0, dot(reflect(-normalize(vec3(0.55, 0.75, 0.85)), n), v)), 22.0);
        col += vec3(1.0, 0.96, 0.90) * spec * 0.35;
        col += mix(vec3(1.0, 0.76, 0.38), vec3(0.68, 0.93, 1.0), uCool) * fres * 0.42;

        float softEdge = smoothstep(0.0, 0.025, edgeDist);
        float alpha = clamp(uOpacity * softEdge * (0.94 + fres * 0.06), 0.0, 1.0);
        gl_FragColor = vec4(col, alpha);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: true,
    side: THREE.DoubleSide,
  });

  // Solidifying translucent handoff material so the exact finished phone case fades cleanly in as the melt cools
  const matSolidifyingCase = new THREE.MeshPhysicalMaterial({
    color: '#d8eeff',
    metalness: 0.0,
    roughness: 0.08,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const cavityFillGroup = new THREE.Group();
  cavityFillGroup.visible = false;
  cavityFillGroup.renderOrder = 6;
  caseMeshes.forEach((srcMesh) => {
    const unifiedGeo = srcMesh.geometry.clone();
    unifiedGeo.translate(srcMesh.position.x, srcMesh.position.y, srcMesh.position.z);
    const clone = new THREE.Mesh(unifiedGeo, matCavityMeltShader);
    clone.rotation.copy(srcMesh.rotation);
    clone.scale.copy(srcMesh.scale);
    clone.renderOrder = 6;
    clone.raycast = () => {};
    cavityFillGroup.add(clone);
  });
  moldedCaseGroup.add(cavityFillGroup);

  // --- Volumetric Molten Flow Stream Shader (Sprue -> Cold-Slug -> Stem -> L-Runner -> Fan Gate) ---
  const matFlowStreamShader = new THREE.ShaderMaterial({
    uniforms: {
      uCool: { value: 0.0 },
      uTime: { value: 0.0 },
      uOpacity: { value: 0.96 },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: `
      uniform float uCool;
      uniform float uTime;
      uniform float uOpacity;
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;
      void main() {
        if (uOpacity <= 0.01) discard;
        vec3 n = normalize(vNormalView);
        vec3 v = normalize(vViewPos);
        float core = pow(clamp(abs(dot(n, v)), 0.0, 1.0), 0.7);
        float pulse = 0.5 + 0.5 * sin(vUv.y * 22.0 + uTime * 9.5);
        vec3 hotOuter = vec3(1.00, 0.30, 0.03);
        vec3 hotCore  = vec3(1.00, 0.88, 0.45);
        vec3 coolOuter = vec3(0.14, 0.62, 0.90);
        vec3 coolCore  = vec3(0.75, 0.95, 1.00);
        vec3 outerC = mix(hotOuter, coolOuter, uCool);
        vec3 innerC = mix(hotCore, coolCore, uCool);
        vec3 col = mix(outerC, innerC, clamp(core * 0.82 + pulse * (0.28 * (1.0 - uCool)), 0.0, 1.0));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
    transparent: true,
    depthTest: true,
    depthWrite: true,
  });

  // Live glowing polymer flow strictly aligned along Sprue (Z=76->0 widening taper!) -> Cold-Slug -> Stem -> L-Runner -> Fan Gate!
  const injectionFlowGroup = new THREE.Group();
  injectionFlowGroup.visible = false;
  injectionFlowGroup.renderOrder = 6;
  const sprueFlowGeo = new THREE.CylinderGeometry(3.1 * MM, 4.9 * MM, 76 * MM, 20);
  sprueFlowGeo.rotateX(Math.PI / 2);
  const sprueFlow = new THREE.Mesh(sprueFlowGeo, matFlowStreamShader);
  sprueFlow.position.set(0, 0, 38 * MM);
  sprueFlow.renderOrder = 6;

  const slugFlow = new THREE.Mesh(new THREE.SphereGeometry(4.4 * MM, 18, 14), matFlowStreamShader);
  slugFlow.position.set(0, 0, -0.4 * MM);
  slugFlow.renderOrder = 6;

  const stemFlowGeo = new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 44 * MM, 18);
  const stemFlow = new THREE.Mesh(stemFlowGeo, matFlowStreamShader);
  stemFlow.position.set(0, -22 * MM, -0.4 * MM);
  stemFlow.renderOrder = 6;

  const latFlowGeo = new THREE.CylinderGeometry(3.0 * MM, 3.0 * MM, 49.2 * MM, 18);
  latFlowGeo.rotateZ(Math.PI / 2);
  const latFlow = new THREE.Mesh(latFlowGeo, matFlowStreamShader);
  latFlow.position.set(-24.6 * MM, -44 * MM, -0.4 * MM);
  latFlow.renderOrder = 6;

  const gateFlow = new THREE.Mesh(new THREE.BoxGeometry(10.8 * MM, 5.4 * MM, 2.9 * MM), matFlowStreamShader);
  gateFlow.position.set(-44.0 * MM, -44 * MM, 3.0 * MM);
  gateFlow.renderOrder = 6;

  // Glowing white-gold leading melt-front tips riding each stage head
  const tipMat = new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, opacity: 0.95 });
  const tipGeo = new THREE.SphereGeometry(4.5 * MM, 14, 12);
  const flowTip = new THREE.Mesh(tipGeo, tipMat);
  flowTip.visible = false;
  flowTip.renderOrder = 7;
  flowTip.raycast = () => {};

  // Glowing melt tracer beads racing continuously along the exact flow curve
  const meltCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(0, 0, 74 * MM),
    new THREE.Vector3(0, 0, 26 * MM),
    new THREE.Vector3(0, 0, -0.4 * MM),
    new THREE.Vector3(0, -24 * MM, -0.4 * MM),
    new THREE.Vector3(0, -44 * MM, -0.4 * MM),
    new THREE.Vector3(-28 * MM, -44 * MM, -0.4 * MM),
    new THREE.Vector3(-49.2 * MM, -44 * MM, 1.5 * MM),
    new THREE.Vector3(-39 * MM, -44 * MM, 4.5 * MM),
  ]);
  const meltTracers: THREE.Mesh[] = [];
  const tracerMat = new THREE.MeshBasicMaterial({ color: '#fff7d6', transparent: true, opacity: 0.92 });
  const tracerGeo = new THREE.SphereGeometry(2.6 * MM, 10, 10);
  for (let i = 0; i < 16; i++) {
    const tr = new THREE.Mesh(tracerGeo, tracerMat);
    tr.renderOrder = 7;
    tr.raycast = () => {};
    injectionFlowGroup.add(tr);
    meltTracers.push(tr);
  }
  injectionFlowGroup.add(sprueFlow, slugFlow, stemFlow, latFlow, gateFlow, flowTip);
  moldRoot.add(injectionFlowGroup);

  // =========================================================================
  // 8b. NON-DESTRUCTIVE GRADUAL X-RAY CUTAWAY SYSTEM (Real Outlines + Restoration)
  // =========================================================================
  type XrayRole = 'plate' | 'insert' | 'hardware' | 'press' | 'decal';
  interface XrayEntry {
    mesh: THREE.Mesh;
    origMat: THREE.Material;
    xrayMat: THREE.Material;
    origRenderOrder: number;
    role: XrayRole;
    baseColor: THREE.Color;
    baseEmissive: THREE.Color;
    baseOpacity: number;
    baseMetalness: number;
    baseRoughness: number;
    baseTransparent: boolean;
    baseDepthWrite: boolean;
  }
  const xrayEdgeMat = new THREE.LineBasicMaterial({
    color: '#b8e0ff',
    transparent: true,
    opacity: 0.0,
    depthWrite: false,
  });
  const xrayTintPlate = new THREE.Color('#8bb8da');
  const xrayTintInsert = new THREE.Color('#a4cde8');
  const xrayTintHw = new THREE.Color('#8eaec9');
  const xrayRimGlow = new THREE.Color('#3d85b8');
  const xrayBgDark = new THREE.Color('#060f1a');
  const xrayOrigBg = new THREE.Color('#0c1724');
  const xrayScratchBg = new THREE.Color();

  let xrayEntries: XrayEntry[] | null = null;
  let xrayEdgeLines: THREE.LineSegments[] = [];
  let xrayMatCache = new Map<string, THREE.Material>();
  let xrayApplied = false;
  let caseCoolingSwapped = false;

  const isDescendantOf = (obj: THREE.Object3D, ancestor: THREE.Object3D): boolean => {
    let p: THREE.Object3D | null = obj;
    while (p) {
      if (p === ancestor) return true;
      p = p.parent;
    }
    return false;
  };

  const getXrayRole = (mesh: THREE.Mesh): XrayRole | null => {
    if (mesh.userData.isDecal) return 'decal';
    if (isDescendantOf(mesh, moldedCaseGroup) || isDescendantOf(mesh, injectionFlowGroup) || isDescendantOf(mesh, nozzleUnitGroup)) {
      return null;
    }
    const mat = Array.isArray(mesh.material) ? null : mesh.material;
    if (!mat || mat === matCoolingGlow || mat === matPortIn || mat === matPortOut || mat === matMoltenResin || mat === matFlowStreamShader || mat === matCavityMeltShader || mat === tracerMat || mat === tipMat) {
      return null;
    }
    if (isDescendantOf(mesh, pressGroup)) return 'press';
    if (mesh === maleCore || mesh === camBoss) return 'insert';
    if (
      isDescendantOf(mesh, topClampGroup) ||
      isDescendantOf(mesh, cavityPlateGroup) ||
      isDescendantOf(mesh, corePlateGroup) ||
      isDescendantOf(mesh, supportPlateGroup) ||
      isDescendantOf(mesh, risersGroup) ||
      isDescendantOf(mesh, ejectorBoxGroup) ||
      isDescendantOf(mesh, rearClampGroup) ||
      isDescendantOf(mesh, locatingRingGroup)
    ) {
      // Keep tiny tapped/thread sleeves & inner baffles as hardware; structural plates as ultra-clean glass plates
      if (mat === matAPlate || mat === matBPlate || mat === matSteelPlate || mat === matClampPlate || mat === matEjectPlate || mat === matLocRing || mat === matMirrorCavity) {
        return 'plate';
      }
      return 'hardware';
    }
    return 'hardware';
  };

  const shouldAddXrayEdge = (mesh: THREE.Mesh, role: XrayRole): boolean => {
    if (role === 'decal' || role === 'press') return false;
    if (role === 'plate' || role === 'insert') return true;
    // Also outline sliders, guide pillars, and bushings for crisp mechanical clarity (skip tiny bolt threads!)
    if (isDescendantOf(mesh, frontBoltsGroup) || isDescendantOf(mesh, rearBoltsGroup)) return false;
    const mat = Array.isArray(mesh.material) ? null : mesh.material;
    if (mat === matThreadSteel || mat === matTappedBore) return false;
    return isDescendantOf(mesh, sliderTopGroup) || isDescendantOf(mesh, sliderRightGroup) || isDescendantOf(mesh, sliderLeftGroup) || isDescendantOf(mesh, guidePillarsGroup) || isDescendantOf(mesh, guideBushingsGroup);
  };

  const ensureXraySystem = () => {
    if (xrayEntries) return;
    xrayEntries = [];
    xrayEdgeLines = [];
    xrayMatCache = new Map();
    const visitRoot = (rootObj: THREE.Object3D) => {
      rootObj.traverse((obj) => {
        if (!(obj instanceof THREE.Mesh)) return;
        const role = getXrayRole(obj);
        if (!role) return;
        const origMat = obj.material as THREE.Material;
        const std = origMat as THREE.MeshStandardMaterial;
        const cacheKey = `${origMat.uuid}_${role}`;
        let xMat = xrayMatCache.get(cacheKey);
        if (!xMat) {
          xMat = origMat.clone();
          xMat.transparent = true;
          xMat.depthWrite = false;
          if (xMat instanceof THREE.MeshStandardMaterial) {
            xMat.side = THREE.FrontSide;
          }
          xrayMatCache.set(cacheKey, xMat);
        }
        xrayEntries!.push({
          mesh: obj,
          origMat,
          xrayMat: xMat,
          origRenderOrder: obj.renderOrder,
          role,
          baseColor: std.color ? std.color.clone() : new THREE.Color('#9aa4b2'),
          baseEmissive: std.emissive ? std.emissive.clone() : new THREE.Color('#000000'),
          baseOpacity: origMat.opacity ?? 1.0,
          baseMetalness: std.metalness ?? 0.5,
          baseRoughness: std.roughness ?? 0.35,
          baseTransparent: origMat.transparent,
          baseDepthWrite: origMat.depthWrite,
        });
        if (shouldAddXrayEdge(obj, role)) {
          const edge = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 24), xrayEdgeMat);
          edge.renderOrder = 4;
          edge.visible = false;
          edge.raycast = () => {};
          obj.add(edge);
          xrayEdgeLines.push(edge);
        }
      });
    };
    visitRoot(moldRoot);
    visitRoot(pressGroup);
  };

  const refreshXraySnapshots = () => {
    if (!xrayEntries) return;
    xrayOrigBg.copy(scene.background instanceof THREE.Color ? scene.background : new THREE.Color(cadMode ? '#0c1724' : '#181f2a'));
    for (let i = 0; i < xrayEntries.length; i++) {
      const e = xrayEntries[i];
      const std = e.origMat as THREE.MeshStandardMaterial;
      if (std.color) e.baseColor.copy(std.color);
      if (std.emissive) e.baseEmissive.copy(std.emissive);
      e.baseOpacity = e.origMat.opacity ?? 1.0;
      e.baseMetalness = std.metalness ?? 0.5;
      e.baseRoughness = std.roughness ?? 0.35;
      e.baseTransparent = e.origMat.transparent;
      e.baseDepthWrite = e.origMat.depthWrite;
    }
  };

  const restoreCaseMaterials = () => {
    if (!caseCoolingSwapped) return;
    caseCoolingSwapped = false;
    const targetMat = cadColorMode ? matCadCaseGreen : matClearCase;
    caseMeshes.forEach((m) => {
      m.material = targetMat;
      m.visible = true;
    });
  };

  const resetMoldXray = () => {
    if (xrayApplied && xrayEntries) {
      xrayApplied = false;
      for (let i = 0; i < xrayEntries.length; i++) {
        const e = xrayEntries[i];
        e.mesh.material = e.origMat;
        e.mesh.renderOrder = e.origRenderOrder;
      }
      for (let i = 0; i < xrayEdgeLines.length; i++) {
        xrayEdgeLines[i].visible = false;
      }
      xrayEdgeMat.opacity = 0.0;
      if (scene.background instanceof THREE.Color) {
        scene.background.copy(xrayOrigBg);
      }
    }
    restoreCaseMaterials();
  };

  /** Smoothly transitions the entire mold from solid metal (0) to architectural X-ray cutaway glass (1) and back */
  const setMoldXray = (amount: number) => {
    const a = THREE.MathUtils.clamp(amount, 0, 1);
    if (a <= 0.002) {
      resetMoldXray();
      return;
    }
    ensureXraySystem();
    if (!xrayEntries) return;
    if (!xrayApplied) {
      xrayApplied = true;
      refreshXraySnapshots();
      for (let i = 0; i < xrayEntries.length; i++) {
        const e = xrayEntries[i];
        e.mesh.material = e.xrayMat;
        e.mesh.renderOrder = e.role === 'press' ? 0 : e.role === 'plate' ? 1 : 2;
      }
      for (let i = 0; i < xrayEdgeLines.length; i++) {
        xrayEdgeLines[i].visible = true;
      }
    }
    const smooth = a * a * (3 - 2 * a);
    xrayEdgeMat.opacity = smooth * 0.36;

    // Update each unique cached X-ray material smoothly
    const updated = new Set<THREE.Material>();
    for (let i = 0; i < xrayEntries.length; i++) {
      const e = xrayEntries[i];
      if (updated.has(e.xrayMat)) continue;
      updated.add(e.xrayMat);

      const targetOp =
        e.role === 'press' ? 0.05 :
        e.role === 'plate' ? 0.11 :
        e.role === 'insert' ? 0.17 :
        e.role === 'decal' ? 0.10 :
        0.22;
      const tint =
        e.role === 'insert' ? xrayTintInsert :
        e.role === 'hardware' ? xrayTintHw :
        xrayTintPlate;

      const xStd = e.xrayMat as THREE.MeshStandardMaterial;
      xStd.opacity = THREE.MathUtils.lerp(e.baseOpacity, targetOp, smooth);
      xStd.depthWrite = false;
      xStd.transparent = true;
      if (xStd.color) {
        xStd.color.copy(e.baseColor).lerp(tint, smooth * (e.role === 'decal' ? 0.25 : 0.62));
      }
      if (xStd.emissive && e.role !== 'decal') {
        xStd.emissive.copy(e.baseEmissive).lerp(xrayRimGlow, smooth * (e.role === 'insert' ? 0.26 : 0.16));
        xStd.emissiveIntensity = THREE.MathUtils.lerp(0.0, e.role === 'insert' ? 0.55 : 0.38, smooth);
      }
      if (typeof xStd.metalness === 'number') {
        xStd.metalness = THREE.MathUtils.lerp(e.baseMetalness, 0.22, smooth * 0.85);
      }
      if (typeof xStd.roughness === 'number') {
        xStd.roughness = THREE.MathUtils.lerp(e.baseRoughness, 0.26, smooth * 0.65);
      }
    }

    // Subtly deepen studio backdrop during X-ray so glowing plastic and crisp outlines stand out cleanly
    if (scene.background instanceof THREE.Color) {
      xrayScratchBg.copy(xrayOrigBg).lerp(xrayBgDark, smooth * 0.85);
      scene.background.copy(xrayScratchBg);
    }
  };

  const resetInjectionVisuals = () => {
    nozzleUnitGroup.visible = false;
    nozzleUnitGroup.position.set(0, 0, 0);
    injectionFlowGroup.visible = false;
    cavityFillGroup.visible = false;
    moltenOverlay.visible = false;
    flowTip.visible = false;
    matMoltenResin.opacity = 0;
    matMoltenResin.clippingPlanes = [];
    matCavityMeltShader.uniforms.uFill.value = 0;
    matCavityMeltShader.uniforms.uCool.value = 0;
    matCavityMeltShader.uniforms.uOpacity.value = 0;
    matFlowStreamShader.uniforms.uCool.value = 0;
    matFlowStreamShader.uniforms.uOpacity.value = 0.96;
    matHeaterBand.emissiveIntensity = 0.45;
    resetMoldXray();
  };

  /** Drives physical X-ray injection: gradual X-ray fade-in → sprue → stem → L-runner → fan gate → hollow cavity fill → cooling → smooth metallic restore */
  const applyInjectionPhase = (u: number, showNozzle = true, elapsedSec = 0): { labelAr: string; labelEn: string; tempC: number; pressMPa: number } => {
    const p = THREE.MathUtils.clamp(u, 0, 1);
    injectionFlowGroup.visible = p > 0.08 && p < 0.98;
    nozzleUnitGroup.visible = showNozzle;

    // Smooth gradual nozzle seating & pullback
    const seat = stageEase(p, 0.0, 0.13);
    const pull = stageEase(p, 0.88, 1.0);
    nozzleUnitGroup.position.z = ((1 - seat) * 44 + pull * 58) * MM;
    matHeaterBand.emissiveIntensity = 0.55 + 0.45 * Math.sin(elapsedSec * 8.0) + 0.25;

    // Gradual X-ray transparency fade-in (0.02..0.18) -> peak crystal X-ray -> smooth metallic restore (0.84..0.985)
    const xrayIn = stageEase(p, 0.02, 0.18);
    const xrayOut = 1.0 - stageEase(p, 0.84, 0.985);
    const xrayAmount = xrayIn * xrayOut;
    setMoldXray(xrayAmount);

    // Physical multi-stage polymer flow timings (unhurried, crystal-clear inside the transparent mold!)
    const sprueP = stageEase(p, 0.12, 0.27);
    const stemP = stageEase(p, 0.25, 0.36);
    const latP = stageEase(p, 0.34, 0.45);
    const gateP = stageEase(p, 0.42, 0.49);
    const fillP = stageEase(p, 0.46, 0.74);
    const coolP = stageEase(p, 0.70, 0.96);

    // Progressive sprue fill from nozzle seat Z=76 mm downward to parting line Z=0
    sprueFlow.visible = sprueP > 0.01;
    sprueFlow.scale.set(1, 1, Math.max(0.01, sprueP));
    sprueFlow.position.z = (76 - 38 * sprueP) * MM;

    // Cold-slug well & vertical stem from Y=0 to Y=-44 mm
    slugFlow.visible = sprueP > 0.88;
    stemFlow.visible = stemP > 0.01;
    stemFlow.scale.set(1, Math.max(0.01, stemP), 1);
    stemFlow.position.y = (-22 * stemP) * MM;

    // Horizontal lateral L-runner from X=0 to X=-49.2 mm
    latFlow.visible = latP > 0.01;
    latFlow.scale.set(Math.max(0.01, latP), 1, 1);
    latFlow.position.x = (-24.6 * latP) * MM;

    // Fan gate burst into the phone case rim cavity
    gateFlow.visible = gateP > 0.01;
    gateFlow.scale.set(Math.max(0.01, gateP), 1, 1);

    // Single crisp leading melt-front tip moving along the active feed channel
    if (p >= 0.12 && p < 0.49) {
      flowTip.visible = true;
      if (p < 0.27) flowTip.position.set(0, 0, (76 - 76 * sprueP) * MM);
      else if (p < 0.36) flowTip.position.set(0, -44 * stemP * MM, -0.4 * MM);
      else if (p < 0.45) flowTip.position.set(-49.2 * latP * MM, -44 * MM, -0.4 * MM);
      else flowTip.position.set((-49.2 + 10.2 * gateP) * MM, -44 * MM, (1.0 + 3.5 * gateP) * MM);
      const pulse = 0.92 + 0.22 * Math.sin(elapsedSec * 14.0);
      flowTip.scale.setScalar(pulse);
    } else {
      flowTip.visible = false;
    }

    // Update exact-geometry progressive hollow phone case melt-front shader
    cavityFillGroup.visible = fillP > 0.005;
    matCavityMeltShader.uniforms.uFill.value = fillP;
    matCavityMeltShader.uniforms.uCool.value = coolP;
    matCavityMeltShader.uniforms.uTime.value = elapsedSec;
    matCavityMeltShader.uniforms.uOpacity.value = fillP > 0.005 ? Math.min(0.98, fillP * 2.2) * (1.0 - stageEase(coolP, 0.38, 0.92)) : 0.0;

    // Smooth cross-fade into the real solidified molded phone case (no sudden pop!)
    const solidReveal = stageEase(coolP, 0.24, 0.82);
    if (p > 0.02 && p < 0.99) {
      if (!caseCoolingSwapped) {
        caseCoolingSwapped = true;
        caseMeshes.forEach((m) => { m.material = matSolidifyingCase; });
      }
      matSolidifyingCase.opacity = solidReveal * (cadColorMode ? 0.92 : 0.86);
      matSolidifyingCase.color.set(cadColorMode ? '#22d645' : '#e6f2ff');
      caseMeshes.forEach((m) => { m.visible = solidReveal > 0.02; });
    } else {
      restoreCaseMaterials();
    }

    // Update volumetric feed stream shader uniforms
    matFlowStreamShader.uniforms.uCool.value = coolP;
    matFlowStreamShader.uniforms.uTime.value = elapsedSec;
    matFlowStreamShader.uniforms.uOpacity.value = (1.0 - stageEase(p, 0.86, 0.98)) * (1.0 - coolP * 0.35);

    // Racing white-gold melt tracers during active flow & packing
    const maxTracerU = Math.max(sprueP * 0.35, stemP * 0.58, latP * 0.85, gateP * 1.0);
    meltTracers.forEach((tr, i) => {
      const phase = ((elapsedSec * 0.68 + i / meltTracers.length) % 1) * Math.max(0.01, maxTracerU);
      const showTr = p > 0.12 && coolP < 0.72 && maxTracerU > 0.04;
      tr.visible = showTr;
      if (showTr) {
        meltCurve.getPointAt(THREE.MathUtils.clamp(phase, 0, 1), tr.position);
      }
    });

    // Subtle pulsing cooling water channels as heat extracts
    matCoolingGlow.emissiveIntensity = 0.30 + xrayAmount * 0.55 + coolP * (0.85 + Math.abs(Math.sin(elapsedSec * 8.0)) * 1.9);

    const tempC = Math.round(280 - coolP * 225);
    const pressMPa = p < 0.46 ? 140 : p < 0.74 ? 128 : Math.round(105 * (1 - (p - 0.74) / 0.26));
    if (p < 0.46) {
      return {
        labelAr: `حقن البلاستيك (${tempC}°C · ${pressMPa} MPa) — الفوهة → المجرى → البوابة`,
        labelEn: `Molten Injection (${tempC}°C · ${pressMPa} MPa) — Sprue → Runner → Gate`,
        tempC,
        pressMPa,
      };
    }
    if (p < 0.74) {
      return {
        labelAr: `ملء التجويف (${tempC}°C · ${pressMPa} MPa) — تشكيل الغلاف تدريجيًا`,
        labelEn: `Cavity Fill (${tempC}°C · ${pressMPa} MPa) — Progressive Part Formation`,
        tempC,
        pressMPa,
      };
    }
    return {
      labelAr: `التبريد والتصلّب (${tempC}°C · ${pressMPa} MPa) — استعادة المظهر المعدني`,
      labelEn: `Cooling & Solidification (${tempC}°C · ${pressMPa} MPa) — Restoring Steel View`,
      tempC,
      pressMPa,
    };
  };

  // --- Shared SolidWorks Section Cut Plane & CAD Edges ---
  type SectionAxis = 'off' | 'x' | 'y' | 'z';
  let sectionAxis: SectionAxis = 'off';
  let sectionOffset = 0;
  const sectionPlane = new THREE.Plane(new THREE.Vector3(-1, 0, 0), 0);
  const solidMaterials: THREE.Material[] = [];
  moldRoot.traverse((obj) => {
    if (obj instanceof THREE.Mesh) {
      const m = obj.material;
      if (Array.isArray(m)) m.forEach((mm) => { if (!solidMaterials.includes(mm)) solidMaterials.push(mm); });
      else if (m && !solidMaterials.includes(m)) solidMaterials.push(m);
    }
  });
  if (!solidMaterials.includes(matCadCaseGreen)) solidMaterials.push(matCadCaseGreen);
  const cadEdgesMat = new THREE.LineBasicMaterial({ color: '#6fd3ff', transparent: true, opacity: 0.72 });
  const cadEdgeLines: THREE.LineSegments[] = [];
  const buildCadEdges = () => {
    if (cadEdgeLines.length > 0) return;
    moldRoot.traverse((obj) => {
      if (
        obj instanceof THREE.Mesh &&
        obj.geometry &&
        !obj.userData.isDecal &&
        obj.material !== matMoltenResin &&
        obj.material !== matPortIn &&
        obj.material !== matPortOut
      ) {
        const edge = new THREE.LineSegments(new THREE.EdgesGeometry(obj.geometry, 26), cadEdgesMat);
        edge.raycast = () => {};
        obj.add(edge);
        cadEdgeLines.push(edge);
      }
    });
  };
  let cadMode = false;
  const applySectionPlane = () => {
    if (sectionAxis === 'off') {
      solidMaterials.forEach((m) => {
        m.clippingPlanes = [];
        m.needsUpdate = true;
      });
      cadEdgesMat.clippingPlanes = [];
      cadEdgesMat.needsUpdate = true;
      return;
    }
    if (sectionAxis === 'x') sectionPlane.set(new THREE.Vector3(-1, 0, 0), sectionOffset * 3.0);
    else if (sectionAxis === 'y') sectionPlane.set(new THREE.Vector3(0, -1, 0), sectionOffset * 3.0);
    else sectionPlane.set(new THREE.Vector3(0, 0, -1), sectionOffset * 3.6 - 0.6);
    solidMaterials.forEach((m) => {
      m.clippingPlanes = [sectionPlane];
      m.needsUpdate = true;
    });
    cadEdgesMat.clippingPlanes = [sectionPlane];
    cadEdgesMat.needsUpdate = true;
  };
  const setCadMode = (enabled: boolean) => {
    cadMode = enabled;
    if (enabled) buildCadEdges();
    cadEdgeLines.forEach((l) => { l.visible = enabled; });
    cadGrid.visible = enabled;
    scene.background = enabled ? new THREE.Color('#0c1724') : new THREE.Color('#181f2a');
  };

  // --- BOM Part Spec Map (True ISO/LKM Tolerances, Hardness, Fit Class & CNC: ABDELKADER BAHRI) ---
  const PART_SPECS: { group: THREE.Object3D; ar: string; en: string; mat: string; spec: string }[] = [
    { group: frontBoltsGroup, ar: 'مسامير اللوح الأمامي الغاطسة (CBORE)', en: 'A-Side Recessed M12 SHCS', mat: 'SCM435 Grade 12.9', spec: '4× M12×35 · Ø21×13 CBORE · 0.5 mm Sub-Flush · 1.76×D' },
    { group: locatingRingGroup, ar: 'حلقة التمركز وفوهة الحقن الكاملة', en: 'Locating Ring & Sprue Bushing', mat: 'H13 (HRC 48–52)', spec: 'Ø96×11 + 2×M8×20 Recessed (CBORE) · Z=76→0' },
    { group: topClampGroup, ar: 'لوح التثبيت الأمامي (CLAMP-A)', en: 'Top Clamping Plate', mat: 'S50C / P20 (HB 280)', spec: '264×270×25.4 · 4×Ø21 CBORE + 2×M8 · ABDELKADER BAHRI' },
    { group: guideBushingsGroup, ar: 'جلب التوجيه الأربعة', en: 'Flanged Guide Bushings', mat: 'SUJ2 (HRC 58–62) + Bronze', spec: '4× Ø20.04 H7 · 0.08 mm Slide Fit' },
    { group: sliderTopGroup, ar: 'المنزلق العلوي والإسفين الذهبي (S-1)', en: 'Top Cam Slider (S-1 Wedge)', mat: 'SKD61 (HRC 50–52)', spec: '20° Horn Pin · 2×M6 Recessed · S-1 · ABDELKADER BAHRI' },
    { group: sliderRightGroup, ar: 'المنزلق الجانبي الأيمن', en: 'Right Side Slider', mat: 'SKD61 + Bronze Gib', spec: '20° Cam Pin · Heel Block · SLD-R · ABDELKADER BAHRI' },
    { group: sliderLeftGroup, ar: 'المنزلق الجانبي الأيسر', en: 'Left Side Slider', mat: 'SKD61 + Bronze Gib', spec: '20° Cam Pin · Heel Block · SLD-L · ABDELKADER BAHRI' },
    { group: coolingFittingsGroup, ar: 'وصلات تبريد التجويف (A)', en: 'A-Side Cooling Plugs', mat: 'Anodized Brass + NBR', spec: '4× Hex NPT · Cross-Drilled Circuit' },
    { group: coolingFittingsB, ar: 'وصلات تبريد القلب (B)', en: 'B-Side Cooling Plugs', mat: 'Anodized Brass + NBR', spec: '4× Hex NPT · Cross-Drilled Circuit' },
    { group: cavityPlateGroup, ar: 'لوح التجويف المصقول (A)', en: 'A-Side Cavity Plate', mat: 'NAK80 (HRC 40) / SPI A-1', spec: 'CAV-A · Heel Blocks · Horn Pins · ABDELKADER BAHRI' },
    { group: moldedCaseGroup, ar: 'غلاف الهاتف المصبوب', en: 'Molded Phone Case', mat: 'Optical PC + TPU', spec: '78×162×11.2 · 1.8 mm ±0.05 Wall · MADE IN TUNISIA' },
    { group: guidePillarsGroup, ar: 'أعمدة التوجيه الأربعة', en: 'Guide Pillars', mat: 'SUJ2 (HRC 58–62)', spec: '4× Ø19.96 g6 × 84 mm · H7/g6 Fit' },
    { group: wearPadsGroup, ar: 'وسادات الإرجاع الصفراء', en: 'Corner Return Wear Pads', mat: 'Hardened Tool Steel', spec: '4× Ø18×2.8 mm · Flush on CORE-B' },
    { group: yellowSpringsGroup, ar: 'النوابض الحلزونية الزرقاء', en: 'Blue Helical Return Springs', mat: 'SWF Spring Steel', spec: 'Free 28.5 mm → Min 6.5 mm · 22 mm Stroke' },
    { group: corePlateGroup, ar: 'لوح القلب الداخلي المثقّب (B)', en: 'B-Side Core Plate', mat: 'NAK80 (HRC 40) + Green Sleeves', spec: '20 Drilled/Tapped Bores · CORE-B · ABDELKADER BAHRI' },
    { group: supportPlateGroup, ar: 'لوح الدعم وعمود الارتكاز البرونزي', en: 'Support Plate & Pillar', mat: 'P20 + CuSn12 Bronze', spec: '20 Drilled Bores · Ø23×60.7 Pillar · ABDELKADER BAHRI' },
    { group: risersGroup, ar: 'كتل التباعد (حجرة الدفع)', en: 'Spacer Risers', mat: 'S50C Mold Steel', spec: '44×270×59.7 · M12 Tie-Bolt Bores · ABDELKADER BAHRI' },
    { group: ejectorPinsGroup, ar: 'إبر الدفع والإرجاع المدرّجة', en: 'Stepped Ejector & Return Pins', mat: 'SKD61 Nitrided (HV 950)', spec: '8× Ø4.2/Ø8 (L=119.4) + 4× Ø11/Ø16 (L=110)' },
    { group: ejectorBoxGroup, ar: 'لوحا الدفع والتثبيت + أزرار التوقف', en: 'Ejector Plates & Stop Buttons', mat: 'S50C Mold Steel', spec: 'Ø26 Pillar Bore · 4×M8 CBORE Sub-Flush · 22 mm Stroke' },
    { group: rearClampGroup, ar: 'لوح التثبيت الخلفي (فتحة KO)', en: 'Bottom Clamping Plate', mat: 'S50C / P20', spec: 'KO Ø30 mm · 4×Ø21 CBORE @ ±88 · ABDELKADER BAHRI' },
    { group: rearBoltsGroup, ar: 'مسامير الربط الغاطسة (M12×118)', en: 'B-Side Recessed M12 Tie-Bolts', mat: 'SCM435 Grade 12.9', spec: '4× M12×118 · Ø21×13 CBORE · 0.5 mm Sub-Flush · 1.81×D' },
  ];

  // --- Professional Engineering Presentation Header & Footer (ABDELKADER BAHRI) ---
  const hdr = document.createElement('div');
  hdr.className = 'cm01-header';
  const hdrLeft = document.createElement('div');
  hdrLeft.className = 'cm01-hdr-left';
  const hdrTitle = document.createElement('div');
  hdrTitle.className = 'cm01-hdr-title';
  hdrTitle.textContent = 'CM-01  |  Cell Phone Case Plastic Injection Mold Design';
  const hdrSub = document.createElement('div');
  hdrSub.className = 'cm01-hdr-sub';
  hdrSub.textContent = '2-Plate Side-Slider LKM/HASCO Mold  •  MADE IN TUNISIA';
  hdrLeft.append(hdrTitle, hdrSub);
  const hdrSig = document.createElement('div');
  hdrSig.className = 'cm01-hdr-sig';
  hdrSig.textContent = 'ABDELKADER BAHRI';
  hdr.append(hdrLeft, hdrSig);
  root.appendChild(hdr);

  const footer = document.createElement('div');
  footer.className = 'cm01-footer';
  footer.innerHTML = '<span>TOOLING &amp; MOLDING ENGINEERING</span><span>ABDELKADER BAHRI  •  MADE IN TUNISIA  •  LKM / HASCO STD</span>';
  root.appendChild(footer);

  // --- Minimal Clean Controls ---
  const topBar = document.createElement('div');
  topBar.className = 'cm01-top';
  const brand = document.createElement('div');
  brand.className = 'cm01-brand';
  const titleEl = document.createElement('div');
  titleEl.className = 'cm01-title';
  titleEl.textContent = 'CM-01';
  const subEl = document.createElement('div');
  subEl.className = 'cm01-sub';
  brand.append(titleEl, subEl);

  const rightBar = document.createElement('div');
  rightBar.className = 'cm01-right';
  const mkBtn = (label: string, onClick: () => void, accent?: string) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm01-btn';
    b.textContent = label;
    if (accent) {
      b.style.borderColor = accent;
      b.style.color = accent;
    }
    b.onclick = onClick;
    return b;
  };
  let cadColorMode = true;
  const applyCadColorMode = (on: boolean) => {
    resetMoldXray();
    cadColorMode = on;
    if (on) {
      // Exact Upmold SolidWorks color-coded CAD engineering visualization
      matAPlate.color.set('#38d1c8');
      matAPlate.metalness = 0.16;
      matAPlate.roughness = 0.22;
      matAPlate.opacity = 0.56;
      matAPlate.depthWrite = false;
      matBPlate.color.set('#f0829e');
      matBPlate.metalness = 0.16;
      matBPlate.roughness = 0.24;
      matBPlate.opacity = 0.62;
      matBPlate.depthWrite = false;
      matEjectPlate.color.set('#7cd7f8');
      matEjectPlate.metalness = 0.14;
      matEjectPlate.roughness = 0.26;
      matEjectPlate.opacity = 0.58;
      matEjectPlate.depthWrite = false;
      matLocRing.color.set('#14cc2c');
      matLocRing.metalness = 0.22;
      matGuideShaft.color.set('#3b46c4');
      matGuideShaft.metalness = 0.45;
      matBoltCap.color.set('#2843c4');
      matBoltCap.metalness = 0.35;
      caseMeshes.forEach((m) => { m.material = matCadCaseGreen; });
    } else {
      // Realistic Factory Tool Steel & Crystal-Clear PC/TPU Mode
      matAPlate.color.set('#a5b0bf');
      matAPlate.metalness = 0.92;
      matAPlate.roughness = 0.28;
      matAPlate.opacity = 1.0;
      matAPlate.depthWrite = true;
      matBPlate.color.set('#a5b0bf');
      matBPlate.metalness = 0.92;
      matBPlate.roughness = 0.28;
      matBPlate.opacity = 1.0;
      matBPlate.depthWrite = true;
      matEjectPlate.color.set('#788290');
      matEjectPlate.metalness = 0.88;
      matEjectPlate.roughness = 0.30;
      matEjectPlate.opacity = 1.0;
      matEjectPlate.depthWrite = true;
      matLocRing.color.set('#2b323d');
      matLocRing.metalness = 0.82;
      matGuideShaft.color.set('#f5f8fc');
      matGuideShaft.metalness = 0.98;
      matBoltCap.color.set('#2b323d');
      matBoltCap.metalness = 0.82;
      caseMeshes.forEach((m) => { m.material = matClearCase; });
    }
    matAPlate.needsUpdate = true;
    matBPlate.needsUpdate = true;
    matEjectPlate.needsUpdate = true;
    cadColorBtn.classList.toggle('active', on);
  };

  let pressVisible = false;
  const cadColorBtn = mkBtn('', () => {
    applyCadColorMode(!cadColorMode);
    syncLanguage();
  }, '#38d1c8');
  const pressBtn = mkBtn('', () => {
    pressVisible = !pressVisible;
    pressGroup.visible = pressVisible;
    workbenchGroup.visible = !pressVisible && !cadMode;
    pressBtn.classList.toggle('active', pressVisible);
  });
  const swAm03 = mkBtn('AM-03', () => options?.onSwitchModel?.('am03', lang), '#10d06c');
  const swAm01 = mkBtn('AM-01', () => options?.onSwitchModel?.('am01', lang), '#FF9233');
  let autoRotate = false;
  const rotBtn = mkBtn('', () => {
    autoRotate = !autoRotate;
    controls.autoRotate = autoRotate;
    controls.autoRotateSpeed = 0.85;
    rotBtn.classList.toggle('active', autoRotate);
  });
  const langBtn = mkBtn('', () => {
    lang = lang === 'ar' ? 'en' : 'ar';
    root.dir = lang === 'ar' ? 'rtl' : 'ltr';
    syncLanguage();
  });
  rightBar.append(cadColorBtn, pressBtn, swAm03, swAm01, rotBtn, langBtn);
  topBar.append(brand, rightBar);
  root.appendChild(topBar);

  const bottom = document.createElement('div');
  bottom.className = 'cm01-bottom';

  // Stage Status Progress Strip
  const statusRow = document.createElement('div');
  statusRow.className = 'cm01-row';
  const stageBar = document.createElement('div');
  stageBar.className = 'cm01-stagebar';
  const stageText = document.createElement('span');
  const progWrap = document.createElement('div');
  progWrap.className = 'cm01-prog';
  const progFill = document.createElement('div');
  progWrap.appendChild(progFill);
  stageBar.append(stageText, progWrap);
  statusRow.appendChild(stageBar);

  // 6 Video Factory Stage Selector Buttons + Auto-Play Full Simulation
  const stageRow = document.createElement('div');
  stageRow.className = 'cm01-row';
  const stageBtns = new Map<StageId, HTMLButtonElement>();
  let activeStage: StageId = 0;
  let stageElapsed = 0;
  let autoPlaySequence = false;
  let currentExplode = 0;
  let targetExplode = 0;

  const setMoldHalvesVisible = (v: boolean) => {
    frontBoltsGroup.visible = v;
    locatingRingGroup.visible = v;
    topClampGroup.visible = v;
    guideBushingsGroup.visible = v;
    cavityPlateGroup.visible = v;
    sliderTopGroup.visible = v;
    sliderRightGroup.visible = v;
    sliderLeftGroup.visible = v;
    coolingFittingsGroup.visible = v;
    bSideMaster.visible = v;
  };

  const resetTransforms = () => {
    setMoldHalvesVisible(true);
    moldRoot.position.set(0, 0, 0);
    moldRoot.rotation.set(0, 0, 0);
    frontBoltsGroup.position.set(0, 0, 0);
    for (const b of frontBoltMeshes) b.rotation.z = 0;
    locatingRingGroup.position.set(0, 0, 0);
    topClampGroup.position.set(0, 0, 0);
    guideBushingsGroup.position.set(0, 0, 0);
    cavityPlateGroup.position.set(0, 0, 0);
    sliderTopGroup.position.set(0, 0, 0);
    sliderRightGroup.position.set(0, 0, 0);
    sliderLeftGroup.position.set(0, 0, 0);
    moldedCaseGroup.position.set(0, 0, 0);
    moldedCaseGroup.rotation.set(0, 0, 0);
    moldedCaseGroup.visible = true;
    bSideMaster.position.set(0, 0, 0);
    guidePillarsGroup.position.set(0, 0, 0);
    wearPadsGroup.position.set(0, 0, 0);
    yellowSpringsGroup.position.set(0, 0, 0);
    blueCoilSprings.forEach((coil) => {
      coil.scale.z = 1.0;
      coil.position.z = -81.35 * MM;
    });
    supportPlateGroup.position.set(0, 0, 0);
    risersGroup.position.set(0, 0, 0);
    ejectorBoxGroup.position.set(0, 0, 0);
    rearClampGroup.position.set(0, 0, 0);
    rearBoltsGroup.position.set(0, 0, 0);
    for (const b of rearBoltMeshes) b.rotation.z = 0;
    coolingFittingsGroup.position.set(0, 0, 0);
    coolingFittingsGroup.children.forEach((child) => {
      const side = child.position.x >= 0 ? 1 : -1;
      child.position.x = side * (PLATE_W * 0.5 + 2.5) * MM;
    });
    coolingFittingsB.children.forEach((child) => {
      const side = child.position.x >= 0 ? 1 : -1;
      child.position.x = side * (PLATE_W * 0.5 + 2.5) * MM;
    });
    movingPlaten.position.z = -3.514;
    craneHookGroup.position.set(0, 0, 0);
    blueClamps.forEach((cg, idx) => { cg.position.set(clampSpecs[idx].x, clampSpecs[idx].y, clampSpecs[idx].z); });
    resetInjectionVisuals();
    matCoolingGlow.emissiveIntensity = 0.18;
  };

  const enterStage = (s: StageId, autoChain: boolean) => {
    activeStage = s;
    stageElapsed = 0;
    autoPlaySequence = autoChain;
    targetExplode = 0;
    currentExplode = 0;
    expSlider.value = '0';
    expVal.textContent = '0%';
    resetTransforms();
    stageBtns.forEach((btn, id) => btn.classList.toggle('active', id === s));
    autoBtn.classList.toggle('active', autoPlaySequence);
    syncStageUI();
    // Smooth cinematic camera glide for every exact reference video shot!
    if (s === 1) moveCamera([1.85, 0.45, -5.6], [-0.45, 0.05, 0.15], 0.95);
    else if (s === 2) moveCamera([5.2, 1.8, -5.4], [-1.0, 0.0, -0.4], 0.95);
    else if (s === 3) moveCamera([9.2, 3.3, 6.8], [0.0, 0.4, -0.6], 1.1);
    else if (s === 4) moveCamera([6.6, 1.6, 3.8], [0.0, 0.05, -0.4], 1.0);
    else if (s === 5) moveCamera([7.4, 1.9, 3.6], [0.0, 0.1, -1.8], 1.05);
    else if (s === 6) moveCamera([1.9, 0.45, 4.9], [0.0, 0.0, 0.0], 0.95);
  };

  let cadCycleActive = true;
  let cadCycleTime = 0;

  const cadCycleBtn = mkBtn('', () => {
    cadCycleActive = !cadCycleActive;
    if (cadCycleActive) {
      activeStage = 0;
      autoPlaySequence = false;
      cadCycleTime = 0;
      pressVisible = false;
      pressGroup.visible = false;
      workbenchGroup.visible = false;
      pressBtn.classList.remove('active');
      autoBtn.classList.remove('active');
      stageBtns.forEach((b) => b.classList.remove('active'));
      resetTransforms();
      moveCamera([8.6, 4.1, 7.6], [0.0, -0.1, -1.5], 0.85);
    }
    cadCycleBtn.classList.toggle('active', cadCycleActive);
    syncStageUI();
  }, '#38d1c8');
  stageRow.appendChild(cadCycleBtn);

  const autoBtn = mkBtn('', () => {
    cadCycleActive = false;
    cadCycleBtn.classList.remove('active');
    if (autoPlaySequence) {
      autoPlaySequence = false;
      activeStage = 0;
      autoBtn.classList.remove('active');
      stageBtns.forEach((b) => b.classList.remove('active'));
      syncStageUI();
    } else {
      enterStage(1, true);
    }
  }, '#4da3ff');
  stageRow.appendChild(autoBtn);

  ([1, 2, 3, 4, 5, 6] as StageId[]).forEach((sid) => {
    const b = mkBtn(STAGE_META[sid][lang === 'ar' ? 'shortAr' : 'shortEn'], () => {
      stopPromo();
      cadCycleActive = false;
      cadCycleBtn.classList.remove('active');
      enterStage(sid, false);
    });
    stageBtns.set(sid, b);
    stageRow.appendChild(b);
  });

  // =========================================================================
  // WATCH-PARITY CM-01 CINEMATIC DIRECTOR STUDIO (46s • 8 Chapters • AR/EN/FR/OFF)
  // Full Video Settings: 720p/1080p/4K • 16:9/9:16 • 30/60 FPS • Score • Voice • MP4/WebM
  // =========================================================================
  type LabelLang = 'ar' | 'en' | 'fr' | 'off';
  type MoldExportRes = '720p' | '1080p' | '4k';
  const PROMO_DURATION = 66.0;

  interface MoldChapterDef {
    id: string;
    index: string;
    startSec: number;
    endSec: number;
    lensLabel: string;
    title: { ar: string; en: string; fr: string };
    narration: { ar: string; en: string; fr: string };
  }
  const MOLD_CHAPTERS: MoldChapterDef[] = [
    { id: 'hero', index: '01', startSec: 0.0, endSec: 4.0, lensLabel: '35mm', title: { ar: 'العرض الافتتاحي', en: 'Opening', fr: 'Ouverture' }, narration: { ar: 'قالب الحقن الدقيق CM-01 من تصميم عبد القادر بحري — صناعة تونسية.', en: 'CM-01 precision injection mold designed by Abdelkader Bahri, made in Tunisia.', fr: 'Moule d’injection de précision CM-01 conçu par Abdelkader Bahri, fabriqué en Tunisie.' } },
    { id: 'disassembly', index: '02', startSec: 4.0, endSec: 30.0, lensLabel: 'MACRO TRACK', title: { ar: 'التفكيك الداخلي', en: 'Disassembly', fr: 'Démontage' }, narration: { ar: 'رحلة سينمائية داخل القالب أثناء تفكيكه لكشف كل قطعة ميكانيكية بالتفصيل.', en: 'Traveling inside the mold as it separates to reveal each mechanical component in detail.', fr: 'Voyage cinématographique à l’intérieur du moule pour révéler chaque composant en détail.' } },
    { id: 'assembly', index: '03', startSec: 30.0, endSec: 36.0, lensLabel: '45mm', title: { ar: 'التجميع', en: 'Assembly', fr: 'Assemblage' }, narration: { ar: 'إعادة التجميع المحوري على أعمدة التوجيه بدقة H7/g6 بدون أي فجوات.', en: 'Coaxial reassembly on SUJ2 guide pillars with zero-gap H7/g6 alignment.', fr: 'Réassemblage coaxial sur colonnes de guidage avec alignement H7/g6 sans jeu.' } },
    { id: 'mount', index: '04', startSec: 36.0, endSec: 41.0, lensLabel: '35mm', title: { ar: 'التثبيت في المكبس', en: 'Press Mount', fr: 'Montage presse' }, narration: { ar: 'تثبيت القالب المغلق مستويًا على ألواح الماكينة بفضل المسامير الغاطسة.', en: 'Clamping the closed mold flat against both machine platens with sub-flush bolts.', fr: 'Fixation du moule fermé à plat sur les plateaux presse avec vis noyées.' } },
    { id: 'injection', index: '05', startSec: 41.0, endSec: 55.5, lensLabel: 'X-RAY FLOW', title: { ar: 'الحقن الشفاف X-Ray', en: 'X-Ray Injection', fr: 'Injection X-Ray' }, narration: { ar: 'يتحوّل القالب تدريجيًا إلى شفافية أشعة إكس لمتابعة تدفق البلاستيك المنصهر من الفوهة والمجرى حتى امتلاء التجويف بالكامل ثم عودة المظهر المعدني.', en: 'The mold turns gradually transparent to reveal molten plastic flowing through the sprue, L-runner, and gate until the full case fills and cools, then restores its steel finish.', fr: 'Le moule devient progressivement transparent pour révéler le plastique fondu dans la carotte, le canal en L et le seuil jusqu’au remplissage complet avant de retrouver son aspect métallique.' } },
    { id: 'ejection', index: '06', startSec: 55.5, endSec: 59.5, lensLabel: '50mm', title: { ar: 'الفتح والدفع', en: 'Ejection', fr: 'Éjection' }, narration: { ar: 'فتح القالب وسحب المنزلقات بزاوية 20 درجة ثم دفع الغلاف بشوط 22 ملم.', en: 'Mold opens, 20-degree sliders retract, and ejector pins release the case.', fr: 'Ouverture du moule, retrait des glissières à 20 degrés et éjection de 22 millimètres.' } },
    { id: 'qc', index: '07', startSec: 59.5, endSec: 63.0, lensLabel: '85mm MACRO', title: { ar: 'فحص الغلاف', en: 'Finished Case', fr: 'Pièce finie' }, narration: { ar: 'فحص الجودة البصري لغلاف الهاتف الشفاف بسماكة 1.8 ملم.', en: 'Optical quality inspection of the finished 1.8 mm crystal-clear phone case.', fr: 'Contrôle qualité optique de la coque transparente finie de 1,8 millimètre.' } },
    { id: 'signature', index: '08', startSec: 63.0, endSec: 66.0, lensLabel: '50mm', title: { ar: 'التوقيع', en: 'Signature', fr: 'Signature' }, narration: { ar: 'عبد القادر بحري — صناعة تونسية.', en: 'Abdelkader Bahri — Made in Tunisia.', fr: 'Abdelkader Bahri — Fabriqué en Tunisie.' } },
  ];

  const getMoldChapterAt = (sec: number): MoldChapterDef => {
    const t = THREE.MathUtils.clamp(sec, 0, PROMO_DURATION);
    for (let i = MOLD_CHAPTERS.length - 1; i >= 0; i--) {
      if (t >= MOLD_CHAPTERS[i].startSec) return MOLD_CHAPTERS[i];
    }
    return MOLD_CHAPTERS[0];
  };

  const getMoldExportDims = (res: MoldExportRes, asp: ExportAspect): { width: number; height: number } => {
    if (asp === '9:16') {
      if (res === '4k') return { width: 2160, height: 3840 };
      if (res === '1080p') return { width: 1080, height: 1920 };
      return { width: 720, height: 1280 };
    }
    if (res === '4k') return { width: 3840, height: 2160 };
    if (res === '1080p') return { width: 1920, height: 1080 };
    return { width: 1280, height: 720 };
  };

  // Pre-generated subtle film grain tile (zero per-frame noise overhead!)
  const grainCanvas = document.createElement('canvas');
  grainCanvas.width = 128;
  grainCanvas.height = 128;
  const grainCtx = grainCanvas.getContext('2d');
  if (grainCtx) {
    const img = grainCtx.createImageData(128, 128);
    for (let i = 0; i < img.data.length; i += 4) {
      const v = 120 + Math.floor((Math.random() - 0.5) * 44);
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 14;
    }
    grainCtx.putImageData(img, 0, 0);
  }

  // Director state
  let promoActive = false;
  let promoPlaying = true;
  let promoTime = 0;
  let labelLang: LabelLang = lang === 'ar' ? 'ar' : 'en';
  let exportRes: MoldExportRes = '1080p';
  let exportAspect: ExportAspect = '16:9';
  let exportFps: ExportFps = 30;
  let includeMusic = true;
  let includeVoice = false;
  let showSettingsDrawer = false;
  let isExporting = false;
  let exportAbort: AbortController | null = null;
  let exportDownloadUrl: string | null = null;
  let lastSpokenChapterId = '';
  let cinemaAudio: CinematicAudio | null = null;
  let savedCanvasW = 1280;
  let savedCanvasH = 720;
  let savedFov = 36;
  let savedAspect = 16 / 9;

  const promoBtn = document.createElement('button');
  promoBtn.type = 'button';
  promoBtn.className = 'cm01-btn cm01-btn-promo';
  promoBtn.onclick = () => {
    if (promoActive) stopPromo();
    else startPromo(false);
  };

  const recBtn = document.createElement('button');
  recBtn.type = 'button';
  recBtn.className = 'cm01-btn cm01-btn-rec';
  recBtn.onclick = () => {
    startPromo(true);
  };
  stageRow.append(promoBtn, recBtn);

  // Fullscreen Cinema Studio Shell (watch-parity layout)
  const cinemaEl = document.createElement('div');
  cinemaEl.className = 'cm01-cinema';

  const cineTop = document.createElement('div');
  cineTop.className = 'cm01-cine-bar cm01-cine-top';
  const cineBadge = document.createElement('div');
  cineBadge.className = 'cm01-cine-badge';
  const recDot = document.createElement('span');
  recDot.className = 'cm01-rec-dot';
  const cineBadgeText = document.createElement('span');
  cineBadgeText.textContent = 'CM-01  •  CINEMATIC DIRECTOR';
  cineBadge.append(recDot, cineBadgeText);
  const cineTopRight = document.createElement('div');
  cineTopRight.className = 'cm01-cine-grp';
  const cineLensHud = document.createElement('span');
  cineLensHud.className = 'cm01-cine-lens';
  const cineTopTime = document.createElement('span');
  cineTopTime.className = 'cm01-cine-time';
  cineTopTime.textContent = '00:00 / 01:06';
  const cineExitBtn = mkBtn(lang === 'ar' ? '✕ إغلاق' : '✕ Exit', () => stopPromo());
  cineTopRight.append(cineLensHud, cineTopTime, cineExitBtn);
  cineTop.append(cineBadge, cineTopRight);

  const cineViewport = document.createElement('div');
  cineViewport.className = 'cm01-cine-viewport';
  const cinePreviewCanvas = document.createElement('canvas');
  cinePreviewCanvas.className = 'cm01-cine-preview';
  cinePreviewCanvas.width = 1280;
  cinePreviewCanvas.height = 720;
  const cinePreviewCtx = cinePreviewCanvas.getContext('2d');
  cineViewport.appendChild(cinePreviewCanvas);

  // Export Progress Card
  const cineProgCard = document.createElement('div');
  cineProgCard.className = 'cm01-cine-progress-card';
  const cineProgHead = document.createElement('div');
  cineProgHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;font-size:11.5px;color:#f1f5f9;gap:10px';
  const cineProgLabel = document.createElement('span');
  const cineProgPct = document.createElement('span');
  cineProgPct.className = 'cm01-cine-time';
  cineProgHead.append(cineProgLabel, cineProgPct);
  const cineProgTrack = document.createElement('div');
  cineProgTrack.className = 'cm01-cine-prog-track';
  const cineProgFill = document.createElement('div');
  cineProgFill.className = 'cm01-cine-prog-fill';
  cineProgTrack.appendChild(cineProgFill);
  const cineProgCancel = mkBtn(lang === 'ar' ? 'إلغاء المعالجة' : 'Cancel Export', () => {
    exportAbort?.abort();
  });
  cineProgCancel.style.alignSelf = 'flex-start';
  cineProgCard.append(cineProgHead, cineProgTrack, cineProgCancel);
  cineViewport.appendChild(cineProgCard);

  // Bottom Studio Console (Settings Drawer + Scrubber + Chapters + Transport)
  const cineBot = document.createElement('div');
  cineBot.className = 'cm01-cine-bar cm01-cine-bot';

  // Export Settings Drawer (mirrors Watch CinematicDirectorModal!)
  const cineDrawer = document.createElement('div');
  cineDrawer.className = 'cm01-cine-drawer';
  const drawerRow1 = document.createElement('div');
  drawerRow1.style.cssText = 'display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px';
  const drawerLeft = document.createElement('div');
  drawerLeft.className = 'cm01-cine-grp';

  const makeSeg = <T extends string | number>(items: { val: T; label: string }[], current: () => T, onPick: (v: T) => void, cyan = false) => {
    const wrap = document.createElement('div');
    wrap.className = cyan ? 'cm01-cine-seg cyan' : 'cm01-cine-seg';
    const btns = new Map<T, HTMLButtonElement>();
    items.forEach(({ val, label }) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.textContent = label;
      b.onclick = () => {
        onPick(val);
        syncDrawerButtons();
      };
      btns.set(val, b);
      wrap.appendChild(b);
    });
    return { wrap, sync: () => btns.forEach((b, v) => b.classList.toggle('active', v === current())) };
  };

  const resSeg = makeSeg<MoldExportRes>(
    [{ val: '720p', label: '720p HD' }, { val: '1080p', label: '1080p FHD' }, { val: '4k', label: '4K UHD' }],
    () => exportRes,
    (v) => { exportRes = v; clearReadyDownload(); }
  );
  const aspSeg = makeSeg<ExportAspect>(
    [{ val: '16:9', label: '16:9 YouTube' }, { val: '9:16', label: '9:16 Reels' }],
    () => exportAspect,
    (v) => { exportAspect = v; updatePreviewViewportSize(); clearReadyDownload(); }
  );
  const fpsSeg = makeSeg<ExportFps>(
    [{ val: 30, label: '30 FPS' }, { val: 60, label: '60 FPS' }],
    () => exportFps,
    (v) => { exportFps = v; clearReadyDownload(); }
  );
  const langSegDrawer = makeSeg<LabelLang>(
    [{ val: 'ar', label: 'عربي' }, { val: 'en', label: 'EN' }, { val: 'fr', label: 'FR' }, { val: 'off', label: 'OFF' }],
    () => labelLang,
    (v) => { labelLang = v; lastSpokenChapterId = ''; syncDirectorUI(); clearReadyDownload(); },
    true
  );
  drawerLeft.append(resSeg.wrap, aspSeg.wrap, fpsSeg.wrap, langSegDrawer.wrap);

  const drawerRight = document.createElement('div');
  drawerRight.className = 'cm01-cine-grp';
  const formatBadge = document.createElement('span');
  formatBadge.className = 'cm01-cine-lens';
  const supportsWebCodecsMp4 = () => typeof VideoEncoder !== 'undefined' && typeof VideoFrame !== 'undefined';
  formatBadge.textContent = supportsWebCodecsMp4() ? 'MP4 (H.264)' : 'WebM (VP9)';
  const startExportBtn = document.createElement('button');
  startExportBtn.type = 'button';
  startExportBtn.className = 'cm01-cine-export-btn';
  startExportBtn.onclick = () => { void runSmoothMoldExport(); };
  const downloadLink = document.createElement('a');
  downloadLink.className = 'cm01-cine-export-btn';
  downloadLink.style.display = 'none';
  drawerRight.append(formatBadge, startExportBtn, downloadLink);
  drawerRow1.append(drawerLeft, drawerRight);

  const drawerNote = document.createElement('div');
  drawerNote.style.cssText = 'display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;font-size:10.5px;color:#8d96a6';
  const drawerNoteText = document.createElement('span');
  const drawerStatus = document.createElement('span');
  drawerStatus.style.color = '#e5c690';
  drawerNote.append(drawerNoteText, drawerStatus);
  cineDrawer.append(drawerRow1, drawerNote);

  const syncDrawerButtons = () => {
    resSeg.sync();
    aspSeg.sync();
    fpsSeg.sync();
    langSegDrawer.sync();
    langSegBar.sync();
  };

  // Timeline Scrubber + 8 Clickable Chapter Buttons
  const cineScrub = document.createElement('div');
  cineScrub.className = 'cm01-cine-scrubber';
  const cineScrubFill = document.createElement('div');
  cineScrub.appendChild(cineScrubFill);
  cineScrub.onclick = (e) => {
    if (isExporting) return;
    const rect = cineScrub.getBoundingClientRect();
    const frac = THREE.MathUtils.clamp((e.clientX - rect.left) / Math.max(1, rect.width), 0, 1);
    promoTime = frac * PROMO_DURATION;
    lastSpokenChapterId = '';
  };

  const chapterRow = document.createElement('div');
  chapterRow.className = 'cm01-cine-chapters';
  const chapterBtns = new Map<string, HTMLButtonElement>();
  MOLD_CHAPTERS.forEach((ch) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'cm01-cine-chap';
    b.onclick = () => {
      if (isExporting) return;
      promoTime = ch.startSec + 0.01;
      lastSpokenChapterId = '';
      promoPlaying = true;
      cinemaAudio?.start(true);
      syncDirectorUI();
    };
    chapterBtns.set(ch.id, b);
    chapterRow.appendChild(b);
  });

  // Transport Bar (Play/Pause, Restart, Music, Voice, Label Language AR/EN/FR/OFF, Settings Drawer)
  const ctrlRow = document.createElement('div');
  ctrlRow.className = 'cm01-cine-controls';
  const ctrlLeft = document.createElement('div');
  ctrlLeft.className = 'cm01-cine-grp';

  const cinePlayBtn = document.createElement('button');
  cinePlayBtn.type = 'button';
  cinePlayBtn.className = 'cm01-cine-export-btn';
  cinePlayBtn.onclick = () => {
    if (isExporting) return;
    if (promoTime >= PROMO_DURATION - 0.05) { promoTime = 0; lastSpokenChapterId = ''; }
    promoPlaying = !promoPlaying;
    if (promoPlaying && includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
    pokeCinemaChrome();
  };
  const cineRestartBtn = mkBtn('', () => {
    if (isExporting) return;
    promoTime = 0;
    lastSpokenChapterId = '';
    promoPlaying = true;
    if (includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
    pokeCinemaChrome();
  });
  const cineMusicBtn = mkBtn('', () => {
    includeMusic = !includeMusic;
    cinemaAudio?.setMuted(!includeMusic);
    if (includeMusic) cinemaAudio?.start(true);
    syncDirectorUI();
  });
  const cineVoiceBtn = mkBtn('', () => {
    includeVoice = !includeVoice;
    if (!includeVoice) { try { window.speechSynthesis?.cancel(); } catch { /* ignore */ } }
    lastSpokenChapterId = '';
    syncDirectorUI();
  });
  const langSegBar = makeSeg<LabelLang>(
    [{ val: 'ar', label: 'عربي' }, { val: 'en', label: 'EN' }, { val: 'fr', label: 'FR' }, { val: 'off', label: 'OFF' }],
    () => labelLang,
    (v) => { labelLang = v; lastSpokenChapterId = ''; syncDirectorUI(); clearReadyDownload(); },
    true
  );
  ctrlLeft.append(cinePlayBtn, cineRestartBtn, cineMusicBtn, cineVoiceBtn, langSegBar.wrap);

  const cineSettingsBtn = mkBtn('', () => {
    showSettingsDrawer = !showSettingsDrawer;
    cineDrawer.classList.toggle('open', showSettingsDrawer);
    cineSettingsBtn.classList.toggle('active', showSettingsDrawer);
    pokeCinemaChrome();
  });
  cineSettingsBtn.style.borderColor = 'rgba(229,198,144,.55)';
  ctrlRow.append(ctrlLeft, cineSettingsBtn);

  cineBot.append(cineDrawer, cineScrub, chapterRow, ctrlRow);
  cinemaEl.append(cineViewport, cineTop, cineBot);
  root.appendChild(cinemaEl);

  let chromeHideTimer = 0;
  const pokeCinemaChrome = () => {
    cinemaEl.classList.add('chrome-on');
    window.clearTimeout(chromeHideTimer);
    if (promoPlaying && !showSettingsDrawer && !isExporting) {
      chromeHideTimer = window.setTimeout(() => {
        if (promoPlaying && !showSettingsDrawer && !isExporting) {
          cinemaEl.classList.remove('chrome-on');
        }
      }, 1600);
    }
  };
  cinemaEl.addEventListener('pointermove', pokeCinemaChrome);
  cinemaEl.addEventListener('pointerdown', pokeCinemaChrome);

  const clearReadyDownload = () => {
    if (exportDownloadUrl) {
      URL.revokeObjectURL(exportDownloadUrl);
      exportDownloadUrl = null;
    }
    downloadLink.style.display = 'none';
    startExportBtn.style.display = 'inline-flex';
    drawerStatus.textContent = '';
  };

  const syncDirectorUI = () => {
    const uiLang = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    cineBadgeText.textContent = `CM-01  •  ${uiLang === 'ar' ? 'مخرج الإعلان السينمائي' : uiLang === 'fr' ? 'RÉALISATEUR CINÉMA' : 'CINEMATIC DIRECTOR'}`;
    cinePlayBtn.textContent = promoPlaying
      ? (uiLang === 'ar' ? '⏸ إيقاف' : uiLang === 'fr' ? '⏸ Pause' : '⏸ Pause')
      : (uiLang === 'ar' ? '▶ تشغيل' : uiLang === 'fr' ? '▶ Lire' : '▶ Play');
    cineRestartBtn.textContent = uiLang === 'ar' ? '↺ إعادة' : uiLang === 'fr' ? '↺ Reprise' : '↺ Restart';
    cineMusicBtn.textContent = includeMusic
      ? (uiLang === 'ar' ? '🔊 موسيقى' : uiLang === 'fr' ? '🔊 Musique' : '🔊 Score')
      : (uiLang === 'ar' ? '🔇 مكتوم' : uiLang === 'fr' ? '🔇 Muet' : '🔇 Muted');
    cineMusicBtn.classList.toggle('active', includeMusic);
    cineVoiceBtn.textContent = uiLang === 'ar' ? '🎙 تعليق' : uiLang === 'fr' ? '🎙 Voix' : '🎙 Voice';
    cineVoiceBtn.classList.toggle('active', includeVoice);
    cineSettingsBtn.textContent = uiLang === 'ar' ? '⚙ إعدادات الفيديو والتصدير' : uiLang === 'fr' ? '⚙ Paramètres & Export' : '⚙ Video & Export';
    startExportBtn.textContent = uiLang === 'ar' ? 'إنشاء فيديو سلس' : uiLang === 'fr' ? 'Exporter la vidéo' : 'Render Smooth Video';
    cineProgCancel.textContent = uiLang === 'ar' ? 'إلغاء المعالجة' : uiLang === 'fr' ? 'Annuler' : 'Cancel';
    cineExitBtn.textContent = uiLang === 'ar' ? '✕ إغلاق' : uiLang === 'fr' ? '✕ Fermer' : '✕ Exit';
    drawerNoteText.textContent = uiLang === 'ar'
      ? 'معالجة إطار بإطار بدون تقطيع مع عدسة سينمائية وتسميات AR/EN/FR والموسيقى.'
      : uiLang === 'fr'
        ? 'Rendu image par image fluide avec objectif cinéma, étiquettes AR/EN/FR et bande sonore.'
        : 'Offline frame-by-frame smooth render with cinema lens grading, AR/EN/FR callouts & score.';
    MOLD_CHAPTERS.forEach((ch) => {
      const b = chapterBtns.get(ch.id);
      if (b) b.textContent = `${ch.index} ${ch.title[uiLang]}`;
    });
    syncDrawerButtons();
  };

  const speakChapter = (ch: MoldChapterDef) => {
    if (!includeVoice || labelLang === 'off' || typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    if (lastSpokenChapterId === ch.id) return;
    lastSpokenChapterId = ch.id;
    try {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance(ch.narration[labelLang]);
      utter.lang = labelLang === 'ar' ? 'ar-SA' : labelLang === 'fr' ? 'fr-FR' : 'en-US';
      utter.rate = 0.96;
      window.speechSynthesis.speak(utter);
    } catch { /* ignore */ }
  };

  // Clean Documentary Component Labels (Strictly ONE label at a time — zero overlap, zero clutter!)
  interface MoldCalloutDef {
    group: THREE.Object3D;
    localOffsetMM: [number, number, number];
    side: 'left' | 'right';
    slotY: number;
    tIn: number;
    tOut: number;
    arTitle: string; arDetail: string;
    enTitle: string; enDetail: string;
    frTitle: string; frDetail: string;
  }
  const MOLD_CALLOUTS: MoldCalloutDef[] = [
    // Disassembly — 10 sequential inside-the-mold close-up shots (previous fades out completely before next fades in!)
    { group: frontBoltsGroup, localOffsetMM: [BOLT_X, BOLT_Y, 64], side: 'right', slotY: 0.34, tIn: 4.35, tOut: 6.45,
      arTitle: 'مسامير التثبيت M12×35', arDetail: 'تخويش Ø21×13 · غاطسة 0.5 mm',
      enTitle: 'A-Side M12×35 SHCS Bolts', enDetail: 'Ø21×13 counterbore · 0.5 mm sub-flush',
      frTitle: 'Vis de bridage M12×35', frDetail: 'Lamage Ø21×13 · 0,5 mm sous face' },
    { group: locatingRingGroup, localOffsetMM: [0, 32, 76], side: 'right', slotY: 0.38, tIn: 6.80, tOut: 8.95,
      arTitle: 'حلقة التمركز وفوهة الحقن', arDetail: 'H13 · Ø96 · 2×M8×20 غاطسة',
      enTitle: 'Locating Ring & Sprue Bushing', enDetail: 'H13 · Ø96 · 2×M8×20 recessed',
      frTitle: 'Bague de centrage et buse', frDetail: 'H13 · Ø96 · 2×M8×20 noyées' },
    { group: topClampGroup, localOffsetMM: [72, 46, 58], side: 'right', slotY: 0.42, tIn: 9.30, tOut: 11.45,
      arTitle: 'لوح التثبيت الأمامي CLAMP-A', arDetail: '264×270×25.4 mm · سطح مستوٍ',
      enTitle: 'Top Clamping Plate (CLAMP-A)', enDetail: '264×270×25.4 mm · flat platen face',
      frTitle: 'Plaque de bridage (CLAMP-A)', frDetail: '264×270×25,4 mm · face plane' },
    { group: sliderTopGroup, localOffsetMM: [0, 102, 16], side: 'right', slotY: 0.36, tIn: 11.80, tOut: 14.05,
      arTitle: 'المنزلق العلوي والإسفين S-1', arDetail: 'SKD61 · مسمار كام 20°',
      enTitle: 'Top Cam Slider (S-1 Wedge)', enDetail: 'SKD61 · 20° angled horn pin',
      frTitle: 'Glissière supérieure (S-1)', frDetail: 'SKD61 · doigt incliné à 20°' },
    { group: cavityPlateGroup, localOffsetMM: [42, -26, 18], side: 'right', slotY: 0.46, tIn: 14.40, tOut: 16.65,
      arTitle: 'لوح التجويف المصقول CAV-A', arDetail: 'NAK80 · صقل SPI A-1 · تبريد مائي',
      enTitle: 'Cavity Plate (CAV-A)', enDetail: 'NAK80 · SPI A-1 mirror finish',
      frTitle: 'Plaque empreinte (CAV-A)', frDetail: 'NAK80 · poli miroir SPI A-1' },
    { group: moldedCaseGroup, localOffsetMM: [0, 6, 8], side: 'left', slotY: 0.44, tIn: 17.00, tOut: 19.15,
      arTitle: 'غلاف الهاتف (PC/TPU)', arDetail: 'جدار 1.8 mm · MADE IN TUNISIA',
      enTitle: 'Molded Phone Case', enDetail: 'PC/TPU · 1.8 mm uniform wall',
      frTitle: 'Coque injectée', frDetail: 'PC/TPU · paroi uniforme 1,8 mm' },
    { group: guidePillarsGroup, localOffsetMM: [PILLAR_X, PILLAR_Y, 0], side: 'right', slotY: 0.38, tIn: 19.50, tOut: 21.65,
      arTitle: 'أعمدة التوجيه SUJ2', arDetail: '4× Ø19.96×84 mm · H7/g6',
      enTitle: 'Guide Pillars (SUJ2)', enDetail: '4× Ø19.96×84 mm · H7/g6 slide fit',
      frTitle: 'Colonnes de guidage (SUJ2)', frDetail: '4× Ø19,96×84 mm · ajustement H7/g6' },
    { group: corePlateGroup, localOffsetMM: [-18, -32, -8], side: 'left', slotY: 0.48, tIn: 22.00, tOut: 24.15,
      arTitle: 'لوح القلب الداخلي CORE-B', arDetail: 'مجرى تغذية L · تبريد مدمج',
      enTitle: 'Core Plate (CORE-B)', enDetail: 'L-shaped runner · thermal baffles',
      frTitle: 'Plaque noyau (CORE-B)', frDetail: 'Canal en L · chicanes thermiques' },
    { group: ejectorBoxGroup, localOffsetMM: [-46, 48, -104], side: 'left', slotY: 0.42, tIn: 24.50, tOut: 26.70,
      arTitle: 'مجموعة الدفع والنوابض', arDetail: '8× إبر Ø4.2 · نوابض 28.5 mm',
      enTitle: 'Ejector Assembly & Coils', enDetail: '8× Ø4.2 pins · 28.5 mm return coils',
      frTitle: 'Éjection et ressorts', frDetail: '8× broches Ø4,2 · ressorts 28,5 mm' },
    { group: rearBoltsGroup, localOffsetMM: [-REAR_BOLT_X, -REAR_BOLT_Y, -146], side: 'left', slotY: 0.56, tIn: 27.05, tOut: 29.45,
      arTitle: 'مسامير الربط M12×118', arDetail: 'تخويش Ø21×13 · غاطسة 0.5 mm',
      enTitle: 'Rear M12×118 Tie-Bolts', enDetail: 'Ø21×13 counterbore · 1.81×D engaged',
      frTitle: 'Tirants arrière M12×118', frDetail: 'Lamage Ø21×13 · prise 1,81×D' },
  ];

  // Offscreen Depth-of-Field buffer (1/4 resolution for buttery optical bokeh centered on focused component)
  const dofCanvas = document.createElement('canvas');
  dofCanvas.width = 320;
  dofCanvas.height = 180;
  const dofCtx = dofCanvas.getContext('2d');

  // Smooth C1 Catmull-Rom spline sampler for cinematic inside-the-mold tracking camera
  interface DisasmKey { t: number; pos: [number, number, number]; tgt: [number, number, number]; fov: number; ex: number; }
  const DISASM_KEYS: DisasmKey[] = [
    { t: 4.0,  pos: [4.6, 2.2, 5.2],   tgt: [0.0, 0.2, 1.4],   fov: 35, ex: 0.00 }, // Approach closed front
    { t: 5.5,  pos: [2.8, 2.9, 5.0],   tgt: [1.24, 2.28, 2.8], fov: 27, ex: 0.20 }, // Close-up: front M12 recessed bolts unthreading
    { t: 7.9,  pos: [2.2, 1.4, 5.8],   tgt: [0.0, 0.55, 2.9],  fov: 25, ex: 0.30 }, // Close-up: locating ring & tapered sprue
    { t: 10.4, pos: [4.8, 1.9, 4.4],   tgt: [1.35, 0.85, 2.0], fov: 28, ex: 0.42 }, // Glide across flat CLAMP-A counterbores
    { t: 12.9, pos: [2.5, 3.0, 1.9],   tgt: [0.0, 2.15, 0.55], fov: 25, ex: 0.50 }, // Dive inside A-side: S-1 wedge & 20° horn pin
    { t: 15.6, pos: [3.2, 0.35, -0.35],tgt: [0.35, -0.45, 0.6],fov: 28, ex: 0.58 }, // Inside parting gap: mirror CAV-A cavity
    { t: 18.1, pos: [-2.6, 0.45, -0.6],tgt: [0.0, 0.1, -0.2],  fov: 26, ex: 0.64 }, // Inside parting plane: floating molded phone case
    { t: 20.6, pos: [3.4, 2.3, -1.6],  tgt: [1.68, 2.16, -0.9],fov: 25, ex: 0.72 }, // Tracking shot along SUJ2 guide pillar
    { t: 23.1, pos: [-3.3, -0.4, 0.25],tgt: [-0.25, -0.6, -1.3],fov: 27, ex: 0.78 }, // Close-up: CORE-B baffles & L-runner
    { t: 25.6, pos: [-3.9, 1.4, -3.5], tgt: [-0.6, 0.65, -4.1],fov: 29, ex: 0.88 }, // Deep inside B-side ejector bay & blue coils
    { t: 28.2, pos: [-4.6, -1.8, -6.9],tgt: [-1.76, -2.28, -5.6],fov: 28, ex: 0.98 }, // Exit dolly behind CLAMP-B: rear M12 tie-bolts
    { t: 30.0, pos: [-5.8, 2.4, -7.8], tgt: [0.0, 0.0, -3.0],  fov: 33, ex: 1.00 }, // Seamless handoff into Assembly pullback
  ];
  const catmullScalar = (p0: number, p1: number, p2: number, p3: number, u: number) => {
    const u2 = u * u;
    const u3 = u2 * u;
    return 0.5 * ((2 * p1) + (-p0 + p2) * u + (2 * p0 - 5 * p1 + 4 * p2 - p3) * u2 + (-p0 + 3 * p1 - 3 * p2 + p3) * u3);
  };
  const evalDisasmSpline = (sec: number): DisasmKey => {
    const t = THREE.MathUtils.clamp(sec, DISASM_KEYS[0].t, DISASM_KEYS[DISASM_KEYS.length - 1].t);
    let i = 0;
    while (i < DISASM_KEYS.length - 2 && t > DISASM_KEYS[i + 1].t) i++;
    const k0 = DISASM_KEYS[Math.max(0, i - 1)];
    const k1 = DISASM_KEYS[i];
    const k2 = DISASM_KEYS[i + 1];
    const k3 = DISASM_KEYS[Math.min(DISASM_KEYS.length - 1, i + 2)];
    const u = THREE.MathUtils.clamp((t - k1.t) / Math.max(0.001, k2.t - k1.t), 0, 1);
    const s = u * u * (3 - 2 * u); // gentle ease-in/out between shots for documentary poise
    return {
      t,
      pos: [
        catmullScalar(k0.pos[0], k1.pos[0], k2.pos[0], k3.pos[0], s),
        catmullScalar(k0.pos[1], k1.pos[1], k2.pos[1], k3.pos[1], s),
        catmullScalar(k0.pos[2], k1.pos[2], k2.pos[2], k3.pos[2], s),
      ],
      tgt: [
        catmullScalar(k0.tgt[0], k1.tgt[0], k2.tgt[0], k3.tgt[0], s),
        catmullScalar(k0.tgt[1], k1.tgt[1], k2.tgt[1], k3.tgt[1], s),
        catmullScalar(k0.tgt[2], k1.tgt[2], k2.tgt[2], k3.tgt[2], s),
      ],
      fov: THREE.MathUtils.clamp(catmullScalar(k0.fov, k1.fov, k2.fov, k3.fov, s), 20, 44),
      ex: THREE.MathUtils.clamp(THREE.MathUtils.lerp(k1.ex, k2.ex, u), 0, 1),
    };
  };

  // Smooth C1 Catmull-Rom tracking spline following molten plastic inside the X-ray mold (nozzle → sprue → stem → L-runner → fan gate → full cavity → cooling → steel restore)
  const INJECT_KEYS: DisasmKey[] = [
    { t: 41.0, pos: [6.8, 2.5, 6.2],   tgt: [0.0, 0.0, 0.6],    fov: 31, ex: 0 }, // Closed steel mold, nozzle seating
    { t: 43.2, pos: [3.4, 1.35, 4.9],  tgt: [0.0, 0.0, 1.15],   fov: 26, ex: 0 }, // Steel fades to X-ray glass revealing sprue bushing
    { t: 45.2, pos: [2.8, 0.45, 2.65], tgt: [0.0, -0.22, 0.35], fov: 24, ex: 0 }, // Tracking downward along tapered sprue stream
    { t: 47.2, pos: [-2.6, -0.78, 2.9],tgt: [-0.45, -0.82, 0.05],fov: 24, ex: 0 }, // Following vertical stem & horizontal L-runner to gate
    { t: 49.2, pos: [-3.3, 0.18, 3.85],tgt: [-0.08, 0.05, 0.10],fov: 26, ex: 0 }, // Fan gate enters & fills hollow 1.8 mm phone case
    { t: 51.5, pos: [2.7, 0.92, 4.35], tgt: [0.0, 0.16, 0.12],  fov: 26, ex: 0 }, // Elevated ¾ reveal around camera island & side walls
    { t: 53.3, pos: [4.5, 1.65, 5.2],  tgt: [0.0, 0.05, -0.15], fov: 28, ex: 0 }, // Cooling shift & active water channels
    { t: 55.5, pos: [7.0, 2.1, 4.5],   tgt: [0.0, 0.0, -1.6],   fov: 29, ex: 0 }, // Seamless handoff to Chapter 06 Ejection (full steel restored)
  ];
  const evalInjectSpline = (sec: number): DisasmKey => {
    const t = THREE.MathUtils.clamp(sec, INJECT_KEYS[0].t, INJECT_KEYS[INJECT_KEYS.length - 1].t);
    let i = 0;
    while (i < INJECT_KEYS.length - 2 && t > INJECT_KEYS[i + 1].t) i++;
    const k0 = INJECT_KEYS[Math.max(0, i - 1)];
    const k1 = INJECT_KEYS[i];
    const k2 = INJECT_KEYS[i + 1];
    const k3 = INJECT_KEYS[Math.min(INJECT_KEYS.length - 1, i + 2)];
    const u = THREE.MathUtils.clamp((t - k1.t) / Math.max(0.001, k2.t - k1.t), 0, 1);
    const s = u * u * (3 - 2 * u);
    return {
      t,
      pos: [
        catmullScalar(k0.pos[0], k1.pos[0], k2.pos[0], k3.pos[0], s),
        catmullScalar(k0.pos[1], k1.pos[1], k2.pos[1], k3.pos[1], s),
        catmullScalar(k0.pos[2], k1.pos[2], k2.pos[2], k3.pos[2], s),
      ],
      tgt: [
        catmullScalar(k0.tgt[0], k1.tgt[0], k2.tgt[0], k3.tgt[0], s),
        catmullScalar(k0.tgt[1], k1.tgt[1], k2.tgt[1], k3.tgt[1], s),
        catmullScalar(k0.tgt[2], k1.tgt[2], k2.tgt[2], k3.tgt[2], s),
      ],
      fov: THREE.MathUtils.clamp(catmullScalar(k0.fov, k1.fov, k2.fov, k3.fov, s), 21, 38),
      ex: 0,
    };
  };

  const _projV = new THREE.Vector3();
  const findActiveCallout = (timeSec: number): { def: MoldCalloutDef; alpha: number } | null => {
    let best: { def: MoldCalloutDef; alpha: number } | null = null;
    for (let i = 0; i < MOLD_CALLOUTS.length; i++) {
      const c = MOLD_CALLOUTS[i];
      if (timeSec < c.tIn || timeSec > c.tOut) continue;
      if (!c.group.visible) continue;
      const fadeIn = THREE.MathUtils.clamp((timeSec - c.tIn) / 0.34, 0, 1);
      const fadeOut = THREE.MathUtils.clamp((c.tOut - timeSec) / 0.32, 0, 1);
      const alpha = Math.min(fadeIn, fadeOut);
      if (alpha > 0.01 && (!best || alpha > best.alpha)) {
        best = { def: c, alpha };
      }
    }
    return best;
  };

  const projectCalloutAnchor = (c: MoldCalloutDef, W: number, H: number): { x: number; y: number } | null => {
    _projV.set(c.localOffsetMM[0] * MM, c.localOffsetMM[1] * MM, c.localOffsetMM[2] * MM);
    c.group.localToWorld(_projV);
    _projV.project(camera);
    if (_projV.z > 1 || _projV.z < -1) return null;
    return { x: (_projV.x * 0.5 + 0.5) * W, y: (-_projV.y * 0.5 + 0.5) * H };
  };

  const drawEngineeringCallouts = (ctx: CanvasRenderingContext2D, W: number, H: number, timeSec: number, mode: LabelLang) => {
    if (mode === 'off') return;
    const active = findActiveCallout(timeSec);
    if (!active) return;
    const { def: c, alpha } = active;
    const pt = projectCalloutAnchor(c, W, H);
    if (!pt) return;

    const isPortrait = H > W;
    const scale = isPortrait ? Math.min(W / 720, H / 1280) * 0.94 : Math.min(W / 1280, H / 720);
    const padEdge = Math.round(28 * scale);
    if (pt.x < 12 || pt.x > W - 12 || pt.y < 12 || pt.y > H - 12) return;

    const isAr = mode === 'ar';
    const title = mode === 'ar' ? c.arTitle : mode === 'fr' ? c.frTitle : c.enTitle;
    const titleSize = Math.max(12, Math.round(16 * scale));

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.font = `600 ${titleSize}px "Cairo", "Plus Jakarta Sans", sans-serif`;
    const textW = Math.min(Math.round(300 * scale), ctx.measureText(title).width);

    // Position the label cleanly right beside the corresponding component (flipping automatically if near an edge)
    const offsetGap = Math.round(62 * scale);
    const elbowLen = Math.round(26 * scale);
    let placeLeft = c.side === 'left';
    if (!placeLeft && pt.x + offsetGap + textW > W - padEdge) placeLeft = true;
    if (placeLeft && pt.x - offsetGap - textW < padEdge) placeLeft = false;

    const ty = Math.round(THREE.MathUtils.clamp(pt.y - 16 * scale, padEdge + 26 * scale, H - padEdge - 16 * scale));
    const elbowX = placeLeft ? pt.x - elbowLen : pt.x + elbowLen;
    const lineEndX = placeLeft
      ? Math.max(padEdge, Math.min(elbowX - 18 * scale, pt.x - offsetGap))
      : Math.min(W - padEdge, Math.max(elbowX + 18 * scale, pt.x + offsetGap));
    const textX = placeLeft ? lineEndX - Math.round(10 * scale) : lineEndX + Math.round(10 * scale);
    const maxTextW = placeLeft
      ? Math.max(90, textX - padEdge)
      : Math.max(90, W - padEdge - textX);

    // Delicate 1px hairline pointer connected directly to the component (no boxes, no borders, no clutter!)
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.86)';
    ctx.lineWidth = Math.max(1.0, 1.2 * scale);
    ctx.beginPath();
    ctx.moveTo(pt.x, pt.y);
    ctx.lineTo(elbowX, ty);
    ctx.lineTo(lineEndX, ty);
    ctx.stroke();

    // Subtle crisp pinpoint directly on the part
    ctx.fillStyle = '#e5c690';
    ctx.beginPath();
    ctx.arc(pt.x, pt.y, Math.max(2.6, 3.2 * scale), 0, Math.PI * 2);
    ctx.fill();

    // Clean floating component name (zero background rectangle or frame!)
    ctx.direction = isAr ? 'rtl' : 'ltr';
    ctx.textAlign = placeLeft ? 'right' : 'left';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0, 0, 0, 0.85)';
    ctx.shadowBlur = Math.round(12 * scale);
    ctx.fillStyle = '#f8fafc';
    ctx.fillText(title, textX, ty, maxTextW);

    ctx.restore();
  };

  let currentPromoState = {
    chapterTitle: '',
    kicker: '',
    title: '',
    sub: '',
    titleAlpha: 0,
    dofStrength: 0.35,
    flareColor: 'cyan' as 'cyan' | 'amber',
    flareAlpha: 0.0,
    warmTint: 0,
    coolTint: 0,
    endAlpha: 0,
  };

  const applyPromoFrame = (t: number) => {
    const s = THREE.MathUtils.clamp(t, 0, PROMO_DURATION);
    const ch = getMoldChapterAt(s);
    const textLang: 'ar' | 'en' | 'fr' = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    const fmt = (sec: number) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
    cineTopTime.textContent = `${fmt(s)} / ${fmt(PROMO_DURATION)}`;
    cineScrubFill.style.width = `${(s / PROMO_DURATION) * 100}%`;
    cineLensHud.textContent = ch.title[textLang];
    chapterBtns.forEach((b, id) => b.classList.toggle('active', id === ch.id));

    resetTransforms();
    workbenchGroup.visible = false;
    pressGroup.visible = false;
    moldedCaseGroup.visible = true;

    const setSpringCompression = (ejMM: number) => {
      const springLen = SPRING_FREE_LEN - ejMM;
      const springCenterZ = ((-95.6 + ejMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
    };

    const aspectPull = camera.aspect < 0.85 ? 1.48 : camera.aspect < 1.35 ? 1.18 : 1.0;

    if (s < 4.0) {
      // 01: Quiet Hero Opening Orbit
      const k = s / 4.0;
      const ang = -0.32 + k * 0.66;
      camera.fov = THREE.MathUtils.lerp(35, 32, k);
      camera.updateProjectionMatrix();
      camera.position.set((Math.sin(ang) * 9.4 + 1.2) * aspectPull, 3.2 - k * 0.35, Math.cos(ang) * 8.4 * aspectPull);
      controls.target.set(0, 0, -1.0);
      const tAlpha = Math.min(THREE.MathUtils.clamp(s / 0.6, 0, 1), THREE.MathUtils.clamp((3.7 - s) / 0.55, 0, 1));
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: textLang === 'ar' ? 'MADE IN TUNISIA' : textLang === 'fr' ? 'FABRIQUÉ EN TUNISIE' : 'MADE IN TUNISIA',
        title: textLang === 'ar' ? 'قالب الحقن الدقيق CM-01' : textLang === 'fr' ? 'Moule d’injection CM-01' : 'CM-01 Injection Mold',
        sub: 'ABDELKADER BAHRI',
        titleAlpha: tAlpha,
        dofStrength: 0.25,
        flareColor: 'cyan',
        flareAlpha: 0.14 * (1 - k * 0.5),
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 30.0) {
      // 02: INSIDE-THE-MOLD SEQUENTIAL DISASSEMBLY (Smooth spline tracking + controlled zoom + optical DoF + ONE label!)
      const sp = evalDisasmSpline(s);
      applyExplode(sp.ex);
      camera.fov = sp.fov;
      camera.updateProjectionMatrix();
      camera.position.set(sp.pos[0] * aspectPull, sp.pos[1], sp.pos[2] * aspectPull);
      controls.target.set(sp.tgt[0], sp.tgt[1], sp.tgt[2]);
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: '',
        title: '',
        sub: '',
        titleAlpha: 0,
        dofStrength: 0.58, // Authentic shallow documentary depth-of-field centered on the active component!
        flareColor: 'cyan',
        flareAlpha: 0.0,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 36.0) {
      // 03: Precision Reassembly & H7/g6 Alignment
      const k = (s - 30.0) / 6.0;
      const ex = 1 - stageEase(k, 0.0, 0.90);
      applyExplode(ex);
      camera.fov = THREE.MathUtils.lerp(33, 29, k);
      camera.updateProjectionMatrix();
      const orbitAng = -0.95 + k * 0.65;
      const dist = (13.4 - (1 - ex) * 4.4) * aspectPull;
      camera.position.set(Math.sin(orbitAng) * dist, 3.6 - (1 - ex) * 1.1, Math.cos(orbitAng) * dist);
      controls.target.set(0, 0, -2.2 + (1 - ex) * 1.1);
      const tAlpha = Math.min(THREE.MathUtils.clamp((s - 30.1) / 0.5, 0, 1), THREE.MathUtils.clamp((32.4 - s) / 0.5, 0, 1));
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: '',
        title: textLang === 'ar' ? 'إعادة التجميع والمحاذاة' : textLang === 'fr' ? 'Réassemblage précis' : 'Precision Reassembly',
        sub: '',
        titleAlpha: tAlpha,
        dofStrength: 0.34,
        flareColor: 'cyan',
        flareAlpha: 0.0,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 41.0) {
      // 04: Press Mounting (Flat seating verification)
      const k = (s - 36.0) / 5.0;
      pressGroup.visible = true;
      camera.fov = 34;
      camera.updateProjectionMatrix();
      const ang = 0.58 - k * 0.42;
      camera.position.set(Math.sin(ang) * 11.2 * aspectPull, 2.7 - k * 0.4, Math.cos(ang) * 10.4 * aspectPull);
      controls.target.set(0, 0, -0.8);
      const tAlpha = Math.min(THREE.MathUtils.clamp((s - 36.1) / 0.45, 0, 1), THREE.MathUtils.clamp((38.1 - s) / 0.45, 0, 1));
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: '',
        title: textLang === 'ar' ? 'التثبيت في المكبس' : textLang === 'fr' ? 'Montage sur presse' : 'Press Mounting',
        sub: '',
        titleAlpha: tAlpha,
        dofStrength: 0.28,
        flareColor: 'cyan',
        flareAlpha: 0.0,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 55.5) {
      // 05: Gradual X-Ray Cutaway Injection — full melt flow tracking (no text/overlays, sharp outlines, seamless steel restore!)
      const k = (s - 41.0) / 14.5;
      applyInjectionPhase(k, true, s);
      const sp = evalInjectSpline(s);
      camera.fov = sp.fov;
      camera.updateProjectionMatrix();
      camera.position.set(sp.pos[0] * aspectPull, sp.pos[1], sp.pos[2] * aspectPull);
      controls.target.set(sp.tgt[0], sp.tgt[1], sp.tgt[2]);
      currentPromoState = {
        chapterTitle: '',
        kicker: '',
        title: '',
        sub: '',
        titleAlpha: 0,
        dofStrength: 0.14,
        flareColor: 'amber',
        flareAlpha: 0.0,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 59.5) {
      // 06: Mold Open & 22.0 mm Ejection
      const k = (s - 55.5) / 4.0;
      const op = stageEase(k, 0.0, 0.42);
      const ej = stageEase(k, 0.38, 0.90);
      const openDist = op * 135 * MM;
      bSideMaster.position.z = -openDist;
      sliderTopGroup.position.y = op * 34 * MM;
      sliderRightGroup.position.x = op * 34 * MM;
      sliderLeftGroup.position.x = -op * 34 * MM;
      const ejMM = ej * 22.0;
      ejectorBoxGroup.position.z = ejMM * MM;
      setSpringCompression(ejMM);
      moldedCaseGroup.position.z = -openDist + ej * 48 * MM;
      camera.fov = 29;
      camera.updateProjectionMatrix();
      camera.position.set((7.0 - k * 0.8) * aspectPull, 2.1, (4.5 - k * 0.5) * aspectPull);
      controls.target.set(0, 0.0, -1.6);
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: '',
        title: '',
        sub: '',
        titleAlpha: 0,
        dofStrength: 0.40,
        flareColor: 'cyan',
        flareAlpha: 0.0,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else if (s < 63.0) {
      // 07: Finished Phone Case Macro QC (85mm MACRO)
      const k = (s - 59.5) / 3.5;
      setMoldHalvesVisible(false);
      moldedCaseGroup.visible = true;
      moldedCaseGroup.position.set(0, 0, 0);
      moldedCaseGroup.rotation.y = Math.sin(k * Math.PI * 1.4) * 0.72;
      moldedCaseGroup.rotation.x = Math.sin(k * Math.PI) * -0.12;
      camera.fov = 22;
      camera.updateProjectionMatrix();
      camera.position.set(1.7 * aspectPull, 0.35, (7.0 - k * 0.5) * aspectPull);
      controls.target.set(0, 0, 0);
      currentPromoState = {
        chapterTitle: ch.title[textLang],
        kicker: '',
        title: '',
        sub: '',
        titleAlpha: 0,
        dofStrength: 0.48,
        flareColor: 'amber',
        flareAlpha: 0.10,
        warmTint: 0,
        coolTint: 0,
        endAlpha: 0,
      };
    } else {
      // 08: Minimal Luxury Signature Finale
      const k = (s - 63.0) / 3.0;
      const alpha = stageEase(k, 0.0, 0.38);
      setMoldHalvesVisible(false);
      moldedCaseGroup.visible = true;
      moldedCaseGroup.rotation.y = k * 0.45;
      camera.fov = 25;
      camera.updateProjectionMatrix();
      camera.position.set(1.6 * aspectPull, 0.4, 6.2 * aspectPull);
      controls.target.set(0, 0, 0);
      currentPromoState = {
        chapterTitle: '',
        kicker: '',
        title: '',
        sub: '',
        titleAlpha: 0,
        dofStrength: 0.65,
        flareColor: 'amber',
        flareAlpha: 0.18,
        warmTint: 0.02,
        coolTint: 0,
        endAlpha: alpha,
      };
    }
  };

  // Master Documentary Compositor: Sharp WebGL + Optical Depth-of-Field + Subtle Grade + Single Clean Pointer Label
  const drawCinemaComposite = (ctx: CanvasRenderingContext2D, W: number, H: number, timeSec: number, mode: LabelLang) => {
    const isPortrait = H > W;
    const scale = isPortrait ? Math.min(W / 720, H / 1280) : Math.min(W / 1280, H / 720);
    ctx.fillStyle = '#05080d';
    ctx.fillRect(0, 0, W, H);

    // 1. Sharp 3D WebGL frame (center-cover fit)
    const src = renderer.domElement;
    let dw = W, dh = H, dx = 0, dy = 0;
    if (src.width > 0 && src.height > 0) {
      const sa = src.width / src.height;
      const da = W / H;
      if (sa > da) { dw = H * sa; dx = (W - dw) * 0.5; }
      else { dh = W / sa; dy = (H - dh) * 0.5; }
      ctx.drawImage(src, dx, dy, dw, dh);
    }

    // 2. Realistic Optical Depth-of-Field (centered directly on the focused component's 3D projection!)
    if (dofCtx && currentPromoState.dofStrength > 0.05 && src.width > 0 && src.height > 0) {
      const active = findActiveCallout(timeSec);
      const focusPt = active ? projectCalloutAnchor(active.def, W, H) : null;
      const fx = focusPt ? THREE.MathUtils.clamp(focusPt.x, W * 0.12, W * 0.88) : W * 0.5;
      const fy = focusPt ? THREE.MathUtils.clamp(focusPt.y, H * 0.15, H * 0.85) : H * 0.5;

      const bw = Math.max(160, Math.round(W * 0.25));
      const bh = Math.max(90, Math.round(H * 0.25));
      if (dofCanvas.width !== bw || dofCanvas.height !== bh) {
        dofCanvas.width = bw;
        dofCanvas.height = bh;
      }
      dofCtx.clearRect(0, 0, bw, bh);
      dofCtx.save();
      dofCtx.filter = `blur(${(2.4 + currentPromoState.dofStrength * 3.4).toFixed(1)}px)`;
      dofCtx.drawImage(src, (dx / W) * bw, (dy / H) * bh, (dw / W) * bw, (dh / H) * bh);
      dofCtx.filter = 'none';
      // Punch crisp razor-sharp focus zone around the active component using destination-out radial gradient
      const rx = (fx / W) * bw;
      const ry = (fy / H) * bh;
      const rIn = Math.min(bw, bh) * (active ? 0.20 : 0.28);
      const rOut = Math.max(bw, bh) * 0.68;
      dofCtx.globalCompositeOperation = 'destination-out';
      const mask = dofCtx.createRadialGradient(rx, ry, rIn, rx, ry, rOut);
      mask.addColorStop(0, 'rgba(0,0,0,1)');
      mask.addColorStop(0.55, 'rgba(0,0,0,0.45)');
      mask.addColorStop(1, 'rgba(0,0,0,0)');
      dofCtx.fillStyle = mask;
      dofCtx.fillRect(0, 0, bw, bh);
      dofCtx.restore();

      ctx.save();
      ctx.globalAlpha = THREE.MathUtils.clamp(currentPromoState.dofStrength * 0.92, 0, 0.82);
      ctx.drawImage(dofCanvas, 0, 0, W, H);
      ctx.restore();
    }

    // 3. Restrained Optical Grade (warm molten shift / cool cyan cooling shift)
    if (currentPromoState.warmTint > 0.005) {
      ctx.fillStyle = `rgba(255, 110, 24, ${currentPromoState.warmTint.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }
    if (currentPromoState.coolTint > 0.005) {
      ctx.fillStyle = `rgba(24, 182, 232, ${currentPromoState.coolTint.toFixed(3)})`;
      ctx.fillRect(0, 0, W, H);
    }

    // 4. Whisper-Subtle Anamorphic Flare (ONLY on Hero, Injection, QC & Finale — never during disassembly!)
    if (currentPromoState.flareAlpha > 0.01) {
      ctx.save();
      const fy = H * (currentPromoState.endAlpha > 0.2 ? 0.50 : 0.38);
      const flareGrad = ctx.createLinearGradient(0, fy, W, fy);
      const rgb = currentPromoState.flareColor === 'amber' ? '251, 191, 36' : '56, 209, 200';
      flareGrad.addColorStop(0, `rgba(${rgb}, 0)`);
      flareGrad.addColorStop(0.5, `rgba(${rgb}, ${(currentPromoState.flareAlpha * 0.5).toFixed(3)})`);
      flareGrad.addColorStop(1, `rgba(${rgb}, 0)`);
      ctx.fillStyle = flareGrad;
      ctx.fillRect(0, fy - Math.max(1.2, 1.8 * scale), W, Math.max(2.4, 3.6 * scale));
      ctx.restore();
    }

    // 5. Very Gentle Edge Vignette (full-frame open look, zero dark borders!)
    const vig = ctx.createRadialGradient(W * 0.5, H * 0.5, Math.min(W, H) * 0.36, W * 0.5, H * 0.5, Math.max(W, H) * 0.78);
    vig.addColorStop(0, 'rgba(0,0,0,0)');
    vig.addColorStop(1, 'rgba(2,5,10,0.34)');
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, W, H);

    // 6. Minimal Organic Film Grain
    const pat = ctx.createPattern(grainCanvas, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, W, H);
    }

    // 7. Disassembly Component Label ONLY (clean borderless name right beside each part — zero captions or HUD elsewhere!)
    if (timeSec >= 4.0 && timeSec < 30.0) {
      drawEngineeringCallouts(ctx, W, H, timeSec, mode);
    }

    // 8. Minimal Floating Closing Name (no opaque panel, box, border, or letterbox bars!)
    if (currentPromoState.endAlpha > 0.02) {
      ctx.save();
      ctx.globalAlpha = currentPromoState.endAlpha;
      ctx.textAlign = 'center';
      ctx.direction = 'ltr';
      ctx.shadowColor = 'rgba(0,0,0,0.75)';
      ctx.shadowBlur = Math.round(18 * scale);
      ctx.fillStyle = '#fde68a';
      ctx.font = `400 ${Math.round(68 * scale)}px "Great Vibes", cursive`;
      ctx.fillText('Abdelkader Bahri', W * 0.5, H * 0.80);
      ctx.fillStyle = 'rgba(226,232,240,0.82)';
      ctx.font = `500 ${Math.max(10, Math.round(12 * scale))}px "JetBrains Mono", monospace`;
      ctx.fillText('MADE IN TUNISIA', W * 0.5, H * 0.865);
      ctx.restore();
    }
  };

  const updatePreviewViewportSize = () => {
    if (exportAspect === '9:16') {
      const dims = getMoldExportDims('1080p', '9:16');
      const s = Math.min(1, 1280 / Math.max(dims.width, dims.height));
      const pw = Math.round(dims.width * s);
      const ph = Math.round(dims.height * s);
      cinePreviewCanvas.width = pw;
      cinePreviewCanvas.height = ph;
      cinePreviewCanvas.style.height = '100%';
      cinePreviewCanvas.style.width = 'auto';
      camera.aspect = pw / ph;
      camera.updateProjectionMatrix();
      renderer.setSize(pw, ph, false);
      return;
    }
    // Full-frame edge-to-edge live preview matched to exact viewport aspect (zero borders, zero stretching, zero cropping!)
    const vw = Math.max(320, cineViewport.clientWidth || viewport.clientWidth || window.innerWidth);
    const vh = Math.max(240, cineViewport.clientHeight || viewport.clientHeight || window.innerHeight);
    const s = Math.min(1, 1280 / Math.max(vw, vh));
    const pw = Math.max(320, Math.round(vw * s));
    const ph = Math.max(240, Math.round(vh * s));
    cinePreviewCanvas.width = pw;
    cinePreviewCanvas.height = ph;
    cinePreviewCanvas.style.width = '100%';
    cinePreviewCanvas.style.height = '100%';
    camera.aspect = pw / ph;
    camera.updateProjectionMatrix();
    renderer.setSize(pw, ph, false);
  };

  const renderLiveCallouts = () => {
    if (!promoActive || !cinePreviewCtx || isExporting) return;
    drawCinemaComposite(cinePreviewCtx, cinePreviewCanvas.width, cinePreviewCanvas.height, promoTime, labelLang);
  };

  // Offline Smooth Export Engine: WebCodecs H.264 MP4 (+ AAC Audio Score!) with graceful WebM fallback
  const nextTickYield = () => new Promise<void>((r) => window.setTimeout(r, 0));

  async function runSmoothMoldExport() {
    if (isExporting) return;
    clearReadyDownload();
    const uiLang = labelLang === 'en' ? 'en' : labelLang === 'fr' ? 'fr' : 'ar';
    const dims = getMoldExportDims(exportRes, exportAspect);
    const { width, height } = dims;
    const totalFrames = Math.ceil(PROMO_DURATION * exportFps);
    const controller = new AbortController();
    exportAbort = controller;

    isExporting = true;
    promoPlaying = false;
    cinemaAudio?.setMuted(true);
    recDot.classList.add('on');
    recBtn.classList.add('active');
    startExportBtn.disabled = true;
    cineProgCard.classList.add('open');
    cineProgFill.style.width = '0%';
    cineProgPct.textContent = `0 / ${totalFrames} · 0%`;
    cineProgLabel.textContent = uiLang === 'ar' ? 'جارٍ معالجة الإطارات بدقة ثابتة…' : uiLang === 'fr' ? 'Rendu image par image…' : 'Rendering exact frames…';

    const offCanvas = document.createElement('canvas');
    offCanvas.width = width;
    offCanvas.height = height;
    const offCtx = offCanvas.getContext('2d');

    try {
      if (!offCtx) throw new Error('Canvas 2D unavailable');
      camera.aspect = width / height;
      camera.updateProjectionMatrix();
      renderer.setSize(width, height, false);

      let resultBlob: Blob | null = null;
      let ext: 'mp4' | 'webm' = 'mp4';

      // Attempt true WebCodecs H.264 MP4 + AAC Muxer (same pipeline as Watch Studio!)
      let usedMp4 = false;
      if (supportsWebCodecsMp4()) {
        const is4k = Math.max(width, height) > 2000;
        const bitrate = is4k ? 18_000_000 : height >= 1080 || width >= 1080 ? 9_000_000 : 5_000_000;
        const codecs = is4k
          ? ['avc1.640033', 'avc1.4d0033', 'avc1.420033']
          : ['avc1.640028', 'avc1.4d002a', 'avc1.42001f'];
        let vCfg: VideoEncoderConfig | null = null;
        for (const codec of codecs) {
          try {
            const cfg: VideoEncoderConfig = { codec, width, height, bitrate, framerate: exportFps, latencyMode: 'quality', avc: { format: 'avc' } };
            const sup = await VideoEncoder.isConfigSupported(cfg);
            if (sup.supported) { vCfg = sup.config ?? cfg; break; }
          } catch { /* try next codec */ }
        }
        if (vCfg) {
          usedMp4 = true;
          const sampleRate = 48000;
          let audioBuf: AudioBuffer | null = null;
          let aCfg: AudioEncoderConfig | null = null;
          if (includeMusic && typeof AudioEncoder !== 'undefined') {
            for (const c of ['mp4a.40.2', 'mp4a.40.5']) {
              try {
                const candidate: AudioEncoderConfig = { codec: c, sampleRate, numberOfChannels: 2, bitrate: 128_000 };
                const sup = await AudioEncoder.isConfigSupported(candidate);
                if (sup.supported) { aCfg = sup.config ?? candidate; break; }
              } catch { /* ignore */ }
            }
            if (aCfg) {
              audioBuf = await renderCinematicScoreOffline(
                PROMO_DURATION,
                MOLD_CHAPTERS.map((c) => ({ id: c.id, startSec: c.startSec })),
                sampleRate
              );
            }
          }
          const target = new ArrayBufferTarget();
          const muxer = new Muxer({
            target,
            video: { codec: 'avc', width, height },
            ...(audioBuf && aCfg ? { audio: { codec: 'aac', numberOfChannels: audioBuf.numberOfChannels, sampleRate: audioBuf.sampleRate } } : {}),
            fastStart: 'in-memory',
          });
          let encErr: Error | null = null;
          const vEnc = new VideoEncoder({
            output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
            error: (e) => { encErr = e instanceof Error ? e : new Error(String(e)); },
          });
          vEnc.configure(vCfg);
          let aEnc: AudioEncoder | null = null;
          if (audioBuf && aCfg) {
            aEnc = new AudioEncoder({
              output: (chunk, meta) => muxer.addAudioChunk(chunk, meta),
              error: (e) => { encErr = e instanceof Error ? e : new Error(String(e)); },
            });
            aEnc.configure(aCfg);
          }
          const frameDurUs = Math.round(1_000_000 / exportFps);
          for (let i = 0; i < totalFrames; i++) {
            if (controller.signal.aborted) { vEnc.close(); aEnc?.close(); throw new DOMException('Aborted', 'AbortError'); }
            if (encErr) throw encErr;
            const tSec = Math.min(PROMO_DURATION, i / exportFps);
            promoTime = tSec;
            applyPromoFrame(tSec);
            controls.update();
            renderer.render(scene, camera);
            drawCinemaComposite(offCtx, width, height, tSec, labelLang);
            if (cinePreviewCtx) cinePreviewCtx.drawImage(offCanvas, 0, 0, cinePreviewCanvas.width, cinePreviewCanvas.height);

            const vf = new VideoFrame(offCanvas, { timestamp: i * frameDurUs, duration: frameDurUs });
            vEnc.encode(vf, { keyFrame: i % exportFps === 0 });
            vf.close();
            if (vEnc.encodeQueueSize > 8) await nextTickYield();
            if (i % 2 === 0 || i === totalFrames - 1) {
              const pct = Math.round(((i + 1) / totalFrames) * 100);
              cineProgFill.style.width = `${pct}%`;
              cineProgPct.textContent = `${i + 1} / ${totalFrames} · ${pct}%`;
              await nextTickYield();
            }
          }
          cineProgLabel.textContent = uiLang === 'ar' ? 'جارٍ دمج الصوت وتثبيت MP4…' : uiLang === 'fr' ? 'Assemblage MP4 + Audio…' : 'Muxing audio & finalizing MP4…';
          await vEnc.flush();
          vEnc.close();
          if (audioBuf && aEnc) {
            const ch0 = audioBuf.getChannelData(0);
            const ch1 = audioBuf.numberOfChannels > 1 ? audioBuf.getChannelData(1) : ch0;
            const block = 1024;
            for (let offset = 0; offset < audioBuf.length; offset += block) {
              const frames = Math.min(block, audioBuf.length - offset);
              const planar = new Float32Array(frames * 2);
              planar.set(ch0.subarray(offset, offset + frames), 0);
              planar.set(ch1.subarray(offset, offset + frames), frames);
              const ad = new AudioData({
                format: 'f32-planar',
                sampleRate: audioBuf.sampleRate,
                numberOfFrames: frames,
                numberOfChannels: 2,
                timestamp: Math.round((offset / audioBuf.sampleRate) * 1_000_000),
                data: planar,
              });
              aEnc.encode(ad);
              ad.close();
            }
            await aEnc.flush();
            aEnc.close();
          }
          muxer.finalize();
          resultBlob = new Blob([target.buffer], { type: 'video/mp4' });
          ext = 'mp4';
          formatBadge.textContent = 'MP4 (H.264)';
        }
      }

      // Graceful WebM fallback if WebCodecs H.264 isn't available
      if (!usedMp4) {
        if (typeof MediaRecorder === 'undefined') throw new Error('Video export not supported');
        ext = 'webm';
        formatBadge.textContent = 'WebM (VP9)';
        const stream = offCanvas.captureStream(exportFps);
        const preferred = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
        const mimeType = preferred.find((m) => MediaRecorder.isTypeSupported(m)) || '';
        const chunks: Blob[] = [];
        const mr = mimeType ? new MediaRecorder(stream, { mimeType, videoBitsPerSecond: 6_000_000 }) : new MediaRecorder(stream);
        mr.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) chunks.push(ev.data); };
        const stopped = new Promise<void>((res) => { mr.onstop = () => res(); });
        mr.start(250);
        const stepMs = 1000 / exportFps;
        for (let i = 0; i < totalFrames; i++) {
          if (controller.signal.aborted) { mr.stop(); await stopped; throw new DOMException('Aborted', 'AbortError'); }
          const tSec = Math.min(PROMO_DURATION, i / exportFps);
          promoTime = tSec;
          applyPromoFrame(tSec);
          controls.update();
          renderer.render(scene, camera);
          drawCinemaComposite(offCtx, width, height, tSec, labelLang);
          if (cinePreviewCtx) cinePreviewCtx.drawImage(offCanvas, 0, 0, cinePreviewCanvas.width, cinePreviewCanvas.height);
          const pct = Math.round(((i + 1) / totalFrames) * 100);
          cineProgFill.style.width = `${pct}%`;
          cineProgPct.textContent = `${i + 1} / ${totalFrames} · ${pct}%`;
          await new Promise<void>((r) => window.setTimeout(r, stepMs));
        }
        mr.stop();
        await stopped;
        resultBlob = new Blob(chunks, { type: mimeType || 'video/webm' });
      }

      if (resultBlob) {
        exportDownloadUrl = URL.createObjectURL(resultBlob);
        const sizeMb = (resultBlob.size / (1024 * 1024)).toFixed(1);
        downloadLink.href = exportDownloadUrl;
        downloadLink.download = `CM-01-ABDELKADER-BAHRI-${exportRes}-${exportAspect.replace(':', 'x')}-${exportFps}fps-${labelLang}.${ext}`;
        downloadLink.textContent = uiLang === 'ar' ? `⬇ حفظ الفيديو (${sizeMb} MB)` : uiLang === 'fr' ? `⬇ Télécharger (${sizeMb} MB)` : `⬇ Download (${sizeMb} MB)`;
        downloadLink.style.display = 'inline-flex';
        startExportBtn.style.display = 'none';
        drawerStatus.textContent = uiLang === 'ar' ? '✓ فيديو سلس جاهز للتحميل' : uiLang === 'fr' ? '✓ Vidéo prête à télécharger' : '✓ Smooth video ready';
      }
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) {
        drawerStatus.textContent = err instanceof Error ? err.message : 'Export error';
      }
    } finally {
      exportAbort = null;
      isExporting = false;
      startExportBtn.disabled = false;
      cineProgCard.classList.remove('open');
      recDot.classList.remove('on');
      recBtn.classList.remove('active');
      cinemaAudio?.setMuted(!includeMusic);
      if (promoActive) updatePreviewViewportSize();
    }
  }

  const finishRecording = () => {
    exportAbort?.abort();
  };

  function stopPromo() {
    promoActive = false;
    promoPlaying = false;
    promoTime = 0;
    exportAbort?.abort();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    cinemaAudio?.stop();
    cinemaAudio = null;
    window.clearTimeout(chromeHideTimer);
    cinemaEl.classList.remove('chrome-on');
    root.classList.remove('cinema-mode');
    cinemaEl.classList.remove('open');
    promoBtn.classList.remove('active');
    camera.fov = savedFov;
    onResize();
    resetTransforms();
    syncStageUI();
    syncLanguage();
  }

  function startPromo(openExportPanel: boolean) {
    cadCycleActive = false;
    autoPlaySequence = false;
    activeStage = 0;
    cadCycleBtn.classList.remove('active');
    autoBtn.classList.remove('active');
    stageBtns.forEach((b) => b.classList.remove('active'));
    tween = null;
    resetTransforms();
    applyCadColorMode(true);

    savedCanvasW = viewport.clientWidth || window.innerWidth;
    savedCanvasH = Math.max(1, viewport.clientHeight || window.innerHeight);
    savedFov = camera.fov;
    savedAspect = camera.aspect;

    labelLang = lang === 'ar' ? 'ar' : 'en';
    promoTime = 0;
    lastSpokenChapterId = '';
    promoActive = true;
    promoPlaying = !openExportPanel;
    showSettingsDrawer = openExportPanel;
    cineDrawer.classList.toggle('open', showSettingsDrawer);
    cineSettingsBtn.classList.toggle('active', showSettingsDrawer);

    if (typeof document !== 'undefined' && document.fonts?.load) {
      void Promise.all([
        document.fonts.load('400 64px "Great Vibes"'),
        document.fonts.load('700 48px "Cinzel"'),
      ]).catch(() => {});
    }

    cinemaAudio = new CinematicAudio();
    if (includeMusic && promoPlaying) cinemaAudio.start(true);
    else cinemaAudio.setMuted(!includeMusic);

    root.classList.add('cinema-mode');
    cinemaEl.classList.add('open');
    promoBtn.classList.add('active');
    updatePreviewViewportSize();
    syncDirectorUI();
    syncLanguage();
    pokeCinemaChrome();
  }

  // Engineering CAD Dock (Explode + Section Cut + CAD Edges + Presets)
  const dock = document.createElement('div');
  dock.className = 'cm01-dock';
  const presetBtns = new Map<PresetId, HTMLButtonElement>();
  CAMERA_PRESETS.forEach((p) => {
    const b = mkBtn(p.label[lang], () => {
      cadCycleActive = false;
      cadCycleBtn.classList.remove('active');
      if (p.id === 'exploded') {
        autoPlaySequence = false;
        activeStage = 0;
        autoBtn.classList.remove('active');
        stageBtns.forEach((sb) => sb.classList.remove('active'));
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        workbenchGroup.visible = !cadMode;
        targetExplode = 1;
        expSlider.value = '100';
        expVal.textContent = '100%';
        syncStageUI();
      } else if (p.id === 'press') {
        resetTransforms();
        activeStage = 0;
        autoPlaySequence = false;
        pressVisible = true;
        pressGroup.visible = true;
        workbenchGroup.visible = false;
        pressBtn.classList.add('active');
      } else if (p.id === 'cavity') {
        enterStage(1, false);
        return;
      } else if (p.id === 'case') {
        enterStage(6, false);
        return;
      } else if (p.id === 'core') {
        autoPlaySequence = false;
        activeStage = 0;
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        workbenchGroup.visible = !cadMode;
        bSideMaster.position.z = -125 * MM;
        cavityPlateGroup.visible = false;
        topClampGroup.visible = false;
        locatingRingGroup.visible = false;
        frontBoltsGroup.visible = false;
        moldedCaseGroup.visible = false;
      } else {
        autoPlaySequence = false;
        activeStage = 0;
        autoBtn.classList.remove('active');
        stageBtns.forEach((sb) => sb.classList.remove('active'));
        resetTransforms();
        pressVisible = false;
        pressGroup.visible = false;
        pressBtn.classList.remove('active');
        workbenchGroup.visible = !cadMode;
        targetExplode = 0;
        currentExplode = 0;
        expSlider.value = '0';
        expVal.textContent = '0%';
        syncStageUI();
      }
      moveCamera(p.pos, p.target, 0.9);
      presetBtns.forEach((btn, id) => btn.classList.toggle('active', id === p.id));
    });
    presetBtns.set(p.id, b);
    dock.appendChild(b);
  });

  const expLabel = document.createElement('span');
  expLabel.className = 'cm01-badge';
  const expSlider = document.createElement('input');
  expSlider.type = 'range';
  expSlider.min = '0';
  expSlider.max = '100';
  expSlider.value = '0';
  expSlider.className = 'cm01-slider';
  const expVal = document.createElement('span');
  expVal.className = 'cm01-badge';
  expVal.textContent = '0%';
  expSlider.oninput = () => {
    cadCycleActive = false;
    cadCycleBtn.classList.remove('active');
    autoPlaySequence = false;
    activeStage = 0;
    autoBtn.classList.remove('active');
    stageBtns.forEach((b) => b.classList.remove('active'));
    setMoldHalvesVisible(true);
    moldRoot.position.set(0, 0, 0);
    moldRoot.rotation.set(0, 0, 0);
    moldedCaseGroup.rotation.set(0, 0, 0);
    pressVisible = false;
    pressGroup.visible = false;
    pressBtn.classList.remove('active');
    workbenchGroup.visible = !cadMode;
    syncStageUI();
    targetExplode = Number(expSlider.value) / 100;
    expVal.textContent = `${expSlider.value}%`;
  };

  const secBtn = mkBtn('', () => {
    const order: SectionAxis[] = ['off', 'x', 'y', 'z'];
    sectionAxis = order[(order.indexOf(sectionAxis) + 1) % order.length];
    secSlider.style.display = sectionAxis === 'off' ? 'none' : 'inline-block';
    secBtn.classList.toggle('active', sectionAxis !== 'off');
    syncSecLabel();
    applySectionPlane();
  });
  const secSlider = document.createElement('input');
  secSlider.type = 'range';
  secSlider.min = '-100';
  secSlider.max = '100';
  secSlider.value = '0';
  secSlider.className = 'cm01-slider';
  secSlider.style.width = '80px';
  secSlider.style.display = 'none';
  secSlider.oninput = () => { sectionOffset = Number(secSlider.value) / 100; applySectionPlane(); };

  const cadBtn = mkBtn('', () => {
    setCadMode(!cadMode);
    workbenchGroup.visible = !cadMode && !pressVisible;
    cadBtn.classList.toggle('active', cadMode);
  });

  dock.append(expLabel, expSlider, expVal, secBtn, secSlider, cadBtn);
  bottom.append(statusRow, stageRow, dock);
  root.appendChild(bottom);

  // Click-to-Inspect BOM Card
  const specCard = document.createElement('div');
  specCard.style.cssText = 'position:absolute;left:14px;bottom:148px;z-index:25;max-width:310px;padding:10px 12px;border-radius:10px;background:rgba(10,18,28,0.95);border:1px solid rgba(77,163,255,0.48);color:#e6f1fb;font-size:11px;line-height:1.45;display:none;box-shadow:0 8px 24px rgba(0,0,0,0.45);';
  const specHead = document.createElement('div');
  specHead.style.cssText = 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;';
  const specTitle = document.createElement('strong');
  const specClose = document.createElement('button');
  specClose.type = 'button';
  specClose.textContent = '×';
  specClose.style.cssText = 'cursor:pointer;background:transparent;border:none;color:#9cc9ff;font-size:15px;padding:0 3px;';
  specClose.onclick = () => { specCard.style.display = 'none'; };
  specHead.append(specTitle, specClose);
  const specMat = document.createElement('div');
  specMat.style.color = '#86c5ff';
  const specDim = document.createElement('div');
  specDim.style.cssText = 'color:#cbd5e1;font-family:"JetBrains Mono",monospace;font-size:10px;margin-top:2px;';
  specCard.append(specHead, specMat, specDim);
  root.appendChild(specCard);

  const syncSecLabel = () => {
    secBtn.textContent = sectionAxis === 'off' ? (lang === 'ar' ? 'قطع هندسي' : 'Section Cut') : `${lang === 'ar' ? 'قطع' : 'Cut'} ${sectionAxis.toUpperCase()}`;
  };
  const syncStageUI = () => {
    cadCycleBtn.textContent = cadCycleActive
      ? (lang === 'ar' ? '⏸ دورة CAD الكاملة' : '⏸ CAD Full Cycle')
      : (lang === 'ar' ? '▶ دورة CAD الكاملة' : '▶ CAD Full Cycle');
    autoBtn.textContent = autoPlaySequence
      ? (lang === 'ar' ? 'إيقاف المحاكاة' : 'Stop Full Sim')
      : (lang === 'ar' ? '▶ تشغيل المراحل الست كاملة' : '▶ Run All 6 Stages');
    stageText.textContent = STAGE_META[activeStage][lang];
  };
  const syncLanguage = () => {
    subEl.textContent = lang === 'ar'
      ? 'محاكاة قالب الحقن الكاملة (6 مراحل + تصميم CAD) • CNC: ABDELKADER BAHRI'
      : '6-Stage Injection Mold + CAD Color View • CNC: ABDELKADER BAHRI';
    cadColorBtn.textContent = cadColorMode
      ? (lang === 'ar' ? 'تصميم CAD شفاف' : 'CAD Color View')
      : (lang === 'ar' ? 'فولاذ المصنع' : 'Factory Steel');
    pressBtn.textContent = lang === 'ar' ? 'المكبس' : 'Press';
    rotBtn.textContent = lang === 'ar' ? 'دوران' : 'Orbit';
    langBtn.textContent = lang === 'ar' ? 'EN' : 'عربي';
    expLabel.textContent = lang === 'ar' ? 'التفكيك:' : 'Explode:';
    cadBtn.textContent = lang === 'ar' ? 'حواف CAD' : 'CAD Edges';
    promoBtn.textContent = promoActive
      ? (lang === 'ar' ? '⏹ إيقاف الإعلان' : '⏹ Stop Cinema')
      : (lang === 'ar' ? '🎬 فيديو إعلاني' : '🎬 Cinema Ad');
    recBtn.textContent = isExporting
      ? (lang === 'ar' ? '⏺ جارٍ التصدير...' : '⏺ Exporting...')
      : (lang === 'ar' ? '⚙ تصدير فيديو' : '⚙ Export Video');
    syncDirectorUI();
    CAMERA_PRESETS.forEach((p) => { const b = presetBtns.get(p.id); if (b) b.textContent = p.label[lang]; });
    ([1, 2, 3, 4, 5, 6] as StageId[]).forEach((sid) => {
      const b = stageBtns.get(sid);
      if (b) b.textContent = STAGE_META[sid][lang === 'ar' ? 'shortAr' : 'shortEn'];
    });
    syncSecLabel();
    syncStageUI();
  };
  syncLanguage();

  // --- Camera Tween ---
  let tween: { startPos: THREE.Vector3; endPos: THREE.Vector3; startTgt: THREE.Vector3; endTgt: THREE.Vector3; t: number; dur: number } | null = null;
  const moveCamera = (pos: [number, number, number], target: [number, number, number], dur = 0.9) => {
    tween = { startPos: camera.position.clone(), endPos: new THREE.Vector3(...pos), startTgt: controls.target.clone(), endTgt: new THREE.Vector3(...target), t: 0, dur };
  };
  controls.addEventListener('start', () => { tween = null; });

  // --- Raycast Click-to-Inspect ---
  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  let downPos = { x: 0, y: 0 };
  const onPointerDown = (e: PointerEvent) => { downPos = { x: e.clientX, y: e.clientY }; };
  const onPointerUp = (e: PointerEvent) => {
    if (Math.hypot(e.clientX - downPos.x, e.clientY - downPos.y) > 5) return;
    const rect = renderer.domElement.getBoundingClientRect();
    pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
    const hits = raycaster.intersectObjects(moldRoot.children, true);
    const hit = hits.find((h) => h.object instanceof THREE.Mesh && h.object.visible && h.object !== moltenOverlay);
    if (!hit) { specCard.style.display = 'none'; return; }
    let node: THREE.Object3D | null = hit.object;
    while (node) {
      const found = PART_SPECS.find((p) => p.group === node);
      if (found) {
        specTitle.textContent = found[lang];
        specMat.textContent = found.mat;
        specDim.textContent = found.spec;
        specCard.style.display = 'block';
        return;
      }
      node = node.parent;
    }
  };
  renderer.domElement.addEventListener('pointerdown', onPointerDown);
  renderer.domElement.addEventListener('pointerup', onPointerUp);

  const stageEase = (p: number, a: number, b: number) => {
    const x = THREE.MathUtils.clamp((p - a) / Math.max(0.0001, b - a), 0, 1);
    return x * x * (3 - 2 * x);
  };

  // --- Full Sequential SolidWorks Explode ---
  const applyExplode = (p: number) => {
    const sBolts = stageEase(p, 0.00, 0.24);
    const sLoc = stageEase(p, 0.10, 0.34);
    const sTopClamp = stageEase(p, 0.18, 0.44);
    const sCooling = stageEase(p, 0.14, 0.40);
    const sSliders = stageEase(p, 0.22, 0.50);
    const sBush = stageEase(p, 0.30, 0.56);
    const sCase = stageEase(p, 0.38, 0.66);
    const sBOpen = stageEase(p, 0.42, 0.78);
    const sPillars = stageEase(p, 0.32, 0.60);
    const sSprings = stageEase(p, 0.30, 0.56);
    const sSupport = stageEase(p, 0.50, 0.80);
    const sRisers = stageEase(p, 0.58, 0.88);
    const sEjBox = stageEase(p, 0.64, 0.94);
    const sRearClamp = stageEase(p, 0.72, 1.00);
    const sRearBolts = stageEase(p, 0.00, 0.24);

    frontBoltsGroup.position.z = 118 * MM * sBolts;
    for (const b of frontBoltMeshes) b.rotation.z = sBolts * Math.PI * 8;
    locatingRingGroup.position.z = 90 * MM * sLoc;
    topClampGroup.position.z = 60 * MM * sTopClamp;
    guideBushingsGroup.position.z = 26 * MM * sBush;
    // A-side plugs stay coplanar with CAV-A (z = +18 mm) while pulling radially outward!
    coolingFittingsGroup.position.z = 18 * MM * sCase;
    coolingFittingsGroup.children.forEach((child) => {
      const side = child.position.x >= 0 ? 1 : -1;
      child.position.x = side * (PLATE_W * 0.5 + 2.5 + 36 * sCooling) * MM;
    });
    // B-side plugs stay coplanar with CORE-B (inside bSideMaster!) while pulling radially outward!
    coolingFittingsB.children.forEach((child) => {
      const side = child.position.x >= 0 ? 1 : -1;
      child.position.x = side * (PLATE_W * 0.5 + 2.5 + 36 * sCooling) * MM;
    });
    // Sliders stay coplanar with CAV-A pockets while retracting radially!
    sliderTopGroup.position.set(0, 48 * MM * sSliders, 18 * MM * sCase);
    sliderRightGroup.position.set(56 * MM * sSliders, 0, 18 * MM * sCase);
    sliderLeftGroup.position.set(-56 * MM * sSliders, 0, 18 * MM * sCase);
    cavityPlateGroup.position.z = 18 * MM * sCase;
    moldedCaseGroup.position.z = -18 * MM * sCase;

    bSideMaster.position.z = -56 * MM * sBOpen;
    guidePillarsGroup.position.z = -24 * MM * sPillars;
    // Yellow wear pads pop just in front of CORE-B parting face (NEVER floating into cavity!)
    wearPadsGroup.position.z = 14 * MM * sSprings;
    // Blue coil springs stay strictly centered inside the growing gap between SUPP-P & EJECT-RET!
    const suppShift = -28 * sSupport;
    const ejShift = -84 * sEjBox;
    yellowSpringsGroup.position.z = ((suppShift + ejShift) * 0.5) * MM;
    supportPlateGroup.position.z = suppShift * MM;
    risersGroup.position.z = -56 * MM * sRisers;
    ejectorBoxGroup.position.z = ejShift * MM;
    rearClampGroup.position.z = -114 * MM * sRearClamp;
    rearBoltsGroup.position.z = -230 * MM * sRearBolts;
    for (const b of rearBoltMeshes) b.rotation.z = sRearBolts * Math.PI * 10;
  };

  // --- Exact 6-Stage Reference Video Simulation Engine ---
  const applyVideoStage = (s: StageId, dt: number) => {
    const dur = STAGE_META[s].duration;
    stageElapsed += dt;
    const u = THREE.MathUtils.clamp(stageElapsed / dur, 0, 1);
    progFill.style.width = `${Math.round(u * 100)}%`;

    if (s === 1) {
      // Workbench Inspection (ref 00:00–00:02): A-side cavity open toward -Z, B-side resting beside it on the left
      pressVisible = false;
      pressGroup.visible = false;
      workbenchGroup.visible = !cadMode;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(true);
      bSideMaster.position.set(-5.8, 0, -0.4);
      moldedCaseGroup.visible = false;
      sliderTopGroup.position.y = (Math.sin(u * Math.PI) * 14) * MM;
      sliderRightGroup.position.x = (Math.sin(u * Math.PI) * 10) * MM;
      sliderLeftGroup.position.x = -(Math.sin(u * Math.PI) * 10) * MM;
    } else if (s === 2) {
      // Manual Closing of Both Mold Halves onto Guide Pillars (ref 00:03–00:04)
      pressVisible = false;
      pressGroup.visible = false;
      workbenchGroup.visible = !cadMode;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(true);
      const slideIn = stageEase(u, 0.0, 0.48);
      const closeZ = stageEase(u, 0.45, 0.90);
      bSideMaster.position.set(-(1 - slideIn) * 5.8, 0, -(1 - closeZ) * 125 * MM);
      moldedCaseGroup.visible = false;
    } else if (s === 3) {
      // Crane Hook Loading into Horizontal Gray Press + Symmetrical Blue Hydraulic Clamps Locking (ref 00:05!)
      pressVisible = true;
      pressGroup.visible = true;
      workbenchGroup.visible = false;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      const drop = stageEase(u, 0.0, 0.55);
      const liftHook = stageEase(u, 0.65, 1.0);
      const clamp = stageEase(u, 0.52, 0.88);
      moldRoot.position.y = (1 - drop) * 2.1;
      craneHookGroup.position.y = (1 - drop) * 2.1 + liftHook * 2.4;
      blueClamps.forEach((cg, idx) => {
        const sp = clampSpecs[idx];
        cg.position.set(sp.x + sp.side * (1 - clamp) * 0.85, sp.y, sp.z);
      });
      moldedCaseGroup.visible = false;
    } else if (s === 4) {
      // Live Multi-Stage Molten PC/TPU Injection & Rapid Water-Channel Cooling
      pressVisible = true;
      pressGroup.visible = true;
      workbenchGroup.visible = false;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      craneHookGroup.position.y = 2.4;
      moldedCaseGroup.visible = true;
      const injInfo = applyInjectionPhase(u, true, stageElapsed);
      stageText.textContent = lang === 'ar' ? injInfo.labelAr : injInfo.labelEn;
    } else if (s === 5) {
      // Automatic Mold Open: Moving Platen + Rear Clamps + B-Side Retract, Sliders Retract, Ejector Pins Release Case (ref 00:07–00:09!)
      pressVisible = true;
      pressGroup.visible = true;
      workbenchGroup.visible = false;
      pressBtn.classList.add('active');
      setMoldHalvesVisible(true);
      craneHookGroup.position.y = 2.4;
      moldedCaseGroup.visible = true;
      const op = stageEase(u, 0.0, 0.5);
      const ej = stageEase(u, 0.52, 0.9);
      const openDist = op * 145 * MM;
      bSideMaster.position.z = -openDist;
      movingPlaten.position.z = -3.514 - openDist;
      blueClamps.forEach((cg, idx) => {
        const sp = clampSpecs[idx];
        cg.position.set(sp.x, sp.y, sp.sideZ === -1 ? sp.z - openDist : sp.z);
      });
      sliderTopGroup.position.y = op * 36 * MM;
      sliderRightGroup.position.x = op * 36 * MM;
      sliderLeftGroup.position.x = -op * 36 * MM;
      // Exact collision-free 22.0 mm working stroke (stops 7.5 mm shy of SUPP-P) + real helical spring compression!
      const ejStrokeMM = ej * 22.0;
      ejectorBoxGroup.position.z = ejStrokeMM * MM;
      const springLen = SPRING_FREE_LEN - ejStrokeMM;
      const springCenterZ = ((-95.6 + ejStrokeMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
      moldedCaseGroup.position.z = -openDist + ej * 52 * MM;
      matMoltenResin.opacity = 0;
    } else if (s === 6) {
      // Clear Smartphone Case Optical QC Macro Inspection — Unobstructed Center Showcase (ref 00:10–00:12!)
      pressVisible = false;
      pressGroup.visible = false;
      workbenchGroup.visible = false;
      pressBtn.classList.remove('active');
      setMoldHalvesVisible(false);
      moldedCaseGroup.visible = true;
      moldedCaseGroup.position.set(0, 0, 0);
      moldedCaseGroup.rotation.y = Math.sin(u * Math.PI * 2) * 0.72;
      moldedCaseGroup.rotation.x = Math.sin(u * Math.PI) * -0.16;
    }

    if (stageElapsed >= dur) {
      if (autoPlaySequence) {
        if (s < 6) enterStage((s + 1) as StageId, true);
        else {
          stageElapsed = dur;
          autoPlaySequence = false;
          autoBtn.classList.remove('active');
          syncStageUI();
        }
      } else {
        stageElapsed = dur;
      }
    }
  };

  // Sync CAD Cycle button label + smooth jump-free loop (Closed → Live Injection & Cooling → Open + Sliders → 22 mm Eject → Retract → Close → Disassembly → Reassemble)
  const applyCadCycleFrame = (t: number) => {
    const CYCLE = 30.0;
    const u = (t % CYCLE) / CYCLE;
    progFill.style.width = `${Math.round(u * 100)}%`;
    resetTransforms();
    workbenchGroup.visible = false;
    pressGroup.visible = false;
    moldedCaseGroup.visible = true;

    const setSpringCompression = (ejMM: number) => {
      const springLen = SPRING_FREE_LEN - ejMM;
      const springCenterZ = ((-95.6 + ejMM) + (-67.1)) * 0.5;
      blueCoilSprings.forEach((coil) => {
        coil.scale.z = springLen / SPRING_FREE_LEN;
        coil.position.z = springCenterZ * MM;
      });
    };

    if (u < 0.08) {
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? '1/5 القالب مغلق بالكامل — CM-01 • MADE IN TUNISIA' : '1/5 Closed Mold Assembly — CM-01 • MADE IN TUNISIA';
    } else if (u < 0.34) {
      // Live gradual X-ray cutaway injection & thermal cooling right inside the default loop!
      const injU = (u - 0.08) / 0.26;
      const injInfo = applyInjectionPhase(injU, true, t);
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? `${injInfo.tempC}°C · ${injInfo.pressMPa} MPa — حقن شفاف X-Ray وتبريد القالب` : `${injInfo.tempC}°C · ${injInfo.pressMPa} MPa — X-Ray Melt Flow & Cooling`;
    } else if (u < 0.46) {
      const op = stageEase(u, 0.34, 0.44);
      bSideMaster.position.z = -op * 125 * MM;
      sliderTopGroup.position.y = op * 32 * MM;
      sliderRightGroup.position.x = op * 32 * MM;
      sliderLeftGroup.position.x = -op * 32 * MM;
      moldedCaseGroup.position.z = -op * 55 * MM;
      expSlider.value = '0';
      expVal.textContent = '0%';
      stageText.textContent = lang === 'ar' ? '3/5 فتح القالب وسحب المنزلقات عبر مسامير الكام 20°' : '3/5 Mold Opening & 20° Horn-Pin Slider Retraction';
    } else if (u < 0.54) {
      const ej = stageEase(u, 0.46, 0.53);
      const ejMM = ej * 22.0;
      bSideMaster.position.z = -125 * MM;
      sliderTopGroup.position.y = 32 * MM;
      sliderRightGroup.position.x = 32 * MM;
      sliderLeftGroup.position.x = -32 * MM;
      ejectorBoxGroup.position.z = ejMM * MM;
      setSpringCompression(ejMM);
      moldedCaseGroup.position.z = -55 * MM + ej * 30 * MM;
      stageText.textContent = lang === 'ar' ? '4/5 شوط الدفع الحقيقي 22 mm وانضغاط النوابض الحلزونية' : '4/5 Real 22.0 mm Ejection Stroke & Coil Compression';
    } else if (u < 0.61) {
      const ret = 1 - stageEase(u, 0.54, 0.60);
      const ejMM = ret * 22.0;
      bSideMaster.position.z = -125 * MM;
      sliderTopGroup.position.y = 32 * MM;
      sliderRightGroup.position.x = 32 * MM;
      sliderLeftGroup.position.x = -32 * MM;
      ejectorBoxGroup.position.z = ejMM * MM;
      setSpringCompression(ejMM);
      moldedCaseGroup.position.z = -55 * MM + ret * 30 * MM;
      stageText.textContent = lang === 'ar' ? 'إرجاع إبر الدفع وتمدد النوابض الحلزونية...' : 'Retracting Ejector Pins & Decompressing Coils...';
    } else if (u < 0.68) {
      const op = 1 - stageEase(u, 0.61, 0.67);
      bSideMaster.position.z = -op * 125 * MM;
      sliderTopGroup.position.y = op * 32 * MM;
      sliderRightGroup.position.x = op * 32 * MM;
      sliderLeftGroup.position.x = -op * 32 * MM;
      moldedCaseGroup.position.z = -op * 55 * MM;
      stageText.textContent = lang === 'ar' ? 'إغلاق القالب ومحاذاة المنزلقات...' : 'Closing Mold & Locking Cam Sliders...';
    } else if (u < 0.86) {
      const ex = stageEase(u, 0.68, 0.84);
      applyExplode(ex);
      expSlider.value = String(Math.round(ex * 100));
      expVal.textContent = `${Math.round(ex * 100)}%`;
      stageText.textContent = lang === 'ar' ? '5/5 تفكيك تسلسلي كامل لجميع الألواح والمسامير' : '5/5 Full Sequential Disassembly — All Plates & Bolts';
    } else {
      const cl = 1 - stageEase(u, 0.86, 0.99);
      applyExplode(cl);
      expSlider.value = String(Math.round(cl * 100));
      expVal.textContent = `${Math.round(cl * 100)}%`;
      stageText.textContent = lang === 'ar' ? 'إعادة التجميع والمحاذاة على أعمدة التوجيه...' : 'Reassembling & Aligning on H7/g6 Guide Pillars...';
    }
  };

  // Start straight in exact Upmold CAD Color Engineering View with smooth looping CAD Cycle!
  applyCadColorMode(true);
  cadCycleBtn.classList.add('active');
  cadCycleBtn.textContent = lang === 'ar' ? '⏸ دورة CAD الكاملة' : '⏸ CAD Full Cycle';
  syncLanguage();
  activeStage = 0;
  workbenchGroup.visible = false;
  camera.position.set(8.6, 4.1, 7.6);
  controls.target.set(0.0, -0.1, -1.5);
  syncStageUI();

  const onResize = () => {
    if (promoActive) {
      if (!isExporting) updatePreviewViewportSize();
      return;
    }
    const w = Math.max(1, viewport.clientWidth || window.innerWidth);
    const h = Math.max(1, viewport.clientHeight || window.innerHeight);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    renderer.setSize(w, h);
  };
  const onCinemaKeyDown = (e: KeyboardEvent) => {
    if (!promoActive || isExporting) return;
    if (e.key === 'Escape') {
      stopPromo();
    } else if (e.key === ' ' && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      if (promoTime >= PROMO_DURATION - 0.05) { promoTime = 0; lastSpokenChapterId = ''; }
      promoPlaying = !promoPlaying;
      if (promoPlaying && includeMusic) cinemaAudio?.start(true);
      syncDirectorUI();
      pokeCinemaChrome();
    }
  };
  window.addEventListener('resize', onResize);
  window.addEventListener('keydown', onCinemaKeyDown);

  let raf = 0;
  let last = performance.now();
  const animate = (now: number) => {
    if (destroyed) return;
    raf = requestAnimationFrame(animate);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
    last = now;

    if (tween) {
      tween.t += dt / tween.dur;
      const k = Math.min(1, tween.t);
      const e = k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2;
      camera.position.lerpVectors(tween.startPos, tween.endPos, e);
      controls.target.lerpVectors(tween.startTgt, tween.endTgt, e);
      if (k >= 1) tween = null;
    }

    if (promoActive) {
      if (!isExporting) {
        if (promoPlaying) {
          promoTime += dt;
          if (promoTime >= PROMO_DURATION) {
            promoTime = PROMO_DURATION;
            promoPlaying = false;
            syncDirectorUI();
            pokeCinemaChrome();
          }
          const chNow = getMoldChapterAt(promoTime);
          cinemaAudio?.onSceneTransition(chNow.id);
          speakChapter(chNow);
        }
        applyPromoFrame(promoTime);
        controls.update();
        renderer.render(scene, camera);
        renderLiveCallouts();
      }
      return;
    } else if (cadCycleActive && activeStage === 0) {
      cadCycleTime += dt;
      applyCadCycleFrame(cadCycleTime);
    } else if (activeStage !== 0) {
      applyVideoStage(activeStage, dt);
    } else if (targetExplode > 0.001 || currentExplode > 0.001) {
      currentExplode = THREE.MathUtils.lerp(currentExplode, targetExplode, Math.min(1, dt * 6));
      if (Math.abs(currentExplode - targetExplode) < 0.0005) currentExplode = targetExplode;
      applyExplode(currentExplode);
      moldedCaseGroup.visible = true;
      resetInjectionVisuals();
      progFill.style.width = `${Math.round(currentExplode * 100)}%`;
    }

    controls.update();
    renderer.render(scene, camera);
  };
  raf = requestAnimationFrame(animate);

  return () => {
    destroyed = true;
    finishRecording();
    if (exportDownloadUrl) URL.revokeObjectURL(exportDownloadUrl);
    cinemaAudio?.stop();
    try { window.speechSynthesis?.cancel(); } catch { /* ignore */ }
    window.clearTimeout(chromeHideTimer);
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('keydown', onCinemaKeyDown);
    renderer.domElement.removeEventListener('pointerdown', onPointerDown);
    renderer.domElement.removeEventListener('pointerup', onPointerUp);
    controls.dispose();
    envTex.dispose();
    pmrem.dispose();
    renderer.dispose();
    styleEl.remove();
    root.remove();
  };
}
