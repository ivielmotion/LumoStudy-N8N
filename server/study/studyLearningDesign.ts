import crypto from "crypto";
import { designLessonInGroups, type GroupDesignResult } from "./designLessonInGroups";
import type { LessonAnalysisCheckpoint } from "../knowledge/lessonAnalysisCheckpoint";
import { getActiveModel } from "../knowledge/modelConfig";
import { Type } from "../knowledge/aiJsonSchema";
import type { AIProvider } from "../knowledge/lessonAnalyzer";
import { AIProviderRequestError } from "../knowledge/aiProviderRuntime";
import { compactLearningDesignInstruction, compactLearningDesignSchema, expandCompactLearningDesign } from "./compactLearningDesign";
import { refineLearningObjectives } from "./refineLearningObjectives";
import type {
  KnowledgeItem,
  StudyGuideEntry,
  StudyLearningRole
} from "../../src/types";
import { isSupportKnowledgeType } from "../knowledge/knowledgeRoles";

export interface StudyLearningDesignAIResponse {
  essentialAliases: string[];
  componentAliases: string[];
  supportAliases: string[];
  targetMappings: Array<{
    alias: string;
    targetAliases: string[];
  }>;
  groups: Array<{
    title: string;
    summary: string;
    essentialAliases: string[];
    componentAliases: string[];
    supportAliases: string[];
  }>;
}

export interface StudyLearningGroupAssignment {
  id: string;
  title: string;
  summary: string;
  order: number;
}

export interface ValidatedStudyLearningDesign {
  roleByKnowledgeItemId: Record<string, StudyLearningRole>;
  masteryTargetsByKnowledgeItemId: Record<string, string[]>;
  groupByKnowledgeItemId: Record<string, StudyLearningGroupAssignment>;
  essentialKnowledgeItemIds: string[];
  componentKnowledgeItemIds: string[];
  supportKnowledgeItemIds: string[];
}

export const studyLearningDesignResponseSchema = {
  type: Type.OBJECT,
  properties: {
    essentialAliases: { type: Type.ARRAY, items: { type: Type.STRING } },
    componentAliases: { type: Type.ARRAY, items: { type: Type.STRING } },
    supportAliases: { type: Type.ARRAY, items: { type: Type.STRING } },
    targetMappings: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          alias: { type: Type.STRING },
          targetAliases: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ["alias", "targetAliases"]
      }
    },
    groups: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          summary: { type: Type.STRING },
          essentialAliases: { type: Type.ARRAY, items: { type: Type.STRING } },
          componentAliases: { type: Type.ARRAY, items: { type: Type.STRING } },
          supportAliases: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: [
          "title",
          "summary",
          "essentialAliases",
          "componentAliases",
          "supportAliases"
        ]
      }
    }
  },
  required: [
    "essentialAliases",
    "componentAliases",
    "supportAliases",
    "targetMappings",
    "groups"
  ]
};

export const studyLearningDesignSystemInstruction = `Eres el organizador pedagógico de LumoStudy.
El inventario de la lección contiene información ya extraída del material. Conserva cada entrada y decide su papel para el estudio. Aplica el mismo criterio a cualquier materia, procedimiento o habilidad.

- essential: objetivo que la persona debe poder explicar, aplicar, distinguir o ejecutar de forma independiente después de la lección. Antes de elegirlo, identifica qué debería poder demostrar y cómo se distingue de los demás objetivos.
- component: definición alternativa, parte, condición, paso, campo o explicación de un objetivo. Vincúlalo al objetivo que ayuda a dominar. Un detalle descrito por separado merece su propio objetivo solo si el material enseña a utilizarlo o distinguirlo independientemente.
- support: ejemplo, caso, analogía o contexto que ilustra un objetivo. Los tipos example y case_study siempre son support.

REGLAS:
1. Clasifica y agrupa cada alias exactamente una vez, incluso si repite otro. Usa un solo esencial para el mismo aprendizaje, con sus otras formulaciones como componentes.
2. Los nombres, etiquetas de importancia y niveles de detalle del inventario son pistas. La prioridad depende de lo que el documento enseña a hacer, explicar o decidir.
3. No fijes un número de esenciales. Conserva todos los resultados de aprendizaje distintos y evita evaluar dos veces el mismo resultado.
4. En listas, formularios, modelos y procedimientos, organiza los elementos bajo su objetivo principal. Da un objetivo propio a las partes que la lección exige aplicar, comparar o reconocer por separado de forma significativa.
5. En targetMappings vincula cada componente con uno o más esenciales. Vincula ejemplos y apoyos cuando exista una relación clara.
6. Usa grupos pedagógicos coherentes. Sus títulos organizan los conocimientos y no cuentan como nuevos objetivos.
7. Trabaja únicamente con los aliases suministrados y devuelve el JSON del esquema.`;

export function parseStudyLearningDesignAIResponse(rawResponse: string, compact = false, ignoreEssentialTargets = false): StudyLearningDesignAIResponse {
  let cleaned = rawResponse.trim();
  cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();
  const firstObject = cleaned.indexOf("{");
  const lastObject = cleaned.lastIndexOf("}");
  if (firstObject >= 0 && lastObject > firstObject) {
    cleaned = cleaned.slice(firstObject, lastObject + 1);
  }
  const value = JSON.parse(cleaned);
  return compact ? expandCompactLearningDesign(value, ignoreEssentialTargets) : value as StudyLearningDesignAIResponse;
}

function stableGroupId(title: string, order: number): string {
  const normalized = title.trim().toLowerCase().replace(/\s+/g, " ");
  const hash = crypto.createHash("sha256").update(`${order}|${normalized}`).digest("hex").slice(0, 10);
  return `learning-group-${hash}`;
}

function validateAliasArray(value: unknown, label: string, knownAliases: Set<string>, errors: string[]): string[] {
  if (!Array.isArray(value)) {
    errors.push(`${label} debe ser un arreglo.`);
    return [];
  }
  const seen = new Set<string>();
  const valid: string[] = [];
  value.forEach((alias, index) => {
    if (typeof alias !== "string" || !knownAliases.has(alias)) {
      errors.push(`${label}[${index}] contiene un alias desconocido.`);
      return;
    }
    if (seen.has(alias)) {
      errors.push(`${label} repite el alias ${alias}.`);
      return;
    }
    seen.add(alias);
    valid.push(alias);
  });
  return valid;
}

export function validateAndTranslateStudyLearningDesign(
  response: StudyLearningDesignAIResponse,
  knowledgeItems: KnowledgeItem[],
  aliasToKnowledgeItemId: Record<string, string>
): { design?: ValidatedStudyLearningDesign; errors: string[] } {
  const errors: string[] = [];
  if (!response || typeof response !== "object") {
    return { errors: ["La organización pedagógica no es un objeto válido."] };
  }

  const knownAliases = new Set(Object.keys(aliasToKnowledgeItemId));
  const itemById = new Map(knowledgeItems.map(item => [item.id, item]));
  const essentialAliases = validateAliasArray(response.essentialAliases, "essentialAliases", knownAliases, errors);
  const componentAliases = validateAliasArray(response.componentAliases, "componentAliases", knownAliases, errors);
  const supportAliases = validateAliasArray(response.supportAliases, "supportAliases", knownAliases, errors);
  const roleLists: Array<[StudyLearningRole, string[]]> = [
    ["essential", essentialAliases],
    ["component", componentAliases],
    ["support", supportAliases]
  ];
  const roleByAlias = new Map<string, StudyLearningRole>();

  roleLists.forEach(([role, aliases]) => {
    aliases.forEach(alias => {
      const previous = roleByAlias.get(alias);
      if (previous) errors.push(`${alias} aparece como ${previous} y ${role}.`);
      else roleByAlias.set(alias, role);
    });
  });

  knownAliases.forEach(alias => {
    if (!roleByAlias.has(alias)) errors.push(`${alias} no recibió ningún rol educativo.`);
  });
  if (essentialAliases.length === 0) errors.push("La lección debe conservar al menos un conocimiento essential.");

  for (const alias of knownAliases) {
    const item = itemById.get(aliasToKnowledgeItemId[alias]);
    const role = roleByAlias.get(alias);
    if (!item || !role) continue;
    if (isSupportKnowledgeType(item.type) && role !== "support") {
      errors.push(`${alias} (${item.title}) es ${item.type} y debe ser support.`);
    }
  }

  const essentialSet = new Set(essentialAliases);
  const targetsByAlias = new Map<string, string[]>();
  if (!Array.isArray(response.targetMappings)) {
    errors.push("targetMappings debe ser un arreglo.");
  } else {
    response.targetMappings.forEach((mapping, index) => {
      if (!mapping || typeof mapping.alias !== "string" || !knownAliases.has(mapping.alias)) {
        errors.push(`targetMappings[${index}] contiene un alias desconocido.`);
        return;
      }
      if (roleByAlias.get(mapping.alias) === "essential") {
        errors.push(`targetMappings[${index}] no puede usar un essential como elemento dependiente.`);
        return;
      }
      if (targetsByAlias.has(mapping.alias)) {
        errors.push(`targetMappings repite ${mapping.alias}.`);
        return;
      }
      const targets = validateAliasArray(
        mapping.targetAliases,
        `targetMappings[${index}].targetAliases`,
        knownAliases,
        errors
      ).filter(alias => {
        if (!essentialSet.has(alias)) {
          errors.push(`${mapping.alias} apunta a ${alias}, que no es essential.`);
          return false;
        }
        return true;
      });
      targetsByAlias.set(mapping.alias, targets);
    });
  }

  componentAliases.forEach(alias => {
    if ((targetsByAlias.get(alias) || []).length === 0) {
      errors.push(`${alias} es component y necesita al menos un essential objetivo.`);
    }
  });

  const groupByAlias = new Map<string, StudyLearningGroupAssignment>();
  if (!Array.isArray(response.groups) || response.groups.length === 0) {
    errors.push("groups debe contener al menos una agrupación pedagógica.");
  } else {
    response.groups.forEach((group, index) => {
      if (!group || typeof group.title !== "string" || !group.title.trim()) {
        errors.push(`groups[${index}].title es obligatorio.`);
        return;
      }
      if (typeof group.summary !== "string" || !group.summary.trim()) {
        errors.push(`groups[${index}].summary es obligatorio.`);
        return;
      }
      const groupAliases = [
        ...validateAliasArray(group.essentialAliases, `groups[${index}].essentialAliases`, knownAliases, errors),
        ...validateAliasArray(group.componentAliases, `groups[${index}].componentAliases`, knownAliases, errors),
        ...validateAliasArray(group.supportAliases, `groups[${index}].supportAliases`, knownAliases, errors)
      ];
      if (groupAliases.length === 0) {
        errors.push(`groups[${index}] no contiene conocimientos.`);
      }
      const assignment: StudyLearningGroupAssignment = {
        id: stableGroupId(group.title, index),
        title: group.title.trim(),
        summary: group.summary.trim(),
        order: index
      };
      groupAliases.forEach(alias => {
        if (groupByAlias.has(alias)) errors.push(`${alias} aparece en más de un grupo.`);
        else groupByAlias.set(alias, assignment);
      });
    });
  }
  knownAliases.forEach(alias => {
    if (!groupByAlias.has(alias)) errors.push(`${alias} no pertenece a ningún grupo.`);
  });

  if (errors.length > 0) return { errors };

  const roleByKnowledgeItemId: Record<string, StudyLearningRole> = {};
  const masteryTargetsByKnowledgeItemId: Record<string, string[]> = {};
  const groupByKnowledgeItemId: Record<string, StudyLearningGroupAssignment> = {};
  for (const alias of knownAliases) {
    const id = aliasToKnowledgeItemId[alias];
    roleByKnowledgeItemId[id] = roleByAlias.get(alias)!;
    masteryTargetsByKnowledgeItemId[id] = (targetsByAlias.get(alias) || [])
      .map(targetAlias => aliasToKnowledgeItemId[targetAlias]);
    groupByKnowledgeItemId[id] = groupByAlias.get(alias)!;
  }

  return {
    errors: [],
    design: {
      roleByKnowledgeItemId,
      masteryTargetsByKnowledgeItemId,
      groupByKnowledgeItemId,
      essentialKnowledgeItemIds: essentialAliases.map(alias => aliasToKnowledgeItemId[alias]),
      componentKnowledgeItemIds: componentAliases.map(alias => aliasToKnowledgeItemId[alias]),
      supportKnowledgeItemIds: supportAliases.map(alias => aliasToKnowledgeItemId[alias])
    }
  };
}

export function buildStudyLearningDesignPrompt(
  knowledgeItems: KnowledgeItem[],
  reverseAliases: Record<string, string>,
  existingSupportTargets: Map<string, string[]>
): string {
  const formatted = knowledgeItems.map(item => {
    const alias = reverseAliases[item.id];
    const targetAliases = (existingSupportTargets.get(item.id) || [])
      .map(id => reverseAliases[id])
      .filter(Boolean);
    return `Alias: ${alias}
Tipo: ${item.type}
Título: ${item.title}
Explicación: ${item.explanation}
Importancia previa: ${item.importance}
Alcance: ${item.scope || "general"}
Relaciones de apoyo ya validadas: ${targetAliases.length > 0 ? targetAliases.join(", ") : "ninguna"}
---`;
  }).join("\n");

  return `Organiza pedagógicamente el siguiente inventario completo de la lección:

${formatted}

Devuelve exclusivamente el JSON válido sin markdown ni explicaciones adicionales.`;
}

class InvalidLearningDesignResponse extends Error {
  constructor(readonly errors: string[]) {
    super("La organización pedagógica recibida no es válida.");
  }
}

async function designLesson(
  provider: AIProvider,
  knowledgeItems: KnowledgeItem[],
  existingSupportTargets: Map<string, string[]>,
  signal?: AbortSignal,
  compact = false,
  checkpoint?: LessonAnalysisCheckpoint
): Promise<GroupDesignResult> {
  const aliasToKnowledgeItemId: Record<string, string> = {};
  const reverseAliases: Record<string, string> = {};
  knowledgeItems.forEach((item, index) => {
    const alias = `K${String(index + 1).padStart(3, "0")}`;
    aliasToKnowledgeItemId[alias] = item.id;
    reverseAliases[item.id] = alias;
  });
  const prompt = buildStudyLearningDesignPrompt(knowledgeItems, reverseAliases, existingSupportTargets);
  const itemIds = knowledgeItems.map(item => item.id);
  const usesLocalModel = Boolean(process.env.LUMOSTUDY_LOCAL_AI_URL);
  let errors: string[] = [];

  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const request = prompt + (attempt > 0 ? `\n\nCorrige estos errores del intento anterior:\n${errors.slice(0, 12).join("\n")}` : "");
      const system = compact
        ? studyLearningDesignSystemInstruction + "\n\n" + compactLearningDesignInstruction
        : studyLearningDesignSystemInstruction;
      const schema = compact ? compactLearningDesignSchema : studyLearningDesignResponseSchema;
      const options = compact ? { maxTokens: 12_288, temperature: 0 } : undefined;
      const requestDesign = async () => {
        try {
          const raw = await provider.analyze(request, system, schema, signal, options);
          const parsed = parseStudyLearningDesignAIResponse(raw, compact, usesLocalModel);
          if (usesLocalModel && !compact && Array.isArray(parsed?.essentialAliases) && Array.isArray(parsed.targetMappings)) {
            const essentials = new Set(parsed.essentialAliases);
            parsed.targetMappings = parsed.targetMappings.filter(mapping => !essentials.has(mapping?.alias));
          }
          const validation = validateAndTranslateStudyLearningDesign(parsed, knowledgeItems, aliasToKnowledgeItemId);
          if (!validation.design) throw new InvalidLearningDesignResponse(validation.errors);
          return { validation };
        } catch (error) {
          if (error instanceof AIProviderRequestError && error.outputTruncated && knowledgeItems.length > 2) {
            return { truncated: true as const };
          }
          throw error;
        }
      };
      const step = "activities:design:response:" + knowledgeItems[0]?.id + ":" + knowledgeItems.length + ":" + attempt;
      // Persist successful requests and length cutoffs before attempting a shorter format or the next group.
      const response = checkpoint
        ? await checkpoint.run(step, [getActiveModel(), itemIds, request, system, schema, options], requestDesign)
        : await requestDesign();
      if (response.truncated) {
        throw new AIProviderRequestError("OpenRouter alcanzó el límite de salida antes de completar la respuesta.",
          undefined, true, true);
      }
      return response.validation;
    } catch (error) {
      signal?.throwIfAborted();
      if (error instanceof AIProviderRequestError && !error.invalidOutput) throw error;
      errors = error instanceof InvalidLearningDesignResponse
        ? error.errors
        : [error instanceof Error ? error.message : "No se pudo interpretar la organización pedagógica."];
      if (error instanceof AIProviderRequestError && error.outputTruncated) {
        if (compact) return { errors, outputTruncated: true };
        compact = true;
        errors = [];
        continue;
      }
    }
    if (!compact && attempt >= 1) break;
  }

  return { errors };
}

export async function generateStudyLearningDesign(
  provider: AIProvider,
  knowledgeItems: KnowledgeItem[],
  existingSupportTargets: Map<string, string[]>,
  signal?: AbortSignal,
  checkpoint?: LessonAnalysisCheckpoint
) {
  let result = await designLesson(provider, knowledgeItems, existingSupportTargets, signal, knowledgeItems.length >= 20, checkpoint);
  if (!result.design && knowledgeItems.length > 8) {
    console.warn("[StudyPackage] Reanudando organización pedagógica por grupos", { concepts: knowledgeItems.length });
    result = await designLessonInGroups(knowledgeItems,
      items => designLesson(provider, items, existingSupportTargets, signal, true, checkpoint), existingSupportTargets);
  }
  if (result.design) {
    result.design = await refineLearningObjectives(provider, knowledgeItems, result.design, existingSupportTargets, signal);
  }
  return result;
}

export function applyLearningDesignToGuideEntry(
  entry: StudyGuideEntry,
  design: ValidatedStudyLearningDesign
): StudyGuideEntry {
  const group = design.groupByKnowledgeItemId[entry.knowledgeItemId];
  const learningRole = design.roleByKnowledgeItemId[entry.knowledgeItemId];
  const designedTargets = design.masteryTargetsByKnowledgeItemId[entry.knowledgeItemId] || [];
  const existingTargets = (entry.supportTargetKnowledgeItemIds || []).flatMap(id =>
    design.roleByKnowledgeItemId[id] === "essential" ? [id] : design.masteryTargetsByKnowledgeItemId[id] ?? []
  );
  const masteryTargetKnowledgeItemIds = Array.from(new Set([...designedTargets, ...existingTargets]))
    .filter(id => design.roleByKnowledgeItemId[id] === "essential")
    .sort();
  return {
    ...entry,
    learningRole,
    masteryTargetKnowledgeItemIds,
    learningGroupId: group.id,
    learningGroupTitle: group.title,
    learningGroupSummary: group.summary,
    learningGroupOrder: group.order
  };
}

/** Paquetes anteriores a la selección educativa conservan su comportamiento. */
export function isEssentialGuideEntry(entry: StudyGuideEntry): boolean {
  if (entry.learningRole) return entry.learningRole === "essential";
  return entry.isSupport !== true && !isSupportKnowledgeType(entry.type);
}

export function hasExplicitLearningDesign(entries: StudyGuideEntry[]): boolean {
  return entries.some(entry => entry.learningRole !== undefined);
}
