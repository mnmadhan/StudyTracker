// src/storage.js
// Async key-value storage. On Android/iOS this uses Capacitor Preferences
// (native, survives WebView cache clears); on the web it falls back to
// localStorage automatically.
import { Preferences } from "@capacitor/preferences";

export async function getJSON(key) {
  try {
    const { value } = await Preferences.get({ key });
    return value ? JSON.parse(value) : null;
  } catch {
    return null;
  }
}

export async function setJSON(key, value) {
  try {
    await Preferences.set({ key, value: JSON.stringify(value) });
  } catch { /* storage full / unavailable: cloud copy is the source of truth */ }
}

export async function remove(key) {
  try { await Preferences.remove({ key }); } catch { /* ignore */ }
}

// Data written by the pre-accounts version of the app (plain localStorage).
export function readLegacyData() {
  try {
    const d = JSON.parse(localStorage.getItem("study_planner_v4") || "null");
    return d && Array.isArray(d.goals) && d.goals.length ? d : null;
  } catch {
    return null;
  }
}
export function clearLegacyData() {
  try { localStorage.removeItem("study_planner_v4"); } catch { /* ignore */ }
}
