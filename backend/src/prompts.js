// src/prompts.js
// All prompt construction lives here so the routes stay thin and the
// prompts are easy to tune independently of request handling.

const ROADMAP_JSON_SHAPE = `{"phases":[{"title":"string","duration":"string like '2 weeks'","topics":[{"title":"string","resources":[{"title":"string","url":"https://..."}]}],"projects":["string","..."]}]}`;

export function buildGenerateRoadmapPrompt({ topic, difficulty, hoursPerWeek }) {
  const system = `You are an expert curriculum designer and study coach. Given a learning goal, produce a structured, realistic learning roadmap.
Respond with ONLY valid JSON matching exactly this shape:
${ROADMAP_JSON_SHAPE}
Rules:
- Produce 4 to 8 phases, ordered from foundational to advanced, appropriate for the stated difficulty level.
- Each phase needs a short, clear title and a realistic duration estimate that accounts for the stated hours available per week.
- Each phase needs 3 to 7 concrete topics (specific concepts/skills, not vague).
- Each topic MAY include 0-2 "resources" — but only ones you are confident are real, well-known, reputable sources (official documentation, MDN, freeCodeCamp, well-known official sites). If you are not confident a URL is real, omit resources for that topic entirely rather than guessing.
- Each phase needs 0 to 3 small hands-on projects that reinforce that phase's topics (omit if not applicable). Projects are plain strings, not objects.
- Do not include any text outside the JSON object.`;

  const user = `Create a learning roadmap for: "${topic}"
Difficulty level: ${difficulty || "beginner"}
Available study time: ${hoursPerWeek ? `${hoursPerWeek} hours/week` : "not specified, assume a moderate ~8-10 hours/week"}`;

  return { system, user };
}

export function buildExtendRoadmapPrompt({ topic, hint, existingPhaseTitles }) {
  const system = `You are an expert curriculum designer. A learner already has a roadmap in progress and wants MORE phases added to continue it.
Respond with ONLY valid JSON matching exactly this shape:
${ROADMAP_JSON_SHAPE}
Rules:
- Produce 1 to 4 NEW phases that logically continue on from what the learner has already covered — do not repeat any of the existing phase titles or their obvious content.
- Each phase needs 3 to 7 concrete topics and a realistic duration.
- Topics MAY include 0-2 resources, only if you're confident the URL is real and reputable (official docs, MDN, etc). Omit resources rather than guessing.
- Each phase needs 0 to 3 small hands-on projects (plain strings).
- Do not include any text outside the JSON object.`;

  const user = `Overall learning goal: "${topic}"
Existing phases already in the roadmap (do not repeat): ${JSON.stringify(existingPhaseTitles || [])}
What to cover next: "${hint || topic}"`;

  return { system, user };
}

export function buildReplanPrompt({ goalName, difficulty, targetDate, phases }) {
  const system = `You are an expert, encouraging-but-honest study coach analyzing a learner's actual progress against their roadmap.
Respond with ONLY valid JSON matching exactly this shape:
{"paceStatus":"ahead|on_track|behind|stalled","summary":"string, 2-3 sentences","recommendations":["short actionable string","..."],"newPhases":[{"title":"string","duration":"string","topics":[{"title":"string","resources":[{"title":"string","url":"https://..."}]}],"projects":["string"]}]}
Rules:
- Base paceStatus and summary ONLY on the progress data given to you — never invent progress that wasn't stated.
- recommendations: 2 to 5 short, specific, actionable items referencing actual phase names from the data (e.g. "Finish the remaining topics in Phase 2 before moving on").
- "stalled" means little or no progress recorded across phases.
- newPhases is OPTIONAL — return an empty array unless the learner has nearly finished all given phases (in which case suggest 1-3 logical next phases), or unless remaining time before the target date clearly requires adjusting scope. Follow the same phase JSON rules as roadmap generation: 3-7 topics per phase, 0-2 resources per topic (only if confident and real), 0-3 projects per phase.
- Do not include any text outside the JSON object.`;

  const user = `Learning goal: "${goalName}"
Difficulty: ${difficulty || "not specified"}
Today's date: ${new Date().toISOString().slice(0, 10)}
Target completion date: ${targetDate || "not specified"}
Phase-level progress:
${JSON.stringify(phases, null, 2)}`;

  return { system, user };
}

export function buildDailyPlanPrompt({ goalName, phases }) {
  const system = `You are an AI study coach. Given a learner's roadmap with per-item completion state, suggest a focused, realistic study plan for TODAY only.
Respond with ONLY valid JSON matching exactly this shape:
{"message":"short single-sentence context or motivation","suggestedTasks":[{"title":"string","phaseTitle":"string","estMinutes":number,"reason":"short string"}]}
Rules:
- Suggest 2 to 5 tasks for today, pulled ONLY from topics/projects that are marked incomplete in the data given — never invent new topics.
- Prioritize the earliest incomplete phase first (don't jump ahead to a later phase while an earlier one has incomplete items), unless everything earlier is done.
- estMinutes should be realistic, between 15 and 90.
- reason: one short clause on why this task makes sense today.
- Do not include any text outside the JSON object.`;

  const user = `Learning goal: "${goalName}"
Today's date: ${new Date().toISOString().slice(0, 10)}
Phases with topic/project completion state:
${JSON.stringify(phases, null, 2)}`;

  return { system, user };
}
