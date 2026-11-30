/**
 * Request validation. Every input is bounded (string lengths, array sizes) so a single request
 * can't make the service do unbounded work.
 */
import { REACTIVE_GROUPS, OUTER_PACKAGINGS, type ReactiveGroup } from '@alp/domain';
import { z } from 'zod';

const text = (max: number) => z.string().trim().max(max);
const hazardClass = z
  .string()
  .trim()
  .regex(/^(\d(\.\d)?[A-Z]?|Comb liq)$/, 'DOT hazard class such as 3, 6.1 or 1.1D');
const pg = z.enum(['I', 'II', 'III']).nullable().optional();
const reactiveGroup = z.enum(Object.keys(REACTIVE_GROUPS) as [ReactiveGroup, ...ReactiveGroup[]]);

export const identifyQuery = z.object({ q: text(200).min(1) });
export const autocompleteQuery = z.object({ q: text(100).min(1) });
export const cidParam = z.object({ cid: z.coerce.number().int().positive().max(999_999_999) });
export const hmtQuery = z
  .object({ id: text(10).optional(), q: text(100).optional() })
  .refine((v) => v.id || v.q, 'Provide id or q');

export const labelText = z.object({ text: text(10_000).min(1) });

export const observations = z.object({
  containerType: z
    .enum([
      'glass-bottle',
      'plastic-bottle',
      'metal-can',
      'drum',
      'cylinder',
      'aerosol',
      'ampule',
      'bag-or-box',
      'other',
    ])
    .optional(),
  physicalState: z.enum(['solid', 'liquid', 'gas', 'sludge', 'multi-phase', 'unknown']).optional(),
  label: z.enum(['legible', 'partial', 'none']).optional(),
  conditions: z
    .array(
      z.enum([
        'bulging',
        'leaking',
        'crystals-at-closure',
        'corroded-closure',
        'fuming',
        'warm-to-touch',
        'discolored',
        'stratified',
        'dried-out',
        'past-expiration',
        'unknown-age',
      ]),
    )
    .max(20)
    .optional(),
  suspected: z
    .array(
      z.enum([
        'peroxide-former',
        'pyrophoric',
        'water-reactive',
        'explosive',
        'radioactive',
        'infectious',
        'compressed-gas',
        'pcb',
        'mercury',
        'asbestos',
        'cyanide-or-sulfide',
        'oxidizer',
      ]),
    )
    .max(20)
    .optional(),
  radiationAboveBackground: z.boolean().optional(),
  notes: text(2000).optional(),
});

export const fieldResults = z.object({
  physicalState: z.enum(['solid', 'liquid', 'gas', 'sludge']),
  waterReaction: z.enum(['none', 'heat', 'gas', 'fire', 'violent']).optional(),
  waterSolubility: z.enum(['soluble', 'floats', 'sinks', 'partial']).optional(),
  pH: z.number().min(-2).max(16).optional(),
  oxidizer: z.boolean().optional(),
  peroxidePpm: z.number().min(0).max(100_000).optional(),
  ignites: z.boolean().optional(),
  flashPointC: z.number().min(-100).max(500).optional(),
  cyanide: z.boolean().optional(),
  sulfide: z.boolean().optional(),
  halogen: z.boolean().optional(),
  pcb: z.boolean().optional(),
});

const hazmatItem = z.object({
  id: text(64).min(1),
  name: text(200).min(1),
  hazardClass,
  subsidiary: z.array(hazardClass).max(4).optional(),
  packingGroup: pg,
  physicalState: z.enum(['solid', 'liquid', 'gas']).optional(),
  inhalationHazardZone: z.enum(['A', 'B', 'C', 'D']).nullable().optional(),
  unNumber: text(10).nullable().optional(),
  tags: z.array(text(32)).max(10).optional(),
});

export const segregationRequest = z.object({ items: z.array(hazmatItem).min(1).max(200) });

const labPackItem = z.object({
  id: text(64).min(1),
  name: text(200).min(1),
  hazardClass,
  packingGroup: pg,
  physicalState: z.enum(['solid', 'liquid']),
  inner: z.object({
    material: z.enum(['glass', 'metal', 'plastic']),
    capacityL: z.number().positive().max(1000),
  }),
  reactiveGroups: z.array(reactiveGroup).max(10),
  poisonInhalationHazard: z.boolean().optional(),
  temperatureControlled: z.boolean().optional(),
  unNumber: text(10).nullable().optional(),
});

export const labPackRequest = z.object({
  outer: z.enum(
    Object.keys(OUTER_PACKAGINGS) as [
      keyof typeof OUTER_PACKAGINGS,
      ...(keyof typeof OUTER_PACKAGINGS)[],
    ],
  ),
  performanceLevel: z.enum(['I', 'II', 'III']),
  grossKg: z.number().positive().max(10_000).optional(),
  absorbentSufficient: z.boolean().optional(),
  items: z.array(labPackItem).min(1).max(100),
});
