import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { CSS2DObject, CSS2DRenderer } from 'three/examples/jsm/renderers/CSS2DRenderer.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import {
  createWaterDropletMaterial,
  getCategoryPalette,
} from '../shaders/waterDropletShader';
import { SCATTERING_COLORS, SCATTERING_GLSL, SUN_DIRECTION } from '../shaders/atmosphericScattering';
import { AquaticParticleSystem, type StreamCurve } from './AquaticParticleSystem';
import { getBabDisplayLabel, getBabHadiths } from '../dataLoader';
import type {
  Bab,
  BookDetail,
  BookGraph,
  BookSummary,
  Hadith,
  HoverInfo,
  Manifest,
  SceneLevel,
} from '../types';

interface SceneCallbacks {
  onLevelChange: (level: SceneLevel) => void;
  onHoverChange: (info: HoverInfo | null) => void;
  onSelectBook: (bookId: number) => void;
  onSelectBab: (book: BookDetail, bab: Bab, hadith?: Hadith) => void;
  onSelectHadithOrb: (book: BookDetail, bab: Bab, hadith: Hadith) => void;
}

interface FloatingDroplet {
  id: string;
  kind: 'hero' | 'book' | 'bab' | 'hadith';
  mesh: THREE.Mesh;
  hitMesh: THREE.Mesh;
  material: THREE.ShaderMaterial;
  basePos: THREE.Vector3;
  baseScale: number;
  phase: number;
  driftAmp: number;
  driftSpeed: number;
  labelObj?: CSS2DObject;
  labelEl?: HTMLDivElement;
  book?: BookSummary;
  bab?: Bab;
  hadith?: Hadith;
  categoryId?: string;
}

interface EdgeVisual {
  source: number;
  target: number;
  weight: number;
  line: THREE.Line;
  material: THREE.LineBasicMaterial;
}

interface RippleWave {
  mesh: THREE.Mesh;
  material: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxScale: number;
}

interface CameraTween {
  startPos: THREE.Vector3;
  endPos: THREE.Vector3;
  startTarget: THREE.Vector3;
  endTarget: THREE.Vector3;
  elapsed: number;
  duration: number;
}

export class BuhariWaterScene {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private composer!: EffectComposer;
  private bloomPass!: UnrealBloomPass;
  private outputPass!: OutputPass;
  private renderTarget!: THREE.WebGLRenderTarget;
  private seaBackdropMesh!: THREE.Mesh;
  private seaBackdropMat!: THREE.ShaderMaterial;
  private lightShaftsGroup = new THREE.Group();
  private lightShaftGeo: THREE.PlaneGeometry | null = null;
  private lightShaftMat: THREE.ShaderMaterial | null = null;
  private readonly baseBloomStrength = 0.48;
  private bloomBoost = 0;
  private aerialStart = 12.0;
  private aerialDensity = 0.024;
  private labelRenderer: CSS2DRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private pointerWorld = new THREE.Vector3();
  private isPointerInside = false;
  private pointerPlane = new THREE.Plane();
  private camDirTmp = new THREE.Vector3();

  private clock = new THREE.Clock();
  private rafId = 0;
  private frameCount = 0;

  private manifest: Manifest;
  private bookGraph: BookGraph;
  private callbacks: SceneCallbacks;

  private level: SceneLevel = 'root';
  private activeCategory = 'all';
  private currentBook: BookDetail | null = null;
  private selectedBabId: string | null = null;
  private selectedHadithId: number | null = null;

  // Groups
  private heroGroup = new THREE.Group();
  private booksGroup = new THREE.Group();
  private babsGroup = new THREE.Group();
  private hadithOrbsGroup = new THREE.Group();
  private ripplesGroup = new THREE.Group();
  private particles!: AquaticParticleSystem;

  // Shared LOD geometries
  private heroDropletGeo = new THREE.SphereGeometry(1, 72, 54);
  private dropletGeo = new THREE.SphereGeometry(1, 44, 32);
  private dropletGeoLite = new THREE.SphereGeometry(1, 24, 18);
  private hitGeo = new THREE.SphereGeometry(1, 12, 10);
  private hitMat = new THREE.MeshBasicMaterial({ visible: false });
  private rippleGeo = new THREE.RingGeometry(0.86, 1.0, 64);

  // Tracked interactive items
  private heroDroplet: FloatingDroplet | null = null;
  private heroMicroMat: THREE.ShaderMaterial | null = null;
  private heroRings: THREE.Object3D[] = [];
  private heroMicros: Array<{ mesh: THREE.Mesh; radius: number; speed: number; yAmp: number; phase: number }> = [];
  private bookDroplets: FloatingDroplet[] = [];
  private bookDropletById = new Map<number, FloatingDroplet>();
  private bookEdges: EdgeVisual[] = [];
  private babDroplets: FloatingDroplet[] = [];
  private babDropletById = new Map<string, FloatingDroplet>();
  private hadithDroplets: FloatingDroplet[] = [];
  private ripples: RippleWave[] = [];

  private hoveredDroplet: FloatingDroplet | null = null;
  private activeTween: CameraTween | null = null;

  private pointerDownPos = { x: 0, y: 0 };
  private isPointerDown = false;

  constructor(
    container: HTMLElement,
    manifest: Manifest,
    bookGraph: BookGraph,
    callbacks: SceneCallbacks
  ) {
    this.container = container;
    this.manifest = manifest;
    this.bookGraph = bookGraph;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0x073657, 0.0155);

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.1, 220);
    this.camera.position.set(0, 1.2, 13.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(pr);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    container.appendChild(this.renderer.domElement);

    // HDR Selective Bloom pipeline (UnrealBloom + ACES OutputPass)
    this.renderTarget = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(this.renderer, this.renderTarget);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), this.baseBloomStrength, 0.58, 0.72);
    this.composer.addPass(this.bloomPass);
    this.outputPass = new OutputPass();
    this.composer.addPass(this.outputPass);

    this.labelRenderer = new CSS2DRenderer();
    this.labelRenderer.setSize(w, h);
    this.labelRenderer.domElement.style.position = 'absolute';
    this.labelRenderer.domElement.style.inset = '0';
    this.labelRenderer.domElement.style.pointerEvents = 'none';
    this.labelRenderer.domElement.style.overflow = 'hidden';
    container.appendChild(this.labelRenderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.065;
    this.controls.enablePan = true;
    this.controls.minDistance = 3.2;
    this.controls.maxDistance = 72;
    this.controls.autoRotate = true;
    this.controls.autoRotateSpeed = 0.28;

    this.scene.add(this.heroGroup);
    this.scene.add(this.booksGroup);
    this.scene.add(this.babsGroup);
    this.scene.add(this.hadithOrbsGroup);
    this.scene.add(this.ripplesGroup);

    this.booksGroup.visible = false;
    this.babsGroup.visible = false;
    this.hadithOrbsGroup.visible = false;

    this.buildSeaBackdrop();
    this.buildLightShafts();
    this.particles = new AquaticParticleSystem(this.scene, pr);
    this.buildHeroDroplet();
    this.buildBooksCloud();
    this.applyAerialParams(11.0, 0.018);

    this.bindEvents();
    this.animate();
  }

  // ---------------------------------------------------------------------------
  // WebGL Rayleigh + Mie Atmosferik Saçılım Deniz Kubbesi (Bloom uyumlu)
  // ---------------------------------------------------------------------------
  private buildSeaBackdrop() {
    const geo = new THREE.SphereGeometry(175, 40, 28);
    this.seaBackdropMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uSunDir: { value: SUN_DIRECTION.clone() },
        uRayleighColor: { value: new THREE.Color(SCATTERING_COLORS.rayleighSky) },
        uTopColor: { value: new THREE.Color(SCATTERING_COLORS.horizon) },
        uMidColor: { value: new THREE.Color('#073556') },
        uDeepColor: { value: new THREE.Color(SCATTERING_COLORS.deep) },
        uSunColor: { value: new THREE.Color(SCATTERING_COLORS.sunCyan) },
        uGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
      },
      vertexShader: /* glsl */ `
        varying vec3 vDir;
        void main() {
          vDir = normalize(position);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uSunDir;
        uniform vec3 uRayleighColor;
        uniform vec3 uTopColor;
        uniform vec3 uMidColor;
        uniform vec3 uDeepColor;
        uniform vec3 uSunColor;
        uniform vec3 uGoldColor;
        varying vec3 vDir;

        ${SCATTERING_GLSL}

        void main() {
          vec3 dir = normalize(vDir);
          vec3 sunDir = normalize(uSunDir);
          float h = dir.y;
          float cosTheta = dot(dir, sunDir);

          // Optik hava/su kütlesi — ufka yaklaştıkça saçılım yolu uzar
          float opticalAirMass = 1.0 / (max(abs(h), 0.05) + 0.16);
          float horizonScatter = clamp((opticalAirMass - 0.85) * 0.18, 0.0, 1.0);

          vec3 col = mix(uDeepColor, uMidColor, smoothstep(-0.65, 0.06, h));
          col = mix(col, uTopColor, smoothstep(-0.04, 0.72, h));

          // Rayleigh dalga boyu saçılımı (zenit derin mavi, ufuk parlak gök-turkuaz)
          float rPhase = rayleighPhase(cosTheta);
          vec3 rayleighGlow = uRayleighColor * (0.20 + 0.34 * horizonScatter) * (0.62 + 0.38 * rPhase);
          col += rayleighGlow * smoothstep(-0.35, 0.25, h) * 0.42;

          // Geniş Mie güneş auresi (sıcak altın-turkuaz halo) + ince güneş tacı
          float mieHalo = min(miePhase(cosTheta, 0.72) * 0.24, 0.48);
          float solarCorona = min(miePhase(cosTheta, 0.93) * 0.06, 0.92);
          col += mix(uSunColor, uGoldColor, 0.48) * mieHalo * smoothstep(-0.18, 0.35, h);
          col += mix(uSunColor, uGoldColor, 0.65) * solarCorona * smoothstep(-0.08, 0.40, h);

          // Üst yarıkürede güneşten yayılan yumuşak krepüsküler kostik bantlar
          float azim = atan(dir.z - sunDir.z * 0.2, dir.x - sunDir.x * 0.2);
          float crepuscular = pow(0.5 + 0.5 * sin(azim * 7.0 + uTime * 0.22) * cos(dir.z * 6.0 - uTime * 0.16), 2.0);
          col += uSunColor * crepuscular * smoothstep(-0.05, 0.85, h) * (0.055 + 0.05 * max(cosTheta, 0.0));

          // Ufuk çizgisi boyunca hafif atmosferik band
          float horizonBand = exp(-abs(h) * 3.8) * 0.12;
          col += uTopColor * horizonBand;

          gl_FragColor = vec4(col, 1.0);
        }
      `,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
    });
    this.seaBackdropMesh = new THREE.Mesh(geo, this.seaBackdropMat);
    this.seaBackdropMesh.renderOrder = -10;
    this.scene.add(this.seaBackdropMesh);
  }

  // ---------------------------------------------------------------------------
  // 3D Volumetrik Güneş Huzmeleri (Güneş yönünden derinlere süzülen ışık perdeleri)
  // ---------------------------------------------------------------------------
  private buildLightShafts() {
    this.lightShaftGeo = new THREE.PlaneGeometry(22, 110);
    this.lightShaftMat = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uRayColor: { value: new THREE.Color('#8ceeff') },
        uGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uRayColor;
        uniform vec3 uGoldColor;
        varying vec2 vUv;

        void main() {
          float hFade = exp(-pow((vUv.x - 0.5) * 3.2, 2.0));
          float vFade = smoothstep(0.0, 0.35, vUv.y) * smoothstep(1.0, 0.25, vUv.y);
          float shimmer = 0.65 + 0.35 * sin(vUv.x * 14.0 + uTime * 0.35 + vUv.y * 2.0);
          float alpha = min(hFade * vFade * shimmer * 0.062, 0.065);
          vec3 col = mix(uRayColor, uGoldColor, smoothstep(0.35, 0.95, vUv.y) * 0.45);
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
    });

    const shaftCount = 7;
    const upVec = new THREE.Vector3(0, 1, 0);
    const tiltQuat = new THREE.Quaternion().setFromUnitVectors(upVec, SUN_DIRECTION);

    for (let i = 0; i < shaftCount; i++) {
      const mesh = new THREE.Mesh(this.lightShaftGeo, this.lightShaftMat);
      const spread = (i - (shaftCount - 1) / 2) * 11.5;
      const depthOffset = (i % 3 - 1) * 16.0 - 18.0;
      const origin = new THREE.Vector3(
        SUN_DIRECTION.x * 18.0 + spread,
        SUN_DIRECTION.y * 16.0 - 4.0,
        SUN_DIRECTION.z * 12.0 + depthOffset
      );
      mesh.position.copy(origin);
      mesh.quaternion.copy(tiltQuat);
      mesh.rotateY((i - 3) * 0.28 + 0.2);
      mesh.scale.set(0.85 + (i % 3) * 0.28, 0.92 + (i % 2) * 0.2, 1.0);
      mesh.renderOrder = -5;
      this.lightShaftsGroup.add(mesh);
    }

    this.scene.add(this.lightShaftsGroup);
  }

  // ---------------------------------------------------------------------------
  // Seviye 0: Ana Sahîh-i Buhârî Su Küresi + Altın Rub el-Hizb Çerçevesi
  // ---------------------------------------------------------------------------
  private buildHeroDroplet() {
    const heroMat = createWaterDropletMaterial({
      baseColor: '#0E7CA6',
      rimColor: '#A6F7FF',
      glowColor: '#FFE59E',
      seed: 0.31,
      opacity: 0.90,
      wobbleAmp: 0.135,
      displacementFreq: 1.65,
      isHero: true,
    });

    const mesh = new THREE.Mesh(this.heroDropletGeo, heroMat);
    mesh.scale.setScalar(3.05);
    this.heroGroup.add(mesh);

    const hitMesh = new THREE.Mesh(this.hitGeo, this.hitMat);
    hitMesh.scale.setScalar(3.5);
    this.heroGroup.add(hitMesh);

    // İnce parlayan iç çekirdek
    const innerGlowMat = new THREE.MeshBasicMaterial({
      color: 0xbef7ff,
      transparent: true,
      opacity: 0.14,
      depthWrite: false,
    });
    const innerCore = new THREE.Mesh(new THREE.SphereGeometry(1.45, 24, 20), innerGlowMat);
    this.heroGroup.add(innerCore);

    // 3D Altın 8 köşeli yıldız (2 adet 45° açılı kare halka)
    const createOctagramHalf = (rotZ: number, radius: number, opacity: number) => {
      const s = radius;
      const pts = [
        new THREE.Vector3(-s, -s, 0),
        new THREE.Vector3(s, -s, 0),
        new THREE.Vector3(s, s, 0),
        new THREE.Vector3(-s, s, 0),
        new THREE.Vector3(-s, -s, 0),
      ];
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const mat = new THREE.LineBasicMaterial({
        color: 0xf2d98e,
        transparent: true,
        opacity,
      });
      const line = new THREE.Line(geo, mat);
      line.rotation.z = rotZ;
      return line;
    };

    const starGroup = new THREE.Group();
    starGroup.add(createOctagramHalf(0, 3.35, 0.72));
    starGroup.add(createOctagramHalf(Math.PI / 4, 3.35, 0.72));
    starGroup.rotation.x = 0.25;
    this.heroGroup.add(starGroup);
    this.heroRings.push(starGroup);

    const orbitRing = new THREE.Mesh(
      new THREE.TorusGeometry(4.65, 0.018, 12, 96),
      new THREE.MeshBasicMaterial({ color: 0xf2d98e, transparent: true, opacity: 0.38 })
    );
    orbitRing.rotation.x = Math.PI * 0.44;
    orbitRing.rotation.y = 0.2;
    this.heroGroup.add(orbitRing);
    this.heroRings.push(orbitRing);

    // Etrafında süzülen 36 mikro su damlacığı
    const microMat = createWaterDropletMaterial({
      baseColor: '#168FB8',
      rimColor: '#B5F8FF',
      glowColor: '#FFEAA8',
      opacity: 0.80,
      wobbleAmp: 0.10,
      displacementFreq: 2.1,
    });
    this.heroMicroMat = microMat;
    for (let i = 0; i < 36; i++) {
      const m = new THREE.Mesh(this.dropletGeoLite, microMat);
      const sz = 0.08 + Math.random() * 0.16;
      m.scale.setScalar(sz);
      const radius = 4.2 + Math.random() * 3.8;
      const phase = Math.random() * Math.PI * 2;
      const speed = 0.14 + Math.random() * 0.24;
      const yAmp = 0.9 + Math.random() * 2.1;
      m.position.set(Math.cos(phase) * radius, Math.sin(phase * 1.4) * yAmp, Math.sin(phase) * radius);
      this.heroGroup.add(m);
      this.heroMicros.push({ mesh: m, radius, speed, yAmp, phase });
    }

    // Merkez Etiketi
    const labelEl = document.createElement('div');
    labelEl.className = 'drop-label hero-label';
    labelEl.innerHTML = `
      <div class="hero-ar" dir="rtl">صحيح البخاري</div>
      <div class="hero-tr">Sahîh-i Buhârî</div>
      <div class="hero-sub">97 Kitap · 4.049 Bâb · 7.589 Hadis</div>
      <div class="hero-cta">Damlaya Dokun · Kitapları Aç</div>
    `;
    const labelObj = new CSS2DObject(labelEl);
    labelObj.position.set(0, -0.1, 0);
    mesh.add(labelObj);

    const drop: FloatingDroplet = {
      id: 'hero',
      kind: 'hero',
      mesh,
      hitMesh,
      material: heroMat,
      basePos: new THREE.Vector3(0, 0, 0),
      baseScale: 3.05,
      phase: 0,
      driftAmp: 0.28,
      driftSpeed: 0.72,
      labelObj,
      labelEl,
    };
    this.heroDroplet = drop;
    hitMesh.userData.droplet = drop;
    mesh.userData.droplet = drop;
  }

  // ---------------------------------------------------------------------------
  // Seviye 1: 97 Kitap Yüzen Su Damlaları Bulutu + Taktî Yayları
  // ---------------------------------------------------------------------------
  private buildBooksCloud() {
    // 6 Ana Kubbe merkez yönleri (organik, geniş, dengeli dağılım)
    const categoryCenters: Record<string, THREE.Vector3> = {
      'vahiy-iman-ilim': new THREE.Vector3(-4, 10.5, 4),
      ibadetler: new THREE.Vector3(-12.5, 1.8, -1.5),
      'muamelat-iktisat': new THREE.Vector3(-5.5, -9.5, 4.5),
      'cihad-tarih-tefsir': new THREE.Vector3(10.5, 6.2, -3),
      'aile-ahlak-rikak': new THREE.Vector3(12, -3.5, 4.5),
      'hukuk-fiten-tevhid': new THREE.Vector3(4.2, -9.8, -8.5),
    };

    const grouped = new Map<string, BookSummary[]>();
    for (const b of this.manifest.books) {
      const list = grouped.get(b.categoryId) || [];
      list.push(b);
      grouped.set(b.categoryId, list);
    }

    const goldenAngle = Math.PI * (3 - Math.sqrt(5));

    for (const [catId, books] of grouped.entries()) {
      const center = categoryCenters[catId] || new THREE.Vector3();
      const palette = getCategoryPalette(catId);
      const count = books.length;
      const spread = 4.2 + Math.sqrt(count) * 1.65;

      books.forEach((book, idx) => {
        // Kategori içinde Fibonacci küre yerleşimi + hafif organik kayma
        const y = count > 1 ? 1 - (idx / (count - 1)) * 2 : 0;
        const rSlice = Math.sqrt(Math.max(0, 1 - y * y));
        const theta = goldenAngle * idx;
        const shell = spread * (0.52 + 0.48 * Math.pow((idx + 1) / count, 0.4));

        const pos = new THREE.Vector3(
          center.x + Math.cos(theta) * rSlice * shell,
          center.y + y * shell * 0.78,
          center.z + Math.sin(theta) * rSlice * shell
        );

        // Boyut: hadis sayısına göre organik ölçek (0.58 .. 1.48)
        const baseScale = Math.max(0.56, Math.min(1.48, 0.48 + Math.sqrt(book.hadithCount) * 0.058));
        const mat = createWaterDropletMaterial({
          baseColor: palette.base,
          rimColor: palette.rim,
          glowColor: palette.glow,
          seed: book.id * 0.37,
          opacity: 0.87,
          wobbleAmp: 0.115,
          displacementFreq: 1.85,
        });

        const mesh = new THREE.Mesh(this.dropletGeo, mat);
        mesh.position.copy(pos);
        mesh.scale.setScalar(baseScale);
        this.booksGroup.add(mesh);

        const hitMesh = new THREE.Mesh(this.hitGeo, this.hitMat);
        hitMesh.position.copy(pos);
        hitMesh.scale.setScalar(Math.max(baseScale * 1.35, 1.05));
        this.booksGroup.add(hitMesh);

        const labelEl = document.createElement('div');
        labelEl.className = 'drop-label book-label';
        labelEl.innerHTML = `<span class="lbl-num">${String(book.id).padStart(2, '0')}</span> ${book.titleTr}`;
        const labelObj = new CSS2DObject(labelEl);
        labelObj.position.set(0, 1.42, 0);
        mesh.add(labelObj);

        const drop: FloatingDroplet = {
          id: `book-${book.id}`,
          kind: 'book',
          mesh,
          hitMesh,
          material: mat,
          basePos: pos.clone(),
          baseScale,
          phase: book.id * 0.83,
          driftAmp: 0.28 + (book.id % 5) * 0.06,
          driftSpeed: 0.55 + (book.id % 7) * 0.07,
          labelObj,
          labelEl,
          book,
          categoryId: book.categoryId,
        };
        mesh.userData.droplet = drop;
        hitMesh.userData.droplet = drop;
        this.bookDroplets.push(drop);
        this.bookDropletById.set(book.id, drop);
      });
    }

    // En güçlü ~220 kitaplar arası Taktî yayları (kitap-agi.json)
    const topEdges = [...this.bookGraph.edges].sort((a, b) => b.weight - a.weight).slice(0, 220);
    const streamCurves: StreamCurve[] = [];
    for (const edge of topEdges) {
      const aDrop = this.bookDropletById.get(edge.source);
      const bDrop = this.bookDropletById.get(edge.target);
      if (!aDrop || !bDrop) continue;

      const mid = new THREE.Vector3().addVectors(aDrop.basePos, bDrop.basePos).multiplyScalar(0.5);
      // Dışa doğru hafif kavis ver
      const lift = mid.clone().normalize().multiplyScalar(1.2 + Math.min(3.5, edge.weight * 0.25));
      mid.add(lift);

      if (streamCurves.length < 60) {
        streamCurves.push({
          start: aDrop.basePos.clone(),
          control: mid.clone(),
          end: bDrop.basePos.clone(),
        });
      }

      const curve = new THREE.QuadraticBezierCurve3(aDrop.basePos, mid, bDrop.basePos);
      const pts = curve.getPoints(20);
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const baseOpacity = Math.min(0.24, 0.045 + edge.weight * 0.014);
      const mat = new THREE.LineBasicMaterial({
        color: 0x8eeeff,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
      });
      const line = new THREE.Line(geo, mat);
      this.booksGroup.add(line);
      this.bookEdges.push({ source: edge.source, target: edge.target, weight: edge.weight, line, material: mat });
    }
    this.particles.setBookStreamCurves(streamCurves);
  }

  // ---------------------------------------------------------------------------
  // Seviye 2: Seçilen Kitabın TÜM BÂBLARI Yüzen Su Damlaları Halinde
  // ---------------------------------------------------------------------------
  public openBook(book: BookDetail, focusBabId?: string, focusHadithId?: number) {
    this.clearBabsGroup();
    this.clearHadithOrbs();
    this.currentBook = book;
    this.selectedBabId = focusBabId ?? null;
    this.selectedHadithId = focusHadithId ?? null;
    this.hoveredDroplet = null;

    const palette = getCategoryPalette(book.categoryId);
    const babs = book.babs;
    const n = babs.length;
    const goldenAngle = Math.PI * (3 - Math.sqrt(5));
    // Bâb sayısına göre nefes alan genişlik (6 Bâb için kompakt, 494 Bâb için geniş galaksi)
    const cloudRadius = n <= 12 ? 7.5 : Math.min(28, 7.5 + Math.pow(n, 0.48) * 1.45);
    const flowPoints: THREE.Vector3[] = [];

    babs.forEach((bab, idx) => {
      // Spiral + küresel organik yüzme konumu
      const t = n > 1 ? idx / (n - 1) : 0.5;
      const y = (1 - t * 2) * cloudRadius * 0.62;
      const ringR = Math.sqrt(Math.max(0.08, 1 - Math.pow(t * 2 - 1, 2))) * cloudRadius;
      const theta = goldenAngle * idx;
      const organicJitter = 0.78 + 0.34 * Math.sin(idx * 2.17 + book.id);
      const pos = new THREE.Vector3(
        Math.cos(theta) * ringR * organicJitter,
        y + Math.sin(idx * 1.37) * (n > 80 ? 0.9 : 0.45),
        Math.sin(theta) * ringR * organicJitter
      );
      flowPoints.push(pos);

      const baseScale = Math.max(
        n > 150 ? 0.38 : 0.56,
        Math.min(1.22, (n > 150 ? 0.38 : 0.56) + Math.sqrt(Math.max(1, bab.hadithCount)) * 0.14)
      );

      const useLite = n > 120;
      const mat = createWaterDropletMaterial({
        baseColor: palette.base,
        rimColor: palette.rim,
        glowColor: palette.glow,
        seed: idx * 0.29 + book.id * 0.13,
        opacity: 0.88,
        wobbleAmp: useLite ? 0.105 : 0.125,
        displacementFreq: 1.9,
      });

      const mesh = new THREE.Mesh(useLite ? this.dropletGeoLite : this.dropletGeo, mat);
      mesh.position.copy(pos);
      mesh.scale.setScalar(baseScale);
      this.babsGroup.add(mesh);

      const hitMesh = new THREE.Mesh(this.hitGeo, this.hitMat);
      hitMesh.position.copy(pos);
      hitMesh.scale.setScalar(Math.max(baseScale * 1.55, 0.95));
      this.babsGroup.add(hitMesh);

      const lbl = getBabDisplayLabel(bab, book);
      const shortTitle = lbl.full.length > 34 ? `${lbl.full.slice(0, 34).trim()}…` : lbl.full;
      const labelEl = document.createElement('div');
      labelEl.className = 'drop-label bab-label';
      labelEl.dir = 'ltr';
      labelEl.innerHTML = `<span class="lbl-num">${lbl.short}</span> ${this.escapeHtml(shortTitle)}`;
      const labelObj = new CSS2DObject(labelEl);
      labelObj.position.set(0, 1.55, 0);
      mesh.add(labelObj);

      const drop: FloatingDroplet = {
        id: bab.babId,
        kind: 'bab',
        mesh,
        hitMesh,
        material: mat,
        basePos: pos.clone(),
        baseScale,
        phase: idx * 0.71,
        driftAmp: n > 120 ? 0.24 : 0.34,
        driftSpeed: 0.62 + (idx % 6) * 0.06,
        labelObj,
        labelEl,
        bab,
        categoryId: book.categoryId,
      };
      mesh.userData.droplet = drop;
      hitMesh.userData.droplet = drop;
      this.babDroplets.push(drop);
      this.babDropletById.set(bab.babId, drop);
    });

    // Bâblar arası ince su akıntısı çizgisi
    if (flowPoints.length > 1) {
      const curve = new THREE.CatmullRomCurve3(flowPoints.slice(0, Math.min(flowPoints.length, 260)));
      const lineGeo = new THREE.BufferGeometry().setFromPoints(curve.getPoints(Math.min(flowPoints.length * 4, 600)));
      const lineMat = new THREE.LineBasicMaterial({
        color: 0x8eeeff,
        transparent: true,
        opacity: n > 120 ? 0.11 : 0.22,
        depthWrite: false,
      });
      this.babsGroup.add(new THREE.Line(lineGeo, lineMat));

      const babCurves: StreamCurve[] = [];
      const segTotal = flowPoints.length - 1;
      const step = Math.max(1, Math.ceil(segTotal / 60));
      for (let i = 0; i < segTotal && babCurves.length < 60; i += step) {
        const s = flowPoints[i];
        const e = flowPoints[Math.min(i + step, segTotal)];
        const c = new THREE.Vector3().addVectors(s, e).multiplyScalar(0.5);
        c.y += 0.85 * (i % 2 === 0 ? 1 : -1);
        babCurves.push({ start: s.clone(), control: c, end: e.clone() });
      }
      this.particles.setBabStreamCurves(babCurves);
    } else {
      this.particles.setBabStreamCurves([]);
    }

    // Sahneyi Bâblar seviyesine geçir
    this.setLevelInternal('babs');
    this.spawnRippleBurst(new THREE.Vector3(0, 0, 0), cloudRadius * 1.15, 0x8eeeff);
    this.particles.emitBurst(new THREE.Vector3(0, 0, 0), 75, 0x8eeeff, 1.35);
    this.bloomBoost = Math.max(this.bloomBoost, 0.26);

    if (focusBabId) {
      const targetDrop = this.babDropletById.get(focusBabId);
      if (targetDrop && targetDrop.bab) {
        const hadiths = getBabHadiths(targetDrop.bab, book);
        const h = focusHadithId ? hadiths.find((x) => x.id === focusHadithId) ?? hadiths[0] : hadiths[0];
        this.focusBabDroplet(targetDrop, book, h);
        return;
      }
    }

    const camZ = Math.max(16, cloudRadius * 2.15);
    this.flyTo(new THREE.Vector3(camZ * 0.25, cloudRadius * 0.25, camZ), new THREE.Vector3(0, 0, 0), 1250);
  }

  // Bâb seçilince yaklaş + çoklu hadis varsa etrafında altın mikro damlacıklar çıkar
  private focusBabDroplet(drop: FloatingDroplet, book: BookDetail, activeHadith?: Hadith) {
    if (!drop.bab) return;
    this.selectedBabId = drop.bab.babId;
    this.selectedHadithId = activeHadith?.id ?? null;

    this.clearHadithOrbs();
    const hadiths = getBabHadiths(drop.bab, book);
    if (hadiths.length > 0) {
      this.hadithOrbsGroup.position.copy(drop.basePos);
      this.hadithOrbsGroup.visible = true;
      const orbR = Math.max(1.5, drop.baseScale * 2.35);
      hadiths.forEach((h, i) => {
        const angle = (i / hadiths.length) * Math.PI * 2;
        const orbPos = new THREE.Vector3(
          Math.cos(angle) * orbR,
          Math.sin(angle * 2) * 0.45,
          Math.sin(angle) * orbR
        );
        const mat = createWaterDropletMaterial({
          baseColor: '#8B6D28',
          rimColor: '#F6DC93',
          glowColor: '#FFF0B8',
          seed: h.id * 0.19,
          opacity: 0.92,
          wobbleAmp: 0.13,
          displacementFreq: 2.1,
        });
        mat.uniforms.uAerialStart.value = this.aerialStart;
        mat.uniforms.uAerialDensity.value = this.aerialDensity;
        const m = new THREE.Mesh(this.dropletGeoLite, mat);
        m.position.copy(orbPos);
        m.scale.setScalar(h.id === activeHadith?.id ? 0.34 : 0.24);
        this.hadithOrbsGroup.add(m);

        const hit = new THREE.Mesh(this.hitGeo, this.hitMat);
        hit.position.copy(orbPos);
        hit.scale.setScalar(0.55);
        this.hadithOrbsGroup.add(hit);

        const labelEl = document.createElement('div');
        labelEl.className = 'drop-label hadith-label';
        labelEl.textContent = `#${h.id}`;
        const labelObj = new CSS2DObject(labelEl);
        labelObj.position.set(0, 1.85, 0);
        m.add(labelObj);

        const orb: FloatingDroplet = {
          id: `hadith-${h.id}`,
          kind: 'hadith',
          mesh: m,
          hitMesh: hit,
          material: mat,
          basePos: orbPos.clone(),
          baseScale: 0.28,
          phase: i * 1.1,
          driftAmp: 0.12,
          driftSpeed: 1.1,
          labelObj,
          labelEl,
          bab: drop.bab,
          hadith: h,
        };
        m.userData.droplet = orb;
        hit.userData.droplet = orb;
        this.hadithDroplets.push(orb);
      });
    }

    this.spawnRippleBurst(drop.basePos, drop.baseScale * 4.5, 0xf6dc91);
    this.particles.emitBurst(drop.basePos, 65, 0xffe8a3, 1.05);
    this.bloomBoost = Math.max(this.bloomBoost, 0.20);
    const dir = drop.basePos.clone().normalize();
    if (dir.lengthSq() < 0.01) dir.set(0, 0, 1);
    const camOffset = dir.multiplyScalar(7.2).add(new THREE.Vector3(1.8, 1.2, 4.5));
    const endPos = drop.basePos.clone().add(camOffset);
    this.flyTo(endPos, drop.basePos.clone(), 950);
  }

  public highlightHadith(hadithId: number | null) {
    this.selectedHadithId = hadithId;
  }

  public clearBabSelection() {
    this.selectedBabId = null;
    this.selectedHadithId = null;
    this.clearHadithOrbs();
    if (this.level === 'babs' && this.currentBook) {
      const n = this.currentBook.babs.length;
      const cloudRadius = n <= 12 ? 7.5 : Math.min(28, 7.5 + Math.pow(n, 0.48) * 1.45);
      const camZ = Math.max(16, cloudRadius * 2.15);
      this.flyTo(new THREE.Vector3(camZ * 0.25, cloudRadius * 0.25, camZ), new THREE.Vector3(0, 0, 0), 900);
    }
  }

  // ---------------------------------------------------------------------------
  // Navigasyon & Kategori Filtreleri
  // ---------------------------------------------------------------------------
  public goToRoot() {
    this.clearBabSelection();
    this.currentBook = null;
    this.activeCategory = 'all';
    this.setLevelInternal('root');
    this.spawnRippleBurst(new THREE.Vector3(0, 0, 0), 11, 0x8eeeff);
    this.particles.emitBurst(new THREE.Vector3(0, 0, 0), 65, 0x8eeeff, 1.1);
    this.bloomBoost = Math.max(this.bloomBoost, 0.26);
    this.flyTo(new THREE.Vector3(0, 1.2, 13.5), new THREE.Vector3(0, 0, 0), 1100);
  }

  public goToBooks() {
    this.clearBabSelection();
    this.currentBook = null;
    this.setLevelInternal('books');
    this.spawnRippleBurst(new THREE.Vector3(0, 0, 0), 18, 0x8eeeff);
    this.particles.emitBurst(new THREE.Vector3(0, 0, 0), 110, 0x9cf7ff, 1.55);
    this.bloomBoost = Math.max(this.bloomBoost, 0.26);
    this.flyTo(new THREE.Vector3(0, 3.5, 36), new THREE.Vector3(0, 0, 0), 1200);
  }

  public setCategoryFilter(categoryId: string) {
    this.activeCategory = categoryId;
    if (this.level !== 'books') this.goToBooks();

    if (categoryId === 'all') {
      this.flyTo(new THREE.Vector3(0, 3.5, 36), new THREE.Vector3(0, 0, 0), 950);
      return;
    }

    const matching = this.bookDroplets.filter((d) => d.categoryId === categoryId);
    if (matching.length === 0) return;

    const centroid = new THREE.Vector3();
    for (const d of matching) centroid.add(d.basePos);
    centroid.divideScalar(matching.length);

    const outDir = centroid.clone().normalize();
    if (outDir.lengthSq() < 0.01) outDir.set(0, 0, 1);
    const camPos = centroid.clone().add(outDir.multiplyScalar(17.5)).add(new THREE.Vector3(0, 2.5, 0));
    this.flyTo(camPos, centroid, 950);
  }

  private applyAerialParams(start: number, density: number) {
    this.aerialStart = start;
    this.aerialDensity = density;
    if (this.heroDroplet) {
      this.heroDroplet.material.uniforms.uAerialStart.value = start;
      this.heroDroplet.material.uniforms.uAerialDensity.value = density;
    }
    if (this.heroMicroMat) {
      this.heroMicroMat.uniforms.uAerialStart.value = start;
      this.heroMicroMat.uniforms.uAerialDensity.value = density;
    }
    for (const d of this.bookDroplets) {
      d.material.uniforms.uAerialStart.value = start;
      d.material.uniforms.uAerialDensity.value = density;
    }
    for (const d of this.babDroplets) {
      d.material.uniforms.uAerialStart.value = start;
      d.material.uniforms.uAerialDensity.value = density;
    }
    for (const d of this.hadithDroplets) {
      d.material.uniforms.uAerialStart.value = start;
      d.material.uniforms.uAerialDensity.value = density;
    }
    this.particles.setAerialParams(start, density);
  }

  private setLevelInternal(level: SceneLevel) {
    this.level = level;
    this.heroGroup.visible = level === 'root';
    this.booksGroup.visible = level === 'books';
    this.babsGroup.visible = level === 'babs';
    this.hadithOrbsGroup.visible = level === 'babs' && this.hadithDroplets.length > 0;
    this.controls.autoRotate = level === 'root' || (level === 'books' && this.activeCategory === 'all');
    this.controls.autoRotateSpeed = level === 'root' ? 0.3 : 0.14;
    if (level === 'root') {
      this.applyAerialParams(11.0, 0.018);
    } else if (level === 'books') {
      this.applyAerialParams(13.5, 0.024);
    } else {
      const n = this.currentBook?.babs.length ?? 0;
      if (n <= 24) this.applyAerialParams(10.5, 0.025);
      else if (n <= 120) this.applyAerialParams(13.0, 0.022);
      else this.applyAerialParams(17.0, 0.017);
    }
    this.particles.setLevel(level);
    this.callbacks.onLevelChange(level);
    this.callbacks.onHoverChange(null);
  }

  private clearBabsGroup() {
    for (const d of this.babDroplets) {
      if (d.labelObj) {
        d.mesh.remove(d.labelObj);
        d.labelEl?.remove();
      }
      d.material.dispose();
    }
    this.babDroplets = [];
    this.babDropletById.clear();
    while (this.babsGroup.children.length > 0) {
      const child = this.babsGroup.children[0];
      if (child instanceof THREE.Line) {
        child.geometry.dispose();
        (child.material as THREE.Material).dispose();
      }
      this.babsGroup.remove(child);
    }
  }

  private clearHadithOrbs() {
    for (const d of this.hadithDroplets) {
      if (d.labelObj) {
        d.mesh.remove(d.labelObj);
        d.labelEl?.remove();
      }
      d.material.dispose();
    }
    this.hadithDroplets = [];
    while (this.hadithOrbsGroup.children.length > 0) {
      this.hadithOrbsGroup.remove(this.hadithOrbsGroup.children[0]);
    }
    this.hadithOrbsGroup.visible = false;
  }

  private spawnRippleBurst(origin: THREE.Vector3, maxScale: number, colorHex: number) {
    for (let i = 0; i < 2; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: colorHex,
        transparent: true,
        opacity: 0.65 - i * 0.2,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(this.rippleGeo, mat);
      mesh.position.copy(origin);
      mesh.lookAt(this.camera.position);
      mesh.scale.setScalar(0.6);
      this.ripplesGroup.add(mesh);
      this.ripples.push({ mesh, material: mat, age: -i * 0.16, maxAge: 1.05, maxScale: maxScale * (1 + i * 0.25) });
    }
  }

  private flyTo(endPos: THREE.Vector3, endTarget: THREE.Vector3, duration = 1000) {
    this.activeTween = {
      startPos: this.camera.position.clone(),
      endPos: endPos.clone(),
      startTarget: this.controls.target.clone(),
      endTarget: endTarget.clone(),
      elapsed: 0,
      duration,
    };
  }

  // ---------------------------------------------------------------------------
  // Etkileşim & Raycaster (Sürükleme vs. Tıklama ayrımı)
  // ---------------------------------------------------------------------------
  private bindEvents() {
    const dom = this.renderer.domElement;

    const updatePointer = (ev: PointerEvent) => {
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
    };

    dom.addEventListener('pointerdown', (ev) => {
      this.isPointerDown = true;
      this.pointerDownPos = { x: ev.clientX, y: ev.clientY };
      this.activeTween = null;
      this.controls.autoRotate = false;
    });

    dom.addEventListener('pointermove', (ev) => {
      updatePointer(ev);
      this.isPointerInside = true;
      this.camera.getWorldDirection(this.camDirTmp);
      this.pointerPlane.setFromNormalAndCoplanarPoint(this.camDirTmp, this.controls.target);
      this.raycaster.setFromCamera(this.pointer, this.camera);
      this.raycaster.ray.intersectPlane(this.pointerPlane, this.pointerWorld);
      if (this.isPointerDown) return;
      this.performHover();
    });

    dom.addEventListener('pointerup', (ev) => {
      this.isPointerDown = false;
      const dist = Math.hypot(ev.clientX - this.pointerDownPos.x, ev.clientY - this.pointerDownPos.y);
      if (dist >= 6) return; // Kullanıcı sahneyi döndürdü
      updatePointer(ev);
      const hitResult = this.pickDropletHit();
      if (!hitResult) return;
      const hit = hitResult.droplet;
      this.triggerSurfaceRipple(hit, hitResult.point, 1.0);

      if (hit.kind === 'hero') {
        this.goToBooks();
      } else if (hit.kind === 'book' && hit.book) {
        this.spawnRippleBurst(hit.basePos, hit.baseScale * 5.2, 0xf6dc91);
        this.particles.emitBurst(hitResult.point, 85, 0xf6dc91, 1.2);
        this.bloomBoost = Math.max(this.bloomBoost, 0.20);
        this.callbacks.onSelectBook(hit.book.id);
      } else if (hit.kind === 'bab' && hit.bab && this.currentBook) {
        const hadiths = getBabHadiths(hit.bab, this.currentBook);
        this.focusBabDroplet(hit, this.currentBook, hadiths[0]);
        this.callbacks.onSelectBab(this.currentBook, hit.bab, hadiths[0]);
      } else if (hit.kind === 'hadith' && hit.hadith && hit.bab && this.currentBook) {
        this.selectedHadithId = hit.hadith.id;
        this.particles.emitBurst(hitResult.point, 36, 0xfff0b8, 0.75);
        this.callbacks.onSelectHadithOrb(this.currentBook, hit.bab, hit.hadith);
      }
    });

    dom.addEventListener('pointerleave', () => {
      this.isPointerInside = false;
      this.hoveredDroplet = null;
      this.callbacks.onHoverChange(null);
      dom.style.cursor = 'grab';
    });

    window.addEventListener('resize', this.handleResize);
  }

  private pickDropletHit(): { droplet: FloatingDroplet; point: THREE.Vector3 } | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const targets: THREE.Object3D[] = [];
    if (this.level === 'root' && this.heroDroplet) {
      targets.push(this.heroDroplet.hitMesh);
    } else if (this.level === 'books') {
      for (const d of this.bookDroplets) targets.push(d.hitMesh);
    } else if (this.level === 'babs') {
      for (const d of this.hadithDroplets) targets.push(d.hitMesh);
      for (const d of this.babDroplets) targets.push(d.hitMesh);
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length === 0) return null;
    const droplet = (hits[0].object.userData.droplet as FloatingDroplet) ?? null;
    if (!droplet) return null;
    return { droplet, point: hits[0].point.clone() };
  }

  private triggerSurfaceRipple(drop: FloatingDroplet, worldHitPoint: THREE.Vector3, strength: number) {
    const localDir = drop.mesh.worldToLocal(worldHitPoint.clone());
    if (localDir.lengthSq() < 1e-6) {
      localDir.set(0, 1, 0);
    } else {
      localDir.normalize();
    }
    drop.material.uniforms.uImpactDir.value.copy(localDir);
    const rb = drop.material.uniforms.uRippleBoost;
    rb.value = Math.max(rb.value, strength);
  }

  private decayRipple(drop: FloatingDroplet, dt: number) {
    const rb = drop.material.uniforms.uRippleBoost;
    if (rb.value > 0.001) {
      rb.value *= Math.pow(0.08, dt);
    } else {
      rb.value = 0;
    }
  }

  private escapeHtml(s: string): string {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  private performHover() {
    const hitResult = this.pickDropletHit();
    const hit = hitResult?.droplet ?? null;
    if (hit === this.hoveredDroplet) return;
    this.hoveredDroplet = hit;
    this.renderer.domElement.style.cursor = hit ? 'pointer' : 'grab';

    if (!hit || !hitResult) {
      this.callbacks.onHoverChange(null);
      return;
    }

    this.triggerSurfaceRipple(hit, hitResult.point, 0.55);
    this.particles.emitBurst(hitResult.point, 14, 0x9cf7ff, 0.55);

    if (hit.kind === 'hero') {
      this.callbacks.onHoverChange({
        level: 'root',
        title: 'Sahîh-i Buhârî',
        subtitle: 'Tıkla ve 97 Kitabın su damlalarına dal',
        meta: '4.049 Bâb · 7.589 Hadis · 265 Taktî‘ Kümesi',
        arabic: 'صحيح البخاري',
      });
    } else if (hit.kind === 'book' && hit.book) {
      this.callbacks.onHoverChange({
        level: 'books',
        title: `${String(hit.book.id).padStart(2, '0')}. ${hit.book.titleTr}`,
        subtitle: hit.book.summaryTr,
        meta: `${hit.book.babCount} Bâb · ${hit.book.hadithCount} Hadis · PDF s.${hit.book.pdfPageStart}–${hit.book.pdfPageEnd}`,
        arabic: hit.book.titleAr,
      });
    } else if (hit.kind === 'bab' && hit.bab && this.currentBook) {
      const lbl = getBabDisplayLabel(hit.bab, this.currentBook);
      this.callbacks.onHoverChange({
        level: 'babs',
        title: `${lbl.short} · ${lbl.full}`,
        subtitle: 'Damlaya tıklayıp hadis metinlerini ve senedi aç',
        meta: `${hit.bab.hadithCount} Hadis · PDF s.${hit.bab.pdfPageStart}`,
        arabic: hit.bab.titleAr !== 'باب' ? hit.bab.titleAr : undefined,
      });
    } else if (hit.kind === 'hadith' && hit.hadith) {
      this.callbacks.onHoverChange({
        level: 'babs',
        title: `Hadis #${hit.hadith.id}`,
        subtitle: hit.hadith.matnTr.slice(0, 110) + (hit.hadith.matnTr.length > 110 ? '…' : ''),
        meta: `PDF s.${hit.hadith.pdfPage}`,
      });
    }
  }

  private handleResize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    const pr = Math.min(window.devicePixelRatio || 1, 2);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setPixelRatio(pr);
    this.composer.setSize(w, h);
    this.bloomPass.resolution.set(w, h);
    this.labelRenderer.setSize(w, h);
    this.particles.setPixelRatio(pr);
  };

  // ---------------------------------------------------------------------------
  // Ana Animasyon Döngüsü (60 FPS)
  // ---------------------------------------------------------------------------
  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.getElapsedTime();
    this.frameCount++;

    // Kamera dalış tween'i
    if (this.activeTween) {
      this.activeTween.elapsed += dt * 1000;
      const t = Math.min(1, this.activeTween.elapsed / this.activeTween.duration);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.activeTween.startPos, this.activeTween.endPos, ease);
      this.controls.target.lerpVectors(this.activeTween.startTarget, this.activeTween.endTarget, ease);
      if (t >= 1) this.activeTween = null;
    }

    this.controls.update();

    // Deniz arka plan kubbesi ve volumetrik ışık huzmelerini hizala
    this.seaBackdropMesh.position.copy(this.camera.position);
    this.seaBackdropMat.uniforms.uTime.value = elapsed;
    if (this.lightShaftMat) {
      this.lightShaftMat.uniforms.uTime.value = elapsed;
    }
    this.lightShaftsGroup.position.copy(this.controls.target);

    // Dinamik bloom darbesi sönümlemesi
    if (this.bloomBoost > 0.001) {
      this.bloomBoost *= Math.pow(0.06, dt);
    } else {
      this.bloomBoost = 0;
    }
    this.bloomPass.strength = this.baseBloomStrength + this.bloomBoost;

    // 4 katmanlı su altı parçacık sistemi
    this.particles.update(dt, elapsed, this.pointerWorld, this.isPointerInside);

    // Seviye 0 animasyonu
    if (this.level === 'root' && this.heroDroplet) {
      const h = this.heroDroplet;
      const isHover = this.hoveredDroplet === h ? 1 : 0;
      h.material.uniforms.uTime.value = elapsed;
      h.material.uniforms.uHover.value += (isHover - h.material.uniforms.uHover.value) * 0.1;
      this.decayRipple(h, dt);
      if (this.heroMicroMat) {
        this.heroMicroMat.uniforms.uTime.value = elapsed;
      }
      const floatY = Math.sin(elapsed * h.driftSpeed) * h.driftAmp;
      h.mesh.position.y = floatY;
      h.hitMesh.position.y = floatY;
      const targetS = h.baseScale * (isHover ? 1.07 : 1.0);
      h.mesh.scale.setScalar(h.mesh.scale.x + (targetS - h.mesh.scale.x) * 0.1);

      if (this.heroRings[0]) {
        this.heroRings[0].rotation.z = elapsed * 0.08;
        this.heroRings[0].position.y = floatY;
      }
      if (this.heroRings[1]) {
        this.heroRings[1].rotation.z = -elapsed * 0.14;
        this.heroRings[1].position.y = floatY;
      }
      for (const m of this.heroMicros) {
        const a = m.phase + elapsed * m.speed;
        m.mesh.position.set(
          Math.cos(a) * m.radius,
          Math.sin(a * 1.4) * m.yAmp,
          Math.sin(a) * m.radius
        );
      }
    }

    // Seviye 1: 97 Kitap damlası yüzme + hover komşu aydınlatma
    if (this.level === 'books') {
      const hoveredBookId = this.hoveredDroplet?.kind === 'book' ? this.hoveredDroplet.book?.id ?? null : null;
      const neighborSet = new Set<number>();
      if (hoveredBookId !== null) {
        neighborSet.add(hoveredBookId);
        for (const e of this.bookEdges) {
          if (e.source === hoveredBookId) neighborSet.add(e.target);
          if (e.target === hoveredBookId) neighborSet.add(e.source);
        }
      }

      for (const d of this.bookDroplets) {
        const id = d.book?.id ?? -1;
        const isHover = hoveredBookId === id;
        const isCatDim = this.activeCategory !== 'all' && d.categoryId !== this.activeCategory;
        const isHoverDim = hoveredBookId !== null && !neighborSet.has(id);
        const dimTarget = isCatDim || isHoverDim ? 1 : 0;

        d.material.uniforms.uTime.value = elapsed;
        d.material.uniforms.uHover.value += ((isHover ? 1 : neighborSet.has(id) ? 0.45 : 0) - d.material.uniforms.uHover.value) * 0.14;
        d.material.uniforms.uDim.value += (dimTarget - d.material.uniforms.uDim.value) * 0.1;
        this.decayRipple(d, dt);

        const dy = Math.sin(elapsed * d.driftSpeed + d.phase) * d.driftAmp;
        const dx = Math.cos(elapsed * d.driftSpeed * 0.6 + d.phase) * (d.driftAmp * 0.45);
        d.mesh.position.set(d.basePos.x + dx, d.basePos.y + dy, d.basePos.z);
        d.hitMesh.position.copy(d.mesh.position);

        const targetScale = d.baseScale * (isHover ? 1.32 : neighborSet.has(id) ? 1.12 : 1.0);
        d.mesh.scale.setScalar(d.mesh.scale.x + (targetScale - d.mesh.scale.x) * 0.12);
      }

      // Bağlantı yayları
      for (const e of this.bookEdges) {
        let targetOp = Math.min(0.22, 0.04 + e.weight * 0.013);
        if (hoveredBookId !== null) {
          targetOp = e.source === hoveredBookId || e.target === hoveredBookId ? 0.85 : 0.02;
        } else if (this.activeCategory !== 'all') {
          const sa = this.bookDropletById.get(e.source)?.categoryId;
          const sb = this.bookDropletById.get(e.target)?.categoryId;
          targetOp = sa === this.activeCategory || sb === this.activeCategory ? 0.34 : 0.02;
        }
        e.material.opacity += (targetOp - e.material.opacity) * 0.14;
      }

      // LOD etiket görünürlüğü (en yakın 28 kitap + hover/kategori)
      if (this.frameCount % 5 === 0) this.updateLabelLOD(this.bookDroplets, 28, hoveredBookId ? `book-${hoveredBookId}` : null);
    }

    // Seviye 2: Bâb damlaları yüzme + LOD etiketleri
    if (this.level === 'babs') {
      const hoveredId = this.hoveredDroplet?.kind === 'bab' ? this.hoveredDroplet.id : null;
      for (const d of this.babDroplets) {
        const isHover = hoveredId === d.id;
        const isSelected = this.selectedBabId === d.id;
        const dimTarget = this.selectedBabId && !isSelected && !isHover ? 0.6 : 0;

        d.material.uniforms.uTime.value = elapsed;
        d.material.uniforms.uHover.value += ((isHover ? 1 : 0) - d.material.uniforms.uHover.value) * 0.14;
        d.material.uniforms.uSelected.value += ((isSelected ? 1 : 0) - d.material.uniforms.uSelected.value) * 0.14;
        d.material.uniforms.uDim.value += (dimTarget - d.material.uniforms.uDim.value) * 0.1;
        this.decayRipple(d, dt);

        const dy = Math.sin(elapsed * d.driftSpeed + d.phase) * d.driftAmp;
        const dx = Math.cos(elapsed * d.driftSpeed * 0.55 + d.phase) * (d.driftAmp * 0.4);
        d.mesh.position.set(d.basePos.x + dx, d.basePos.y + dy, d.basePos.z);
        d.hitMesh.position.copy(d.mesh.position);

        const ts = d.baseScale * (isSelected ? 1.42 : isHover ? 1.3 : 1.0);
        d.mesh.scale.setScalar(d.mesh.scale.x + (ts - d.mesh.scale.x) * 0.12);

        if (isSelected) {
          this.hadithOrbsGroup.position.copy(d.mesh.position);
        }
      }

      // Hadis altın yörünge damlacıkları
      for (const h of this.hadithDroplets) {
        const isSel = h.hadith?.id === this.selectedHadithId;
        const isHov = this.hoveredDroplet?.id === h.id;
        h.material.uniforms.uTime.value = elapsed;
        h.material.uniforms.uHover.value += ((isHov ? 1 : 0) - h.material.uniforms.uHover.value) * 0.16;
        h.material.uniforms.uSelected.value += ((isSel ? 1 : 0) - h.material.uniforms.uSelected.value) * 0.16;
        this.decayRipple(h, dt);
        const angle = elapsed * 0.25 + h.phase;
        const r = Math.hypot(h.basePos.x, h.basePos.z);
        h.mesh.position.set(Math.cos(angle) * r, h.basePos.y + Math.sin(elapsed * 1.4 + h.phase) * 0.16, Math.sin(angle) * r);
        h.hitMesh.position.copy(h.mesh.position);
        const ts = isSel ? 0.36 : isHov ? 0.32 : 0.24;
        h.mesh.scale.setScalar(h.mesh.scale.x + (ts - h.mesh.scale.x) * 0.14);
      }

      if (this.frameCount % 5 === 0) {
        this.updateLabelLOD(this.babDroplets, 26, hoveredId || this.selectedBabId);
      }
    }

    // Genişleyen su halkası dalgaları
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const rp = this.ripples[i];
      rp.age += dt;
      if (rp.age < 0) continue;
      const p = rp.age / rp.maxAge;
      if (p >= 1) {
        this.ripplesGroup.remove(rp.mesh);
        rp.material.dispose();
        this.ripples.splice(i, 1);
        continue;
      }
      const ease = 1 - Math.pow(1 - p, 2.4);
      rp.mesh.scale.setScalar(0.6 + ease * rp.maxScale);
      rp.mesh.lookAt(this.camera.position);
      rp.material.opacity = (1 - p) * 0.6;
    }

    this.composer.render();
    this.labelRenderer.render(this.scene, this.camera);
  };

  private updateLabelLOD(list: FloatingDroplet[], maxVisible: number, priorityId: string | null) {
    const camPos = this.camera.position;
    const ranked = list
      .map((d) => ({
        d,
        dist: d.mesh.position.distanceTo(camPos),
        isPrio:
          d.id === priorityId ||
          d.id === this.selectedBabId ||
          (this.activeCategory !== 'all' && d.categoryId === this.activeCategory && list === this.bookDroplets),
      }))
      .sort((a, b) => (a.isPrio === b.isPrio ? a.dist - b.dist : a.isPrio ? -1 : 1));

    ranked.forEach((item, idx) => {
      const el = item.d.labelEl;
      if (!el) return;
      const show = item.isPrio || idx < maxVisible;
      if (!show) {
        el.style.opacity = '0';
        el.classList.remove('is-active');
        return;
      }
      if (item.d.id === priorityId || item.d.id === this.selectedBabId) {
        el.style.opacity = '1';
        el.classList.add('is-active');
      } else {
        const op = Math.max(0.28, Math.min(0.95, 1.18 - item.dist / (list === this.bookDroplets ? 56 : 38)));
        el.style.opacity = op.toFixed(2);
        el.classList.remove('is-active');
      }
    });
  }

  public dispose() {
    cancelAnimationFrame(this.rafId);
    window.removeEventListener('resize', this.handleResize);
    this.controls.dispose();
    this.renderer.dispose();
    this.clearBabsGroup();
    this.clearHadithOrbs();
    this.heroDropletGeo.dispose();
    this.dropletGeo.dispose();
    this.dropletGeoLite.dispose();
    this.hitGeo.dispose();
    this.hitMat.dispose();
    this.rippleGeo.dispose();
    this.heroMicroMat?.dispose();
    this.particles.dispose();
    this.seaBackdropMesh.geometry.dispose();
    this.seaBackdropMat.dispose();
    this.lightShaftGeo?.dispose();
    this.lightShaftMat?.dispose();
    this.scene.remove(this.lightShaftsGroup);
    this.bloomPass.dispose();
    this.outputPass.dispose();
    this.renderTarget.dispose();
    this.composer.dispose();
  }
}
