import type {Effect} from "@babylonjs/core/Materials/effect";
import type {Scene} from "@babylonjs/core/scene";
import type {SpriteManager} from "@babylonjs/core/Sprites/spriteManager";
import type {ShadowGenerator} from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import {Constants} from "@babylonjs/core/Engines/constants";
import {ShaderStore} from "@babylonjs/core/Engines/shaderStore";
import {spritesVertexShader} from "@babylonjs/core/Shaders/sprites.vertex";
import {spritesPixelShader} from "@babylonjs/core/Shaders/sprites.fragment";

const SHADER = "sunShadowSprites";
/** Share of a lit surface's brightness that is sun, as for the clouds (cloud-shadow-node.ts, SUN_SHARE). */
const SUN_SHARE = 0.8;
const UNIFORMS = ["sunShadowMatrix", "sunShadowInfo"];
const SAMPLER = "sunShadowMap";

/** Effects are shared by all sprite managers of a scene: bound to the sun's shadow once. */
const bound = new WeakSet<Effect>();

/**
 * The shadows of units and buildings on a tile's sprites (stones, flowers, tall grass). Babylon's sprites
 * know no shadows: in the builder's shadow they stayed as bright as in the sun. Here they read the sun's
 * shadow map as the ground does. They cast none, so Babylon's exponential lookup suits them.
 */
export function receiveSunShadow(manager: SpriteManager, scene: Scene): void {
  registerShader();
  const renderer = manager.spriteRenderer as any;
  const createEffects = renderer._createEffects;
  // Babylon makes the effect itself, after its shaders have loaded and again when the fog changes, with
  // a fixed list of uniforms. It gets ours instead, with the shadow's added.
  renderer._createEffects = function (): void {
    const engine = this._engine;
    const createEffect = engine.createEffect;
    engine.createEffect = (_name: string, attributes: string[], uniforms: string[], samplers: string[], ...rest: any[]) =>
      createEffect.call(engine, SHADER, attributes, [...uniforms, ...UNIFORMS], [...samplers, SAMPLER], ...rest);
    try {
      createEffects.call(this);
    } finally {
      delete engine.createEffect;
    }
    const effect = this._drawWrapperBase?.effect as Effect | undefined;
    if (effect && !bound.has(effect)) {
      bound.add(effect);
      effect.onBindObservable.add(() => bindShadow(effect, scene));
    }
  };
}

function bindShadow(effect: Effect, scene: Scene): void {
  const sun = scene.getLightByName("DirectionalLight") as any;
  const generator = sun?.getShadowGenerator() as ShadowGenerator | null | undefined;
  const map = generator?.getShadowMapForRendering();
  // Byte texture: the depth is packed into four channels (no float textures, old devices)
  if (!generator || !map || map.textureType === Constants.TEXTURETYPE_UNSIGNED_BYTE || !scene.shadowsEnabled || !sun.shadowEnabled) {
    effect.setFloat3("sunShadowInfo", 0, 0, 0);
    return;
  }
  effect.setTexture(SAMPLER, map);
  effect.setMatrix("sunShadowMatrix", generator.getTransformMatrix());
  effect.setFloat3("sunShadowInfo", 1 - generator.getDarkness(), generator.depthScale, SUN_SHARE);
}

function registerShader(): void {
  if (ShaderStore.ShadersStore[`${SHADER}VertexShader`]) {
    return;
  }
  ShaderStore.ShadersStore[`${SHADER}VertexShader`] = spritesVertexShader.shader
    .replace("#define CUSTOM_VERTEX_DEFINITIONS", `
      uniform mat4 sunShadowMatrix;
      varying vec3 vSunShadow;`)
    // The corner in the world: the sprite's centre and the view's axes
    .replace("#define CUSTOM_VERTEX_MAIN_END", `
      vSunShadow = (sunShadowMatrix * vec4(position.xyz + rotatedCorner * mat3(view), 1.0)).xyz;`);
  ShaderStore.ShadersStore[`${SHADER}PixelShader`] = spritesPixelShader.shader
    .replace("#define CUSTOM_FRAGMENT_DEFINITIONS", `
      uniform highp sampler2D ${SAMPLER};
      uniform vec3 sunShadowInfo;
      varying vec3 vSunShadow;`)
    .replace("#define CUSTOM_FRAGMENT_MAIN_END", `
      if (sunShadowInfo.x > 0.0 && abs(vSunShadow.x) < 1.0 && abs(vSunShadow.y) < 1.0) {
        float sunDepth = clamp(vSunShadow.z * 0.5 + 0.5, 0.0, 1.0);
        float sunTaken = clamp(exp(min(87.0, sunShadowInfo.y * sunDepth)) * texture2D(${SAMPLER}, vSunShadow.xy * 0.5 + 0.5).x, 0.0, sunShadowInfo.x);
        gl_FragColor.rgb *= 1.0 - sunTaken * sunShadowInfo.z;
      }`);
}
