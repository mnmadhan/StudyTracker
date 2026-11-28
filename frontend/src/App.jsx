import { useState, useRef, useEffect } from "react";
import {
  BookOpen, Target, CheckCircle, Plus, Trash2, Edit2, Save, X,
  ChevronDown, ChevronUp, ChevronRight, MoreVertical, AlarmClock,
  Circle, BarChart2, History, Github,
  Sparkles, Loader2, AlertCircle, TrendingUp, RefreshCw,
  CalendarCheck, ExternalLink
} from "lucide-react";
import { generateRoadmap, extendRoadmap, replanRoadmap, getDailyPlan, checkBackendHealth } from "./api";
import { todayStr, offsetToDate, prettyDate } from "./dates";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

// Focus an input when it appears (used instead of the autoFocus attribute).
const focusOnMount = el => { el?.focus(); };

function phaseDates(phase) {
  if (!phase.startDate) return "";
  const start = prettyDate(phase.startDate);
  return phase.endDate ? start + " to " + prettyDate(phase.endDate) : start;
}

// "Can't reach the AI" hint, or the last AI error, or nothing.
function AiMessage({ backendUp, error, downText }) {
  if (!backendUp) return <div className="ai-hint">{downText}</div>;
  if (!error) return null;
  return <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{error}</div>;
}

const uid = () => Math.random().toString(36).slice(2, 10);

/* ---------- AI Roadmap Generator + Adaptive Tracker ----------
   All AI calls now go through the backend proxy in ./api.js, which holds
   the Gemini key server-side. See api.js + backend/README.md. */

// Turns AI phase output (topics may be strings or {title,resources}) into
// the app's internal phase shape used throughout the UI/localStorage.
function toInternalPhases(aiPhases) {
  return aiPhases.map(p => ({
    id: uid(),
    title: p.title,
    duration: p.duration,
    topics: (p.topics || []).map(t => {
      const title = typeof t === "string" ? t : t.title;
      const resources = typeof t === "string" ? [] : (t.resources || []);
      return { id: uid(), title, completed: false, notes: "", resources };
    }),
    projects: (p.projects || []).map(title => ({ id: uid(), title, completed: false, repo: "" })),
    tasks: (p.starterTasks || []).map(t => ({
      id: uid(),
      title: t.title,
      dueDate: offsetToDate(t.dayOffset),
      status: "not-started",
      createdAt: new Date().toISOString()
    })),
    createdAt: new Date().toISOString()
  }));
}

// Builds the compact progress summary the /tracker endpoints need, without
// sending full notes/repos/resources to the AI.
function phasesProgressSummary(phases) {
  return phases.map(p => ({
    title: p.title,
    totalTopics: p.topics.length,
    completedTopics: p.topics.filter(t => t.completed).length,
    totalProjects: p.projects.length,
    completedProjects: p.projects.filter(pr => pr.completed).length,
    totalTasks: (p.tasks || []).length,
    completedTasks: (p.tasks || []).filter(t => t.status === "studied").length
  }));
}

function phasesForDailyPlan(phases) {
  return phases.map(p => ({
    title: p.title,
    topics: p.topics.map(t => ({ title: t.title, completed: t.completed })),
    projects: p.projects.map(pr => ({ title: pr.title, completed: pr.completed }))
  }));
}

const PACE_LABEL = {
  ahead: { text: "Ahead of pace", color: "var(--green)" },
  on_track: { text: "On track", color: "var(--brand)" },
  behind: { text: "Behind pace", color: "var(--amber)" },
  stalled: { text: "Stalled", color: "var(--red)" }
};

const STATUS = {
  "not-started": { label: "Not Started", next: "studying", Icon: Circle },
  "studying": { label: "Studying", next: "studied", Icon: AlarmClock },
  "studied": { label: "Studied", next: "not-started", Icon: CheckCircle },
};

const motivate = (pct, total) => {
  if (!total) return "No goals logged yet — add one to start.";
  if (pct === 100) return "Phase complete. Every item checked off.";
  if (pct >= 75) return "Close to done. Steady work from here.";
  if (pct >= 50) return "Past the halfway mark.";
  if (pct >= 25) return "Early days. The habit is what matters now.";
  return "Just getting started.";
};

function TopicRow({ phaseId, topic, fns }) {
  const [edit, setEdit] = useState(false);
  const [t, setT] = useState(topic.title);
  const [notes, setNotes] = useState(false);
  const commit = () => { fns.updateTopic(phaseId, topic.id, { title: t }); setEdit(false); };
  return (
    <div>
      <div className="item-row">
        <button className={`chk-btn ${topic.completed ? "chk-done" : "chk-no"}`}
          onClick={() => fns.updateTopic(phaseId, topic.id, { completed: !topic.completed })}>
          {topic.completed ? <CheckCircle size={16} /> : <Circle size={16} />}
        </button>
        {edit ? (
          <>
            <input className="edit-inline" value={t} onChange={e => setT(e.target.value)}
              onKeyDown={e => e.key === "Enter" && commit()} ref={focusOnMount} />
            <button className="item-btn" onClick={commit}><Save size={13} /></button>
            <button className="item-btn" onClick={() => setEdit(false)}><X size={13} /></button>
          </>
        ) : (
          <>
            <span className={`item-title ${topic.completed ? "done" : ""}`}>{topic.title}</span>
            <div className="item-actions">
              <button className="item-btn" title={topic.resources?.length ? `${topic.resources.length} AI resource(s)` : "Notes"}
                style={topic.resources?.length ? { color: "var(--brand)" } : undefined}
                onClick={() => setNotes(n => !n)}><BookOpen size={12} /></button>
              <button className="item-btn" onClick={() => setEdit(true)}><Edit2 size={12} /></button>
              <button className="item-btn del" onClick={() => fns.deleteTopic(phaseId, topic.id)}><Trash2 size={12} /></button>
            </div>
          </>
        )}
      </div>
      {notes && (
        <>
          <textarea className="notes-area" placeholder="Study notes…" value={topic.notes || ""}
            onChange={e => fns.updateTopic(phaseId, topic.id, { notes: e.target.value })} />
          {topic.resources && topic.resources.length > 0 && (
            <div className="topic-resources">
              {topic.resources.map(r => (
                <a key={r.url} href={r.url} target="_blank" rel="noopener noreferrer" className="resource-chip">
                  <ExternalLink size={11} /> {r.title}
                </a>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ProjectRow({ phaseId, project, fns }) {
  const [edit, setEdit] = useState(false);
  const [t, setT] = useState(project.title);
  const [repo, setRepo] = useState(project.repo || "");
  const commit = () => { fns.updateProject(phaseId, project.id, { title: t, repo }); setEdit(false); };
  return (
    <div className="item-row">
      <button className={`chk-btn ${project.completed ? "chk-done" : "chk-no"}`}
        onClick={() => fns.updateProject(phaseId, project.id, { completed: !project.completed })}>
        {project.completed ? <CheckCircle size={16} /> : <Target size={16} />}
      </button>
      {edit ? (
        <div style={{ flex: 1, display: "flex", flexDirection: "column", gap: 4 }}>
          <input className="edit-inline" value={t} onChange={e => setT(e.target.value)} placeholder="Project title" />
          <input className="edit-inline" value={repo} onChange={e => setRepo(e.target.value)} placeholder="GitHub URL" />
          <div style={{ display: "flex", gap: 4 }}>
            <button className="item-btn" onClick={commit}><Save size={12} /></button>
            <button className="item-btn" onClick={() => setEdit(false)}><X size={12} /></button>
          </div>
        </div>
      ) : (
        <>
          <span className={`item-title ${project.completed ? "done" : ""}`}>{project.title}</span>
          {project.repo && <a href={project.repo} target="_blank" rel="noopener noreferrer"
            style={{ color: "var(--muted)", display: "flex" }}><Github size={13} /></a>}
          <div className="item-actions">
            <button className="item-btn" onClick={() => setEdit(true)}><Edit2 size={12} /></button>
            <button className="item-btn del" onClick={() => fns.deleteProject(phaseId, project.id)}><Trash2 size={12} /></button>
          </div>
        </>
      )}
    </div>
  );
}

function TaskRow({ phaseId, task, fns }) {
  const cfg = STATUS[task.status];
  const Icon = cfg.Icon;
  const colMap = { "not-started": "var(--border2)", studying: "var(--amber)", studied: "var(--green)" };
  const badgeCls = { "not-started": "badge-ns", studying: "badge-st", studied: "badge-done" }[task.status];
  return (
    <div className="task-item">
      <button className="status-btn" style={{ color: colMap[task.status] }}
        onClick={() => fns.updateTask(phaseId, task.id, { status: cfg.next })}>
        <Icon size={16} />
      </button>
      <span className={`task-title ${task.status === "studied" ? "done" : ""}`}>{task.title}</span>
      <span className={`status-badge ${badgeCls}`}>{cfg.label}</span>
      {task.dueDate && <span className="task-date">{prettyDate(task.dueDate)}</span>}
      <div className="item-actions">
        <button className="item-btn del" onClick={() => fns.deleteTask(phaseId, task.id)}><Trash2 size={12} /></button>
      </div>
    </div>
  );
}

function PhaseCard({ phase, index, fns }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState("topics");
  const [menu, setMenu] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [eTitle, setETitle] = useState(phase.title);
  const [eDur, setEDur] = useState(phase.duration || "");
  const [eStart, setEStart] = useState(phase.startDate || "");
  const [eEnd, setEEnd] = useState(phase.endDate || "");
  const [topicD, setTopicD] = useState("");
  const [projD, setProjD] = useState("");
  const [taskD, setTaskD] = useState("");
  const [taskDate, setTaskDate] = useState(todayStr());
  const menuRef = useRef();

  const total = phase.topics.length + phase.projects.length;
  const done = phase.topics.filter(t => t.completed).length + phase.projects.filter(p => p.completed).length;
  const pct = total === 0 ? 0 : Math.round((done / total) * 100);

  useEffect(() => {
    const h = e => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    document.addEventListener("mousedown", h);
    return () => document.removeEventListener("mousedown", h);
  }, []);

  const saveEdit = () => { fns.updatePhase(phase.id, { title: eTitle, duration: eDur, startDate: eStart, endDate: eEnd }); setEditMode(false); setMenu(false); };
  const addTopic = () => { if (topicD.trim()) { fns.addTopic(phase.id, topicD.trim()); setTopicD(""); } };
  const addProj = () => { if (projD.trim()) { fns.addProject(phase.id, projD.trim()); setProjD(""); } };
  const addTask = () => { if (taskD.trim()) { fns.addTask(phase.id, taskD.trim(), taskDate); setTaskD(""); } };

  return (
    <div className={`phase-item${total > 0 && pct === 100 ? " complete" : ""}`}>
      <div className="phase-card">
        {editMode ? (
          <div className="edit-row">
            <input className="edit-fi" value={eTitle} onChange={e => setETitle(e.target.value)} placeholder="Phase title" />
            <input className="edit-fi" value={eDur} onChange={e => setEDur(e.target.value)} placeholder="Duration" style={{ maxWidth: 140 }} />
            <input className="edit-fi" type="date" value={eStart} onChange={e => setEStart(e.target.value)} style={{ maxWidth: 150 }} />
            <input className="edit-fi" type="date" value={eEnd} onChange={e => setEEnd(e.target.value)} style={{ maxWidth: 150 }} />
            <button className="btn-save" onClick={saveEdit}><Save size={13} /> Save</button>
            <button className="btn-cancel" onClick={() => setEditMode(false)}>Cancel</button>
          </div>
        ) : (
          <div className="phase-head">
            <button className="exp-btn" onClick={() => setOpen(o => !o)} aria-label={open ? "Collapse phase" : "Expand phase"} aria-expanded={open}>
              {open ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
            </button>
            <div className="ph-index" aria-label={`Phase ${index + 1}`}>{index + 1}</div>
            <button type="button" className="ph-main" onClick={() => setOpen(o => !o)} aria-expanded={open}>
              <span className="ph-title">{phase.title}</span>
              {(phase.duration || phase.startDate) && (
                <span className="ph-dur">{[phase.duration, phaseDates(phase)].filter(Boolean).join(", ")}</span>
              )}
            </button>
            <div className="ph-prog"><span>{done}/{total}</span><div className="ph-bar"><i style={{ width: `${pct}%` }} /></div></div>
            <div className="menu-wrap" ref={menuRef}>
              <button className="icon-btn" onClick={() => setMenu(m => !m)} aria-label="Phase options"><MoreVertical size={16} /></button>
              {menu && (
                <div className="dropdown">
                  <button onClick={() => { setEditMode(true); setMenu(false); }}><Edit2 size={14} /> Edit phase</button>
                  <button className="del" onClick={() => {
                    setMenu(false);
                    if (confirm("Delete this phase?")) {
                      fns.deletePhase(phase.id);
                    }
                  }}>
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="phase-meta">
          <span className="phase-meta-item">
            {plural(phase.topics.length, "topic")}, {plural(phase.projects.length, "project")}, {plural((phase.tasks || []).length, "task")}
          </span>
          <span className="phase-meta-item ph-meta-done">{done} of {total} done</span>
        </div>

        {open && (
          <div className="phase-body">
            <div className="tabs">
              <button className={`tab-btn ${tab === "topics" ? "active" : ""}`} onClick={() => setTab("topics")}>Topics</button>
              <button className={`tab-btn ${tab === "projects" ? "active" : ""}`} onClick={() => setTab("projects")}>Projects</button>
              <button className={`tab-btn ${tab === "tasks" ? "active" : ""}`} onClick={() => setTab("tasks")}>Tasks</button>
            </div>

            {tab === "topics" && (
              <>
                <div className="add-row">
                  <input className="add-inp" value={topicD} onChange={e => setTopicD(e.target.value)}
                    placeholder="Add a topic" onKeyDown={e => e.key === "Enter" && addTopic()} />
                  <button className="btn-sm" onClick={addTopic}><Plus size={15} /></button>
                </div>
                {phase.topics.length === 0 && <div className="empty-ph">No topics yet</div>}
                {phase.topics.map(t => <TopicRow key={t.id} phaseId={phase.id} topic={t} fns={fns} />)}
              </>
            )}

            {tab === "projects" && (
              <>
                <div className="add-row">
                  <input className="add-inp" value={projD} onChange={e => setProjD(e.target.value)}
                    placeholder="Add a project" onKeyDown={e => e.key === "Enter" && addProj()} />
                  <button className="btn-sm" onClick={addProj}><Plus size={15} /></button>
                </div>
                {phase.projects.length === 0 && <div className="empty-ph">No projects yet</div>}
                {phase.projects.map(p => <ProjectRow key={p.id} phaseId={phase.id} project={p} fns={fns} />)}
              </>
            )}

            {tab === "tasks" && (
              <>
                <div className="add-row">
                  <input className="add-inp" value={taskD} onChange={e => setTaskD(e.target.value)}
                    placeholder="Add a task" onKeyDown={e => e.key === "Enter" && addTask()} style={{ flex: 2 }} />
                  <input className="add-inp" type="date" value={taskDate}
                    onChange={e => setTaskDate(e.target.value)} style={{ maxWidth: 148 }} />
                  <button className="btn-sm" onClick={addTask}><Plus size={15} /></button>
                </div>
                {(phase.tasks || []).length === 0 && <div className="empty-ph">No tasks yet</div>}
                {(phase.tasks || []).map(tk => <TaskRow key={tk.id} phaseId={phase.id} task={tk} fns={fns} />)}
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function GoalScreen({ onSet, onGenerate, backendUp }) {
  const [val, setVal] = useState("");
  const [difficulty, setDifficulty] = useState("beginner");
  const [hoursPerWeek, setHoursPerWeek] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");
  const submit = () => { if (val.trim()) onSet(val.trim()); };
  const EXAMPLES = ["Java Full Stack", "Data Structures & Algorithms", "Web Development", "GATE Preparation", "React & Node.js", "Python for ML", "DevOps Engineer"];

  const generate = async () => {
    if (!val.trim() || generating) return;
    setError("");
    setGenerating(true);
    try {
      await onGenerate(val.trim(), { difficulty, hoursPerWeek: hoursPerWeek ? Number(hoursPerWeek) : undefined });
    } catch (e) {
      setError(e.message || "Something went wrong.");
    } finally {
      setGenerating(false);
    }
  };

  return (
    <div className="goal-screen fade">
      <div className="gs-title">What do you want to learn?</div>
      <div className="gs-sub">Name a subject and the AI drafts a roadmap you can edit, or start from a blank goal.</div>
      <input className="big-inp" value={val} onChange={e => setVal(e.target.value)}
        placeholder="e.g., Java Full Stack Development"
        onKeyDown={e => e.key === "Enter" && !generating && (backendUp ? generate() : submit())} ref={focusOnMount} />

      <button className="ex-chip custom" onClick={() => setShowAdvanced(s => !s)}>
        {showAdvanced ? "Hide level and pace" : "Set level and weekly hours"}
      </button>
      {showAdvanced && (
        <div className="add-phase-row" style={{ marginBottom: 12, width: "100%" }}>
          <select className="fi" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
          <input className="fi" type="number" min="1" max="80" value={hoursPerWeek}
            onChange={e => setHoursPerWeek(e.target.value)} placeholder="Hours per week (optional)" />
        </div>
      )}

      <button className="btn-ai" onClick={generate} disabled={generating || !val.trim() || !backendUp} title={!backendUp ? "AI service not reachable" : undefined}>
        {generating ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
        {generating ? "Drafting your roadmap…" : "Generate a roadmap"}
      </button>

      <AiMessage backendUp={backendUp} error={error} downText="Can't reach the AI service right now. You can still start a blank goal." />

      <div className="or-divider">or</div>

      <button className="btn-start" onClick={submit}>
        Start a blank goal
      </button>
      <div className="examples-lbl">Or pick an example</div>
      <div className="examples">
        {EXAMPLES.map(ex => (
          <button key={ex} className="ex-chip" onClick={() => onSet(ex)}>{ex}</button>
        ))}
      </div>
    </div>
  );
}

function Dashboard({ goal, fns, onEditGoal, onDeleteGoal, backendUp, onGeneratePhases, onReplan, onDailyPlan }) {
  const [phTitle, setPhTitle] = useState("");
  const [phDur, setPhDur] = useState("");
  const [phStart, setPhStart] = useState(todayStr());
  const [phEnd, setPhEnd] = useState("");
  const [editGoal, setEditGoal] = useState(false);
  const [goalDraft, setGoalDraft] = useState(goal.name);
  const [aiHint, setAiHint] = useState("");
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiError, setAiError] = useState("");
  const [showAiRow, setShowAiRow] = useState(false);

  const [replan, setReplan] = useState(null); // { paceStatus, summary, recommendations, newPhases }
  const [replanLoading, setReplanLoading] = useState(false);
  const [replanError, setReplanError] = useState("");
  const [targetDate, setTargetDate] = useState("");

  const [dailyPlan, setDailyPlan] = useState(null); // { message, suggestedTasks }
  const [dailyLoading, setDailyLoading] = useState(false);
  const [dailyError, setDailyError] = useState("");
  const [addedTasks, setAddedTasks] = useState({}); // index -> true once added

  const runGeneratePhases = async () => {
    if (aiGenerating) return;
    setAiError("");
    const hint = aiHint.trim() || goal.name;
    setAiGenerating(true);
    try {
      await onGeneratePhases(goal.id, hint);
      setAiHint("");
      setShowAiRow(false);
    } catch (e) {
      setAiError(e.message || "Something went wrong.");
    } finally {
      setAiGenerating(false);
    }
  };

  const runReplan = async () => {
    if (replanLoading) return;
    setReplanError("");
    setReplanLoading(true);
    try {
      const result = await onReplan(goal, targetDate || undefined);
      setReplan(result);
    } catch (e) {
      setReplanError(e.message || "Something went wrong.");
    } finally {
      setReplanLoading(false);
    }
  };

  const applyReplanPhases = () => {
    if (!replan?.newPhases?.length) return;
    fns.addAIPhasesToGoal(goal.id, replan.newPhases);
    setReplan(r => ({ ...r, newPhases: [] }));
  };

  const runDailyPlan = async () => {
    if (dailyLoading) return;
    setDailyError("");
    setDailyLoading(true);
    try {
      const result = await onDailyPlan(goal);
      setDailyPlan(result);
      setAddedTasks({});
    } catch (e) {
      setDailyError(e.message || "Something went wrong.");
    } finally {
      setDailyLoading(false);
    }
  };

  const addSuggestedTask = (task, idx) => {
    const phase = goal.phases.find(p => p.title === task.phaseTitle) || goal.phases[0];
    if (!phase) return;
    fns.addTask(phase.id, task.title, todayStr());
    setAddedTasks(a => ({ ...a, [idx]: true }));
  };

  const phases = goal.phases || [];

  let tT = 0, tP = 0, dT = 0, dP = 0, tTasks = 0, dTasks = 0;
  phases.forEach(p => {
    tT += p.topics.length;
    tP += p.projects.length;
    tTasks += (p.tasks || []).length;
    dT += p.topics.filter(t => t.completed).length;
    dP += p.projects.filter(pr => pr.completed).length;
    dTasks += (p.tasks || []).filter(tk => tk.status === "studied").length;
  });
  const totalItems = tT + tP + tTasks;
  const doneItems = dT + dP + dTasks;
  const overall = totalItems === 0 ? 0 : Math.round((doneItems / totalItems) * 100);
  const msg = motivate(overall, totalItems);

  const addPhase = () => {
    if (!phTitle.trim()) return;
    fns.addPhase(goal.id, { title: phTitle.trim(), duration: phDur.trim(), startDate: phStart, endDate: phEnd });
    setPhTitle(""); setPhDur(""); setPhStart(todayStr()); setPhEnd("");
  };

  return (
    <>
      <div className="goal-header">
        <div className="goal-info">
          {editGoal ? (
            <>
              <input className="fi" value={goalDraft} onChange={e => setGoalDraft(e.target.value)} style={{ minWidth: 200 }} ref={focusOnMount} />
              <button className="btn-sm" onClick={() => { onEditGoal(goal.id, goalDraft.trim()); setEditGoal(false); }}><Save size={14} /></button>
              <button className="item-btn" onClick={() => setEditGoal(false)}><X size={14} /></button>
            </>
          ) : (
            <>
              <button className="edit-goal-btn" onClick={() => { setGoalDraft(goal.name); setEditGoal(true); }}>
                <Edit2 size={13} /> Rename goal
              </button>
            </>
          )}
        </div>
        <div className="goal-actions">
          <button className="edit-goal-btn" onClick={() => onDeleteGoal(goal.id)} style={{ color: "var(--red)" }}>
            <Trash2 size={13} /> Delete goal
          </button>
        </div>
      </div>

      <div className="stat-line">
        <div className="stat-unit"><div className="stat-val">{phases.length}</div><div className="stat-lbl">phases</div></div>
        <div className="stat-unit"><div className="stat-val">{tT}</div><div className="stat-lbl">topics</div></div>
        <div className="stat-unit"><div className="stat-val">{tP}</div><div className="stat-lbl">projects</div></div>
        <div className="stat-unit"><div className="stat-val">{tTasks}</div><div className="stat-lbl">tasks</div></div>
      </div>

      <div className="banner">
        <span className="banner-msg">{msg}</span>
        <span className="banner-pct">{overall}%</span>
      </div>
      <div className="big-prog"><div className="big-prog-fill" style={{ width: `${overall}%` }} /></div>

      <div className="ai-panel">
        <div className="ai-panel-head">
          <span className="ai-panel-title"><TrendingUp size={16} /> Pace check</span>
          <div className="ai-panel-controls">
            {replan && <span className="pace-pill" style={{ background: PACE_LABEL[replan.paceStatus]?.color }}>{PACE_LABEL[replan.paceStatus]?.text}</span>}
            <label className="inline-lbl"><span>Finish by</span>
              <input className="fi" type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)} />
            </label>
            <button className="btn-ai-outline" onClick={runReplan} disabled={replanLoading || !backendUp} title={!backendUp ? "AI service not reachable" : undefined}>
              {replanLoading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              {replanLoading ? "Checking…" : "Check my pace"}
            </button>
          </div>
        </div>
        {replanError && <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{replanError}</div>}
        {replan && (
          <>
            {replan.summary && <div className="ai-panel-summary">{replan.summary}</div>}
            {replan.recommendations?.length > 0 && (
              <div className="ai-rec-list">
                {replan.recommendations.map(r => (
                  <div key={r} className="ai-rec-item"><ChevronRight size={12} /> {r}</div>
                ))}
              </div>
            )}
            {replan.newPhases?.length > 0 && (
              <div className="ai-newphases">
                <div>
                  Suggested {replan.newPhases.length} new phase{replan.newPhases.length > 1 ? "s" : ""}: {replan.newPhases.map(p => p.title).join(", ")}
                </div>
                <button className="btn-ai-sm" onClick={applyReplanPhases}><Plus size={14} /> Add to roadmap</button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="ai-panel">
        <div className="ai-panel-head">
          <span className="ai-panel-title"><CalendarCheck size={16} /> Today's plan</span>
          <button className="btn-ai-outline" onClick={runDailyPlan} disabled={dailyLoading || !backendUp} title={!backendUp ? "AI service not reachable" : undefined}>
            {dailyLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            {dailyLoading ? "Planning…" : "Plan my day"}
          </button>
        </div>
        {dailyError && <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{dailyError}</div>}
        {dailyPlan && (
          <>
            {dailyPlan.message && <div className="ai-panel-summary">{dailyPlan.message}</div>}
            {dailyPlan.suggestedTasks?.length === 0 && !dailyPlan.message && <div className="ai-panel-summary">Nothing left to suggest — you're all caught up.</div>}
            {dailyPlan.suggestedTasks?.map((t, i) => (
              <div className="daily-task-row" key={t.title}>
                <div className="daily-task-main">
                  <div className="daily-task-title">{t.title}</div>
                  <div className="daily-task-meta">{t.phaseTitle}{t.reason ? ` · ${t.reason}` : ""}</div>
                </div>
                <span className="daily-task-min">{t.estMinutes}m</span>
                <button className="item-btn" disabled={addedTasks[i]} onClick={() => addSuggestedTask(t, i)}
                  title="Add to today's tasks" aria-label="Add to today's tasks" style={addedTasks[i] ? { color: "var(--green)" } : undefined}>
                  {addedTasks[i] ? <CheckCircle size={14} /> : <Plus size={14} />}
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      {phases.length === 0 ? (
        <div className="empty-state">
          <h3>Nothing planned yet</h3>
          <p>Add a phase below, or let the AI draft a few from your goal. Each phase holds topics to learn, projects to build and daily tasks.</p>
        </div>
      ) : (
        <>
        <h2 className="phases-section-title">Roadmap</h2>
        <div className="phases-list">
          {phases.map((ph, idx) => (
            <PhaseCard key={ph.id} phase={ph} index={idx} fns={{
              ...fns,
              updatePhase: (id, data) => fns.updatePhase(goal.id, id, data),
              deletePhase: (id) => fns.deletePhase(goal.id, id),
              addTopic: (pid, title) => fns.addTopic(goal.id, pid, title),
              updateTopic: (pid, tid, data) => fns.updateTopic(goal.id, pid, tid, data),
              deleteTopic: (pid, tid) => fns.deleteTopic(goal.id, pid, tid),
              addProject: (pid, title) => fns.addProject(goal.id, pid, title),
              updateProject: (pid, rid, data) => fns.updateProject(goal.id, pid, rid, data),
              deleteProject: (pid, rid) => fns.deleteProject(goal.id, pid, rid),
              addTask: (pid, title, date) => fns.addTask(goal.id, pid, title, date),
              updateTask: (pid, tid, data) => fns.updateTask(goal.id, pid, tid, data),
              deleteTask: (pid, tid) => fns.deleteTask(goal.id, pid, tid),
            }} />
          ))}
        </div>
        </>
      )}

      <div className="add-phase-box">
        <div className="add-phase-head" style={{ justifyContent: "space-between", display: "flex", width: "100%" }}>
          <span>Add a phase</span>
          <button className="btn-ai-sm" onClick={() => setShowAiRow(v => !v)}>
            <Sparkles size={14} /> Draft with AI
          </button>
        </div>
        {showAiRow && (
          <div style={{ width: "100%", marginBottom: 10 }}>
            <div className="add-phase-row">
              <input className="fi" value={aiHint} onChange={e => setAiHint(e.target.value)}
                placeholder={`What to cover next (defaults to "${goal.name}")`}
                onKeyDown={e => e.key === "Enter" && runGeneratePhases()} style={{ flex: 1 }} />
              <button className="btn-ai-sm" onClick={runGeneratePhases} disabled={aiGenerating || !backendUp} title={!backendUp ? "AI service not reachable" : undefined}>
                {aiGenerating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                {aiGenerating ? "Drafting…" : "Draft phases"}
              </button>
            </div>
            <AiMessage backendUp={backendUp} error={aiError} downText="Can't reach the AI service right now." />
          </div>
        )}
        <div className="add-phase-row">
          <input className="fi" value={phTitle} onChange={e => setPhTitle(e.target.value)}
            placeholder="Phase name, e.g. Core Java" onKeyDown={e => e.key === "Enter" && addPhase()} style={{ flex: 2 }} />
          <input className="fi" value={phDur} onChange={e => setPhDur(e.target.value)}
            placeholder="Duration, e.g. 20 days" style={{ maxWidth: 165 }} onKeyDown={e => e.key === "Enter" && addPhase()} />
          <input className="fi" type="date" value={phStart} onChange={e => setPhStart(e.target.value)} style={{ maxWidth: 148 }} />
          <input className="fi" type="date" value={phEnd} onChange={e => setPhEnd(e.target.value)} style={{ maxWidth: 148 }} />
          <button className="btn-add" onClick={addPhase}><Plus size={15} /> Add phase</button>
        </div>
      </div>

    </>
  );
}

function HistoryView({ goals }) {
  const allItems = [];
  goals.forEach(goal => {
    const goalItems = [];
    goal.phases.forEach(phase => {
      goalItems.push(...phase.topics.filter(t => t.completed).map(t => ({ ...t, kind: "topic", goalName: goal.name, phaseName: phase.title })));
      goalItems.push(...phase.projects.filter(p => p.completed).map(p => ({ ...p, kind: "project", goalName: goal.name, phaseName: phase.title })));
      goalItems.push(...(phase.tasks || []).filter(tk => tk.status === "studied").map(tk => ({ ...tk, kind: "task", goalName: goal.name, phaseName: phase.title })));
    });
    if (goalItems.length) allItems.push({ goalName: goal.name, items: goalItems });
  });

  if (!allItems.length) return (
    <div className="empty-state">
      <h3>Nothing finished yet</h3>
      <p>Tick off a topic, project or task and it shows up here.</p>
    </div>
  );

  const dotCls = { topic: "dot-g", project: "dot-a", task: "dot-b" };
  return (
    <div>
      {allItems.map(g => (
        <div className="hist-card fade" key={g.goalName}>
          <div className="hist-head">
            <span className="hist-phase">{g.goalName}</span>
            <span className="hist-badge">{g.items.length} done</span>
          </div>
          <div className="hist-items">
            {g.items.map(it => (
              <div className="hist-item" key={it.id}>
                <div className={`h-dot ${dotCls[it.kind]}`} />
                <span style={{ flex: 1 }}>{it.title}</span>
                <span className="hist-kind">{it.kind}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function App({ data, update, accountMenu }) {
  const [view, setView] = useState("dashboard");
  const [selectedGoalId, setSelectedGoalId] = useState(null);
  const [showAddGoalModal, setShowAddGoalModal] = useState(false);
  const [backendUp, setBackendUp] = useState(true); // optimistic until first health check resolves

  useEffect(() => {
    let cancelled = false;
    const check = () => checkBackendHealth().then(h => { if (!cancelled) setBackendUp(!!h.ok); });
    void check();
    const interval = setInterval(check, 30000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const addGoal = (name) => {
    const newGoal = {
      id: uid(),
      name: name.trim(),
      phases: [],
      createdAt: new Date().toISOString()
    };
    update({ ...data, goals: [...data.goals, newGoal] });
    setSelectedGoalId(newGoal.id);
  };

  // Build a goal fully populated with phases/topics/projects produced by the AI
  const addGoalWithAIPhases = (name, aiPhases) => {
    const newGoal = {
      id: uid(),
      name: name.trim(),
      phases: toInternalPhases(aiPhases),
      createdAt: new Date().toISOString()
    };
    update({ ...data, goals: [...data.goals, newGoal] });
    setSelectedGoalId(newGoal.id);
    return newGoal;
  };

  const updateGoal = (goalId, newName) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId ? { ...g, name: newName } : g)
    });
  };

  const deleteGoal = (goalId) => {
    if (confirm("Delete this goal and all its phases?")) {
      const newGoals = data.goals.filter(g => g.id !== goalId);
      update({ ...data, goals: newGoals });
      if (selectedGoalId === goalId) {
        setSelectedGoalId(newGoals.length ? newGoals[0]?.id : null);
      }
    }
  };

  const reorderGoals = (sourceIndex, destIndex) => {
    const newGoals = Array.from(data.goals);
    const [removed] = newGoals.splice(sourceIndex, 1);
    newGoals.splice(destIndex, 0, removed);
    update({ ...data, goals: newGoals });
  };

  // Phase operations for a specific goal
  const addPhase = (goalId, phase) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: [...g.phases, { id: uid(), topics: [], projects: [], tasks: [], ...phase, createdAt: new Date().toISOString() }] }
        : g)
    });
  };

  const updatePhase = (goalId, phaseId, updates) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, ...updates } : p) }
        : g)
    });
  };

  const deletePhase = (goalId, phaseId) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.filter(p => p.id !== phaseId) }
        : g)
    });
  };

  const reorderPhases = (goalId, newPhases) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId ? { ...g, phases: newPhases } : g)
    });
  };

  const addTopic = (goalId, phaseId, title) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, topics: [...p.topics, { id: uid(), title, completed: false, notes: "" }] } : p) }
        : g)
    });
  };

  const updateTopic = (goalId, phaseId, topicId, updates) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, topics: p.topics.map(t => t.id === topicId ? { ...t, ...updates } : t) } : p) }
        : g)
    });
  };

  const deleteTopic = (goalId, phaseId, topicId) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, topics: p.topics.filter(t => t.id !== topicId) } : p) }
        : g)
    });
  };

  const addProject = (goalId, phaseId, title) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, projects: [...p.projects, { id: uid(), title, completed: false, repo: "" }] } : p) }
        : g)
    });
  };

  const updateProject = (goalId, phaseId, projectId, updates) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, projects: p.projects.map(r => r.id === projectId ? { ...r, ...updates } : r) } : p) }
        : g)
    });
  };

  const deleteProject = (goalId, phaseId, projectId) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, projects: p.projects.filter(r => r.id !== projectId) } : p) }
        : g)
    });
  };

  const addTask = (goalId, phaseId, title, dueDate) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, tasks: [...(p.tasks || []), { id: uid(), title, dueDate, status: "not-started", createdAt: new Date().toISOString() }] } : p) }
        : g)
    });
  };

  const updateTask = (goalId, phaseId, taskId, updates) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, tasks: (p.tasks || []).map(t => t.id === taskId ? { ...t, ...updates } : t) } : p) }
        : g)
    });
  };

  const deleteTask = (goalId, phaseId, taskId) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: g.phases.map(p => p.id === phaseId ? { ...p, tasks: (p.tasks || []).filter(t => t.id !== taskId) } : p) }
        : g)
    });
  };

  // Append AI-generated phases (with topics/projects) to an existing goal
  const addAIPhasesToGoal = (goalId, aiPhases) => {
    update({
      ...data,
      goals: data.goals.map(g => g.id === goalId
        ? { ...g, phases: [...g.phases, ...toInternalPhases(aiPhases)] }
        : g)
    });
  };

  // AI: assess pace against a goal's current progress, optionally suggest new phases
  const runReplan = async (goal, targetDate) => {
    const result = await replanRoadmap({
      goalName: goal.name,
      targetDate,
      today: todayStr(),
      phases: phasesProgressSummary(goal.phases)
    });
    return result;
  };

  // AI: suggest a focused set of tasks for today based on current progress
  const runDailyPlan = async (goal) => {
    const result = await getDailyPlan({
      goalName: goal.name,
      today: todayStr(),
      phases: phasesForDailyPlan(goal.phases)
    });
    return result;
  };

  const fns = {
    addPhase, updatePhase, deletePhase, reorderPhases,
    addTopic, updateTopic, deleteTopic,
    addProject, updateProject, deleteProject,
    addTask, updateTask, deleteTask,
    addAIPhasesToGoal
  };


  // Falls back to the first goal when nothing is selected or the selected one was removed (e.g. on another device).
  const selectedGoal = data.goals.find(g => g.id === selectedGoalId) || data.goals[0];

  if (!data.goals.length) {
    return (
      <>
        <div className="empty-wrap">
          <div className="empty-top">
            <div className="sb-logo"><BookOpen size={16} /></div>
            <span className="empty-brand">StudyTracker</span>
            <div style={{ marginLeft: "auto" }}>{accountMenu}</div>
          </div>
          <div className="empty-main">
            <GoalScreen
              onSet={addGoal}
              backendUp={backendUp}
              onGenerate={async (topic, opts) => {
                const phases = await generateRoadmap({ topic, ...opts });
                addGoalWithAIPhases(topic, phases);
                return phases;
              }}
            />
          </div>
        </div>
      </>
    );
  }

  let totalAllItems = 0, totalDoneItems = 0;
  data.goals.forEach(goal => {
    goal.phases.forEach(phase => {
      totalAllItems += phase.topics.length + phase.projects.length + (phase.tasks || []).length;
      totalDoneItems += phase.topics.filter(t => t.completed).length + phase.projects.filter(p => p.completed).length + (phase.tasks || []).filter(tk => tk.status === "studied").length;
    });
  });
  const overallProgress = totalAllItems === 0 ? 0 : Math.round((totalDoneItems / totalAllItems) * 100);

  return (
    <>
      <div className="app">
        <nav className="sidebar">
          <div className="sb-brand">
            <div className="sb-logo"><BookOpen size={16} /></div>
            <div className="sb-brand-text">
              <h1>StudyTracker</h1>
            </div>
          </div>
          <div className="sb-goals-list">
            <div className="sb-goals-title">Goals</div>
            {data.goals.map((goal, idx) => {
              let goalTotal = 0, goalDone = 0;
              goal.phases.forEach(phase => {
                goalTotal += phase.topics.length + phase.projects.length + (phase.tasks || []).length;
                goalDone += phase.topics.filter(t => t.completed).length + phase.projects.filter(p => p.completed).length + (phase.tasks || []).filter(tk => tk.status === "studied").length;
              });
              const goalPct = goalTotal === 0 ? 0 : Math.round((goalDone / goalTotal) * 100);
              return (
                <button
                  type="button"
                  key={goal.id}
                  className={`sb-goal-item ${selectedGoal?.id === goal.id ? "active" : ""}`}
                  onClick={() => setSelectedGoalId(goal.id)}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", idx); }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const fromIdx = Number.parseInt(e.dataTransfer.getData("text/plain"), 10);
                    if (!Number.isNaN(fromIdx) && fromIdx !== idx) {
                      reorderGoals(fromIdx, idx);
                    }
                  }}
                >
                  <span className="sb-goal-name">{goal.name}</span>
                  <span className="sb-goal-progress">{goalPct}%</span>
                </button>
              );
            })}
            <button className="sb-goal-item sb-add" onClick={() => setShowAddGoalModal(true)}>
              <Plus size={15} /> New goal
            </button>
          </div>
          <div className="sb-nav">
            <button className={`nav-btn ${view === "dashboard" ? "active" : ""}`} onClick={() => setView("dashboard")}>
              <BarChart2 size={18} /> <span>Plan</span>
            </button>
            <button className={`nav-btn ${view === "history" ? "active" : ""}`} onClick={() => setView("history")}>
              <History size={18} /> <span>History</span>
            </button>
            <div className={`backend-status ${backendUp ? "ok" : "down"}`}>
              <span className="status-dot" /> {backendUp ? "AI online" : "AI offline"}
            </div>
          </div>
          <div className="sb-prog">
            <div className="sb-prog-lbl">All goals</div>
            <div className="pbar"><div className="pbar-fill" style={{ width: `${overallProgress}%` }} /></div>
            <div className="pbar-pct">{overallProgress}%</div>
          </div>
        </nav>

        <div className="main">
          <div className="topbar">
            <div>
              <div className="topbar-title">{view === "dashboard" ? selectedGoal?.name || "Study plan" : "History"}</div>
              <div className="topbar-sub">{view === "dashboard" ? plural(selectedGoal?.phases.length || 0, "phase") : "Everything you have finished, across all goals"}</div>
            </div>
            <div className="topbar-actions">
              <button className="add-goal-btn" onClick={() => setShowAddGoalModal(true)}>
                <Plus size={16} /> New goal
              </button>
              {accountMenu}
            </div>
          </div>
          <div className="content">
            {view === "dashboard" && selectedGoal && (
              <Dashboard
                goal={selectedGoal}
                fns={fns}
                onEditGoal={updateGoal}
                onDeleteGoal={deleteGoal}
                backendUp={backendUp}
                onGeneratePhases={async (goalId, hint) => {
                  const phases = await extendRoadmap({
                    topic: selectedGoal.name,
                    hint,
                    existingPhaseTitles: selectedGoal.phases.map(p => p.title)
                  });
                  addAIPhasesToGoal(goalId, phases);
                  return phases;
                }}
                onReplan={runReplan}
                onDailyPlan={runDailyPlan}
              />
            )}
            {view === "history" && <HistoryView goals={data.goals} />}
          </div>
        </div>
      </div>

      {showAddGoalModal && (
        <AddGoalModal
          backendUp={backendUp}
          onClose={() => setShowAddGoalModal(false)}
          onCreateManual={(name) => { addGoal(name); setShowAddGoalModal(false); }}
          onGenerate={async (name, opts) => {
            const phases = await generateRoadmap({ topic: name, ...opts });
            addGoalWithAIPhases(name, phases);
            setShowAddGoalModal(false);
            return phases;
          }}
        />
      )}
    </>
  );
}

function AddGoalModal({ backendUp, onClose, onCreateManual, onGenerate }) {
  const [name, setName] = useState("");
  const [difficulty, setDifficulty] = useState("beginner");
  const [hoursPerWeek, setHoursPerWeek] = useState("");
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const generate = async () => {
    if (!name.trim() || generating) return;
    setError("");
    setGenerating(true);
    try {
      await onGenerate(name.trim(), { difficulty, hoursPerWeek: hoursPerWeek ? Number(hoursPerWeek) : undefined });
    } catch (e) {
      setError(e.message || "Something went wrong.");
      setGenerating(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="New goal">
        <h3>New goal</h3>
        <input className="big-inp" value={name} onChange={e => setName(e.target.value)}
          placeholder="e.g. Java full stack, GATE preparation" ref={focusOnMount}
          onKeyDown={e => e.key === "Enter" && !generating && name.trim() && onCreateManual(name.trim())} />

        <button className="ex-chip" onClick={() => setShowAdvanced(s => !s)}>
          {showAdvanced ? "Hide level and pace" : "Set level and weekly hours"}
        </button>
        {showAdvanced && (
          <div className="add-phase-row" style={{ marginBottom: 12, width: "100%" }}>
            <select className="fi" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
            <input className="fi" type="number" min="1" max="80" value={hoursPerWeek}
              onChange={e => setHoursPerWeek(e.target.value)} placeholder="Hours per week (optional)" />
          </div>
        )}

        <button className="btn-ai" onClick={generate} disabled={generating || !name.trim() || !backendUp} title={!backendUp ? "AI service not reachable" : undefined}>
          {generating ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
          {generating ? "Drafting your roadmap…" : "Generate a roadmap"}
        </button>

        <AiMessage backendUp={backendUp} error={error} downText="Can't reach the AI service right now. You can still create a blank goal." />

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-start" style={{ width: "auto" }} onClick={() => name.trim() && onCreateManual(name.trim())}>
            Create blank goal
          </button>
        </div>
      </div>
    </div>
  );
}