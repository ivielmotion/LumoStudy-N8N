import React, { useState, useEffect, useMemo, lazy, Suspense } from 'react';
import { AlertCircle } from 'lucide-react';
import {
  ProcessedDocument,
  UserStats,
  Course,
  Lesson,
  CourseUnit,
  StudyPackage,
  StudySession,
  StudyActivityResult,
  StudyActivityOutcome,
  ReviewActivityOutcome,
  GamificationEvent,
  DEFAULT_INITIAL_GAMIFICATION,
} from './types';
import { Navbar, StudyMode } from './components/Navbar';
import { MisCursosPage } from './components/MisCursosPage';
import {
  fetchCourses,
  fetchCourseHierarchy,
  createCourse as createCourseApi,
  deleteCourse as deleteCourseApi,
  createUnit as createUnitApi,
  createLesson as createLessonApi,
  deleteMaterial as deleteMaterialApi,
  renameCourse as renameCourseApi,
  renameUnit as renameUnitApi,
  deleteUnit as deleteUnitApi,
  renameLesson as renameLessonApi,
  deleteLesson as deleteLessonApi,
  submitStudyActivityOutcome,
  submitUnitReviewOutcome,
  fetchGamificationState,
  resetUnitProgressApi,
} from './services/api';
import { adaptStudyPackageGuideToProcessedDocument, adaptStudyPackageToProcessedDocument } from './studyPackageAdapter';
import { adaptReviewPackageToProcessedDocument, getUnitKeyConcepts } from './reviewPackageAdapter';
import { sound } from './utils/audio';
import { useCourseLearningStatus } from './study/useCourseLearningStatus';
import { useUnitReview } from './study/useUnitReview';
import { useLessonStudy } from './study/useLessonStudy';
import { useAiProviderConfig } from './hooks/useAiProviderConfig';
import { importUnitDocuments } from './study/importUnitDocuments';
import { useBackgroundMaterialRefresh } from "./study/useBackgroundMaterialRefresh";
import { useSavedMaterialRetry } from './study/useSavedMaterialRetry';

const StudyWorkspaceView = lazy(() => import('./components/StudyWorkspaceView').then(module => ({ default: module.StudyWorkspaceView })));
const DocumentUploader = lazy(() => import('./components/DocumentUploader').then(module => ({ default: module.DocumentUploader })));


const selectAutoLessonForCourse = (courseId: string, hierarchyData: any) => {
  const lastLessonId = localStorage.getItem(`last-lesson-for-course-${courseId}`);
  let foundLesson = null;
  
  if (hierarchyData && hierarchyData.units) {
    if (lastLessonId) {
      for (const unit of hierarchyData.units) {
        const match = unit.lessons?.find((l: any) => l.id === lastLessonId);
        if (match) {
          foundLesson = match;
          break;
        }
      }
    }
    if (!foundLesson) {
      for (const unit of hierarchyData.units) {
        const match = unit.lessons?.find((l: any) => {
          const hasReady = l.materials?.some((m: any) => !m.status || m.status === 'ready');
          return hasReady;
        });
        if (match) {
          foundLesson = match;
          break;
        }
      }
    }
    if (!foundLesson && hierarchyData.units.length > 0 && hierarchyData.units[0].lessons?.length > 0) {
      foundLesson = hierarchyData.units[0].lessons[0];
    }
  }
  return foundLesson;
};

export default function App({ publicView = false }: { publicView?: boolean }) {
  const [documents, setDocuments] = useState<ProcessedDocument[]>([]);
  const [activeDoc, setActiveDoc] = useState<ProcessedDocument | null>(null);
  const [currentMode, setCurrentMode] = useState<StudyMode>('guide');
  const [isUploaderOpen, setIsUploaderOpen] = useState(false);
  const [isMuted, setIsMuted] = useState(false);

  const [page, setPage] = useState<'courses' | 'study'>('courses');
  const [studyScope, setStudyScope] = useState<'lesson' | 'unit'>('lesson');
  const [courses, setCourses] = useState<Course[]>([]);
  const [selectedCourseId, setSelectedCourseId] = useState<string | null>(null);
  const [hierarchy, setHierarchy] = useState<any>(null);
  const [selectedLesson, setSelectedLesson] = useState<any>(null);
  const [selectedUnit, setSelectedUnit] = useState<CourseUnit | null>(null);
  const [selectedUnitLessons, setSelectedUnitLessons] = useState<Lesson[]>([]);
  const [activeUploadLessonId, setActiveUploadLessonId] = useState<string | null>(null);
  const [processingLessonId, setProcessingLessonId] = useState<string | null>(null);

  const [appError, setAppError] = useState<string | null>(null);
  const renderErrorRef = React.useRef<string | null>(null);

  const reportAppError = (error: unknown, fallback: string) => {
    const rawMessage = error instanceof Error ? error.message.trim() : '';
    const message = /failed to fetch|networkerror|network request failed|load failed/i.test(rawMessage)
      ? 'No se pudo conectar con el servidor. Comprueba que la aplicación esté encendida e inténtalo de nuevo.'
      : rawMessage || fallback;
    console.error(fallback, error);
    setAppError(message);
  };

  const {
    unitWorkspaceState,
    isGeneratingUnitReview,
    loadUnitReview,
    handlePrepareUnitReview,
    startUnitReviewSession,
    clearUnitReviewProgress,
    clearUnitWorkspaceCache,
    clearAllUnitWorkspaces,
    resetUnitWorkspace,
    updateUnitMastery
  } = useUnitReview(selectedCourseId, selectedUnit, studyScope === 'unit' && currentMode !== 'smaExam', reportAppError);

  const handleReviewUnit = async (unitId: string) => {
    if (!selectedCourseId || !hierarchy?.units) return;
    const unit = hierarchy.units.find((u: any) => u.id === unitId);
    if (!unit) return;

    setSelectedUnit(unit);
    const lessons = unit.lessons || [];
    setSelectedUnitLessons(lessons);
    setStudyScope('unit');
    setPage('study');
    setCurrentMode('analytics'); // Abrir resumen de dominio de forma predeterminada

    await loadUnitReview(unitId);
  };

  const handlePrepareExam = (unitId: string) => {
    if (!selectedCourseId || !hierarchy?.units) return;
    const unit = hierarchy.units.find((candidate: any) => candidate.id === unitId);
    if (!unit) return;
    setSelectedUnit(unit);
    setSelectedUnitLessons(unit.lessons || []);
    setStudyScope('unit');
    setPage('study');
    setCurrentMode('smaExam');
  };

  const handleResetUnitProgress = async (unitId: string) => {
    if (!selectedCourseId) return;
    try {
      const result = await resetUnitProgressApi(selectedCourseId, unitId);
      if (result.updatedGamificationState) {
        setUserStats(result.updatedGamificationState);
      }
      sentOutcomesRef.current.clear();

      clearUnitReviewProgress(unitId);

      const hierData = await fetchCourseHierarchy(selectedCourseId);
      setHierarchy(hierData);
      await loadLearningState(selectedCourseId);
      await loadSRSSummary(selectedCourseId, getCurrentSRSScope());
    } catch (err: any) {
      reportAppError(err, 'No se pudo restablecer el repaso de la unidad.');
      throw err;
    }
  };

  const aiConfigured = useAiProviderConfig(!publicView);

  const {
    studyPackageState,
    studyLoadingMessage,
    studySession,
    invalidateStudyCache,
    reloadStudyLesson,
    startLessonSession,
    retryStudyPackage: handleRetryStudyPackage,
    applyMaterialResult
  } = useLessonStudy(selectedLesson, page === 'study' && studyScope === 'lesson', reportAppError);
  const {
    learningState,
    learningStateStatus,
    learningStateError,
    srsSummary,
    srsSummaryError,
    loadLearningState,
    loadSRSSummary,
    getCurrentSRSScope
  } = useCourseLearningStatus(selectedCourseId, studyScope, selectedLesson?.id, selectedUnit?.id);

  const handleNewStudySession = async () => {
    if (studyScope === 'unit') {
      await startUnitReviewSession();
      return;
    }

    await startLessonSession();
  };

  const handleStartSrsReview = async () => {
    await handleNewStudySession();
    setPage('study');
    setCurrentMode(studyScope === 'unit' ? 'flashcards' : 'flashcards');
  };

  const [userStats, setUserStats] = useState<UserStats>(DEFAULT_INITIAL_GAMIFICATION);

  useEffect(() => {
    if (!selectedCourseId) {
      setUserStats(DEFAULT_INITIAL_GAMIFICATION);
      return;
    }

    let active = true;
    setUserStats(DEFAULT_INITIAL_GAMIFICATION);
    fetchGamificationState(selectedCourseId)
      .then(state => {
        if (active && state) {
          setUserStats(state);
        }
      })
      .catch(err => {
        if (active) reportAppError(err, 'No se pudo cargar la racha y los puntos del curso.');
      });

    return () => {
      active = false;
    };
  }, [selectedCourseId]);

  useEffect(() => {
    if (publicView) return;
    fetchCourses().then((fetchedCourses) => {
      setCourses(fetchedCourses);
      if (fetchedCourses.length === 1 && !selectedCourseId) {
        handleSelectCourse(fetchedCourses[0].id);
      }
    }).catch(err => reportAppError(err, 'No se pudieron cargar tus cursos.'));
  }, [publicView]);

  const handleSelectCourse = async (courseId: string) => {
    setSelectedCourseId(courseId);
    setStudyScope('lesson');
    setSelectedUnit(null);
    setSelectedUnitLessons([]);
    setHierarchy(null);
    setSelectedLesson(null);
    try {
      const preferredLessonId = localStorage.getItem(`last-lesson-for-course-${courseId}`);
      const data = await fetchCourseHierarchy(courseId, preferredLessonId);
      setHierarchy(data);
      const autoLesson = selectAutoLessonForCourse(courseId, data);
      setSelectedLesson(autoLesson);
    } catch (e) {
      reportAppError(e, 'No se pudo abrir el curso seleccionado.');
    }
  };

  const handleCreateCourse = async (title: string, description: string) => {
    try {
      const newCourse = await createCourseApi(title, description);
      setCourses(prev => [...prev, newCourse]);
      await handleSelectCourse(newCourse.id);
    } catch (e) {
      reportAppError(e, 'No se pudo crear el curso.');
    }
  };

  const handleRenameCourse = async (courseId: string, newTitle: string) => {
    try {
      await renameCourseApi(courseId, newTitle);
      setCourses(prev => prev.map(c => c.id === courseId ? { ...c, title: newTitle } : c));
      if (selectedCourseId === courseId) {
        setHierarchy(prev => prev ? { ...prev, title: newTitle } : null);
      }
    } catch (e) {
      reportAppError(e, 'No se pudo renombrar el curso.');
    }
  };

  const handleDeleteCourse = async (courseId: string) => {
    try {
      await deleteCourseApi(courseId);
      clearAllUnitWorkspaces();
      invalidateStudyCache();
      clearUnitWorkspaceCache(courseId);
      const updatedCourses = courses.filter(c => c.id !== courseId);
      setCourses(updatedCourses);
      if (selectedCourseId === courseId) {
        if (updatedCourses.length > 0) {
          await handleSelectCourse(updatedCourses[0].id);
        } else {
          setSelectedCourseId(null);
          setHierarchy(null);
          setSelectedLesson(null);
          setSelectedUnit(null);
          setSelectedUnitLessons([]);
          resetUnitWorkspace();
        }
      }
    } catch (e) {
      reportAppError(e, 'No se pudo eliminar el curso.');
    }
  };

  const handleCreateUnit = async (title: string) => {
    if (!selectedCourseId) return;
    try {
      await createUnitApi(selectedCourseId, title);
      const data = await fetchCourseHierarchy(selectedCourseId);
      setHierarchy(data);
    } catch (e) {
      reportAppError(e, 'No se pudo crear la unidad.');
    }
  };

  const handleRenameUnit = async (unitId: string, newTitle: string) => {
    try {
      await renameUnitApi(unitId, newTitle);
      if (selectedCourseId) {
        const data = await fetchCourseHierarchy(selectedCourseId);
        setHierarchy(data);
      }
    } catch (e) {
      reportAppError(e, 'No se pudo renombrar la unidad.');
    }
  };

  const handleDeleteUnit = async (unitId: string) => {
    try {
      await deleteUnitApi(unitId);
      if (selectedCourseId) {
        clearUnitWorkspaceCache(selectedCourseId, unitId);
        invalidateStudyCache();
        const data = await fetchCourseHierarchy(selectedCourseId);
        setHierarchy(data);
        if (selectedUnit?.id === unitId || data.units?.every((u: any) => u.id !== selectedUnit?.id)) {
          setSelectedUnit(null);
          setSelectedUnitLessons([]);
          resetUnitWorkspace();
        }
        const wasDeleted = !data.units?.some((u: any) => u.lessons?.some((l: any) => l.id === selectedLesson?.id));
        if (wasDeleted) {
          setSelectedLesson(null);
        }
      }
    } catch (e) {
      reportAppError(e, 'No se pudo eliminar la unidad.');
    }
  };

  const handleCreateLesson = async (unitId: string, title: string) => {
    if (!selectedCourseId) return;
    try {
      await createLessonApi(unitId, title);
      const data = await fetchCourseHierarchy(selectedCourseId);
      setHierarchy(data);
    } catch (e) {
      reportAppError(e, 'No se pudo crear la lección.');
    }
  };

  const handleUploadDocumentsToUnit = async (unitId: string, files: File[]) => {
    const courseId = selectedCourseId;
    if (!courseId) return { succeeded: 0, failedFileNames: files.map(file => file.name) };

    const { attemptedImport, ...result } = await importUnitDocuments(unitId, files, invalidateStudyCache);
    if (attemptedImport) {
      try {
        const data = await fetchCourseHierarchy(courseId);
        setHierarchy((current: any) => current?.id === courseId ? data : current);
      } catch (error) {
        reportAppError(error, 'No se pudo actualizar el curso después de importar documentos.');
      }
    }
    return result;
  };

  const handleRenameLesson = async (lessonId: string, newTitle: string) => {
    try {
      await renameLessonApi(lessonId, newTitle);
      if (selectedCourseId) {
        const data = await fetchCourseHierarchy(selectedCourseId);
        setHierarchy(data);
        if (selectedLesson?.id === lessonId) {
          setSelectedLesson(prev => prev ? { ...prev, title: newTitle } : null);
        }
      }
    } catch (e) {
      reportAppError(e, 'No se pudo renombrar la lección.');
    }
  };

  const handleDeleteLesson = async (lessonId: string) => {
    try {
      const parentUnitId = hierarchy?.units?.find((unit: any) =>
        unit.lessons?.some((lesson: any) => lesson.id === lessonId)
      )?.id;
      await deleteLessonApi(lessonId);
      if (selectedCourseId) {
        if (parentUnitId) {
          clearUnitWorkspaceCache(selectedCourseId, parentUnitId);
        }
        invalidateStudyCache(lessonId);
        const data = await fetchCourseHierarchy(selectedCourseId);
        setHierarchy(data);
        if (selectedLesson?.id === lessonId) {
          setSelectedLesson(null);
        }
        if (selectedUnit?.id === parentUnitId) {
          const refreshedUnit = data.units?.find((unit: any) => unit.id === parentUnitId);
          setSelectedUnit(refreshedUnit || null);
          setSelectedUnitLessons(refreshedUnit?.lessons || []);
          resetUnitWorkspace();
        }
      }
    } catch (e) {
      reportAppError(e, 'No se pudo eliminar la lección.');
    }
  };

  const handleUploadClick = (lessonId: string) => {
    setActiveUploadLessonId(lessonId);
    setIsUploaderOpen(true);
  };

  const handleSelectLesson = (lesson: any) => {
    setSelectedLesson(lesson);
    setStudyScope('lesson');
    setSelectedUnit(null);
    setSelectedUnitLessons([]);
    // La entrada siempre parte de una comprobación contra el servidor. Así
    // una selección nueva no puede abrir una sesión vieja por accidente.
    reloadStudyLesson();
    if (selectedCourseId) {
      localStorage.setItem(`last-lesson-for-course-${selectedCourseId}`, lesson.id);
    }
    setPage('study');
    setCurrentMode('guide');
  };

  const handleMaterialAdded = (
    _material: unknown,
    updatedLesson: Lesson,
    studyPackage?: StudyPackage,
    preparedSession?: StudySession
  ) => {
    setSelectedLesson(updatedLesson);
    applyMaterialResult(updatedLesson, studyPackage, preparedSession);
  };

  const handleMaterialProcessingStart = (lessonId: string) => {
    setProcessingLessonId(lessonId);
  };

  const handleMaterialProcessingEnd = async (lessonId: string, refreshHierarchy = true) => {
    setProcessingLessonId(current => current === lessonId ? null : current);
    if (!refreshHierarchy || !selectedCourseId) return;

    try {
      const data = await fetchCourseHierarchy(selectedCourseId);
      setHierarchy(current => current?.id === selectedCourseId ? data : current);
    } catch (error) {
      reportAppError(error, 'No se pudo actualizar el estado del material.');
    }
  };

  useBackgroundMaterialRefresh(hierarchy, handleMaterialProcessingEnd);
  const handleRetryMaterial = useSavedMaterialRetry(handleMaterialProcessingStart, handleMaterialProcessingEnd, reportAppError);

  const handleDeleteMaterial = async (materialId: string, lessonId: string) => {
    try {
      await deleteMaterialApi(materialId);
      invalidateStudyCache();
      if (selectedCourseId) {
        const data = await fetchCourseHierarchy(selectedCourseId);
        setHierarchy(data);
        // Refresh selectedLesson if it matches
        if (selectedLesson?.id === lessonId) {
          const unit = data.units?.find((u: any) => u.lessons?.some((l: any) => l.id === lessonId));
          const lesson = unit?.lessons?.find((l: any) => l.id === lessonId);
          if (lesson) setSelectedLesson(lesson);
        }
      }
    } catch (e: any) {
      reportAppError(e, 'No se pudo eliminar el material.');
    }
  };

  const sentOutcomesRef = React.useRef<Set<string>>(new Set());
  // Conserva el mismo payload si una petición falla después de haber llegado
  // al servidor. Así un reintento puede reparar lo que falte sin cambiar la
  // fecha ni las claves de la respuesta original.
  const pendingOutcomesRef = React.useRef(new Map<string, {
    outcome: StudyActivityOutcome | ReviewActivityOutcome;
    gamification: Partial<GamificationEvent>;
  }>());

  const courseTitlesMap = useMemo(() => {
    const map = new Map<string, string>();
    if (hierarchy && hierarchy.units) {
      hierarchy.units.forEach((u: any) => {
        map.set(u.id, u.title);
        if (u.lessons) {
          u.lessons.forEach((l: any) => {
            map.set(l.id, l.title);
          });
        }
      });
    }
    return map;
  }, [hierarchy]);

  const handleStudyActivityResult = async (result: StudyActivityResult) => {
    if (!selectedCourseId) return;

    if (studyScope === 'unit') {
      if (!selectedUnit || !unitWorkspaceState.package || !unitWorkspaceState.session) {
        reportAppError(null, 'No se pudo registrar la respuesta porque la sesión de la unidad no está lista.');
        return;
      }

      const packageId = unitWorkspaceState.package.id;
      const sessionId = unitWorkspaceState.session.id;
      const outcomeKey = `unit:${sessionId}:${result.activityId}:${result.status || 'completed'}`;
      if (sentOutcomesRef.current.has(outcomeKey)) {
        return;
      }
      sentOutcomesRef.current.add(outcomeKey);

      const normalizedScore = Math.max(0, Math.min(1, result.score));
      const matchingAct = unitWorkspaceState.package.activities.find(a => a.id === result.activityId);
      const evalLevel = matchingAct?.evalLevel || 'recall';

      const pending = pendingOutcomesRef.current.get(outcomeKey);
      const unitOutcome: ReviewActivityOutcome = pending
        ? pending.outcome as ReviewActivityOutcome
        : {
            idempotencyKey: `outcome-unit-${sessionId}-${result.activityId}-${result.status || 'completed'}`,
            courseId: selectedCourseId,
            scope: 'unit',
            unitId: selectedUnit.id,
            packageId,
            sessionId,
            activityId: result.activityId,
            kind: result.kind,
            evalLevel,
            courseKnowledgeItemIds: matchingAct?.courseKnowledgeItemIds || [],
            lessonIds: matchingAct?.lessonIds || [],
            relationIds: matchingAct?.relationIds || [],
            score: normalizedScore,
            status: result.status || 'completed',
            occurredAt: new Date().toISOString()
          };

      const gamificationPayload: Partial<GamificationEvent> = pending?.gamification || {
        id: `game-ev-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`,
        idempotencyKey: `game-unit-${sessionId}-${result.activityId}-${result.status || 'completed'}`,
        outcomeKey: unitOutcome.idempotencyKey,
        courseId: selectedCourseId,
        unitId: selectedUnit.id,
        activityKind: result.kind,
        xpEarned: Math.round(normalizedScore * 20),
        cardsMasteredDelta: result.kind === 'flashcard' && normalizedScore >= 0.8 ? 1 : 0,
        quizzesDelta: result.kind === 'quiz' ? 1 : 0,
        gamesDelta: (result.kind === 'match' || result.kind === 'speed' || result.kind === 'cloze') ? 1 : 0,
        occurredAt: unitOutcome.occurredAt,
        status: result.status || 'completed'
      };
      if (!pending) pendingOutcomesRef.current.set(outcomeKey, { outcome: unitOutcome, gamification: gamificationPayload });

      try {
        const outcomeRes = await submitUnitReviewOutcome(selectedCourseId, selectedUnit.id, unitOutcome, gamificationPayload);
        if (outcomeRes.masterySummary) {
          updateUnitMastery(outcomeRes.masterySummary);
        }
        await loadSRSSummary(selectedCourseId, getCurrentSRSScope());
        if (outcomeRes.gamificationState) {
          setUserStats(outcomeRes.gamificationState);
        }
        pendingOutcomesRef.current.delete(outcomeKey);
      } catch (err) {
        reportAppError(err, 'No se pudo guardar la respuesta del repaso de la unidad.');
        sentOutcomesRef.current.delete(outcomeKey);
      }
      return;
    }

    // Modo lección
    if (!selectedLesson) {
      return;
    }
    const packageId = studyPackageState.studyPackage?.id;
    const sessionId = studySession?.id;
    if (!packageId || !sessionId) {
      reportAppError(null, 'No se pudo registrar la respuesta porque la sesión de estudio no está lista.');
      return;
    }

    const outcomeKey = `${sessionId}:${result.activityId}:${result.status || 'completed'}`;
    if (sentOutcomesRef.current.has(outcomeKey)) {
      console.log("Outcome ya enviado o en proceso en esta sesión:", outcomeKey);
      return;
    }
    sentOutcomesRef.current.add(outcomeKey);

    const normalizedScore = Math.max(0, Math.min(1, result.score));
    if (!Number.isFinite(normalizedScore)) {
      reportAppError(null, 'No se pudo registrar la respuesta porque la puntuación no es válida.');
      sentOutcomesRef.current.delete(outcomeKey);
      return;
    }

    const lessonKnowledgeItemIds = [...result.lessonKnowledgeItemIds];
    const pending = pendingOutcomesRef.current.get(outcomeKey);
    const outcome: StudyActivityOutcome = pending
      ? pending.outcome as StudyActivityOutcome
      : {
          idempotencyKey: `outcome-${sessionId}-${result.activityId}-${result.status || 'completed'}`,
          courseId: selectedCourseId,
          lessonId: selectedLesson.id,
          packageId,
          sessionId,
          activityId: result.activityId,
          kind: result.kind,
          lessonKnowledgeItemIds,
          score: normalizedScore,
          occurredAt: new Date().toISOString(),
          status: result.status || 'completed'
        };

    const gamificationPayload: Partial<GamificationEvent> = pending?.gamification || {
      id: `game-ev-${Date.now()}-${Math.random().toString(36).substr(2, 8)}`,
      idempotencyKey: `game-lesson-${sessionId}-${result.activityId}-${result.status || 'completed'}`,
      outcomeKey: outcome.idempotencyKey,
      courseId: selectedCourseId,
      lessonId: selectedLesson.id,
      unitId: selectedUnit?.id || (selectedLesson as any).unitId,
      activityKind: result.kind,
      xpEarned: Math.round(normalizedScore * 20),
      cardsMasteredDelta: result.kind === 'flashcard' && normalizedScore >= 0.8 ? 1 : 0,
      quizzesDelta: result.kind === 'quiz' ? 1 : 0,
      gamesDelta: (result.kind === 'match' || result.kind === 'speed' || result.kind === 'cloze') ? 1 : 0,
      occurredAt: outcome.occurredAt,
      status: result.status || 'completed'
    };
    if (!pending) pendingOutcomesRef.current.set(outcomeKey, { outcome, gamification: gamificationPayload });

    try {
      const outcomeRes = await submitStudyActivityOutcome(outcome, gamificationPayload);
      await loadSRSSummary(selectedCourseId, getCurrentSRSScope());
      if (outcomeRes.gamificationState) {
        setUserStats(outcomeRes.gamificationState);
      }
      pendingOutcomesRef.current.delete(outcomeKey);
      await loadLearningState(selectedCourseId);
    } catch (err) {
      const message = err instanceof Error ? err.message : '';
      const sessionIsObsolete = /packageId|paquete|actividad|sesión|stale|obsoleto/i.test(message);
      if (!sessionIsObsolete) {
        reportAppError(err, 'No se pudo guardar la respuesta de estudio.');
      }
      sentOutcomesRef.current.delete(outcomeKey);
      if (sessionIsObsolete) {
        invalidateStudyCache(selectedLesson.id);
        setCurrentMode('guide');
        reloadStudyLesson();
      }
    }
  };

  const handleToggleMute = () => {
    const muted = sound.toggleMute();
    setIsMuted(muted);
  };

  const computedActiveDoc = useMemo(() => {
    if (studyScope === 'unit') {
      if (!selectedUnit) return null;
      const courseKnowledgeToUse = unitWorkspaceState.courseKnowledge || learningState?.courseKnowledge;
      const fallbackKeyConcepts = getUnitKeyConcepts(selectedUnitLessons, courseKnowledgeToUse);

      if (unitWorkspaceState.package && unitWorkspaceState.package.status === 'ready') {
        const session = unitWorkspaceState.session;
        let isSessionCompatible = false;
        if (session && session.packageId === unitWorkspaceState.package.id) {
          const packageActIds = new Set(unitWorkspaceState.package.activities.map(a => a.id));
          isSessionCompatible = session.activityIds.length > 0 && session.activityIds.every(id => packageActIds.has(id));
        }

        if (isSessionCompatible && session) {
          try {
            return adaptReviewPackageToProcessedDocument(
              selectedUnit,
              selectedUnitLessons,
              courseKnowledgeToUse,
              unitWorkspaceState.package,
              session
            );
          } catch (err) {
            renderErrorRef.current = err instanceof Error
              ? err.message
              : 'No se pudo mostrar correctamente el repaso de la unidad.';
          }
        }
      }

      // Fallback seguro: siempre produce un ProcessedDocument con los conceptos de la unidad
      return {
        id: selectedUnit.id,
        title: `Unidad: ${selectedUnit.title}`,
        summary: `Resumen integrador de la unidad "${selectedUnit.title}", integrando ${selectedUnitLessons.length} lecciones y ${fallbackKeyConcepts.length} conceptos clave.`,
        subject: "Repaso de Unidad",
        estimatedReadingMinutes: Math.max(3, selectedUnitLessons.length * 2),
        wordCount: selectedUnitLessons.reduce((acc, l) => acc + (l.summary?.length || 0), 0),
        chunks: selectedUnitLessons.map(l => ({
          id: `chunk-${l.id}`,
          section: l.title,
          text: l.summary || ''
        })),
        keyConcepts: fallbackKeyConcepts,
        flashcards: [],
        quizQuestions: [],
        matchPairs: [],
        speedQuestions: [],
        clozeItems: [],
        uploadedAt: new Date().toISOString(),
        fileName: selectedUnit.title,
        scope: 'unit',
        unitId: selectedUnit.id
      };
    }

    // Ámbito de lección
    if (page !== 'study') return null;
    if (!selectedLesson) return activeDoc;
    if (studyPackageState.status === 'ready' && studyPackageState.studyPackage?.lessonId === selectedLesson.id) {
      try {
        return studySession
          ? adaptStudyPackageToProcessedDocument(selectedLesson, studyPackageState.studyPackage, studySession)
          : adaptStudyPackageGuideToProcessedDocument(selectedLesson, studyPackageState.studyPackage);
      } catch (e) {
        renderErrorRef.current = e instanceof Error
          ? e.message
          : 'No se pudo mostrar correctamente el material de estudio.';
        return null;
      }
    }
    // No mostrar la jerarquía local como sustituto mientras el paquete actual
    // se está cargando. Esa ruta provisional generaba durante unos instantes
    // todas las tarjetas antiguas (34 conceptos, 31 flashcards y 13 quizzes)
    // antes de que llegara el StudyPackage vigente.
    return null;
  }, [
    page,
    studyScope,
    selectedUnit,
    selectedUnitLessons,
    unitWorkspaceState,
    learningState?.courseKnowledge,
    selectedLesson,
    studyPackageState,
    studySession,
    activeDoc,
    selectedCourseId
  ]);

  useEffect(() => {
    if (renderErrorRef.current) {
      const message = renderErrorRef.current;
      renderErrorRef.current = null;
      reportAppError(new Error(message), 'No se pudo mostrar correctamente el contenido.');
    }
  }, [computedActiveDoc]);

  const parentUnit = hierarchy?.units?.find(u => u.id === (selectedLesson?.unitId || selectedUnit?.id));
  const parentUnitTitle = parentUnit ? parentUnit.title : selectedUnit ? selectedUnit.title : undefined;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col font-sans selection:bg-indigo-500 selection:text-white">
      
      {/* Top Navbar Header */}
      <Navbar
        currentMode={currentMode}
        onSelectMode={(mode) => {
          setCurrentMode(mode);
          setPage('study');
        }}
        activeDoc={computedActiveDoc}
        documents={documents}
        onSelectDoc={setActiveDoc}
        onOpenUpload={() => {
          setActiveUploadLessonId(null);
          setIsUploaderOpen(true);
        }}
        userStats={userStats}
        isMuted={isMuted}
        onToggleMute={handleToggleMute}
        page={page}
        onGoToCourses={() => setPage('courses')}
        hasLesson={studyScope === 'unit' ? Boolean(selectedUnit) : (selectedLesson !== null || !selectedCourseId)}
        studyScope={studyScope}
        studyContextTitle={studyScope === 'unit' ? (selectedUnit?.title || '') : (selectedLesson?.title || '')}
        parentUnitTitle={studyScope === 'lesson' ? parentUnitTitle : undefined}
        isUpdatingBackground={studyScope === 'unit' ? unitWorkspaceState.isUpdatingBackground : false}
      />

      {appError && (
        <div
          role="alert"
          className="mx-4 mt-4 flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800 shadow-sm sm:mx-6 lg:mx-auto lg:w-full lg:max-w-7xl"
        >
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-rose-600" />
          <p className="flex-1 leading-5">{appError}</p>
          <button
            type="button"
            onClick={() => setAppError(null)}
            className="rounded-md px-2 text-lg leading-none text-rose-600 hover:bg-rose-100"
            aria-label="Cerrar aviso"
          >
            ×
          </button>
        </div>
      )}

      {/* Main View Body */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6">

        {page === 'courses' ? (
          <MisCursosPage
            publicView={publicView}
            courses={courses}
            selectedCourseId={selectedCourseId}
            hierarchy={hierarchy}
            onSelectCourse={handleSelectCourse}
            onCreateCourse={handleCreateCourse}
            onDeleteCourse={handleDeleteCourse}
            onRenameCourse={handleRenameCourse}
            onCreateUnit={handleCreateUnit}
            onCreateLesson={handleCreateLesson}
            onUploadDocuments={handleUploadDocumentsToUnit}
            onUploadClick={handleUploadClick}
            processingLessonId={processingLessonId}
            onSelectLesson={handleSelectLesson}
            onDeleteMaterial={handleDeleteMaterial}
            onRetryMaterial={handleRetryMaterial}
            selectedLessonId={selectedLesson?.id || null}
            onRenameUnit={handleRenameUnit}
            onDeleteUnit={handleDeleteUnit}
            onRenameLesson={handleRenameLesson}
            onDeleteLesson={handleDeleteLesson}
            onPrepareExam={handlePrepareExam}
            onResetUnitProgress={handleResetUnitProgress}
            aiConfigured={aiConfigured}
          />
        ) : (
          <Suspense fallback={<p role="status" className="py-8 text-center text-sm text-slate-600">Cargando espacio de estudio…</p>}>
            <StudyWorkspaceView
              studyScope={studyScope}
              currentMode={currentMode}
              selectedCourseId={selectedCourseId}
              selectedUnit={selectedUnit}
              lessonId={selectedLesson?.id}
              lessonUnitId={selectedLesson?.unitId}
              unitLessonCount={selectedUnitLessons.length}
              parentUnitTitle={parentUnitTitle}
              computedActiveDoc={computedActiveDoc}
              studyPackageState={studyPackageState}
              studyLoadingMessage={studyLoadingMessage}
              hasStudySession={Boolean(studySession)}
              unitWorkspaceState={unitWorkspaceState}
              isGeneratingUnitReview={isGeneratingUnitReview}
              srsSummary={srsSummary}
              srsSummaryError={srsSummaryError}
              learningStateStatus={learningStateStatus}
              learningStateError={learningStateError}
              courseTitlesMap={courseTitlesMap}
              onBackToCourses={() => setPage('courses')}
              onSelectMode={setCurrentMode}
              handlePrepareUnitReview={handlePrepareUnitReview}
              handleRetryStudyPackage={handleRetryStudyPackage}
              handleNewStudySession={handleNewStudySession}
              handleStartSrsReview={handleStartSrsReview}
              handleStudyActivityResult={handleStudyActivityResult}
            />
          </Suspense>
        )}
      </main>

      {isUploaderOpen && (
        <Suspense fallback={<p role="status" className="fixed bottom-4 right-4 z-50 rounded-lg bg-white p-3 text-sm shadow">Cargando el formulario…</p>}>
          <DocumentUploader
            onClose={() => setIsUploaderOpen(false)}
            onDocumentAdded={(newDoc) => {
              setDocuments(prev => [newDoc, ...prev]);
              setActiveDoc(newDoc);
              setCurrentMode('guide');
            }}
            lessonId={activeUploadLessonId}
            onMaterialAdded={handleMaterialAdded}
            onMaterialProcessingStart={handleMaterialProcessingStart}
            onMaterialProcessingEnd={handleMaterialProcessingEnd}
          />
        </Suspense>
      )}

      {/* Footer */}
      <footer className="border-t border-slate-200 bg-white py-5 text-center text-xs text-slate-500 font-medium">
        LumoStudy N8N
      </footer>

    </div>
  );
}
