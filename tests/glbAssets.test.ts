import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { NodeIO } from '@gltf-transform/core';
import { KHRDracoMeshCompression } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import { EXERCISES, MUSCLES } from '../src/data/catalog';
import { isBoneMeshName, parseMuscleIdFromMeshName } from '../src/engine/meshValidator';

const PUBLIC_DIR = path.resolve(process.cwd(), 'public');

describe('Generated GLB / Draco Asset Contract', () => {
  it('verifies human_muscles_v1.glb (CSP-safe) and human_muscles_v1.draco.glb match all 15 canonical muscles (_l/_r)', async () => {
    const io = new NodeIO()
      .registerExtensions([KHRDracoMeshCompression])
      .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'draco3d.encoder': await draco3d.createEncoderModule(),
      });

    const modelPath = path.join(PUBLIC_DIR, 'models', 'human_muscles_v1.glb');
    const dracoPath = path.join(PUBLIC_DIR, 'models', 'human_muscles_v1.draco.glb');
    expect(fs.existsSync(modelPath)).toBe(true);
    expect(fs.existsSync(dracoPath)).toBe(true);

    const doc = await io.read(modelPath);
    const standardUsesDraco = doc
      .getRoot()
      .listExtensionsUsed()
      .some((ext) => ext.extensionName === 'KHR_draco_mesh_compression');
    expect(standardUsesDraco).toBe(false);

    const dracoDoc = await io.read(dracoPath);
    const dracoUsesDraco = dracoDoc
      .getRoot()
      .listExtensionsUsed()
      .some((ext) => ext.extensionName === 'KHR_draco_mesh_compression');
    expect(dracoUsesDraco).toBe(true);

    const knownSet = new Set(MUSCLES.map((m) => m.id));
    const meshNames = doc.getRoot().listMeshes().map((m) => m.getName());

    let boneCount = 0;
    const unmatched: string[] = [];
    const matchedSides = new Map<string, Set<string>>();

    for (const name of meshNames) {
      if (isBoneMeshName(name)) {
        boneCount += 1;
        continue;
      }
      const parsed = parseMuscleIdFromMeshName(name, knownSet);
      if (!parsed) {
        unmatched.push(name);
        continue;
      }
      const side = name.endsWith('_l') ? 'l' : name.endsWith('_r') ? 'r' : 'c';
      const set = matchedSides.get(parsed) ?? new Set<string>();
      set.add(side);
      matchedSides.set(parsed, set);
    }

    expect(unmatched).toEqual([]);
    expect(boneCount).toBeGreaterThan(10);
    expect(matchedSides.size).toBe(25);

    for (const muscle of MUSCLES) {
      const sides = matchedSides.get(muscle.id);
      expect(sides?.has('l'), `Missing ${muscle.id}_l`).toBe(true);
      expect(sides?.has('r'), `Missing ${muscle.id}_r`).toBe(true);
    }
  });

  it('verifies all 12 exercise animationFiles exist and contain valid animation clips', async () => {
    const io = new NodeIO();
    expect(EXERCISES).toHaveLength(12);

    for (const exercise of EXERCISES) {
      const rel = exercise.animationFile.replace(/^\//, '');
      const fullPath = path.join(PUBLIC_DIR, rel);
      expect(fs.existsSync(fullPath)).toBe(true);

      const doc = await io.read(fullPath);
      const animations = doc.getRoot().listAnimations();
      expect(animations.length).toBeGreaterThanOrEqual(1);
      expect(animations[0]?.listChannels().length).toBeGreaterThan(0);
    }
  });
});
