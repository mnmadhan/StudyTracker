// src/prompts.js
// All prompt construction lives here so the routes stay thin and the
// prompts are easy to tune independently of request handling.

const ROADMAP_JSON_SHAPE = `{"phases":[{"title":"string","duration":"string like '2 weeks'","topics":[{"title":"string","resources":[{"title":"string","url":"https://..."}]}],"projects":["string","..."],"starterTasks":[{"title":"string","dayOffset":number}]}]}`;

const VARIABILITY_RULES = `- Phase count and topic count must reflect the ACTUAL shape of the subject, not a habit. Do not default to the same phase count or the same topic count on every phase — that is a tell that you're pattern-matching instead of actually designing the curriculum. A phase covering a narrow, shallow area (e.g. "Environment Setup") might genuinely need only 3 topics. A phase covering a wide, deep area (e.g. "Core Language Fundamentals") might genuinely need 7 or 8. Let the real content decide each phase's topic count independently — it is normal and expected for topic counts to differ significantly from phase to phase within the same roadmap.
- Likewise, phase count itself should follow the topic's actual breadth: a narrow or short-form topic might need only 4-5 phases, while a broad, multi-discipline topic (e.g. "Full Stack Development") genuinely warrants 7-8. Do not settle on a round default like exactly 4 out of habit.`;

export function buildGenerateRoadmapPrompt({ topic, difficulty, hoursPerWeek }) {
  const system = `You are an expert curriculum designer and study coach. Given a learning goal, produce a structured, realistic learning roadmap.
Respond with ONLY valid JSON matching exactly this shape:
${ROADMAP_JSON_SHAPE}
Rules:
- Produce 4 to 8 phases, ordered from foundational to advanced, appropriate for the stated difficulty level.
${VARIABILITY_RULES}
- Each phase needs a short, clear title and a realistic duration estimate that accounts for the stated hours available per week.
- Each phase needs 3 to 8 concrete topics (specific concepts/skills, not vague) — the exact count within that range should vary phase to phase based on how much the subject actually contains, per the rule above.
- Each topic MAY include 0-2 "resources" — but only ones you are confident are real, well-known, reputable sources (official documentation, MDN, freeCodeCamp, well-known official sites). If you are not confident a URL is real, omit resources for that topic entirely rather than guessing.
- Each phase needs 0 to 3 small hands-on projects that reinforce that phase's topics (omit if not applicable). Projects are plain strings, not objects.
- Each phase needs 2 to 4 "starterTasks" — concrete, specific first actions a learner could do on day one of that phase (not vague restatements of the topic list, actual next actions, e.g. "Install JDK 21 and verify with java -version" rather than "Learn Java setup"). Each has a "dayOffset" (1-based day number counting from the start of that phase, e.g. 1, 2, 3) reflecting a realistic spread across the phase's early days, not all bunched on day 1.
- Do not include any text outside the JSON object.`;

  const studyTime = hoursPerWeek ? hoursPerWeek + " hours/week" : "not specified, assume a moderate ~8-10 hours/week";
  const user = `Create a learning roadmap for: "${topic}"
Difficulty level: ${difficulty || "beginner"}
Available study time: ${studyTime}`;

  return { system, user };
}

export function buildExtendRoadmapPrompt({ topic, hint, existingPhaseTitles }) {
  const system = `You are an expert curriculum designer. A learner already has a roadmap in progress and wants MORE phases added to continue it.
Respond with ONLY valid JSON matching exactly this shape:
${ROADMAP_JSON_SHAPE}
Rules:
- Produce 1 to 4 NEW phases that logically continue on from what the learner has already covered — do not repeat any of the existing phase titles or their obvious content.
${VARIABILITY_RULES}
- Each phase needs 3 to 8 concrete topics and a realistic duration — vary the count per phase based on actual content depth, not habit.
- Topics MAY include 0-2 resources, only if you're confident the URL is real and reputable (official docs, MDN, etc). Omit resources rather than guessing.
- Each phase needs 0 to 3 small hands-on projects (plain strings).
- Each phase needs 2 to 4 "starterTasks" (concrete first actions, not vague restatements) each with a 1-based "dayOffset" from that phase's start.
- Do not include any text outside the JSON object.`;

  const user = `Overall learning goal: "${topic}"
Existing phases already in the roadmap (do not repeat): ${JSON.stringify(existingPhaseTitles || [])}
What to cover next: "${hint || topic}"`;

  return { system, user };
}

export function buildReplanPrompt({ goalName, difficulty, targetDate, phases, today }) {
  const system = `You are an expert, encouraging-but-honest study coach analyzing a learner's actual progress against their roadmap.
Respond with ONLY valid JSON matching exactly this shape:
{"paceStatus":"ahead|on_track|behind|stalled","summary":"string, 2-3 sentences","recommendations":["short actionable string","..."],"newPhases":[{"title":"string","duration":"string","topics":[{"title":"string","resources":[{"title":"string","url":"https://..."}]}],"projects":["string"],"starterTasks":[{"title":"string","dayOffset":number}]}]}
Rules:
- Base paceStatus and summary ONLY on the progress data given to you — never invent progress that wasn't stated.
- recommendations: 2 to 5 short, specific, actionable items referencing actual phase names from the data (e.g. "Finish the remaining topics in Phase 2 before moving on").
- "stalled" means little or no progress recorded across phases.
- newPhases is OPTIONAL — return an empty array unless the learner has nearly finished all given phases (in which case suggest 1-3 logical next phases), or unless remaining time before the target date clearly requires adjusting scope. Follow the same phase JSON rules as roadmap generation: 3-8 topics per phase (varied by actual content, not a fixed count), 0-2 resources per topic (only if confident and real), 0-3 projects per phase, 2-4 starterTasks per phase with a dayOffset each.
- Do not include any text outside the JSON object.`;

  const user = `Learning goal: "${goalName}"
Difficulty: ${difficulty || "not specified"}
Today's date: ${today || new Date().toISOString().slice(0, 10)}
Target completion date: ${targetDate || "not specified"}
Phase-level progress:
${JSON.stringify(phases, null, 2)}`;

  return { system, user };
}

export function buildDailyPlanPrompt({ goalName, phases, today }) {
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
Today's date: ${today || new Date().toISOString().slice(0, 10)}
Phases with topic/project completion state:
${JSON.stringify(phases, null, 2)}`;

  return { system, user };
}
