import { GridConfig, SearchResult, TeamMember, formatCoord } from './types';

export function generatePrologFile(config: GridConfig): string {
  const blockedFacts = config.blocked
    .map((b) => `blocked(${b.r}, ${b.c}).`)
    .join('\n');

  const rescueFacts = config.rescueSites
    .map((s) => `rescue_site(${s.r}, ${s.c}, ${s.value}).`)
    .join('\n');

  return `% ============================================================================
% CSC-202L Artificial Intelligence — Complex Computing Problem
% Competitive Rescue Drone Navigation Knowledge Base (${config.name})
% University of Engineering and Technology, New Campus, Lahore
% ============================================================================

:- dynamic blocked/2.
:- dynamic rescue_site/3.

% ---- Grid Dimensions & Starting Positions ----
grid_size(${config.rows}, ${config.cols}).
max_turns(${config.maxTurns}).
start_pos(a, ${config.startA.r}, ${config.startA.c}).
start_pos(b, ${config.startB.r}, ${config.startB.c}).

% ---- Blocked Cells (Impassable Hazards) ----
${blockedFacts || '% (none)'}

% ---- Rescue Sites: rescue_site(Row, Col, PointValue) ----
${rescueFacts || '% (none)'}

% ---- Player Helper ----
opponent(a, b).
opponent(b, a).

% State representation:
% state(PosA, PosB, Visited, ScoreA, ScoreB, CurrentPlayer, TurnsRemaining, ConsecutivePasses)
player_pos(state((RA, CA), _, _, _, _, _, _, _), a, RA, CA).
player_pos(state(_, (RB, CB), _, _, _, _, _, _), b, RB, CB).

visited_cells(state(_, _, Visited, _, _, _, _, _), Visited).
player_score(state(_, _, _, ScoreA, _, _, _, _), a, ScoreA).
player_score(state(_, _, _, _, ScoreB, _, _, _), b, ScoreB).
current_player(state(_, _, _, _, _, P, _, _), P).
turns_remaining(state(_, _, _, _, _, _, T, _), T).
consecutive_passes(state(_, _, _, _, _, _, _, Pass), Pass).

% ---- Rule 1: Grid Boundary ----
% FOL: forall r, c (InBounds(r,c) <-> 1 <= r <= Rows /\\ 1 <= c <= Cols)
in_bounds(R, C) :-
    grid_size(Rows, Cols),
    R >= 1, R =< Rows,
    C >= 1, C =< Cols.

% ---- Rule 2: Cardinal Adjacency (Strict Move Order: Up, Right, Down, Left) ----
% FOL: forall r1,c1,r2,c2 (Adjacent(r1,c1,r2,c2) <-> |r1-r2| + |c1-c2| = 1)
adjacent(R1, C1, R2, C2, up)    :- R2 is R1 - 1, C2 is C1.
adjacent(R1, C1, R2, C2, right) :- R2 is R1,     C2 is C1 + 1.
adjacent(R1, C1, R2, C2, down)  :- R2 is R1 + 1, C2 is C1.
adjacent(R1, C1, R2, C2, left)  :- R2 is R1,     C2 is C1 - 1.

% ---- Rule 3: Legal Move ----
% FOL: LegalMove(s,p,r2,c2) <-> InBounds /\\ Adjacent /\\ ~Blocked /\\ ~(r2,c2)=pos(opp) /\\ (r2,c2) not in Visited
legal_move(State, Player, R2, C2, Dir) :-
    player_pos(State, Player, R1, C1),
    opponent(Player, Opp),
    player_pos(State, Opp, OR, OC),
    visited_cells(State, Visited),
    adjacent(R1, C1, R2, C2, Dir),
    in_bounds(R2, C2),
    \\+ blocked(R2, C2),
    (R2, C2) \\= (OR, OC),
    \\+ member((R2, C2), Visited).

% ---- Rule 4: Available Moves & Forced Pass ----
% FOL: ForcedPass(s,p) <-> ~exists r,c LegalMove(s,p,r,c)
available_moves(State, Player, Moves) :-
    findall(move(Dir, R, C), legal_move(State, Player, R, C, Dir), Moves).

forced_pass(State, Player) :-
    available_moves(State, Player, []).

% ---- Rule 5: Reward Collection & Score Update ----
% FOL: ScoreUpdate(s,p,r,c,sc') <-> (exists v RescueSite(r,c,v) /\\ (r,c) not in Visited /\\ sc'=sc+v) \\/ sc'=sc
score_update(State, Player, R, C, NewScore) :-
    player_score(State, Player, OldScore),
    visited_cells(State, Visited),
    ( rescue_site(R, C, Val), \\+ member((R, C), Visited)
    -> NewScore is OldScore + Val
    ;  NewScore is OldScore
    ).

% ---- Rule 6: Game-Over Detection ----
% FOL: GameOver(s) <-> TurnsRemaining(s) <= 0 \\/ ConsecutivePasses(s) >= 2
game_over(state(_, _, _, _, _, _, Turns, _), turns_exhausted) :-
    Turns =< 0, !.
game_over(state(_, _, _, _, _, _, _, Passes), double_pass) :-
    Passes >= 2, !.

% ---- Rule 7: Terminal Utility ----
% FOL: GameOver(s) -> Utility(s) = ScoreA(s) - ScoreB(s)
terminal_utility(State, Utility) :-
    game_over(State, _),
    player_score(State, a, ScoreA),
    player_score(State, b, ScoreB),
    Utility is ScoreA - ScoreB.

% ---- Helper: Initial State ----
initial_state(state((RA, CA), (RB, CB), [(RA, CA), (RB, CB)], 0, 0, a, MaxTurns, 0)) :-
    start_pos(a, RA, CA),
    start_pos(b, RB, CB),
    max_turns(MaxTurns).

% ---- Built-in Self-Verification Predicate ----
% Run in SWI-Prolog with: ?- verify_rules.
verify_rules :-
    initial_state(S),
    available_moves(S, a, MovesA),
    format('Initial Team A legal moves (Up,Right,Down,Left): ~w~n', [MovesA]),
    ( in_bounds(0, 1) -> fail ; format('OK: in_bounds(0,1) is false~n') ),
    ( \\+ blocked(2, 2) -> format('Info: (2,2) open in this scenario~n')
    ; ( \\+ legal_move(S, a, 2, 2, _) -> format('OK: blocked cell (2,2) rejected~n') ; fail ) ),
    ( game_over(state((1,1),(4,4),[(1,1),(4,4)],3,5,a,0,0), turns_exhausted)
      -> format('OK: game_over detects turns_exhausted~n') ; fail ),
    ( game_over(state((1,1),(4,4),[(1,1),(4,4)],3,5,a,4,2), double_pass)
      -> format('OK: game_over detects double_pass~n') ; fail ),
    ( terminal_utility(state((1,1),(4,4),[(1,1),(4,4)],9,11,a,0,0), -2)
      -> format('OK: terminal_utility(9,11) = -2~n') ; fail ),
    format('ALL PROLOG RULE CHECKS PASSED.~n').
`;
}

export function generatePythonFile(config: GridConfig): string {
  return `"""
CSC-202L Artificial Intelligence — Complex Computing Problem
Competitive Rescue Drone Navigation AI Controller (${config.name})

Requirements:
    pip install pyswip
    SWI-Prolog installed and available on PATH (swipl --version)

Note: This controller NEVER duplicates move rules in Python.
Every state query calls SWI-Prolog predicates defined in rescue_drone.pl.
"""

from dataclasses import dataclass
from typing import List, Tuple, Optional
from pyswip import Prolog

MOVE_ORDER = ["up", "right", "down", "left"]

@dataclass(frozen=True)
class GameState:
    pos_a: Tuple[int, int]
    pos_b: Tuple[int, int]
    visited: Tuple[Tuple[int, int], ...]
    score_a: int
    score_b: int
    current_player: str  # 'a' or 'b'
    turns_remaining: int
    consecutive_passes: int

    def to_prolog(self) -> str:
        vis = "[" + ",".join(f"({r},{c})" for r, c in self.visited) + "]"
        return (
            f"state(({self.pos_a[0]},{self.pos_a[1]}),"
            f"({self.pos_b[0]},{self.pos_b[1]}),"
            f"{vis},{self.score_a},{self.score_b},"
            f"{self.current_player},{self.turns_remaining},{self.consecutive_passes})"
        )


class RescueDroneAgent:
    def __init__(self, prolog_path: str = "rescue_drone.pl"):
        self.prolog = Prolog()
        self.prolog.consult(prolog_path)
        self.nodes_visited = 0
        self.branches_pruned = 0
        self.cutoffs: List[str] = []

    def available_moves(self, state: GameState) -> List[Tuple[str, int, int]]:
        q = f"available_moves({state.to_prolog()}, {state.current_player}, Moves)"
        res = list(self.prolog.query(q))
        if not res:
            return []
        moves = []
        for term in res[0]["Moves"]:
            # Term string format: move(dir,r,c)
            raw = str(term)
            inside = raw[raw.find("(") + 1 : raw.rfind(")")]
            d, r, c = [x.strip() for x in inside.split(",")]
            moves.append((d, int(r), int(c)))
        return moves

    def is_game_over(self, state: GameState) -> bool:
        return bool(list(self.prolog.query(f"game_over({state.to_prolog()}, _)")))

    def terminal_utility(self, state: GameState) -> int:
        res = list(self.prolog.query(f"terminal_utility({state.to_prolog()}, U)"))
        return int(res[0]["U"])

    def score_update(self, state: GameState, player: str, r: int, c: int) -> int:
        q = f"score_update({state.to_prolog()}, {player}, {r}, {c}, NewScore)"
        res = list(self.prolog.query(q))
        return int(res[0]["NewScore"])

    def apply_move(self, state: GameState, action: Tuple[str, Optional[int], Optional[int]]) -> GameState:
        direction, r, c = action
        next_player = "b" if state.current_player == "a" else "a"

        if direction == "pass" or r is None or c is None:
            return GameState(
                pos_a=state.pos_a,
                pos_b=state.pos_b,
                visited=state.visited,
                score_a=state.score_a,
                score_b=state.score_b,
                current_player=next_player,
                turns_remaining=state.turns_remaining - 1,
                consecutive_passes=state.consecutive_passes + 1,
            )

        new_score = self.score_update(state, state.current_player, r, c)
        return GameState(
            pos_a=(r, c) if state.current_player == "a" else state.pos_a,
            pos_b=(r, c) if state.current_player == "b" else state.pos_b,
            visited=state.visited + ((r, c),),
            score_a=new_score if state.current_player == "a" else state.score_a,
            score_b=new_score if state.current_player == "b" else state.score_b,
            current_player=next_player,
            turns_remaining=state.turns_remaining - 1,
            consecutive_passes=0,
        )

    def minimax(self, state: GameState) -> Tuple[int, Optional[Tuple[str, Optional[int], Optional[int]]]]:
        self.nodes_visited += 1
        if self.is_game_over(state):
            return self.terminal_utility(state), None

        moves = self.available_moves(state)
        actions = moves if moves else [("pass", None, None)]
        is_max = state.current_player == "a"
        best_val = -10**9 if is_max else 10**9
        best_action = actions[0]

        for act in actions:
            child_val, _ = self.minimax(self.apply_move(state, act))
            # Strict comparison keeps first move in Up, Right, Down, Left order on ties
            if (is_max and child_val > best_val) or (not is_max and child_val < best_val):
                best_val = child_val
                best_action = act
        return best_val, best_action

    def alphabeta(
        self, state: GameState, alpha: int = -10**9, beta: int = 10**9, path: str = "Root"
    ) -> Tuple[int, Optional[Tuple[str, Optional[int], Optional[int]]]]:
        self.nodes_visited += 1
        if self.is_game_over(state):
            return self.terminal_utility(state), None

        moves = self.available_moves(state)
        actions = moves if moves else [("pass", None, None)]
        is_max = state.current_player == "a"
        best_val = -10**9 if is_max else 10**9
        best_action = actions[0]

        for idx, act in enumerate(actions):
            child_path = f"{path} -> {state.current_player.upper()}:{act[0]}"
            child_val, _ = self.alphabeta(self.apply_move(state, act), alpha, beta, child_path)
            if (is_max and child_val > best_val) or (not is_max and child_val < best_val):
                best_val = child_val
                best_action = act

            if is_max:
                alpha = max(alpha, best_val)
                if alpha >= beta:
                    rem = len(actions) - idx - 1
                    if rem > 0:
                        self.branches_pruned += rem
                        self.cutoffs.append(f"BETA CUTOFF at {child_path}: alpha={alpha} >= beta={beta} (pruned {rem})")
                    break
            else:
                beta = min(beta, best_val)
                if beta <= alpha:
                    rem = len(actions) - idx - 1
                    if rem > 0:
                        self.branches_pruned += rem
                        self.cutoffs.append(f"ALPHA CUTOFF at {child_path}: beta={beta} <= alpha={alpha} (pruned {rem})")
                    break
        return best_val, best_action


def main():
    initial = GameState(
        pos_a=(${config.startA.r}, ${config.startA.c}),
        pos_b=(${config.startB.r}, ${config.startB.c}),
        visited=((${config.startA.r}, ${config.startA.c}), (${config.startB.r}, ${config.startB.c})),
        score_a=0,
        score_b=0,
        current_player="a",
        turns_remaining=${config.maxTurns},
        consecutive_passes=0,
    )

    print("=== CSC-202L Competitive Rescue Drone AI (${config.name}) ===")
    mm_agent = RescueDroneAgent("rescue_drone.pl")
    mm_val, mm_move = mm_agent.minimax(initial)
    print(f"[Minimax]    Best Move: {mm_move} | Utility: {mm_val:+d} | Nodes Visited: {mm_agent.nodes_visited}")

    ab_agent = RescueDroneAgent("rescue_drone.pl")
    ab_val, ab_move = ab_agent.alphabeta(initial)
    print(f"[Alpha-Beta] Best Move: {ab_move} | Utility: {ab_val:+d} | Nodes Visited: {ab_agent.nodes_visited} | Pruned: {ab_agent.branches_pruned}")
    assert mm_val == ab_val, "Mismatch between Minimax and Alpha-Beta!"

    if ab_agent.cutoffs:
        print("\\nSample Alpha-Beta Cutoff Trace:")
        for line in ab_agent.cutoffs[:5]:
            print("  -", line)


if __name__ == "__main__":
    main()
`;
}

export function generateReadme(): string {
  return `# CSC-202L Artificial Intelligence — Complex Computing Problem
## Competitive Rescue Drone Navigation (Prolog + Python AI Agent)

### Setup Instructions
1. Install **SWI-Prolog** (https://www.swi-prolog.org/Download.html) and verify \`swipl --version\`.
2. Install Python 3.10+ and \`pyswip\`:
   \`\`\`bash
   pip install pyswip
   \`\`\`
3. Place \`rescue_drone.pl\` and \`drone_agent.py\` in the same directory.
4. Run the agent:
   \`\`\`bash
   python drone_agent.py
   \`\`\`

### Manual Verification Queries in SWI-Prolog
\`\`\`prolog
?- [rescue_drone].
?- verify_rules.
?- initial_state(S), available_moves(S, a, Moves).
?- initial_state(S), legal_move(S, a, 2, 2, Dir).       % false (blocked)
?- initial_state(S), legal_move(S, a, 1, 2, Dir).       % true, Dir = right
?- initial_state(S), score_update(S, a, 2, 1, Score).   % Score = 2
?- game_over(state((1,1),(4,4),[(1,1),(4,4)],0,0,a,0,0), Reason). % Reason = turns_exhausted
\`\`\`

### Move Order & Tie-Breaking
Both Minimax and Alpha-Beta strictly evaluate moves in **Up, Right, Down, Left** order and retain the first move when scores tie.
`;
}

export function generateTechnicalReportMarkdown(
  config: GridConfig,
  minimax: SearchResult,
  alphabeta: SearchResult,
  allScenariosSummary: Array<{
    name: string;
    mmMove: string;
    abMove: string;
    utility: number;
    mmNodes: number;
    abNodes: number;
    pruned: number;
  }>,
  teamMembers: TeamMember[]
): string {
  const reduction =
    minimax.nodesVisited > 0
      ? (((minimax.nodesVisited - alphabeta.nodesVisited) / minimax.nodesVisited) * 100).toFixed(1)
      : '0.0';

  const cutoffLines =
    alphabeta.cutoffs.length > 0
      ? alphabeta.cutoffs
          .slice(0, 5)
          .map(
            (c) =>
              `- **Cutoff #${c.id}** (${c.cutoffType === 'beta_cutoff' ? 'Beta Cutoff at MAX' : 'Alpha Cutoff at MIN'}, Depth ${c.depth}): ${c.explanation}`
          )
          .join('\n')
      : '- No cutoffs occurred for this scenario.';

  const scenarioTable = allScenariosSummary
    .map(
      (s) =>
        `| ${s.name} | ${s.abMove} | ${s.utility >= 0 ? `+${s.utility}` : s.utility} | ${s.mmNodes.toLocaleString()} | ${s.abNodes.toLocaleString()} | ${s.pruned.toLocaleString()} |`
    )
    .join('\n');

  const memberTable = teamMembers
    .map((m) => `| ${m.name} | ${m.rollNumber} | ${m.role} | ${m.contribution} |`)
    .join('\n');

  return `# Technical Report: Competitive Rescue Drone Navigation
**University of Engineering and Technology, New Campus, Lahore**
**Department of Computer Science — CSC-202L Artificial Intelligence (CCP)**

## 1. Problem Formulation
- **Grid**: ${config.rows}×${config.cols} (${config.name})
- **Start Positions**: Team A at ${formatCoord(config.startA)}, Team B at ${formatCoord(config.startB)} (both marked visited)
- **Blocked Cells**: ${config.blocked.map(formatCoord).join(', ') || 'None'}
- **Rescue Sites**: ${config.rescueSites.map((s) => `${formatCoord(s)}=${s.value}`).join(', ')}
- **State Tuple**: \`(posA, posB, visited, scoreA, scoreB, currentPlayer, turnsRemaining, consecutivePasses)\`
- **Move Order**: \`Up, Right, Down, Left\` (first move retained on tie)
- **Utility**: \`score(A) - score(B)\` (Team A maximizes, Team B minimizes)
- **Terminal Conditions**: \`turnsRemaining <= 0\` (${config.maxTurns} turns) OR \`consecutivePasses >= 2\`

## 2. Node Count & Search Comparison (All Mandatory Cases)
| Scenario | Optimal First Move | Utility (A−B) | Minimax Nodes | Alpha-Beta Nodes | Branches Pruned |
| :--- | :---: | :---: | :---: | :---: | :---: |
${scenarioTable}

## 3. Active Scenario Verification (${config.name})
- **Minimax**: First Move \`${minimax.bestMove}\` | Predicted Utility \`${minimax.predictedUtility}\` | Nodes Visited \`${minimax.nodesVisited.toLocaleString()}\`
- **Alpha-Beta**: First Move \`${alphabeta.bestMove}\` | Predicted Utility \`${alphabeta.predictedUtility}\` | Nodes Visited \`${alphabeta.nodesVisited.toLocaleString()}\` | Pruned \`${alphabeta.branchesPruned.toLocaleString()}\`
- **Node Reduction**: **${reduction}%** (exact utility match verified: \`${minimax.predictedUtility === alphabeta.predictedUtility}\`)

## 4. Alpha-Beta Cutoff Trace
${cutoffLines}

## 5. Group Member Contributions
| Student Name | Roll Number | Role | Contribution |
| :--- | :--- | :--- | :--- |
${memberTable}
`;
}

export function triggerTextDownload(filename: string, content: string, mime = 'text/plain;charset=utf-8') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
