import { Type } from "../knowledge/aiJsonSchema";
import type { StudyLearningDesignAIResponse } from "./studyLearningDesign";

export const compactLearningDesignSchema = {
  type: Type.OBJECT,
  properties: {
    groups: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: { title: { type: Type.STRING }, summary: { type: Type.STRING } },
        required: ["title", "summary"],
        additionalProperties: false
      }
    },
    items: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          role: { type: Type.STRING, enum: ["essential", "component", "support"] },
          group: { type: Type.INTEGER },
          targets: { type: Type.ARRAY, items: { type: Type.STRING } }
        },
        required: ["id", "role", "group", "targets"],
        additionalProperties: false
      }
    }
  },
  required: ["groups", "items"],
  additionalProperties: false
};

export const compactLearningDesignInstruction = [
  "FORMATO DE RESPUESTA: emite solo el objeto compacto del esquema actual.",
  "Cada grupo tiene un título y un resumen corto. Numéralos desde cero según su posición en groups.",
  "Cada alias aparece una vez en items: id, role, group y targets.",
  "Un elemento essential siempre lleva targets: []. Solo component y support pueden apuntar a los esenciales que explican o ilustran.",
  "No dupliques listas de aliases ni incluyas razonamiento o texto fuera del JSON."
].join(" ");

const roleKeys = { essential: "essentialAliases", component: "componentAliases", support: "supportAliases" } as const;

export function expandCompactLearningDesign(value: unknown, ignoreEssentialTargets = false): StudyLearningDesignAIResponse {
  const input = value as {
    groups?: Array<{ title: unknown; summary: unknown }>;
    items?: Array<{ id: unknown; role: unknown; group: unknown; targets: unknown }>;
  };
  if (!input || !Array.isArray(input.groups) || !Array.isArray(input.items)) {
    throw new Error("La organización compacta devolvió una lista incompleta.");
  }
  const output: StudyLearningDesignAIResponse = {
    essentialAliases: [], componentAliases: [], supportAliases: [], targetMappings: [],
    groups: input.groups.map(group => {
      if (!group || typeof group.title !== "string" || typeof group.summary !== "string") {
        throw new Error("La organización compacta devolvió un grupo incompleto.");
      }
      return { title: group.title, summary: group.summary, essentialAliases: [], componentAliases: [], supportAliases: [] };
    })
  };
  for (const item of input.items) {
    const role = item?.role;
    if (typeof item?.id !== "string" || (role !== "essential" && role !== "component" && role !== "support") ||
        typeof item.group !== "number" || !Number.isInteger(item.group) || !output.groups[item.group] ||
        !Array.isArray(item.targets) || item.targets.some(target => typeof target !== "string")) {
      throw new Error("La organización compacta devolvió un concepto sin rol, grupo o referencias válidas.");
    }
    const field = roleKeys[role];
    output[field].push(item.id);
    output.groups[item.group][field].push(item.id);
    if (item.targets.length && !(ignoreEssentialTargets && role === "essential")) {
      output.targetMappings.push({ alias: item.id, targetAliases: item.targets });
    }
  }
  return output;
}
