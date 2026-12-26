export type CinematicSceneId =
  | 'intro'
  | 'silhouette'
  | 'orbit'
  | 'engravings'
  | 'heart'
  | 'exploded'
  | 'explanation'
  | 'reassembly'
  | 'caseback'
  | 'signature';

export type ExportResolution = '1080p' | '4k';
export type ExportAspect = '16:9' | '9:16';
export type ExportFps = 30 | 60;
export type SubtitleMode = 'ar' | 'en' | 'off';

export interface CinematicSceneSpec {
  id: CinematicSceneId;
  index: string;
  startSec: number;
  endSec: number;
  title: {
    en: string;
    ar: string;
  };
  subtitle: {
    en: string;
    ar: string;
  };
}

export interface EngineeringCallout {
  anchorKey:
    | 'sapphire'
    | 'barrel'
    | 'center'
    | 'tourbillon'
    | 'balance'
    | 'escape'
    | 'rotor'
    | 'case'
    | 'engravingTop'
    | 'engravingBottom'
    | 'sideSignature'
    | 'casebackEngraving';
  label: {
    en: string;
    ar: string;
  };
  detail: {
    en: string;
    ar: string;
  };
  side: 'left' | 'right';
  slotY: number; // Normalized screen Y (0..1)
}

export interface CinematicExportOptions {
  resolution: ExportResolution;
  aspect: ExportAspect;
  fps: ExportFps;
  includeMusic: boolean;
  includeVoiceover: boolean;
  subtitles: SubtitleMode;
}

export type DirectorAnchorKey = EngineeringCallout['anchorKey'];

export interface CinematicEngineAdapter {
  getCanvas(): HTMLCanvasElement;
  enterDirectorMode(): void;
  exitDirectorMode(): void;
  setExportViewport(width: number, height: number): void;
  setExportRenderMode(enabled: boolean): void;
  resetDirectorSimulation(): void;
  applyDirectorFrame(
    state: {
      cameraPos: [number, number, number];
      cameraTarget: [number, number, number];
      watchRotY: number;
      watchRotX: number;
      explode: number;
      exposure: number;
      gearSpeed: number;
      balanceSpeed: number;
    },
    dt: number
  ): void;
  getPartScreenAnchor(
    key: DirectorAnchorKey,
    width: number,
    height: number
  ): { x: number; y: number } | null;
}

export const TOTAL_AD_DURATION_SEC = 56.0;

export const CINEMATIC_SCENES: CinematicSceneSpec[] = [
  {
    id: 'intro',
    index: '01',
    startSec: 0.0,
    endSec: 5.0,
    title: {
      en: 'NIAPOLOR AWAKENS',
      ar: 'ظهور NIAPOLOR',
    },
    subtitle: {
      en: 'From pure darkness emerges NIAPOLOR AM-01 — an original architectural creation.',
      ar: 'من قلب الظلام تولد NIAPOLOR AM-01 — تحفة معمارية ميكانيكية فريدة.',
    },
  },
  {
    id: 'silhouette',
    index: '02',
    startSec: 5.0,
    endSec: 10.0,
    title: {
      en: 'NEW SILHOUETTE',
      ar: 'الهيكل الجديد',
    },
    subtitle: {
      en: 'Brushed silver Grade 5 titanium, pierced octagonal lugs, and a forged carbon bezel with six hex bolts.',
      ar: 'تيتانيوم فضي Grade 5 مصقول، عروات ثمانية مفرغة، وإطار من الكربون المطروق بستة مسامير سداسية.',
    },
  },
  {
    id: 'orbit',
    index: '03',
    startSec: 10.0,
    endSec: 15.5,
    title: {
      en: '360° ARCHITECTURAL ORBIT',
      ar: 'جولة 360 درجة',
    },
    subtitle: {
      en: 'Large fluted crown with burnt-orange turbine core, twin angular guards, and ballistic carbon-weave strap.',
      ar: 'تاج جانبي مسنن بقلب توربيني برتقالي، واقيات هندسية مزدوجة، وسوار مطاطي مطعّم بألياف الكربون.',
    },
  },
  {
    id: 'engravings',
    index: '04',
    startSec: 15.5,
    endSec: 22.0,
    title: {
      en: 'ENGRAVED SIGNATURE',
      ar: 'النقش المحفور',
    },
    subtitle: {
      en: 'True CNC-engraved titanium reliefs bearing the signature of designer Abdelkader Bahri.',
      ar: 'نقش معدني حقيقي داخل التيتانيوم يحمل توقيع المصمم عبد القادر بحري.',
    },
  },
  {
    id: 'heart',
    index: '05',
    startSec: 22.0,
    endSec: 28.0,
    title: {
      en: 'THE MECHANICAL HEART',
      ar: 'القلب الميكانيكي',
    },
    subtitle: {
      en: 'Eleven mathematically meshing wheels drive the Flying Tourbillon and blued hairspring.',
      ar: 'أحد عشر ترساً متشابكاً بدقة رياضية تدير التوربيون الطائر والنابض الشعري المزرق.',
    },
  },
  {
    id: 'exploded',
    index: '06',
    startSec: 28.0,
    endSec: 34.0,
    title: {
      en: 'SEQUENTIAL EXPLODED VIEW',
      ar: 'التفكيك الهندسي',
    },
    subtitle: {
      en: 'Domed sapphire, forged carbon bezel, skeleton dial, gears, bridges, and rotor separate along one true axis.',
      ar: 'الزجاج المقبب، الإطار الكربوني، الميناء المفرغ، التروس، الجسور، والدوار تنفصل على محور هندسي واحد.',
    },
  },
  {
    id: 'explanation',
    index: '07',
    startSec: 34.0,
    endSec: 40.5,
    title: {
      en: 'ENGINEERING EXPLORATION',
      ar: 'استكشاف الهندسة',
    },
    subtitle: {
      en: 'Every wheel connects by exact tooth ratio — transmitting power from barrel to escapement.',
      ar: 'كل ترس مرتبط بنسبة أسنان دقيقة لنقل الطاقة من البرميل إلى الميزان.',
    },
  },
  {
    id: 'reassembly',
    index: '08',
    startSec: 40.5,
    endSec: 45.5,
    title: {
      en: 'AUTOMATIC REASSEMBLY',
      ar: 'إعادة التجميع',
    },
    subtitle: {
      en: 'Each layer locks seamlessly back into its slim 0.40 architectural chassis.',
      ar: 'تعود كل طبقة بدقة متناهية إلى الهيكل المعماري النحيف لتستأنف الساعة نبضها.',
    },
  },
  {
    id: 'caseback',
    index: '09',
    startSec: 45.5,
    endSec: 50.5,
    title: {
      en: 'EXHIBITION CASEBACK',
      ar: 'الغطاء الخلفي المحفور',
    },
    subtitle: {
      en: 'Octagonal silver exhibition caseback framing the automatic rotor and its 3D burnt-orange N emblem.',
      ar: 'غطاء خلفي ثماني شفاف من التيتانيوم الفضي يكشف الدوار الأوتوماتيكي وشعار N البرتقالي البارز.',
    },
  },
  {
    id: 'signature',
    index: '10',
    startSec: 50.5,
    endSec: 56.0,
    title: {
      en: 'DESIGNER SIGNATURE',
      ar: 'توقيع المصمم',
    },
    subtitle: {
      en: 'NIAPOLOR AM-01 — A Distinctive Mechanical Creation by Abdelkader Bahri.',
      ar: 'NIAPOLOR AM-01 — إبداع ميكانيكي متميز من تصميم عبد القادر بحري.',
    },
  },
];

export const ENGINEERING_CALLOUTS: EngineeringCallout[] = [
  {
    anchorKey: 'sapphire',
    label: { en: 'AR Sapphire Crystal', ar: 'زجاج الياقوت المعماري' },
    detail: { en: 'Low-glare optical protection', ar: 'حماية شفافة مضادة للانعكاس' },
    side: 'right',
    slotY: 0.2,
  },
  {
    anchorKey: 'barrel',
    label: { en: 'Mainspring Barrel', ar: 'برميل النابض الرئيسي' },
    detail: { en: '42 teeth · Blued mainspring', ar: '42 سناً · نابض فولاذي مزرق' },
    side: 'left',
    slotY: 0.22,
  },
  {
    anchorKey: 'center',
    label: { en: 'Center Wheel', ar: 'ترس المركز' },
    detail: { en: '32 teeth · Primary torque link', ar: '32 سناً · محور نقل العزم' },
    side: 'left',
    slotY: 0.44,
  },
  {
    anchorKey: 'tourbillon',
    label: { en: 'Flying Tourbillon Cage', ar: 'قفص التوربيون الطائر' },
    detail: { en: 'Rotating rhodium & gold carriage', ar: 'قفص دوّار من الروديوم والذهب' },
    side: 'right',
    slotY: 0.45,
  },
  {
    anchorKey: 'balance',
    label: { en: 'Balance Wheel & Hairspring', ar: 'عجلة التوازن والنابض الشعري' },
    detail: { en: 'Free-sprung oscillating regulator', ar: 'منظم متأرجح دقيق للوقت' },
    side: 'left',
    slotY: 0.68,
  },
  {
    anchorKey: 'rotor',
    label: { en: 'Automatic Winding Rotor', ar: 'الدوار الأوتوماتيكي' },
    detail: { en: 'Openworked silver & orange N emblem', ar: 'دوار فضي مفرغ بشعار N البرتقالي' },
    side: 'right',
    slotY: 0.7,
  },
];

export function getSceneAtTime(t: number): CinematicSceneSpec {
  const clamped = Math.max(0, Math.min(TOTAL_AD_DURATION_SEC - 0.001, t));
  for (let i = 0; i < CINEMATIC_SCENES.length; i++) {
    const s = CINEMATIC_SCENES[i];
    if (clamped >= s.startSec && clamped < s.endSec) return s;
  }
  return CINEMATIC_SCENES[CINEMATIC_SCENES.length - 1];
}

export function getExportDimensions(res: ExportResolution, aspect: ExportAspect): { width: number; height: number } {
  if (aspect === '9:16') {
    return res === '4k' ? { width: 2160, height: 3840 } : { width: 1080, height: 1920 };
  }
  return res === '4k' ? { width: 3840, height: 2160 } : { width: 1920, height: 1080 };
}
