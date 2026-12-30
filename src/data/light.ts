export interface LightProfile {
  id: string;
  label: string;
  /** How many tiles ahead the party can read. */
  viewDepth: number;
  /** 0 is cool darkvision, 1 is warm flame. */
  warmth: number;
  /** 0 is murky, 1 is clear. */
  clarity: number;
  /** Exploration steps the light lasts. Standing still, turning, camp, and combat do not spend it. */
  durationSteps: number;
  /** Remaining steps at which the party is warned the light is fading. */
  warningSteps: number;
}

/** Unlit dungeon sight. One square ahead, dim, cool, and short. */
export const AMBIENT_SIGHT: LightProfile = {
  id: 'ambient',
  label: 'Dim',
  viewDepth: 1,
  warmth: 0.12,
  clarity: 0.38,
  durationSteps: 0,
  warningSteps: 0,
};

/** Combat keeps a readable wash of light even in the dark. */
export const COMBAT_SIGHT: LightProfile = {
  id: 'combat',
  label: 'Combat',
  viewDepth: 5,
  warmth: 0.36,
  clarity: 0.95,
  durationSteps: 0,
  warningSteps: 0,
};

export const LIGHT_PROFILES: Record<string, LightProfile> = {
  mag_light: {
    id: 'mag_light',
    label: 'Light',
    viewDepth: 4,
    warmth: 0.88,
    clarity: 0.9,
    durationSteps: 48,
    warningSteps: 8,
  },
  mag_continual_light: {
    id: 'mag_continual_light',
    label: 'Lasting Lantern',
    viewDepth: 5,
    warmth: 0.92,
    clarity: 0.96,
    durationSteps: 96,
    warningSteps: 12,
  },
  aet_lantern: {
    id: 'aet_lantern',
    label: 'Aether Lantern',
    viewDepth: 5,
    warmth: 0.62,
    clarity: 0.94,
    durationSteps: 40,
    warningSteps: 8,
  },
  aet_starlit: {
    id: 'aet_starlit',
    label: 'Starlit Corridor',
    viewDepth: 5,
    warmth: 0.4,
    clarity: 0.92,
    durationSteps: 90,
    warningSteps: 12,
  },
  umb_night_eye: {
    id: 'umb_night_eye',
    label: 'Night Eye',
    viewDepth: 4,
    warmth: 0.18,
    clarity: 0.72,
    durationSteps: 36,
    warningSteps: 6,
  },
  umb_gloom_sight: {
    id: 'umb_gloom_sight',
    label: 'Gloom Sight',
    viewDepth: 5,
    warmth: 0.22,
    clarity: 0.78,
    durationSteps: 40,
    warningSteps: 8,
  },
  torch: {
    id: 'torch',
    label: 'Torch',
    viewDepth: 3,
    warmth: 0.28,
    clarity: 0.86,
    durationSteps: 40,
    warningSteps: 8,
  },
};

export function lightProfile(id: string | null | undefined): LightProfile {
  if (!id) return AMBIENT_SIGHT;
  return LIGHT_PROFILES[id] ?? AMBIENT_SIGHT;
}
