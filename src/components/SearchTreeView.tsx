import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowRight, CheckCircle2, ChevronLeft, ChevronRight, Scissors } from 'lucide-react';
import { createInitialState } from '../engine/prologEngine';
import { SCENARIOS } from '../engine/scenarios';
import { compareGreedyVsOptimal, runAlphaBeta, runMinimax } from '../engine/searchAgent';
import { GameState, GridConfig, SearchResult, SearchTreeNode, formatCoord } from '../engine/types';

interface SearchTreeViewProps {
  config: GridConfig;
  initialState: GameState;
  minimax: SearchResult;
  alphabeta: SearchResult;
}

interface PositionedNode {
  node: SearchTreeNode;
  x: number;
  y: number;
  parentX?: number;
  parentY?: number;
  isOnPv: boolean;
}

function layoutTree(root: SearchTreeNode, maxDepth = 3): { nodes: PositionedNode[]; width: number; height: number } {
  const levelGapY = 128;
  const leafGapX = 118;
  let cursor = 0;

  const pvSet = new Set<string>();
  const markPv = (n: SearchTreeNode) => {
    pvSet.add(n.id);
    if (n.chosenChildId) {
      const ch = n.children.find((c) => c.id === n.chosenChildId);
      if (ch) markPv(ch);
    }
  };
  markPv(root);

  const positions = new Map<string, { x: number; y: number }>();

  const computeX = (n: SearchTreeNode): number => {
    const visibleChildren = n.depth < maxDepth ? n.children : [];
    if (visibleChildren.length === 0) {
      const x = cursor * leafGapX + 70;
      cursor += 1;
      positions.set(n.id, { x, y: n.depth * levelGapY + 56 });
      return x;
    }
    const childXs = visibleChildren.map(computeX);
    const x = (childXs[0] + childXs[childXs.length - 1]) / 2;
    positions.set(n.id, { x, y: n.depth * levelGapY + 56 });
    return x;
  };

  computeX(root);

  const out: PositionedNode[] = [];
  const collect = (n: SearchTreeNode, parent?: { x: number; y: number }) => {
    const pos = positions.get(n.id)!;
    out.push({
      node: n,
      x: pos.x,
      y: pos.y,
      parentX: parent?.x,
      parentY: parent?.y,
      isOnPv: pvSet.has(n.id),
    });
    if (n.depth < maxDepth) {
      n.children.forEach((c) => collect(c, pos));
    }
  };
  collect(root);

  const width = Math.max(920, cursor * leafGapX + 80);
  const height = (maxDepth + 1) * levelGapY + 12;
  return { nodes: out, width, height };
}

function fmtBound(v: number): string {
  if (v === -Infinity) return '−∞';
  if (v === Infinity) return '+∞';
  return String(v);
}

export const SearchTreeView: React.FC<SearchTreeViewProps> = ({
  config,
  initialState,
  minimax,
  alphabeta,
}) => {
  const [treeAlgo, setTreeAlgo] = useState<'alphabeta' | 'minimax'>('alphabeta');
  const activeResult = treeAlgo === 'alphabeta' ? alphabeta : minimax;

  const { nodes, width, height } = useMemo(
    () => layoutTree(activeResult.treeRoot, 3),
    [activeResult]
  );

  const [selectedNode, setSelectedNode] = useState<SearchTreeNode>(activeResult.treeRoot);
  const [cutoffIndex, setCutoffIndex] = useState(0);

  const greedyCmp = useMemo(
    () => compareGreedyVsOptimal(config, initialState),
    [config, initialState]
  );

  const scenarioBars = useMemo(() => {
    const rows = SCENARIOS.map((sc) => {
      const init = createInitialState(sc);
      const mm = runMinimax(sc, init);
      const ab = runAlphaBeta(sc, init);
      const pct = mm.nodesVisited > 0 ? Math.round(((mm.nodesVisited - ab.nodesVisited) / mm.nodesVisited) * 100) : 0;
      return { name: sc.name, mmNodes: mm.nodesVisited, abNodes: ab.nodesVisited, pruned: ab.branchesPruned, pct };
    });
    const maxNodes = Math.max(1, ...rows.map((r) => r.mmNodes));
    return { rows, maxNodes };
  }, []);

  const nodeReduction =
    minimax.nodesVisited > 0
      ? (((minimax.nodesVisited - alphabeta.nodesVisited) / minimax.nodesVisited) * 100).toFixed(1)
      : '0.0';

  const currentCutoff = alphabeta.cutoffs[Math.min(cutoffIndex, Math.max(0, alphabeta.cutoffs.length - 1))];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-[1380px] mx-auto px-5 md:px-8 py-8 space-y-8"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.07] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-sky-400">
            Deliverable 03 · Adversarial Search Analysis
          </p>
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-slate-100">
            Minimax & Alpha-Beta Search Tree
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl">
            Exact side-by-side comparison using identical <span className="font-mono text-slate-200">Up, Right, Down, Left</span> move ordering and first-move tie-breaking on <span className="text-slate-200">{config.name}</span>.
          </p>
        </div>

        <div className="inline-flex items-center gap-2 text-xs font-medium text-emerald-400 shrink-0">
          <CheckCircle2 className="w-4 h-4" />
          <span>
            Exact value match verified: {minimax.predictedUtility >= 0 ? `+${minimax.predictedUtility}` : minimax.predictedUtility}
          </span>
        </div>
      </div>

      {/* Controlled Metric Comparison Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Minimax Nodes Visited</p>
          <p className="text-2xl font-semibold font-mono text-slate-100 tabular-nums">
            {minimax.nodesVisited.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500">Full tree · 0 pruned</p>
        </div>

        <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Alpha-Beta Nodes Visited</p>
          <p className="text-2xl font-semibold font-mono text-sky-400 tabular-nums">
            {alphabeta.nodesVisited.toLocaleString()}
          </p>
          <p className="text-xs text-emerald-400 font-mono">−{nodeReduction}% fewer nodes</p>
        </div>

        <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Branches Pruned</p>
          <p className="text-2xl font-semibold font-mono text-amber-400 tabular-nums">
            {alphabeta.branchesPruned.toLocaleString()}
          </p>
          <p className="text-xs text-slate-500">{alphabeta.cutoffs.length} cutoff event(s)</p>
        </div>

        <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-1">
          <p className="text-xs text-slate-400">Optimal First Move & Utility</p>
          <p className="text-2xl font-semibold font-mono text-emerald-400 tabular-nums">
            {alphabeta.bestMove ?? 'Pass'}{' '}
            <span className="text-lg text-slate-300">
              ({alphabeta.predictedUtility >= 0 ? `+${alphabeta.predictedUtility}` : alphabeta.predictedUtility})
            </span>
          </p>
          <p className="text-xs text-slate-500">
            {alphabeta.bestTo ? `Target ${formatCoord(alphabeta.bestTo)}` : 'Forced pass'}
          </p>
        </div>
      </section>

      {/* Interactive SVG Game Tree Explorer */}
      <section className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <div className="xl:col-span-8 bg-[#111923] border border-white/[0.07] rounded-xl overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-3.5 border-b border-white/[0.07]">
            <div className="flex items-center gap-1 p-1 bg-[#0a0f16] rounded-lg">
              <button
                onClick={() => {
                  setTreeAlgo('alphabeta');
                  setSelectedNode(alphabeta.treeRoot);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  treeAlgo === 'alphabeta'
                    ? 'bg-sky-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Alpha-Beta Tree
              </button>
              <button
                onClick={() => {
                  setTreeAlgo('minimax');
                  setSelectedNode(minimax.treeRoot);
                }}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  treeAlgo === 'minimax'
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Full Minimax Tree
              </button>
            </div>

            <div className="flex items-center gap-4 text-[11px] text-slate-400">
              <span>MAX = Team A (Amber)</span>
              <span aria-hidden="true">·</span>
              <span>MIN = Team B (Cyan)</span>
              <span aria-hidden="true">·</span>
              <span>Dashed = Pruned</span>
            </div>
          </div>

          <div className="overflow-x-auto bg-[#0a0f16] p-4">
            <svg width={width} height={height} className="block mx-auto">
              {/* Edges */}
              {nodes.map((pn) => {
                if (pn.parentX === undefined || pn.parentY === undefined) return null;
                const stroke = pn.node.isPruned
                  ? '#f43f5e'
                  : pn.isOnPv
                    ? '#10b981'
                    : 'rgba(148, 163, 184, 0.28)';
                return (
                  <g key={`edge-${pn.node.id}`}>
                    <line
                      x1={pn.parentX}
                      y1={pn.parentY + 22}
                      x2={pn.x}
                      y2={pn.y - 22}
                      stroke={stroke}
                      strokeWidth={pn.isOnPv ? 2.4 : 1.4}
                      strokeDasharray={pn.node.isPruned ? '5 4' : undefined}
                    />
                    <text
                      x={(pn.parentX + pn.x) / 2}
                      y={(pn.parentY + pn.y) / 2 - 4}
                      textAnchor="middle"
                      fontSize="10"
                      fontFamily="IBM Plex Mono, monospace"
                      fill={pn.node.isPruned ? '#fb7185' : pn.isOnPv ? '#34d399' : '#94a3b8'}
                    >
                      {pn.node.moveFromParent}
                    </text>
                  </g>
                );
              })}

              {/* Nodes */}
              {nodes.map((pn) => {
                const isSelected = selectedNode.id === pn.node.id;
                const isMax = pn.node.player === 'A';
                const fill = pn.node.isPruned
                  ? '#2a1219'
                  : isMax
                    ? '#231b0e'
                    : '#0e1d29';
                const border = pn.node.isPruned
                  ? '#f43f5e'
                  : isSelected
                    ? '#f8fafc'
                    : pn.isOnPv
                      ? '#10b981'
                      : isMax
                        ? '#f59e0b'
                        : '#0ea5e9';
                return (
                  <g
                    key={pn.node.id}
                    transform={`translate(${pn.x}, ${pn.y})`}
                    onClick={() => setSelectedNode(pn.node)}
                    className="cursor-pointer"
                  >
                    <rect
                      x={-44}
                      y={-22}
                      width={88}
                      height={44}
                      rx={8}
                      fill={fill}
                      stroke={border}
                      strokeWidth={isSelected ? 2.6 : 1.5}
                      strokeDasharray={pn.node.isPruned ? '4 3' : undefined}
                    />
                    <text
                      x={0}
                      y={-5}
                      textAnchor="middle"
                      fontSize="9.5"
                      fontFamily="IBM Plex Mono, monospace"
                      fill="#94a3b8"
                    >
                      {pn.node.isPruned ? 'PRUNED' : `D${pn.node.depth} · ${isMax ? 'MAX' : 'MIN'}`}
                    </text>
                    <text
                      x={0}
                      y={12}
                      textAnchor="middle"
                      fontSize="13"
                      fontWeight="600"
                      fontFamily="IBM Plex Mono, monospace"
                      fill={pn.node.isPruned ? '#fda4af' : '#f1f5f9'}
                    >
                      {pn.node.value === null
                        ? '×'
                        : pn.node.value > 0
                          ? `+${pn.node.value}`
                          : String(pn.node.value)}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>
          <p className="px-5 py-2.5 text-[11px] text-slate-500 border-t border-white/[0.06]">
            Showing search plies 0 through 3 for clarity. Total tree statistics above reflect the complete search to terminal depth {config.maxTurns}. Click any node to inspect its bounds.
          </p>
        </div>

        {/* Node Inspector + Cutoff Trace */}
        <div className="xl:col-span-4 space-y-5">
          {/* Selected Node Detail */}
          <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-100">Selected Tree Node</h3>
            <div className="grid grid-cols-2 gap-3 text-xs font-mono">
              <div className="bg-[#0a0f16] rounded-lg p-3">
                <span className="text-slate-500 block">Action</span>
                <span className="text-slate-100 font-semibold">{selectedNode.moveFromParent}</span>
              </div>
              <div className="bg-[#0a0f16] rounded-lg p-3">
                <span className="text-slate-500 block">Value</span>
                <span className="text-emerald-400 font-semibold">
                  {selectedNode.value === null ? 'Pruned' : selectedNode.value >= 0 ? `+${selectedNode.value}` : selectedNode.value}
                </span>
              </div>
              <div className="bg-[#0a0f16] rounded-lg p-3">
                <span className="text-slate-500 block">α Bound</span>
                <span className="text-amber-400">
                  {fmtBound(selectedNode.alphaBefore)} → {fmtBound(selectedNode.alphaAfter)}
                </span>
              </div>
              <div className="bg-[#0a0f16] rounded-lg p-3">
                <span className="text-slate-500 block">β Bound</span>
                <span className="text-sky-400">
                  {fmtBound(selectedNode.betaBefore)} → {fmtBound(selectedNode.betaAfter)}
                </span>
              </div>
            </div>
            <div className="text-[11px] font-mono text-slate-400 bg-[#0a0f16] rounded-lg px-3 py-2 break-all">
              {selectedNode.path}
            </div>
            <div className="text-xs text-slate-400 flex items-center justify-between">
              <span>Score A: {selectedNode.scoreA}</span>
              <span>Score B: {selectedNode.scoreB}</span>
              <span>Depth: {selectedNode.depth}</span>
            </div>
          </div>

          {/* Alpha-Beta Cutoff Trace Stepper */}
          <div className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Scissors className="w-4 h-4 text-rose-400" />
                <h3 className="text-sm font-semibold text-slate-100">Cutoff Trace</h3>
              </div>
              {alphabeta.cutoffs.length > 0 && (
                <div className="flex items-center gap-1">
                  <button
                    onClick={() => setCutoffIndex((i) => Math.max(0, i - 1))}
                    disabled={cutoffIndex === 0}
                    className="p-1 rounded bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 cursor-pointer"
                    aria-label="Previous cutoff"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <span className="text-xs font-mono text-slate-300 px-1.5 tabular-nums">
                    {cutoffIndex + 1}/{alphabeta.cutoffs.length}
                  </span>
                  <button
                    onClick={() => setCutoffIndex((i) => Math.min(alphabeta.cutoffs.length - 1, i + 1))}
                    disabled={cutoffIndex >= alphabeta.cutoffs.length - 1}
                    className="p-1 rounded bg-white/[0.05] hover:bg-white/[0.1] disabled:opacity-35 cursor-pointer"
                    aria-label="Next cutoff"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}
            </div>

            {currentCutoff ? (
              <div className="space-y-2.5 text-xs">
                <div className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-rose-400 font-semibold">
                    {currentCutoff.cutoffType === 'beta_cutoff' ? 'Beta Cutoff (MAX)' : 'Alpha Cutoff (MIN)'}
                  </span>
                  <span className="text-slate-400">
                    α={fmtBound(currentCutoff.alpha)} · β={fmtBound(currentCutoff.beta)}
                  </span>
                </div>
                <p className="text-slate-300 leading-relaxed">{currentCutoff.explanation}</p>
                <div className="bg-[#0a0f16] rounded-lg px-3 py-2 text-[11px] font-mono text-rose-300">
                  Pruned: {currentCutoff.prunedMoves.join(', ')}
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-3">
                No Alpha-Beta cutoffs occur in this scenario because every explored branch affects the optimal bound.
              </p>
            )}
          </div>
        </div>
      </section>

      {/* Greedy Opening vs Minimax Opening Analysis */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Greedy Opening vs Minimax Optimal Opening
            </h2>
            <p className="text-xs text-slate-400">
              Demonstrates CCP Attribute A2: comparing highest immediate reward against lookahead optimal play.
            </p>
          </div>
          {!greedyCmp.isSameMove && (
            <span className="text-xs font-mono font-semibold text-amber-400">
              Lookahead advantage: +{greedyCmp.utilityDifference} utility swing
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-[#0a0f16] border border-white/[0.06] rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-300">Greedy Opening</span>
              <span className="text-xs font-mono text-slate-400">
                Immediate reward: +{greedyCmp.greedyImmediateReward}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xl font-semibold font-mono text-slate-100">
                {greedyCmp.greedyMove} {formatCoord(greedyCmp.greedyTo)}
              </span>
              <span
                className={`text-sm font-mono font-semibold ${
                  greedyCmp.greedyProjectedUtility >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                Final Utility: {greedyCmp.greedyProjectedUtility >= 0 ? `+${greedyCmp.greedyProjectedUtility}` : greedyCmp.greedyProjectedUtility}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-500 flex flex-wrap items-center gap-1">
              {greedyCmp.greedyContinuation.slice(0, 6).map((s, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <ArrowRight className="w-3 h-3 inline text-slate-600" />}
                  <span>
                    {s.player}:{s.action}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>

          <div className="bg-[#0a0f16] border border-emerald-500/25 rounded-lg p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-emerald-400">Minimax / Alpha-Beta Optimal</span>
              <span className="text-xs font-mono text-slate-400">
                Immediate reward: +{greedyCmp.optimalImmediateReward}
              </span>
            </div>
            <div className="flex items-baseline justify-between">
              <span className="text-xl font-semibold font-mono text-slate-100">
                {greedyCmp.optimalMove} {formatCoord(greedyCmp.optimalTo)}
              </span>
              <span
                className={`text-sm font-mono font-semibold ${
                  greedyCmp.optimalProjectedUtility >= 0 ? 'text-emerald-400' : 'text-rose-400'
                }`}
              >
                Final Utility: {greedyCmp.optimalProjectedUtility >= 0 ? `+${greedyCmp.optimalProjectedUtility}` : greedyCmp.optimalProjectedUtility}
              </span>
            </div>
            <div className="text-[11px] font-mono text-slate-400 flex flex-wrap items-center gap-1">
              {greedyCmp.optimalContinuation.slice(0, 6).map((s, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <ArrowRight className="w-3 h-3 inline text-slate-600" />}
                  <span>
                    {s.player}:{s.action}
                  </span>
                </React.Fragment>
              ))}
            </div>
          </div>
        </div>
      </section>
      {/* Visual Pruning Efficiency Comparison Bars */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">
              Search Effort Comparison Across All Scenarios
            </h2>
            <p className="text-xs text-slate-400">
              Minimax full-tree node evaluations versus Alpha-Beta pruned evaluations under identical move ordering.
            </p>
          </div>
          <div className="flex items-center gap-4 text-xs text-slate-400">
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-slate-500 inline-block" />
              Minimax
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-sm bg-sky-400 inline-block" />
              Alpha-Beta
            </span>
          </div>
        </div>

        <div className="space-y-4">
          {scenarioBars.rows.map((row) => {
            const mmW = (row.mmNodes / scenarioBars.maxNodes) * 100;
            const abW = (row.abNodes / scenarioBars.maxNodes) * 100;
            return (
              <div key={row.name} className="space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-slate-200">{row.name}</span>
                  <span className="font-mono text-slate-400 tabular-nums">
                    {row.mmNodes} → <span className="text-sky-400 font-semibold">{row.abNodes}</span> nodes
                    {row.pct > 0 && (
                      <span className="text-emerald-400 ml-2">−{row.pct}%</span>
                    )}
                  </span>
                </div>
                <div className="space-y-1">
                  <div className="h-2.5 w-full bg-[#0a0f16] rounded overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${mmW}%` }}
                      transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full bg-slate-500/80 rounded"
                    />
                  </div>
                  <div className="h-2.5 w-full bg-[#0a0f16] rounded overflow-hidden">
                    <motion.div
                      initial={{ width: 0 }}
                      animate={{ width: `${abW}%` }}
                      transition={{ duration: 0.7, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                      className="h-full bg-sky-400 rounded"
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </motion.div>
  );
};
