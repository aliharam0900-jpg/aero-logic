import { GridConfig } from './types';

/**
 * Official test configurations required by the CSC-202L CCP manual:
 * 1. Supplied Main 4x4 Grid (exact specification from Section 5.1)
 * 2. Forced-Pass Configuration (Team A starts trapped; Team B can still move and score)
 * 3. Draw Configuration (symmetric board where optimal Minimax & Alpha-Beta yield utility = 0)
 */
export const SCENARIOS: GridConfig[] = [
  {
    id: 'main',
    name: 'Main Supplied Grid',
    description:
      'Exact 4×4 grid from the CSC-202L CCP manual. Team A starts at (1,1), Team B at (4,4), blocked cells (2,2) & (3,3), and six weighted rescue sites.',
    rows: 4,
    cols: 4,
    maxTurns: 8,
    startA: { r: 1, c: 1 },
    startB: { r: 4, c: 4 },
    blocked: [
      { r: 2, c: 2 },
      { r: 3, c: 3 },
    ],
    rescueSites: [
      { r: 1, c: 3, value: 4 },
      { r: 2, c: 4, value: 5 },
      { r: 3, c: 1, value: 3 },
      { r: 3, c: 4, value: 2 },
      { r: 4, c: 2, value: 4 },
      { r: 2, c: 1, value: 2 },
    ],
  },
  {
    id: 'forced_pass',
    name: 'Forced-Pass Case',
    description:
      'Team A at (1,1) is completely boxed in by blocked cells (1,2) and (2,1), forcing an immediate Pass while Team B navigates freely from (4,4).',
    rows: 4,
    cols: 4,
    maxTurns: 8,
    startA: { r: 1, c: 1 },
    startB: { r: 4, c: 4 },
    blocked: [
      { r: 1, c: 2 },
      { r: 2, c: 1 },
      { r: 2, c: 2 },
    ],
    rescueSites: [
      { r: 1, c: 3, value: 4 },
      { r: 2, c: 4, value: 5 },
      { r: 3, c: 4, value: 3 },
      { r: 4, c: 3, value: 2 },
      { r: 4, c: 2, value: 4 },
    ],
  },
  {
    id: 'draw',
    name: 'Draw Configuration',
    description:
      'Point-symmetric 4×4 disaster grid where optimal adversarial play forces both drones to finish with identical scores (utility = 0).',
    rows: 4,
    cols: 4,
    maxTurns: 8,
    startA: { r: 1, c: 1 },
    startB: { r: 4, c: 4 },
    blocked: [
      { r: 2, c: 2 },
      { r: 3, c: 3 },
    ],
    rescueSites: [
      { r: 1, c: 2, value: 3 },
      { r: 4, c: 3, value: 3 },
      { r: 2, c: 1, value: 2 },
      { r: 3, c: 4, value: 2 },
      { r: 1, c: 3, value: 4 },
      { r: 4, c: 2, value: 4 },
    ],
  },
  {
    id: 'greedy_trap',
    name: 'Greedy Trap Demo',
    description:
      'A tempting +3 site at (2,1) traps Team A in a dead end (utility −8), whereas Minimax takes 0 immediately at (1,2) to secure +5 and +4 (utility +5, a 13-point swing).',
    rows: 4,
    cols: 4,
    maxTurns: 8,
    startA: { r: 1, c: 1 },
    startB: { r: 4, c: 4 },
    blocked: [
      { r: 2, c: 2 },
      { r: 3, c: 1 },
    ],
    rescueSites: [
      { r: 2, c: 1, value: 3 },
      { r: 1, c: 3, value: 5 },
      { r: 1, c: 4, value: 4 },
      { r: 3, c: 4, value: 2 },
      { r: 4, c: 2, value: 2 },
    ],
  },
];

export function getScenarioById(id: string): GridConfig {
  return SCENARIOS.find((s) => s.id === id) ?? SCENARIOS[0];
}
