import React from 'react';
import { 
  BookOpen, 
  Layers, 
  HelpCircle, 
  Gamepad2, 
  MessageSquareCode, 
  RotateCw,
  Volume2, 
  VolumeX, 
  Flame, 
  Trophy,
  Sparkles,
  GraduationCap
} from 'lucide-react';
import { ProcessedDocument, UserStats } from '../types';
import { sound } from '../utils/audio';

export type StudyMode = 'guide' | 'flashcards' | 'quiz' | 'arcade' | 'tutor' | 'plan' | 'analytics' | 'smaExam';

interface NavbarProps {
  currentMode: StudyMode;
  onSelectMode: (mode: StudyMode) => void;
  activeDoc: ProcessedDocument | null;
  documents: ProcessedDocument[];
  onSelectDoc: (doc: ProcessedDocument) => void;
  onOpenUpload: () => void;
  userStats: UserStats;
  isMuted: boolean;
  onToggleMute: () => void;
  page: 'courses' | 'study';
  onGoToCourses: () => void;
  hasLesson: boolean;
  studyScope?: 'lesson' | 'unit' | 'course';
  studyContextTitle?: string;
  parentUnitTitle?: string;
  isUpdatingBackground?: boolean;
}

export const Navbar: React.FC<NavbarProps> = ({
  currentMode,
  onSelectMode,
  activeDoc,
  documents,
  onSelectDoc,
  onOpenUpload,
  userStats,
  isMuted,
  onToggleMute,
  page,
  onGoToCourses,
  hasLesson,
  studyScope = 'lesson',
  studyContextTitle,
  parentUnitTitle,
  isUpdatingBackground
}) => {
  const modes = [
    { id: 'guide' as StudyMode, label: 'Guía y Esquema', icon: BookOpen },
    { id: 'flashcards' as StudyMode, label: 'Flashcards', icon: Layers, badge: activeDoc?.flashcards.length },
    { id: 'quiz' as StudyMode, label: 'Quiz Adaptativo', icon: HelpCircle, badge: activeDoc?.quizQuestions.length },
    { id: 'arcade' as StudyMode, label: 'LumoArcade', icon: Gamepad2, highlight: true },
    { id: 'tutor' as StudyMode, label: 'Tutor Spark.E', icon: MessageSquareCode },
    { id: 'analytics' as StudyMode, label: 'Repasos SRS', icon: RotateCw },
  ];

  return (
    <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80 text-slate-900 shadow-sm">
      {/* Top Banner Row */}
      <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8">
        <div className="grid min-h-14 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1 py-2 sm:flex sm:h-16 sm:justify-between sm:gap-4 sm:py-0">
          
          {/* Logo & Brand */}
          <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-1.5 sm:shrink-0 sm:gap-3">
            <div className="w-8 h-8 sm:w-10 sm:h-10 rounded-xl sm:rounded-2xl bg-indigo-600 flex items-center justify-center text-white shadow-md shadow-indigo-200 shrink-0">
              <Sparkles className="w-4 h-4 sm:w-5 sm:h-5 text-amber-300" />
            </div>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-1.5 sm:gap-2">
                <span className="truncate whitespace-nowrap text-sm font-extrabold tracking-tight text-slate-900 sm:text-xl">
                  Lumo<span className="text-indigo-600">Study</span> N8N
                </span>
                <span className="text-[9px] sm:text-[10px] font-bold px-1.5 sm:px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 border border-indigo-100 hidden xs:inline-block">
                  BENTO AI
                </span>
              </div>
              <p className="text-xs text-slate-500 hidden sm:block">
                Laboratorio de Aprendizaje Activo Gamificado
              </p>
            </div>
          </div>

          {/* Middle: Study Context Badge */}
          {page === 'study' && (
            <div className="col-span-2 row-start-2 flex min-w-0 items-center gap-2 sm:max-w-md sm:flex-1 sm:justify-center md:max-w-lg">
              {studyScope === 'unit' ? (
                <div className="min-w-0 max-w-full flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-purple-50 border border-purple-200 text-purple-800 text-[11px] sm:text-xs font-bold shadow-xs truncate">
                  <Sparkles className="w-3.5 h-3.5 text-purple-600 shrink-0" />
                  <span className="truncate">Unidad: {studyContextTitle || activeDoc?.title}</span>
                </div>
              ) : (
                <div className="min-w-0 max-w-full flex items-center gap-1.5 px-2.5 sm:px-3 py-1 rounded-full bg-indigo-50/80 border border-indigo-200/80 text-indigo-800 text-[11px] sm:text-xs font-bold shadow-xs truncate">
                  <BookOpen className="w-3.5 h-3.5 text-indigo-600 shrink-0" />
                  <span className="truncate">
                    {parentUnitTitle ? `${parentUnitTitle} › ` : ''}Lección: {studyContextTitle || activeDoc?.title}
                  </span>
                </div>
              )}
              {isUpdatingBackground && (
                <span className="text-[10px] text-slate-400 font-medium animate-pulse flex items-center gap-1 shrink-0 hidden sm:inline-flex">
                  <span className="w-1.5 h-1.5 rounded-full bg-indigo-500 animate-ping inline-block" />
                  Actualizando...
                </span>
              )}
            </div>
          )}

          {/* Gamification Stats & Controls */}
          <div className="col-start-2 row-start-1 flex shrink-0 items-center gap-1 sm:gap-2.5">
            {/* Streak Counter */}
            <div className="flex items-center gap-1 px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-amber-50 border border-amber-200/80 text-amber-700 text-xs font-bold shadow-xs" title="Días de estudio del curso seleccionado">
              <Flame className="w-3.5 h-3.5 sm:w-4 sm:h-4 fill-amber-500 text-amber-600 shrink-0" />
              <span>{userStats.streakDays}</span>
              <span className="hidden sm:inline">días</span>
            </div>

            {/* XP Points */}
            <div className="flex items-center gap-1 px-1.5 sm:px-3 py-1 sm:py-1.5 rounded-full bg-indigo-50 border border-indigo-200/80 text-indigo-700 text-xs font-bold shadow-xs" title="Puntos de experiencia del curso seleccionado">
              <Trophy className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-amber-500 shrink-0" />
              <span>{userStats.xp}</span>
              <span className="hidden sm:inline">XP</span>
            </div>

            {/* Botón Datos */}
            <button
              onClick={() => {
                sound.playClick();
                onGoToCourses();
              }}
              className={`flex items-center gap-1 sm:gap-1.5 px-2.5 sm:px-3 py-1.5 rounded-xl font-semibold text-xs transition-all shrink-0 ${
                page === 'courses'
                  ? 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                  : 'bg-indigo-50 text-indigo-700 border border-indigo-200 hover:bg-indigo-100'
              }`}
              id="nav-datos-button"
              title="Ir a Datos y Cursos"
            >
              <GraduationCap className="w-3.5 h-3.5 sm:w-4 sm:h-4 shrink-0" />
              <span>Datos</span>
            </button>

            {/* Mute/Sound Toggle */}
            <button
              onClick={() => {
                onToggleMute();
              }}
              className={`p-1.5 sm:p-2 rounded-xl border transition-colors shrink-0 ${
                isMuted 
                  ? 'bg-slate-100 text-slate-400 border-slate-200' 
                  : 'bg-indigo-50 text-indigo-600 border-indigo-200 hover:bg-indigo-100'
              }`}
              title={isMuted ? 'Activar efectos de sonido' : 'Silenciar sonido'}
              id="audio-toggle-button"
            >
              {isMuted ? <VolumeX className="w-3.5 h-3.5 sm:w-4 sm:h-4" /> : <Volume2 className="w-3.5 h-3.5 sm:w-4 sm:h-4" />}
            </button>
          </div>

        </div>
      </div>

      {/* Navigation Tabs Bar — always visible; tabs disabled when no lesson selected */}
      <div className="border-t border-slate-100 bg-slate-50/60 overflow-x-auto no-scrollbar">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex items-center space-x-1 sm:space-x-2 py-2 min-w-max">
          {modes.map((mode) => {
            const Icon = mode.icon;
            const isActive = page === 'study' && currentMode === mode.id;
            const disabled = !hasLesson;

            return (
              <button
                key={mode.id}
                onClick={() => {
                  if (disabled) return;
                  sound.playClick();
                  onSelectMode(mode.id);
                }}
                disabled={disabled}
                title={disabled ? `Selecciona una ${studyScope === 'unit' ? 'unidad' : 'lección'} para activar esta sección` : undefined}
                className={`flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-semibold transition-all whitespace-nowrap ${
                  disabled
                    ? 'opacity-35 cursor-not-allowed text-slate-400 border border-transparent'
                    : isActive
                    ? mode.highlight
                      ? 'bg-amber-500 text-slate-950 shadow-md shadow-amber-200 font-extrabold'
                      : 'bg-indigo-600 text-white shadow-md shadow-indigo-200'
                    : mode.highlight
                    ? 'text-amber-700 bg-amber-50 hover:bg-amber-100 border border-amber-200'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-white border border-transparent hover:border-slate-200'
                }`}
                id={`nav-tab-${mode.id}`}
              >
                <Icon className={`w-4 h-4 ${isActive ? 'text-current' : 'text-slate-500'}`} />
                <span>{mode.label}</span>
                {typeof mode.badge === 'number' && mode.badge > 0 && (
                  <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${
                    isActive ? 'bg-white/20 text-white' : 'bg-slate-200/80 text-slate-700'
                  }`}>
                    {mode.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>
    </header>
  );
};
