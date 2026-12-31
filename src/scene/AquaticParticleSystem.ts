import * as THREE from 'three';
import type { SceneLevel } from '../types';
import { SCATTERING_COLORS, SUN_DIRECTION } from '../shaders/atmosphericScattering';

export interface StreamCurve {
  start: THREE.Vector3;
  control: THREE.Vector3;
  end: THREE.Vector3;
}

const BUBBLE_COUNT = 850;
const MOTE_COUNT = 1350;
const MAX_BURST = 640;
const STREAM_COUNT = 360;

export class AquaticParticleSystem {
  private scene: THREE.Scene;
  private group = new THREE.Group();
  private pixelRatio: number;

  // Layer 1: Rising translucent sea bubbles
  private bubblesPoints: THREE.Points;
  private bubblesMat: THREE.ShaderMaterial;

  // Layer 2: Bioluminescent plankton & golden nur motes
  private motesPoints: THREE.Points;
  private motesMat: THREE.ShaderMaterial;

  // Layer 3: Interactive splash / mist burst ring buffer
  private burstPoints: THREE.Points;
  private burstGeo: THREE.BufferGeometry;
  private burstMat: THREE.ShaderMaterial;
  private burstPositions: Float32Array;
  private burstVelocities: Float32Array;
  private burstColors: Float32Array;
  private burstSizes: Float32Array;
  private burstAges: Float32Array;
  private burstLifetimes: Float32Array;
  private burstLives: Float32Array;
  private burstCursor = 0;
  private burstActive = false;

  // Layer 4: Flowing current & network stream particles (GPU quadratic Bezier)
  private streamPoints: THREE.Points;
  private streamGeo: THREE.BufferGeometry;
  private streamMat: THREE.ShaderMaterial;
  private streamStarts: Float32Array;
  private streamControls: Float32Array;
  private streamEnds: Float32Array;
  private streamColors: Float32Array;
  private streamSizes: Float32Array;
  private streamSpeeds: Float32Array;
  private streamOffsets: Float32Array;

  private rootCurves: StreamCurve[] = [];
  private bookCurves: StreamCurve[] = [];
  private babCurves: StreamCurve[] = [];
  private currentLevel: SceneLevel = 'root';

  private tmpColor = new THREE.Color();
  private tmpTintA = new THREE.Color('#D8FCFF');
  private tmpTintB = new THREE.Color('#FFF1B8');

  constructor(scene: THREE.Scene, pixelRatio: number) {
    this.scene = scene;
    this.pixelRatio = pixelRatio;

    const bubbles = this.createBubblesLayer();
    this.bubblesPoints = bubbles.points;
    this.bubblesMat = bubbles.material;
    this.group.add(this.bubblesPoints);

    const motes = this.createMotesLayer();
    this.motesPoints = motes.points;
    this.motesMat = motes.material;
    this.group.add(this.motesPoints);

    const burst = this.createBurstLayer();
    this.burstPoints = burst.points;
    this.burstGeo = burst.geometry;
    this.burstMat = burst.material;
    this.burstPositions = burst.positions;
    this.burstVelocities = burst.velocities;
    this.burstColors = burst.colors;
    this.burstSizes = burst.sizes;
    this.burstAges = burst.ages;
    this.burstLifetimes = burst.lifetimes;
    this.burstLives = burst.lives;
    this.group.add(this.burstPoints);

    const stream = this.createStreamLayer();
    this.streamPoints = stream.points;
    this.streamGeo = stream.geometry;
    this.streamMat = stream.material;
    this.streamStarts = stream.starts;
    this.streamControls = stream.controls;
    this.streamEnds = stream.ends;
    this.streamColors = stream.colors;
    this.streamSizes = stream.sizes;
    this.streamSpeeds = stream.speeds;
    this.streamOffsets = stream.offsets;
    this.group.add(this.streamPoints);

    this.rootCurves = this.buildRootVortexCurves();
    this.applyStreamCurves(this.rootCurves, 'root');

    this.scene.add(this.group);
  }

  // ---------------------------------------------------------------------------
  // Layer 1: Yükselen şeffaf deniz kabarcıkları
  // ---------------------------------------------------------------------------
  private createBubblesLayer() {
    const positions = new Float32Array(BUBBLE_COUNT * 3);
    const colors = new Float32Array(BUBBLE_COUNT * 3);
    const sizes = new Float32Array(BUBBLE_COUNT);
    const speeds = new Float32Array(BUBBLE_COUNT);
    const phases = new Float32Array(BUBBLE_COUNT);

    const palette = [
      new THREE.Color('#9CF7FF'),
      new THREE.Color('#DFFBFF'),
      new THREE.Color('#7CEEFF'),
    ];

    for (let i = 0; i < BUBBLE_COUNT; i++) {
      const r = 4 + Math.random() * 54;
      const theta = Math.random() * Math.PI * 2;
      positions[i * 3] = Math.cos(theta) * r;
      positions[i * 3 + 1] = -36 + Math.random() * 72;
      positions[i * 3 + 2] = Math.sin(theta) * r;

      const c = palette[Math.floor(Math.random() * palette.length)];
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      sizes[i] = 2.2 + Math.random() * 4.0;
      speeds[i] = 0.55 + Math.random() * 1.4;
      phases[i] = Math.random() * Math.PI * 2;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uPointerWorld: { value: new THREE.Vector3() },
        uPointerActive: { value: 0 },
        uAerialHorizon: { value: new THREE.Color(SCATTERING_COLORS.horizon) },
        uAerialDeep: { value: new THREE.Color(SCATTERING_COLORS.deep) },
        uMieGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
        uSunDir: { value: SUN_DIRECTION.clone() },
        uAerialStart: { value: 12.0 },
        uAerialDensity: { value: 0.024 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uPointerWorld;
        uniform float uPointerActive;
        uniform vec3 uAerialHorizon;
        uniform vec3 uAerialDeep;
        uniform vec3 uMieGoldColor;
        uniform vec3 uSunDir;
        uniform float uAerialStart;
        uniform float uAerialDensity;

        attribute vec3 aColor;
        attribute float aSize;
        attribute float aSpeed;
        attribute float aPhase;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          float ySpan = 72.0;
          p.y = mod(p.y + uTime * aSpeed + 36.0, ySpan) - 36.0;
          p.x += sin(uTime * 0.75 + aPhase + p.y * 0.12) * 0.48;
          p.z += cos(uTime * 0.68 + aPhase * 1.3 + p.y * 0.10) * 0.48;

          if (uPointerActive > 0.5) {
            vec3 diff = p - uPointerWorld;
            float dist = length(diff);
            float push = smoothstep(9.5, 0.0, dist) * 1.65;
            if (dist > 0.001) {
              p += (diff / dist) * push;
            }
          }

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float depth = max(-mv.z, 1.0);
          gl_PointSize = clamp(aSize * uPixelRatio * (56.0 / depth), 1.5, 22.0 * uPixelRatio);

          float yFade = smoothstep(36.0, 26.0, abs(p.y));
          float depthFade = smoothstep(95.0, 12.0, depth);
          float camDist = length(mv.xyz);
          float optD = pow(max(camDist - uAerialStart, 0.0) * uAerialDensity, 1.25);
          vec3 rgbTrans = exp(-optD * vec3(1.55, 0.92, 0.58));
          float scatterAmt = clamp(1.0 - dot(rgbTrans, vec3(0.3333)), 0.0, 0.85);
          vec3 worldP = (modelMatrix * vec4(p, 1.0)).xyz;
          vec3 rayDir = normalize(worldP - cameraPosition);
          float cosTheta = dot(rayDir, normalize(uSunDir));
          float g = 0.72;
          float mie = (1.0 - g * g) / (4.0 * 3.14159265 * pow(max(1.0 + g * g - 2.0 * g * cosTheta, 0.0001), 1.5));
          float mieBoost = min(mie * 0.24, 0.42);
          vec3 scatteredCol = aColor * max(rgbTrans, vec3(0.28)) + uAerialHorizon * 1.15 * scatterAmt * 0.62 + uMieGoldColor * mieBoost * 0.45;
          vColor = scatteredCol;
          vAlpha = yFade * (0.18 + 0.46 * depthFade) * (1.0 - scatterAmt * 0.54) * (1.0 + mieBoost * 0.35);

          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5) discard;

          float rim = smoothstep(0.24, 0.45, d) * (1.0 - smoothstep(0.45, 0.5, d));
          float core = 0.18 * (1.0 - d * 2.0);
          float glint = smoothstep(0.16, 0.0, length(uv - vec2(0.14, -0.15))) * 0.85;

          float alpha = (rim * 0.92 + core + glint * 0.72) * vAlpha;
          vec3 col = mix(vColor * 0.95, vec3(1.35, 1.32, 1.25), clamp(glint, 0.0, 1.0));
          gl_FragColor = vec4(col, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return { points, material };
  }

  // ---------------------------------------------------------------------------
  // Layer 2: Biyolüminesan plankton & altın nur zerreleri
  // ---------------------------------------------------------------------------
  private createMotesLayer() {
    const positions = new Float32Array(MOTE_COUNT * 3);
    const colors = new Float32Array(MOTE_COUNT * 3);
    const sizes = new Float32Array(MOTE_COUNT);
    const phases = new Float32Array(MOTE_COUNT);
    const freqs = new Float32Array(MOTE_COUNT);

    const aqua = new THREE.Color('#8EEFFF');
    const foam = new THREE.Color('#D6FAFF');
    const gold = new THREE.Color('#FFEAA8');

    for (let i = 0; i < MOTE_COUNT; i++) {
      const r = 6 + Math.random() * 68;
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      positions[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = r * Math.cos(phi) * 0.76;
      positions[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);

      const pick = Math.random();
      const c = pick > 0.56 ? aqua : pick > 0.24 ? foam : gold;
      colors[i * 3] = c.r;
      colors[i * 3 + 1] = c.g;
      colors[i * 3 + 2] = c.b;

      sizes[i] = 1.3 + Math.random() * 2.1;
      phases[i] = Math.random() * Math.PI * 2;
      freqs[i] = 0.6 + Math.random() * 1.6;
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    geometry.setAttribute('aFreq', new THREE.BufferAttribute(freqs, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uAerialHorizon: { value: new THREE.Color(SCATTERING_COLORS.horizon) },
        uAerialDeep: { value: new THREE.Color(SCATTERING_COLORS.deep) },
        uMieGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
        uSunDir: { value: SUN_DIRECTION.clone() },
        uAerialStart: { value: 12.0 },
        uAerialDensity: { value: 0.024 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uAerialHorizon;
        uniform vec3 uAerialDeep;
        uniform vec3 uMieGoldColor;
        uniform vec3 uSunDir;
        uniform float uAerialStart;
        uniform float uAerialDensity;

        attribute vec3 aColor;
        attribute float aSize;
        attribute float aPhase;
        attribute float aFreq;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec3 p = position;
          p.y += sin(uTime * 0.34 + p.x * 0.12 + aPhase) * 0.95;
          p.x += cos(uTime * 0.24 + p.z * 0.11 + aPhase * 0.7) * 0.65;
          p.z += sin(uTime * 0.20 + p.y * 0.10 + aPhase * 1.1) * 0.52;

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float depth = max(-mv.z, 1.0);
          float twinkle = 0.55 + 0.45 * sin(uTime * aFreq + aPhase);
          gl_PointSize = clamp(aSize * uPixelRatio * (52.0 / depth) * (0.85 + 0.3 * twinkle), 1.2, 14.0 * uPixelRatio);

          float camDist = length(mv.xyz);
          float optD = pow(max(camDist - uAerialStart, 0.0) * uAerialDensity, 1.25);
          vec3 rgbTrans = exp(-optD * vec3(1.55, 0.92, 0.58));
          float scatterAmt = clamp(1.0 - dot(rgbTrans, vec3(0.3333)), 0.0, 0.85);
          vec3 worldP = (modelMatrix * vec4(p, 1.0)).xyz;
          vec3 rayDir = normalize(worldP - cameraPosition);
          float cosTheta = dot(rayDir, normalize(uSunDir));
          float g = 0.72;
          float mie = (1.0 - g * g) / (4.0 * 3.14159265 * pow(max(1.0 + g * g - 2.0 * g * cosTheta, 0.0001), 1.5));
          float mieBoost = min(mie * 0.24, 0.42);
          vColor = aColor * max(rgbTrans, vec3(0.28)) + uAerialHorizon * 1.15 * scatterAmt * 0.62 + uMieGoldColor * mieBoost * 0.42;
          vAlpha = twinkle * (0.20 + 0.55 * smoothstep(82.0, 10.0, depth)) * (1.0 - scatterAmt * 0.54) * (1.0 + mieBoost * 0.35);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5) discard;
          float glow = pow(1.0 - d * 2.0, 2.3);
          gl_FragColor = vec4(vColor, glow * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return { points, material };
  }

  // ---------------------------------------------------------------------------
  // Layer 3: Etkileşimli sıçrama & su buharı patlama havuzu (ring buffer)
  // ---------------------------------------------------------------------------
  private createBurstLayer() {
    const positions = new Float32Array(MAX_BURST * 3);
    const velocities = new Float32Array(MAX_BURST * 3);
    const colors = new Float32Array(MAX_BURST * 3);
    const sizes = new Float32Array(MAX_BURST);
    const ages = new Float32Array(MAX_BURST);
    const lifetimes = new Float32Array(MAX_BURST);
    const lives = new Float32Array(MAX_BURST);
    lives.fill(1.0);
    lifetimes.fill(1.0);
    ages.fill(1.0);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aLife', new THREE.BufferAttribute(lives, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uPixelRatio: { value: this.pixelRatio },
      },
      vertexShader: /* glsl */ `
        uniform float uPixelRatio;

        attribute vec3 aColor;
        attribute float aSize;
        attribute float aLife;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float life = clamp(aLife, 0.0, 1.0);
          float env = sin(life * 3.14159265);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          float depth = max(-mv.z, 1.0);

          gl_PointSize = life >= 0.999
            ? 0.0
            : clamp(aSize * env * uPixelRatio * (56.0 / depth), 0.0, 26.0 * uPixelRatio);

          vColor = aColor;
          vAlpha = env * 0.92;
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          vec2 uv = gl_PointCoord - vec2(0.5);
          float d = length(uv);
          if (d > 0.5 || vAlpha <= 0.004) discard;
          float halo = pow(1.0 - d * 2.0, 1.8);
          float core = smoothstep(0.24, 0.0, d);
          vec3 col = mix(vColor * 1.15, vec3(1.55, 1.48, 1.32), core * 0.72);
          gl_FragColor = vec4(col, (halo * 0.72 + core * 0.55) * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return {
      points,
      geometry,
      material,
      positions,
      velocities,
      colors,
      sizes,
      ages,
      lifetimes,
      lives,
    };
  }

  public emitBurst(origin: THREE.Vector3, count: number, colorHex: number, speedScale = 1.0) {
    const baseColor = new THREE.Color(colorHex);
    for (let i = 0; i < count; i++) {
      const idx = this.burstCursor;
      this.burstCursor = (this.burstCursor + 1) % MAX_BURST;

      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const dx = Math.sin(phi) * Math.cos(theta);
      const dy = Math.cos(phi);
      const dz = Math.sin(phi) * Math.sin(theta);

      const jitter = 0.12 + Math.random() * 0.24;
      this.burstPositions[idx * 3] = origin.x + dx * jitter;
      this.burstPositions[idx * 3 + 1] = origin.y + dy * jitter;
      this.burstPositions[idx * 3 + 2] = origin.z + dz * jitter;

      const speed = (1.6 + Math.random() * 3.8) * speedScale;
      this.burstVelocities[idx * 3] = dx * speed;
      this.burstVelocities[idx * 3 + 1] = dy * speed + 0.35 * speedScale;
      this.burstVelocities[idx * 3 + 2] = dz * speed;

      const tint = Math.random() > 0.5 ? this.tmpTintA : this.tmpTintB;
      this.tmpColor.copy(baseColor).lerp(tint, Math.random() * 0.45);
      this.burstColors[idx * 3] = this.tmpColor.r;
      this.burstColors[idx * 3 + 1] = this.tmpColor.g;
      this.burstColors[idx * 3 + 2] = this.tmpColor.b;

      this.burstSizes[idx] = 2.8 + Math.random() * 4.0;
      this.burstAges[idx] = 0;
      this.burstLifetimes[idx] = 0.85 + Math.random() * 0.7;
      this.burstLives[idx] = 0.001;
    }

    this.burstActive = true;
    (this.burstGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.burstGeo.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
  }

  // ---------------------------------------------------------------------------
  // Layer 4: Akıntı & Taktî‘ ağ akış parçacıkları (GPU quadratic Bezier)
  // ---------------------------------------------------------------------------
  private createStreamLayer() {
    const dummyPos = new Float32Array(STREAM_COUNT * 3);
    const starts = new Float32Array(STREAM_COUNT * 3);
    const controls = new Float32Array(STREAM_COUNT * 3);
    const ends = new Float32Array(STREAM_COUNT * 3);
    const colors = new Float32Array(STREAM_COUNT * 3);
    const sizes = new Float32Array(STREAM_COUNT);
    const speeds = new Float32Array(STREAM_COUNT);
    const offsets = new Float32Array(STREAM_COUNT);

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(dummyPos, 3));
    geometry.setAttribute('aStart', new THREE.BufferAttribute(starts, 3));
    geometry.setAttribute('aControl', new THREE.BufferAttribute(controls, 3));
    geometry.setAttribute('aEnd', new THREE.BufferAttribute(ends, 3));
    geometry.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geometry.setAttribute('aSpeed', new THREE.BufferAttribute(speeds, 1));
    geometry.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 1));

    const material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: { value: 0 },
        uPixelRatio: { value: this.pixelRatio },
        uAerialHorizon: { value: new THREE.Color(SCATTERING_COLORS.horizon) },
        uAerialDeep: { value: new THREE.Color(SCATTERING_COLORS.deep) },
        uMieGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
        uSunDir: { value: SUN_DIRECTION.clone() },
        uAerialStart: { value: 12.0 },
        uAerialDensity: { value: 0.024 },
      },
      vertexShader: /* glsl */ `
        uniform float uTime;
        uniform float uPixelRatio;
        uniform vec3 uAerialHorizon;
        uniform vec3 uAerialDeep;
        uniform vec3 uMieGoldColor;
        uniform vec3 uSunDir;
        uniform float uAerialStart;
        uniform float uAerialDensity;

        attribute vec3 aStart;
        attribute vec3 aControl;
        attribute vec3 aEnd;
        attribute vec3 aColor;
        attribute float aSize;
        attribute float aSpeed;
        attribute float aOffset;

        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float s = fract(uTime * aSpeed + aOffset);
          vec3 p0 = mix(aStart, aControl, s);
          vec3 p1 = mix(aControl, aEnd, s);
          vec3 p = mix(p0, p1, s);

          vec4 mv = modelViewMatrix * vec4(p, 1.0);
          float depth = max(-mv.z, 1.0);
          float env = sin(s * 3.14159265);

          gl_PointSize = aSize <= 0.01
            ? 0.0
            : clamp(aSize * (0.75 + 0.4 * env) * uPixelRatio * (52.0 / depth), 0.0, 18.0 * uPixelRatio);

          float camDist = length(mv.xyz);
          float optD = pow(max(camDist - uAerialStart, 0.0) * uAerialDensity, 1.25);
          vec3 rgbTrans = exp(-optD * vec3(1.55, 0.92, 0.58));
          float scatterAmt = clamp(1.0 - dot(rgbTrans, vec3(0.3333)), 0.0, 0.85);
          vec3 worldP = (modelMatrix * vec4(p, 1.0)).xyz;
          vec3 rayDir = normalize(worldP - cameraPosition);
          float cosTheta = dot(rayDir, normalize(uSunDir));
          float g = 0.72;
          float mie = (1.0 - g * g) / (4.0 * 3.14159265 * pow(max(1.0 + g * g - 2.0 * g * cosTheta, 0.0001), 1.5));
          float mieBoost = min(mie * 0.24, 0.42);
          vColor = aColor * max(rgbTrans, vec3(0.28)) + uAerialHorizon * 1.15 * scatterAmt * 0.62 + uMieGoldColor * mieBoost * 0.42;
          vAlpha = env * (0.30 + 0.60 * smoothstep(88.0, 10.0, depth)) * (1.0 - scatterAmt * 0.54) * (1.0 + mieBoost * 0.35);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vColor;
        varying float vAlpha;

        void main() {
          float d = length(gl_PointCoord - vec2(0.5));
          if (d > 0.5 || vAlpha <= 0.004) discard;
          float glow = pow(1.0 - d * 2.0, 2.0);
          vec3 col = mix(vColor * 1.1, vec3(1.45, 1.40, 1.25), smoothstep(0.22, 0.0, d) * 0.6);
          gl_FragColor = vec4(col, glow * vAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      vertexColors: false,
      blending: THREE.AdditiveBlending,
    });

    const points = new THREE.Points(geometry, material);
    points.frustumCulled = false;
    return {
      points,
      geometry,
      material,
      starts,
      controls,
      ends,
      colors,
      sizes,
      speeds,
      offsets,
    };
  }

  private buildRootVortexCurves(): StreamCurve[] {
    const curves: StreamCurve[] = [];
    const arcCount = 36;
    for (let i = 0; i < arcCount; i++) {
      const r = 3.9 + (i / arcCount) * 4.5;
      const tiltX = ((i % 7) - 3) * 0.24;
      const tiltZ = ((i % 5) - 2) * 0.2;
      const startAngle = (i / arcCount) * Math.PI * 2;
      const span = 1.65 + (i % 4) * 0.45;
      const midAngle = startAngle + span * 0.5;
      const endAngle = startAngle + span;
      const euler = new THREE.Euler(tiltX, 0, tiltZ);

      const start = new THREE.Vector3(Math.cos(startAngle) * r, -0.8 + (i % 3) * 0.4, Math.sin(startAngle) * r).applyEuler(euler);
      const control = new THREE.Vector3(
        Math.cos(midAngle) * (r + 1.15),
        Math.sin(i * 1.1) * 1.4,
        Math.sin(midAngle) * (r + 1.15)
      ).applyEuler(euler);
      const end = new THREE.Vector3(Math.cos(endAngle) * r, 0.9 - (i % 3) * 0.4, Math.sin(endAngle) * r).applyEuler(euler);

      curves.push({ start, control, end });
    }
    return curves;
  }

  private applyStreamCurves(curves: StreamCurve[], mode: SceneLevel) {
    if (curves.length === 0) {
      this.streamSizes.fill(0);
      (this.streamGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      return;
    }

    const aqua = new THREE.Color('#8EEFFF');
    const gold = new THREE.Color('#FFE8A3');
    const foam = new THREE.Color('#DDFBFF');

    for (let i = 0; i < STREAM_COUNT; i++) {
      const c = curves[i % curves.length];
      this.streamStarts[i * 3] = c.start.x;
      this.streamStarts[i * 3 + 1] = c.start.y;
      this.streamStarts[i * 3 + 2] = c.start.z;

      this.streamControls[i * 3] = c.control.x;
      this.streamControls[i * 3 + 1] = c.control.y;
      this.streamControls[i * 3 + 2] = c.control.z;

      this.streamEnds[i * 3] = c.end.x;
      this.streamEnds[i * 3 + 1] = c.end.y;
      this.streamEnds[i * 3 + 2] = c.end.z;

      const pick = Math.random();
      const col = mode === 'root'
        ? (pick > 0.45 ? aqua : gold)
        : mode === 'books'
          ? (pick > 0.5 ? aqua : pick > 0.2 ? gold : foam)
          : (pick > 0.35 ? foam : pick > 0.15 ? aqua : gold);

      this.streamColors[i * 3] = col.r;
      this.streamColors[i * 3 + 1] = col.g;
      this.streamColors[i * 3 + 2] = col.b;

      this.streamSizes[i] = mode === 'root' ? 2.0 + Math.random() * 2.2 : 2.3 + Math.random() * 2.6;
      this.streamSpeeds[i] = mode === 'root' ? 0.12 + Math.random() * 0.14 : 0.16 + Math.random() * 0.2;
      this.streamOffsets[i] = Math.random();
    }

    (this.streamGeo.getAttribute('aStart') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aControl') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aEnd') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aSpeed') as THREE.BufferAttribute).needsUpdate = true;
    (this.streamGeo.getAttribute('aOffset') as THREE.BufferAttribute).needsUpdate = true;
  }

  public setBookStreamCurves(curves: StreamCurve[]) {
    this.bookCurves = curves;
    if (this.currentLevel === 'books') {
      this.applyStreamCurves(this.bookCurves, 'books');
    }
  }

  public setBabStreamCurves(curves: StreamCurve[]) {
    this.babCurves = curves;
    if (this.currentLevel === 'babs') {
      this.applyStreamCurves(this.babCurves, 'babs');
    }
  }

  public setLevel(level: SceneLevel) {
    this.currentLevel = level;
    if (level === 'root') {
      this.applyStreamCurves(this.rootCurves, 'root');
    } else if (level === 'books') {
      this.applyStreamCurves(this.bookCurves, 'books');
    } else {
      this.applyStreamCurves(this.babCurves, 'babs');
    }
  }

  public setPixelRatio(pr: number) {
    this.pixelRatio = pr;
    this.bubblesMat.uniforms.uPixelRatio.value = pr;
    this.motesMat.uniforms.uPixelRatio.value = pr;
    this.burstMat.uniforms.uPixelRatio.value = pr;
    this.streamMat.uniforms.uPixelRatio.value = pr;
  }

  public setAerialParams(start: number, density: number) {
    this.bubblesMat.uniforms.uAerialStart.value = start;
    this.bubblesMat.uniforms.uAerialDensity.value = density;
    this.motesMat.uniforms.uAerialStart.value = start;
    this.motesMat.uniforms.uAerialDensity.value = density;
    this.streamMat.uniforms.uAerialStart.value = start;
    this.streamMat.uniforms.uAerialDensity.value = density;
  }

  public update(dt: number, elapsed: number, pointerWorld: THREE.Vector3, pointerActive: boolean) {
    this.bubblesMat.uniforms.uTime.value = elapsed;
    this.bubblesMat.uniforms.uPointerWorld.value.copy(pointerWorld);
    this.bubblesMat.uniforms.uPointerActive.value = pointerActive ? 1.0 : 0.0;

    this.motesMat.uniforms.uTime.value = elapsed;
    this.streamMat.uniforms.uTime.value = elapsed;

    if (this.burstActive) {
      let anyAlive = false;
      const drag = Math.pow(0.16, dt);

      for (let i = 0; i < MAX_BURST; i++) {
        if (this.burstLives[i] >= 1.0) continue;

        this.burstAges[i] += dt;
        const life = this.burstAges[i] / this.burstLifetimes[i];
        if (life >= 1.0) {
          this.burstLives[i] = 1.0;
          this.burstSizes[i] = 0;
          continue;
        }

        anyAlive = true;
        this.burstLives[i] = life;

        const base = i * 3;
        this.burstVelocities[base] *= drag;
        this.burstVelocities[base + 1] = (this.burstVelocities[base + 1] + 0.65 * dt) * drag;
        this.burstVelocities[base + 2] *= drag;

        this.burstPositions[base] += this.burstVelocities[base] * dt;
        this.burstPositions[base + 1] += this.burstVelocities[base + 1] * dt;
        this.burstPositions[base + 2] += this.burstVelocities[base + 2] * dt;
      }

      this.burstActive = anyAlive;
      (this.burstGeo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
      (this.burstGeo.getAttribute('aLife') as THREE.BufferAttribute).needsUpdate = true;
    }
  }

  public dispose() {
    this.bubblesPoints.geometry.dispose();
    this.bubblesMat.dispose();
    this.motesPoints.geometry.dispose();
    this.motesMat.dispose();
    this.burstGeo.dispose();
    this.burstMat.dispose();
    this.streamGeo.dispose();
    this.streamMat.dispose();
    this.scene.remove(this.group);
  }
}
