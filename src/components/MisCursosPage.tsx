import React, { useState, useMemo } from 'react';
import { CourseManager } from './CourseManager';
import { HierarchyTreeView } from './HierarchyTreeView';
import type { UnitDocumentUploadResult } from './HierarchyTreeView';
import { Course } from '../types';
import { BookOpen, Plus, Loader2, X } from 'lucide-react';
import { AI_MODEL, AI_MODEL_LABEL } from '../config/aiProviderConfig';

interface MisCursosPageProps {
  publicView?: boolean;
  courses: Course[];
  selectedCourseId: string | null;
  hierarchy: any;
  onSelectCourse: (courseId: string) => void;
  onCreateCourse: (title: string, description: string) => Promise<void>;
  onDeleteCourse: (courseId: string) => Promise<void>;
  onRenameCourse: (courseId: string, title: string) => Promise<void>;
  onCreateUnit: (title: string) => Promise<void>;
  onCreateLesson: (unitId: string, title: string) => Promise<void>;
  onUploadDocuments: (unitId: string, files: File[]) => Promise<UnitDocumentUploadResult>;
  onUploadClick: (lessonId: string) => void;
  processingLessonId?: string | null;
  onSelectLesson: (lesson: any) => void;
  onRetryMaterial: (materialId: string, lessonId: string) => Promise<void>;
  onDeleteMaterial: (materialId: string, lessonId: string) => Promise<void>;
  selectedLessonId: string | null;
  onRenameUnit: (unitId: string, title: string) => Promise<void>;
  onDeleteUnit: (unitId: string) => Promise<void>;
  onRenameLesson: (lessonId: string, title: string) => Promise<void>;
  onDeleteLesson: (lessonId: string) => Promise<void>;
  onPrepareExam?: (unitId: string) => void;
  onResetUnitProgress?: (unitId: string) => Promise<void>;
  aiConfig: { activeModel: string; configured: boolean } | null;
}

export const MisCursosPage: React.FC<MisCursosPageProps> = ({
  publicView = false,
  courses,
  selectedCourseId,
  hierarchy,
  onSelectCourse,
  onCreateCourse,
  onDeleteCourse,
  onRenameCourse,
  onCreateUnit,
  onCreateLesson,
  onUploadDocuments,
  onUploadClick,
  processingLessonId,
  onSelectLesson,
  onDeleteMaterial,
  onRetryMaterial,
  selectedLessonId,
  onRenameUnit,
  onDeleteUnit,
  onRenameLesson,
  onDeleteLesson,
  onPrepareExam,
  onResetUnitProgress,
  aiConfig
}) => {
  const [showCreateCourseForm, setShowCreateCourseForm] = useState(false);
  const [courseTitle, setCourseTitle] = useState('');
  const [courseDescription, setCourseDescription] = useState('');
  const [isCreatingCourse, setIsCreatingCourse] = useState(false);

  const handleCreateCourseSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!courseTitle.trim()) return;
    setIsCreatingCourse(true);
    try {
      await onCreateCourse(courseTitle.trim(), courseDescription.trim());
      setCourseTitle('');
      setCourseDescription('');
      setShowCreateCourseForm(false);
    } finally {
      setIsCreatingCourse(false);
    }
  };

  // Compute the best lesson to continue studying for the currently selected course
  const continueLesson = useMemo(() => {
    if (!selectedCourseId || !hierarchy || !hierarchy.units) return null;

    const lastLessonId = localStorage.getItem(`last-lesson-for-course-${selectedCourseId}`) || selectedLessonId;

    if (lastLessonId) {
      for (const unit of hierarchy.units) {
        const match = unit.lessons?.find((l: any) => l.id === lastLessonId);
        if (match) return match;
      }
    }

    // Fallback: first lesson with ready material
    for (const unit of hierarchy.units) {
      const match = unit.lessons?.find((l: any) => {
        const hasReady = l.materials?.some((m: any) => !m.status || m.status === 'ready');
        return hasReady;
      });
      if (match) return match;
    }

    // Fallback: first lesson in the hierarchy
    if (hierarchy.units.length > 0 && hierarchy.units[0].lessons?.length > 0) {
      return hierarchy.units[0].lessons[0];
    }

    return null;
  }, [selectedCourseId, hierarchy, selectedLessonId]);

  if (publicView) {
    return (
      <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-sm">
        <h2 className="text-xl font-bold text-slate-900">Datos</h2>
        <p className="mt-2 text-sm text-slate-600">
          Esta es la vista pública de LumoStudy. Los cursos y el uso de la IA están disponibles en tu sesión.
        </p>
      </section>
    );
  }

  return (
    <div className="space-y-6">
      {/* Barra Superior: Título, modelo de IA y botón Crear Curso */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-sm">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 sm:gap-4">
          <div className="flex items-center space-x-3">
            <BookOpen className="w-6 h-6 text-indigo-600" />
            <div>
              <h2 className="text-xl font-bold text-slate-900 tracking-wide">Datos</h2>
              <p className="text-[11px] text-slate-600">Gestiona tus cursos, unidades y materiales de estudio</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 sm:gap-3 w-full sm:w-auto">
            <div className="flex flex-col items-start min-w-0 flex-1 sm:flex-none px-3 py-1 rounded-xl bg-slate-50 border border-slate-300 shadow-xs">
              <span className="text-[9px] font-extrabold text-slate-500 uppercase tracking-wider leading-none">
                IA de pruebas
              </span>
              <span className="mt-0.5 text-xs font-bold text-slate-700">
                {aiConfig?.activeModel && aiConfig.activeModel !== AI_MODEL ? aiConfig.activeModel : 'OpenRouter · ' + AI_MODEL_LABEL}
              </span>
              {aiConfig?.configured === false && <span className="text-[10px] text-amber-700">Falta configurar la clave</span>}
            </div>

            {/* Botón Crear Curso */}
            <button
              onClick={() => setShowCreateCourseForm(!showCreateCourseForm)}
              className="px-3.5 py-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold rounded-xl flex items-center gap-1.5 transition-all duration-300 hover:scale-105 shadow-sm shadow-indigo-200"
            >
              <Plus className="w-4 h-4" />
              <span>Crear Curso</span>
            </button>
          </div>
        </div>

        {/* Formulario Completo de Crear Curso */}
        {showCreateCourseForm && (
          <form onSubmit={handleCreateCourseSubmit} className="mt-4 pt-4 border-t border-slate-200 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs uppercase font-extrabold tracking-wider text-indigo-700">
                Nuevo Curso
              </span>
              <button
                type="button"
                onClick={() => {
                  setCourseTitle('');
                  setCourseDescription('');
                  setShowCreateCourseForm(false);
                }}
                className="text-slate-500 hover:text-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-1">
                Título del Curso *
              </label>
              <input
                type="text"
                placeholder="Ej. Publicidad y Estrategia de Marca"
                value={courseTitle}
                onChange={e => setCourseTitle(e.target.value)}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500"
                required
                autoFocus
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold tracking-wider text-slate-600 mb-1">
                Descripción (opcional)
              </label>
              <textarea
                placeholder="Descripción breve del contenido o metas de aprendizaje..."
                value={courseDescription}
                onChange={e => setCourseDescription(e.target.value)}
                rows={2}
                className="w-full text-xs bg-slate-50 border border-slate-300 rounded-xl px-3 py-2 text-slate-900 placeholder-slate-400 focus:outline-none focus:bg-white focus:border-indigo-500 resize-none"
              />
            </div>
            <div className="flex space-x-2 justify-end">
              <button
                type="button"
                onClick={() => {
                  setCourseTitle('');
                  setCourseDescription('');
                  setShowCreateCourseForm(false);
                }}
                className="px-4 py-1.5 bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold rounded-lg transition-all"
              >
                Cancelar
              </button>
              <button
                type="submit"
                disabled={isCreatingCourse || !courseTitle.trim()}
                className="px-4 py-1.5 bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white text-xs font-bold rounded-lg flex items-center justify-center gap-1.5 transition-all shadow-sm shadow-indigo-200"
              >
                {isCreatingCourse ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : 'Crear Curso'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* Vista de Dos Columnas: Izquierda (Cursos) / Derecha (Unidades y Lecciones) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Columna Izquierda: Lista de Cursos y Continuar Estudiando */}
        <div className="lg:col-span-5 xl:col-span-4">
          <CourseManager
            courses={courses}
            selectedCourseId={selectedCourseId}
            onSelectCourse={onSelectCourse}
            onDeleteCourse={onDeleteCourse}
            onRenameCourse={onRenameCourse}
            continueLesson={continueLesson}
            onContinueStudying={onSelectLesson}
          />
        </div>

        {/* Panel Derecho: Jerarquía del Curso (Unidades, Lecciones, Carga) */}
        <div className="lg:col-span-7 xl:col-span-8">
          <HierarchyTreeView
            hierarchy={hierarchy}
            selectedLessonId={selectedLessonId}
            onSelectLesson={onSelectLesson}
            onCreateUnit={onCreateUnit}
            onDeleteCourse={onDeleteCourse}
            onCreateLesson={onCreateLesson}
            onUploadDocuments={onUploadDocuments}
            onUploadClick={onUploadClick}
            processingLessonId={processingLessonId}
            onDeleteMaterial={onDeleteMaterial}
            onRetryMaterial={onRetryMaterial}
            onRenameUnit={onRenameUnit}
            onDeleteUnit={onDeleteUnit}
            onRenameLesson={onRenameLesson}
            onDeleteLesson={onDeleteLesson}
            onPrepareExam={onPrepareExam}
            onResetUnitProgress={onResetUnitProgress}
          />
        </div>
      </div>
    </div>
  );
};
