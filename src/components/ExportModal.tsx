import React, { useMemo, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Check, Copy, Download, X } from 'lucide-react';
import {
  generatePrologFile,
  generatePythonFile,
  generateReadme,
  generateTechnicalReportMarkdown,
  triggerTextDownload,
} from '../engine/artifacts';
import { createInitialState } from '../engine/prologEngine';
import { SCENARIOS } from '../engine/scenarios';
import { runAlphaBeta, runMinimax } from '../engine/searchAgent';
import { GridConfig, SearchResult, TeamMember } from '../engine/types';

interface ExportModalProps {
  open: boolean;
  onClose: () => void;
  config: GridConfig;
  minimax: SearchResult;
  alphabeta: SearchResult;
  teamMembers: TeamMember[];
}

type ExportFileKey = 'prolog' | 'python' | 'readme' | 'report';

export const ExportModal: React.FC<ExportModalProps> = ({
  open,
  onClose,
  config,
  minimax,
  alphabeta,
  teamMembers,
}) => {
  const [activeFile, setActiveFile] = useState<ExportFileKey>('prolog');
  const [copied, setCopied] = useState(false);

  const files = useMemo(() => {
    const allSummary = SCENARIOS.map((sc) => {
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
    });

    return {
      prolog: {
        filename: 'rescue_drone.pl',
        label: 'Prolog KB',
        content: generatePrologFile(config),
      },
      python: {
        filename: 'drone_agent.py',
        label: 'Python Controller',
        content: generatePythonFile(config),
      },
      readme: {
        filename: 'README.md',
        label: 'Setup Guide',
        content: generateReadme(),
      },
      report: {
        filename: 'technical_report.md',
        label: 'Technical Report',
        content: generateTechnicalReportMarkdown(
          config,
          minimax,
          alphabeta,
          allSummary,
          teamMembers
        ),
      },
    };
  }, [config, minimax, alphabeta, teamMembers]);

  const current = files[activeFile];

  const handleCopy = () => {
    navigator.clipboard.writeText(current.content);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
          onClick={onClose}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.97, y: 8 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl max-h-[84vh] bg-[#111923] border border-white/[0.1] rounded-2xl overflow-hidden flex flex-col shadow-2xl"
          >
            <div className="flex items-center justify-between px-6 py-4 border-b border-white/[0.08]">
              <div>
                <h2 className="text-lg font-semibold text-slate-100">Export Submission Files</h2>
                <p className="text-xs text-slate-400">
                  Generated live for <span className="text-slate-200">{config.name}</span> — ready for SWI-Prolog and Python.
                </p>
              </div>
              <button
                onClick={onClose}
                aria-label="Close export modal"
                className="p-2 rounded-lg text-slate-400 hover:text-slate-100 hover:bg-white/[0.06] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 bg-[#0d141e] border-b border-white/[0.07]">
              <div className="flex items-center gap-1 p-1 bg-[#0a0f16] rounded-lg">
                {(Object.keys(files) as ExportFileKey[]).map((key) => (
                  <button
                    key={key}
                    onClick={() => setActiveFile(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      activeFile === key
                        ? 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-400 hover:text-slate-100'
                    }`}
                  >
                    {files[key].label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2">
                <button
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 rounded-lg cursor-pointer"
                >
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied ? 'Copied' : 'Copy'}
                </button>
                <button
                  onClick={() => triggerTextDownload(current.filename, current.content)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold bg-sky-400 hover:bg-sky-300 text-slate-950 rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download {current.filename}
                </button>
              </div>
            </div>

            <pre className="flex-1 overflow-auto p-5 text-[11.5px] leading-relaxed font-mono text-slate-300 bg-[#0a0f16]">
              {current.content}
            </pre>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
