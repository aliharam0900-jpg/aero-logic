import {
  Coord,
  Direction,
  GameState,
  GridConfig,
  LegalMove,
  MOVE_ORDER,
  Player,
  PrologEvaluation,
  coordKey,
  formatCoord,
  otherPlayer,
} from './types';

/**
 * First-Order Logic Rules formally representing the disaster-response domain.
 * These map 1-to-1 to the Prolog predicates implemented below and exported in rescue_drone.pl.
 */
export interface FolRule {
  id: number;
  title: string;
  fol: string;
  prolog: string;
  description: string;
}

export const FOL_RULES: FolRule[] = [
  {
    id: 1,
    title: 'Grid Boundary Rule',
    fol: '∀r ∀c (InBounds(r, c) ↔ 1 ≤ r ≤ Rows ∧ 1 ≤ c ≤ Cols)',
    prolog: 'in_bounds(R, C) :-\n  grid_size(Rows, Cols),\n  R >= 1, R =< Rows,\n  C >= 1, C =< Cols.',
    description: 'Every drone coordinate must lie strictly within the grid rows and columns (4×4 in the supplied manual).',
  },
  {
    id: 2,
    title: 'Cardinal Adjacency Rule',
    fol: '∀r₁,c₁,r₂,c₂ (Adjacent(r₁,c₁,r₂,c₂) ↔ |r₁ - r₂| + |c₁ - c₂| = 1)',
    prolog: 'adjacent(R1, C1, R2, C2, up)    :- R2 is R1 - 1, C2 is C1.\nadjacent(R1, C1, R2, C2, right) :- R2 is R1,     C2 is C1 + 1.\nadjacent(R1, C1, R2, C2, down)  :- R2 is R1 + 1, C2 is C1.\nadjacent(R1, C1, R2, C2, left)  :- R2 is R1,     C2 is C1 - 1.',
    description: 'Move order is strictly encoded as Up, Right, Down, Left for deterministic tie-breaking.',
  },
  {
    id: 3,
    title: 'Legal Move Rule',
    fol: '∀s ∀p ∀r₂ ∀c₂ (LegalMove(s, p, r₂, c₂) ↔ InBounds(r₂,c₂) ∧ Adjacent(pos(s,p), (r₂,c₂)) ∧ ¬Blocked(r₂,c₂) ∧ (r₂,c₂) ≠ pos(s, opp(p)) ∧ (r₂,c₂) ∉ Visited(s))',
    prolog: 'legal_move(State, Player, R2, C2, Dir) :-\n  player_pos(State, Player, R1, C1),\n  opponent(Player, Opp),\n  player_pos(State, Opp, OR, OC),\n  visited_cells(State, Visited),\n  adjacent(R1, C1, R2, C2, Dir),\n  in_bounds(R2, C2),\n  \\+ blocked(R2, C2),\n  (R2, C2) \\= (OR, OC),\n  \\+ member((R2, C2), Visited).',
    description: 'A drone may only move to an adjacent, in-bounds, unblocked, unoccupied, and unvisited cell.',
  },
  {
    id: 4,
    title: 'Forced Pass Rule',
    fol: '∀s ∀p (ForcedPass(s, p) ↔ ¬∃r ∃c LegalMove(s, p, r, c))',
    prolog: 'available_moves(State, Player, Moves) :-\n  findall(move(Dir, R, C), legal_move(State, Player, R, C, Dir), Moves).\n\nforced_pass(State, Player) :-\n  available_moves(State, Player, []).',
    description: 'If the ordered list of legal moves is empty, the active team must pass its turn.',
  },
  {
    id: 5,
    title: 'Reward Collection & Score Update',
    fol: '∀s ∀p ∀r ∀c (ScoreUpdate(s, p, r, c, sc′) ↔ (∃v (RescueSite(r,c,v) ∧ (r,c) ∉ Visited(s) ∧ sc′ = score(s,p) + v)) ∨ (¬∃v RescueSite(r,c,v) ∧ sc′ = score(s,p)))',
    prolog: 'score_update(State, Player, R, C, NewScore) :-\n  player_score(State, Player, OldScore),\n  visited_cells(State, Visited),\n  ( rescue_site(R, C, Val), \\+ member((R, C), Visited)\n  -> NewScore is OldScore + Val\n  ;  NewScore is OldScore\n  ).',
    description: 'The first team to enter an unclaimed rescue site collects its point value immediately.',
  },
  {
    id: 6,
    title: 'Game-Over Condition',
    fol: '∀s (GameOver(s) ↔ TurnsRemaining(s) ≤ 0 ∨ ConsecutivePasses(s) ≥ 2)',
    prolog: 'game_over(state(_, _, _, _, _, _, Turns, _), turns_exhausted) :- Turns =< 0, !.\ngame_over(state(_, _, _, _, _, _, _, Passes), double_pass)     :- Passes >= 2, !.',
    description: 'The simulation terminates when turns remaining reach 0 (8 turns in the manual) or after 2 consecutive passes.',
  },
  {
    id: 7,
    title: 'Terminal Utility Evaluation',
    fol: '∀s (GameOver(s) → Utility(s) = ScoreA(s) - ScoreB(s))',
    prolog: 'terminal_utility(State, Utility) :-\n  game_over(State, _),\n  player_score(State, a, ScoreA),\n  player_score(State, b, ScoreB),\n  Utility is ScoreA - ScoreB.',
    description: 'Team A maximizes and Team B minimizes the exact final score difference.',
  },
];

/**
 * PrologKnowledgeBase acts as the single source of truth for all grid facts and game rules.
 * The AI search controller strictly queries this class at every node instead of duplicating move logic.
 */
export class PrologKnowledgeBase {
  private readonly config: GridConfig;
  private readonly blockedSet: Set<string>;
  private readonly rescueMap: Map<string, number>;

  constructor(config: GridConfig) {
    this.config = config;
    this.blockedSet = new Set(config.blocked.map(coordKey));
    this.rescueMap = new Map(config.rescueSites.map((s) => [coordKey(s), s.value]));
  }

  /** Fact: in_bounds(R, C) */
  inBounds(r: number, c: number): boolean {
    return r >= 1 && r <= this.config.rows && c >= 1 && c <= this.config.cols;
  }

  /** Fact: blocked(R, C) */
  isBlocked(r: number, c: number): boolean {
    return this.blockedSet.has(`${r},${c}`);
  }

  /** Fact: rescue_site(R, C, Value) */
  getRescueValue(r: number, c: number): number {
    return this.rescueMap.get(`${r},${c}`) ?? 0;
  }

  /** Predicate: adjacent(R1, C1, R2, C2, Dir) — strictly ordered Up, Right, Down, Left */
  adjacent(from: Coord): Array<{ dir: Direction; to: Coord }> {
    return MOVE_ORDER.map(({ dir, dr, dc }) => ({
      dir,
      to: { r: from.r + dr, c: from.c + dc },
    }));
  }

  /** Helper: player_pos(State, Player, Pos) */
  playerPos(state: GameState, player: Player): Coord {
    return player === 'A' ? state.posA : state.posB;
  }

  /** Helper: player_score(State, Player, Score) */
  playerScore(state: GameState, player: Player): number {
    return player === 'A' ? state.scoreA : state.scoreB;
  }

  /**
   * Predicate: legal_move(State, Player, R2, C2, Dir)
   * Returns legal boolean + exact logical failure cause for transparent verification.
   */
  checkLegalMove(
    state: GameState,
    player: Player,
    to: Coord
  ): { legal: boolean; dir: Direction | null; reason: string; reward: number } {
    const from = this.playerPos(state, player);
    const oppPos = this.playerPos(state, otherPlayer(player));
    const adj = this.adjacent(from).find((a) => a.to.r === to.r && a.to.c === to.c);

    if (!adj) {
      return {
        legal: false,
        dir: null,
        reason: `Not adjacent to ${formatCoord(from)} (Manhattan distance ≠ 1).`,
        reward: 0,
      };
    }
    if (!this.inBounds(to.r, to.c)) {
      return {
        legal: false,
        dir: adj.dir,
        reason: `${formatCoord(to)} is out of bounds for ${this.config.rows}×${this.config.cols} grid.`,
        reward: 0,
      };
    }
    if (this.isBlocked(to.r, to.c)) {
      return {
        legal: false,
        dir: adj.dir,
        reason: `blocked(${to.r},${to.c}) holds — cell is an impassable hazard.`,
        reward: 0,
      };
    }
    if (to.r === oppPos.r && to.c === oppPos.c) {
      return {
        legal: false,
        dir: adj.dir,
        reason: `${formatCoord(to)} is currently occupied by Team ${otherPlayer(player)}.`,
        reward: 0,
      };
    }
    const key = coordKey(to);
    if (state.visited.includes(key)) {
      return {
        legal: false,
        dir: adj.dir,
        reason: `member((${to.r},${to.c}), Visited) holds — cell was already visited.`,
        reward: 0,
      };
    }
    const reward = this.getRescueValue(to.r, to.c);
    return {
      legal: true,
      dir: adj.dir,
      reason:
        reward > 0
          ? `Legal ${adj.dir} move. Unclaimed rescue site worth +${reward}.`
          : `Legal ${adj.dir} move. Standard open cell (reward 0).`,
      reward,
    };
  }

  /**
   * Predicate: available_moves(State, Player, Moves)
   * Returns moves strictly ordered Up, Right, Down, Left.
   */
  availableMoves(state: GameState, player: Player): LegalMove[] {
    const from = this.playerPos(state, player);
    const moves: LegalMove[] = [];
    for (const candidate of this.adjacent(from)) {
      const check = this.checkLegalMove(state, player, candidate.to);
      if (check.legal) {
        moves.push({
          dir: candidate.dir,
          to: candidate.to,
          reward: check.reward,
        });
      }
    }
    return moves;
  }

  /** Predicate: forced_pass(State, Player) */
  isForcedPass(state: GameState, player: Player): boolean {
    return this.availableMoves(state, player).length === 0;
  }

  /** Predicate: score_update(State, Player, R, C, NewScore) */
  scoreUpdate(
    state: GameState,
    player: Player,
    to: Coord
  ): { oldScore: number; reward: number; newScore: number } {
    const oldScore = this.playerScore(state, player);
    const key = coordKey(to);
    const isUnclaimed = !state.claimedSites.includes(key) && !state.visited.includes(key);
    const reward = isUnclaimed ? this.getRescueValue(to.r, to.c) : 0;
    return {
      oldScore,
      reward,
      newScore: oldScore + reward,
    };
  }

  /** Predicate: game_over(State, Reason) */
  checkGameOver(state: GameState): { isOver: boolean; reason: string | null } {
    if (state.turnsRemaining <= 0) {
      return { isOver: true, reason: 'turns_exhausted' };
    }
    if (state.consecutivePasses >= 2) {
      return { isOver: true, reason: 'double_pass' };
    }
    return { isOver: false, reason: null };
  }

  /** Predicate: terminal_utility(State, Utility) = score(A) - score(B) */
  terminalUtility(state: GameState): number {
    return state.scoreA - state.scoreB;
  }

  /**
   * Apply a move or pass by querying this Prolog knowledge base for state transition validation.
   */
  applyAction(state: GameState, action: Direction | 'Pass'): GameState {
    const player = state.currentPlayer;
    const nextPlayer = otherPlayer(player);

    if (action === 'Pass') {
      return {
        ...state,
        currentPlayer: nextPlayer,
        turnsRemaining: Math.max(0, state.turnsRemaining - 1),
        consecutivePasses: state.consecutivePasses + 1,
      };
    }

    const from = this.playerPos(state, player);
    const target = this.adjacent(from).find((a) => a.dir === action);
    if (!target) {
      throw new Error(`Invalid direction: ${action}`);
    }

    const check = this.checkLegalMove(state, player, target.to);
    if (!check.legal) {
      throw new Error(`Prolog rejected illegal move ${action}: ${check.reason}`);
    }

    const { newScore, reward } = this.scoreUpdate(state, player, target.to);
    const key = coordKey(target.to);

    return {
      posA: player === 'A' ? target.to : state.posA,
      posB: player === 'B' ? target.to : state.posB,
      visited: [...state.visited, key],
      visitedBy: { ...state.visitedBy, [key]: player },
      scoreA: player === 'A' ? newScore : state.scoreA,
      scoreB: player === 'B' ? newScore : state.scoreB,
      currentPlayer: nextPlayer,
      turnsRemaining: Math.max(0, state.turnsRemaining - 1),
      consecutivePasses: 0,
      claimedSites: reward > 0 ? [...state.claimedSites, key] : state.claimedSites,
      trailA: player === 'A' ? [...state.trailA, target.to] : state.trailA,
      trailB: player === 'B' ? [...state.trailB, target.to] : state.trailB,
    };
  }

  /**
   * Evaluates a user-typed or preset Prolog query against the live game state.
   */
  evaluateQuery(rawQuery: string, state: GameState): PrologEvaluation {
    const q = rawQuery.trim().replace(/\.$/, '');
    const match = q.match(/^([a-z_]+)\((.*)\)$/i);
    if (!match) {
      return {
        ok: false,
        query: rawQuery,
        predicate: 'syntax_error',
        result: 'false',
        bindings: {},
        explanation: 'Use valid Prolog predicate syntax such as blocked(2,2). or legal_move(state, a, 1, 2, Dir).',
        proofSteps: ['Parser expected predicate(arg1, arg2, ...).'],
      };
    }

    const pred = match[1].toLowerCase();
    const args = match[2].split(',').map((a) => a.trim());

    if (pred === 'blocked' && args.length === 2) {
      const r = Number(args[0]);
      const c = Number(args[1]);
      if (Number.isNaN(r) || Number.isNaN(c)) {
        const list = this.config.blocked.map((b) => `(${b.r},${b.c})`).join(', ');
        return {
          ok: true,
          query: rawQuery,
          predicate: 'blocked/2',
          result: 'true',
          bindings: { BlockedCells: `[${list}]` },
          explanation: `Unified against ${this.config.blocked.length} blocked/2 facts.`,
          proofSteps: this.config.blocked.map((b) => `Fact match: blocked(${b.r}, ${b.c}).`),
        };
      }
      const res = this.isBlocked(r, c);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'blocked/2',
        result: res ? 'true' : 'false',
        bindings: {},
        explanation: res
          ? `Cell (${r},${c}) is a blocked hazard obstacle.`
          : `Cell (${r},${c}) is not listed in blocked/2 facts.`,
        proofSteps: [
          `Search KB facts for blocked(${r}, ${c})`,
          res ? `Match found: blocked(${r}, ${c}).` : `No matching fact — closed-world assumption yields false.`,
        ],
      };
    }

    if (pred === 'rescue_site' && args.length === 3) {
      const r = Number(args[0]);
      const c = Number(args[1]);
      if (Number.isNaN(r) || Number.isNaN(c)) {
        return {
          ok: true,
          query: rawQuery,
          predicate: 'rescue_site/3',
          result: 'true',
          bindings: {
            Sites: `[${this.config.rescueSites.map((s) => `(${s.r},${s.c})=${s.value}`).join(', ')}]`,
          },
          explanation: `Returned all ${this.config.rescueSites.length} rescue_site/3 facts.`,
          proofSteps: this.config.rescueSites.map((s) => `Fact match: rescue_site(${s.r}, ${s.c}, ${s.value}).`),
        };
      }
      const val = this.getRescueValue(r, c);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'rescue_site/3',
        result: val > 0 ? 'true' : 'false',
        bindings: val > 0 ? { [args[2]]: String(val) } : {},
        explanation:
          val > 0
            ? `Cell (${r},${c}) contains a rescue site with value ${val}.`
            : `No rescue site exists at (${r},${c}).`,
        proofSteps: [
          `Lookup rescue_site(${r}, ${c}, ${args[2]})`,
          val > 0 ? `Unified ${args[2]} = ${val}.` : `No matching fact in knowledge base.`,
        ],
      };
    }

    if (pred === 'in_bounds' && args.length === 2) {
      const r = Number(args[0]);
      const c = Number(args[1]);
      if (!Number.isFinite(r) || !Number.isFinite(c)) {
        return {
          ok: false,
          query: rawQuery,
          predicate: 'in_bounds/2',
          result: 'error',
          bindings: {},
          explanation: 'in_bounds/2 expects numeric coordinates, e.g. in_bounds(0, 1).',
          proofSteps: [`Invalid non-numeric arguments: (${args[0]}, ${args[1]}).`],
        };
      }
      const ok = this.inBounds(r, c);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'in_bounds/2',
        result: ok ? 'true' : 'false',
        bindings: {},
        explanation: ok
          ? `(${r},${c}) satisfies 1 ≤ ${r} ≤ ${this.config.rows} and 1 ≤ ${c} ≤ ${this.config.cols}.`
          : `(${r},${c}) lies outside the ${this.config.rows}×${this.config.cols} grid boundary.`,
        proofSteps: [
          `grid_size(${this.config.rows}, ${this.config.cols}).`,
          `${r} >= 1, ${r} =< ${this.config.rows} → ${r >= 1 && r <= this.config.rows}`,
          `${c} >= 1, ${c} =< ${this.config.cols} → ${c >= 1 && c <= this.config.cols}`,
        ],
      };
    }

    if (pred === 'visited' && args.length === 2) {
      const r = Number(args[0]);
      const c = Number(args[1]);
      if (!Number.isFinite(r) || !Number.isFinite(c)) {
        const list = state.visited.map((k) => `(${k})`).join(', ');
        return {
          ok: true,
          query: rawQuery,
          predicate: 'visited/2',
          result: 'true',
          bindings: { Visited: `[${list}]` },
          explanation: `Returned all ${state.visited.length} visited cell(s) in the current state.`,
          proofSteps: [`visited_cells(State, [${list}]).`],
        };
      }
      const key = `${r},${c}`;
      const isVis = state.visited.includes(key);
      const owner = state.visitedBy[key];
      return {
        ok: true,
        query: rawQuery,
        predicate: 'visited/2',
        result: isVis ? 'true' : 'false',
        bindings: owner ? { Owner: owner } : {},
        explanation: isVis
          ? `Cell (${r},${c}) is already marked visited${owner ? ` (${owner})` : ''} and cannot be re-entered.`
          : `Cell (${r},${c}) has not been visited yet.`,
        proofSteps: [
          `visited_cells(State, Visited).`,
          isVis ? `member((${r},${c}), Visited) → true.` : `member((${r},${c}), Visited) → false.`,
        ],
      };
    }

    if (pred === 'opponent' && args.length === 2) {
      const pRaw = args[0].toLowerCase();
      if (pRaw !== 'a' && pRaw !== 'b') {
        return {
          ok: false,
          query: rawQuery,
          predicate: 'opponent/2',
          result: 'false',
          bindings: {},
          explanation: 'opponent/2 expects player atom a or b, e.g. opponent(a, Opp).',
          proofSteps: ['Fact table only contains opponent(a, b) and opponent(b, a).'],
        };
      }
      const opp = pRaw === 'a' ? 'b' : 'a';
      const arg2 = args[1].toLowerCase();
      const isVar = /^[A-Z_]/.test(args[1].trim());
      const ok = isVar || arg2 === opp;
      return {
        ok: true,
        query: rawQuery,
        predicate: 'opponent/2',
        result: ok ? 'true' : 'false',
        bindings: isVar ? { [args[1].trim()]: opp } : {},
        explanation: ok
          ? `opponent(${pRaw}, ${opp}) holds.`
          : `opponent(${pRaw}, ${arg2}) is false; opponent of ${pRaw} is ${opp}.`,
        proofSteps: [`Fact lookup: opponent(${pRaw}, ${opp}).`],
      };
    }

    if (pred === 'adjacent' && args.length >= 4) {
      const r1 = Number(args[0]);
      const c1 = Number(args[1]);
      if (!Number.isFinite(r1) || !Number.isFinite(c1)) {
        return {
          ok: false,
          query: rawQuery,
          predicate: 'adjacent/5',
          result: 'error',
          bindings: {},
          explanation: 'Provide numeric origin coordinates, e.g. adjacent(1, 1, R2, C2, Dir).',
          proofSteps: [`Invalid origin coordinates: (${args[0]}, ${args[1]}).`],
        };
      }
      const neighbors = this.adjacent({ r: r1, c: c1 });
      const r2 = Number(args[2]);
      const c2 = Number(args[3]);
      if (!Number.isFinite(r2) || !Number.isFinite(c2)) {
        const formatted = neighbors
          .map((n) => `${n.dir.toLowerCase()}→(${n.to.r},${n.to.c})`)
          .join(', ');
        return {
          ok: true,
          query: rawQuery,
          predicate: 'adjacent/5',
          result: 'true',
          bindings: { Neighbors: `[${formatted}]` },
          explanation: `Strict cardinal order from (${r1},${c1}): Up, Right, Down, Left.`,
          proofSteps: neighbors.map(
            (n) => `adjacent(${r1}, ${c1}, ${n.to.r}, ${n.to.c}, ${n.dir.toLowerCase()}).`
          ),
        };
      }
      const hit = neighbors.find((n) => n.to.r === r2 && n.to.c === c2);
      const dirArg = args[4]?.trim();
      const dirMatches = !dirArg || /^[A-Z_]/.test(dirArg) || (hit && dirArg.toLowerCase() === hit.dir.toLowerCase());
      const ok = Boolean(hit && dirMatches);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'adjacent/5',
        result: ok ? 'true' : 'false',
        bindings: ok && hit && dirArg && /^[A-Z_]/.test(dirArg) ? { [dirArg]: hit.dir.toLowerCase() } : {},
        explanation: hit
          ? ok
            ? `(${r2},${c2}) is adjacent to (${r1},${c1}) in direction ${hit.dir}.`
            : `Direction mismatch: (${r1},${c1}) to (${r2},${c2}) is ${hit.dir}, not ${dirArg}.`
          : `(${r2},${c2}) is not orthogonally adjacent to (${r1},${c1}) (Manhattan distance = ${Math.abs(r1 - r2) + Math.abs(c1 - c2)}).`,
        proofSteps: [
          `Manhattan distance = |${r1}-${r2}| + |${c1}-${c2}| = ${Math.abs(r1 - r2) + Math.abs(c1 - c2)}`,
          hit ? `Matched cardinal step: ${hit.dir.toLowerCase()}.` : 'No cardinal rule matches.',
        ],
      };
    }

    if (pred === 'legal_move' && args.length >= 4) {
      const pRaw = args[1].toUpperCase();
      const player: Player = pRaw === 'B' ? 'B' : 'A';
      const r = Number(args[2]);
      const c = Number(args[3]);
      if (!Number.isFinite(r) || !Number.isFinite(c)) {
        return {
          ok: false,
          query: rawQuery,
          predicate: 'legal_move/5',
          result: 'error',
          bindings: {},
          explanation: 'legal_move/5 expects numeric target coordinates, e.g. legal_move(state, a, 1, 2, Dir).',
          proofSteps: [`Invalid non-numeric target: (${args[2]}, ${args[3]}).`],
        };
      }
      const check = this.checkLegalMove(state, player, { r, c });
      const from = this.playerPos(state, player);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'legal_move/5',
        result: check.legal ? 'true' : 'false',
        bindings: check.legal && check.dir ? { Dir: check.dir.toLowerCase() } : {},
        explanation: check.reason,
        proofSteps: [
          `player_pos(State, ${player.toLowerCase()}, ${from.r}, ${from.c}).`,
          `adjacent(${from.r}, ${from.c}, ${r}, ${c}, ${check.dir ? check.dir.toLowerCase() : '_'}) → ${check.dir ? 'true' : 'false'}`,
          `in_bounds(${r}, ${c}) → ${this.inBounds(r, c)}`,
          `\\+ blocked(${r}, ${c}) → ${!this.isBlocked(r, c)}`,
          `not_occupied(${r}, ${c}) → ${!(this.playerPos(state, otherPlayer(player)).r === r && this.playerPos(state, otherPlayer(player)).c === c)}`,
          `\\+ member((${r},${c}), Visited) → ${!state.visited.includes(`${r},${c}`)}`,
        ],
      };
    }

    if (pred === 'available_moves' && args.length >= 2) {
      const player: Player = args[1].toUpperCase() === 'B' ? 'B' : 'A';
      const moves = this.availableMoves(state, player);
      const formatted = moves.map((m) => `move(${m.dir.toLowerCase()},${m.to.r},${m.to.c})`).join(', ');
      return {
        ok: true,
        query: rawQuery,
        predicate: 'available_moves/3',
        result: 'true',
        bindings: { Moves: `[${formatted}]` },
        explanation:
          moves.length > 0
            ? `Team ${player} has ${moves.length} legal move(s) in Up, Right, Down, Left order.`
            : `Team ${player} has NO legal moves — forced_pass holds.`,
        proofSteps: [
          `findall(move(Dir,R,C), legal_move(State, ${player.toLowerCase()}, R, C, Dir), Moves).`,
          `Checked cardinal order: Up, Right, Down, Left.`,
          `Collected ${moves.length} valid move(s).`,
        ],
      };
    }

    if (pred === 'forced_pass' && args.length >= 2) {
      const player: Player = args[1].toUpperCase() === 'B' ? 'B' : 'A';
      const moves = this.availableMoves(state, player);
      const fp = moves.length === 0;
      return {
        ok: true,
        query: rawQuery,
        predicate: 'forced_pass/2',
        result: fp ? 'true' : 'false',
        bindings: {},
        explanation: fp
          ? `Team ${player} at ${formatCoord(this.playerPos(state, player))} has no legal moves and MUST pass.`
          : `Team ${player} still has ${moves.length} legal move(s) (${moves.map((m) => m.dir).join(', ')}).`,
        proofSteps: [
          `available_moves(State, ${player.toLowerCase()}, Moves).`,
          `Moves = [${moves.map((m) => `move(${m.dir.toLowerCase()},${m.to.r},${m.to.c})`).join(', ')}]`,
          fp ? `Moves == [] → true (forced pass).` : `Moves \\= [] → false.`,
        ],
      };
    }

    if (pred === 'score_update' && args.length >= 4) {
      const player: Player = args[1].toUpperCase() === 'B' ? 'B' : 'A';
      const r = Number(args[2]);
      const c = Number(args[3]);
      if (!Number.isFinite(r) || !Number.isFinite(c)) {
        return {
          ok: false,
          query: rawQuery,
          predicate: 'score_update/5',
          result: 'error',
          bindings: {},
          explanation: 'score_update/5 expects numeric target coordinates, e.g. score_update(state, a, 2, 1, NewScore).',
          proofSteps: [`Invalid non-numeric target: (${args[2]}, ${args[3]}).`],
        };
      }
      const upd = this.scoreUpdate(state, player, { r, c });
      return {
        ok: true,
        query: rawQuery,
        predicate: 'score_update/5',
        result: 'true',
        bindings: { NewScore: String(upd.newScore), Reward: String(upd.reward) },
        explanation:
          upd.reward > 0
            ? `Unclaimed rescue site at (${r},${c}) adds +${upd.reward}. Team ${player} score: ${upd.oldScore} → ${upd.newScore}.`
            : `No unclaimed reward at (${r},${c}). Team ${player} score stays ${upd.oldScore}.`,
        proofSteps: [
          `player_score(State, ${player.toLowerCase()}, ${upd.oldScore}).`,
          upd.reward > 0
            ? `rescue_site(${r}, ${c}, ${upd.reward}) ∧ \\+ member((${r},${c}), Visited) → true.`
            : `No unclaimed rescue site at (${r}, ${c}).`,
          `NewScore is ${upd.oldScore} + ${upd.reward} = ${upd.newScore}.`,
        ],
      };
    }

    if (pred === 'game_over') {
      const go = this.checkGameOver(state);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'game_over/2',
        result: go.isOver ? 'true' : 'false',
        bindings: go.isOver && go.reason ? { Reason: go.reason } : {},
        explanation: go.isOver
          ? `Game is OVER (${go.reason === 'turns_exhausted' ? `${this.config.maxTurns} turns completed` : '2 consecutive passes'}).`
          : `Game is still active (${state.turnsRemaining} turns left, ${state.consecutivePasses} consecutive pass(es)).`,
        proofSteps: [
          `turns_remaining = ${state.turnsRemaining} (terminal if <= 0)`,
          `consecutive_passes = ${state.consecutivePasses} (terminal if >= 2)`,
          go.isOver ? `Condition satisfied: ${go.reason}.` : `Neither terminal condition holds.`,
        ],
      };
    }

    if (pred === 'terminal_utility') {
      const u = this.terminalUtility(state);
      return {
        ok: true,
        query: rawQuery,
        predicate: 'terminal_utility/2',
        result: 'true',
        bindings: { Utility: String(u), ScoreA: String(state.scoreA), ScoreB: String(state.scoreB) },
        explanation: `utility = score(A) - score(B) = ${state.scoreA} - ${state.scoreB} = ${u}.`,
        proofSteps: [
          `player_score(State, a, ${state.scoreA}).`,
          `player_score(State, b, ${state.scoreB}).`,
          `Utility is ${state.scoreA} - ${state.scoreB} = ${u}.`,
        ],
      };
    }

    return {
      ok: false,
      query: rawQuery,
      predicate: `${pred}/${args.length}`,
      result: 'unknown_predicate',
      bindings: {},
      explanation: `Supported predicates: blocked/2, rescue_site/3, in_bounds/2, visited/2, opponent/2, adjacent/5, legal_move/5, available_moves/3, forced_pass/2, score_update/5, game_over/2, terminal_utility/2.`,
      proofSteps: ['Query did not match a built-in KB predicate.'],
    };
  }
}

export function createInitialState(config: GridConfig): GameState {
  const keyA = coordKey(config.startA);
  const keyB = coordKey(config.startB);
  const visited = [keyA, keyB];
  const visitedBy: Record<string, Player | 'initA' | 'initB'> = {
    [keyA]: 'initA',
    [keyB]: 'initB',
  };

  if (config.initialVisitedExtra) {
    for (const c of config.initialVisitedExtra) {
      const k = coordKey(c);
      if (!visited.includes(k)) {
        visited.push(k);
        visitedBy[k] = 'initA';
      }
    }
  }

  return {
    posA: { ...config.startA },
    posB: { ...config.startB },
    visited,
    visitedBy,
    scoreA: 0,
    scoreB: 0,
    currentPlayer: 'A',
    turnsRemaining: config.maxTurns,
    consecutivePasses: 0,
    claimedSites: [],
    trailA: [{ ...config.startA }],
    trailB: [{ ...config.startB }],
  };
}
