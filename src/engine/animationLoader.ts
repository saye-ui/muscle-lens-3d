import * as THREE from 'three';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

let sharedLoader: GLTFLoader | null = null;
const animationCache = new Map<string, Promise<THREE.AnimationClip>>();

export function getSharedGLTFLoader(): GLTFLoader {
  if (!sharedLoader) {
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('/draco/');
    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    sharedLoader = loader;
  }
  return sharedLoader;
}

export function normalizeBoneTrackName(trackName: string): string {
  // Normalize Mixamo / AccuRIG prefixes (e.g., "mixamorig:Hips.quaternion" -> "Hips.quaternion")
  return trackName.replace(/^mixamorig:?/i, '');
}

export function normalizeAnimationClip(
  clip: THREE.AnimationClip,
  targetRoot: THREE.Object3D,
): THREE.AnimationClip {
  const existingNames = new Set<string>();
  targetRoot.traverse((obj) => {
    if (obj.name) existingNames.add(obj.name);
  });

  const normalizedTracks = clip.tracks.map((track) => {
    const dotIdx = track.name.indexOf('.');
    if (dotIdx <= 0) return track;
    const rawBone = track.name.slice(0, dotIdx);
    const prop = track.name.slice(dotIdx);
    if (existingNames.has(rawBone)) return track;

    const stripped = normalizeBoneTrackName(rawBone);
    if (existingNames.has(stripped)) {
      const cloned = track.clone();
      cloned.name = `${stripped}${prop}`;
      return cloned;
    }
    return track;
  });

  return new THREE.AnimationClip(clip.name, clip.duration, normalizedTracks);
}

export function loadExerciseAnimationClip(url: string): Promise<THREE.AnimationClip> {
  const cached = animationCache.get(url);
  if (cached) {
    return cached;
  }

  const loader = getSharedGLTFLoader();
  const promise = new Promise<THREE.AnimationClip>((resolve, reject) => {
    loader.load(
      url,
      (gltf) => {
        const clip = gltf.animations[0];
        if (!clip) {
          reject(new Error(`Animation GLB "${url}" does not contain any AnimationClip`));
          return;
        }
        resolve(clip);
      },
      undefined,
      (err) => {
        animationCache.delete(url);
        reject(err);
      },
    );
  });

  animationCache.set(url, promise);
  return promise;
}

export function clearAnimationCache(): void {
  animationCache.clear();
}
