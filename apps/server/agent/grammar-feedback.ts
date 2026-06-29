/**
 * Grammar-feedback contract (SPEC §11). The writing-grading LLM call returns JSON; this parses and
 * schema-validates that UNTRUSTED output before anything acts on it (rule 03) — never `eval`, fail
 * closed on any shape violation. Wire keys are snake_case; the domain shape is camelCase.
 *
 * Wire: { corrected_text, errors:[{span,type,fix,explanation}], score (0..100), encouragement }
 */

export interface GrammarError {
  span: string;
  type: string;
  fix: string;
  explanation: string;
}

export interface GrammarFeedback {
  correctedText: string;
  errors: GrammarError[];
  score: number;
  encouragement: string;
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null;
}

function asString(v: unknown, field: string): string {
  if (typeof v !== "string") throw new Error(`grammar feedback: ${field} must be a string`);
  return v;
}

/** Parse + validate grammar feedback from raw LLM output (a JSON string or already-parsed value). */
export function parseGrammarFeedback(raw: unknown): GrammarFeedback {
  let data: unknown = raw;
  if (typeof raw === "string") {
    try {
      data = JSON.parse(raw);
    } catch {
      throw new Error("grammar feedback was not valid JSON");
    }
  }
  if (!isRecord(data)) throw new Error("grammar feedback must be a JSON object");

  const score = data.score;
  if (typeof score !== "number" || !Number.isFinite(score) || score < 0 || score > 100) {
    throw new Error("grammar feedback: score must be a number in 0..100");
  }

  if (!Array.isArray(data.errors)) throw new Error("grammar feedback: errors must be an array");
  const errors: GrammarError[] = data.errors.map((e, i) => {
    if (!isRecord(e)) throw new Error(`grammar feedback: errors[${i}] must be an object`);
    return {
      span: asString(e.span, `errors[${i}].span`),
      type: asString(e.type, `errors[${i}].type`),
      fix: asString(e.fix, `errors[${i}].fix`),
      explanation: asString(e.explanation, `errors[${i}].explanation`),
    };
  });

  return {
    correctedText: asString(data.corrected_text, "corrected_text"),
    errors,
    score: Math.round(score),
    encouragement: asString(data.encouragement, "encouragement"),
  };
}
