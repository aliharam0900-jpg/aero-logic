import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ChevronDown,
  ChevronUp,
  History,
  Moon,
  Pause,
  Play,
  RotateCcw,
  SkipForward,
  Sun,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { ArenaAtmosphere, CameraPreset, DroneArena3D } from './components/DroneArena3D';
import { ExportModal } from './components/ExportModal';
import { LogicLabView } from './components/LogicLabView';
import { ReportView } from './components/ReportView';
import { ScenariosView } from './components/ScenariosView';
import { SearchTreeView } from './components/SearchTreeView';
import { soundEngine } from './engine/audio';
import { createInitialState, PrologKnowledgeBase } from './engine/prologEngine';
import { SCENARIOS } from './engine/scenarios';
import { getGreedyMove, runAlphaBeta, runMinimax } from './engine/searchAgent';
import {
  AgentType,
  AppTab,
  Coord,
  Direction,
  GameState,
  GridConfig,
  MoveRecord,
  PlayMode,
  TeamMember,
  formatCoord,
} from './engine/types';

const DEFAULT_TEAM: TeamMember[] = [
  {
    id: 'm-1',
    name: 'Member 1 (Update Name)',
    rollNumber: '2024-CS-001',
    role: 'Prolog & FOL Modeling',
    contribution: 'Formalized disaster-grid rules in FOL and authored rescue_drone.pl predicates.',
  },
  {
    id: 'm-2',
    name: 'Member 2 (Update Name)',
    rollNumber: '2024-CS-002',
    role: 'Minimax & Alpha-Beta Search',
    contribution: 'Implemented Python controller, adversarial search, tie-breaking, and cutoff tracing.',
  },
  {
    id: 'm-3',
    name: 'Member 3 (Update Name)',
    rollNumber: '2024-CS-003',
    role: 'Testing & 3D Visualization',
    contribution: 'Verified main, forced-pass, and draw cases; built interactive simulation & report.',
  },
];

const NAV_ITEMS: Array<{ id: AppTab; label: string }> = [
  { id: 'arena', label: 'Arena' },
  { id: 'logic', label: 'Logic' },
  { id: 'tree', label: 'Search Tree' },
  { id: 'scenarios', label: 'Scenarios' },
  { id: 'report', label: 'Report' },
];

export default function App() {
  const [activeTab, setActiveTab] = useState<AppTab>('arena');
  const [config, setConfig] = useState<GridConfig>(SCENARIOS[0]);
  const [state, setState] = useState<GameState>(() => createInitialState(SCENARIOS[0]));
  const [history, setHistory] = useState<MoveRecord[]>([]);
  const [playMode, setPlayMode] = useState<PlayMode>('ai-vs-ai');
  const [agentA, setAgentA] = useState<AgentType>('alphabeta');
  const [agentB, setAgentB] = useState<AgentType>('alphabeta');
  const [isPlaying, setIsPlaying] = useState(false);
  const [dockOpen, setDockOpen] = useState(true);
  const [historyDrawerOpen, setHistoryDrawerOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>('isometric');
  const [atmosphere, setAtmosphere] = useState<ArenaAtmosphere>('dusk');
  const [autoOrbit, setAutoOrbit] = useState(false);
  const [hoveredCoord, setHoveredCoord] = useState<Coord | null>(null);
  const [soundEnabled, setSoundEnabled] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  const [teamMembers, setTeamMembers] = useState<TeamMember[]>(() => {
    try {
      const saved = localStorage.getItem('aerologic_team_members');
      if (saved) return JSON.parse(saved);
    } catch {
      // ignore storage errors
    }
    return DEFAULT_TEAM;
  });

  useEffect(() => {
    try {
      localStorage.setItem('aerologic_team_members', JSON.stringify(teamMembers));
    } catch {
      // ignore storage errors
    }
  }, [teamMembers]);

  const toastTimerRef = useRef<number | null>(null);
  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToastMsg(null), 2600);
  }, []);

  // Knowledge base for active grid
  const kb = useMemo(() => new PrologKnowledgeBase(config), [config]);
  const gameOverInfo = useMemo(() => kb.checkGameOver(state), [kb, state]);
  const legalMoves = useMemo(
    () => (gameOverInfo.isOver ? [] : kb.availableMoves(state, state.currentPlayer)),
    [kb, state, gameOverInfo.isOver]
  );

  // Full initial-state search results (for Tree, Report, and Export views)
  const initialState = useMemo(() => createInitialState(config), [config]);
  const initialMinimax = useMemo(() => runMinimax(config, initialState), [config, initialState]);
  const initialAlphaBeta = useMemo(() => runAlphaBeta(config, initialState), [config, initialState]);

  // Live current-state Alpha-Beta recommendation (used for visual green hint frame + AI step)
  const currentRecommendation = useMemo(() => {
    if (gameOverInfo.isOver) return null;
    return runAlphaBeta(config, state);
  }, [config, state, gameOverInfo.isOver]);

  const isHumanTurn =
    !gameOverInfo.isOver &&
    (playMode === 'free-play' ||
      (playMode === 'human-a' && state.currentPlayer === 'A') ||
      (playMode === 'human-b' && state.currentPlayer === 'B'));

  const executeAction = useCallback(
    (action: Direction | 'Pass', reasonNote?: string) => {
      if (kb.checkGameOver(state).isOver) return;
      const fromPos = kb.playerPos(state, state.currentPlayer);
      const nextState = kb.applyAction(state, action);
      const reward =
        state.currentPlayer === 'A'
          ? nextState.scoreA - state.scoreA
          : nextState.scoreB - state.scoreB;
      const toPos = kb.playerPos(nextState, state.currentPlayer);

      const record: MoveRecord = {
        turnNumber: history.length + 1,
        player: state.currentPlayer,
        action,
        from: fromPos,
        to: toPos,
        reward,
        scoreA: nextState.scoreA,
        scoreB: nextState.scoreB,
        utility: nextState.scoreA - nextState.scoreB,
        turnsRemaining: nextState.turnsRemaining,
        consecutivePasses: nextState.consecutivePasses,
        reason: reasonNote,
      };

      setState(nextState);
      setHistory((prev) => [...prev, record]);

      const nextOver = kb.checkGameOver(nextState);
      if (nextOver.isOver) {
        soundEngine.playFinish();
        setIsPlaying(false);
      } else if (action === 'Pass') {
        soundEngine.playPass();
        showToast(`Team ${state.currentPlayer} had no legal moves and passed.`);
      } else if (reward > 0) {
        soundEngine.playCollect(reward);
        showToast(`Team ${state.currentPlayer} rescued +${reward} at ${formatCoord(toPos)}.`);
      } else {
        soundEngine.playMove(state.currentPlayer);
      }
    },
    [kb, state, history.length, showToast]
  );

  const stepAi = useCallback(() => {
    if (gameOverInfo.isOver) {
      setIsPlaying(false);
      return;
    }
    const activeAgent = state.currentPlayer === 'A' ? agentA : agentB;
    if (legalMoves.length === 0) {
      executeAction('Pass', 'forced_pass');
      return;
    }
    if (activeAgent === 'greedy') {
      const gm = getGreedyMove(config, state);
      executeAction(gm.action, 'greedy');
    } else if (activeAgent === 'minimax') {
      const mm = runMinimax(config, state);
      executeAction(mm.bestMove ?? 'Pass', `minimax (${mm.nodesVisited} nodes)`);
    } else {
      const ab = currentRecommendation ?? runAlphaBeta(config, state);
      executeAction(ab.bestMove ?? 'Pass', `alphabeta (${ab.nodesVisited} nodes, ${ab.branchesPruned} pruned)`);
    }
  }, [gameOverInfo.isOver, state, agentA, agentB, legalMoves.length, config, currentRecommendation, executeAction]);

  // Auto-playback timer for AI vs AI and AI response in Human vs AI
  useEffect(() => {
    if (activeTab !== 'arena' || gameOverInfo.isOver) return;
    if (playMode === 'ai-vs-ai' && isPlaying) {
      const t = window.setTimeout(stepAi, 920);
      return () => clearTimeout(t);
    }
    if (
      (playMode === 'human-a' && state.currentPlayer === 'B') ||
      (playMode === 'human-b' && state.currentPlayer === 'A')
    ) {
      const t = window.setTimeout(stepAi, 680);
      return () => clearTimeout(t);
    }
  }, [activeTab, gameOverInfo.isOver, playMode, isPlaying, state.currentPlayer, stepAi]);

  const handleReset = useCallback(() => {
    setIsPlaying(false);
    setState(createInitialState(config));
    setHistory([]);
    setToastMsg(null);
  }, [config]);

  const handleLoadScenario = useCallback((nextCfg: GridConfig) => {
    setIsPlaying(false);
    setConfig(nextCfg);
    setState(createInitialState(nextCfg));
    setHistory([]);
    setActiveTab('arena');
    setCameraPreset('isometric');
    showToast(`Loaded ${nextCfg.name}`);
  }, [showToast]);

  const handleCellClick3D = useCallback(
    (coord: Coord) => {
      if (gameOverInfo.isOver) return;
      if (!isHumanTurn) {
        const check = kb.checkLegalMove(state, state.currentPlayer, coord);
        showToast(
          playMode === 'ai-vs-ai'
            ? `Cell ${formatCoord(coord)}: ${check.reason}`
            : `Waiting for Team ${state.currentPlayer} AI turn.`
        );
        return;
      }
      const check = kb.checkLegalMove(state, state.currentPlayer, coord);
      if (check.legal && check.dir) {
        executeAction(check.dir, 'manual');
      } else {
        showToast(`Illegal move: ${check.reason}`);
      }
    },
    [gameOverInfo.isOver, isHumanTurn, kb, state, playMode, executeAction, showToast]
  );

  // Keyboard shortcut H to toggle bottom control dock
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key.toLowerCase() === 'h' && activeTab === 'arena') {
        setDockOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [activeTab]);

  const toggleSound = () => {
    const next = !soundEnabled;
    soundEngine.enabled = next;
    setSoundEnabled(next);
  };

  const utility = state.scoreA - state.scoreB;
  const hoverInfo = useMemo(() => {
    if (!hoveredCoord) return null;
    const isBlocked = kb.isBlocked(hoveredCoord.r, hoveredCoord.c);
    const val = kb.getRescueValue(hoveredCoord.r, hoveredCoord.c);
    const legal = legalMoves.find((m) => m.to.r === hoveredCoord.r && m.to.c === hoveredCoord.c);
    return {
      coord: hoveredCoord,
      text: isBlocked
        ? 'Blocked'
        : legal
          ? `Legal ${legal.dir}${val > 0 ? ` (+${val})` : ''}`
          : val > 0
            ? `Site +${val}`
            : 'Open',
    };
  }, [hoveredCoord, kb, legalMoves]);

  const cameraOptions: Array<{ id: CameraPreset; label: string }> = [
    { id: 'isometric', label: 'Iso' },
    { id: 'topdown', label: 'Top' },
    { id: 'low', label: 'Low' },
    { id: 'followA', label: 'Track A' },
    { id: 'followB', label: 'Track B' },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-[#0a0f16] text-slate-100">
      {/* Strict 3-Zone Top Navigation Bar */}
      <header className="h-14 shrink-0 border-b border-white/[0.07] bg-[#0a0f16] px-5 md:px-8 flex items-center justify-between gap-8 z-30">
        {/* Zone 1: Single-element brand wordmark */}
        <button
          onClick={() => setActiveTab('arena')}
          className="text-lg font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0 cursor-pointer"
          style={{ fontFamily: 'var(--font-display)' }}
        >
          AeroLogic
        </button>

        {/* Zone 2: 5 concise single-line nav links */}
        <nav className="hidden md:flex items-center gap-6 text-sm font-medium">
          {NAV_ITEMS.map((item) => {
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative py-1 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active ? 'text-slate-100' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {item.label}
                {active && (
                  <motion.span
                    layoutId="nav-underline"
                    className="absolute left-0 right-0 -bottom-[17px] h-[2px] bg-amber-400"
                    transition={{ type: 'spring', stiffness: 460, damping: 36 }}
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: 1 primary action button */}
        <button
          onClick={() => setExportOpen(true)}
          className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          Export Files
        </button>
      </header>

      {/* Mobile compact nav strip */}
      <div className="md:hidden flex items-center gap-1 overflow-x-auto px-3 py-2 border-b border-white/[0.06] bg-[#0d141e]">
        {NAV_ITEMS.map((item) => (
          <button
            key={item.id}
            onClick={() => setActiveTab(item.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap shrink-0 ${
              activeTab === item.id
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-400'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {/* Main Content */}
      <main className="flex-1 relative">
        <AnimatePresence mode="wait">
          {activeTab === 'arena' && (
            <motion.div
              key="arena"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              className="relative w-full h-[calc(100dvh-56px)] min-h-[500px] overflow-hidden"
            >
              {/* Unobstructed 3D WebGL Viewport */}
              <DroneArena3D
                config={config}
                state={state}
                legalMoves={legalMoves}
                recommendedMove={currentRecommendation?.bestTo ?? null}
                interactive={isHumanTurn || playMode === 'free-play'}
                cameraPreset={cameraPreset}
                atmosphere={atmosphere}
                autoOrbit={autoOrbit}
                gameOver={gameOverInfo.isOver}
                onCellClick={handleCellClick3D}
                onCellHover={setHoveredCoord}
                onUserOrbit={() => setAutoOrbit(false)}
              />

              {/* Compact Top-Left Score & State Readout (single horizontal strip on desktop) */}
              <div className="pointer-events-none absolute top-3.5 left-4 md:left-6 z-20 flex flex-wrap items-center gap-2 max-w-[calc(100vw-2rem)]">
                <div className="bg-[rgba(10,15,22,0.86)] border border-white/[0.1] rounded-xl px-4 py-2 flex items-center gap-4">
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] text-amber-400 font-medium">A</span>
                    <span className="text-lg font-semibold font-mono text-slate-100 tabular-nums">
                      {state.scoreA}
                    </span>
                  </div>
                  <div className="h-5 w-px bg-white/[0.12]" />
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] text-sky-400 font-medium">B</span>
                    <span className="text-lg font-semibold font-mono text-slate-100 tabular-nums">
                      {state.scoreB}
                    </span>
                  </div>
                  <div className="h-5 w-px bg-white/[0.12]" />
                  <div className="flex items-baseline gap-1.5">
                    <span className="text-[11px] text-slate-400 font-medium">Diff</span>
                    <span
                      className={`text-lg font-semibold font-mono tabular-nums ${
                        utility > 0
                          ? 'text-amber-400'
                          : utility < 0
                            ? 'text-sky-400'
                            : 'text-emerald-400'
                      }`}
                    >
                      {utility > 0 ? `+${utility}` : utility}
                    </span>
                  </div>
                </div>

                <div className="bg-[rgba(10,15,22,0.82)] border border-white/[0.08] rounded-xl px-3.5 py-2 flex items-center gap-2 text-xs text-slate-300 font-mono">
                  <span className="text-slate-100 font-medium">{config.name}</span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>
                    {gameOverInfo.isOver
                      ? 'Finished'
                      : `Turn ${state.currentPlayer}`}
                  </span>
                  <span aria-hidden="true" className="text-slate-600">·</span>
                  <span>{state.turnsRemaining} left</span>
                  {!gameOverInfo.isOver && currentRecommendation?.bestMove && (
                    <>
                      <span aria-hidden="true" className="text-slate-600 hidden sm:inline">·</span>
                      <span className="text-emerald-400 hidden sm:inline">
                        Best: {currentRecommendation.bestMove}
                        {currentRecommendation.bestTo ? ` ${formatCoord(currentRecommendation.bestTo)}` : ''}
                      </span>
                    </>
                  )}
                </div>
              </div>

              {/* Quiet Top-Right Legend / Cell Hover Readout */}
              <div
                className={`pointer-events-none items-center gap-3 absolute top-3.5 right-6 z-20 bg-[rgba(10,15,22,0.82)] border border-white/[0.08] rounded-xl px-3.5 py-2 text-xs font-mono text-slate-300 ${
                  hoverInfo ? 'hidden md:flex' : 'hidden xl:flex'
                }`}
              >
                {hoverInfo ? (
                  <span>
                    {formatCoord(hoverInfo.coord)} · {hoverInfo.text}
                  </span>
                ) : (
                  <>
                    <span className="text-amber-300">Amber: Team A</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-sky-300">Cyan: Team B</span>
                    <span aria-hidden="true" className="text-slate-600">·</span>
                    <span className="text-emerald-300">Survivors (+2 to +5)</span>
                  </>
                )}
              </div>

              {/* Toast Feedback */}
              <AnimatePresence>
                {toastMsg && (
                  <motion.div
                    initial={{ opacity: 0, y: -8 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -8 }}
                    className="pointer-events-none absolute top-4 left-1/2 -translate-x-1/2 z-30 bg-[rgba(17,25,35,0.95)] border border-amber-400/35 text-xs font-medium text-slate-100 px-4 py-2 rounded-lg"
                  >
                    {toastMsg}
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Game Over Summary Banner */}
              <AnimatePresence>
                {gameOverInfo.isOver && (
                  <motion.div
                    initial={{ opacity: 0, y: 12 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: 8 }}
                    className="absolute bottom-[132px] left-1/2 -translate-x-1/2 z-20 bg-[rgba(17,25,35,0.96)] border border-emerald-500/40 rounded-xl px-5 py-3 flex flex-wrap items-center justify-center gap-4 max-w-[92vw]"
                  >
                    <div className="text-xs md:text-sm font-medium text-slate-100">
                      <span className="font-semibold text-emerald-400">
                        {utility > 0
                          ? 'Team A Wins'
                          : utility < 0
                            ? 'Team B Wins'
                            : 'Draw Game'}
                      </span>
                      <span className="text-slate-400 mx-2">·</span>
                      <span className="font-mono">
                        Final Score {state.scoreA}–{state.scoreB} (Utility {utility > 0 ? `+${utility}` : utility})
                      </span>
                      <span className="text-slate-400 mx-2">·</span>
                      <span className="text-slate-300">
                        {gameOverInfo.reason === 'double_pass' ? '2 consecutive passes' : `${config.maxTurns} turns exhausted`}
                      </span>
                      <span className="text-slate-500 hidden md:inline mx-2">·</span>
                      <span className="text-sky-300 hidden md:inline">
                        Drones returned to Safe-Haven camps (visual epilogue)
                      </span>
                    </div>
                    <button
                      onClick={handleReset}
                      className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Play Again
                    </button>
                    <button
                      onClick={() => setActiveTab('tree')}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg bg-white/[0.08] hover:bg-white/[0.14] text-slate-100 cursor-pointer whitespace-nowrap shrink-0"
                    >
                      Inspect Tree
                    </button>
                  </motion.div>
                )}
              </AnimatePresence>

              {/* Toggleable Slide-Over Move History Drawer */}
              <AnimatePresence>
                {historyDrawerOpen && (
                  <motion.aside
                    initial={{ opacity: 0, x: 24 }}
                    animate={{ opacity: 1, x: 0 }}
                    exit={{ opacity: 0, x: 24 }}
                    transition={{ duration: 0.2 }}
                    className="absolute top-16 right-4 md:right-6 bottom-[120px] w-80 max-w-[90vw] z-20 bg-[rgba(17,25,35,0.96)] border border-white/[0.1] rounded-xl flex flex-col overflow-hidden"
                  >
                    <div className="flex items-center justify-between px-4 py-3 border-b border-white/[0.08]">
                      <h2 className="text-xs font-semibold text-slate-100">Move & State Log</h2>
                      <button
                        onClick={() => setHistoryDrawerOpen(false)}
                        aria-label="Close history"
                        className="p-1 rounded text-slate-400 hover:text-slate-100 cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-3 space-y-2">
                      {history.length === 0 ? (
                        <p className="text-xs text-slate-500 text-center py-6">
                          Step or play the simulation to record Prolog-validated transitions.
                        </p>
                      ) : (
                        history.map((rec) => (
                          <div
                            key={rec.turnNumber}
                            className="bg-[#0a0f16] border border-white/[0.06] rounded-lg px-3 py-2 text-xs space-y-0.5"
                          >
                            <div className="flex items-center justify-between font-mono">
                              <span
                                className={
                                  rec.player === 'A' ? 'text-amber-400 font-semibold' : 'text-sky-400 font-semibold'
                                }
                              >
                                T{rec.turnNumber} · Team {rec.player} {rec.action}
                              </span>
                              <span className="text-emerald-400">
                                {rec.reward > 0 ? `+${rec.reward}` : '0'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between text-[11px] font-mono text-slate-400">
                              <span>
                                {formatCoord(rec.from)} → {formatCoord(rec.to)}
                              </span>
                              <span>
                                {rec.scoreA}–{rec.scoreB} (u={rec.utility > 0 ? `+${rec.utility}` : rec.utility})
                              </span>
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </motion.aside>
                )}
              </AnimatePresence>

              {/* Unified Collapsible Bottom Command Dock (single-row on desktop, zero viewport occlusion) */}
              <div className="absolute bottom-3.5 left-1/2 -translate-x-1/2 z-20 flex flex-col items-center w-[min(1180px,96vw)]">
                <button
                  onClick={() => setDockOpen((v) => !v)}
                  className="mb-1 inline-flex items-center gap-1.5 px-3 py-1 rounded-t-lg bg-[rgba(17,25,35,0.92)] border border-white/[0.1] border-b-0 text-[11px] font-medium text-slate-300 hover:text-slate-100 cursor-pointer"
                >
                  {dockOpen ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
                  {dockOpen ? 'Hide Controls' : 'Show Controls'}
                </button>

                <AnimatePresence initial={false}>
                  {dockOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 18 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 18 }}
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full bg-[rgba(17,25,35,0.94)] border border-white/[0.1] rounded-2xl px-3.5 py-2.5 flex flex-wrap lg:flex-nowrap items-center justify-between gap-2.5 shadow-2xl"
                    >
                      {/* Scenario Selector */}
                      <div className="flex items-center gap-2">
                        <label htmlFor="scenario-select" className="sr-only">
                          Scenario
                        </label>
                        <select
                          id="scenario-select"
                          value={config.id}
                          onChange={(e) => {
                            const found = SCENARIOS.find((s) => s.id === e.target.value);
                            if (found) handleLoadScenario(found);
                          }}
                          className="bg-[#0a0f16] border border-white/[0.1] text-xs font-medium text-slate-100 rounded-lg px-2.5 py-2 outline-none focus:border-amber-400/60 cursor-pointer"
                        >
                          {SCENARIOS.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                            </option>
                          ))}
                          {config.id === 'custom' && <option value="custom">Custom Grid</option>}
                        </select>

                        <select
                          aria-label="Play mode"
                          value={playMode}
                          onChange={(e) => {
                            setIsPlaying(false);
                            setPlayMode(e.target.value as PlayMode);
                          }}
                          className="bg-[#0a0f16] border border-white/[0.1] text-xs font-medium text-slate-200 rounded-lg px-2.5 py-2 outline-none focus:border-amber-400/60 cursor-pointer"
                        >
                          <option value="ai-vs-ai">AI vs AI</option>
                          <option value="human-a">Play Team A</option>
                          <option value="human-b">Play Team B</option>
                          <option value="free-play">Free Play</option>
                        </select>

                        {playMode === 'ai-vs-ai' && (
                          <select
                            aria-label="Team A agent"
                            value={agentA}
                            onChange={(e) => setAgentA(e.target.value as AgentType)}
                            className="hidden sm:block bg-[#0a0f16] border border-amber-500/30 text-xs font-medium text-amber-300 rounded-lg px-2 py-2 outline-none cursor-pointer"
                            title="Team A Agent"
                          >
                            <option value="alphabeta">A: Alpha-Beta</option>
                            <option value="minimax">A: Minimax</option>
                            <option value="greedy">A: Greedy</option>
                          </select>
                        )}
                        {playMode === 'ai-vs-ai' && (
                          <select
                            aria-label="Team B agent"
                            value={agentB}
                            onChange={(e) => setAgentB(e.target.value as AgentType)}
                            className="hidden sm:block bg-[#0a0f16] border border-sky-500/30 text-xs font-medium text-sky-300 rounded-lg px-2 py-2 outline-none cursor-pointer"
                            title="Team B Agent"
                          >
                            <option value="alphabeta">B: Alpha-Beta</option>
                            <option value="minimax">B: Minimax</option>
                            <option value="greedy">B: Greedy</option>
                          </select>
                        )}
                      </div>

                      {/* Playback & Forced Pass Controls */}
                      <div className="flex items-center gap-1.5">
                        {isHumanTurn && legalMoves.length === 0 ? (
                          <button
                            onClick={() => executeAction('Pass', 'forced_pass')}
                            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                          >
                            Pass Turn (No Moves)
                          </button>
                        ) : (
                          <>
                            <button
                              onClick={() => setIsPlaying((p) => !p)}
                              disabled={gameOverInfo.isOver || playMode !== 'ai-vs-ai'}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-amber-500 hover:bg-amber-400 disabled:opacity-40 text-slate-950 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                            >
                              {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                              {isPlaying ? 'Pause' : 'Simulate'}
                            </button>
                            <button
                              onClick={stepAi}
                              disabled={gameOverInfo.isOver}
                              title="Step AI move"
                              className="inline-flex items-center gap-1 px-3 py-2 text-xs font-medium bg-white/[0.06] hover:bg-white/[0.12] disabled:opacity-40 text-slate-100 rounded-lg cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <SkipForward className="w-3.5 h-3.5" />
                              Step
                            </button>
                          </>
                        )}

                        <button
                          onClick={handleReset}
                          title="Reset simulation"
                          aria-label="Reset simulation"
                          className="p-2 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 rounded-lg cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                      </div>

                      {/* Camera Presets + Utility Icons */}
                      <div className="flex items-center gap-1.5">
                        <div className="hidden lg:flex items-center gap-0.5 p-0.5 bg-[#0a0f16] rounded-lg border border-white/[0.06]">
                          {cameraOptions.map((opt) => (
                            <button
                              key={opt.id}
                              onClick={() => {
                                setAutoOrbit(false);
                                setCameraPreset(opt.id);
                              }}
                              className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                                cameraPreset === opt.id && !autoOrbit
                                  ? 'bg-sky-500/20 text-sky-300'
                                  : 'text-slate-400 hover:text-slate-200'
                              }`}
                            >
                              {opt.label}
                            </button>
                          ))}
                          <button
                            onClick={() => setAutoOrbit((v) => !v)}
                            className={`px-2 py-1 text-[11px] font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                              autoOrbit
                                ? 'bg-amber-500/25 text-amber-300'
                                : 'text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            Orbit
                          </button>
                        </div>

                        <button
                          onClick={() => setAtmosphere((m) => (m === 'night' ? 'dusk' : 'night'))}
                          aria-label={atmosphere === 'dusk' ? 'Switch to Night lighting' : 'Switch to Dusk lighting'}
                          title={atmosphere === 'dusk' ? 'Switch to Night lighting' : 'Switch to Dusk lighting'}
                          className="p-2 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 rounded-lg cursor-pointer"
                        >
                          {atmosphere === 'dusk' ? (
                            <Sun className="w-3.5 h-3.5 text-amber-300" />
                          ) : (
                            <Moon className="w-3.5 h-3.5 text-sky-300" />
                          )}
                        </button>

                        <button
                          onClick={() => setHistoryDrawerOpen((v) => !v)}
                          aria-label="Toggle move log"
                          title="Move Log"
                          className={`p-2 rounded-lg cursor-pointer transition-colors ${
                            historyDrawerOpen
                              ? 'bg-sky-500 text-slate-950'
                              : 'bg-white/[0.06] hover:bg-white/[0.12] text-slate-200'
                          }`}
                        >
                          <History className="w-3.5 h-3.5" />
                        </button>

                        <button
                          onClick={toggleSound}
                          aria-label={soundEnabled ? 'Mute sound' : 'Enable sound'}
                          title={soundEnabled ? 'Mute sound' : 'Enable sound'}
                          className="p-2 bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 rounded-lg cursor-pointer"
                        >
                          {soundEnabled ? <Volume2 className="w-3.5 h-3.5 text-emerald-400" /> : <VolumeX className="w-3.5 h-3.5" />}
                        </button>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            </motion.div>
          )}

          {activeTab === 'logic' && (
            <LogicLabView key="logic" config={config} state={state} />
          )}

          {activeTab === 'tree' && (
            <SearchTreeView
              key="tree"
              config={config}
              initialState={initialState}
              minimax={initialMinimax}
              alphabeta={initialAlphaBeta}
            />
          )}

          {activeTab === 'scenarios' && (
            <ScenariosView
              key="scenarios"
              activeConfig={config}
              onSelectScenario={handleLoadScenario}
            />
          )}

          {activeTab === 'report' && (
            <ReportView
              key="report"
              config={config}
              minimax={initialMinimax}
              alphabeta={initialAlphaBeta}
              teamMembers={teamMembers}
              onUpdateMembers={setTeamMembers}
            />
          )}
        </AnimatePresence>
      </main>

      <ExportModal
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        config={config}
        minimax={initialMinimax}
        alphabeta={initialAlphaBeta}
        teamMembers={teamMembers}
      />
    </div>
  );
}
