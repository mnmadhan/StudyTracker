import { useState, useCallback, useRef, useEffect } from "react";
import {
  BookOpen, Target, CheckCircle, Plus, Trash2, Edit2, Save, X,
  ChevronDown, ChevronUp, MoreVertical, Clock, AlarmClock,
  Circle, Layers, BarChart2, History, ListTodo, Github,
  ArrowRight, Zap, GripVertical,
  Sparkles, Loader2, AlertCircle, TrendingUp, RefreshCw,
  CalendarCheck, ExternalLink
} from "lucide-react";
import { generateRoadmap, extendRoadmap, replanRoadmap, getDailyPlan, checkBackendHealth } from "./api";

const uid = () => Math.random().toString(36).slice(2, 10);
const KEY = "study_planner_v4";
const load = () => { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch { return null; } };
const save = d => { try { localStorage.setItem(KEY, JSON.stringify(d)); } catch {} };
const todayStr = () => new Date().toISOString().slice(0, 10);
const INIT = { goals: [] };

/* ---------- AI Roadmap Generator + Adaptive Tracker ----------
   All AI calls now go through the backend proxy in ./api.js, which holds
   the Gemini key server-side. See api.js + backend/README.md. */

// Turns a 1-based day offset (from a phase's start) into an actual ISO
// date string, anchored on today since a freshly generated phase has no
// start date yet.
function offsetToDate(dayOffset) {
  const d = new Date();
  d.setDate(d.getDate() + Math.max(0, (dayOffset || 1) - 1));
  return d.toISOString().slice(0, 10);
}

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

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Baloo+2:wght@500;600;700;800&family=IBM+Plex+Sans:wght@400;500;600;700&family=IBM+Plex+Mono:wght@400;500;600&display=swap');
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
:root{
  --brand:#379E68; --brand2:#FF9F4D;
  --green:#379E68; --amber:#E8A33D; --red:#E2604F; --sky:#4C9BC9;
  --bg:#F6F8F1; --surface:#FFFFFF; --surface2:#EFF3E7;
  --border:#E3E8D9; --border2:#CFD8C0;
  --text:#25301F; --muted:#75816C; --card:#FFFFFF;
  --r:14px; --rs:10px;
  --shadow:0 1px 2px rgba(37,48,31,.04), 0 4px 14px rgba(37,48,31,.06);
  --shadow-hover:0 2px 6px rgba(37,48,31,.06), 0 10px 24px rgba(37,48,31,.09);
  --display:'Baloo 2',sans-serif; --sans:'IBM Plex Sans',sans-serif; --mono:'IBM Plex Mono',monospace;
}
body{background:var(--bg);color:var(--text);font-family:var(--sans);font-size:14px;line-height:1.5;}
.app{display:flex;min-height:100vh;}
button{font-family:var(--sans);}

/* sidebar */
.sidebar{width:250px;min-height:100vh;background:var(--surface);border-right:1px solid var(--border);display:flex;flex-direction:column;flex-shrink:0;}
.sb-brand{display:flex;align-items:center;gap:11px;padding:20px 18px 18px;border-bottom:1px solid var(--border);}
.sb-logo{width:34px;height:34px;border-radius:10px;background:var(--brand);display:flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;transition:transform .2s;}
.sb-logo:hover{transform:rotate(-6deg) scale(1.05);}
.sb-brand h1{font-family:var(--display);font-size:19px;font-weight:700;color:var(--text);letter-spacing:-.2px;}
.sb-goals-list{padding:12px 12px;border-bottom:1px solid var(--border);max-height:280px;overflow-y:auto;}
.sb-goal-item{display:flex;align-items:center;gap:8px;padding:9px 10px;margin-bottom:3px;border-radius:var(--rs);cursor:pointer;transition:all .15s;border-left:2px solid transparent;}
.sb-goal-item:hover{background:var(--surface2);}
.sb-goal-item.active{background:#E4F2E9;border-left:2px solid var(--brand);}
.sb-goal-idx{font-family:var(--mono);font-size:10px;font-weight:600;color:var(--brand);flex-shrink:0;}
.sb-goal-name{flex:1;font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sb-goal-progress{font-family:var(--mono);font-size:10px;font-weight:600;color:var(--muted);}
.sb-nav{padding:12px 10px;flex:1;display:flex;flex-direction:column;gap:2px;}
.nav-btn{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:var(--rs);border:none;background:transparent;color:var(--muted);cursor:pointer;font-family:var(--sans);font-size:13px;font-weight:500;transition:all .15s;text-align:left;width:100%;}
.nav-btn:hover{background:var(--surface2);color:var(--text);}
.nav-btn.active{background:#E4F2E9;color:var(--brand);font-weight:600;}
.sb-prog{padding:14px 16px;border-top:1px solid var(--border);}
.sb-prog-lbl{font-family:var(--mono);font-size:9px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:1px;margin-bottom:8px;}
.pbar{height:5px;border-radius:99px;background:var(--border);overflow:hidden;}
.pbar-fill{height:100%;background:linear-gradient(90deg,var(--brand),#5CC08A);border-radius:99px;transition:width .6s cubic-bezier(.34,1.3,.64,1);}
.pbar-pct{font-family:var(--mono);font-size:11px;font-weight:600;color:var(--text);text-align:right;margin-top:6px;}

/* main */
.main{flex:1;display:flex;flex-direction:column;min-width:0;background:var(--bg);}
.topbar{padding:24px 30px 0;display:flex;align-items:center;justify-content:space-between;}
.topbar-title{font-family:var(--display);font-size:25px;font-weight:700;color:var(--text);letter-spacing:-.2px;}
.topbar-sub{font-family:var(--mono);font-size:11px;color:var(--muted);margin-top:4px;font-weight:500;letter-spacing:.2px;}
.add-goal-btn{padding:9px 17px;border-radius:99px;border:none;background:var(--brand);color:#fff;font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:all .15s;font-family:var(--sans);font-size:13px;box-shadow:var(--shadow);}
.add-goal-btn:hover{transform:translateY(-1px);box-shadow:var(--shadow-hover);}
.add-goal-btn:active{transform:scale(.96);}
.content{padding:20px 30px 32px;flex:1;overflow-y:auto;}

/* goal screen */
.goal-screen{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:72vh;text-align:center;max-width:480px;margin:0 auto;}
.gs-eyebrow{font-family:var(--mono);font-size:11px;font-weight:500;color:var(--brand);letter-spacing:1px;margin-bottom:14px;}
.gs-title{font-family:var(--display);font-size:31px;font-weight:700;color:var(--text);margin-bottom:10px;letter-spacing:-.3px;}
.gs-sub{font-size:14px;color:var(--muted);margin-bottom:28px;line-height:1.7;}
.big-inp{width:100%;padding:14px 18px;background:var(--surface);border:1.5px solid var(--border2);border-radius:var(--r);color:var(--text);font-family:var(--sans);font-size:15px;font-weight:500;outline:none;transition:all .2s;margin-bottom:10px;box-shadow:var(--shadow);}
.big-inp:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(55,158,104,.12);}
.btn-start{width:100%;padding:14px;border-radius:var(--r);border:1.5px solid var(--border2);background:var(--surface);color:var(--text);cursor:pointer;font-family:var(--sans);font-size:14px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;transition:all .18s;}
.btn-start:hover{border-color:var(--brand);color:var(--brand);transform:translateY(-1px);}
.btn-start:active{transform:scale(.98);}
.examples{margin-top:22px;display:flex;flex-wrap:wrap;gap:7px;justify-content:center;}
.ex-chip{padding:6px 14px;border-radius:99px;border:1px solid var(--border2);font-size:11.5px;font-weight:500;color:var(--muted);cursor:pointer;background:var(--surface);transition:all .15s;}
.ex-chip:hover{border-color:var(--brand);color:var(--brand);background:#E4F2E9;transform:translateY(-1px);}

/* goal header */
.goal-header{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:18px 22px;margin-bottom:18px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;box-shadow:var(--shadow);}
.goal-info{display:flex;align-items:center;gap:14px;}
.goal-name{font-family:var(--display);font-size:21px;font-weight:700;color:var(--text);}
.goal-stats{display:flex;gap:22px;}
.goal-stat{text-align:center;}
.goal-stat-value{font-family:var(--mono);font-size:19px;font-weight:600;color:var(--brand);}
.goal-stat-label{font-family:var(--mono);font-size:9px;color:var(--muted);font-weight:600;text-transform:uppercase;letter-spacing:.5px;}
.goal-actions{display:flex;gap:8px;}

/* stats */
.stat-line{display:flex;align-items:baseline;gap:0;margin-bottom:18px;padding:16px 20px;border-radius:var(--r);background:var(--card);border:1px solid var(--border);box-shadow:var(--shadow);}
.stat-unit{flex:1;padding:0 20px;border-left:1px solid var(--border);}
.stat-unit:first-child{border-left:none;padding-left:0;}
.stat-val{font-family:var(--mono);font-size:25px;font-weight:600;color:var(--text);line-height:1;}
.stat-lbl{font-family:var(--mono);font-size:9px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.6px;margin-top:6px;}

/* banner */
.banner{background:linear-gradient(135deg,#EBF6EF,#FFF3E8);border:1px solid var(--border);border-radius:var(--r);padding:15px 18px;margin-bottom:16px;display:flex;align-items:center;gap:11px;}
.banner-msg{font-size:13px;color:var(--text);flex:1;font-weight:500;}
.banner-pct{font-family:var(--mono);font-size:24px;font-weight:700;color:var(--brand);}
.big-prog{background:var(--border);border-radius:99px;height:6px;overflow:hidden;margin-bottom:20px;}
.big-prog-fill{height:100%;background:linear-gradient(90deg,var(--brand),#5CC08A);border-radius:99px;transition:width .7s cubic-bezier(.34,1.3,.64,1);}

/* AI insights (replan) + daily plan */
.ai-panel{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:17px 19px;margin-bottom:16px;box-shadow:var(--shadow);transition:box-shadow .2s;}
.ai-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;flex-wrap:wrap;}
.ai-panel-title{display:flex;align-items:center;gap:8px;font-family:var(--mono);font-size:11px;font-weight:600;color:var(--muted);text-transform:uppercase;letter-spacing:.6px;}
.pace-pill{font-family:var(--mono);font-size:10px;font-weight:600;padding:3px 10px;border-radius:99px;color:#fff;text-transform:uppercase;letter-spacing:.4px;}
.ai-panel-summary{font-size:13px;color:var(--text);line-height:1.65;margin:10px 0 12px;}
.ai-rec-list{display:flex;flex-direction:column;gap:7px;margin-bottom:4px;}
.ai-rec-item{display:flex;align-items:flex-start;gap:8px;font-size:12.5px;color:var(--text);font-weight:400;line-height:1.5;}
.ai-rec-item svg{flex-shrink:0;margin-top:2px;color:var(--brand);}
.daily-task-row{display:flex;align-items:center;gap:10px;padding:10px 12px;border-radius:var(--rs);background:var(--surface2);margin-bottom:6px;border-left:2px solid var(--brand2);transition:transform .12s;}
.daily-task-row:hover{transform:translateX(2px);}
.daily-task-main{flex:1;min-width:0;}
.daily-task-title{font-size:12.5px;font-weight:600;color:var(--text);}
.daily-task-meta{font-size:10.5px;color:var(--muted);margin-top:2px;}
.daily-task-min{font-family:var(--mono);font-size:10.5px;font-weight:600;color:var(--brand2);white-space:nowrap;}
.btn-ai-outline{padding:7px 13px;border-radius:99px;border:1px solid var(--border2);background:var(--surface);color:var(--text);cursor:pointer;font-family:var(--sans);font-size:12px;font-weight:500;display:flex;align-items:center;gap:6px;transition:all .15s;white-space:nowrap;}
.btn-ai-outline:hover{border-color:var(--brand);color:var(--brand);}
.btn-ai-outline:active{transform:scale(.96);}
.btn-ai-outline:disabled{opacity:.5;cursor:default;}
.backend-status{display:flex;align-items:center;gap:6px;font-family:var(--mono);font-size:10px;font-weight:500;padding:6px 10px;letter-spacing:.2px;}
.backend-status.ok{color:var(--green);}
.backend-status.down{color:var(--red);}
.status-dot{width:6px;height:6px;border-radius:50%;background:currentColor;flex-shrink:0;}
.backend-status.ok .status-dot{animation:dotPulse 2s ease-in-out infinite;}

/* add phase */
.add-phase-box{background:var(--surface);border:1.5px dashed var(--border2);border-radius:var(--r);padding:18px 19px;margin-bottom:14px;}
.add-phase-head{font-family:var(--mono);font-size:11px;font-weight:600;color:var(--muted);margin-bottom:12px;display:flex;align-items:center;gap:7px;text-transform:uppercase;letter-spacing:.5px;}
.add-phase-row{display:flex;gap:8px;flex-wrap:wrap;}
.fi{flex:1;min-width:120px;padding:9px 13px;background:var(--bg);border:1px solid var(--border2);border-radius:var(--rs);color:var(--text);font-family:var(--sans);font-size:13px;font-weight:500;outline:none;transition:all .18s;}
.fi:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(55,158,104,.1);}
.btn-add{padding:9px 18px;border-radius:99px;border:none;background:var(--brand);color:#fff;cursor:pointer;font-family:var(--sans);font-size:13px;font-weight:600;display:flex;align-items:center;gap:6px;transition:all .18s;white-space:nowrap;box-shadow:var(--shadow);}
.btn-add:hover{transform:translateY(-1px);box-shadow:var(--shadow-hover);}
.btn-add:active{transform:scale(.96);}

/* draggable phase list */
.phases-list{display:flex;flex-direction:column;gap:10px;}
.phase-item{position:relative;}
.drag-handle{position:absolute;left:-8px;top:50%;transform:translateY(-50%);cursor:grab;opacity:0;transition:opacity .2s;color:var(--muted);padding:4px;}
.phase-item:hover .drag-handle{opacity:1;}
.drag-handle:active{cursor:grabbing;}
.phase-card{background:var(--card);border:1px solid var(--border);border-radius:var(--r);overflow:hidden;transition:all .2s;box-shadow:var(--shadow);}
.phase-card:hover{box-shadow:var(--shadow-hover);transform:translateY(-1px);}
.phase-head{display:flex;align-items:center;gap:12px;padding:16px 18px;cursor:pointer;}
.exp-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;padding:3px;border-radius:6px;transition:all .15s;}
.exp-btn:hover{background:var(--surface2);transform:scale(1.1);}
.ph-index{font-family:var(--mono);font-size:12px;font-weight:600;color:var(--brand);letter-spacing:.5px;flex-shrink:0;}
.ph-title{font-family:var(--display);font-size:16.5px;font-weight:600;color:var(--text);}
.ph-dur{font-family:var(--mono);font-size:10.5px;color:var(--muted);margin-top:3px;font-weight:500;letter-spacing:.2px;}
.ring-wrap{position:relative;width:40px;height:40px;flex-shrink:0;}
.ring-wrap svg{transform:rotate(-90deg);}
.ring-pct{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-family:var(--mono);font-size:10px;font-weight:600;color:var(--text);}
.menu-wrap{position:relative;}
.icon-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;padding:5px;border-radius:6px;transition:all .15s;}
.icon-btn:hover{background:var(--surface2);color:var(--text);}
.edit-goal-btn{background:none;border:1px solid var(--border2);color:var(--muted);cursor:pointer;display:flex;align-items:center;justify-content:center;padding:7px;border-radius:var(--rs);transition:all .15s;}
.edit-goal-btn:hover{border-color:var(--brand);color:var(--brand);}
.dropdown{position:absolute;right:0;top:110%;z-index:60;background:var(--surface);border:1px solid var(--border2);border-radius:var(--r);padding:5px;min-width:148px;box-shadow:var(--shadow-hover);animation:fadeUp .15s ease;}
.dropdown button{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:none;background:none;color:var(--text);cursor:pointer;border-radius:8px;font-family:var(--sans);font-size:12px;font-weight:500;transition:background .12s;}
.dropdown button:hover{background:var(--surface2);}
.dropdown button.del{color:var(--red);}
.phase-meta{display:flex;gap:16px;padding:0 18px 13px;border-bottom:1px solid var(--border);flex-wrap:wrap;}
.phase-meta-item{display:flex;align-items:center;gap:5px;font-family:var(--mono);font-size:10.5px;color:var(--muted);font-weight:500;}
.phase-body{padding:15px 18px;}

/* tabs */
.tabs{display:flex;gap:4px;margin-bottom:13px;border-bottom:1px solid var(--border);}
.tab-btn{padding:7px 4px;margin-right:16px;border-radius:0;border:none;border-bottom:2px solid transparent;background:transparent;color:var(--muted);cursor:pointer;font-family:var(--sans);font-size:12.5px;font-weight:500;transition:all .15s;}
.tab-btn:hover{color:var(--text);}
.tab-btn.active{border-bottom-color:var(--brand);color:var(--brand);font-weight:600;}

/* items */
.add-row{display:flex;gap:7px;margin-bottom:11px;flex-wrap:wrap;}
.add-inp{flex:1;min-width:140px;padding:7px 11px;background:var(--bg);border:1px solid var(--border2);border-radius:var(--rs);color:var(--text);font-family:var(--sans);font-size:12px;font-weight:500;outline:none;transition:all .15s;}
.add-inp:focus{border-color:var(--brand);box-shadow:0 0 0 3px rgba(55,158,104,.1);}
.btn-sm{padding:7px 11px;border-radius:var(--rs);border:1px solid var(--border2);background:var(--surface);color:var(--text);cursor:pointer;display:flex;align-items:center;transition:all .15s;}
.btn-sm:hover{border-color:var(--brand);color:var(--brand);}
.btn-sm:active{transform:scale(.94);}
.item-row{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:var(--rs);background:var(--surface2);margin-bottom:5px;transition:all .15s;}
.item-row:hover{background:#E8EEE0;}
.chk-btn{background:none;border:none;cursor:pointer;display:flex;flex-shrink:0;transition:transform .15s;}
.chk-btn:hover{transform:scale(1.15);}
.chk-btn:active{transform:scale(.9);}
.chk-done{color:var(--brand);animation:checkPop .3s ease;}
.chk-no{color:var(--border2);}
.item-title{flex:1;font-size:12.5px;font-weight:500;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.item-title.done{text-decoration:line-through;color:var(--muted);}
.item-actions{display:flex;gap:3px;opacity:0;transition:opacity .15s;}
.item-row:hover .item-actions{opacity:1;}
.item-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;border-radius:6px;padding:3px;transition:all .12s;}
.item-btn:hover{background:var(--surface);color:var(--text);}
.item-btn.del:hover{color:var(--red);}
.edit-inline{flex:1;padding:4px 9px;background:var(--surface);border:1px solid var(--brand);border-radius:6px;color:var(--text);font-family:var(--sans);font-size:12px;outline:none;}
.notes-area{width:100%;margin-top:6px;padding:8px 10px;background:var(--surface);border:1px solid var(--border);border-radius:var(--rs);color:var(--muted);resize:none;height:52px;font-family:var(--sans);font-size:12px;outline:none;transition:border .15s;}
.notes-area:focus{border-color:var(--brand);color:var(--text);}
.empty-ph{text-align:center;color:var(--muted);font-size:12px;padding:20px 0;font-weight:500;}
.topic-resources{display:flex;flex-wrap:wrap;gap:6px;margin-top:7px;}
.resource-chip{display:flex;align-items:center;gap:4px;padding:3px 9px;border-radius:99px;background:var(--surface);border:1px solid var(--border2);color:var(--sky);font-size:11px;font-weight:500;text-decoration:none;transition:all .15s;}
.resource-chip:hover{border-color:var(--sky);background:#EAF4F9;}

/* task */
.task-item{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:var(--rs);background:var(--surface2);margin-bottom:5px;transition:all .15s;}
.task-item:hover{background:#E8EEE0;}
.status-btn{border:none;background:none;cursor:pointer;display:flex;transition:transform .15s;}
.status-btn:hover{transform:scale(1.15);}
.status-btn:active{transform:scale(.9);}
.task-title{flex:1;font-size:12.5px;font-weight:500;}
.task-title.done{text-decoration:line-through;color:var(--muted);}
.status-badge{font-family:var(--mono);font-size:9.5px;font-weight:600;padding:2px 8px;border-radius:99px;white-space:nowrap;text-transform:uppercase;letter-spacing:.3px;}
.badge-ns{background:var(--surface);color:var(--muted);border:1px solid var(--border2);}
.badge-st{background:#FFF0DF;color:var(--amber);}
.badge-done{background:#E4F2E9;color:var(--green);}
.task-date{font-family:var(--mono);font-size:10px;color:var(--muted);white-space:nowrap;font-weight:500;}

/* edit phase */
.edit-row{padding:15px 18px;display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--border);background:var(--surface2);}
.edit-fi{flex:1;min-width:110px;padding:8px 12px;background:var(--surface);border:1px solid var(--brand);border-radius:var(--rs);color:var(--text);font-family:var(--sans);font-size:13px;font-weight:500;outline:none;}
.btn-save{padding:8px 14px;border-radius:99px;border:1px solid var(--green);background:transparent;color:var(--green);cursor:pointer;font-family:var(--sans);font-size:12px;font-weight:600;display:flex;align-items:center;gap:5px;transition:all .15s;}
.btn-save:hover{background:#E4F2E9;}
.btn-cancel{padding:8px 12px;border-radius:99px;border:1px solid var(--border2);background:transparent;color:var(--muted);cursor:pointer;font-family:var(--sans);font-size:12px;font-weight:500;transition:all .15s;}
.btn-cancel:hover{border-color:var(--muted);color:var(--text);}

/* history */
.hist-card{background:var(--card);border:1px solid var(--border);border-radius:var(--r);overflow:hidden;margin-bottom:12px;box-shadow:var(--shadow);}
.hist-head{padding:13px 17px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);}
.hist-phase{font-family:var(--display);font-size:15.5px;font-weight:600;color:var(--text);}
.hist-badge{font-family:var(--mono);font-size:10px;font-weight:600;background:#E4F2E9;color:var(--brand);padding:2px 9px;border-radius:99px;}
.hist-items{padding:11px 17px;display:flex;flex-direction:column;gap:7px;}
.hist-item{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:500;}
.h-dot{width:6px;height:6px;border-radius:50%;flex-shrink:0;}
.dot-g{background:var(--green);}
.dot-a{background:var(--amber);}
.dot-b{background:var(--sky);}

/* empty */
.empty-state{text-align:center;padding:52px 20px;color:var(--muted);}
.empty-state h3{font-family:var(--display);font-size:19px;font-weight:600;color:var(--text);margin:14px 0 6px;}

/* modal */
.modal-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(37,48,31,0.45);display:flex;align-items:center;justify-content:center;z-index:1000;animation:fadeUp .18s ease;}
.modal{background:var(--surface);border:1px solid var(--border);border-radius:var(--r);width:90%;max-width:450px;padding:26px;box-shadow:var(--shadow-hover);animation:fadeUp .22s ease;}
.modal h3{font-family:var(--display);font-size:21px;font-weight:700;margin-bottom:18px;}
.modal-actions{display:flex;gap:12px;justify-content:flex-end;margin-top:20px;}

@keyframes fadeUp{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:translateY(0)}}
@keyframes spin{to{transform:rotate(360deg)}}
@keyframes checkPop{0%{transform:scale(1)}45%{transform:scale(1.35)}100%{transform:scale(1)}}
@keyframes dotPulse{0%,100%{opacity:1}50%{opacity:.35}}
.spin{animation:spin 1s linear infinite;}
.or-divider{display:flex;align-items:center;gap:10px;width:100%;margin:16px 0;color:var(--muted);font-family:var(--mono);font-size:10px;font-weight:600;text-transform:uppercase;letter-spacing:1px;}
.or-divider::before,.or-divider::after{content:"";flex:1;height:1px;background:var(--border);}
.btn-ai{width:100%;padding:14px;border-radius:var(--r);border:1.5px solid var(--brand);background:#E4F2E9;color:var(--brand);cursor:pointer;font-family:var(--sans);font-size:14px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:8px;transition:all .18s;}
.btn-ai:hover{background:#D8ECE0;transform:translateY(-1px);}
.btn-ai:active{transform:scale(.98);}
.btn-ai:disabled{opacity:.55;cursor:not-allowed;transform:none;}
.btn-ai-sm{padding:8px 13px;border-radius:99px;border:1.5px solid var(--brand);background:#E4F2E9;color:var(--brand);cursor:pointer;font-family:var(--sans);font-size:12px;font-weight:600;display:inline-flex;align-items:center;gap:6px;transition:all .18s;}
.btn-ai-sm:hover{background:#D8ECE0;}
.btn-ai-sm:active{transform:scale(.95);}
.btn-ai-sm:disabled{opacity:.55;cursor:not-allowed;}
.ai-error{display:flex;align-items:flex-start;gap:7px;background:#FBE9E5;border:1px solid #F0C4BA;color:var(--red);border-radius:var(--rs);padding:10px 12px;font-size:12px;font-weight:500;margin-top:10px;text-align:left;}
.ai-hint{font-size:11.5px;color:var(--muted);margin-top:9px;text-align:center;}
.ai-hint button{background:none;border:none;color:var(--brand);font-weight:600;cursor:pointer;font-size:11.5px;padding:0;text-decoration:underline;}
.settings-btn{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:var(--rs);border:none;background:transparent;color:var(--muted);cursor:pointer;font-family:var(--sans);font-size:13px;font-weight:500;width:100%;text-align:left;}
.settings-btn:hover{background:var(--surface2);color:var(--text);}
.key-input-row{display:flex;align-items:center;gap:8px;width:100%;padding:12px 14px;background:var(--bg);border:1px solid var(--border2);border-radius:var(--r);margin-bottom:6px;}
.key-input-row input{flex:1;border:none;outline:none;background:transparent;font-family:var(--sans);font-size:13px;color:var(--text);}
.modal-note{font-size:12px;color:var(--muted);margin-bottom:14px;line-height:1.55;}
.fade{animation:fadeUp .25s ease both;}

@media(max-width:680px){
  .app{flex-direction:column;}
  .sidebar{width:100%;min-height:auto;flex-direction:row;align-items:center;border-right:none;border-bottom:1px solid var(--border);overflow-x:auto;padding:8px 10px;gap:0;}
  .sb-brand{padding:0 10px 0 0;border-bottom:none;border-right:1px solid var(--border);flex-shrink:0;}
  .sb-brand h1{display:none;}
  .sb-goals-list{padding:0 10px;border-bottom:none;max-height:none;display:flex;gap:6px;overflow-x:auto;flex-shrink:0;white-space:nowrap;}
  .sb-goal-item{margin-bottom:0;flex-shrink:0;}
  .sb-goal-name{max-width:90px;}
  .sb-nav{flex-direction:row;padding:0 0 0 10px;border-left:1px solid var(--border);flex:none;gap:2px;}
  .nav-btn span{display:none;}
  .sb-prog{display:none;}
  .backend-status{display:none;}
  .content{padding:14px;}
  .topbar{padding:14px 14px 0;}
  .topbar-title{font-size:21px;}
  .stat-line{flex-wrap:wrap;padding:12px 14px;}
  .stat-unit{flex:1 1 40%;border-left:none;padding:6px 0;}
  .goal-header{padding:14px 16px;}
  .ai-panel-head{flex-direction:column;align-items:flex-start;gap:8px;}
  .modal{padding:20px;width:94%;}
}
`;

function Ring({ pct }) {
  const sz = 44, s = 4, r = (sz - s) / 2, circ = 2 * Math.PI * r;
  const off = circ - (pct / 100) * circ;
  const col = pct >= 75 ? "var(--green)" : pct >= 50 ? "var(--amber)" : pct >= 25 ? "var(--brand2)" : "var(--brand)";
  return (
    <div className="ring-wrap">
      <svg width={sz} height={sz}>
        <circle cx={sz / 2} cy={sz / 2} r={r} fill="none" stroke="var(--border)" strokeWidth={s} />
        <circle cx={sz / 2} cy={sz / 2} r={r} fill="none" stroke={col} strokeWidth={s}
          strokeDasharray={circ} strokeDashoffset={off} strokeLinecap="round"
          style={{ transition: "stroke-dashoffset .5s ease" }} />
      </svg>
      <div className="ring-pct">{pct}%</div>
    </div>
  );
}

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
              onKeyDown={e => e.key === "Enter" && commit()} autoFocus />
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
              {topic.resources.map((r, i) => (
                <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className="resource-chip">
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
      {task.dueDate && <span className="task-date">{task.dueDate}</span>}
      <div className="item-actions">
        <button className="item-btn del" onClick={() => fns.deleteTask(phaseId, task.id)}><Trash2 size={12} /></button>
      </div>
    </div>
  );
}

function PhaseCard({ phase, index, fns, dragHandleProps }) {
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
    <div className="phase-item">
      <div className="drag-handle" {...dragHandleProps}>
        <GripVertical size={16} />
      </div>
      <div className="phase-card fade" style={{ animationDelay: `${Math.min(index, 8) * 45}ms` }}>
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
            <button className="exp-btn" onClick={() => setOpen(o => !o)}>
              {open ? <ChevronUp size={17} /> : <ChevronDown size={17} />}
            </button>
            <div className="ph-index">{String(index + 1).padStart(2, "0")}</div>
            <div style={{ flex: 1, minWidth: 0 }} onClick={() => setOpen(o => !o)}>
              <div className="ph-title">{phase.title}</div>
              {(phase.duration || phase.startDate) && (
                <div className="ph-dur">
                  {phase.duration && `${phase.duration}`}
                  {phase.startDate && ` · ${phase.startDate}${phase.endDate ? " \u2192 " + phase.endDate : ""}`}
                </div>
              )}
            </div>
            <Ring pct={pct} />
            <div className="menu-wrap" ref={menuRef}>
              <button className="icon-btn" onClick={() => setMenu(m => !m)}><MoreVertical size={16} /></button>
              {menu && (
                <div className="dropdown">
                  <button onClick={() => { setEditMode(true); setMenu(false); }}><Edit2 size={13} /> Edit phase</button>
                  <button className="del" onClick={() => { if (confirm("Delete this phase?")) fns.deletePhase(phase.id); setMenu(false); }}>
                    <Trash2 size={13} /> Delete
                  </button>
                </div>
              )}
            </div>
          </div>
        )}

        <div className="phase-meta">
          <span className="phase-meta-item"><BookOpen size={12} /> {phase.topics.length} Topics</span>
          <span className="phase-meta-item"><Target size={12} /> {phase.projects.length} Projects</span>
          <span className="phase-meta-item"><ListTodo size={12} /> {(phase.tasks || []).length} Tasks</span>
          <span className="phase-meta-item"><CheckCircle size={12} /> {done} Done</span>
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
                    placeholder="Add topic..." onKeyDown={e => e.key === "Enter" && addTopic()} />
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
                    placeholder="Add project..." onKeyDown={e => e.key === "Enter" && addProj()} />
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
                    placeholder="Daily task..." onKeyDown={e => e.key === "Enter" && addTask()} style={{ flex: 2 }} />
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
      <div className="gs-eyebrow">— new goal —</div>
      <div className="gs-title">What are you going to study?</div>
      <div className="gs-sub">Type a topic — generate a roadmap automatically, or build one yourself</div>
      <input className="big-inp" value={val} onChange={e => setVal(e.target.value)}
        placeholder="e.g., Java Full Stack Development"
        onKeyDown={e => e.key === "Enter" && !generating && (backendUp ? generate() : submit())} autoFocus />

      <button className="ex-chip" style={{ marginBottom: 10 }} onClick={() => setShowAdvanced(s => !s)}>
        {showAdvanced ? "Hide" : "Customize"} difficulty & pace
      </button>
      {showAdvanced && (
        <div className="add-phase-row" style={{ marginBottom: 12, width: "100%" }}>
          <select className="fi" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
          <input className="fi" type="number" min="1" max="80" value={hoursPerWeek}
            onChange={e => setHoursPerWeek(e.target.value)} placeholder="Hours/week (optional)" />
        </div>
      )}

      <button className="btn-ai" onClick={generate} disabled={generating || !val.trim() || !backendUp} title={!backendUp ? "AI backend not reachable" : undefined}>
        {generating ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
        {generating ? "Generating roadmap…" : "Generate Roadmap with AI"}
      </button>

      {!backendUp ? (
        <div className="ai-hint">AI backend isn't reachable right now — start it (see backend/README.md), or create your goal manually below.</div>
      ) : error ? (
        <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{error}</div>
      ) : null}

      <div className="or-divider">or</div>

      <button className="btn-start" onClick={submit}>
        <Zap size={17} /> Create Goal Manually <ArrowRight size={17} />
      </button>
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

  const handleDragEnd = (result) => {
    if (!result.destination) return;
    const items = Array.from(phases);
    const [reorderedItem] = items.splice(result.source.index, 1);
    items.splice(result.destination.index, 0, reorderedItem);
    fns.reorderPhases(goal.id, items);
  };

  return (
    <>
      <div className="goal-header">
        <div className="goal-info">
          {editGoal ? (
            <>
              <input className="fi" value={goalDraft} onChange={e => setGoalDraft(e.target.value)} style={{ minWidth: 200 }} autoFocus />
              <button className="btn-sm" onClick={() => { onEditGoal(goal.id, goalDraft.trim()); setEditGoal(false); }}><Save size={14} /></button>
              <button className="item-btn" onClick={() => setEditGoal(false)}><X size={14} /></button>
            </>
          ) : (
            <>
              <div className="goal-name">{goal.name}</div>
              <button className="edit-goal-btn" onClick={() => { setGoalDraft(goal.name); setEditGoal(true); }}>
                <Edit2 size={11} /> edit
              </button>
            </>
          )}
        </div>
        <div className="goal-stats">
          <div className="goal-stat"><div className="goal-stat-value">{phases.length}</div><div className="goal-stat-label">Phases</div></div>
          <div className="goal-stat"><div className="goal-stat-value">{tT + tP + tTasks}</div><div className="goal-stat-label">Total</div></div>
          <div className="goal-stat"><div className="goal-stat-value">{doneItems}</div><div className="goal-stat-label">Done</div></div>
        </div>
        <div className="goal-actions">
          <button className="edit-goal-btn" onClick={() => onDeleteGoal(goal.id)} style={{ color: "var(--red)" }}>
            <Trash2 size={12} /> Delete Goal
          </button>
        </div>
      </div>

      <div className="stat-line">
        <div className="stat-unit"><div className="stat-val">{phases.length}</div><div className="stat-lbl">Phases</div></div>
        <div className="stat-unit"><div className="stat-val">{tT}</div><div className="stat-lbl">Topics</div></div>
        <div className="stat-unit"><div className="stat-val">{tP}</div><div className="stat-lbl">Projects</div></div>
        <div className="stat-unit"><div className="stat-val">{tTasks}</div><div className="stat-lbl">Tasks</div></div>
      </div>

      <div className="banner">
        <span className="banner-msg">{msg}</span>
        <span className="banner-pct">{overall}%</span>
      </div>
      <div className="big-prog"><div className="big-prog-fill" style={{ width: `${overall}%` }} /></div>

      <div className="ai-panel">
        <div className="ai-panel-head">
          <span className="ai-panel-title"><TrendingUp size={15} style={{ color: "var(--brand)" }} /> AI Pace Check</span>
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {replan && <span className="pace-pill" style={{ background: PACE_LABEL[replan.paceStatus]?.color }}>{PACE_LABEL[replan.paceStatus]?.text}</span>}
            <input className="fi" type="date" value={targetDate} onChange={e => setTargetDate(e.target.value)}
              title="Optional target completion date" style={{ maxWidth: 150, padding: "6px 10px", fontSize: 11 }} />
            <button className="btn-ai-outline" onClick={runReplan} disabled={replanLoading || !backendUp} title={!backendUp ? "AI backend not reachable" : undefined}>
              {replanLoading ? <Loader2 size={13} className="spin" /> : <RefreshCw size={13} />}
              {replanLoading ? "Checking…" : "Check pace & replan"}
            </button>
          </div>
        </div>
        {replanError && <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{replanError}</div>}
        {replan && (
          <>
            {replan.summary && <div className="ai-panel-summary">{replan.summary}</div>}
            {replan.recommendations?.length > 0 && (
              <div className="ai-rec-list">
                {replan.recommendations.map((r, i) => (
                  <div key={i} className="ai-rec-item"><Zap size={12} /> {r}</div>
                ))}
              </div>
            )}
            {replan.newPhases?.length > 0 && (
              <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid var(--border)" }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6, color: "var(--text)" }}>
                  AI suggests {replan.newPhases.length} new phase{replan.newPhases.length > 1 ? "s" : ""}: {replan.newPhases.map(p => p.title).join(", ")}
                </div>
                <button className="btn-ai-sm" onClick={applyReplanPhases}><Plus size={13} /> Add these phases to the roadmap</button>
              </div>
            )}
          </>
        )}
      </div>

      <div className="ai-panel">
        <div className="ai-panel-head">
          <span className="ai-panel-title"><CalendarCheck size={15} style={{ color: "var(--brand)" }} /> Today's AI Plan</span>
          <button className="btn-ai-outline" onClick={runDailyPlan} disabled={dailyLoading || !backendUp} title={!backendUp ? "AI backend not reachable" : undefined}>
            {dailyLoading ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
            {dailyLoading ? "Thinking…" : "Suggest today's tasks"}
          </button>
        </div>
        {dailyError && <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{dailyError}</div>}
        {dailyPlan && (
          <>
            {dailyPlan.message && <div className="ai-panel-summary">{dailyPlan.message}</div>}
            {dailyPlan.suggestedTasks?.length === 0 && !dailyPlan.message && <div className="ai-panel-summary">Nothing left to suggest — you're all caught up.</div>}
            {dailyPlan.suggestedTasks?.map((t, i) => (
              <div className="daily-task-row" key={i}>
                <div className="daily-task-main">
                  <div className="daily-task-title">{t.title}</div>
                  <div className="daily-task-meta">{t.phaseTitle}{t.reason ? ` · ${t.reason}` : ""}</div>
                </div>
                <span className="daily-task-min">{t.estMinutes}m</span>
                <button className="item-btn" disabled={addedTasks[i]} onClick={() => addSuggestedTask(t, i)}
                  title="Add as a task for today" style={addedTasks[i] ? { color: "var(--green)" } : undefined}>
                  {addedTasks[i] ? <CheckCircle size={14} /> : <Plus size={14} />}
                </button>
              </div>
            ))}
          </>
        )}
      </div>

      <div className="add-phase-box">
        <div className="add-phase-head" style={{ justifyContent: "space-between", display: "flex", width: "100%" }}>
          <span><Plus size={15} style={{ color: "var(--brand)" }} /> Add Phase to "{goal.name}"</span>
          <button className="btn-ai-sm" onClick={() => setShowAiRow(v => !v)}>
            <Sparkles size={13} /> Generate with AI
          </button>
        </div>
        {showAiRow && (
          <div style={{ width: "100%", marginBottom: 10 }}>
            <div className="add-phase-row">
              <input className="fi" value={aiHint} onChange={e => setAiHint(e.target.value)}
                placeholder={`What to cover next (defaults to "${goal.name}")`}
                onKeyDown={e => e.key === "Enter" && runGeneratePhases()} style={{ flex: 1 }} />
              <button className="btn-ai-sm" onClick={runGeneratePhases} disabled={aiGenerating || !backendUp} title={!backendUp ? "AI backend not reachable" : undefined}>
                {aiGenerating ? <Loader2 size={13} className="spin" /> : <Sparkles size={13} />}
                {aiGenerating ? "Generating…" : "Generate"}
              </button>
            </div>
            {!backendUp ? (
              <div className="ai-hint" style={{ textAlign: "left" }}>AI backend isn't reachable — see backend/README.md.</div>
            ) : aiError ? (
              <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{aiError}</div>
            ) : null}
          </div>
        )}
        <div className="add-phase-row">
          <input className="fi" value={phTitle} onChange={e => setPhTitle(e.target.value)}
            placeholder="Phase name (e.g. Core Java)" onKeyDown={e => e.key === "Enter" && addPhase()} style={{ flex: 2 }} />
          <input className="fi" value={phDur} onChange={e => setPhDur(e.target.value)}
            placeholder="Duration (e.g. 20 days)" style={{ maxWidth: 165 }} onKeyDown={e => e.key === "Enter" && addPhase()} />
          <input className="fi" type="date" value={phStart} onChange={e => setPhStart(e.target.value)} style={{ maxWidth: 148 }} />
          <input className="fi" type="date" value={phEnd} onChange={e => setPhEnd(e.target.value)} style={{ maxWidth: 148 }} />
          <button className="btn-add" onClick={addPhase}><Plus size={14} /> Add Phase</button>
        </div>
      </div>

      {phases.length === 0 ? (
        <div className="empty-state">
          <Layers size={44} style={{ color: "var(--border2)", display: "block", margin: "0 auto" }} />
          <h3>No phases yet</h3>
          <p>Add your first phase above — e.g. "Phase 1: Basics (15 days)"</p>
        </div>
      ) : (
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
            }} dragHandleProps={{
              ...fns.dragHandleProps?.(idx),
              style: { cursor: 'grab' }
            }} />
          ))}
        </div>
      )}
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
      <History size={44} style={{ color: "var(--border2)", display: "block", margin: "0 auto" }} />
      <h3>No completions yet</h3>
      <p>Mark topics, projects and tasks as done to see history here.</p>
    </div>
  );

  const dotCls = { topic: "dot-g", project: "dot-a", task: "dot-b" };
  return (
    <div>
      {allItems.map(g => (
        <div className="hist-card fade" key={g.goalName}>
          <div className="hist-head">
            <span className="hist-phase">{g.goalName}</span>
            <span className="hist-badge">{g.items.length} completed</span>
          </div>
          <div className="hist-items">
            {g.items.map(it => (
              <div className="hist-item" key={it.id}>
                <div className={`h-dot ${dotCls[it.kind]}`} />
                <span style={{ flex: 1 }}>{it.title}</span>
                <span style={{ fontSize: 10, color: "var(--muted)", fontWeight: 600 }}>{it.kind}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function App() {
  const [data, setData] = useState(() => load() || INIT);
  const [view, setView] = useState("dashboard");
  const [selectedGoalId, setSelectedGoalId] = useState(null);
  const [showAddGoalModal, setShowAddGoalModal] = useState(false);
  const [backendUp, setBackendUp] = useState(true); // optimistic until first health check resolves

  useEffect(() => {
    let cancelled = false;
    const check = () => checkBackendHealth().then(h => { if (!cancelled) setBackendUp(!!h.ok); });
    check();
    const interval = setInterval(check, 30000);
    return () => { cancelled = true; clearInterval(interval); };
  }, []);

  const update = useCallback(next => { setData(next); save(next); }, []);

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
      phases: phasesProgressSummary(goal.phases)
    });
    return result;
  };

  // AI: suggest a focused set of tasks for today based on current progress
  const runDailyPlan = async (goal) => {
    const result = await getDailyPlan({
      goalName: goal.name,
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

  useEffect(() => {
    if (data.goals.length && !selectedGoalId) {
      setSelectedGoalId(data.goals[0].id);
    }
  }, [data.goals, selectedGoalId]);

  const selectedGoal = data.goals.find(g => g.id === selectedGoalId);

  if (!data.goals.length) {
    return (
      <>
        <style>{CSS}</style>
        <div style={{ minHeight: "100vh", background: "var(--bg)", display: "flex", flexDirection: "column" }}>
          <div style={{ padding: "18px 28px", borderBottom: "1px solid var(--border)", background: "var(--surface)", display: "flex", alignItems: "center", gap: 10 }}>
            <div className="sb-logo" style={{ width: 30, height: 30, borderRadius: 8 }}><BookOpen size={15} /></div>
            <span style={{ fontWeight: 800, fontSize: 15, color: "var(--text)" }}>StudyPlanner</span>
          </div>
          <div style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", padding: "40px 20px" }}>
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
      <style>{CSS}</style>
      <div className="app">
        <nav className="sidebar">
          <div className="sb-brand">
            <div className="sb-logo"><BookOpen size={16} /></div>
            <h1>StudyPlanner</h1>
          </div>
          <div className="sb-goals-list">
            <div style={{ padding: "0 6px 8px", fontSize: 11, fontWeight: 700, color: "var(--muted)", textTransform: "uppercase" }}>My Goals</div>
            {data.goals.map((goal, idx) => {
              let goalTotal = 0, goalDone = 0;
              goal.phases.forEach(phase => {
                goalTotal += phase.topics.length + phase.projects.length + (phase.tasks || []).length;
                goalDone += phase.topics.filter(t => t.completed).length + phase.projects.filter(p => p.completed).length + (phase.tasks || []).filter(tk => tk.status === "studied").length;
              });
              const goalPct = goalTotal === 0 ? 0 : Math.round((goalDone / goalTotal) * 100);
              return (
                <div
                  key={goal.id}
                  className={`sb-goal-item ${selectedGoalId === goal.id ? "active" : ""}`}
                  onClick={() => setSelectedGoalId(goal.id)}
                  draggable
                  onDragStart={(e) => { e.dataTransfer.setData("text/plain", idx); }}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={(e) => {
                    const fromIdx = parseInt(e.dataTransfer.getData("text/plain"));
                    if (!isNaN(fromIdx) && fromIdx !== idx) {
                      reorderGoals(fromIdx, idx);
                    }
                  }}
                >
                  <div className="sb-goal-idx">{String(idx + 1).padStart(2, "0")}</div>
                  <div className="sb-goal-name">{goal.name}</div>
                  <div className="sb-goal-progress">{goalPct}%</div>
                </div>
              );
            })}
            <button className="sb-goal-item" onClick={() => setShowAddGoalModal(true)} style={{ border: "1px dashed var(--border)", marginTop: 6 }}>
              <Plus size={14} /> Add Goal
            </button>
          </div>
          <div className="sb-nav">
            <button className={`nav-btn ${view === "dashboard" ? "active" : ""}`} onClick={() => setView("dashboard")}>
              <BarChart2 size={17} /> <span>Dashboard</span>
            </button>
            <button className={`nav-btn ${view === "history" ? "active" : ""}`} onClick={() => setView("history")}>
              <History size={17} /> <span>History</span>
            </button>
            <div className={`backend-status ${backendUp ? "ok" : "down"}`}>
              <span className="status-dot" /> {backendUp ? "AI connected" : "AI unreachable"}
            </div>
          </div>
          <div className="sb-prog">
            <div className="sb-prog-lbl">Total Progress</div>
            <div className="pbar"><div className="pbar-fill" style={{ width: `${overallProgress}%` }} /></div>
            <div className="pbar-pct">{overallProgress}%</div>
          </div>
        </nav>

        <div className="main">
          <div className="topbar">
            <div>
              <div className="topbar-title">{view === "dashboard" ? selectedGoal?.name || "Study Plan" : "Completion History"}</div>
              <div className="topbar-sub">{view === "dashboard" ? `${selectedGoal?.phases.length || 0} phases` : "All completed items across all goals"}</div>
            </div>
            <button className="add-goal-btn" onClick={() => setShowAddGoalModal(true)}>
              <Plus size={16} /> New Goal
            </button>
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
    <div className="modal-overlay" onClick={onClose}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <h3>Create New Goal</h3>
        <input className="big-inp" value={name} onChange={e => setName(e.target.value)}
          placeholder="e.g., Java Full Stack, DevOps Engineer..." autoFocus
          onKeyDown={e => e.key === "Enter" && !generating && name.trim() && onCreateManual(name.trim())} />

        <button className="ex-chip" style={{ marginBottom: 10 }} onClick={() => setShowAdvanced(s => !s)}>
          {showAdvanced ? "Hide" : "Customize"} difficulty & pace
        </button>
        {showAdvanced && (
          <div className="add-phase-row" style={{ marginBottom: 12, width: "100%" }}>
            <select className="fi" value={difficulty} onChange={e => setDifficulty(e.target.value)}>
              <option value="beginner">Beginner</option>
              <option value="intermediate">Intermediate</option>
              <option value="advanced">Advanced</option>
            </select>
            <input className="fi" type="number" min="1" max="80" value={hoursPerWeek}
              onChange={e => setHoursPerWeek(e.target.value)} placeholder="Hours/week (optional)" />
          </div>
        )}

        <button className="btn-ai" onClick={generate} disabled={generating || !name.trim() || !backendUp} title={!backendUp ? "AI backend not reachable" : undefined}>
          {generating ? <Loader2 size={17} className="spin" /> : <Sparkles size={17} />}
          {generating ? "Generating roadmap…" : "Generate Roadmap with AI"}
        </button>

        {!backendUp ? (
          <div className="ai-hint">AI backend isn't reachable — see backend/README.md, or create your goal manually.</div>
        ) : error ? (
          <div className="ai-error"><AlertCircle size={14} style={{ flexShrink: 0, marginTop: 1 }} />{error}</div>
        ) : null}

        <div className="modal-actions">
          <button className="btn-cancel" onClick={onClose}>Cancel</button>
          <button className="btn-start" style={{ width: "auto" }} onClick={() => name.trim() && onCreateManual(name.trim())}>
            Create Manually
          </button>
        </div>
      </div>
    </div>
  );
}