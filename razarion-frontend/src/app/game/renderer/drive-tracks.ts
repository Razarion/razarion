import {Buffer, VertexBuffer} from "@babylonjs/core/Buffers/buffer";
import {Effect} from "@babylonjs/core/Materials/effect";
import {ShaderMaterial} from "@babylonjs/core/Materials/shaderMaterial";
import {Vector3} from "@babylonjs/core/Maths/math.vector";
import {Mesh} from "@babylonjs/core/Meshes/mesh";
import {Scene} from "@babylonjs/core/scene";

/** Seconds until a track is gone. */
const LIFE_S = 15;
/** Pieces of track there are at most, for all units together; the oldest gives way. */
const CAPACITY = 2000;
/** A new piece of track every so many metres a wheel moved. */
const SPACING_M = 0.5;
/** A wheel further away than this since the last piece has been moved, it did not drive. */
const MAX_GAP_M = 4;
const VERTEX_FLOATS = 5; // x, y, z, across the track (-1..1), time made
const QUAD_FLOATS = 4 * VERTEX_FLOATS;
/** The buffer starts with zeros: the clock starts this late, so those count as long gone. */
const CLOCK_START_S = 1000;

/** Where a wheel touches the ground, and half its width. */
export interface WheelContact {
  position: Vector3;
  halfWidth: number;
}

/**
 * The tracks behind all driving units: one mesh, so one draw call however many drive, and none once
 * the last track is gone. A new piece is written over the oldest one and only that piece goes to the
 * graphics card; the fading is done by the shader.
 */
export class DriveTracks {
  private static current: DriveTracks | null = null;
  private readonly mesh: Mesh;
  private readonly buffer: Buffer;
  private readonly quad = new Float32Array(QUAD_FLOATS);
  private readonly startMillis = performance.now();
  private next = 0;
  private lastMade = 0;

  static get(scene: Scene): DriveTracks {
    if (DriveTracks.current?.scene !== scene) {
      DriveTracks.current = new DriveTracks(scene);
    }
    return DriveTracks.current!;
  }

  private constructor(private readonly scene: Scene) {
    this.buffer = new Buffer(scene.getEngine(), new Float32Array(CAPACITY * QUAD_FLOATS), true, VERTEX_FLOATS);
    const indices = new Uint16Array(CAPACITY * 6);
    for (let i = 0; i < CAPACITY; i++) {
      indices.set([0, 1, 2, 2, 1, 3].map(corner => i * 4 + corner), i * 6);
    }
    this.mesh = new Mesh("driveTracks", scene);
    this.mesh.setVerticesBuffer(this.buffer.createVertexBuffer(VertexBuffer.PositionKind, 0, 3));
    this.mesh.setVerticesBuffer(this.buffer.createVertexBuffer("track", 3, 2));
    this.mesh.setIndices(indices);
    this.mesh.isPickable = false;
    this.mesh.alwaysSelectAsActiveMesh = true;
    const material = DriveTracks.createMaterial(scene);
    this.mesh.material = material;
    this.mesh.onBeforeRenderObservable.add(() => material.setFloat("now", this.now()));
    // Ready before the first unit drives off
    material.forceCompilationAsync(this.mesh).catch(e => console.warn("driveTracks", e));
    this.mesh.setEnabled(false);
    scene.onBeforeRenderObservable.add(() => {
      if (this.mesh.isEnabled(false) && this.now() - this.lastMade > LIFE_S) {
        this.mesh.setEnabled(false);
      }
    });
  }

  now(): number {
    return CLOCK_START_S + (performance.now() - this.startMillis) / 1000;
  }

  /** One piece of track between two edges, see TrackTrail. */
  add(from: TrackEdge, to: TrackEdge): void {
    [from, to].forEach((edge, i) => {
      this.quad.set([edge.leftX, edge.leftY, edge.leftZ, -1, edge.made,
        edge.rightX, edge.rightY, edge.rightZ, 1, edge.made], i * 2 * VERTEX_FLOATS);
    });
    this.buffer.updateDirectly(this.quad, this.next * QUAD_FLOATS);
    this.next = (this.next + 1) % CAPACITY;
    this.lastMade = to.made;
    this.mesh.setEnabled(true);
  }

  private static createMaterial(scene: Scene): ShaderMaterial {
    Effect.ShadersStore["driveTracksVertexShader"] = `
      precision highp float;
      attribute vec3 position;
      attribute vec2 track;
      uniform mat4 viewProjection;
      uniform float now;
      varying vec2 vTrack;
      void main() {
        float left = 1.0 - (now - track.y) / ${LIFE_S.toFixed(1)};
        vTrack = vec2(track.x, left);
        // A piece that is gone is put outside the picture and costs no pixel
        gl_Position = left > 0.0 ? viewProjection * vec4(position, 1.0) : vec4(0.0, 0.0, 2.0, 1.0);
      }`;
    Effect.ShadersStore["driveTracksFragmentShader"] = `
      precision mediump float;
      varying vec2 vTrack;
      void main() {
        float edge = 1.0 - smoothstep(0.5, 1.0, abs(vTrack.x));
        gl_FragColor = vec4(0.07, 0.05, 0.03, 0.5 * edge * smoothstep(0.0, 0.7, vTrack.y));
      }`;
    const material = new ShaderMaterial("driveTracks", scene, {vertex: "driveTracks", fragment: "driveTracks"}, {
      attributes: ["position", "track"],
      uniforms: ["viewProjection", "now"],
      needAlphaBlending: true,
    });
    material.backFaceCulling = false;
    material.disableDepthWrite = true;
    material.zOffset = -2;
    return material;
  }
}

interface TrackEdge {
  leftX: number, leftY: number, leftZ: number,
  rightX: number, rightY: number, rightZ: number,
  made: number
}

/** The tracks of one unit: remembers where its wheels last left a piece. */
export class TrackTrail {
  private last: { position: Vector3, edge: TrackEdge }[] = [];

  constructor(private readonly tracks: DriveTracks) {
  }

  /** The wheels that leave a track, always the same ones in the same order. */
  update(wheels: WheelContact[]): void {
    if (wheels.length < 2) {
      return;
    }
    const moved = this.last.length === wheels.length
      ? Math.max(...wheels.map((wheel, i) => Vector3.Distance(wheel.position, this.last[i].position)))
      : Infinity;
    if (moved < SPACING_M) {
      return;
    }
    // Across the unit, from one wheel to the other
    const across = wheels[1].position.subtract(wheels[0].position).normalize();
    const made = this.tracks.now();
    const next = wheels.map(({position, halfWidth}) => ({
      position: position.clone(),
      edge: {
        leftX: position.x - across.x * halfWidth, leftY: position.y - across.y * halfWidth, leftZ: position.z - across.z * halfWidth,
        rightX: position.x + across.x * halfWidth, rightY: position.y + across.y * halfWidth, rightZ: position.z + across.z * halfWidth,
        made
      }
    }));
    if (moved <= MAX_GAP_M) {
      next.forEach((wheel, i) => this.tracks.add(this.last[i].edge, wheel.edge));
    }
    this.last = next;
  }
}
