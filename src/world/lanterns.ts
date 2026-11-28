import * as T from "three";
import type { Landscape, System } from "./landscape";

/**
 * Candle-warm light of the stone lanterns at dusk: their fire boxes glow (materials.json toro_fire,
 * the same evening ramp), and each throws a faint pool of light on the stones and gravel around its
 * foot and a soft halo in the damp air round the fire box. Both are additive quads (one instanced
 * draw each), not lights: twenty point lights would be paid for on every pixel of the scene.
 */
export class Lanterns implements System {
  private pool: T.InstancedMesh;
  private halo: T.InstancedMesh;
  private u = { uGlow: { value: 0 }, uTimeL: { value: 0 } };
  constructor(land: Landscape) {
    const rows = land.world.data.objects.filter((o) => o.asset === "toro");
    const h = land.world.height;
    const warm = new T.Color(1.0, 0.62, 0.3);
    const common = { transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: true, fog: false };
    const poolMat = new T.ShaderMaterial({
      ...common,
      uniforms: { ...this.u, uColor: { value: warm } },
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
      vertexShader: /* glsl */ `
        varying vec2 vP; varying float vSeed;
        void main() {
          vP = position.xz * 2.0;
          vSeed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.11;
          gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlow, uTimeL; uniform vec3 uColor; varying vec2 vP; varying float vSeed;
        void main() {
          float r = length(vP);
          if (r > 1.0) discard;
          float flick = 0.88 + 0.12 * sin(uTimeL * 7.3 + vSeed) * sin(uTimeL * 3.1 + vSeed * 2.0);
          float f = (1.0 - r * r) * (1.0 - r * r) * exp(-r * 3.0);
          gl_FragColor = vec4(uColor * f * uGlow * flick * 0.22, 1.0);
        }`,
    });
    const haloMat = new T.ShaderMaterial({
      ...common,
      uniforms: { ...this.u, uColor: { value: warm } },
      vertexShader: /* glsl */ `
        varying vec2 vQ; varying float vSeed;
        void main() {
          vQ = position.xy * 2.0;
          vSeed = instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.11;
          // a camera-facing quad round the fire box
          vec4 c = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          c.xy += position.xy * 1.6;
          gl_Position = projectionMatrix * c;
        }`,
      fragmentShader: /* glsl */ `
        uniform float uGlow, uTimeL; uniform vec3 uColor; varying vec2 vQ; varying float vSeed;
        void main() {
          float r = length(vQ);
          if (r > 1.0) discard;
          float flick = 0.9 + 0.1 * sin(uTimeL * 8.1 + vSeed);
          float f = (exp(-r * 6.0) * 0.8 + exp(-r * 2.5) * 0.08) * (1.0 - r * r) * (1.0 - r * r);
          gl_FragColor = vec4(uColor * f * uGlow * flick * 0.45, 1.0);
        }`,
    });
    const quad = new T.PlaneGeometry(1, 1);
    const flat = quad.clone().rotateX(-Math.PI / 2);
    this.pool = new T.InstancedMesh(flat, poolMat, rows.length);
    this.halo = new T.InstancedMesh(quad, haloMat, rows.length);
    const m = new T.Matrix4();
    rows.forEach((o, i) => {
      const [x, y, z] = o.position, s = o.scale[0];
      // the pool on the ground under the lantern (the lantern may stand on a pedestal or the paving)
      const g = Math.max(h.sample(x, z), y);
      this.pool.setMatrixAt(i, m.compose(new T.Vector3(x, g + 0.04, z), new T.Quaternion(), new T.Vector3(4.2 * s, 1, 4.2 * s)));
      this.halo.setMatrixAt(i, m.compose(new T.Vector3(x, y + 1.69 * s, z), new T.Quaternion(), new T.Vector3(s, s, s)));
    });
    for (const mesh of [this.pool, this.halo]) {
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
      mesh.frustumCulled = false;
      mesh.renderOrder = 3;
      mesh.visible = false;
      land.scene.add(mesh);
    }
  }
  setTime(h: number) {
    // as the fire boxes (toro_fire's dusk ramp): lit from about 18:05, full by 18:45
    const t = T.MathUtils.smoothstep(h, 18.05, 18.75);
    this.u.uGlow.value = t;
    this.pool.visible = this.halo.visible = t > 0.001;
  }
  update(dt: number) {
    this.u.uTimeL.value += dt;
  }
}
