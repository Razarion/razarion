import type {Scene} from "@babylonjs/core/scene";
import type {ShadowGenerator} from "@babylonjs/core/Lights/Shadows/shadowGenerator";
import type {Texture} from "@babylonjs/core/Materials/Textures/texture";
import {Constants} from "@babylonjs/core/Engines/constants";
import {Matrix} from "@babylonjs/core/Maths/math.vector";
import {InputBlock} from "@babylonjs/core/Materials/Node/Blocks/Input/inputBlock";
import {NodeMaterialBlockConnectionPointTypes} from "@babylonjs/core/Materials/Node/Enums/nodeMaterialBlockConnectionPointTypes";
import {NodeMaterialBlockTargets} from "@babylonjs/core/Materials/Node/Enums/nodeMaterialBlockTargets";
import {TransformBlock} from "@babylonjs/core/Materials/Node/Blocks/transformBlock";
import {TextureBlock} from "@babylonjs/core/Materials/Node/Blocks/Dual/textureBlock";
import {VectorMergerBlock} from "@babylonjs/core/Materials/Node/Blocks/vectorMergerBlock";
import {VectorSplitterBlock} from "@babylonjs/core/Materials/Node/Blocks/vectorSplitterBlock";
import {CustomBlock} from "@babylonjs/core/Materials/Node/Blocks/customBlock";
import {ScaleBlock} from "@babylonjs/core/Materials/Node/Blocks/scaleBlock";
import {AddBlock} from "@babylonjs/core/Materials/Node/Blocks/addBlock";
import type {NodeMaterialConnectionPoint} from "@babylonjs/core/Materials/Node/nodeMaterialBlockConnectionPoint";

/** A caster shades what lies this far (m) behind it: none at BIAS0, fully from BIAS1. */
const BIAS0 = 0.4, BIAS1 = 0.8;

function floatInput(name: string, value: () => number): InputBlock {
  const b = new InputBlock(name, undefined, NodeMaterialBlockConnectionPointTypes.Float);
  b.value = value();
  b.valueCallback = value;
  return b;
}

/**
 * What the shadows of the sun leave of it (1 = lit), for things that are in the shadow map themselves.
 * Babylon's own lookup of an exponential shadow map shades a surface from its own depth on, and fades out
 * only metres in front of it: made for a ground that casts nothing, a rock read that way is in shadow all over.
 * The map holds exp(-scale * depth) in 32 bit floats, so the caster's depth can be had back exactly and
 * compared with a bias of half a metre: the builder shades the rock, the rock's own skin does not.
 *
 * Null without a shadow generator or with a map packed into bytes (no float textures, old devices).
 */
export function sunShadowNode(scene: Scene, worldPosition: NodeMaterialConnectionPoint): NodeMaterialConnectionPoint | null {
  const sun = scene.getLightByName("DirectionalLight") as any;
  const generator = sun?.getShadowGenerator() as ShadowGenerator | null | undefined;
  const map = generator?.getShadowMapForRendering();
  if (!generator || !map || map.textureType === Constants.TEXTURETYPE_UNSIGNED_BYTE) {
    return null;
  }

  const lightMatrix = new InputBlock("sun shadow matrix", undefined, NodeMaterialBlockConnectionPointTypes.Matrix);
  lightMatrix.value = Matrix.Identity();
  lightMatrix.valueCallback = () => generator.getTransformMatrix();
  const lightPosition = new TransformBlock("sun shadow position");
  worldPosition.connectTo(lightPosition.vector);
  lightMatrix.output.connectTo(lightPosition.transform);
  const split = new VectorSplitterBlock("sun shadow split");
  lightPosition.output.connectTo(split.xyzw);

  // Clip space (-1..1) to the map's 0..1
  const clip = new VectorMergerBlock("sun shadow clip");
  split.x.connectTo(clip.x);
  split.y.connectTo(clip.y);
  const half = new ScaleBlock("sun shadow half");
  clip.xy.connectTo(half.input);
  floatInput("sun shadow uv scale", () => 0.5).output.connectTo(half.factor);
  const uv = new AddBlock("sun shadow uv");
  half.output.connectTo(uv.left);
  floatInput("sun shadow uv offset", () => 0.5).output.connectTo(uv.right);
  const shadowMap = new TextureBlock("sun shadow map", true);
  uv.output.connectTo(shadowMap.uv);
  shadowMap.texture = map as unknown as Texture;

  const compare = new CustomBlock("sun shadow compare");
  compare.options = {
    name: "sunShadowCompare",
    target: NodeMaterialBlockTargets[NodeMaterialBlockTargets.Fragment],
    inParameters: [
      {name: "clipPosition", type: "Vector4"},
      {name: "mapValue", type: "Float"},
      {name: "depthScale", type: "Float"},
      {name: "depthRange", type: "Float"},
      {name: "strength", type: "Float"},
    ],
    outParameters: [{name: "lit", type: "Float"}],
    functionName: "sunShadowCompare",
    code: [
      "void sunShadowCompare(vec4 clipPosition, float mapValue, float depthScale, float depthRange, float strength, out float lit) {",
      "  lit = 1.0;",
      // Nothing in the map (0), or outside of it
      "  if (mapValue > 0.0 && abs(clipPosition.x) < 1.0 && abs(clipPosition.y) < 1.0) {",
      "    float behind = ((clipPosition.z + 1.0) * 0.5 + log(mapValue) / depthScale) * depthRange;",
      `    lit = 1.0 - strength * smoothstep(${BIAS0}, ${BIAS1}, behind);`,
      "  }",
      "}",
    ],
  };
  const input = (name: string) => compare.inputs.find(i => i.name === name)!;
  lightPosition.output.connectTo(input("clipPosition"));
  shadowMap.r.connectTo(input("mapValue"));
  floatInput("sun shadow depth scale", () => generator.depthScale).output.connectTo(input("depthScale"));
  floatInput("sun shadow depth range", () => sun.shadowMaxZ - sun.shadowMinZ).output.connectTo(input("depthRange"));
  // Off with the other shadows (AdaptiveResolution, F10): the map is then no longer drawn
  floatInput("sun shadow strength", () => scene.shadowsEnabled && sun.shadowEnabled ? 1 - generator.getDarkness() : 0)
    .output.connectTo(input("strength"));
  return compare.outputs[0];
}
