// The model's colours on the GPU: a table of the mixes' colours per surface angle, sampled by the vertex shader at
// the angle of each corner's own face to the bed (so a face next to a crease shows its own mix at its own angle; the
// smoothed normals only shade). Turning the model, or changing a mix, touches no vertex.
import * as THREE from 'three';
import { PAINT_SLICES } from '../lib/topFaceRule';

/** 0..90 degrees in steps of 1 degree */
export const LUT_STEPS = 91;

/** the rows of the table for one region: a face in the mix of each slice of angle, in the wall recipe, turned down */
export const LUT_ROWS = PAINT_SLICES + 2;

export interface Paint {
  uniforms: {
    uLut: { value: THREE.DataTexture };
    /** dot(uUp, normal) is the height of a model normal in the orientation the colours are of */
    uUp: { value: THREE.Vector3 };
  };
  /** `rgba`: LUT_STEPS x (regions x LUT_ROWS) linear colours */
  setTable(rgba: Float32Array): void;
  apply(material: THREE.Material): void;
  dispose(): void;
}

function texture(rgba: Float32Array): THREE.DataTexture {
  const t = new THREE.DataTexture(
    rgba,
    LUT_STEPS,
    rgba.length / (LUT_STEPS * 4),
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  t.needsUpdate = true;
  return t;
}

const PARS = `
attribute float aRegion;
attribute float aTop;
attribute vec3 aFace;
uniform sampler2D uLut;
uniform vec3 uUp;
`;

const COLOUR = `
{
  float nz = dot(aFace, uUp);
  int slice = int(aTop + 0.5) - 1;
  int row = int(aRegion + 0.5) * ${LUT_ROWS} + (nz < 0.0 ? ${PAINT_SLICES + 1} : (slice >= 0 && slice < ${PAINT_SLICES} ? slice : ${PAINT_SLICES}));
  float tilt = clamp(degrees(acos(min(1.0, abs(nz)))), 0.0, 90.0);
  int k = int(min(floor(tilt), ${LUT_STEPS - 2}.0));
  vColor.rgb = mix(
    texelFetch(uLut, ivec2(k, row), 0).rgb,
    texelFetch(uLut, ivec2(k + 1, row), 0).rgb,
    tilt - float(k)
  );
}
`;

/**
 * The alpha painted surfaces are drawn with: 1, except while the peeled view draws its opaque picture, where
 * PRINTED_ALPHA tells the printed surfaces from the floor (viewerPeel.ts).
 */
export const surfaceAlpha = { value: 1 };
export const PRINTED_ALPHA = 0.5;

/** Draw a material's surfaces as printed ones (`surfaceAlpha`). Call inside its `onBeforeCompile`. */
export function markPrinted(sh: THREE.WebGLProgramParametersWithUniforms) {
  sh.uniforms.uSurfaceAlpha = surfaceAlpha;
  sh.fragmentShader =
    'uniform float uSurfaceAlpha;\n' +
    sh.fragmentShader.replace(
      '#include <dithering_fragment>',
      '#include <dithering_fragment>\ngl_FragColor.a *= uSurfaceAlpha;',
    );
}

export function createPaint(): Paint {
  const uniforms: Paint['uniforms'] = {
    uLut: { value: texture(new Float32Array(LUT_STEPS * LUT_ROWS * 4)) },
    uUp: { value: new THREE.Vector3(0, 0, 1) },
  };
  return {
    uniforms,
    setTable(rgba) {
      uniforms.uLut.value.dispose();
      uniforms.uLut.value = texture(rgba);
    },
    apply(material) {
      const before = material.onBeforeCompile.bind(material);
      const key = material.customProgramCacheKey();
      material.onBeforeCompile = (sh, renderer) => {
        before(sh, renderer);
        Object.assign(sh.uniforms, uniforms);
        markPrinted(sh);
        sh.vertexShader =
          PARS +
          sh.vertexShader.replace(
            '#include <color_vertex>',
            '#include <color_vertex>' + COLOUR,
          );
      };
      material.customProgramCacheKey = () => key + ':p3c-paint';
    },
    dispose: () => uniforms.uLut.value.dispose(),
  };
}
