import { useState, useCallback, useRef, useEffect } from "react";
import {
  BookOpen, Target, CheckCircle, Plus, Trash2, Edit2, Save, X,
  ChevronDown, ChevronUp, MoreVertical, Clock, AlarmClock,
  Circle, Flag, Layers, BarChart2, History, ListTodo, Github,
  ArrowRight, GraduationCap, Zap, GripVertical,
  Sparkles, Loader2, AlertCircle, TrendingUp, RefreshCw,
  CalendarCheck, ExternalLink, Wifi, WifiOff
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
    tasks: [],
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
  if (!total) return ["Add your first goal and start your journey!", "🚀"];
  if (pct === 100) return ["Everything done — you are unstoppable!", "🏆"];
  if (pct >= 75) return ["Almost there, keep the momentum!", "🔥"];
  if (pct >= 50) return ["Halfway through — great progress!", "⚡"];
  if (pct >= 25) return ["Good start, build the habit daily!", "📗"];
  return ["Every step forward counts!", "✨"];
};

const CSS = `
@import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');
*,*::before,*::after{box-sizing:border-box;margin:0;padding:0;}
:root{
  --brand:#4F6EF7; --brand2:#F7654F;
  --green:#16A34A; --amber:#D97706; --red:#DC2626; --sky:#0EA5E9;
  --bg:#F5F7FF; --surface:#FFFFFF; --surface2:#EEF0FF;
  --border:#DDE1FF; --border2:#B8BFEE;
  --text:#1A1D3A; --muted:#6B6F9A; --card:#FFFFFF;
  --r:14px; --rs:9px;
}
body{background:var(--bg);color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:14px;line-height:1.5;}
.app{display:flex;min-height:100vh;}

/* sidebar */
.sidebar{width:260px;min-height:100vh;background:var(--surface);border-right:1px solid var(--border);display:flex;flex-direction:column;flex-shrink:0;}
.sb-brand{display:flex;align-items:center;gap:10px;padding:22px 18px 18px;border-bottom:1px solid var(--border);}
.sb-logo{width:36px;height:36px;border-radius:10px;background:linear-gradient(135deg,var(--brand),var(--brand2));display:flex;align-items:center;justify-content:center;color:#fff;flex-shrink:0;}
.sb-brand h1{font-size:16px;font-weight:800;color:var(--text);letter-spacing:-.3px;}
.sb-goals-list{padding:14px 12px;border-bottom:1px solid var(--border);max-height:300px;overflow-y:auto;}
.sb-goal-item{display:flex;align-items:center;gap:8px;padding:8px 10px;margin-bottom:4px;border-radius:var(--rs);cursor:pointer;transition:all .15s;}
.sb-goal-item:hover{background:var(--surface2);}
.sb-goal-item.active{background:rgba(79,110,247,.1);border-left:3px solid var(--brand);}
.sb-goal-icon{width:28px;height:28px;border-radius:6px;background:rgba(79,110,247,.1);display:flex;align-items:center;justify-content:center;color:var(--brand);}
.sb-goal-name{flex:1;font-size:12px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.sb-goal-progress{font-size:10px;font-weight:700;color:var(--muted);}
.sb-nav{padding:12px 10px;flex:1;display:flex;flex-direction:column;gap:2px;}
.nav-btn{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:var(--rs);border:none;background:transparent;color:var(--muted);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;font-weight:500;transition:all .15s;text-align:left;width:100%;}
.nav-btn:hover{background:var(--surface2);color:var(--text);}
.nav-btn.active{background:rgba(79,110,247,.1);color:var(--brand);font-weight:700;}
.sb-prog{padding:14px 16px;border-top:1px solid var(--border);}
.sb-prog-lbl{font-size:10px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.8px;margin-bottom:8px;}
.pbar{height:6px;border-radius:99px;background:var(--border);overflow:hidden;}
.pbar-fill{height:100%;border-radius:99px;background:linear-gradient(90deg,var(--brand),var(--brand2));transition:width .5s ease;}
.pbar-pct{font-size:11px;font-weight:700;color:var(--text);text-align:right;margin-top:5px;}

/* main */
.main{flex:1;display:flex;flex-direction:column;min-width:0;background:var(--bg);}
.topbar{padding:24px 30px 0;display:flex;align-items:center;justify-content:space-between;}
.topbar-title{font-size:21px;font-weight:800;color:var(--text);letter-spacing:-.4px;}
.topbar-sub{font-size:12px;color:var(--muted);margin-top:3px;font-weight:500;}
.add-goal-btn{padding:8px 16px;border-radius:var(--rs);border:1.5px solid var(--border);background:var(--surface);color:var(--brand);font-weight:600;cursor:pointer;display:flex;align-items:center;gap:6px;transition:all .15s;}
.add-goal-btn:hover{background:rgba(79,110,247,.05);border-color:var(--brand);}
.content{padding:20px 30px;flex:1;overflow-y:auto;}

/* goal screen */
.goal-screen{display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:72vh;text-align:center;max-width:480px;margin:0 auto;}
.gs-icon{width:76px;height:76px;border-radius:22px;margin:0 auto 24px;background:linear-gradient(135deg,var(--brand),var(--brand2));display:flex;align-items:center;justify-content:center;color:#fff;box-shadow:0 8px 32px rgba(79,110,247,.25);}
.gs-title{font-size:27px;font-weight:800;color:var(--text);margin-bottom:9px;letter-spacing:-.4px;}
.gs-sub{font-size:14px;color:var(--muted);margin-bottom:28px;line-height:1.7;}
.big-inp{width:100%;padding:14px 18px;background:var(--surface);border:2px solid var(--border);border-radius:var(--r);color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:15px;font-weight:500;outline:none;transition:border .2s;margin-bottom:10px;}
.big-inp:focus{border-color:var(--brand);}
.btn-start{width:100%;padding:14px;border-radius:var(--r);border:none;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px;transition:opacity .2s;}
.btn-start:hover{opacity:.87;}
.examples{margin-top:20px;display:flex;flex-wrap:wrap;gap:7px;justify-content:center;}
.ex-chip{padding:5px 13px;border-radius:99px;border:1.5px solid var(--border);font-size:12px;font-weight:600;color:var(--muted);cursor:pointer;background:var(--surface);transition:all .15s;}
.ex-chip:hover{background:rgba(79,110,247,.07);border-color:var(--brand);color:var(--brand);}

/* goal header */
.goal-header{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:16px 20px;margin-bottom:20px;display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:12px;}
.goal-info{display:flex;align-items:center;gap:12px;}
.goal-icon{width:44px;height:44px;border-radius:12px;background:linear-gradient(135deg,var(--brand),var(--brand2));display:flex;align-items:center;justify-content:center;color:#fff;}
.goal-name{font-size:18px;font-weight:800;color:var(--text);}
.goal-stats{display:flex;gap:20px;}
.goal-stat{text-align:center;}
.goal-stat-value{font-size:20px;font-weight:800;color:var(--brand);}
.goal-stat-label{font-size:10px;color:var(--muted);font-weight:600;}
.goal-actions{display:flex;gap:8px;}

/* stats */
.stat-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:13px;margin-bottom:18px;}
.stat-card{background:var(--card);border:1px solid var(--border);border-radius:var(--r);padding:16px 16px;display:flex;align-items:center;gap:11px;}
.stat-icon{width:40px;height:40px;border-radius:10px;display:flex;align-items:center;justify-content:center;flex-shrink:0;}
.si1{background:rgba(79,110,247,.12);color:var(--brand);}
.si2{background:rgba(217,119,6,.12);color:var(--amber);}
.si3{background:rgba(22,163,74,.12);color:var(--green);}
.si4{background:rgba(247,101,79,.12);color:var(--brand2);}
.stat-val{font-size:26px;font-weight:800;color:var(--text);line-height:1;}
.stat-lbl{font-size:10px;font-weight:700;color:var(--muted);text-transform:uppercase;letter-spacing:.7px;margin-top:3px;}

/* banner */
.banner{background:linear-gradient(135deg,rgba(79,110,247,.07),rgba(247,101,79,.04));border:1px solid var(--border);border-radius:var(--r);padding:15px 18px;margin-bottom:16px;display:flex;align-items:center;gap:11px;}
.banner-emoji{font-size:26px;}
.banner-msg{font-size:13px;color:var(--text);flex:1;font-weight:500;}
.banner-pct{font-size:30px;font-weight:800;color:var(--brand);}
.big-prog{background:var(--border);border-radius:99px;height:8px;overflow:hidden;margin-bottom:20px;}
.big-prog-fill{height:100%;background:linear-gradient(90deg,var(--brand),var(--brand2));border-radius:99px;transition:width .6s ease;}

/* AI insights (replan) + daily plan */
.ai-panel{background:var(--card);border:1.5px solid var(--border);border-radius:var(--r);padding:16px 18px;margin-bottom:16px;}
.ai-panel-head{display:flex;align-items:center;justify-content:space-between;gap:10px;margin-bottom:4px;}
.ai-panel-title{display:flex;align-items:center;gap:8px;font-size:13px;font-weight:800;color:var(--text);}
.pace-pill{font-size:11px;font-weight:800;padding:3px 11px;border-radius:99px;color:#fff;}
.ai-panel-summary{font-size:12.5px;color:var(--muted);line-height:1.6;margin:8px 0 10px;}
.ai-rec-list{display:flex;flex-direction:column;gap:6px;margin-bottom:4px;}
.ai-rec-item{display:flex;align-items:flex-start;gap:7px;font-size:12px;color:var(--text);font-weight:500;line-height:1.5;}
.ai-rec-item svg{flex-shrink:0;margin-top:2px;color:var(--brand);}
.daily-task-row{display:flex;align-items:center;gap:10px;padding:9px 11px;border-radius:var(--rs);background:var(--surface2);margin-bottom:6px;}
.daily-task-main{flex:1;min-width:0;}
.daily-task-title{font-size:12.5px;font-weight:700;color:var(--text);}
.daily-task-meta{font-size:10.5px;color:var(--muted);margin-top:2px;}
.daily-task-min{font-size:10.5px;font-weight:700;color:var(--brand);white-space:nowrap;}
.btn-ai-outline{padding:7px 13px;border-radius:var(--rs);border:1.5px solid var(--brand);background:transparent;color:var(--brand);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:700;display:flex;align-items:center;gap:6px;transition:all .15s;white-space:nowrap;}
.btn-ai-outline:hover{background:rgba(79,110,247,.08);}
.btn-ai-outline:disabled{opacity:.55;cursor:default;}
.backend-status{display:flex;align-items:center;gap:6px;font-size:10.5px;font-weight:700;padding:6px 10px;}
.backend-status.ok{color:var(--green);}
.backend-status.down{color:var(--red);}

/* add phase */
.add-phase-box{background:var(--surface);border:2px dashed var(--border2);border-radius:var(--r);padding:18px 18px;margin-bottom:14px;}
.add-phase-head{font-size:13px;font-weight:700;color:var(--text);margin-bottom:12px;display:flex;align-items:center;gap:7px;}
.add-phase-row{display:flex;gap:8px;flex-wrap:wrap;}
.fi{flex:1;min-width:120px;padding:9px 13px;background:var(--bg);border:1.5px solid var(--border);border-radius:var(--rs);color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;font-weight:500;outline:none;transition:border .2s;}
.fi:focus{border-color:var(--brand);}
.btn-add{padding:9px 18px;border-radius:var(--rs);border:none;background:linear-gradient(135deg,var(--brand),var(--brand2));color:#fff;cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;font-weight:700;display:flex;align-items:center;gap:6px;transition:opacity .2s;white-space:nowrap;}
.btn-add:hover{opacity:.86;}

/* draggable phase list */
.phases-list{display:flex;flex-direction:column;gap:12px;}
.phase-item{position:relative;}
.drag-handle{position:absolute;left:-8px;top:50%;transform:translateY(-50%);cursor:grab;opacity:0;transition:opacity .2s;color:var(--muted);padding:4px;}
.phase-item:hover .drag-handle{opacity:1;}
.drag-handle:active{cursor:grabbing;}
.phase-card{background:var(--card);border:1.5px solid var(--border);border-radius:var(--r);overflow:hidden;transition:border-color .2s,box-shadow .2s;}
.phase-card:hover{border-color:var(--brand);box-shadow:0 2px 18px rgba(79,110,247,.09);}
.phase-head{display:flex;align-items:center;gap:10px;padding:15px 17px;cursor:pointer;}
.exp-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;padding:3px;border-radius:6px;transition:background .12s;}
.exp-btn:hover{background:var(--surface2);}
.ph-title{font-size:15px;font-weight:700;color:var(--text);}
.ph-dur{font-size:11px;color:var(--muted);margin-top:2px;font-weight:500;}
.ring-wrap{position:relative;width:44px;height:44px;flex-shrink:0;}
.ring-wrap svg{transform:rotate(-90deg);}
.ring-pct{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:800;color:var(--text);}
.menu-wrap{position:relative;}
.icon-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;padding:5px;border-radius:7px;transition:all .12s;}
.icon-btn:hover{background:var(--surface2);color:var(--text);}
.dropdown{position:absolute;right:0;top:110%;z-index:60;background:var(--surface);border:1.5px solid var(--border);border-radius:11px;padding:5px;min-width:148px;box-shadow:0 8px 24px rgba(0,0,0,.09);}
.dropdown button{display:flex;align-items:center;gap:8px;width:100%;padding:7px 10px;border:none;background:none;color:var(--text);cursor:pointer;border-radius:7px;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:500;transition:background .12s;}
.dropdown button:hover{background:var(--surface2);}
.dropdown button.del{color:var(--red);}
.phase-meta{display:flex;gap:15px;padding:0 17px 12px;border-bottom:1px solid var(--border);flex-wrap:wrap;}
.phase-meta-item{display:flex;align-items:center;gap:5px;font-size:11px;color:var(--muted);font-weight:600;}
.phase-body{padding:14px 17px;}

/* tabs */
.tabs{display:flex;gap:5px;margin-bottom:12px;}
.tab-btn{padding:5px 14px;border-radius:99px;border:1.5px solid transparent;background:transparent;color:var(--muted);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:600;transition:all .15s;}
.tab-btn:hover{background:var(--surface2);color:var(--text);}
.tab-btn.active{background:rgba(79,110,247,.1);border-color:rgba(79,110,247,.2);color:var(--brand);}

/* items */
.add-row{display:flex;gap:7px;margin-bottom:10px;flex-wrap:wrap;}
.add-inp{flex:1;min-width:140px;padding:7px 11px;background:var(--bg);border:1.5px solid var(--border);border-radius:var(--rs);color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:500;outline:none;transition:border .15s;}
.add-inp:focus{border-color:var(--brand);}
.btn-sm{padding:7px 11px;border-radius:var(--rs);border:none;background:var(--brand);color:#fff;cursor:pointer;display:flex;align-items:center;transition:opacity .15s;}
.btn-sm:hover{opacity:.84;}
.item-row{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:var(--rs);background:var(--surface2);margin-bottom:5px;transition:background .12s;}
.item-row:hover{background:#E5E9FF;}
.chk-btn{background:none;border:none;cursor:pointer;display:flex;flex-shrink:0;transition:transform .12s;}
.chk-btn:hover{transform:scale(1.1);}
.chk-done{color:var(--green);}
.chk-no{color:var(--border2);}
.item-title{flex:1;font-size:12px;font-weight:500;min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;}
.item-title.done{text-decoration:line-through;color:var(--muted);}
.item-actions{display:flex;gap:3px;opacity:0;transition:opacity .12s;}
.item-row:hover .item-actions{opacity:1;}
.item-btn{background:none;border:none;color:var(--muted);cursor:pointer;display:flex;border-radius:5px;padding:3px;}
.item-btn:hover{background:var(--surface);color:var(--text);}
.item-btn.del:hover{color:var(--red);}
.edit-inline{flex:1;padding:4px 9px;background:var(--surface);border:1.5px solid var(--brand);border-radius:6px;color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;outline:none;}
.notes-area{width:100%;margin-top:5px;padding:7px 10px;background:var(--surface);border:1.5px solid var(--border);border-radius:var(--rs);color:var(--muted);resize:none;height:52px;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;outline:none;transition:border .15s;}
.notes-area:focus{border-color:var(--brand);color:var(--text);}
.empty-ph{text-align:center;color:var(--muted);font-size:12px;padding:18px 0;font-weight:500;}
.topic-resources{display:flex;flex-wrap:wrap;gap:6px;margin-top:6px;}
.resource-chip{display:flex;align-items:center;gap:4px;padding:3px 9px;border-radius:99px;background:rgba(79,110,247,.08);border:1px solid var(--border);color:var(--brand);font-size:11px;font-weight:600;text-decoration:none;transition:all .12s;}
.resource-chip:hover{background:rgba(79,110,247,.15);border-color:var(--brand);}

/* task */
.task-item{display:flex;align-items:center;gap:9px;padding:8px 10px;border-radius:var(--rs);background:var(--surface2);margin-bottom:5px;transition:background .12s;}
.task-item:hover{background:#E5E9FF;}
.status-btn{border:none;background:none;cursor:pointer;display:flex;transition:transform .12s;}
.status-btn:hover{transform:scale(1.12);}
.task-title{flex:1;font-size:12px;font-weight:500;}
.task-title.done{text-decoration:line-through;color:var(--muted);}
.status-badge{font-size:10px;font-weight:700;padding:2px 8px;border-radius:99px;white-space:nowrap;}
.badge-ns{background:rgba(107,111,154,.12);color:var(--muted);}
.badge-st{background:rgba(217,119,6,.12);color:var(--amber);}
.badge-done{background:rgba(22,163,74,.12);color:var(--green);}
.task-date{font-size:10px;color:var(--muted);white-space:nowrap;font-weight:500;}

/* edit phase */
.edit-row{padding:14px 17px;display:flex;gap:8px;flex-wrap:wrap;border-bottom:1px solid var(--border);background:var(--surface2);}
.edit-fi{flex:1;min-width:110px;padding:8px 12px;background:var(--surface);border:1.5px solid var(--brand);border-radius:var(--rs);color:var(--text);font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;font-weight:500;outline:none;}
.btn-save{padding:8px 14px;border-radius:var(--rs);border:none;background:var(--green);color:#fff;cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:700;display:flex;align-items:center;gap:5px;}
.btn-cancel{padding:8px 12px;border-radius:var(--rs);border:1.5px solid var(--border);background:transparent;color:var(--muted);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:500;}

/* history */
.hist-card{background:var(--card);border:1.5px solid var(--border);border-radius:var(--r);overflow:hidden;margin-bottom:12px;}
.hist-head{padding:12px 16px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);}
.hist-phase{font-size:14px;font-weight:700;color:var(--text);}
.hist-badge{font-size:11px;font-weight:700;background:rgba(79,110,247,.1);color:var(--brand);padding:2px 9px;border-radius:99px;}
.hist-items{padding:10px 16px;display:flex;flex-direction:column;gap:6px;}
.hist-item{display:flex;align-items:center;gap:8px;font-size:12px;font-weight:500;}
.h-dot{width:7px;height:7px;border-radius:50%;flex-shrink:0;}
.dot-g{background:var(--green);}
.dot-a{background:var(--amber);}
.dot-b{background:var(--sky);}

/* empty */
.empty-state{text-align:center;padding:50px 20px;color:var(--muted);}
.empty-state h3{font-size:18px;font-weight:700;color:var(--text);margin:12px 0 6px;}

/* modal */
.modal-overlay{position:fixed;top:0;left:0;right:0;bottom:0;background:rgba(0,0,0,0.5);display:flex;align-items:center;justify-content:center;z-index:1000;}
.modal{background:var(--surface);border-radius:20px;width:90%;max-width:450px;padding:24px;}
.modal h3{font-size:18px;margin-bottom:16px;}
.modal-actions{display:flex;gap:12px;justify-content:flex-end;margin-top:20px;}

@keyframes fadeUp{from{opacity:0;transform:translateY(7px)}to{opacity:1;transform:translateY(0)}}
@keyframes spin{to{transform:rotate(360deg)}}
.spin{animation:spin 1s linear infinite;}
.or-divider{display:flex;align-items:center;gap:10px;width:100%;margin:14px 0;color:var(--muted);font-size:11px;font-weight:700;text-transform:uppercase;}
.or-divider::before,.or-divider::after{content:"";flex:1;height:1px;background:var(--border);}
.btn-ai{width:100%;padding:14px;border-radius:var(--r);border:1.5px solid var(--brand);background:rgba(79,110,247,.07);color:var(--brand);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:15px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:8px;transition:all .2s;}
.btn-ai:hover{background:rgba(79,110,247,.13);}
.btn-ai:disabled{opacity:.6;cursor:not-allowed;}
.btn-ai-sm{padding:8px 13px;border-radius:var(--rs);border:1.5px solid var(--brand);background:rgba(79,110,247,.07);color:var(--brand);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:12px;font-weight:700;display:inline-flex;align-items:center;gap:6px;transition:all .2s;}
.btn-ai-sm:hover{background:rgba(79,110,247,.13);}
.btn-ai-sm:disabled{opacity:.6;cursor:not-allowed;}
.ai-error{display:flex;align-items:flex-start;gap:7px;background:rgba(220,38,38,.08);border:1px solid rgba(220,38,38,.25);color:var(--red);border-radius:var(--rs);padding:10px 12px;font-size:12px;font-weight:600;margin-top:10px;text-align:left;}
.ai-hint{font-size:11px;color:var(--muted);margin-top:8px;text-align:center;}
.ai-hint button{background:none;border:none;color:var(--brand);font-weight:700;cursor:pointer;font-size:11px;padding:0;text-decoration:underline;}
.settings-btn{display:flex;align-items:center;gap:9px;padding:9px 10px;border-radius:var(--rs);border:none;background:transparent;color:var(--muted);cursor:pointer;font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;font-weight:500;width:100%;text-align:left;}
.settings-btn:hover{background:var(--surface2);color:var(--text);}
.key-input-row{display:flex;align-items:center;gap:8px;width:100%;padding:12px 14px;background:var(--surface);border:2px solid var(--border);border-radius:var(--r);margin-bottom:6px;}
.key-input-row input{flex:1;border:none;outline:none;background:transparent;font-family:'Plus Jakarta Sans',sans-serif;font-size:13px;color:var(--text);}
.modal-note{font-size:12px;color:var(--muted);margin-bottom:14px;line-height:1.5;}
.fade{animation:fadeUp .22s ease forwards;}

@media(max-width:680px){
  .sidebar{width:60px;}
  .sb-brand h1,.sb-goals-list,.sb-prog .sb-prog-lbl,.sb-prog .pbar-pct,.nav-btn span{display:none;}
  .content{padding:14px;}
  .topbar{padding:14px 14px 0;}
  .stat-grid{grid-template-columns:repeat(2,1fr);}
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
      {task.dueDate && <span className="task-date">📅 {task.dueDate}</span>}
      <div className="item-actions">
        <button className="item-btn del" onClick={() => fns.deleteTask(phaseId, task.id)}><Trash2 size={12} /></button>
      </div>
    </div>
  );
}

function PhaseCard({ phase, fns, dragHandleProps }) {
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
      <div className="phase-card fade">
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
            <div style={{ flex: 1, minWidth: 0 }} onClick={() => setOpen(o => !o)}>
              <div className="ph-title">{phase.title}</div>
              {(phase.duration || phase.startDate) && (
                <div className="ph-dur">
                  {phase.duration && `⏱ ${phase.duration}`}
                  {phase.startDate && ` · ${phase.startDate}${phase.endDate ? " → " + phase.endDate : ""}`}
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
              <button className={`tab-btn ${tab === "topics" ? "active" : ""}`} onClick={() => setTab("topics")}>📚 Topics</button>
              <button className={`tab-btn ${tab === "projects" ? "active" : ""}`} onClick={() => setTab("projects")}>🎯 Projects</button>
              <button className={`tab-btn ${tab === "tasks" ? "active" : ""}`} onClick={() => setTab("tasks")}>✅ Tasks</button>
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
      <div className="gs-icon"><GraduationCap size={36} /></div>
      <div className="gs-title">What are you going to study?</div>
      <div className="gs-sub">Type a topic and let AI build the roadmap, or create it manually</div>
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
  const [msg, emoji] = motivate(overall, totalItems);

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
          <div className="goal-icon"><Flag size={22} /></div>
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

      <div className="stat-grid">
        <div className="stat-card"><div className="stat-icon si1"><Layers size={18} /></div><div><div className="stat-val">{phases.length}</div><div className="stat-lbl">Phases</div></div></div>
        <div className="stat-card"><div className="stat-icon si2"><BookOpen size={18} /></div><div><div className="stat-val">{tT}</div><div className="stat-lbl">Topics</div></div></div>
        <div className="stat-card"><div className="stat-icon si3"><Target size={18} /></div><div><div className="stat-val">{tP}</div><div className="stat-lbl">Projects</div></div></div>
        <div className="stat-card"><div className="stat-icon si4"><ListTodo size={18} /></div><div><div className="stat-val">{tTasks}</div><div className="stat-lbl">Tasks</div></div></div>
      </div>

      <div className="banner">
        <span className="banner-emoji">{emoji}</span>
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
            <PhaseCard key={ph.id} phase={ph} fns={{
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
                  <div className="sb-goal-icon"><Flag size={14} /></div>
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
              {backendUp ? <Wifi size={13} /> : <WifiOff size={13} />} AI backend {backendUp ? "connected" : "unreachable"}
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