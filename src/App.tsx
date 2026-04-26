/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Brain, Timer, Trophy, RotateCcw, Play, CheckCircle2, XCircle, Loader2 } from 'lucide-react';
import { GoogleGenAI, Type } from "@google/genai";
import { sounds } from './services/soundService';

// --- Types & Constants ---

type GameState = 'START' | 'DIFFICULTY' | 'PLAYING' | 'GAMEOVER';
type DifficultyLevel = 'EASY' | 'MEDIUM' | 'HARD';

interface Question {
  id: number;
  text: string;
  options: string[];
  correctAnswer: number;
  category: string;
  difficulty: DifficultyLevel;
  explanation?: string;
}

const ai = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });

const STATIC_QUESTIONS: Question[] = [
  // EASY
  {
    id: 1,
    text: "What is 15 + 27?",
    options: ["32", "42", "44", "52"],
    correctAnswer: 1,
    category: "Mathematics",
    difficulty: "EASY",
    explanation: "15 + 27 = 42. Base-10 logical summation complete."
  },
  {
    id: 2,
    text: "Which of these is a Python data type?",
    options: ["Float", "Car", "Window", "House"],
    correctAnswer: 0,
    category: "Python Syntax",
    difficulty: "EASY",
    explanation: "'Float' represents floating-point real numbers in Python memory."
  },
  {
    id: 3,
    text: "What does AI stand for?",
    options: ["Auto Index", "Artificial Intelligence", "Advanced Info", "Array Item"],
    correctAnswer: 1,
    category: "Artificial Intelligence",
    difficulty: "EASY",
    explanation: "Artificial Intelligence is the simulation of human intelligence by machines."
  },
  // MEDIUM
  {
    id: 6,
    text: "What is the result of 2 ** 4 in Python?",
    options: ["8", "16", "32", "6"],
    correctAnswer: 1,
    category: "Python Syntax",
    difficulty: "MEDIUM"
  },
  {
    id: 7,
    text: "What is 'Supervised Learning'?",
    options: ["Learning without labels", "Learning with labeled data", "Learning from mistakes only", "Learning without a computer"],
    correctAnswer: 1,
    category: "Artificial Intelligence",
    difficulty: "MEDIUM"
  },
  // HARD
  {
    id: 11,
    text: "What is the time complexity of binary search?",
    options: ["O(n)", "O(log n)", "O(n^2)", "O(1)"],
    correctAnswer: 1,
    category: "AI & Logic",
    difficulty: "HARD"
  }
];

const DIFFICULTY_SETTINGS: Record<DifficultyLevel, { timer: number; name: string; color: string; desc: string }> = {
  EASY: { timer: 15, name: 'Easy', color: 'text-green-400', desc: 'Relaxed pace for basic concepts.' },
  MEDIUM: { timer: 10, name: 'Medium', color: 'text-cyan-400', desc: 'Standard speed. The intended experience.' },
  HARD: { timer: 6, name: 'Hard', color: 'text-red-500', desc: 'Hyper-speed. Only for experts.' },
};

// --- Components ---

const ParticleBurst = ({ color, count = 24 }: { color: string; count?: number }) => {
  return (
    <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-50">
      {Array.from({ length: count }).map((_, i) => {
        const angle = (i / count) * Math.PI * 2;
        const velocity = 50 + Math.random() * 200;
        return (
          <motion.div
            key={i}
            initial={{ scale: 0, x: 0, y: 0, opacity: 1 }}
            animate={{
              scale: [0, 2.5, 0],
              x: Math.cos(angle) * velocity,
              y: Math.sin(angle) * velocity,
              opacity: 0,
            }}
            transition={{ duration: 0.6, ease: "easeOut" }}
            className={`absolute w-1.5 h-1.5 rounded-full ${color}`}
            style={{ boxShadow: `0 0 15px ${color}` }}
          />
        );
      })}
    </div>
  );
};

const FlashOverlay = ({ color }: { color: string | null }) => (
  <AnimatePresence>
    {color && (
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 0.2, 0] }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.4 }}
        className={`fixed inset-0 pointer-events-none z-[100] ${
          color === 'correct' ? 'bg-green-500' : 'bg-red-500'
        }`}
      />
    )}
  </AnimatePresence>
);

const ScorePopup = ({ value }: { value: string }) => (
  <motion.div
    initial={{ y: 0, opacity: 0, scale: 0.5 }}
    animate={{ y: -60, opacity: 1, scale: 1.2 }}
    exit={{ opacity: 0 }}
    transition={{ duration: 0.6 }}
    className="absolute -top-10 left-1/2 -translate-x-1/2 p-2 bg-green-500 text-black font-black rounded-lg text-sm z-50 shadow-[0_0_20px_rgba(34,197,94,0.5)]"
  >
    {value}
  </motion.div>
);

export default function App() {
  const [gameState, setGameState] = useState<GameState>('START');
  const [difficulty, setDifficulty] = useState<DifficultyLevel>('MEDIUM');
  const [activeQuestions, setActiveQuestions] = useState<Question[]>([]);
  const [score, setScore] = useState(0);
  const [currentIdx, setCurrentIdx] = useState(0);
  const [timeLeft, setTimeLeft] = useState(10);
  const [selectedIdx, setSelectedIdx] = useState<number | null>(null);
  const [isCorrect, setIsCorrect] = useState<boolean | null>(null);
  const [feedbackKey, setFeedbackKey] = useState(0);
  const [isGenerating, setIsGenerating] = useState(false);
  const [showFlash, setShowFlash] = useState<'correct' | 'incorrect' | null>(null);
  
  const timerRef = useRef<NodeJS.Timeout | null>(null);

  const generateGeminiQuestions = async (level: DifficultyLevel) => {
    try {
      const response = await ai.models.generateContent({
        model: "gemini-3-flash-preview",
        contents: `Generate 10 highly engaging, unique quiz questions for a high-tech cyberpunk game.
        Topics: Mathematics, AI Logic, and Python concepts.
        Difficulty: ${level}.
        Format Variety: Mix "Multiple Choice", "True/False", and "Fill in the blank" (all provided with 4 options, 1 correct index).
        Requirement: Include a concise, 1-sentence "explanation" for the correct answer.`,
        config: {
          responseMimeType: "application/json",
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                id: { type: Type.INTEGER },
                text: { type: Type.STRING },
                options: { type: Type.ARRAY, items: { type: Type.STRING } },
                correctAnswer: { type: Type.INTEGER, description: "Correct option index (0-3)" },
                category: { type: Type.STRING },
                difficulty: { type: Type.STRING },
                explanation: { type: Type.STRING }
              },
              required: ["id", "text", "options", "correctAnswer", "category", "difficulty", "explanation"]
            }
          }
        }
      });
      
      const questions = JSON.parse(response.text);
      return questions as Question[];
    } catch (error) {
      console.error("Gemini Generation Failed:", error);
      return null;
    }
  };

  const selectDifficulty = async (level: DifficultyLevel) => {
    sounds.playClick();
    setIsGenerating(true);
    setDifficulty(level);
    
    // Try to get live questions
    const liveQuestions = await generateGeminiQuestions(level);
    
    let quizSet: Question[];
    if (liveQuestions && liveQuestions.length > 0) {
      quizSet = liveQuestions;
    } else {
      // Fallback
      quizSet = STATIC_QUESTIONS.filter(q => q.difficulty === level);
    }
    
    setActiveQuestions(quizSet.sort(() => Math.random() - 0.5));
    setIsGenerating(false);
    sounds.playStart();
    setGameState('PLAYING');
    setScore(0);
    setCurrentIdx(0);
    setTimeLeft(DIFFICULTY_SETTINGS[level].timer);
    setSelectedIdx(null);
    setIsCorrect(null);
  };

  const startNewGame = () => {
    sounds.playClick();
    setGameState('DIFFICULTY');
  };

  const endGame = useCallback(() => {
    sounds.playGameOver();
    setGameState('GAMEOVER');
    if (timerRef.current) clearInterval(timerRef.current);
  }, []);

  const nextQuestion = useCallback(() => {
    if (currentIdx + 1 < activeQuestions.length) {
      setCurrentIdx(idx => idx + 1);
      setTimeLeft(DIFFICULTY_SETTINGS[difficulty].timer);
      setSelectedIdx(null);
      setIsCorrect(null);
      setFeedbackKey(prev => prev + 1); // Reset feedback for new question
    } else {
      endGame();
    }
  }, [currentIdx, endGame, activeQuestions.length, difficulty]);

  const handleAnswer = (idx: number) => {
    if (selectedIdx !== null) return;

    setSelectedIdx(idx);
    const correct = idx === activeQuestions[currentIdx].correctAnswer;
    setIsCorrect(correct);

    if (timerRef.current) clearInterval(timerRef.current);

    if (correct) {
      sounds.playCorrect();
      setScore(s => s + 10);
      setShowFlash('correct');
      setTimeout(() => setShowFlash(null), 400);
      setTimeout(() => {
        nextQuestion();
      }, 1500); // Slightly more time to read explanation
    } else {
      sounds.playIncorrect();
      setShowFlash('incorrect');
      setTimeout(() => setShowFlash(null), 400);
      setTimeout(() => {
        endGame();
      }, 1500);
    }
  };

  useEffect(() => {
    if (gameState === 'PLAYING' && selectedIdx === null) {
      timerRef.current = setInterval(() => {
        setTimeLeft(t => {
          const next = t - 0.1;
          if (next <= 0.1) {
            sounds.playIncorrect();
            endGame();
            return 0;
          }
          // Only play tick on full seconds
          if (Math.ceil(t) !== Math.ceil(next)) {
            sounds.playTimerTick(next <= 3);
          }
          return next;
        });
      }, 100);
    }

    return () => {
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [gameState, selectedIdx, endGame]);

  return (
    <div className="min-h-screen bg-[#020617] text-white font-sans selection:bg-cyan-500/30 overflow-hidden relative">
      {/* Background Decorative Elements */}
      <div className="absolute inset-0 w-full h-full pointer-events-none z-0">
        <div className="absolute inset-0 bg-[radial-gradient(circle_at_center,#0f172a_0%,#020617_100%)]" />
        
        {/* Circuit Pattern SVG */}
        <svg className="absolute inset-0 w-full h-full opacity-10 pointer-events-none" viewBox="0 0 1024 768" preserveAspectRatio="xMidYMid slice">
          <path d="M0 100h200v200M1024 600h-200v-100M500 0v100h100M400 768v-100h-100" stroke="#00f2ff" fill="none" strokeWidth="2" />
        </svg>

        <div className="absolute top-[-20%] left-[-10%] w-[600px] h-[600px] bg-cyan-900/10 blur-[120px] rounded-full" />
        <div className="absolute bottom-[-20%] right-[-10%] w-[600px] h-[600px] bg-blue-900/10 blur-[120px] rounded-full" />
      </div>

      <main className="relative z-10 w-full max-w-4xl mx-auto px-6 py-12 flex flex-col min-h-screen justify-center">
        <FlashOverlay color={showFlash} />
        <AnimatePresence mode="wait">
          {gameState === 'START' && (
            <motion.div
              key="start"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="text-center space-y-12"
              id="start-screen"
            >
              <div className="space-y-4">
                <h1 className="text-7xl md:text-9xl font-black tracking-tighter text-neon">
                  CYBERBRAIN
                </h1>
                <p className="text-cyan-400 font-mono tracking-[0.4em] text-sm uppercase">The Knowledge Rush: Protocol v1.0</p>
              </div>

              <div className="glass-panel p-10 max-w-lg mx-auto">
                <p className="text-slate-400 text-lg leading-relaxed font-light">
                  Test your cognitive processing in Mathematics, Artificial Intelligence, and Python syntax.
                </p>
              </div>

              <button
                onClick={startNewGame}
                className="neon-btn text-xl"
                id="start-button"
              >
                INITIALIZE STREAM
              </button>
            </motion.div>
          )}

          {isGenerating && (
            <motion.div
              key="loading"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="flex flex-col items-center justify-center space-y-6 pt-20"
            >
              <div className="relative">
                <Loader2 className="w-16 h-16 text-cyan-400 animate-spin" />
                <motion.div 
                  initial={{ opacity: 0.5, scale: 0.8 }}
                  animate={{ opacity: [0.2, 0.5, 0.2], scale: [0.8, 1.2, 0.8] }}
                  transition={{ repeat: Infinity, duration: 2 }}
                  className="absolute inset-0 bg-cyan-400/20 blur-xl rounded-full"
                />
              </div>
              <div className="text-center space-y-2">
                <h2 className="text-2xl font-black uppercase tracking-widest text-white animate-pulse">Establishing Neural Link</h2>
                <p className="text-slate-500 font-mono text-xs uppercase tracking-[0.2em]">Compiling Logic Modules for {difficulty} Difficulty...</p>
              </div>
            </motion.div>
          )}

          {!isGenerating && gameState === 'DIFFICULTY' && (
            <motion.div
              key="difficulty"
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -20 }}
              className="text-center space-y-10"
              id="difficulty-screen"
            >
              <div className="space-y-2">
                <h2 className="text-4xl font-bold tracking-tight text-white uppercase">Select Intensity</h2>
                <p className="text-slate-500 font-mono text-xs uppercase tracking-widest">Protocol tuning required</p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-6 max-w-4xl mx-auto">
                {(Object.entries(DIFFICULTY_SETTINGS) as [DifficultyLevel, typeof DIFFICULTY_SETTINGS['EASY']][]).map(([level, settings]) => (
                  <motion.button
                    key={level}
                    whileHover={{ y: -5, borderColor: '#00f2ff', backgroundColor: 'rgba(0,242,255,0.05)' }}
                    whileTap={{ scale: 0.98 }}
                    onClick={() => selectDifficulty(level)}
                    className="glass-panel p-8 flex flex-col items-center gap-4 text-center group cursor-pointer"
                  >
                    <span className={`text-2xl font-black uppercase tracking-tighter ${settings.color} group-hover:scale-110 transition-transform`}>
                      {settings.name}
                    </span>
                    <div className="space-y-2">
                      <p className="text-slate-400 text-sm leading-snug">
                        {settings.desc}
                      </p>
                      <p className="text-[10px] font-mono text-slate-600 bg-white/5 py-1 px-3 rounded-full inline-block">
                        TIMER: {settings.timer}s
                      </p>
                    </div>
                  </motion.button>
                ))}
              </div>

              <button
                onClick={() => setGameState('START')}
                className="text-slate-500 hover:text-white transition-colors text-sm uppercase tracking-widest font-bold"
              >
                Back to base
              </button>
            </motion.div>
          )}

          {gameState === 'PLAYING' && activeQuestions.length > 0 && (
            <motion.div
              key="game"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 1.02 }}
              className="space-y-8"
              id="game-screen"
            >
              <div className="flex justify-between items-end px-4">
                <div className="space-y-1 font-mono">
                  <span className="text-slate-500 uppercase text-[10px] block leading-none">System Score</span>
                  <span className="text-4xl font-bold text-cyan-400 leading-none">
                    {score.toString().padStart(4, '0')}
                  </span>
                </div>
                <div className="text-center hidden md:block">
                  <span className="text-slate-500 uppercase text-[10px] block font-mono">Intensity</span>
                  <span className={`text-lg font-bold uppercase tracking-widest ${DIFFICULTY_SETTINGS[difficulty].color}`}>
                    {difficulty}
                  </span>
                </div>
                <div className="text-right space-y-1 font-mono">
                  <span className="text-slate-500 uppercase text-[10px] block leading-none">Status</span>
                  <span className="text-xl text-green-400 leading-none uppercase flex items-center gap-2 justify-end">
                    <div className="w-2 h-2 rounded-full bg-green-500 animate-pulse" />
                    ACTIVE_LINK
                  </span>
                </div>
              </div>

              <div className="glass-panel p-10 md:p-14 relative overflow-hidden">
                {/* Timer Bar */}
                <div className="h-1.5 w-full bg-white/10 rounded-full overflow-hidden mb-12">
                  <motion.div
                    initial={false}
                    animate={{ 
                      width: `${(timeLeft / DIFFICULTY_SETTINGS[difficulty].timer) * 100}%`,
                      background: timeLeft < 3 
                        ? 'linear-gradient(90deg, #ef4444, #f87171)' 
                        : 'linear-gradient(90deg, #0ea5e9, #00f2ff)'
                    }}
                    transition={{ duration: 0.1, ease: "linear" }}
                    className="h-full"
                  />
                </div>

                <div className="mb-10">
                  <div className="flex flex-wrap gap-3 mb-6">
                    <span className="bg-cyan-500/10 text-cyan-400 px-3 py-1 rounded text-[10px] font-mono border border-cyan-500/20 inline-block uppercase tracking-widest">
                      {activeQuestions[currentIdx].category}
                    </span>
                    <span className="bg-white/5 text-slate-400 px-3 py-1 rounded text-[10px] font-mono border border-white/10 inline-block uppercase tracking-widest">
                      GATE {currentIdx + 1} / {activeQuestions.length}
                    </span>
                  </div>
                  <h2 className="text-3xl md:text-4xl font-medium leading-tight text-white mb-2">
                    {activeQuestions[currentIdx].text}
                  </h2>
                  <AnimatePresence>
                    {selectedIdx !== null && activeQuestions[currentIdx].explanation && (
                      <motion.p
                        initial={{ opacity: 0, y: 10 }}
                        animate={{ opacity: 1, y: 0 }}
                        className={`text-sm font-mono mt-4 p-4 border rounded-lg ${
                          isCorrect ? 'bg-green-500/5 border-green-500/20 text-green-400' : 'bg-red-500/5 border-red-500/20 text-red-400'
                        }`}
                      >
                        <span className="uppercase font-black mr-2">Logic:</span>
                        {activeQuestions[currentIdx].explanation}
                      </motion.p>
                    )}
                  </AnimatePresence>
                </div>

                {/* Options Grid */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {activeQuestions[currentIdx].options.map((option, idx) => {
                    const isSelected = selectedIdx === idx;
                    const isCorrectAnswer = activeQuestions[currentIdx].correctAnswer === idx;
                    
                    let extraClasses = '';
                    if (selectedIdx !== null) {
                      if (isSelected) {
                        extraClasses = isCorrect ? 'bg-green-500/20 border-green-500 text-green-400' : 'bg-red-500/20 border-red-500 text-red-400';
                      } else if (isCorrectAnswer) {
                        extraClasses = 'bg-green-500/20 border-green-500/50 text-green-400/80';
                      } else {
                        extraClasses = 'opacity-30';
                      }
                    }

                    return (
                      <motion.div key={idx} className="relative">
                        <AnimatePresence>
                          {selectedIdx === idx && isCorrect && (
                            <>
                              <ParticleBurst color="#22c55e" />
                              <ScorePopup value="+10" />
                            </>
                          )}
                        </AnimatePresence>
                        
                        <motion.button
                          key={`${feedbackKey}-${idx}`}
                          whileHover={selectedIdx === null ? { x: 5, backgroundColor: 'rgba(0,242,255,0.1)', borderColor: '#00f2ff' } : {}}
                          whileTap={selectedIdx === null ? { scale: 0.98 } : {}}
                          animate={selectedIdx === idx ? (
                            isCorrect 
                              ? { scale: [1, 1.05, 1], transition: { duration: 0.3 } }
                              : { x: [0, -10, 10, -10, 10, 0], transition: { duration: 0.4 } }
                          ) : {}}
                          onClick={() => handleAnswer(idx)}
                          disabled={selectedIdx !== null}
                          className={`w-full p-6 text-left bg-white/5 border border-white/10 rounded-xl text-lg transition-all duration-200 relative overflow-hidden ${extraClasses}`}
                        >
                          <div className="flex items-center justify-between gap-4 relative z-10">
                            <span className="font-medium text-inherit">{option}</span>
                            {selectedIdx !== null && isSelected && (
                              isCorrect ? <CheckCircle2 className="w-5 h-5 flex-shrink-0" /> : <XCircle className="w-5 h-5 flex-shrink-0" />
                            )}
                          </div>
                      
                          {/* Glowing Aura */}
                          <AnimatePresence>
                            {selectedIdx === idx && (
                              <motion.div
                                initial={{ opacity: 0 }}
                                animate={{ opacity: 1 }}
                                exit={{ opacity: 0 }}
                                className={`absolute inset-0 z-0 opacity-20 bg-gradient-to-r ${
                                  isCorrect ? 'from-green-500/40 to-transparent' : 'from-red-500/40 to-transparent'
                                }`}
                              />
                            )}
                          </AnimatePresence>
                        </motion.button>
                      </motion.div>
                    );
                  })}
                </div>
              </div>

              {/* Status Indicators */}
              <div className="flex justify-center gap-4 py-2">
                <div className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse" />
                <div className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse [animation-delay:0.2s]" />
                <div className="h-2 w-2 rounded-full bg-cyan-500 animate-pulse [animation-delay:0.4s]" />
              </div>
            </motion.div>
          )}

          {gameState === 'GAMEOVER' && (
            <motion.div
              key="gameover"
              initial={{ opacity: 0, scale: 0.98 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.98 }}
              className="text-center"
              id="gameover-screen"
            >
              <div className="glass-panel p-16 space-y-12 max-w-2xl mx-auto">
                <div className="space-y-4">
                  <h2 className="text-6xl md:text-7xl font-bold text-red-500 tracking-tighter">LINK SEVERED</h2>
                  <p className="text-slate-400 text-xl font-light italic">"Protocol terminated. Unauthorized logic detected."</p>
                </div>

                <div className="grid grid-cols-2 gap-8 py-8 border-y border-white/5">
                  <div className="space-y-1">
                    <span className="text-slate-500 uppercase block text-xs font-mono tracking-widest leading-none">Score</span>
                    <p className="text-6xl font-black text-white leading-none tracking-tighter">
                      {score}
                    </p>
                  </div>
                  <div className="space-y-1">
                    <span className="text-slate-500 uppercase block text-xs font-mono tracking-widest leading-none">Intensity</span>
                    <p className={`text-4xl font-black uppercase tracking-tighter leading-none pt-2 ${DIFFICULTY_SETTINGS[difficulty].color}`}>
                      {difficulty}
                    </p>
                  </div>
                </div>

                <div className="flex flex-col md:flex-row gap-6 justify-center">
                  <button
                    onClick={startNewGame}
                    className="neon-btn min-w-[200px]"
                    id="restart-button"
                  >
                    RE-INITIALIZE
                  </button>
                  <button
                    onClick={() => setGameState('START')}
                    className="px-10 py-4 bg-white/5 text-slate-400 font-semibold rounded-xl border border-white/10 hover:border-white/30 transition-all hover:text-white"
                  >
                    ABORT SESSION
                  </button>
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </main>

      {/* Footer Meta */}
      <footer className="absolute bottom-6 left-0 w-full text-center pointer-events-none opacity-20 z-0">
        <p className="text-[10px] font-mono tracking-[0.5em] text-slate-500 uppercase">
          System v2.0.26 // Neural Grid Active // Auth: {Math.random().toString(16).slice(2, 8).toUpperCase()}
        </p>
      </footer>
    </div>
  );
}
