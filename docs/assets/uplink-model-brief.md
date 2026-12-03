# Brief: 3D model "Uplink"

Prompt for the Claude instance that models the new bot building (2026-12-02). Context:
[`../game-design/phase-2-plan.md`](../game-design/phase-2-plan.md) §0.3, pipeline:
[`3d-model-pipeline.md`](3d-model-pipeline.md).

```
Aufgabe: Modelliere ein neues Bot-Gebäude für das Browser-RTS Razarion: den „Uplink“ der
Gegner-Fraktion RazCore (eine böse Bergbau-KI). Repo: C:\dev\projects\razarion\code\razarion.
Lies zuerst docs/assets/3d-model-pipeline.md.

Rolle im Spiel
- Ziel in den „Spire camps“ von Level 11 (docs/game-design/phase-2-plan.md §0.3): Der Uplink steht
  in der Mitte eines Lagers, je ein Tesla-Turm 14 m links und rechts von ihm bewacht ihn.
  Er ist unbewaffnet, hat 25 HP und ist eine Sende-/Kommunikationsstation, die RazCores Truppen
  verbindet. Er soll auf den ersten Blick wichtig und angreifbar aussehen: Antennen-Mast, Schüssel
  oder Sendeschirm, Kabel/Leitungen zu den Seiten, wo die Teslas stehen.
- Er muss sich klar unterscheiden von:
  - „Spire“ (grau-roter Turm mit Parabolschüssel auf rundem Sockel, steht in den Außenposten),
  - „Tower1“ (ein Kanonenturm, Platzhalter des Uplink bis zum neuen Modell),
  - „Tesla“ (schmaler Turm mit Spule) und „Refinery“/„DataCenter“ (kastige Gebäude).
  Also kein runder Turm mit Schüssel oben drauf. Eher breit und gegliedert: z.B. ein Gittermast
  oder eine Antennen-Anordnung auf einer Plattform, mit Leuchtelementen.

Technischer Rahmen
- Alle Modelle liegen in EINER GLB: GltfEntity 1 „Unity Razarion scene“, lokal herunterladbar
  über GET http://localhost:8080/rest/gltf/glb/1. Jedes Modell ist ein Top-Level-Knoten, über
  seinen Namen gefunden (Model3DEntity.gltfName). Der neue Knoten heisst „Uplink“.
- Die bestehenden Gebäude sind aus einem Sci-Fi-Baukasten zusammengesetzt, mit gemeinsamen
  Materialien. Benutze dieselben Teile und Materialnamen, keine neuen Texturen.
  Materialien: Pads, Tubes, Addons, Extras, Main, Lit, Columns, Pylons_blue, Vehicles_main,
  Doors_and_Windows, Mat6.
  Teile: Pad_0x, Tube_0x, Addon_0x, Extras_0x, Main_form_0x, Column_0x, Pylon_0x, Flanc, Body …
  Vorbilder: die Knoten Spire, DataCenter, Refinery, Tesla.
  Die Diplomatie-Farben (eigen/Feind) setzt die Laufzeit über die Materialnamen
  (razarion-frontend/.../gltf-helper.ts). Eigene neue Materialien würden grau dargestellt.
- Grösse: Grundfläche Radius etwa 2,2 m wie der Spire (Kollision und Bauplatz rechnen mit
  BaseItemType.radius 2,2), Höhe 3,5–4,5 m. 1 Einheit = 1 m, Y nach oben, Ursprung am Boden
  in der Mitte.
- Optional ein Leuchtpunkt für einen Partikel- oder Blinkeffekt: Knoten „RAZ_P_<id>“
  (siehe Pipeline-Doku). Keine RAZ_MUZZLE und keinen RAZ_TURRET, er schiesst nicht.
- Export und Kompression nur nach der Pipeline-Doku: gltf-transform mit --flatten false
  --join false --prune-attributes false, sonst gehen die RAZ_-Marker und die UVs verloren.
  Danach prüfen, dass Knotenzahl, RAZ_-Marker und TEXCOORD_0 aller anderen Modelle unverändert
  sind. Die anderen Modelle der GLB dürfen sich nicht ändern.
- Hochladen über den GLTF-Editor (Schritt 2–4 der Doku). Dabei entsteht ein neuer
  Model3DEntity „Uplink“. Seine id dem BaseItemType „(Bot2) Uplink“ als model3DId geben
  (lokal id 30, heute mit dem Modell Tower1).
- Nur lokal arbeiten. Nichts auf PROD hochladen oder deployen.

Abnahme
- Im Spiel (localhost:8080) steht in jedem Spire-Lager der Uplink zwischen zwei Teslas. Er ist
  aus Kameraabstand klar als eigenes Gebäude erkennbar und nicht mit Spire oder Tower1 zu
  verwechseln.
- Er wird texturiert dargestellt, nicht grau, und färbt sich als Feind wie die anderen Bot-Gebäude.
- Screenshots von nah und von Spielkamera-Distanz neben einem Tesla und einem Spire.
```
