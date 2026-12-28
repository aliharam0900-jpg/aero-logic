import { PrologKnowledgeBase } from './prologEngine';
import {
  Coord,
  CutoffEvent,
  Direction,
  GameState,
  GridConfig,
  SearchResult,
  SearchTreeNode,
  formatCoord,
} from './types';

const TREE_CAPTURE_MAX_DEPTH = 3;
const MAX_STORED_CUTOFFS = 40;

export function runMinimax(config: GridConfig, initialState: GameState): SearchResult {
  const kb = new PrologKnowledgeBase(config);
  let nodesVisited = 0;
  let leafEvaluations = 0;
  let nodeCounter = 0;

  const t0 = performance.now();

  const search = (
    state: GameState,
    depth: number,
    moveFromParent: Direction | 'Pass' | 'Root',
    toCoord: Coord,
    reward: number,
    path: string
  ): {
    value: number;
    pv: SearchResult['principalVariation'];
    node: SearchTreeNode | null;
  } => {
    nodesVisited += 1;
    const nodeId = `mm-${++nodeCounter}`;
    const go = kb.checkGameOver(state);
    const shouldCapture = depth <= TREE_CAPTURE_MAX_DEPTH;

    if (go.isOver) {
      leafEvaluations += 1;
      const util = kb.terminalUtility(state);
      return {
        value: util,
        pv: [],
        node: shouldCapture
          ? {
              id: nodeId,
              depth,
              player: state.currentPlayer,
              moveFromParent,
              toCoord,
              reward,
              scoreA: state.scoreA,
              scoreB: state.scoreB,
              value: util,
              alphaBefore: -Infinity,
              betaBefore: Infinity,
              alphaAfter: -Infinity,
              betaAfter: Infinity,
              isTerminal: true,
              isPruned: false,
              prunedSiblings: [],
              children: [],
              path,
            }
          : null,
      };
    }

    const player = state.currentPlayer;
    const isMax = player === 'A';
    const legalMoves = kb.availableMoves(state, player);

    const actions: Array<{ action: Direction | 'Pass'; to: Coord; reward: number }> =
      legalMoves.length > 0
        ? legalMoves.map((m) => ({ action: m.dir, to: m.to, reward: m.reward }))
        : [{ action: 'Pass', to: kb.playerPos(state, player), reward: 0 }];

    let bestValue = isMax ? -Infinity : Infinity;
    let bestPv: SearchResult['principalVariation'] = [];
    let chosenChildId: string | undefined;
    const children: SearchTreeNode[] = [];

    for (const act of actions) {
      const nextState = kb.applyAction(state, act.action);
      const stepLabel = `${player}:${act.action}${act.action === 'Pass' ? '' : formatCoord(act.to)}`;
      const childRes = search(
        nextState,
        depth + 1,
        act.action,
        act.to,
        act.reward,
        path ? `${path} → ${stepLabel}` : stepLabel
      );

      if (shouldCapture && childRes.node) {
        children.push(childRes.node);
      }

      // Strict > / < retains the FIRST move in Up, Right, Down, Left order on a tie
      const isBetter = isMax ? childRes.value > bestValue : childRes.value < bestValue;
      if (isBetter) {
        bestValue = childRes.value;
        bestPv = [
          {
            player,
            action: act.action,
            to: act.to,
            reward: act.reward,
            scoreA: nextState.scoreA,
            scoreB: nextState.scoreB,
          },
          ...childRes.pv,
        ];
        chosenChildId = childRes.node?.id;
      }
    }

    return {
      value: bestValue,
      pv: bestPv,
      node: shouldCapture
        ? {
            id: nodeId,
            depth,
            player,
            moveFromParent,
            toCoord,
            reward,
            scoreA: state.scoreA,
            scoreB: state.scoreB,
            value: bestValue,
            alphaBefore: -Infinity,
            betaBefore: Infinity,
            alphaAfter: -Infinity,
            betaAfter: Infinity,
            isTerminal: false,
            isPruned: false,
            prunedSiblings: [],
            chosenChildId,
            children,
            path,
          }
        : null,
    };
  };

  const rootPlayer = initialState.currentPlayer;

  const rootResult = search(
    initialState,
    0,
    'Root',
    kb.playerPos(initialState, rootPlayer),
    0,
    'Root'
  );

  const executionMs = performance.now() - t0;
  const bestStep = rootResult.pv[0] ?? null;

  const moveEvaluations =
    rootResult.node?.children.map((ch, idx) => ({
      action: ch.moveFromParent as Direction | 'Pass',
      to: ch.toCoord,
      reward: ch.reward,
      value: ch.value ?? rootResult.value,
      isBest: bestStep ? ch.moveFromParent === bestStep.action : idx === 0,
    })) ?? [];

  const fallbackRoot: SearchTreeNode = rootResult.node ?? {
    id: 'mm-root',
    depth: 0,
    player: rootPlayer,
    moveFromParent: 'Root',
    toCoord: kb.playerPos(initialState, rootPlayer),
    reward: 0,
    scoreA: initialState.scoreA,
    scoreB: initialState.scoreB,
    value: rootResult.value,
    alphaBefore: -Infinity,
    betaBefore: Infinity,
    alphaAfter: -Infinity,
    betaAfter: Infinity,
    isTerminal: true,
    isPruned: false,
    prunedSiblings: [],
    children: [],
    path: 'Root',
  };

  return {
    algorithm: 'minimax',
    bestMove: bestStep?.action ?? null,
    bestTo: bestStep?.to ?? null,
    predictedUtility: rootResult.value,
    nodesVisited,
    branchesPruned: 0,
    leafEvaluations,
    executionMs,
    principalVariation: rootResult.pv,
    moveEvaluations,
    treeRoot: fallbackRoot,
    cutoffs: [],
  };
}

export function runAlphaBeta(config: GridConfig, initialState: GameState): SearchResult {
  const kb = new PrologKnowledgeBase(config);
  let nodesVisited = 0;
  let branchesPruned = 0;
  let leafEvaluations = 0;
  let nodeCounter = 0;
  const cutoffs: CutoffEvent[] = [];

  const t0 = performance.now();

  const search = (
    state: GameState,
    depth: number,
    alpha: number,
    beta: number,
    moveFromParent: Direction | 'Pass' | 'Root',
    toCoord: Coord,
    reward: number,
    path: string
  ): {
    value: number;
    pv: SearchResult['principalVariation'];
    node: SearchTreeNode | null;
  } => {
    nodesVisited += 1;
    const nodeId = `ab-${++nodeCounter}`;
    const alphaBefore = alpha;
    const betaBefore = beta;
    const go = kb.checkGameOver(state);
    const shouldCapture = depth <= TREE_CAPTURE_MAX_DEPTH;

    if (go.isOver) {
      leafEvaluations += 1;
      const util = kb.terminalUtility(state);
      return {
        value: util,
        pv: [],
        node: shouldCapture
          ? {
              id: nodeId,
              depth,
              player: state.currentPlayer,
              moveFromParent,
              toCoord,
              reward,
              scoreA: state.scoreA,
              scoreB: state.scoreB,
              value: util,
              alphaBefore,
              betaBefore,
              alphaAfter: alpha,
              betaAfter: beta,
              isTerminal: true,
              isPruned: false,
              prunedSiblings: [],
              children: [],
              path,
            }
          : null,
      };
    }

    const player = state.currentPlayer;
    const isMax = player === 'A';
    const legalMoves = kb.availableMoves(state, player);

    const actions: Array<{ action: Direction | 'Pass'; to: Coord; reward: number }> =
      legalMoves.length > 0
        ? legalMoves.map((m) => ({ action: m.dir, to: m.to, reward: m.reward }))
        : [{ action: 'Pass', to: kb.playerPos(state, player), reward: 0 }];

    let bestValue = isMax ? -Infinity : Infinity;
    let bestPv: SearchResult['principalVariation'] = [];
    let chosenChildId: string | undefined;
    let cutoffType: 'beta_cutoff' | 'alpha_cutoff' | undefined;
    const children: SearchTreeNode[] = [];
    const prunedSiblings: string[] = [];

    for (let i = 0; i < actions.length; i++) {
      const act = actions[i];
      const nextState = kb.applyAction(state, act.action);
      const stepLabel = `${player}:${act.action}${act.action === 'Pass' ? '' : formatCoord(act.to)}`;
      const childPath = path ? `${path} → ${stepLabel}` : stepLabel;

      const childRes = search(
        nextState,
        depth + 1,
        alpha,
        beta,
        act.action,
        act.to,
        act.reward,
        childPath
      );

      if (shouldCapture && childRes.node) {
        children.push(childRes.node);
      }

      const isBetter = isMax ? childRes.value > bestValue : childRes.value < bestValue;
      if (isBetter) {
        bestValue = childRes.value;
        bestPv = [
          {
            player,
            action: act.action,
            to: act.to,
            reward: act.reward,
            scoreA: nextState.scoreA,
            scoreB: nextState.scoreB,
          },
          ...childRes.pv,
        ];
        chosenChildId = childRes.node?.id;
      }

      if (isMax) {
        if (bestValue > alpha) alpha = bestValue;
        if (alpha >= beta) {
          const remaining = actions.slice(i + 1);
          if (remaining.length > 0) {
            cutoffType = 'beta_cutoff';
            branchesPruned += remaining.length;
            const prunedNames = remaining.map(
              (r) => `${r.action}${r.action === 'Pass' ? '' : formatCoord(r.to)}`
            );
            prunedSiblings.push(...prunedNames);

            if (shouldCapture) {
              for (const rem of remaining) {
                children.push({
                  id: `ab-pruned-${++nodeCounter}`,
                  depth: depth + 1,
                  player: nextState.currentPlayer,
                  moveFromParent: rem.action,
                  toCoord: rem.to,
                  reward: rem.reward,
                  scoreA: state.scoreA,
                  scoreB: state.scoreB,
                  value: null,
                  alphaBefore: alpha,
                  betaBefore: beta,
                  alphaAfter: alpha,
                  betaAfter: beta,
                  isTerminal: false,
                  isPruned: true,
                  prunedSiblings: [],
                  children: [],
                  path: `${path} → ${player}:${rem.action} (pruned)`,
                });
              }
            }

            if (cutoffs.length < MAX_STORED_CUTOFFS) {
              cutoffs.push({
                id: cutoffs.length + 1,
                depth,
                player,
                cutoffType: 'beta_cutoff',
                alpha,
                beta,
                triggerMove: stepLabel,
                triggerValue: bestValue,
                prunedMoves: prunedNames,
                path,
                explanation: `At MAX node (Team A), α (${alpha}) ≥ β (${beta}) after evaluating ${stepLabel} = ${bestValue}. Team B already has a better option (≤ ${beta}) earlier in the tree, so remaining branch(es) [${prunedNames.join(', ')}] cannot affect optimal play.`,
              });
            }
          }
          break;
        }
      } else {
        if (bestValue < beta) beta = bestValue;
        if (beta <= alpha) {
          const remaining = actions.slice(i + 1);
          if (remaining.length > 0) {
            cutoffType = 'alpha_cutoff';
            branchesPruned += remaining.length;
            const prunedNames = remaining.map(
              (r) => `${r.action}${r.action === 'Pass' ? '' : formatCoord(r.to)}`
            );
            prunedSiblings.push(...prunedNames);

            if (shouldCapture) {
              for (const rem of remaining) {
                children.push({
                  id: `ab-pruned-${++nodeCounter}`,
                  depth: depth + 1,
                  player: nextState.currentPlayer,
                  moveFromParent: rem.action,
                  toCoord: rem.to,
                  reward: rem.reward,
                  scoreA: state.scoreA,
                  scoreB: state.scoreB,
                  value: null,
                  alphaBefore: alpha,
                  betaBefore: beta,
                  alphaAfter: alpha,
                  betaAfter: beta,
                  isTerminal: false,
                  isPruned: true,
                  prunedSiblings: [],
                  children: [],
                  path: `${path} → ${player}:${rem.action} (pruned)`,
                });
              }
            }

            if (cutoffs.length < MAX_STORED_CUTOFFS) {
              cutoffs.push({
                id: cutoffs.length + 1,
                depth,
                player,
                cutoffType: 'alpha_cutoff',
                alpha,
                beta,
                triggerMove: stepLabel,
                triggerValue: bestValue,
                prunedMoves: prunedNames,
                path,
                explanation: `At MIN node (Team B), β (${beta}) ≤ α (${alpha}) after evaluating ${stepLabel} = ${bestValue}. Team A already guarantees at least ${alpha} earlier in the tree, so remaining branch(es) [${prunedNames.join(', ')}] are pruned.`,
              });
            }
          }
          break;
        }
      }
    }

    return {
      value: bestValue,
      pv: bestPv,
      node: shouldCapture
        ? {
            id: nodeId,
            depth,
            player,
            moveFromParent,
            toCoord,
            reward,
            scoreA: state.scoreA,
            scoreB: state.scoreB,
            value: bestValue,
            alphaBefore,
            betaBefore,
            alphaAfter: alpha,
            betaAfter: beta,
            isTerminal: false,
            isPruned: false,
            prunedSiblings,
            chosenChildId,
            children,
            path,
            cutoffType,
          }
        : null,
    };
  };

  const rootPlayer = initialState.currentPlayer;

  const rootResult = search(
    initialState,
    0,
    -Infinity,
    Infinity,
    'Root',
    kb.playerPos(initialState, rootPlayer),
    0,
    'Root'
  );

  const executionMs = performance.now() - t0;
  const bestStep = rootResult.pv[0] ?? null;

  const moveEvaluations =
    rootResult.node?.children
      .filter((ch) => !ch.isPruned)
      .map((ch, idx) => ({
        action: ch.moveFromParent as Direction | 'Pass',
        to: ch.toCoord,
        reward: ch.reward,
        value: ch.value ?? rootResult.value,
        isBest: bestStep ? ch.moveFromParent === bestStep.action : idx === 0,
      })) ?? [];

  const fallbackRoot: SearchTreeNode = rootResult.node ?? {
    id: 'ab-root',
    depth: 0,
    player: rootPlayer,
    moveFromParent: 'Root',
    toCoord: kb.playerPos(initialState, rootPlayer),
    reward: 0,
    scoreA: initialState.scoreA,
    scoreB: initialState.scoreB,
    value: rootResult.value,
    alphaBefore: -Infinity,
    betaBefore: Infinity,
    alphaAfter: rootResult.value,
    betaAfter: Infinity,
    isTerminal: true,
    isPruned: false,
    prunedSiblings: [],
    children: [],
    path: 'Root',
  };

  return {
    algorithm: 'alphabeta',
    bestMove: bestStep?.action ?? null,
    bestTo: bestStep?.to ?? null,
    predictedUtility: rootResult.value,
    nodesVisited,
    branchesPruned,
    leafEvaluations,
    executionMs,
    principalVariation: rootResult.pv,
    moveEvaluations,
    treeRoot: fallbackRoot,
    cutoffs,
  };
}

/**
 * Selects the move with highest immediate reward (retaining first move in Up, Right, Down, Left order on a tie).
 */
export function getGreedyMove(
  config: GridConfig,
  state: GameState
): { action: Direction | 'Pass'; to: Coord; reward: number } {
  const kb = new PrologKnowledgeBase(config);
  const player = state.currentPlayer;
  const moves = kb.availableMoves(state, player);
  if (moves.length === 0) {
    return { action: 'Pass', to: kb.playerPos(state, player), reward: 0 };
  }
  let best = moves[0];
  for (let i = 1; i < moves.length; i++) {
    if (moves[i].reward > best.reward) {
      best = moves[i];
    }
  }
  return { action: best.dir, to: best.to, reward: best.reward };
}

/**
 * Compares what happens if Team A plays a greedy opening vs the Minimax/Alpha-Beta optimal opening,
 * assuming Team B responds optimally using Alpha-Beta afterwards.
 */
export function compareGreedyVsOptimal(config: GridConfig, initialState: GameState) {
  const kb = new PrologKnowledgeBase(config);
  const optimalRes = runAlphaBeta(config, initialState);
  if (kb.checkGameOver(initialState).isOver) {
    const pos = kb.playerPos(initialState, initialState.currentPlayer);
    return {
      greedyMove: 'Pass' as const,
      greedyTo: pos,
      greedyImmediateReward: 0,
      greedyProjectedUtility: optimalRes.predictedUtility,
      optimalMove: 'Pass' as const,
      optimalTo: pos,
      optimalImmediateReward: 0,
      optimalProjectedUtility: optimalRes.predictedUtility,
      utilityDifference: 0,
      isSameMove: true,
      greedyContinuation: [],
      optimalContinuation: [],
    };
  }
  const greedyOpening = getGreedyMove(config, initialState);

  const afterGreedyState = kb.applyAction(initialState, greedyOpening.action);
  const afterGreedyOptimal = runAlphaBeta(config, afterGreedyState);

  const isSameMove = greedyOpening.action === optimalRes.bestMove;

  return {
    greedyMove: greedyOpening.action,
    greedyTo: greedyOpening.to,
    greedyImmediateReward: greedyOpening.reward,
    greedyProjectedUtility: afterGreedyOptimal.predictedUtility,
    optimalMove: optimalRes.bestMove ?? 'Pass',
    optimalTo: optimalRes.bestTo ?? kb.playerPos(initialState, initialState.currentPlayer),
    optimalImmediateReward: optimalRes.principalVariation[0]?.reward ?? 0,
    optimalProjectedUtility: optimalRes.predictedUtility,
    utilityDifference: optimalRes.predictedUtility - afterGreedyOptimal.predictedUtility,
    isSameMove,
    greedyContinuation: [
      {
        player: initialState.currentPlayer,
        action: greedyOpening.action,
        to: greedyOpening.to,
        reward: greedyOpening.reward,
        scoreA: afterGreedyState.scoreA,
        scoreB: afterGreedyState.scoreB,
      },
      ...afterGreedyOptimal.principalVariation,
    ],
    optimalContinuation: optimalRes.principalVariation,
  };
}
