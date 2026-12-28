export type Player = 'A' | 'B';

export type Direction = 'Up' | 'Right' | 'Down' | 'Left';

export interface Coord {
  r: number; // 1-indexed row (1..rows)
  c: number; // 1-indexed col (1..cols)
}

export interface RescueSite extends Coord {
  value: number;
}

export interface GridConfig {
  id: string;
  name: string;
  description: string;
  rows: number;
  cols: number;
  maxTurns: number;
  startA: Coord;
  startB: Coord;
  blocked: Coord[];
  rescueSites: RescueSite[];
  initialVisitedExtra?: Coord[];
}

export interface GameState {
  posA: Coord;
  posB: Coord;
  visited: string[]; // encoded as "r,c"
  visitedBy: Record<string, Player | 'initA' | 'initB'>;
  scoreA: number;
  scoreB: number;
  currentPlayer: Player;
  turnsRemaining: number;
  consecutivePasses: number;
  claimedSites: string[]; // encoded as "r,c"
  trailA: Coord[];
  trailB: Coord[];
}

export interface LegalMove {
  dir: Direction;
  to: Coord;
  reward: number;
}

export interface MoveRecord {
  turnNumber: number;
  player: Player;
  action: Direction | 'Pass';
  from: Coord;
  to: Coord;
  reward: number;
  scoreA: number;
  scoreB: number;
  utility: number;
  turnsRemaining: number;
  consecutivePasses: number;
  reason?: string;
}

export interface SearchTreeNode {
  id: string;
  depth: number;
  player: Player; // player to move at this node
  moveFromParent: Direction | 'Pass' | 'Root';
  toCoord: Coord;
  reward: number;
  scoreA: number;
  scoreB: number;
  value: number | null; // null if pruned before evaluation
  alphaBefore: number;
  betaBefore: number;
  alphaAfter: number;
  betaAfter: number;
  isTerminal: boolean;
  isPruned: boolean;
  prunedSiblings: string[];
  chosenChildId?: string;
  children: SearchTreeNode[];
  path: string;
  cutoffType?: 'beta_cutoff' | 'alpha_cutoff';
}

export interface CutoffEvent {
  id: number;
  depth: number;
  player: Player;
  cutoffType: 'beta_cutoff' | 'alpha_cutoff';
  alpha: number;
  beta: number;
  triggerMove: string;
  triggerValue: number;
  prunedMoves: string[];
  path: string;
  explanation: string;
}

export interface SearchResult {
  algorithm: 'minimax' | 'alphabeta';
  bestMove: Direction | 'Pass' | null;
  bestTo: Coord | null;
  predictedUtility: number;
  nodesVisited: number;
  branchesPruned: number;
  leafEvaluations: number;
  executionMs: number;
  principalVariation: Array<{
    player: Player;
    action: Direction | 'Pass';
    to: Coord;
    reward: number;
    scoreA: number;
    scoreB: number;
  }>;
  moveEvaluations: Array<{
    action: Direction | 'Pass';
    to: Coord;
    reward: number;
    value: number;
    isBest: boolean;
  }>;
  treeRoot: SearchTreeNode;
  cutoffs: CutoffEvent[];
}

export interface PrologEvaluation {
  ok: boolean;
  query: string;
  predicate: string;
  result: string;
  bindings: Record<string, string>;
  explanation: string;
  proofSteps: string[];
}

export interface TeamMember {
  id: string;
  name: string;
  rollNumber: string;
  role: string;
  contribution: string;
}

export type AppTab = 'arena' | 'logic' | 'tree' | 'scenarios' | 'report';

export type PlayMode = 'ai-vs-ai' | 'human-a' | 'human-b' | 'free-play';

export type AgentType = 'alphabeta' | 'minimax' | 'greedy';

export const MOVE_ORDER: ReadonlyArray<{ dir: Direction; dr: number; dc: number }> = [
  { dir: 'Up', dr: -1, dc: 0 },
  { dir: 'Right', dr: 0, dc: 1 },
  { dir: 'Down', dr: 1, dc: 0 },
  { dir: 'Left', dr: 0, dc: -1 },
];

export function coordKey(c: Coord): string {
  return `${c.r},${c.c}`;
}

export function formatCoord(c: Coord): string {
  return `(${c.r},${c.c})`;
}

export function parseCoordKey(k: string): Coord {
  const [r, c] = k.split(',').map(Number);
  return { r, c };
}

export function otherPlayer(p: Player): Player {
  return p === 'A' ? 'B' : 'A';
}
