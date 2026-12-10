import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { MUSCLES } from '../src/data/catalog';

interface BlenderMappingConfig {
  muscles: Record<string, string[]>;
  sidePatterns: { l: string[]; r: string[] };
}

const MAPPING_PATH = path.resolve(process.cwd(), 'scripts/blender/muscle_mapping.json');

describe('Blender Z-Anatomy Muscle Mapping Contract', () => {
  const cfg = JSON.parse(fs.readFileSync(MAPPING_PATH, 'utf8')) as BlenderMappingConfig;

  it('covers all 25 canonical muscle IDs from src/data/muscles.json with valid regexes', () => {
    const mappingKeys = Object.keys(cfg.muscles).sort();
    const canonicalKeys = MUSCLES.map((m) => m.id).sort();
    expect(mappingKeys).toEqual(canonicalKeys);

    for (const [id, patterns] of Object.entries(cfg.muscles)) {
      expect(patterns.length, `No patterns for ${id}`).toBeGreaterThan(0);
      for (const pattern of patterns) {
        expect(() => new RegExp(pattern, 'i')).not.toThrow();
      }
    }
  });

  it('matches representative Z-Anatomy anatomical mesh names accurately', () => {
    const samples: Array<[string, string]> = [
      ['Pectoralis major.l', 'pectoralis_major'],
      ['Serratus anterior.r', 'serratus_anterior'],
      ['Supraspinatus.l', 'rotator_cuff'],
      ['Infraspinatus.r', 'rotator_cuff'],
      ['Brachialis.l', 'brachialis'],
      ['Brachioradialis.r', 'forearm_extensors'],
      ['Rhomboid major.l', 'trapezius_mid_lower'],
      ['Ascending part of trapezius muscle.l', 'trapezius_upper'],
      ['Descending part of trapezius muscle.r', 'trapezius_mid_lower'],
      ['Transverse part of trapezius muscle.l', 'trapezius_mid_lower'],
      ['Teres major.r', 'teres_major'],
      ['Transversus abdominis.l', 'transversus_abdominis'],
      ['External oblique.r', 'obliques'],
      ['Gluteus medius.l', 'gluteus_medius'],
      ['Rectus femoris.r', 'quadriceps'],
      ['Biceps femoris.l', 'hamstrings'],
      ['Adductor magnus.r', 'adductors'],
      ['Gastrocnemius.l', 'calves'],
    ];

    for (const [rawName, expectedId] of samples) {
      const matched = Object.entries(cfg.muscles).find(([, patterns]) =>
        patterns.some((pat) => new RegExp(pat, 'i').test(rawName)),
      );
      expect(matched?.[0], `Failed to map "${rawName}"`).toBe(expectedId);
    }
  });

  it('excludes anatomically distinct muscles from unrelated canonical groups (v2.2 purification)', () => {
    const excluded = [
      'Sartorius.l',
      'Tensor fasciae latae.r',
      'Levator scapulae.l',
      'Anconeus.r',
      'Plantaris.l',
      'Iliocostalis cervicis.l',
      'Longissimus cervicis.r',
      'Spinalis cervicis.l',
      'Multifidus colli muscle.l',
      'Multifidus thoracis muscle.r',
      'Semispinalis thoracis muscle.l',
      'Quadratus lumborum muscle.r',
    ];

    for (const rawName of excluded) {
      const matched = Object.entries(cfg.muscles).find(([, patterns]) =>
        patterns.some((pat) => new RegExp(pat, 'i').test(rawName)),
      );
      expect(matched?.[0], `"${rawName}" should not map into any canonical muscle`).toBeUndefined();
    }
  });
});
