export interface Quality {
  /** Highest pixels per CSS pixel. */
  pixels: number;
  samples: number;
  stars: number;
  octaves: number;
  airSteps: number;
  cloudOctaves: number;
  /** Tiles are split when nearer than this many times their size. */
  tileDetail: number;
  backdrop: number;
  bloom: boolean;
}
export const QUALITY = {
  performance: { pixels: 1, samples: 0, stars: 15000, octaves: 13, airSteps: 7, cloudOctaves: 4, tileDetail: 1.5, backdrop: 512, bloom: true },
  balanced: { pixels: 1.5, samples: 4, stars: 40000, octaves: 16, airSteps: 10, cloudOctaves: 6, tileDetail: 2, backdrop: 1024, bloom: true },
  cinematic: { pixels: 2, samples: 4, stars: 90000, octaves: 17, airSteps: 16, cloudOctaves: 7, tileDetail: 2.6, backdrop: 2048, bloom: true },
} satisfies Record<string, Quality>;
export type QualityName = keyof typeof QUALITY;
