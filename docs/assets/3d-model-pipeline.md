# 3D Model Pipeline

This document describes how 3D models are imported, stored, and rendered in Razarion.

## Overview

Razarion uses **glTF 2.0 in binary GLB format** as its 3D model format. Models are uploaded through the admin editor, stored in the database, and rendered at runtime via Babylon.js.

```
.glb file (Blender export)
    |
    v
GLTF Editor (Admin UI) --- parses meshes & materials
    |
    v
Database Storage (GltfEntity, Model3DEntity, BabylonMaterialEntity)
    |
    v
Runtime Loading (UiConfigCollection -> lazy AssetContainers)
    |
    v
Rendering (clone nodes, apply materials, attach animations)
```

## Data Model

### Entity Relationships

```
BaseItemType / TerrainObjectConfig
         |
         +-> Model3DEntity (references a specific mesh within a GLB)
                   |
                   +-> GltfEntity (stores the actual GLB binary)
                           |
                           +-> GltfBabylonMaterialEntity[] (material mappings)
                                   |
                                   +-> BabylonMaterialEntity (Babylon.js material definition)
```

### GltfEntity

Stores the actual GLB file as a binary blob. One GLB file can contain multiple meshes/nodes.

| Field | Type | Description |
|-------|------|-------------|
| `id` | int | Primary key |
| `internalName` | String | Human-readable name |
| `glb` | byte[] (BLOB) | Raw GLB binary data |
| `gltfBabylonMaterials` | List | Material name mappings (glTF material -> Babylon material) |

Source: `razarion-server/.../model/ui/GltfEntity.java`

### Model3DEntity

References a specific named mesh/node within a GltfEntity. Multiple Model3D entries can point to the same GltfEntity (e.g., different parts of a complex scene).

| Field | Type | Description |
|-------|------|-------------|
| `id` | int | Primary key (this is the `model3DId` used in configs) |
| `internalName` | String | Human-readable name |
| `gltfName` | String | Exact mesh/node name from the glTF file (e.g., `"Mesh.001"`) |
| `gltfEntity` | FK | Reference to parent GltfEntity |

Source: `razarion-server/.../model/ui/Model3DEntity.java`

### BabylonMaterialEntity

Stores a serialized Babylon.js material definition (standard PBR or NodeMaterial).

| Field | Type | Description |
|-------|------|-------------|
| `id` | int | Primary key |
| `internalName` | String | Human-readable name |
| `data` | byte[] (BLOB) | Serialized Babylon.js material JSON |
| `nodeMaterial` | boolean | `true` = NodeMaterial, `false` = standard material |
| `diplomacyColorNode` | String | Node name for faction color overrides |
| `overrideAlbedoTextureNode` | String | Node to replace with GLB's albedo texture |
| `overrideMetallicTextureNode` | String | Node to replace with GLB's metallic texture |
| `overrideBumpTextureNode` | String | Node to replace with GLB's bump texture |
| `overrideAmbientOcclusionTextureNode` | String | Node to replace with GLB's AO texture |

Source: `razarion-server/.../model/ui/BabylonMaterialEntity.java`

### GltfBabylonMaterialEntity

Maps a material name from the glTF file to a BabylonMaterialEntity.

| Field | Type | Description |
|-------|------|-------------|
| `gltfMaterialName` | String | Material name as it appears in the glTF file |
| `babylonMaterialEntity` | FK | Reference to BabylonMaterialEntity |

Source: `razarion-server/.../model/ui/GltfBabylonMaterialEntity.java`

## Import Workflow

### Step 1: Prepare the GLB File

Export your 3D model from Blender (or another tool) as a **GLB file** (binary glTF 2.0).

**Naming conventions for special meshes:**

| Prefix | Purpose | Example |
|--------|---------|---------|
| `RAZ_P_<id>` | Particle system attachment point | `RAZ_P_101` |
| `RAZ_M_P_<id>` | Muzzle flash particle system | `RAZ_M_P_102` |
| `RAZ_MUZZLE` | Beam origin / muzzle position marker (no particle system) | `RAZ_MUZZLE` |
| `RAZ_TURRET_` | Turret mount point | `RAZ_TURRET_Main` |

The `RAZ_MUZZLE` mesh defines the origin point for builder beams and harvester beams. It is hidden at runtime. If no `RAZ_MUZZLE` mesh is present, the beam falls back to `RAZ_M_P_` (muzzle flash emitter) or the model's root position.

### Step 1b: Compress the GLB (optional)

Source GLBs from Blender are typically large (~30 MB for the full Razarion asset bundle). Compress them with `gltf-transform` before uploading. Three default optimizations must be **disabled** because they break Razarion-specific content:

```bash
npx -y -p @gltf-transform/cli@latest gltf-transform optimize \
  razarion.glb razarion_post.glb \
  --compress draco \
  --texture-compress webp \
  --texture-size 1024 \
  --flatten false --join false --prune-attributes false
```

Typical result: **~30 MB → ~8 MB** (≈3.85×).

**Why each disabled flag matters:**

| Flag | Default | Razarion impact when default is kept |
|------|---------|---------------------------------------|
| `--flatten false` | `true` | Flattens scene graph, dropping the `RAZ_MUZZLE`, `RAZ_M_P_<id>`, `RAZ_P_<id>`, and `RAZ_TURRET_<name>` marker nodes. Beams, muzzle flashes, particle attachments, and turret animations stop working. |
| `--join false` | `true` | Joins meshes to reduce draw calls; same destruction of marker-named nodes. Requires `--flatten`, but disable explicitly to be safe. |
| `--prune-attributes false` | `true` | Removes vertex attributes the heuristic considers "unused". Razarion's diplomacy materials are assigned at **runtime** (see `gltf-helper.ts`), so the heuristic cannot see that `TEXCOORD_0` is needed and strips UVs from ~30 building primitives (`ArmoredCabin*`, `Base*`, `Beam*`, `Body*`, `Cabin*`, `Cannon*`, `Flanc*`, `Turret*`). Result: untextured buildings. |

**Other defaults (kept):**

- `--compress draco` — Draco geometry compression. The alternative `meshopt` is faster to decode but compresses less.
- `--texture-compress webp` — WebP for albedo/normal/AO textures. KTX2 saves VRAM but bloats download size; AVIF is slower to decode.
- `--texture-size 1024` — caps texture dimensions at 1024 px. Higher values (2048) double texture bytes with no visible quality gain in-game.

**Tools that don't work:**

- `gltf-pipeline` (Cesium's CLI) does Draco only — it cannot do WebP texture compression. Use `gltf-transform` for the full pipeline.

**Verification:** After compression, confirm node count, RAZ_-marker count, and `TEXCOORD_0` coverage match the source. Quick Node.js check:

```javascript
const fs = require('fs');
function readJson(p) {
  const d = fs.readFileSync(p);
  const jsonLen = d.readUInt32LE(12);
  return JSON.parse(d.slice(20, 20 + jsonLen).toString('utf8'));
}
for (const p of ['razarion.glb', 'razarion_post.glb']) {
  const j = readJson(p);
  const raz = (j.nodes || []).filter(n => (n.name || '').startsWith('RAZ_'));
  let total = 0, withUV = 0;
  for (const m of j.meshes || [])
    for (const prim of m.primitives || []) {
      total++;
      if (prim.attributes?.TEXCOORD_0 !== undefined) withUV++;
    }
  console.log(p, 'nodes:', j.nodes.length, 'RAZ_:', raz.length,
              'prims:', total, 'withUV:', withUV);
}
```

Both files must report identical `RAZ_:` and `withUV:` counts.

> **Symptom → cause (grey / untextured models).** If units, buildings or vehicles render **flat grey
> / untextured** in-game even though the editor still shows the correct material name on the node,
> `optimize` damaged the file. Razarion assigns diplomacy (faction-colour) materials at **runtime**
> (`gltf-helper.ts`), swapping each mesh's material by glTF **name** and pulling the GLB's textures
> into a NodeMaterial. `optimize`'s heuristic passes (`prune`, **`prune-attributes`**, `dedup`)
> cannot see this runtime usage, so they strip vertex attributes (e.g. `TEXCOORD_0`) or merge
> materials that *look* unused — and the runtime material swap then renders untextured/grey.
>
> **Isolation test:** a plain read→write round-trip with gltf-transform (no transforms at all)
> renders **correctly**. That proves the serialization is fine and the damage comes from a specific
> *transform* — not from gltf-transform itself.
>
> ```javascript
> // node roundtrip.mjs in.glb out.glb   (deps: @gltf-transform/core, @gltf-transform/extensions)
> import { NodeIO } from '@gltf-transform/core';
> import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
> const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
> await io.write(process.argv[3], await io.read(process.argv[2]));
> ```

## Delivery: how the file reaches the browser

`GET /rest/gltf/glb/{id}` is the single largest thing the game downloads — one glb, 11.35 MB,
101 WebP images making up 70.6% of it. It is a **conditional GET**:

| Header | Value | Why |
|---|---|---|
| `Cache-Control` | `no-cache, must-revalidate` | the browser may keep the file but must ask before every use |
| `ETag` | SHA-256 of the bytes, hex | changes exactly when the model changes |

So a repeat start sends `If-None-Match` and gets **304 and no body**; a model that was edited gets a
full 200. Stale is not a reachable state — which is the reason the endpoint previously carried
`no-store` (via `NoCacheRestFilter`) and paid 11.35 MB on every single game start. That filter now
exempts `GET /rest/gltf/glb/` and nothing else; the upload beside it stays under the blanket rule.

The digest lives in `GLTF.glbDigest`, written in the same transaction as the bytes. Not in a map on
the server: the blob is `@Lob` + `LAZY`, so answering "unchanged?" must not have to load it, and a
per-process cache would let a second pod answer from a digest it computed before the model was
replaced. Rows written before the column existed are backfilled on first use. The column is added
by `ddl-auto=update`, so a deploy needs no migration.

**Do not add `application/octet-stream` to `server.compression.mime-types`.** Over 70% of the file
is already-compressed WebP; measured, gzip -9 takes 11'351'892 → 9'514'618 bytes (16.2%), all of it
from the ~3.3 MB that is not image data — in exchange for gzipping 11 MB of incompressible bytes on
every request that is not a 304. The levers that matter for the first visit are texture resolution
and splitting the glb, not transport compression.

### Step 1b (recommended): texture-only compression

Razarion models are **texture-heavy and geometry-light** — the full bundle is ~30 MB of textures over
only a few hundred KB of meshes. So the safest and simplest win is to compress **only the textures**
and never run the geometry/material transforms that cause grey models. Use the dedicated texture
commands — **not** `optimize`, which always runs `prune`/`dedup` even when other steps are disabled:

```bash
npx -y @gltf-transform/cli resize razarion.glb tmp.glb --width 1024 --height 1024
npx -y @gltf-transform/cli webp   tmp.glb razarion_post.glb --quality 85
```

Typical result: **~30 MB → ~11 MB**. Geometry and material structure stay byte-identical to the
source (`extensionsUsed` gains only `EXT_texture_webp`; no `EXT_meshopt_compression`,
`KHR_mesh_quantization`, no pruned attributes), so vehicles/buildings keep their materials. WebP is
supported by the runtime (used elsewhere, e.g. the explosion sheet). **Prefer this over `optimize`**
unless you specifically need geometry compression — for Razarion's tiny meshes it isn't worth the risk.

History: the `optimize` recipe above (with `--prune-attributes false`) is the geometry-compressing
alternative; in practice it is easy to get grey models by forgetting one of the disabled flags, which
is why the texture-only recipe is the default recommendation.

### Step 2: Upload via GLTF Editor

1. Open the admin editor at `/editor`
2. Navigate to the **GLTF** editor
3. Create a new GltfEntity or select an existing one
4. Use the file upload to import the `.glb` file

The editor will:
- Parse the GLB using Babylon.js `SceneLoader`
- Detect all meshes and create **Model3DRow** entries (states: `NEW`, `EXIST`, `DELETE`, `UNUSED`)
- Detect all materials and create **MaterialRow** entries

### Step 3: Configure Materials

For each material detected in the GLB file, assign a **BabylonMaterialEntity**:

1. In the GLTF editor, each material row shows the glTF material name
2. Select the corresponding Babylon material from the dropdown
3. If no suitable material exists, create one in the **Babylon Material** editor first

**Material types:**
- **Standard materials**: PBR material JSON
- **NodeMaterial**: Visual shader graph (supports diplomacy colors, texture overrides)

### Step 4: Save

On save, the editor:
1. Uploads the GLB binary via `PUT /rest/gltf/upload-glb/{id}`
2. Creates a `Model3DEntity` for each new mesh detected
3. Saves material mappings to the `GltfEntity`

### Step 5: Assign to Game Config

Reference the `Model3DEntity.id` in game configurations:

- **BaseItemType** (units/buildings): Set `model3DId` in the BaseItemType editor
- **TerrainObjectConfig** (trees, rocks, decorations): Set `model3DId` in the TerrainObject editor
- **ResourceItemType** (resource nodes): Set `model3DId` in the ResourceItemType editor

## Runtime Loading

### Startup

1. `UiConfigCollectionService` fetches all metadata via `GET /rest/ui-config-collection/get`
2. This returns all `GltfEntity`, `Model3DEntity`, `BabylonMaterialEntity` records (metadata only, not binary data)

### Lazy Loading (babylon-model-container.ts)

Three containers handle lazy loading of binary assets:

| Container | Loads via | Caches |
|-----------|----------|--------|
| `GlbContainer` | `GET /rest/gltf/glb/{id}` | `Map<gltfId, AssetContainer>` |
| `BabylonMaterialContainer` | `GET /rest/babylon-material/data/{id}` | `Map<materialId, Material>` |
| `ParticleSystemSetContainer` | `GET /rest/particle-system/data/{id}` | `Map<particleId, NodeParticleSystemSet>` |

### Start glb (2026-11-13)

The models a first-time player sees in the first minute - Builder, Factory, Harvester, Resource 1 -
have a glb of their own (`GLTF` "Start models", 1.1 MB) next to the one with every model (3.8 MB).
Before, the base went down at about 13 s and the models landed at about 19 s, so the builder was
invisible for its first seconds (an item without its model is an empty node, see `BabylonItemImpl`).

- `BabylonModelService.smallestFirst` orders the glbs by how many models point at them, and
  `GlbContainer` loads one at a time, so the small one does not share the line with the large one.
- The large glb still contains the four models; only `MODEL_3D.gltfEntity_id` of those four points
  at the start glb. Its `GLTF_BABYLON_MATERIAL` rows are a copy of the large glb's, restricted to the
  materials it actually contains (otherwise "No material in AssetContainer ..." warnings).
- When the large glb is re-exported, cut the start glb again:
  `razarion-ai-content/scripts/glb-split-start.mjs` (verifies every kept model against the source),
  then `razarion-server/docker/start-glb.sql` (idempotent; expects the file at `/tmp/start.glb` in
  the MariaDB container).
- `PLACER_CONFIRMED` reports `unit=1` when the builder's model was there at the placement.

### Rendering (BabylonModelService.cloneModel3D)

When a game item needs to be rendered:

```
1. Look up Model3DEntity by model3DId
2. Get AssetContainer from GlbContainer (by gltfEntityId)
3. Find the node in AssetContainer by gltfName
4. Deep-clone the node hierarchy
5. Apply Babylon materials via GltfHelper:
   - Map each mesh's glTF material -> BabylonMaterialEntity
   - Clone the material
   - Apply diplomacy colors (faction-specific)
   - Apply texture overrides from GLB
6. Attach animations (filtered by mesh name prefix)
7. Instantiate particle systems (RAZ_P_ / RAZ_M_P_ meshes)
8. Return RenderObject with node, animations, and effects
```


### A spare copy for the unit a factory builds (2026-12-28)

Copying a model costs: a Viper took 39-73 ms on a phone (`[TickApplySlow] createMaxType="Viper"`),
right when it came out of the factory, and the picture stood still. When an own factory starts a
unit, `BabylonModelService.prepareSpareModel3D` makes one hidden copy of its model in an idle moment
(`requestIdleCallback`, at most 3 s late); `BabylonItemImpl` takes it with `takeModel3D` when the
unit appears, else copies as before. Nothing is made at start, and never more than one copy per model
and diplomacy.

The own deploy's spawn sound plays with the beam when "Deploy" is pressed
(`startDeployBeam`), not a round trip later with the server's spawn; the sound is fetched while the
start placer is open (`preloadSpawnAudio`).

## REST API Reference

### GLTF

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `GET` | `/rest/gltf/` | List all GltfEntities | ADMIN |
| `GET` | `/rest/gltf/{id}` | Get GltfEntity metadata | ADMIN |
| `POST` | `/rest/gltf/create` | Create new GltfEntity | ADMIN |
| `PUT` | `/rest/gltf/update` | Update GltfEntity metadata | ADMIN |
| `DELETE` | `/rest/gltf/delete/{id}` | Delete GltfEntity | ADMIN |
| `PUT` | `/rest/gltf/upload-glb/{id}` | Upload GLB binary | ADMIN |
| `GET` | `/rest/gltf/glb/{id}` | Download GLB binary | PUBLIC |

### Model3D

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `GET` | `/editor/model-3d/` | List all Model3DEntities | ADMIN |
| `GET` | `/editor/model-3d/{id}` | Get Model3DEntity | ADMIN |
| `GET` | `/editor/model-3d/getModel3DsByGltf/{gltfId}` | Get Model3Ds for a GltfEntity | ADMIN |

### Babylon Material

| Method | Endpoint | Description | Auth |
|--------|----------|-------------|------|
| `GET` | `/rest/babylon-material/` | List all materials | ADMIN |
| `GET` | `/rest/babylon-material/data/{id}` | Download material data | PUBLIC |
| `POST` | `/rest/babylon-material/upload/{id}` | Upload material data | ADMIN |
| `GET` | `/rest/babylon-material/sizes` | Get material storage sizes | ADMIN |

## Key Source Files

**Server:**
- `razarion-server/.../model/ui/GltfEntity.java` - GLB storage entity
- `razarion-server/.../model/ui/Model3DEntity.java` - Mesh reference entity
- `razarion-server/.../model/ui/BabylonMaterialEntity.java` - Material storage
- `razarion-server/.../service/ui/GltfService.java` - GLB service layer
- `razarion-server/.../rest/ui/GltfController.java` - REST endpoints

**Frontend Editor:**
- `razarion-frontend/src/app/editor/crud-editors/gltf-editor/gltf-editor.component.ts` - Upload UI

**Frontend Runtime:**
- `razarion-frontend/src/app/game/renderer/babylon-model.service.ts` - Model cloning & animation
- `razarion-frontend/src/app/game/renderer/babylon-model-container.ts` - Lazy loading containers
- `razarion-frontend/src/app/game/renderer/gltf-helper.ts` - Material assignment
