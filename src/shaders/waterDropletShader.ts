import * as THREE from 'three';
import { SCATTERING_COLORS, SCATTERING_GLSL, SUN_DIRECTION } from './atmosphericScattering';

export interface WaterDropletOptions {
  baseColor: string;
  rimColor: string;
  glowColor: string;
  seed?: number;
  opacity?: number;
  wobbleAmp?: number;
  displacementFreq?: number;
  isHero?: boolean;
}

const VERTEX_SHADER = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform float uHover;
  uniform float uSelected;
  uniform float uWobbleAmp;
  uniform float uDispFreq;
  uniform float uRippleBoost;
  uniform float uIsHero;
  uniform vec3 uImpactDir;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vWave;
  varying float vDisp;

  // Compact 3D Simplex noise (Ashima / Gustavson) - zero UV seam artifacts on spheres
  vec3 mod289(vec3 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 mod289(vec4 x) { return x - floor(x * (1.0 / 289.0)) * 289.0; }
  vec4 permute(vec4 x) { return mod289(((x * 34.0) + 1.0) * x); }
  vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }

  float snoise(vec3 v) {
    const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
    const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);

    vec3 i  = floor(v + dot(v, C.yyy));
    vec3 x0 = v - i + dot(i, C.xxx);

    vec3 g = step(x0.yzx, x0.xyz);
    vec3 l = 1.0 - g;
    vec3 i1 = min(g.xyz, l.zxy);
    vec3 i2 = max(g.xyz, l.zxy);

    vec3 x1 = x0 - i1 + C.xxx;
    vec3 x2 = x0 - i2 + C.yyy;
    vec3 x3 = x0 - D.yyy;

    i = mod289(i);
    vec4 p = permute(permute(permute(
              i.z + vec4(0.0, i1.z, i2.z, 1.0))
            + i.y + vec4(0.0, i1.y, i2.y, 1.0))
            + i.x + vec4(0.0, i1.x, i2.x, 1.0));

    float n_ = 0.142857142857;
    vec3 ns = n_ * D.wyz - D.xzx;

    vec4 j = p - 49.0 * floor(p * ns.z * ns.z);

    vec4 x_ = floor(j * ns.z);
    vec4 y_ = floor(j - 7.0 * x_);

    vec4 x = x_ * ns.x + ns.yyyy;
    vec4 y = y_ * ns.x + ns.yyyy;
    vec4 h = 1.0 - abs(x) - abs(y);

    vec4 b0 = vec4(x.xy, y.xy);
    vec4 b1 = vec4(x.zw, y.zw);

    vec4 s0 = floor(b0) * 2.0 + 1.0;
    vec4 s1 = floor(b1) * 2.0 + 1.0;
    vec4 sh = -step(h, vec4(0.0));

    vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
    vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;

    vec3 p0 = vec3(a0.xy, h.x);
    vec3 p1 = vec3(a0.zw, h.y);
    vec3 p2 = vec3(a1.xy, h.z);
    vec3 p3 = vec3(a1.zw, h.w);

    vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
    p0 *= norm.x;
    p1 *= norm.y;
    p2 *= norm.z;
    p3 *= norm.w;

    vec4 m = max(0.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
    m = m * m;
    return 42.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
  }

  float calcDisplacement(vec3 dir, float t, float amp) {
    float n1 = snoise(dir * uDispFreq + vec3(t * 0.42, -t * 0.35, t * 0.28 + uSeed * 7.3)) * 0.62;
    float n2 = snoise(dir * (uDispFreq * 2.15) + vec3(-t * 0.72, t * 0.64, -t * 0.51 + uSeed * 13.1)) * 0.28;
    float n3Weight = 0.10 + uHover * 0.08 + uIsHero * 0.06;
    float n3 = snoise(dir * (uDispFreq * 4.1) + vec3(t * 1.15, t * 0.95, -t * 0.85)) * n3Weight;

    vec3 imp = length(uImpactDir) > 0.001 ? normalize(uImpactDir) : vec3(0.0, 1.0, 0.0);
    float ang = acos(clamp(dot(dir, imp), -0.9999, 0.9999));
    float ripple = sin(ang * 14.0 - uTime * 9.5) * exp(-ang * 1.8) * uRippleBoost * 0.48;

    return (n1 + n2 + n3 + ripple) * amp;
  }

  vec3 displacePoint(vec3 basePos, float t, float amp, out float dVal) {
    vec3 dir = normalize(basePos);
    dVal = calcDisplacement(dir, t, amp);
    float breathe = 1.0 + sin(t * 0.8 + uSeed * 6.2831) * 0.03;
    vec3 outPos = basePos;
    outPos.y *= breathe;
    outPos += dir * dVal;
    return outPos;
  }

  void main() {
    float t = uTime * (1.1 + uHover * 0.65 + uRippleBoost * 0.9) + uSeed * 6.2831;
    float amp = uWobbleAmp * (1.0 + uHover * 0.65 + uSelected * 0.35 + uRippleBoost * 0.9);

    vec3 n = normalize(normal);
    vec3 upRef = abs(n.y) < 0.99 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
    vec3 T = normalize(cross(upRef, n));
    vec3 B = normalize(cross(n, T));

    float eps = 0.035;
    float lenP = length(position);
    float d0, dT, dB;
    vec3 p0 = displacePoint(position, t, amp, d0);
    vec3 pT = displacePoint(normalize(position + T * eps) * lenP, t, amp, dT);
    vec3 pB = displacePoint(normalize(position + B * eps) * lenP, t, amp, dB);

    vec3 displacedNormal = normalize(cross(pT - p0, pB - p0));
    if (dot(displacedNormal, n) < 0.0) displacedNormal = -displacedNormal;

    vDisp = d0;
    vWave = clamp(d0 / max(amp, 0.0001), -1.5, 1.5);
    vLocalPos = p0;

    vec4 worldPosition = modelMatrix * vec4(p0, 1.0);
    vWorldPos = worldPosition.xyz;
    vNormalWorld = normalize(mat3(modelMatrix) * displacedNormal);

    gl_Position = projectionMatrix * viewMatrix * worldPosition;
  }
`;

const FRAGMENT_SHADER = /* glsl */ `
  uniform float uTime;
  uniform vec3 uBaseColor;
  uniform vec3 uRimColor;
  uniform vec3 uGlowColor;
  uniform float uHover;
  uniform float uSelected;
  uniform float uDim;
  uniform float uOpacity;
  uniform float uSeed;
  uniform float uIsHero;
  uniform vec3 uAerialHorizon;
  uniform vec3 uAerialDeep;
  uniform vec3 uAerialSunColor;
  uniform vec3 uMieGoldColor;
  uniform vec3 uSunDir;
  uniform float uAerialStart;
  uniform float uAerialDensity;

  varying vec3 vNormalWorld;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vWave;
  varying float vDisp;

  ${SCATTERING_GLSL}

  void main() {
    vec3 N = normalize(vNormalWorld);
    vec3 viewVec = vWorldPos - cameraPosition;
    float camDist = length(viewVec);
    vec3 rayDir = viewVec / max(camDist, 0.0001);
    vec3 V = -rayDir;
    float ndotv = max(dot(N, V), 0.0);

    // Beer-Lambert RGB optik geçirgenlik & Rayleigh/Mie saçılım hazırlığı
    float rawDepth = max(camDist - uAerialStart, 0.0) * uAerialDensity;
    float focusClear = clamp(uHover * 0.55 + uSelected * 0.70, 0.0, 0.75);
    float opticalDepth = rawDepth * (1.0 - focusClear);

    vec3 rawTrans = beerLambertTransmittance(opticalDepth);
    vec3 transmittance = max(rawTrans, vec3(0.18));
    float scatterAmt = clamp(1.0 - dot(transmittance, vec3(0.3333)), 0.0, 0.86);
    float clarity = 1.0 - scatterAmt * 0.76;

    // Fresnel cam-su kenar ışığı
    float fresnel = pow(1.0 - ndotv, uIsHero > 0.5 ? 2.15 : 2.4);

    // Üst-sağ sıcak altın speküler yansıma (atmosferik güneş yönüyle hizalı)
    vec3 L1 = normalize(uSunDir);
    vec3 H1 = normalize(L1 + V);
    float spec1 = pow(max(dot(N, H1), 0.0), 64.0) * clarity;
    float softSpec = pow(max(dot(N, H1), 0.0), 12.0) * clarity;

    vec3 L2 = normalize(vec3(-0.7, -0.5, 0.4));
    vec3 H2 = normalize(L2 + V);
    float spec2 = pow(max(dot(N, H2), 0.0), 22.0) * clarity;

    // Su altı iç kostik parıltısı (berrak deniz ışığı + dalga tepesi kırılması)
    float caustic = 0.5 + 0.5 * sin(vLocalPos.x * 4.5 + uTime * 1.3 + uSeed * 9.0)
                  * cos(vLocalPos.y * 4.1 - uTime * 1.0 + vLocalPos.z * 3.0);
    caustic = pow(caustic, 3.0) * (uIsHero > 0.5 ? 0.40 : 0.27);
    caustic *= (0.85 + 0.35 * max(0.0, vWave)) * clarity;

    // Tepe/çukur alt yüzey derinlik tonlaması (displacement hacmini belirginleştirir)
    float crestMask = smoothstep(-0.35, 0.65, vWave);
    vec3 troughCol = uBaseColor * 0.78;
    vec3 crestCol = mix(uBaseColor, uRimColor, 0.32);
    vec3 bodyCol = mix(troughCol, crestCol, crestMask);

    // Üstten yumuşak gökyüzü-su yansıması + ferah iç gövde (HDR bloom için dengeli gövde)
    float skyBounce = smoothstep(-0.2, 0.9, N.y) * 0.18;
    vec3 core = bodyCol * (0.52 + 0.30 * ndotv);
    core += uRimColor * skyBounce;
    core += mix(uRimColor, uGlowColor, 0.18) * caustic;
    core += uRimColor * softSpec * 0.32;

    vec3 rimMix = mix(uRimColor, uGlowColor, clamp(uHover * 0.65 + uSelected * 0.85 + uIsHero * 0.22, 0.0, 1.0));
    vec3 col = mix(core, rimMix, fresnel * 0.90);
    col += uGlowColor * spec1 * (1.25 + uHover * 0.85 + uSelected * 0.55);
    col += uRimColor * spec2 * 0.52;
    col += uGlowColor * (uHover * 0.24 + uSelected * 0.32 + max(0.0, vWave) * 0.12 + clamp(vDisp, 0.0, 0.25) * 0.14);

    // Parlak damla merkezi yansıması (yumuşak ıslak cam parıltısı — HDR bloom tetikleyici)
    float beadHighlight = smoothstep(0.95, 0.997, max(dot(N, H1), 0.0)) * clarity;
    col += vec3(1.0, 0.98, 0.92) * beadHighlight * 0.68;

    // Fiziksel Rayleigh + Henyey-Greenstein Mie ileri saçılımı ve Beer-Lambert sönümleme
    float cosTheta = dot(rayDir, L1);
    float rPhase = rayleighPhase(cosTheta);
    float mPhase = miePhase(cosTheta, 0.74);

    vec3 rayleighIn = mix(uAerialDeep, uAerialHorizon, smoothstep(-0.45, 0.65, rayDir.y)) * (0.72 + 0.28 * rPhase);
    vec3 mieIn = mix(uAerialSunColor, uMieGoldColor, 0.55) * min(mPhase * 0.38, 0.52);
    vec3 inScatter = (rayleighIn + mieIn) * (vec3(1.0) - transmittance);

    float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
    col = mix(col, vec3(luma), scatterAmt * 0.34);
    col = col * transmittance + inScatter;

    float dimFactor = mix(1.0, 0.22, uDim);
    col *= dimFactor;

    float alpha = mix(uOpacity * (0.58 + fresnel * 0.42 + spec1 * 0.30), 0.16, uDim);
    alpha *= (1.0 - scatterAmt * 0.22);
    alpha = clamp(alpha + uHover * 0.14 + uSelected * 0.18, 0.08, 0.98);

    gl_FragColor = vec4(col, alpha);
  }
`;

export function createWaterDropletMaterial(opts: WaterDropletOptions): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    uniforms: {
      uTime: { value: 0 },
      uSeed: { value: opts.seed ?? Math.random() },
      uBaseColor: { value: new THREE.Color(opts.baseColor) },
      uRimColor: { value: new THREE.Color(opts.rimColor) },
      uGlowColor: { value: new THREE.Color(opts.glowColor) },
      uHover: { value: 0 },
      uSelected: { value: 0 },
      uDim: { value: 0 },
      uOpacity: { value: opts.opacity ?? 0.86 },
      uWobbleAmp: { value: opts.wobbleAmp ?? 0.11 },
      uDispFreq: { value: opts.displacementFreq ?? 1.85 },
      uRippleBoost: { value: 0 },
      uImpactDir: { value: new THREE.Vector3(0, 1, 0) },
      uIsHero: { value: opts.isHero ? 1.0 : 0.0 },
      uAerialHorizon: { value: new THREE.Color(SCATTERING_COLORS.horizon) },
      uAerialDeep: { value: new THREE.Color(SCATTERING_COLORS.deep) },
      uAerialSunColor: { value: new THREE.Color(SCATTERING_COLORS.sunCyan) },
      uMieGoldColor: { value: new THREE.Color(SCATTERING_COLORS.mieGold) },
      uSunDir: { value: SUN_DIRECTION.clone() },
      uAerialStart: { value: 12.0 },
      uAerialDensity: { value: 0.024 },
    },
    transparent: true,
    depthWrite: true,
  });
}

// 6 Ana Kubbeye göre berrak Ege / Akdeniz deniz mücevheri tonları
export const CATEGORY_DROPLET_PALETTES: Record<string, { base: string; rim: string; glow: string; hex: string }> = {
  'vahiy-iman-ilim': { base: '#0E8BB2', rim: '#9CF7FF', glow: '#FFE8A3', hex: '#7CEEFF' },
  ibadetler: { base: '#126CA8', rim: '#A8E8FF', glow: '#F7DF9A', hex: '#7FD4FF' },
  'muamelat-iktisat': { base: '#0E8A8F', rim: '#8EF7EE', glow: '#F6DC91', hex: '#74EAE0' },
  'cihad-tarih-tefsir': { base: '#1E5A9E', rim: '#A5D8FF', glow: '#FFE3A0', hex: '#86C3FF' },
  'aile-ahlak-rikak': { base: '#2889A6', rim: '#B8F6FF', glow: '#FFE7A8', hex: '#9EE8F7' },
  'hukuk-fiten-tevhid': { base: '#1D7496', rim: '#D2F1FF', glow: '#FFE599', hex: '#B4E3FA' },
};

export function getCategoryPalette(categoryId: string) {
  return CATEGORY_DROPLET_PALETTES[categoryId] ?? CATEGORY_DROPLET_PALETTES['vahiy-iman-ilim'];
}
