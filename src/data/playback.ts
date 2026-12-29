export type PlaybackSpeed = 'normal' | 'fast' | 'step';

/** Milliseconds for each combat beat. A normal action is about 1.9 seconds. */
export const PLAYBACK_BEATS: Record<Exclude<PlaybackSpeed, 'step'>, { announce: number; target: number; result: number }> = {
  normal: { announce: 550, target: 500, result: 850 },
  fast: { announce: 280, target: 240, result: 420 },
};

export function beatTotal(speed: PlaybackSpeed): number {
  if (speed === 'step') return 0;
  const beat = PLAYBACK_BEATS[speed];
  return beat.announce + beat.target + beat.result;
}
