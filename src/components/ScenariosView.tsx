import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ArrowUpRight, RotateCcw } from 'lucide-react';
import { createInitialState } from '../engine/prologEngine';
import { SCENARIOS } from '../engine/scenarios';
import { runAlphaBeta, runMinimax } from '../engine/searchAgent';
import { Coord, GridConfig, coordKey, formatCoord } from '../engine/types';

interface ScenariosViewProps {
  activeConfig: GridConfig;
  onSelectScenario: (config: GridConfig) => void;
}

type PaintTool = 'blocked' | 'open' | 'r2' | 'r3' | 'r4' | 'r5' | 'startA' | 'startB';

export const ScenariosView: React.FC<ScenariosViewProps> = ({
  activeConfig,
  onSelectScenario,
}) => {
  const benchmarks = useMemo(
    () =>
      SCENARIOS.map((sc) => {
        const init = createInitialState(sc);
        const mm = runMinimax(sc, init);
        const ab = runAlphaBeta(sc, init);
        const reduction =
          mm.nodesVisited > 0
            ? (((mm.nodesVisited - ab.nodesVisited) / mm.nodesVisited) * 100).toFixed(1)
            : '0.0';
        return { scenario: sc, mm, ab, reduction };
      }),
    []
  );

  // Custom Sandbox Editor state
  const [customConfig, setCustomConfig] = useState<GridConfig>(() => ({
    ...SCENARIOS[0],
    id: 'custom',
    name: 'Custom Grid Scenario',
    description: 'User-configured 4×4 disaster scenario with live Minimax & Alpha-Beta verification.',
    blocked: SCENARIOS[0].blocked.map((b) => ({ ...b })),
    rescueSites: SCENARIOS[0].rescueSites.map((s) => ({ ...s })),
  }));
  const [tool, setTool] = useState<PaintTool>('r4');

  const customResults = useMemo(() => {
    const st = createInitialState(customConfig);
    const mm = runMinimax(customConfig, st);
    const ab = runAlphaBeta(customConfig, st);
    return { mm, ab };
  }, [customConfig]);

  const handlePaintCell = (c: Coord) => {
    const k = coordKey(c);
    setCustomConfig((prev) => {
      const isA = prev.startA.r === c.r && prev.startA.c === c.c;
      const isB = prev.startB.r === c.r && prev.startB.c === c.c;
      if (tool === 'startA') {
        if (isB) return prev;
        return {
          ...prev,
          startA: c,
          blocked: prev.blocked.filter((x) => coordKey(x) !== k),
          rescueSites: prev.rescueSites.filter((x) => coordKey(x) !== k),
        };
      }
      if (tool === 'startB') {
        if (isA) return prev;
        return {
          ...prev,
          startB: c,
          blocked: prev.blocked.filter((x) => coordKey(x) !== k),
          rescueSites: prev.rescueSites.filter((x) => coordKey(x) !== k),
        };
      }
      if (isA || isB) return prev;

      const blocked = prev.blocked.filter((x) => coordKey(x) !== k);
      const rescueSites = prev.rescueSites.filter((x) => coordKey(x) !== k);

      if (tool === 'blocked') {
        blocked.push(c);
      } else if (tool.startsWith('r')) {
        const value = Number(tool.slice(1));
        rescueSites.push({ ...c, value });
      }
      return { ...prev, blocked, rescueSites };
    });
  };

  const paintTools: Array<{ id: PaintTool; label: string }> = [
    { id: 'blocked', label: 'Blocked' },
    { id: 'open', label: 'Open' },
    { id: 'r2', label: 'Site +2' },
    { id: 'r3', label: 'Site +3' },
    { id: 'r4', label: 'Site +4' },
    { id: 'r5', label: 'Site +5' },
    { id: 'startA', label: 'Start A' },
    { id: 'startB', label: 'Start B' },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-[1380px] mx-auto px-5 md:px-8 py-8 space-y-10"
    >
      {/* Header */}
      <div className="space-y-1.5 border-b border-white/[0.07] pb-6">
        <p className="text-xs font-medium text-emerald-400">
          Deliverable 04 · Reproducible Test Suite
        </p>
        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-slate-100">
          Test Scenarios & Custom Grid Builder
        </h1>
        <p className="text-sm text-slate-400 max-w-2xl">
          Load any official test configuration into the 3D Arena or build a custom 4×4 disaster grid to verify Minimax and Alpha-Beta pruning live.
        </p>
      </div>

      {/* Benchmark Table */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-white/[0.07]">
          <h2 className="text-lg font-semibold text-slate-100">Controlled Benchmark Comparison</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-[#0a0f16] text-xs text-slate-400 border-b border-white/[0.07]">
              <tr>
                <th className="px-6 py-3 font-medium">Scenario</th>
                <th className="px-4 py-3 font-medium">First Move</th>
                <th className="px-4 py-3 font-medium text-right">Utility (A−B)</th>
                <th className="px-4 py-3 font-medium text-right">Minimax Nodes</th>
                <th className="px-4 py-3 font-medium text-right">Alpha-Beta Nodes</th>
                <th className="px-4 py-3 font-medium text-right">Pruned</th>
                <th className="px-4 py-3 font-medium text-right">Reduction</th>
                <th className="px-6 py-3 font-medium text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {benchmarks.map(({ scenario, mm, ab, reduction }) => {
                const isActive = activeConfig.id === scenario.id;
                return (
                  <tr
                    key={scenario.id}
                    className={`transition-colors ${isActive ? 'bg-amber-500/[0.05]' : 'hover:bg-white/[0.02]'}`}
                  >
                    <td className="px-6 py-4">
                      <p className="font-semibold text-slate-100">{scenario.name}</p>
                      <p className="text-xs text-slate-400 max-w-md mt-0.5">{scenario.description}</p>
                    </td>
                    <td className="px-4 py-4 font-mono text-xs text-slate-200 whitespace-nowrap">
                      {ab.bestMove ?? 'Pass'}
                    </td>
                    <td
                      className={`px-4 py-4 font-mono text-sm font-semibold text-right tabular-nums whitespace-nowrap ${
                        ab.predictedUtility > 0
                          ? 'text-amber-400'
                          : ab.predictedUtility < 0
                            ? 'text-sky-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {ab.predictedUtility > 0 ? `+${ab.predictedUtility}` : ab.predictedUtility}
                    </td>
                    <td className="px-4 py-4 font-mono text-right text-slate-300 tabular-nums">
                      {mm.nodesVisited.toLocaleString()}
                    </td>
                    <td className="px-4 py-4 font-mono text-right text-sky-400 tabular-nums">
                      {ab.nodesVisited.toLocaleString()}
                    </td>
                    <td className="px-4 py-4 font-mono text-right text-amber-400 tabular-nums">
                      {ab.branchesPruned.toLocaleString()}
                    </td>
                    <td className="px-4 py-4 font-mono text-right text-emerald-400 tabular-nums">
                      {reduction}%
                    </td>
                    <td className="px-6 py-4 text-right whitespace-nowrap">
                      <button
                        onClick={() => onSelectScenario(scenario)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg bg-white/[0.07] hover:bg-amber-500 hover:text-slate-950 text-slate-100 transition-colors cursor-pointer whitespace-nowrap shrink-0"
                      >
                        Load 3D
                        <ArrowUpRight className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Custom Scenario Builder */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-6 bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-semibold text-slate-100">Custom 4×4 Grid Builder</h2>
              <p className="text-xs text-slate-400">Select a brush tool and click any cell to edit.</p>
            </div>
            <button
              onClick={() =>
                setCustomConfig({
                  ...SCENARIOS[0],
                  id: 'custom',
                  name: 'Custom Grid Scenario',
                  description: 'User-configured 4×4 disaster scenario.',
                  blocked: SCENARIOS[0].blocked.map((b) => ({ ...b })),
                  rescueSites: SCENARIOS[0].rescueSites.map((s) => ({ ...s })),
                })
              }
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-100 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {paintTools.map((pt) => (
              <button
                key={pt.id}
                onClick={() => setTool(pt.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  tool === pt.id
                    ? 'bg-amber-500 text-slate-950 font-semibold'
                    : 'bg-[#0a0f16] text-slate-300 border border-white/[0.07] hover:bg-white/[0.08]'
                }`}
              >
                {pt.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2 max-w-[360px]">
            {[1, 2, 3, 4].map((r) =>
              [1, 2, 3, 4].map((c) => {
                const key = `${r},${c}`;
                const isA = customConfig.startA.r === r && customConfig.startA.c === c;
                const isB = customConfig.startB.r === r && customConfig.startB.c === c;
                const isBlocked = customConfig.blocked.some((b) => coordKey(b) === key);
                const site = customConfig.rescueSites.find((s) => coordKey(s) === key);
                return (
                  <button
                    key={key}
                    onClick={() => handlePaintCell({ r, c })}
                    className={`aspect-square rounded-lg border text-center flex flex-col items-center justify-center transition-all cursor-pointer ${
                      isA
                        ? 'bg-amber-500/20 border-amber-400 text-amber-300'
                        : isB
                          ? 'bg-sky-500/20 border-sky-400 text-sky-300'
                          : isBlocked
                            ? 'bg-slate-800 border-slate-600 text-slate-400'
                            : site
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-300'
                              : 'bg-[#0a0f16] border-white/[0.08] text-slate-400 hover:border-white/25'
                    }`}
                  >
                    <span className="text-[10px] font-mono opacity-65">
                      {formatCoord({ r, c })}
                    </span>
                    <span className="text-sm font-semibold mt-0.5">
                      {isA ? 'A' : isB ? 'B' : isBlocked ? 'BLK' : site ? `+${site.value}` : '·'}
                    </span>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="lg:col-span-6 bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-slate-100">Live Solver Readout</h2>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <label htmlFor="max-turns-slider">Max Turns: {customConfig.maxTurns}</label>
              <input
                id="max-turns-slider"
                type="range"
                min={2}
                max={8}
                step={2}
                value={customConfig.maxTurns}
                onChange={(e) =>
                  setCustomConfig((p) => ({ ...p, maxTurns: Number(e.target.value) }))
                }
                className="w-24 accent-amber-500"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 text-xs font-mono">
            <div className="bg-[#0a0f16] border border-white/[0.06] rounded-lg p-4 space-y-1">
              <span className="text-slate-400">Minimax</span>
              <p className="text-xl font-semibold text-slate-100">
                {customResults.mm.bestMove ?? 'Pass'}{' '}
                <span className="text-sm text-amber-400">
                  ({customResults.mm.predictedUtility >= 0 ? `+${customResults.mm.predictedUtility}` : customResults.mm.predictedUtility})
                </span>
              </p>
              <span className="text-slate-500">
                {customResults.mm.nodesVisited.toLocaleString()} nodes visited
              </span>
            </div>
            <div className="bg-[#0a0f16] border border-white/[0.06] rounded-lg p-4 space-y-1">
              <span className="text-slate-400">Alpha-Beta</span>
              <p className="text-xl font-semibold text-sky-400">
                {customResults.ab.bestMove ?? 'Pass'}{' '}
                <span className="text-sm text-emerald-400">
                  ({customResults.ab.predictedUtility >= 0 ? `+${customResults.ab.predictedUtility}` : customResults.ab.predictedUtility})
                </span>
              </p>
              <span className="text-slate-500">
                {customResults.ab.nodesVisited.toLocaleString()} nodes · {customResults.ab.branchesPruned} pruned
              </span>
            </div>
          </div>

          <div className="bg-[#0a0f16] rounded-lg p-4 space-y-1.5">
            <p className="text-xs text-slate-400">Principal Variation (Optimal Play)</p>
            <p className="text-xs font-mono text-slate-200 leading-relaxed">
              {customResults.ab.principalVariation
                .map((s) => `${s.player}:${s.action}${s.action === 'Pass' ? '' : formatCoord(s.to)}[${s.scoreA}-${s.scoreB}]`)
                .join(' → ')}
            </p>
          </div>

          <button
            onClick={() => onSelectScenario(customConfig)}
            className="w-full py-3 text-sm font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors cursor-pointer"
          >
            Open Custom Scenario in 3D Arena
          </button>
        </div>
      </section>
    </motion.div>
  );
};
