import * as THREE from 'three';

export const SUN_DIRECTION = new THREE.Vector3(0.55, 0.82, 0.62).normalize();

export const SCATTERING_COLORS = {
  horizon: '#0d5680',
  deep: '#031a30',
  rayleighSky: '#1678a8',
  sunCyan: '#7beaff',
  mieGold: '#ffe3a3',
} as const;

export const SCATTERING_GLSL = /* glsl */ `
  float rayleighPhase(float cosTheta) {
    return 0.75 * (1.0 + cosTheta * cosTheta);
  }

  float miePhase(float cosTheta, float g) {
    float g2 = g * g;
    float denom = max(1.0 + g2 - 2.0 * g * cosTheta, 0.0001);
    return (1.0 - g2) / (4.0 * 3.14159265 * pow(denom, 1.5));
  }

  // Beer-Lambert RGB extinction: red absorbs fastest, green intermediate, blue penetrates farthest
  vec3 beerLambertTransmittance(float opticalDepth) {
    float d = pow(max(opticalDepth, 0.0), 1.25);
    return exp(-d * vec3(1.55, 0.92, 0.58));
  }
`;
