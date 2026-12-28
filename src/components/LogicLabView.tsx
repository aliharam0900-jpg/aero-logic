import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Check, Copy, Download, Play, RotateCcw } from 'lucide-react';
import { FOL_RULES, PrologKnowledgeBase } from '../engine/prologEngine';
import { generatePrologFile, triggerTextDownload } from '../engine/artifacts';
import { GameState, GridConfig, PrologEvaluation, formatCoord } from '../engine/types';

interface LogicLabViewProps {
  config: GridConfig;
  state: GameState;
}

export const LogicLabView: React.FC<LogicLabViewProps> = ({ config, state }) => {
  const kb = useMemo(() => new PrologKnowledgeBase(config), [config]);
  const prologSource = useMemo(() => generatePrologFile(config), [config]);

  const presetQueries = useMemo(() => {
    const blocked = config.blocked[0] ?? { r: 2, c: 2 };
    const site = config.rescueSites[0] ?? { r: 1, c: 3, value: 4 };
    const firstLegal = kb.availableMoves(state, state.currentPlayer)[0];
    const legalTarget = firstLegal ? firstLegal.to : { r: 1, c: 2 };
    return [
      {
        label: 'Legal Move',
        query: `legal_move(state, ${state.currentPlayer.toLowerCase()}, ${legalTarget.r}, ${legalTarget.c}, Dir).`,
      },
      {
        label: 'Illegal (Blocked)',
        query: `legal_move(state, a, ${blocked.r}, ${blocked.c}, Dir).`,
      },
      {
        label: 'Illegal (Visited)',
        query: `legal_move(state, a, ${config.startA.r}, ${config.startA.c}, Dir).`,
      },
      {
        label: 'Illegal (Bounds)',
        query: `in_bounds(0, 1).`,
      },
      {
        label: 'Available Moves',
        query: `available_moves(state, ${state.currentPlayer.toLowerCase()}, Moves).`,
      },
      {
        label: 'Reward Collection',
        query: `score_update(state, ${state.currentPlayer.toLowerCase()}, ${site.r}, ${site.c}, NewScore).`,
      },
      {
        label: 'Forced Pass Check',
        query: `forced_pass(state, ${state.currentPlayer.toLowerCase()}).`,
      },
      {
        label: 'Game Over Check',
        query: `game_over(state, Reason).`,
      },
      {
        label: 'Terminal Utility',
        query: `terminal_utility(state, Utility).`,
      },
      {
        label: 'Visited Check',
        query: `visited(${config.startA.r}, ${config.startA.c}).`,
      },
      {
        label: 'Adjacency Order',
        query: `adjacent(${state.posA.r}, ${state.posA.c}, R2, C2, Dir).`,
      },
      {
        label: 'Opponent Fact',
        query: `opponent(${state.currentPlayer.toLowerCase()}, Opp).`,
      },
    ];
  }, [config, state, kb]);

  const [queryInput, setQueryInput] = useState(presetQueries[0].query);
  const [history, setHistory] = useState<PrologEvaluation[]>(() => [
    kb.evaluateQuery(presetQueries[0].query, state),
    kb.evaluateQuery(presetQueries[1].query, state),
    kb.evaluateQuery(presetQueries[4].query, state),
  ]);
  const [copied, setCopied] = useState(false);

  const runQuery = (q: string) => {
    setQueryInput(q);
    const res = kb.evaluateQuery(q, state);
    setHistory((prev) => [res, ...prev].slice(0, 12));
  };

  const handleCopy = () => {
    navigator.clipboard.writeText(prologSource);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-[1380px] mx-auto px-5 md:px-8 py-8 space-y-10"
    >
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/[0.07] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-amber-400">
            Deliverable 02 · Knowledge Representation
          </p>
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-slate-100">
            First-Order Logic & Prolog Knowledge Base
          </h1>
          <p className="text-sm text-slate-400 max-w-2xl">
            Every search state in the AI controller queries these exact predicates. Test legal, illegal, reward, pass, and terminal queries live against the current board state.
          </p>
        </div>

        <div className="flex items-center gap-3 text-xs font-mono text-slate-400 shrink-0">
          <span>A {formatCoord(state.posA)}</span>
          <span aria-hidden="true">·</span>
          <span>B {formatCoord(state.posB)}</span>
          <span aria-hidden="true">·</span>
          <span>Turns {state.turnsRemaining}</span>
          <span aria-hidden="true">·</span>
          <span>Passes {state.consecutivePasses}</span>
        </div>
      </div>

      {/* Live Prolog Query Console */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-slate-100">Interactive Query Evaluator</h2>
            <button
              onClick={() => setHistory([])}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-slate-200 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Clear log
            </button>
          </div>

          {/* Preset Query Buttons */}
          <div className="flex flex-wrap gap-2">
            {presetQueries.map((pq) => (
              <button
                key={pq.label}
                onClick={() => runQuery(pq.query)}
                className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {pq.label}
              </button>
            ))}
          </div>

          {/* Input bar */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runQuery(queryInput);
            }}
            className="flex gap-2"
          >
            <div className="flex-1 flex items-center bg-[#0a0f16] border border-white/[0.1] focus-within:border-amber-400/60 rounded-lg px-3.5 py-2.5 transition-colors">
              <span className="font-mono text-amber-400 text-xs mr-2 select-none">?-</span>
              <input
                type="text"
                value={queryInput}
                onChange={(e) => setQueryInput(e.target.value)}
                placeholder="legal_move(state, a, 2, 1, Dir)."
                className="w-full bg-transparent text-sm font-mono text-slate-100 outline-none placeholder:text-slate-600"
              />
            </div>
            <button
              type="submit"
              className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              Run Query
            </button>
          </form>

          {/* Query Results Feed */}
          <div className="space-y-3 max-h-[430px] overflow-y-auto pr-1">
            {history.length === 0 ? (
              <p className="text-xs text-slate-500 py-8 text-center">
                Select any preset button above or enter a Prolog predicate query to inspect unification and proof steps.
              </p>
            ) : (
              history.map((item, idx) => (
                <div
                  key={`${item.query}-${idx}`}
                  className="bg-[#0a0f16] border border-white/[0.06] rounded-lg p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-4">
                    <code className="text-xs text-sky-300 break-all">?- {item.query}</code>
                    <span
                      className={`text-xs font-mono font-semibold shrink-0 ${
                        item.result === 'true'
                          ? 'text-emerald-400'
                          : item.result === 'false'
                            ? 'text-rose-400'
                            : 'text-amber-400'
                      }`}
                    >
                      {item.result}
                    </span>
                  </div>

                  {Object.keys(item.bindings).length > 0 && (
                    <div className="text-xs font-mono text-amber-300 bg-amber-500/[0.07] border border-amber-500/20 rounded px-2.5 py-1.5 break-all">
                      {Object.entries(item.bindings)
                        .map(([k, v]) => `${k} = ${v}`)
                        .join('  ·  ')}
                    </div>
                  )}

                  <p className="text-xs text-slate-300">{item.explanation}</p>

                  <div className="pt-1 border-t border-white/[0.05] space-y-1">
                    {item.proofSteps.map((step, sIdx) => (
                      <div key={sIdx} className="text-[11px] font-mono text-slate-500">
                        {sIdx + 1}. {step}
                      </div>
                    ))}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* Live Prolog File Preview */}
        <div className="lg:col-span-5 bg-[#111923] border border-white/[0.07] rounded-xl overflow-hidden flex flex-col">
          <div className="flex items-center justify-between px-5 py-3.5 border-b border-white/[0.07]">
            <div>
              <h2 className="text-sm font-semibold text-slate-100">rescue_drone.pl</h2>
              <p className="text-xs text-slate-500">SWI-Prolog Knowledge Base · {config.name}</p>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={handleCopy}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-200 bg-white/[0.05] hover:bg-white/[0.1] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
              <button
                onClick={() => triggerTextDownload('rescue_drone.pl', prologSource)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-950 bg-sky-400 hover:bg-sky-300 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                .pl
              </button>
            </div>
          </div>
          <pre className="p-4 text-[11.5px] leading-relaxed font-mono text-slate-300 overflow-auto max-h-[550px] bg-[#0a0f16]">
            {prologSource}
          </pre>
        </div>
      </section>

      {/* Formal First-Order Logic Rules */}
      <section className="space-y-4">
        <div className="flex items-end justify-between">
          <h2 className="text-xl font-semibold text-slate-100">
            First-Order Predicate Logic Rules
          </h2>
          <span className="text-xs text-slate-400">{FOL_RULES.length} formal rules encoded</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {FOL_RULES.map((rule) => (
            <div
              key={rule.id}
              className="bg-[#111923] border border-white/[0.07] rounded-xl p-5 space-y-3"
            >
              <div className="flex items-baseline justify-between gap-3">
                <h3 className="text-sm font-semibold text-slate-100">
                  0{rule.id}. {rule.title}
                </h3>
              </div>
              <div className="bg-[#0a0f16] border border-white/[0.05] rounded-lg px-3.5 py-2.5 text-xs font-mono text-amber-300 overflow-x-auto">
                {rule.fol}
              </div>
              <pre className="text-[11.5px] font-mono text-sky-200/90 leading-relaxed overflow-x-auto">
                {rule.prolog}
              </pre>
              <p className="text-xs text-slate-400 leading-relaxed">{rule.description}</p>
            </div>
          ))}
        </div>
      </section>
    </motion.div>
  );
};
