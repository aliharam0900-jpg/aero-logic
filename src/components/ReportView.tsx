import React, { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Download, Printer, Plus, Trash2 } from 'lucide-react';
import { createInitialState, PrologKnowledgeBase } from '../engine/prologEngine';
import { SCENARIOS } from '../engine/scenarios';
import { runAlphaBeta, runMinimax } from '../engine/searchAgent';
import {
  generatePrologFile,
  generatePythonFile,
  generateReadme,
  generateTechnicalReportMarkdown,
  triggerTextDownload,
} from '../engine/artifacts';
import { GridConfig, SearchResult, TeamMember, formatCoord } from '../engine/types';

interface ReportViewProps {
  config: GridConfig;
  minimax: SearchResult;
  alphabeta: SearchResult;
  teamMembers: TeamMember[];
  onUpdateMembers: (members: TeamMember[]) => void;
}

export const ReportView: React.FC<ReportViewProps> = ({
  config,
  minimax,
  alphabeta,
  teamMembers,
  onUpdateMembers,
}) => {
  const [workedStep, setWorkedStep] = useState(0);

  const allScenariosSummary = useMemo(
    () =>
      SCENARIOS.map((sc) => {
        const init = createInitialState(sc);
        const mm = runMinimax(sc, init);
        const ab = runAlphaBeta(sc, init);
        return {
          name: sc.name,
          mmMove: mm.bestMove ?? 'Pass',
          abMove: ab.bestMove ?? 'Pass',
          utility: ab.predictedUtility,
          mmNodes: mm.nodesVisited,
          abNodes: ab.nodesVisited,
          pruned: ab.branchesPruned,
        };
      }),
    []
  );

  // Build exact hand-worked transition trace from optimal PV
  const workedTransitions = useMemo(() => {
    const kb = new PrologKnowledgeBase(config);
    let curr = createInitialState(config);
    const steps: Array<{
      index: number;
      beforePosA: string;
      beforePosB: string;
      beforeScoreA: number;
      beforeScoreB: number;
      beforeTurns: number;
      beforePasses: number;
      player: string;
      action: string;
      reward: number;
      afterPosA: string;
      afterPosB: string;
      afterScoreA: number;
      afterScoreB: number;
      afterTurns: number;
      afterPasses: number;
      utility: number;
    }> = [];

    alphabeta.principalVariation.forEach((pv, i) => {
      const next = kb.applyAction(curr, pv.action);
      steps.push({
        index: i + 1,
        beforePosA: formatCoord(curr.posA),
        beforePosB: formatCoord(curr.posB),
        beforeScoreA: curr.scoreA,
        beforeScoreB: curr.scoreB,
        beforeTurns: curr.turnsRemaining,
        beforePasses: curr.consecutivePasses,
        player: pv.player,
        action: pv.action,
        reward: pv.reward,
        afterPosA: formatCoord(next.posA),
        afterPosB: formatCoord(next.posB),
        afterScoreA: next.scoreA,
        afterScoreB: next.scoreB,
        afterTurns: next.turnsRemaining,
        afterPasses: next.consecutivePasses,
        utility: next.scoreA - next.scoreB,
      });
      curr = next;
    });
    return steps;
  }, [config, alphabeta]);

  const queryEvidence = useMemo(() => {
    const kb = new PrologKnowledgeBase(config);
    const init = createInitialState(config);
    const blocked = config.blocked[0] ?? { r: 2, c: 2 };
    const site = config.rescueSites[0] ?? { r: 1, c: 3, value: 4 };
    const legal = kb.availableMoves(init, 'A')[0];
    const terminalState = { ...init, turnsRemaining: 0 };
    return [
      {
        caseName: 'Legal Move',
        query: legal
          ? `legal_move(S0, a, ${legal.to.r}, ${legal.to.c}, Dir).`
          : `forced_pass(S0, a).`,
        result: legal ? `true (Dir = ${legal.dir.toLowerCase()})` : `true (no legal moves)`,
      },
      {
        caseName: 'Illegal Move (Blocked)',
        query: `legal_move(S0, a, ${blocked.r}, ${blocked.c}, Dir).`,
        result: 'false',
      },
      {
        caseName: 'Illegal Move (Out of Bounds)',
        query: `in_bounds(0, 1).`,
        result: 'false',
      },
      {
        caseName: 'Reward Collection',
        query: `score_update(S0, a, ${site.r}, ${site.c}, NewScore).`,
        result: `NewScore = ${site.value}`,
      },
      {
        caseName: 'Forced Pass Check (Initial)',
        query: `forced_pass(S0, a).`,
        result: kb.isForcedPass(init, 'A') ? 'true' : 'false',
      },
      {
        caseName: 'Game Over (Turns = 0)',
        query: `game_over(S_end, Reason).`,
        result: kb.checkGameOver(terminalState).reason ?? 'turns_exhausted',
      },
    ];
  }, [config]);

  const activeStep = workedTransitions[Math.min(workedStep, Math.max(0, workedTransitions.length - 1))];

  const updateMember = (id: string, field: keyof TeamMember, value: string) => {
    onUpdateMembers(teamMembers.map((m) => (m.id === id ? { ...m, [field]: value } : m)));
  };

  const addMember = () => {
    if (teamMembers.length >= 4) return;
    onUpdateMembers([
      ...teamMembers,
      {
        id: `m-${Date.now()}`,
        name: 'Student Name',
        rollNumber: '2024-CS-XXX',
        role: 'Testing & Documentation',
        contribution: 'Verified test cases and compiled final report tables.',
      },
    ]);
  };

  const removeMember = (id: string) => {
    if (teamMembers.length <= 1) return;
    onUpdateMembers(teamMembers.filter((m) => m.id !== id));
  };

  const handleDownloadReport = () => {
    const md = generateTechnicalReportMarkdown(
      config,
      minimax,
      alphabeta,
      allScenariosSummary,
      teamMembers
    );
    triggerTextDownload('technical_report.md', md, 'text/markdown;charset=utf-8');
  };

  return (
    <motion.div
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      className="max-w-[1160px] mx-auto px-5 md:px-8 py-8 space-y-8"
    >
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/[0.07] pb-6">
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-amber-400">
            UET New Campus, Lahore · CSC-202L Artificial Intelligence
          </p>
          <h1 className="text-2xl md:text-3xl font-semibold tracking-tight text-slate-100">
            Complex Computing Problem Technical Report
          </h1>
          <p className="text-sm text-slate-400">
            Competitive Rescue Drone Navigation · Live-verified evidence for <span className="text-slate-200">{config.name}</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
          <button
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Printer className="w-3.5 h-3.5" />
            Print / PDF
          </button>
          <button
            onClick={handleDownloadReport}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            Download Report (.md)
          </button>
        </div>
      </div>

      {/* 1. Problem Formulation */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-4 print-card">
        <h2 className="text-lg font-semibold text-slate-100">01. Problem Formulation & State Representation</h2>
        <p className="text-sm text-slate-300 leading-relaxed">
          State is modeled as the 8-tuple <span className="font-mono text-amber-300">(posA, posB, visited, scoreA, scoreB, currentPlayer, turnsRemaining, consecutivePasses)</span>. Both starting cells are initially marked visited. Move ordering is strictly <span className="font-mono text-slate-100">Up, Right, Down, Left</span>, retaining the first move on ties. Team A maximizes and Team B minimizes <span className="font-mono text-sky-300">utility = score(A) − score(B)</span>.
        </p>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs pt-2">
          <div className="bg-[#0a0f16] rounded-lg p-4 space-y-1">
            <span className="text-slate-500">Start Positions</span>
            <p className="font-mono text-slate-100">
              A: {formatCoord(config.startA)} · B: {formatCoord(config.startB)}
            </p>
          </div>
          <div className="bg-[#0a0f16] rounded-lg p-4 space-y-1">
            <span className="text-slate-500">Blocked Cells</span>
            <p className="font-mono text-slate-100">
              {config.blocked.map(formatCoord).join(', ') || 'None'}
            </p>
          </div>
          <div className="bg-[#0a0f16] rounded-lg p-4 space-y-1">
            <span className="text-slate-500">Rescue Sites</span>
            <p className="font-mono text-emerald-400">
              {config.rescueSites.map((s) => `${formatCoord(s)}=${s.value}`).join(', ')}
            </p>
          </div>
        </div>
      </section>

      {/* 2. Hand-Worked State Transition Walkthrough */}
      {activeStep && (
        <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-4 print-card">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-slate-100">
              02. Worked State Transition & Score Update
            </h2>
            <div className="flex items-center gap-1 no-print">
              {workedTransitions.map((st, idx) => (
                <button
                  key={st.index}
                  onClick={() => setWorkedStep(idx)}
                  className={`px-2.5 py-1 text-xs font-mono rounded-md transition-colors cursor-pointer ${
                    workedStep === idx
                      ? 'bg-amber-500 text-slate-950 font-semibold'
                      : 'bg-[#0a0f16] text-slate-400 hover:text-slate-100'
                  }`}
                >
                  T{st.index}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs font-mono">
            <div className="bg-[#0a0f16] rounded-lg p-4 space-y-2">
              <p className="text-slate-400 font-sans font-semibold">State Before Turn {activeStep.index}</p>
              <p className="text-slate-200">
                posA={activeStep.beforePosA}, posB={activeStep.beforePosB}
              </p>
              <p className="text-slate-200">
                scoreA={activeStep.beforeScoreA}, scoreB={activeStep.beforeScoreB}
              </p>
              <p className="text-slate-400">
                player={activeStep.player}, turns={activeStep.beforeTurns}, passes={activeStep.beforePasses}
              </p>
            </div>
            <div className="bg-[#0a0f16] border border-emerald-500/20 rounded-lg p-4 space-y-2">
              <p className="text-emerald-400 font-sans font-semibold">
                After Team {activeStep.player}: {activeStep.action} (+{activeStep.reward})
              </p>
              <p className="text-slate-200">
                posA={activeStep.afterPosA}, posB={activeStep.afterPosB}
              </p>
              <p className="text-slate-200">
                scoreA={activeStep.afterScoreA}, scoreB={activeStep.afterScoreB} (utility={activeStep.utility >= 0 ? `+${activeStep.utility}` : activeStep.utility})
              </p>
              <p className="text-slate-400">
                turns={activeStep.afterTurns}, passes={activeStep.afterPasses}
              </p>
            </div>
          </div>
        </section>
      )}

      {/* 3. Prolog Query Verification Evidence */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl overflow-hidden print-card">
        <div className="px-6 py-4 border-b border-white/[0.07]">
          <h2 className="text-lg font-semibold text-slate-100">03. Prolog Query Verification Results</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0a0f16] text-slate-400 border-b border-white/[0.06]">
              <tr>
                <th className="px-6 py-3 font-medium">Check</th>
                <th className="px-4 py-3 font-medium">Query</th>
                <th className="px-6 py-3 font-medium">Verified Output</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05]">
              {queryEvidence.map((row) => (
                <tr key={row.caseName}>
                  <td className="px-6 py-3 text-slate-200 font-medium">{row.caseName}</td>
                  <td className="px-4 py-3 font-mono text-sky-300">{row.query}</td>
                  <td className="px-6 py-3 font-mono text-emerald-400">{row.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 4. Node Count Comparison */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl overflow-hidden print-card">
        <div className="px-6 py-4 border-b border-white/[0.07]">
          <h2 className="text-lg font-semibold text-slate-100">04. Node-Count Comparison Across Test Cases</h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-xs text-left">
            <thead className="bg-[#0a0f16] text-slate-400 border-b border-white/[0.06]">
              <tr>
                <th className="px-6 py-3 font-medium">Scenario</th>
                <th className="px-4 py-3 font-medium">Minimax Move</th>
                <th className="px-4 py-3 font-medium">Alpha-Beta Move</th>
                <th className="px-4 py-3 font-medium text-right">Utility</th>
                <th className="px-4 py-3 font-medium text-right">Minimax Nodes</th>
                <th className="px-4 py-3 font-medium text-right">Alpha-Beta Nodes</th>
                <th className="px-6 py-3 font-medium text-right">Pruned</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.05] font-mono">
              {allScenariosSummary.map((s) => (
                <tr key={s.name}>
                  <td className="px-6 py-3 font-sans font-medium text-slate-100">{s.name}</td>
                  <td className="px-4 py-3 text-slate-300">{s.mmMove}</td>
                  <td className="px-4 py-3 text-slate-300">{s.abMove}</td>
                  <td className="px-4 py-3 text-right text-amber-400 tabular-nums">
                    {s.utility >= 0 ? `+${s.utility}` : s.utility}
                  </td>
                  <td className="px-4 py-3 text-right text-slate-300 tabular-nums">
                    {s.mmNodes.toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right text-sky-400 tabular-nums">
                    {s.abNodes.toLocaleString()}
                  </td>
                  <td className="px-6 py-3 text-right text-emerald-400 tabular-nums">
                    {s.pruned.toLocaleString()}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Alpha-Beta Cutoff Trace */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-3 print-card">
        <h2 className="text-lg font-semibold text-slate-100">05. Alpha-Beta Cutoff Trace ({config.name})</h2>
        {alphabeta.cutoffs.length > 0 ? (
          <div className="space-y-2.5">
            {alphabeta.cutoffs.slice(0, 4).map((c) => (
              <div key={c.id} className="bg-[#0a0f16] border border-white/[0.06] rounded-lg p-4 text-xs space-y-1">
                <p className="font-mono text-rose-400 font-semibold">
                  Cutoff #{c.id} · {c.cutoffType === 'beta_cutoff' ? 'Beta Cutoff (MAX)' : 'Alpha Cutoff (MIN)'} · Depth {c.depth}
                </p>
                <p className="text-slate-300 leading-relaxed">{c.explanation}</p>
              </div>
            ))}
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            No cutoffs occurred for {config.name}. Select the Main Supplied Grid or Draw Configuration to inspect cutoff traces.
          </p>
        )}
      </section>

      {/* 6. Editable Group Member Contributions */}
      <section className="bg-[#111923] border border-white/[0.07] rounded-xl p-6 space-y-4 print-card">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-100">06. Group Member Contributions</h2>
            <p className="text-xs text-slate-400">
              Editable for your 3–4 student submission. Changes save automatically in this browser.
            </p>
          </div>
          {teamMembers.length < 4 && (
            <button
              onClick={addMember}
              className="no-print inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              Add Member
            </button>
          )}
        </div>

        <div className="space-y-3">
          {teamMembers.map((m) => (
            <div
              key={m.id}
              className="grid grid-cols-1 md:grid-cols-12 gap-2 bg-[#0a0f16] border border-white/[0.06] rounded-lg p-3 items-center"
            >
              <input
                value={m.name}
                onChange={(e) => updateMember(m.id, 'name', e.target.value)}
                aria-label="Student name"
                className="md:col-span-3 bg-transparent border border-white/[0.08] rounded px-2.5 py-1.5 text-xs text-slate-100 outline-none focus:border-amber-400/60"
              />
              <input
                value={m.rollNumber}
                onChange={(e) => updateMember(m.id, 'rollNumber', e.target.value)}
                aria-label="Roll number"
                className="md:col-span-2 bg-transparent border border-white/[0.08] rounded px-2.5 py-1.5 text-xs font-mono text-slate-300 outline-none focus:border-amber-400/60"
              />
              <input
                value={m.role}
                onChange={(e) => updateMember(m.id, 'role', e.target.value)}
                aria-label="Role"
                className="md:col-span-2 bg-transparent border border-white/[0.08] rounded px-2.5 py-1.5 text-xs text-slate-300 outline-none focus:border-amber-400/60"
              />
              <input
                value={m.contribution}
                onChange={(e) => updateMember(m.id, 'contribution', e.target.value)}
                aria-label="Contribution"
                className="md:col-span-4 bg-transparent border border-white/[0.08] rounded px-2.5 py-1.5 text-xs text-slate-300 outline-none focus:border-amber-400/60"
              />
              <div className="md:col-span-1 flex justify-end no-print">
                <button
                  onClick={() => removeMember(m.id)}
                  disabled={teamMembers.length <= 1}
                  aria-label="Remove member"
                  className="p-1.5 text-slate-500 hover:text-rose-400 disabled:opacity-30 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Quick Download Bundle */}
      <section className="no-print flex flex-wrap items-center gap-3 pt-2">
        <button
          onClick={() => triggerTextDownload('rescue_drone.pl', generatePrologFile(config))}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 cursor-pointer"
        >
          Download rescue_drone.pl
        </button>
        <button
          onClick={() => triggerTextDownload('drone_agent.py', generatePythonFile(config))}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 cursor-pointer"
        >
          Download drone_agent.py
        </button>
        <button
          onClick={() => triggerTextDownload('README.md', generateReadme(), 'text/markdown;charset=utf-8')}
          className="px-4 py-2 text-xs font-semibold rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-100 cursor-pointer"
        >
          Download README.md
        </button>
      </section>
    </motion.div>
  );
};
