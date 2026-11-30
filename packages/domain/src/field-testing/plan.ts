/**
 * Field hazard categorization ("hazcat") test plan for unknown materials.
 *
 * Produces an ordered, conservative sequence of screening tests based on what the chemist can
 * observe without opening the container, plus stop conditions that end field work and require a
 * specialist. It encodes common industry practice and the SW-846 methods used to confirm results
 * in a laboratory; it does not replace the employer's written procedures, HAZWOPER training
 * (29 CFR 1910.120), or the judgment of the person at the container.
 */

export type ContainerType =
  | 'glass-bottle'
  | 'plastic-bottle'
  | 'metal-can'
  | 'drum'
  | 'cylinder'
  | 'aerosol'
  | 'ampule'
  | 'bag-or-box'
  | 'other';

export type Condition =
  | 'bulging'
  | 'leaking'
  | 'crystals-at-closure'
  | 'corroded-closure'
  | 'fuming'
  | 'warm-to-touch'
  | 'discolored'
  | 'stratified'
  | 'dried-out'
  | 'past-expiration'
  | 'unknown-age';

export type Suspicion =
  | 'peroxide-former'
  | 'pyrophoric'
  | 'water-reactive'
  | 'explosive'
  | 'radioactive'
  | 'infectious'
  | 'compressed-gas'
  | 'pcb'
  | 'mercury'
  | 'asbestos'
  | 'cyanide-or-sulfide'
  | 'oxidizer';

export interface Observations {
  containerType?: ContainerType;
  physicalState?: 'solid' | 'liquid' | 'gas' | 'sludge' | 'multi-phase' | 'unknown';
  label?: 'legible' | 'partial' | 'none';
  conditions?: Condition[];
  suspected?: Suspicion[];
  /** Survey meter reading relative to background, if already taken. */
  radiationAboveBackground?: boolean;
  /** Any partial name, label text or markings recorded. */
  notes?: string;
}

export interface StopCondition {
  id: string;
  message: string;
  action: string;
}

export interface TestStep {
  id: string;
  title: string;
  purpose: string;
  procedure: string[];
  interpretation: string[];
  cautions: string[];
  /** Laboratory confirmation method(s). */
  confirm?: string[];
}

export interface TestPlan {
  stop: StopCondition[];
  ppe: string[];
  steps: TestStep[];
  /** Samples that should go to a laboratory regardless of field results. */
  laboratory: string[];
  disclaimer: string;
}

export const DISCLAIMER =
  'Decision support only. Follow your employer’s written hazard categorization procedures, the SDS where available, and HAZWOPER training (29 CFR 1910.120). Field screening results are presumptive; confirm waste determinations by laboratory analysis or documented generator knowledge.';

const has = <T>(list: T[] | undefined, ...values: T[]) => values.some((v) => list?.includes(v));

function stopConditions(o: Observations): StopCondition[] {
  const stop: StopCondition[] = [];
  const c = o.conditions;
  const s = o.suspected;

  if (o.radiationAboveBackground || has(s, 'radioactive')) {
    stop.push({
      id: 'radiation',
      message: 'Radiation above background or radioactive material suspected.',
      action:
        'Do not handle further. Withdraw, mark the area, and contact the Radiation Safety Officer or state radiation control program.',
    });
  }
  if (has(c, 'crystals-at-closure') || (has(s, 'peroxide-former') && has(c, 'dried-out'))) {
    stop.push({
      id: 'shock-sensitive',
      message:
        'Crystals at the closure or a dried-out peroxide former: possible shock-sensitive peroxides or salts.',
      action:
        'Do not open, shake or move the container. Isolate the area and contact a reactive/explosive materials specialist (e.g. bomb squad or high-hazard stabilization contractor).',
    });
  }
  if (has(s, 'explosive')) {
    stop.push({
      id: 'explosive',
      message:
        'Explosive or shock-sensitive material suspected (e.g. dry picric acid, old nitro compounds, metal azides).',
      action:
        'Do not open or move. Isolate and contact an explosive ordnance / reactive materials specialist.',
    });
  }
  if (has(c, 'bulging') || has(c, 'warm-to-touch')) {
    stop.push({
      id: 'pressurized',
      message: 'Bulging or warm container: active reaction or internal pressure.',
      action:
        'Do not open. Isolate, keep cool if safe to do so, and arrange remote opening or venting by specialists.',
    });
  }
  if (o.containerType === 'cylinder' || o.physicalState === 'gas' || has(s, 'compressed-gas')) {
    stop.push({
      id: 'gas-cylinder',
      message:
        'Compressed gas or unknown cylinder. Cylinder contents cannot be safely field tested.',
      action:
        'Identify from stamped markings, valve (CGA connection) type, and supplier records; contact the supplier or a cylinder specialist. Do not open the valve.',
    });
  }
  if (has(s, 'pyrophoric')) {
    stop.push({
      id: 'pyrophoric',
      message: 'Pyrophoric material suspected.',
      action:
        'Do not open in air. Only personnel trained for air-reactive materials may handle it, under inert atmosphere.',
    });
  }
  if (has(s, 'infectious')) {
    stop.push({
      id: 'infectious',
      message: 'Infectious substance suspected (Division 6.2).',
      action:
        'Outside the scope of chemical hazard categorization. Follow biohazard / regulated medical waste procedures.',
    });
  }
  if (has(c, 'leaking', 'fuming')) {
    stop.push({
      id: 'release',
      message: 'Leaking or fuming container.',
      action:
        'Treat as a release: evacuate as needed, monitor air, upgrade PPE (consider Level B), and contain from upwind before any sampling.',
    });
  }
  return stop;
}

function ppe(o: Observations): string[] {
  const list = [
    'Chemical splash goggles and face shield',
    'Chemical-resistant gloves selected for the suspected hazards (e.g. nitrile inner, butyl or neoprene outer)',
    'Chemical-resistant coverall or apron and boots',
    'Air monitoring (multi-gas meter with LEL/O₂/H₂S/CO, plus PID) before and while opening',
  ];
  if (has(o.conditions, 'fuming', 'leaking') || o.label === 'none') {
    list.push(
      'Respiratory protection per site air monitoring action levels; Level B (supplied air) if unknown vapors or alarms',
    );
  }
  if (has(o.suspected, 'water-reactive', 'oxidizer') || has(o.conditions, 'stratified')) {
    list.push('Flame-resistant outer layer; work with micro-quantities behind a shield');
  }
  return list;
}

const STEP_RADIATION: TestStep = {
  id: 'radiation',
  title: 'Radiation and air survey',
  purpose: 'Rule out radioactive material and toxic or flammable atmospheres before handling.',
  procedure: [
    'Take background readings away from the container.',
    'Survey the container surface with a radiation survey meter.',
    'Check the air near the closure with the multi-gas meter and PID.',
  ],
  interpretation: [
    'Any reading above background: stop and contact the Radiation Safety Officer.',
    'LEL, toxic gas or PID readings above action levels: stop and upgrade controls.',
  ],
  cautions: ['Do not open the container during this step.'],
};

const STEP_VISUAL: TestStep = {
  id: 'visual',
  title: 'Physical description',
  purpose: 'Record appearance to guide test selection and later profiling.',
  procedure: [
    'Note physical state, color, clarity, layers, viscosity and any solids.',
    'Record container type, closure, markings, manufacturer and lot numbers.',
    'Photograph the container and label.',
  ],
  interpretation: [
    'Multiple layers: sample and test each phase separately.',
    'Oily liquid from electrical equipment: include the PCB screen.',
  ],
  cautions: ['Never smell or taste a sample.'],
};

const STEP_SAMPLE: TestStep = {
  id: 'sample',
  title: 'Withdraw a micro-sample',
  purpose: 'Test a small aliquot away from the source container.',
  procedure: [
    'Open the container slowly, pointed away from people, behind a shield.',
    'Withdraw about 1 mL of liquid (disposable pipette) or 1 g of solid (disposable spatula) into a clean test vial or spot plate.',
    'Close the source container before testing.',
  ],
  interpretation: ['If opening releases gas, heat or fumes, stop and reassess.'],
  cautions: ['Use non-sparking, disposable tools. Never return a sample to the source container.'],
};

const STEP_WATER: TestStep = {
  id: 'water',
  title: 'Water reactivity and solubility',
  purpose: 'Detect water-reactive materials and separate aqueous from organic wastes.',
  procedure: [
    'Add one drop (or a few grains) of sample to about 1 mL of deionized water in a vial.',
    'Observe for heat, gas, fizzing, sparks, color change or fumes.',
    'Note whether the sample dissolves, floats or sinks.',
  ],
  interpretation: [
    'Heat, gas, flame or violent reaction: water-reactive (possible DOT 4.3; RCRA D003).',
    'Floats and insoluble: likely organic, density < 1 (e.g. hydrocarbon solvent).',
    'Sinks and insoluble: possibly halogenated organic; perform the halogen screen.',
    'Soluble: continue with pH and oxidizer tests on the solution.',
  ],
  cautions: ['Skip or use a single grain if water reactivity is already suspected.'],
};

const STEP_PH: TestStep = {
  id: 'ph',
  title: 'pH',
  purpose: 'Identify corrosive acids and bases.',
  procedure: [
    'Touch wide-range pH paper to the aqueous sample or to a 1:1 sample/water mixture.',
    'For a reading at either extreme, confirm with narrow-range paper.',
  ],
  interpretation: [
    'pH ≤ 2 or ≥ 12.5 for an aqueous waste: RCRA D002 corrosive; likely DOT Class 8.',
    'pH ≤ 2: keep away from cyanides, sulfides and bases. pH ≥ 12.5: keep away from acids.',
  ],
  cautions: [],
  confirm: ['SW-846 9040C (pH electrode, aqueous)', 'SW-846 9045D (soil and waste pH)'],
};

const STEP_OXIDIZER: TestStep = {
  id: 'oxidizer',
  title: 'Oxidizer screen',
  purpose: 'Detect oxidizers that must be kept from fuels and organics.',
  procedure: [
    'Moisten potassium iodide-starch test paper with dilute HCl (or with the sample if it is aqueous).',
    'Apply a drop or a few grains of sample.',
  ],
  interpretation: [
    'Blue-black color: oxidizer present (possible DOT 5.1; RCRA D001 under 261.21(a)(4)).',
    'No color: oxidizer not indicated. Strong oxidizers can bleach the paper; a quick blue that fades is still positive.',
  ],
  cautions: ['Air oxidation turns the paper over time; read it within 30 seconds.'],
};

const STEP_PEROXIDE: TestStep = {
  id: 'peroxide',
  title: 'Peroxide test',
  purpose: 'Detect organic peroxides in peroxide-forming solvents before they are moved or packed.',
  procedure: [
    'Dip a peroxide test strip in the sample and read it at the manufacturer’s stated time.',
  ],
  interpretation: [
    'Below 25 ppm: generally acceptable to pack under normal procedures.',
    '25–100 ppm: do not concentrate or evaporate; pack promptly, following your SOP.',
    'Above 100 ppm: stop. Arrange stabilization by a specialist before handling or transport.',
  ],
  cautions: [
    'Use only if there are no crystals at the closure. Thresholds are commonly cited guidance; your SOP governs.',
  ],
};

const STEP_FLAMMABILITY: TestStep = {
  id: 'flammability',
  title: 'Flammability screen',
  purpose: 'Identify ignitable liquids (DOT Class 3; RCRA D001).',
  procedure: [
    'Read the LEL meter or PID at the vial headspace.',
    'If your SOP permits, perform an ignitability test: a few drops on an inert wick lit at arm’s length behind a shield.',
  ],
  interpretation: [
    'Ignites readily or high headspace LEL/PID: treat as flammable (flash point < 60 °C presumed).',
    'Does not ignite: not proof of flash point ≥ 60 °C. Confirm by closed-cup flash point before classing as non-flammable.',
  ],
  cautions: [
    'Never put an open flame near the source container. Skip this test for suspected oxidizers or peroxides.',
  ],
  confirm: ['SW-846 1010B (Pensky-Martens closed cup)', 'SW-846 1020C (Setaflash closed cup)'],
};

const STEP_CYANIDE_SULFIDE: TestStep = {
  id: 'cyanide-sulfide',
  title: 'Cyanide and sulfide screens',
  purpose: 'Detect cyanide- or sulfide-bearing wastes that release toxic gas with acids.',
  procedure: [
    'In a capped vial with the micro-sample only, suspend a cyanide test strip and a lead acetate strip above the sample.',
    'Add one drop of dilute acid and re-cap immediately.',
  ],
  interpretation: [
    'Cyanide strip color change: cyanide present. Segregate from acids (49 CFR 177.848(c)); possible RCRA D003.',
    'Lead acetate strip darkens: sulfide present. Segregate from acids; possible RCRA D003.',
  ],
  cautions: [
    'Never acidify more than the micro-sample. Work in a ventilated area with air monitoring.',
  ],
  confirm: ['SW-846 9010C / 9014 (cyanide)', 'SW-846 9030B / 9034 (sulfide)'],
};

const STEP_HALOGEN: TestStep = {
  id: 'halogen',
  title: 'Halogenated organic screen (Beilstein)',
  purpose: 'Distinguish halogenated from non-halogenated organics for profiling and incineration.',
  procedure: [
    'Heat a clean copper wire in a flame until no color shows.',
    'Dip it in the sample and return it to the flame.',
  ],
  interpretation: [
    'Green flame: halogen present (Cl, Br, I). Profile as halogenated; check spent-solvent listings (F001/F002) against generator knowledge.',
    'No green: halogens not indicated.',
  ],
  cautions: ['Organic liquids only. Do not use on oxidizers or peroxide formers.'],
  confirm: ['SW-846 9020B (total organic halides)', 'SW-846 8260 (volatile organics)'],
};

const STEP_PCB: TestStep = {
  id: 'pcb',
  title: 'PCB screen (oils)',
  purpose: 'Identify PCB-containing oils regulated under TSCA (40 CFR 761).',
  procedure: ['Use a chlorine-in-oil field test kit per the manufacturer’s instructions.'],
  interpretation: ['Positive: manage as PCB-containing until laboratory results are available.'],
  cautions: [],
  confirm: ['SW-846 8082A (PCBs as Aroclors)'],
};

export function buildTestPlan(o: Observations): TestPlan {
  const stop = stopConditions(o);
  const laboratory: string[] = [];
  if (has(o.suspected, 'mercury')) laboratory.push('Mercury: TCLP (SW-846 1311) with 7470A/7471B');
  laboratory.push(
    'Metals and organics in the toxicity characteristic list (D004–D043): TCLP (SW-846 1311) when generator knowledge is insufficient',
  );
  if (has(o.suspected, 'asbestos'))
    laboratory.push('Asbestos: polarized light microscopy (EPA/600/R-93/116)');

  // Stop conditions end field testing; only the non-invasive survey remains.
  if (stop.length) {
    return {
      stop,
      ppe: ppe(o),
      steps: [STEP_RADIATION, STEP_VISUAL],
      laboratory,
      disclaimer: DISCLAIMER,
    };
  }

  const steps: TestStep[] = [STEP_RADIATION, STEP_VISUAL, STEP_SAMPLE];
  const state = o.physicalState ?? 'unknown';
  const liquid =
    state === 'liquid' || state === 'sludge' || state === 'multi-phase' || state === 'unknown';
  const peroxideRisk =
    has(o.suspected, 'peroxide-former') || has(o.conditions, 'past-expiration', 'unknown-age');

  // Peroxide check precedes any test that adds energy (water, flame).
  if (peroxideRisk && liquid) steps.push(STEP_PEROXIDE);
  steps.push(STEP_WATER, STEP_PH, STEP_OXIDIZER);
  if (liquid && !has(o.suspected, 'oxidizer')) steps.push(STEP_FLAMMABILITY);
  steps.push(STEP_CYANIDE_SULFIDE);
  if (liquid) steps.push(STEP_HALOGEN);
  if (
    has(o.suspected, 'pcb') ||
    /\b(transformer|capacitor|dielectric|hydraulic)\b/i.test(o.notes ?? '')
  ) {
    steps.push(STEP_PCB);
  }
  return { stop, ppe: ppe(o), steps, laboratory, disclaimer: DISCLAIMER };
}
