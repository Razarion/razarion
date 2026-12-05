import {NullEngine} from '@babylonjs/core/Engines/nullEngine';
import {ShaderMaterial} from '@babylonjs/core/Materials/shaderMaterial';
import {RawTexture} from '@babylonjs/core/Materials/Textures/rawTexture';
import {Mesh} from '@babylonjs/core/Meshes/mesh';
import {Scene} from '@babylonjs/core/scene';
import {inlandGroundMaterial} from './ground-material';

describe('inlandGroundMaterial', () => {
  it('is built once for all tiles, also in a scene with a ShaderMaterial', () => {
    const scene = new Scene(new NullEngine());
    new ShaderMaterial('drive tracks', scene, {vertex: 'x', fragment: 'x'}, {});
    const utility = () => RawTexture.CreateRGBATexture(new Uint8Array(4), 1, 1, scene);
    const first = inlandGroundMaterial(scene, new Mesh('a', scene), utility());
    expect(inlandGroundMaterial(scene, new Mesh('b', scene), utility())).toBe(first);
    scene.dispose();
  });
});
