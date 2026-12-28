# Razarion Documentation

Welcome to the Razarion project documentation.

## 📂 Documentation Structure

### Architecture
Technical architecture documentation:
- [TeaVM-Angular Bridge](architecture/teavm-angular-bridge.md) - How Java WASM communicates with Angular TypeScript
- [Multiplayer Synchronization](architecture/multiplayer-sync.md) - Command forwarding and position sync between clients
- [Quest Tip System](architecture/quest-tip-system.md) - Task-based quest guidance with visual prompts and fallback flows
- [Server Bots](architecture/bots.md) - Outpost and region bots, camp placement, enragement, editing bots on PROD
- [Worker Architecture](architecture/worker-architecture.md) - Web Worker design for game logic (TODO)

### Development
Development guides and setup:
- [Local Setup](development/local-setup.md) - Development environment setup (TODO)
- [Debugging WASM](development/debugging-wasm.md) - WASM debugging guide (TODO)
- [Testing](development/testing.md) - Testing strategy and guidelines (TODO)
- [Page Request Tracking](development/tracking.md) - Campaign tracking filter and test URLs

### Assets
3D models, materials, and visual assets:
- [3D Model Pipeline](assets/3d-model-pipeline.md) - How 3D models are imported, stored, and rendered (GLB upload, materials, runtime loading)

### Terrain
Terrain system and heightmap:
- [Terrain System](terrain/terrain-system.md) - Heightmap format, height calculation, terrain classification, and REST endpoints

### Game Design
Game design and progression:
- [Game Progression](game-design/progression.md) - Game flow, phases, units, quests, and balancing
- [Phase 1 Plan](game-design/phase-1-plan.md) - Noob band: units, levels, bots, quests, map (live spec)
- [Phase 2 Plan](game-design/phase-2-plan.md) - Frontier: live bots and quests (§0) and the June planning
- [Planet Split](game-design/planet-split.md) - Concept: PvE planet 1 up to L11, PvP planet 2 from L12, guilds

### Deployment
Deployment and operations:
- [Kubernetes](deployment/kubernetes.md) - GKE deployment guide
- [Production Checklist](deployment/production-checklist.md) - Pre-deployment checklist (TODO)

## 🚀 Quick Links

- [Main README](../README.md) - Project overview
- [CLAUDE.md](../CLAUDE.md) - AI assistant context
- [Contributing Guide](../CONTRIBUTING.md) - How to contribute (TODO)
