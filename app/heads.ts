/**
 * The amplifiers' heads, and which captures wear which.
 *
 * A head follows the capture, never the preset's name: a saved tone or a
 * capture picked by hand in the chain band gets the amplifier it plays
 * through. A capture listed nowhere here wears the neutral Tonecraft head.
 *
 * Every head is one photograph on one template (1672 x 941), so only what the
 * photographs disagree on is written down. The images are named after the id
 * and baked by `scripts/make-heads.mjs`; the colours that go with each room
 * are in `app/tokens.css`, under `[data-amp='<id>']`.
 */
export interface Head {
  readonly id: 'guilt' | 'briar' | 'umbra' | 'facet' | 'gala';
  readonly name: string;
  readonly captures: readonly string[];
  /** The seven caps' faces, left to right, in the raster's own pixels. */
  readonly caps: readonly [number, number, number, number, number, number, number];
  readonly capY: number;
  /** The black and the light laid over the glass. */
  readonly shade: string;
  readonly bloom: string;
}

export const HEADS: readonly Head[] = [
  {
    id: 'guilt', name: 'GUILT',
    captures: ['engl-e530.nam'],
    caps: [318.5, 463, 606.5, 798.5, 937.5, 1079, 1218.5], capY: 731,
    shade: 'guilt-glass-shade', bloom: 'guilt-glass-bloom',
  },
  {
    id: 'briar', name: 'BRIAR',
    captures: ['engl-fb25-lead-modern.nam', 'engl-fb25-lead-modern-clean-boost.nam', 'engl-fb25-lead-modern-pd-boost.nam'],
    caps: [319.5, 464, 607, 798, 937, 1076.5, 1217], capY: 731,
    shade: 'briar-shade', bloom: 'briar-bloom',
  },
  {
    id: 'umbra', name: 'UMBRA',
    captures: ['5150-stealth-100w-red-mesa-os.nam'],
    caps: [320, 464.5, 607, 798, 937, 1078, 1217], capY: 731,
    shade: 'umbra-shade', bloom: 'umbra-bloom',
  },
  {
    id: 'facet', name: 'FACET',
    captures: ['polyphia-so-strange.nam'],
    caps: [321, 465, 608, 801, 943, 1084, 1225], capY: 727,
    shade: 'facet-shade', bloom: 'facet-bloom',
  },
  {
    id: 'gala', name: 'GALA',
    captures: ['full-rig-peavey-5150-maxon-mesa-os-sm57.nam'],
    caps: [320, 464, 606, 797, 936, 1075, 1214], capY: 731,
    shade: 'gala-shade', bloom: 'gala-bloom',
  },
];

export function headOf(capture: string): Head | null {
  return HEADS.find((h) => h.captures.includes(capture)) ?? null;
}
