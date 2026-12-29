// MaintForge 2026.12.29-R2 | Equipment status board, safe closeout and print parity
import { useState, useReducer, useEffect, useRef } from "react";
import { supabase } from "./supabase";
import React from "react";

const fontLink = document.createElement("link");
fontLink.rel = "stylesheet";
fontLink.href = "https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&family=JetBrains+Mono:wght@400;500&display=swap";
document.head.appendChild(fontLink);

const LIGHT_THEME = {
  bg:       "#f4f5f7",
  surface:  "#ffffff",
  card:     "#ffffff",
  border:   "#e1e4e8",
  borderHi: "#c1c7d0",
  accent:   "#0052cc",
  accentLt: "#e8f0fe",
  red:      "#c0392b",
  redLt:    "#fdf3f2",
  green:    "#1a7f4b",
  greenLt:  "#edfaf3",
  amber:    "#b45309",
  amberLt:  "#fffbeb",
  gray:     "#6b7280",
  grayLt:   "#f9fafb",
  text:     "#111827",
  subtext:  "#4b5563",
  muted:    "#9ca3af",
  sans:     "'Inter', sans-serif",
  mono:     "'JetBrains Mono', monospace",
  shadow:   "0 1px 3px rgba(0,0,0,0.08), 0 1px 2px rgba(0,0,0,0.04)",
  shadowMd: "0 4px 6px rgba(0,0,0,0.06), 0 2px 4px rgba(0,0,0,0.04)",
};

const DARK_THEME = {
  ...LIGHT_THEME,
  bg:       "#0b1120",
  surface:  "#111827",
  card:     "#182235",
  border:   "#334155",
  borderHi: "#64748b",
  accent:   "#60a5fa",
  accentLt: "#172554",
  red:      "#fca5a5",
  redLt:    "#3b1f25",
  green:    "#86efac",
  greenLt:  "#123524",
  amber:    "#fcd34d",
  amberLt:  "#3b2f12",
  gray:     "#cbd5e1",
  grayLt:   "#1e293b",
  text:     "#f8fafc",
  subtext:  "#e2e8f0",
  muted:    "#cbd5e1",
  shadow:   "0 1px 3px rgba(0,0,0,0.55), 0 1px 2px rgba(0,0,0,0.45)",
  shadowMd: "0 8px 20px rgba(0,0,0,0.50), 0 2px 6px rgba(0,0,0,0.45)",
};

const T = { ...LIGHT_THEME };

// MaintForge is the default brand until a company uploads its own logo.
const MAINTFORGE_DEFAULT_LOGO = "/favicon.png";


class PageErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }
  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }
  componentDidUpdate(prevProps) {
    if(prevProps.resetKey !== this.props.resetKey && this.state.hasError) {
      this.setState({ hasError: false, error: null });
    }
  }
  render() {
    if(this.state.hasError) {
      const message = this.state.error?.message || "This page could not be opened.";
      return (
        <div style={{ padding: 24 }}>
          <div style={{ maxWidth: 760, margin: "40px auto", background: T.card, border: `1px solid ${T.border}`, borderRadius: 22, padding: 24, boxShadow: T.shadowMd }}>
            <h2 style={{ margin: "0 0 8px", color: T.text }}>Page could not open</h2>
            <p style={{ margin: "0 0 16px", color: T.subtext }}>The app stopped this page from turning into a white screen. Go back to the dashboard and try the page again.</p>
            <div style={{ marginBottom: 16, padding: 12, borderRadius: 12, background: T.grayLt, color: T.muted, fontSize: 12, overflowWrap: "anywhere" }}>{message}</div>
            <button type="button" onClick={this.props.onReset} style={{ border: "none", borderRadius: 12, background: T.accent, color: "white", padding: "10px 14px", fontWeight: 800, cursor: "pointer" }}>Back to Dashboard</button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

function applyThemeMode(mode="light") {
  Object.assign(T, mode === "dark" ? DARK_THEME : LIGHT_THEME);
}

function themedStatusStyle(style={}) {
  try {
    const isDark = T.bg === DARK_THEME.bg;
    if(!isDark) return style;
    return {
      ...style,
      bg: T.grayLt,
      border: T.borderHi,
      color: style.color === "#7f1d1d" ? T.red : style.color === "#065f46" ? T.green : style.color === "#92400e" || style.color === "#78350f" ? T.amber : T.subtext
    };
  } catch(e) { return style; }
}

function getEffectiveThemeMode(theme="light") {
  if(theme === "system") {
    try { return window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light"; } catch(e) { return "light"; }
  }
  return theme === "dark" ? "dark" : "light";
}


const DEFAULT_UNIT_TYPES = [
  "ea", "each", "numerous", "quart", "quarts", "qt", "gallon", "gallons", "gal",
  "liter", "liters", "L", "oz", "fl oz", "pint", "pints", "pt", "case", "box",
  "pack", "pk", "set", "pair", "roll", "tube", "can", "bottle", "bucket",
  "drum", "bag", "lb", "lbs", "ft", "in", "meter", "m"
];

function getUnitOptionsFromState(state={}) {
  const seen = new Set();
  const add = (u) => { const v = String(u||"").trim(); if(v) seen.add(v); };
  DEFAULT_UNIT_TYPES.forEach(add);
  (state.parts||[]).forEach(p=>add(p.unit||p.unitType));
  (state.pmTasks||[]).forEach(t=>(t.parts||[]).forEach(part=>add(part.unit||part.unitType)));
  (state.workOrders||[]).forEach(w=>(w.partsUsed||[]).forEach(part=>add(part.unit||part.unitType)));
  return Array.from(seen).sort((a,b)=>a.localeCompare(b, undefined, { numeric:true, sensitivity:"base" }));
}

const handleUnitSelectChange = (value, currentValue, setValue) => {
  if(value === "__new_unit__") {
    const custom = prompt("Enter new unit type:", currentValue && currentValue !== "__new_unit__" ? currentValue : "");
    if(custom && custom.trim()) setValue(custom.trim());
    return;
  }
  setValue(value);
};

const WORK_ORDER_STATUS_OPTIONS = ["Open", "Pending Diagnosis", "Pending Parts", "Pending Repair", "In Progress", "Ready for Final Inspection", "Completed"];

const DEFAULT_PART_CATEGORIES = [
  "Spark Plug", "Belt", "Blade", "Filter", "Oil Filter", "Water Separator", "Fuel Filter",
  "Air Filter", "Hydraulic Filter", "Cabin Filter", "Battery", "Tire", "Tube", "Bearing",
  "Seal", "Gasket", "Hose", "Fitting", "Bulb", "Fuse", "Relay", "Switch", "Sensor",
  "Brake Pad", "Brake Shoe", "Cable", "Chain", "Sprocket", "Oil", "Hydraulic Oil",
  "Grease", "Coolant", "Urea/DEF", "Paint", "Hardware", "Other"
];

function getPartCategoryOptions(state={}) {
  const seen = new Set();
  const add = (c) => { const v = String(c||"").trim(); if(v) seen.add(v); };
  DEFAULT_PART_CATEGORIES.forEach(add);
  (state.parts||[]).forEach(p=>add(p.category));
  (state.pmTasks||[]).forEach(t=>(t.parts||[]).forEach(part=>add(part.category)));
  (state.workOrders||[]).forEach(w=>(w.partsUsed||[]).forEach(part=>add(part.category)));
  return Array.from(seen).sort((a,b)=>a.localeCompare(b, undefined, { numeric:true, sensitivity:"base" }));
}

function getEquipmentModelOptions(equipment=[]) {
  const seen = new Set();
  (equipment||[]).forEach(e=>{
    const model = `${e.make||""} ${e.model||""}`.replace(/\s+/g," ").trim() || String(e.model||"").trim();
    if(model) seen.add(model);
  });
  return Array.from(seen).sort((a,b)=>a.localeCompare(b, undefined, { numeric:true, sensitivity:"base" }));
}

function getPartStockStatus(part={}) {
  const qty = +(part.qty||0);
  const min = +(part.minQty||0);
  if(qty <= 0) return "Out of Stock";
  if(part.lowStockAlert !== false && qty <= min) return "Low Stock";
  return "In Stock";
}


const CONVAULT_2000_CALIBRATION = [
  { inches:0, gallons:0 }, { inches:0.125, gallons:5 }, { inches:0.25, gallons:11 }, { inches:0.375, gallons:16 }, { inches:0.5, gallons:22 }, { inches:0.625, gallons:27 }, { inches:0.75, gallons:33 }, { inches:0.875, gallons:38 },
  { inches:1, gallons:44 }, { inches:2, gallons:88 }, { inches:3, gallons:131 }, { inches:4, gallons:175 }, { inches:5, gallons:219 }, { inches:6, gallons:263 }, { inches:7, gallons:306 }, { inches:8, gallons:350 }, { inches:9, gallons:394 }, { inches:10, gallons:438 },
  { inches:11, gallons:481 }, { inches:12, gallons:525 }, { inches:13, gallons:569 }, { inches:14, gallons:613 }, { inches:15, gallons:656 }, { inches:16, gallons:700 }, { inches:17, gallons:744 }, { inches:18, gallons:788 }, { inches:19, gallons:832 }, { inches:20, gallons:875 },
  { inches:21, gallons:919 }, { inches:22, gallons:963 }, { inches:23, gallons:1007 }, { inches:24, gallons:1050 }, { inches:25, gallons:1094 }, { inches:26, gallons:1138 }, { inches:27, gallons:1182 }, { inches:28, gallons:1225 }, { inches:29, gallons:1269 }, { inches:30, gallons:1313 },
  { inches:31, gallons:1357 }, { inches:32, gallons:1401 }, { inches:33, gallons:1444 }, { inches:34, gallons:1488 }, { inches:35, gallons:1532 }, { inches:36, gallons:1576 }, { inches:37, gallons:1619 }, { inches:38, gallons:1663 }, { inches:39, gallons:1707 }, { inches:40, gallons:1751 },
  { inches:41, gallons:1794 }, { inches:42, gallons:1838 }, { inches:43, gallons:1882 }, { inches:44, gallons:1926 }, { inches:45, gallons:1969 }, { inches:46, gallons:2013 }, { inches:46.75, gallons:2046 }
];

function parseNumber(value, fallback=0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function sanitizeDecimalInput(value) {
  let text = String(value ?? "").replace(/,/g, ".").replace(/[^0-9.]/g, "");
  const firstDot = text.indexOf(".");
  if(firstDot !== -1) text = text.slice(0, firstDot + 1) + text.slice(firstDot + 1).replace(/\./g, "");
  return text;
}

function decimalInputAttrs(extra={}) {
  return { type:"text", inputMode:"decimal", pattern:"[0-9]*[.]?[0-9]*", ...extra };
}

function parseInches(value, fallback=0) {
  if(typeof value === "number") return Number.isFinite(value) ? value : fallback;
  let text = String(value ?? "").trim();
  if(!text) return fallback;
  text = text.replace(/[″"]/g, "").replace(/\s*-\s*/g, " ").replace(/,/g, "").trim();
  const parts = text.split(/\s+/).filter(Boolean);
  let total = 0;
  let used = false;
  for(const part of parts) {
    if(part.includes("/")) {
      const [n,d] = part.split("/").map(Number);
      if(Number.isFinite(n) && Number.isFinite(d) && d !== 0) { total += n / d; used = true; continue; }
      return fallback;
    }
    const n = Number(part);
    if(Number.isFinite(n)) { total += n; used = true; continue; }
    return fallback;
  }
  return used ? total : fallback;
}

function fuelCalibrationRows(container={}) {
  const rows = Array.isArray(container.calibration) ? container.calibration : [];
  return rows.map(r=>({ inches:parseInches(r.inches, NaN), gallons:parseNumber(r.gallons, NaN) }))
    .filter(r=>Number.isFinite(r.inches) && Number.isFinite(r.gallons))
    .sort((a,b)=>a.inches-b.inches);
}

function calculateFuelGallons(container={}, inchesInput=0) {
  const inches = parseInches(inchesInput, 0);
  const rows = fuelCalibrationRows(container);
  if(rows.length) {
    if(inches <= rows[0].inches) return Math.max(0, rows[0].gallons);
    for(let i=1;i<rows.length;i++) {
      const prev = rows[i-1], next = rows[i];
      if(inches <= next.inches) {
        const span = next.inches - prev.inches;
        if(!span) return next.gallons;
        const ratio = (inches - prev.inches) / span;
        return Math.max(0, prev.gallons + ratio * (next.gallons - prev.gallons));
      }
    }
    return Math.max(0, rows[rows.length-1].gallons);
  }
  const gpi = parseNumber(container.gallonsPerInch, 0);
  const capacity = parseNumber(container.capacity, 0);
  const calc = gpi > 0 ? inches * gpi : (capacity && container.maxHeight ? (inches / parseNumber(container.maxHeight, 1)) * capacity : 0);
  return Math.max(0, capacity ? Math.min(calc, capacity) : calc);
}

function latestFuelReading(state={}, containerId) {
  return (state.fuelReadings || [])
    .filter(r=>r.containerId===containerId && (r.kind||"reading")==="reading")
    .sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")) || String(b.id||"").localeCompare(String(a.id||"")))[0] || null;
}

function fuelPercent(container={}, gallons=0) {
  const cap = parseNumber(container.capacity, 0);
  return cap > 0 ? Math.max(0, Math.min(100, (parseNumber(gallons,0) / cap) * 100)) : 0;
}

function fuelPeriodStart(period="month") {
  const d = new Date();
  const y = d.getFullYear();
  const m = d.getMonth();
  if(period==="quarter") return new Date(y, Math.floor(m/3)*3, 1).toISOString().split("T")[0];
  if(period==="year") return new Date(y, 0, 1).toISOString().split("T")[0];
  if(period==="fy") {
    const fyYear = m >= 9 ? y : y-1;
    return new Date(fyYear, 9, 1).toISOString().split("T")[0];
  }
  return new Date(y, m, 1).toISOString().split("T")[0];
}

function fuelEventsFor(state={}, containerId, period="month") {
  const start = fuelPeriodStart(period);
  return (state.fuelReadings || [])
    .filter(r=>r.containerId===containerId && String(r.date||"") >= start)
    .sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")) || String(a.id||"").localeCompare(String(b.id||"")));
}

function fuelReadingHistory(state={}, containerId) {
  return (state.fuelReadings || [])
    .filter(r=>r.containerId===containerId && (r.kind||"reading")==="reading")
    .sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")) || String(a.id||"").localeCompare(String(b.id||"")));
}

function fuelConsumedForPeriod(state={}, containerId, period="month") {
  const start = fuelPeriodStart(period);
  const all = fuelReadingHistory(state, containerId);
  let prev = all.filter(r=>String(r.date||"") < start).slice(-1)[0] || null;
  let used = 0;
  all.filter(r=>String(r.date||"") >= start).forEach(r=>{
    if(prev) {
      const drop = parseNumber(prev.gallons,0) - parseNumber(r.gallons,0);
      if(drop > 0) used += drop;
    }
    prev = r;
  });
  return Math.max(0, used);
}

function fuelRefilledForPeriod(state={}, containerId, period="month") {
  return fuelEventsFor(state, containerId, period)
    .filter(r=>(r.kind||"reading")==="refill")
    .reduce((sum,r)=>sum+parseNumber(r.gallonsAdded,0),0);
}


const INIT = {
  notifications: [],
  technicians: [],
  categories: ["Mowers","Vehicles","Tractors","Irrigation","Tools","Trailers"],
  usageLogs: [],
  workOrders: [],
  workOrderRequests: [],
  equipment: [],
  preventiveMaintenance: [],
  parts: [],
  lubricants: [],
  pmSchedules: [],
  pmTasks: [],
  inspectionTasks: [],
  inspectionSchedules: [],
  inventoryItems: [],
  fuelContainers: [],
  fuelReadings: [],
  profile: null,
  settings: null,
  woSettings: null,
  setupComplete: false,
  organization: null,
  locations: [],
  activeLocationId: "__all",
  userRole: "owner",
  userInvites: [],
  areas: [],
  organizationUsers: [],
};

const ROLE_OPTIONS = [
  { value:"organization_admin", label:"Account Owner", summary:"Full control of the organization, settings, users, facilities, work orders, reports, inventory, PM, and inspections." },
  { value:"facility_admin", label:"Account Owner", summary:"Manage assigned facilities, equipment, work orders, PM, inspections, inventory, reports, and facility settings." },
  { value:"supervisor", label:"Supervisor / Lead Mechanic", summary:"Create, assign, edit, and close work orders. Manage PM/inspection execution for assigned facilities." },
  { value:"mechanic", label:"Mechanic / Technician", summary:"Work assigned jobs, add labor/parts/notes/photos, and complete service or inspection tasks." },
  { value:"viewer", label:"Viewer / Read Only", summary:"View records and reports only. No edits, deletes, settings, or user management." },
];

function normalizeEmail(value="") {
  return String(value || "").trim().toLowerCase();
}

function roleLabel(value="") {
  return ROLE_OPTIONS.find(r => r.value === value || r.label === value)?.label || value || "Viewer / Read Only";
}

function normalizeRole(value="") {
  const raw = String(value || "").trim().toLowerCase().replace(/\s+/g,"_");
  if(["owner","organization_owner","administrator","admin","organization_manager","organization_administrator"].includes(raw)) return "organization_admin";
  if(["facility_administrator","facility_manager","facility_admin"].includes(raw)) return "facility_admin";
  if(["lead_mechanic","supervisor"].includes(raw)) return "supervisor";
  if(["technician","mechanic"].includes(raw)) return "mechanic";
  if(["read_only","readonly","viewer"].includes(raw)) return "viewer";
  return ROLE_OPTIONS.some(r => r.value === raw) ? raw : "viewer";
}

function currentUserIsOrganizationOwner(state={}, currentUser=null) {
  if(!currentUser?.id && !currentUser?.email) return false;
  const currentEmail = normalizeEmail(currentUser?.email);
  const ownerId = String(state.ownerUserId || state.organizationOwnerId || "");
  const ownerEmail = normalizeEmail(state.ownerEmail || state.organizationOwnerEmail || "");
  if(ownerId && currentUser?.id && ownerId === currentUser.id) return true;
  if(ownerEmail && currentEmail && ownerEmail === currentEmail) return true;
  return !ownerId && !ownerEmail;
}

function isOrganizationAdminRole(role="") {
  return normalizeRole(role) === "organization_admin";
}

function invitedUserLocationIdsFrom(value={}) {
  return Array.from(new Set([
    ...(Array.isArray(value?.facilityIds) ? value.facilityIds : []),
    ...(Array.isArray(value?.userLocationIds) ? value.userLocationIds : []),
    value?.facilityId,
    value?.locationId,
    value?.activeLocationId && value.activeLocationId !== "__all" ? value.activeLocationId : "",
  ].filter(Boolean).map(String)));
}

function normalizeOrgUsers(state={}, currentUser=null) {
  const users = Array.isArray(state.organizationUsers) ? state.organizationUsers : [];
  const byKey = new Map();
  users.forEach(u => {
    const email = normalizeEmail(u.email);
    const username = normalizeUsername(u.username || u.login || "");
    const key = email || (username ? `username:${username}` : "");
    if(!key) return;
    byKey.set(key, {
      ...u,
      email,
      username,
      name:u.name || u.displayName || username || email,
      role:normalizeRole(u.role || u.userRole),
      facilityIds:Array.isArray(u.facilityIds) ? u.facilityIds : (u.locationId ? [u.locationId] : []),
      status:u.status || "Active",
      active:u.active !== false,
    });
  });
  const currentEmail = normalizeEmail(currentUser?.email);
  const currentUsername = normalizeUsername(currentUser?.username || currentUser?.user_metadata?.username || "");
  if(currentEmail || currentUsername) {
    const key = currentEmail || `username:${currentUsername}`;
    const existing = byKey.get(key) || {};
    const isOwner = currentUserIsOrganizationOwner(state, currentUser);
    byKey.set(key, {
      ...existing,
      id:existing.id || currentUser?.id || `USER-${Date.now()}`,
      userId:currentUser?.id || existing.userId || "",
      email:currentEmail,
      username:existing.username || currentUsername,
      name:existing.name || currentUser?.user_metadata?.name || currentUsername || currentEmail,
      role:normalizeRole(existing.role || (isOwner ? "organization_admin" : "viewer")),
      facilityIds:Array.isArray(existing.facilityIds) ? existing.facilityIds : (existing.locationId ? [existing.locationId] : []),
      status:existing.status || "Active",
      active:existing.active !== false,
      isCurrentUser:true,
    });
  }
  return Array.from(byKey.values()).sort((a,b)=>{
    const rank = { organization_admin:0, facility_admin:1, supervisor:2, mechanic:3, viewer:4 };
    return (rank[a.role]??9) - (rank[b.role]??9) || String(a.email || a.username).localeCompare(String(b.email || b.username));
  });
}

function normalizeUsername(value="") {
  return String(value || "").trim().toLowerCase().replace(/\s+/g,"_");
}

function emailForUsername(username="") {
  const clean = normalizeUsername(username);
  return clean ? `${clean}@maintforge.local` : "";
}

function makeSalt() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16))).map(b=>b.toString(16).padStart(2,"0")).join("");
}

async function sha256Text(value="") {
  const enc = new TextEncoder().encode(String(value || ""));
  const buf = await crypto.subtle.digest("SHA-256", enc);
  return Array.from(new Uint8Array(buf)).map(b=>b.toString(16).padStart(2,"0")).join("");
}

async function hashMaintForgePassword(password="", salt="") {
  return await sha256Text(`${salt}:${password}`);
}

async function passwordMatchesMaintForgeUser(user={}, password="") {
  if(!user || user.active === false || String(user.status||"Active").toLowerCase()==="disabled") return false;
  if(user.passwordHash && user.passwordSalt) {
    return await hashMaintForgePassword(password, user.passwordSalt) === user.passwordHash;
  }
  return false;
}

async function buildMaintForgeAppUser({ username="", password="", name="", role="mechanic", facilityIds=[] }={}) {
  const cleanUsername = normalizeUsername(username);
  const salt = makeSalt();
  const passwordHash = await hashMaintForgePassword(password, salt);
  const email = emailForUsername(cleanUsername);
  return {
    id:`APPUSER-${Date.now()}-${Math.random().toString(36).slice(2,7)}`,
    userId:`APPUSER-${cleanUsername}`,
    email,
    username:cleanUsername,
    name:name || cleanUsername,
    role:normalizeRole(role),
    facilityIds:Array.isArray(facilityIds) ? facilityIds : [],
    locationId:Array.isArray(facilityIds) ? facilityIds[0] || "" : "",
    status:"Active",
    active:true,
    appLogin:true,
    passwordSalt:salt,
    passwordHash,
    createdAt:new Date().toISOString(),
  };
}

async function findMaintForgeUsernameLogin(username="", password="") {
  const cleanUsername = normalizeUsername(username);
  if(!cleanUsername || !password) return { ok:false, error:"Enter a username and password." };
  try {
    const rpc = await supabase.rpc("maintforge_username_login", { login_username:cleanUsername, login_password:password });
    if(!rpc.error && rpc.data) {
      const payload = Array.isArray(rpc.data) ? rpc.data[0] : rpc.data;
      const ownerUserId = payload.owner_user_id || payload.ownerUserId || payload.user_id || "";
      const ownerState = payload.organization_state || payload.owner_state || payload.data || null;
      const appUser = payload.app_user || payload.user || null;
      if(ownerUserId && ownerState && appUser) return { ok:true, ownerUserId, ownerState, appUser, source:"rpc" };
    }
  } catch(e) {}
  try {
    const { data, error } = await supabase.from("user_state").select("user_id,data").limit(1000);
    if(error) return { ok:false, error:error.message || "Username login lookup failed." };
    for(const row of (data || [])) {
      const ownerState = normalizeLoadedUserState(row.data || {}, row.user_id || "");
      const users = Array.isArray(ownerState.organizationUsers) ? ownerState.organizationUsers : [];
      for(const u of users) {
        if(normalizeUsername(u.username || "") !== cleanUsername) continue;
        const passOk = await passwordMatchesMaintForgeUser(u, password);
        if(!passOk) return { ok:false, error:"Invalid username or password." };
        if(!(u.facilityIds||[]).length && !isOrganizationAdminRole(u.role)) return { ok:false, error:"Your account is not assigned to an active facility. Contact your administrator." };
        return { ok:true, ownerUserId:row.user_id, ownerState, appUser:u, source:"user_state_scan" };
      }
    }
    return { ok:false, error:"Invalid username or password." };
  } catch(e) {
    return { ok:false, error:e?.message || "Username login failed." };
  }
}


function ensureCurrentOrganizationAdmin(state={}, currentUser=null) {
  const currentEmail = normalizeEmail(currentUser?.email);
  if(!currentEmail) return state;
  const existingOwnerId = state.ownerUserId || state.organizationOwnerId || "";
  const isOwner = currentUserIsOrganizationOwner(state, currentUser) || (!existingOwnerId && !state.ownerEmail && !state.organizationOwnerEmail);
  const ownerId = existingOwnerId || (isOwner ? currentUser?.id : "") || "";
  const base = {
    ...state,
    ownerUserId:ownerId,
    ownerEmail:state.ownerEmail || state.organizationOwnerEmail || (isOwner ? currentEmail : ""),
    organizationOwnerId:state.organizationOwnerId || ownerId,
    organizationOwnerEmail:state.organizationOwnerEmail || state.ownerEmail || (isOwner ? currentEmail : ""),
  };
  const users = normalizeOrgUsers(base, currentUser);
  const me = users.find(u => normalizeEmail(u.email) === currentEmail);
  const role = normalizeRole(me?.role || (currentUserIsOrganizationOwner(base, currentUser) ? "organization_admin" : "viewer"));
  const facilityIds = invitedUserLocationIdsFrom(me);
  const firstLocation = facilityIds[0] || "";
  const baseActive = String(base.activeLocationId || "__all");
  const activeLocationId = isOrganizationAdminRole(role)
    ? (baseActive || "__all")
    : ((baseActive && baseActive !== "__all" && facilityIds.includes(baseActive)) ? baseActive : (firstLocation || "__all"));
  return {
    ...base,
    currentUser:{ id:currentUser?.id || "", email:currentEmail },
    userRole:role,
    userLocationIds:facilityIds,
    activeLocationId,
    organizationUsers:users,
  };
}

function applyInviteToOrganizationState(ownerState={}, invite={}, currentUser=null) {
  const email = normalizeEmail(currentUser?.email || invite?.email);
  if(!email || !invite?.token) return ownerState;
  const role = normalizeRole(invite.role || "viewer");
  const facilityIds = invitedUserLocationIdsFrom(invite);
  const invitedUser = {
    id:currentUser?.id || `USER-${Date.now()}`,
    userId:currentUser?.id || "",
    email,
    name:invite.name || currentUser?.user_metadata?.name || email,
    role,
    facilityIds,
    locationId:facilityIds[0] || "",
    status:"Active",
    invitedBy:ownerState.ownerUserId || invite.ownerUserId || "",
    inviteToken:invite.token,
    acceptedAt:new Date().toISOString(),
  };
  const nextInvites = (ownerState.userInvites || []).map(inv =>
    inv.token === invite.token || normalizeEmail(inv.email) === email
      ? { ...inv, status:"Accepted", acceptedAt:new Date().toISOString(), acceptedBy:email }
      : inv
  );
  const nextUsers = normalizeOrgUsers(ownerState).filter(u => normalizeEmail(u.email) !== email);
  const activeLocationId = isOrganizationAdminRole(role) ? (ownerState.activeLocationId || "__all") : (facilityIds[0] || "__all");
  return ensureCurrentOrganizationAdmin({ ...ownerState, userInvites:nextInvites, organizationUsers:[invitedUser, ...nextUsers], activeLocationId }, currentUser);
}

function findMatchingInviteInState(orgState={}, inviteInfo={}, currentUser=null) {
  const token = String(inviteInfo?.token || "");
  const email = normalizeEmail(inviteInfo?.email || currentUser?.email || "");
  if(!token) return null;
  return (orgState.userInvites || []).find(inv =>
    String(inv.token || "") === token && (!email || normalizeEmail(inv.email) === email)
  ) || null;
}

function blankUserState(ownerUserId="") {
  return {
    ...INIT,
    notifications: [],
    technicians: [],
    usageLogs: [],
    workOrders: [],
    workOrderRequests: [],
    equipment: [],
    preventiveMaintenance: [],
    parts: [],
    lubricants: [],
    pmSchedules: [],
    pmTasks: [],
    inspectionTasks: [],
    inspectionSchedules: [],
    inventoryItems: [],
    fuelContainers: [],
    fuelReadings: [],
    profile: null,
    settings: null,
    woSettings: null,
    setupComplete: false,
    organization: { id:`ORG-${ownerUserId || Date.now()}`, name:"" },
    locations: [],
    activeLocationId: "__all",
    userRole: "organization_admin",
    userInvites: [],
    organizationUsers: [],
    areas: [],
    ownerUserId: ownerUserId || "",
  };
}

// Repair legacy bulk assignments without deleting or moving any saved schedule.
// Deterministic IDs keep the repair stable until the next confirmed cloud save.
function repairPMScheduleIds(state={}) {
  const rows=state.pmSchedules||[];
  const reserved=new Set(rows.map(row=>String(row.id??"")));
  const seen=new Set();
  const changes=new Map();
  const pmSchedules=rows.map((row,index)=>{
    const oldId=String(row.id??"");
    let id=oldId;
    if(!id || seen.has(id)) {
      const base=`${oldId||"SCH"}~PMR-${index+1}`;
      id=base;
      let suffix=1;
      while(reserved.has(id)||seen.has(id)) id=`${base}-${suffix++}`;
      reserved.add(id);
      if(!changes.has(oldId)) changes.set(oldId,[]);
      changes.get(oldId).push({...row,id});
    }
    seen.add(id);
    return id===oldId ? row : {...row,id};
  });
  if(!changes.size) return state;
  // Shared legacy IDs are ambiguous. Resolve links only when equipment/task
  // identifies exactly one row; otherwise retain the original link and history.
  const resolve=(id,record)=>{
    if(id==null || !changes.has(String(id))) return id;
    const candidates=pmSchedules.filter(row=>String(row.id)===String(id)||changes.get(String(id)).some(changed=>changed.id===row.id));
    const equipmentId=record.equipmentId??record.equipment;
    const taskId=record.pmTaskId??record.taskId;
    const matches=candidates.filter(row=>equipmentId!=null && String(row.equipmentId)===String(equipmentId) && (taskId==null||String(row.taskId)===String(taskId)));
    return matches.length===1 ? matches[0].id : id;
  };
  const repairLinks=record=>({...record,
    ...(record.scheduleId!=null?{scheduleId:resolve(record.scheduleId,record)}:{}),
    ...(Array.isArray(record.pmScheduleIds)?{pmScheduleIds:record.pmScheduleIds.map(id=>resolve(id,record))}:{})
  });
  return {...state,pmSchedules,
    workOrders:(state.workOrders||[]).map(repairLinks),
    preventiveMaintenance:(state.preventiveMaintenance||[]).map(repairLinks)
  };
}

function pmAssignmentKey(row={}) {
  const taskKey=row.taskId!=null && row.taskId!==""
    ? ["task",String(row.taskId)]
    : ["legacy",String(row.task||""),String(row.id??"")];
  return JSON.stringify([String(row.equipmentId??""),taskKey]);
}

function fluidQuantityGallons(quantity,unit="gal") {
  const value=Number(quantity);
  const factors={flOz:1/128,pt:1/8,mL:1/3785.411784,gal:1,qt:0.25,L:1/3.785411784,drum:55,pail:5};
  return Number.isFinite(value)&&value>=0&&factors[unit]!=null ? value*factors[unit] : NaN;
}
function fluidPurchaseCostPerGallon(fluid={}) {
  const gallons=fluidQuantityGallons(fluid.containerQty,fluid.containerUnit||"gal");
  const price=Number(fluid.totalPrice||0);
  return gallons>0&&Number.isFinite(price)&&price>=0 ? price/gallons : 0;
}
function priceWorkOrderFluid(line={},fluids=[]) {
  const fluid=fluids.find(item=>String(item.id)===String(line.lubricantId));
  if(!fluid)return line;
  const gallons=fluidQuantityGallons(line.qty,line.unit);
  const fluidCost=Number.isFinite(gallons)?gallons*fluidPurchaseCostPerGallon(fluid):0;
  return {...line,gallons,fluidCost,unitCost:Number(line.qty)>0?fluidCost/Number(line.qty):0};
}

function partTextKey(value) {
  return String(value??"").trim().replace(/\s+/g," ").toLowerCase();
}
function partUnitKey(part={}) { return partTextKey(part.unit||part.unitType||"ea"); }
function samePartIdentity(a={},b={}) {
  return partTextKey(a.name)===partTextKey(b.name) && partTextKey(a.partNumber)===partTextKey(b.partNumber) && partUnitKey(a)===partUnitKey(b);
}

// A new name is a new identity: never carry an old inventory number or receipt into it.
function changeWorkOrderPartName(line={},name="") {
  if(partTextKey(line.name)===partTextKey(name)) return {...line,name,partSearch:name};
  return {...line,name,partSearch:name,partId:undefined,inventoryPartId:undefined,partNumber:"",availableQty:undefined,receivedQty:"",totalPurchaseCost:"",receiptApplied:false};
}

function resolveInventoryPart(parts=[],line={}) {
  const name=partTextKey(line.name), number=partTextKey(line.partNumber);
  const compatible=part=>partUnitKey(part)===partUnitKey(line);
  if(line.partId!=null && line.partId!=="") {
    const linked=parts.filter(part=>String(part.id)===String(line.partId));
    if(linked.length!==1) return {error:`The inventory link for "${line.name}" is missing or ambiguous. Select the part from inventory again.`};
    if(name!==partTextKey(linked[0].name) || !compatible(linked[0])) return {error:`"${line.name}" no longer matches its selected inventory part. Select the correct part again.`};
    return {part:linked[0]};
  }
  const matches=parts.filter(part=>partTextKey(part.name)===name && compatible(part) && (!number||partTextKey(part.partNumber)===number));
  if(matches.length>1) return {error:`Several inventory records match "${line.name}". Select the intended record from inventory, or clean up the duplicates first.`};
  if(matches.length===1) return {part:matches[0]};
  if(number && parts.some(part=>partTextKey(part.partNumber)===number)) return {error:`Part number "${line.partNumber}" belongs to a different inventory name or unit. Correct or clear the number for "${line.name}".`};
  return {part:null};
}

// Plan all part changes before committing anything. Repeated lines share one working inventory.
function planWorkOrderParts(parts=[],lines=[],options={}) {
  if(options.historicalImport) return {partsUsed:lines.map(line=>({...line})),actions:[]};
  let working=[...parts];
  const actions=[],partsUsed=[];
  for(const raw of lines) {
    if(!partTextKey(raw?.name)) continue;
    if(raw.kind==="lubricant") {partsUsed.push({...raw});continue;}
    const line={...raw};
    const found=resolveInventoryPart(working,line);
    if(found.error) return {error:found.error};
    const receivedQty=Number(line.receivedQty||0),qty=Number(line.qty||0),cost=Number(line.unitCost||0);
    if(!Number.isFinite(receivedQty)||receivedQty<0||!Number.isFinite(qty)||qty<0||!Number.isFinite(cost)||cost<0) return {error:`Enter valid quantities and cost for "${line.name}".`};
    let part=found.part;
    if(!part) {
      part={id:genId("PT"),name:String(line.name).trim(),partNumber:String(line.partNumber||"").trim(),qty:receivedQty,unit:line.unit||"ea",unitCost:cost,minQty:1,category:line.category||"",vendor:line.vendor||"",location:line.location||"",modelFit:line.modelFit||"",equipmentId:"",...(options.purchaseMetadata||{})};
      actions.push({type:"ADD_PART",payload:part});
      working=[part,...working];
    } else if(receivedQty>0 && !line.receiptApplied) {
      part={...part,qty:Number(part.qty||0)+receivedQty,unitCost:cost||Number(part.unitCost||0)};
      actions.push({type:"RECEIVE_PART_STOCK",payload:{id:part.id,qty:receivedQty,unitCost:part.unitCost}});
      working=working.map(item=>String(item.id)===String(part.id)?part:item);
    }
    partsUsed.push({...line,name:part.name,partId:part.id,partNumber:part.partNumber||"",unit:part.unit||"ea",unitCost:cost||Number(part.unitCost||0),qty,receivedQty,receiptApplied:!!line.receiptApplied||receivedQty>0,availableQty:Number(part.qty||0)});
  }
  return {partsUsed,actions};
}

// Older bulk-created records could share IDs. Give each row a stable ID and
// resolve historical links by name when there is exactly one possible target.
function repairPartRecordIds(state={}) {
  const parts=state.parts||[];
  const reserved=new Set(parts.map(part=>String(part.id??""))),seen=new Set(),groups=new Map();
  let changed=false;
  const repaired=parts.map((part,index)=>{
    const oldId=String(part.id??"");let id=oldId;
    if(!id||seen.has(id)) {
      const base=`${oldId||"PT"}~PR-${index+1}`;id=base;let suffix=1;
      while(reserved.has(id)||seen.has(id)) id=`${base}-${suffix++}`;
      reserved.add(id);changed=true;
    }
    seen.add(id);const row=id===oldId?part:{...part,id};
    if(!groups.has(oldId))groups.set(oldId,[]);groups.get(oldId).push(row);
    return row;
  });
  if(!changed)return state;
  const remapLine=line=>{
    if(!line||line.kind==="lubricant")return line;
    const resolve=id=>{
      if(id==null)return id;
      const candidates=groups.get(String(id))||[];
      if(candidates.length===1)return candidates[0].id;
      const named=candidates.filter(part=>partTextKey(part.name)===partTextKey(line.name)&&partUnitKey(part)===partUnitKey(line));
      return named.length===1?named[0].id:id;
    };
    return {...line,...(line.partId!=null?{partId:resolve(line.partId)}:{}),...(line.inventoryPartId!=null?{inventoryPartId:resolve(line.inventoryPartId)}:{})};
  };
  const remap=lines=>Array.isArray(lines)?lines.map(remapLine):lines;
  return {...state,parts:repaired,workOrders:(state.workOrders||[]).map(wo=>({...wo,partsUsed:remap(wo.partsUsed),parts:remap(wo.parts)})),pmTasks:(state.pmTasks||[]).map(task=>({...task,parts:remap(task.parts)}))};
}

function getPartCleanupPlan(parts=[]) {
  const byNumber=new Map();
  parts.forEach(part=>{const number=partTextKey(part.partNumber);if(number){if(!byNumber.has(number))byNumber.set(number,[]);byNumber.get(number).push(part);}});
  const conflicts=[],duplicates=[];
  for(const [number,rows] of byNumber) {
    const byName=new Map();
    rows.forEach(part=>{const name=partTextKey(part.name);if(!byName.has(name))byName.set(name,[]);byName.get(name).push(part);});
    if(byName.size>1) conflicts.push({number,rows});
    for(const [name,group] of byName) if(name&&group.length>1) {
      const sameUnits=new Set(group.map(partUnitKey)).size===1;
      const quantities=group.map(part=>Number(part.qty??0));
      const sameQty=quantities.every(q=>Number.isFinite(q)&&q===quantities[0]);
      duplicates.push({key:JSON.stringify([number,name]),number,name,rows:group,sameUnits,defaultQty:sameQty?String(quantities[0]):""});
    }
  }
  return {conflicts,duplicates};
}

function applyPartCleanup(state={},payload={}) {
  const original=state.parts||[];
  if(payload.expectedParts!==JSON.stringify(original))return state;
  const plan=getPartCleanupPlan(original),choices=payload.choices||{};
  const removed=new Set(),replacements=new Map(),redirects=new Map();
  for(const group of plan.duplicates) {
    const choice=choices[group.key]||{};
    // Packaging/units may represent different items; leave these rows for explicit review.
    if(!group.sameUnits)continue;
    const keep=group.rows.find(row=>String(row.id)===String(choice.keepId));
    const raw=String(choice.qty??"").trim(),qty=Number(raw);
    if(!keep||!raw||!Number.isFinite(qty)||qty<0)return state;
    replacements.set(String(keep.id),{...keep,qty});
    group.rows.forEach(row=>{if(row!==keep){removed.add(String(row.id));redirects.set(String(row.id),keep.id);}});
  }
  const clearNumbers=new Set(plan.conflicts.map(group=>group.number));
  const parts=original.filter(part=>!removed.has(String(part.id))).map(part=>{
    const row=replacements.get(String(part.id))||part;
    if(!clearNumbers.has(partTextKey(row.partNumber)))return row;
    return {...row,partNumber:"",number:"",partNo:"",sku:""};
  });
  if(!removed.size&&!clearNumbers.size)return state;
  const remap=id=>redirects.has(String(id))?redirects.get(String(id)):id;
  const remapLines=lines=>Array.isArray(lines)?lines.map(line=>line?.kind==="lubricant"?line:{...line,...(line?.partId!=null?{partId:remap(line.partId)}:{}),...(line?.inventoryPartId!=null?{inventoryPartId:remap(line.inventoryPartId)}:{})}):lines;
  return {...state,parts,
    workOrders:(state.workOrders||[]).map(wo=>({...wo,partsUsed:remapLines(wo.partsUsed),parts:remapLines(wo.parts)})),
    pmTasks:(state.pmTasks||[]).map(task=>({...task,parts:remapLines(task.parts)})),
    partCleanupHistory:[...(state.partCleanupHistory||[]),{date:new Date().toISOString(),originalParts:original,removedIds:[...removed],clearedNumbers:[...clearNumbers],choices}]
  };
}


function normalizeLoadedUserState(data={}, ownerUserId="") {
  if(!data || typeof data !== "object" || Array.isArray(data)) return blankUserState(ownerUserId);
  // Never discard real saved data just because the owner id changed or an invite/test account touched it.
  // Keep the records and attach them to the currently signed-in account during save.
  const merged = { ...blankUserState(ownerUserId), ...data, ownerUserId: ownerUserId || data.ownerUserId || "" };
  return repairPartRecordIds(repairPMScheduleIds(migrateLegacyDataToSingleLocation(autoAssignLegacyDataToDefaultLocation(merged))));
}


function normalizeMaintForgeLocations(state={}) {
  // MaintForge is single-company / single-location. Legacy location/facility fields are
  // read only so older workspaces keep their records; the UI never creates multiple sites.
  const settings = state.settings || {};
  const legacy = (Array.isArray(settings.locations) ? settings.locations : []).find(Boolean)
    || (Array.isArray(state.locations) ? state.locations : []).find(Boolean) || {};
  const locationName = String(settings.location || settings.cityState || legacy.name || legacy.location || "").trim();
  const id = legacy.id || legacy.locationId || legacy.facilityId || "MAIN-LOCATION";
  return [{
    ...legacy,
    id,
    name: locationName || "Main Location",
    address: settings.address || legacy.address || "",
    cityState: settings.cityState || legacy.cityState || legacy.city || "",
    phone: settings.phone || legacy.phone || legacy.contactPhone || "",
    email: settings.email || legacy.email || legacy.contactEmail || "",
    logo: settings.logo || settings.companyLogo || "",
    active:true
  }];
}
function normalizeMaintForgeAreas(state={}, facilityId="") {
  const settings = state.settings || {};
  const locations = normalizeMaintForgeLocations(state);
  const defaultLocationId = locations[0]?.id || "";
  const facilityName = (id="") => locations.find(l => l.id === id || l.name === id)?.name || "";
  const rawAreas = [
    // Settings/form areas must be first so edits made in Settings win over older saved state.
    ...(Array.isArray(settings.areas) ? settings.areas : []),
    ...(Array.isArray(state.areas) ? state.areas : []),
  ];
  const seen = new Set();
  const list = [];
  rawAreas.forEach((area, idx) => {
    const item = typeof area === "string" ? { name:area } : (area || {});
    const name = String(item.name || item.area || item.title || "").trim();
    if(!name) return;
    // Legacy areas used to be global. Give them to the first facility instead of showing them under every facility.
    const facId = item.facilityId || item.locationId || item.facility || defaultLocationId || "";
    if(facilityId && facId !== facilityId) return;
    const key = `${facId||"unassigned"}::${name.toLowerCase()}`;
    if(seen.has(key)) return;
    seen.add(key);
    list.push({
      ...item,
      id:item.id || `AREA-${idx+1}-${slugifyLocation(name)}`,
      name,
      facilityId:facId,
      locationId:facId,
      facilityName:item.facilityName || facilityName(facId),
      active:item.active !== false
    });
  });
  return list;
}

function activeMaintForgeLocation(state={}) {
  const locations = normalizeMaintForgeLocations(state);
  const id = state.activeLocationId || "__all";
  if(id === "__all") return null;
  return locations.find(l => l.id === id || l.name === id) || null;
}
function locationNameForId(state={}, id="") {
  if(!id || id === "__all") return "Location";
  const loc = normalizeMaintForgeLocations(state).find(l => l.id === id || l.name === id);
  return loc?.name || id;
}
function facilityDisplayName(loc) {
  if(!loc) return "";
  return String(typeof loc === "string" ? loc : (loc.name || loc.location || loc.title || "")).trim();
}
function activeLocationSettings(state={}) {
  const loc = activeMaintForgeLocation(state);
  const s = state.settings || {};
  if(!loc) return { ...s, logo:resolveMaintForgeLogo(state, "__all") };
  return {
    ...s,
    location: loc.name || s.location || "",
    siteName: loc.name || s.siteName || "",
    address: loc.address || s.address || "",
    cityState: loc.cityState || loc.city || s.cityState || "",
    phone: loc.phone || s.phone || "",
    email: loc.email || s.email || "",
    region: loc.region || s.region || "",
    logo: resolveMaintForgeLogo(state, loc.id),
    activeLocationId: loc.id,
    activeLocationName: loc.name,
  };
}

function organizationLogoMode() { return "company"; }
function resolveMaintForgeLogo(state={}) {
  const s = state.settings || {};
  return s.logo || s.companyLogo || MAINTFORGE_DEFAULT_LOGO;
}
function activeMaintForgeBranding(state={}) {
  const loc = activeMaintForgeLocation(state);
  return {
    companyName: state.settings?.companyName || state.organization?.name || "Maintenance Department",
    facilityName: state.settings?.department || "",
    logo: resolveMaintForgeLogo(state, loc?.id || "__all"),
    logoMode: organizationLogoMode(state),
  };
}
function recordLocationName(record={}, state={}) {
  return String(record.locationName || record.location || record.facilityName || record.facility || record.site || locationNameForId(state, record.locationId || record.facilityId) || "").trim();
}
function recordLocationId(record={}) {
  return record?.locationId || record?.facilityId || "";
}
function normalizeLocationText(value="") {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function isOrganizationOnlyLocationName(name="") {
  const n = normalizeLocationText(name);
  return !n || n === "organization" || n === "this location" || n === "organization dashboard" || n === "all" || n === "main" || n === "default";
}

function isLegacyPrimaryLocationName(name="") {
  const n = normalizeLocationText(name);
  return n === "main location" || n === "main" || n === "default";
}

function recordMatchesActiveLocation(record={}, state={}) {
  const loc = activeMaintForgeLocation(state);
  if(!loc) return true;
  const recId = recordLocationId(record);
  if(recId && (recId === loc.id || recId === loc.name)) return true;
  const recName = recordLocationName(record, state);
  const recNorm = normalizeLocationText(recName);
  const locNorm = normalizeLocationText(loc.name);
  if(recNorm && recNorm === locNorm) return true;
  // Safety net for old single-facility data: anything without a real facility stamp
  // belongs to the original single-facility setup, not to Organization only.
  if(isLegacyPrimaryLocationName(loc.name) && (!recId || isOrganizationOnlyLocationName(recId)) && isOrganizationOnlyLocationName(recName)) return true;
  if(isLegacyPrimaryLocationName(loc.name) && isLegacyPrimaryLocationName(recName)) return true;
  return false;
}

function isLegacyUnassignedRecord(record={}) {
  const id = recordLocationId(record);
  const name = recordLocationName(record, {});
  return (!id || isOrganizationOnlyLocationName(id)) && isOrganizationOnlyLocationName(name);
}

function countLegacyUnassignedRecords(state={}) {
  const collections = {
    equipment: state.equipment || [],
    workOrders: state.workOrders || [],
    parts: state.parts || [],
    lubricants: state.lubricants || [],
    inventoryItems: state.inventoryItems || [],
    technicians: state.technicians || [],
    usageLogs: state.usageLogs || [],
    preventiveMaintenance: state.preventiveMaintenance || [],
    pmTasks: state.pmTasks || [],
    pmSchedules: state.pmSchedules || [],
    inspectionTasks: state.inspectionTasks || [],
    inspectionSchedules: state.inspectionSchedules || [],
    fuelContainers: state.fuelContainers || [],
    fuelReadings: state.fuelReadings || [],
    workOrderRequests: state.workOrderRequests || [],
  };
  return Object.entries(collections).reduce((acc,[key,list]) => {
    acc[key] = (list || []).filter(isLegacyUnassignedRecord).length;
    acc.total += acc[key];
    return acc;
  }, { total:0 });
}

function stampLegacyList(list=[], facilityId='', facilityName='') {
  return (list || []).map(item => isLegacyUnassignedRecord(item) ? { ...item, locationId:facilityId, facilityId, locationName:facilityName, facilityName, location:facilityName, facility:facilityName } : item);
}

function legacyPrimaryLocationForState(state={}) {
  const facilities = normalizeMaintForgeLocations(state).filter(f => f.active !== false);
  return facilities[0] || null;
}

function facilityAliasesFor(state={}, excludeId="") {
  return normalizeMaintForgeLocations(state)
    .filter(f => f && f.id !== excludeId && f.name !== excludeId)
    .map(f => ({ id:String(f.id||""), idNorm:normalizeLocationText(f.id||""), name:String(f.name||""), nameNorm:normalizeLocationText(f.name||"") }));
}

function recordBelongsToOtherRealLocation(record={}, state={}, targetId="") {
  const recId = String(recordLocationId(record)||"");
  const recName = recordLocationName(record, state);
  const recIdNorm = normalizeLocationText(recId);
  const recNameNorm = normalizeLocationText(recName);
  return facilityAliasesFor(state, targetId).some(f => {
    if(recId && (recId === f.id || recId === f.name)) return true;
    if(recName && (recName === f.id || recName === f.name)) return true;
    if(recIdNorm && (recIdNorm === f.idNorm || recIdNorm === f.nameNorm)) return true;
    if(recNameNorm && (recNameNorm === f.idNorm || recNameNorm === f.nameNorm)) return true;
    return false;
  });
}

function shouldMoveLegacyRecordToLocation(record={}, state={}, target={}) {
  if(!target?.id) return false;
  const recId = String(recordLocationId(record)||"");
  const recName = recordLocationName(record, state);
  const recIdNorm = normalizeLocationText(recId);
  const recNameNorm = normalizeLocationText(recName);
  const targetIdNorm = normalizeLocationText(target.id);
  const targetNameNorm = normalizeLocationText(target.name);

  // Never steal records that clearly belong to another real facility.
  if(recordBelongsToOtherRealLocation(record, state, target.id)) return false;

  // Already associated with the single location: normalize/stamp it so older records remain consistent.
  if(recId === target.id || recId === target.name || recName === target.id || recName === target.name) return true;
  if((recIdNorm && (recIdNorm === targetIdNorm || recIdNorm === targetNameNorm)) || (recNameNorm && (recNameNorm === targetIdNorm || recNameNorm === targetNameNorm))) return true;
  if(isLegacyPrimaryLocationName(recId) || isLegacyPrimaryLocationName(recName)) return true;

  // Old pre-facility data often has no facility, Organization, Location, Main, Default, etc.
  if(isLegacyUnassignedRecord(record)) return true;
  if((!recId || isOrganizationOnlyLocationName(recId)) && (!recName || isOrganizationOnlyLocationName(recName))) return true;

  // If the stored facility string no longer matches any current facility, treat it as legacy.
  const all = facilityAliasesFor(state, "");
  const matchesAny = all.some(f =>
    recId === f.id || recId === f.name || recName === f.id || recName === f.name ||
    (recIdNorm && (recIdNorm === f.idNorm || recIdNorm === f.nameNorm)) ||
    (recNameNorm && (recNameNorm === f.idNorm || recNameNorm === f.nameNorm))
  );
  if((recId || recName) && !matchesAny) return true;

  return false;
}

function stampRecordsToLocation(list=[], state={}, target={}) {
  if(!target?.id) return list || [];
  return (list || []).map(item => shouldMoveLegacyRecordToLocation(item, state, target)
    ? { ...item, locationId:target.id, facilityId:target.id, locationName:target.name, facilityName:target.name, location:target.name, facility:target.name }
    : item
  );
}

function migrateLegacyDataToSingleLocation(state={}) {
  const target = legacyPrimaryLocationForState(state) || defaultLegacyLocationForState(state);
  if(!target?.id) return state;
  const stamp = list => stampRecordsToLocation(list, state, target);
  const next = {
    ...state,
    equipment: stamp(state.equipment),
    workOrders: stamp(state.workOrders),
    parts: stamp(state.parts),
    lubricants: stamp(state.lubricants),
    inventoryItems: stamp(state.inventoryItems),
    technicians: stamp(state.technicians),
    usageLogs: stamp(state.usageLogs),
    preventiveMaintenance: stamp(state.preventiveMaintenance),
    pmTasks: stamp(state.pmTasks),
    pmSchedules: stamp(state.pmSchedules),
    inspectionTasks: stamp(state.inspectionTasks),
    inspectionSchedules: stamp(state.inspectionSchedules),
    fuelContainers: stamp(state.fuelContainers),
    fuelReadings: stamp(state.fuelReadings),
    workOrderRequests: stamp(state.workOrderRequests),
  };
  return { ...next, legacyRepairNote:{ facilityId:target.id, facilityName:target.name, date:today(), automatic:true, singleLocationMigration:true } };
}

function defaultLegacyLocationForState(state={}) {
  const facilities = normalizeMaintForgeLocations(state).filter(f => f.active !== false);
  if(!facilities.length) return null;
  return facilities[0] || null;
}

function autoAssignLegacyDataToDefaultLocation(state={}) {
  const target = defaultLegacyLocationForState(state);
  if(!target?.id) return state;
  const counts = countLegacyUnassignedRecords(state);
  if(!counts.total) return state;
  const stamp = list => stampLegacyList(list, target.id, target.name);
  return {
    ...state,
    equipment: stamp(state.equipment),
    workOrders: stamp(state.workOrders),
    parts: stamp(state.parts),
    lubricants: stamp(state.lubricants),
    inventoryItems: stamp(state.inventoryItems),
    technicians: stamp(state.technicians),
    usageLogs: stamp(state.usageLogs),
    preventiveMaintenance: stamp(state.preventiveMaintenance),
    pmTasks: stamp(state.pmTasks),
    pmSchedules: stamp(state.pmSchedules),
    inspectionTasks: stamp(state.inspectionTasks),
    inspectionSchedules: stamp(state.inspectionSchedules),
    fuelContainers: stamp(state.fuelContainers),
    fuelReadings: stamp(state.fuelReadings),
    workOrderRequests: stamp(state.workOrderRequests),
    legacyRepairNote:{ facilityId:target.id, facilityName:target.name, date:today(), automatic:true, counts },
  };
}

function migrationSourceItems(list=[], state={}, fromId="") {
  const fromName = locationNameForId(state, fromId);
  const scoped = (list||[]).filter(item =>
    recordLocationId(item) === fromId ||
    recordLocationName(item, state).toLowerCase() === String(fromName||"").toLowerCase()
  );
  if(scoped.length) return scoped;
  // Older MaintForge templates did not have a facility stamp. Treat them as available
  // from the selected source facility so initial migrations do not appear to do nothing.
  return (list||[]).filter(item => !recordLocationId(item) && !recordLocationName(item, state));
}

function migrationTemplateCounts(state={}, fromId="") {
  return {
    pmTasks: migrationSourceItems(state.pmTasks || [], state, fromId).length,
    inspectionTasks: migrationSourceItems(state.inspectionTasks || [], state, fromId).length,
    tasks: migrationSourceItems(state.preventiveMaintenance || [], state, fromId).length,
  };
}
function stampLocation(payload={}, state={}) {
  const loc = activeMaintForgeLocation(state);
  if(!loc) return payload;
  return { ...payload, locationId:payload.locationId || loc.id, locationName:payload.locationName || loc.name, location:payload.location || loc.name };
}

function deepClonePlain(value) {
  try { return JSON.parse(JSON.stringify(value || {})); }
  catch(e) { return { ...(value || {}) }; }
}
function scopedStateForActiveLocation(state={}) {
  // Single-location MaintForge: every record in this company workspace belongs to this location.
  return state;
}
function adjustInventoryForWO(parts=[], partsUsed=[], direction=-1) {
  // direction -1 consumes inventory, +1 restores inventory
  let next = [...(parts||[])];
  (partsUsed||[]).forEach(item => {
    if(!item?.partId) return;
    const qty = +(item.qty||0);
    if(!qty) return;
    next = next.map(p => String(p.id)===String(item.partId) ? { ...p, qty:+(p.qty||0) + (direction * qty) } : p);
  });
  return next;
}

function adjustLubricantsForWO(lubricants=[], partsUsed=[], direction=-1) {
  let next=[...(lubricants||[])];
  (partsUsed||[]).filter(x=>x?.kind==="lubricant"&&x.lubricantId).forEach(item=>{
    const gallons=+(item.gallons||0);
    if(!gallons) return;
    next=next.map(l=>l.id===item.lubricantId?{...l,onHand:+(l.onHand||0)+(direction*gallons)}:l);
  });
  return next;
}


function makeNotification(payload={}) {
  const now = new Date().toISOString();
  return {
    ...payload,
    id: payload.id || `N${Date.now()}`,
    createdAt: payload.createdAt || payload.timestamp || now,
    time: payload.time && payload.time !== "Just now" ? payload.time : now,
    read: !!payload.read,
  };
}


function lineItemTotal(item={}) {
  const qty = +(item.qty || 1);
  const unitCost = +(item.unitCost ?? item.cost ?? 0);
  return qty * unitCost;
}

function outsideServicesTotal(outsideServices=[]) {
  return (Array.isArray(outsideServices) ? outsideServices : []).reduce((sum, item) => sum + lineItemTotal(item), 0);
}

function woPartsTotal(wo={}) {
  const partsUsed = Array.isArray(wo.partsUsed) ? wo.partsUsed : [];
  return partsUsed.length ? partsUsed.reduce((sum, item) => sum + lineItemTotal(item), 0) : (+wo.partsCost || 0);
}

function woCostBreakdown(wo={}) {
  const parts = woPartsTotal(wo);
  const outsideServices = outsideServicesTotal(wo.outsideServices);
  const labor = +wo.laborCost || 0;
  const laborHours = +wo.laborHours || 0;
  return {
    parts,
    outsideServices,
    services: outsideServices,
    labor,
    laborHours,
    nonLabor: parts + outsideServices,
    total: parts + outsideServices + labor,
  };
}

function woTotalCost(wo={}) {
  return woCostBreakdown(wo).total;
}

function spendingIncludesLabor(settingsOrValue={}) {
  if(typeof settingsOrValue === "boolean") return settingsOrValue;
  const settings = settingsOrValue || {};
  return settings.includeLaborInSpending !== false && settings.showLaborInSpending !== false && settings.excludeLaborFromSpending !== true;
}

function woSpendingTotal(wo={}, settingsOrValue={}) {
  const b = woCostBreakdown(wo);
  return spendingIncludesLabor(settingsOrValue) ? b.total : b.nonLabor;
}

function spendingTotalLabel(settingsOrValue={}) {
  return spendingIncludesLabor(settingsOrValue) ? "Total" : "Parts + Services";
}

function exactDecimalText(value=0, { minFractionDigits=0, maxFractionDigits=6 }={}) {
  const n = Number(value || 0);
  if(!Number.isFinite(n)) {
    return (0).toLocaleString(undefined, { minimumFractionDigits:minFractionDigits, maximumFractionDigits:minFractionDigits });
  }
  const raw = String(value ?? "").trim();
  const decimalPart = raw.includes(".") ? raw.split(".")[1].replace(/[^0-9].*$/, "") : "";
  const precision = Math.min(Math.max(minFractionDigits, decimalPart.length), maxFractionDigits);
  const factor = 10 ** precision;
  const exact = n < 0 ? Math.ceil(n * factor) / factor : Math.floor(n * factor) / factor;
  return exact.toLocaleString(undefined, { minimumFractionDigits:minFractionDigits, maximumFractionDigits:precision });
}

function moneyText(value=0) {
  const n = Number(value || 0);
  const safe = Number.isFinite(n) ? n : 0;
  return safe.toLocaleString(undefined, { minimumFractionDigits:2, maximumFractionDigits:2 });
}

function moneyFmt(value=0) {
  return `$${moneyText(value)}`;
}

function fiscalYearStartDate(now=new Date()) {
  return new Date(now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1, 9, 1);
}

function dateValue(raw) {
  const d = raw ? new Date(String(raw) + (String(raw).includes('T') ? '' : 'T00:00:00')) : null;
  return d && !Number.isNaN(d.getTime()) ? d : null;
}

function workOrderDate(wo={}) {
  return wo.completed || wo.closedDate || wo.created || wo.date || wo.due || '';
}

function usageTrackingIsOff(eq={}) {
  const trackRaw = eq?.trackUsage;
  const usageRaw = String(eq?.usageType || eq?.usageMode || "").trim().toLowerCase();
  return trackRaw === false || trackRaw === 0 || String(trackRaw).trim().toLowerCase() === "false" || usageRaw === "n/a" || usageRaw === "na" || usageRaw === "none" || usageRaw === "off" || usageRaw.replace(/[ _-]/g,"")==="nousage";
}

// Resolve the same current meter baseline used by work-order validation.
function currentWorkOrderUsage(state={}, equipmentId) {
  const asset=(state.equipment||[]).flatMap(eq=>[eq,...(eq.attachments||[])]).find(eq=>String(eq.id)===String(equipmentId));
  const logs=(state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(equipmentId));
  const reading=(values)=>{
    const valid=values.filter(v=>v!==null && v!==undefined && String(v).trim()!=="").map(Number).filter(v=>Number.isFinite(v)&&v>=0);
    return valid.length ? String(Math.max(...valid)) : "";
  };
  return {hours:reading([asset?.currentHours,asset?.hours,...logs.map(l=>l.hours)]),mileage:reading([asset?.currentMileage,asset?.mileage,...logs.map(l=>l.mileage)])};
}
function refreshOpenWorkOrderUsage(state, wo) {
  if(wo.usageNA==null && [wo.usageReading,wo.usageType].some(v=>/^n\/?a$/i.test(String(v||"").trim())) && ![wo.usageHours,wo.usageMileage].some(v=>String(v??"").trim())) return {...wo,usageNA:true};
  if(wo.usageNA || /^(completed|closed)$/i.test(String(wo.status||""))) return wo;
  const asset=(state.equipment||[]).flatMap(eq=>[eq,...(eq.attachments||[])]).find(eq=>String(eq.id)===String(wo.equipment));
  if(asset && usageTrackingIsOff(asset)) return wo;
  const current=currentWorkOrderUsage(state,wo.equipment);
  return {...wo,usageHours:current.hours!==""?current.hours:wo.usageHours,usageMileage:current.mileage!==""?current.mileage:wo.usageMileage};
}

function equipmentUsageSummary(state={}, eq={}) {
  if (usageTrackingIsOff(eq)) {
    return { type:"na", value:null, label:"Hours", display:"N/A", hours:null, miles:null };
  }
  const eqId = String(eq.id || "");
  const logs = (state.usageLogs || []).filter(l => String(l.equipmentId || l.equipment || l.eqId || "") === eqId);
  const latestHours = Math.max(0, ...logs.map(l => +(l.hours || l.usageHours || 0)).filter(Number.isFinite));
  const latestMiles = Math.max(0, ...logs.map(l => +(l.mileage || l.miles || l.usageMileage || 0)).filter(Number.isFinite));
  const eqWos = (state.workOrders || []).filter(w => String(workOrderEquipmentId(w) || w.equipment || "") === eqId);
  const woHours = Math.max(0, ...eqWos.map(w => +(w.usageHours || 0)).filter(Number.isFinite));
  const woMiles = Math.max(0, ...eqWos.map(w => +(w.usageMileage || 0)).filter(Number.isFinite));
  const currentHours = Math.max(latestHours, woHours, +(eq.currentHours || eq.hours || 0));
  const currentMiles = Math.max(latestMiles, woMiles, +(eq.currentMileage || eq.mileage || 0));
  const type = eq.usageType || (currentMiles > 0 && currentHours === 0 ? 'mileage' : 'hours');
  return {
    type,
    value: type === 'mileage' ? currentMiles : currentHours,
    label: type === 'mileage' ? 'Miles' : 'Hours',
    display: Number(type === 'mileage' ? currentMiles : currentHours).toLocaleString(undefined,{maximumFractionDigits:1}),
    hours: currentHours,
    miles: currentMiles,
  };
}

function equipmentFinancialSummary(state={}, eq={}) {
  const fyStart = fiscalYearStartDate();
  const eqId = String(eq.id || "");
  const wos = (state.workOrders || []).filter(w => String(workOrderEquipmentId(w) || w.equipment || "") === eqId);
  const byDate = wos.map(w => ({ wo:w, date:dateValue(workOrderDate(w)) }));
  const fyWos = byDate.filter(x => x.date && x.date >= fyStart).map(x => x.wo);
  const sumCost = rows => rows.reduce((sum,w) => sum + woSpendingTotal(w, state.settings), 0);
  const sumLabor = rows => rows.reduce((sum,w) => sum + (+w.laborHours || 0), 0);
  const countType = (rows, name) => rows.filter(w => String(w.woType || w.type || '').toLowerCase().includes(name)).length;
  return {
    wos,
    totalWOs: wos.length,
    openWOs: wos.filter(w => w.status !== 'Completed').length,
    completedWOs: wos.filter(w => w.status === 'Completed').length,
    lifetimeSpent: sumCost(wos),
    fySpent: sumCost(fyWos),
    lifetimeLaborHours: sumLabor(wos),
    fyLaborHours: sumLabor(fyWos),
    repairWOs: countType(wos, 'repair'),
    serviceWOs: wos.filter(w => /service|prevent/i.test(String(w.woType || w.type || ''))).length,
    inspectionWOs: countType(wos, 'inspection'),
  };
}

function formatNotificationTime(notification) {
  const raw = notification?.createdAt || notification?.timestamp || notification?.time;
  const date = raw ? new Date(raw) : null;
  if(!date || Number.isNaN(date.getTime())) return notification?.time || "";
  const diffMs = Date.now() - date.getTime();
  if(diffMs < 0) return date.toLocaleString();
  const sec = Math.floor(diffMs / 1000);
  if(sec < 10) return "Just now";
  if(sec < 60) return `${sec} sec ago`;
  const min = Math.floor(sec / 60);
  if(min < 60) return `${min} min ago`;
  const hr = Math.floor(min / 60);
  if(hr < 24) return `${hr} hr${hr===1?"":"s"} ago`;
  const day = Math.floor(hr / 24);
  if(day < 7) return `${day} day${day===1?"":"s"} ago`;
  return date.toLocaleString(undefined, { month:"short", day:"numeric", year:"numeric", hour:"numeric", minute:"2-digit" });
}


const MAINTFORGE_SINGLE_SITE_ID = "MAIN-LOCATION";
const MAINTFORGE_SINGLE_SITE_NAME = "Main Location";

function normalizeMaintForgeSingleSite(input={}) {
  const state = repairPartRecordIds(repairPMScheduleIds({ ...INIT, ...(input || {}) }));
  const existing = (state.locations || [])[0] || {};
  const site = {
    ...existing,
    id: existing.id || MAINTFORGE_SINGLE_SITE_ID,
    name: state.settings?.siteName || state.settings?.companyName || existing.name || MAINTFORGE_SINGLE_SITE_NAME,
    active: true,
  };
  const siteId = site.id;
  const stamp = arr => (Array.isArray(arr) ? arr : []).map(row => row && typeof row === "object" ? {
    ...row,
    locationId: siteId,
    facilityId: siteId,
    facilityName: site.name,
  } : row);
  return {
    ...state,
    locations:[site],
    activeLocationId:siteId,
    equipment:stamp(state.equipment),
    workOrders:stamp(state.workOrders),
    workOrderRequests:stamp(state.workOrderRequests),
    parts:stamp(state.parts),
    lubricants:stamp(state.lubricants),
    preventiveMaintenance:stamp(state.preventiveMaintenance),
    pmTasks:stamp(state.pmTasks),
    pmSchedules:stamp(state.pmSchedules),
    inspectionTasks:stamp(state.inspectionTasks),
    inspectionSchedules:stamp(state.inspectionSchedules),
    inventoryItems:stamp(state.inventoryItems),
    fuelContainers:stamp(state.fuelContainers),
    fuelReadings:stamp(state.fuelReadings),
    technicians:stamp(state.technicians),
    usageLogs:stamp(state.usageLogs),
    areas:(Array.isArray(state.areas)?state.areas:[]).map(a=>a&&typeof a==="object"?{...a,locationId:siteId,facilityId:siteId}:a),
  };
}

// Keep the equipment service baseline synchronized with completed Service Work Orders.
// Only a newer service can replace the existing baseline; never lower current meters.
function syncCompletedServiceBaseline(equipment, wo, preserveManual=false) {
  if (!wo || String(wo.status || "").toLowerCase() !== "completed" || !/service|prevent/i.test(String(wo.woType || wo.type || ""))) return equipment;
  const eqId = String(wo.equipment || wo.equipmentId || "");
  const date = String(wo.completed || wo.completedDate || wo.dateCompleted || wo.closedDate || "").slice(0, 10);
  if (!eqId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return equipment;
  const updateAsset = (eq) => {
    if (String(eq.id) !== eqId || (eq.pmBaselineDate && String(eq.pmBaselineDate).slice(0,10) > date)) return eq;
    const mode = String(eq.usageType || "hours").toLowerCase();
    const off = usageTrackingIsOff(eq);
    const meter = mode === "mileage" ? Number(wo.usageMileage) : Number(wo.usageHours);
    const hasMeter = !off && !wo.usageNA && (mode === "mileage" ? wo.usageMileage : wo.usageHours) != null && Number.isFinite(meter) && meter >= 0 && (mode === "mileage" ? wo.usageMileage : wo.usageHours) !== undefined && (mode === "mileage" ? wo.usageMileage : wo.usageHours) !== "";
    // A completed service supersedes manual last-service entries, but not manual next targets.
    const overrides={...(eq.pmScheduleOverrides||{})};
    if(!preserveManual && (!overrides.lastDate || String(overrides.lastDate)<=date)) {
      delete overrides.lastDate; delete overrides.lastHours; delete overrides.lastMileage;
    }
    return { ...eq, pmBaselineDate:date, ...(hasMeter ? {pmBaselineUsage:meter} : {}), ...(eq.pmScheduleOverrides ? {pmScheduleOverrides:overrides} : {}) };
  };
  return equipment.map(eq => ({ ...updateAsset(eq), ...(Array.isArray(eq.attachments) ? {attachments:eq.attachments.map(updateAsset)} : {}) }));
}

// A shared model keeps readiness, work progress, closeout and print snapshots consistent.
function maintenanceModel(state={}, asOf) {
  const now=new Date();
  asOf=asOf||`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}-${String(now.getDate()).padStart(2,"0")}`;
  const green="Fully Operational",amber="Operational with Deficiencies",red="Out of Service / Deadline";
  const conditions=[green,amber,red];
  const normalize=value=>/out of service|deadline/i.test(String(value))?red:value===amber?amber:green;
  const rank=value=>conditions.indexOf(normalize(value));
  const worst=values=>conditions[Math.max(0,...values.map(rank))];
  const stage=wo=>({"Awaiting Parts":"Pending Parts","Pending Diagnostic":"Pending Diagnosis","Closed":"Completed"}[wo?.status]||wo?.status||"Open");
  const closed=wo=>["Completed","Cancelled","Canceled"].includes(stage(wo));
  const label=wo=>stage(wo)==="Completed"?"Closed":stage(wo);
  const assets=(state.equipment||[]).flatMap(eq=>[eq,...(eq.attachments||[]).map(at=>({...at,parentId:eq.id}))]);
  const asset=id=>assets.find(eq=>String(eq.id)===String(id));
  const idOf=wo=>String(wo?.equipment??wo?.equipmentId??"");
  const fault=wo=>(wo?.woType||wo?.type||"Repair")==="Repair"||wo?.conditionFault===true||(wo?.inspectionStepResults||[]).some(r=>/^fail(?:ed)?$/i.test(r.result||""));
  const openFaults=(id,exclude)=>(state.workOrders||[]).filter(w=>idOf(w)===String(id)&&String(w.id)!==String(exclude??"")&&!closed(w)&&!w.historicalImport&&fault(w));
  const severity=w=>worst([w.faultCondition||w.equipmentStatus,amber]);
  const condition=id=>worst([asset(id)?.status,...openFaults(id).map(severity)]);
  const orderCondition=wo=>closed(wo)?normalize(wo.finalEquipmentCondition||wo.equipmentStatus):worst([condition(idOf(wo)),fault(wo)?amber:green]);
  const validDate=raw=>{const v=String(raw||"").slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(v)&&!Number.isNaN(Date.parse(v))&&new Date(v+"T12:00:00Z").toISOString().slice(0,10)===v;};
  const age=(start,end=asOf)=>validDate(start)&&validDate(end)?Math.max(0,Math.floor((Date.parse(String(end).slice(0,10)+"T12:00:00Z")-Date.parse(String(start).slice(0,10)+"T12:00:00Z"))/86400000)):null;
  const closureCondition=(wo,requested)=>worst([requested,...openFaults(idOf(wo),wo.id).map(severity)]);
  const defaultCondition=wo=>fault(wo)?worst([condition(idOf(wo)),amber]):condition(idOf(wo));
  const reconcile=(raw,previous,finalize=false)=>{
    let wo={...raw,status:stage(raw)};
    const id=idOf(wo),eq=asset(id),wasClosed=previous&&closed(previous),isClosed=closed(wo);
    const closing=isClosed&&!wasClosed,reopening=wasClosed&&!isClosed;
    if(!previous&&!wo.historicalImport&&(wo.woType||"Repair")==="Repair"&&wo.status==="Open")wo.status="Pending Diagnosis";
    if(!isClosed&&fault(wo))wo.faultCondition=worst([wo.conditionChangeRequested?wo.equipmentStatus:(wo.faultCondition||previous?.faultCondition||previous?.equipmentStatus||wo.equipmentStatus),amber]);
    // Editing a historical closed record must not change today's equipment readiness.
    const changeAsset=!wo.historicalImport&&!(wasClosed&&isClosed);
    let desired=normalize(wo.equipmentStatus||eq?.status);
    if(changeAsset){
      const explicit=wo.conditionChangeRequested||wo.finalConditionConfirmed||(!previous&&normalize(wo.equipmentStatus)===red)||(previous&&normalize(wo.equipmentStatus)!==normalize(previous.equipmentStatus));
      desired=closing?closureCondition(wo,wo.finalConditionConfirmed?wo.equipmentStatus:condition(id)):
        worst([explicit?desired:condition(id),fault(wo)?amber:green,...openFaults(id,wo.id).map(severity)]);
    } else desired=normalize(wo.finalEquipmentCondition||wo.equipmentStatus||previous?.equipmentStatus);
    wo.equipmentStatus=desired;
    if(!previous||["status","equipmentStatus","waitingParts","partsETA","estimatedCompletion","statusNote"].some(key=>String(previous[key]??"")!==String(wo[key]??""))){wo.statusChangedAt=new Date().toISOString();wo.statusUpdatedOn=asOf;}
    if(reopening){for(const key of ["completed","completedDate","finalEquipmentCondition","finalConditionConfirmed","daysOutOfService"])delete wo[key];}
    if(closing){
      const date=String(wo.completed||wo.completedDate||asOf).slice(0,10);
      wo={...wo,completed:date,completedDate:date,finalEquipmentCondition:desired};
      const since=eq?.outOfServiceSince||previous?.outOfServiceSince;
      if(since){wo.outOfServiceSince=since;wo.daysOutOfService=age(since,date);}
    }
    if(finalize)delete wo.conditionChangeRequested;
    // Only the affected asset changes. Attachments never silently deadline their parent.
    const update=record=>{
      if(String(record.id)!==id||!changeAsset)return record;
      const next={...record,status:desired};
      if(desired===red&&!record.outOfServiceSince)next.outOfServiceSince=asOf;
      if(desired!==red&&record.outOfServiceSince){next.lastOutOfServiceSince=record.outOfServiceSince;next.lastReturnedToService=closing?wo.completed:asOf;delete next.outOfServiceSince;}
      return next;
    };
    const equipment=(state.equipment||[]).map(eq=>({...update(eq),...(eq.attachments?{attachments:eq.attachments.map(update)}:{})}));
    return {wo,equipment};
  };
  const fields=wo=>{
    const done=closed(wo),end=done?(wo.completed||wo.completedDate):asOf;
    const values={"Maintenance Status":label(wo),...(!done&&wo.faultCondition?{"This Fault Condition":wo.faultCondition}:{}),[done?"Final Equipment Condition":"Current Equipment Condition"]:orderCondition(wo),"Awaiting Parts":wo.waitingParts,"Parts ETA":wo.partsETA,"Estimated Completion":wo.estimatedCompletion,"Latest Status Note":wo.statusNote,"Status Updated":wo.statusUpdatedOn,[done?"Days Open at Closeout":"Days Open"]:age(wo.created,end)};
    const since=done?wo.outOfServiceSince:asset(idOf(wo))?.outOfServiceSince;
    if(since)values[done?"Out-of-Service Days at Closeout":"Current Out-of-Service Days"]=done?(wo.daysOutOfService??age(since,end)):age(since);
    if(done){values["Completion Date"]=wo.completed||wo.completedDate;}
    return Object.fromEntries(Object.entries(values).filter(([,v])=>v!==null&&v!==undefined&&String(v).trim()!==""));
  };
  return {asOf,green,amber,red,conditions,normalize,rank,worst,stage,label,closed,assets,asset,idOf,fault,openFaults,condition,orderCondition,validDate,age,closureCondition,defaultCondition,reconcile,fields};
}
function maintenanceStatusPrintHtml(state,wo) {
  const h=value=>String(value??"").replace(/[&<>"']/g,ch=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[ch]));
  return `<section class="section"><div class="section-title">Equipment Condition and Maintenance Progress</div><div class="infoGrid">${Object.entries(maintenanceModel(state).fields(wo)).map(([key,value])=>`<div class="cell"><div class="fieldLabel">${h(key)}</div><div class="fieldValue" style="white-space:pre-wrap;overflow-wrap:anywhere">${h(value)}</div></div>`).join("")}</div></section>`;
}
function useMaintenanceCloseout(state) {
  const [request,setRequest]=useState(null),resolver=useRef(null);
  const model=maintenanceModel(state);
  const finish=value=>{const resolve=resolver.current;resolver.current=null;setRequest(null);resolve?.(value);};
  useEffect(()=>()=>{resolver.current?.(null);resolver.current=null;},[]);
  const ask=wo=>new Promise(resolve=>{
    if(resolver.current){resolve(null);return;}
    resolver.current=resolve;
    const condition=model.closureCondition(wo,model.fault(wo)?model.green:model.condition(model.idOf(wo)));
    setRequest({wo,date:wo.completed||wo.completedDate||model.asOf,condition,note:wo.statusNote||"",error:""});
  });
  const others=request?model.openFaults(model.idOf(request.wo),request.wo.id):[];
  const dialog=request?<Modal title={`Close Work Order — ${request.wo.id||"New"}`} onClose={()=>finish(null)} layer={2400} fullScreen={false} maxWidth={600}>
    <p style={{fontSize:13,color:T.subtext}}>Confirm the completion date and equipment condition. Closing consumes the listed parts and moves this work order into completed history.</p>
    {others.length>0&&<div role="status" style={{padding:10,background:T.amberLt,color:T.amber,fontSize:12,marginBottom:12}}>Other unresolved faults: {others.map(w=>w.id).join(", ")}. Equipment will remain flagged until those faults are resolved.</div>}
    <Field label="Completion Date"><input aria-label="Closeout completion date" style={inp} type="date" max={model.asOf} value={request.date} onChange={e=>setRequest(r=>({...r,date:e.target.value,error:""}))}/></Field>
    <Field label="Final Equipment Condition"><select aria-label="Closeout equipment condition" style={sel} value={request.condition} onChange={e=>setRequest(r=>({...r,condition:e.target.value}))}>{model.conditions.map(value=><option key={value} value={value} disabled={model.rank(model.closureCondition(request.wo,value))>model.rank(value)}>{value}</option>)}</select></Field>
    <Field label="Closeout Status Note (optional)"><textarea aria-label="Closeout status note" style={inp} value={request.note} onChange={e=>setRequest(r=>({...r,note:e.target.value}))}/></Field>
    {request.error&&<div role="alert" style={{color:T.red,fontSize:12}}>{request.error}</div>}
    <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:12}}><Btn variant="secondary" onClick={()=>finish(null)}>Cancel</Btn><Btn onClick={()=>{
      if(!model.validDate(request.date)||request.date>model.asOf||(model.validDate(request.wo.created)&&request.date<String(request.wo.created).slice(0,10))){setRequest(r=>({...r,error:"Use a valid completion date between the work order's creation date and today."}));return;}
      finish({status:"Completed",completed:request.date,completedDate:request.date,equipmentStatus:model.closureCondition(request.wo,request.condition),statusNote:request.note,finalConditionConfirmed:true});
    }}>Confirm Closeout</Btn></div>
  </Modal>:null;
  return [ask,dialog];
}

function reducer(state, { type, payload }) {
  const locationStampedTypes = new Set(["ADD_EQ","ADD_PART","ADD_INV","ADD_FUEL_CONTAINER","ADD_FUEL_READING","ADD_WO_REQUEST","ADD_PM_SCHEDULE","ADD_INSPECTION_SCHEDULE","ADD_PM_TASK","ADD_INSPECTION_TASK","ADD_PM","ADD_TECH","ADD_USAGE_LOG"]);
  const facilityScopedUpdateTypes = new Set(["UPDATE_EQ","UPDATE_PART","UPDATE_INV","UPDATE_FUEL_CONTAINER","UPDATE_FUEL_READING","UPDATE_PM_SCHEDULE","UPDATE_INSPECTION_SCHEDULE","UPDATE_PM_TASK","UPDATE_INSPECTION_TASK","UPDATE_PM","UPDATE_TECH","UPDATE_USAGE_LOG","UPDATE_WO"]);
  if(locationStampedTypes.has(type)) payload = stampLocation(payload || {}, state);
  if(type === "ADD_WO") payload = stampLocation(payload || {}, state);
  if(facilityScopedUpdateTypes.has(type)) payload = stampLocation(payload || {}, state);
  if(type==="ADD_WO"||type==="UPDATE_WO")payload={...payload,status:maintenanceModel(state).stage(payload)};
  switch(type) {
    case "REPLACE_STATE": {
      const restored = normalizeMaintForgeSingleSite({ ...state, ...payload });
      // Recover missing service baselines from dated history without replaying inventory or schedules.
      const equipment = (restored.workOrders || []).reduce((equipment,wo)=>syncCompletedServiceBaseline(equipment,wo,true), restored.equipment || []);
      const readiness=maintenanceModel({...restored,equipment});
      const align=asset=>readiness.openFaults(asset.id).length?{...asset,status:readiness.condition(asset.id)}:asset;
      return { ...restored, equipment:equipment.map(eq=>({...align(eq),...(eq.attachments?{attachments:eq.attachments.map(align)}:{})})) };
    }
    case "SYNC_MANUAL_PM_WARNINGS": {
      const due=manualPMScheduleWarnings(state,payload);
      const old=state.notifications||[];
      const byId=new Map(old.filter(n=>n.manualPMSchedule).map(n=>[n.id,n]));
      const active=due.map(n=>byId.get(n.id)||makeNotification({...n,read:false}));
      const other=old.filter(n=>!n.manualPMSchedule);
      if(active.length===byId.size&&due.every(n=>byId.has(n.id)))return state;
      return {...state,notifications:[...active,...other]};
    }
    case "READ_NOTIF":    return { ...state, notifications: state.notifications.map(n => n.id===payload ? {...n,read:true} : n) };
    case "READ_ALL":      return { ...state, notifications: state.notifications.map(n => ({...n,read:true})) };
    case "ADD_NOTIFICATION": return { ...state, notifications:[makeNotification(payload), ...(state.notifications||[])] };
    case "ADD_WO": {
      if(payload.woType==="Service" && payload.status!=="Completed" && !payload.historicalImport){
        const linked=new Set([payload.scheduleId,...(payload.pmScheduleIds||[])].filter(Boolean).map(String));
        if(linked.size && (state.workOrders||[]).some(w=>w.woType==="Service" && w.status!=="Completed" && [w.scheduleId,...(w.pmScheduleIds||[])].some(id=>id&&linked.has(String(id)))))return state;
      }
      const reconciled=maintenanceModel(state).reconcile(payload,undefined,true);
      const shouldConsume = payload.status === "Completed" && !payload.inventoryConsumed && !payload.historicalImport;
      const savedWO = shouldConsume ? { ...reconciled.wo, inventoryConsumed:true } : reconciled.wo;
      const equipment = reconciled.equipment;
      const parts = shouldConsume ? adjustInventoryForWO(state.parts, savedWO.partsUsed, -1) : state.parts;
      const lubricants = shouldConsume ? adjustLubricantsForWO(state.lubricants, savedWO.partsUsed, -1) : (state.lubricants||[]);
      return { ...state, parts, lubricants, equipment:syncCompletedServiceBaseline(equipment,savedWO), workOrders: [savedWO,...state.workOrders], notifications:[makeNotification({id:`N${Date.now()}`,type:"wo",msg:`Work Order ${savedWO.id} created`,read:false}),...state.notifications] };
    }
    case "UPDATE_WO": {
      const prevWO = (state.workOrders||[]).find(w => w.id === payload.id);
      const wasConsumed = !!prevWO?.inventoryConsumed;
      const willBeCompleted = payload.status === "Completed";
      let parts = state.parts;
      let lubricants = state.lubricants||[];
      let payloadWithStatus = payload.status==="Completed" && maintenanceModel(state).stage(prevWO)!=="Completed" && !payload.completed ? {...payload,completed:today()} : payload;

      // Inventory is consumed only when the WO closes/completes.
      // If a completed WO is reopened, restore those parts. If closed again, consume again.
      if(prevWO) {
        if(!wasConsumed && willBeCompleted && !payload.historicalImport && !maintenanceModel(state).closed(prevWO)) {
          parts = adjustInventoryForWO(parts, payload.partsUsed, -1);
          lubricants = adjustLubricantsForWO(lubricants, payload.partsUsed, -1);
          payloadWithStatus = { ...payloadWithStatus, inventoryConsumed:true };
        } else if(wasConsumed && !willBeCompleted) {
          parts = adjustInventoryForWO(parts, prevWO.partsUsed, +1);
          lubricants = adjustLubricantsForWO(lubricants, prevWO.partsUsed, +1);
          payloadWithStatus = { ...payloadWithStatus, inventoryConsumed:false };
        } else if(wasConsumed && willBeCompleted) {
          // If a closed WO is edited while still completed, restore old parts then consume the updated list.
          parts = adjustInventoryForWO(parts, prevWO.partsUsed, +1);
          parts = adjustInventoryForWO(parts, payload.partsUsed, -1);
          lubricants = adjustLubricantsForWO(lubricants, prevWO.partsUsed, +1);
          lubricants = adjustLubricantsForWO(lubricants, payload.partsUsed, -1);
          payloadWithStatus = { ...payloadWithStatus, inventoryConsumed:true };
        }
      }

      const reconciled=maintenanceModel(state).reconcile(payloadWithStatus,prevWO,true);
      payloadWithStatus=reconciled.wo;
      const updated = state.workOrders.map(w => w.id===payload.id ? payloadWithStatus : w);
      const equipment = reconciled.equipment;
      /* If WO is being completed and is linked to a PM schedule, advance the schedule */
      if(payload.status==="Completed" && maintenanceModel(state).stage(prevWO)!=="Completed" && (payload.scheduleId || payload.pmScheduleIds?.length)) {
        const completedScheduleIds = Array.from(new Set([...(payload.pmScheduleIds||[]),payload.scheduleId].filter(Boolean).map(String)));
        const matchedSchedules = (state.pmSchedules||[]).filter(s=>String(s.equipmentId)===String(payload.equipment??payload.equipmentId) && completedScheduleIds.includes(String(s.id)));
        if(matchedSchedules.length) {
          const advancedSchedules = new Map();
          for(const sch of matchedSchedules) {
          const completedOn=String(payload.completed||payload.completedDate||localPMDate()).slice(0,10);
          if(sch.lastDoneDate && sch.lastDoneDate>completedOn) continue;
          const serviceMeter=kind=>{
            const value=kind==="mileage"?payload.usageMileage:payload.usageHours;
            return !payload.usageNA && String(value??"").trim() && Number.isFinite(+value) && +value>=0 ? +value : null;
          };

          const meterType = String(sch.usageType||"hours").toLowerCase();
          const curU = serviceMeter(meterType) ?? sch.lastDoneUsage ?? "";


          const doneDate = completedOn;
          const sourceTriggers = Array.isArray(sch.triggers) && sch.triggers.length ? sch.triggers : [{type:sch.triggerType==="usage"?(sch.usageType||"hours"):"time",timeInterval:sch.timeInterval,timeUnit:sch.timeUnit||"months",usageInterval:sch.usageInterval,usageMode:"every",nextDueUsage:sch.nextDueUsage,nextDueDate:sch.nextDueDate}];
          const advancedTriggers = sourceTriggers.map(t=>{
            if(["time","date"].includes(t.type||"time")) {
              const d=new Date(doneDate+"T12:00:00Z");
              const n=+(t.timeInterval||sch.timeInterval||0);
              const unit=t.timeUnit||sch.timeUnit||"months";
              if(n){ if(unit==="days")d.setUTCDate(d.getUTCDate()+n); if(unit==="weeks")d.setUTCDate(d.getUTCDate()+n*7); if(unit==="months")d.setUTCMonth(d.getUTCMonth()+n); if(unit==="years")d.setUTCFullYear(d.getUTCFullYear()+n); }
              return {...t,nextDueDate:n?d.toISOString().split("T")[0]:"",nextDueUsage:""};
            }
            const triggerMeter=serviceMeter(t.type==="usage"?meterType:t.type);
            if(triggerMeter===null) return {...t,nextDueUsage:t.nextDueUsage??sch.nextDueUsage};


            return {...t,nextDueDate:"",nextDueUsage:(t.usageMode==="at" ? +(t.usageInterval||0) : triggerMeter+(+(t.usageInterval||sch.usageInterval||0)))};
          });
          const advancedSch = { ...sch, triggers:advancedTriggers, lastDoneDate:doneDate, lastDoneUsage:curU,
            nextDueDate: advancedTriggers.find(t=>["time","date"].includes(t.type||"time"))?.nextDueDate || "",
            nextDueUsage: advancedTriggers.find(t=>t.type==="hours"||t.type==="mileage"||t.type==="usage")?.nextDueUsage || "",
          };
          advancedSchedules.set(String(sch.id),advancedSch);
          }
          return { ...state, lubricants, parts, equipment:syncCompletedServiceBaseline(equipment,payloadWithStatus), workOrders:updated, pmSchedules:(state.pmSchedules||[]).map(s=>advancedSchedules.get(String(s.id))||s) };
        }
      }
      /* Inspection completion is a single durable transaction. Resolve legacy WOs even if linkage fields are missing. */
      if(payload.status==="Completed" && maintenanceModel(state).stage(prevWO)!=="Completed" && payload.woType==="Inspection") {
        const schedule = (state.inspectionSchedules||[]).find(s =>
          (payload.inspectionScheduleId && String(s.id)===String(payload.inspectionScheduleId)) ||
          (String(s.equipmentId||"")===String(payload.equipment||payload.equipmentId||"") && payload.inspectionTaskId && String(s.taskId||"")===String(payload.inspectionTaskId)) ||
          (String(s.equipmentId||"")===String(payload.equipment||payload.equipmentId||"") && String((state.inspectionTasks||[]).find(t=>String(t.id)===String(s.taskId))?.name||"").trim().toLowerCase()===String(payload.inspectionTaskName||payload.title||"").replace(/^inspection\s*-\s*/i,"").trim().toLowerCase())
        );
        if(schedule) {
          const doneDate = payload.completed || new Date().toISOString().split("T")[0];
          const occurrence = String(payload.inspectionDueOccurrence || payload.due || schedule.nextDueDate || doneDate).slice(0,10);

          // Advance from the scheduled occurrence, not from the day the overdue WO happened to be closed.
          // Example: a monthly 2026-09-01 inspection completed on 2026-09-21 advances to 2026-10-01.
          const baseDate = /^\d{4}-\d{2}-\d{2}$/.test(occurrence) ? occurrence : doneDate;
          const d = new Date(`${baseDate}T12:00:00`);
          const n = Math.max(1, +(schedule.timeInterval || 1));
          const unit = schedule.timeUnit || "months";
          if(unit==="days") d.setDate(d.getDate()+n);
          if(unit==="weeks") d.setDate(d.getDate()+n*7);
          if(unit==="months") d.setMonth(d.getMonth()+n);
          if(unit==="years") d.setFullYear(d.getFullYear()+n);
          let nextDueDate = d.toISOString().split("T")[0];
          // Never leave the assignment parked on the occurrence that was just completed.
          if(nextDueDate <= occurrence) nextDueDate = doneDate;

          const completedDueOccurrences = Array.from(new Set([...(schedule.completedDueOccurrences||[]).map(String), occurrence]));
          const advanced = { ...schedule, lastTriggered:doneDate, lastDoneDate:doneDate, lastInspectionDate:doneDate, nextDueDate, lastGeneratedDueDate:occurrence, lastGeneratedWorkOrderId:payload.id, completedDueOccurrences };
          const finalWO = { ...payloadWithStatus, inspectionScheduleId:schedule.id, inspectionTaskId:payload.inspectionTaskId || schedule.taskId, inspectionDueOccurrence:occurrence, completed:doneDate, completedDate:doneDate };

          // Legacy builds could create more than one WO for the same inspection occurrence.
          // Completing one occurrence closes its exact duplicates so they cannot remain as zombie open WOs.
          const taskName = String(payload.inspectionTaskName || payload.title || "").replace(/^inspection\s*-\s*/i,"").trim().toLowerCase();
          const finalWOs = state.workOrders.map(w=>{
            if(String(w.id)===String(payload.id)) return finalWO;
            if(w.woType!=="Inspection" || w.status==="Completed") return w;
            const sameEquipment = String(w.equipment||w.equipmentId||"")===String(schedule.equipmentId||"");
            const sameSchedule = w.inspectionScheduleId && String(w.inspectionScheduleId)===String(schedule.id);
            const sameTask = (w.inspectionTaskId && String(w.inspectionTaskId)===String(schedule.taskId||"")) ||
              String(w.inspectionTaskName || w.title || "").replace(/^inspection\s*-\s*/i,"").trim().toLowerCase()===taskName;
            const sameOccurrence = String(w.inspectionDueOccurrence || w.due || "").slice(0,10)===occurrence;
            return sameEquipment && sameOccurrence && (sameSchedule || sameTask)
              ? { ...w, status:"Completed", completed:doneDate, completedDate:doneDate, equipmentStatus:payloadWithStatus.equipmentStatus, finalEquipmentCondition:payloadWithStatus.equipmentStatus, duplicateInspectionOccurrence:true, duplicateOfInspectionWO:payload.id }
              : w;
          });
          return { ...state, lubricants, parts, equipment, workOrders:finalWOs, inspectionSchedules:(state.inspectionSchedules||[]).map(s=>String(s.id)===String(schedule.id)?advanced:s) };
        }
      }
      return { ...state, lubricants, parts, equipment:syncCompletedServiceBaseline(equipment,payloadWithStatus), workOrders: updated };
    }
    case "DELETE_WO": {
      const doomed = (state.workOrders||[]).find(w => String(w.id)===String(payload));
      let inspectionSchedules = state.inspectionSchedules || [];
      if(doomed?.woType === "Inspection" && doomed?.inspectionScheduleId) {
        const occurrence = String(doomed.inspectionDueOccurrence || doomed.due || "");
        inspectionSchedules = inspectionSchedules.map(s => {
          if(String(s.id)!==String(doomed.inspectionScheduleId)) return s;
          const skippedDueOccurrences = occurrence ? Array.from(new Set([...(s.skippedDueOccurrences||[]).map(String), occurrence])) : (s.skippedDueOccurrences||[]);
          // Deleting a generated inspection means skip this occurrence; advance the assignment instead of
          // leaving nextDueDate on the deleted occurrence and immediately making it due again.
          let nextDueDate = s.nextDueDate || "";
          if(occurrence && (!nextDueDate || String(nextDueDate).slice(0,10) <= occurrence.slice(0,10))) {
            const d = new Date(`${occurrence.slice(0,10)}T12:00:00`);
            const n = Math.max(1, +(s.timeInterval || 1));
            const unit = s.timeUnit || "months";
            if(unit==="days") d.setDate(d.getDate()+n);
            if(unit==="weeks") d.setDate(d.getDate()+n*7);
            if(unit==="months") d.setMonth(d.getMonth()+n);
            if(unit==="years") d.setFullYear(d.getFullYear()+n);
            nextDueDate = d.toISOString().split("T")[0];
          }
          return { ...s, skippedDueOccurrences, nextDueDate, lastGeneratedDueDate:occurrence || s.lastGeneratedDueDate || "", lastGeneratedWorkOrderId:doomed.id || s.lastGeneratedWorkOrderId || "" };
        });
      }
      return { ...state, workOrders:(state.workOrders||[]).filter(w => String(w.id)!==String(payload)), inspectionSchedules };
    }
    case "ADD_EQ":        return { ...state, equipment: [payload,...state.equipment] };
    case "SET_PM_SCHEDULE_CELL": {
      const allowed=["lastDate","lastHours","lastMileage","nextDate","nextHours","nextMileage"];
      if(!allowed.includes(payload.key))return state;
      return {...state,equipment:(state.equipment||[]).map(eq=>{
        if(String(eq.id)!==String(payload.id))return eq;
        const overrides={...(eq.pmScheduleOverrides||{})};
        if(payload.value===undefined)delete overrides[payload.key];else overrides[payload.key]=payload.value;
        return {...eq,pmScheduleOverrides:overrides};
      })};
    }
    case "SET_PM_SCHEDULE_OVERRIDES":
      return {...state,equipment:(state.equipment||[]).map(eq=>String(eq.id)===String(payload.id)?{...eq,pmScheduleOverrides:{...payload.overrides}}:eq)};
    case "APPLY_WO_METER": {
      const {assetId,parentId,hours,mileage}=payload;
      const apply=asset=>{
        if(String(asset.id)!==String(assetId))return asset;
        const h=Math.max(+asset.currentHours||0,+asset.hours||0,hours);
        const m=Math.max(+asset.currentMileage||0,+asset.mileage||0,mileage);
        return {...asset,currentHours:h,hours:h,currentMileage:m,mileage:m};
      };
      return {...state,equipment:state.equipment.map(eq=>parentId==null?apply(eq):
        String(eq.id)===String(parentId)?{...eq,attachments:(eq.attachments||[]).map(apply)}:eq)};
    }
    case "UPDATE_EQ": {
      const originalId = payload._originalId || payload.id;
      const cleanPayload = { ...payload };
      delete cleanPayload._originalId;
      const newId = cleanPayload.id || originalId;
      return {
        ...state,
        equipment: state.equipment.map(e => e.id===originalId ? cleanPayload : e),
        workOrders: (state.workOrders||[]).map(w => String(w.equipment)===String(originalId) ? { ...w, equipment:newId } : w),
        usageLogs: (state.usageLogs||[]).map(l => String(l.equipmentId)===String(originalId) ? { ...l, equipmentId:newId } : l),
        pmSchedules: (state.pmSchedules||[]).map(s => String(s.equipmentId)===String(originalId) ? { ...s, equipmentId:newId } : s),
        inspectionSchedules: (state.inspectionSchedules||[]).map(s => String(s.equipmentId)===String(originalId) ? { ...s, equipmentId:newId } : s),
        inventoryItems: (state.inventoryItems||[]).map(i => String(i.equipmentId)===String(originalId) ? { ...i, equipmentId:newId } : i),
      };
    }
    case "TRANSFER_EQUIPMENT": {
      const equipmentId = payload?.equipmentId;
      const targetLocationId = payload?.targetLocationId;
      const transferAttachments = payload?.transferAttachments !== false;
      if(!equipmentId || !targetLocationId) return state;
      const facilities = normalizeMaintForgeLocations(state);
      const target = facilities.find(f => String(f.id) === String(targetLocationId) || String(f.name) === String(targetLocationId));
      if(!target) return state;
      const eq = (state.equipment || []).find(e => String(e.id) === String(equipmentId));
      if(!eq) return state;
      const oldLocationId = eq.locationId || eq.facilityId || "";
      const oldLocationName = eq.locationName || eq.facilityName || eq.location || eq.facility || locationNameForId(state, oldLocationId) || "Unassigned Inventory";
      const targetStamp = { locationId:target.id, facilityId:target.id, locationName:target.name, facilityName:target.name, location:target.name, facility:target.name };
      const stampLinkedRecord = (record={}) => ({ ...record, ...targetStamp });
      const attachments = Array.isArray(eq.attachments) ? eq.attachments : [];
      const transferredAttachments = transferAttachments ? attachments.map(a => ({ ...a, ...targetStamp, location:target.name, facility:target.name })) : [];
      const detachedAttachments = transferAttachments ? [] : attachments.map(a => ({
        ...a,
        id:a.id || genId("INV"),
        name:a.name || a.nomenclature || `Attachment from ${eq.id}`,
        eilNumber:a.eilNumber || "",
        serial:a.serial || "",
        category:a.category || "Attachment / Implement",
        turnInStatus:a.turnInStatus || "Active",
        condition:a.condition || "Good",
        locationId:oldLocationId,
        facilityId:oldLocationId,
        locationName:oldLocationName,
        facilityName:oldLocationName,
        location:oldLocationName,
        facility:oldLocationName,
        parentEquipmentId:"",
        parentEquipmentName:"",
        detachedFromEquipmentId:eq.id,
        detachedFromEquipmentName:eq.name || eq.nomenclature || eq.id,
        detachedOn:today(),
        transferNote:`Detached from ${eq.id} during transfer to ${target.name}`,
      }));
      const matchesEquipment = (value) => String(value || "") === String(equipmentId);
      return {
        ...state,
        equipment:(state.equipment || []).map(e => matchesEquipment(e.id) ? { ...e, ...targetStamp, attachments:transferredAttachments } : e),
        workOrders:(state.workOrders || []).map(w => matchesEquipment(workOrderEquipmentId(w) || w.equipment || w.equipmentId) ? stampLinkedRecord(w) : w),
        usageLogs:(state.usageLogs || []).map(l => matchesEquipment(l.equipmentId || l.equipment || l.eqId) ? stampLinkedRecord(l) : l),
        pmSchedules:(state.pmSchedules || []).map(s => matchesEquipment(s.equipmentId || s.equipment) ? stampLinkedRecord(s) : s),
        inspectionSchedules:(state.inspectionSchedules || []).map(s => matchesEquipment(s.equipmentId || s.equipment) ? stampLinkedRecord(s) : s),
        preventiveMaintenance:(state.preventiveMaintenance || []).map(pm => matchesEquipment(pm.equipmentId || pm.equipment) ? stampLinkedRecord(pm) : pm),
        pmTasks:(state.pmTasks || []).map(t => matchesEquipment(t.equipmentId || t.equipment) ? stampLinkedRecord(t) : t),
        inspectionTasks:(state.inspectionTasks || []).map(t => matchesEquipment(t.equipmentId || t.equipment) ? stampLinkedRecord(t) : t),
        workOrderRequests:(state.workOrderRequests || []).map(r => matchesEquipment(r.equipmentId || r.equipment) ? stampLinkedRecord(r) : r),
        parts:(state.parts || []).map(part => matchesEquipment(part.equipmentId || part.equipment) ? stampLinkedRecord(part) : part),
        inventoryItems:[...(state.inventoryItems || []).map(i => matchesEquipment(i.equipmentId || i.equipment || i.parentEquipmentId) ? stampLinkedRecord(i) : i), ...detachedAttachments],
        notifications:[makeNotification({ id:`N${Date.now()}`, type:"equipment", msg:`${eq.id} transferred to ${target.name}${transferAttachments ? " with attachments" : "; attachments stayed in prior facility inventory"}.`, read:false }), ...(state.notifications || [])],
      };
    }
    case "DELETE_EQ":     return { ...state, equipment: state.equipment.filter(e => e.id!==payload) };
    case "CLEANUP_PART_DUPLICATES": return applyPartCleanup(state,payload);
    case "APPLY_PART_ACTIONS":
    case "SAVE_WO_WITH_PARTS": {
      if(payload.expectedParts!==JSON.stringify(state.parts||[])) return state;
      let next=state;
      for(const action of payload.actions||[]) {
        if(!["ADD_PART","RECEIVE_PART_STOCK"].includes(action.type)) return state;
        const updated=reducer(next,action);
        if(updated===next)return state;
        next=updated;
      }
      if(type==="SAVE_WO_WITH_PARTS") {
        if(!["ADD_WO","UPDATE_WO"].includes(payload.workOrderAction?.type))return state;
        const saved=reducer(next,payload.workOrderAction);return saved===next?state:saved;
      }
      return next;
    }
    case "RECEIVE_PART_STOCK": {
      const quantity=Number(payload.qty);
      const rows=state.parts||[];
      if(!Number.isFinite(quantity)||quantity<=0||rows.filter(row=>String(row.id)===String(payload.id)).length!==1)return state;
      return {...state,parts:rows.map(row=>String(row.id)===String(payload.id)?{...row,qty:Number(row.qty||0)+quantity,unitCost:Number(payload.unitCost)||Number(row.unitCost||0)}:row)};
    }
    case "ADD_PART": {
      const sku=String(payload.partNumber||"").trim().toLowerCase();
      if(sku && (state.parts||[]).some(p=>String(p.partNumber||"").trim().toLowerCase()===sku)) return state;
      if(!sku && (state.parts||[]).some(p=>samePartIdentity(p,payload)))return state;
      return { ...state, parts: [payload,...state.parts] };
    }
    case "UPDATE_PART": {
      const existing = (state.parts||[]).find(p=>String(p.id)===String(payload.id));
      if(!existing) return state;
      const updated = {...existing, ...payload};
      const sku=String(updated.partNumber||"").trim().toLowerCase();
      const previousSku=String(existing.partNumber||"").trim().toLowerCase();
      // Existing duplicate SKUs must not block unrelated edits, including alert preferences.
      if(!sku && !samePartIdentity(existing,updated) && state.parts.some(p=>String(p.id)!==String(updated.id)&&samePartIdentity(p,updated)))return state;
      if(sku !== previousSku && sku && (state.parts||[]).some(p=>String(p.id)!==String(payload.id) && String(p.partNumber||"").trim().toLowerCase()===sku)) return state;
      return { ...state, parts: state.parts.map(p => String(p.id)===String(payload.id) ? updated : p) };
    }
    case "MERGE_DUPLICATE_PARTS": {
      const {keepIndex,partNumber,finalQty,expectedParts,mergedId}=payload||{};
      const parts=state.parts||[];
      // Select by row, since legacy imports can contain multiple rows with the same ID.
      if(!Number.isInteger(keepIndex) || !parts[keepIndex] || JSON.stringify(parts)!==expectedParts || !Number.isFinite(finalQty) || finalQty<0) return state;
      const sku=String(partNumber||"").trim().toLowerCase();
      const survivor=parts[keepIndex];
      if(!sku || String(survivor.partNumber||"").trim().toLowerCase()!==sku) return state;
      const group=parts.filter(p=>partTextKey(p.partNumber)===sku && partTextKey(p.name)===partTextKey(survivor.name));
      if(group.length<2 || group.some(p=>String(p.unit||"ea").trim().toLowerCase()!==String(survivor.unit||"ea").trim().toLowerCase())) return state;
      const ids=new Set(group.map(p=>String(p.id??"")).filter(Boolean));
      // An ID shared by unrelated SKUs is ambiguous: do not rewrite its history.
      if(parts.some(p=>!group.includes(p) && ids.has(String(p.id)))) return state;
      const keepId=survivor.id || mergedId;
      if(!keepId) return state;
      const remap=partId=>ids.has(String(partId))?keepId:partId;
      const remapUsed=items=>Array.isArray(items)?items.map(item=>item && typeof item==="object"?{...item,partId:item.partId!=null?remap(item.partId):item.partId,inventoryPartId:item.inventoryPartId!=null?remap(item.inventoryPartId):item.inventoryPartId}:item):items;
      return {...state,
        parts:parts.flatMap((p,i)=>!group.includes(p)?[p]:i===keepIndex?[{...survivor,id:keepId,qty:finalQty}]:[]),
        workOrders:(state.workOrders||[]).map(w=>({...w,partsUsed:remapUsed(w.partsUsed),parts:remapUsed(w.parts)})),
        pmTasks:(state.pmTasks||[]).map(t=>({...t,parts:remapUsed(t.parts)})),
      };
    }
    case "DELETE_PART":   return { ...state, parts: state.parts.filter(p => String(p.id)!==String(payload)) };
    case "ADD_LUBRICANT": return { ...state, lubricants:[payload,...(state.lubricants||[])] };
    case "UPDATE_LUBRICANT": return { ...state, lubricants:(state.lubricants||[]).map(l=>l.id===payload.id?payload:l) };
    case "DELETE_LUBRICANT": return { ...state, lubricants:(state.lubricants||[]).filter(l=>l.id!==payload) };
    case "CONSUME_PARTS": {
      let parts = [...state.parts];
      (payload||[]).forEach(({partId,qty})=>{ parts = parts.map(p => p.id===partId ? {...p,qty:Math.max(0,(p.qty||0)-(+qty||0))} : p); });
      return { ...state, parts };
    }
    case "UPDATE_PM":     return { ...state, preventiveMaintenance: state.preventiveMaintenance.map(p => p.id===payload.id ? payload : p) };
    case "ADD_PM":        return { ...state, preventiveMaintenance: [...state.preventiveMaintenance, payload] };
    case "ADD_PM_SCHEDULE":
    case "ADD_PM_SCHEDULES": {
      const repaired=repairPMScheduleIds(state);
      const pmSchedules=[...(repaired.pmSchedules||[])];
      const keys=new Set(pmSchedules.map(pmAssignmentKey));
      const ids=new Set(pmSchedules.map(row=>String(row.id)));
      const incoming=type==="ADD_PM_SCHEDULES" ? payload : [payload];
      (incoming||[]).forEach(item=>{
        if(!item || item.equipmentId==null || item.equipmentId==="") return;
        if(type==="ADD_PM_SCHEDULES" && (item.taskId==null || item.taskId==="")) return;
        const key=pmAssignmentKey(item);
        if(keys.has(key)) return;
        const id=item.id && !ids.has(String(item.id)) ? item.id : genId("SCH");
        pmSchedules.push(stampLocation({...item,id},repaired));
        keys.add(key); ids.add(String(id));
      });
      return {...repaired,pmSchedules};
    }
    case "UPDATE_PM_SCHEDULE": {
      const repaired=repairPMScheduleIds(state);
      const rows=repaired.pmSchedules||[];
      if(rows.some(row=>String(row.id)!==String(payload.id) && pmAssignmentKey(row)===pmAssignmentKey(payload))) return repaired;
      return {...repaired,pmSchedules:rows.map(row=>String(row.id)===String(payload.id)?payload:row)};
    }
    case "DELETE_PM_SCHEDULE": {
      const repaired=repairPMScheduleIds(state);
      const rows=repaired.pmSchedules||[];
      const index=rows.findIndex(row=>String(row.id)===String(payload));
      return index<0 ? repaired : {...repaired,pmSchedules:rows.filter((_,i)=>i!==index)};
    }
    case "ADD_PM_TASK":       return { ...state, pmTasks: [...(state.pmTasks||[]), payload] };
    case "UPDATE_PM_TASK":    return { ...state, pmTasks: (state.pmTasks||[]).map(t=>t.id===payload.id?payload:t) };
    case "DELETE_PM_TASK":    return { ...state, pmTasks: (state.pmTasks||[]).filter(t=>t.id!==payload) };
    case "ADD_INSPECTION_TASK":       return { ...state, inspectionTasks: [...(state.inspectionTasks||[]), payload] };
    case "UPDATE_INSPECTION_TASK":    return { ...state, inspectionTasks: (state.inspectionTasks||[]).map(t=>t.id===payload.id?payload:t) };
    case "DELETE_INSPECTION_TASK":    return { ...state, inspectionTasks: (state.inspectionTasks||[]).filter(t=>t.id!==payload) };
    case "ADD_INSPECTION_SCHEDULE":   return { ...state, inspectionSchedules: [...(state.inspectionSchedules||[]), payload] };
    case "UPDATE_INSPECTION_SCHEDULE":return { ...state, inspectionSchedules: (state.inspectionSchedules||[]).map(s=>s.id===payload.id?payload:s) };
    case "DELETE_INSPECTION_SCHEDULE":return { ...state, inspectionSchedules: (state.inspectionSchedules||[]).filter(s=>s.id!==payload) };
    case "ADD_INV":       return { ...state, inventoryItems: [...(state.inventoryItems||[]), payload] };
    case "UPDATE_INV":    return { ...state, inventoryItems: (state.inventoryItems||[]).map(i => i.id===payload.id ? payload : i) };
    case "DELETE_INV":    return { ...state, inventoryItems: (state.inventoryItems||[]).filter(i => i.id!==payload) };
    case "ADD_FUEL_CONTAINER": return { ...state, fuelContainers:[payload, ...(state.fuelContainers||[])] };
    case "UPDATE_FUEL_CONTAINER": return { ...state, fuelContainers:(state.fuelContainers||[]).map(c=>c.id===payload.id?payload:c) };
    case "DELETE_FUEL_CONTAINER": return { ...state, fuelContainers:(state.fuelContainers||[]).filter(c=>c.id!==payload), fuelReadings:(state.fuelReadings||[]).filter(r=>r.containerId!==payload) };
    case "ADD_FUEL_READING": return { ...state, fuelReadings:[payload, ...(state.fuelReadings||[])] };
    case "UPDATE_FUEL_READING": return { ...state, fuelReadings:(state.fuelReadings||[]).map(r=>r.id===payload.id?payload:r) };
    case "DELETE_FUEL_READING": return { ...state, fuelReadings:(state.fuelReadings||[]).filter(r=>r.id!==payload) };
    case "UPDATE_PROFILE":return { ...state, profile: payload };
    case "UPDATE_WO_SETTINGS": return { ...state, woSettings: payload };
    case "ADD_TECH":      return { ...state, technicians: [...(state.technicians||[]), payload] };
    case "UPDATE_TECH":   return { ...state, technicians: (state.technicians||[]).map(t => t.id===payload.id ? payload : t) };
    case "ADD_CATEGORY":  return { ...state, categories: [...new Set([...(state.categories||[]), payload])] };
    case "ADD_USAGE_LOG": return { ...state, usageLogs: [...(state.usageLogs||[]), payload] };
    case "UPDATE_USAGE_LOG": return { ...state, usageLogs: (state.usageLogs||[]).map(u=>u.id===payload.id?{...u,...payload}:u) };
    case "DELETE_USAGE_LOG": return { ...state, usageLogs: (state.usageLogs||[]).filter(u=>u.id!==payload) };
    case "MIGRATE_LEGACY_TO_SINGLE_LOCATION": {
      return migrateLegacyDataToSingleLocation(state);
    }
    case "ASSIGN_LEGACY_TO_FACILITY": {
      const facilityId = payload?.facilityId || state.activeLocationId;
      if(!facilityId || facilityId === "__all") return state;
      const facilityName = locationNameForId(state, facilityId);
      const target = normalizeMaintForgeLocations(state).find(f => f.id === facilityId || f.name === facilityId) || { id:facilityId, name:facilityName };
      const stamp = list => stampRecordsToLocation(list, state, target);
      return {
        ...state,
        equipment: stamp(state.equipment),
        workOrders: stamp(state.workOrders),
        parts: stamp(state.parts),
    lubricants: stamp(state.lubricants),
        inventoryItems: stamp(state.inventoryItems),
        technicians: stamp(state.technicians),
        usageLogs: stamp(state.usageLogs),
        preventiveMaintenance: stamp(state.preventiveMaintenance),
        pmTasks: stamp(state.pmTasks),
        pmSchedules: stamp(state.pmSchedules),
        inspectionTasks: stamp(state.inspectionTasks),
        inspectionSchedules: stamp(state.inspectionSchedules),
        fuelContainers: stamp(state.fuelContainers),
        fuelReadings: stamp(state.fuelReadings),
        workOrderRequests: stamp(state.workOrderRequests),
        legacyRepairNote:{ facilityId, facilityName, date:today() },
      };
    }
    case "SET_ACTIVE_LOCATION": return { ...state, activeLocationId:(state.locations||[])[0]?.id || MAINTFORGE_SINGLE_SITE_ID };
    case "ADD_AREA": {
      const name = String(payload?.name || payload || "").trim();
      if(!name) return state;
      const facilityId = payload?.facilityId || state.activeLocationId || "";
      const existing = normalizeMaintForgeAreas(state, facilityId);
      if(existing.some(a=>a.name.toLowerCase()===name.toLowerCase())) return state;
      const area = { id: payload?.id || `AREA-${Date.now()}`, name, facilityId, active:true };
      const nextAreas = [...(state.areas||[]), area];
      return { ...state, areas:nextAreas, settings:{ ...(state.settings||{}), areas:nextAreas } };
    }
    case "ADD_LOCATION": return state;
    case "ENSURE_CURRENT_ORG_ADMIN": {
      return ensureCurrentOrganizationAdmin(state, payload);
    }
    case "UPSERT_ORG_USER": {
      const email = normalizeEmail(payload?.email);
      if(!email) return state;
      const nextUser = {
        id:payload.id || payload.userId || `USER-${Date.now()}`,
        ...payload,
        email,
        role:normalizeRole(payload.role),
        status:payload.status || "Active",
        facilityIds:Array.isArray(payload.facilityIds) ? payload.facilityIds : (payload.locationId ? [payload.locationId] : []),
        updatedAt:new Date().toISOString(),
      };
      const username = normalizeUsername(nextUser.username);
      const users = normalizeOrgUsers(state).filter(u => normalizeEmail(u.email) !== email && (!username || normalizeUsername(u.username) !== username));
      return { ...state, organizationUsers:[nextUser, ...users] };
    }
    case "REMOVE_ORG_USER": {
      const email = normalizeEmail(payload?.email || payload);
      const username = normalizeUsername(payload?.username || payload);
      if(!email && !username) return state;
      const users = normalizeOrgUsers(state).filter(u => normalizeEmail(u.email) !== email && normalizeUsername(u.username) !== username);
      return { ...state, organizationUsers:users };
    }
    case "ADD_USER_INVITE": {
      const email = normalizeEmail(payload?.email);
      if(!email) return state;
      const existingUser = normalizeOrgUsers(state).some(u => normalizeEmail(u.email) === email);
      if(existingUser) return state;
      const invite = { id:`INV-${Date.now()}`, status:"Pending", created:today(), ...payload, email, role:normalizeRole(payload?.role) };
      const existingInvites = (state.userInvites||[]).filter(inv => normalizeEmail(inv.email) !== email);
      return { ...state, userInvites:[invite, ...existingInvites] };
    }
    case "DELETE_USER_INVITE": {
      const idOrEmail = String(payload || "");
      return { ...state, userInvites:(state.userInvites||[]).filter(inv => inv.id !== idOrEmail && normalizeEmail(inv.email) !== normalizeEmail(idOrEmail)) };
    }
    case "MIGRATE_TEMPLATES": {
      const fromId = payload?.fromId; const toId = payload?.toId;
      if(!fromId || !toId || fromId===toId) return state;
      const toName = locationNameForId(state, toId);
      const fromName = locationNameForId(state, fromId);
      const migrationStamp = Date.now();
      const copyList = (list=[]) => migrationSourceItems(list, state, fromId)
        .map(item => {
          const copy = deepClonePlain(item);
          return {
            ...copy,
            id:`${item.id || genId("TPL")}-COPY-${migrationStamp}-${Math.random().toString(36).slice(2,6)}`,
            locationId:toId,
            locationName:toName,
            location:toName,
            copiedFrom:item.id||"",
            copiedFromLocationId:fromId,
            copiedFromLocationName:fromName,
            copiedDate:today(),
            independentCopy:true,
            assignedEquipmentIds:[],
            equipmentId:"",
            equipmentIds:[],
          };
        });
      const pmCopies = payload.pmTasks ? copyList(state.pmTasks) : [];
      const inspectionCopies = payload.inspectionTasks ? copyList(state.inspectionTasks) : [];
      const generalCopies = payload.tasks ? copyList(state.preventiveMaintenance) : [];
      return {
        ...state,
        pmTasks: payload.pmTasks ? [...(state.pmTasks||[]), ...pmCopies] : state.pmTasks,
        inspectionTasks: payload.inspectionTasks ? [...(state.inspectionTasks||[]), ...inspectionCopies] : state.inspectionTasks,
        preventiveMaintenance: payload.tasks ? [...(state.preventiveMaintenance||[]), ...generalCopies] : state.preventiveMaintenance,
        lastMigrationResult:{
          date:today(),
          fromId, toId, fromName, toName,
          pmTasks:pmCopies.length,
          inspectionTasks:inspectionCopies.length,
          tasks:generalCopies.length,
          total:pmCopies.length + inspectionCopies.length + generalCopies.length,
        },
      };
    }
    case "UPDATE_SETTINGS": {
      const normalizedLocations = normalizeMaintForgeLocations({ ...state, settings:payload });
      const normalizedAreas = normalizeMaintForgeAreas({ ...state, settings:payload, locations:normalizedLocations });
      const next = {
        ...state,
        settings: { ...payload, locations:normalizedLocations, areas:normalizedAreas },
        locations: normalizedLocations,
        areas: normalizedAreas
      };
      return autoAssignLegacyDataToDefaultLocation(next);
    }
    case "COMPLETE_SETUP": {
      const base = { ...state, settings: payload.settings, profile: payload.profile, technicians: payload.technicians, categories: payload.categories, setupComplete: true, organization:{ ...(state.organization||{}), name:payload.settings?.companyName||"" } };
      const locs = normalizeMaintForgeLocations(base);
      return autoAssignLegacyDataToDefaultLocation({ ...base, locations:locs, activeLocationId:locs[0]?.id || "__all" });
    }
    case "RESET_SETUP":     return { ...state, setupComplete: false };
    default: return state;
  }
}

const genId = p => ["PT","IS","SCH","PMT","LUB"].includes(p) ? `${p}-${crypto.randomUUID()}` : `${p}-${String(Date.now()).slice(-5)}`;
const today = () => new Date().toISOString().split("T")[0];
const isValidISODate = (value) => /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) && !Number.isNaN(new Date(`${value}T00:00:00Z`).getTime()) && new Date(`${value}T00:00:00Z`).toISOString().slice(0,10) === String(value);
function printablePartNameWithNumber(part) {
  const name = String(part?.name || part?.partName || part?.description || "—").trim();
  const num = String(part?.partNumber || part?.number || part?.partNo || part?.sku || "").trim();
  return num && num.toLowerCase() !== name.toLowerCase() ? `${name} (${num})` : name;
}

function normalizeStepLines(value) {
  if(Array.isArray(value)) {
    return value
      .map(item => typeof item === "string" ? item : (item?.step || item?.text || item?.name || ""))
      .map(x => String(x || "").trim())
      .filter(Boolean);
  }
  return String(value || "")
    .split(/\r?\n|\s*,\s*(?=\S)/)
    .map(x => x.trim())
    .filter(Boolean);
}

function buildNumberedStepsText(value) {
  return normalizeStepLines(value).map((step, i) => `${i + 1}. ${step}`).join("\n");
}

function genNextWOId(workOrders, equipmentId, prefix="") {
  const base = String(equipmentId || "EQ").trim() || "EQ";
  const escapedBase = base.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const tag = prefix ? `${prefix}` : "";
  const re = new RegExp(`^${escapedBase}-${tag}(\\d+)$`, "i");
  const used = (workOrders || []).map(w => {
    const m = String(w.id || "").match(re);
    return m ? parseInt(m[1], 10) : 0;
  }).filter(n => Number.isFinite(n) && n > 0);
  const next = used.length ? Math.max(...used) + 1 : 1;
  return `${base}-${tag}${String(next).padStart(2, "0")}`;
}


const CLOSED_WO_STATUSES = new Set(["Completed", "Closed", "Cancelled", "Canceled"]);
const isOpenWOStatus = (status) => !CLOSED_WO_STATUSES.has(String(status || "Open"));
const firstText = (...vals) => vals.map(v => String(v ?? "").trim()).find(Boolean) || "";
const workOrderDescription = (w={}) => firstText(
  w.faultDescription,
  w.repairComplaint,
  w.description,
  w.problem,
  w.issue,
  w.complaint,
  w.findings,
  w.inspectionFindings,
  w.correctiveAction,
  w.serviceChecklist,
  w.title,
  w.notes,
  w.mechanicNotes
);
const workOrderFaultDate = (w={}) => firstText(w.faultDate, w.date, w.created, w.opened, w.reportedDate, w.due);
const workOrderNumber = (w={}) => firstText(w.id, w.woNumber, w.number, "WO");
const workOrderEquipmentId = (w={}) => firstText(w.equipment, w.equipmentId, w.eqId, w.assetId);
const openWorkOrdersForEquipment = (state={}, eqId="") => (state.workOrders || [])
  .filter(w => workOrderEquipmentId(w) === String(eqId) && isOpenWOStatus(w.status))
  .sort((a,b)=>String(workOrderFaultDate(b)).localeCompare(String(workOrderFaultDate(a))));
const equipmentFaultInfo = (state={}, eq={}) => {
  const wos = openWorkOrdersForEquipment(state, eq.id);
  const primary = wos.find(w => workOrderDescription(w) || workOrderFaultDate(w)) || {};
  const faultDate = firstText(eq.faultDate, eq.deadlineDate, eq.deficiencyDate, eq.statusDate, workOrderFaultDate(primary));
  const description = firstText(eq.faultDescription, eq.deficiencyDescription, eq.statusDescription, eq.fault, eq.issue, eq.problem, eq.description, workOrderDescription(primary));
  return {
    faultDate,
    description,
    openWOs: wos.map(w => `${workOrderNumber(w)} (${w.status || "Open"})`).join(", "),
    openWOCount: wos.length,
    primaryWO: primary
  };
};
const equipmentLabel = (state={}, id="") => {
  const eq = (state.equipment || []).find(e => String(e.id) === String(id));
  return eq ? `${eq.name || eq.nomenclature || "Equipment"} (${eq.id})` : (id || "—");
};
const equipmentNumber = (item={}, fallback="") => firstText(item.id, item.equipment, item.equipmentId, item.eqId, fallback, "—");
const equipmentNameById = (state={}, id="") => {
  const eq = (state.equipment || []).find(e => String(e.id) === String(id));
  return eq ? (eq.name || eq.nomenclature || "") : "";
};
const equipmentReportLabel = (state={}, id="") => {
  const num = firstText(id, "—");
  const name = equipmentNameById(state, num);
  return name ? `${num} - ${name}` : num;
};
const htmlEscape = v => String(v ?? "").replace(/[&<>\"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[ch]));
const workOrderBrandFontSize = (name="") => {
  const len = String(name || "").trim().length;
  if(len > 72) return 10.5;
  if(len > 62) return 11.5;
  if(len > 52) return 12.5;
  if(len > 44) return 13.5;
  if(len > 36) return 15;
  if(len > 24) return 17;
  if(len > 12) return 19;
  return 21;
};
const workOrderLocationFontSize = (name="") => {
  const len = String(name || "").trim().length;
  if(len > 64) return 8.5;
  if(len > 52) return 9.5;
  if(len > 40) return 10.5;
  if(len > 28) return 11.5;
  return 12.5;
};

const workOrderLocationIdForBranding = (state={}, wo={}, eq={}) => {
  const locations = normalizeMaintForgeLocations(state);
  const findLocation = (value) => {
    const raw = String(value ?? "").trim();
    if(!raw || raw === "__all") return null;
    const low = raw.toLowerCase();
    return locations.find(loc =>
      String(loc.id || "").toLowerCase() === low ||
      String(loc.name || "").toLowerCase() === low ||
      String(loc.location || "").toLowerCase() === low ||
      String(loc.siteName || "").toLowerCase() === low
    ) || null;
  };
  const candidates = [
    wo.locationId, wo.facilityId, eq.locationId, eq.facilityId,
    wo.locationName, wo.facilityName, wo.location, wo.facility, wo.siteName, wo.site,
    eq.locationName, eq.facilityName, eq.location, eq.facility, eq.siteName, eq.site,
  ];
  for(const value of candidates) {
    const loc = findLocation(value);
    if(loc?.id) return loc.id;
  }
  const activeId = state.activeLocationId || "__all";
  if(activeId && activeId !== "__all") {
    const loc = findLocation(activeId);
    if(loc?.id) return loc.id;
    return activeId;
  }
  if(locations.length === 1) return locations[0].id;
  return "__all";
};

const resolveWorkOrderBrandLogo = (state={}, wo={}, eq={}) => {
  return resolveMaintForgeLogo(state, workOrderLocationIdForBranding(state, wo, eq));
};


const csvEscape = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
const downloadCSV = (filename, rows=[]) => {
  if(!rows.length){ alert("No data available to export."); return; }
  const headers = Object.keys(rows[0]);
  const csv = [headers.map(csvEscape).join(","), ...rows.map(r=>headers.map(h=>csvEscape(r[h])).join(","))].join("\n");
  const blob = new Blob([csv], { type:"text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename.endsWith(".csv") ? filename : `${filename}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
};
const rowsToDataUri = rows => {
  if(!rows?.length) return "";
  const headers = Object.keys(rows[0]);
  const csv = [headers.map(csvEscape).join(","), ...rows.map(r=>headers.map(h=>csvEscape(r[h])).join(","))].join("\n");
  return `data:text/csv;charset=utf-8,${encodeURIComponent(csv)}`;
};

function printCustomizePanelHtml(layoutType="Report") {
  return "";
}


const reportButtonsHtml = (rows=[], title="report") => {
  const dataUri = rowsToDataUri(rows);
  const safeTitle = String(title || "report").toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"") || "report";
  const wordHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${safeTitle}</title></head><body>${document?.body?.innerHTML || ""}</body></html>`;
  const wordUri = `data:application/msword;charset=utf-8,${encodeURIComponent(wordHtml)}`;
  return `<br><div style="position:sticky;bottom:0;z-index:9999;display:flex;gap:8px;flex-wrap:wrap;margin-top:10px;padding:10px;background:rgba(255,255,255,.96);border-top:1px solid #d1d5db">
    <button onclick="if(history.length>1){history.back()}else{window.close()}" style="padding:8px 20px;background:#fff;color:#1a1a2e;border:1px solid #1a1a2e;border-radius:6px;cursor:pointer">← Close / Back</button>
    <button onclick="window.print()" style="padding:8px 20px;background:#1a1a2e;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Share PDF</button>
    ${dataUri ? `<a href="${dataUri}" download="${safeTitle}.csv" style="padding:8px 20px;background:#fff;color:#1a1a2e;border:1px solid #1a1a2e;border-radius:6px;text-decoration:none;font-family:Arial,sans-serif;font-size:13px">Download Excel CSV</a>` : ""}
    <a href="${wordUri}" download="${safeTitle}.doc" style="padding:8px 20px;background:#fff;color:#1a1a2e;border:1px solid #1a1a2e;border-radius:6px;text-decoration:none;font-family:Arial,sans-serif;font-size:13px">Download Word</a>
  </div>${printCustomizePanelHtml()}`;
};


const getInputHistory = (fieldKey) => {
  try { return JSON.parse(localStorage.getItem(`winMaintInputHistory:${fieldKey}`) || "[]"); }
  catch { return []; }
};
const saveInputHistory = (fieldKey, value) => {
  const v = String(value || "").trim();
  if(!v) return;
  try {
    const existing = getInputHistory(fieldKey).filter(x => x.toLowerCase() !== v.toLowerCase());
    localStorage.setItem(`winMaintInputHistory:${fieldKey}`, JSON.stringify([v, ...existing].slice(0, 30)));
  } catch {}
};
function SmartInput({ historyKey, value, onChange, onBlur, listId, extraOptions=[], ...props }) {
  const key = historyKey || props.name || props.placeholder || "general";
  const dlId = listId || `history-${key.replace(/[^a-z0-9_-]/gi, "-")}`;
  const [history, setHistory] = useState(()=>getInputHistory(key));
  const remember = (val) => {
    saveInputHistory(key, val);
    setHistory(getInputHistory(key));
  };
  return (
    <>
      <input
        {...props}
        list={dlId}
        value={value || ""}
        onChange={onChange}
        onBlur={(e)=>{ remember(e.target.value); onBlur?.(e); }}
        onKeyDown={(e)=>{ if(e.key === "Enter") remember(e.currentTarget.value); props.onKeyDown?.(e); }}
      />
      <datalist id={dlId}>{[...new Set([...(extraOptions||[]), ...history])].map(v=><option key={v} value={v} />)}</datalist>
    </>
  );
}

/* -- STATUS STYLES -- */
const statusStyle = {
  "Open":                          { color:T.accent, bg:"#eff6ff",  border:"#bfdbfe" },
  "In Progress":                   { color:T.amber, bg:"#fffbeb",  border:"#fcd34d" },
  "Completed":                     { color:T.green, bg:"#ecfdf5",  border:"#6ee7b7" },
  "Pending Diagnosis": { color:T.accent, bg:T.accentLt, border:T.border },
  "Pending Parts": { color:"#6b21a8", bg:"#faf5ff", border:"#e9d5ff" },
  "Pending Repair": { color:T.amber, bg:T.amberLt, border:T.border },
  "Ready for Final Inspection": { color:T.accent, bg:T.accentLt, border:T.border },
  "Closed": { color:T.green, bg:T.greenLt, border:T.border },
  "Awaiting Parts":                { color:"#6b21a8", bg:"#faf5ff",  border:"#e9d5ff" },
  "On Hold":                       { color:"#7f1d1d", bg:"#fef2f2",  border:"#fca5a5" },
  "Pending Diagnostic":            { color:"#0f766e", bg:"#f0fdfa",  border:"#99f6e4" },
  "Fully Operational":             { color:T.green, bg:"#ecfdf5",  border:"#6ee7b7" },
  "Operational with Deficiencies": { color:T.amber, bg:"#fffbeb",  border:"#fcd34d" },
  "Out of Service / Deadline":     { color:"#7f1d1d", bg:"#fef2f2",  border:"#fca5a5" },
  "No Status":                     { color:T.subtext, bg:"#f3f4f6",  border:"#d1d5db" },
  "Active":                        { color:T.green, bg:"#ecfdf5",  border:"#6ee7b7" },
  "Inactive":                      { color:T.subtext, bg:"#f3f4f6",  border:"#d1d5db" },
  "Out of Service":                { color:"#7f1d1d", bg:"#fef2f2",  border:"#fca5a5" },
  "OK":                            { color:T.green, bg:"#ecfdf5",  border:"#6ee7b7" },
  "Due Soon":                      { color:T.amber, bg:"#fffbeb",  border:"#fcd34d" },
  "Overdue":                       { color:"#7f1d1d", bg:"#fef2f2",  border:"#fca5a5" },
};
const equipmentStatusTipColor = (status) => {
  const normalized = status || "Fully Operational";
  if(normalized === "Out of Service / Deadline" || normalized === "Out of Service") return "#ef4444";
  if(normalized === "Operational with Deficiencies") return "#f59e0b";
  if(normalized === "Fully Operational") return "#22c55e";
  return T.borderHi;
};
const EquipmentStatusTip = ({ status, label, style={} }) => {
  const color = equipmentStatusTipColor(status);
  return (
    <span title={label || status || "Equipment status"} style={{ display:"inline-block", width:6, height:22, borderRadius:999, background:color, flexShrink:0, boxShadow:`0 0 0 1px ${color}22`, ...style }} />
  );
};

const EquipmentStatusNumberCell = ({ status, label, children, style={} }) => (
  <div style={{ position:"relative", minHeight:24, display:"flex", alignItems:"center", paddingLeft:15, ...style }}>
    <EquipmentStatusTip status={status} label={label || status} style={{ position:"absolute", left:0, top:"50%", transform:"translateY(-50%)" }} />
    <span>{children}</span>
  </div>
);

const MF_LAST_TAB_KEY = "maintforge:lastPage";
const MF_LAST_FACILITY_KEY = "maintforge:lastLocationId";
const readMFLocal = (key, fallback="") => {
  try { return localStorage.getItem(key) || fallback; } catch(e) { return fallback; }
};
const writeMFLocal = (key, value) => {
  try { localStorage.setItem(key, value || ""); } catch(e) {}
};

const priorityStyle = {
  "High":   { color:"#7f1d1d", bg:"#fef2f2", border:"#fca5a5" },
  "Medium": { color:"#78350f", bg:"#fff7ed", border:"#fdba74" },
  "Low":    { color:T.subtext, bg:"#f3f4f6", border:"#d1d5db" },
};
const notifColor = { wo:"#1e40af", pm:"#92400e", insp:"#065f46", stock:"#7f1d1d" };
const notifIcon  = { wo:"📋", pm:"🔧", insp:"🔍", stock:"📦" };

/* -- SHARED UI -- */
const Badge = ({ label, type="status" }) => {
  const raw = type==="priority" ? priorityStyle[label] : statusStyle[label];
  const isDark = T.bg === DARK_THEME.bg;
  const s = raw ? themedStatusStyle(raw) : null;
  if(!s) return <span style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{label}</span>;
  return (
    <span style={{ background:isDark ? s.bg : "transparent", color:s.color, border:`1.5px solid ${isDark ? s.border : s.color}`, borderRadius:4, padding:"2px 8px", fontSize:11, fontWeight:700, fontFamily:T.mono, whiteSpace:"nowrap" }}>
      {label}
    </span>
  );
};

const Card = ({ children, style={} }) => (
  <div className="mf-card" style={{ background:T.card, color:T.text, border:`1px solid ${T.border}`, borderRadius:16, padding:"18px 20px", boxShadow:T.shadow, minWidth:0, overflow:"visible", ...style }}>
    {children}
  </div>
);

const SectionHeading = ({ children, sub, action }) => (
  <div className="mf-section-heading" style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", marginBottom:16, flexWrap:"wrap", gap:10, minWidth:0 }}>
    <div>
      <h3 style={{ margin:0, fontFamily:T.sans, fontSize:15, fontWeight:700, color:T.text, letterSpacing:-.2 }}>{children}</h3>
      {sub && <p style={{ margin:"2px 0 0", fontFamily:T.sans, fontSize:12, color:T.muted }}>{sub}</p>}
    </div>
    {action}
  </div>
);

const inp = { width:"100%", minWidth:0, background:T.card, border:`1px solid ${T.border}`, borderRadius:12, padding:"10px 12px", color:T.text, fontSize:14, fontFamily:T.sans, boxSizing:"border-box", outline:"none", transition:"border-color .15s, box-shadow .15s", minHeight:42 };
const sel = { ...inp };

const Btn = ({ children, onClick, variant="primary", small, style={}, type="button" }) => {
  const styles = {
    primary: { background:T.accent, color:"#fff", border:"none" },
    secondary: { background:T.card, color:T.text, border:`1px solid ${T.border}` },
    danger: { background:T.card, color:T.red, border:`1px solid #fca5a5` },
    ghost: { background:"transparent", color:T.subtext, border:"none" },
  };
  return (
    <button className="mf-btn" type={type} onClick={onClick} style={{ ...styles[variant], padding:small?"8px 12px":"10px 16px", borderRadius:12, cursor:"pointer", fontSize:small?13:14, fontWeight:700, fontFamily:T.sans, display:"inline-flex", alignItems:"center", justifyContent:"center", gap:7, minHeight:small?38:44, minWidth:0, boxShadow:variant==="primary"?"0 8px 18px rgba(37,99,235,.18)":"none", ...style }}>
      {children}
    </button>
  );
};

const Field = ({ label, children, half }) => (
  <div className="mf-field" style={{ marginBottom:14, gridColumn:half?"span 1":"span 2", minWidth:0 }}>
    <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>{label}</label>
    {children}
  </div>
);

function Modal({ title, onClose, children, maxWidth=560, fullScreen=true, layer=2000 }) {
  const isFullScreen = fullScreen !== false;
  return (
    <div className="mf-modal-backdrop" style={{ position:"fixed", inset:0, background:"rgba(15,23,42,.56)", zIndex:layer, display:"flex", alignItems:"stretch", justifyContent:"center", padding:isFullScreen?8:16, backdropFilter:"blur(6px)", WebkitBackdropFilter:"blur(6px)" }}>
      <div className="mf-modal-panel" style={{ background:T.card, borderRadius:isFullScreen?14:18, border:`1px solid ${T.border}`, width:isFullScreen?"calc(100vw - 16px)":"100%", maxWidth:isFullScreen?"none":maxWidth, height:isFullScreen?"calc(100vh - 16px)":"auto", maxHeight:isFullScreen?"calc(100vh - 16px)":"92vh", overflowY:"auto", overflowX:"auto", boxShadow:"0 24px 80px rgba(15,23,42,.28)", minWidth:0 }}>
        <div className="mf-modal-header" style={{ padding:isFullScreen?"16px 24px":"16px 20px", borderBottom:`1px solid ${T.border}`, display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, position:"sticky", top:0, background:T.card, zIndex:3 }}>
          <h3 style={{ margin:0, fontFamily:T.sans, fontSize:17, fontWeight:900, color:T.text, minWidth:0, overflowWrap:"anywhere" }}>{title}</h3>
          <button aria-label="Close" onClick={onClose} style={{ background:T.grayLt, border:`1px solid ${T.border}`, color:T.subtext, fontSize:22, cursor:"pointer", lineHeight:1, padding:0, width:40, height:40, borderRadius:12, flex:"0 0 auto" }}>×</button>
        </div>
        <div className="mf-modal-body" style={{ padding:isFullScreen?"20px 24px":"18px 20px", minWidth:0 }}>{children}</div>
      </div>
    </div>
  );
}


function HelpCenter({ state, onClose }) {
  const isOwner = true;
  const isAdmin = true;
  const isMechanic = true;
  const facilityName = state.settings?.location || state.settings?.cityState || "Location";
  const glossary = [
    ["Company", "The company using this MaintForge workspace."],
    ["Location", "The single location for this company account."],
    ["Work Order", "A repair, service, or inspection record for equipment."],
    ["Inventory", "Parts and supplies received, used, and kept on hand."],
  ];
  const topics = [
    ["Company settings", "Open Settings to update the company name, location, contact information, company logo, labor rate, and defaults."],
    ["Manage equipment", "Open Equipment to add or edit equipment, usage type, status, area/building, attachments, and equipment details."],
    ["Manage inventory", "Open Parts or Equipment Inventory to manage parts, quantities, units, reorder levels, vendors, and linked items."],
    ["Preventative maintenance", "Open Preventative Maintenance to build PM tasks, assign them to equipment, and set time or usage triggers."],
    ["Inspections", "Open Inspections to create templates, add steps, assign them to equipment, and track due dates."],
    ["Create a work order", "Open Work Orders, choose equipment, enter the work details, priority, usage, parts, labor, pictures, and save."],
    ["Complete a work order", "Open the work order, enter work performed, labor, parts used, usage, notes, and mark it Completed."],
    ["Operator QR requests", "Operators scan the company QR without logging in, choose or type equipment, add a description and photos, then submit."],
    ["Fuel tracking", "Open Fuel Tracking, choose the container, enter readings or refills, and print reports when needed."],
    ["Reports and printing", "Reports use your company data. Printable work orders, equipment summaries, fuel reports, inventory reports, and combined reports can be printed from their sections."],
  ];
  return (
    <Modal title={`Help & Glossary — ${facilityName}`} onClose={onClose}>
      <div className="mf-admin-content" style={{ display:"grid", gap:14, minWidth:0 }}>
        <div style={{ padding:12, border:`1px solid ${T.border}`, borderRadius:10, background:`linear-gradient(135deg, ${T.card}, ${T.grayLt})` }}>
          <div style={{ fontWeight:800, color:T.text, marginBottom:4 }}>MaintForge help</div>
          <div style={{ fontSize:13, color:T.subtext, lineHeight:1.45 }}>Quick guidance for equipment, work orders, inventory, PM, inspections, fuel, reports, and QR requests.</div>
        </div>
        <div>
          <div style={{ fontSize:12, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.6, marginBottom:8 }}>Glossary</div>
          {glossary.map(([term,desc])=><div key={term} style={{ padding:"9px 0", borderBottom:`1px solid ${T.border}` }}><b style={{ color:T.text }}>{term}</b><div style={{ fontSize:12, color:T.subtext, lineHeight:1.4 }}>{desc}</div></div>)}
        </div>
        <div>
          <div style={{ fontSize:12, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.6, marginBottom:8 }}>How to</div>
          {topics.map(([title,desc])=><details key={title} style={{ border:`1px solid ${T.border}`, borderRadius:8, padding:10, marginBottom:8, background:T.surface }}><summary style={{ cursor:"pointer", fontWeight:800, color:T.text }}>{title}</summary><div style={{ fontSize:13, color:T.subtext, lineHeight:1.45, marginTop:8 }}>{desc}</div></details>)}
        </div>
      </div>
    </Modal>
  );
}

function LegacyDataRepairBanner() { return null; }

/* Reusable Document Uploader - handles attachments (PDF, images, etc.) stored as base64 */
function DocUploader({ documents=[], onChange, label="Documents", category, photoFriendly=false }) {
  const fileInput = useRef(null);
  const cameraInput = useRef(null);
  const photoInput = useRef(null);

  const addFiles = (fileList) => {
    const files = Array.from(fileList || []);
    if(files.length===0) return;
    Promise.all(files.map(f => new Promise((res,rej) => {
      const reader = new FileReader();
      reader.onload = () => res({
        id: `DOC${Date.now()}${Math.random().toString(36).substr(2,5)}`,
        name: f.name || `Photo-${new Date().toISOString().replace(/[:.]/g,"-")}.jpg`,
        type: f.type || "application/octet-stream",
        size: f.size || 0,
        data: reader.result,
        category: category||"General",
        uploaded: new Date().toISOString().split("T")[0],
      });
      reader.onerror = rej;
      reader.readAsDataURL(f);
    }))).then(newDocs => onChange([...(documents||[]), ...newDocs]));
  };
  const handleUpload = (e) => {
    addFiles(e.target.files);
    e.target.value = "";
  };
  const removeDoc = (id) => onChange(documents.filter(d=>d.id!==id));
  const openDoc = (doc) => {
    if(!doc?.data) return;
    const w = window.open(doc.data, "_blank");
    if(!w) alert("Allow pop-ups to view this attachment.");
  };
  const fmtSize = (b) => b<1024?`${b}B`:b<1024*1024?`${(b/1024).toFixed(1)}KB`:`${(b/1024/1024).toFixed(1)}MB`;
  return (
    <div className={photoFriendly?"mf-photo-uploader":""}>
      <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.subtext, marginBottom:8 }}>{label}</label>
      <input ref={fileInput} type="file" multiple onChange={handleUpload} style={{ display:"none" }} accept="image/*,application/pdf,.doc,.docx,.xls,.xlsx" />
      {photoFriendly && <input ref={cameraInput} type="file" onChange={handleUpload} style={{ display:"none" }} accept="image/*" capture="environment" />}
      {photoFriendly && <input ref={photoInput} type="file" multiple onChange={handleUpload} style={{ display:"none" }} accept="image/*" />}

      {photoFriendly ? (
        <div className="mf-photo-actions" style={{ display:"grid", gridTemplateColumns:"repeat(3,minmax(0,1fr))", gap:8 }}>
          <button type="button" onClick={()=>cameraInput.current?.click()} style={{ background:T.accent, border:`1px solid ${T.accent}`, borderRadius:9, padding:"11px 8px", color:"#fff", cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:800 }}>📷 Take Photo</button>
          <button type="button" onClick={()=>photoInput.current?.click()} style={{ background:T.card, border:`1px solid ${T.borderHi}`, borderRadius:9, padding:"11px 8px", color:T.text, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:800 }}>🖼 Photo Library</button>
          <button type="button" onClick={()=>fileInput.current?.click()} style={{ background:T.card, border:`1px solid ${T.borderHi}`, borderRadius:9, padding:"11px 8px", color:T.text, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:800 }}>📎 Files</button>
        </div>
      ) : (
        <button type="button" onClick={()=>fileInput.current?.click()} style={{ background:T.grayLt, border:`1px dashed ${T.border}`, borderRadius:6, padding:"10px 16px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600, width:"100%", textAlign:"center" }}>
          📎 Click to upload files (PDF, images, Office docs)
        </button>
      )}

      {(documents||[]).length > 0 && (
        <div className="mf-attachment-grid" style={{ marginTop:10, display:"grid", gridTemplateColumns:photoFriendly?"repeat(auto-fill,minmax(150px,1fr))":"1fr", gap:8 }}>
          {documents.map(doc=>{
            const isImage = doc.type?.startsWith("image") && doc.data;
            return <div key={doc.id} style={{ position:"relative", padding:isImage?6:"8px 10px", background:T.grayLt, borderRadius:9, border:`1px solid ${T.border}`, minWidth:0 }}>
              {isImage && <button type="button" onClick={()=>openDoc(doc)} style={{ width:"100%", border:0, background:"transparent", padding:0, cursor:"pointer" }}><img src={doc.data} alt={doc.name||"Work order photo"} style={{ display:"block", width:"100%", height:120, objectFit:"cover", borderRadius:7 }} /></button>}
              <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:6, marginTop:isImage?6:0 }}>
                <div style={{ minWidth:0, flex:1 }}>
                  <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.text, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap" }}>{isImage?"🖼️ ":"📎 "}{doc.name}</div>
                  <div style={{ fontFamily:T.mono, fontSize:9, color:T.muted }}>{fmtSize(doc.size||0)} · {doc.uploaded||""}</div>
                </div>
                <button type="button" onClick={()=>openDoc(doc)} style={{ background:"none", border:`1px solid ${T.border}`, borderRadius:6, padding:"4px 7px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:10, fontWeight:700 }}>View</button>
                <button type="button" onClick={()=>removeDoc(doc.id)} aria-label={`Remove ${doc.name}`} style={{ background:"none", border:"none", color:T.red, cursor:"pointer", fontSize:20, lineHeight:1, padding:"2px 4px" }}>×</button>
              </div>
            </div>;
          })}
        </div>
      )}
      {photoFriendly && <div style={{ marginTop:7, fontFamily:T.sans, fontSize:10, color:T.muted }}>On a phone, Take Photo opens the rear camera. You can also choose existing pictures or attach documents.</div>}
    </div>
  );
}


/* -- NOTIFICATION PANEL -- */
function NotifPanel({ notifications, dispatch, onClose }) {
  const unread = notifications.filter(n=>!n.read).length;
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNowTick(Date.now()), 30000);
    return () => clearInterval(id);
  }, []);
  void nowTick;
  return (
    <div style={{ position:"fixed", top:56, right:16, width:360, background:T.card, border:`1px solid ${T.border}`, borderRadius:10, zIndex:1500, boxShadow:T.shadowMd, overflow:"hidden" }}>
      <div style={{ padding:"12px 16px", borderBottom:`1px solid ${T.border}`, display:"flex", justifyContent:"space-between", alignItems:"center" }}>
        <span style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text }}>Notifications {unread>0 && <span style={{ background:T.accent, color:"#fff", borderRadius:10, padding:"1px 7px", fontSize:11, marginLeft:4 }}>{unread}</span>}</span>
        <div style={{ display:"flex", gap:8 }}>
          {unread>0 && <Btn small variant="ghost" onClick={()=>dispatch({type:"READ_ALL"})}>Mark all read</Btn>}
          <button onClick={onClose} style={{ background:"none", border:"none", color:T.muted, fontSize:18, cursor:"pointer" }}>×</button>
        </div>
      </div>
      <div style={{ maxHeight:380, overflowY:"auto" }}>
        {notifications.length===0 && <div style={{ padding:24, color:T.muted, textAlign:"center", fontFamily:T.sans, fontSize:13 }}>No notifications</div>}
        {notifications.map(n=>(
          <div key={n.id} onClick={()=>dispatch({type:"READ_NOTIF",payload:n.id})} style={{ padding:"12px 16px", borderBottom:`1px solid ${T.border}`, display:"flex", gap:10, cursor:"pointer", background:n.read?"#fff":"#f8faff" }}>
            <span style={{ fontSize:18, marginTop:1 }}>{notifIcon[n.type]}</span>
            <div style={{ flex:1 }}>
              <p style={{ margin:0, fontFamily:T.sans, fontSize:13, color:n.read?T.subtext:T.text, fontWeight:n.read?400:600, lineHeight:1.4 }}>{n.msg}</p>
              <p style={{ margin:"3px 0 0", fontFamily:T.mono, fontSize:11, color:T.muted }}>{formatNotificationTime(n)}</p>
            </div>
            {!n.read && <span style={{ width:7, height:7, borderRadius:"50%", background:T.accent, display:"block", marginTop:5, flexShrink:0 }}/>}
          </div>
        ))}
      </div>
    </div>
  );
}

/* -- HEADER -- */
function Header({ notifications, dispatch, currentPage, onMenuToggle, settings={} }) {
  const [showNotif, setShowNotif] = useState(false);
  const unread = notifications.filter(n=>!n.read).length;
  return (
    <>
      <header style={{ position:"sticky", top:0, zIndex:1000, background:T.card, borderBottom:`1px solid ${T.border}`, padding:"0 20px", height:56, display:"flex", alignItems:"center", justifyContent:"space-between", boxShadow:"0 1px 0 #e1e4e8" }}>
        <div style={{ display:"flex", alignItems:"center", gap:14 }}>
          {/* Hamburger */}
          <button onClick={onMenuToggle} style={{ background:"none", border:`1px solid ${T.border}`, borderRadius:7, padding:"7px 9px", cursor:"pointer", display:"flex", flexDirection:"column", gap:4, alignItems:"center", justifyContent:"center" }}>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
          </button>
          <div className="mf-header-divider" style={{ width:1, height:28, background:T.border }} />
          <div>
            <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, letterSpacing:-.3, lineHeight:1.2 }}>MaintForge</div>
            <div style={{ fontFamily:T.sans, fontSize:10, color:T.muted, letterSpacing:.3 }}>{settings.department || ""}</div>
          </div>
          {currentPage && (
            <>
              <span style={{ color:T.border, fontSize:18 }}>›</span>
              <span style={{ fontFamily:T.sans, fontSize:13, color:T.subtext, fontWeight:500 }}>{currentPage}</span>
            </>
          )}
        </div>
        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
          <button onClick={()=>setShowNotif(v=>!v)} style={{ position:"relative", background:"none", border:`1px solid ${T.border}`, borderRadius:7, cursor:"pointer", padding:"6px 8px", color:T.subtext, fontSize:16, display:"flex", alignItems:"center" }}>
            🔔
            {unread>0 && <span style={{ position:"absolute", top:-4, right:-4, minWidth:16, height:16, background:T.red, borderRadius:8, fontSize:10, color:"#fff", fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:T.mono, border:"2px solid #fff" }}>{unread}</span>}
          </button>
          <div style={{ display:"flex", alignItems:"center", gap:8, padding:"5px 10px", border:`1px solid ${T.border}`, borderRadius:7 }}>
            <div style={{ width:24, height:24, borderRadius:"50%", background:T.accent, display:"flex", alignItems:"center", justifyContent:"center", fontSize:11, color:"#fff", fontWeight:700, fontFamily:T.mono }}>JM</div>
            <span style={{ fontFamily:T.sans, fontSize:13, fontWeight:500, color:T.text }}>J. Martinez</span>
          </div>
        </div>
      </header>
      {showNotif && <NotifPanel notifications={notifications} dispatch={dispatch} onClose={()=>setShowNotif(false)} />}
    </>
  );
}

/* -- NAV -- */
const NAV = [
  { id:"dashboard",  icon:"▦",  label:"Dashboard" },
  { id:"workorders", icon:"📋", label:"Work Orders" },
  { id:"inspections", icon:"🔍", label:"Inspections" },
  { id:"equipment",  icon:"🚜", label:"Equipment" },
  { id:"inventory",  icon:"📋", label:"Equipment Inventory" },
  { id:"parts",      icon:"📦", label:"Parts / Lubricants Inventory" },
  { id:"pm",         icon:"🔧", label:"Preventive Maintenance" },
  { id:"reports_pm_schedule", icon:"📅", label:"Preventive Maintenance Schedule" },
  { id:"usage",      icon:"📊", label:"Usage Tracking" },
  { id:"fuel",       icon:"⛽", label:"Fuel Tracking" },
  { id:"spending",   icon:"💰", label:"Spending & Costs" },
  { id:"performance",icon:"📈", label:"Performance" },
];

const NAV_REPORTS = [
  { id:"reports_deadline",    icon:"🚨", label:"Deadline Equipment" },
  { id:"reports_parts_inv",   icon:"📦", label:"Parts Inventory Report" },

  { id:"reports_pm",          icon:"🔧", label:"PM Report" },
  { id:"reports_usage",       icon:"📊", label:"Usage Report" },
  { id:"reports_fuel",        icon:"⛽", label:"Fuel Report" },
  { id:"reports_spending",    icon:"💰", label:"Spending Reports" },
  { id:"reports_combined",    icon:"📑", label:"Combined Report" },
];

function SlideMenu({ tab, setTab, open, onClose, onSettings, companyName, profile }) {
  const defaultMenuGroups = [
    { key:"main", title:"Main Menu", items:NAV },
    { key:"reports", title:"Reports", items:NAV_REPORTS },
  ];
  const defaultOrder = defaultMenuGroups.flatMap(g=>g.items.map(n=>`${g.key}:${n.id}`));
  const [editMenu, setEditMenu] = useState(false);
  const [dragKey, setDragKey] = useState(null);
  const [menuOrder, setMenuOrder] = useState(()=>{
    try {
      const saved = JSON.parse(localStorage.getItem("winmaint_menu_order") || "null");
      if (Array.isArray(saved) && saved.length) {
        const next=saved.filter(k=>k!=="reports:reports_pm_schedule");
        if(!next.includes("main:reports_pm_schedule")&&next.includes("main:pm"))
          next.splice(next.indexOf("main:pm")+1,0,"main:reports_pm_schedule");
        return next;
      }
    } catch {}
    return defaultOrder;
  });

  useEffect(()=>{
    const valid = new Set(defaultOrder);
    setMenuOrder(prev=>{
      const kept = (Array.isArray(prev)?prev:[]).filter(k=>valid.has(k));
      const missing = defaultOrder.filter(k=>!kept.includes(k));
      const next = [...kept, ...missing];
      try { localStorage.setItem("winmaint_menu_order", JSON.stringify(next)); } catch {}
      return next;
    });
  }, []);

  const itemByKey = Object.fromEntries(defaultMenuGroups.flatMap(g=>g.items.map(item=>[`${g.key}:${item.id}`, { ...item, group:g.key, groupTitle:g.title }])));
  const orderedItems = menuOrder.map(k=>itemByKey[k]).filter(Boolean);

  const saveOrder = (next) => {
    setMenuOrder(next);
    try { localStorage.setItem("winmaint_menu_order", JSON.stringify(next)); } catch {}
  };
  const moveMenuItem = (key, direction) => {
    const idx = menuOrder.indexOf(key);
    const nextIdx = idx + direction;
    if (idx < 0 || nextIdx < 0 || nextIdx >= menuOrder.length) return;
    const next = [...menuOrder];
    [next[idx], next[nextIdx]] = [next[nextIdx], next[idx]];
    saveOrder(next);
  };
  const resetMenuOrder = () => saveOrder(defaultOrder);
  const handleDrop = (targetKey) => {
    if (!dragKey || dragKey === targetKey) return;
    const next = [...menuOrder];
    const from = next.indexOf(dragKey);
    const to = next.indexOf(targetKey);
    if (from < 0 || to < 0) return;
    next.splice(from, 1);
    next.splice(to, 0, dragKey);
    saveOrder(next);
    setDragKey(null);
  };

  const renderMenuButton = (n, idx) => {
    const active = tab===n.id;
    const key = `${n.group}:${n.id}`;
    return (
      <div key={key}
        draggable={editMenu}
        onDragStart={()=>editMenu && setDragKey(key)}
        onDragOver={(e)=>{ if(editMenu) e.preventDefault(); }}
        onDrop={()=>editMenu && handleDrop(key)}
        style={{ margin:"1px 8px", borderRadius:8, outline:editMenu && dragKey===key?`2px dashed ${T.accent}`:"none" }}>
        <button
          onClick={()=> editMenu ? null : (setTab(n.id), onClose())}
          style={{ display:"flex", alignItems:"center", gap:11, padding:"10px 12px", borderRadius:7, background:active?T.accentLt:(editMenu?"#f8fafc":"transparent"), border:editMenu?`1px dashed ${T.borderHi}`:"none", color:active?T.accent:T.subtext, cursor:editMenu?"grab":"pointer", fontFamily:T.sans, fontSize:14, fontWeight:active?600:400, textAlign:"left", width:"100%", transition:"background .12s" }}>
          {editMenu && <span style={{ fontSize:15, color:T.muted, cursor:"grab" }}>☰</span>}
          <span style={{ fontSize:16 }}>{n.icon}</span>
          <span style={{ flex:1 }}>{n.label}</span>
          {editMenu && (
            <span style={{ display:"flex", gap:4 }} onClick={(e)=>e.stopPropagation()}>
              <span title="Move up" onClick={()=>moveMenuItem(key, -1)} style={{ border:`1px solid ${T.border}`, borderRadius:6, padding:"1px 6px", background:T.card, cursor:"pointer" }}>↑</span>
              <span title="Move down" onClick={()=>moveMenuItem(key, 1)} style={{ border:`1px solid ${T.border}`, borderRadius:6, padding:"1px 6px", background:T.card, cursor:"pointer" }}>↓</span>
            </span>
          )}
        </button>
      </div>
    );
  };

  let lastGroup = null;
  return (
    <>
      {/* Backdrop */}
      {open && (
        <div onClick={onClose} style={{ position:"fixed", inset:0, background:"rgba(0,0,0,.35)", zIndex:1100, transition:"opacity .2s" }} />
      )}
      {/* Drawer */}
      <div style={{
        position:"fixed", top:0, left:0, bottom:0, width:editMenu?300:260,
        background:T.card, boxShadow:"4px 0 24px rgba(0,0,0,.12)",
        zIndex:1200, display:"flex", flexDirection:"column",
        transform: open?"translateX(0)":"translateX(-100%)",
        transition:"transform .25s cubic-bezier(.4,0,.2,1), width .18s",
      }}>
        {/* Drawer header — click to open Settings */}
        <div style={{ padding:"18px 20px 14px", borderBottom:`1px solid ${T.border}`, display:"flex", alignItems:"center", justifyContent:"space-between" }}>
          <button onClick={()=>{ if(!editMenu){ setTab("dashboard"); onClose(); } }} style={{ display:"flex", alignItems:"center", gap:10, background:"none", border:"none", cursor:editMenu?"default":"pointer", padding:0, textAlign:"left", flex:1 }}
            title={editMenu?"Finish menu editing first":"Go to Dashboard"}>
            <div style={{ width:34, height:34, background:T.accent, borderRadius:8, display:"flex", alignItems:"center", justifyContent:"center", fontSize:16, flexShrink:0 }}>⚙</div>
            <div>
              <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:700, color:T.text, lineHeight:1.2 }}>{companyName||"MaintForge"}</div>
              <div style={{ fontFamily:T.sans, fontSize:10, color:T.accent }}>{editMenu?"Menu reorder mode":"Tap to open Dashboard"}</div>
            </div>
          </button>
          <button onClick={onClose} style={{ background:"none", border:"none", fontSize:22, color:T.muted, cursor:"pointer", lineHeight:1, padding:0 }}>×</button>
        </div>

        {/* Nav items */}
        <div style={{ flex:1, overflowY:"auto", padding:"10px 0" }}>
          {editMenu && (
            <div style={{ margin:"0 12px 10px", padding:"10px", border:`1px solid ${T.border}`, borderRadius:9, background:T.grayLt, fontFamily:T.sans, fontSize:12, color:T.subtext, lineHeight:1.35 }}>
              Drag a section up or down, or use the arrow buttons. Your menu order saves automatically.
            </div>
          )}
          {orderedItems.map((n, idx)=>{
            const showTitle = n.group !== lastGroup;
            lastGroup = n.group;
            return (
              <React.Fragment key={`${n.group}:${n.id}:wrap`}>
                {showTitle && n.group === "reports" && (
                  <div style={{ margin:"14px 20px 6px", paddingTop:10, borderTop:`1px solid ${T.border}`, fontFamily:T.sans, fontSize:11, fontWeight:900, color:T.muted, textTransform:"uppercase", letterSpacing:.8 }}>
                    Reports
                  </div>
                )}
                {renderMenuButton(n, idx)}
              </React.Fragment>
            );
          })}
        </div>

        {/* Footer — user info / menu editor */}
        <div style={{ padding:"12px 20px", borderTop:`1px solid ${T.border}` }}>
          <button onClick={()=>setEditMenu(v=>!v)} style={{ width:"100%", marginBottom:10, display:"flex", alignItems:"center", justifyContent:"center", gap:8, border:`1px solid ${editMenu?T.accent:T.border}`, background:editMenu?T.accentLt:"#fff", color:editMenu?T.accent:T.subtext, borderRadius:8, padding:"8px 10px", fontFamily:T.sans, fontSize:13, fontWeight:700, cursor:"pointer" }}>
            ✏️ {editMenu?"Done organizing menu":"Organize menu"}
          </button>
          {editMenu && <button onClick={resetMenuOrder} style={{ width:"100%", marginBottom:10, border:`1px solid ${T.border}`, background:T.card, color:T.muted, borderRadius:8, padding:"7px 10px", fontFamily:T.sans, fontSize:12, fontWeight:600, cursor:"pointer" }}>Reset default order</button>}
          </div>
      </div>
    </>
  );
}

// Determine actual PM due state using current equipment readings and stored schedule triggers.
// Do not use cached schedule status labels as a source of truth.
function mfScheduleDue(schedule, state, asOf=today(), strictlyOverdue=false) {
  const asset=(state.equipment||[]).find(e=>String(e.id)===String(schedule.equipmentId)) ||
    (state.equipment||[]).flatMap(e=>e.attachments||[]).find(a=>String(a.id)===String(schedule.equipmentId)) || {};
  const logs=(state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(schedule.equipmentId));
  const triggers=Array.isArray(schedule.triggers)&&schedule.triggers.length ? schedule.triggers : [schedule];
  return triggers.some(t=>{
    const type=String(t.type||t.triggerType||schedule.triggerType||"").toLowerCase();
    if(type==="time" || type==="date" || (!type && (t.nextDueDate||schedule.nextDueDate))) {
      const due=t.nextDueDate||schedule.nextDueDate;
      return Boolean(due && (strictlyOverdue ? due<asOf : due<=asOf));
    }
    if(type==="hours" || type==="mileage" || type==="usage") {
      const due=Number(t.nextDueUsage ?? schedule.nextDueUsage);
      if(!Number.isFinite(due) || due<=0) return false;
      const key=(type==="usage"?(t.usageType||schedule.usageType):type)==="mileage"?"mileage":"hours";
      const raw=key==="mileage"?(asset.currentMileage??asset.mileage):(asset.currentHours??asset.hours);
      const readings=[Number(raw)||0, ...logs.map(l=>Number(l[key])||0)];
      return Math.max(...readings) >= due; // Meter-based due threshold is inclusive.
    }
    return false;
  });
}

// PM consolidation compares the actual stored due occurrence, never merely "both overdue".
// Multi-trigger assignments are intentionally excluded: an ambiguous trigger cannot be safely merged.
function mfPMOccurrenceKey(schedule) {
  const triggers=Array.isArray(schedule.triggers)&&schedule.triggers.length ? schedule.triggers : [schedule];
  if(!String(schedule.equipmentId??"").trim()||triggers.length!==1) return null;
  const t=triggers[0];
  const kind=String(t.type||t.triggerType||schedule.triggerType||"time").toLowerCase();
  if(kind==="time"||kind==="date") {
    const due=String(t.nextDueDate||schedule.nextDueDate||"").slice(0,10);
    return /^\d{4}-\d{2}-\d{2}$/.test(due) ? `${schedule.equipmentId}|date|${due}` : null;
  }
  const mode=kind==="usage"?String(t.usageType||schedule.usageType||"hours").toLowerCase():kind;
  if(mode!=="hours"&&mode!=="mileage") return null;
  const due=Number(t.nextDueUsage??schedule.nextDueUsage);
  return Number.isFinite(due)&&due>0 ? `${schedule.equipmentId}|${mode}|${due}` : null;
}

function dashboardOrder(ids,saved) {
  const order=[...new Set((Array.isArray(saved)?saved:[]).filter(id=>ids.includes(id)))];
  if(!order.length)return ids;
  for(const id of ids)if(!order.includes(id)){
    const prev=ids[ids.indexOf(id)-1];
    order.splice(prev?order.indexOf(prev)+1:0,0,id);
  }
  return order;
}
function DashboardEditor({items,layout,onSave,onCancel}) {
  const [draft,setDraft]=useState(layout);
  const [drag,setDrag]=useState(null);
  const list=useRef(null);
  const order=dashboardOrder(Object.keys(items),draft.order);
  const hidden=draft.hidden||[];
  const move=(from,to)=>{
    if(from===to||to<0||to>=order.length)return;
    const next=[...order];
    next.splice(to,0,...next.splice(from,1));
    setDraft({...draft,order:next});
  };
  const at=y=>{
    const rows=Array.from(list.current.children);
    const i=rows.findIndex(row=>y<row.getBoundingClientRect().bottom);
    return i===-1?rows.length-1:i;
  };
  return <div style={{maxWidth:580,margin:"0 auto 22px",padding:16,background:T.card,border:"1px solid "+T.border,borderRadius:12}}>
    <strong>Edit Dashboard</strong>
    <p style={{fontSize:13,color:T.subtext}}>Drag the grips to reorder sections. Check the ones you want to see on this device.</p>
    <div ref={list}>
      {order.map((id,i)=><div key={id} style={{display:"flex",alignItems:"center",gap:10,padding:"4px 8px",borderRadius:8,background:drag?.id===id?T.accentLt:T.card,boxShadow:drag?.to===i&&drag.id!==id?(drag.from<i?"inset 0 -3px ":"inset 0 3px ")+T.accent:"none"}}>
        <button type="button" aria-label={"Move "+items[id].title} title="Drag or use the up and down arrow keys"
          style={{touchAction:"none",userSelect:"none",fontSize:24,width:44,height:44,background:T.grayLt,color:T.subtext,border:0,borderRadius:8,cursor:drag?"grabbing":"grab"}}
          onPointerDown={e=>{if(!e.isPrimary||e.button!==0)return;e.currentTarget.setPointerCapture(e.pointerId);setDrag({id,from:i,to:i,pointer:e.pointerId})}}
          onPointerMove={e=>{if(drag?.pointer!==e.pointerId)return;const to=at(e.clientY);if(to!==drag.to)setDrag({...drag,to})}}
          onPointerUp={e=>{if(drag?.pointer===e.pointerId){move(i,at(e.clientY));setDrag(null)}}}
          onPointerCancel={()=>setDrag(null)} onLostPointerCapture={()=>setDrag(null)}
          onKeyDown={e=>{if(["ArrowUp","ArrowDown"].includes(e.key)){e.preventDefault();move(i,i+(e.key==="ArrowUp"?-1:1))}}}>⠿</button>
        <label style={{display:"flex",alignItems:"center",gap:10,flex:1,minHeight:44,fontSize:14,fontWeight:700}}>
          <input type="checkbox" style={{width:18,height:18,accentColor:T.accent}} checked={!hidden.includes(id)}
            onChange={e=>setDraft({...draft,hidden:e.target.checked?hidden.filter(x=>x!==id):[...hidden,id]})}/>
          {items[id].title}
        </label>
      </div>)}
    </div>
    <div style={{display:"flex",flexWrap:"wrap",gap:8,marginTop:16}}>
      <Btn variant="secondary" onClick={()=>setDraft({})}>Reset to default</Btn>
      <Btn variant="secondary" onClick={onCancel}>Cancel</Btn>
      <Btn onClick={()=>onSave({...draft,order})}>Save dashboard</Btn>
    </div>
  </div>;
}
function Dashboard({ state, dispatch, setTab, onSettings, preferenceKey="maintforge.dashboard.v2" }) {
  const wos = state.workOrders || [];
  const eqs = state.equipment || [];
  const parts = state.parts || [];
  const pmSchedules = state.pmSchedules || [];
  const inspectionSchedules = state.inspectionSchedules || [];
  const todayStr = today();
  const soon = new Date(); soon.setDate(soon.getDate() + 14);
  const soonStr = soon.toISOString().split("T")[0];
  const activeWOs = wos.filter(w => w.status !== "Completed");
  const overdueMaintenance = [
    ...pmSchedules.filter(x => mfScheduleDue(x,state,todayStr,true)),
    ...inspectionSchedules.filter(x => x.nextDueDate && x.nextDueDate < todayStr),
  ];
  const dueSoon = [
    ...pmSchedules.filter(x => !mfScheduleDue(x,state,todayStr) && x.nextDueDate && x.nextDueDate > todayStr && x.nextDueDate <= soonStr),
    ...inspectionSchedules.filter(x => x.nextDueDate && x.nextDueDate > todayStr && x.nextDueDate <= soonStr),
  ];
  const lowStock = parts.filter(p => getPartStockStatus(p) === "Low Stock");
  const recentActivity = [...(state.notifications || [])].sort((a,b)=>String(b.createdAt||b.time||"").localeCompare(String(a.createdAt||a.time||""))).slice(0,5);
  const fuelContainers = state.fuelContainers || [];
  const [spendPeriod, setSpendPeriod] = useState("month");
  const now = new Date();
  const spendingStart = (() => {
    if(spendPeriod === "fy") return new Date(now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear()-1, 9, 1);
    if(spendPeriod === "year") return new Date(now.getFullYear(), 0, 1);
    if(spendPeriod === "quarter") return new Date(now.getFullYear(), Math.floor(now.getMonth()/3)*3, 1);
    return new Date(now.getFullYear(), now.getMonth(), 1);
  })();
  const spendingWOs = wos.filter(w => {
    const raw = w.completed || w.completedDate || w.closedDate || w.created || w.createdAt;
    if(!raw) return false;
    const d = new Date(raw);
    return !Number.isNaN(d.getTime()) && d >= spendingStart && d <= now;
  });
  const spendingBreakdown = spendingWOs.reduce((sum,w)=>{
    const b=woCostBreakdown(w);
    sum.parts += b.parts; sum.labor += b.labor; sum.services += b.outsideServices;
    return sum;
  },{parts:0,labor:0,services:0});
  const spendingTotal = spendingBreakdown.parts + spendingBreakdown.labor + spendingBreakdown.services;
  const spendingLabel = spendPeriod === "fy" ? `FY${now.getFullYear()+(now.getMonth()>=9?1:0)}` : spendPeriod === "year" ? "This Year" : spendPeriod === "quarter" ? "This Quarter" : "This Month";
  const upcoming = [
    ...pmSchedules.map(x=>({...x,_kind:"PM"})),
    ...inspectionSchedules.map(x=>({...x,_kind:"Inspection"})),
  ].filter(x=>x.nextDueDate && x.nextDueDate >= todayStr).sort((a,b)=>String(a.nextDueDate).localeCompare(String(b.nextDueDate))).slice(0,6);
  const equipmentName = id => {
    const e=eqs.find(x=>String(x.id)===String(id));
    return e ? `${e.id} — ${e.name || e.nomenclature || "Equipment"}` : (id || "Equipment");
  };
  const go = tab => setTab && setTab(tab);
  const attention = [
    {label:"Overdue Maintenance",value:overdueMaintenance.length,tab:"pm",hint:"Needs action",color:T.red,bg:T.redLt},
    {label:"Due Soon",value:dueSoon.length,tab:"pm",hint:"Next 14 days",color:T.amber,bg:T.amberLt},
    {label:"Open Work Orders",value:activeWOs.length,tab:"workorders",hint:"Active work",color:T.accent,bg:T.accentLt},
    {label:"Low Stock",value:lowStock.length,tab:"parts",hint:"Parts to review",color:T.green,bg:T.greenLt},
  ];
  const actions = [
    {label:"+ Repair WO",tab:"workorders",intent:"repair"},
    {label:"+ Service WO",tab:"workorders",intent:"service"},
    {label:"+ Inspection WO",tab:"workorders",intent:"inspection"},
    {label:"+ Equipment",tab:"equipment"},
    {label:"+ Part",tab:"parts"},
    {label:"Update Usage",tab:"usage"},
    {label:"Fuel Entry",tab:"fuel"},
  ];
  const actionClick = a => {
    if(a.intent) try { sessionStorage.setItem("mf-new-wo-intent",a.intent); } catch {}
    go(a.tab);
  };
  const [editing,setEditing]=useState(false);
  const [layout,setLayout]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem(preferenceKey));
      return {order:saved?.order,hidden:Array.isArray(saved?.hidden)?saved.hidden:[]};
    }catch{return {}}
  });
  const saveLayout=next=>{
    try{localStorage.setItem(preferenceKey,JSON.stringify(next))}
    catch{alert("Dashboard preferences could not be saved. Check browser storage and try again.");return}
    setLayout(next);setEditing(false);
  };
  const tanks=fuelContainers.map(tank=>{
    const r=latestFuelReading(state,tank.id);
    const gallons=Number(r?.gallons);
    const known=r&&r.gallons!=null&&r.gallons!==""&&Number.isFinite(gallons);
    const pct=known&&Number(tank.capacity)>0?fuelPercent(tank,gallons):null;
    const [color,bg]=pct==null?[T.muted,T.grayLt]:pct<=25?[T.red,T.redLt]:pct<75?[T.amber,T.amberLt]:[T.green,T.greenLt];
    const amount=known?gallons.toLocaleString()+" gal":"No reading";
    return {id:tank.id,label:tank.name||tank.fuelType||"Fuel Tank",tab:"fuel",color,bg,
      value:pct==null?(known?amount:"—"):Math.round(pct)+"%",
      hint:[tank.name?tank.fuelType:null,pct==null?(known?"Capacity unset":amount):amount+" / "+Number(tank.capacity).toLocaleString()+" gal"].filter(Boolean).join(" · ")};
  });
  const cardRow=(title,cards)=><>
    <div style={{fontSize:12,fontWeight:900,color:T.subtext,textTransform:"uppercase",letterSpacing:.8,marginBottom:8}}>{title}</div>
    <div className="mf-metrics">
      {cards.map(c=><button key={c.id??c.label} onClick={()=>go(c.tab)} style={{minWidth:0,overflowWrap:"anywhere",textAlign:"left",padding:"15px 16px",border:`1px solid ${c.color}33`,borderTop:`3px solid ${c.color}`,borderRadius:12,background:c.bg,cursor:"pointer",boxShadow:"0 1px 2px rgba(0,0,0,.03)"}}><div style={{fontSize:26,fontWeight:900,color:c.color,lineHeight:1}}>{c.value}</div><div style={{fontSize:13,fontWeight:800,color:T.text,marginTop:7}}>{c.label}</div><div style={{fontSize:11,color:T.subtext,marginTop:3}}>{c.hint}</div></button>)}
    </div>
  </>;
  const items={
    attention:{title:"Needs Attention",view:cardRow("Needs Attention",attention)},
    ...(tanks.length?{fuel:{title:"Fuel Tanks",view:cardRow("Fuel Tanks",tanks)}}:{}),
    actions:{title:"Quick Actions",view:<>
    <div style={{fontSize:12,fontWeight:900,color:T.subtext,textTransform:"uppercase",letterSpacing:.8,margin:"0 0 8px"}}>Quick Actions</div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:9,marginBottom:0}}>
      {actions.filter(a=>a.tab!=="fuel"||(tanks.length&&!(layout.hidden||[]).includes("fuel"))).map((a,i)=><button key={a.label} onClick={()=>actionClick(a)} style={{minHeight:48,padding:"10px 12px",border:`1px solid ${i<3 ? T.accent : T.border}`,borderRadius:10,background:i<3 ? T.accentLt : T.card,color:i<3 ? T.accent : T.text,fontWeight:800,fontSize:12,cursor:"pointer",boxShadow:i<3?"0 1px 3px rgba(0,82,204,.08)":"none"}}>{a.label}</button>)}
    </div>
    </>},
    spending:{title:"Spending Snapshot",half:true,view:(
      <div style={{border:`1px solid ${T.border}`,borderRadius:14,background:T.card,padding:16}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:10,flexWrap:"wrap",marginBottom:14,flexWrap:"wrap"}}><div><div style={{fontSize:15,fontWeight:900}}>Spending Snapshot</div><div style={{fontSize:11,color:T.muted,marginTop:2}}>Maintenance spending at a glance</div></div><div style={{display:"flex",gap:4,flexWrap:"wrap",background:T.grayLt,padding:3,borderRadius:9}}>{[["month","Monthly"],["quarter","Quarterly"],["year","Yearly"],["fy","Fiscal Year"]].map(([v,l])=><button key={v} onClick={()=>setSpendPeriod(v)} style={{border:0,borderRadius:7,padding:"6px 8px",background:spendPeriod===v?T.card:"transparent",color:spendPeriod===v?T.accent:T.subtext,fontSize:10,fontWeight:900,cursor:"pointer",boxShadow:spendPeriod===v?"0 1px 2px rgba(0,0,0,.08)":"none"}}>{l}</button>)}</div></div>
        <div style={{fontSize:11,fontWeight:800,color:T.subtext}}>{spendingLabel}</div><div style={{fontSize:30,fontWeight:950,color:T.text,letterSpacing:-1,marginTop:3}}>{moneyFmt(spendingTotal)}</div><div style={{fontSize:10,color:T.muted,marginTop:2}}>{spendingWOs.length} work order{spendingWOs.length===1?"":"s"}</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:7,marginTop:14}}>{[["Parts",spendingBreakdown.parts,T.accent],["Labor",spendingBreakdown.labor,T.green],["Outside",spendingBreakdown.services,T.amber]].map(([label,value,color])=><div key={label} style={{padding:"9px 7px",borderRadius:9,background:T.grayLt,minWidth:0}}><div style={{fontSize:9,fontWeight:900,color,textTransform:"uppercase",letterSpacing:.4}}>{label}</div><div style={{fontSize:11,fontWeight:900,color:T.text,marginTop:4,overflow:"hidden",textOverflow:"ellipsis"}}>{moneyFmt(value)}</div></div>)}</div>
        <button onClick={()=>go("spending")} style={{border:0,background:"none",color:T.accent,fontSize:11,fontWeight:800,cursor:"pointer",padding:0,marginTop:13}}>View Spending & Costs →</button>
      </div>
    )},
    performance:{title:"Performance & Activity",view:(
    <PerformanceActivity state={state} compact onExpand={()=>go("performance")}/>
    )},
    upcoming:{title:"Upcoming Maintenance",half:true,view:(
      <div style={{border:`1px solid ${T.border}`,borderRadius:14,background:T.card,padding:16}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:10}}><div style={{fontSize:15,fontWeight:900}}>Upcoming Maintenance</div><button onClick={()=>go("pm")} style={{border:0,background:"none",color:T.accent,fontSize:11,fontWeight:800,cursor:"pointer"}}>View all</button></div>
        {!upcoming.length ? <div style={{padding:"20px 0",fontSize:12,color:T.muted}}>Nothing scheduled soon.</div> : upcoming.map((x,i)=><div key={`${x._kind}-${x.id||i}`} style={{padding:"10px 0",borderTop:i?`1px solid ${T.border}`:"none",display:"flex",justifyContent:"space-between",gap:12}}><div><div style={{fontSize:12,fontWeight:800,color:T.text}}>{equipmentName(x.equipmentId || x.equipment)}</div><div style={{fontSize:11,color:T.muted,marginTop:2}}>{x._kind} • {x.taskName || x.name || x.title || "Scheduled maintenance"}</div></div><div style={{fontSize:11,fontWeight:800,color:T.subtext,whiteSpace:"nowrap"}}>{x.nextDueDate}</div></div>)}
      </div>
    )},
    recent:{title:"Recent Activity",half:true,view:(
      <div style={{border:`1px solid ${T.border}`,borderRadius:14,background:T.card,padding:16}}>
        <div style={{fontSize:15,fontWeight:900,marginBottom:10}}>Recent Activity</div>
        {!recentActivity.length ? <div style={{padding:"20px 0",fontSize:12,color:T.muted}}>Activity will appear here as you use MaintForge.</div> : recentActivity.map((n,i)=><div key={n.id||i} style={{padding:"10px 0",borderTop:i?`1px solid ${T.border}`:"none"}}><div style={{fontSize:12,color:T.text,lineHeight:1.4}}>{n.msg || n.message || n.title || "MaintForge activity"}</div><div style={{fontSize:10,color:T.muted,marginTop:3}}>{n.createdAt || n.time || ""}</div></div>)}
      </div>
    )}
  };
  const visible=dashboardOrder(Object.keys(items),layout.order).filter(id=>!layout.hidden?.includes(id));
  return <div style={{maxWidth:1180,margin:"0 auto",paddingBottom:30,containerType:"inline-size"}}>
    <style>{`
      .mf-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px}
      .mf-dashboard-layout{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:20px 14px}
      .mf-dashboard-layout>section{min-width:0;grid-column:1/-1}
      .mf-dashboard-layout>section.mf-half{grid-column:span 1}
      @container (max-width:740px){.mf-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
      @container (max-width:620px){.mf-dashboard-layout>section.mf-half{grid-column:1/-1}}
      @container (max-width:290px){.mf-metrics{grid-template-columns:1fr}}
    `}</style>
    <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginBottom:16,flexWrap:"wrap"}}>
      {!editing&&<Btn variant="secondary" small onClick={()=>setEditing(true)}>Edit Dashboard</Btn>}
      {onSettings && <Btn variant="secondary" small onClick={onSettings}>Settings</Btn>}
    </div>
    {editing&&<DashboardEditor items={items} layout={layout} onCancel={()=>setEditing(false)} onSave={saveLayout}/>}
    {!visible.length&&!editing&&<p>Choose Edit Dashboard to show sections.</p>}
    <div className="mf-dashboard-layout">
      {visible.map((id,i)=>{
        let start=i;
        while(start>0&&items[visible[start-1]].half)start--;
        const half=items[id].half&&((i-start)%2===1||items[visible[i+1]]?.half);
        return <section key={id} aria-label={items[id].title} className={half?"mf-half":""}>{items[id].view}</section>;
      })}
    </div>
  </div>;
}

function WorkOrders({ state, dispatch, woSettings, initialWORequest, onConsumeWORequest, syncStatus="idle", lastSaveError=null, onRetrySave, draftScope="" }) {
  const maintenance=maintenanceModel(state);
  const [requestCloseout,closeoutDialog]=useMaintenanceCloseout(state);
  const [boardSearch,setBoardSearch]=useState("");
  const [followUp,setFollowUp]=useState(null),[followUpError,setFollowUpError]=useState("");
  const [statusDrafts,setStatusDrafts,,statusDraftError]=useSpreadsheetDrafts("maintforge.status-board.v1:"+(draftScope||spreadsheetDraftScope(state)));
  const openFollowUp=wo=>{setFollowUp({id:wo.id,waitingParts:wo.waitingParts||"",partsETA:wo.partsETA||"",estimatedCompletion:wo.estimatedCompletion||"",statusNote:wo.statusNote||"",...(statusDrafts[wo.id]||{})});setFollowUpError("");};
  const editFollowUp=(key,value)=>{const next={...followUp,[key]:value};setFollowUp(next);setStatusDrafts(prev=>({...prev,[next.id]:next}));setFollowUpError("");};
  const [showLubricantPicker,setShowLubricantPicker]=useState(false);
  const [lubricantPick,setLubricantPick]=useState({id:"",qty:"",unit:"qt"});
  const [showNewFluid,setShowNewFluid]=useState(false);
  const [newFluid,setNewFluid]=useState({name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",usedQty:"",usedUnit:"qt"});
  const lubricantToGallons=fluidQuantityGallons;
  const lubricantCostPerGal=fluidPurchaseCostPerGallon;
  const addLubricantLine=()=>{
    const l=(state.lubricants||[]).find(x=>String(x.id)===String(lubricantPick.id));
    if(!l)return alert("Select a lubricant or fluid.");
    const gallons=lubricantToGallons(lubricantPick.qty,lubricantPick.unit);
    if(!Number.isFinite(gallons)||gallons<=0)return alert("Enter a valid quantity in the selected unit.");
    if(gallons>(+l.onHand||0))return alert(`Only ${(+l.onHand||0).toFixed(2)} gal available.`);
    const qty=+lubricantPick.qty; const cost=gallons*lubricantCostPerGal(l);
    const line={kind:"lubricant",lubricantId:l.id,name:l.name,partNumber:l.grade||"",qty,unit:lubricantPick.unit,unitCost:qty>0?cost/qty:0,gallons,fluidCost:cost,availableGallons:+l.onHand||0};
    setForm(f=>({...f,partsUsed:[...(f.partsUsed||[]),line]}));
    setLubricantPick({id:"",qty:"",unit:"qt"}); setShowLubricantPicker(false);
  };

  const addNewFluidToWO=()=>{
    const f=newFluid;
    if(!String(f.name||"").trim()) return alert("Enter a lubricant name.");
    const containerGallons=lubricantToGallons(f.containerQty,f.containerUnit);
    const usedGallons=lubricantToGallons(f.usedQty,f.usedUnit);
    if(!Number.isFinite(containerGallons)||!Number.isFinite(usedGallons)||containerGallons<=0||usedGallons<=0||usedGallons>containerGallons+1e-9||!Number.isFinite(Number(f.totalPrice))||Number(f.totalPrice)<0) return alert("Enter valid received and used quantities and purchase cost (used cannot exceed received).");
    const item={id:genId("LUB"),name:String(f.name).trim(),type:f.type,grade:f.grade,containerQty:+f.containerQty,containerUnit:f.containerUnit,totalPrice:+f.totalPrice||0,onHand:containerGallons};
    dispatch({type:"ADD_LUBRICANT",payload:item});
    const cost=containerGallons>0?(+item.totalPrice||0)*usedGallons/containerGallons:0;
    setForm(prev=>({...prev,partsUsed:[...(prev.partsUsed||[]),{kind:"lubricant",lubricantId:item.id,name:item.name,partNumber:item.grade,qty:+f.usedQty,unit:f.usedUnit,gallons:usedGallons,unitCost:cost/(+f.usedQty),fluidCost:cost}]}));
    setNewFluid({name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",usedQty:"",usedUnit:"qt"});
    setShowNewFluid(false);
  };
  const [modal, setModal]     = useState(null); // null|"type"|"pick"|"form"|"detail"|"edit"
  const [form, setForm]       = useState({});
  const savedFormBaseline = useRef(null);
  const editingWO = modal === "form" || modal === "edit" || (modal === "detail" && editMode);
  const hasUnsavedWOChanges = () => editingWO && savedFormBaseline.current !== null && JSON.stringify(form) !== savedFormBaseline.current;
  const closeWOEditor = () => {
    if(hasUnsavedWOChanges() && !window.confirm("You have unsaved Work Order changes. Discard them and leave?")) return;
    savedFormBaseline.current = null;
    setModal(null); setDetailWO(null); setEditMode(false);
  };
  useEffect(() => {
    if(!editingWO) { savedFormBaseline.current = null; return; }
    if(savedFormBaseline.current === null) savedFormBaseline.current = JSON.stringify(form);
  }, [editingWO]);
  useEffect(() => {
    const beforeUnload = e => { if(hasUnsavedWOChanges()) { e.preventDefault(); e.returnValue = ""; } };
    window.addEventListener("beforeunload",beforeUnload);
    return () => window.removeEventListener("beforeunload",beforeUnload);
  });
  const [filter, setFilter]     = useState("Active"); // "Active" = Open+InProgress default
  const [typeFilter, setTypeFilter] = useState("All");
  const [sortBy, setSortBy]         = useState("equipmentStatus");
  const [sortDir, setSortDir]       = useState("desc");
  const [priorityFilter, setPriorityFilter] = useState("All");
  const [equipmentStatusFilter, setEquipmentStatusFilter] = useState("All");
  const [showFilters, setShowFilters] = useState(false);
  const [completedDateFilter, setCompletedDateFilter] = useState("all");
  const [eqSearch, setEqSearch] = useState("");
  const [showNewTech, setShowNewTech] = useState(false);
  const [newTech, setNewTech] = useState({ name:"", position:"", laborRate:"" });
  const [showNewPart, setShowNewPart] = useState(null); // index of part row browsing inventory
  const [showPartAddChoice, setShowPartAddChoice] = useState(false);
  const [newPartForm, setNewPartForm] = useState({});
  const [detailWO, setDetailWO] = useState(null);
  const [editMode, setEditMode] = useState(false);

  const isDarkMode = T.bg === DARK_THEME.bg;
  const WO_TYPES = [
    { id:"Repair",     label:"Repair Work Order",     icon:"🛠", desc:"Fault repairs and breakdown response",     color:isDarkMode?T.red:"#7f1d1d", bg:isDarkMode?T.redLt:"#fef2f2" },
    { id:"Service",    label:"Service Work Order",    icon:"🧰", desc:"Preventative maintenance service generated from PM tasks", color:T.accent, bg:isDarkMode?T.accentLt:"#eff6ff" },
    { id:"Inspection", label:"Inspection Work Order", icon:"🔍", desc:"Equipment inspection generated from inspection tasks", color:T.green, bg:isDarkMode?T.greenLt:"#ecfdf5" },
  ];

  /* Intervals shown for Service and Inspection types */
  const SERVICE_INTERVALS   = ["New Equipment Service","Weekly","Bi-Weekly","Monthly","Bi-Monthly","Quarterly","Bi-Annual","Annual"];
  const INSPECT_INTERVALS   = ["New Equipment Inspection","Weekly","Bi-Weekly","Monthly","Bi-Monthly","Quarterly","Bi-Annual","Annual"];
  const getIntervals = (woType) => woType==="Inspection" ? INSPECT_INTERVALS : SERVICE_INTERVALS;
  const partCategories = getPartCategoryOptions(state);

  const WO_STATUS_OPTIONS = WORK_ORDER_STATUS_OPTIONS;
  const STATUS_TABS = ["Active", ...WO_STATUS_OPTIONS, "All"];
  const PRIO_ORDER  = {"High":0,"Medium":1,"Low":2};
  const EQUIPMENT_STATUS_FILTERS = ["Fully Operational", "Operational with Deficiencies", "Out of Service / Deadline"];
  const EQUIPMENT_STATUS_ALL_SORTS = {
    allAsc: "All Statuses — Fully Operational First",
    allDesc: "All Statuses — Deadline First",
  };
  const getCompletedDate = (w) => w?.completed || w?.completedDate || w?.dateCompleted || w?.closedDate || w?.closedAt || w?.completedAt || "";

  /* Date range filter for completed WOs */
  const matchCompletedDate = (w) => {
    if(filter!=="Completed" || completedDateFilter==="all") return true;
    const completedDate = getCompletedDate(w);
    if(!completedDate) return false;
    const d = new Date(completedDate);
    const now = new Date();
    const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const startOfWeek  = new Date(startOfToday); startOfWeek.setDate(startOfToday.getDate() - startOfToday.getDay());
    const startOfMonth = new Date(now.getFullYear(), now.getMonth(), 1);
    const lastWeekStart = new Date(startOfWeek); lastWeekStart.setDate(startOfWeek.getDate()-7);
    const lastMonthStart= new Date(now.getFullYear(), now.getMonth()-1, 1);
    const lastMonthEnd  = new Date(now.getFullYear(), now.getMonth(), 0, 23,59,59);
    if(completedDateFilter==="today")     return d >= startOfToday;
    if(completedDateFilter==="thisweek")  return d >= startOfWeek;
    if(completedDateFilter==="thismonth") return d >= startOfMonth;
    if(completedDateFilter==="lastweek")  return d >= lastWeekStart && d < startOfWeek;
    if(completedDateFilter==="lastmonth") return d >= lastMonthStart && d <= lastMonthEnd;
    return true;
  };

  const equipmentStatusRank = (status) => ({
    "Fully Operational": 1,
    "Operational with Deficiencies": 2,
    "Out of Service / Deadline": 3,
  }[status] || 99);
  const getWOEquipmentStatus = (w) => maintenance.orderCondition(w);

  const filtered = (state.workOrders||[]).filter(w=>{
    const matchStatus   = filter==="Active"?!maintenance.closed(w):filter==="All"?true:maintenance.stage(w)===filter;
    const matchType     = typeFilter==="All"     || w.woType===typeFilter;
    const matchPriority = priorityFilter==="All" || w.priority===priorityFilter;
    const woEqStatus = getWOEquipmentStatus(w);
    const matchEquipmentStatus = equipmentStatusFilter==="All" || equipmentStatusFilter==="allAsc" || equipmentStatusFilter==="allDesc" || woEqStatus===equipmentStatusFilter;
    const matchSearch=[w.equipment,w.id,w.equipmentLabel,maintenance.asset(w.equipment)?.name,w.faultDescription,w.description,w.title,w.waitingParts,w.statusNote].some(value=>String(value||"").toLowerCase().includes(boardSearch.trim().toLowerCase()));
    return matchSearch && matchStatus && matchType && matchPriority && matchEquipmentStatus && matchCompletedDate(w);
  }).sort((a,b)=>{
    const compareBySelectedSort = () => {
      let cmp = 0;
      if(sortBy==="priority") cmp = (PRIO_ORDER[a.priority]??9)-(PRIO_ORDER[b.priority]??9);
      else if(sortBy==="due")     cmp = (a.due||"").localeCompare(b.due||"");
      else if(sortBy==="created") cmp = (a.created||"").localeCompare(b.created||"");
      else if(sortBy==="completed") cmp = getCompletedDate(a).localeCompare(getCompletedDate(b));
      else if(sortBy==="status")  cmp = (a.status||"").localeCompare(b.status||"");
      else if(sortBy==="equipmentStatus") {cmp = equipmentStatusRank(getWOEquipmentStatus(a)) - equipmentStatusRank(getWOEquipmentStatus(b));if(!cmp)return String(a.equipment).localeCompare(String(b.equipment),undefined,{numeric:true})||String(b.created||"").localeCompare(String(a.created||""));}
      else if(sortBy==="cost") {
        cmp = woTotalCost(a)-woTotalCost(b);
      }
      return sortDir==="asc" ? cmp : -cmp;
    };
    if(equipmentStatusFilter==="allAsc" || equipmentStatusFilter==="allDesc") {
      const statusCmp = equipmentStatusRank(getWOEquipmentStatus(a)) - equipmentStatusRank(getWOEquipmentStatus(b));
      if(statusCmp !== 0) return equipmentStatusFilter==="allAsc" ? statusCmp : -statusCmp;
      return compareBySelectedSort();
    }
    return compareBySelectedSort();
  });
  const technicians = state.technicians || [];
  const defaultMechanic = technicians.length === 1 ? technicians[0] : null;

  const applyDefaultMechanic = (base={}) => {
    if(!defaultMechanic) return base;
    return {
      ...base,
      techId: base.techId || defaultMechanic.id,
      tech: base.tech || defaultMechanic.name || "",
      laborCost: base.laborCost || ((+base.laborHours||0) * (+defaultMechanic.laborRate||0)),
    };
  };

  /* Smart WO ID. Service WOs are numbered per equipment: EQID SVC 01, EQID SVC 02... */
  const genWOId = (eqId, woType="Repair") => {
    const id = eqId || "GEN";
    if (woType === "Service") {
      const prefix = `${id} SVC `;
      const existing = (state.workOrders||[]).filter(w => String(w.id || w.woNumber || "").startsWith(prefix));
      const nums = existing.map(w => parseInt(String(w.id || w.woNumber || "").slice(prefix.length), 10)).filter(n => !Number.isNaN(n));
      return `${prefix}${String(nums.length ? Math.max(...nums) + 1 : 1).padStart(2, "0")}`;
    }
    const prefix = `${id}-`;
    const existing = (state.workOrders||[]).filter(w=>String(w.id || w.woNumber || "").startsWith(prefix));
    const nums = existing.map(w=>parseInt(String(w.id || w.woNumber || "").slice(prefix.length),10)).filter(n => !Number.isNaN(n));
    return `${prefix}${String(nums.length>0?Math.max(...nums)+1:1).padStart(2,"0")}`;
  };

  const buildTitle = (woType, interval) => {
    if (!woType) return "";
    if ((woType==="Service"||woType==="Inspection") && interval) return `${interval} ${woType}`;
    return woType;
  };

  const procedureOptionsForWO = (woType) => woType==="Inspection" ? (state.inspectionTasks||[]) : (state.pmTasks||[]);
  const procedureSteps = (task, woType) => {
    if(!task) return [];
    const raw = woType==="Inspection" ? task.steps : task.steps;
    return Array.isArray(raw) ? raw.filter(Boolean).map(String) : String(raw||"").split(/\n+/).map(x=>x.trim()).filter(Boolean);
  };
  const applyProcedureToWO = (taskId) => {
    const task=procedureOptionsForWO(form.woType).find(x=>String(x.id)===String(taskId));
    const steps=procedureSteps(task,form.woType);
    const notes=Array.isArray(task?.stepNotes)?task.stepNotes:[];
    setForm(f=>({
      ...f, procedureMode:"library", procedureTaskId:taskId,
      faultDescription:f.faultDescription||task?.description||task?.name||"",
      description:f.description||task?.description||task?.name||"",
      serviceStepLines:f.woType==="Service"?steps:f.serviceStepLines,
      serviceStepNotes:f.woType==="Service"?notes:f.serviceStepNotes,
      serviceChecklist:f.woType==="Service"?steps.join("\n"):f.serviceChecklist,
      serviceStepCompleted:f.woType==="Service"?{}:f.serviceStepCompleted,
      inspectionSteps:f.woType==="Inspection"?steps.join("\n"):f.inspectionSteps,
      inspectionStepResults:f.woType==="Inspection"?steps.map((step,i)=>({id:`manual-ins-${Date.now()}-${i}`,step,result:"",comment:""})):f.inspectionStepResults,
      taskProcedureSnapshot:{taskId:task?.id||"",name:task?.name||"",steps:[...steps],stepNotes:[...notes],capturedAt:new Date().toISOString()}
    }));
  };
  const setManualChecklistRow=(idx,key,value)=>setForm(f=>{const rows=[...(f.manualChecklist||[])];rows[idx]={...(rows[idx]||{}),[key]:value};return {...f,manualChecklist:rows};});
  const addManualChecklistRow=()=>setForm(f=>({...f,procedureMode:"manual",manualChecklist:[...(f.manualChecklist||[]),{step:"",note:""}]}));
  const removeManualChecklistRow=(idx)=>setForm(f=>{const rows=[...(f.manualChecklist||[])];rows.splice(idx,1);const done={};rows.forEach((_,i)=>done[i]=!!f.serviceStepCompleted?.[i>=idx?i+1:i]);return {...f,manualChecklist:rows,serviceStepCompleted:done};});


  /* Equipment picker list */
  const allPickable = [
    ...state.equipment.map(eq=>({ id:eq.id, label:eq.name, sub:`${eq.id} | ${eq.make||""} ${eq.model||""} | Serial: ${eq.serial||"—"} | EIL: ${eq.eilNumber||"—"}`, type:"Equipment", typeColor:"#1e40af", typeBg:"#eff6ff", parentName:null, parentId:null })),
    ...state.equipment.flatMap(eq=>(eq.attachments||[]).map(at=>({ id:at.id, label:at.name, sub:`${at.id} | ${at.make||""} ${at.model||""} | Serial: ${at.serial||"—"} | EIL: ${at.eilNumber||"—"} | on: ${eq.name} (${eq.id})`, type:"Attachment", typeColor:"#065f46", typeBg:"#ecfdf5", parentName:eq.name, parentNomenclature:eq.name, parentId:eq.id }))),
  ];
  const filteredPickable = allPickable.filter(i=>`${i.label} ${i.sub}`.toLowerCase().includes(eqSearch.toLowerCase()));

  const openAddForType = (woType="Repair") => {
    setEqSearch("");
    setForm(applyDefaultMechanic({
      woType,
      title:buildTitle(woType, ""),
      status:woType==="Repair"?"Pending Diagnosis":"Open",
      equipmentStatus:woType==="Repair"?maintenance.amber:maintenance.green,
      priority:state.settings?.defaultPriority || "Medium",
      created:today(),
      due:"",
      tech:"",
      techId:"",
      laborHours:0,
      laborCost:0,
      partsCost:0,
      partsUsed:[],
      outsideServices:[],
      mechanicNotes:"",
      faultEnabled:true,
      faultDescription:"",
      usageHours:"",
      usageMileage:"",
      usageNA:false,
      repairCause:"",
      correctiveAction:"",
      serviceChecklist:"",
      inspectionFindings:"",
      inspectionStepResults:[],
      procedureMode: woType==="Service"||woType==="Inspection" ? "library" : "manual",
      procedureTaskId:"",
      manualChecklist:[]
    }));
    setModal("pick");
  };

  const openAdd = () => openAddForType("Repair");
  const pickType = (typeId) => openAddForType(typeId);
  const latestUsageForEquipment = (equipmentId) => currentWorkOrderUsage(state, equipmentId);

  const pickEquipment = (item) => {
    const eq = state.equipment.find(e=>e.id===item.id);
    const parentEq = item.parentId ? state.equipment.find(e=>e.id===item.parentId) : null;
    const attachment = item.parentId ? (parentEq?.attachments||[]).find(a=>String(a.id)===String(item.id)) : null;
    const latestUsage = latestUsageForEquipment(item.id);
    const asset = attachment || eq;
    setForm(f=>({...f, woType:f.woType||"Repair", equipment:item.id, equipmentLabel:item.label, equipmentSub:item.sub, equipmentType:item.type, parentName:item.parentName||item.parentNomenclature||null, parentId:item.parentId||null, equipmentStatus:maintenance.defaultCondition({woType:f.woType||"Repair",equipment:item.id}), faultCondition:(f.woType||"Repair")==="Repair"?maintenance.amber:undefined, usageType:asset?.usageType||"hours", usageNA:usageTrackingIsOff(asset) || String(asset?.usageType||"").toLowerCase().replace(/[\s_-]/g, "") === "nousage", usageHours:asset?.trackUsage ? (latestUsage.hours||String(asset.currentHours||"")) : "", usageMileage:asset?.trackUsage ? (latestUsage.mileage||String(asset.currentMileage||"")) : ""}));
    setModal("form");
  };

  useEffect(() => {
    if(!initialWORequest?.equipment) return;
    const item = allPickable.find(i=>String(i.id)===String(initialWORequest.equipment));
    if(!item) { onConsumeWORequest?.(); return; }
    const parentEq = item.parentId ? state.equipment.find(e=>e.id===item.parentId) : null;
    const requestedAsset=parentEq?(parentEq.attachments||[]).find(a=>String(a.id)===String(item.id)):state.equipment.find(e=>String(e.id)===String(item.id));
    setEqSearch("");
    setForm(applyDefaultMechanic({
      woType:initialWORequest.woType||"Repair", title:buildTitle(initialWORequest.woType||"Repair", ""), status:(initialWORequest.woType||"Repair")==="Repair"?"Pending Diagnosis":"Open",
      equipment:item.id, equipmentLabel:item.label, equipmentSub:item.sub, equipmentType:item.type, parentName:item.parentName||item.parentNomenclature||null, parentId:item.parentId||null,
      equipmentStatus:maintenance.defaultCondition({woType:initialWORequest.woType||"Repair",equipment:item.id}), faultCondition:(initialWORequest.woType||"Repair")==="Repair"?maintenance.amber:undefined, priority:state.settings?.defaultPriority || "Medium", created:today(), due:"", tech:"", techId:"", laborHours:0, laborCost:0, partsCost:0, partsUsed:[], outsideServices:[], mechanicNotes:"", faultEnabled:true, faultDescription:"", usageType:requestedAsset?.usageType||"hours", usageHours:"",usageMileage:"",usageNA:usageTrackingIsOff(requestedAsset), repairCause:"", correctiveAction:"", serviceChecklist:"", inspectionFindings:"", inspectionStepResults:[]
    }));
    setModal("form");
    onConsumeWORequest?.();
  }, [initialWORequest?.requestId]);

  /* Click row to open the editable Work Order form */
  const openEdit = (savedWO) => {
    const wo = refreshOpenWorkOrderUsage(state, savedWO);
    setDetailWO(null);
    setEditMode(false);
    const directEq = state.equipment.find(e=>e.id===wo.equipment);
    const attachmentParent = !directEq ? state.equipment.find(e=>(e.attachments||[]).some(a=>String(a.id)===String(wo.equipment))) : null;
    const attachment = attachmentParent ? (attachmentParent.attachments||[]).find(a=>String(a.id)===String(wo.equipment)) : null;
    const eq = attachment || directEq;
    const hasAnyUsageReading = !!String(wo.usageHours??"").trim() || !!String(wo.usageMileage??"").trim();
    const needsManualUsagePrompt = (wo.woType === "Inspection") && eq && !eq.trackUsage && !hasAnyUsageReading && !wo.usageNA;
    setForm({
      ...wo,
      equipmentStatus:maintenance.orderCondition(wo),
      partsUsed:wo.partsUsed||[],
      outsideServices:wo.outsideServices||[],
      usageType: wo.usageType || eq?.usageType || "hours",
      // Inspection WOs for equipment without usage tracking still need the user to confirm a reading or choose N/A.
      usageNA: needsManualUsagePrompt ? false : !!wo.usageNA,
    });
    setModal("edit");
  };
  const openDetail = openEdit;

  /* Mechanic selection - auto-calc labor cost */
  const selectTech = (techId) => {
    const tech = technicians.find(t=>t.id===techId);
    setForm(f=>({
      ...f,
      techId,
      tech: tech?.name||"",
      laborCost: tech && f.laborHours ? +(f.laborHours)*(+(tech.laborRate||0)) : f.laborCost,
    }));
  };

  const addNewTech = () => {
    if(!newTech.name) return alert("Nomenclature required.");
    const payload = { ...newTech, id:`TECH-${Date.now()}`, laborRate:+newTech.laborRate||0 };
    dispatch({ type:"ADD_TECH", payload });
    setForm(f=>({ ...f, techId:payload.id, tech:payload.name, laborCost: f.laborHours?(+f.laborHours)*(+(payload.laborRate||0)):f.laborCost }));
    setNewTech({ name:"", position:"", laborRate:"" });
    setShowNewTech(false);
  };

  /* Parts: pick from inventory or add new */
  const addPartFromInventory = (invPart, rowIdx) => {
    setForm(f=>{
      const arr = [...(f.partsUsed||[])];
      arr[rowIdx] = { name:invPart.name, partNumber:invPart.partNumber||"", qty:1, unit:invPart.unit||invPart.unitType||"ea", unitCost:invPart.unitCost, partId:invPart.id, receivedQty:"", totalPurchaseCost:"", receiptApplied:false, availableQty:+(invPart.qty||0), partSearch:invPart.name||invPart.partNumber||"" };
      return {...f, partsUsed:arr};
    });
  };

  const addNewPartToInventory = (rowIdx) => {
    if(!newPartForm.name) return alert("Part name required.");
    const requestedQty = +(newPartForm.requestedQty || newPartForm.qty || 1);
    const newPart = { ...newPartForm, equipmentId:"", category:String(newPartForm.category||"").trim(), modelFit:String(newPartForm.modelFit||"").trim(), id:genId("PT"), qty:+(newPartForm.qty||requestedQty||0), unit:String(newPartForm.unit||"ea").trim()||"ea", unitCost:+(newPartForm.unitCost||0), minQty:+(newPartForm.minQty||1) };
    delete newPart.requestedQty;
    const match=resolveInventoryPart(state.parts||[],newPart);
    if(match.error)return alert(match.error);
    if(match.part)return alert(`"${newPart.name}" already exists in inventory. Use Part From Inventory, or receive stock against the existing record.`);
    dispatch({ type:"ADD_PART", payload:newPart });
    setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[rowIdx]={name:newPart.name,partNumber:newPart.partNumber||"",qty:requestedQty||1,unit:newPart.unit||newPart.unitType||"ea",unitCost:newPart.unitCost,partId:newPart.id,availableQty:+(newPart.qty||0),partSearch:newPart.name||newPart.partNumber||""}; return {...f,partsUsed:arr}; });
    setNewPartForm({});
    setShowNewPart(null);
  };

  const partMatchesInventory = (partName) => {
    const key = String(partName||"").trim().toLowerCase();
    if(!key) return true;
    return (state.parts||[]).some(pt =>
      String(pt.name||"").trim().toLowerCase() === key ||
      String(pt.partNumber||"").trim().toLowerCase() === key
    );
  };

  const promptMissingPartInventory = () => {
    const idx = (form.partsUsed||[]).findIndex(p => String(p?.name||"").trim() && !p.partId && !partMatchesInventory(p.name));
    if(idx < 0) return false;
    const p = (form.partsUsed||[])[idx] || {};
    const partName = String(p.name||"").trim();
    const addIt = confirm(`Part "${partName}" is not in stock / not found in inventory.\n\nDo you want to add this part to inventory now?`);
    if(addIt){
      setNewPartForm({ name:partName, partNumber:"", qty:p.qty||1, requestedQty:p.qty||1, minQty:1, unit:p.unit||"ea", unitCost:p.unitCost||"", category:"", vendor:"", modelFit:"" });
      setShowNewPart(idx);
      alert("Add the stock quantity and price, then click Add & Use. Save the work order after that.");
      return true;
    }
    return false;
  };

  const save = async (isEdit, completeNow=false) => {
    const inputForm = completeNow ? {...form,status:"Completed"} : form;
    if(!inputForm.equipment) return alert("Equipment required.");
    if(!(inputForm.faultDescription||"").trim()) return alert("Description required.");
    for(const key of ["partsETA","estimatedCompletion"])if(inputForm[key]&&!maintenance.validDate(inputForm[key]))return alert("Enter valid ETA/completion dates or leave them blank.");
    const usageModeReq = String(inputForm.usageType||"hours").toLowerCase();
    const selectedEquipment = state.equipment.find(e=>e.id===inputForm.equipment);
    const selectedAttachmentParent = !selectedEquipment ? state.equipment.find(e=>(e.attachments||[]).some(a=>String(a.id)===String(inputForm.equipment))) : null;
    const selectedAttachment = selectedAttachmentParent ? (selectedAttachmentParent.attachments||[]).find(a=>String(a.id)===String(inputForm.equipment)) : null;
    const selectedAsset = selectedAttachment || selectedEquipment;
    const latestUsage = latestUsageForEquipment(inputForm.equipment);
    const formWithLatestUsage = applyDefaultMechanic(inputForm.usageNA ? {...inputForm,usageNA:true,usageReading:"N/A",usageHours:"",usageMileage:""} : {
      ...inputForm,
      usageNA:false,usageReading:/^n\/?a$/i.test(inputForm.usageReading||"")?"":inputForm.usageReading,
      usageHours: String(inputForm.usageHours ?? "").trim() || latestUsage.hours,
      usageMileage: String(inputForm.usageMileage ?? "").trim() || latestUsage.mileage,
    });
    const hoursEntered = !!String(formWithLatestUsage.usageHours??"").trim();
    const mileageEntered = !!String(formWithLatestUsage.usageMileage??"").trim();
    // A work order may record hours, mileage, or both. Either reading satisfies usage validation.
    const hasUsageReading = formWithLatestUsage.usageNA || hoursEntered || mileageEntered;
    if(!hasUsageReading) return alert("Enter the current usage reading or select N/A.");
    if(formWithLatestUsage.woType === "Inspection" && selectedAsset && !selectedAsset.trackUsage && !formWithLatestUsage.usageNA && !hoursEntered && !mileageEntered) {
      return alert("This equipment has no usage tracking selected. Enter the current usage for this inspection work order, or select N/A.");
    }
    if((formWithLatestUsage.woType==="Service"||formWithLatestUsage.woType==="Inspection") && formWithLatestUsage.procedureMode==="manual"){
      const rows=(formWithLatestUsage.manualChecklist||[]).map((r,index)=>({...r,index})).filter(r=>String(r?.step||"").trim());
      const steps=rows.map(r=>String(r.step).trim());
      const notes=rows.map(r=>String(r.note||"").trim());
      formWithLatestUsage.taskProcedureSnapshot={taskId:"",name:"Manual checklist",steps:[...steps],stepNotes:[...notes],capturedAt:new Date().toISOString(),manual:true};
      if(formWithLatestUsage.woType==="Service"){
        formWithLatestUsage.serviceStepCompleted=Object.fromEntries(steps.map((_,i)=>[i,!!formWithLatestUsage.serviceStepCompleted?.[rows[i].index]]));
        formWithLatestUsage.serviceStepLines=steps;
        formWithLatestUsage.serviceStepNotes=notes;
        formWithLatestUsage.serviceChecklist=steps.join("\n");
        formWithLatestUsage.steps=steps;
      } else {
        formWithLatestUsage.inspectionSteps=steps.join("\n");
        formWithLatestUsage.steps=steps;
        const oldResults=Array.isArray(formWithLatestUsage.inspectionStepResults)?formWithLatestUsage.inspectionStepResults:[];
        formWithLatestUsage.inspectionStepResults=steps.map((step,i)=>({id:oldResults[rows[i].index]?.id||`manual-ins-${Date.now()}-${i}`,step,result:oldResults[rows[i].index]?.result||"",comment:oldResults[rows[i].index]?.comment||""}));
      }
    }
    const prevWO = isEdit ? state.workOrders.find(w=>w.id===formWithLatestUsage.id) : null;

    // Validate meter readings against the equipment's current recorded usage.
    // Lower readings are allowed only after an explicit warning and never roll the equipment meter backward.
    const meterEquipment = selectedEquipment || selectedAttachmentParent || (formWithLatestUsage.parentId ? state.equipment.find(e=>String(e.id)===String(formWithLatestUsage.parentId)) : null);
    const meterAsset = selectedAttachment || selectedEquipment;
    const equipmentIdForMeter = meterAsset?.id || formWithLatestUsage.equipment;
    const usageLogsForMeter = (state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(equipmentIdForMeter));
    const currentHours = Math.max(0, +(meterAsset?.currentHours||meterAsset?.hours||0), ...usageLogsForMeter.map(l=>+(l.hours||0)).filter(Number.isFinite));
    const currentMileage = Math.max(0, +(meterAsset?.currentMileage||meterAsset?.mileage||0), ...usageLogsForMeter.map(l=>+(l.mileage||0)).filter(Number.isFinite));
    const enteredHours = hoursEntered ? +(formWithLatestUsage.usageHours||0) : null;
    const enteredMileage = mileageEntered ? +(formWithLatestUsage.usageMileage||0) : null;
    if(hoursEntered && Number.isFinite(enteredHours) && enteredHours < currentHours) {
      if(!confirm(`Engine Hours Warning\n\nCurrent equipment hours: ${currentHours.toLocaleString()} hr\nYou entered: ${enteredHours.toLocaleString()} hr\n\nThis reading is lower than the current recorded hours. It will be saved on this work order but will NOT lower the equipment's current hours.\n\nDo you want to proceed?`)) return;
    }
    if(mileageEntered && Number.isFinite(enteredMileage) && enteredMileage < currentMileage) {
      if(!confirm(`Mileage Warning\n\nCurrent equipment mileage: ${currentMileage.toLocaleString()} mi\nYou entered: ${enteredMileage.toLocaleString()} mi\n\nThis reading is lower than the current recorded mileage. It will be saved on this work order but will NOT lower the equipment's current mileage.\n\nDo you want to proceed?`)) return;
    }

    const fluidTotals=new Map();
    for(const item of (formWithLatestUsage.partsUsed||[]).filter(x=>x?.kind==="lubricant")){
      const fluid=(state.lubricants||[]).find(row=>String(row.id)===String(item.lubricantId));
      if(!fluid)return alert(`Select the inventory fluid again for "${item.name}".`);
      const gallons=lubricantToGallons(item.qty,item.unit);
      if(!Number.isFinite(gallons)||gallons<0)return alert(`Enter a valid amount and unit for "${item.name}".`);
      fluidTotals.set(String(fluid.id),(fluidTotals.get(String(fluid.id))||0)+gallons);
    }
    for(const [fluidId,gallons] of fluidTotals){
      const fluid=(state.lubricants||[]).find(row=>String(row.id)===fluidId);
      const previousGallons=prevWO?.inventoryConsumed?(prevWO.partsUsed||[]).filter(row=>row.kind==="lubricant"&&String(row.lubricantId)===fluidId).reduce((sum,row)=>sum+Number(row.gallons||0),0):0;
      if(gallons>Number(fluid.onHand||0)+previousGallons+1e-9)return alert(`Not enough ${fluid.name} in fluid inventory. Available: ${(Number(fluid.onHand||0)+previousGallons).toFixed(2)} gal.`);
    }
    if(formWithLatestUsage.status==="Completed"&&(!prevWO||prevWO.status!=="Completed")){
      const closeout=await requestCloseout(formWithLatestUsage);if(!closeout)return;Object.assign(formWithLatestUsage,closeout);
    }
    const partPlan=planWorkOrderParts(state.parts||[],formWithLatestUsage.partsUsed||[],{historicalImport:!!formWithLatestUsage.historicalImport});
    if(partPlan.error)return alert(partPlan.error);
    const saveWithParts=action=>{
      const workOrderAction={...action,payload:maintenance.reconcile(action.payload,prevWO).wo};
      return partPlan.actions.length?dispatch({type:"SAVE_WO_WITH_PARTS",payload:{expectedParts:JSON.stringify(state.parts||[]),actions:partPlan.actions,workOrderAction}}):dispatch(workOrderAction);
    };
    const newParts = partPlan.partsUsed.map(raw=>{
      const p = {...raw};
      if(p.kind==="lubricant" && p.lubricantId) {
        const l=(state.lubricants||[]).find(x=>String(x.id)===String(p.lubricantId));
        if(!l) return p;
        const gallons=lubricantToGallons(p.qty,p.unit);
        const cost=gallons*lubricantCostPerGal(l);
        return {...p,name:l.name,partNumber:l.grade||p.partNumber||"",gallons,unitCost:(+p.qty||0)>0?cost/(+p.qty):0,fluidCost:cost,availableGallons:+l.onHand||0};
      }
      return p;
    });
    formWithLatestUsage.partsUsed = newParts;
    const partsTotal = newParts.reduce((s,p)=>s+lineItemTotal(p),0);
    const outsideServices = (formWithLatestUsage.outsideServices||[]).filter(svc=>String(svc?.description||svc?.name||"").trim() || +(svc?.unitCost||svc?.cost||0));
    const outsideServicesSubtotal = outsideServicesTotal(outsideServices);
    const normalizedCreatedDate = String(formWithLatestUsage.created || formWithLatestUsage.date || today()).slice(0,10);
    const normalizedDueDate = formWithLatestUsage.due ? String(formWithLatestUsage.due).slice(0,10) : "";
    let savedId=formWithLatestUsage.id, readingDate=normalizedCreatedDate;
    if(isEdit) {
      let payload = {...formWithLatestUsage, created:normalizedCreatedDate, due:normalizedDueDate, woType:formWithLatestUsage.woType||"Repair", title:formWithLatestUsage.faultDescription||formWithLatestUsage.woType||"Work Order", faultEnabled:true, outsideServices, partsCost:partsTotal, outsideServicesCost:outsideServicesSubtotal};
      const isClosingNow = prevWO && prevWO.status !== "Completed" && payload.status === "Completed";
      if(prevWO && payload.status !== prevWO.status && !confirmWOStatusChange(prevWO, payload.status)) return;
      if(isClosingNow) {
        payload=maintenance.reconcile(payload,prevWO).wo;
        readingDate=payload.completed;
      }
      saveWithParts({type:"UPDATE_WO", payload});
      if(isClosingNow) {

          if(confirm(`Work order ${payload.id || payload.woNumber || ""} was completed. Print it now?`)) printWO(payload);

      }
    } else {
      const nextType = formWithLatestUsage.woType || "Repair";
      const nextId = genWOId(formWithLatestUsage.equipment, nextType);
      savedId=nextId;
      saveWithParts({type:"ADD_WO", payload:{...formWithLatestUsage, created:normalizedCreatedDate, due:normalizedDueDate, woType:nextType, title:formWithLatestUsage.faultDescription||nextType, faultEnabled:true, id:nextId, woNumber:nextId, outsideServices, partsCost:partsTotal, outsideServicesCost:outsideServicesSubtotal}});
    }
    // A higher/current WO meter reading becomes the equipment's current usage and feeds PM calculations.
    if(meterAsset && !formWithLatestUsage.usageNA) {
      const nextHours = hoursEntered && Number.isFinite(enteredHours) ? Math.max(currentHours, enteredHours) : currentHours;
      const nextMileage = mileageEntered && Number.isFinite(enteredMileage) ? Math.max(currentMileage, enteredMileage) : currentMileage;
      const meterChanged = nextHours > currentHours || nextMileage > currentMileage;
      if(meterChanged) {
        dispatch({type:"APPLY_WO_METER",payload:{assetId:meterAsset.id,parentId:selectedAttachmentParent?.id,hours:nextHours,mileage:nextMileage}});





        dispatch({type:"ADD_USAGE_LOG", payload:{id:genId("USE"), equipmentId:meterAsset.id, date:readingDate, hours:hoursEntered?enteredHours:"", mileage:mileageEntered?enteredMileage:"", source:"Work Order", workOrderId:savedId||""}});
      }
    }
    savedFormBaseline.current = null;
    setModal(null);
    setDetailWO(null);
  };

  const del = id => { if(confirm("Delete this work order?")){ dispatch({type:"DELETE_WO",payload:id}); setModal(null); setDetailWO(null); }};

  const confirmWOStatusChange = (wo, nextStatus) => {
    const currentStatus = maintenance.stage(wo);
    if(currentStatus === nextStatus) return true;
    const woLabel = wo?.id || wo?.woNumber || "this work order";
    if(nextStatus === "Completed") {
      return true;
    }
    if(currentStatus === "Completed" && nextStatus !== "Completed") {
      return confirm(`Re-open ${woLabel}?\n\nAny parts previously consumed by this work order will be restocked until the work order is closed again.`);
    }
    return true;
  };

  const quickUpdateWO = async (wo, changes) => {
    const current=(state.workOrders||[]).find(w=>String(w.id)===String(wo.id))||wo;
    const isClosing=changes.status==="Completed"&&!maintenance.closed(current);
    if(changes.status&&!confirmWOStatusChange(current,changes.status))return;
    const closeout=isClosing?await requestCloseout({...current,...changes}):{};
    if(isClosing&&!closeout)return;
    const next=maintenance.reconcile({...current,...changes,...closeout},current).wo;
    dispatch({type:"UPDATE_WO",payload:next});
    if(isClosing&&confirm(`Work order ${next.id} closed. Print it now?`))printWO(next);
  };

  /* ---- Print Work Order ---- */
  const printWO = (wo) => {
    const ws = woSettings || {};
    const printOpt = () => true;
    const gs = state.settings || {};
    const directEq = state.equipment.find(e=>e.id===wo.equipment);
    const attachmentParent = !directEq ? state.equipment.find(e=>(e.attachments||[]).some(a=>String(a.id)===String(wo.equipment))) : null;
    const attachment = attachmentParent ? (attachmentParent.attachments||[]).find(a=>String(a.id)===String(wo.equipment)) : null;
    const eq = directEq || attachmentParent;

    const h = (value) => String(value ?? "").replace(/[&<>'"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[ch]));
    const money = moneyFmt;

    const companyName = gs.companyName || "MaintForge";
    const companyLogo = resolveWorkOrderBrandLogo(state, wo, eq || {});
    const printableLocationName = (() => {
      const raw = recordLocationName(wo, state) || recordLocationName(eq || {}, state) || activeLocationSettings(state)?.activeLocationName || gs.siteName || gs.location || "";
      if(!raw || raw === "Location") return "";
      if(typeof raw === "object") return raw.name || raw.location || raw.title || "";
      return String(raw || "").trim();
    })();
    const usageMode = (attachment?.usageType || eq?.usageType || wo.usageType || "hours").toLowerCase();
    const usageDisplayLabel = usageMode === "mileage" ? "Mileage" : usageMode === "both" ? "Mileage / Hours" : "Hours";
    const usageDisplayValue = wo.usageNA ? "N/A" : (usageMode === "mileage"
      ? (String(wo.usageMileage??"").trim() ? Number(wo.usageMileage).toLocaleString() : "")
      : usageMode === "both"
        ? [String(wo.usageMileage??"").trim() ? Number(wo.usageMileage).toLocaleString() : "", String(wo.usageHours??"").trim() ? `${wo.usageHours} Hours` : ""].filter(Boolean).join(" / ")
        : (wo.usageHours ?? ""));

    const cleanInspectionTaskName = (value) => String(value || "").replace(/^\s*inspection\s*task\s*:\s*/i, "").trim();
    const printableDescription = wo.woType === "Inspection"
      ? (cleanInspectionTaskName(wo.inspectionTaskName || wo.faultDescription || wo.description || wo.title) || "")
      : (wo.faultDescription || "");

    const partsUsed = Array.isArray(wo.partsUsed) ? wo.partsUsed : [];
    const printedParts = partsUsed.filter(p=>p.kind!=="lubricant");
    const printedFluids = partsUsed.filter(p=>p.kind==="lubricant");
    const partsTotal = partsUsed.reduce((sum, part) => sum + lineItemTotal(part), 0);
    const outsideServices = Array.isArray(wo.outsideServices) ? wo.outsideServices : [];
    const outsideServicesSubtotal = outsideServicesTotal(outsideServices);
    const laborHoursTotal = +(wo.laborHours || 0);
    const laborTotal = +(wo.laborCost || 0);
    const grandTotal = partsTotal + outsideServicesSubtotal + laborTotal;

    const statusClass = String(wo.status || "Open").toLowerCase().includes("complete") ? "completed" : String(wo.status || "Open").toLowerCase().replace(/[^a-z0-9]+/g,"-");
    const workType = String(wo.woType || "Repair").toUpperCase();
    const typeIcon = wo.woType === "Service" ? "⚙" : wo.woType === "Inspection" ? "☑" : "⚒";
    const printedDate = wo.completed || "";
    const assignedMechanicName = wo.tech || "";

    const printTypeKey = (() => {
      const type = String(wo.woType || "Repair").toLowerCase();
      if (type.includes("inspection")) return "inspection";
      if (type.includes("service") || type.includes("prevent")) return "service";
      return "repair";
    })();
    const defaultTypeColors = { repair:"blue", inspection:"mint", service:"yellow" };
    const colorKey = defaultTypeColors[printTypeKey];
    const colorMap = {
      blue:   { accent:"#dbeafe", border:"#111111", dark:"#111111", soft:"#eff6ff" },
      yellow: { accent:"#fef3c7", border:"#111111", dark:"#111111", soft:"#fffbeb" },
      mint:   { accent:"#dcfce7", border:"#111111", dark:"#111111", soft:"#f0fdf4" },
      slate:  { accent:"#e2e8f0", border:"#334155", dark:"#1e293b", soft:"#f8fafc" }
    };
    const C = colorMap[colorKey] || colorMap[defaultTypeColors[printTypeKey]] || colorMap.blue;

    const woRows = [{...maintenanceModel(state).fields(wo),"WO #":wo.id, Title:wo.title||"", Status:wo.status||"", Priority:wo.priority||"", Equipment:eq?`${eq.name} (${eq.id})`:wo.equipment||"", Mechanic:wo.tech||"", Created:wo.created||"", Due:wo.due||"", Completed:wo.completed||"", "Labor Hours":laborHoursTotal.toFixed(1), Labor:moneyText(laborTotal), Parts:moneyText(partsTotal), Total:moneyText(grandTotal), Description:printableDescription, "Work Performed":wo.description||"", Notes:wo.mechanicNotes||""}];
    const woCsv = rowsToDataUri(woRows);
    const emailSubject = `Work Order ${wo.id || ""} - ${wo.title || workType}`;
    const emailBody = [`MaintForge Work Order ${wo.id || ""}`, "", `Type: ${workType}`, `Status: ${wo.status || ""}`, ...Object.entries(maintenanceModel(state).fields(wo)).map(([key,value])=>`${key}: ${value}`), `Equipment: ${eq ? `${eq.name} (${eq.id})` : (wo.equipment || "")}`, `Created: ${wo.created || ""}`, `Completed: ${wo.completed || ""}`, `Mechanic: ${wo.tech || ""}`, "", "Problem / Requested Service:", printableDescription || "", "", "Work Performed:", wo.description || wo.workPerformed || "", "", "Notes:", wo.mechanicNotes || "", "", `Total: ${money(grandTotal)}`].join("\n");
    const emailHref = `mailto:?subject=${encodeURIComponent(emailSubject)}&body=${encodeURIComponent(emailBody)}`;

    const cleanServiceDescription = (value) => wo.woType==="Service" ? String(value||"").replace(/(?:^|\n)\s*Service Steps:\s*[\s\S]*$/i,"").replace(/\b(?:Manually triggered service|Auto-generated service|Automatically triggered service)\s*:\s*/gi,"").trim() : value;

    const inspectionChecklistPrint = (() => {
      if(wo.woType!=="Inspection") return "";
      const results = Array.isArray(wo.inspectionStepResults) && wo.inspectionStepResults.length
        ? wo.inspectionStepResults
        : String(wo.inspectionSteps||wo.workPerformed||"").split(/\n+/).map((step,i)=>({ id:`step-${i}`, step:step.trim(), result:"", comment:"" })).filter(x=>x.step);
      if(!results.length) return "";
      return `<section class="section"><div class="section-title">Inspection Checklist</div><table class="data-table"><thead><tr><th style="width:55%">Step</th><th style="width:15%">Pass / Fail</th><th style="width:30%">Comment</th></tr></thead><tbody>${results.map((r,i)=>`<tr><td>${i+1}. ${h(r.step)||"&nbsp;"}</td><td><b>${h(r.result)||"&nbsp;"}</b></td><td>${h(r.comment)||"&nbsp;"}</td></tr>`).join("")}</tbody></table></section>`;
    })();

    const win = window.open("","_blank","width=900,height=700");
    if(!win){ alert("Please allow pop-ups to print work orders."); return; }

    win.document.write(`<!DOCTYPE html><html><head><title>Work Order ${h(wo.id)}</title><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
      body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111827;font-size:11px;line-height:1.25}
      @page{size:Letter;margin:0}
      .page{width:8.5in;min-height:auto;margin:0 auto;padding:.24in .28in;display:flex;flex-direction:column;gap:4px}
      .outer{border:1.5px solid ${C.border};border-radius:0;overflow:hidden;background:white}
      .top{display:grid;grid-template-columns:1.85in minmax(0,1fr) 1.85in;border-bottom:1.5px solid ${C.border};min-height:.95in}
      .logoBox{display:flex;align-items:center;justify-content:center;border-right:1.5px solid ${C.border};padding:6px 8px;background:white;overflow:hidden;min-width:0}
      .logoBox img{width:100%;max-width:1.65in;max-height:.82in;object-fit:contain;display:block}
      .logoText{font-weight:900;text-align:center;color:#111827;font-size:13px;line-height:1.2}
      .companyBox{display:flex;flex-direction:column;align-items:center;justify-content:center;background:${C.soft};padding:8px 14px;text-align:center;min-width:0}
      .company{font-weight:900;letter-spacing:.25px;text-transform:uppercase;color:#111827;line-height:1.02;white-space:normal;max-width:100%;overflow-wrap:anywhere;word-break:normal;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .facilityName{margin-top:3px;width:100%;font-weight:800;letter-spacing:.35px;color:#334155;text-transform:uppercase;line-height:1.08;text-align:center;white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .typePill{margin-top:4px;border:1.5px solid ${C.border};background:${C.accent};color:#111827;border-radius:0;padding:4px 18px;font-size:12px;font-weight:900;letter-spacing:.8px;text-transform:uppercase;display:inline-flex;gap:6px;align-items:center}
      .numberBox{border-left:1.5px solid ${C.border};display:grid;grid-template-rows:1fr .32in;text-align:center;background:white;min-width:0}
      .woNumber{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px}
      .woNumber .label{font-size:10px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:#111827}
      .woNumber .number{font-family:Arial,Helvetica,sans-serif;font-size:15px;font-weight:900;color:#111827;margin-top:4px;word-break:break-word}
      .status{display:flex;align-items:center;justify-content:center;background:${C.accent};color:#111;font-size:11px;font-weight:900;letter-spacing:1.3px;text-transform:uppercase;border-top:1.5px solid #111}
      .completed{background:${C.accent}!important;color:#111!important}
      .dateGrid{display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1.5px solid ${C.border}}
      .infoGrid{display:grid;grid-template-columns:1fr 1fr 1fr}
      .cell{min-height:.28in;padding:4px 6px;border-right:1px solid #111;border-bottom:1px solid #111;display:grid;grid-template-columns:.95fr 1.35fr;align-items:center;gap:8px;overflow:hidden}
      .cell:nth-child(3n){border-right:none}
      .dateGrid .cell{border-bottom:none;grid-template-columns:1fr 1fr;min-height:.26in}
      .fieldLabel{font-size:8.5px;font-weight:900;text-transform:uppercase;letter-spacing:.65px;color:#111827;line-height:1.1}
      .fieldValue{font-size:10.5px;font-weight:800;color:#111827;line-height:1.15;white-space:normal;overflow-wrap:anywhere}
      .mono{font-family:Arial,Helvetica,sans-serif}
      .section{border-top:1.5px solid ${C.border};break-inside:auto;page-break-inside:auto}
      .section-title{background:${C.accent};color:#111827;border-bottom:1px solid #111;font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.65px;padding:6px 10px}
      .textBlock{padding:5px 7px;min-height:.28in;white-space:pre-wrap;overflow-wrap:anywhere;color:#111827;font-size:12px}
      .textBlock.tall{min-height:.45in}
      .summaryTitle{background:${C.accent};color:#111827;border-bottom:1px solid #111;font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.65px;padding:6px 10px}
      .miniTitle{padding:4px 7px 3px;font-weight:900;text-transform:uppercase;font-size:11px;color:#111827;background:#fff}
      .data-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px}
      .data-table th{background:${C.accent};color:#111827;text-transform:uppercase;letter-spacing:.35px;font-size:8.5px;font-weight:900;padding:4px 5px;border-top:1px solid #111;border-bottom:1px solid #111;border-right:1px solid #111;text-align:left}
      .data-table td{padding:4px 5px;border-bottom:1px solid #111;border-right:1px solid #111;vertical-align:top;overflow-wrap:anywhere;color:#111827}
      .data-table th:last-child,.data-table td:last-child{border-right:none}
      .right{text-align:right}.center{text-align:center}
      .subRow td{background:${C.soft};font-weight:900;border-top:1.5px solid ${C.border}}
      .grandTotal{display:grid;grid-template-columns:1fr 1.5in;border-top:1.5px solid ${C.border};background:${C.accent};font-weight:900;font-size:13px;color:#111827}
      .grandTotal div{padding:9px 12px}.grandTotal div:last-child{text-align:right;border-left:1.5px solid ${C.border}}
      .signatureGrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;padding:8px 10px;border-top:1.5px solid ${C.border};min-height:.42in;align-items:end}
      .sigLine{border-top:1.5px solid ${C.border};padding-top:5px;min-height:32px}
      .sigValue{font-size:12px;font-weight:800;margin-bottom:4px;min-height:14px;overflow-wrap:anywhere;color:#111827}
      .sigLabel{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.6px;color:#111827}
      .pbtn{margin:14px auto 0;display:flex;gap:10px;justify-content:center}
      .pbtn button,.pbtn a{padding:9px 24px;font-size:13px;font-weight:800;border-radius:0;cursor:pointer;text-decoration:none;font-family:Arial,Helvetica,sans-serif}
      .printBtn{background:${C.border};color:white;border:none}.fileBtn{background:#fff;color:#111827;border:1px solid #111827}
      @page{size:letter;margin:0}
      @media print{.pbtn,.print-customize{display:none!important}html,body{width:8.5in;margin:0!important;padding:0!important}.page{width:8.5in;padding:.18in .22in}.outer{break-inside:auto;page-break-inside:auto}body{font-size:10px}.section,.data-table tr{break-inside:auto;page-break-inside:auto}}
    </style></head><body>
    <div class="page">
      <div class="outer">
        <header class="top">
          <div class="logoBox">${companyLogo?`<img src="${companyLogo}" alt="Logo">`:`<div class="logoText">LOGO</div>`}</div>
          <div class="companyBox"><div class="company" style="font-size:${workOrderBrandFontSize(companyName)}px">${h(companyName)}</div>${printableLocationName ? `<div class="facilityName" style="font-size:${workOrderLocationFontSize(printableLocationName)}px">${h(printableLocationName)}</div>` : ""}<div class="typePill"><span>${typeIcon}</span><span>${h(workType)}</span></div></div>
          <div class="numberBox"><div class="woNumber"><div class="label">Work Order Number</div><div class="number">${h(wo.id || "")}</div></div><div class="status ${statusClass}">${h(maintenanceModel(state).label(wo))}</div></div>
        </header>

        ${printOpt("showDates") ? `<div class="dateGrid">
          <div class="cell"><div class="fieldLabel">Date Created</div><div class="fieldValue">${h(wo.created)||"&nbsp;"}</div></div>
          <div class="cell"><div class="fieldLabel">Due Date</div><div class="fieldValue">${h(wo.due)||"&nbsp;"}</div></div>
          <div class="cell"><div class="fieldLabel">Date Completed</div><div class="fieldValue">${h(wo.completed)||"&nbsp;"}</div></div>
        </div>` : ""}

        ${printOpt("showEquipment") ? `<section class="section" style="border-top:none">
          <div class="section-title">Work Order Type and Equipment Information</div>
          <div class="infoGrid">
            <div class="cell"><div class="fieldLabel">Work Order Type</div><div class="fieldValue">${h(workType)}</div></div>
            <div class="cell"><div class="fieldLabel">${attachment ? "Parent Equipment #" : "Equipment Number"}</div><div class="fieldValue mono">${h(attachment ? eq?.id : wo.equipment)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">${attachment ? "Parent Equipment" : "Equipment Name"}</div><div class="fieldValue">${h(eq?.name || wo.equipmentLabel)||"&nbsp;"}</div></div>
            ${attachment ? `<div class="cell"><div class="fieldLabel">Attachment #</div><div class="fieldValue mono">${h(attachment.id)||"&nbsp;"}</div></div><div class="cell"><div class="fieldLabel">Attachment / Implement</div><div class="fieldValue">${h(attachment.name)||"&nbsp;"}</div></div>` : ""}
            <div class="cell"><div class="fieldLabel">Make and Model</div><div class="fieldValue">${h(attachment ? `${attachment.make||""} ${attachment.model||""}`.trim() : (eq ? `${eq.make||""} ${eq.model||""}`.trim() : ""))||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Serial Number</div><div class="fieldValue mono">${h(attachment?.serial || eq?.serial)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">${h(usageDisplayLabel)}</div><div class="fieldValue mono">${h(usageDisplayValue)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">EIL #</div><div class="fieldValue mono">${h(attachment?.eilNumber || eq?.eilNumber)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Priority</div><div class="fieldValue">${h(wo.priority)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Mechanic</div><div class="fieldValue">${h(wo.tech)||"&nbsp;"}</div></div>
          </div>
        </section>` : ""}

        ${(printOpt("showFaultDescription") || printOpt("showDescription") || (wo.woType !== "Inspection" && printOpt("showMechanicNotes"))) ? `<section class="section"><div class="section-title">Work Details</div>
          <div class="textBlock"><div class="fieldLabel">Problem Reported / Requested Service</div><div style="margin-top:5px;white-space:pre-wrap">${h(cleanServiceDescription(printableDescription))||"&nbsp;"}</div></div>
          <div class="textBlock"><div class="fieldLabel">Work Description</div><div style="margin-top:5px;white-space:pre-wrap">${h(cleanServiceDescription(wo.description))||"&nbsp;"}</div></div>
          <div class="textBlock tall"><div class="fieldLabel">Mechanic Notes / Work Performed</div><div style="margin-top:5px;white-space:pre-wrap">${h(wo.mechanicNotes)||"&nbsp;"}</div></div>
        ${wo.woType==="Service" ? (()=>{
          const steps=Array.isArray(wo.taskProcedureSnapshot?.steps)&&wo.taskProcedureSnapshot.steps.length?wo.taskProcedureSnapshot.steps:(Array.isArray(wo.serviceStepLines)&&wo.serviceStepLines.length?wo.serviceStepLines:String(wo.serviceChecklist||"").split("\n").filter(Boolean));
          return steps.length?`<div class="textBlock"><div class="fieldLabel">Service Procedures — Completion Status</div><table class="data-table"><thead><tr><th style="width:16%">Status</th><th>Procedure / Work Details</th></tr></thead><tbody>${steps.map((step,i)=>`<tr><td style="font-weight:900;white-space:nowrap">${wo.serviceStepCompleted?.[i]?"Completed":"Not Completed"}</td><td>${h(step)}${(wo.taskProcedureSnapshot?.stepNotes||wo.serviceStepNotes)?.[i]?`<br><small>${h((wo.taskProcedureSnapshot?.stepNotes||wo.serviceStepNotes)[i])}</small>`:""}</td></tr>`).join("")}</tbody></table></div>`:"";
        })() : ""}
        </section>` : ""}
        ${maintenanceStatusPrintHtml(state,wo)}
        ${inspectionChecklistPrint}

        ${(printOpt("showParts") || printOpt("showOutsideServices") || printOpt("showLaborHours") || printOpt("showLaborTotal") || printOpt("showGrandTotal") || printOpt("showCosts")) ? `<section class="section" data-print-item="Parts and Labor Summary">
          <div class="summaryTitle">Parts and Labor Summary</div>
          ${printOpt("showParts") ? `<div class="miniTitle">Parts / Lubricants Used</div>
          <table class="data-table">
            <thead><tr><th style="width:50%">Part Name / Part Number</th><th style="width:13%" class="center">Quantity</th>${printOpt("showPartsUnitPrice") ? `<th style="width:18%" class="right">Unit Price</th>` : ""}${printOpt("showPartsLineTotal") ? `<th style="width:19%" class="right">Total</th>` : ""}</tr></thead>
            <tbody>
              ${partsUsed.length>0 ? partsUsed.map(part=>{ const q=+(part.qty||1); const u=+(part.unitCost||0); return `<tr><td>${part.kind==="lubricant"?`<b>Lubricant / Fluid:</b> ${h(part.name||"Fluid")}${part.partNumber?` (${h(part.partNumber)})`:""}`:h(printablePartNameWithNumber(part))}</td><td class="center">${h(q)} ${h(part.unit||"ea")}</td>${printOpt("showPartsUnitPrice") ? `<td class="right">${money(u)}</td>` : ""}${printOpt("showPartsLineTotal") ? `<td class="right">${money(q*u)}</td>` : ""}</tr>`; }).join("") : `<tr><td colspan="${2 + (printOpt("showPartsUnitPrice") ? 1 : 0) + (printOpt("showPartsLineTotal") ? 1 : 0)}" style="color:#64748b;font-style:italic">No parts listed</td></tr>`}
              ${printOpt("showPartsSubtotal") ? `<tr class="subRow"><td colspan="${2 + (printOpt("showPartsUnitPrice") ? 1 : 0) + (printOpt("showPartsLineTotal") ? 1 : 0)}">Parts / Lubricants Subtotal: ${money(partsTotal)}</td></tr>` : ""}
            </tbody>
          </table>` : ""}

          ${printOpt("showOutsideServices") ? `<div class="miniTitle" data-print-item="Outside Services Table">Outside Services</div>
          <table class="data-table">
            <thead><tr><th style="width:50%">Service Description</th><th style="width:13%" class="center">Quantity</th>${printOpt("showOutsideServicesUnitPrice") ? `<th style="width:18%" class="right">Unit Cost</th>` : ""}${printOpt("showOutsideServicesLineTotal") ? `<th style="width:19%" class="right">Total</th>` : ""}</tr></thead>
            <tbody>
              ${outsideServices.length>0 ? outsideServices.map(svc=>{ const q=+(svc.qty||1); const u=+(svc.unitCost ?? svc.cost ?? 0); return `<tr><td>${h(svc.description || svc.name || "—")}</td><td class="center">${h(q)}</td>${printOpt("showOutsideServicesUnitPrice") ? `<td class="right">${money(u)}</td>` : ""}${printOpt("showOutsideServicesLineTotal") ? `<td class="right">${money(q*u)}</td>` : ""}</tr>`; }).join("") : `<tr><td colspan="${2 + (printOpt("showOutsideServicesUnitPrice") ? 1 : 0) + (printOpt("showOutsideServicesLineTotal") ? 1 : 0)}" style="color:#64748b;font-style:italic">No outside services listed</td></tr>`}
              ${printOpt("showOutsideServicesSubtotal") ? `<tr class="subRow"><td colspan="${2 + (printOpt("showOutsideServicesUnitPrice") ? 1 : 0) + (printOpt("showOutsideServicesLineTotal") ? 1 : 0)}">Outside Services Subtotal: ${money(outsideServicesSubtotal)}</td></tr>` : ""}
            </tbody>
          </table>` : ""}

          ${(printOpt("showLaborHours") || printOpt("showLaborTotal")) ? `<div class="miniTitle" data-print-item="Labor Table">Labor</div>
          <table class="data-table">
            <thead><tr><th style="width:63%">Work Performed</th>${printOpt("showLaborHours") ? `<th style="width:15%" class="center">Hours</th>` : ""}${printOpt("showLaborTotal") ? `<th style="width:22%" class="right">Total</th>` : ""}</tr></thead>
            <tbody><tr><td>${h(wo.laborDescription || wo.laborTask || "Diagnostics and Repair")}</td>${printOpt("showLaborHours") ? `<td class="center">${laborHoursTotal.toFixed(1)}</td>` : ""}${printOpt("showLaborTotal") ? `<td class="right">${money(laborTotal)}</td>` : ""}</tr></tbody>
          </table>` : ""}
          ${printOpt("showGrandTotal") ? `<div class="grandTotal"><div>Grand Total</div><div>${money(grandTotal)}</div></div>` : ""}
        </section>` : ""}

        ${printOpt("showFooterText") && ws.footerText ? `<section class="section"><div class="section-title">Remarks</div><div class="textBlock">${h(ws.footerText)}</div></section>` : ""}
        ${printOpt("showSignature") ? `<div class="signatureGrid">
          <div><div class="sigValue">&nbsp;</div><div class="sigLine"><div class="sigLabel">Signature</div></div></div>
          <div><div class="sigValue">${h(assignedMechanicName)||"&nbsp;"}</div><div class="sigLine"><div class="sigLabel">Printed Name</div></div></div>
          <div><div class="sigValue">${h(printedDate)||"&nbsp;"}</div><div class="sigLine"><div class="sigLabel">Date</div></div></div>
        </div>` : ""}
      </div>
    </div>

    <div class="pbtn" style="position:sticky;bottom:0;z-index:9999;background:rgba(255,255,255,.96);padding:10px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;border-top:1px solid #d1d5db">
      <button class="fileBtn" onclick="if(history.length>1){history.back()}else{window.close()}">← Close / Back</button>
      <button class="printBtn" onclick="window.print()">Print / Share PDF</button>
      <a class="fileBtn" href="${h(emailHref)}">Email Work Order</a>
      <a class="fileBtn" href="${woCsv}" download="work-order-${h(wo.id)}.csv">Download Excel CSV</a>
      <button class="fileBtn" onclick="var blob=new Blob([document.documentElement.outerHTML],{type:'application/msword'});var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='work-order-${h(wo.id)}.doc';a.click();URL.revokeObjectURL(a.href);">Download Word</button>
    </div>
    ${printCustomizePanelHtml(wo.woType || "WorkOrder")}
    </body></html>`);
    win.document.close();
    win.focus();
  };

  /* ---- Tech dropdown ---- */
  /* ---- WO form fields ---- */
  const renderWOForm = () => {
    const needsInterval = form.woType==="Service" || form.woType==="Inspection";
    const typeInfo = WO_TYPES.find(t=>t.id===form.woType);
    const techObj = technicians.find(t=>t.id===form.techId);
    const TypeSection = ({ title, subtitle, accent, children }) => (
      <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${accent||T.border}`, borderRadius:10, padding:14, background:T.card }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, marginBottom:10 }}>
          <div>
            <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:accent||T.text, textTransform:"uppercase", letterSpacing:.5 }}>{title}</div>
            {subtitle && <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:3 }}>{subtitle}</div>}
          </div>
          {typeInfo && <span style={{ padding:"3px 9px", borderRadius:999, background:typeInfo.bg, color:typeInfo.color, fontFamily:T.sans, fontSize:11, fontWeight:800 }}>{typeInfo.icon} {typeInfo.id}</span>}
        </div>
        {children}
      </div>
    );
    return (
      <div className="mf-wo-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>

        <div className="mf-wo-full" style={{ gridColumn:"span 2", marginBottom:10, padding:"10px 12px", border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt, fontFamily:T.sans, fontSize:13, fontWeight:700, color:T.text }}>Work Order Type: {typeInfo?.label || `${form.woType||"Repair"} Work Order`}</div>

        <Field label="Equipment Condition" half>
          <select style={{...sel, minWidth:260, width:"100%"}} value={form.equipmentStatus||"Fully Operational"} onChange={e=>setForm(f=>({...f,equipmentStatus:e.target.value,conditionChangeRequested:true}))}>
            {["Fully Operational","Operational with Deficiencies","Out of Service / Deadline"].map(s=><option key={s} disabled={!maintenance.closed(form)&&maintenance.fault(form)&&s===maintenance.green}>{s}</option>)}
          </select>
        </Field>

        <Field label="Maintenance Status" half><select aria-label="Work order maintenance status" style={sel} value={maintenance.stage(form)} onChange={e=>setForm(f=>({...f,status:e.target.value}))}>{!WORK_ORDER_STATUS_OPTIONS.includes(maintenance.stage(form))&&<option value={maintenance.stage(form)}>{maintenance.label(form)}</option>}{WORK_ORDER_STATUS_OPTIONS.map(value=><option key={value} value={value}>{value==="Completed"?"Close Work Order…":value}</option>)}</select></Field>
        <Field label="Awaiting Parts (optional)" half><input style={inp} value={form.waitingParts||""} onChange={e=>setForm(f=>({...f,waitingParts:e.target.value}))}/></Field>
        <Field label="Parts ETA (optional)" half><input style={inp} type="date" value={form.partsETA||""} onChange={e=>setForm(f=>({...f,partsETA:e.target.value}))}/></Field>
        <Field label="Estimated Completion (optional)" half><input style={inp} type="date" value={form.estimatedCompletion||""} onChange={e=>setForm(f=>({...f,estimatedCompletion:e.target.value}))}/></Field>
        <Field label="Latest Status Note (optional)" half><input style={inp} value={form.statusNote||""} onChange={e=>setForm(f=>({...f,statusNote:e.target.value}))}/></Field>
        <Field label="Priority" half>
          <select style={sel} value={form.priority||"Medium"} onChange={e=>setForm(f=>({...f,priority:e.target.value}))}>
            {["High","Medium","Low"].map(p=><option key={p}>{p}</option>)}
          </select>
        </Field>

        <Field label="Date Created" half>
          <input
            style={inp}
            type="date"
            value={String(form.created || form.date || today()).slice(0,10)}
            onChange={e=>setForm(f=>({...f,created:e.target.value}))}
          />
        </Field>

        <Field label="Due Date" half>
          <input
            style={inp}
            type="date"
            value={form.due ? String(form.due).slice(0,10) : ""}
            onChange={e=>setForm(f=>({...f,due:e.target.value}))}
          />
        </Field>

        <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.card }}>
          <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.subtext, marginBottom:6 }}>Description <span style={{ color:T.red }}>*</span></label>
          <textarea style={{ ...inp, minHeight:90, resize:"vertical", background:T.card }} value={form.faultDescription||""} onChange={e=>setForm(f=>({...f,faultEnabled:true,faultDescription:e.target.value}))} placeholder="Describe the problem, complaint, symptom, or failure..." />
        </div>

        <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
          <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, marginBottom:8 }}>
            <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text }}>Current Usage at Work Order <span style={{ color:T.red }}>*</span></div>
            <label style={{ display:"flex", alignItems:"center", gap:6, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.subtext, cursor:"pointer" }}>
              <input type="checkbox" checked={!!form.usageNA} onChange={e=>setForm(f=>({...f,usageNA:e.target.checked,usageHours:e.target.checked?"":f.usageHours,usageMileage:e.target.checked?"":f.usageMileage}))} /> N/A
            </label>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, opacity:form.usageNA ? .65 : 1 }}>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, marginBottom:4 }}>Current Hours</label>
              <input style={inp} disabled={!!form.usageNA} type="number" step="0.1" value={form.usageHours??""} onChange={e=>setForm(f=>({...f,usageHours:e.target.value}))} placeholder="Enter current hours" />
            </div>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, marginBottom:4 }}>Current Mileage</label>
              <input style={inp} disabled={!!form.usageNA} type="number" step="1" value={form.usageMileage??""} onChange={e=>setForm(f=>({...f,usageMileage:e.target.value}))} placeholder="Enter current mileage" />
            </div>
          </div>
          <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, marginTop:6 }}>If this equipment has no usage tracking selected, enter the reading here for the WO record, or select N/A when there is truly no hour/mileage value.</div>
        </div>

        <div style={{ gridColumn:"span 2", border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.card, marginBottom:14 }}>
          <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:10 }}>Work Details</div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10 }}>
            <Field label="Work Description / Problem Reported"><textarea style={{ ...inp, minHeight:120, resize:"vertical" }} value={form.description||""} onChange={e=>setForm(f=>({...f,description:e.target.value}))} placeholder="Describe the problem reported and work requested..." /></Field>
            <Field label="Mechanic Notes / Work Performed"><textarea style={{ ...inp, minHeight:120, resize:"vertical" }} value={form.mechanicNotes||""} onChange={e=>setForm(f=>({...f,mechanicNotes:e.target.value}))} placeholder="Diagnosis, work performed, findings, and mechanic notes..." /></Field>
          </div>
          {form.woType==="Service"&&<div style={{marginTop:12,borderTop:`1px solid ${T.border}`,paddingTop:12}}>
            <div style={{fontWeight:800,fontSize:12,marginBottom:8}}>Service Procedures — Work Details</div>
            <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
              <Btn type="button" variant={form.procedureMode!=="manual"?"primary":"secondary"} onClick={()=>setForm(f=>({...f,procedureMode:"library"}))}>Use Task Library Procedure</Btn>
              <Btn type="button" variant={form.procedureMode==="manual"?"primary":"secondary"} onClick={()=>setForm(f=>({...f,procedureMode:"manual",procedureTaskId:"",manualChecklist:(f.taskProcedureSnapshot?.steps||f.serviceStepLines||[]).map((step,i)=>({step,note:f.taskProcedureSnapshot?.stepNotes?.[i]||""})),taskProcedureSnapshot:null}))}>Edit Steps Manually</Btn>
            </div>
            {form.procedureMode!=="manual"&&<Field label="Select Service Procedure"><select style={sel} value={form.procedureTaskId||""} onChange={e=>applyProcedureToWO(e.target.value)}><option value="">-- Select a saved procedure --</option>{procedureOptionsForWO("Service").map(task=><option key={task.id} value={task.id}>{task.name}</option>)}</select></Field>}
            {form.procedureMode==="manual"? <div>
              {(form.manualChecklist||[]).map((row,i)=><div key={i} style={{display:"grid",gridTemplateColumns:"24px minmax(0,1fr) minmax(0,1fr) auto",gap:8,alignItems:"center",marginBottom:8}}>
                <input type="checkbox" aria-label={`Completed: ${row.step||`Step ${i+1}`}`} checked={!!form.serviceStepCompleted?.[i]} onChange={e=>setForm(f=>({...f,serviceStepCompleted:{...(f.serviceStepCompleted||{}),[i]:e.target.checked}}))}/>
                <input style={{...inp,minWidth:0}} value={row.step||""} onChange={e=>setManualChecklistRow(i,"step",e.target.value)} placeholder="Service step"/>
                <input style={{...inp,minWidth:0}} value={row.note||""} onChange={e=>setManualChecklistRow(i,"note",e.target.value)} placeholder="Optional instruction"/>
                <Btn type="button" variant="danger" onClick={()=>removeManualChecklistRow(i)}>X</Btn>
              </div>)}
              <Btn type="button" variant="secondary" onClick={addManualChecklistRow}>+ Add Step</Btn>
            </div> : <div style={{display:"grid",gap:7}}>
              {(form.taskProcedureSnapshot?.steps||form.serviceStepLines||[]).map((step,i)=><div key={i} style={{display:"flex",alignItems:"flex-start",gap:9,padding:9,border:`1px solid ${T.border}`,borderRadius:8}}>
                <input type="checkbox" aria-label={`Completed: ${step}`} checked={!!form.serviceStepCompleted?.[i]} onChange={e=>setForm(f=>({...f,serviceStepCompleted:{...(f.serviceStepCompleted||{}),[i]:e.target.checked}}))}/>
                <div style={{flex:1,fontSize:12}}><b>{i+1}. {step}</b>{form.taskProcedureSnapshot?.stepNotes?.[i]&&<div style={{color:T.muted,marginTop:3}}>{form.taskProcedureSnapshot.stepNotes[i]}</div>}</div>
                <button type="button" onClick={()=>setForm(f=>{const snap=f.taskProcedureSnapshot||{};const steps=[...(snap.steps||f.serviceStepLines||[])];const notes=[...(snap.stepNotes||[])];steps.splice(i,1);notes.splice(i,1);const done={};steps.forEach((_,j)=>done[j]=!!f.serviceStepCompleted?.[j>=i?j+1:j]);return {...f,taskProcedureSnapshot:{...snap,steps,stepNotes:notes},serviceStepLines:steps,serviceChecklist:steps.join("\n"),serviceStepCompleted:done};})} style={{border:`1px solid ${T.border}`,borderRadius:5,background:T.card,cursor:"pointer",padding:"4px 7px"}}>Remove</button>
              </div>)}
            </div>}
          </div>}

        </div>

        {form.woType==="Inspection"&&(
          <TypeSection title={`${form.woType} Checklist / Procedure`} subtitle="Use a saved Task Library procedure or build this work order checklist manually." accent={form.woType==="Service"?"#ca8a04":"#16a34a"}>
            <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
              <Btn type="button" variant={form.procedureMode!=="manual"?"primary":"secondary"} onClick={()=>setForm(f=>({...f,procedureMode:"library"}))}>Use Task Library Procedure</Btn>
              <Btn type="button" variant={form.procedureMode==="manual"?"primary":"secondary"} onClick={()=>setForm(f=>({...f,procedureMode:"manual",procedureTaskId:"",taskProcedureSnapshot:null}))}>Build Checklist Manually</Btn>
            </div>
            {form.procedureMode!=="manual"?<div>
              <Field label={`${form.woType==="Inspection"?"Inspection":"Service"} Procedure`}>
                <select style={sel} value={form.procedureTaskId||""} onChange={e=>applyProcedureToWO(e.target.value)}>
                  <option value="">-- Select a saved procedure --</option>
                  {procedureOptionsForWO(form.woType).map(task=><option key={task.id} value={task.id}>{task.name}</option>)}
                </select>
              </Field>
              {form.taskProcedureSnapshot?.steps?.length>0&&<div style={{display:"grid",gap:7,marginTop:8}}>
                {form.taskProcedureSnapshot.steps.map((step,i)=><div key={i} style={{padding:9,border:`1px solid ${T.border}`,borderRadius:8,background:T.grayLt,fontSize:12,display:"flex",gap:9,alignItems:"flex-start"}}>{form.woType==="Service"&&<input type="checkbox" aria-label={`Completed: ${step}`} checked={!!form.serviceStepCompleted?.[i]} onChange={e=>setForm(f=>({...f,serviceStepCompleted:{...(f.serviceStepCompleted||{}),[i]:e.target.checked}}))}/>}<div><b>{i+1}. {step}</b>{form.taskProcedureSnapshot.stepNotes?.[i]&&<div style={{color:T.muted,marginTop:3}}>Instruction / spec: {form.taskProcedureSnapshot.stepNotes[i]}</div>}</div>{form.woType==="Service"&&<button type="button" title="Remove procedure from this work order only" onClick={()=>setForm(f=>{const snap=f.taskProcedureSnapshot||{};const steps=[...(snap.steps||[])];const notes=[...(snap.stepNotes||[])];steps.splice(i,1);notes.splice(i,1);const done={};steps.forEach((_,j)=>{done[j]=!!f.serviceStepCompleted?.[j>=i?j+1:j];});return {...f,taskProcedureSnapshot:{...snap,steps,stepNotes:notes},serviceStepLines:steps,serviceChecklist:steps.join("\n"),serviceStepCompleted:done};})} style={{marginLeft:"auto",border:`1px solid ${T.border}`,background:T.card,borderRadius:5,cursor:"pointer",padding:"4px 7px"}}>Remove</button>}</div>)}
              </div>}
            </div>:<div>
              <div style={{fontSize:12,color:T.muted,marginBottom:8}}>Add the steps needed for this work order. Each step can include an instruction, specification, fluid, torque, or other note.</div>
              {(form.manualChecklist||[]).map((row,i)=><div key={i} style={{display:"grid",gridTemplateColumns:"32px minmax(180px,1fr) minmax(180px,1fr) auto",gap:8,alignItems:"center",marginBottom:8}}>
                <div style={{display:"flex",alignItems:"center",gap:4}}>{form.woType==="Service"&&<input type="checkbox" checked={!!form.serviceStepCompleted?.[i]} onChange={e=>setForm(f=>({...f,serviceStepCompleted:{...(f.serviceStepCompleted||{}),[i]:e.target.checked}}))}/>}<b>{i+1}</b></div>
                <input style={inp} value={row.step||""} onChange={e=>setManualChecklistRow(i,"step",e.target.value)} placeholder="Checklist step"/>
                <input style={inp} value={row.note||""} onChange={e=>setManualChecklistRow(i,"note",e.target.value)} placeholder="Instruction / specification (optional)"/>
                <Btn type="button" variant="danger" onClick={()=>removeManualChecklistRow(i)}>X</Btn>
              </div>)}
              <Btn type="button" variant="secondary" onClick={addManualChecklistRow}>+ Add Checklist Step</Btn>
            </div>}
          </TypeSection>
        )}

        {form.woType === "Inspection" && (
          <div
            onClick={(e)=>e.stopPropagation()}
            onKeyDown={(e)=>e.stopPropagation()}
            style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.card }}
          >
            <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:8 }}>Inspection Checklist Results</div>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginBottom:10 }}>Mark Pass or Fail for each inspection step. Comments are useful when a step fails.</div>
            {(() => {
              const rows = Array.isArray(form.inspectionStepResults) && form.inspectionStepResults.length
                ? form.inspectionStepResults
                : String(form.inspectionSteps || form.workPerformed || "").split(/\n+/).map((step,i)=>({ id:`step-${i}`, step:step.trim(), result:"", comment:"" })).filter(x=>x.step);
              const setInspectionRow = (idx, changes) => {
                const next = rows.map((r,i)=>i===idx?{...r,...changes}:r);
                setForm(f=>({...f, inspectionStepResults:next}));
              };
              if(!rows.length) return <div style={{ color:T.muted, fontFamily:T.sans, fontSize:13 }}>No inspection steps recorded.</div>;
              return <div style={{ display:"grid", gap:8 }}>
                {rows.map((r,i)=>(
                  <div key={r.id||i} style={{ display:"grid", gridTemplateColumns:"minmax(220px,1fr) 90px 90px minmax(180px,.8fr)", gap:8, alignItems:"center", padding:8, border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt }}>
                    <div style={{ fontFamily:T.sans, fontSize:13 }}><b>{i+1}.</b> {r.step}</div>
                    <button type="button" onClick={(e)=>{ e.stopPropagation(); setInspectionRow(i,{result:"Pass"}); }} style={{...inp, padding:"7px 10px", background:r.result==="Pass"?"#dcfce7":"#fff", borderColor:r.result==="Pass"?"#16a34a":T.border, fontWeight:700}}>Pass</button>
                    <button type="button" onClick={(e)=>{ e.stopPropagation(); setInspectionRow(i,{result:"Fail"}); }} style={{...inp, padding:"7px 10px", background:r.result==="Fail"?"#fee2e2":"#fff", borderColor:r.result==="Fail"?"#dc2626":T.border, fontWeight:700}}>Fail</button>
                    <input style={inp} value={r.comment||""} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onChange={e=>setInspectionRow(i,{comment:e.target.value})} placeholder="Comment if failed" />
                  </div>
                ))}
              </div>;
            })()}
          </div>
        )}

        {/* Parts */}
        <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
          <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:8 }}>Parts / Lubricants Used</label>
          {(form.partsUsed||[]).map((p,idx)=>(
            <div key={idx}>
              <div style={{ display:"grid", gridTemplateColumns:(p.partId||p.kind==="lubricant")?"minmax(180px,1fr) 82px 96px 110px auto auto":"minmax(150px,1fr) 115px 75px 75px 90px 100px 100px auto auto", gap:8, marginBottom:4, alignItems:"center" }}>
                <div style={{ position:"relative" }}>
                  <input style={inp} placeholder="Part / lubricant name or pick from inventory..." value={p.name||""} onChange={e=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[idx]=changeWorkOrderPartName(arr[idx],e.target.value); return {...f,partsUsed:arr}; })} />
                  {p.partId && <span style={{ position:"absolute", right:8, top:"50%", transform:"translateY(-50%)", fontFamily:T.mono, fontSize:9, color:T.green }}>inv</span>}
                </div>
                {!p.partId && p.kind!=="lubricant" && <input style={{...inp, minWidth:90}} placeholder="Part # (optional)" aria-label="Part number" value={p.partNumber||""} onChange={e=>setForm(f=>{const arr=[...(f.partsUsed||[])];arr[idx]={...arr[idx],partNumber:e.target.value};return {...f,partsUsed:arr};})}/>}
                <input style={{ ...inp, textAlign:"center" }} type="number" min="0" step="0.01" placeholder="Used" title="Quantity used on this work order" value={p.qty||""} onChange={e=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[idx]=arr[idx].kind==="lubricant"?priceWorkOrderFluid({...arr[idx],qty:e.target.value},state.lubricants||[]):{...arr[idx],qty:e.target.value}; return {...f,partsUsed:arr}; })} />
                {!p.partId && p.kind!=="lubricant" && <input style={{ ...inp, textAlign:"center" }} type="number" min="0" step="0.01" placeholder="Received" title="Quantity purchased/received into inventory" value={p.receivedQty||""} onChange={e=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[idx]={...arr[idx],receivedQty:e.target.value,receiptApplied:false}; return {...f,partsUsed:arr}; })} />}
                <select aria-label={p.kind==="lubricant"?"Oil unit":"Part unit"} style={sel} value={p.unit||"ea"} onChange={e=>handleUnitSelectChange(e.target.value, p.unit||"ea", v=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[idx]=arr[idx].kind==="lubricant"?priceWorkOrderFluid({...arr[idx],unit:v},state.lubricants||[]):{...arr[idx],unit:v}; return {...f,partsUsed:arr}; }))}>
                  {p.kind==="lubricant"?<><option value="qt">Quarts</option><option value="gal">Gallons</option><option value="L">Liters</option><option value="mL">Milliliters</option><option value="pt">US pints</option><option value="flOz">US fl oz</option>{!["qt","gal","L","mL","pt","flOz"].includes(p.unit)&&<option value={p.unit}>{p.unit} (saved unit)</option>}</>:<>{getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}<option value="__new_unit__">+ Add new...</option></>}
                </select>
                <input style={inp} {...decimalInputAttrs({ placeholder:"Cost / each" })} title="Enter cost per each OR total purchase cost" value={p.unitCost||""} onChange={e=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; const unitCost=sanitizeDecimalInput(e.target.value); const rq=+(arr[idx]?.receivedQty||0); arr[idx]={...arr[idx],unitCost,totalPurchaseCost:rq&&unitCost!==""?String(rq*(+unitCost)):arr[idx]?.totalPurchaseCost||""}; return {...f,partsUsed:arr}; })} />
                {!p.partId && p.kind!=="lubricant" && <input style={inp} {...decimalInputAttrs({ placeholder:"Total purchase $" })} title="Enter total purchase cost OR cost per each" value={p.totalPurchaseCost||""} onChange={e=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; const totalPurchaseCost=sanitizeDecimalInput(e.target.value); const rq=+(arr[idx]?.receivedQty||0); arr[idx]={...arr[idx],totalPurchaseCost,unitCost:rq&&totalPurchaseCost!==""?String((+totalPurchaseCost)/rq):arr[idx]?.unitCost||""}; return {...f,partsUsed:arr}; })} />}
                {p.kind!=="lubricant"&&<button onClick={()=>setShowNewPart(showNewPart===idx?null:idx)} style={{ padding:"6px 8px", border:`1px solid ${T.border}`, borderRadius:6, background:T.grayLt, cursor:"pointer", fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.accent, whiteSpace:"nowrap" }}>
                  {showNewPart===idx?"Close Inventory":"Inventory"}
                </button>}
                <button onClick={()=>setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr.splice(idx,1); return {...f,partsUsed:arr}; })} title="Remove part" aria-label="Remove part" style={{ width:28, minWidth:28, maxWidth:28, height:28, padding:0, display:"inline-flex", alignItems:"center", justifyContent:"center", justifySelf:"end", border:`1px solid ${T.red}`, borderRadius:999, background:"none", color:T.red, cursor:"pointer", fontFamily:T.sans, fontSize:15, lineHeight:1, fontWeight:700 }}>×</button>
              </div>
              {p.partId && (
                <div style={{ fontFamily:T.sans, fontSize:11, color:(+p.qty||0)>(+p.availableQty||0)?T.red:T.green, margin:"0 0 6px 2px", fontWeight:600 }}>
                  Inventory selected{p.partNumber?` • #${p.partNumber}`:""} • Available: {p.availableQty ?? 0} {p.unit||"ea"}{(+p.qty||0)>(+p.availableQty||0)?" • Not enough stock":""}
                </div>
              )}
              {showNewPart===idx && (
                <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"10px 12px", marginBottom:8 }}>
                  <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:8 }}>Pick from Inventory</div>
                  <div style={{ display:"flex", flexDirection:"column", gap:4, maxHeight:160, overflowY:"auto", marginBottom:10 }}>
                    {/* Model-matched parts first */}
                    {(() => {
                      const eq = state.equipment.find(e=>e.id===form.equipment);
                      const eqKey = `${eq?.make||""} ${eq?.model||""}`.trim().toLowerCase();
                      const search = String(p.partSearch || p.name || "").trim().toLowerCase();
                      const inStock = (state.parts||[]).filter(pt=>(+pt.qty||0)>0);
                      const searchable = inStock.filter(pt=>{
                        if(!search) return true;
                        return `${pt.name||""} ${pt.partNumber||""} ${pt.category||""} ${pt.vendor||""} ${pt.modelFit||""}`.toLowerCase().includes(search);
                      });
                      const matched = searchable.filter(pt=>pt.modelFit&&eqKey&&pt.modelFit.toLowerCase().split(",").some(m=>eqKey.includes(m.trim().toLowerCase())||m.trim().toLowerCase().includes(eqKey)));
                      const other   = searchable.filter(pt=>!matched.find(m=>m.id===pt.id));
                      const setPartSearch = (value) => setForm(f=>{ const arr=[...(f.partsUsed||[])]; arr[idx]=changeWorkOrderPartName(arr[idx],value); return {...f,partsUsed:arr}; });
                      const renderRow = (pt, highlight) => (
                        <button key={pt.id} onClick={()=>{ addPartFromInventory(pt,idx); setShowNewPart(null); }} style={{ display:"flex", justifyContent:"space-between", alignItems:"center", padding:"6px 10px", background:highlight?"#f0fdf4":"#fff", border:`1px solid ${highlight?"#86efac":T.border}`, borderRadius:6, cursor:"pointer", textAlign:"left", fontFamily:T.sans, fontSize:12 }}>
                          <span><b>{pt.name}</b> <span style={{ color:T.muted, fontSize:11 }}>{pt.partNumber?`#${pt.partNumber}`:"No part #"}</span> {highlight&&<span style={{ color:T.green, fontSize:10, fontWeight:700 }}>Model Match</span>}</span>
                          <span style={{ color:T.green, fontFamily:T.mono, fontSize:11, marginLeft:8, flexShrink:0 }}>Qty:{pt.qty} {pt.unit||"ea"} | {moneyFmt(pt.unitCost)}</span>
                        </button>
                      );
                      return (<>
                        <input style={{...inp, marginBottom:8}} placeholder="Search inventory by part name, part #, category, vendor, or model..." value={p.partSearch || p.name || ""} onChange={e=>setPartSearch(e.target.value)} autoFocus />
                        {matched.length>0&&<div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.green, textTransform:"uppercase", letterSpacing:.5, padding:"2px 0" }}>Model-Specific Parts</div>}
                        {matched.map(pt=>renderRow(pt,true))}
                        {other.length>0&&matched.length>0&&<div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5, padding:"4px 0 2px" }}>All Other Parts</div>}
                        {other.map(pt=>renderRow(pt,false))}
                        {inStock.length===0&&<div style={{ color:T.muted, fontSize:12, fontFamily:T.sans }}>No parts in stock.</div>}
                        {inStock.length>0&&searchable.length===0&&<div style={{ color:T.muted, fontSize:12, fontFamily:T.sans }}>No inventory parts match that search.</div>}
                      </>);
                    })()}
                  </div>
                  <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:6 }}>Or Add New Part to Inventory</div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 80px 80px 90px 80px", gap:6, marginBottom:6 }}>
                    <input style={inp} placeholder="Part name*" value={newPartForm.name||""} onChange={e=>setNewPartForm(f=>({...f,name:e.target.value}))} />
                    <input style={inp} placeholder="Part number" value={newPartForm.partNumber||""} onChange={e=>setNewPartForm(f=>({...f,partNumber:e.target.value}))} />
                    <input style={inp} placeholder="Stock" type="number" value={newPartForm.qty||""} onChange={e=>setNewPartForm(f=>({...f,qty:e.target.value}))} />
                    <input style={inp} placeholder="Min" type="number" value={newPartForm.minQty||""} onChange={e=>setNewPartForm(f=>({...f,minQty:e.target.value}))} />
                    <select style={sel} value={newPartForm.unit||"ea"} onChange={e=>handleUnitSelectChange(e.target.value, newPartForm.unit||"ea", v=>setNewPartForm(f=>({...f,unit:v})))}>{getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}<option value="__new_unit__">+ Add new...</option></select>
                    <input style={inp} {...decimalInputAttrs({ placeholder:"$/unit (0.0000)" })} value={newPartForm.unitCost||""} onChange={e=>setNewPartForm(f=>({...f,unitCost:sanitizeDecimalInput(e.target.value)}))} />
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr auto", gap:6 }}>
                    <input style={inp} list="wo-part-category-options" placeholder="Category" value={newPartForm.category||""} onChange={e=>setNewPartForm(f=>({...f,category:e.target.value}))} />
                    <datalist id="wo-part-category-options">{partCategories.map(c=><option key={c} value={c} />)}</datalist>
                    <input style={inp} placeholder="Vendor" value={newPartForm.vendor||""} onChange={e=>setNewPartForm(f=>({...f,vendor:e.target.value}))} />
                    <input style={inp} list="equipment-model-options" placeholder="Fits model (optional)" value={newPartForm.modelFit||""} onChange={e=>setNewPartForm(f=>({...f,modelFit:e.target.value}))} />
                    <datalist id="equipment-model-options">{getEquipmentModelOptions(state.equipment).map(m=><option key={m} value={m} />)}</datalist>
                    <Btn small onClick={()=>addNewPartToInventory(idx)}>Add & Use</Btn>
                  </div>
                </div>
              )}
            </div>
          ))}
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:8,marginTop:8}}>
            <Btn variant="secondary" onClick={()=>{setShowNewFluid(false);setShowLubricantPicker(false);setShowPartAddChoice("choose");}}>+ Add Part / Lubricant</Btn>
          </div>
          {showPartAddChoice==="choose"&&<div style={{display:"flex",gap:8,flexWrap:"wrap",marginTop:8}}><Btn variant="secondary" onClick={()=>setShowPartAddChoice("inventory")}>Use from Inventory</Btn><Btn variant="secondary" onClick={()=>setShowPartAddChoice("new")}>Add New Item</Btn><Btn variant="secondary" onClick={()=>setShowPartAddChoice(false)}>Cancel</Btn></div>}
          {showPartAddChoice&&showPartAddChoice!=="choose"&&<div style={{marginTop:10,padding:12,border:`1px solid ${T.border}`,borderRadius:8,background:T.card}}>
            <Field label={showPartAddChoice==="inventory"?"Use from inventory":"Add new item"}><select aria-label="Choose part or oil" style={sel} value="" onChange={event=>{
              const kind=event.target.value;
              if(!kind)return;
              if(kind==="oil"){
                if(showPartAddChoice==="inventory"){setLubricantPick({id:"",qty:"",unit:"qt"});setShowLubricantPicker(true);}
                else {setNewFluid({name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",usedQty:"",usedUnit:"qt"});setShowNewFluid(true);}
              } else {
                const index=(form.partsUsed||[]).length;
                setForm(current=>({...current,partsUsed:[...(current.partsUsed||[]),{name:"",qty:1,receivedQty:"",unit:"ea",unitCost:"",totalPurchaseCost:"",receiptApplied:false}]}));
                setNewPartForm({});setShowNewPart(showPartAddChoice==="inventory"?index:null);
              }
              setShowPartAddChoice(false);
            }}><option value="">Choose Part or Oil / Fluid…</option><option value="part">Part</option><option value="oil">Oil / Fluid</option></select></Field>
            <Btn small variant="secondary" onClick={()=>setShowPartAddChoice(false)}>Cancel</Btn>
          </div>}

        </div>



        {showNewFluid&&<div style={{gridColumn:"span 2",marginBottom:14,border:`1px solid ${T.border}`,borderRadius:8,padding:12,background:T.grayLt}}>
          <div style={{fontWeight:800,marginBottom:8}}>Add New Lubricant / Fluid to Inventory and Work Order</div>
          <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(145px,1fr))",gap:8}}>
            <Field label="Product Name"><input style={inp} value={newFluid.name} onChange={e=>setNewFluid(f=>({...f,name:e.target.value}))}/></Field>
            <Field label="Fluid Type"><select style={sel} value={newFluid.type} onChange={e=>setNewFluid(f=>({...f,type:e.target.value}))}>{["Engine Oil","Hydraulic Fluid","Coolant","Gear Oil","Transmission Fluid","Grease","Other Fluid"].map(x=><option key={x}>{x}</option>)}</select></Field>
            <Field label="Grade"><input style={inp} value={newFluid.grade} onChange={e=>setNewFluid(f=>({...f,grade:e.target.value}))}/></Field>
            <Field label="Quantity Received"><input style={inp} type="number" min="0" step="0.01" value={newFluid.containerQty} onChange={e=>setNewFluid(f=>({...f,containerQty:e.target.value}))}/></Field>
            <Field label="Received Unit"><select style={sel} value={newFluid.containerUnit} onChange={e=>setNewFluid(f=>({...f,containerUnit:e.target.value}))}><option value="gal">Gallons</option><option value="qt">Quarts</option><option value="L">Liters</option><option value="mL">Milliliters</option><option value="pt">US pints</option><option value="flOz">US fl oz</option></select></Field>
            <Field label="Total Purchase Cost"><input style={inp} type="number" min="0" step="0.01" value={newFluid.totalPrice} onChange={e=>setNewFluid(f=>({...f,totalPrice:e.target.value}))}/></Field>
            <Field label="Amount Used"><div style={{display:"flex",gap:5}}><input aria-label="Amount used" style={{...inp,width:75,minWidth:0,flex:1}} type="number" min="0" step="0.01" value={newFluid.usedQty} onChange={e=>setNewFluid(f=>({...f,usedQty:e.target.value}))}/><select aria-label="Unit used" style={{...sel,width:95,minWidth:0,flex:1}} value={newFluid.usedUnit} onChange={e=>setNewFluid(f=>({...f,usedUnit:e.target.value}))}><option value="qt">Quarts</option><option value="gal">Gallons</option><option value="L">Liters</option><option value="mL">Milliliters</option><option value="pt">US pints</option><option value="flOz">US fl oz</option></select></div></Field>
          </div>
          {Number(newFluid.containerQty)>0&&Number(newFluid.usedQty)>0&&Number.isFinite(fluidQuantityGallons(newFluid.usedQty,newFluid.usedUnit))&&<div role="status" style={{marginTop:10,fontSize:13,fontWeight:700}}>Cost for {newFluid.usedQty} {newFluid.usedUnit}: {moneyFmt(fluidQuantityGallons(newFluid.usedQty,newFluid.usedUnit)*fluidPurchaseCostPerGallon(newFluid))}</div>}
          <div style={{display:"flex",gap:8,marginTop:10}}><Btn small onClick={addNewFluidToWO}>Add & Use Fluid</Btn><Btn small variant="secondary" onClick={()=>setShowNewFluid(false)}>Cancel</Btn></div>
        </div>}
        {showLubricantPicker&&<div style={{gridColumn:"span 2",marginBottom:14,border:`1px solid ${T.border}`,borderRadius:8,padding:12,background:T.grayLt}}>
          <div style={{fontWeight:800,marginBottom:8}}>Use Lubricant / Fluid From Inventory</div>
          <div style={{display:"grid",gridTemplateColumns:"minmax(150px,2fr) minmax(170px,1fr) auto auto",gap:8,alignItems:"end"}}>
            <Field label="Lubricant / Fluid"><select style={sel} value={lubricantPick.id} onChange={e=>setLubricantPick(x=>({...x,id:e.target.value}))}><option value="">Select fluid…</option>{(state.lubricants||[]).filter(l=>(+l.onHand||0)>0).map(l=><option key={l.id} value={l.id}>{l.name}{l.grade?` — ${l.grade}`:""} — {(+l.onHand||0).toFixed(2)} gal</option>)}</select></Field>
            <Field label="Amount / Unit"><div style={{display:"flex",gap:5,minWidth:0}}><input aria-label="Fluid amount" style={{...inp,width:72,minWidth:0,flex:"1 1 70px"}} type="number" min="0" step="0.01" value={lubricantPick.qty} onChange={e=>setLubricantPick(x=>({...x,qty:e.target.value}))}/><select aria-label="Fluid unit" style={{...sel,width:98,minWidth:0,flex:"1 1 90px"}} value={lubricantPick.unit} onChange={e=>setLubricantPick(x=>({...x,unit:e.target.value}))}><option value="qt">Quarts</option><option value="gal">Gallons</option><option value="L">Liters</option><option value="mL">Milliliters</option><option value="pt">US pints</option><option value="flOz">US fl oz</option></select></div></Field>
            <Btn small onClick={addLubricantLine}>Add Fluid</Btn><Btn small variant="secondary" onClick={()=>setShowLubricantPicker(false)}>Cancel</Btn>
          </div>
          {lubricantPick.id&&Number(lubricantPick.qty)>0&&<div role="status" style={{marginTop:10,fontSize:13,fontWeight:700}}>Cost for {lubricantPick.qty} {lubricantPick.unit}: {moneyFmt(fluidQuantityGallons(lubricantPick.qty,lubricantPick.unit)*fluidPurchaseCostPerGallon((state.lubricants||[]).find(fluid=>String(fluid.id)===String(lubricantPick.id))||{}))}</div>}
        </div>}

        {/* Outside Services */}
        <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
          <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:8 }}>Outside Services</label>
          <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, marginBottom:8 }}>Use this for outsourced services like DPF cleaning, tire mounting, machine work, welding, hydraulic hose fabrication, or vendor repairs.</div>
          {(form.outsideServices||[]).map((svc,idx)=>(
            <div key={idx} style={{ display:"grid", gridTemplateColumns:"1fr 80px 110px 110px auto", gap:8, marginBottom:8, alignItems:"center" }}>
              <input style={inp} placeholder="Service description..." value={svc.description||svc.name||""} onChange={e=>setForm(f=>{ const arr=[...(f.outsideServices||[])]; arr[idx]={...arr[idx],description:e.target.value}; return {...f,outsideServices:arr}; })} />
              <input style={{ ...inp, textAlign:"center" }} type="number" min="1" step="0.01" placeholder="Qty" value={svc.qty||""} onChange={e=>setForm(f=>{ const arr=[...(f.outsideServices||[])]; arr[idx]={...arr[idx],qty:e.target.value}; return {...f,outsideServices:arr}; })} />
              <input style={inp} {...decimalInputAttrs({ placeholder:"Unit Cost (0.0000)" })} value={svc.unitCost ?? svc.cost ?? ""} onChange={e=>setForm(f=>{ const arr=[...(f.outsideServices||[])]; arr[idx]={...arr[idx],unitCost:sanitizeDecimalInput(e.target.value)}; return {...f,outsideServices:arr}; })} />
              <div style={{ fontFamily:T.mono, fontSize:12, fontWeight:700, color:T.text, textAlign:"right" }}>{moneyFmt(lineItemTotal(svc))}</div>
              <button onClick={()=>setForm(f=>{ const arr=[...(f.outsideServices||[])]; arr.splice(idx,1); return {...f,outsideServices:arr}; })} style={{ padding:"6px 10px", border:`1px solid ${T.red}`, borderRadius:6, background:"none", color:T.red, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>X</button>
            </div>
          ))}
          <button onClick={()=>setForm(f=>({...f,outsideServices:[...(f.outsideServices||[]),{description:"",qty:1,unitCost:""}]}))} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"7px 16px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600, width:"100%" }}>
            + Add Outside Service
          </button>
        </div>

        {/* Work order photos / attachments */}
        <div className="mf-wo-attachments" style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:10, padding:12, background:T.card }}>
          <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:4 }}>Pictures & Attachments</div>
          <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, marginBottom:10 }}>Add equipment damage photos, before/after pictures, receipts, vendor paperwork, or other work-order documents.</div>
          <DocUploader photoFriendly label="Work Order Pictures & Files" category="Work Order" documents={form.documents||form.attachments||[]} onChange={docs=>setForm(f=>({...f,documents:docs,attachments:undefined}))} />
        </div>

        {/* Mechanic inline */}
        <div style={{ gridColumn:"span 2", marginBottom:0 }}>
          <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Mechanic</label>
          {defaultMechanic ? (
            <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"10px 12px" }}>
              <div>
                <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:800, color:T.text }}>{form.tech || defaultMechanic.name}</div>
                <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted }}>Only mechanic created — automatically assigned to this work order.</div>
              </div>
              <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted, whiteSpace:"nowrap" }}>Rate: ${defaultMechanic.laborRate||0}/hr</div>
            </div>
          ) : (
            <>
              <div style={{ display:"flex", gap:8, alignItems:"flex-start", flexWrap:"wrap" }}>
                <select style={{ ...sel, flex:1, minWidth:180 }} value={form.techId||""} onChange={e=>{ if(e.target.value==="__new__"){ setShowNewTech(true); } else { selectTech(e.target.value); setShowNewTech(false); } }}>
                  <option value="">-- Select Mechanic --</option>
                  {technicians.map(t=><option key={t.id} value={t.id}>{t.name}{t.laborRate?` ($${t.laborRate}/hr)`:""}</option>)}
                  <option value="__new__">+ Add New Mechanic...</option>
                </select>
                {form.techId && <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted, paddingTop:8 }}>Rate: ${technicians.find(t=>t.id===form.techId)?.laborRate||0}/hr</div>}
              </div>
              {technicians.length > 1 && !form.techId && (
                <div style={{ fontFamily:T.sans, fontSize:11, color:T.orange, marginTop:5, fontWeight:700 }}>Multiple mechanics found — choose who is assigned to this work order.</div>
              )}
            </>
          )}
          {showNewTech && !defaultMechanic && (
            <div style={{ marginTop:10, background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"12px 14px", display:"grid", gridTemplateColumns:"1fr 1fr 1fr auto", gap:8, alignItems:"flex-end" }}>
              <div>
                <label style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, display:"block", marginBottom:4 }}>Full Name</label>
                <input style={inp} value={newTech.name} onChange={e=>setNewTech(n=>({...n,name:e.target.value}))} placeholder="First Last" />
              </div>
              <div>
                <label style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, display:"block", marginBottom:4 }}>Position</label>
                <input style={inp} value={newTech.position} onChange={e=>setNewTech(n=>({...n,position:e.target.value}))} placeholder="Mechanic" />
              </div>
              <div>
                <label style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, display:"block", marginBottom:4 }}>Labor Rate ($/hr)</label>
                <input style={inp} {...decimalInputAttrs({ placeholder:"45" })} value={newTech.laborRate} onChange={e=>setNewTech(n=>({...n,laborRate:sanitizeDecimalInput(e.target.value)}))} />
              </div>
              <div style={{ display:"flex", gap:6 }}>
                <Btn small onClick={addNewTech}>Save</Btn>
                <Btn small variant="secondary" onClick={()=>setShowNewTech(false)}>X</Btn>
              </div>
            </div>
          )}
        </div>

        <Field label="Labor Hours" half>
          <input style={inp} type="number" value={form.laborHours||0} onChange={e=>{ const hrs=+e.target.value; const rate=techObj?.laborRate||0; setForm(f=>({...f,laborHours:hrs,laborCost:rate?hrs*rate:f.laborCost})); }} />
        </Field>
        <Field label="Labor Cost ($)" half>
          <input style={inp} {...decimalInputAttrs()} value={form.laborCost ?? ""} onChange={e=>setForm(f=>({...f,laborCost:sanitizeDecimalInput(e.target.value)}))} />
        </Field>




      </div>
    );
  };

  /* WO Detail render function - avoids remount */
  const renderWODetail = (wo) => {
    if(!wo) return null;
    const eq = state.equipment.find(e=>e.id===wo.equipment);
    const typeInfo = WO_TYPES.find(t=>t.id===wo.woType);
    const partsUsed = wo.partsUsed||[];
    const partsTotal = partsUsed.reduce((s,p)=>s+lineItemTotal(p),0);
    const outsideServices = wo.outsideServices||[];
    const outsideServicesSubtotal = outsideServicesTotal(outsideServices);
    const total = (+wo.laborCost||0)+partsTotal+outsideServicesSubtotal;
    const isCompleted = wo.status==="Completed";

    const completeWO = async () => {
      const closeout=await requestCloseout(wo);if(!closeout)return;
      const updated=maintenance.reconcile({...wo,...closeout},wo).wo;
      dispatch({type:"UPDATE_WO",payload:updated});setModal(null);setDetailWO(null);
      if(confirm("Work order closed. Would you like to print it?"))printWO(updated);
    };

    const updateWO = () => {
      dispatch({ type:"UPDATE_WO", payload:{ ...wo, ...form } });
      setModal(null); setDetailWO(null);
    };

    return (
      <div className="mf-wo-phone-detail" style={{ display:"flex", flexDirection:"column", gap:14 }}>
        {/* Header */}
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:10 }}>
          <div>
            <div style={{ display:"flex", gap:8, alignItems:"center", flexWrap:"wrap", marginBottom:4 }}>
              <span style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{wo.id}</span>
              <Badge label={wo.status} />
              <Badge label={wo.priority} type="priority" />
              {typeInfo && <span style={{ padding:"2px 5px", borderRadius:4, background:typeInfo.bg, color:typeInfo.color, fontSize:10, fontWeight:600 }}>{typeInfo.icon} {typeInfo.id}</span>}
              {wo.autoGenerated && <span style={{ padding:"2px 8px", borderRadius:4, background:"#f5f3ff", color:"#7c3aed", fontSize:11, fontWeight:600 }}>AUTO</span>}
            </div>
            <h3 style={{ margin:0, fontFamily:T.sans, fontSize:18, fontWeight:700, color:T.text }}>{wo.title}</h3>
            {wo.serviceInterval && wo.woType!=="Repair" && <div style={{ fontFamily:T.mono, fontSize:11, color:T.accent, marginTop:2 }}>{wo.serviceInterval}</div>}
          </div>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
            <Btn small variant="secondary" onClick={()=>printWO(wo)}>Print / PDF</Btn>
            <Btn small variant="danger" onClick={()=>del(wo.id)}>Delete</Btn>
            {!isCompleted && !editMode && <Btn small onClick={()=>setEditMode(true)} style={{ background:"#1e40af", borderColor:"#1e40af" }}>Update Work Order</Btn>}
            {!isCompleted && editMode && <Btn small onClick={()=>save(true)}>Save Changes</Btn>}
            {!isCompleted && editMode && <Btn small variant="secondary" onClick={()=>{ setEditMode(false); setForm({...wo, partsUsed:wo.partsUsed||[], outsideServices:wo.outsideServices||[]}); }}>Cancel Edit</Btn>}
            {!isCompleted && !editMode && <Btn small onClick={completeWO} style={{ background:T.green, borderColor:T.green }}>Close Work Order</Btn>}
            <Btn small variant="danger" onClick={()=>del(wo.id)}>Delete</Btn>
          </div>
        </div>

        {/* Info grid */}
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:12 }}>
          {[["Equipment", eq?.name||wo.equipmentLabel||wo.equipment],["Mechanic",wo.tech],["Created",wo.created],["Due",wo.due],["Completed",wo.completed||"—"],["Labor Hours",`${wo.laborHours||0} hrs`]].map(([k,v])=>(
            <div key={k} style={{ background:T.grayLt, borderRadius:6, padding:"8px 12px", border:`1px solid ${T.border}` }}>
              <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{k}</div>
              <div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:3 }}>{v||"—"}</div>
            </div>
          ))}
        </div>

        {wo.faultEnabled && (
          <div style={{ background:T.grayLt, borderRadius:6, padding:"10px 12px", border:`1px solid ${T.border}` }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:4 }}>Description</div>
            <div style={{ minHeight:70, fontFamily:T.sans, fontSize:13, color:wo.faultDescription?T.text:T.muted, lineHeight:1.6, fontStyle:wo.faultDescription?"normal":"italic" }}>{wo.faultDescription||"No description recorded."}</div>
          </div>
        )}

        {/* Description */}
        <div style={{ background:T.grayLt, borderRadius:6, padding:"10px 12px", border:`1px solid ${T.border}` }}>
          <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:4 }}>{wo.woType==="Service" ? "Service Description & Work Performed" : "Work Description"}</div>
          <div style={{ minHeight:90, fontFamily:T.sans, fontSize:13, color:wo.description?T.text:T.muted, lineHeight:1.6, fontStyle:wo.description?"normal":"italic" }}>{wo.description||"No work description recorded."}</div>
        </div>


        {wo.woType==="Inspection" && (Array.isArray((editMode?form:wo).inspectionStepResults) || (wo.inspectionSteps||wo.workPerformed)) && (
          <div
            onClick={(e)=>e.stopPropagation()}
            onKeyDown={(e)=>e.stopPropagation()}
            style={{ border:`1px solid ${T.border}`, borderRadius:8, overflow:"hidden", background:T.card }}
          >
            <div style={{ background:T.text, color:"#fff", padding:"7px 12px", fontFamily:T.sans, fontSize:11, fontWeight:700, textTransform:"uppercase", letterSpacing:.6 }}>Inspection Checklist</div>
            <div style={{ display:"grid", gap:8, padding:10 }}>
              {(() => {
                const source = editMode ? form : wo;
                const rows = Array.isArray(source.inspectionStepResults) && source.inspectionStepResults.length
                  ? source.inspectionStepResults
                  : String(source.inspectionSteps||source.workPerformed||"").split(/\n+/).map((step,i)=>({ id:`step-${i}`, step:step.trim(), result:"", comment:"" })).filter(x=>x.step);
                const setRow = (idx, changes) => {
                  const next = rows.map((r,i)=>i===idx?{...r,...changes}:r);
                  setForm(f=>({...f, inspectionStepResults:next}));
                };
                return rows.length===0 ? <div style={{ color:T.muted, fontFamily:T.sans, fontSize:13 }}>No inspection steps recorded.</div> : rows.map((r,i)=>(
                  <div key={r.id||i} style={{ display:"grid", gridTemplateColumns:"minmax(220px,1fr) 90px 90px minmax(180px,.8fr)", gap:8, alignItems:"center", padding:8, border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt }}>
                    <div style={{ fontFamily:T.sans, fontSize:13 }}><b>{i+1}.</b> {r.step}</div>
                    {editMode ? <button type="button" onClick={()=>setRow(i,{result:"Pass"})} style={{...inp, padding:"7px 10px", background:r.result==="Pass"?"#dcfce7":"#fff", borderColor:r.result==="Pass"?"#16a34a":T.border, fontWeight:700}}>Pass</button> : <span style={{ fontWeight:700, color:r.result==="Pass"?T.green:r.result==="Fail"?T.red:T.muted }}>{r.result||"—"}</span>}
                    {editMode ? <button type="button" onClick={()=>setRow(i,{result:"Fail"})} style={{...inp, padding:"7px 10px", background:r.result==="Fail"?"#fee2e2":"#fff", borderColor:r.result==="Fail"?"#dc2626":T.border, fontWeight:700}}>Fail</button> : <span/>}
                    {editMode ? <input style={inp} value={r.comment||""} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onChange={e=>setRow(i,{comment:e.target.value})} placeholder="Comment if failed" /> : <span style={{ color:T.subtext }}>{r.comment||"—"}</span>}
                  </div>
                ));
              })()}
            </div>
          </div>
        )}


        {wo.woType==="Service" && (wo.meterReading||wo.nextServiceDue||wo.serviceChecklist||wo.taskProcedureSnapshot?.steps?.length||wo.serviceStepLines?.length) && (
          <div style={{ background:T.accentLt, borderRadius:6, padding:"10px 12px", border:`1px solid ${T.borderHi}` }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.accent, textTransform:"uppercase", letterSpacing:.4, marginBottom:6 }}>Service Block</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, fontFamily:T.sans, fontSize:13, color:T.text }}>
              <div><b>Meter / Hours:</b><br />{wo.meterReading||"—"}</div>
              <div><b>Next Service Due:</b><br />{wo.nextServiceDue||"—"}</div>
              <div style={{ gridColumn:"span 2" }}><b>Service Procedures</b>{normalizeStepLines(wo.taskProcedureSnapshot?.steps?.length?wo.taskProcedureSnapshot.steps:wo.serviceStepLines?.length?wo.serviceStepLines:wo.serviceChecklist).map((step,i)=><div key={i} style={{marginTop:5}}>{wo.serviceStepCompleted?.[i]?"Completed":"Not Completed"} — {step}</div>)}</div>
            </div>
          </div>
        )}

        {wo.woType==="Inspection" && (wo.inspectionResult||wo.followUpRequired||wo.inspectionFindings) && (
          <div style={{ background:T.greenLt, borderRadius:6, padding:"10px 12px", border:`1px solid ${T.borderHi}` }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.green, textTransform:"uppercase", letterSpacing:.4, marginBottom:6 }}>Inspection Block</div>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, fontFamily:T.sans, fontSize:13, color:T.text }}>
              <div><b>Result:</b><br />{wo.inspectionResult||"—"}</div>
              <div><b>Follow-Up:</b><br />{wo.followUpRequired||"—"}</div>
              <div style={{ gridColumn:"span 2" }}><b>Findings:</b><br />{wo.inspectionFindings||"—"}</div>
            </div>
          </div>
        )}

        {/* Mechanic Notes */}
        <div style={{ background:T.grayLt, borderRadius:6, padding:"10px 12px", border:`1px solid ${T.border}` }}>
          <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:4 }}>Mechanic Notes</div>
          <div style={{ minHeight:90, fontFamily:T.sans, fontSize:13, color:wo.mechanicNotes?T.text:T.muted, lineHeight:1.6, fontStyle:wo.mechanicNotes?"normal":"italic" }}>{wo.mechanicNotes||"No notes recorded."}</div>
        </div>

        {/* Parts & Labor Summary — below mechanic notes */}
        <div style={{ border:`1px solid ${T.border}`, borderRadius:8, overflow:"hidden" }}>
          <div style={{ background:T.text, color:"#fff", padding:"7px 12px", fontFamily:T.sans, fontSize:11, fontWeight:700, textTransform:"uppercase", letterSpacing:.6 }}>Parts &amp; Labor Summary</div>
          {partsUsed.length>0 && (
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
              <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                {["Part / Material","Qty","Unit Price","Total"].map(h=><th key={h} style={{ padding:"6px 12px", textAlign:"left", fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {partsUsed.map((p,i)=>(
                  <tr key={i} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                    <td style={{ padding:"8px 12px", color:T.text, fontWeight:500 }}>{p.name}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{p.qty}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(p.unitCost)}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, fontWeight:600 }}>{moneyFmt((+(p.qty||1))*(+(p.unitCost||0)))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {outsideServices.length>0 && (
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans, borderTop:`1px solid ${T.border}` }}>
              <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                {["Outside Service","Qty","Unit Cost","Total"].map(h=><th key={h} style={{ padding:"6px 12px", textAlign:"left", fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase" }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {outsideServices.map((svc,i)=>(
                  <tr key={i} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                    <td style={{ padding:"8px 12px", color:T.text, fontWeight:500 }}>{svc.description || svc.name || "Outside service"}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{svc.qty || 1}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(svc.unitCost ?? svc.cost ?? 0)}</td>
                    <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, fontWeight:600 }}>{moneyFmt(lineItemTotal(svc))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {partsUsed.length===0 && outsideServices.length===0 && <div style={{ padding:"10px 12px", fontFamily:T.sans, fontSize:13, color:T.muted, fontStyle:"italic" }}>No parts or outside services recorded.</div>}
          <div style={{ background:T.grayLt, borderTop:`2px solid ${T.border}`, padding:"10px 14px", display:"flex", gap:24, flexWrap:"wrap" }}>
            {[["Labor ("+wo.laborHours+"hrs)",moneyFmt(wo.laborCost)],["Parts",moneyFmt(partsTotal)],["Outside Services",moneyFmt(outsideServicesSubtotal)],["GRAND TOTAL",moneyFmt(total)]].map(([k,v])=>(
              <div key={k}><div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase" }}>{k}</div><div style={{ fontFamily:T.sans, fontSize:k==="GRAND TOTAL"?18:14, fontWeight:700, color:k==="GRAND TOTAL"?T.accent:T.text, marginTop:2 }}>{v}</div></div>
            ))}
          </div>
        </div>
      </div>
    );
  };

  const duePMItems = (state.pmSchedules||[]).filter(s=>{
    const due = mfScheduleDue(s, state);
    const hasOpen = (state.workOrders||[]).some(w=>w.woType==="Service" && (String(w.scheduleId||"")===String(s.id||"") || (w.pmScheduleIds||[]).some(id=>String(id)===String(s.id))) && w.status!=="Completed");
    return due && !hasOpen;
  });
  const pmDueGroups = duePMItems.reduce((groups,s)=>{
    const key=mfPMOccurrenceKey(s) || `single:${s.id}`;
    const group=groups.find(g=>g.key===key);
    if(group) group.schedules.push(s);
    else groups.push({key,schedules:[s]});
    return groups;
  },[]);
  const dueInspectionItems = (state.inspectionSchedules||[]).filter(s=>{
    const due = s.status==="Overdue" || s.status==="Due" || (s.nextDueDate && s.nextDueDate<=today());
    const hasOpen = (state.workOrders||[]).some(w=>w.woType==="Inspection" && String(w.inspectionScheduleId||"")===String(s.id||"") && w.status!=="Completed");
    return due && !hasOpen;
  });
  const resolveMaintainableAsset = (id) => {
    const direct=(state.equipment||[]).find(e=>String(e.id)===String(id));
    if(direct) return {...direct,assetType:"Equipment"};
    for(const parent of (state.equipment||[])){
      const at=(parent.attachments||[]).find(a=>String(a.id)===String(id));
      if(at) return {...at,assetType:"Attachment",parentId:parent.id,parentName:parent.name};
    }
    return null;
  };

  const createDuePMWO = (sch, combinedSchedules=[sch]) => {
    const eq=resolveMaintainableAsset(sch.equipmentId);
    const task=(state.pmTasks||[]).find(t=>String(t.id)===String(sch.taskId)) || {};
    const logs=(state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(sch.equipmentId));
    const mode=String(eq?.usageType||sch.usageType||"hours").toLowerCase();
    const currentHours=Math.max(+(eq?.currentHours||0),...logs.map(l=>+(l.hours||0)).filter(Number.isFinite),0)||"";
    const currentMileage=Math.max(+(eq?.currentMileage||0),...logs.map(l=>+(l.mileage||0)).filter(Number.isFinite),0)||"";
    const stepLines=(Array.isArray(task.steps)?task.steps:String(task.steps||"").split(/\n+/)).map(x=>String(x?.text||x?.step||x||"").trim()).filter(Boolean);
    const mergedTasks=combinedSchedules.map(s=>({schedule:s,task:(state.pmTasks||[]).find(t=>String(t.id)===String(s.taskId))||{}}));
    const combinedSteps=combinedSchedules.length>1 ? mergedTasks.flatMap(({schedule,task:t})=>{
      const lines=(Array.isArray(t.steps)?t.steps:String(t.steps||"").split(/\n+/)).map(x=>String(x?.text||x?.step||x||"").trim()).filter(Boolean);
      return lines.map(line=>`${t.name||schedule.task||"PM Service"} — ${line}`);
    }) : stepLines;
    const combinedNotes=mergedTasks.length>1?mergedTasks.flatMap(({task:t})=>[...normalizeStepLines(t.steps).map((_,i)=>t.stepNotes?.[i]||"")]):(task.stepNotes||[]);
    dispatch({type:"ADD_WO",payload:{id:genWOId(eq?.id||sch.equipmentId,"Service"),title:combinedSchedules.length>1?`Combined PM — ${mergedTasks.map(({task:t,schedule:x})=>t.name||x.task||"PM").join(" + ")}`:(task.name||sch.task||"PM Service"),equipment:sch.equipmentId,status:"Open",priority:state.settings?.defaultPriority || "Medium",woType:"Service",equipmentStatus:eq?.status||"Fully Operational",created:today(),due:sch.nextDueDate||today(),tech:"",laborHours:0,laborCost:0,partsCost:0,description:mergedTasks.map(({task:t,schedule:s})=>t.description||t.name||s.task).filter(Boolean).join("\n"),workPerformed:combinedSteps.join("\n"),serviceSteps:combinedSteps.join("\n"),serviceStepLines:combinedSteps,steps:combinedSteps,serviceChecklist:combinedSteps.join("\n"),serviceStepNotes:[...combinedNotes],taskProcedureSnapshot:{taskId:task.id||sch.taskId,name:combinedSchedules.length>1?"Combined PM":(task.name||sch.task||"PM Service"),steps:[...combinedSteps],stepNotes:[...combinedNotes],capturedAt:new Date().toISOString()},procedureMode:"library",procedureTaskId:combinedSchedules.length>1?"":task.id||sch.taskId||"",equipmentType:eq?.assetType||"Equipment",parentId:eq?.parentId||null,parentName:eq?.parentName||null,mechanicNotes:"",faultEnabled:true,faultDescription:task.description||task.name||sch.task||"PM Service",usageType:mode,usageHours:mode==="mileage"?"":currentHours,usageMileage:mode==="hours"?"":currentMileage,usageNA:!eq?.trackUsage||usageTrackingIsOff(eq),partsUsed:mergedTasks.flatMap(({task:t})=>Array.isArray(t.parts)?t.parts.map(p=>({...p})):[]),outsideServices:[],scheduleId:sch.id,pmScheduleIds:combinedSchedules.map(x=>x.id),pmTaskId:task.id||sch.taskId}});
  };
  const createDueInspectionWO = (sch) => {
    const eq=resolveMaintainableAsset(sch.equipmentId);
    const task=(state.inspectionTasks||[]).find(t=>String(t.id)===String(sch.taskId)) || {};
    const occurrence=String(sch.nextDueDate||today()).slice(0,10);
    const steps=(Array.isArray(task.steps)?task.steps:String(task.steps||"").split(/\n+/)).map(x=>String(x?.text||x?.step||x||"").trim()).filter(Boolean);
    const prefix=`${eq?.id||sch.equipmentId}-`; const nums=(state.workOrders||[]).map(w=>String(w.id||"")).filter(id=>id.startsWith(prefix)).map(id=>parseInt(id.slice(prefix.length),10)).filter(n=>!Number.isNaN(n));
    const id=`${prefix}${String(nums.length?Math.max(...nums)+1:1).padStart(2,"0")}`;
    dispatch({type:"ADD_WO",payload:{id,woType:"Inspection",title:`Inspection - ${task.name||sch.task||"Scheduled Inspection"}`,inspectionTaskName:task.name||sch.task||"Scheduled Inspection",equipment:sch.equipmentId,equipmentStatus:eq?.status||"Fully Operational",status:"Open",priority:state.settings?.defaultPriority || "Medium",created:today(),due:occurrence,completed:"",tech:"",usageReading:"N/A",usageType:"N/A",usageNA:true,faultEnabled:true,faultDescription:task.name||sch.task||"Scheduled Inspection",problem:task.name||sch.task||"Scheduled Inspection",description:task.name||sch.task||"Scheduled Inspection",workPerformed:steps.map((x,i)=>`${i+1}. ${x}`).join("\n"),mechanicNotes:task.notes||"",inspectionTaskId:task.id||sch.taskId,inspectionScheduleId:sch.id,inspectionDueOccurrence:occurrence,inspectionSteps:steps.join("\n"),steps,procedureMode:"library",procedureTaskId:task.id||sch.taskId||"",taskProcedureSnapshot:{taskId:task.id||sch.taskId||"",name:task.name||sch.task||"Scheduled Inspection",steps:[...steps],stepNotes:[],capturedAt:new Date().toISOString()},equipmentType:eq?.assetType||"Equipment",parentId:eq?.parentId||null,parentName:eq?.parentName||null,inspectionStepResults:steps.map((step,i)=>({id:`step-${Date.now()}-${i}`,step,result:"",comment:""})),inspectionAttachments:Array.isArray(task.attachments)?task.attachments:[],partsUsed:[],labor:[]}});
  };

  return (
    <div>
      <ManualPMWarning state={state}/>
      {/* Due service / inspection notifications */}
      {(duePMItems.length>0 || dueInspectionItems.length>0) && <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:10,marginBottom:14}}>
        {duePMItems.length>0 && <Card><div style={{fontWeight:800,fontSize:14,marginBottom:8}}>🔧 Services Due / Overdue ({duePMItems.length})</div>{pmDueGroups.map(({key,schedules})=>{const sch=schedules[0];const eq=resolveMaintainableAsset(sch.equipmentId);const labels=schedules.map(x=>(state.pmTasks||[]).find(t=>String(t.id)===String(x.taskId))?.name||x.task||"PM Service");return <div key={key} style={{padding:"9px 0",borderTop:`1px solid ${T.border}`,display:"flex",justifyContent:"space-between",gap:10,alignItems:"center"}}><div><b>{eq?.name||sch.equipmentId}</b><div style={{fontSize:12,color:T.muted}}>{labels.join(" + ")} · {schedules.length>1?"Exact same scheduled trigger · ":""}{sch.nextDueDate||sch.nextDueUsage||"now"}</div></div><Btn small onClick={()=>createDuePMWO(sch,schedules)}>{schedules.length>1?`Create Combined WO (${schedules.length})`:"Create WO"}</Btn></div>})}</Card>}
        {dueInspectionItems.length>0 && <Card><div style={{fontWeight:800,fontSize:14,marginBottom:8}}>📋 Inspections Due / Overdue ({dueInspectionItems.length})</div>{dueInspectionItems.map(sch=>{const eq=(state.equipment||[]).find(e=>String(e.id)===String(sch.equipmentId));const task=(state.inspectionTasks||[]).find(t=>String(t.id)===String(sch.taskId));return <div key={sch.id} style={{padding:"9px 0",borderTop:`1px solid ${T.border}`,display:"flex",justifyContent:"space-between",gap:10,alignItems:"center"}}><div><b>{eq?.name||sch.equipmentId}</b><div style={{fontSize:12,color:T.muted}}>{task?.name||sch.task||"Inspection"} · Due {sch.nextDueDate||"now"}</div></div><Btn small onClick={()=>createDueInspectionWO(sch)}>Create WO</Btn></div>})}</Card>}
      </div>}

      {/* Toolbar */}
      <div className="mf-wo-toolbar" style={{display:"flex",flexDirection:"column",gap:10,marginBottom:16}}>
        <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",flexWrap:"wrap",gap:8}}>
          <div><div style={{fontSize:11,fontWeight:700,color:T.muted,textTransform:"uppercase",marginBottom:5}}>Status</div><div style={{display:"flex",gap:0,background:T.card,border:`1px solid ${T.border}`,borderRadius:7,overflow:"hidden",flexWrap:"wrap"}}>{STATUS_TABS.map((s,i)=><button key={s} onClick={()=>setFilter(s)} style={{padding:"7px 12px",border:"none",borderLeft:i>0?`1px solid ${T.border}`:"none",background:filter===s?T.accent:T.card,color:filter===s?"#fff":T.subtext,cursor:"pointer",fontFamily:T.sans,fontSize:11,fontWeight:filter===s?600:400}}>{s==="Completed"?"Closed":s}</button>)}</div></div>
          <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center"}}><Btn variant="secondary" onClick={()=>setShowFilters(v=>!v)}>☰ Filters{(typeFilter!=="All"||priorityFilter!=="All"||equipmentStatusFilter!=="All"||completedDateFilter!=="all")?" •":""}</Btn><Btn onClick={openAdd}>+ New Work Order</Btn><Btn onClick={()=>openAddForType("Service")} style={{background:"#ca8a04",borderColor:"#ca8a04"}}>+ New Service Work Order</Btn><Btn onClick={()=>openAddForType("Inspection")} style={{background:"#16a34a",borderColor:"#16a34a"}}>+ New Inspection Work Order</Btn></div>
        </div>
        {showFilters && <Card><div className="mf-wo-filter-row" style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"end"}}>
          <Field label="Work Order Type"><select style={{...sel,width:160}} value={typeFilter} onChange={e=>setTypeFilter(e.target.value)}><option value="All">All Types</option>{["Repair","Service","Inspection"].map(t=><option key={t}>{t}</option>)}</select></Field>
          <Field label="Priority"><select style={{...sel,width:150}} value={priorityFilter} onChange={e=>setPriorityFilter(e.target.value)}><option value="All">All Priorities</option>{["High","Medium","Low"].map(p=><option key={p}>{p}</option>)}</select></Field>
          <Field label="Equipment Condition"><select style={{...sel,width:250}} value={equipmentStatusFilter} onChange={e=>setEquipmentStatusFilter(e.target.value)}><option value="All">All Equipment Statuses</option><option value="allAsc">{EQUIPMENT_STATUS_ALL_SORTS.allAsc}</option><option value="allDesc">{EQUIPMENT_STATUS_ALL_SORTS.allDesc}</option>{EQUIPMENT_STATUS_FILTERS.map(x=><option key={x}>{x}</option>)}</select></Field>
          {filter==="Completed"&&<Field label="Completed"><select style={{...sel,width:160}} value={completedDateFilter} onChange={e=>setCompletedDateFilter(e.target.value)}><option value="all">All Time</option><option value="today">Today</option><option value="thisweek">This Week</option><option value="lastweek">Previous Week</option><option value="thismonth">This Month</option><option value="lastmonth">Previous Month</option></select></Field>}
          <Field label="Sort"><div style={{display:"flex"}}><select style={{...sel,width:170,borderTopRightRadius:0,borderBottomRightRadius:0}} value={sortBy} onChange={e=>setSortBy(e.target.value)}><option value="created">Date Created</option><option value="due">Due Date</option><option value="completed">Completed Date</option><option value="priority">Priority</option><option value="status">Work Order Status</option><option value="equipmentStatus">Equipment Status</option><option value="cost">Cost</option></select><button onClick={()=>setSortDir(d=>d==="asc"?"desc":"asc")} style={{padding:"0 12px",border:`1px solid ${T.border}`,background:T.grayLt,cursor:"pointer"}}>{sortDir==="asc"?"↑":"↓"}</button></div></Field>
          <Btn variant="secondary" onClick={()=>{setTypeFilter("All");setPriorityFilter("All");setEquipmentStatusFilter("All");setCompletedDateFilter("all");}}>Clear Filters</Btn><span style={{fontSize:12,color:T.muted,marginLeft:"auto",paddingBottom:10}}>{filtered.length} work order{filtered.length!==1?"s":""}</span>
        </div></Card>}
      </div>

      <SpreadsheetSyncNotice syncStatus={syncStatus} lastSaveError={lastSaveError} onRetrySave={onRetrySave}/>
      {statusDraftError&&<div role="alert" style={{color:T.red,fontSize:12}}>{statusDraftError}</div>}
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}} aria-label="Equipment readiness summary">
        {maintenance.conditions.map(condition=>{const count=maintenance.assets.filter(asset=>maintenance.condition(asset.id)===condition).length;return <button type="button" key={condition} onClick={()=>{setEquipmentStatusFilter(condition);setFilter("Active");}} style={{flex:"1 1 180px",padding:"10px 12px",textAlign:"left",border:`1px solid ${T.border}`,borderRadius:7,background:T.card,color:T.text,cursor:"pointer"}}><span style={{fontSize:20,fontWeight:800,marginRight:8}}>{count}</span><span style={{fontSize:12}}>{condition===maintenance.red?"🔴 Out of Service":condition===maintenance.amber?"🟡 Operational with Deficiencies":"🟢 Fully Operational"}</span></button>})}
      </div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",alignItems:"center",marginBottom:10}}><input aria-label="Search equipment status board" style={{...inp,flex:"1 1 240px",padding:8}} placeholder="Search equipment #, name, fault, WO # or awaiting parts" value={boardSearch} onChange={e=>setBoardSearch(e.target.value)}/><button type="button" onClick={()=>{setEquipmentStatusFilter("All");setFilter("Active");setBoardSearch("");}}>Show All Active</button><span style={{fontSize:12,color:T.subtext}}>{filtered.length} work orders · Counts include all equipment and attachments</span></div>
      <div className="mf-spreadsheet-scroll mf-maintenance-desktop" role="region" aria-label="Equipment maintenance status board" tabIndex={0} style={{overflowX:"auto",border:`1px solid ${T.border}`,borderRadius:7}}>
        <table className="mf-spreadsheet mf-maintenance-board" style={{width:"100%",minWidth:1250,borderCollapse:"collapse",fontSize:12,background:T.card}}>
          <thead><tr>{["Equipment # / Name","Fault / Work Order","Equipment Condition","Maintenance Status","Parts / Latest Note","ETA / Completion","Days Open / Down","Update"].map(title=><th key={title} scope="col" style={{padding:"9px 7px",border:`1px solid ${T.border}`,textAlign:"left",background:T.grayLt,fontSize:11}}>{title}</th>)}</tr></thead>
          <tbody>{filtered.map(wo=>{
            const asset=maintenance.asset(wo.equipment),condition=maintenance.orderCondition(wo),done=maintenance.closed(wo),end=done?(wo.completed||wo.completedDate):maintenance.asOf;
            const daysOpen=maintenance.age(wo.created,end),since=done?wo.outOfServiceSince:asset?.outOfServiceSince,daysDown=done?(wo.daysOutOfService??maintenance.age(since,end)):maintenance.age(since);
            const cell={padding:"7px 8px",border:`1px solid ${T.border}`,verticalAlign:"top"};
            return <tr key={wo.id} data-maintenance-wo={wo.id} style={{background:T.card}}>
              <th scope="row" style={{...cell,textAlign:"left",minWidth:160}}><button type="button" onClick={()=>openEdit(wo)} style={{border:0,background:"transparent",padding:0,textAlign:"left",cursor:"pointer",font:"inherit",color:T.text}}><b style={{color:T.accent}}>{wo.equipment}</b><div style={{marginTop:3,fontWeight:500}}>{asset?.name||wo.equipmentLabel||"Equipment"}</div>{asset?.parentId&&<small>Attachment on {asset.parentId}</small>}</button></th>
              <td style={{...cell,minWidth:200,maxWidth:290,overflowWrap:"anywhere"}}><button type="button" onClick={()=>openEdit(wo)} style={{border:0,padding:0,background:"transparent",color:T.accent,cursor:"pointer",fontSize:11}}>{wo.id}</button><div style={{marginTop:3}}>{wo.faultDescription||wo.description||wo.title||"—"}</div><small style={{color:T.subtext}}>{wo.woType||"Repair"} · {wo.priority||"Medium"}</small></td>
              <td style={{...cell,minWidth:180}}><select aria-label={`Equipment condition ${wo.id}`} style={{...sel,padding:"6px 4px",fontSize:11,width:"100%"}} value={condition} disabled={done} onChange={e=>quickUpdateWO(wo,{equipmentStatus:e.target.value,conditionChangeRequested:true})}>{maintenance.conditions.map(value=><option key={value} value={value} disabled={!done&&maintenance.fault(wo)&&value===maintenance.green}>{value===maintenance.red?"Out of Service":value}</option>)}</select>{!done&&wo.faultCondition&&wo.faultCondition!==condition&&<div style={{fontSize:10,color:T.subtext,marginTop:4}}>This fault: {wo.faultCondition===maintenance.red?"Out of Service":wo.faultCondition}</div>}</td>
              <td style={{...cell,minWidth:165}}><select aria-label={`Maintenance status ${wo.id}`} style={{...sel,padding:"6px 4px",fontSize:11,width:"100%"}} value={maintenance.stage(wo)} onChange={e=>quickUpdateWO(wo,{status:e.target.value})}>{!WORK_ORDER_STATUS_OPTIONS.includes(maintenance.stage(wo))&&<option value={maintenance.stage(wo)}>{maintenance.label(wo)}</option>}{WORK_ORDER_STATUS_OPTIONS.map(value=><option key={value} value={value}>{value==="Completed"?(done?"Closed":"Close Work Order…"):value}</option>)}</select></td>
              <td style={{...cell,minWidth:170,maxWidth:230,whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{wo.waitingParts&&<div><b>Parts:</b> {wo.waitingParts}</div>}{wo.statusNote||(!wo.waitingParts?"—":"")}{wo.statusUpdatedOn&&<div style={{fontSize:10,color:T.muted,marginTop:3}}>Updated {wo.statusUpdatedOn}</div>}{statusDrafts[wo.id]&&<div style={{fontSize:10,color:T.amber}}>Draft available</div>}</td>
              <td style={{...cell,minWidth:125,fontSize:11}}>{wo.partsETA&&<div>Parts: {wo.partsETA}</div>}{wo.estimatedCompletion&&<div>Est. done: {wo.estimatedCompletion}</div>}{done&&<div>Closed: {end||"—"}</div>}{!wo.partsETA&&!wo.estimatedCompletion&&!done&&"—"}</td>
              <td style={{...cell,minWidth:100,fontSize:11}}><div>Open: {daysOpen??"—"} days</div><div>Down: {daysDown??"—"}{daysDown!==null?" days":""}</div></td>
              <td style={{...cell,minWidth:130}}><div style={{display:"flex",gap:4,flexWrap:"wrap"}}><button type="button" aria-label={`Update follow-up ${wo.id}`} onClick={()=>openFollowUp(wo)} style={{fontSize:11,padding:5}}>Note / ETA</button><button type="button" aria-label={`Edit work order ${wo.id}`} onClick={()=>openEdit(wo)}>✎</button><button type="button" aria-label={`Print work order ${wo.id}`} onClick={()=>printWO(wo)}>🖨</button><button type="button" aria-label={`Delete work order ${wo.id}`} onClick={()=>del(wo.id)} style={{color:T.red}}>×</button></div></td>
            </tr>;
          })}{!filtered.length&&<tr><td colSpan={8} style={{padding:28,textAlign:"center",color:T.muted}}>No work orders match these filters.</td></tr>}</tbody>
        </table>
      </div>
      <div className="mf-maintenance-mobile" aria-label="Mobile equipment maintenance status board">
        {filtered.map(wo=>{const asset=maintenance.asset(wo.equipment),condition=maintenance.orderCondition(wo),done=maintenance.closed(wo);return <div key={wo.id} data-maintenance-mobile-wo={wo.id} style={{padding:"10px 0",borderBottom:`1px solid ${T.border}`}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:8,alignItems:"start"}}><button type="button" onClick={()=>openEdit(wo)} style={{border:0,padding:0,background:"transparent",textAlign:"left",color:T.text,fontSize:13,fontWeight:700}}><span style={{color:condition===maintenance.red?T.red:condition===maintenance.amber?T.amber:T.green}}>●</span> {wo.equipment} · {asset?.name||wo.equipmentLabel||"Equipment"}</button><small style={{color:T.muted,whiteSpace:"nowrap"}}>{maintenance.age(wo.created,done?(wo.completed||wo.completedDate):maintenance.asOf)??"—"}d open</small></div>
          <div style={{fontSize:12,margin:"5px 0",overflowWrap:"anywhere"}}>{wo.faultDescription||wo.description||wo.title||"—"}<small style={{color:T.muted}}> · {wo.id}</small></div>
          <div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) minmax(0,1fr)",gap:6}}>
            <label style={{fontSize:10,color:T.subtext}}>Equipment Condition<select aria-label={`Mobile equipment condition ${wo.id}`} style={{...sel,padding:6,fontSize:11,width:"100%",minWidth:0}} value={condition} disabled={done} onChange={e=>quickUpdateWO(wo,{equipmentStatus:e.target.value,conditionChangeRequested:true})}>{maintenance.conditions.map(value=><option key={value} value={value} disabled={!done&&maintenance.fault(wo)&&value===maintenance.green}>{value===maintenance.red?"Out of Service":value}</option>)}</select></label>
            <label style={{fontSize:10,color:T.subtext}}>Maintenance Status<select aria-label={`Mobile maintenance status ${wo.id}`} style={{...sel,padding:6,fontSize:11,width:"100%",minWidth:0}} value={maintenance.stage(wo)} onChange={e=>quickUpdateWO(wo,{status:e.target.value})}>{!WORK_ORDER_STATUS_OPTIONS.includes(maintenance.stage(wo))&&<option value={maintenance.stage(wo)}>{maintenance.label(wo)}</option>}{WORK_ORDER_STATUS_OPTIONS.map(value=><option key={value} value={value}>{value==="Completed"?(done?"Closed":"Close Work Order…"):value}</option>)}</select></label>
          </div>
          <details style={{fontSize:11,color:T.subtext,marginTop:6}}><summary style={{cursor:"pointer"}}>Parts / ETA / Latest note{statusDrafts[wo.id]?" · Draft":""}</summary><div style={{padding:"6px 0",whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{Object.entries(maintenance.fields(wo)).map(([key,value])=><div key={key}><b>{key}:</b> {String(value)}</div>)}</div></details>
          <div style={{display:"flex",gap:6,marginTop:7,flexWrap:"wrap"}}><button type="button" aria-label={`Mobile edit ${wo.id}`} onClick={()=>openEdit(wo)}>Edit</button><button type="button" aria-label={`Mobile print ${wo.id}`} onClick={()=>printWO(wo)}>Print / PDF</button><button type="button" aria-label={`Mobile follow-up ${wo.id}`} onClick={()=>openFollowUp(wo)}>Note / ETA</button><button type="button" aria-label={`Mobile delete ${wo.id}`} onClick={()=>del(wo.id)} style={{color:T.red}}>Delete</button></div>
        </div>;})}
        {!filtered.length&&<div style={{padding:24,textAlign:"center",fontSize:12,color:T.subtext}}>No work orders match these filters.</div>}
      </div>
      {closeoutDialog}
      {followUp&&<Modal title={`Status Follow-up — ${followUp.id}`} onClose={()=>setFollowUp(null)}>
        <p style={{fontSize:12,color:T.subtext}}>Drafts are kept as you type. Save to update the status board and printable work order.</p>
        <Field label="Awaiting Parts"><input aria-label="Follow-up awaiting parts" style={inp} value={followUp.waitingParts} onChange={e=>editFollowUp("waitingParts",e.target.value)}/></Field>
        <Field label="Parts ETA"><input aria-label="Follow-up parts ETA" style={inp} type="date" value={followUp.partsETA} onChange={e=>editFollowUp("partsETA",e.target.value)}/></Field>
        <Field label="Estimated Completion"><input aria-label="Follow-up estimated completion" style={inp} type="date" value={followUp.estimatedCompletion} onChange={e=>editFollowUp("estimatedCompletion",e.target.value)}/></Field>
        <Field label="Latest Status Note"><textarea aria-label="Follow-up status note" style={inp} value={followUp.statusNote} onChange={e=>editFollowUp("statusNote",e.target.value)}/></Field>
        {followUpError&&<div role="alert" style={{color:T.red,fontSize:12}}>{followUpError}</div>}
        <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:12}}><Btn variant="secondary" onClick={()=>setFollowUp(null)}>Close / Keep Draft</Btn><Btn onClick={()=>{
          for(const key of ["partsETA","estimatedCompletion"])if(followUp[key]&&!maintenance.validDate(followUp[key])){setFollowUpError("Enter valid dates or leave them blank.");return;}
          const previous=state.workOrders.find(w=>String(w.id)===String(followUp.id));if(!previous){setFollowUpError("This work order no longer exists. Close this draft and refresh the list.");return;}
          const payload=maintenance.reconcile({...previous,waitingParts:followUp.waitingParts,partsETA:followUp.partsETA,estimatedCompletion:followUp.estimatedCompletion,statusNote:followUp.statusNote},previous).wo;
          dispatch({type:"UPDATE_WO",payload});setStatusDrafts(prev=>{const next={...prev};delete next[followUp.id];return next;});setFollowUp(null);
        }}>Save Follow-up</Btn></div>
      </Modal>}

      {/* Detail modal — read-only by default, editable when Update clicked */}
      {modal==="detail" && detailWO && (
        <Modal title={`Work Order — ${detailWO.id}`} onClose={closeWOEditor}>
          {renderWODetail(state.workOrders.find(w=>w.id===detailWO.id)||detailWO)}
          {editMode && (
            <div style={{ borderTop:`2px solid ${T.accent}`, marginTop:16, paddingTop:16 }}>
              <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.accent, textTransform:"uppercase", letterSpacing:.5, marginBottom:12 }}>✎ Editing Work Order</div>
              {renderWOForm()}
            </div>
          )}
        </Modal>
      )}

      {/* Edit modal */}
      {modal==="edit" && (
        <Modal title={`Edit Work Order — ${form.id}`} onClose={closeWOEditor}>
          <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"10px 14px", marginBottom:14 }}>
            <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:3 }}>Equipment</div>
            <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:600, color:T.text }}>{state.equipment.find(e=>e.id===form.equipment)?.name||form.equipmentLabel||form.equipment||"—"}</div>
          </div>
          {renderWOForm()}
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={closeWOEditor}>Cancel</Btn>
            {state.workOrders.find(w=>String(w.id)===String(form.id))?.status!=="Completed"&&<Btn variant="secondary" onClick={()=>save(true,true)} style={{color:T.green,borderColor:T.green}}>Close Work Order</Btn>}
            <Btn onClick={()=>save(true)}>Save Work Order Changes</Btn>
          </div>
        </Modal>
      )}

      {/* Equipment picker */}
      {modal==="pick" && (
        <Modal title="Select Equipment or Attachment" onClose={()=>setModal(null)}>
          <p style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, color:T.subtext }}>Choose the equipment or attachment this work order is for.</p>
          <input style={{ ...inp, marginBottom:14 }} placeholder="Search by nomenclature, serial, EIL #..." value={eqSearch} onChange={e=>setEqSearch(e.target.value)} autoFocus />
          <div style={{ display:"flex", flexDirection:"column", gap:6, maxHeight:400, overflowY:"auto" }}>
            {filteredPickable.length===0 && (
              <div style={{ padding:32, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13 }}>
                <div style={{ fontSize:28, marginBottom:8 }}>🔍</div>
                No equipment found. Add equipment in the Equipment tab first.
              </div>
            )}
            {filteredPickable.map(item=>(
              <button key={item.id} onClick={()=>pickEquipment(item)} style={{ display:"flex", alignItems:"center", gap:14, padding:"12px 14px", background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, cursor:"pointer", textAlign:"left", width:"100%", transition:"all .15s" }}
                onMouseEnter={e=>{ e.currentTarget.style.borderColor=T.accent; e.currentTarget.style.background=T.accentLt; }}
                onMouseLeave={e=>{ e.currentTarget.style.borderColor=T.border; e.currentTarget.style.background=T.grayLt; }}>
                <span style={{ flexShrink:0, padding:"3px 9px", borderRadius:4, fontSize:10, fontWeight:700, fontFamily:T.mono, background:item.typeBg, color:item.typeColor, border:`1px solid ${item.typeColor}33`, minWidth:72, textAlign:"center" }}>{item.type}</span>
                <div style={{ flex:1, minWidth:0 }}>
                  <div style={{ display:"flex", alignItems:"center", gap:8, flexWrap:"nowrap" }}>
                    <span style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{item.label}</span>
                    <span style={{ fontFamily:T.mono, fontSize:10, color:item.typeColor, background:item.typeBg, border:`1px solid ${item.typeColor}44`, borderRadius:4, padding:"1px 7px", flexShrink:0 }}>{item.id}</span>
                  </div>
                  <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted, marginTop:2, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{item.sub}</div>
                  {item.parentName && <div style={{ fontFamily:T.sans, fontSize:11, color:T.accent, marginTop:2 }}>Attachment on: {item.parentName} ({item.parentId})</div>}
                </div>
                <span style={{ color:T.accent, fontSize:20 }}>›</span>
              </button>
            ))}
          </div>
          <div style={{ display:"flex", justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
          </div>
        </Modal>
      )}

      {/* Step 2: WO Form */}
      {modal==="form" && (
        <Modal title="Work Order Details" onClose={()=>setModal(null)}>
          <div style={{ background:T.accentLt, border:`1px solid ${T.accent}44`, borderRadius:8, padding:"10px 14px", marginBottom:14, display:"flex", alignItems:"center", gap:12 }}>
            <span style={{ fontSize:20 }}>🚜</span>
            <div>
              <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:700, color:T.accent }}>{form.equipmentLabel}</div>
              <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{form.equipmentSub}</div>
            </div>
            <button onClick={()=>setModal("pick")} style={{ marginLeft:"auto", background:"none", border:`1px solid ${T.accent}`, borderRadius:6, padding:"4px 10px", color:T.accent, fontFamily:T.sans, fontSize:11, fontWeight:600, cursor:"pointer" }}>Change</button>
          </div>
          {renderWOForm()}
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal("pick")}>Back to Equipment</Btn>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={()=>save(false)}>Save Work Order</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* ATTACHMENTS CARD - used inside Equipment detail view */

function AttachmentsCard({ eq, state, dispatch }) {
  const [showForm, setShowForm] = useState(false);
  const [editId, setEditId]     = useState(null);
  const [form, setForm]         = useState({});
  const F = k => e => setForm(f=>({...f,[k]:e.target.value}));

  const attachments = eq.attachments || [];

  const blankForm = () => ({ id:"", name:"", make:"", model:"", serial:"", eilNumber:"", acquisitionDate:"", acquisitionCost:"", notes:"", trackUsage:false, usageType:"hours", currentHours:"", currentMileage:"", pmBaselineDate:"", pmBaselineUsage:"" });

  const openAdd = () => { setForm(blankForm()); setEditId(null); setShowForm(true); };
  const openEdit = (at) => { setForm({...at}); setEditId(at.id); setShowForm(true); };
  const cancel = () => { setShowForm(false); setEditId(null); setForm({}); };

  const save = () => {
    if(!form.name) return alert("Attachment nomenclature is required.");
    if(form.trackUsage){
      if(!form.usageType) return alert("Choose Hours, Mileage, or Hours & Mileage for this attachment.");
      if((form.usageType==="hours"||form.usageType==="both") && String(form.currentHours??"").trim()==="") return alert("Enter the attachment's current hours.");
      if((form.usageType==="mileage"||form.usageType==="both") && String(form.currentMileage??"").trim()==="") return alert("Enter the attachment's current mileage.");
      const current=form.usageType==="mileage"?+form.currentMileage:+form.currentHours;
      if(String(form.pmBaselineUsage??"").trim()!=="" && Number.isFinite(current) && +form.pmBaselineUsage>current) return alert("Usage at Last Service cannot be greater than current usage.");
    }
    const requestedId = String(form.id || "").trim();
    const nextId = editId ? (requestedId || editId) : (requestedId || `AT-${String(Date.now()).slice(-5)}`);
    if(attachments.some(a => String(a.id)===String(nextId) && String(a.id)!==String(editId||""))) return alert("That Attachment # is already in use on this equipment.");
    const updatedRecord = { ...form, id:nextId };
    const updated = editId
      ? attachments.map(a => String(a.id)===String(editId) ? updatedRecord : a)
      : [...attachments, updatedRecord];
    dispatch({ type:"UPDATE_EQ", payload:{ ...eq, attachments:updated } });
    if(editId && String(nextId)!==String(editId)) {
      (state.workOrders||[]).filter(w=>String(w.equipment)===String(editId)).forEach(w=>dispatch({type:"UPDATE_WO",payload:{...w,equipment:nextId}}));
    }
    cancel();
  };

  const remove = (id) => {
    if(!confirm("Remove this attachment?")) return;
    dispatch({ type:"UPDATE_EQ", payload:{ ...eq, attachments: attachments.filter(a=>a.id!==id) } });
  };

  return (
    <Card style={{ gridColumn:"span 2" }}>
      {/* Header */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14, flexWrap:"wrap", gap:8 }}>
        <div>
          <h4 style={{ margin:0, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>
            Attachments / Implements
          </h4>
          <p style={{ margin:"3px 0 0", fontFamily:T.sans, fontSize:12, color:T.muted }}>
            Tools and implements that belong to this equipment (e.g. broom, plow, forks)
          </p>
        </div>
        {!showForm && <Btn small onClick={openAdd}>+ Add Attachment</Btn>}
      </div>

      {/* Inline add / edit form */}
      {showForm && (
        <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"16px 18px", marginBottom:16 }}>
          <h5 style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, fontWeight:700, color:T.text }}>
            {editId ? "Edit Attachment" : "New Attachment"}
          </h5>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
            <div style={{ marginBottom:12 }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Attachment #</label>
              <input style={inp} value={form.id||""} onChange={F("id")} placeholder={editId ? "Attachment number" : "Leave blank to auto-generate"} />
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Attachment Name *</label>
              <input style={inp} value={form.name||""} onChange={F("name")} placeholder="e.g. Sweeper Broom, Snow Plow, Pallet Forks" />
            </div>
            {[["EIL #","eilNumber","EE#"],["Make","make",""],["Model","model",""],["Serial Number","serial",""]].map(([label,key,ph])=>(
              <div key={key} style={{ marginBottom:12 }}>
                <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>{label}</label>
                <input style={inp} value={form[key]||""} onChange={F(key)} placeholder={ph} />
              </div>
            ))}
            <div style={{ marginBottom:12 }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Acquisition Date</label>
              <input style={inp} type="date" value={form.acquisitionDate||""} onChange={F("acquisitionDate")} />
            </div>
            <div style={{ marginBottom:12 }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Purchase Price ($)</label>
              <input style={inp} {...decimalInputAttrs({ placeholder:"0.00" })} value={form.acquisitionCost||""} onChange={e=>setForm(f=>({...f,acquisitionCost:sanitizeDecimalInput(e.target.value)}))} />
            </div>
            <div style={{ marginBottom:12, gridColumn:"span 2", border:`1px solid ${T.border}`, borderRadius:10, padding:12, background:T.card }}>
              <label style={{ display:"flex", alignItems:"center", gap:8, fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text }}>
                <input type="checkbox" checked={!!form.trackUsage} onChange={e=>setForm(f=>({...f,trackUsage:e.target.checked}))}/> Track Attachment Usage
              </label>
              <div style={{fontSize:11,color:T.muted,marginTop:4}}>Enable this for powered implements or attachments with their own hour/mileage meter. Date-based PM works with this off.</div>
              {form.trackUsage&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10,marginTop:10}}>
                <Field label="Usage Type"><select style={inp} value={form.usageType||"hours"} onChange={F("usageType")}><option value="hours">Engine Hours</option><option value="mileage">Mileage</option><option value="both">Hours & Mileage</option></select></Field>
                {(form.usageType==="hours"||form.usageType==="both")&&<Field label="Current Hours"><input style={inp} type="number" step="0.1" value={form.currentHours||""} onChange={F("currentHours")}/></Field>}
                {(form.usageType==="mileage"||form.usageType==="both")&&<Field label="Current Mileage"><input style={inp} type="number" step="1" value={form.currentMileage||""} onChange={F("currentMileage")}/></Field>}
              </div>}
              <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))",gap:10,marginTop:10}}>
                <Field label="Last Service Date"><input style={inp} type="date" value={form.pmBaselineDate||""} onChange={F("pmBaselineDate")}/></Field>
                {form.trackUsage&&<Field label="Usage at Last Service"><input style={inp} type="number" step="0.1" value={form.pmBaselineUsage||""} onChange={F("pmBaselineUsage")}/></Field>}
              </div>
            </div>
            <div style={{ marginBottom:12, gridColumn:"span 2" }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Notes</label>
              <textarea style={{ ...inp, minHeight:56, resize:"vertical" }} value={form.notes||""} onChange={F("notes")} placeholder="Size, capacity, condition, etc." />
            </div>
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
            <Btn variant="secondary" small onClick={cancel}>Cancel</Btn>
            <Btn small onClick={save}>{editId ? "Save Changes" : "Add Attachment"}</Btn>
          </div>
        </div>
      )}

      {/* Attachment list */}
      {attachments.length===0 && !showForm && (
        <div style={{ padding:"20px 0", textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13, borderTop:`1px solid ${T.border}` }}>
          No attachments recorded for this equipment.
          <br />
          <button onClick={openAdd} style={{ background:"none", border:"none", color:T.accent, fontFamily:T.sans, fontSize:13, fontWeight:600, cursor:"pointer", marginTop:6, padding:0 }}>
            + Add the first attachment
          </button>
        </div>
      )}

      {attachments.length>0 && (
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
          <thead>
            <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
              {["Attachment Name","EIL #","Make / Model","Serial #","Acquired","Purchase Price","Notes",""].map(h=>(
                <th key={h} style={{ padding:"8px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {attachments.map((at,i)=>{
              const atWOs=(state.workOrders||[]).filter(w=>String(w.equipment||"")===String(at.id));
              const atPM=(state.pmSchedules||[]).filter(s=>String(s.equipmentId||"")===String(at.id));
              const atIns=(state.inspectionSchedules||[]).filter(s=>String(s.equipmentId||"")===String(at.id));
              const completed=atWOs.filter(w=>w.status==="Completed");
              return (<React.Fragment key={at.id}><tr style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                <td style={{ padding:"10px 12px", fontWeight:600, color:T.text }}>{at.name}</td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.muted }}>{at.eilNumber||"—"}</td>
                <td style={{ padding:"10px 12px", color:T.subtext }}>{[at.make,at.model].filter(Boolean).join(" ")||"—"}</td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{at.serial||"—"}</td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{at.acquisitionDate||"—"}</td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{at.acquisitionCost?moneyFmt(at.acquisitionCost):"—"}</td>
                <td style={{ padding:"10px 12px", color:T.muted, fontSize:12, maxWidth:200 }}>{at.notes||"—"}</td>
                <td style={{ padding:"10px 12px", whiteSpace:"nowrap" }}>
                  <Btn small variant="secondary" onClick={()=>openEdit(at)} style={{ marginRight:4 }}>Edit</Btn>
                  <Btn small variant="danger" onClick={()=>remove(at.id)}>Remove</Btn>
                </td>
              </tr>
              <tr style={{background:i%2===0?"#fff":T.grayLt,borderBottom:`1px solid ${T.border}`}}>
                <td colSpan="8" style={{padding:"0 12px 10px"}}>
                  <div style={{display:"flex",gap:8,flexWrap:"wrap",fontSize:11,color:T.subtext}}>
                    <span><b>{atPM.length}</b> PM assignment{atPM.length===1?"":"s"}</span>
                    <span>• <b>{atIns.length}</b> inspection assignment{atIns.length===1?"":"s"}</span>
                    <span>• <b>{atWOs.filter(w=>w.status!=="Completed").length}</b> open WO</span>
                    <span>• <b>{completed.filter(w=>w.woType==="Service").length}</b> completed service</span>
                    <span>• <b>{completed.filter(w=>w.woType==="Inspection").length}</b> completed inspection</span>
                    <span>• <b>{completed.filter(w=>w.woType==="Repair").length}</b> completed repair</span>
                  </div>
                </td>
              </tr></React.Fragment>);
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}


/* EQUIPMENT */

function Equipment({ state, dispatch, onCreateAttachmentWO }) {
  const [requestCloseout,closeoutDialog]=useMaintenanceCloseout(state);
  const [modal, setModal]       = useState(null);
  const [detail, setDetail]     = useState(null);
  const [attachDetail, setAttachDetail] = useState(null);
  const [attachEdit, setAttachEdit] = useState(false);
  const [attachEditForm, setAttachEditForm] = useState({});
  const [historyWO, setHistoryWO] = useState(null);
  const [historyEdit, setHistoryEdit] = useState(false);
  const [historicalImportOpen, setHistoricalImportOpen] = useState(false);
  const blankHistoricalImport = () => ({ title:"", woType:"Repair", created:"", completed:"", fault:"", tech:"", laborHours:"", laborCost:"", notes:"", partsUsed:[], originalDocument:null, aiReview:null });
  const [historicalImport, setHistoricalImport] = useState(blankHistoricalImport());
  const [historicalAiBusy, setHistoricalAiBusy] = useState(false);
  const [historicalAiError, setHistoricalAiError] = useState("");
  const historicalCameraRef = useRef(null);
  const historicalFileRef = useRef(null);
  const [expandedAt, setExpandedAt]     = useState({});
  const [form, setForm]         = useState({});
  const [search, setSearch]     = useState("");
  const [statusF, setStatusF]   = useState("All");
  const [typeF, setTypeF]       = useState("All");
  const [locationF, setLocationF] = useState("All");
  const [equipSort, setEquipSort] = useState("equipAsc");
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);
  const [costView, setCostView] = useState("fy");
  const [costCustom, setCostCustom] = useState({from:"",to:""});
  const [attachmentsOnly, setAttachmentsOnly] = useState(false);
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCat, setNewCat]     = useState("");
  const F = k => e => setForm(f=>({...f,[k]:e.target.value}));

  const printEquipmentSummary = (eq) => {
    if(!eq) return;
    const esc = htmlEscape;
    const usage = equipmentUsageSummary(state, eq);
    const fin = equipmentFinancialSummary(state, eq);
    const settings = state.settings || {};
    const wos = [...(fin.wos || [])].sort((a,b)=>String(workOrderDate(b)||"").localeCompare(String(workOrderDate(a)||"")));
    const exportRows = [
      { Item:"Equipment #", Value:eq.id || "" },
      { Item:"Nomenclature", Value:eq.name || eq.nomenclature || "" },
      { Item:"Year", Value:eq.year || "" },
      { Item:`Current ${usage.label}`, Value:usage.display ?? Number(usage.value||0).toLocaleString(undefined,{maximumFractionDigits:1}) },
      { Item:"Lifetime Spent", Value:moneyFmt(fin.lifetimeSpent) },
      { Item:"FY Spent", Value:moneyFmt(fin.fySpent) },
      { Item:"Total Work Orders", Value:fin.totalWOs },
      { Item:"Lifetime Labor Hours", Value:fin.lifetimeLaborHours.toFixed(1) },
    ];
    const win = window.open("","_blank","width=900,height=700");
    if(!win) { alert("Please allow pop-ups to print the equipment summary."); return; }
    const metric = (label, value) => `<div class="metric"><div class="metricValue">${esc(value)}</div><div class="metricLabel">${esc(label)}</div></div>`;
    win.document.write(`<!DOCTYPE html><html><head><title>Equipment Summary ${esc(eq.id||"")}</title><style>
      body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111827;padding:24px;font-size:12px}h1{margin:0 0 4px;font-size:22px}p{margin:0 0 16px;color:#667085}.header{display:flex;align-items:flex-start;gap:14px;border-bottom:2px solid #111827;padding-bottom:14px;margin-bottom:16px}.logo{max-height:58px;max-width:120px;object-fit:contain}.titleBlock{flex:1}.eqNum{font-family:monospace;font-size:13px;font-weight:800;color:#334155}.subtitle{font-size:13px;color:#475467;margin-top:3px}.metrics{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:14px 0 18px}.metric{border:1px solid #d0d5dd;background:#f9fafb;border-radius:10px;padding:12px}.metricValue{font-size:20px;font-weight:800;color:#111827}.metricLabel{font-size:10px;text-transform:uppercase;letter-spacing:.4px;color:#667085;margin-top:4px}.sectionTitle{background:#e5e7eb;padding:8px 10px;border-radius:8px;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:.5px;margin:18px 0 8px}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#111827;color:white;text-align:left;padding:7px 8px;font-size:10px;text-transform:uppercase;letter-spacing:.4px}td{border-bottom:1px solid #e5e7eb;padding:7px 8px;vertical-align:top}.right{text-align:right}.grid{display:grid;grid-template-columns:repeat(2,1fr);gap:8px 20px}.field{border-bottom:1px solid #e5e7eb;padding:7px 0}.label{font-size:10px;text-transform:uppercase;color:#667085;font-weight:800}.value{font-size:13px;margin-top:2px}.actions{margin-top:18px;display:flex;gap:8px;justify-content:center}.actions button{padding:9px 18px;border:none;border-radius:8px;background:#111827;color:#fff;font-weight:800;cursor:pointer}@media print{.actions{display:none}.metric,.sectionTitle{break-inside:avoid}body{padding:18px}.metrics{grid-template-columns:repeat(4,1fr)}}@page{size:letter;margin:.35in}
    </style></head><body>`);
    const summaryLogo = resolveWorkOrderBrandLogo(state, {}, eq || {});
    win.document.write(`<div class="header">${summaryLogo?`<img class="logo" src="${summaryLogo}" alt="Logo">`:""}<div class="titleBlock"><h1>${esc(settings.companyName || "MaintForge")}</h1><div class="eqNum">Equipment Summary — ${esc(eq.id||"—")}</div><div class="subtitle">${esc(eq.name || eq.nomenclature || "—")} · ${esc([eq.year,eq.make,eq.model].filter(Boolean).join(" ") || "—")}</div></div><div style="text-align:right;color:#667085;font-size:11px">Generated: ${new Date().toLocaleDateString()}</div></div>`);
    win.document.write(`<div class="metrics">${metric("Current " + usage.label, usage.display ?? Number(usage.value||0).toLocaleString(undefined,{maximumFractionDigits:1}))}${metric("Lifetime Spent", moneyFmt(fin.lifetimeSpent))}${metric("FY Spent", moneyFmt(fin.fySpent))}${metric("Total WOs", fin.totalWOs)}${metric("Lifetime Labor", fin.lifetimeLaborHours.toFixed(1)+"h")}${metric("FY Labor", fin.fyLaborHours.toFixed(1)+"h")}${metric("Open WOs", fin.openWOs)}${metric("Completed WOs", fin.completedWOs)}</div>`);
    win.document.write(`<div class="sectionTitle">Equipment Information</div><div class="grid">${[["Equipment #",eq.id],["Nomenclature",eq.name||eq.nomenclature],["Year",eq.year],["Make",eq.make],["Model",eq.model],["Serial #",eq.serial],["EIL #",eq.eilNumber],["Location",eq.location],["Area",eq.area],["Category",eq.category||eq.type],["Acquisition Date",eq.acquisitionDate],["Purchase Price",eq.acquisitionCost?moneyFmt(eq.acquisitionCost):""],["Status",eq.status||"Fully Operational"]].map(([k,v])=>`<div class="field"><div class="label">${esc(k)}</div><div class="value">${esc(v||"—")}</div></div>`).join("")}</div>`);
    win.document.write(`<div class="sectionTitle">Work Order Totals</div><table><tr><th>Type</th><th class="right">Count</th></tr><tr><td>Repair</td><td class="right">${fin.repairWOs}</td></tr><tr><td>Service / PM</td><td class="right">${fin.serviceWOs}</td></tr><tr><td>Inspection</td><td class="right">${fin.inspectionWOs}</td></tr></table>`);
    win.document.write(`<div class="sectionTitle">Work Order History</div><table><tr><th>WO #</th><th>Type</th><th>Status</th><th>Date</th><th>Description</th><th class="right">Labor</th><th class="right">Cost</th></tr>${wos.map(w=>`<tr><td>${esc(w.id||"—")}</td><td>${esc(w.woType||w.type||"—")}</td><td>${esc(w.status||"—")}</td><td>${esc(workOrderDate(w)||"—")}</td><td>${esc(w.title||w.faultDescription||w.description||"—")}</td><td class="right">${esc((+w.laborHours||0).toFixed(1))}h</td><td class="right">${esc(moneyFmt(woTotalCost(w)))}</td></tr>`).join("")}${!wos.length?`<tr><td colspan="7" style="text-align:center;color:#667085;padding:18px">No work orders for this equipment.</td></tr>`:""}</table>`);
    if(eq.notes) win.document.write(`<div class="sectionTitle">Notes</div><div style="white-space:pre-wrap;border:1px solid #e5e7eb;border-radius:8px;padding:10px">${esc(eq.notes)}</div>`);
    win.document.write(`<div class="actions"><button onclick="if(history.length>1){history.back()}else{window.close()}">← Close / Back</button><button onclick="window.print()">Print / Share PDF</button></div>${reportButtonsHtml(exportRows,"equipment-summary")}</body></html>`);
    win.document.close();
  };


  const printHistoryWO = (wo) => {
    const eq = state.equipment.flatMap(e => [e, ...(e.attachments || [])]).find(e => String(e.id) === String(wo.equipment)) || {};
    const gs = state.settings || {};
    const historyCompanyLogo = resolveWorkOrderBrandLogo(state, wo, eq || {});
    const historyLocationName = (() => {
      const raw = recordLocationName(wo, state) || recordLocationName(eq || {}, state) || activeLocationSettings(state)?.activeLocationName || gs.siteName || gs.location || "";
      if(!raw || raw === "Location") return "";
      if(typeof raw === "object") return raw.name || raw.location || raw.title || "";
      return String(raw || "").trim();
    })();
    const h = (value) => String(value ?? "").replace(/[&<>'"]/g, ch => ({"&":"&amp;","<":"&lt;",">":"&gt;","'":"&#39;",'"':"&quot;"}[ch]));
    const inspectionRowsForPrint = (() => {
      const linkedTask = (state.inspectionTasks || []).find(t => String(t.id || "") === String(wo.inspectionTaskId || ""));
      const source = Array.isArray(wo.inspectionStepResults) && wo.inspectionStepResults.length
        ? wo.inspectionStepResults
        : Array.isArray(wo.inspectionSteps) && wo.inspectionSteps.length
          ? wo.inspectionSteps
          : Array.isArray(wo.steps) && wo.steps.length
            ? wo.steps
            : Array.isArray(linkedTask?.stepLines) && linkedTask.stepLines.length
              ? linkedTask.stepLines
              : String(wo.inspectionSteps || wo.steps || wo.workPerformed || linkedTask?.steps || "")
                  .split(/\n+/)
                  .map((step,i)=>({ id:`step-${i}`, step:step.trim(), result:"", comment:"" }))
                  .filter(x=>x.step);
      return source.map((r,i)=>({
        id: r?.id || `step-${i}`,
        step: r?.step || r?.text || r?.name || String(r || ""),
        result: r?.result || r?.status || "",
        comment: r?.comment || r?.notes || ""
      })).filter(r=>String(r.step||"").trim());
    })();
    const money = moneyFmt;
    const partsUsed = Array.isArray(wo.partsUsed) ? wo.partsUsed : [];
    const partsTotal = partsUsed.reduce((sum, part) => sum + lineItemTotal(part), 0);
    const outsideServices = Array.isArray(wo.outsideServices) ? wo.outsideServices : [];
    const outsideServicesSubtotal = outsideServicesTotal(outsideServices);
    const laborHoursTotal = +(wo.laborHours || 0);
    const laborTotal = +(wo.laborCost || 0);
    const grandTotal = partsTotal + outsideServicesSubtotal + laborTotal;
    const type = String(wo.woType || wo.type || "Repair");
    const typeLower = type.toLowerCase();
    const colorMap = {
      repair: { accent:"#dbeafe", border:"#1e3a8a", soft:"#eff6ff" },
      inspection: { accent:"#dcfce7", border:"#166534", soft:"#f0fdf4" },
      service: { accent:"#fef3c7", border:"#92400e", soft:"#fffbeb" }
    };
    const C = typeLower.includes("inspection") ? colorMap.inspection : (typeLower.includes("service") || typeLower.includes("prevent")) ? colorMap.service : colorMap.repair;
    const usageValue = wo.usageNA ? "N/A" : [wo.usageHours ? `${wo.usageHours} Hours` : "", wo.usageMileage ? `${wo.usageMileage} Miles` : ""].filter(Boolean).join(" / ");
    const desc = typeLower.includes("inspection")
      ? String(wo.inspectionTaskName || wo.faultDescription || wo.description || wo.title || "")
      : String(wo.faultDescription || wo.description || wo.title || "");
    const win = window.open("", "_blank", "width=900,height=700");
    const historyEmailSubject = `Historical Work Order ${wo.id || ""} - ${wo.title || type}`;
    const historyEmailBody = [`MaintForge Historical Work Order ${wo.id || ""}`, "", `Type: ${type}`, `Status: ${wo.status || "Completed"}`, ...Object.entries(maintenanceModel(state).fields(wo)).map(([key,value])=>`${key}: ${value}`), `Equipment: ${eq ? `${eq.name} (${eq.id})` : (wo.equipment || "")}`, `Date: ${wo.completed || wo.created || ""}`, `Mechanic: ${wo.tech || ""}`, "", "Work Order:", wo.title || wo.faultDescription || "", "", "Work Performed / Notes:", wo.workPerformed || wo.mechanicNotes || wo.description || ""].join("\n");
    const historyEmailHref = `mailto:?subject=${encodeURIComponent(historyEmailSubject)}&body=${encodeURIComponent(historyEmailBody)}`;
    if (!win) { alert("Please allow pop-ups to print work orders."); return; }
    win.document.write(`<!DOCTYPE html><html><head><title>Work Order ${h(wo.id)}</title><style>
      *{box-sizing:border-box;margin:0;padding:0}
      html,body{-webkit-print-color-adjust:exact!important;print-color-adjust:exact!important}
      body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111827;font-size:12px;line-height:1.35}
      .page{width:8.5in;min-height:11in;margin:0 auto;padding:.38in .45in}
      .outer{border:1.5px solid #111827;border-radius:8px;overflow:hidden;background:white}
      .top{display:grid;grid-template-columns:1.85in minmax(0,1fr) 1.85in;border-bottom:1.5px solid #111827;min-height:.95in}
      .logoBox{display:flex;align-items:center;justify-content:center;border-right:1.5px solid #111827;padding:6px 8px;background:white;overflow:hidden;min-width:0}
      .logoBox img{width:100%;max-width:1.65in;max-height:.82in;object-fit:contain;display:block}
      .logoText{font-weight:900;text-align:center;color:#111827;font-size:13px;line-height:1.2}
      .companyBox{display:flex;flex-direction:column;align-items:center;justify-content:center;background:${C.soft};padding:8px 14px;text-align:center;min-width:0}
      .company{font-weight:900;letter-spacing:.25px;text-transform:uppercase;color:#111827;line-height:1.02;white-space:normal;max-width:100%;overflow-wrap:anywhere;word-break:normal;text-align:center;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .facilityName{margin-top:3px;width:100%;font-weight:800;letter-spacing:.35px;color:#334155;text-transform:uppercase;line-height:1.08;text-align:center;white-space:normal;overflow-wrap:anywhere;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
      .typePill{margin-top:4px;border:1.5px solid ${C.border};background:${C.accent};color:#111827;border-radius:999px;padding:4px 18px;font-size:12px;font-weight:900;letter-spacing:.8px;text-transform:uppercase}
      .numberBox{border-left:1.5px solid #111827;display:grid;grid-template-rows:1fr .32in;text-align:center;background:white;min-width:0}
      .woNumber{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:6px}
      .woNumber .label{font-size:10px;font-weight:900;letter-spacing:1px;text-transform:uppercase;color:#111827}
      .woNumber .number{font-size:18px;font-weight:900;color:#111827;margin-top:4px;word-break:break-word}
      .status{display:flex;align-items:center;justify-content:center;background:${C.border};color:white;font-size:11px;font-weight:900;letter-spacing:1.3px;text-transform:uppercase;border-top:1.5px solid #111827}
      .dateGrid,.infoGrid{display:grid;grid-template-columns:1fr 1fr 1fr;border-bottom:1.5px solid #111827}
      .cell{min-height:.28in;padding:4px 6px;border-right:1px solid #111;border-bottom:1px solid #111;display:grid;grid-template-columns:.95fr 1.35fr;align-items:center;gap:8px;overflow:hidden}
      .cell:nth-child(3n){border-right:none}
      .fieldLabel{font-size:8.5px;font-weight:900;text-transform:uppercase;letter-spacing:.65px;color:#111827;line-height:1.1}
      .fieldValue{font-size:10.5px;font-weight:800;color:#111827;line-height:1.15;white-space:normal;overflow-wrap:anywhere}
      .section{border-top:1.5px solid #111827;break-inside:auto;page-break-inside:auto}
      .section-title,.summaryTitle{background:${C.accent};color:#111827;border-bottom:1px solid #111;font-size:10.5px;font-weight:900;text-transform:uppercase;letter-spacing:.65px;padding:6px 10px}
      .textBlock{padding:5px 7px;min-height:.28in;white-space:pre-wrap;overflow-wrap:anywhere;color:#111827;font-size:12px}
      .textBlock.tall{min-height:.45in}
      .miniTitle{padding:4px 7px 3px;font-weight:900;text-transform:uppercase;font-size:11px;color:#111827;background:#fff}
      .data-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:10.5px}
      .data-table th{background:#e5e7eb;color:#111827;text-transform:uppercase;letter-spacing:.35px;font-size:8.5px;font-weight:900;padding:4px 5px;border-top:1px solid #111;border-bottom:1px solid #111;border-right:1px solid #111;text-align:left}
      .data-table td{padding:4px 5px;border-bottom:1px solid #111;border-right:1px solid #111;vertical-align:top;overflow-wrap:anywhere;color:#111827}
      .data-table th:last-child,.data-table td:last-child{border-right:none}
      .right{text-align:right}.center{text-align:center}
      .subRow td{background:#f8fafc;font-weight:900;border-top:1.5px solid #111827}
      .grandTotal{display:grid;grid-template-columns:1fr 1.5in;border-top:1.5px solid #111827;background:${C.accent};font-weight:900;font-size:13px;color:#111827}
      .grandTotal div{padding:9px 12px}.grandTotal div:last-child{text-align:right;border-left:1.5px solid #111827}
      .signatureGrid{display:grid;grid-template-columns:1fr 1fr 1fr;gap:12px;padding:8px 10px;border-top:1.5px solid #111827;min-height:.42in;align-items:end}
      .sigLine{border-top:1.5px solid #111827;padding-top:5px;min-height:32px}
      .sigValue{font-size:12px;font-weight:800;margin-bottom:4px;min-height:14px;overflow-wrap:anywhere;color:#111827}
      .sigLabel{font-size:9.5px;font-weight:900;text-transform:uppercase;letter-spacing:.6px;color:#111827}
      .pbtn{margin:14px auto 0;display:flex;gap:10px;justify-content:center}
      .pbtn button{padding:9px 24px;font-size:13px;font-weight:800;border-radius:6px;cursor:pointer;background:${C.border};color:white;border:none}
      @page{size:letter;margin:0}
      @media print{.pbtn,.print-customize{display:none!important}html,body{width:8.5in;margin:0!important;padding:0!important}.page{width:8.5in;padding:.18in .22in}.outer{break-inside:auto;page-break-inside:auto}body{font-size:10px}.section,.data-table tr{break-inside:auto;page-break-inside:auto}}
    </style></head><body>
      <div class="page"><div class="outer">
        <header class="top">
          <div class="logoBox">${historyCompanyLogo ? `<img src="${historyCompanyLogo}" alt="Logo">` : `<div class="logoText">LOGO</div>`}</div>
          <div class="companyBox"><div class="company" style="font-size:${workOrderBrandFontSize(gs.companyName || "MaintForge")}px">${h(gs.companyName || "MaintForge")}</div>${historyLocationName ? `<div class="facilityName" style="font-size:${workOrderLocationFontSize(historyLocationName)}px">${h(historyLocationName)}</div>` : ""}<div class="typePill">${h(type.toUpperCase())}</div></div>
          <div class="numberBox"><div class="woNumber"><div class="label">Work Order Number</div><div class="number">${h(wo.id || "")}</div></div><div class="status">${h(maintenanceModel(state).label(wo))}</div></div>
        </header>
        <div class="dateGrid">
          <div class="cell"><div class="fieldLabel">Date Created</div><div class="fieldValue">${h(wo.created)||"&nbsp;"}</div></div>
          <div class="cell"><div class="fieldLabel">Due Date</div><div class="fieldValue">${h(wo.due)||"&nbsp;"}</div></div>
          <div class="cell"><div class="fieldLabel">Date Completed</div><div class="fieldValue">${h(wo.completed||wo.closedDate)||"&nbsp;"}</div></div>
        </div>
        <section class="section" style="border-top:none">
          <div class="section-title">Work Order Type and Equipment Information</div>
          <div class="infoGrid">
            <div class="cell"><div class="fieldLabel">Work Order Type</div><div class="fieldValue">${h(type.toUpperCase())}</div></div>
            <div class="cell"><div class="fieldLabel">Equipment Number</div><div class="fieldValue">${h(wo.equipment)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Equipment Name</div><div class="fieldValue">${h(eq.name || wo.equipmentLabel)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Make and Model</div><div class="fieldValue">${h([eq.make,eq.model].filter(Boolean).join(" "))||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Serial Number</div><div class="fieldValue">${h(eq.serial)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Usage</div><div class="fieldValue">${h(usageValue)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">EIL #</div><div class="fieldValue">${h(eq.eilNumber)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Priority</div><div class="fieldValue">${h(wo.priority)||"&nbsp;"}</div></div>
            <div class="cell"><div class="fieldLabel">Mechanic</div><div class="fieldValue">${h(wo.tech)||"&nbsp;"}</div></div>
          </div>
        </section>
        <section class="section"><div class="section-title">Description</div><div class="textBlock">${h(desc)||"&nbsp;"}</div></section>
        <section class="section"><div class="section-title">Work Details</div><div class="textBlock tall"><b>Problem Reported / Work Description</b><br>${h(wo.description || wo.faultDescription)||"&nbsp;"}<br><br><b>Mechanic Notes / Work Performed</b><br>${h(wo.mechanicNotes || wo.workPerformed)||"&nbsp;"}</div></section>
        ${typeLower.includes("service") || typeLower.includes("prevent") ? (() => {
          const steps = Array.isArray(wo.taskProcedureSnapshot?.steps) ? wo.taskProcedureSnapshot.steps : normalizeStepLines(wo.serviceStepLines || wo.serviceChecklist || wo.serviceSteps || "");
          return steps.length ? `<section class="section"><div class="section-title">Service Procedures — Completion Status</div><table class="data-table"><thead><tr><th>Status</th><th>Procedure / Work Details</th></tr></thead><tbody>${steps.map((step,i)=>`<tr><td>${wo.serviceStepCompleted?.[i]?"Completed":"Not Completed"}</td><td>${h(step)}${(wo.taskProcedureSnapshot?.stepNotes||wo.serviceStepNotes)?.[i]?`<br><small>${h((wo.taskProcedureSnapshot?.stepNotes||wo.serviceStepNotes)[i])}</small>`:""}</td></tr>`).join("")}</tbody></table></section>` : "";
        })() : ""}
        ${typeLower.includes("inspection") && inspectionRowsForPrint.length ? `<section class="section"><div class="section-title">Inspection Checklist</div><table class="data-table"><thead><tr><th style="width:55%">Step</th><th style="width:15%">Pass / Fail</th><th style="width:30%">Comment</th></tr></thead><tbody>${inspectionRowsForPrint.map((r,i)=>`<tr><td>${i+1}. ${h(r.step)||"&nbsp;"}</td><td><b>${h(r.result)||"—"}</b></td><td>${h(r.comment)||"—"}</td></tr>`).join("")}</tbody></table></section>` : ""}
        <section class="section" data-print-item="Parts and Labor Summary">
          <div class="summaryTitle">Parts and Labor Summary</div>
          <div class="miniTitle" data-print-item="Parts Used Table">Parts Used</div>
          <table class="data-table">
            <thead><tr><th style="width:50%">Part Name / Part Number</th><th style="width:13%" class="center">Quantity</th><th style="width:18%" class="right">Unit Price</th><th style="width:19%" class="right">Total</th></tr></thead>
            <tbody>
              ${partsUsed.length ? partsUsed.map(part => { const q=+(part.qty||1); const u=+(part.unitCost||0); return `<tr><td>${h(printablePartNameWithNumber(part))}</td><td class="center">${h(q)} ${h(part.unit||"ea")}</td><td class="right">${money(u)}</td><td class="right">${money(q*u)}</td></tr>`; }).join("") : `<tr><td colspan="4" style="color:#64748b;font-style:italic">No parts listed</td></tr>`}
              <tr class="subRow"><td colspan="3">Parts Subtotal</td><td class="right">${money(partsTotal)}</td></tr>
            </tbody>
          </table>
          <div class="miniTitle" data-print-item="Outside Services Table">Outside Services</div>
          <table class="data-table">
            <thead><tr><th style="width:50%">Service Description</th><th style="width:13%" class="center">Quantity</th><th style="width:18%" class="right">Unit Cost</th><th style="width:19%" class="right">Total</th></tr></thead>
            <tbody>
              ${outsideServices.length ? outsideServices.map(svc => { const q=+(svc.qty||1); const u=+(svc.unitCost ?? svc.cost ?? 0); return `<tr><td>${h(svc.description || svc.name || "—")}</td><td class="center">${h(q)}</td><td class="right">${money(u)}</td><td class="right">${money(q*u)}</td></tr>`; }).join("") : `<tr><td colspan="4" style="color:#64748b;font-style:italic">No outside services listed</td></tr>`}
              <tr class="subRow"><td colspan="3">Outside Services Subtotal</td><td class="right">${money(outsideServicesSubtotal)}</td></tr>
            </tbody>
          </table>
          <div class="miniTitle" data-print-item="Labor Table">Labor</div>
          <table class="data-table">
            <thead><tr><th style="width:63%">Work Performed</th><th style="width:15%" class="center">Hours</th><th style="width:22%" class="right">Total</th></tr></thead>
            <tbody><tr><td>${h(wo.laborDescription || wo.laborTask || "Diagnostics and Repair")}</td><td class="center">${laborHoursTotal.toFixed(1)}</td><td class="right">${money(laborTotal)}</td></tr></tbody>
          </table>
          <div class="grandTotal"><div>Grand Total</div><div>${money(grandTotal)}</div></div>
        </section>
        ${maintenanceStatusPrintHtml(state,wo)}
        <div class="signatureGrid">
          <div><div class="sigValue">&nbsp;</div><div class="sigLine"><div class="sigLabel">Signature</div></div></div>
          <div><div class="sigValue">${h(wo.tech)||"&nbsp;"}</div><div class="sigLine"><div class="sigLabel">Printed Name</div></div></div>
          <div><div class="sigValue">${h(wo.completed||wo.closedDate)||"&nbsp;"}</div><div class="sigLine"><div class="sigLabel">Date</div></div></div>
        </div>
      </div></div>
      <div class="pbtn" style="position:sticky;bottom:0;z-index:9999;background:rgba(255,255,255,.96);padding:10px;display:flex;flex-wrap:wrap;gap:8px;justify-content:center;border-top:1px solid #d1d5db"><button onclick="if(history.length>1){history.back()}else{window.close()}">← Close / Back</button><button onclick="window.print()">Print / Share PDF</button><a href="${h(historyEmailHref)}" style="display:inline-flex;align-items:center;text-decoration:none">Email Work Order</a></div>
    ${printCustomizePanelHtml(wo.woType || "WorkOrder")}
    </body></html>`);
    win.document.close();
    win.focus();
  };

  const toggleAttachments = (eqId, e) => {
    e.stopPropagation();
    setExpandedAt(prev=>({...prev,[eqId]:!prev[eqId]}));
  };

  const EQ_STATUSES = ["Fully Operational","Operational with Deficiencies","Out of Service / Deadline","No Status"];
  const categories = [...new Set([...(state.categories||[]), ...state.equipment.map(e=>e.category).filter(Boolean)])].sort((a,b)=>String(a).localeCompare(String(b)));
  const locations = [...new Set(state.equipment.map(e=>e.location).filter(Boolean))];

  const STATUS_SORT = { "Out of Service / Deadline":0, "Operational with Deficiencies":1, "Fully Operational":2, "No Status":3 };

  const filtered = state.equipment.filter(e=>{
    /* Hide equipment that's been turned in or disposed - they live in Equipment Inventory only */
    if(["Turned-in","Disposed"].includes(e.turnInStatus)) return false;
    const normalizeSearch = (value) => String(value || "").toLowerCase().replace(/[^a-z0-9]+/g, "");
    const searchable = `${e.id||""} ${e.equipmentId||""} ${e.eqNumber||""} ${e.name||""} ${e.nomenclature||""} ${e.category||""} ${e.type||""} ${e.make||""} ${e.model||""} ${e.serial||""} ${e.eilNumber||""} ${e.location||""} ${e.year||""}`.toLowerCase();
    const compactSearchable = normalizeSearch(searchable);
    const terms = String(search||"").toLowerCase().trim().split(/\s+/).filter(Boolean);
    const ms = terms.length === 0 || terms.every(term => searchable.includes(term) || compactSearchable.includes(normalizeSearch(term)));
    const mt  = typeF==="All"   || e.category===typeF;
    const ml  = locationF==="All" || e.location===locationF;
    return ms&&mt&&ml;
  }).sort((a,b)=>{
    if(equipSort==="equipAsc") return String(a.id||"").localeCompare(String(b.id||""), undefined, { numeric:true, sensitivity:"base" });
    if(equipSort==="equipDesc") return String(b.id||"").localeCompare(String(a.id||""), undefined, { numeric:true, sensitivity:"base" });
    return String(a.id||"").localeCompare(String(b.id||""), undefined, { numeric:true, sensitivity:"base" });
  });

  const allEquipmentAttachments = state.equipment.flatMap(eq=>(eq.attachments||[]).map(at=>({ eq, at }))).filter(({eq})=>!["Turned-in","Disposed"].includes(eq.turnInStatus));
  const filteredAttachments = allEquipmentAttachments.filter(({eq,at})=>{
    const q=String(search||"").trim().toLowerCase();
    if(!q) return true;
    return `${at.id||""} ${at.name||""} ${at.make||""} ${at.model||""} ${at.serial||""} ${at.eilNumber||""} ${eq.id||""} ${eq.name||""}`.toLowerCase().includes(q);
  }).sort((a,b)=>String(a.at.id||a.at.name||"").localeCompare(String(b.at.id||b.at.name||""),undefined,{numeric:true,sensitivity:"base"}));

  const woForEq  = eq => state.workOrders.filter(w=>String(workOrderEquipmentId(w) || w.equipment || "")===String(eq.id||""));
  const openAdd  = () => { setForm({ status:"Fully Operational" }); setModal("add"); };
  const openEdit = eq => { setForm({...eq, _originalId:eq.id}); setModal("editing"); };
  const save = () => {
    if(!form.name) return alert("Nomenclature required.");
    if(form.trackUsage) {
      if(!form.usageType) return alert("Usage Tracking is enabled. Select Engine Hours, Mileage, or Hours & Mileage before saving.");
      if((form.usageType==="hours" || form.usageType==="both") && (form.currentHours==="" || form.currentHours==null)) return alert("Enter the current engine hours before saving.");
      if((form.usageType==="mileage" || form.usageType==="both") && (form.currentMileage==="" || form.currentMileage==null)) return alert("Enter the current mileage before saving.");
      if(form.pmBaselineUsage!=="" && form.pmBaselineUsage!=null) {
        const baseline=Number(form.pmBaselineUsage);
        const current=form.usageType==="mileage"?Number(form.currentMileage):Number(form.currentHours);
        if(Number.isFinite(baseline)&&Number.isFinite(current)&&baseline>current) return alert("Usage at Last Service cannot be greater than the equipment's current usage.");
      }
    }
    if(modal==="add") {
      const newId = form.id && form.id.trim() ? form.id.trim() : genId("EQ");
      dispatch({type:"ADD_EQ", payload:{...form, id:newId}});
    } else {
      const updatedEquipment = {
        ...form,
        id: form.id && String(form.id).trim() ? String(form.id).trim() : form._originalId
      };
      dispatch({type:"UPDATE_EQ", payload:updatedEquipment});
    }
    setModal(null);
  };
  const del = id => { if(confirm("Delete this equipment record?")){ dispatch({type:"DELETE_EQ",payload:id}); setDetail(null); }};
  const closeHistoryWO = () => { setHistoryWO(null); setHistoryEdit(false); };
  const setHistoryWOField = (key, value) => setHistoryWO(w=>({...w,[key]:value}));
  const setHistoryPart = (idx, changes) => setHistoryWO(w=>{ const arr=[...(w.partsUsed||[])]; arr[idx]={...(arr[idx]||{}),...changes}; return {...w,partsUsed:arr}; });
  const removeHistoryPart = (idx) => setHistoryWO(w=>{ const arr=[...(w.partsUsed||[])]; arr.splice(idx,1); return {...w,partsUsed:arr}; });
  const setHistoryOutsideService = (idx, changes) => setHistoryWO(w=>{ const arr=[...(w.outsideServices||[])]; arr[idx]={...(arr[idx]||{}),...changes}; return {...w,outsideServices:arr}; });
  const removeHistoryOutsideService = (idx) => setHistoryWO(w=>{ const arr=[...(w.outsideServices||[])]; arr.splice(idx,1); return {...w,outsideServices:arr}; });
  const saveHistoryWO = async () => {
    if(!historyWO) return;
    for(const key of ["partsETA","estimatedCompletion"])if(historyWO[key]&&!maintenanceModel(state).validDate(historyWO[key]))return alert("Enter valid ETA/completion dates or leave them blank.");
    const previousWO = state.workOrders.find(w=>String(w.id||w.woNumber||"")===String(historyWO.id||historyWO.woNumber||""));
    const isClosingNow = (previousWO?.status || "Open") !== "Completed" && historyWO.status === "Completed";
    const partsUsed = Array.isArray(historyWO.partsUsed) ? historyWO.partsUsed : [];
    const outsideServices = Array.isArray(historyWO.outsideServices) ? historyWO.outsideServices : [];
    const partsCost = partsUsed.reduce((s,p)=>s+lineItemTotal(p),0);
    const outsideServicesCost = outsideServicesTotal(outsideServices);
    const closeout=isClosingNow?await requestCloseout(historyWO):null;
    if(isClosingNow&&!closeout)return;
    const selectedCompletedDate=closeout?.completed;
    const completedDate = selectedCompletedDate || historyWO.completed || historyWO.completedDate || historyWO.dateCompleted || historyWO.closedDate || historyWO.closedAt || historyWO.completedAt || (historyWO.status === "Completed" ? today() : "");
    const normalizedCreatedDate = String(historyWO.created || historyWO.date || today()).slice(0,10);
    const normalizedDueDate = historyWO.due ? String(historyWO.due).slice(0,10) : "";
    const payload = {
      ...historyWO,...(closeout||{}),
      created: normalizedCreatedDate,
      due: normalizedDueDate,
      woType: historyWO.woType || historyWO.type || "Repair",
      title: historyWO.faultDescription || historyWO.description || historyWO.title || historyWO.woType || "Work Order",
      partsUsed,
      outsideServices,
      partsCost,
      outsideServicesCost,
      ...(historyWO.status === "Completed" ? { completed:completedDate, completedDate:completedDate } : {})
    };
    dispatch({ type:"UPDATE_WO", payload });
    setHistoryWO(maintenanceModel(state).reconcile(payload,previousWO).wo);
    setHistoryEdit(false);
  };

  /* Equipment tab stays neutral; operational status is shown by the small color tip beside Equipment #. */
  const rowStyle = () => ({ bg:T.card, borderColor:T.border, leftBorder:`4px solid transparent` });

  /* EqForm as a render function (NOT a component) to fix the typing/remount bug */
  const addCategory = () => {
    if(!newCat.trim()) return;
    dispatch({ type:"ADD_CATEGORY", payload:newCat.trim() });
    setForm(f=>({...f, category:newCat.trim()}));
    setNewCat("");
    setShowNewCat(false);
  };

  const renderEqForm = () => {
    const categories = state.categories || [];
    return (
    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
      <Field label="Nomenclature">
        <SmartInput historyKey="equipment.name" style={inp} value={form.name||""} onChange={e=>setForm(f=>({...f,name:e.target.value}))} placeholder="e.g. John Deere Zero-Turn" />
      </Field>
      <Field label="Equipment #" half>
        <SmartInput historyKey="equipment.id" style={inp} value={form.id||""} onChange={e=>setForm(f=>({...f,id:e.target.value}))} placeholder="e.g. EQ-005" />
      </Field>
      <Field label="EIL #" half>
        <SmartInput historyKey="equipment.eilNumber" style={inp} value={form.eilNumber||""} onChange={e=>setForm(f=>({...f,eilNumber:e.target.value}))} placeholder="EE#" />
      </Field>

      {/* Category dropdown with Create New */}
      <div style={{ marginBottom:14, gridColumn:"span 1" }}>
        <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Category</label>
        <select style={sel} value={form.category||""} onChange={e=>{ if(e.target.value==="__new__"){ setShowNewCat(true); } else { setForm(f=>({...f,category:e.target.value})); }}}>
          <option value="">-- Select Category --</option>
          {categories.map(c=><option key={c} value={c}>{c}</option>)}
          <option value="__new__">+ Create New Category...</option>
        </select>
        {showNewCat && (
          <div style={{ display:"flex", gap:6, marginTop:6 }}>
            <input style={{ ...inp, flex:1 }} placeholder="New category name..." value={newCat} onChange={e=>setNewCat(e.target.value)} onKeyDown={e=>e.key==="Enter"&&addCategory()} autoFocus />
            <Btn small onClick={addCategory}>Add</Btn>
            <Btn small variant="secondary" onClick={()=>{ setShowNewCat(false); setNewCat(""); }}>Cancel</Btn>
          </div>
        )}
      </div>

      <Field label="Make" half>
        <SmartInput historyKey="equipment.make" style={inp} value={form.make||""} onChange={e=>setForm(f=>({...f,make:e.target.value}))} />
      </Field>
      <Field label="Model" half>
        <SmartInput historyKey="equipment.model" style={inp} value={form.model||""} onChange={e=>setForm(f=>({...f,model:e.target.value}))} />
      </Field>
      <Field label="Year" half>
        <SmartInput historyKey="equipment.year" style={inp} type="number" value={form.year||""} onChange={e=>setForm(f=>({...f,year:e.target.value}))} />
      </Field>
      <Field label="Serial Number" half>
        <SmartInput historyKey="equipment.serial" style={inp} value={form.serial||""} onChange={e=>setForm(f=>({...f,serial:e.target.value}))} />
      </Field>
      <Field label="Acquisition Date" half>
        <input style={inp} type="date" value={form.acquisitionDate||""} onChange={e=>setForm(f=>({...f,acquisitionDate:e.target.value}))} />
      </Field>
      <Field label="Purchase Price ($)" half>
        <SmartInput historyKey="equipment.acquisitionCost" style={inp} {...decimalInputAttrs({ placeholder:"0.00" })} value={form.acquisitionCost||""} onChange={e=>setForm(f=>({...f,acquisitionCost:sanitizeDecimalInput(e.target.value)}))} />
      </Field>
      <Field label="Warranty Start Date" half>
        <input style={inp} type="date" value={form.warrantyStart||""} onChange={e=>setForm(f=>({...f,warrantyStart:e.target.value}))} />
      </Field>
      <Field label="Warranty End Date" half>
        <input style={inp} type="date" value={form.warrantyEnd||""} onChange={e=>setForm(f=>({...f,warrantyEnd:e.target.value}))} />
      </Field>

      {/* Usage Tracking Toggle */}
      <div style={{ gridColumn:"span 2", marginBottom:14, background:T.grayLt, borderRadius:8, padding:"12px 14px", border:`1px solid ${T.border}` }}>
        <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom: form.trackUsage ? 10 : 0 }}>
          <div>
            <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:600, color:T.text }}>Usage Tracking</div>
            <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, marginTop:2 }}>Track hours, mileage, and fuel for this equipment</div>
          </div>
          <button type="button" onClick={()=>setForm(f=>({...f,trackUsage:!f.trackUsage}))} style={{ width:44, height:24, borderRadius:12, border:"none", background:form.trackUsage?T.accent:"#d1d5db", cursor:"pointer", position:"relative", transition:"background .2s", flexShrink:0 }}>
            <span style={{ position:"absolute", top:3, left:form.trackUsage?22:3, width:18, height:18, borderRadius:"50%", background:T.card, transition:"left .2s", display:"block", boxShadow:"0 1px 3px rgba(0,0,0,.2)" }}/>
          </button>
        </div>
        {form.trackUsage && (
          <div>
            <label style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:6, display:"block" }}>Track by</label>
            <div style={{ display:"flex", gap:8 }}>
              {[["hours","Engine Hours"],["mileage","Mileage (Odometer)"],["both","Hours & Mileage"]].map(([v,l])=>(
                <button key={v} type="button" onClick={()=>setForm(f=>({...f,usageType:v}))} style={{ padding:"5px 12px", borderRadius:6, border:`1px solid ${form.usageType===v?T.accent:T.border}`, background:form.usageType===v?T.accentLt:"#fff", color:form.usageType===v?T.accent:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:form.usageType===v?600:400 }}>{l}</button>
              ))}
            </div>
            {form.usageType && <div className="mf-mobile-form" style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:"0 12px",marginTop:12}}>
              {(form.usageType==="hours"||form.usageType==="both") && <Field label="Current Engine Hours *"><input style={inp} {...decimalInputAttrs({placeholder:"Current hours"})} value={form.currentHours??""} onChange={e=>setForm(f=>({...f,currentHours:sanitizeDecimalInput(e.target.value)}))}/></Field>}
              {(form.usageType==="mileage"||form.usageType==="both") && <Field label="Current Mileage *"><input style={inp} {...decimalInputAttrs({placeholder:"Current mileage"})} value={form.currentMileage??""} onChange={e=>setForm(f=>({...f,currentMileage:sanitizeDecimalInput(e.target.value)}))}/></Field>}
              <div style={{gridColumn:"1 / -1",fontSize:11,color:T.muted}}>Required while Usage Tracking is enabled. This becomes the equipment's starting current reading in MaintForge.</div>
            </div>}
          </div>
        )}
      </div>

      <div style={{ gridColumn:"span 2", marginBottom:14, background:T.grayLt, borderRadius:8, padding:"12px 14px", border:`1px solid ${T.border}` }}>
        <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:800, color:T.text }}>Preventative Maintenance Baseline</div>
        <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, margin:"3px 0 10px" }}>Use the equipment’s real last-service information so new PM assignments calculate from its maintenance history instead of from zero or the date it was added to MaintForge.</div>
        <div className="mf-mobile-form" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 12px" }}>
          <Field label="Last Service Date"><input style={inp} type="date" value={form.pmBaselineDate||""} onChange={e=>setForm(f=>({...f,pmBaselineDate:e.target.value}))} /></Field>
          {form.trackUsage && <Field label={form.usageType==="mileage"?"Usage at Last Service (Miles)":form.usageType==="both"?"Usage at Last Service":"Usage at Last Service (Hours)"}>
            <input style={inp} {...decimalInputAttrs({placeholder:form.usageType==="mileage"?"e.g. 40000":"e.g. 1250"})} value={form.pmBaselineUsage||""} onChange={e=>setForm(f=>({...f,pmBaselineUsage:sanitizeDecimalInput(e.target.value)}))} />
          </Field>}
          <div style={{gridColumn:"1 / -1"}}><Field label="Last Service / PM Notes"><input style={inp} value={form.pmBaselineNotes||""} onChange={e=>setForm(f=>({...f,pmBaselineNotes:e.target.value}))} placeholder="Optional — oil service, annual service, source record, etc." /></Field></div>
        </div>
      </div>

      <Field label="Notes">
        <textarea style={{ ...inp, minHeight:60, resize:"vertical" }} value={form.notes||""} onChange={e=>setForm(f=>({...f,notes:e.target.value}))} />
      </Field>
      <div style={{ gridColumn:"span 2", marginBottom:14 }}>
        <DocUploader label="Documents Folder (purchase receipts, inspections, manuals, repairs, etc.)" category="General" documents={form.documents||[]} onChange={docs=>setForm(f=>({...f,documents:docs}))} />
      </div>
    </div>
    );
  };


  const addHistoricalPart = () => setHistoricalImport(f=>({...f,partsUsed:[...(f.partsUsed||[]),{name:"",partNumber:"",qty:1,unitCost:0}]}));
  const updateHistoricalPart = (idx, patch) => setHistoricalImport(f=>{ const rows=[...(f.partsUsed||[])]; rows[idx]={...(rows[idx]||{}),...patch}; return {...f,partsUsed:rows}; });
  const removeHistoricalPart = (idx) => setHistoricalImport(f=>({...f,partsUsed:(f.partsUsed||[]).filter((_,i)=>i!==idx)}));
  const loadHistoricalDocuments = async (files) => {
    const list=Array.from(files||[]); if(!list.length) return;
    const tooLarge=list.find(file=>file.size > 12 * 1024 * 1024);
    if(tooLarge) { alert(`“${tooLarge.name}” is larger than 12 MB. Choose a smaller scan/photo.`); return; }
    const docs=[];
    for(const file of list){
      const dataUrl = await new Promise((resolve,reject)=>{ const r=new FileReader(); r.onload=()=>resolve(r.result); r.onerror=reject; r.readAsDataURL(file); });
      docs.push({ id:genId("HISTDOC"), name:file.name || `Historical-WO-${Date.now()}`, type:file.type || "application/octet-stream", size:file.size, dataUrl, capturedAt:new Date().toISOString() });
    }
    setHistoricalImport(f=>{ const existing=f.originalDocuments || (f.originalDocument?[f.originalDocument]:[]); const all=[...existing,...docs]; return {...f,originalDocuments:all,originalDocument:all[0]||null}; });
  };
  const removeHistoricalDocument = (id) => setHistoricalImport(f=>{ const docs=(f.originalDocuments || (f.originalDocument?[f.originalDocument]:[])).filter(d=>d.id!==id); return {...f,originalDocuments:docs,originalDocument:docs[0]||null}; });
  const analyzeHistoricalWorkOrder = async () => {
    const docs=(historicalImport.originalDocuments || (historicalImport.originalDocument?[historicalImport.originalDocument]:[])).filter(Boolean);
    if(!docs.length) return alert("Scan or upload at least one page first.");
    setHistoricalAiBusy(true); setHistoricalAiError("");
    try {
      const res=await fetch("/api/analyze-historical-wo",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({documents:docs.map(d=>({name:d.name,type:d.type,dataUrl:d.dataUrl}))})});
      const body=await res.json().catch(()=>({}));
      if(!res.ok) {
        if(res.status===404) throw new Error("AI Import is not deployed yet. Deploy the MaintForge AI server function, then try again.");
        if(res.status===503 && body?.code==="AI_NOT_CONFIGURED") throw new Error("AI Import is installed but not configured. Add OPENAI_API_KEY to the hosting environment variables and redeploy. The key must stay server-side, not in App.jsx.");
        throw new Error(body?.error || `AI scan failed (${res.status})`);
      }
      const a=body?.data || body || {};
      const parts=Array.isArray(a.partsUsed)?a.partsUsed.map(x=>({name:x?.name||"",partNumber:x?.partNumber||"",qty:x?.qty??1,unitCost:x?.unitCost??0})):[];
      setHistoricalImport(f=>({...f,
        title:a.title||f.title||"", woType:["Repair","Service","Inspection"].includes(a.woType)?a.woType:f.woType,
        created:a.created||f.created||"", completed:a.completed||f.completed||"", fault:a.fault||f.fault||"", tech:a.tech||f.tech||"",
        laborHours:a.laborHours??f.laborHours, laborCost:a.laborCost??f.laborCost, notes:a.workPerformed||a.notes||f.notes||"",
        partsUsed:parts.length?parts:f.partsUsed, aiReview:{confidence:a.confidence||{},missing:Array.isArray(a.missing)?a.missing:[],scannedAt:new Date().toISOString()}
      }));
    } catch(err) { setHistoricalAiError(err?.message || "AI could not analyze this work order."); }
    finally { setHistoricalAiBusy(false); }
  };
  const saveHistoricalWorkOrder = (equipmentId) => {
    const f=historicalImport;
    if(!String(f.title||"").trim()) return alert("Enter a title or service description for the historical work order.");
    if(!(f.originalDocuments?.length || f.originalDocument?.dataUrl)) return alert("Scan or upload the original work order so the source document stays with the record.");
    if(!String(f.created||"").trim()) return alert("Enter or confirm the Date Created. AI may leave this blank when it cannot read it reliably.");
    if(!String(f.completed||"").trim()) return alert("Enter or confirm the Date Completed. AI may leave this blank when it cannot read it reliably.");
    const created = f.created;
    const completed = f.completed;
    const id = genNextWOId(state.workOrders || [], equipmentId, "HIST");
    const partsUsed=(f.partsUsed||[]).filter(p=>String(p.name||p.partNumber||"").trim()).map(p=>({...p,qty:+(p.qty||1),unitCost:+(p.unitCost||0)}));
    dispatch({type:"ADD_WO",payload:{
      id, equipment:equipmentId, woType:f.woType||"Service", title:String(f.title||"").trim(), status:"Completed",
      created, completed, completedDate:completed, closedDate:completed, tech:f.tech||"", laborHours:+(f.laborHours||0), laborCost:+(f.laborCost||0),
      partsUsed, outsideServices:[], faultDescription:f.fault||"", mechanicNotes:f.notes||"", description:f.fault||f.title||"", workPerformed:f.notes||"",
      historicalImport:true, importedAt:new Date().toISOString(), originalDocument:(f.originalDocuments?.[0]||f.originalDocument), originalDocuments:(f.originalDocuments?.length?f.originalDocuments:(f.originalDocument?[f.originalDocument]:[])), source:"Historical Work Order Import",
      usageNA:true, equipmentStatus:"Fully Operational", priority:"Historical"
    }});
    setHistoricalImport(blankHistoricalImport()); setHistoricalImportOpen(false);
    alert(`Historical Work Order ${id} added. ${f.originalDocuments?.length || 1} original scan page(s) saved with the record.`);
  };
  const openOriginalHistoricalDocument = (wo) => {
    const doc=wo?.originalDocument; if(!doc?.dataUrl) return alert("No original document is attached to this historical work order.");
    const w=window.open(); if(!w) return alert("Allow pop-ups to open the original document.");
    if(String(doc.type||"").includes("pdf")) w.location.href=doc.dataUrl;
    else w.document.write(`<title>${htmlEscape(doc.name||"Original Work Order")}</title><style>body{margin:0;background:#111;display:grid;place-items:center;min-height:100vh}img{max-width:100%;height:auto}</style><img src="${doc.dataUrl}" alt="Original historical work order"/>`);
  };

  /* -- Detail view -- */
  if(detail) {
    const eq  = state.equipment.find(e=>e.id===detail);
    if(!eq){ setDetail(null); return null; }
    const wos    = woForEq(eq);
    const completedHistory = wos.filter(w => (w.status||"").toLowerCase()==="completed").sort((a,b)=>String(b.completed||b.closedDate||b.created||"").localeCompare(String(a.completed||a.closedDate||a.created||"")));
    const historyType = (w) => String(w.woType || w.type || "").trim().toLowerCase();
    const isRepairHistoryWO = (w) => historyType(w) === "repair";
    const isInspectionHistoryWO = (w) => historyType(w) === "inspection";
    const isServiceHistoryWO = (w) => {
      const type = historyType(w);
      return type === "service" || type === "preventive" || type === "preventative" || type === "preventive maintenance" || type === "preventative maintenance";
    };
    const serviceHistory = completedHistory.filter(isServiceHistoryWO);
    const repairHistory = completedHistory.filter(isRepairHistoryWO);
    const inspectionHistory = completedHistory.filter(isInspectionHistoryWO);
    const historyCost = (wo) => woTotalCost(wo);
    const historyUsage = (wo) => {
      if (wo.usageNA) return "N/A";
      if (wo.usageType==="mileage") return wo.usageMileage ? `${wo.usageMileage} mi` : "—";
      if (wo.usageType==="both") return `${wo.usageHours||"—"} hrs / ${wo.usageMileage||"—"} mi`;
      return wo.usageHours ? `${wo.usageHours} hrs` : (wo.usageMileage ? `${wo.usageMileage} mi` : "—");
    };
    const historyLabel = (wo, fallback) => wo.title || wo.faultDescription || wo.description || wo.problem || fallback;
    const getInspectionRowsForWO = (wo) => {
      const linkedTask = (state.inspectionTasks || []).find(t => String(t.id || "") === String(wo.inspectionTaskId || ""));
      const raw = Array.isArray(wo.inspectionStepResults) && wo.inspectionStepResults.length
        ? wo.inspectionStepResults
        : Array.isArray(wo.inspectionSteps) && wo.inspectionSteps.length
          ? wo.inspectionSteps
          : Array.isArray(wo.steps) && wo.steps.length
            ? wo.steps
            : Array.isArray(linkedTask?.stepLines) && linkedTask.stepLines.length
              ? linkedTask.stepLines
              : String(wo.inspectionSteps || wo.steps || wo.workPerformed || linkedTask?.steps || "")
                  .split(/\n+/)
                  .map((step,i)=>({ id:`step-${i}`, step:step.trim(), result:"", comment:"" }))
                  .filter(x=>x.step);
      return raw.map((r,i)=>({
        id: r.id || `step-${i}`,
        step: r.step || r.text || r.name || String(r || ""),
        result: r.result || r.status || "",
        comment: r.comment || r.notes || ""
      })).filter(r=>String(r.step||"").trim());
    };
    const renderHistoryTable = (rows, emptyText, fallbackTitle) => (
      rows.length===0
        ? <p style={{ margin:"0 0 12px", fontFamily:T.sans, fontSize:13, color:T.muted }}>{emptyText}</p>
        : <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans, marginBottom:18 }}>
            <thead>
              <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                {["WO #","Description","Completed","Usage","Cost","Printable","Edit","Delete"].map(h=>(
                  <th key={h} style={{ padding:"8px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((wo,i)=>(
                <tr key={wo.id} onClick={()=>printHistoryWO(wo)} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt, cursor:"pointer" }} title="Click to open the printable work order">
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:11, color:T.accent, fontWeight:700 }}>{wo.id}</td>
                  <td style={{ padding:"9px 12px", fontWeight:500, color:T.text }}>{historyLabel(wo, fallbackTitle)}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{wo.completed||wo.closedDate||"—"}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{historyUsage(wo)}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(historyCost(wo))}</td>
                  <td style={{ padding:"6px 12px" }}>
                    <button
                      type="button"
                      onClick={(e)=>{ e.stopPropagation(); printHistoryWO(wo); }}
                      title="Open printable work order"
                      style={{ border:`1px solid ${T.accent}`, background:T.accent, color:"#fff", borderRadius:7, padding:"5px 9px", cursor:"pointer", fontSize:12, fontWeight:700, lineHeight:1 }}
                    >
                      View
                    </button>
                  </td>
                  <td style={{ padding:"6px 12px" }}>
                    <button
                      type="button"
                      onClick={(e)=>{ e.stopPropagation(); setHistoryWO(wo); setHistoryEdit(true); }}
                      title="Edit this archived work order"
                      style={{ border:`1px solid ${T.border}`, background:T.card, borderRadius:7, padding:"5px 8px", cursor:"pointer", fontSize:14, lineHeight:1 }}
                    >
                      ✏️
                    </button>
                  </td>
                  <td style={{ padding:"6px 12px" }}>
                    <button type="button" onClick={(e)=>{
                      e.stopPropagation();
                      if(window.confirm(`Permanently delete historical work order ${wo.id}? This removes its record but will NOT return previously consumed parts to inventory.`)) {
                        dispatch({type:"DELETE_WO",payload:wo.id});
                        if(String(historyWO?.id||"")===String(wo.id)) closeHistoryWO();
                      }
                    }} style={{border:`1px solid ${T.red}`,background:"transparent",color:T.red,borderRadius:7,padding:"5px 8px",cursor:"pointer",fontSize:12,fontWeight:700}}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
    );
    const rs     = rowStyle(eq.status);
    const isOOS  = eq.status==="Out of Service / Deadline";
    const isDef  = eq.status==="Operational with Deficiencies";
    const editing = modal==="editing";

    return (
      <div>
        {historicalImportOpen && (
          <Modal title="Add Historical Work Order" onClose={()=>setHistoricalImportOpen(false)}>
            <div className="mf-mobile-form" style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:12}}>
              <Field label="Title / Service"><input style={inp} value={historicalImport.title} onChange={e=>setHistoricalImport(f=>({...f,title:e.target.value}))} placeholder="Example: Hydraulic hose replacement" /></Field>
              <Field label="Work Order Type"><select style={inp} value={historicalImport.woType} onChange={e=>setHistoricalImport(f=>({...f,woType:e.target.value}))}><option>Repair</option><option>Service</option><option>Inspection</option></select></Field>
              <Field label="Date Created / Opened"><input style={inp} type="date" value={historicalImport.created} onChange={e=>setHistoricalImport(f=>({...f,created:e.target.value}))}/></Field>
              <Field label="Date Completed / Closed"><input style={inp} type="date" value={historicalImport.completed} onChange={e=>setHistoricalImport(f=>({...f,completed:e.target.value}))}/></Field>
              <div style={{gridColumn:"1 / -1"}}><Field label="Fault / Complaint"><textarea style={{...inp,minHeight:78}} value={historicalImport.fault} onChange={e=>setHistoricalImport(f=>({...f,fault:e.target.value}))} placeholder="What was reported wrong?" /></Field></div>
              <Field label="Mechanic / Vendor"><input style={inp} value={historicalImport.tech} onChange={e=>setHistoricalImport(f=>({...f,tech:e.target.value}))}/></Field>
              <Field label="Labor Hours"><input style={inp} type="number" step="0.01" value={historicalImport.laborHours} onChange={e=>setHistoricalImport(f=>({...f,laborHours:e.target.value}))}/></Field>
              <Field label="Labor Cost"><input style={inp} type="number" step="0.01" value={historicalImport.laborCost} onChange={e=>setHistoricalImport(f=>({...f,laborCost:e.target.value}))}/></Field>
              <div style={{gridColumn:"1 / -1"}}><Field label="Work Performed / Corrective Action"><textarea style={{...inp,minHeight:100}} value={historicalImport.notes} onChange={e=>setHistoricalImport(f=>({...f,notes:e.target.value}))}/></Field></div>
              <div style={{gridColumn:"1 / -1",border:`1px solid ${T.border}`,borderRadius:12,padding:12}}>
                <div style={{fontWeight:800,marginBottom:8}}>Parts</div>
                {(historicalImport.partsUsed||[]).map((p,i)=><div key={i} className="mf-mobile-form" style={{display:"grid",gridTemplateColumns:"2fr 1.2fr .7fr 1fr auto",gap:7,marginBottom:7}}><input style={inp} placeholder="Part name" value={p.name||""} onChange={e=>updateHistoricalPart(i,{name:e.target.value})}/><input style={inp} placeholder="Part #" value={p.partNumber||""} onChange={e=>updateHistoricalPart(i,{partNumber:e.target.value})}/><input style={inp} type="number" step="0.01" placeholder="Qty" value={p.qty||""} onChange={e=>updateHistoricalPart(i,{qty:e.target.value})}/><input style={inp} type="number" step="0.01" placeholder="$ each" value={p.unitCost||""} onChange={e=>updateHistoricalPart(i,{unitCost:e.target.value})}/><Btn small variant="danger" onClick={()=>removeHistoricalPart(i)}>×</Btn></div>)}
                <Btn small variant="secondary" onClick={addHistoricalPart}>+ Add Part</Btn>
              </div>
              <div style={{gridColumn:"1 / -1",border:`2px dashed ${T.borderHi}`,borderRadius:14,padding:14}}>
                <div style={{fontWeight:900,marginBottom:5}}>Original Work Order Scan — required</div>
                <div style={{fontSize:12,color:T.muted,marginBottom:12}}>Use the camera to scan each page of the paper work order. Every captured page stays attached to this historical record for future viewing and printing.</div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(150px,1fr))",gap:10}}>
                  <Btn onClick={()=>historicalCameraRef.current?.click()}>📷 Scan Work Order</Btn>
                  <Btn variant="secondary" onClick={()=>historicalFileRef.current?.click()}>📎 Upload Existing Scan</Btn>
                </div>
                <input ref={historicalCameraRef} type="file" accept="image/*" capture="environment" style={{display:"none"}} onChange={e=>{loadHistoricalDocuments(e.target.files);e.target.value="";}}/>
                <input ref={historicalFileRef} type="file" accept="image/*,application/pdf" multiple style={{display:"none"}} onChange={e=>{loadHistoricalDocuments(e.target.files);e.target.value="";}}/>
                {(historicalImport.originalDocuments || (historicalImport.originalDocument?[historicalImport.originalDocument]:[])).length>0 && <div style={{marginTop:12,display:"grid",gap:8}}>
                  <div style={{fontWeight:800}}>Saved scan pages ({(historicalImport.originalDocuments || [historicalImport.originalDocument]).length})</div>
                  {(historicalImport.originalDocuments || [historicalImport.originalDocument]).filter(Boolean).map((doc,i)=><div key={doc.id||i} style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:8,padding:9,border:`1px solid ${T.border}`,borderRadius:9}}><span style={{fontSize:12,fontWeight:700,overflow:"hidden",textOverflow:"ellipsis"}}>Page {i+1}: {doc.name}</span><Btn small variant="danger" onClick={()=>removeHistoricalDocument(doc.id)}>Remove</Btn></div>)}
                  <Btn small variant="secondary" onClick={()=>historicalCameraRef.current?.click()}>+ Scan Another Page</Btn>
                </div>}
              </div>
              <div style={{gridColumn:"1 / -1",border:`1px solid ${T.borderHi}`,padding:12,background:T.accentLt}}>
                <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"center",flexWrap:"wrap"}}><div><div style={{fontWeight:900}}>AI Work Order Reader</div><div style={{fontSize:12,color:T.subtext,marginTop:3}}>Reads the scanned pages and prefills only information it can find. Missing information stays for you to enter.</div></div><Btn onClick={analyzeHistoricalWorkOrder} disabled={historicalAiBusy}>{historicalAiBusy?"Analyzing…":"✨ Analyze Scanned Work Order"}</Btn></div>
                {historicalAiError && <div style={{marginTop:10,padding:9,border:"1px solid #991b1b",background:T.redLt,color:T.red,fontSize:12,fontWeight:700}}>{historicalAiError}</div>}
                {historicalImport.aiReview && <div style={{marginTop:10,fontSize:12}}><b>AI review complete.</b> {historicalImport.aiReview.missing?.length?<>Still needs your input: <b>{historicalImport.aiReview.missing.join(", ")}</b>.</>:<>No basic fields were flagged as missing. Please verify the values before saving.</>}</div>}
              </div>
              <div style={{gridColumn:"1 / -1",padding:10,border:`1px solid ${T.borderHi}`,background:T.amberLt,color:T.text,fontSize:12}}><b>Review before saving:</b> AI can misread handwriting, dates, quantities, and prices. Confirm the digital fields against the photographed original. MaintForge will not invent a missing created or completed date; you must enter/confirm those before the historical work order can be saved.</div>
              <div style={{gridColumn:"1 / -1",display:"flex",justifyContent:"flex-end",gap:8,flexWrap:"wrap"}}><Btn variant="secondary" onClick={()=>setHistoricalImportOpen(false)}>Cancel</Btn><Btn onClick={()=>saveHistoricalWorkOrder(eq.id)}>Save Historical Work Order</Btn></div>
            </div>
          </Modal>
        )}
      {historyWO && (
          <Modal title={`${historyEdit ? "Edit" : "View"} Work Order ${historyWO.id || ""}`} onClose={closeHistoryWO}>
            {!historyEdit ? (
              <div style={{ fontFamily:T.sans, color:T.text }}>
                <div style={{ display:"flex", justifyContent:"space-between", gap:8, marginBottom:14, alignItems:"flex-start" }}>
                  <div>
                    <div style={{ fontFamily:T.mono, fontSize:12, color:T.muted }}>{historyWO.woType || historyWO.type || "Work Order"}</div>
                    <div style={{ fontSize:18, fontWeight:800 }}>{historyWO.id || "Work Order"}</div>
                  </div>
                  <div style={{ display:"flex", gap:8 }}>
                    <Btn small variant="secondary" onClick={()=>printHistoryWO(historyWO)}>Print / PDF</Btn>
                    {(historyWO.originalDocuments?.length || historyWO.originalDocument?.dataUrl) && <Btn small variant="secondary" onClick={()=>openOriginalHistoricalDocument(historyWO)}>Original Scan</Btn>}
                    <Btn small onClick={()=>setHistoryEdit(true)}>✏ Edit</Btn>
                  </div>
                </div>
                <div style={{ border:`2px solid ${T.text}`, borderRadius:8, overflow:"hidden", background:T.card }}>
                  <div style={{ background:T.text, color:"#fff", padding:"10px 14px", display:"flex", justifyContent:"space-between", gap:12, alignItems:"center" }}>
                    <div>
                      <div style={{ fontSize:17, fontWeight:900, textTransform:"uppercase", letterSpacing:.4 }}>{historyWO.woType || historyWO.type || "Work Order"}</div>
                      <div style={{ fontFamily:T.mono, fontSize:12, opacity:.9 }}>{historyWO.id}</div>
                    </div>
                    <div style={{ textAlign:"right", fontSize:12 }}>
                      <div><b>Status:</b> {historyWO.status || "—"}</div>
                      <div><b>Completed:</b> {historyWO.completed || historyWO.closedDate || "—"}</div>
                    </div>
                  </div>
                  <div style={{ padding:14 }}>
                    <div style={{ display:"grid", gridTemplateColumns:"repeat(3, 1fr)", gap:10, marginBottom:14 }}>
                      {[
                        ["Created", historyWO.created],
                        ["Due", historyWO.due],
                        ["Usage", historyUsage(historyWO)],
                        ["Cost", moneyFmt(historyCost(historyWO))],
                        ["Equipment", eq?.name || historyWO.equipment],
                        ["Type", historyWO.woType || historyWO.type],
                        ...Object.entries(maintenanceModel(state).fields(historyWO)),
                      ].map(([k,v])=>(
                        <div key={k} style={{ border:`1px solid ${T.border}`, borderRadius:6, padding:"8px 10px" }}>
                          <div style={{ fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{k}</div>
                          <div style={{ marginTop:3, fontSize:13, color:T.text }}>{v || "—"}</div>
                        </div>
                      ))}
                    </div>
                    <div style={{ marginBottom:12 }}>
                      <div style={{ fontSize:11, fontWeight:900, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:5 }}>Description</div>
                      <div style={{ whiteSpace:"pre-wrap", border:`1px solid ${T.border}`, borderRadius:6, padding:10, minHeight:42 }}>{historyWO.description || historyWO.faultDescription || historyWO.problem || historyLabel(historyWO, "—")}</div>
                    </div>
                    <div style={{ marginBottom:12 }}>
                      <div style={{ fontSize:11, fontWeight:900, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:5 }}>Work Performed / Mechanic Notes</div>
                      <div style={{ whiteSpace:"pre-wrap", border:`1px solid ${T.border}`, borderRadius:6, padding:10, minHeight:42 }}>{historyWO.mechanicNotes || historyWO.workPerformed || historyWO.correctiveAction || "—"}</div>
                    </div>
                    {(historyWO.partsUsed||[]).length>0 && (
                      <div style={{ marginBottom:12 }}>
                        <div style={{ fontSize:11, fontWeight:900, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:5 }}>Parts</div>
                        {(historyWO.partsUsed||[]).map((p,i)=><div key={i} style={{ fontSize:13, padding:"4px 0", borderBottom:`1px solid ${T.border}` }}>{p.name || p.partName || "Part"} · Qty {p.qty || 1} {p.unit || "ea"} · {moneyFmt(p.unitCost)}</div>)}
                      </div>
                    )}
                    {getInspectionRowsForWO(historyWO).length>0 && (
                      <div>
                        <div style={{ fontSize:11, fontWeight:900, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:5 }}>Inspection Checklist</div>
                        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13 }}>
                          <thead><tr style={{ background:T.grayLt }}><th style={{ textAlign:"left", padding:8, border:`1px solid ${T.border}` }}>Step</th><th style={{ textAlign:"left", padding:8, border:`1px solid ${T.border}`, width:110 }}>Result</th><th style={{ textAlign:"left", padding:8, border:`1px solid ${T.border}` }}>Comment</th></tr></thead>
                          <tbody>{getInspectionRowsForWO(historyWO).map((s,i)=><tr key={s.id||i}><td style={{ padding:8, border:`1px solid ${T.border}` }}>{i+1}. {s.step}</td><td style={{ padding:8, border:`1px solid ${T.border}`, fontWeight:800, color:s.result==="Pass"?T.green:s.result==="Fail"?T.red:T.muted }}>{s.result || "—"}</td><td style={{ padding:8, border:`1px solid ${T.border}` }}>{s.comment || "—"}</td></tr>)}</tbody>
                        </table>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            ) : (
              <div style={{ fontFamily:T.sans, display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
                <Field label="Work Order Type" half>
                  <select style={inp} value={historyWO.woType || historyWO.type || "Repair"} onChange={e=>setHistoryWOField("woType", e.target.value)}>
                    {["Repair","Service","Inspection"].map(t=><option key={t} value={t}>{t}</option>)}
                  </select>
                </Field>
                <Field label="Status" half>
                  <select
                    style={inp}
                    value={maintenanceModel(state).stage(historyWO)}
                    onChange={e=>setHistoryWO(w=>{
                      const nextStatus = e.target.value;
                      const completedDate = w.completed || w.completedDate || w.dateCompleted || w.closedDate || w.closedAt || w.completedAt || (nextStatus === "Completed" ? today() : "");
                      return {...w,status:nextStatus,...(nextStatus === "Completed" ? { completed:completedDate, completedDate:completedDate } : {})};
                    })}
                  >
                    {!WORK_ORDER_STATUS_OPTIONS.includes(maintenanceModel(state).stage(historyWO))&&<option value={maintenanceModel(state).stage(historyWO)}>{maintenanceModel(state).label(historyWO)}</option>}{WORK_ORDER_STATUS_OPTIONS.map(s=><option key={s} value={s}>{s==="Completed"?"Closed":s}</option>)}
                  </select>
                </Field>
                <Field label="Equipment Status" half>
                  <select style={inp} value={historyWO.equipmentStatus||"Fully Operational"} onChange={e=>setHistoryWO(w=>({...w,equipmentStatus:e.target.value,conditionChangeRequested:true}))}>
                    {["Fully Operational","Operational with Deficiencies","Out of Service / Deadline"].map(s=><option key={s} value={s}>{s}</option>)}
                  </select>
                </Field>
                <Field label="Awaiting Parts (optional)" half><input style={inp} value={historyWO.waitingParts||""} onChange={e=>setHistoryWOField("waitingParts",e.target.value)}/></Field>
                <Field label="Parts ETA (optional)" half><input style={inp} type="date" value={historyWO.partsETA||""} onChange={e=>setHistoryWOField("partsETA",e.target.value)}/></Field>
                <Field label="Estimated Completion (optional)" half><input style={inp} type="date" value={historyWO.estimatedCompletion||""} onChange={e=>setHistoryWOField("estimatedCompletion",e.target.value)}/></Field>
                <Field label="Latest Status Note (optional)" half><input style={inp} value={historyWO.statusNote||""} onChange={e=>setHistoryWOField("statusNote",e.target.value)}/></Field>
                <Field label="Priority" half>
                  <select style={inp} value={historyWO.priority||"Medium"} onChange={e=>setHistoryWOField("priority", e.target.value)}>
                    {["High","Medium","Low"].map(p=><option key={p} value={p}>{p}</option>)}
                  </select>
                </Field>
                <Field label="Date Created" half>
                  <input style={inp} type="date" value={String(historyWO.created || historyWO.date || today()).slice(0,10)} onChange={e=>setHistoryWOField("created", e.target.value)} />
                </Field>
                <Field label="Due Date" half>
                  <input style={inp} type="date" value={historyWO.due ? String(historyWO.due).slice(0,10) : ""} onChange={e=>setHistoryWOField("due", e.target.value)} />
                </Field>
                <Field label="Completed Date" half>
                  <input
                    style={inp}
                    type="date"
                    value={String(historyWO.completed || historyWO.completedDate || historyWO.dateCompleted || historyWO.closedDate || historyWO.completedAt || (historyWO.status === "Completed" ? today() : "")).slice(0,10)}
                    onChange={e=>setHistoryWO(w=>({...w,completed:e.target.value,completedDate:e.target.value}))}
                  />
                </Field>
                <Field label="Mechanic" half>
                  <input style={inp} value={historyWO.tech||""} onChange={e=>setHistoryWOField("tech", e.target.value)} placeholder="Mechanic name" />
                </Field>

                <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.card }}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.subtext, marginBottom:6 }}>Description</label>
                  <textarea style={{...inp,minHeight:80}} value={historyWO.faultDescription || historyWO.description || ""} onChange={e=>setHistoryWO(w=>({...w,description:e.target.value,faultDescription:e.target.value}))} />
                </div>
                <Field label="Work Description / Work Performed">
                  <textarea style={{...inp,minHeight:90}} value={historyWO.description || historyWO.workPerformed || ""} onChange={e=>setHistoryWO(w=>({...w,description:e.target.value,workPerformed:e.target.value}))} />
                </Field>
                <Field label="Mechanic Notes">
                  <textarea style={{...inp,minHeight:90}} value={historyWO.mechanicNotes || ""} onChange={e=>setHistoryWOField("mechanicNotes", e.target.value)} />
                </Field>

                <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
                  <div style={{ display:"flex", alignItems:"center", justifyContent:"space-between", gap:10, marginBottom:8 }}>
                    <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text }}>Current Usage at Work Order</div>
                    <label style={{ display:"flex", alignItems:"center", gap:6, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.subtext, cursor:"pointer" }}>
                      <input type="checkbox" checked={!!historyWO.usageNA} onChange={e=>setHistoryWO(w=>({...w,usageNA:e.target.checked,usageHours:e.target.checked?"":w.usageHours,usageMileage:e.target.checked?"":w.usageMileage}))} /> N/A
                    </label>
                  </div>
                  <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:10, opacity:historyWO.usageNA ? .65 : 1 }}>
                    <div>
                      <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, marginBottom:4 }}>Current Hours</label>
                      <input style={inp} disabled={!!historyWO.usageNA} type="number" step="0.1" value={historyWO.usageHours??""} onChange={e=>setHistoryWOField("usageHours", e.target.value)} />
                    </div>
                    <div>
                      <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, marginBottom:4 }}>Current Mileage</label>
                      <input style={inp} disabled={!!historyWO.usageNA} type="number" step="1" value={historyWO.usageMileage??""} onChange={e=>setHistoryWOField("usageMileage", e.target.value)} />
                    </div>
                  </div>
                </div>

                <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:8 }}>Parts</label>
                  {(historyWO.partsUsed||[]).map((p,idx)=>(
                    <div key={idx} style={{ display:"grid", gridTemplateColumns:"1fr 70px 90px 110px 110px auto", gap:8, marginBottom:8, alignItems:"center" }}>
                      <input style={inp} placeholder="Part name" value={p.name||p.partName||""} onChange={e=>setHistoryPart(idx,{name:e.target.value})} />
                      <input style={{...inp,textAlign:"center"}} type="number" min="0" step="0.01" placeholder="Qty" value={p.qty||""} onChange={e=>setHistoryPart(idx,{qty:e.target.value})} />
                      <select style={inp} value={p.unit||"ea"} onChange={e=>setHistoryPart(idx,{unit:e.target.value})}>{getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}</select>
                      <input style={inp} {...decimalInputAttrs({ placeholder:"Unit $ (0.0000)" })} value={p.unitCost ?? ""} onChange={e=>setHistoryPart(idx,{unitCost:sanitizeDecimalInput(e.target.value)})} />
                      <div style={{ fontFamily:T.mono, fontSize:12, fontWeight:700, color:T.text, textAlign:"right" }}>{moneyFmt(lineItemTotal(p))}</div>
                      <button onClick={()=>removeHistoryPart(idx)} style={{ padding:"6px 10px", border:`1px solid ${T.red}`, borderRadius:6, background:"none", color:T.red, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>X</button>
                    </div>
                  ))}
                  <button onClick={()=>setHistoryWO(w=>({...w,partsUsed:[...(w.partsUsed||[]),{name:"",qty:1,unit:"ea",unitCost:""}]}))} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"7px 16px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600, width:"100%" }}>+ Add Part</button>
                </div>

                <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.grayLt }}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:8 }}>Outside Services</label>
                  {(historyWO.outsideServices||[]).map((svc,idx)=>(
                    <div key={idx} style={{ display:"grid", gridTemplateColumns:"1fr 80px 120px 120px auto", gap:8, marginBottom:8, alignItems:"center" }}>
                      <input style={inp} placeholder="Service description" value={svc.description||svc.name||""} onChange={e=>setHistoryOutsideService(idx,{description:e.target.value})} />
                      <input style={{...inp,textAlign:"center"}} type="number" min="0" step="0.01" placeholder="Qty" value={svc.qty||""} onChange={e=>setHistoryOutsideService(idx,{qty:e.target.value})} />
                      <input style={inp} {...decimalInputAttrs({ placeholder:"Unit Cost (0.0000)" })} value={svc.unitCost ?? svc.cost ?? ""} onChange={e=>setHistoryOutsideService(idx,{unitCost:sanitizeDecimalInput(e.target.value)})} />
                      <div style={{ fontFamily:T.mono, fontSize:12, fontWeight:700, color:T.text, textAlign:"right" }}>{moneyFmt(lineItemTotal(svc))}</div>
                      <button onClick={()=>removeHistoryOutsideService(idx)} style={{ padding:"6px 10px", border:`1px solid ${T.red}`, borderRadius:6, background:"none", color:T.red, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>X</button>
                    </div>
                  ))}
                  <button onClick={()=>setHistoryWO(w=>({...w,outsideServices:[...(w.outsideServices||[]),{description:"",qty:1,unitCost:""}]}))} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"7px 16px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600, width:"100%" }}>+ Add Outside Service</button>
                </div>

                <Field label="Labor Hours" half>
                  <input style={inp} type="number" step="0.1" value={historyWO.laborHours||""} onChange={e=>setHistoryWOField("laborHours", e.target.value)} />
                </Field>
                <Field label="Labor Cost ($)" half>
                  <input style={inp} {...decimalInputAttrs({ placeholder:"0.0000" })} value={historyWO.laborCost ?? ""} onChange={e=>setHistoryWOField("laborCost", sanitizeDecimalInput(e.target.value))} />
                </Field>

                {getInspectionRowsForWO(historyWO).length>0 && (
                  <div style={{ gridColumn:"span 2", marginBottom:14, border:`1px solid ${T.border}`, borderRadius:8, padding:12, background:T.card }}>
                    <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.5, marginBottom:8 }}>Inspection Checklist Results</div>
                    {getInspectionRowsForWO(historyWO).map((r,i)=>(
                      <div key={r.id||i} style={{ display:"grid", gridTemplateColumns:"minmax(220px,1fr) 90px 90px minmax(180px,.8fr)", gap:8, alignItems:"center", padding:8, border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt, marginBottom:8 }}>
                        <div style={{ fontFamily:T.sans, fontSize:13 }}><b>{i+1}.</b> {r.step}</div>
                        <button type="button" onClick={()=>{ const rows=getInspectionRowsForWO(historyWO); rows[i]={...rows[i],result:"Pass"}; setHistoryWOField("inspectionStepResults", rows); }} style={{...inp, padding:"7px 10px", background:r.result==="Pass"?"#dcfce7":"#fff", borderColor:r.result==="Pass"?"#16a34a":T.border, fontWeight:700}}>Pass</button>
                        <button type="button" onClick={()=>{ const rows=getInspectionRowsForWO(historyWO); rows[i]={...rows[i],result:"Fail"}; setHistoryWOField("inspectionStepResults", rows); }} style={{...inp, padding:"7px 10px", background:r.result==="Fail"?"#fee2e2":"#fff", borderColor:r.result==="Fail"?"#dc2626":T.border, fontWeight:700}}>Fail</button>
                        <input style={inp} value={r.comment||""} onChange={e=>{ const rows=getInspectionRowsForWO(historyWO); rows[i]={...rows[i],comment:e.target.value}; setHistoryWOField("inspectionStepResults", rows); }} placeholder="Comment" />
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ gridColumn:"span 2", display:"flex", justifyContent:"flex-end", gap:8 }}>
                  <Btn variant="secondary" onClick={()=>setHistoryEdit(false)}>Cancel</Btn>
                  <Btn onClick={saveHistoryWO}>Save Work Order</Btn>
                </div>
              </div>
            )}
          </Modal>
        )}
        {/* Back button */}
        <button onClick={()=>{ setDetail(null); setModal(null); }} style={{ background:"none", border:"none", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:13, fontWeight:500, marginBottom:16, padding:0, display:"flex", alignItems:"center", gap:4 }}>
          ← Back to Equipment List
        </button>

        {/* -- EDIT MODE — fields open inline -- */}
        {editing ? (
          <Card style={{ borderLeft:rs.leftBorder, minHeight:"calc(100vh - 180px)", overflowX:"auto" }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:20, flexWrap:"wrap", gap:8 }}>
              <div>
                <h3 style={{ margin:0, fontFamily:T.sans, fontSize:18, fontWeight:700, color:T.text }}>Editing: {eq.name}</h3>
                <p style={{ margin:"3px 0 0", fontFamily:T.mono, fontSize:11, color:T.muted }}>{eq.id}</p>
              </div>
              <div style={{ display:"flex", gap:8 }}>
                <Btn variant="secondary" small onClick={()=>setModal(null)}>Cancel</Btn>
                <Btn small onClick={save}>Save Changes</Btn>
              </div>
            </div>
            { renderEqForm() }
            <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8, paddingTop:16, borderTop:`1px solid ${T.border}` }}>
              <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
              <Btn onClick={save}>Save Changes</Btn>
            </div>
          </Card>
        ) : (

        /* -- VIEW MODE -- */
        <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>

          {/* Header card */}
          <Card style={{ gridColumn:"span 2", borderLeft:rs.leftBorder }}>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", flexWrap:"wrap", gap:12 }}>
              <div>
                <div style={{ display:"flex", gap:8, alignItems:"center", marginBottom:6, flexWrap:"wrap" }}>
                  <span style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{eq.id}</span>
                  {eq.eilNumber && <span style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>· EIL: {eq.eilNumber}</span>}
                </div>
                <h2 style={{ margin:0, fontFamily:T.sans, fontSize:22, fontWeight:700, color:T.text }}>{eq.name}</h2>
                <p style={{ margin:"4px 0 0", fontFamily:T.sans, fontSize:14, color:T.subtext }}>{eq.year} {eq.make} {eq.model} · Serial: {eq.serial}</p>
              </div>
              <div className="mf-equipment-detail-actions" style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
                <Btn small onClick={()=>{setHistoricalImport(blankHistoricalImport());setHistoricalImportOpen(true);}}>📷 + Historical Work Order</Btn>
                <Btn small variant="secondary" onClick={()=>printEquipmentSummary(eq)}>🖨 Print Summary</Btn>
                <Btn small onClick={()=>openEdit(eq)}>✏ Edit</Btn>
                <Btn small variant="danger" onClick={()=>del(eq.id)}>Delete</Btn>
              </div>
            </div>

          </Card>

          {/* Details */}
          <Card>
            <h4 style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Equipment Details</h4>
            <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"12px 20px" }}>
              {[["Category",eq.category||eq.type],["Last Service",eq.pmBaselineDate],["Usage at Last Service",eq.pmBaselineUsage],["Serial Number",eq.serial],["EIL #",eq.eilNumber],["Year",eq.year],["Make",eq.make],["Model",eq.model],["Acquisition Date",eq.acquisitionDate],["Purchase Price",eq.acquisitionCost?moneyFmt(eq.acquisitionCost):"—"],["Warranty Start",eq.warrantyStart],["Warranty End",eq.warrantyEnd]].map(([k,v])=>(
                <div key={k}>
                  <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{k}</div>
                  <div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:3 }}>{v||"—"}</div>
                </div>
              ))}
            </div>
            {eq.notes && (
              <div style={{ marginTop:14, paddingTop:12, borderTop:`1px solid ${T.border}` }}>
                <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:5 }}>Notes</div>
                <div style={{ fontFamily:T.sans, fontSize:13, color:T.subtext }}>{eq.notes}</div>
              </div>
            )}
          </Card>

          {/* Equipment Summary / Cost of Ownership */}
          <Card>
            <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:8, marginBottom:12, flexWrap:"wrap" }}>
              <h4 style={{ margin:0, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Cost of Ownership</h4>
              <div style={{display:"flex",gap:5,flexWrap:"wrap"}}>{[["fy","Fiscal Year"],["life","Lifetime"],["custom","Custom"]].map(([v,l])=><Btn key={v} small variant={costView===v?"primary":"secondary"} onClick={()=>setCostView(v)}>{l}</Btn>)}</div>
            </div>
            {costView==="custom"&&<div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginBottom:12}}><Field label="From"><input style={inp} type="date" value={costCustom.from} onChange={e=>setCostCustom(x=>({...x,from:e.target.value}))}/></Field><Field label="To"><input style={inp} type="date" value={costCustom.to} onChange={e=>setCostCustom(x=>({...x,to:e.target.value}))}/></Field></div>}
            {(()=>{
              const eqWos=(state.workOrders||[]).filter(w=>String(workOrderEquipmentId(w)||w.equipment||"")===String(eq.id||""));
              const fyStart=fiscalYearStartDate();
              const inRange=w=>{const d=dateValue(workOrderDate(w)); if(!d)return costView==="life"; if(costView==="life")return true; if(costView==="fy")return d>=fyStart; const from=costCustom.from?dateValue(costCustom.from):null,to=costCustom.to?dateValue(costCustom.to):null; return (!from||d>=from)&&(!to||d<=to);};
              const rows=eqWos.filter(inRange);
              const partsCost=rows.reduce((n,w)=>n+(+w.partsCost||0),0);
              const outsideCost=rows.reduce((n,w)=>n+(Array.isArray(w.outsideServices)?w.outsideServices.reduce((s,x)=>s+(+x.cost||+x.amount||0),0):(+w.outsideCost||0)),0);
              const otherCost=rows.reduce((n,w)=>n+(+w.otherCost||0),0);
              const total=partsCost+outsideCost+otherCost;
              return <div>
                <div style={{fontSize:28,fontWeight:900,color:T.accent,marginBottom:4}}>{moneyFmt(total)}</div><div style={{fontSize:11,color:T.muted,marginBottom:12}}>Tracked ownership cost for the selected period. Labor and fuel are excluded.</div>
                <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}>
                  {[["Parts Cost",moneyFmt(partsCost)],["Outside Services",moneyFmt(outsideCost)],["Other Cost",moneyFmt(otherCost)],["Work Orders",rows.length]].map(([k,v])=><div key={k} style={{background:T.grayLt,borderRadius:7,padding:"11px 12px",border:`1px solid ${T.border}`}}><div style={{fontSize:18,fontWeight:800}}>{v}</div><div style={{fontSize:11,color:T.muted,marginTop:3}}>{k}</div></div>)}
                </div>
              </div>;
            })()}
          </Card>

          {/* Work Order History */}
          <Card style={{ gridColumn:"span 2" }}>
            <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",gap:10,flexWrap:"wrap",marginBottom:14}}>
              <div><h4 style={{ margin:0, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Work Order History</h4><p style={{ margin:"5px 0 0", fontFamily:T.sans, fontSize:13, color:T.subtext }}>Closed work orders are archived below by type for this equipment.</p></div>
              <Btn small onClick={()=>{setHistoricalImport(blankHistoricalImport());setHistoricalImportOpen(true);}}>📷 Add Historical Work Order</Btn>
            </div>

            <div style={{ marginBottom:18 }}>
              <h5 style={{ margin:"0 0 10px", fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.4 }}>Service History / Preventative Maintenance</h5>
              {renderHistoryTable(serviceHistory, "No closed service or preventative maintenance work orders for this equipment yet.", "Service Work Order")}
            </div>

            <div style={{ marginBottom:18 }}>
              <h5 style={{ margin:"0 0 10px", fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.4 }}>Repair History</h5>
              {renderHistoryTable(repairHistory, "No closed repair work orders for this equipment yet.", "Repair Work Order")}
            </div>

            <div>
              <h5 style={{ margin:"0 0 10px", fontFamily:T.sans, fontSize:12, fontWeight:800, color:T.text, textTransform:"uppercase", letterSpacing:.4 }}>Inspection History</h5>
              {renderHistoryTable(inspectionHistory, "No closed inspection work orders for this equipment yet.", "Inspection Work Order")}
            </div>
          </Card>

          {/* Attachments / Implements */}
          <AttachmentsCard eq={eq} state={state} dispatch={dispatch} />

          {/* Documents Folder */}
          <Card style={{ marginTop:16 }}>
            <h4 style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>📁 Documents Folder ({(eq.documents||[]).length})</h4>
            <DocUploader
              label=""
              category="General"
              documents={eq.documents||[]}
              onChange={docs=>dispatch({type:"UPDATE_EQ",payload:{...eq,documents:docs}})}
            />
          </Card>

        </div>
        )}
      </div>
    );
  }

  /* -- List view -- */
  return (
    <div>
      <Card className="mf-equipment-toolbar" style={{ marginBottom:16 }}>
        <div className="mf-equipment-primary-actions" style={{ display:"flex", gap:10, marginBottom:14, flexWrap:"wrap" }}>
          <input style={{ ...inp, flex:1, minWidth:200 }} placeholder="Search by equipment #, nomenclature, make, model, serial, EIL #, facility, area…" value={search} onChange={e=>setSearch(e.target.value)} />
          <Btn variant="secondary" onClick={()=>{
            const allEquipment = state.equipment || [];
            const esc = htmlEscape;
            const faultInfo = (e) => equipmentFaultInfo(state, e);
            const statusRank = s => s==="Out of Service / Deadline" ? 0 : s==="Operational with Deficiencies" ? 1 : s==="Fully Operational" ? 2 : 3;
            const reportEqs = [...allEquipment].sort((a,b)=>statusRank(a.status)-statusRank(b.status) || String(a.id||"").localeCompare(String(b.id||"")));
            const exportRows = reportEqs.map(e=>{ const f=faultInfo(e); return {Status:e.status||"Fully Operational", "Equipment #":e.id||"", Nomenclature:e.name||e.nomenclature||"", Location:e.location||"", Area:e.area||"", "Make/Model":`${e.make||""} ${e.model||""}`.trim(), "Serial #":e.serial||"", "EIL #":e.eilNumber||"", "Fault Date":f.faultDate||"", "Fault / Deficiency Description":f.description||"", "Open Work Orders":f.openWOs||""}; });
            const win = window.open("","_blank");
            const rowHtml = (e) => {
              const f = faultInfo(e);
              return `<tr><td><b>${esc(e.id||"—")}</b></td><td><b>${esc(e.name||e.nomenclature||"—")}</b><br><small>${esc(e.location||"")}</small></td><td>${esc(e.status||"Fully Operational")}</td><td>${esc(e.make||"")} ${esc(e.model||"")}</td><td>${esc(e.serial||"—")}</td><td>${esc(e.eilNumber||"—")}</td><td>${esc(f.faultDate||"—")}</td><td>${esc(f.description||"—")}${f.openWOs?`<br><small>WO: ${esc(f.openWOs)}</small>`:""}</td></tr>`;
            };
            const section = (title, rows, cls) => {
              if(!rows.length) return "";
              return `<div class="section"><h2 class="${cls}">${esc(title)} (${rows.length})</h2><table><tr><th>Equip #</th><th>Nomenclature / Location</th><th>Status</th><th>Make/Model</th><th>Serial #</th><th>EIL #</th><th>Fault Date</th><th>Fault / Deficiency / Open WO Description</th></tr>${rows.map(rowHtml).join("")}</table></div>`;
            };
            const oos = reportEqs.filter(e=>e.status==="Out of Service / Deadline");
            const def = reportEqs.filter(e=>e.status==="Operational with Deficiencies");
            const full = reportEqs.filter(e=>(e.status||"Fully Operational")==="Fully Operational");
            const other = reportEqs.filter(e=>!["Out of Service / Deadline","Operational with Deficiencies","Fully Operational",""] .includes(e.status||""));
            win.document.write(`<html><head><title>Equipment Status Report</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111;background:#fff}h1{font-size:22px;margin:0 0 4px}p{font-size:12px;color:#666;margin:0 0 18px}.summary{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:16px 0 22px}.box{border:1px solid #e5e7eb;border-radius:12px;padding:12px;background:#f9fafb}.num{font-size:24px;font-weight:800}.label{font-size:11px;color:#667085;text-transform:uppercase;letter-spacing:.4px}.section{margin-bottom:26px}h2{font-size:14px;margin:0 0 8px;padding:8px 10px;border-radius:8px}.red{background:#fee2e2;color:#7f1d1d}.yellow{background:#fef3c7;color:#92400e}.green{background:#dcfce7;color:#14532d}.blue{background:#dbeafe;color:#1e3a8a}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#f3f4f6;padding:8px 10px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.4px}td{padding:8px 10px;border-bottom:1px solid #e5e7eb;vertical-align:top}small{color:#667085}@media print{button{display:none}.summary{break-inside:avoid}.section{break-inside:auto}}</style></head><body>`);
            win.document.write(`<h1>Equipment Status Report</h1><p>Generated: ${new Date().toLocaleDateString()} — MaintForge</p>`);
            win.document.write(`<div class="summary"><div class="box"><div class="num">${allEquipment.length}</div><div class="label">Total Equipment</div></div><div class="box"><div class="num" style="color:#7f1d1d">${oos.length}</div><div class="label">Out of Service / Deadline</div></div><div class="box"><div class="num" style="color:#92400e">${def.length}</div><div class="label">Operational w/ Deficiencies</div></div><div class="box"><div class="num" style="color:#14532d">${full.length}</div><div class="label">Fully Operational</div></div></div>`);
            win.document.write(section("🚨 Out of Service / Deadline", oos, "red"));
            win.document.write(section("⚠️ Operational with Deficiencies", def, "yellow"));
            win.document.write(section("✅ Fully Operational", full, "green"));
            win.document.write(section("ℹ️ Other Status", other, "blue"));
            if(!reportEqs.length) win.document.write(`<p>No equipment found.</p>`);
            win.document.write(reportButtonsHtml(exportRows)+`</body></html>`);
            win.document.close();
          }}>🖨 Equipment Status Report</Btn>
          <Btn style={{}} variant={attachmentsOnly?"primary":"secondary"} onClick={()=>{ setAttachmentsOnly(v=>!v); setAttachDetail(null); }}>🚜 {attachmentsOnly?"All Equipment":"Attachments / Implements"}</Btn>
          <Btn style={{ width:"auto" }} onClick={openAdd}>+ Add New Equipment</Btn>
          <button className="mf-mobile-filter-button" onClick={()=>setMobileFiltersOpen(v=>!v)} style={{ display:"none" }}>☰ Filters{(typeF!=="All"||locationF!=="All") ? " •" : ""}</button>
        </div>
        <div className={`mf-equipment-filters ${mobileFiltersOpen ? "is-open" : ""}`} style={{ display:"flex", gap:16, flexWrap:"wrap", alignItems:"flex-end" }}>
          <span style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.muted, paddingBottom:6 }}>Filter by:</span>
          {[
            ["Category", categories,   typeF,     setTypeF,     180],
            ["Location",locations,    locationF, setLocationF, 160],
          ].map(([label, opts, val, set, width])=>(
            <div key={label} style={{ display:"flex", flexDirection:"column", gap:4 }}>
              <label style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{label}</label>
              <select style={{ ...sel, width }} value={val} onChange={e=>set(e.target.value)}>
                <option value="All">— Select —</option>
                {opts.map(o=><option key={o} value={o}>{o}</option>)}
              </select>
            </div>
          ))}
          <div style={{ display:"flex", flexDirection:"column", gap:4 }}>
            <label style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Sort</label>
            <select style={{ ...sel, width:210 }} value={equipSort} onChange={e=>setEquipSort(e.target.value)}>
              <option value="equipAsc">Equip # ascending</option>
              <option value="equipDesc">Equip # descending</option>
            </select>
          </div>
          {(typeF!=="All"||locationF!=="All") && (
            <button onClick={()=>{setTypeF("All");setLocationF("All");}} style={{ background:"none", border:"none", color:T.accent, fontFamily:T.sans, fontSize:12, fontWeight:600, cursor:"pointer", padding:"0 0 6px", alignSelf:"flex-end" }}>
              ✕ Clear filters
            </button>
          )}
        </div>
      </Card>

      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10, flexWrap:"wrap", gap:8 }}>
        <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>
          Showing <strong style={{ color:T.text }}>{attachmentsOnly?filteredAttachments.length:filtered.length}</strong> of <strong style={{ color:T.text }}>{attachmentsOnly?allEquipmentAttachments.length:state.equipment.length}</strong> {attachmentsOnly?"attachments":"equipment"}
        </div>

      </div>

      <div className="mf-mobile-summary-list">
        {(attachmentsOnly ? filteredAttachments.map(({eq,at})=>({ ...at, _parent:eq })) : filtered).map(eq=><button key={`mobile-eq-${eq._parent?`att-${eq.id}`:eq.id}`} className="mf-mobile-summary-card mf-mobile-equipment-card" onClick={()=>eq._parent?setAttachDetail({eq:eq._parent,at:eq}):setDetail(eq.id)}>
          <div className="mf-mobile-equipment-number">{eq.id || "—"}</div>
          <div className="mf-mobile-equipment-name">{eq.name || eq.nomenclature || "Unnamed equipment"}{eq._parent?` • on ${eq._parent.id}`:""}</div>
          <span className="mf-mobile-card-chevron">›</span>
        </button>)}
        {!(attachmentsOnly?filteredAttachments.length:filtered.length) && <div className="mf-mobile-empty">No {attachmentsOnly?"attachments":"equipment"} found.</div>}
      </div>

      <div className="mf-desktop-list" style={{ display:"flex", flexDirection:"column", gap:6 }}>
        {attachmentsOnly && filteredAttachments.map(({eq,at})=>(
          <div key={`attachment-only-${eq.id}-${at.id}`} onClick={()=>setAttachDetail({eq,at})} style={{ display:"grid", gridTemplateColumns:"110px minmax(180px,1fr) 150px 130px 130px 160px 110px 24px", alignItems:"center", gap:16, padding:"13px 18px", background:T.card, border:`1px solid ${T.border}`, borderRadius:8, boxShadow:T.shadow, cursor:"pointer", minWidth:900 }}>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Attach #</div><div style={{fontFamily:T.mono,fontSize:12,marginTop:3}}>{at.id||"—"}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Attachment / Implement</div><div style={{fontSize:14,fontWeight:700,marginTop:3}}>{at.name||"Unnamed"}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Parent Equipment</div><div style={{fontSize:12,fontWeight:700,marginTop:3}}>{eq.id} — {eq.name}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Make</div><div style={{fontSize:12,marginTop:3}}>{at.make||"—"}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Model</div><div style={{fontSize:12,marginTop:3}}>{at.model||"—"}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>Serial #</div><div style={{fontFamily:T.mono,fontSize:11,marginTop:3}}>{at.serial||"—"}</div></div>
            <div><div style={{fontSize:9,fontWeight:700,color:T.muted,textTransform:"uppercase"}}>EIL #</div><div style={{fontFamily:T.mono,fontSize:11,marginTop:3}}>{at.eilNumber||"—"}</div></div>
            <span style={{color:T.accent,fontSize:18}}>›</span>
          </div>
        ))}
        {!attachmentsOnly && filtered.map(eq=>{
          const rs    = rowStyle(eq.status);
          const isOOS = eq.status==="Out of Service / Deadline";
          const isDef = eq.status==="Operational with Deficiencies";
          const hasFault     = isOOS||isDef;
          const attachments  = eq.attachments||[];
          const hasAttach    = attachments.length>0;
          const isExpanded   = !!expandedAt[eq.id];
          const usageSummary = equipmentUsageSummary(state, eq);
          const listUsageLabel = usageSummary.type === "mileage" ? "Current Miles" : "Current Hours";
          const listUsageValue = usageSummary.display || "N/A";

          return (
            <div key={eq.id} style={{ display:"flex", flexDirection:"column", gap:0 }}>
              {/* ── Main Equipment Row ── */}
              <div onClick={()=>setDetail(eq.id)} style={{ background:rs.bg, border:`1px solid ${hasFault?rs.borderColor:T.border}`, borderLeft:rs.leftBorder, borderRadius:isExpanded&&hasAttach?"8px 8px 0 0":8, cursor:"pointer", overflow:"hidden", boxShadow:T.shadow }}>

                <div style={{ overflowX:"auto" }}>
                  <div style={{ display:"flex", alignItems:"center", padding:"14px 18px", gap:0, minWidth:900 }}>

                    <div style={{ width:90, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Equip #</div>
                      <EquipmentStatusNumberCell status={eq.status} label={eq.status || "Fully Operational"} style={{ marginTop:3 }}>
                        <span style={{ fontFamily:T.mono, fontSize:12, color:T.subtext }}>{eq.id}</span>
                      </EquipmentStatusNumberCell>
                    </div>

                    <div style={{ flex:1, minWidth:180, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Nomenclature</div>
                      <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, marginTop:3 }}>{eq.name}</div>
                      
                    </div>

                    <div style={{ width:140, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Category</div>
                      <div style={{ fontFamily:T.sans, fontSize:13, color:T.subtext, marginTop:3 }}>{eq.category||"—"}</div>
                    </div>

                    <div style={{ width:120, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{listUsageLabel}</div>
                      <div style={{ fontFamily:T.mono, fontSize:12, color:usageSummary.type === "na" ? T.muted : T.subtext, marginTop:3, fontWeight:usageSummary.type === "na" ? 800 : 500 }}>{listUsageValue}</div>
                    </div>

                    <div style={{ width:120, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Make</div>
                      <div style={{ fontFamily:T.sans, fontSize:13, color:T.subtext, marginTop:3 }}>{eq.make||"—"}</div>
                    </div>

                    <div style={{ width:120, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Model</div>
                      <div style={{ fontFamily:T.sans, fontSize:13, color:T.subtext, marginTop:3 }}>{eq.model||"—"}</div>
                    </div>

                    <div style={{ width:160, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Serial #</div>
                      <div style={{ fontFamily:T.mono, fontSize:12, color:T.subtext, marginTop:3 }}>{eq.serial||"—"}</div>
                    </div>

                    <div style={{ width:110, flexShrink:0, marginRight:20 }}>
                      <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>EIL #</div>
                      <div style={{ fontFamily:T.mono, fontSize:12, color:T.subtext, marginTop:3 }}>{eq.eilNumber||"—"}</div>
                    </div>

                    {/* Dedicated attachment column: always reserves the same space so every row stays aligned. */}
                    <div style={{ width:100, flexShrink:0, display:"flex", alignItems:"center", justifyContent:"flex-start" }}>
                      {hasAttach && (
                        <button onClick={e=>toggleAttachments(eq.id,e)} style={{ display:"flex", alignItems:"center", gap:4, padding:"4px 8px", borderRadius:6, border:`1px solid ${T.border}`, background:isExpanded?T.accentLt:"#fff", color:isExpanded?T.accent:T.subtext, fontFamily:T.sans, fontSize:11, fontWeight:600, cursor:"pointer", whiteSpace:"nowrap" }}>
                          {isExpanded?"▲":"▼"} {attachments.length} Attach.
                        </button>
                      )}
                    </div>

                    {/* Fixed chevron column keeps the row-end arrow aligned too. */}
                    <div style={{ width:18, flexShrink:0, display:"flex", alignItems:"center", justifyContent:"flex-end" }}>
                      <span style={{ color:T.muted, fontSize:18, lineHeight:1 }}>›</span>
                    </div>
                  </div>
                </div>

              </div>

              {/* ── Attachment Sub-Rows (dropdown) ── */}
              {isExpanded && hasAttach && (
                <div style={{ border:`1px solid ${T.accent}44`, borderTop:"none", borderRadius:"0 0 8px 8px", overflow:"hidden", background:T.accentLt }}>
                  {/* Header */}
                  <div style={{ padding:"6px 18px 6px 108px", background:T.accentLt, borderBottom:`1px solid ${T.accent}22`, display:"flex", alignItems:"center", gap:8 }}>
                    <span style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.accent, textTransform:"uppercase", letterSpacing:.8 }}>Attachments / Implements</span>
                    <span style={{ fontFamily:T.mono, fontSize:10, color:T.muted }}>({attachments.length})</span>
                  </div>

                  {attachments.map((at, atIdx)=>(
                    <div key={at.id} onClick={e=>{ e.stopPropagation(); setAttachDetail({eq, at}); }} style={{ display:"flex", alignItems:"center", padding:"10px 18px 10px 108px", borderBottom:atIdx<attachments.length-1?`1px solid ${T.border}`:"none", cursor:"pointer", gap:0, transition:"background .12s" }}
                      onMouseEnter={e=>e.currentTarget.style.background=T.accentLt}
                      onMouseLeave={e=>e.currentTarget.style.background="transparent"}>

                      {/* Attach icon */}
                      <div style={{ width:28, flexShrink:0, marginRight:16, color:T.accent, fontSize:16 }}>🔗</div>

                      <div style={{ width:90, flexShrink:0, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Attach #</div>
                        <div style={{ fontFamily:T.mono, fontSize:11, color:T.subtext, marginTop:2 }}>{at.id}</div>
                      </div>

                      <div style={{ flex:1, minWidth:160, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Name</div>
                        <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:600, color:T.text, marginTop:2 }}>{at.name}</div>
                      </div>

                      <div style={{ width:120, flexShrink:0, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Make</div>
                        <div style={{ fontFamily:T.sans, fontSize:12, color:T.subtext, marginTop:2 }}>{at.make||"—"}</div>
                      </div>

                      <div style={{ width:120, flexShrink:0, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Model</div>
                        <div style={{ fontFamily:T.sans, fontSize:12, color:T.subtext, marginTop:2 }}>{at.model||"—"}</div>
                      </div>

                      <div style={{ width:160, flexShrink:0, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Serial #</div>
                        <div style={{ fontFamily:T.mono, fontSize:11, color:T.subtext, marginTop:2 }}>{at.serial||"—"}</div>
                      </div>

                      <div style={{ width:110, flexShrink:0, marginRight:20 }}>
                        <div style={{ fontFamily:T.sans, fontSize:9, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>EIL #</div>
                        <div style={{ fontFamily:T.mono, fontSize:11, color:T.subtext, marginTop:2 }}>{at.eilNumber||"—"}</div>
                      </div>

                      <span style={{ color:T.accent, fontSize:16, marginLeft:"auto" }}>›</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
        {(attachmentsOnly?filteredAttachments.length===0:filtered.length===0) && (
          <div style={{ padding:48, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13, background:T.card, borderRadius:8, border:`1px solid ${T.border}` }}>
            No {attachmentsOnly?"attachments":"equipment"} match your filters.
          </div>
        )}
      </div>

      {/* ── Attachment Detail / Edit Modal ── */}
      {attachDetail && (
        <Modal title={`${attachEdit ? "Edit Attachment" : "Attachment"} — ${attachDetail.at.name}`} onClose={()=>{setAttachDetail(null);setAttachEdit(false);setAttachEditForm({});}}>
          <div style={{ background:T.accentLt, border:`1px solid ${T.accent}44`, borderRadius:8, padding:"8px 14px", marginBottom:14 }}>
            <div style={{ fontFamily:T.sans, fontSize:11, color:T.accent, fontWeight:600 }}>
              🔗 Attached to: {attachDetail.eq.name} ({attachDetail.eq.id})
            </div>
          </div>
          {attachEdit ? (
            <>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"12px 16px" }}>
                {[
                  ["Attachment #","id"],["Attachment Name","name"],["EIL #","eilNumber"],["Make","make"],["Model","model"],["Serial Number","serial"]
                ].map(([label,key])=>(
                  <div key={key}>
                    <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:5 }}>{label}</label>
                    <input style={inp} value={attachEditForm[key]||""} onChange={e=>setAttachEditForm(f=>({...f,[key]:e.target.value}))} />
                  </div>
                ))}
                <div>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:5 }}>Acquisition Date</label>
                  <input style={inp} type="date" value={attachEditForm.acquisitionDate||""} onChange={e=>setAttachEditForm(f=>({...f,acquisitionDate:e.target.value}))} />
                </div>
                <div>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:5 }}>Purchase Price ($)</label>
                  <input style={inp} {...decimalInputAttrs({ placeholder:"0.00" })} value={attachEditForm.acquisitionCost||""} onChange={e=>setAttachEditForm(f=>({...f,acquisitionCost:sanitizeDecimalInput(e.target.value)}))} />
                </div>
                <div style={{gridColumn:"span 2",border:`1px solid ${T.border}`,borderRadius:10,padding:12}}>
                  <label style={{display:"flex",alignItems:"center",gap:8,fontFamily:T.sans,fontSize:12,fontWeight:800}}><input type="checkbox" checked={!!attachEditForm.trackUsage} onChange={e=>setAttachEditForm(f=>({...f,trackUsage:e.target.checked}))}/> Track Attachment Usage</label>
                  {attachEditForm.trackUsage&&<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))",gap:8,marginTop:10}}>
                    <Field label="Usage Type"><select style={inp} value={attachEditForm.usageType||"hours"} onChange={e=>setAttachEditForm(f=>({...f,usageType:e.target.value}))}><option value="hours">Engine Hours</option><option value="mileage">Mileage</option><option value="both">Hours & Mileage</option></select></Field>
                    {(attachEditForm.usageType==="hours"||attachEditForm.usageType==="both")&&<Field label="Current Hours"><input style={inp} type="number" step="0.1" value={attachEditForm.currentHours||""} onChange={e=>setAttachEditForm(f=>({...f,currentHours:e.target.value}))}/></Field>}
                    {(attachEditForm.usageType==="mileage"||attachEditForm.usageType==="both")&&<Field label="Current Mileage"><input style={inp} type="number" step="1" value={attachEditForm.currentMileage||""} onChange={e=>setAttachEditForm(f=>({...f,currentMileage:e.target.value}))}/></Field>}
                  </div>}
                  <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:8}}>
                    <Field label="Last Service Date"><input style={inp} type="date" value={attachEditForm.pmBaselineDate||""} onChange={e=>setAttachEditForm(f=>({...f,pmBaselineDate:e.target.value}))}/></Field>
                    {attachEditForm.trackUsage&&<Field label="Usage at Last Service"><input style={inp} type="number" step="0.1" value={attachEditForm.pmBaselineUsage||""} onChange={e=>setAttachEditForm(f=>({...f,pmBaselineUsage:e.target.value}))}/></Field>}
                  </div>
                </div>
                <div style={{gridColumn:"span 2"}}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:5 }}>Notes</label>
                  <textarea style={{...inp,minHeight:70,resize:"vertical"}} value={attachEditForm.notes||""} onChange={e=>setAttachEditForm(f=>({...f,notes:e.target.value}))} />
                </div>
              </div>
              <div style={{display:"flex",justifyContent:"flex-end",gap:8,marginTop:16}}>
                <Btn variant="secondary" onClick={()=>{setAttachEdit(false);setAttachEditForm({});}}>Cancel</Btn>
                <Btn onClick={()=>{
                  if(!String(attachEditForm.name||"").trim()) return alert("Attachment name is required.");
                  const oldAttachmentId=String(attachDetail.at.id||"");
                  const nextAttachmentId=String(attachEditForm.id||oldAttachmentId).trim() || oldAttachmentId;
                  const duplicate=(attachDetail.eq.attachments||[]).some(a=>String(a.id)===nextAttachmentId && String(a.id)!==oldAttachmentId);
                  if(duplicate) return alert("That Attachment # is already in use on this equipment.");
                  const updatedAt={...attachDetail.at,...attachEditForm,id:nextAttachmentId};
                  const updatedEq={...attachDetail.eq,attachments:(attachDetail.eq.attachments||[]).map(a=>String(a.id)===oldAttachmentId?updatedAt:a)};
                  dispatch({type:"UPDATE_EQ",payload:updatedEq});
                  if(nextAttachmentId!==oldAttachmentId) {
                    (state.workOrders||[]).filter(w=>String(w.equipment)===oldAttachmentId).forEach(w=>dispatch({type:"UPDATE_WO",payload:{...w,equipment:nextAttachmentId}}));
                  }
                  setAttachDetail({eq:updatedEq,at:updatedAt});
                  setAttachEdit(false); setAttachEditForm({});
                }}>Save Attachment Changes</Btn>
              </div>
            </>
          ) : (
            <>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"10px 20px" }}>
                {[
                  ["Attachment #",attachDetail.at.id],["EIL #",attachDetail.at.eilNumber],["Make",attachDetail.at.make],["Model",attachDetail.at.model],["Serial Number",attachDetail.at.serial],["Acquisition Date",attachDetail.at.acquisitionDate],["Purchase Price",attachDetail.at.acquisitionCost ? moneyFmt(attachDetail.at.acquisitionCost) : "—"],
                ].map(([k,v])=>(<div key={k}><div style={{fontFamily:T.sans,fontSize:11,fontWeight:600,color:T.muted,textTransform:"uppercase",letterSpacing:.4}}>{k}</div><div style={{fontFamily:T.sans,fontSize:14,color:T.text,marginTop:4,fontWeight:500}}>{v||"—"}</div></div>))}
              </div>
              {(()=>{
                const id=attachDetail.at.id;
                const wos=(state.workOrders||[]).filter(w=>String(w.equipment||"")===String(id));
                const completed=wos.filter(w=>w.status==="Completed").sort((a,b)=>String(b.completed||b.created||"").localeCompare(String(a.completed||a.created||"")));
                const pm=(state.pmSchedules||[]).filter(s=>String(s.equipmentId||"")===String(id));
                const ins=(state.inspectionSchedules||[]).filter(s=>String(s.equipmentId||"")===String(id));
                return <div style={{marginTop:14,paddingTop:12,borderTop:`1px solid ${T.border}`}}>
                  <div style={{fontFamily:T.sans,fontSize:11,fontWeight:800,color:T.muted,textTransform:"uppercase",letterSpacing:.4,marginBottom:8}}>Maintenance</div>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:8}}>
                    <div style={{padding:9,background:T.grayLt,borderRadius:8}}><b>{pm.length}</b><div style={{fontSize:11,color:T.muted}}>PM Assignments</div></div>
                    <div style={{padding:9,background:T.grayLt,borderRadius:8}}><b>{ins.length}</b><div style={{fontSize:11,color:T.muted}}>Inspections</div></div>
                    <div style={{padding:9,background:T.grayLt,borderRadius:8}}><b>{wos.filter(w=>w.status!=="Completed").length}</b><div style={{fontSize:11,color:T.muted}}>Open WOs</div></div>
                    <div style={{padding:9,background:T.grayLt,borderRadius:8}}><b>{completed.length}</b><div style={{fontSize:11,color:T.muted}}>Completed WOs</div></div>
                  </div>
                  <div style={{marginTop:10,fontSize:12,color:T.subtext}}><b>Usage Tracking:</b> {attachDetail.at.trackUsage?`${attachDetail.at.usageType||"hours"} • ${attachDetail.at.currentHours||0} hr • ${attachDetail.at.currentMileage||0} mi`:"Off / date-based maintenance"}</div>
                  <div style={{marginTop:10}}>
                    <div style={{fontSize:12,fontWeight:800,marginBottom:5}}>Recent Maintenance History</div>
                    {completed.length?completed.slice(0,8).map(w=><div key={w.id} style={{display:"flex",justifyContent:"space-between",gap:8,padding:"6px 0",borderTop:`1px solid ${T.border}`,fontSize:12}}><span><b>{w.woType||"WO"}</b> — {w.faultDescription||w.title||w.description||w.id}</span><span style={{fontFamily:T.mono,whiteSpace:"nowrap"}}>{w.completed||w.completedDate||w.created||"—"}</span></div>):<div style={{fontSize:12,color:T.muted}}>No completed maintenance yet.</div>}
                  </div>
                </div>;
              })()}
              {attachDetail.at.notes && <div style={{marginTop:14,paddingTop:12,borderTop:`1px solid ${T.border}`}}><div style={{fontFamily:T.sans,fontSize:11,fontWeight:600,color:T.muted,textTransform:"uppercase",letterSpacing:.4,marginBottom:5}}>Notes</div><div style={{fontFamily:T.sans,fontSize:13,color:T.subtext}}>{attachDetail.at.notes}</div></div>}
              <div style={{display:"flex",justifyContent:"space-between",gap:8,marginTop:16,flexWrap:"wrap"}}>
                <div style={{display:"flex",gap:8,flexWrap:"wrap"}}>
                  <Btn onClick={()=>onCreateAttachmentWO?.({requestId:Date.now(),woType:"Repair",equipment:attachDetail.at.id,parentId:attachDetail.eq.id})}>🛠 Create Repair WO</Btn>
                  <Btn variant="secondary" onClick={()=>onCreateAttachmentWO?.({requestId:Date.now(),woType:"Service",equipment:attachDetail.at.id,parentId:attachDetail.eq.id})}>🧰 Create Service WO</Btn>
                  <Btn variant="secondary" onClick={()=>onCreateAttachmentWO?.({requestId:Date.now(),woType:"Inspection",equipment:attachDetail.at.id,parentId:attachDetail.eq.id})}>☑ Create Inspection WO</Btn>
                </div>
                <div style={{display:"flex",gap:8}}>
                  <Btn onClick={()=>{setAttachEditForm({...attachDetail.at});setAttachEdit(true);}}>✎ Edit Attachment</Btn>
                  <Btn variant="secondary" onClick={()=>setAttachDetail(null)}>Close</Btn>
                </div>
              </div>
            </>
          )}
        </Modal>
      )}

      {modal==="add" && (
        <Modal title="Add New Equipment" onClose={()=>setModal(null)}>
          { renderEqForm() }
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:4 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={save}>Save Equipment</Btn>
          </div>
        </Modal>
      )}
      {closeoutDialog}
    </div>
  );
}


function Parts({ state, dispatch }) {
  useEffect(()=>{
    if((state.lubricants||[]).length) return;
    try{
      const legacy=JSON.parse(localStorage.getItem("maintforge_lubricants")||"[]");
      if(Array.isArray(legacy)&&legacy.length){ legacy.forEach(l=>dispatch({type:"ADD_LUBRICANT",payload:l})); localStorage.removeItem("maintforge_lubricants"); }
    }catch{}
  },[]);

  const partEquipmentLabel = (p) => {
    const raw=p.equipmentId||"";
    if(!raw) return "General Stock";
    const eq=(state.equipment||[]).find(e=>String(e.id)===String(raw));
    if(eq) return `${eq.name||eq.nomenclature||eq.id} (${eq.id})`;
    for(const parent of (state.equipment||[])){
      const at=(parent.attachments||[]).find(a=>String(a.id)===String(raw));
      if(at) return `${at.name||at.nomenclature||at.id} (${at.id}) — Attachment`;
    }
    return String(raw);
  };
  const [partsSubView,setPartsSubView]=useState("parts");
  const lubricants=state.lubricants||[];
  const [lubForm,setLubForm]=useState({id:"",name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",onHand:"",notes:""});
  const saveLubricants=(next)=>{
    const current=state.lubricants||[];
    current.filter(x=>!next.some(n=>n.id===x.id)).forEach(x=>dispatch({type:"DELETE_LUBRICANT",payload:x.id}));
    next.forEach(x=>dispatch({type:current.some(c=>c.id===x.id)?"UPDATE_LUBRICANT":"ADD_LUBRICANT",payload:x}));
  };
  const toGallons=fluidQuantityGallons;
  const lubCostPerGal=fluidPurchaseCostPerGallon;
  const addLubricant=()=>{
    if(!String(lubForm.name||"").trim())return alert("Enter a lubricant/fluid name.");
    if((+lubForm.containerQty||0)<=0)return alert("Enter the container quantity.");
    const gallons=toGallons(lubForm.containerQty,lubForm.containerUnit);
    const row={...lubForm,id:lubForm.id||`LUB-${Date.now()}`,onHand:String(lubForm.onHand??"").trim()===""?gallons:+lubForm.onHand,created:lubForm.created||new Date().toISOString()};
    saveLubricants(lubForm.id?lubricants.map(x=>x.id===lubForm.id?row:x):[...lubricants,row]);
    setLubForm({id:"",name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",onHand:"",notes:""});
  };
  const consumeLubricant=(l)=>{
    const raw=prompt(`How many gallons of ${l.name} were used?\nCurrent on hand: ${(+l.onHand||0).toFixed(2)} gal`);
    if(raw===null)return;
    const qty=+raw;if(!Number.isFinite(qty)||qty<=0)return alert("Enter a valid amount.");if(qty>(+l.onHand||0))return alert("Usage cannot exceed quantity on hand.");
    const cost=qty*lubCostPerGal(l);
    const wo=prompt(`Optional Work Order number / ID.\nCalculated fluid cost: $${cost.toFixed(2)}`)||"";
    const usage={id:`LUSE-${Date.now()}`,date:new Date().toISOString().slice(0,10),qty,cost,workOrderId:wo};
    saveLubricants(lubricants.map(x=>x.id===l.id?{...x,onHand:(+x.onHand||0)-qty,usage:[...(x.usage||[]),usage]}:x));
  };

  const [modal, setModal]       = useState(null);
  const [form, setForm]         = useState({});
  const [search, setSearch]     = useState("");
  const [catF, setCatF]         = useState("All");
  const [stockF, setStockF]     = useState("All");
  const [equipmentF, setEquipmentF] = useState("All");
  const [expanded, setExpanded] = useState(null);
  const [invUpdate, setInvUpdate] = useState(null);
  const [poForm, setPoForm]     = useState({ poNumber:"", vendor:"", date:today(), parts:[{name:"",partNumber:"",category:"",qty:"",unit:"ea",unitCost:"",location:"",modelFit:""}] });
  const F = k => e => setForm(f=>({...f,[k]:e.target.value}));
  const partCategories = getPartCategoryOptions(state);
  const modelOptions = getEquipmentModelOptions(state.equipment);
  const partStorageLocations = Array.isArray(state.settings?.partStorageLocations) ? state.settings.partStorageLocations : [];
  const cats     = ["All",...partCategories];
  const stockFilters = ["All", "In Stock", "Low Stock", "Out of Stock"];
  const parts = Array.isArray(state.parts) ? state.parts : [];
  const sortedParts = [...parts].sort((a,b)=>(a.partNumber||"").localeCompare(b.partNumber||""));
  const filtered = sortedParts.filter(p=>{
    const mc = catF==="All"||p.category===catF;
    const st = getPartStockStatus(p);
    const msf = stockF==="All"||st===stockF;
    const ms = `${p.name||""} ${p.partNumber||""} ${p.vendor||""} ${p.modelFit||""} ${p.category||""} ${p.location||""}`.toLowerCase().includes(search.toLowerCase());
    const selectedEq = equipmentF === "All" ? null : (state.equipment||[]).find(e=>String(e.id)===String(equipmentF));
    const fitText = String(p.modelFit||"").toLowerCase();
    const eqTerms = selectedEq ? [selectedEq.id,selectedEq.name,selectedEq.nomenclature,selectedEq.make,selectedEq.model,`${selectedEq.make||""} ${selectedEq.model||""}`].filter(Boolean).map(v=>String(v).toLowerCase()) : [];
    const linkedIds = Array.isArray(p.equipmentIds) ? p.equipmentIds.map(String) : [];
    const meq = !selectedEq || String(p.equipmentId||"")===String(selectedEq.id) || linkedIds.includes(String(selectedEq.id)) || eqTerms.some(t=>t.length>1 && fitText.includes(t));
    return mc&&msf&&ms&&meq;
  });

  const partsValue = parts.reduce((s,p)=>s+((+p.qty||0)*(+p.unitCost||0)),0);
  const lubricantValue = lubricants.reduce((sum,l)=>sum+((+l.onHand||0)*lubCostPerGal(l)),0);
  const totalVal = partsValue + lubricantValue;
  const lowParts = parts.filter(p=>getPartStockStatus(p)==="Low Stock");
  const outParts = parts.filter(p=>getPartStockStatus(p)==="Out of Stock");
  const exportRows = sortedParts.map(p=>{ const eq = p.equipmentId ? (state.equipment||[]).find(e=>e.id===p.equipmentId) : null; return {"Part #":p.partNumber||"", Nomenclature:p.name||"", Category:p.category||"", Location:p.location||"", "Equipment / Model":eq?`${eq.id} - ${eq.name}`:(p.modelFit||""), "Unit $":moneyText(p.unitCost), "Unit Type":p.unit||"ea", Qty:p.qty||0, "Total $":moneyText((+p.qty||0)*(+p.unitCost||0))}; });
  const openAdd  = () => { setForm({qty:0,minQty:1,unit:"ea",unitCost:0,lowStockAlert:true,modelFit:"",equipmentId:""}); setModal("add"); };
  const openEdit = p  => { setForm({...p}); setModal(p); };
  const save = () => {
    const existing = modal === "add" ? null : (state.parts||[]).find(p=>String(p.id)===String(form.id));
    const alertOnly = existing && Object.keys({...existing,...form}).every(key => key === "lowStockAlert" || JSON.stringify(existing[key]) === JSON.stringify(form[key]));
    if(alertOnly) {
      dispatch({type:"UPDATE_PART",payload:{id:existing.id,lowStockAlert:form.lowStockAlert!==false}});
      setModal(null);
      return;
    }
    if(!String(form.name||"").trim()) return alert("Nomenclature required.");
    if(!String(form.location||"").trim()) return alert("Choose a Parts Storage Location. Add storage locations in Settings first.");
    const sku = String(form.partNumber||"").trim().toLowerCase();
    if(sku && (!existing || sku !== String(existing.partNumber||"").trim().toLowerCase()) && parts.some(p=>String(p.partNumber||"").trim().toLowerCase()===sku && String(p.id)!==String(form.id||""))) {
      alert(`Part #${form.partNumber} already exists in inventory. Edit the existing part or receive stock against it instead of creating a duplicate.`);
      return;
    }
    if(existing&&!sku&&!samePartIdentity(existing,form)&&parts.some(p=>String(p.id)!==String(form.id)&&samePartIdentity(p,form)))return alert("A part with this name and unit already exists without a part number. Use the existing record or enter a distinct part number.");
    if(!existing) {
      const match=resolveInventoryPart(parts,form);
      if(match.error)return alert(match.error);
      if(match.part)return alert(`"${form.name}" is already in inventory. Edit that record or receive stock against it.`);
    }
    const cleanForm = { ...form, category:String(form.category||"").trim(), unit:String(form.unit||"ea").trim()||"ea", qty:+form.qty||0, unitCost:+form.unitCost||0, minQty:+form.minQty||0, lowStockAlert:form.lowStockAlert!==false, equipmentId:String(form.equipmentId||"") };
    modal==="add"
      ? dispatch({type:"ADD_PART",  payload:{...cleanForm,id:genId("PT")}})
      : dispatch({type:"UPDATE_PART",payload:cleanForm});
    setModal(null);
  };
  const cleanupPlan=getPartCleanupPlan(parts);
  const [cleanupChoices,setCleanupChoices]=useState({});
  const [cleanupSnapshot,setCleanupSnapshot]=useState("");
  const openPartCleanup=()=>{
    const choices={};
    cleanupPlan.duplicates.forEach(group=>{choices[group.key]={keepId:group.rows[0].id,qty:group.defaultQty};});
    setCleanupChoices(choices);setCleanupSnapshot(JSON.stringify(parts));setModal("cleanup");
  };
  const applyCleanup=()=>{
    if(cleanupSnapshot!==JSON.stringify(parts))return alert("Inventory changed while this preview was open. Close and reopen Clean Duplicate Parts to review the latest records.");
    for(const group of cleanupPlan.duplicates.filter(group=>group.sameUnits)){
      const raw=String(cleanupChoices[group.key]?.qty??"").trim();
      if(!raw||!Number.isFinite(Number(raw))||Number(raw)<0)return alert(`Enter the correct stock count for "${group.rows[0].name}" before applying cleanup.`);
    }
    dispatch({type:"CLEANUP_PART_DUPLICATES",payload:{expectedParts:cleanupSnapshot,choices:cleanupChoices}});
    setModal(null);
  };
  const del = id => { if(confirm("Delete part?")) dispatch({type:"DELETE_PART",payload:id}); };

  const openInvUpdate = () => {
    const map = {};
    parts.forEach(p=>{ map[p.id]=String(p.qty); });
    setInvUpdate(map);
  };
  const saveInvUpdate = () => {
    state.parts.forEach(p=>{
      if(invUpdate[p.id]!==undefined && +invUpdate[p.id]!==p.qty)
        dispatch({type:"UPDATE_PART",payload:{...p,qty:+invUpdate[p.id]}});
    });
    setInvUpdate(null);
  };

  const printInventory = () => {
    const esc = htmlEscape;
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Parts Inventory Report</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}h1{font-size:18px;margin-bottom:4px}p{font-size:12px;color:#666;margin:0 0 16px}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#1a1a2e;color:#fff;padding:6px 10px;text-align:left;font-size:10px;text-transform:uppercase}td{padding:6px 10px;border-bottom:1px solid #e5e7eb}.low{background:#fff5f5}.total-row{font-weight:700;background:#f3f4f6}@media print{button{display:none}}</style>
      </head><body>
      ${reportHeaderHTML(state, "Parts Inventory Report")}
      <p style="font-size:12px;color:#666;margin-bottom:12px">SKUs: ${parts.length} | Total Value: ${moneyFmt(totalVal)} | Low Stock: ${lowParts.length}</p>
      <table>
        <tr><th>Part #</th><th>Nomenclature</th><th>Category</th><th>Location</th><th>Equipment / Model</th><th style="text-align:right">Unit $</th><th>Unit Type</th><th style="text-align:right">Qty</th><th style="text-align:right">Total $</th><th>New Count</th></tr>
        ${sortedParts.map(p=>{
          const eq = p.equipmentId ? (state.equipment||[]).find(e=>e.id===p.equipmentId) : null;
          const total = (+p.qty||0) * (+p.unitCost||0);
          return `<tr class="${(+p.qty||0)<=(+p.minQty||0)?"low":""}"><td>${esc(p.partNumber||"—")}</td><td>${esc(p.name||"—")}</td><td>${esc(p.category||"—")}</td><td>${esc(p.location||"—")}</td><td>${esc(eq?`${eq.id} - ${eq.name}`:(p.modelFit||"—"))}</td><td style="text-align:right">${moneyFmt(p.unitCost)}</td><td>${esc(p.unit||"ea")}</td><td style="text-align:right">${(+p.qty||0).toLocaleString()}</td><td style="text-align:right">${moneyFmt(total)}</td><td style="border-bottom:1px solid #bbb;min-width:80px">&nbsp;</td></tr>`;
        }).join("")}
        <tr class="total-row"><td colspan="8" style="text-align:right;padding:8px 10px">TOTAL INVENTORY VALUE</td><td style="text-align:right;padding:8px 10px">${moneyFmt(totalVal)}</td><td></td></tr>
      </table>
      ${reportButtonsHtml(exportRows)}
      </body></html>`);
    win.document.close();
  };

  const savePO = () => {
    const valid = poForm.parts.filter(p=>p.name.trim());
    if(!valid.length) return alert("Add at least one part.");
    const planned=planWorkOrderParts(parts,valid.map(part=>({...part,qty:0,receivedQty:part.qty,receiptApplied:false})),{purchaseMetadata:{vendor:poForm.vendor,poNumber:poForm.poNumber,dateReceived:poForm.date,lowStockAlert:true}});
    if(planned.error)return alert(planned.error);
    dispatch({type:"APPLY_PART_ACTIONS",payload:{expectedParts:JSON.stringify(parts),actions:planned.actions}});
    setModal(null);
    setPoForm({poNumber:"",vendor:"",date:today(),parts:[{name:"",partNumber:"",category:"",qty:"",unit:"ea",unitCost:"",location:"",modelFit:""}]});
  };
  const addPoRow = () => setPoForm(f=>({...f,parts:[...f.parts,{name:"",partNumber:"",category:"",qty:"",unit:"ea",unitCost:"",location:"",modelFit:""}]}));
  const setPoRow = (i,k,v) => setPoForm(f=>{ const pts=[...f.parts]; pts[i]={...pts[i],[k]:v}; return {...f,parts:pts}; });
  const delPoRow = i => setPoForm(f=>{ const pts=[...f.parts]; pts.splice(i,1); return {...f,parts:pts}; });

  return (
    <div>
      <datalist id="part-category-options">{partCategories.map(c=><option key={c} value={c} />)}</datalist>
      <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:12}}>
        <Btn variant={partsSubView==="parts"?"primary":"secondary"} onClick={()=>setPartsSubView("parts")}>Parts</Btn>
        <Btn variant={partsSubView==="lubricants"?"primary":"secondary"} onClick={()=>setPartsSubView("lubricants")}>🛢 Lubricants & Fluids</Btn>
      </div>
      {partsSubView==="lubricants"&&<Card style={{marginBottom:14}}>
        <div style={{fontSize:17,fontWeight:900}}>Lubricants & Fluids Inventory</div>
        <div style={{fontSize:12,color:T.muted,margin:"4px 0 12px"}}>Track oil, coolant, hydraulic fluid and other bulk fluids by volume and purchase cost. When fluid is used, MaintForge calculates the consumed dollar value from the original container price.</div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(155px,1fr))",gap:8}}>
          <Field label="Fluid / Lubricant"><input style={inp} value={lubForm.name} onChange={e=>setLubForm(f=>({...f,name:e.target.value}))} placeholder="10W-30 Engine Oil"/></Field>
          <Field label="Type"><select style={sel} value={lubForm.type} onChange={e=>setLubForm(f=>({...f,type:e.target.value}))}><option>Engine Oil</option><option>Hydraulic Fluid</option><option>Coolant</option><option>Gear Oil</option><option>Transmission Fluid</option><option>Grease</option><option>Other Fluid</option></select></Field>
          <Field label="Grade / Specification"><input style={inp} value={lubForm.grade} onChange={e=>setLubForm(f=>({...f,grade:e.target.value}))} placeholder="SAE 10W-30 / API CK-4"/></Field>
          <Field label="Container Quantity"><input style={inp} type="number" step="0.01" value={lubForm.containerQty} onChange={e=>setLubForm(f=>({...f,containerQty:e.target.value}))}/></Field>
          <Field label="Container Unit"><select style={sel} value={lubForm.containerUnit} onChange={e=>setLubForm(f=>({...f,containerUnit:e.target.value}))}><option value="gal">Gallons</option><option value="qt">Quarts</option><option value="L">Liters</option><option value="mL">Milliliters</option><option value="pt">US pints</option><option value="flOz">US fl oz</option><option value="drum">55-gal Drum(s)</option></select></Field>
          <Field label="Total Purchase Price ($)"><input style={inp} type="number" step="0.01" value={lubForm.totalPrice} onChange={e=>setLubForm(f=>({...f,totalPrice:e.target.value}))}/></Field>
        </div>
        <div style={{display:"flex",gap:8,marginTop:8}}><Btn onClick={addLubricant}>{lubForm.id?"Save Fluid":"Add Fluid"}</Btn>{lubForm.id&&<Btn variant="secondary" onClick={()=>setLubForm({id:"",name:"",type:"Engine Oil",grade:"",containerQty:"",containerUnit:"gal",totalPrice:"",onHand:"",notes:""})}>Cancel</Btn>}</div>
        <div style={{display:"grid",gap:10,marginTop:14}}>
          {lubricants.length===0?<div style={{padding:18,textAlign:"center",color:T.muted,background:T.grayLt,borderRadius:10}}>No lubricants or fluids recorded yet.</div>:lubricants.map(l=>{const cpu=lubCostPerGal(l);return <div key={l.id} style={{border:`1px solid ${T.border}`,borderRadius:10,padding:12}}>
            <div style={{display:"flex",justifyContent:"space-between",gap:10,flexWrap:"wrap"}}><div><b>{l.name}</b><div style={{fontSize:11,color:T.muted}}>{l.type}{l.grade?` • ${l.grade}`:""}</div></div><div style={{textAlign:"right"}}><b>{(+l.onHand||0).toFixed(2)} gal on hand</b><div style={{fontSize:11,color:T.muted}}>${cpu.toFixed(2)}/gal • {moneyFmt((+l.onHand||0)*cpu)} remaining value</div></div></div>
            <div style={{fontSize:11,color:T.subtext,marginTop:5}}>Purchased {l.containerQty} {l.containerUnit} for {moneyFmt(l.totalPrice)}</div>
            <div style={{display:"flex",gap:7,flexWrap:"wrap",marginTop:8}}><Btn small onClick={()=>consumeLubricant(l)}>Use Fluid</Btn><Btn small variant="secondary" onClick={()=>setLubForm({...l})}>Edit</Btn><Btn small variant="danger" onClick={()=>{if(confirm(`Delete ${l.name}?`))saveLubricants(lubricants.filter(x=>x.id!==l.id))}}>Delete</Btn></div>
            {(l.usage||[]).length>0&&<div style={{marginTop:8,paddingTop:8,borderTop:`1px solid ${T.border}`}}>{[...(l.usage||[])].reverse().slice(0,5).map(u=><div key={u.id} style={{fontSize:11,padding:"2px 0"}}>{u.date} — {u.qty.toFixed(2)} gal — {moneyFmt(u.cost)}{u.workOrderId?` — WO ${u.workOrderId}`:""}</div>)}</div>}
          </div>})}
        </div>
      </Card>}
      {partsSubView==="parts"&&<>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))", gap:12, marginBottom:16 }}>
        {[["Total Inventory Value",moneyFmt(totalVal),T.accent],["Total SKUs",parts.length,T.text],["Low Stock",lowParts.length,T.amber],["Out of Stock",outParts.length,T.red]].map(([l,v,c])=>(
          <Card key={l} style={{ padding:"14px 16px" }}>
            <div style={{ fontFamily:T.sans, fontSize:22, fontWeight:700, color:c }}>{v}</div>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:3 }}>{l}</div>
            {l==="Total Inventory Value"&&<div style={{fontSize:10,color:T.muted,marginTop:3}}>Parts {moneyFmt(partsValue)} • Fluids {moneyFmt(lubricantValue)}</div>}
          </Card>
        ))}
      </div>
      {(cleanupPlan.conflicts.length>0||cleanupPlan.duplicates.length>0)&&<div style={{marginBottom:14,padding:12,border:`1px solid ${T.amber}`,borderRadius:10,background:T.card}}><b>Duplicate inventory records need cleanup.</b><div style={{fontSize:12,color:T.subtext,margin:"6px 0"}}>{cleanupPlan.conflicts.length} number(s) shared by different names · {cleanupPlan.duplicates.length} same-name, same-number group(s).</div><Btn small onClick={openPartCleanup}>Clean Duplicate Parts</Btn></div>}
      <div style={{ display:"flex", justifyContent:"space-between", marginBottom:12, gap:8, flexWrap:"wrap" }}>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <input style={{ ...inp, maxWidth:240 }} placeholder="Search parts..." value={search} onChange={e=>setSearch(e.target.value)} />
          <select style={{ ...sel, maxWidth:180 }} value={catF} onChange={e=>setCatF(e.target.value)}>{cats.map(c=><option key={c}>{c}</option>)}</select>
          <select style={{ ...sel, maxWidth:170 }} value={stockF} onChange={e=>setStockF(e.target.value)}>{stockFilters.map(c=><option key={c}>{c}</option>)}</select>
          <select style={{ ...sel, maxWidth:240 }} value={equipmentF} onChange={e=>setEquipmentF(e.target.value)}><option value="All">All Equipment</option>{(state.equipment||[]).map(e=><option key={e.id} value={e.id}>{e.name||e.nomenclature||e.id}{e.model?` — ${e.model}`:""}</option>)}</select>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <Btn variant="secondary" onClick={printInventory}>Inventory Report</Btn>
          <Btn variant="secondary" onClick={openInvUpdate}>Inventory Update</Btn>
          <Btn variant="secondary" onClick={()=>setModal("po")}>+ Add Purchase (PO)</Btn>
          <Btn onClick={openAdd}>+ Add Part</Btn>
        </div>
      </div>

      {invUpdate && (
        <Card style={{ marginBottom:14, padding:0, overflow:"hidden" }}>
          <div style={{ background:T.accent, padding:"10px 16px", display:"flex", justifyContent:"space-between", alignItems:"center" }}>
            <span style={{ fontFamily:T.sans, fontSize:13, fontWeight:700, color:"#fff" }}>Inventory Update — Enter current quantities on hand</span>
            <div style={{ display:"flex", gap:8 }}>
              <button onClick={()=>setInvUpdate(null)} style={{ background:"none", border:"1px solid #ffffff66", borderRadius:6, padding:"5px 12px", color:"#fff", cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>Cancel</button>
              <button onClick={saveInvUpdate} style={{ background:T.card, border:"none", borderRadius:6, padding:"5px 14px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:700 }}>Save All</button>
            </div>
          </div>
          <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
            <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
              {["Part #","Name","Location","System Qty","New Qty (on hand)"].map(h=><th key={h} style={{ padding:"8px 12px", textAlign:"left", fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {state.parts.map((p,i)=>(
                <tr key={p.id} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                  <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:T.muted }}>{p.partNumber||"—"}</td>
                  <td style={{ padding:"8px 12px", fontWeight:500 }}>{p.name}</td>
                  <td style={{ padding:"8px 12px", color:T.muted }}>{p.location||"—"}</td>
                  <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12 }}>{p.qty}</td>
                  <td style={{ padding:"8px 12px" }}>
                    <input style={{ ...inp, width:100, fontFamily:T.mono }} type="number" min="0"
                      value={invUpdate[p.id]??p.qty}
                      onChange={e=>setInvUpdate(prev=>({...prev,[p.id]:e.target.value}))} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      <div className="mf-parts-mobile-list">
        {filtered.map(p=>{ const linkedEq=p.equipmentId?state.equipment.find(e=>e.id===p.equipmentId):null; const stockStatus=getPartStockStatus(p); return <Card key={p.id} style={{padding:12,marginBottom:10}}>
          <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"flex-start"}}><div style={{minWidth:0}}><div style={{fontFamily:T.mono,fontSize:11,color:T.accent}}>{p.partNumber||"—"}</div><div style={{fontWeight:800,fontSize:15,overflowWrap:"anywhere"}}>{p.name}</div>{linkedEq&&<div style={{fontSize:11,color:T.accent,marginTop:2}}>For: {linkedEq.name} ({linkedEq.id})</div>}</div><div style={{fontWeight:800,color:stockStatus==="Out of Stock"?T.red:stockStatus==="Low Stock"?T.amber:T.green,textAlign:"right"}}>{p.qty} {p.unit||"ea"}<div style={{fontSize:10}}>{stockStatus}</div></div></div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10,fontSize:12}}><div><span style={{color:T.muted}}>Category</span><br/><b>{p.category||"—"}</b></div><div><span style={{color:T.muted}}>Unit Cost</span><br/><b>{moneyFmt(p.unitCost)}</b></div><div><span style={{color:T.muted}}>Location</span><br/><b>{p.location||"—"}</b></div><div><span style={{color:T.muted}}>Total Value</span><br/><b>{moneyFmt((+p.qty||0)*(+p.unitCost||0))}</b></div></div>
          <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:10,marginTop:10,padding:"8px 10px",background:T.grayLt,borderRadius:8}}>
            <span style={{fontSize:11,fontWeight:700}}>Low Stock Alert</span>
            <button type="button" onClick={(e)=>{e.stopPropagation();dispatch({type:"UPDATE_PART",payload:{...p,lowStockAlert:p.lowStockAlert===false?true:false}})}} style={{width:44,height:24,borderRadius:12,border:"none",background:p.lowStockAlert!==false?T.accent:"#d1d5db",cursor:"pointer",position:"relative"}}><span style={{position:"absolute",top:3,left:p.lowStockAlert!==false?22:3,width:18,height:18,borderRadius:"50%",background:T.card,display:"block"}}/></button>
          </div>
          <div style={{fontSize:11,color:T.subtext,marginTop:8}}><b>Assigned Equipment:</b> {partEquipmentLabel(p)}</div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:12}}><Btn small variant="secondary" onClick={()=>openEdit(p)}>Edit</Btn><Btn small variant="danger" onClick={()=>del(p.id)}>Delete</Btn></div>
        </Card>})}
        {!filtered.length&&<div style={{padding:24,textAlign:"center",color:T.muted}}>No parts found.</div>}
      </div>
      <Card className="mf-parts-desktop-table" style={{ padding:0, overflow:"hidden" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
          <thead>
            <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
              {["Part Number","Name","Category","Assigned Equipment","Unit Cost","Unit","Qty","Total Value",""].map(h=>(
                <th key={h} style={{ padding:"10px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((p,i)=>{
              const linkedEq = p.equipmentId ? state.equipment.find(e=>e.id===p.equipmentId) : null;
              const stockStatus = getPartStockStatus(p);
              const isOut = stockStatus === "Out of Stock";
              const isLow = stockStatus === "Low Stock";
              return (
                <React.Fragment key={p.id}>
                  <tr onClick={()=>setExpanded(expanded===p.id?null:p.id)}
                    style={{ borderBottom:expanded===p.id?"none":`1px solid ${T.border}`, background:isLow?"#fff8f8":i%2===0?"#fff":T.grayLt, cursor:"pointer" }}
                    onMouseEnter={e=>e.currentTarget.style.background=T.accentLt}
                    onMouseLeave={e=>e.currentTarget.style.background=isLow?"#fff8f8":i%2===0?"#fff":T.grayLt}>
                    <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.accent }}>{p.partNumber||"—"}</td>
                    <td style={{ padding:"10px 12px", fontWeight:600, color:T.text }}>
                      {p.name}{isOut&&<span style={{ color:T.red, marginLeft:6, fontSize:11 }}>Out</span>}{isLow&&<span style={{ color:T.amber, marginLeft:6, fontSize:11 }}>⚠ Low</span>}
                      {linkedEq&&<div style={{ fontSize:10, color:T.accent, fontWeight:500, marginTop:1 }}>For: {linkedEq.name} ({linkedEq.id})</div>}
                      {!linkedEq&&p.modelFit&&<div style={{ fontSize:10, color:T.muted, marginTop:1 }}>Fits: {p.modelFit}</div>}
                    </td>
                    <td style={{ padding:"10px 12px", color:T.subtext }}>{p.category||"—"}</td>
                    <td style={{ padding:"10px 12px", fontSize:11, fontWeight:700, color:p.equipmentId?T.accent:T.muted }}>{partEquipmentLabel(p)}</td>
                    <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12 }}>{moneyFmt(p.unitCost)}</td>
                    <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12 }}>{p.unit||"ea"}</td>
                    <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:13, fontWeight:700, color:isOut?T.red:isLow?T.amber:T.green }}>{p.qty}<div style={{ fontFamily:T.sans, fontSize:10, fontWeight:600 }}>{stockStatus}</div></td>
                    <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt((+p.qty||0)*(+p.unitCost||0))}</td>
                    <td style={{ padding:"10px 12px" }} onClick={e=>e.stopPropagation()}>
                      <Btn small variant="secondary" onClick={()=>openEdit(p)} style={{ marginRight:4 }}>Edit</Btn>
                      <Btn small variant="danger" onClick={()=>del(p.id)}>Del</Btn>
                    </td>
                  </tr>
                  {expanded===p.id && (
                    <tr style={{ borderBottom:`1px solid ${T.border}` }}>
                      <td colSpan={9} style={{ padding:"12px 20px", background:T.accentLt }}>
                        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(180px,1fr))", gap:"10px 24px", marginBottom:12 }}>
                          {[["Vendor",p.vendor],["Location",p.location],["Unit Type",p.unit||"ea"],["Stock Status",stockStatus],["Min Qty",p.minQty],["PO Number",p.poNumber],["Date Received",p.dateReceived],["Fits Model",p.modelFit]].filter(([,v])=>v).map(([k,v])=>(
                            <div key={k}><div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{k}</div><div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:3 }}>{v}</div></div>
                          ))}
                        </div>
                        <div style={{ display:"flex", alignItems:"center", gap:10 }}>
                          <span style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext }}>Low Stock Alert:</span>
                          <button type="button" onClick={(e)=>{e.stopPropagation();dispatch({type:"UPDATE_PART",payload:{...p,lowStockAlert:p.lowStockAlert===false?true:false}})}}
                            style={{ width:44, height:24, borderRadius:12, border:"none", background:p.lowStockAlert!==false?T.accent:"#d1d5db", cursor:"pointer", position:"relative", transition:"background .2s" }}>
                            <span style={{ position:"absolute", top:3, left:p.lowStockAlert!==false?22:3, width:18, height:18, borderRadius:"50%", background:T.card, transition:"left .2s", display:"block" }}/>
                          </button>
                          <span style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>{p.lowStockAlert!==false?"On":"Off"}</span>
                        </div>
                      </td>
                    </tr>
                  )}
                </React.Fragment>
              );
            })}
          </tbody>
        </table>
        {filtered.length===0&&<div style={{ padding:40, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13 }}>No parts found.</div>}
      </Card>

      </>}
      {modal==="cleanup" && <Modal title="Clean Duplicate Parts" onClose={()=>setModal(null)}>
        <p style={{fontSize:13,lineHeight:1.5}}>Review the cleanup below. Different names keep their records and stock, with the reused part number left blank. Same-name, same-number duplicates become one record. Stock counts are never added automatically.</p>
        {cleanupPlan.conflicts.map(group=><div key={group.number} style={{border:`1px solid ${T.border}`,borderRadius:8,padding:12,marginBottom:10}}><b>Clear reused number: {group.rows[0].partNumber}</b><div style={{fontSize:12,marginTop:6}}>{group.rows.map(row=><div key={row.id}>{row.name} · {row.qty??0} {row.unit||"ea"}</div>)}</div><div style={{fontSize:12,color:T.muted,marginTop:6}}>This number will be blank on every inventory record in this group.</div></div>)}
        {cleanupPlan.duplicates.map(group=><div key={group.key} style={{border:`1px solid ${T.border}`,borderRadius:8,padding:12,marginBottom:10}}><b>{group.rows[0].name} · #{group.rows[0].partNumber}</b><div style={{fontSize:12,margin:"6px 0"}}>{group.rows.length} matching records · Current counts: {group.rows.map(row=>`${row.qty??0} ${row.unit||"ea"}`).join(" / ")}</div>{!group.sameUnits?<div role="alert" style={{fontSize:12,color:T.red}}>Units differ. These records will stay separate. Correct their units before consolidating.</div>:<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(200px,1fr))",gap:8}}><Field label="Record to keep"><select style={sel} value={cleanupChoices[group.key]?.keepId||""} onChange={event=>setCleanupChoices(values=>({...values,[group.key]:{...values[group.key],keepId:event.target.value}}))}>{group.rows.map(row=><option key={row.id} value={row.id}>{row.id} · {row.location||"No location"} · ${Number(row.unitCost||0).toFixed(2)} each</option>)}</select></Field><Field label={`Correct stock on hand (${group.rows[0].unit||"ea"})`}><input style={inp} type="number" min="0" step="any" value={cleanupChoices[group.key]?.qty??""} placeholder="Enter the actual count" onChange={event=>setCleanupChoices(values=>({...values,[group.key]:{...values[group.key],qty:event.target.value}}))}/></Field></div>}</div>)}
        <p style={{fontSize:12,color:T.muted}}>Existing work-order references will follow the retained record. Historical names, numbers, quantities used, and costs stay as recorded. A copy of the original inventory is retained in your saved workspace cleanup history.</p>
        <div style={{display:"flex",gap:8,justifyContent:"flex-end",marginTop:14}}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={applyCleanup}>Apply Cleanup</Btn></div>
      </Modal>}
      {(modal==="add"||typeof modal==="object"&&modal!==null&&modal.id)&&(
        <Modal title={modal==="add"?"Add Part":`Edit — ${form.partNumber||form.name}`} onClose={()=>setModal(null)}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
            <Field label="Part Number" half><input style={inp} value={form.partNumber||""} onChange={F("partNumber")} /></Field>
            <Field label="Part Name"><input style={inp} value={form.name||""} onChange={F("name")} /></Field>
            <Field label="Category" half><input style={inp} list="part-category-options" value={form.category||""} onChange={F("category")} placeholder="Pick or type category" /></Field>
            <Field label="Fits Equipment / Model" half><input style={inp} list="part-model-options" value={form.modelFit||""} onChange={F("modelFit")} placeholder="e.g. Toro Workman / HDX" /></Field>
            <Field label="Assigned Equipment" half><select style={sel} value={form.equipmentId||""} onChange={F("equipmentId")}><option value="">General Stock / Not Assigned</option>{(state.equipment||[]).map(e=><option key={e.id} value={e.id}>{e.name||e.nomenclature} ({e.id})</option>)}</select></Field>
            <datalist id="part-model-options">{modelOptions.map(m=><option key={m} value={m} />)}</datalist>
            <Field label="Vendor" half><input style={inp} value={form.vendor||""} onChange={F("vendor")} /></Field>
            <Field label="PO Number" half><input style={inp} value={form.poNumber||""} onChange={F("poNumber")} /></Field>
            <Field label="Storage Location *" half><select style={sel} value={form.location||""} onChange={F("location")}><option value="">Choose storage location...</option>{partStorageLocations.map(x=><option key={x} value={x}>{x}</option>)}</select>{!partStorageLocations.length&&<div style={{fontSize:11,color:T.amber,marginTop:4}}>Add Parts Storage Locations in Settings first.</div>}</Field>
            <Field label="Date Received" half><input style={inp} type="date" value={form.dateReceived||""} onChange={F("dateReceived")} /></Field>
            <Field label="Unit Cost ($)" half><input style={inp} {...decimalInputAttrs()} value={form.unitCost ?? ""} onChange={e=>setForm(f=>({...f,unitCost:sanitizeDecimalInput(e.target.value)}))} /></Field>
            <Field label="Qty on Hand" half><input style={inp} type="number" value={form.qty||0} onChange={F("qty")} /></Field>
            <Field label="Unit Type" half><select style={sel} value={form.unit||"ea"} onChange={e=>handleUnitSelectChange(e.target.value, form.unit||"ea", v=>setForm(f=>({...f,unit:v})))}>{getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}<option value="__new_unit__">+ Add new...</option></select></Field>
            <Field label="Min Qty (Low Stock)" half><input style={inp} type="number" value={form.minQty ?? 1} onChange={F("minQty")} /></Field>
            <div style={{ marginBottom:14, gridColumn:"span 2", display:"flex", alignItems:"center", gap:12 }}>
              <label style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext }}>Low Stock Alert:</label>
              <button type="button" onClick={()=>setForm(f=>({...f,lowStockAlert:!(f.lowStockAlert!==false)}))}
                style={{ width:44, height:24, borderRadius:12, border:"none", background:form.lowStockAlert!==false?T.accent:"#d1d5db", cursor:"pointer", position:"relative", transition:"background .2s" }}>
                <span style={{ position:"absolute", top:3, left:form.lowStockAlert!==false?22:3, width:18, height:18, borderRadius:"50%", background:T.card, transition:"left .2s", display:"block" }}/>
              </button>
              <span style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>{form.lowStockAlert!==false?"Alert ON":"Alert OFF"}</span>
            </div>
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={save}>Save Part</Btn>
          </div>
        </Modal>
      )}

      {modal==="po"&&(
        <Modal title="Add Purchase Order" onClose={()=>setModal(null)}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:"0 14px", marginBottom:16 }}>
            <Field label="PO Number"><input style={inp} value={poForm.poNumber} onChange={e=>setPoForm(f=>({...f,poNumber:e.target.value}))} placeholder="PO-2026-001" /></Field>
            <Field label="Vendor"><input style={inp} value={poForm.vendor} onChange={e=>setPoForm(f=>({...f,vendor:e.target.value}))} /></Field>
            <Field label="Date Received"><input style={inp} type="date" value={poForm.date} onChange={e=>setPoForm(f=>({...f,date:e.target.value}))} /></Field>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 55px 80px 65px 1fr 1fr auto", gap:6, marginBottom:6, background:T.grayLt, padding:"6px 8px", borderRadius:6 }}>
            {["Name*","Part #","Category","Qty","Unit","$/Unit","Location","Fits Model",""].map(h=><div key={h} style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</div>)}
          </div>
          {poForm.parts.map((p,i)=>(
            <div key={i} style={{ display:"grid", gridTemplateColumns:"2fr 1fr 1fr 55px 80px 65px 1fr 1fr auto", gap:6, marginBottom:6, alignItems:"center" }}>
              <input style={inp} placeholder="Part name*" value={p.name} onChange={e=>setPoRow(i,"name",e.target.value)} />
              <input style={inp} placeholder="Part #" value={p.partNumber} onChange={e=>setPoRow(i,"partNumber",e.target.value)} />
              <input style={inp} list="part-category-options" placeholder="Category" value={p.category} onChange={e=>setPoRow(i,"category",e.target.value)} />
              <input style={inp} type="number" placeholder="Qty" value={p.qty} onChange={e=>setPoRow(i,"qty",e.target.value)} />
              <select style={sel} value={p.unit||"ea"} onChange={e=>handleUnitSelectChange(e.target.value, p.unit||"ea", v=>setPoRow(i,"unit",v))}>{getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}<option value="__new_unit__">+ Add new...</option></select>
              <input style={inp} {...decimalInputAttrs({ placeholder:"0.00" })} value={p.unitCost} onChange={e=>setPoRow(i,"unitCost",sanitizeDecimalInput(e.target.value))} />
              <select style={sel} value={p.location||""} onChange={e=>setPoRow(i,"location",e.target.value)}><option value="">Storage location...</option>{partStorageLocations.map(x=><option key={x} value={x}>{x}</option>)}</select>
              <input style={inp} list="po-model-options" placeholder="Fits model" value={p.modelFit||""} onChange={e=>setPoRow(i,"modelFit",e.target.value)} />
              <datalist id="po-model-options">{modelOptions.map(m=><option key={m} value={m} />)}</datalist>
              {poForm.parts.length>1?<button onClick={()=>delPoRow(i)} style={{ background:"none", border:`1px solid ${T.red}`, borderRadius:5, color:T.red, cursor:"pointer", padding:"6px 8px", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>X</button>:<div/>}
            </div>
          ))}
          <button onClick={addPoRow} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"7px 14px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600, width:"100%", marginBottom:12 }}>+ Add Another Part</button>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={savePO}>Save All Parts</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}


/* PM */


/* INSPECTIONS */
function assignmentSearchMatches(item, query) {
  const text=[item.id,item.name,item.nomenclature,item.make,item.model,item.parentName,item.description,item.frequency].filter(v=>v!=null).join(" ").toLowerCase();
  return String(query||"").trim().toLowerCase().split(/\s+/).filter(Boolean).every(word=>text.includes(word));
}
function updateAssignmentSelection(selected, ids, checked) {
  const keys=new Set(ids.map(String));
  return checked ? [...selected,...ids.filter(id=>!selected.some(value=>String(value)===String(id)))] : selected.filter(id=>!keys.has(String(id)));
}
function AssignmentSearchPicker({items,selected=[],onChange,label,equipment=false}) {
  const [query,setQuery]=useState("");
  const shown=items.filter(item=>assignmentSearchMatches(item,query));
  const hiddenSelected=selected.filter(id=>!shown.some(item=>String(item.id)===String(id))).length;
  return <div>
    <input type="search" aria-label={`Search ${label}`} style={{...inp,marginBottom:8}} placeholder={equipment?"Search equipment number, name, or model":"Search task name or description"} value={query} onChange={e=>setQuery(e.target.value)}/>
    <div style={{fontSize:11,color:T.muted,marginBottom:6}}>{shown.length} shown · {selected.length} selected{hiddenSelected?` (${hiddenSelected} outside this search)`:""}</div>
    <div role="group" aria-label={`Choose ${label}`} style={{border:`1px solid ${T.border}`,borderRadius:7,maxHeight:240,minHeight:150,overflowY:"auto",padding:6,background:T.card}}>
      {shown.map(item=>{const checked=selected.some(id=>String(id)===String(item.id));return <label key={item.id} style={{display:"flex",gap:9,alignItems:"flex-start",padding:"9px 8px",marginBottom:3,borderRadius:5,background:checked?T.accentLt:T.card,cursor:"pointer",fontSize:12}}>
        <input type="checkbox" checked={checked} onChange={e=>onChange(updateAssignmentSelection(selected,[item.id],e.target.checked))} style={{marginTop:2,flexShrink:0}}/>
        <span style={{overflowWrap:"anywhere"}}>{equipment?`${item.id} — ${item.name||item.nomenclature||"Equipment"}`:item.name}{equipment&&item.assetType==="Attachment"&&<small> (Attachment on {item.parentName})</small>}</span>
      </label>;})}
      {!shown.length&&<div style={{padding:10,color:T.muted}}>No matching {label}. Try another search.</div>}
    </div>
    <div style={{display:"flex",gap:8,marginTop:6,flexWrap:"wrap"}}><Btn variant="secondary" disabled={!shown.length} onClick={()=>onChange(updateAssignmentSelection(selected,shown.map(item=>item.id),true))}>{query.trim()?"Select Search Results":"Select All"}</Btn><Btn variant="secondary" disabled={!selected.length} onClick={()=>onChange([])}>Clear All Selections</Btn>{query&&<Btn variant="secondary" onClick={()=>setQuery("")}>Clear Search</Btn>}</div>
  </div>;
}

function toggleInspectionAssignment(form, kind, id, checked) {
  const listKey=kind==="equipment"?"equipmentIds":"taskIds";
  const singleKey=kind==="equipment"?"equipmentId":"taskId";
  const previous=form[listKey]||[];
  const ids=checked ? [...previous.filter(value=>String(value)!==String(id)),id] : previous.filter(value=>String(value)!==String(id));
  return {...form,[listKey]:ids,[singleKey]:ids[0]??""};
}

function Inspections({ state, dispatch }) {
  const equipment = [
    ...(state.equipment||[]),
    ...(state.equipment||[]).flatMap(parent=>(parent.attachments||[]).map(at=>({...at,name:at.name||at.nomenclature,parentId:parent.id,parentName:parent.name,assetType:"Attachment"})))
  ];
  const tasks = state.inspectionTasks || [];
  const schedules = state.inspectionSchedules || [];
  const [modal, setModal] = useState(null);
  const [taskForm, setTaskForm] = useState({ id:null, name:"", frequency:"Monthly", steps:"", notes:"", attachments:[] });
  const blankInspectionScheduleForm = () => ({ id:null, equipmentId:"", equipmentIds:[], taskId:"", taskIds:[], timeInterval:1, timeUnit:"months", lastInspectionDate:"", nextDueDate:today(), notes:"" });
  const [scheduleForm, setScheduleForm] = useState(blankInspectionScheduleForm());
  const [selectedTask, setSelectedTask] = useState(null);
  const [showInspectionLibrary, setShowInspectionLibrary] = useState(false);
  const [inspectionEveryFilter, setInspectionEveryFilter] = useState("All");
  const [inspectionDueSort, setInspectionDueSort] = useState("asc");
  const [expandedInspectionEquipment, setExpandedInspectionEquipment] = useState({});

  const taskById = id => tasks.find(t=>t.id===id) || null;
  const eqById = id => equipment.find(e=>e.id===id) || null;
  const stepLines = (txt="") => String(txt||"").split(/\n/).filter((x,i,arr)=>x.trim() || arr.length===1);
  const taskStepRows = (txt="") => {
    const rows = String(txt ?? "").split(/\n/);
    return rows.length ? rows : [""];
  };

  const openTask = (task=null) => {
    const base = task || { id:null, name:"", frequency:"Monthly", steps:"", notes:"", attachments:[] };
    setTaskForm({ ...base, attachments:Array.isArray(base.attachments)?base.attachments:[] });
    setSelectedTask(task || null);
    setModal("task");
  };

  const openSchedule = (schedule=null) => {
    const base = schedule || blankInspectionScheduleForm();
    setScheduleForm({
      ...base,
      equipmentIds:schedule ? [base.equipmentId].filter(Boolean) : [],
      taskIds:schedule ? [base.taskId].filter(Boolean) : [],
      lastInspectionDate:base.lastInspectionDate ?? base.lastDoneDate ?? base.lastTriggered ?? ""
    });
    setModal("schedule");
  };

  const saveTask = () => {
    if(!taskForm.name?.trim()) { alert("Add an inspection task name."); return; }
    const payload = { ...taskForm, id:taskForm.id || genId("IT"), name:taskForm.name.trim(), attachments:Array.isArray(taskForm.attachments)?taskForm.attachments:[] };
    dispatch({ type: taskForm.id ? "UPDATE_INSPECTION_TASK" : "ADD_INSPECTION_TASK", payload });
    setSelectedTask(payload);
    setShowInspectionLibrary(true);
    setModal(null);
  };

  const getSelectedValues = (event) => Array.from(event.target.selectedOptions || []).map(o=>o.value).filter(Boolean);

  const saveSchedule = () => {
    const isEditing = !!scheduleForm.id;
    const equipmentIds = isEditing
      ? [scheduleForm.equipmentId].filter(Boolean)
      : ((scheduleForm.equipmentIds || []).length ? scheduleForm.equipmentIds : [scheduleForm.equipmentId].filter(Boolean));
    const taskIds = isEditing
      ? [scheduleForm.taskId].filter(Boolean)
      : ((scheduleForm.taskIds || []).length ? scheduleForm.taskIds : [scheduleForm.taskId].filter(Boolean));
    if(!equipmentIds.length || !taskIds.length) { alert("Choose at least one equipment item and one inspection task."); return; }

    const makePayload = (equipmentId, taskId, existingId=null) => {
      const selected = taskById(taskId);
      const inherited = intervalFromInspectionTask(selected);
      const calculatedNextDue = scheduleForm.nextDueDate || (scheduleForm.lastInspectionDate ? nextDateFrom(scheduleForm.lastInspectionDate, inherited.timeInterval, inherited.timeUnit) : today());
      return {
        ...scheduleForm,
        equipmentId,
        taskId,
        equipmentIds:undefined,
        taskIds:undefined,
        ...inherited,
        frequency:selected?.frequency || scheduleForm.frequency || "Monthly",
        nextDueDate:calculatedNextDue,
        lastDoneDate:scheduleForm.lastInspectionDate || scheduleForm.lastDoneDate || "",
        lastTriggered:scheduleForm.lastTriggered || "",
        id:existingId || genId("IS"),
        created:scheduleForm.created || today(),
        updated:today()
      };
    };

    if(isEditing) {
      dispatch({ type:"UPDATE_INSPECTION_SCHEDULE", payload:makePayload(equipmentIds[0], taskIds[0], scheduleForm.id) });
    } else {
      let added = 0;
      let skipped = 0;
      equipmentIds.forEach(equipmentId => {
        taskIds.forEach(taskId => {
          const exists = schedules.some(s => String(s.equipmentId) === String(equipmentId) && String(s.taskId) === String(taskId));
          if(exists) { skipped += 1; return; }
          dispatch({ type:"ADD_INSPECTION_SCHEDULE", payload:makePayload(equipmentId, taskId) });
          added += 1;
        });
      });
      if(!added) { alert("Those inspection task assignments already exist."); return; }
      if(skipped) alert(`${added} inspection assignment${added===1?"":"s"} added. ${skipped} duplicate${skipped===1?"":"s"} skipped.`);
    }
    setModal(null);
    setScheduleForm(blankInspectionScheduleForm());
  };

  const addTaskFiles = async (files) => {
    const list = Array.from(files || []);
    if(list.length === 0) return;
    const loaded = await Promise.all(list.map(file => new Promise(resolve => {
      const reader = new FileReader();
      reader.onload = () => resolve({ id:genId("FILE"), name:file.name, type:file.type || "file", size:file.size, dataUrl:reader.result });
      reader.onerror = () => resolve({ id:genId("FILE"), name:file.name, type:file.type || "file", size:file.size, dataUrl:"" });
      reader.readAsDataURL(file);
    })));
    setTaskForm(f=>({ ...f, attachments:[...(f.attachments||[]), ...loaded] }));
  };

  const removeTaskFile = (id) => setTaskForm(f=>({ ...f, attachments:(f.attachments||[]).filter(a=>a.id!==id) }));

  const nextDateFrom = (date, interval, unit) => {
    const d = new Date(String(date || today()).slice(0,10)+"T12:00:00Z");
    const n = Number(interval || 1);
    if(unit === "days") d.setUTCDate(d.getUTCDate() + n);
    if(unit === "weeks") d.setUTCDate(d.getUTCDate() + (n * 7));
    if(unit === "months") d.setUTCMonth(d.getUTCMonth() + n);
    if(unit === "years") d.setUTCFullYear(d.getUTCFullYear() + n);
    return d.toISOString().split("T")[0];
  };

  const setScheduleTask = (taskId) => {
    const selected = taskById(taskId);
    const inherited = intervalFromInspectionTask(selected);
    setScheduleForm(f=>({
      ...f,
      taskId,
      taskIds:taskId ? [taskId] : [],
      ...inherited,
      frequency:selected?.frequency || f.frequency || "Monthly",
      nextDueDate:f.lastInspectionDate ? nextDateFrom(f.lastInspectionDate, inherited.timeInterval, inherited.timeUnit) : f.nextDueDate
    }));
  };

  const setScheduleLastInspectionDate = (date) => {
    setScheduleForm(f=>{
      const selected = taskById(f.taskId);
      const inherited = intervalFromInspectionTask(selected);
      return {
        ...f,
        ...inherited,
        lastInspectionDate:date,
        lastDoneDate:date,
        nextDueDate:date ? nextDateFrom(date, inherited.timeInterval, inherited.timeUnit) : f.nextDueDate
      };
    });
  };

  const intervalFromInspectionTask = (task) => {
    const f = normalizeInspectionFrequency(task?.frequency || "Monthly");
    if(f === "Daily") return { timeInterval:1, timeUnit:"days" };
    if(f === "Weekly") return { timeInterval:1, timeUnit:"weeks" };
    if(f === "Quarterly") return { timeInterval:3, timeUnit:"months" };
    if(f === "Semi-Annual") return { timeInterval:6, timeUnit:"months" };
    if(f === "Annual") return { timeInterval:1, timeUnit:"years" };
    return { timeInterval:1, timeUnit:"months" };
  };

  const genInspectionWOInfo = (eqId) => {
    const base = String(eqId || "EQ").trim() || "EQ";
    const related = (state.workOrders || []).filter(w =>
      w.woType === "Inspection" &&
      String(w.equipment || w.equipmentId || "") === base
    );
    const usedNums = related.map(w => {
      const match = String(w.id || "").match(/-I(?:WO)?(\d+)$/i);
      return match ? parseInt(match[1], 10) : (+w.inspectionSequence || 0);
    }).filter(n => Number.isFinite(n) && n > 0);
    const next = usedNums.length ? Math.max(...usedNums) + 1 : related.length + 1;
    return { id:`${base}-I${String(next).padStart(2,"0")}`, sequence:next };
  };

  const genInspectionWOId = (eqId) => genInspectionWOInfo(eqId).id;

  const normalizeInspectionFrequency = (value) => {
    const v = String(value || "").toLowerCase().replace(/[^a-z]/g, "");
    if(v === "daily") return "Daily";
    if(v === "weekly") return "Weekly";
    if(v === "monthly") return "Monthly";
    if(v === "quarterly") return "Quarterly";
    if(v === "semiannual" || v === "semianual" || v === "biannual" || v === "bianual") return "Semi-Annual";
    if(v === "annual" || v === "yearly") return "Annual";
    return "";
  };

  const scheduleFrequencyLabel = (schedule) => {
    const task = taskById(schedule.taskId);
    const fromTask = normalizeInspectionFrequency(task?.frequency || schedule.frequency);
    if(fromTask) return fromTask;
    const n = Number(schedule.timeInterval || 0);
    const unit = String(schedule.timeUnit || "").toLowerCase();
    if(n === 1 && unit === "days") return "Daily";
    if(n === 1 && unit === "weeks") return "Weekly";
    if(n === 1 && unit === "months") return "Monthly";
    if(n === 3 && unit === "months") return "Quarterly";
    if(n === 6 && unit === "months") return "Semi-Annual";
    if((n === 1 && unit === "years") || (n === 12 && unit === "months")) return "Annual";
    return `${schedule.timeInterval || "—"} ${schedule.timeUnit || ""}`.trim();
  };

  const matchesInspectionEvery = (schedule) => {
    if(inspectionEveryFilter === "All") return true;
    return scheduleFrequencyLabel(schedule) === inspectionEveryFilter;
  };

  const filteredSchedules = [...schedules]
    .filter(matchesInspectionEvery)
    .sort((a,b)=> inspectionDueSort === "asc"
      ? String(a.nextDueDate || "9999-12-31").localeCompare(String(b.nextDueDate || "9999-12-31"))
      : String(b.nextDueDate || "").localeCompare(String(a.nextDueDate || ""))
    );

  const groupedInspectionSchedules = filteredSchedules.reduce((groups, schedule) => {
    const key = String(schedule.equipmentId || "NO-EQUIPMENT");
    if(!groups[key]) groups[key] = [];
    groups[key].push(schedule);
    return groups;
  }, {});

  const inspectionEquipmentRows = Object.entries(groupedInspectionSchedules)
    .map(([equipmentId, items]) => {
      const eq = eqById(equipmentId);
      const sortedItems = [...items].sort((a,b)=>String(a.nextDueDate || "9999-12-31").localeCompare(String(b.nextDueDate || "9999-12-31")));
      const nextDue = sortedItems[0]?.nextDueDate || "";
      const overdueCount = sortedItems.filter(x => x.nextDueDate && x.nextDueDate < today()).length;
      return { equipmentId, eq, items:sortedItems, nextDue, overdueCount };
    })
    .sort((a,b)=> inspectionDueSort === "asc"
      ? String(a.nextDue || "9999-12-31").localeCompare(String(b.nextDue || "9999-12-31"))
      : String(b.nextDue || "").localeCompare(String(a.nextDue || ""))
    );

  const toggleInspectionEquipment = (equipmentId) => {
    setExpandedInspectionEquipment(prev => ({ ...prev, [equipmentId]: !prev[equipmentId] }));
  };

  const triggerInspection = (schedule) => {
    const task = taskById(schedule.taskId);
    const eq = eqById(schedule.equipmentId);
    if(!task || !eq) { alert("Missing task or equipment for this inspection."); return; }
    const occurrence = String(schedule.nextDueDate || today()).slice(0,10);
    const completedOccurrences = new Set((schedule.completedDueOccurrences||[]).map(x=>String(x).slice(0,10)));
    const skippedOccurrences = new Set((schedule.skippedDueOccurrences||[]).map(x=>String(x).slice(0,10)));
    if(completedOccurrences.has(occurrence) || skippedOccurrences.has(occurrence)) {
      alert(`The ${occurrence} inspection occurrence is already ${completedOccurrences.has(occurrence) ? "completed" : "skipped"}. Advance or edit the assignment before generating another work order.`);
      return;
    }
    const existing = (state.workOrders||[]).find(w =>
      w.woType === "Inspection" &&
      String(w.equipment||w.equipmentId||"") === String(eq.id) &&
      (String(w.inspectionTaskId||"") === String(task.id) || String(w.inspectionTaskName||"").trim().toLowerCase() === String(task.name||"").trim().toLowerCase()) &&
      String(w.inspectionDueOccurrence || w.due || "") === occurrence
    );
    if(existing) {
      alert(`This inspection occurrence already has Work Order ${existing.id} (${existing.status || "existing"}). It will not be generated twice.`);
      return;
    }
    const steps = stepLines(task.steps);
    const iwo = genInspectionWOInfo(eq.id);
    const wo = {
      id:iwo.id, inspectionSequence:iwo.sequence, woType:"Inspection", title:`Inspection - ${task.name}`,
      inspectionTaskName:task.name, equipment:eq.id, equipmentStatus:"Fully Operational", status:"Open", priority:state.settings?.defaultPriority || "Medium",
      created:today(), due:occurrence, completed:"", tech:"", usageReading:"N/A", usageType:"N/A", usageNA:true,
      faultEnabled:true, faultDescription:task.name, problem:task.name, description:task.name,
      workPerformed:buildNumberedStepsText(task.steps), mechanicNotes:task.notes || "",
      inspectionTaskId:task.id, inspectionScheduleId:schedule.id, inspectionDueOccurrence:occurrence,
      inspectionSteps:steps.join("\n"), steps,
      inspectionStepResults:steps.map((step,i)=>({ id:`${genId("STEP")}-${i}`, step, result:"", comment:"" })),
      inspectionAttachments:Array.isArray(task.attachments)?task.attachments:[], partsUsed:[], labor:[],
    };
    dispatch({ type:"ADD_WO", payload:wo });
    dispatch({ type:"UPDATE_INSPECTION_SCHEDULE", payload:{ ...schedule, lastTriggered:today(), lastGeneratedDueDate:occurrence, lastGeneratedWorkOrderId:wo.id } });
    alert(`Inspection Work Order ${wo.id} created.`);
  };

  const updateStep = (idx, value) => {
    setTaskForm(f=>{
      const lines = taskStepRows(f.steps);
      lines[idx] = value;
      return { ...f, steps:lines.join("\n") };
    });
  };
  const addStep = () => setTaskForm(f=>({ ...f, steps:[...taskStepRows(f.steps), ""].join("\n") }));
  const copyInspectionTask = (task) => {
    const clone = { ...task, id:null, name:`Copy of ${task.name||"Inspection Task"}`, created:today() };
    setTaskForm({ ...clone, attachments:Array.isArray(clone.attachments)?clone.attachments:[] });
    setSelectedTask(null);
    setModal("task");
  };
  const removeStep = (idx) => setTaskForm(f=>{
    const lines = taskStepRows(f.steps).filter((_,i)=>i!==idx);
    return { ...f, steps:(lines.length ? lines : [""]).join("\n") };
  });

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexWrap:"wrap" }}>
        <div>
          <h1 style={{ margin:0, fontFamily:T.sans, color:T.text, fontSize:24 }}>Inspections</h1>
          <p style={{ margin:"4px 0 0", fontFamily:T.sans, color:T.subtext, fontSize:13 }}>Create inspection tasks, attach existing inspection sheets, assign them to equipment, and generate Inspection Work Orders by time.</p>
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <Btn variant="secondary" onClick={()=>openTask()}>+ Inspection Task</Btn>
          <Btn variant="secondary" onClick={()=>setShowInspectionLibrary(v=>!v)}>Inspection Tasks Library</Btn>
          <Btn onClick={()=>openSchedule()}>Assign Task to Equipment</Btn>
        </div>
      </div>

      {showInspectionLibrary && <Card title="Inspection Tasks Library" right={<span style={{ fontFamily:T.mono, color:T.muted }}>{tasks.length} tasks</span>}>
        <div style={{ overflowX:"auto" }}>
          <table style={{ width:"100%", borderCollapse:"collapse", fontFamily:T.sans, fontSize:13 }}>
            <thead><tr style={{ background:T.grayLt }}>
              {['Task Name','Frequency','Steps','Attachments','Notes','Actions'].map(h=><th key={h} style={{ textAlign:"left", padding:"10px", borderBottom:`1px solid ${T.border}`, color:T.subtext }}>{h}</th>)}
            </tr></thead>
            <tbody>
              {tasks.length===0 && <tr><td colSpan="6" style={{ padding:16, color:T.muted }}>No inspection tasks yet.</td></tr>}
              {tasks.map(t=>{
                const steps=stepLines(t.steps);
                return <tr key={t.id} onClick={()=>setSelectedTask(t)} style={{ cursor:"pointer", borderBottom:`1px solid ${T.border}`, background:selectedTask?.id===t.id?T.grayLt:"transparent" }}>
                  <td style={{ padding:"10px", fontWeight:700, color:T.text }}>{t.name}</td>
                  <td style={{ padding:"10px", color:T.subtext }}>{t.frequency||"—"}</td>
                  <td style={{ padding:"10px", color:T.subtext }}>{steps.length}</td>
                  <td style={{ padding:"10px", color:T.subtext }}>{(t.attachments||[]).length}</td>
                  <td style={{ padding:"10px", color:T.subtext, maxWidth:260, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{t.notes||"—"}</td>
                  <td style={{ padding:"10px" }}><div style={{ display:"flex", gap:6 }}><Btn variant="secondary" onClick={(e)=>{e.stopPropagation(); openTask(t);}}>Edit</Btn><Btn variant="secondary" onClick={(e)=>{e.stopPropagation(); copyInspectionTask(t);}}>Copy</Btn></div></td>
                </tr>;
              })}
            </tbody>
          </table>
        </div>
        {selectedTask && <div style={{ marginTop:14, border:`1px solid ${T.border}`, borderRadius:14, padding:14, background:T.card }}>
          <div style={{ display:"flex", justifyContent:"space-between", gap:10, flexWrap:"wrap", alignItems:"center" }}>
            <div>
              <div style={{ fontWeight:800, color:T.text }}>{selectedTask.name}</div>
              <div style={{ color:T.subtext, fontSize:12 }}>{selectedTask.frequency||"No frequency"} • {(selectedTask.attachments||[]).length} attachment(s)</div>
            </div>
            <div style={{ display:"flex", gap:8 }}><Btn variant="secondary" onClick={()=>openTask(selectedTask)}>Edit Task</Btn><Btn variant="secondary" onClick={()=>copyInspectionTask(selectedTask)}>Copy Task</Btn></div>
          </div>
          <div style={{ marginTop:12, display:"grid", gap:8 }}>
            {stepLines(selectedTask.steps).length===0 ? <div style={{ color:T.muted }}>No steps added.</div> : stepLines(selectedTask.steps).map((step,i)=>(
              <div key={i} style={{ display:"grid", gridTemplateColumns:"48px minmax(220px,1fr)", gap:8, alignItems:"center", padding:8, border:`1px solid ${T.border}`, borderRadius:10 }}>
                <div style={{ fontWeight:800, color:T.subtext }}>{i+1}.</div>
                <div>{step}</div>
              </div>
            ))}
          </div>
          {(selectedTask.attachments||[]).length>0 && <div style={{ marginTop:12 }}>
            <div style={{ fontWeight:700, marginBottom:6 }}>Attached Inspection Sheets</div>
            <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>{selectedTask.attachments.map(a=><a key={a.id||a.name} href={a.dataUrl||"#"} download={a.name} style={{ color:T.blue, fontSize:13 }}>{a.name}</a>)}</div>
          </div>}
        </div>}
      </Card>}

      <Card title="Inspection Schedule / Triggers" right={<span style={{ fontFamily:T.mono, color:T.muted }}>{filteredSchedules.length} inspections / {inspectionEquipmentRows.length} equipment</span>}>
        <div className="mf-inspection-filters" style={{ display:"flex", gap:10, flexWrap:"wrap", alignItems:"end", marginBottom:12 }}>
          <Field label="Every"><select style={{...inp, minWidth:190}} value={inspectionEveryFilter} onChange={e=>setInspectionEveryFilter(e.target.value)}>{["All","Daily","Weekly","Monthly","Quarterly","Semi-Annual","Annual"].map(x=><option key={x} value={x}>{x}</option>)}</select></Field>
          <Field label="Next Due"><select style={{...inp, minWidth:210}} value={inspectionDueSort} onChange={e=>setInspectionDueSort(e.target.value)}><option value="asc">Next Due Ascending</option><option value="desc">Next Due Descending</option></select></Field>
        </div>
        <div style={{ display:"grid", gap:10 }}>
          {inspectionEquipmentRows.length===0 && <div style={{ padding:16, color:T.muted, border:`1px solid ${T.border}`, borderRadius:12 }}>No inspection schedules match this filter.</div>}
          {inspectionEquipmentRows.map(row=>{
            const equipmentTitle = row.eq?.name || row.eq?.nomenclature || "No nomenclature";
            const isExpanded = !!expandedInspectionEquipment[row.equipmentId];
            return <div key={row.equipmentId} style={{ border:`1px solid ${T.border}`, borderRadius:14, overflow:"hidden", background:T.card }}>
              <button type="button" onClick={()=>toggleInspectionEquipment(row.equipmentId)} style={{ width:"100%", border:"none", background:isExpanded?T.grayLt:"transparent", cursor:"pointer", padding:0, textAlign:"left" }}>
                <div className="mf-inspection-equipment-row" style={{ display:"grid", gridTemplateColumns:"minmax(120px,.7fr) minmax(180px,1fr) 140px 140px 90px", gap:10, alignItems:"center", padding:"12px 14px", color:T.text }}>
                  <div className="mf-inspection-equipment-id" style={{ fontFamily:T.mono, fontWeight:900 }}>{row.eq?.id || row.equipmentId}</div>
                  <div className="mf-inspection-equipment-main">
                    <div className="mf-inspection-equipment-name" style={{ fontWeight:800 }}>{equipmentTitle}</div>
                    <div className="mf-inspection-equipment-count" style={{ color:T.muted, fontSize:12 }}>{row.items.length} assigned inspection{row.items.length===1?"":"s"}{row.overdueCount ? ` • ${row.overdueCount} overdue` : ""}</div>
                  </div>
                  <div className="mf-inspection-equipment-due" style={{ color:T.subtext, fontSize:12 }}><b style={{ color:T.text }}>Next Due:</b><br/><span style={{ fontFamily:T.mono }}>{row.nextDue || "—"}</span></div>
                  <div className="mf-inspection-equipment-task" style={{ color:T.subtext, fontSize:12 }}><b style={{ color:T.text }}>Soonest Task:</b><br/>{taskById(row.items[0]?.taskId)?.name || "—"}</div>
                  <div className="mf-inspection-equipment-toggle" style={{ justifySelf:"end", fontWeight:900, color:T.blue }}>{isExpanded ? "▲" : "▼"}</div>
                </div>
              </button>
              {isExpanded && <div style={{ padding:12, borderTop:`1px solid ${T.border}`, background:T.card }}>
                <div className="mf-inspection-detail-mobile">{row.items.map(s=>{const task=taskById(s.taskId);return <div key={s.id} style={{border:`1px solid ${T.border}`,borderRadius:10,padding:12,marginBottom:10,minWidth:0}}><div style={{fontWeight:800,overflowWrap:"anywhere",marginBottom:9}}>{task?.name||"Missing task"}</div><div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:10,fontSize:12}}>{[["Every",scheduleFrequencyLabel(s)],["Last Inspection",s.lastInspectionDate||s.lastDoneDate||"—"],["Next Inspection",s.nextDueDate||"—"],["Last Triggered",s.lastTriggered||"—"]].map(([label,value])=><div key={label} style={{minWidth:0,overflowWrap:"anywhere"}}><div style={{color:T.muted,fontSize:11}}>{label}</div>{label==="Last Inspection"||label==="Next Inspection"?<button type="button" onClick={()=>openSchedule(s)} style={{padding:"6px 0",border:0,background:"none",color:T.accent,fontWeight:700}}>{value} ✎</button>:<b>{value}</b>}</div>)}</div>{s.notes&&<div style={{fontSize:12,marginTop:9,overflowWrap:"anywhere"}}>{s.notes}</div>}<div style={{display:"flex",gap:7,flexWrap:"wrap",marginTop:12}}><Btn variant="secondary" onClick={()=>triggerInspection(s)}>Trigger WO</Btn><Btn variant="secondary" onClick={()=>openSchedule(s)}>Edit</Btn><Btn variant="danger" onClick={()=>{if(confirm("Delete this inspection assignment?")) dispatch({type:"DELETE_INSPECTION_SCHEDULE",payload:s.id});}}>Delete</Btn></div></div>})}</div>
                <div className="mf-inspection-detail-desktop" style={{ overflowX:"auto" }}> 
                  <table style={{ width:"100%", borderCollapse:"collapse", fontFamily:T.sans, fontSize:13 }}>
                    <thead><tr style={{ background:T.grayLt }}>
                      {["Inspection Task","Every","Last Inspection","Next Inspection","Last Triggered","Notes","Actions"].map(h=><th key={h} style={{ textAlign:"left", padding:"10px", borderBottom:`1px solid ${T.border}`, color:T.subtext }}>{h}</th>)}
                    </tr></thead>
                    <tbody>
                      {row.items.map(s=>{ const task=taskById(s.taskId); return (
                        <tr key={s.id} style={{ borderBottom:`1px solid ${T.border}` }}>
                          <td style={{ padding:"10px", fontWeight:800, color:T.text }}>{task?.name || "Missing task"}</td>
                          <td style={{ padding:"10px", color:T.subtext }}>{scheduleFrequencyLabel(s)}</td>
                          <td style={{ padding:"10px", fontFamily:T.mono, color:T.subtext }}><button type="button" style={{color:T.accent,background:"none",border:0,cursor:"pointer"}} onClick={()=>openSchedule(s)}>{s.lastInspectionDate || s.lastDoneDate || "Set date"} ✎</button></td>
                          <td style={{ padding:"10px", fontFamily:T.mono, color:T.text }}>{s.nextDueDate || "—"}</td>
                          <td style={{ padding:"10px", fontFamily:T.mono, color:T.subtext }}>{s.lastTriggered || "—"}</td>
                          <td style={{ padding:"10px", maxWidth:220, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis", color:T.subtext }}>{s.notes || "—"}</td>
                          <td style={{ padding:"10px" }}><div style={{ display:"flex", gap:6, flexWrap:"wrap" }}><Btn variant="secondary" onClick={()=>triggerInspection(s)}>Trigger WO</Btn><Btn variant="secondary" onClick={()=>openSchedule(s)}>Edit</Btn><Btn variant="danger" onClick={()=>{if(confirm("Delete this inspection assignment?")) dispatch({type:"DELETE_INSPECTION_SCHEDULE", payload:s.id});}}>Delete</Btn></div></td>
                        </tr>
                      );})}
                    </tbody>
                  </table>
                </div>
              </div>}
            </div>;
          })}
        </div>
      </Card>

      {modal==="task" && (
        <Modal title={taskForm.id?"Edit Inspection Task":"New Inspection Task"} maxWidth={940} onClose={()=>setModal(null)}>
          <div style={{ display:"grid", gap:12 }}>
            <Field label="Task Name"><input style={inp} value={taskForm.name||""} onChange={e=>setTaskForm(f=>({...f,name:e.target.value}))} placeholder="e.g. Monthly safety inspection" /></Field>
            <Field label="Default Frequency"><select style={inp} value={taskForm.frequency||"Monthly"} onChange={e=>setTaskForm(f=>({...f,frequency:e.target.value}))}>{["Daily","Weekly","Monthly","Quarterly","Semi-Annual","Annual"].map(x=><option key={x}>{x}</option>)}</select></Field>
            <Field label="Upload Existing Inspection Sheet"><input style={inp} type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,image/*" onChange={e=>addTaskFiles(e.target.files)} /></Field>
            {(taskForm.attachments||[]).length>0 && <div style={{ display:"grid", gap:6 }}>{taskForm.attachments.map(a=><div key={a.id||a.name} style={{ display:"flex", justifyContent:"space-between", gap:10, alignItems:"center", padding:8, border:`1px solid ${T.border}`, borderRadius:10 }}><span style={{ fontSize:13 }}>{a.name}</span><Btn variant="danger" onClick={()=>removeTaskFile(a.id)}>Remove</Btn></div>)}</div>}
            <Field label="Inspection Steps / Checklist"><div style={{ display:"grid", gap:8 }}>
              {taskStepRows(taskForm.steps).map((step,i,arr)=><div key={`step-${i}`} style={{ display:"grid", gridTemplateColumns:"42px minmax(0, 1fr) auto", gap:8, alignItems:"center" }}>
                <b>{i+1}</b><input style={inp} value={step} autoFocus={i===arr.length-1 && step===""} onClick={e=>e.stopPropagation()} onKeyDown={e=>e.stopPropagation()} onChange={e=>updateStep(i,e.target.value)} placeholder="Start typing inspection step..." />
                <Btn variant="danger" onClick={()=>removeStep(i)}>X</Btn>
              </div>)}
              <Btn variant="secondary" onClick={addStep}>+ Add Step Line</Btn>
            </div></Field>
            <Field label="Notes"><textarea style={{...inp,minHeight:70}} value={taskForm.notes||""} onChange={e=>setTaskForm(f=>({...f,notes:e.target.value}))} /></Field>
            <div style={{ display:"flex", justifyContent:"space-between", gap:8 }}>
              <div style={{ display:"flex", gap:8 }}>{taskForm.id ? <Btn variant="danger" onClick={()=>{ if(confirm("Delete this inspection task?")){ dispatch({type:"DELETE_INSPECTION_TASK", payload:taskForm.id}); setModal(null); } }}>Delete</Btn> : <span/>}{taskForm.id ? <Btn variant="secondary" onClick={()=>copyInspectionTask(taskForm)}>Copy</Btn> : null}</div>
              <div style={{ display:"flex", gap:8 }}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={saveTask}>Save Task</Btn></div>
            </div>
          </div>
        </Modal>
      )}

      {modal==="schedule" && (
        <Modal title={scheduleForm.id?"Edit Inspection Assignment":"Assign Inspection Task to Equipment"} maxWidth={880} onClose={()=>setModal(null)}>
          <div style={{ display:"grid", gap:12 }}>
            {scheduleForm.id ? (
              <>
                <Field label="Equipment"><select style={inp} value={scheduleForm.equipmentId} onChange={e=>setScheduleForm(f=>({...f,equipmentId:e.target.value,equipmentIds:e.target.value?[e.target.value]:[]}))}><option value="">Choose equipment...</option>{equipment.map(e=><option key={e.id} value={e.id}>{e.id} — {e.name || e.nomenclature}</option>)}</select></Field>
                <Field label="Inspection Task"><select style={inp} value={scheduleForm.taskId} onChange={e=>setScheduleTask(e.target.value)}><option value="">Choose task...</option>{tasks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></Field>
              </>
            ) : (
              <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(260px, 1fr))", gap:12 }}>
                <Field label={`Equipment (${(scheduleForm.equipmentIds||[]).length} selected)`}>
                  <AssignmentSearchPicker label="equipment" items={equipment} selected={scheduleForm.equipmentIds||[]} equipment={true} onChange={ids=>setScheduleForm(f=>({...f,equipmentIds:ids,equipmentId:ids[0]||""}))}/>
                </Field>
                <Field label={`Inspection Tasks (${(scheduleForm.taskIds||[]).length} selected)`}>
                  <AssignmentSearchPicker label="inspection tasks" items={tasks} selected={scheduleForm.taskIds||[]} equipment={false} onChange={ids=>setScheduleForm(f=>({...f,taskIds:ids,taskId:ids[0]||""}))}/>
                </Field>
              </div>
            )}
            <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(180px, 1fr))", gap:10 }}>
              <Field label="Frequency From Task"><input style={{...inp, background:T.grayLt}} readOnly value={taskById(scheduleForm.taskId)?.frequency || "Choose task first"} /></Field>
              <Field label="Last Inspection Date"><input style={inp} type="date" value={scheduleForm.lastInspectionDate || ""} onChange={e=>setScheduleLastInspectionDate(e.target.value)} /></Field>
              <Field label="Next Inspection Date"><input style={inp} type="date" value={scheduleForm.nextDueDate || ""} onChange={e=>setScheduleForm(f=>({...f,nextDueDate:e.target.value,lastInspectionDate:f.lastInspectionDate}))} /></Field>
            </div>
            <div style={{ marginTop:-4, color:T.muted, fontSize:12 }}>
              Enter the last inspection date to auto-generate the next inspection date from the task frequency, or enter the next inspection date manually.
            </div>
            {!scheduleForm.id && <div style={{ background:T.greenLt, border:`1px solid ${T.green}44`, borderRadius:10, padding:"10px 12px", fontFamily:T.sans, fontSize:12, color:T.subtext }}>
              This will create <b>{((scheduleForm.equipmentIds||[]).length || (scheduleForm.equipmentId?1:0)) * ((scheduleForm.taskIds||[]).length || (scheduleForm.taskId?1:0))}</b> inspection assignment{(((scheduleForm.equipmentIds||[]).length || (scheduleForm.equipmentId?1:0)) * ((scheduleForm.taskIds||[]).length || (scheduleForm.taskId?1:0)))===1?"":"s"}. Existing duplicate equipment/task combinations will be skipped.
            </div>}
            <Field label="Assignment Notes"><textarea style={{...inp,minHeight:70}} value={scheduleForm.notes||""} onChange={e=>setScheduleForm(f=>({...f,notes:e.target.value}))} placeholder="Optional notes for this equipment assignment" /></Field>
            <div style={{ display:"flex", justifyContent:"space-between", gap:8 }}>
              {scheduleForm.id ? <Btn variant="danger" onClick={()=>{ if(confirm("Delete this inspection assignment?")){ dispatch({type:"DELETE_INSPECTION_SCHEDULE", payload:scheduleForm.id}); setModal(null); } }}>Delete</Btn> : <span/>}
              <div style={{ display:"flex", justifyContent:"flex-end", gap:8 }}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={saveSchedule}>{scheduleForm.id?"Save Assignment":"Create Assignment(s)"}</Btn></div>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function equipmentServiceSchedule(state, eq) {
  const present=v=>v!==null && v!==undefined && String(v).trim()!=="";
  const schedules=(state.pmSchedules||[]).filter(s=>String(s.equipmentId)===String(eq.id));
  const completed=(state.workOrders||[]).filter(w=>String(w.equipment||w.equipmentId)===String(eq.id) && /^(completed|closed)$/i.test(w.status||"") && /service|prevent/i.test(w.woType||w.type||""));
  const events=completed.map(w=>({date:w.completed||w.completedDate||w.closedDate||"",hours:w.usageNA?"":w.usageHours,mileage:w.usageNA?"":w.usageMileage}));
  events.push({date:eq.pmBaselineDate||"",hours:eq.usageType!=="mileage"?eq.pmBaselineUsage:"",mileage:eq.usageType==="mileage"?eq.pmBaselineUsage:""});
  schedules.forEach(s=>events.push({date:s.lastDoneDate||"",hours:s.usageType!=="mileage"?s.lastDoneUsage:"",mileage:s.usageType==="mileage"?s.lastDoneUsage:""}));
  events.sort((a,b)=>String(b.date).localeCompare(String(a.date)));
  const latest=events.find(e=>present(e.date)) || events.find(e=>present(e.hours)||present(e.mileage)) || {};
  const next={date:[],hours:[],mileage:[]};
  schedules.forEach(s=>{
    const triggers=Array.isArray(s.triggers)&&s.triggers.length?s.triggers:[{type:s.triggerType==="usage"?(s.usageType||"hours"):"time",nextDueDate:s.nextDueDate,nextDueUsage:s.nextDueUsage}];
    triggers.forEach(t=>{
      const kind=t.type==="usage"?(s.usageType||"hours"):(t.type||"time");
      if(kind==="time"||kind==="date") {const d=t.nextDueDate||s.nextDueDate;if(d)next.date.push(d);}
      else if(next[kind] && present(t.nextDueUsage??s.nextDueUsage) && Number.isFinite(Number(t.nextDueUsage??s.nextDueUsage))) next[kind].push(Number(t.nextDueUsage??s.nextDueUsage));
    });
  });
  const automatic={lastDate:latest.date||"",lastHours:latest.hours??"",lastMileage:latest.mileage??"",nextDate:next.date.sort()[0]||"",nextHours:next.hours.length?Math.min(...next.hours):"",nextMileage:next.mileage.length?Math.min(...next.mileage):""};
  const manual=eq.pmScheduleOverrides||{};
  const values=Object.fromEntries(Object.entries(automatic).map(([key,value])=>[key,present(manual[key])?manual[key]:value]));
  return {automatic,values,manual,taskCount:schedules.length};
}

function pmScheduleReportHTML(state) {
  const h=htmlEscape;
  const equipment=[...(state.equipment||[])].sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  const keys=["lastDate","lastHours","lastMileage","nextDate","nextHours","nextMileage"];
  const rows=equipment.map(eq=>{
    const row=equipmentServiceSchedule(state,eq);
    const cells=keys.map(key=>{
      const value=row.values[key];
      const manual=row.manual[key]!==undefined&&row.manual[key]!=="";
      return `<td class="${key.endsWith("Date")?"date":"number"}">${value===""||value==null?"—":h(key.endsWith("Date")?String(value):Number(value).toLocaleString(undefined,{maximumFractionDigits:2}))}${manual?'<small>Manual</small>':""}</td>`;
    }).join("");
    return `<tr><td><b>${h(eq.id||"")}</b></td><td>${h(eq.name||eq.nomenclature||"Equipment")}</td>${cells}</tr>`;
  }).join("");
  return `<!doctype html><html><head><meta charset="utf-8"><title>Preventive Maintenance Schedule</title><style>
  *{box-sizing:border-box}body{font-family:Arial,sans-serif;color:#172033;margin:24px;font-size:11px}h1{font-size:22px;margin:8px 0}.company{font-size:14px;font-weight:bold}.meta,.note{color:#475569;line-height:1.5;margin:10px 0}table{width:100%;border-collapse:collapse;table-layout:fixed}th,td{border:1px solid #94a3b8;padding:7px 6px;overflow-wrap:anywhere;vertical-align:top}th{background:#e2e8f0;font-size:10px}.last{background:#dbeafe}.next{background:#dcfce7}tbody tr:nth-child(even){background:#f8fafc}.number{text-align:right;font-variant-numeric:tabular-nums}.date{text-align:center}small{display:block;font-size:8px;color:#475569;margin-top:3px}thead{display:table-header-group}tr{break-inside:avoid}button{padding:10px 16px;margin-right:8px;cursor:pointer}.actions{margin:16px 0}@page{size:letter landscape;margin:.35in}@media print{body{margin:0;font-size:9px}.actions{display:none}th,td{padding:5px 4px}*{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
  </style></head><body><div class="company">${h(state.settings?.companyName||"MaintForge")}</div><h1>Preventive Maintenance Schedule</h1><div class="meta">${h(state.settings?.siteName||"")} · Generated ${h(new Date().toLocaleString())} · ${equipment.length} equipment</div><div class="note">Last service is based on recorded service history and baselines. Next service is the earliest assigned date, hours and mileage; any trigger can become due first and values may come from different tasks. Manual values are marked. A dash means no recorded value—not that maintenance is unnecessary.</div><table><colgroup><col style="width:10%"><col style="width:24%"><col span="6" style="width:11%"></colgroup><thead><tr><th rowspan="2">Equipment #</th><th rowspan="2">Equipment Name</th><th colspan="3" class="last">Last Service</th><th colspan="3" class="next">Next Service</th></tr><tr><th>Date</th><th>Hours</th><th>Mileage</th><th>Date</th><th>Hours</th><th>Mileage</th></tr></thead><tbody>${rows||'<tr><td colspan="8">No equipment recorded.</td></tr>'}</tbody></table><div class="actions"><button onclick="window.print()">Print / Save PDF</button><button onclick="window.close()">Close</button></div></body></html>`;
}
function printPMSchedule(state) {
  const html=pmScheduleReportHTML(state);
  const win=window.open("","_blank","width=1200,height=800");
  if(!win)return alert("Please allow pop-ups to print the maintenance schedule.");
  win.document.write(html);win.document.close();win.focus();
}
function ReportPMSchedule({state}) {
  return <EquipmentPMSchedule state={state} readOnly={true}/>;
}

function updatePMCellOverride(state, eq, key, raw) {
  const allowed=["lastDate","lastHours","lastMileage","nextDate","nextHours","nextMileage"];
  if(!allowed.includes(key))return {error:"Unknown schedule field."};
  const value=String(raw??"").trim();
  const overrides={...(eq.pmScheduleOverrides||{})};
  if(!value) {delete overrides[key];return {overrides};}
  if(key.endsWith("Date")?!isValidISODate(value):(!Number.isFinite(Number(value))||Number(value)<0))return {error:"Enter a valid date or a nonnegative reading."};
  overrides[key]=key.endsWith("Date")?value:Number(value);
  const lastKey=key.replace(/^next/,"last");
  const last=overrides[lastKey]??equipmentServiceSchedule(state,eq).automatic[lastKey];
  if(key.startsWith("next")&&last!==""&&last!=null&&overrides[key]<last)return {error:"Next service cannot be earlier than last service."};
  return {overrides};
}
function localPMDate() {
  const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
}
function manualPMScheduleWarnings(state, asOf=localPMDate()) {
  return (state.equipment||[]).flatMap(eq=>{
    const manual=eq.pmScheduleOverrides||{};
    const current=currentWorkOrderUsage(state,eq.id);
    return [["nextDate","date",asOf],["nextHours","hours",current.hours],["nextMileage","mileage",current.mileage]].flatMap(([key,label,reading])=>{
      const target=manual[key];
      if(target===undefined||target===null||String(target).trim()===""||reading==="")return [];
      const due=key==="nextDate"?isValidISODate(String(target))&&String(target)<=asOf:Number.isFinite(Number(target))&&Number(target)>=0&&Number(reading)>=Number(target);
      return due?[{id:`MANUAL-PM:${encodeURIComponent(String(eq.id))}:${key}:${encodeURIComponent(String(target))}`,equipmentId:eq.id,type:"pm",manualPMSchedule:true,msg:`PM due — ${eq.id} ${eq.name||eq.nomenclature||""}: manual service ${label} ${target} reached.`,target,key}]:[];
    });
  });
}
function ManualPMWarning({state}) {
  const warnings=manualPMScheduleWarnings(state);
  if(!warnings.length)return null;
  return <div role="alert" style={{background:T.redLt,border:`1px solid ${T.red}`,borderRadius:8,padding:"12px 16px",marginBottom:16,color:T.red}}><b>⚠ Preventative maintenance due — manual schedule</b>{warnings.map(w=><div key={w.id} style={{fontSize:12,marginTop:5}}>{w.msg}</div>)}<div style={{fontSize:11,marginTop:7}}>Review the service and update its next-service target when completed.</div></div>;
}


// Keep uncommitted spreadsheet edits separate from saved records, scoped to this user/workspace.
function useSpreadsheetDrafts(storageKey) {
  const [drafts,setDrafts]=useState(()=>{
    try { const saved=JSON.parse(localStorage.getItem(storageKey)||"{}"); return saved&&typeof saved==="object"&&!Array.isArray(saved)?saved:{}; }
    catch { return {}; }
  });
  const current=useRef(drafts);
  const [storageError,setStorageError]=useState("");
  const change=update=>{
    const next=typeof update==="function"?update(current.current):update;
    current.current=next;
    try { if(Object.keys(next).length)localStorage.setItem(storageKey,JSON.stringify(next));else localStorage.removeItem(storageKey);setStorageError(""); }
    catch { setStorageError("Draft recovery is unavailable in this browser. Save your entries before leaving this page."); }
    setDrafts(next);
  };
  useEffect(()=>{
    const warn=event=>{if(Object.keys(current.current).length){event.preventDefault();event.returnValue="";}};
    window.addEventListener("beforeunload",warn);
    return ()=>window.removeEventListener("beforeunload",warn);
  },[]);
  return [drafts,change,current,storageError];
}
function SpreadsheetSyncNotice({syncStatus,lastSaveError,onRetrySave}) {
  if(syncStatus==="error")return <div role="alert" style={{padding:10,marginBottom:10,background:T.redLt,color:T.red,fontSize:12}}>Changes are awaiting an account save. Keep this page open. {lastSaveError?.message} {onRetrySave&&<button type="button" onClick={onRetrySave}>Retry Save</button>}</div>;
  return <div role="status" aria-live="polite" style={{fontSize:12,marginBottom:10,color:syncStatus==="saved"?T.green:T.subtext}}>{syncStatus==="saving"?"Saving changes to your account…":syncStatus==="saved"?"✓ Saved to your account.":""}</div>;
}
function spreadsheetDraftScope(state) {
  return JSON.stringify([state.currentUser?.id||"",state.ownerUserId||state.organizationOwnerId||"",state.activeLocationId||""]);
}
function usageLocalDate(now=new Date()) {
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:"America/Puerto_Rico",year:"numeric",month:"2-digit",day:"2-digit"}).formatToParts(now);
  const part=name=>parts.find(p=>p.type===name).value;
  return `${part("year")}-${part("month")}-${part("day")}`;
}
function usageWeek(date=usageLocalDate(),offset=0) {
  const d=new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7)+offset*7);
  const start=d.toISOString().slice(0,10);
  d.setUTCDate(d.getUTCDate()+6);
  return {start,end:d.toISOString().slice(0,10)};
}
function weeklyUsageProgress(logs,eq,week) {
  const fields=(eq.usageType||"hours")==="both"?["hours","mileage"]:[eq.usageType==="mileage"?"mileage":"hours"];
  const valid=value=>value!==null&&value!==undefined&&String(value).trim()!==""&&Number.isFinite(Number(value))&&Number(value)>=0;
  const relevant=logs.filter(l=>String(l.equipmentId)===String(eq.id)&&String(l.date||"").slice(0,10)>=week.start&&String(l.date||"").slice(0,10)<=week.end);
  const checked=fields.filter(field=>relevant.some(l=>valid(l[field])));
  return {complete:checked.length===fields.length,checked:checked.length,total:fields.length,lastDate:relevant.filter(l=>fields.some(field=>valid(l[field]))).map(l=>String(l.date).slice(0,10)).sort().at(-1)||""};
}

function EquipmentPMSchedule({state,dispatch,readOnly=false,draftScope=""}) {
  const [search,setSearch]=useState("");
  const [collapsed,setCollapsed]=useState(false);
  const [drafts,setDrafts,draftsRef,storageError]=useSpreadsheetDrafts("maintforge.pm-grid.v1:"+(draftScope||spreadsheetDraftScope(state)));
  const [errors,setErrors]=useState({});
  const [savedMessage,setSavedMessage]=useState("");
  const equipment=(state.equipment||[]).filter(e=>`${e.id} ${e.name||e.nomenclature||""}`.toLowerCase().includes(search.toLowerCase())).sort((a,b)=>String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  const cellId=(eq,key)=>JSON.stringify([eq.id,key]);
  const saveCell=(eq,key,badInput=false)=>{
    const id=cellId(eq,key);
    if(!Object.hasOwn(draftsRef.current,id))return;
    const result=badInput?{error:"Enter a valid value."}:updatePMCellOverride(state,eq,key,draftsRef.current[id]);
    if(result.error){setErrors(prev=>({...prev,[id]:result.error}));return;}
    // Patch only this field in the reducer so consecutive cell saves cannot overwrite each other.
    dispatch({type:"SET_PM_SCHEDULE_CELL",payload:{id:eq.id,key,value:result.overrides[key]}});
    setDrafts(prev=>{const next={...prev};delete next[id];return next;});
    setErrors(prev=>({...prev,[id]:""}));setSavedMessage(`Schedule for ${eq.id} queued for account saving.`);
  };
  const cell={padding:"10px 12px",border:`1px solid ${T.border}`,verticalAlign:"middle"};
  const header={...cell,fontSize:10,fontWeight:800,textTransform:"uppercase",letterSpacing:.5,whiteSpace:"nowrap",background:T.grayLt,color:T.subtext};
  const reading=(row,key)=>{
    const value=row.values[key];
    const manual=row.manual[key]!==undefined&&row.manual[key]!=="";
    const text=value===""||value==null?"—":key.endsWith("Date")?String(value):Number(value).toLocaleString(undefined,{maximumFractionDigits:2});
    return <><span style={{fontVariantNumeric:"tabular-nums",fontWeight:600}}>{text}</span>{manual&&<div style={{fontSize:9,color:T.accent,marginTop:3,fontWeight:700}}>MANUAL</div>}</>;
  };
  return <Card style={{marginBottom:20}}>
    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap"}}>
      <div><h3 style={{margin:0,fontSize:16}}>Preventive Maintenance Schedule</h3><div style={{fontSize:11,color:T.muted,marginTop:4}}>{(state.equipment||[]).length} equipment · Last and next service</div></div>
      <div style={{display:"flex",gap:8,flexWrap:"wrap"}}><Btn variant="secondary" onClick={()=>printPMSchedule(state)}>Print Full Schedule / PDF</Btn>
      <button type="button" aria-expanded={!collapsed} aria-controls="equipment-pm-schedule-grid" onClick={()=>setCollapsed(v=>!v)} style={{padding:"8px 12px",border:`1px solid ${T.border}`,borderRadius:7,background:T.grayLt,color:T.text,cursor:"pointer",fontWeight:700}}>{collapsed?"＋ Expand":"− Minimize"}</button></div>
    </div>
    <div id="equipment-pm-schedule-grid" hidden={collapsed}>
      <p style={{fontSize:12,color:T.subtext,lineHeight:1.5}}>System values update from service history and assigned tasks. Manual entries are marked below. Next service shows the earliest due date, hours, and mileage; any trigger can become due first.</p>
      <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:12,flexWrap:"wrap",marginBottom:12}}><input aria-label="Search maintenance schedule" style={{...inp,maxWidth:360}} placeholder="Search equipment number or name" value={search} onChange={e=>setSearch(e.target.value)}/><span style={{fontSize:11,color:T.muted}}>{equipment.length} shown · {readOnly?"Full report includes every equipment item":"Enter, ✓, or leave a cell to save · Drafts kept as you type · Blank uses system value"}</span></div>
      <div className="mf-spreadsheet-scroll" role="region" aria-label="Equipment maintenance schedule spreadsheet" tabIndex={0} style={{overflowX:"auto",border:`1px solid ${T.border}`,borderRadius:8}}>
        <table className="mf-spreadsheet" style={{width:"100%",minWidth:1190,borderCollapse:"collapse",fontSize:12,background:T.card}}>
          <thead><tr><th scope="col" rowSpan={2} style={{...header,textAlign:"left"}}>Equipment #</th><th scope="col" rowSpan={2} style={{...header,textAlign:"left",minWidth:180}}>Equipment Name</th><th scope="colgroup" colSpan={3} style={{...header,textAlign:"center",background:T.accentLt,color:T.accent}}>Last Service</th><th scope="colgroup" colSpan={3} style={{...header,textAlign:"center",background:T.greenLt,color:T.green}}>Next Service</th></tr>
          <tr>{["Last","Next"].flatMap(group=>["Date","Hours","Mileage"].map(label=><th key={group+label} scope="col" style={{...header,textAlign:label==="Date"?"center":"right"}}>{label}</th>))}</tr></thead>
          <tbody>{equipment.map((eq,index)=>{const row=equipmentServiceSchedule(state,eq);return <tr key={eq.id} style={{background:index%2?T.grayLt:T.card}}>
            <th scope="row" style={{...cell,textAlign:"left",fontFamily:T.mono,whiteSpace:"nowrap",color:T.accent}}>{eq.id}</th>
            <td style={{...cell,minWidth:180,maxWidth:260,overflowWrap:"anywhere",fontWeight:600}}>{eq.name||eq.nomenclature||"Equipment"}</td>
            {["lastDate","lastHours","lastMileage","nextDate","nextHours","nextMileage"].map(key=><td key={key} style={{...cell,textAlign:key.endsWith("Date")?"center":"right",whiteSpace:"nowrap",minWidth:key.endsWith("Date")?115:85}}>{readOnly?reading(row,key):(()=>{const id=cellId(eq,key);const dirty=Object.hasOwn(drafts,id);return <div>
              <div style={{display:"flex",alignItems:"center",gap:3}}>
                <input aria-label={`${eq.id} ${key}`} aria-invalid={!!errors[id]} style={{...inp,width:key.endsWith("Date")?140:90,padding:"6px 5px",borderColor:errors[id]?T.red:dirty?T.amber:T.border}} type={key.endsWith("Date")?"date":"number"} min={key.endsWith("Date")?undefined:0} step="any" value={dirty?drafts[id]:String(row.values[key]??"")} onChange={e=>{const raw=e.target.value;setDrafts(prev=>({...prev,[id]:raw}));setErrors(prev=>({...prev,[id]:""}));}} onKeyDown={e=>{if(e.key==="Enter"){e.preventDefault();saveCell(eq,key,e.currentTarget.validity.badInput);}else if(e.key==="Escape"){e.preventDefault();setDrafts(prev=>{const next={...prev};delete next[id];return next;});setErrors(prev=>({...prev,[id]:""}));}}} onBlur={e=>saveCell(eq,key,e.currentTarget.validity.badInput)}/>
                <button type="button" disabled={!dirty} aria-label={`Save ${eq.id} ${key}`} onMouseDown={e=>e.preventDefault()} onClick={()=>saveCell(eq,key)} style={{border:0,background:"transparent",color:dirty?T.accent:T.muted,cursor:dirty?"pointer":"default",padding:4}}>✓</button>
              </div>
              {row.manual[key]!==undefined&&<div style={{fontSize:9,color:T.accent}}>MANUAL</div>}
              {errors[id]&&<div role="alert" style={{fontSize:11,color:T.red,whiteSpace:"normal",marginTop:4}}>{errors[id]}</div>}
            </div>;})()}</td>)}

          </tr>;})}{!equipment.length&&<tr><td colSpan={8} style={{...cell,padding:24,textAlign:"center",color:T.muted}}>No matching equipment.</td></tr>}</tbody>
        </table>
      </div>
    </div>
    <div role="status" aria-live="polite" style={{fontSize:11,color:T.subtext,marginTop:savedMessage?8:0}}>{savedMessage}</div>{storageError&&<div role="alert" style={{color:T.red,fontSize:12}}>{storageError}</div>}
  </Card>;
}

function PM({ state, dispatch, syncStatus="idle", lastSaveError=null, onRetrySave, draftScope="" }) {
  const [section,setSection]=useState("tasks");
  const [modal, setModal]         = useState(null); /* null | "edit" | "schedule" | "manualTrigger" */
  const [form, setForm]           = useState({});
  const blankPMScheduleForm = () => ({ equipmentId:"", equipmentIds:[], taskId:"", taskIds:[], task:"", triggerType:"time", timeInterval:"", timeUnit:"months", usageInterval:"", usageType:"hours", lastDoneDate:today(), lastDoneUsage:"" });
  const [schForm, setSchForm]     = useState(blankPMScheduleForm());
  const [manualForm, setManualForm] = useState({ equipmentId:"", taskId:"" });
  const blankServiceWOForm = () => ({ equipmentId:"", description:"", priority:state.settings?.defaultPriority || "Medium", due:"", tech:"", usage:"" });
  const [serviceWOForm, setServiceWOForm] = useState(blankServiceWOForm());
  const [taskModal, setTaskModal] = useState(false);
  const [editTaskId, setEditTaskId] = useState(null);
  const blankTaskForm = () => ({ name:"", description:"", steps:[""], stepNotes:[""], parts:[{name:"",qty:"",unit:"ea"}], triggers:[{type:"time",timeInterval:"",timeUnit:"months",usageInterval:"",usageType:"hours",usageMode:"every"}] });
  const [taskForm, setTaskForm]   = useState(blankTaskForm());
  const [showTaskLib, setShowTaskLib] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState(null);
  const [autoFired, setAutoFired]     = useState(false);
  const [expandedPMEquipment, setExpandedPMEquipment] = useState({});

  const F  = k => e => setForm(f=>({...f,[k]:e.target.value}));
  const SF = k => e => setSchForm(f=>({...f,[k]:e.target.value}));

  // PM paste cleanup: some PDF/manual text pastes into Chrome without spaces.
  // This repairs common maintenance words while preserving normal pasted text.
  const pmPasteWords = new Set([
    "a","about","above","adjust","after","air","all","and","annual","as","axle","battery","belt","blades","bolts","brake","brakes","brakepads","brakeshoes","cable","cap","change","check","clean","condition","conditions","coolant","daily","damage","deck","diesel","dirty","drain","drive","each","engine","equipment","every","filter","filters","fluid","for","front","fuel","grease","hose","hoses","hour","hours","hydraulic","in","inspect","inspection","install","level","levels","lines","lubricate","mower","oil","or","parking","parts","pressure","pump","radiator","rear","replace","required","safety","service","shoe","shoes","steering","system","the","tighten","tire","tires","to","torque","transmission","wear","wheel","wheels","with","worn","visually","water"
  ]);

  const splitPMRun = (run) => {
    const lower = String(run || "").toLowerCase();
    if(lower.length < 12) return run;
    const memo = {};
    const solve = (idx) => {
      if(idx >= lower.length) return [];
      if(memo[idx] !== undefined) return memo[idx];
      let best = null;
      for(let end = Math.min(lower.length, idx + 16); end > idx; end--) {
        const word = lower.slice(idx, end);
        if(!pmPasteWords.has(word)) continue;
        const rest = solve(end);
        if(rest !== null) {
          const candidate = [run.slice(idx, end), ...rest];
          if(!best || candidate.join("").length > best.join("").length) best = candidate;
        }
      }
      memo[idx] = best;
      return best;
    };
    const parts = solve(0);
    return parts && parts.join("").length === run.length ? parts.join(" ") : run;
  };

  const cleanPMPasteText = (value="") => String(value || "")
    .replace(/\u00a0/g, " ")
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .replace(/([.!?])(?=[A-Za-z])/g, "$1 ")
    .replace(/([,)])(?=[A-Za-z])/g, "$1 ")
    .replace(/([A-Za-z]{12,})/g, m => splitPMRun(m))
    .replace(/\bbrake pads?\b/gi, m => m)
    .replace(/brake shoes/gi, "brake shoes")
    .replace(/\bindusty\b/gi, "in dusty")
    .replace(/\s+/g, " ")
    .trim();

  const pasteIntoText = (setter) => (e) => {
    const raw = e.clipboardData?.getData("text/plain");
    if(raw == null) return;
    e.preventDefault();
    const text = cleanPMPasteText(raw);
    const el = e.currentTarget;
    const start = el.selectionStart ?? String(el.value||"").length;
    const end = el.selectionEnd ?? start;
    const next = String(el.value||"").slice(0,start) + text + String(el.value||"").slice(end);
    setter(next);
    requestAnimationFrame(()=>{ try { el.selectionStart = el.selectionEnd = start + text.length; } catch(_) {} });
  };

  const pmTasks  = state.pmTasks    || [];
  const assignedTaskDetails = r => { const task=pmTasks.find(t=>String(t.id)===String(r.taskId)); const steps=normalizeStepLines(task?.steps); return <details style={{marginTop:6}}><summary style={{cursor:"pointer",color:T.accent,fontWeight:700}}>{r.taskName} — View steps</summary>{steps.length?<ol style={{paddingLeft:20,whiteSpace:"normal"}}>{steps.map((step,i)=><li key={i}>{step}{task?.stepNotes?.[i]&&<div style={{color:T.muted}}>{task.stepNotes[i]}</div>}</li>)}</ol>:<div>No saved steps.</div>}</details>; };
  const maintainableAssets = [
    ...(state.equipment||[]),
    ...(state.equipment||[]).flatMap(parent=>(parent.attachments||[]).map(at=>({...at,name:at.name||at.nomenclature,parentId:parent.id,parentName:parent.name,assetType:"Attachment"})))
  ];
  const schedules = state.pmSchedules || [];
  const selectedLibraryTask = pmTasks.find(t=>t.id===selectedTaskId) || pmTasks[0] || null;

  /* Compute next due date */
  const nextDueDate = (lastDate, intervalVal, unit) => {
    if(!lastDate||!intervalVal) return "";
    const d = new Date(String(lastDate).slice(0,10)+"T12:00:00Z");
    const n = +intervalVal;
    if(unit==="days")   d.setUTCDate(d.getUTCDate()+n);
    if(unit==="weeks")  d.setUTCDate(d.getUTCDate()+n*7);
    if(unit==="months") d.setUTCMonth(d.getUTCMonth()+n);
    if(unit==="years")  d.setUTCFullYear(d.getUTCFullYear()+n);
    return d.toISOString().split("T")[0];
  };

  const normalizeTaskTriggers = (taskOrSchedule) => {
    const raw = Array.isArray(taskOrSchedule?.triggers) && taskOrSchedule.triggers.length
      ? taskOrSchedule.triggers
      : [{
          type: taskOrSchedule?.triggerType === "usage" ? (taskOrSchedule?.usageType || "hours") : "time",
          timeInterval: taskOrSchedule?.timeInterval || "",
          timeUnit: taskOrSchedule?.timeUnit || "months",
          usageInterval: taskOrSchedule?.usageInterval || "",
          usageMode: "every",
        }];
    return raw
      .map(t=>({
        type: t.type || "time",
        timeInterval: t.timeInterval || "",
        timeUnit: t.timeUnit || "months",
        usageInterval: t.usageInterval || "",
        usageMode: t.usageMode || "every",
        nextDueDate: t.nextDueDate || "",
        nextDueUsage: t.nextDueUsage || "",
      }))
      .filter(t=> t.type==="time" ? !!t.timeInterval : !!t.usageInterval);
  };

  const currentUsageFor = (equipmentId, type="hours") => {
    const logs = (state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(equipmentId));
    const eq = (state.equipment||[]).find(e=>String(e.id)===String(equipmentId)) ||
      (state.equipment||[]).flatMap(parent=>(parent.attachments||[]).map(at=>({...at,parentId:parent.id}))).find(a=>String(a.id)===String(equipmentId)) || {};
    const key = type === "mileage" ? "mileage" : "hours";
    const equipmentCurrent = type === "mileage" ? +(eq.currentMileage||eq.mileage||0) : +(eq.currentHours||eq.hours||0);
    const baseline = +(eq.pmBaselineUsage||0);
    return Math.max(...logs.map(l=>+(l[key]||0)), equipmentCurrent, baseline, 0);
  };

  const buildScheduleTriggers = (triggers, lastDate, lastUsage) => normalizeTaskTriggers({triggers}).map(t=>{
    if(t.type === "time") return { ...t, nextDueDate: nextDueDate(lastDate, t.timeInterval, t.timeUnit), nextDueUsage:"" };
    const base = +(lastUsage || 0);
    return { ...t, nextDueDate:"", nextDueUsage: t.usageMode==="at" ? +(t.usageInterval||0) : base + +(t.usageInterval||0) };
  });

  const advanceScheduleTriggers = (sch, doneDate=today(), doneUsage=null) => normalizeTaskTriggers(sch).map(t=>{
    if(t.type === "time") return { ...t, nextDueDate: nextDueDate(doneDate, t.timeInterval, t.timeUnit), nextDueUsage:"" };
    const usage = doneUsage ?? currentUsageFor(sch.equipmentId, t.type);
    return { ...t, nextDueDate:"", nextDueUsage: t.usageMode==="at" ? +(t.usageInterval||0) : usage + +(t.usageInterval||0) };
  });

  /* Check if a schedule should trigger. Supports multiple triggers on the same PM task. */
  const shouldTrigger = (sch) => {
    try {
      if(!sch.equipmentId) return false;
      const alreadyOpen = state.workOrders.some(w=>
        w.equipment===sch.equipmentId &&
        w.scheduleId===sch.id &&
        (!["Completed","Closed","Cancelled","Canceled"].includes(w.status))
      );
      if(alreadyOpen) return false;
      const triggersToCheck = normalizeTaskTriggers(sch);
      return triggersToCheck.some(t=>{
        if(t.type==="time") {
          const dueDate = t.nextDueDate || sch.nextDueDate;
          return !!dueDate && today() >= dueDate;
        }
        const usage = currentUsageFor(sch.equipmentId, t.type);
        const dueUsage = t.nextDueUsage || sch.nextDueUsage;
        return !!dueUsage && usage >= +dueUsage;
      });
    } catch(e) { /* swallow any errors in trigger check */ }
    return false;
  };

  const hasActivePMWorkOrder = (sch) => (state.workOrders||[]).some(w =>
    w.woType==="Service" &&
    (String(w.scheduleId||"")===String(sch.id||"") || (w.pmScheduleIds||[]).some(id=>String(id)===String(sch.id))) &&
    w.status!=="Completed"
  );
  const triggered = schedules.filter(s=>!hasActivePMWorkOrder(s) && shouldTrigger(s));

  /* PM auto-generation is handled once at the App level so it works from every tab and does not duplicate WOs. */
  useEffect(()=>{
    if(!autoFired && triggered.length>0) setAutoFired(true);
  }, [autoFired, triggered.length]);

  /* PM status buckets */
  const byStatus = { Overdue:[], "Due Soon":[], OK:[] };
  state.preventiveMaintenance.forEach(pm=>{
    const eq = state.equipment.find(e=>e.id===pm.equipment);
    (byStatus[pm.status]||byStatus.OK).push({...pm, eqName:eq?.name||pm.equipment});
  });

  const markDone = pm => {
    dispatch({type:"UPDATE_PM", payload:{...pm, lastDone:today(), status:"OK"}});
    /* If this PM item is linked to a schedule, advance the schedule */
    if(pm.scheduleId) {
      const sch = schedules.find(s=>s.id===pm.scheduleId);
      if(sch) {
        const logs    = (state.usageLogs||[]).filter(l=>l.equipmentId===sch.equipmentId);
        const curUsage = sch.usageType==="mileage"
          ? Math.max(...logs.map(l=>+(l.mileage||0)), 0)
          : Math.max(...logs.map(l=>+(l.hours||0)), 0);
        dispatch({type:"UPDATE_PM_SCHEDULE", payload:{
          ...sch,
          lastDoneDate:today(), lastDoneUsage:curUsage,
          nextDueDate:  nextDueDate(today(), sch.timeInterval, sch.timeUnit),
          nextDueUsage: sch.usageInterval ? curUsage+(+sch.usageInterval) : sch.nextDueUsage,
        }});
      }
    }
  };
  const openEdit = pm => { setForm({...pm}); setModal("edit"); };
  const save = () => { dispatch({type:"UPDATE_PM", payload:form}); setModal(null); };

  const getTaskTriggerSettings = (task) => {
    const triggers = normalizeTaskTriggers(task);
    const timeTrig  = triggers.find(t=>t.type==="time") || null;
    const usageTrig = triggers.find(t=>t.type==="hours" || t.type==="mileage") || null;
    const triggerType = timeTrig && usageTrig ? "both" : usageTrig ? "usage" : "time";
    return {
      triggers,
      triggerType,
      timeInterval: timeTrig?.timeInterval || "",
      timeUnit: timeTrig?.timeUnit || "months",
      usageInterval: usageTrig?.usageInterval || "",
      usageType: usageTrig?.type==="mileage" ? "mileage" : "hours",
    };
  };

  const describeTaskTriggers = (task) => {
    const triggers = (task?.triggers||[]).filter(Boolean);
    if(triggers.length===0) return "No trigger saved on this task yet.";
    return triggers.map(t=>{
      if(t.type==="time") return `Every ${t.timeInterval||"—"} ${t.timeUnit||"months"}`;
      if(t.type==="hours") return `${t.usageMode==="at"?"At":"Every"} ${t.usageInterval||"—"} engine hours`;
      if(t.type==="mileage") return `${t.usageMode==="at"?"At":"Every"} ${t.usageInterval||"—"} miles`;
      return "Trigger saved";
    }).join(" • ");
  };

  const getSelectedValues = (event) => Array.from(event.target.selectedOptions || []).map(o=>o.value).filter(Boolean);

  const saveSchedule = () => {
    const isEditingSchedule = !!schForm.id;
    const equipmentIds = isEditingSchedule
      ? [schForm.equipmentId].filter(Boolean)
      : [...new Set(((schForm.equipmentIds || []).length ? schForm.equipmentIds : [schForm.equipmentId]).filter(id=>id!=null&&id!=="").map(String))];
    const taskIds = isEditingSchedule
      ? [schForm.taskId].filter(Boolean)
      : [...new Set(((schForm.taskIds || []).length ? schForm.taskIds : [schForm.taskId]).filter(id=>id!=null&&id!=="").map(String))];
    if(!equipmentIds.length) return alert("Select at least one equipment item.");
    if(!taskIds.length) return alert("Pick at least one named PM task first. The trigger is controlled by each task.");

    const makePayload = (equipmentId, taskId, existingId=null) => {
      const selectedTask = pmTasks.find(t=>String(t.id)===String(taskId));
      if(!selectedTask) return null;
      const trig = getTaskTriggerSettings(selectedTask);
      const schedulePayload = { ...schForm, equipmentId, taskId, equipmentIds:undefined, taskIds:undefined, task:selectedTask.name, ...trig };
      const baselineEq = maintainableAssets.find(e=>String(e.id)===String(equipmentId)) || {};
      const baselineDate = schedulePayload.lastDoneDate || baselineEq.pmBaselineDate || schedulePayload.created || today();
      const baselineUsage = schedulePayload.lastDoneUsage !== undefined && schedulePayload.lastDoneUsage !== "" ? schedulePayload.lastDoneUsage : (baselineEq.pmBaselineUsage || 0);
      const nextTriggers = buildScheduleTriggers(schedulePayload.triggers, baselineDate, baselineUsage);
      const nextDate  = nextTriggers.find(t=>t.type==="time")?.nextDueDate || "";
      const nextUsage = nextTriggers.find(t=>t.type==="hours"||t.type==="mileage")?.nextDueUsage || "";
      return {
        ...schedulePayload,
        id:existingId || genId("SCH"),
        triggers:nextTriggers,
        lastDoneDate:schedulePayload.lastDoneDate || baselineEq.pmBaselineDate || "",
        lastDoneUsage:schedulePayload.lastDoneUsage !== undefined && schedulePayload.lastDoneUsage !== "" ? schedulePayload.lastDoneUsage : (baselineEq.pmBaselineUsage || ""),
        nextDueDate:nextDate,
        nextDueUsage:nextUsage,
        created:schForm.created || today(),
        updated:today(),
      };
    };

    if(isEditingSchedule) {
      const payload = makePayload(equipmentIds[0], taskIds[0], schForm.id);
      if(!payload) return alert("Pick a valid PM task.");
      if(schedules.some(row=>String(row.id)!==String(payload.id) && pmAssignmentKey(row)===pmAssignmentKey(payload))) return alert("This PM task is already assigned to that equipment. Choose a different equipment/task combination.");
      dispatch({type:"UPDATE_PM_SCHEDULE", payload});
    } else {
      const assignments=[];
      const keys=new Set(schedules.map(pmAssignmentKey));
      let added = 0;
      let skipped = 0;
      equipmentIds.forEach(equipmentId => {
        taskIds.forEach(taskId => {
          const payload = makePayload(equipmentId, taskId);
          if(!payload) return;
          const exists = keys.has(pmAssignmentKey(payload));
          if(exists) { skipped += 1; return; }
          assignments.push(payload);
          keys.add(pmAssignmentKey(payload));
          added += 1;
        });
      });
      if(!added) { alert("Those PM task assignments already exist."); return; }
      dispatch({type:"ADD_PM_SCHEDULES",payload:assignments});
      if(skipped) alert(`${added} PM assignment${added===1?"":"s"} added. ${skipped} duplicate${skipped===1?"":"s"} skipped.`);
    }
    setModal(null);
    setSchForm(blankPMScheduleForm());
  };

  const buildTaskStepsText = (task) => buildNumberedStepsText(task?.steps);

  const createPMWorkOrderFromTask = (equipmentId, task, manual=false, sch=null) => {
    if(!equipmentId || !task) return;
    const woId = genNextWOId(state.workOrders, equipmentId, "SVC");
    const stepLines = normalizeStepLines(task?.steps);
    const stepsText = buildTaskStepsText(task);
    const taskParts = (task.parts||[]).filter(p=>p.name).map(p=>({ name:p.name, qty:p.qty||1, unit:p.unit||"ea", unitCost:0 }));
    const details = [
      `${task.name||sch?.task||"PM Service"}`,
      task.description ? `Description: ${task.description}` : "",

    ].filter(Boolean).join("\n\n");
    const eq = maintainableAssets.find(e=>String(e.id)===String(equipmentId));
    const logs = (state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(equipmentId));
    const usageMode = (eq?.usageType || sch?.usageType || "hours").toLowerCase();
    const currentHours = Math.max(+(eq?.currentHours||0),...logs.map(l=>+(l.hours||0)), 0) || "";
    const currentMileage = Math.max(+(eq?.currentMileage||0),...logs.map(l=>+(l.mileage||0)), 0) || "";
    dispatch({type:"ADD_WO", payload:{
      id:woId,
      title:task.name||sch?.task||"PM Service",
      equipment:equipmentId,
      status:"Open",
      priority:state.settings?.defaultPriority || "Medium",
      woType:"Service",
      equipmentStatus:"Fully Operational",
      created:today(),
      due:sch?.nextDueDate||today(),
      tech:"",
      laborHours:0,
      laborCost:0,
      partsCost:0,
      description:details,
      workPerformed:stepsText,
      serviceSteps:stepsText,
      serviceStepLines:stepLines,
      steps:stepLines,
      serviceChecklist:stepsText,
      mechanicNotes:"",
      faultEnabled:true,
      faultDescription:task.description||task.name||"PM Service",
      usageType:usageMode,
      usageHours:usageMode==="mileage" ? "" : currentHours,
      usageMileage:usageMode==="hours" ? "" : currentMileage,
      usageNA:!eq?.trackUsage||usageTrackingIsOff(eq),
      partsUsed:taskParts,
      scheduleId:sch?.id||null,
      pmScheduleIds:sch?.pmScheduleIds||[],
      pmTaskId:task.id||sch?.taskId||null,
      equipmentType:eq?.assetType||"Equipment",
      parentId:eq?.parentId||null,
      parentName:eq?.parentName||null,
      procedureMode:"library",
      procedureTaskId:task.id||sch?.taskId||"",
      serviceStepNotes:Array.isArray(task.stepNotes)?[...task.stepNotes]:[],
      taskProcedureSnapshot:{taskId:task.id||sch?.taskId||"",name:task.name||sch?.task||"PM Service",steps:[...stepLines],stepNotes:Array.isArray(task.stepNotes)?[...task.stepNotes]:[],capturedAt:new Date().toISOString()}
    }});
  };

  const createPMWorkOrderFromSchedule = (sch, manual=false) => {
    if(!sch) return;
    if((state.workOrders||[]).some(w=>w.woType==="Service"&&w.status!=="Completed"&&[w.scheduleId,...(w.pmScheduleIds||[])].some(id=>String(id)===String(sch.id)))) return alert("An active work order already exists for this PM assignment.");
    const task = pmTasks.find(t=>t.id===sch.taskId) || { id:sch.taskId, name:sch.task, description:"", steps:[], parts:[] };
    const key=mfPMOccurrenceKey(sch);
    const matches=key&&mfScheduleDue(sch,state)?schedules.filter(s=>String(s.id)!==String(sch.id)&&mfPMOccurrenceKey(s)===key&&mfScheduleDue(s,state)&&!hasActivePMWorkOrder(s)):[];
    if(matches.length&&confirm("Combine these due tasks into one service order? Cancel creates only the selected task.\\n"+[sch,...matches].map(s=>s.task).join("\\n"))){
      const group=[sch,...matches];
      const tasks=group.map(s=>pmTasks.find(t=>String(t.id)===String(s.taskId))||{name:s.task});
      const rows=tasks.flatMap(t=>normalizeStepLines(t.steps).map((step,i)=>({step:(t.name||"Service")+" — "+step,note:t.stepNotes?.[i]||""})));
      return createPMWorkOrderFromTask(sch.equipmentId,{name:tasks.map(t=>t.name).join(" + "),description:tasks.map(t=>t.description).filter(Boolean).join("\\n"),steps:rows.map(r=>r.step),stepNotes:rows.map(r=>r.note),parts:tasks.flatMap(t=>t.parts||[])},manual,{...sch,pmScheduleIds:group.map(s=>s.id)});
    }
    createPMWorkOrderFromTask(sch.equipmentId, task, manual, sch);
  };

  const manualTriggerService = () => {
    if(!manualForm.equipmentId) return alert("Select equipment to service.");
    const task = pmTasks.find(t=>t.id===manualForm.taskId);
    if(!task) return alert("Select the task to trigger.");
    createPMWorkOrderFromTask(manualForm.equipmentId, task, true, null);
    setModal(null);
    setManualForm({equipmentId:"", taskId:""});
  };

  const createStandaloneServiceWO = () => {
    const equipmentId = serviceWOForm.equipmentId;
    const description = String(serviceWOForm.description||"").trim();
    if(!equipmentId) return alert("Select the equipment for this service work order.");
    if(!description) return alert("Enter the service description or work requested.");
    const eq = maintainableAssets.find(e=>String(e.id)===String(equipmentId));
    const usageMode = String(eq?.usageType || "hours").toLowerCase();
    const usageValue = serviceWOForm.usage === "" ? "" : Number(serviceWOForm.usage);
    if(eq?.trackUsage && serviceWOForm.usage === "") return alert(`Enter the current ${usageMode==="mileage"?"mileage":"hours"} for this equipment.`);
    const woId = genNextWOId(state.workOrders, equipmentId, "SVC");
    dispatch({type:"ADD_WO", payload:{
      id:woId,
      title:description,
      equipment:equipmentId,
      status:"Open",
      priority:serviceWOForm.priority||state.settings?.defaultPriority||"Medium",
      woType:"Service",
      equipmentStatus:eq?.status||"Fully Operational",
      created:today(),
      due:serviceWOForm.due||"",
      tech:serviceWOForm.tech||"",
      laborHours:0, laborCost:0, partsCost:0,
      description,
      faultDescription:description,
      faultEnabled:true,
      workPerformed:"",
      mechanicNotes:"",
      partsUsed:[],
      outsideServices:[],
      usageType:usageMode,
      usageHours:usageMode==="mileage" ? "" : usageValue,
      usageMileage:usageMode==="mileage" ? usageValue : "",
      usageNA:!eq?.trackUsage||usageTrackingIsOff(eq),
      scheduleId:null,
      pmTaskId:null,
      standaloneService:true,
    }});
    setServiceWOForm(blankServiceWOForm());
    setModal(null);
    alert(`Service work order ${woId} created.`);
  };

  const delSchedule = id => { if(confirm("Remove this one PM task assignment from its equipment? Other assignments and the task library will remain.")) dispatch({type:"DELETE_PM_SCHEDULE",payload:id}); };


  const getAssignedPMRows = () => schedules.map(s=>{
    const task = pmTasks.find(t=>t.id===s.taskId) || {};
    const eq = state.equipment.find(e=>e.id===s.equipmentId) || {};
    const triggers = normalizeTaskTriggers(s).length ? normalizeTaskTriggers(s) : normalizeTaskTriggers(task);
    const dueBits = triggers.map(t=>{
      if(t.type==="time") return `Date ${t.nextDueDate || s.nextDueDate || "—"}`;
      const unit = t.type==="mileage" ? "mi" : "hrs";
      return `${t.nextDueUsage || s.nextDueUsage || "—"} ${unit}`;
    }).filter(Boolean);
    const isOverdue = triggers.some(t=>{
      if(t.type==="time") {
        const d = t.nextDueDate || s.nextDueDate;
        return !!d && today() >= d;
      }
      const due = +(t.nextDueUsage || s.nextDueUsage || 0);
      return !!due && currentUsageFor(s.equipmentId, t.type) >= due;
    });
    const soonLimit = new Date();
    soonLimit.setDate(soonLimit.getDate()+30);
    const dueSoon = !isOverdue && triggers.some(t=>{
      if(t.type!=="time") return false;
      const d = t.nextDueDate || s.nextDueDate;
      if(!d) return false;
      const dt = new Date(d);
      return dt <= soonLimit;
    });
    return {
      ...s,
      eqName: eq.name || s.equipmentId || "—",
      taskName: task.name || s.task || "PM Task",
      taskDescription: task.description || "",
      triggerText: describeTaskTriggers(task),
      nextDueText: dueBits.length ? dueBits.join(" • ") : "—",
      currentHours: currentUsageFor(s.equipmentId, "hours"),
      currentMileage: currentUsageFor(s.equipmentId, "mileage"),
      status: isOverdue ? "Overdue" : dueSoon ? "Due Soon" : "OK",
    };
  }).sort((a,b)=>{
    const order = { Overdue:0, "Due Soon":1, OK:2 };
    return ((order[a.status] ?? 3) - (order[b.status] ?? 3)) || String(a.eqName).localeCompare(String(b.eqName));
  });

  const assignedPMRows = getAssignedPMRows();
  const assignedPMByEquipment = assignedPMRows.reduce((groups, row) => {
    const key = row.equipmentId || row.eqName || "Unknown";
    if(!groups[key]) groups[key] = {
      equipmentId: row.equipmentId || key,
      eqName: row.eqName || row.equipmentId || "—",
      currentHours: row.currentHours,
      currentMileage: row.currentMileage,
      status: "OK",
      rows: []
    };
    groups[key].rows.push(row);
    const order = { Overdue:0, "Due Soon":1, OK:2 };
    if((order[row.status] ?? 3) < (order[groups[key].status] ?? 3)) groups[key].status = row.status;
    return groups;
  }, {});
  const assignedPMEquipmentRows = Object.values(assignedPMByEquipment).sort((a,b)=>{
    const order = { Overdue:0, "Due Soon":1, OK:2 };
    return ((order[a.status] ?? 3) - (order[b.status] ?? 3)) || String(a.equipmentId).localeCompare(String(b.equipmentId));
  });
  const togglePMEquipment = (equipmentId) => setExpandedPMEquipment(x=>({...x, [equipmentId]: !x[equipmentId]}));

  /* Task library */
  const openNewTask = () => { setEditTaskId(null); setTaskForm(blankTaskForm()); setTaskModal(true); };
  const openEditTask = (t) => { setEditTaskId(t.id); setTaskForm({...t, steps:Array.isArray(t.steps)?t.steps.map(x=>typeof x==="string"?x:x?.step||x?.text||x?.name||""):(normalizeStepLines(t.steps).length?normalizeStepLines(t.steps):[""]), triggers:t.triggers||[{type:"time",timeInterval:t.timeInterval||"",timeUnit:t.timeUnit||"months",usageInterval:"",usageType:"hours",usageMode:"every"}]}); setTaskModal(true); };
  const copyPMTask = (t) => { setEditTaskId(null); setTaskForm({...t, id:undefined, name:`Copy of ${t.name||"PM Task"}`, steps:Array.isArray(t.steps)?t.steps.map(x=>typeof x==="string"?x:x?.step||x?.text||x?.name||""):(normalizeStepLines(t.steps).length?normalizeStepLines(t.steps):[""]), stepNotes:Array.isArray(t.stepNotes)?[...t.stepNotes]:[], parts:Array.isArray(t.parts)?t.parts.map(p=>({...p})):[{name:"",qty:"",unit:"ea"}], triggers:Array.isArray(t.triggers)?t.triggers.map(tr=>({...tr})):[{type:"time",timeInterval:t.timeInterval||"",timeUnit:t.timeUnit||"months",usageInterval:"",usageType:"hours",usageMode:"every"}]}); setTaskModal(true); };
  const saveTask = () => {
    if(!taskForm.name) return alert("Task name required.");
    const rows=(taskForm.steps||[]).map((step,i)=>({step:String(step||"").trim(),note:taskForm.stepNotes?.[i]||""})).filter(r=>r.step);
    const cleanTask={...taskForm,name:taskForm.name.trim(),steps:rows.length?rows.map(r=>r.step):[""],stepNotes:rows.length?rows.map(r=>r.note):[""]};
    if(!cleanTask.name)return alert("Task name required.");
    if(editTaskId) {
      dispatch({type:"UPDATE_PM_TASK", payload:{...cleanTask, parts:(taskForm.parts||[]).map(p=>({...p, unit:String(p.unit||"ea").trim()||"ea"})), id:editTaskId}});
    } else {
      dispatch({type:"ADD_PM_TASK", payload:{...cleanTask, parts:(taskForm.parts||[]).map(p=>({...p, unit:String(p.unit||"ea").trim()||"ea"})), id:genId("PMT")}});
    }
    setTaskModal(false); setEditTaskId(null); setTaskForm(blankTaskForm());
  };
  /* Trigger helpers */
  const addTrigger   = () => setTaskForm(f=>({...f,triggers:[...(f.triggers||[]),{type:"time",timeInterval:"",timeUnit:"months",usageInterval:"",usageType:"hours",usageMode:"every"}]}));
  const setTrigger   = (i,k,v) => setTaskForm(f=>{ const tr=[...(f.triggers||[])]; tr[i]={...tr[i],[k]:v}; return {...f,triggers:tr}; });
  const delTrigger   = i => setTaskForm(f=>{ const tr=[...(f.triggers||[])]; tr.splice(i,1); return {...f,triggers:tr}; });
  const savedStepOptions = [...new Set((pmTasks||[]).flatMap(t=>Array.isArray(t.steps)?t.steps:[]).map(s=>String(s||"").trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b));
  const addTaskStep  = () => setTaskForm(f=>({...f,steps:[...(f.steps||[]),""],stepNotes:[...(f.stepNotes||[]),""]}));
  const moveStep=(i,delta)=>setTaskForm(f=>{
    const steps=[...f.steps], notes=steps.map((_,j)=>f.stepNotes?.[j]||""), j=i+delta;
    if(j<0||j>=steps.length)return f;
    [steps[i],steps[j]]=[steps[j],steps[i]];
    [notes[i],notes[j]]=[notes[j],notes[i]];
    return {...f,steps,stepNotes:notes};
  });
  const setStep      = (i,v) => setTaskForm(f=>{ const s=[...(f.steps||[])]; s[i]=v; return {...f,steps:s}; });
  const setStepNote  = (i,v) => setTaskForm(f=>{ const n=[...(f.stepNotes||[])]; n[i]=v; return {...f,stepNotes:n}; });

  const pasteTaskStep = (i) => (e) => {
    try {
      const raw = e.clipboardData?.getData("text/plain");
      if(raw == null) return;
      e.preventDefault();

      const el = e.currentTarget;
      const currentValue = String(el?.value ?? "");
      const start = Number.isFinite(el?.selectionStart) ? el.selectionStart : currentValue.length;
      const end = Number.isFinite(el?.selectionEnd) ? el.selectionEnd : start;

      const cleaned = raw
        .replace(/\r\n?/g, "\n")
        .replace(/•/g, "\n")
        .split(/\n+/)
        .map(line => cleanPMPasteText(line.replace(/^\s*(?:[-*]+|\d+[.)])\s*/, "")))
        .filter(Boolean);

      if(!cleaned.length) return;

      setTaskForm(f => {
        const steps = Array.isArray(f.steps) && f.steps.length ? [...f.steps] : [""];
        const existing = String(steps[i] ?? currentValue);
        const firstLine = existing.slice(0, start) + cleaned[0] + existing.slice(end);
        if(cleaned.length > 1) {
          steps.splice(i, 1, firstLine, ...cleaned.slice(1));
        } else {
          steps[i] = firstLine;
        }
        return { ...f, steps };
      });
    } catch(err) {
      console.error("PM step paste failed", err);
    }
  };
  const delStep      = i => setTaskForm(f=>{ const s=[...(f.steps||[])]; const n=[...(f.stepNotes||[])]; s.splice(i,1); n.splice(i,1); return {...f,steps:s,stepNotes:n}; });
  const addTaskPart  = () => setTaskForm(f=>({...f,parts:[...(f.parts||[]),{name:"",qty:"",unit:"ea"}]}));
  const setTaskPart  = (i,k,v) => setTaskForm(f=>{ const p=[...(f.parts||[])]; p[i]={...p[i],[k]:v}; return {...f,parts:p}; });
  const delTaskPart  = i => setTaskForm(f=>{ const p=[...(f.parts||[])]; p.splice(i,1); return {...f,parts:p}; });

  const [pmSort, setPmSort]   = useState({ Overdue:"asc", "Due Soon":"asc", OK:"asc" });
  const toggleSort = (section) => setPmSort(s=>({...s,[section]:s[section]==="asc"?"desc":"asc"}));

  const Section = ({title, items, borderColor}) => {
    const sort = pmSort[title] || "asc";
    const sorted = [...items].sort((a,b)=>{
      const da = a.nextDue||"9999", db = b.nextDue||"9999";
      return sort==="asc" ? da.localeCompare(db) : db.localeCompare(da);
    });
    return sorted.length===0 ? null : (
      <div style={{ marginBottom:20 }}>
      <div style={{ display:"flex", alignItems:"center", gap:8, marginBottom:10, paddingBottom:8, borderBottom:`1px solid ${T.border}` }}>
        <h4 style={{ margin:0, fontFamily:T.sans, fontSize:13, fontWeight:700, color:T.text }}>{title}</h4>
        <span style={{ background:T.grayLt, color:T.subtext, border:`1px solid ${T.border}`, borderRadius:10, padding:"1px 8px", fontSize:11, fontWeight:600 }}>{sorted.length}</span>
        <button onClick={()=>toggleSort(title)} style={{ marginLeft:"auto", background:"none", border:`1px solid ${T.border}`, borderRadius:5, padding:"3px 8px", cursor:"pointer", fontFamily:T.mono, fontSize:11, color:T.subtext }}>
          Due Date {sort==="asc"?"↑":"↓"}
        </button>
      </div>
      <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
        <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
          {["Task","Equipment","Interval","Last Done","Due Date",""].map(h=>(
            <th key={h} style={{ padding:"8px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>
          ))}
        </tr></thead>
        <tbody>
          {sorted.map(pm=>(
            <tr key={pm.id} onClick={()=>openEdit(pm)} style={{ borderBottom:`1px solid ${T.border}`, borderLeft:`3px solid ${borderColor}`, cursor:"pointer", transition:"background .1s" }}
              onMouseEnter={e=>e.currentTarget.style.background=T.accentLt}
              onMouseLeave={e=>e.currentTarget.style.background=""}>
              <td style={{ padding:"10px 12px", fontWeight:500 }}>{pm.task}</td>
              <td style={{ padding:"10px 12px", color:T.subtext }}>{pm.eqName}</td>
              <td style={{ padding:"10px 12px", color:T.muted, fontFamily:T.mono, fontSize:12 }}>{pm.interval}</td>
              <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12 }}>{pm.lastDone||"—"}</td>
              <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12, fontWeight:600, color:pm.status==="Overdue"?T.red:T.amber }}>{pm.nextDue||"—"}</td>
              <td style={{ padding:"10px 12px", whiteSpace:"nowrap" }} onClick={e=>e.stopPropagation()}>
                {pm.scheduleId && (
                  <span title="Linked to PM Schedule" style={{ fontFamily:T.mono, fontSize:10, color:T.accent, marginRight:6 }}>AUTO</span>
                )}
                <Btn small onClick={(e)=>{ e.stopPropagation(); markDone(pm); }} style={{ marginRight:4 }}>Done</Btn>
                <Btn small variant="secondary" onClick={(e)=>{ e.stopPropagation(); openEdit(pm); }}>Edit</Btn>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
    );
  };

  return (
    <div>
      {syncStatus==="saving" && <div role="status" style={{padding:12,marginBottom:12,background:T.amberLt,borderRadius:8,fontSize:13}}>Saving changes… Wait for Saved before refreshing or closing this page.</div>}
      {syncStatus==="error" && <div role="alert" style={{padding:12,marginBottom:12,background:T.redLt,borderRadius:8,fontSize:13}}><b>Changes have not been saved to your account.</b> Keep this page open and retry. {lastSaveError?.message&&<div style={{marginTop:6,overflowWrap:"anywhere"}}>{lastSaveError.message}</div>}{onRetrySave&&<Btn small onClick={onRetrySave} style={{marginTop:8}}>Retry Save</Btn>}</div>}
      {syncStatus==="saved" && <div role="status" style={{padding:10,marginBottom:12,color:T.green,fontSize:13}}>✓ Saved to your account.</div>}
      <div style={{display:"flex",gap:8,marginBottom:16,flexWrap:"wrap"}}>
        {["tasks","schedule"].map(k=><Btn key={k} variant={section===k?"primary":"secondary"} onClick={()=>setSection(k)}>{k==="tasks"?`PM Tasks (${pmTasks.length})`:"PM Schedule"}</Btn>)}
      </div>
      {section==="schedule"?<><ManualPMWarning state={state}/><EquipmentPMSchedule state={state} dispatch={dispatch} draftScope={draftScope}/></>:<>
      {/* Auto-trigger banner */}
      {triggered.length>0 && (
        <div style={{ background:T.redLt, border:`1px solid ${T.red}`, borderRadius:8, padding:"12px 16px", marginBottom:16, display:"flex", gap:10, alignItems:"center" }}>
          <span style={{ fontSize:20 }}>🚨</span>
          <div style={{ fontFamily:T.sans, fontSize:13, color:T.red, fontWeight:600 }}>
            {triggered.length} PM schedule{triggered.length>1?"s":""} due — review the assignment below and use Create WO when you are ready.
          </div>
        </div>
      )}



      <div className="mf-pm-actions" style={{ display:"flex", gap:8, justifyContent:"flex-end", marginBottom:16 }}>
        <Btn variant="secondary" onClick={()=>{ setSelectedTaskId(pmTasks[0]?.id||null); setShowTaskLib(true); }}>
          Tasks Library ({pmTasks.length})
        </Btn>
        <div style={{ display:"flex", gap:8 }}><Btn variant="secondary" onClick={openNewTask}>+ Create New Task</Btn>{selectedLibraryTask&&<Btn variant="secondary" onClick={()=>copyPMTask(selectedLibraryTask)}>Copy Selected Task</Btn>}</div>
        <Btn onClick={()=>{ setSchForm(blankPMScheduleForm()); setModal("schedule"); }}>Task-to-Equipment</Btn>
        <Btn variant="secondary" onClick={()=>setModal("manualTrigger")}>Manual Trigger</Btn>
        <Btn onClick={()=>{ setServiceWOForm(blankServiceWOForm()); setModal("standaloneService"); }}>+ New Service Work Order</Btn>
      </div>


      <div style={{ border:`1px solid ${T.border}`, borderRadius:14, background:T.card, overflow:"hidden", marginBottom:18, boxShadow:"0 1px 2px rgba(15,23,42,.04)" }}>
        <div style={{ display:"flex", justifyContent:"space-between", gap:12, alignItems:"center", padding:"12px 14px", background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
          <div>
            <h3 style={{ margin:0, fontFamily:T.sans, fontSize:16, color:T.text }}>Assigned Preventative Maintenance</h3>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:3 }}>PM tasks currently linked to equipment, like the inspection assignments list.</div>
          </div>
          <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{assignedPMRows.length} assigned</div>
        </div>
        {assignedPMRows.length===0 ? (
          <div style={{ padding:18, fontFamily:T.sans, fontSize:13, color:T.muted }}>
            No PM tasks assigned yet. Use <b>Task-to-Equipment</b> to link a PM task to a piece of equipment.
          </div>
        ) : (
          <>
          <div className="mf-pm-assigned-mobile">
            {assignedPMEquipmentRows.map(group=><div key={`pm-mobile-${group.equipmentId}`} className="mf-pm-mobile-card">
              <div className="mf-pm-mobile-head"><div><div className="mf-mobile-summary-id">{group.equipmentId}</div><div className="mf-mobile-summary-title">{group.eqName}</div></div><span style={{ borderRadius:999, padding:"4px 9px", fontFamily:T.sans, fontSize:11, fontWeight:800, color:group.status==="Overdue"?T.red:group.status==="Due Soon"?T.amber:T.green, background:group.status==="Overdue"?"#fee2e2":group.status==="Due Soon"?"#fef3c7":"#dcfce7" }}>{group.status}</span></div>
              <div className="mf-pm-mobile-meta"><span><b>Tasks</b> {group.rows.length}</span><span><b>Usage</b> {group.currentHours} hrs • {group.currentMileage} mi</span></div>
              <div className="mf-pm-mobile-tasks">{group.rows.map(r=><div key={r.id} className="mf-pm-mobile-task"><div>{assignedTaskDetails(r)}<div>{r.triggerText}</div><div>{r.nextDueText}</div></div><div className="mf-pm-mobile-task-actions"><Btn small onClick={()=>createPMWorkOrderFromSchedule(r, true)}>Create WO</Btn><Btn small variant="secondary" onClick={()=>{ setSchForm({...r, equipmentIds:[r.equipmentId].filter(Boolean), taskIds:[r.taskId].filter(Boolean)}); setModal("schedule"); }}>Edit</Btn><Btn small variant="danger" onClick={()=>delSchedule(r.id)}>Delete</Btn></div></div>)}</div>
            </div>)}
          </div>
          <div className="mf-pm-assigned-desktop" style={{ overflow:"auto" }}>
            <table style={{ width:"100%", borderCollapse:"collapse", fontFamily:T.sans, fontSize:12, minWidth:900 }}>
              <thead>
                <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                  {["Equipment #","Equipment","Tasks","Current Usage","Status","Actions"].map(h=>(
                    <th key={h} style={{ padding:"9px 10px", textAlign:"left", fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap" }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {assignedPMEquipmentRows.map(group=>{
                  const expanded = !!expandedPMEquipment[group.equipmentId];
                  return (
                    <React.Fragment key={group.equipmentId}>
                      <tr
                        onClick={()=>togglePMEquipment(group.equipmentId)}
                        style={{ borderBottom:`1px solid ${T.border}`, background:group.status==="Overdue"?"#fff1f2":group.status==="Due Soon"?"#fffbeb":"#fff", cursor:"pointer" }}
                      >
                        <td style={{ padding:"10px", fontWeight:900, color:T.text, whiteSpace:"nowrap", fontFamily:T.mono }}>
                          <span style={{ display:"inline-block", width:18, color:T.accent }}>{expanded?"▾":"▸"}</span>{group.equipmentId}
                        </td>
                        <td style={{ padding:"10px", fontWeight:800, color:T.text, whiteSpace:"nowrap" }}>{group.eqName}</td>
                        <td style={{ padding:"10px", color:T.subtext, whiteSpace:"nowrap" }}>{group.rows.length} task{group.rows.length===1?"":"s"}</td>
                        <td style={{ padding:"10px", fontFamily:T.mono, fontSize:11, color:T.subtext, whiteSpace:"nowrap" }}>{group.currentHours} hrs • {group.currentMileage} mi</td>
                        <td style={{ padding:"10px", whiteSpace:"nowrap" }}><span style={{ borderRadius:999, padding:"3px 9px", fontFamily:T.sans, fontSize:11, fontWeight:800, color:group.status==="Overdue"?T.red:group.status==="Due Soon"?T.amber:T.green, background:group.status==="Overdue"?"#fee2e2":group.status==="Due Soon"?"#fef3c7":"#dcfce7" }}>{group.status}</span></td>
                        <td style={{ padding:"8px 10px", whiteSpace:"nowrap", color:T.muted, fontSize:11 }}>Click to {expanded?"hide":"show"} tasks</td>
                      </tr>
                      {expanded && (
                        <tr style={{ borderBottom:`1px solid ${T.border}`, background:T.grayLt }}>
                          <td colSpan={6} style={{ padding:"0 10px 12px 38px" }}>
                            <table style={{ width:"100%", borderCollapse:"collapse", fontFamily:T.sans, fontSize:12, background:T.card, border:`1px solid ${T.border}`, borderRadius:10, overflow:"hidden" }}>
                              <thead>
                                <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                                  {["PM Task","Triggers","Next Due","Status","Actions"].map(h=>(
                                    <th key={h} style={{ padding:"8px 10px", textAlign:"left", fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap" }}>{h}</th>
                                  ))}
                                </tr>
                              </thead>
                              <tbody>
                                {group.rows.map(r=>(
                                  <tr key={r.id} style={{ borderBottom:`1px solid ${T.border}` }}>
                                    <td style={{ padding:"10px", color:T.subtext, minWidth:180 }}>{assignedTaskDetails(r)}{r.taskDescription&&<div style={{ fontSize:11, color:T.muted, marginTop:2 }}>{r.taskDescription}</div>}</td>
                                    <td style={{ padding:"10px", color:T.subtext, minWidth:180 }}>{r.triggerText}</td>
                                    <td style={{ padding:"10px", fontFamily:T.mono, fontSize:11, color:T.text, minWidth:150 }}>{r.nextDueText}</td>
                                    <td style={{ padding:"10px", whiteSpace:"nowrap" }}><span style={{ borderRadius:999, padding:"3px 9px", fontFamily:T.sans, fontSize:11, fontWeight:800, color:r.status==="Overdue"?T.red:r.status==="Due Soon"?T.amber:T.green, background:r.status==="Overdue"?"#fee2e2":r.status==="Due Soon"?"#fef3c7":"#dcfce7" }}>{r.status}</span></td>
                                    <td style={{ padding:"8px 10px", whiteSpace:"nowrap" }} onClick={e=>e.stopPropagation()}>
                                      <Btn small onClick={()=>createPMWorkOrderFromSchedule(r, true)}>Create WO</Btn>
                                      <Btn small variant="secondary" onClick={()=>{ setSchForm({...r, equipmentIds:[r.equipmentId].filter(Boolean), taskIds:[r.taskId].filter(Boolean)}); setModal("schedule"); }} style={{ marginLeft:6 }}>Edit</Btn>
                                      <Btn small variant="danger" onClick={()=>delSchedule(r.id)} style={{ marginLeft:6 }}>Del</Btn>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
          </>
        )}
      </div>
      </>}

      {modal==="standaloneService" && (
        <Modal title="New Service Work Order" maxWidth={760} onClose={()=>{ setModal(null); setServiceWOForm(blankServiceWOForm()); }}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
            <Field label="Equipment *" style={{ gridColumn:"1 / -1" }}>
              <select value={serviceWOForm.equipmentId} onChange={e=>setServiceWOForm(f=>({...f,equipmentId:e.target.value,usage:""}))} style={sel}>
                <option value="">Select equipment...</option>
                {(state.equipment||[]).map(eq=><option key={eq.id} value={eq.id}>{eq.id} — {eq.name||eq.nomenclature||"Equipment"}</option>)}
              </select>
            </Field>
            <Field label="Service Description / Work Requested *" style={{ gridColumn:"1 / -1" }}>
              <textarea value={serviceWOForm.description} onChange={e=>setServiceWOForm(f=>({...f,description:e.target.value}))} rows={5} placeholder="Describe the service that needs to be performed..." style={{...inp,resize:"vertical"}} />
            </Field>
            <Field label="Priority">
              <select value={serviceWOForm.priority} onChange={e=>setServiceWOForm(f=>({...f,priority:e.target.value}))} style={sel}>
                <option>Low</option><option>Medium</option><option>High</option>
              </select>
            </Field>
            <Field label="Due Date">
              <input type="date" value={serviceWOForm.due} onChange={e=>setServiceWOForm(f=>({...f,due:e.target.value}))} style={inp} />
            </Field>
            <Field label="Mechanic">
              <select value={serviceWOForm.tech} onChange={e=>setServiceWOForm(f=>({...f,tech:e.target.value}))} style={sel}>
                <option value="">Unassigned</option>
                {(state.technicians||[]).map(t=>{ const name=typeof t==="string"?t:(t.name||t.fullName||t.email||""); return name?<option key={t.id||name} value={name}>{name}</option>:null; })}
              </select>
            </Field>
            {serviceWOForm.equipmentId && (()=>{ const eq=(state.equipment||[]).find(e=>String(e.id)===String(serviceWOForm.equipmentId)); if(!eq?.trackUsage) return <div style={{ alignSelf:"end", padding:"10px 12px", border:`1px solid ${T.border}`, borderRadius:8, color:T.muted, fontFamily:T.sans, fontSize:12 }}>Usage tracking: N/A</div>; const mode=String(eq.usageType||"hours").toLowerCase(); return <Field label={`Current ${mode==="mileage"?"Mileage":"Hours"} *`}><input type="number" step="any" min="0" value={serviceWOForm.usage} onChange={e=>setServiceWOForm(f=>({...f,usage:e.target.value}))} style={inp}/></Field>; })()}
          </div>
          <div style={{ marginTop:14, padding:"10px 12px", borderRadius:8, background:T.accentLt, color:T.subtext, fontFamily:T.sans, fontSize:12 }}>This creates a normal <b>Service Work Order</b> without creating or assigning a preventive-maintenance task or schedule.</div>
          <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:18 }}>
            <Btn variant="secondary" onClick={()=>{ setModal(null); setServiceWOForm(blankServiceWOForm()); }}>Cancel</Btn>
            <Btn onClick={createStandaloneServiceWO}>Create Service Work Order</Btn>
          </div>
        </Modal>
      )}

      {/* Tasks Library Modal */}
      {showTaskLib && (
        <Modal title={`Tasks Library (${pmTasks.length})`} maxWidth={1080} onClose={()=>setShowTaskLib(false)}>
          {pmTasks.length===0 ? (
            <div style={{ textAlign:"center", padding:"24px 0", color:T.muted, fontFamily:T.sans, fontSize:13 }}>
              No tasks yet. Click "+ Create New Task" to add one.
            </div>
          ) : (
            <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
              <div style={{ border:`1px solid ${T.border}`, borderRadius:12, overflow:"hidden", background:T.card }}>
                <div style={{ padding:"10px 12px", background:T.grayLt, borderBottom:`1px solid ${T.border}`, fontFamily:T.sans, fontSize:11, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>
                  Tasks Library — Spreadsheet List
                </div>
                <div style={{ overflow:"auto", maxHeight:360 }}>
                  <table style={{ width:"100%", borderCollapse:"collapse", fontSize:12, fontFamily:T.sans, minWidth:920 }}>
                    <thead>
                      <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                        {["Task Name","Description","Triggers","Steps","Parts / Fluids","Assigned Equipment","Actions"].map(h=>(
                          <th key={h} style={{ padding:"9px 10px", textAlign:"left", fontWeight:800, fontSize:10, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap", borderRight:`1px solid ${T.border}` }}>{h}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {pmTasks.map(t=>{
                        const activeScheds = schedules.filter(s=>s.taskId===t.id);
                        const active = selectedLibraryTask?.id===t.id;
                        const steps = (t.steps||[]).filter(Boolean);
                        const parts = (t.parts||[]).filter(p=>p.name);
                        return (
                          <tr
                            key={t.id}
                            onClick={()=>setSelectedTaskId(t.id)}
                            style={{
                              borderBottom:`1px solid ${T.border}`,
                              background:active?T.accentLt:"#fff",
                              cursor:"pointer"
                            }}
                          >
                            <td style={{ padding:"10px", fontWeight:800, color:T.text, borderRight:`1px solid ${T.border}`, whiteSpace:"nowrap" }}>{t.name||"Unnamed Task"}</td>
                            <td style={{ padding:"10px", color:T.subtext, borderRight:`1px solid ${T.border}`, maxWidth:240 }}>{t.description||"—"}</td>
                            <td style={{ padding:"10px", color:T.subtext, borderRight:`1px solid ${T.border}`, minWidth:170 }}>{describeTaskTriggers(t)}</td>
                            <td style={{ padding:"10px", color:T.subtext, borderRight:`1px solid ${T.border}`, whiteSpace:"nowrap" }}>{steps.length}</td>
                            <td style={{ padding:"10px", color:T.subtext, borderRight:`1px solid ${T.border}`, whiteSpace:"nowrap" }}>{parts.length}</td>
                            <td style={{ padding:"10px", color:T.subtext, borderRight:`1px solid ${T.border}`, whiteSpace:"nowrap" }}>{activeScheds.length}</td>
                            <td style={{ padding:"8px 10px", whiteSpace:"nowrap" }} onClick={e=>e.stopPropagation()}>
                              <Btn small variant="secondary" onClick={()=>{ setSelectedTaskId(t.id); openEditTask(t); }}>Edit</Btn>
                              <Btn small variant="danger" onClick={()=>{ if(confirm(`Delete task "${t.name}"? This will not delete active schedules.`)) { dispatch({type:"DELETE_PM_TASK",payload:t.id}); setSelectedTaskId(pmTasks.find(x=>x.id!==t.id)?.id||null); } }} style={{ marginLeft:6 }}>Del</Btn>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>

              {selectedLibraryTask && (()=>{
                const t = selectedLibraryTask;
                const activeScheds = schedules.filter(s=>s.taskId===t.id);
                const steps = (t.steps||[]).filter(Boolean);
                const parts = (t.parts||[]).filter(p=>p.name);
                return (
                  <div style={{ border:`1px solid ${T.border}`, borderRadius:12, padding:16, background:T.card }}>
                    <div style={{ display:"flex", justifyContent:"space-between", gap:10, alignItems:"flex-start", marginBottom:12 }}>
                      <div>
                        <h3 style={{ margin:"0 0 4px", fontFamily:T.sans, fontSize:18, color:T.text }}>{t.name||"Unnamed Task"}</h3>
                        <div style={{ fontFamily:T.sans, fontSize:13, color:T.muted }}>{t.description||"No description saved."}</div>
                      </div>
                      <Btn small variant="secondary" onClick={()=>openEditTask(t)}>Edit Selected Task</Btn>
                    </div>

                    <div style={{ display:"grid", gridTemplateColumns:"repeat(3, minmax(0, 1fr))", gap:10, marginBottom:14 }}>
                      <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}>
                        <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Triggers</div>
                        <div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:4 }}>{describeTaskTriggers(t)}</div>
                      </div>
                      <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}>
                        <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Steps</div>
                        <div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:4 }}>{steps.length}</div>
                      </div>
                      <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}>
                        <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>Assigned Equipment</div>
                        <div style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginTop:4 }}>{activeScheds.length}</div>
                      </div>
                    </div>

                    <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
                      <div>
                        <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:6 }}>Task Steps</div>
                        {steps.length===0 ? <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>No steps saved.</div> : (
                          <ol style={{ margin:"0 0 0 20px", padding:0, fontFamily:T.sans, fontSize:13, color:T.subtext, lineHeight:1.6 }}>
                            {steps.map((s,j)=><li key={j}>{s}{(t.stepNotes||[])[j]&&<div style={{fontSize:11,color:T.muted,margin:"2px 0 6px"}}>{(t.stepNotes||[])[j]}</div>}</li>)}
                          </ol>
                        )}
                      </div>
                      <div>
                        <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:800, color:T.muted, textTransform:"uppercase", letterSpacing:.4, marginBottom:6 }}>Parts / Fluids</div>
                        {parts.length===0 ? <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>No parts or fluids saved.</div> : (
                          <div style={{ display:"flex", flexDirection:"column", gap:6 }}>
                            {parts.map((p,j)=><div key={j} style={{ fontFamily:T.mono, fontSize:11, padding:"6px 8px", borderRadius:6, background:T.grayLt, border:`1px solid ${T.border}`, color:T.subtext }}>{p.qty||""} {p.unit||"ea"} {p.name}</div>)}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })()}
            </div>
          )}
          <div style={{ display:"flex", justifyContent:"space-between", marginTop:14 }}>
            <div style={{ display:"flex", gap:8 }}><Btn variant="secondary" onClick={openNewTask}>+ Create New Task</Btn>{selectedLibraryTask&&<Btn variant="secondary" onClick={()=>copyPMTask(selectedLibraryTask)}>Copy Selected Task</Btn>}</div>
            <Btn variant="secondary" onClick={()=>setShowTaskLib(false)}>Close</Btn>
          </div>
        </Modal>
      )}

      <Section title="Overdue"    items={byStatus.Overdue}    borderColor={T.red} />
      <Section title="Due Soon"   items={byStatus["Due Soon"]} borderColor={T.amber} />
      <Section title="Up to Date" items={byStatus.OK}         borderColor={T.green} />

      {/* Create New Task Modal */}
      {taskModal&&(
        <Modal title={editTaskId?"Edit Task":"Create PM Task"} maxWidth={980} onClose={()=>{ setTaskModal(false); setEditTaskId(null); setTaskForm(blankTaskForm()); }}>
          <p style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, color:T.subtext }}>Create a reusable service task with steps and parts. Attach it to equipment using Task-to-Equipment.</p>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <Field label="Task Name"><input style={inp} value={taskForm.name} onPaste={pasteIntoText(v=>setTaskForm(f=>({...f,name:v})))} onChange={e=>setTaskForm(f=>({...f,name:e.target.value}))} placeholder="e.g. 500-Hour Service, Annual Inspection" /></Field>
            <Field label="Description"><textarea style={{ ...inp, minHeight:50, resize:"vertical" }} value={taskForm.description} onPaste={pasteIntoText(v=>setTaskForm(f=>({...f,description:v})))} onChange={e=>setTaskForm(f=>({...f,description:e.target.value}))} placeholder="Brief description..." /></Field>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:8 }}>Service Steps</label>
              <datalist id="pm-saved-step-options">{savedStepOptions.map(s=><option key={s} value={s}/>)}</datalist>
              {(taskForm.steps||[""]).map((step,i)=>(
                <div key={i} style={{ marginBottom:10, padding:10, border:`1px solid ${T.border}`, borderRadius:9, background:T.card }}>
                  <div style={{ display:"flex", gap:6, alignItems:"center" }}>
                    <span style={{ fontFamily:T.mono, fontSize:11, color:T.muted, minWidth:20 }}>{i+1}.</span>
                    <input list="pm-saved-step-options" style={{ ...inp, flex:1,minWidth:0 }} value={step} autoFocus={i===(taskForm.steps||[]).length-1 && step===""} onPaste={pasteTaskStep(i)} onChange={e=>setStep(i,e.target.value)} placeholder="Choose a saved step or type a new one..." />
                    {[-1,1].map(d=><button type="button" key={d} aria-label={d<0?"Move step up":"Move step down"} disabled={i+d<0||i+d>=taskForm.steps.length} onClick={()=>moveStep(i,d)}>{d<0?"↑":"↓"}</button>)}
                    {(taskForm.steps||[]).length>1&&<button onClick={()=>delStep(i)} style={{ background:"none", border:"none", color:T.red, cursor:"pointer", fontSize:18, lineHeight:1 }}>×</button>}
                  </div>
                  <input style={{...inp,marginTop:7,marginLeft:26,width:"calc(100% - 26px)"}} value={(taskForm.stepNotes||[])[i]||""} onChange={e=>setStepNote(i,e.target.value)} placeholder="Optional instruction / specification for this step..." />
                </div>
              ))}
              <div style={{fontSize:11,color:T.muted,marginBottom:7}}>Previously used steps appear as suggestions. Type a new step once and it becomes available for future procedures.</div>
              <button onClick={addTaskStep} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"5px 12px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>+ Add Step</button>
            </div>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:8 }}>Parts & Lubricants Required</label>
              <div style={{ display:"grid", gridTemplateColumns:"minmax(240px, 1fr) 90px 110px auto", gap:8, marginBottom:8, background:T.grayLt, padding:"7px 10px", borderRadius:8 }}>
                {["Part / Fluid Name","Qty","Unit",""].map(h=><div key={h} style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</div>)}
              </div>
              {(taskForm.parts||[]).map((p,i)=>(
                <div key={i} style={{ display:"grid", gridTemplateColumns:"minmax(240px, 1fr) 90px 110px auto", gap:8, marginBottom:8, alignItems:"center" }}>
                  <input style={inp} placeholder="e.g. Engine Oil, Air Filter..." value={p.name} onPaste={pasteIntoText(v=>setTaskPart(i,"name",v))} onChange={e=>setTaskPart(i,"name",e.target.value)} />
                  <input style={inp} type="number" placeholder="5" value={p.qty} onChange={e=>setTaskPart(i,"qty",e.target.value)} />
                  <select style={sel} value={p.unit||"ea"} onChange={e=>handleUnitSelectChange(e.target.value, p.unit||"ea", v=>setTaskPart(i,"unit",v))}>
                    {getUnitOptionsFromState(state).map(u=><option key={u} value={u}>{u}</option>)}
                    <option value="__new_unit__">+ Add new...</option>
                  </select>
                  {(taskForm.parts||[]).length>1?<button onClick={()=>delTaskPart(i)} style={{ background:"none", border:"none", color:T.red, cursor:"pointer", fontSize:18, lineHeight:1 }}>×</button>:<div/>}
                </div>
              ))}
              <button onClick={addTaskPart} style={{ background:"none", border:`1px dashed ${T.borderHi}`, borderRadius:6, padding:"5px 12px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>+ Add Part / Lubricant</button>
            </div>

            {/* Multi-trigger section */}
            <div style={{ background:T.grayLt, borderRadius:8, padding:"12px 14px", border:`1px solid ${T.border}` }}>
              <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:10 }}>
                <label style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext }}>Service Triggers</label>
                <button onClick={addTrigger} style={{ background:"none", border:`1px solid ${T.accent}`, borderRadius:5, padding:"3px 10px", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:11, fontWeight:600 }}>+ Add Trigger</button>
              </div>
              {(taskForm.triggers||[]).map((tr,i)=>(
                <div key={i} style={{ background:T.card, border:`1px solid ${T.border}`, borderRadius:7, padding:"10px 12px", marginBottom:8 }}>
                  <div style={{ display:"flex", gap:8, marginBottom:10, alignItems:"center", flexWrap:"wrap" }}>
                    <span style={{ fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted }}>Trigger {i+1}</span>
                    <div style={{ display:"flex", gap:6, marginLeft:4, flexWrap:"wrap" }}>
                      {[["time","By Time"],["hours","By Hours"],["mileage","By Mileage"]].map(([v,l])=>(
                        <button key={v} type="button" onClick={()=>setTrigger(i,"type",v)} style={{ padding:"3px 9px", borderRadius:5, border:`1px solid ${tr.type===v?T.accent:T.border}`, background:tr.type===v?T.accentLt:"#fff", color:tr.type===v?T.accent:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:11, fontWeight:tr.type===v?700:400 }}>{l}</button>
                      ))}
                    </div>
                    {(taskForm.triggers||[]).length>1&&<button onClick={()=>delTrigger(i)} style={{ marginLeft:"auto", background:"none", border:"none", color:T.red, cursor:"pointer", fontSize:16 }}>×</button>}
                  </div>
                  {tr.type==="time" && (
                    <div style={{ display:"grid", gridTemplateColumns:"120px minmax(160px, 1fr)", gap:10 }}>
                      <div><label style={{ fontFamily:T.sans, fontSize:10, color:T.muted, display:"block", marginBottom:3 }}>Every</label><input style={inp} type="number" value={tr.timeInterval} onChange={e=>setTrigger(i,"timeInterval",e.target.value)} placeholder="6" /></div>
                      <div><label style={{ fontFamily:T.sans, fontSize:10, color:T.muted, display:"block", marginBottom:3 }}>Unit</label><select style={sel} value={tr.timeUnit} onChange={e=>setTrigger(i,"timeUnit",e.target.value)}>{["days","weeks","months","years"].map(u=><option key={u}>{u}</option>)}</select></div>
                    </div>
                  )}
                  {(tr.type==="hours"||tr.type==="mileage") && (
                    <div style={{ display:"grid", gridTemplateColumns:"minmax(220px, 1fr) 120px minmax(140px, 1fr)", gap:10 }}>
                      <div><label style={{ fontFamily:T.sans, fontSize:10, color:T.muted, display:"block", marginBottom:3 }}>Mode</label>
                        <select style={sel} value={tr.usageMode||"every"} onChange={e=>setTrigger(i,"usageMode",e.target.value)}>
                          <option value="every">Every X {tr.type}</option>
                          <option value="at">At specific {tr.type}</option>
                        </select>
                      </div>
                      <div><label style={{ fontFamily:T.sans, fontSize:10, color:T.muted, display:"block", marginBottom:3 }}>Value</label><input style={inp} type="number" value={tr.usageInterval||""} onChange={e=>setTrigger(i,"usageInterval",e.target.value)} placeholder="100" /></div>
                      <div style={{ display:"flex", alignItems:"flex-end", paddingBottom:2 }}><span style={{ fontFamily:T.sans, fontSize:11, color:T.muted }}>{tr.type==="hours"?"engine hours":"miles"}</span></div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:14, flexWrap:"wrap" }}>
            <Btn variant="secondary" onClick={()=>{ setTaskModal(false); setEditTaskId(null); setTaskForm(blankTaskForm()); }}>Cancel</Btn>
            {editTaskId&&<Btn variant="secondary" onClick={()=>copyPMTask({...taskForm,id:editTaskId})}>Copy as New</Btn>}<Btn onClick={saveTask}>{editTaskId?"Update Task":"Save Task to Library"}</Btn>
          </div>
        </Modal>
      )}

      {modal==="manualTrigger"&&(
        <Modal title="Manual PM Service Trigger" maxWidth={860} onClose={()=>setModal(null)}>
          <p style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, color:T.subtext }}>
            Manually create a Service work order by choosing the equipment first, then the task. The generated work order will include the task steps.
          </p>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
            <Field label="Equipment to Service" half>
              <select style={{ ...sel, minWidth:320, width:"100%" }} value={manualForm.equipmentId||""} onChange={e=>setManualForm(f=>({...f,equipmentId:e.target.value}))}>
                <option value="">-- Select Equipment --</option>
                {maintainableAssets.map(e=><option key={e.id} value={e.id}>{e.id} — {e.name}{e.assetType==="Attachment"?` (Attachment on ${e.parentName})`:""}</option>)}
              </select>
            </Field>
            <Field label="Task to Trigger" half>
              <select style={{ ...sel, minWidth:320, width:"100%" }} value={manualForm.taskId||""} onChange={e=>setManualForm(f=>({...f,taskId:e.target.value}))}>
                <option value="">-- Select Task --</option>
                {pmTasks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
          </div>
          {manualForm.equipmentId && manualForm.taskId && (()=>{
            const eq=maintainableAssets.find(e=>String(e.id)===String(manualForm.equipmentId));
            const task=pmTasks.find(t=>t.id===manualForm.taskId);
            const steps=(task?.steps||[]).filter(Boolean);
            return (
              <div style={{ background:T.accentLt, border:`1px solid ${T.accent}44`, borderRadius:8, padding:"12px 14px", marginTop:8, fontFamily:T.sans, fontSize:12, color:T.subtext }}>
                <div>This will create an open <b>Service Work Order</b> for <b>{eq?.name||manualForm.equipmentId}</b> using <b>{task?.name}</b>.</div>
                {steps.length>0 && <div style={{ marginTop:8 }}><b>Steps included:</b> {steps.length}</div>}
              </div>
            );
          })()}
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={manualTriggerService}>Create Service WO</Btn>
          </div>
        </Modal>
      )}

      {/* Create Maintenance Schedule */}
      {modal==="schedule"&&(
        <Modal title={schForm.id?"Edit Assigned Preventative Maintenance":"Task-to-Equipment"} maxWidth={920} onClose={()=>setModal(null)}>
          <p style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, color:T.subtext }}>
            Assign a PM task to equipment. The trigger comes from the task itself; this screen only links the task to the equipment.
          </p>
          {!schForm.id && <div style={{ background:T.accentLt, border:`1px solid ${T.accent}44`, borderRadius:10, padding:"10px 12px", marginBottom:14, fontFamily:T.sans, fontSize:12, color:T.subtext }}>
            Select multiple equipment items and multiple service tasks to create them all at once. This will create <b>{((schForm.equipmentIds||[]).length || (schForm.equipmentId?1:0)) * ((schForm.taskIds||[]).length || (schForm.taskId?1:0))}</b> assignment{(((schForm.equipmentIds||[]).length || (schForm.equipmentId?1:0)) * ((schForm.taskIds||[]).length || (schForm.taskId?1:0)))===1?"":"s"}; duplicates are skipped.
          </div>}
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
            {schForm.id ? (
              <>
                <div style={{ gridColumn:"span 2", marginBottom:14 }}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Equipment *</label>
                  <select style={sel} value={schForm.equipmentId} onChange={e=>setSchForm(f=>({...f,equipmentId:e.target.value,equipmentIds:e.target.value?[e.target.value]:[]}))}>
                    <option value="">-- Select Equipment --</option>
                    {maintainableAssets.map(e=><option key={e.id} value={e.id}>{e.name} ({e.id}){e.assetType==="Attachment"?` — Attachment on ${e.parentName}`:""}</option>)}
                  </select>
                </div>
                <div style={{ gridColumn:"span 2", marginBottom:14 }}>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Service Task</label>
                  <div style={{ display:"flex", gap:8, alignItems:"center" }}>
                    <select style={{ ...sel, flex:1 }} value={schForm.taskId||""} onChange={e=>{
                      const t = pmTasks.find(t=>t.id===e.target.value);
                      if(t) setSchForm(f=>({...f, taskId:t.id, taskIds:[t.id], task:t.name, ...getTaskTriggerSettings(t)}));
                      else  setSchForm(f=>({...f,taskId:"",taskIds:[],task:""}));
                    }}>
                      <option value="">-- Pick from Tasks Library --</option>
                      {pmTasks.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}
                    </select>
                  </div>
                </div>
              </>
            ) : (
              <div style={{ gridColumn:"span 2", display:"grid", gridTemplateColumns:"repeat(auto-fit, minmax(280px, 1fr))", gap:14, marginBottom:14 }}>
                <div>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Equipment * ({(schForm.equipmentIds||[]).length} selected)</label>
                  <AssignmentSearchPicker label="equipment" items={maintainableAssets} selected={schForm.equipmentIds||[]} equipment={true} onChange={ids=>setSchForm(f=>({...f,equipmentIds:ids,equipmentId:ids[0]||""}))}/>

                </div>
                <div>
                  <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Service Tasks ({(schForm.taskIds||[]).length} selected)</label>
                  <AssignmentSearchPicker label="service tasks" items={pmTasks} selected={schForm.taskIds||[]} equipment={false} onChange={ids=>{const first=ids[0]||"";const t=pmTasks.find(t=>String(t.id)===String(first));setSchForm(f=>({...f,taskIds:ids,taskId:first,task:t?.name||"",...(t?getTaskTriggerSettings(t):{})}));}}/>

                </div>
              </div>
            )}
            {schForm.taskId && (()=>{ const selectedTask = pmTasks.find(t=>t.id===schForm.taskId); return (
              <div style={{ gridColumn:"span 2", marginBottom:14, background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8, padding:"10px 12px" }}>
                <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text, marginBottom:4 }}>Trigger controlled by the selected task</div>
                <div style={{ fontFamily:T.sans, fontSize:12, color:T.subtext }}>{describeTaskTriggers(selectedTask)}</div>
              </div>
            ); })()}
            <Field label="Last Service Date" half><input style={inp} type="date" value={schForm.lastDoneDate} onChange={SF("lastDoneDate")} /></Field>
            {(schForm.triggerType==="usage"||schForm.triggerType==="both")&&(
              <Field label={`Usage at Last Service (${schForm.usageType})`} half><input style={inp} type="number" value={schForm.lastDoneUsage} onChange={SF("lastDoneUsage")} placeholder="e.g. 100" /></Field>
            )}
          </div>
          {schForm.equipmentId&&schForm.task&&(
            <div style={{ background:T.accentLt, border:`1px solid ${T.accent}44`, borderRadius:8, padding:"12px 14px", marginTop:8 }}>
              <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.accent, marginBottom:6 }}>Preview</div>
              {buildScheduleTriggers((pmTasks.find(t=>t.id===schForm.taskId)?.triggers)||[], schForm.lastDoneDate, schForm.lastDoneUsage).map((tr,i)=>(
                <div key={i} style={{ fontFamily:T.sans, fontSize:13, color:T.text, marginBottom:4 }}>
                  {tr.type==="time" ? <>Next due date: <b>{tr.nextDueDate||"—"}</b> <span style={{ color:T.muted }}>({tr.timeInterval} {tr.timeUnit})</span></> : <>Next due at: <b>{tr.nextDueUsage||"—"} {tr.type}</b></>}
                </div>
              ))}
            </div>
          )}
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={saveSchedule}>{schForm.id?"Save Schedule":"Create Assignment(s)"}</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* SPENDING */

function Spending({ state }) {
  const [period, setPeriod] = useState("all");
  const includeLabor = spendingIncludesLabor(state.settings);
  const spendingLabel = spendingTotalLabel(state.settings);

  /* Period filtering */
  const now = new Date();
  const filterByPeriod = (w) => {
    const d = new Date(w.completed || w.created || "2000-01-01");
    if(period==="monthly") {
      return d.getFullYear()===now.getFullYear() && d.getMonth()===now.getMonth();
    }
    if(period==="biannual") {
      const sixMonthsAgo = new Date(now); sixMonthsAgo.setMonth(now.getMonth()-6);
      return d >= sixMonthsAgo;
    }
    if(period==="fy") {
      const fyStart = new Date(now.getFullYear(), 9, 1); /* Oct 1 */
      const fyEnd   = new Date(now.getFullYear()+1, 8, 30);
      if(now.getMonth()<9) { fyStart.setFullYear(now.getFullYear()-1); fyEnd.setFullYear(now.getFullYear()); }
      return d >= fyStart && d <= fyEnd;
    }
    if(period==="annual") {
      const yearAgo = new Date(now); yearAgo.setFullYear(now.getFullYear()-1);
      return d >= yearAgo;
    }
    return true;
  };

  const PERIODS = [["all","All Time"],["monthly","This Month"],["biannual","Last 6 Months"],["fy","Fiscal Year"],["annual","Last 12 Months"]];

  const wos = state.workOrders.filter(filterByPeriod);
  const totalCost = w => woSpendingTotal(w, includeLabor);
  const totLabor  = wos.reduce((s,w)=>s+woCostBreakdown(w).labor,0);
  const totParts  = wos.reduce((s,w)=>s+woCostBreakdown(w).parts,0);
  const totServices = wos.reduce((s,w)=>s+woCostBreakdown(w).outsideServices,0);
  const grand     = wos.reduce((s,w)=>s+totalCost(w),0);

  /* By Equipment */
  const byEq = {};
  wos.forEach(w=>{ const b=woCostBreakdown(w); if(!byEq[w.equipment])byEq[w.equipment]={labor:0,parts:0,services:0,count:0}; byEq[w.equipment].labor+=b.labor; byEq[w.equipment].parts+=b.parts; byEq[w.equipment].services+=b.outsideServices; byEq[w.equipment].count++; });

  /* By Category (equipment category) */
  const byCat = {};
  wos.forEach(w=>{ const eq=state.equipment.find(e=>e.id===w.equipment); const cat=eq?.category||eq?.type||"Uncategorized"; const b=woCostBreakdown(w); if(!byCat[cat])byCat[cat]={total:0,labor:0,parts:0,services:0,count:0}; byCat[cat].total+=totalCost(w); byCat[cat].labor+=b.labor; byCat[cat].parts+=b.parts; byCat[cat].services+=b.outsideServices; byCat[cat].count++; });

  /* By Month */
  const byMonth = {};
  wos.forEach(w=>{ const m=(w.completed||w.created||"").slice(0,7); if(m){ const b=woCostBreakdown(w); if(!byMonth[m])byMonth[m]={labor:0,parts:0,services:0}; byMonth[m].labor+=b.labor; byMonth[m].parts+=b.parts; byMonth[m].services+=b.outsideServices; }});

  /* By WO Type */
  const byType = {};
  wos.forEach(w=>{ const t=w.woType||"Other"; if(!byType[t])byType[t]=0; byType[t]+=totalCost(w); });

  const Bar = ({pct, color}) => (
    <div style={{ background:T.border, borderRadius:3, height:8, flex:1 }}>
      <div style={{ background:color||T.accent, height:"100%", width:`${Math.min(pct,100)}%`, borderRadius:3, transition:"width .5s" }} />
    </div>
  );

  return (
    <div>
      {/* Period filter */}
      <div style={{ display:"flex", gap:6, marginBottom:18, flexWrap:"wrap" }}>
        {PERIODS.map(([v,l])=>(
          <button key={v} onClick={()=>setPeriod(v)} style={{ padding:"7px 16px", borderRadius:7, border:`1px solid ${period===v?T.accent:T.border}`, background:period===v?T.accentLt:"#fff", color:period===v?T.accent:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:period===v?700:400 }}>{l}</button>
        ))}
      </div>
      <div style={{ marginBottom:12, padding:"10px 12px", border:`1px solid ${T.border}`, borderRadius:10, background:T.grayLt, fontFamily:T.sans, fontSize:12, color:T.subtext }}>
        Spending totals are currently showing <b>{includeLabor ? "parts + outside services + labor" : "parts + outside services only"}</b>. Change this in Settings → Work Order Defaults.
      </div>

      {/* Summary cards */}
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))", gap:12, marginBottom:20 }}>
        {[["Labor",moneyFmt(totLabor),T.accent],["Parts",moneyFmt(totParts),"#7c3aed"],["Outside Services",moneyFmt(totServices),T.green],[spendingLabel,moneyFmt(grand),T.text],["Work Orders",wos.length,T.muted]].map(([l,v,c])=>(
          <Card key={l} style={{ padding:"14px 16px" }}>
            <div style={{ fontFamily:T.sans, fontSize:22, fontWeight:700, color:c }}>{v}</div>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:3 }}>{l}</div>
          </Card>
        ))}
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16, marginBottom:16 }}>
        {/* By Equipment */}
        <Card>
          <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, marginBottom:14 }}>By Equipment</div>
          {Object.entries(byEq).sort((a,b)=>((includeLabor?b[1].labor:0)+b[1].parts+b[1].services)-((includeLabor?a[1].labor:0)+a[1].parts+a[1].services)).slice(0,8).map(([eqId,d])=>{
            const eq=state.equipment.find(e=>e.id===eqId);
            const tot=includeLabor ? d.labor+d.parts+d.services : d.parts+d.services;
            const pct=grand>0?tot/grand*100:0;
            return (
              <div key={eqId} style={{ marginBottom:12 }}>
                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                  <span style={{ fontFamily:T.sans, fontSize:12, fontWeight:500, color:T.text, overflow:"hidden", textOverflow:"ellipsis", whiteSpace:"nowrap", maxWidth:"65%" }}>{eq?.name||eqId}</span>
                  <span style={{ fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(tot)}</span>
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <Bar pct={pct} />
                  <span style={{ fontFamily:T.mono, fontSize:10, color:T.muted, minWidth:28 }}>{Math.round(pct)}%</span>
                </div>
                <div style={{ fontFamily:T.sans, fontSize:10, color:T.muted, marginTop:2 }}>{d.count} WOs · Parts {moneyFmt(d.parts)} · Services {moneyFmt(d.services)} · Labor {moneyFmt(d.labor)}</div>
              </div>
            );
          })}
          {Object.keys(byEq).length===0&&<div style={{ fontFamily:T.sans, fontSize:13, color:T.muted }}>No data for period.</div>}
        </Card>

        {/* By Category */}
        <Card>
          <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, marginBottom:14 }}>By Category</div>
          {Object.entries(byCat).sort((a,b)=>b[1].total-a[1].total).map(([cat,d])=>{
            const pct=grand>0?d.total/grand*100:0;
            return (
              <div key={cat} style={{ marginBottom:12 }}>
                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                  <span style={{ fontFamily:T.sans, fontSize:12, fontWeight:500, color:T.text }}>{cat}</span>
                  <span style={{ fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(d.total)}</span>
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <Bar pct={pct} color="#7c3aed" />
                  <span style={{ fontFamily:T.mono, fontSize:10, color:T.muted, minWidth:28 }}>{Math.round(pct)}%</span>
                </div>
                <div style={{ fontFamily:T.sans, fontSize:10, color:T.muted, marginTop:2 }}>{d.count} WOs · Parts {moneyFmt(d.parts)} · Services {moneyFmt(d.services)} · Labor {moneyFmt(d.labor)}</div>
              </div>
            );
          })}
          {Object.keys(byCat).length===0&&<div style={{ fontFamily:T.sans, fontSize:13, color:T.muted }}>No data for period.</div>}
        </Card>
      </div>

      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:16 }}>
        {/* By Month */}
        <Card>
          <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, marginBottom:14 }}>Monthly Trend</div>
          {Object.entries(byMonth).sort().reverse().slice(0,12).map(([m,d])=>{
            const tot=includeLabor ? d.labor+d.parts+d.services : d.parts+d.services;
            const pct=grand>0?tot/grand*100:0;
            return (
              <div key={m} style={{ marginBottom:12 }}>
                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                  <span style={{ fontFamily:T.sans, fontSize:12, color:T.text }}>{m}</span>
                  <span style={{ fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(tot)}</span>
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <Bar pct={pct} color={T.green} />
                  <span style={{ fontFamily:T.mono, fontSize:10, color:T.muted, minWidth:28 }}>{Math.round(pct)}%</span>
                </div>
              </div>
            );
          })}
          {Object.keys(byMonth).length===0&&<div style={{ fontFamily:T.sans, fontSize:13, color:T.muted }}>No data for period.</div>}
        </Card>

        {/* By WO Type */}
        <Card>
          <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, marginBottom:14 }}>By Work Order Type</div>
          {Object.entries(byType).sort((a,b)=>b[1]-a[1]).map(([type,tot])=>{
            const pct=grand>0?tot/grand*100:0;
            const typeColors={"Service":"#1e40af","Inspection":T.green,"Repair":T.red,"Other":T.muted};
            return (
              <div key={type} style={{ marginBottom:12 }}>
                <div style={{ display:"flex", justifyContent:"space-between", marginBottom:4 }}>
                  <span style={{ fontFamily:T.sans, fontSize:12, fontWeight:500, color:typeColors[type]||T.text }}>{type}</span>
                  <span style={{ fontFamily:T.mono, fontSize:12, color:T.subtext }}>{moneyFmt(tot)}</span>
                </div>
                <div style={{ display:"flex", alignItems:"center", gap:8 }}>
                  <Bar pct={pct} color={typeColors[type]||T.accent} />
                  <span style={{ fontFamily:T.mono, fontSize:10, color:T.muted, minWidth:28 }}>{Math.round(pct)}%</span>
                </div>
              </div>
            );
          })}
          {Object.keys(byType).length===0&&<div style={{ fontFamily:T.sans, fontSize:13, color:T.muted }}>No data for period.</div>}
        </Card>
      </div>
    </div>
  );
}



/* USER PROFILE */


/* USAGE TRACKING */

function UsageTracking({ state, dispatch, syncStatus="idle", lastSaveError=null, onRetrySave, draftScope="" }) {
  const [detailEq, setDetailEq]    = useState(null); /* equipment id for detail modal */
  const [editLog, setEditLog]      = useState(null); /* usage log being corrected */
  const [entry,setEntry,entryRef,storageError]=useSpreadsheetDrafts("maintforge.usage-grid.v1:"+(draftScope||spreadsheetDraftScope(state)));
  const [usageFilter,setUsageFilter]=useState("missing");
  const [selectedWeek,setSelectedWeek]=useState("");
  const [clock,setClock]=useState(()=>Date.now());
  const [rowErrors,setRowErrors]=useState({});
  const [pendingEq,setPendingEq]=useState({});
  const sawSaving=useRef(false);
  useEffect(()=>{
    const tick=()=>setClock(Date.now());const timer=setInterval(tick,60000);window.addEventListener("focus",tick);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",tick);};
  },[]);
  useEffect(()=>{
    if(syncStatus==="saving")sawSaving.current=true;
    if(syncStatus==="saved"&&sawSaving.current){setPendingEq({});sawSaving.current=false;}
  },[syncStatus]);
  const thisWeek=usageWeek(usageLocalDate(new Date(clock)));
  const week=selectedWeek?usageWeek(selectedWeek):thisWeek;
  const defaultDate=week.start===thisWeek.start?usageLocalDate(new Date(clock)):week.start;
  const [usageSearch, setUsageSearch] = useState("");
  const [usageSort, setUsageSort] = useState("asc");

  const trackableEq = React.useMemo(()=>(state.equipment||[]).filter(e=>e.trackUsage&&!usageTrackingIsOff(e)),[state.equipment]);
  const allLogs     = state.usageLogs || [];

  const logsByEquipment=React.useMemo(()=>{
    const grouped=new Map();
    allLogs.forEach((log,index)=>{const id=String(log.equipmentId);if(!grouped.has(id))grouped.set(id,[]);grouped.get(id).push({...log,_idx:index});});
    grouped.forEach(logs=>logs.sort((a,b)=>String(b.date||"").localeCompare(String(a.date||""))||String(b.createdAt||"").localeCompare(String(a.createdAt||""))||b._idx-a._idx));
    return grouped;
  },[allLogs]);
  const logsFor=eqId=>logsByEquipment.get(String(eqId))||[];
  const latestLogFor = (eqId) => logsFor(eqId)[0] || null;
  /* Current reading = most recent log entry value (not cumulative) */
  const currentOf = (eqId, field) => {
    const logs = logsFor(eqId);
    const latest = logs.find(l=>String(l[field] ?? "").trim());
    if(latest)return Number(latest[field]);
    const eq=(state.equipment||[]).find(e=>String(e.id)===String(eqId));
    const raw=eq?.[field==="hours"?"currentHours":"currentMileage"]??eq?.[field];
    return raw!==null&&raw!==undefined&&String(raw).trim()!==""&&Number.isFinite(Number(raw))?Number(raw):null;
  };
  /* Fuel IS cumulative (gallons added each fill-up) */
  const totalFuelOf = (eqId) => logsFor(eqId).reduce((s,l)=>s+(+(l.fuel||0)),0);

  const eqEntry=(eqId)=>entryRef.current[String(eqId)]||{date:defaultDate,hours:"",mileage:"",fuel:"",notes:""};
  const setEqEntry=(eqId,k,v)=>{
    setEntry(prev=>({...prev,[String(eqId)]:{...eqEntry(eqId),[k]:v}}));
    setRowErrors(prev=>({...prev,[String(eqId)]:""}));
  };
  const weeklyProgress=React.useMemo(()=>new Map(trackableEq.map(eq=>[String(eq.id),weeklyUsageProgress(allLogs,eq,week)])),[allLogs,trackableEq,week.start,week.end]);
  const progressFor=eq=>weeklyProgress.get(String(eq.id));
  const awaitingSave=eq=>pendingEq[String(eq.id)]||syncStatus==="error";
  const updated=eq=>progressFor(eq).complete&&!awaitingSave(eq);
  const updatedCount=trackableEq.filter(updated).length;
  const save=(eq,unchanged=false)=>{
    if(!eq)return;
    const e=eqEntry(eq.id), mode=eq.usageType||"hours";
    const cleaned={date:e.date||defaultDate,hours:mode==="mileage"?"":String(e.hours??"").trim(),mileage:mode==="hours"?"":String(e.mileage??"").trim(),fuel:eq.fuelTracking===false?"":String(e.fuel??"").trim(),notes:String(e.notes??"").trim()};
    const fail=message=>{setRowErrors(prev=>({...prev,[String(eq.id)]:message}));return false;};
    if(unchanged){
      for(const field of (mode==="both"?["hours","mileage"]:[mode==="mileage"?"mileage":"hours"])){
        if(cleaned[field]!=="")return fail("Save your new readings first, then confirm unchanged if needed.");
        const current=currentOf(eq.id,field);
        if(current===null)return fail(`Enter an initial ${field} reading before confirming unchanged.`);
        cleaned[field]=String(current);
      }
      cleaned.notes=cleaned.notes?`${cleaned.notes} · Confirmed unchanged`:"Confirmed unchanged";
    }
    if(!cleaned.hours&&!cleaned.mileage&&!cleaned.fuel)return fail("Enter a reading, or confirm unchanged.");
    if(!isValidISODate(cleaned.date)||cleaned.date>usageLocalDate())return fail("Enter a valid reading date that is not in the future.");
    for(const field of ["hours","mileage","fuel"])if(cleaned[field]!==""&&(!Number.isFinite(Number(cleaned[field]))||Number(cleaned[field])<0))return fail("Readings and fuel must be nonnegative numbers.");
    const warnings=[];
    for(const field of ["hours","mileage"]){const current=currentOf(eq.id,field);if(cleaned[field]!==""&&current!==null&&Number(cleaned[field])<current)warnings.push(`${field=== "hours"?"Hours":"Mileage"} entered (${cleaned[field]}) are lower than the current reading (${current}).`);}
    if(warnings.length&&!confirm(`${warnings.join("\n")}\n\nSave this lower reading?`))return fail("Lower reading not saved. Your draft is still here.");
    dispatch({type:"ADD_USAGE_LOG",payload:{...cleaned,equipmentId:eq.id,id:genId("UL"),createdAt:new Date().toISOString(),source:unchanged?"Weekly unchanged":"Usage spreadsheet"}});
    setPendingEq(prev=>({...prev,[String(eq.id)]:true}));
    setEntry(prev=>{const next={...prev};delete next[String(eq.id)];return next;});
    setRowErrors(prev=>({...prev,[String(eq.id)]:""}));
    return true;
  };
  const saveOnEnter=(ev,eq)=>{if(ev.key==="Enter"){ev.preventDefault();ev.stopPropagation();save(eq);}};
  const leaveRow=(event,eq)=>{
    if(event.currentTarget.contains(event.relatedTarget))return;
    if(!Object.hasOwn(entryRef.current,String(eq.id)))return;
    const e=eqEntry(eq.id);
    if([e.hours,e.mileage,e.fuel].some(v=>String(v??"").trim()!==""))save(eq);
  };

  const del = id => { if(confirm("Delete this entry?")) dispatch({type:"DELETE_USAGE_LOG", payload:id}); };

  const saveEditLog = () => {
    if(!editLog) return;
    if(!String(editLog.hours||"").trim() && !String(editLog.mileage||"").trim() && !String(editLog.fuel||"").trim()) {
      alert("Enter at least one value, or delete the log instead.");
      return;
    }
    const otherLogs=(state.usageLogs||[]).filter(l=>String(l.equipmentId)===String(editLog.equipmentId) && String(l.id)!==String(editLog.id));
    const maxOther=(field)=>Math.max(0,...otherLogs.map(l=>+(l[field]||0)).filter(Number.isFinite));
    const warnings=[];
    if(String(editLog.hours||"").trim() && +editLog.hours < maxOther("hours")) warnings.push(`Hours entered (${editLog.hours}) are lower than another recorded reading (${maxOther("hours")}).`);
    if(String(editLog.mileage||"").trim() && +editLog.mileage < maxOther("mileage")) warnings.push(`Mileage entered (${editLog.mileage}) is lower than another recorded reading (${maxOther("mileage")}).`);
    if(warnings.length && !confirm(`${warnings.join("\n")}\n\nDo you want to proceed and save this lower reading?`)) return;
    dispatch({ type:"UPDATE_USAGE_LOG", payload:editLog });
    setEditLog(null);
  };

  const renderEditUsageModal = () => {
    if(!editLog) return null;
    const eq = state.equipment.find(e=>e.id===editLog.equipmentId);
    const mode = eq?.usageType || "both";
    const showH = mode==="hours" || mode==="both";
    const showM = mode==="mileage" || mode==="both";
    return (
      <Modal title={(eq?.name || "Equipment") + " — Correct Usage Entry"} onClose={()=>setEditLog(null)}>
        <div style={{ display:"grid", gap:12 }}>
          <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>Use this only to correct a wrong entry. This updates the selected usage history record.</div>
          <Field label="Date"><input style={inp} type="date" value={editLog.date||today()} onChange={e=>setEditLog(l=>({...l,date:e.target.value}))} /></Field>
          {showH && <Field label="Hours"><input style={inp} type="number" step="0.1" value={editLog.hours||""} onChange={e=>setEditLog(l=>({...l,hours:e.target.value}))} /></Field>}
          {showM && <Field label="Mileage"><input style={inp} type="number" step="1" value={editLog.mileage||""} onChange={e=>setEditLog(l=>({...l,mileage:e.target.value}))} /></Field>}
          {eq?.fuelTracking!==false&&<Field label="Fuel Added (gal)"><input style={inp} type="number" step="0.1" value={editLog.fuel||""} onChange={e=>setEditLog(l=>({...l,fuel:e.target.value}))} /></Field>}
          <Field label="Notes"><textarea style={{...inp,minHeight:70}} value={editLog.notes||""} onChange={e=>setEditLog(l=>({...l,notes:e.target.value}))} /></Field>
          <div style={{ display:"flex", justifyContent:"flex-end", gap:8 }}><Btn variant="secondary" onClick={()=>setEditLog(null)}>Cancel</Btn><Btn onClick={saveEditLog}>Save Correction</Btn></div>
        </div>
      </Modal>
    );
  };

  /* Detail modal for an equipment */
  const renderDetailModal = (eqId) => {
    const eq   = state.equipment.find(e=>e.id===eqId);
    if(!eq) return null;
    const logs = logsFor(eqId);
    const mode = eq.usageType||"hours";
    const showH = mode==="hours"||mode==="both";
    const showM = mode==="mileage"||mode==="both";
    const totH  = currentOf(eqId,"hours");
    const totM  = currentOf(eqId,"mileage");
    const fuelEnabled = eq.fuelTracking !== false;
    const totF  = totalFuelOf(eqId);
    return (
      <Modal title={eq.name+" — Usage Report"} onClose={()=>setDetailEq(null)}>
        <div style={{ display:"flex", gap:10, marginBottom:16, flexWrap:"wrap" }}>
          {showH&&<div style={{ flex:1, background:T.accentLt, borderRadius:8, padding:"12px 16px", border:`1px solid ${T.borderHi}`, minWidth:120 }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.accent, textTransform:"uppercase", letterSpacing:.5 }}>Total Hours</div>
            <div style={{ fontFamily:T.sans, fontSize:28, fontWeight:800, color:T.accent }}>{totH===null?"—":totH.toFixed(1)}</div>
          </div>}
          {showM&&<div style={{ flex:1, background:"#f0fdf4", borderRadius:8, padding:"12px 16px", border:"1px solid #86efac", minWidth:120 }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.green, textTransform:"uppercase", letterSpacing:.5 }}>Total Mileage</div>
            <div style={{ fontFamily:T.sans, fontSize:28, fontWeight:800, color:T.green }}>{totM===null?"—":totM.toLocaleString()}</div>
          </div>}
          {fuelEnabled&&<div style={{ flex:1, background:"#faf5ff", borderRadius:8, padding:"12px 16px", border:"1px solid #e9d5ff", minWidth:120 }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:"#7c3aed", textTransform:"uppercase", letterSpacing:.5 }}>Total Fuel (gal)</div>
            <div style={{ fontFamily:T.sans, fontSize:28, fontWeight:800, color:"#7c3aed" }}>{totF.toFixed(1)}</div>
          </div>}
          <div style={{ flex:1, background:T.grayLt, borderRadius:8, padding:"12px 16px", border:`1px solid ${T.border}`, minWidth:120 }}>
            <div style={{ fontFamily:T.sans, fontSize:10, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>Log Entries</div>
            <div style={{ fontFamily:T.sans, fontSize:28, fontWeight:800, color:T.text }}>{logs.length}</div>
          </div>
        </div>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
          <thead>
            <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
              {["Date", showH&&"Hours", showM&&"Mileage",fuelEnabled&&"Fuel (gal)","Notes",""].filter(Boolean).map(h=>(
                <th key={h} style={{ padding:"7px 12px", textAlign:"left", fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {logs.map((l,i)=>(
              <tr key={l.id} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                <td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12 }}>{l.date}</td>
                {showH&&<td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:l.hours?"#1e40af":T.muted }}>{l.hours||"—"}</td>}
                {showM&&<td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:l.mileage?T.green:T.muted }}>{l.mileage?Number(l.mileage).toLocaleString():"—"}</td>}
                {fuelEnabled&&<td style={{ padding:"8px 12px", fontFamily:T.mono, fontSize:12, color:l.fuel?"#7c3aed":T.muted }}>{l.fuel||"—"}</td>}
                <td style={{ padding:"8px 12px", color:T.subtext, fontSize:12 }}>{l.notes||""}</td>
                <td style={{ padding:"8px 12px" }}>
                  <button onClick={()=>setEditLog({...l})} title="Edit usage entry" style={{ background:"none", border:"none", color:T.accent, cursor:"pointer", fontFamily:T.sans, fontSize:14, fontWeight:700, marginRight:8 }}>✏️</button>
                  <button onClick={()=>del(l.id)} style={{ background:"none", border:"none", color:T.red, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:600 }}>Del</button>
                </td>
              </tr>
            ))}
            {logs.length===0&&<tr><td colSpan={6} style={{ padding:28, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13 }}>No entries yet.</td></tr>}
          </tbody>
        </table>
      </Modal>
    );
  };

  const visibleTrackableEq = [...trackableEq]
    .filter(eq=>usageFilter==="all"||(usageFilter==="updated"?updated(eq):!updated(eq)))
    .filter(eq => {
      const q = usageSearch.trim().toLowerCase();
      if(!q) return true;
      return [eq.name, eq.id, eq.category, eq.type, eq.make, eq.model]
        .some(v => String(v||"").toLowerCase().includes(q));
    })
    .sort((a,b) => {
      // Usage/Mileage alphabetical order is based on EQUIPMENT NUMBER, not nomenclature/name.
      const av = String(a.id || "").trim().toLowerCase();
      const bv = String(b.id || "").trim().toLowerCase();
      const cmp = av.localeCompare(bv, undefined, {numeric:true, sensitivity:"base"});
      return usageSort === "desc" ? -cmp : cmp;
    });

  if(trackableEq.length===0) return (
    <Card>
      <div style={{ textAlign:"center", padding:"48px 0", color:T.muted, fontFamily:T.sans }}>
        <div style={{ fontSize:48, marginBottom:12 }}>📊</div>
        <div style={{ fontSize:15, fontWeight:600, color:T.text, marginBottom:6 }}>No equipment has usage tracking enabled</div>
        <div style={{ fontSize:13 }}>Go to Equipment, edit a record, and turn on Usage Tracking.</div>
      </div>
    </Card>
  );

  return (
    <div>
      {detailEq && renderDetailModal(detailEq)}
      {editLog && renderEditUsageModal()}

      <SpreadsheetSyncNotice syncStatus={syncStatus} lastSaveError={lastSaveError} onRetrySave={onRetrySave}/>
      {storageError&&<div role="alert" style={{color:T.red,fontSize:12,marginBottom:10}}>{storageError}</div>}
      <div style={{display:"flex",gap:10,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <strong style={{fontSize:14}}>Weekly Usage Update</strong>
        <button type="button" aria-label="Previous week" onClick={()=>setSelectedWeek(usageWeek(week.start,-1).start)}>‹</button>
        <label style={{fontSize:12}}>Week of <input aria-label="Usage week" type="date" value={week.start} max={thisWeek.start} onChange={e=>{if(isValidISODate(e.target.value))setSelectedWeek(usageWeek(e.target.value).start);}} style={{...inp,width:150,padding:6}}/></label>
        <button type="button" aria-label="Next week" disabled={week.start>=thisWeek.start} onClick={()=>setSelectedWeek(usageWeek(week.start,1).start)}>›</button>
        {selectedWeek&&<button type="button" onClick={()=>setSelectedWeek("")}>This week</button>}
        <span role="status" aria-live="polite" style={{fontSize:13,color:T.subtext}}>{updatedCount} of {trackableEq.length} updated · {trackableEq.length-updatedCount} remaining</span>
      </div>
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap",marginBottom:10}}>
        <input aria-label="Search usage equipment" style={{...inp,flex:"1 1 220px",padding:8}} value={usageSearch} onChange={e=>setUsageSearch(e.target.value)} placeholder="Search equipment #, name, make or model"/>
        <select aria-label="Weekly usage filter" style={{...inp,width:"auto",padding:8}} value={usageFilter} onChange={e=>setUsageFilter(e.target.value)}><option value="missing">Missing Updates</option><option value="all">All Equipment</option><option value="updated">Updated</option></select>
        <select aria-label="Usage sort order" style={{...inp,width:"auto",padding:8}} value={usageSort} onChange={e=>setUsageSort(e.target.value)}><option value="asc">Equipment # ↑</option><option value="desc">Equipment # ↓</option></select>
      </div>
      <p style={{fontSize:12,color:T.subtext,margin:"0 0 10px"}}>Drafts kept as you type. Press Enter, tap ✓, or leave a row to save. Tab moves between fields. Week: Monday–Sunday. Fuel alone does not mark usage checked.</p>
      <div className="mf-spreadsheet-scroll" role="region" aria-label="Weekly usage spreadsheet" tabIndex={0} style={{overflowX:"auto",border:`1px solid ${T.border}`,borderRadius:6}}>
        <table className="mf-spreadsheet" style={{width:"100%",minWidth:1190,borderCollapse:"collapse",fontFamily:T.sans,fontSize:12,background:T.card}}>
          <thead><tr>{["Equipment # / Name","Current Hours","New Hours","Current Mileage","New Mileage","Fuel Added (gal)","Reading Date","Notes","Last Checked","This Week","Actions"].map(label=><th key={label} scope="col" style={{textAlign:"left",padding:"8px 7px",border:`1px solid ${T.border}`,background:T.grayLt,whiteSpace:"nowrap",fontSize:11}}>{label}</th>)}</tr></thead>
          <tbody>{visibleTrackableEq.map((eq,index)=>{
            const mode=eq.usageType||"hours",showH=mode==="hours"||mode==="both",showM=mode==="mileage"||mode==="both";
            const e=eqEntry(eq.id),progress=progressFor(eq),isUpdated=updated(eq),dirty=Object.hasOwn(entry,String(eq.id));
            const cell={padding:"5px 7px",border:`1px solid ${T.border}`,verticalAlign:"middle"};
            const input={...inp,padding:"6px 5px",fontSize:12,borderRadius:3,minHeight:32};
            const meter=(field,enabled)=>enabled?<input aria-label={`${eq.id} new ${field}`} style={{...input,width:90}} type="number" min="0" step="any" placeholder="New reading" value={e[field]} onChange={ev=>setEqEntry(eq.id,field,ev.target.value)} onKeyDown={ev=>saveOnEnter(ev,eq)}/>:<span style={{color:T.muted}}>N/A</span>;
            const format=field=>{const reading=currentOf(eq.id,field);return reading===null?"—":reading.toLocaleString(undefined,{maximumFractionDigits:2});};
            return <tr key={eq.id} data-equipment-id={eq.id} onBlur={event=>leaveRow(event,eq)} style={{background:index%2?T.grayLt:T.card}}>
              <th scope="row" style={{...cell,textAlign:"left",minWidth:180,maxWidth:240}}><button type="button" onClick={()=>setDetailEq(eq.id)} style={{border:0,background:"transparent",padding:0,cursor:"pointer",textAlign:"left",color:T.text,font:"inherit"}}><b style={{color:T.accent}}>{eq.id}</b> · {eq.name||eq.nomenclature||"Equipment"}</button></th>
              <td style={{...cell,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{showH?format("hours"):"N/A"}</td><td style={cell}>{meter("hours",showH)}</td>
              <td style={{...cell,textAlign:"right",fontVariantNumeric:"tabular-nums"}}>{showM?format("mileage"):"N/A"}</td><td style={cell}>{meter("mileage",showM)}</td>
              <td style={cell}>{eq.fuelTracking!==false?<input aria-label={`${eq.id} fuel added`} style={{...input,width:85}} type="number" min="0" step="any" placeholder="Optional" value={e.fuel} onChange={ev=>setEqEntry(eq.id,"fuel",ev.target.value)} onKeyDown={ev=>saveOnEnter(ev,eq)}/>:"N/A"}</td>
              <td style={cell}><input aria-label={`${eq.id} reading date`} style={{...input,width:138}} type="date" max={usageLocalDate()} value={e.date} onChange={ev=>setEqEntry(eq.id,"date",ev.target.value)} onKeyDown={ev=>saveOnEnter(ev,eq)}/></td>
              <td style={cell}><input aria-label={`${eq.id} usage notes`} style={{...input,width:150}} placeholder="Optional" value={e.notes} onChange={ev=>setEqEntry(eq.id,"notes",ev.target.value)} onKeyDown={ev=>saveOnEnter(ev,eq)}/></td>
              <td style={{...cell,whiteSpace:"nowrap"}}>{logsFor(eq.id).find(log=>(showH&&String(log.hours??"").trim()!=="")||(showM&&String(log.mileage??"").trim()!==""))?.date||"—"}</td>
              <td style={{...cell,minWidth:125,color:isUpdated?T.green:T.subtext}}>{isUpdated?`✓ Updated ${progress.lastDate}`:progress.complete&&awaitingSave(eq)?"Awaiting account save":progress.checked?`${progress.checked}/${progress.total} readings checked`:"Needs update"}{dirty&&<div style={{fontSize:10,color:T.amber}}>Draft</div>}{rowErrors[String(eq.id)]&&<div role="alert" style={{fontSize:11,color:T.red,maxWidth:220}}>{rowErrors[String(eq.id)]}</div>}</td>
              <td style={{...cell,whiteSpace:"nowrap"}}><button type="button" aria-label={`Save usage ${eq.id}`} title="Save usage" onClick={()=>save(eq)} style={{color:T.accent,padding:"6px 9px",cursor:"pointer"}}>✓</button> <button type="button" aria-label={`Confirm unchanged ${eq.id}`} title="Confirm current readings unchanged" onClick={()=>save(eq,true)} style={{padding:6,cursor:"pointer",fontSize:11}}>Unchanged</button> <button type="button" aria-label={`Usage history ${eq.id}`} title="Usage history" onClick={()=>setDetailEq(eq.id)} style={{padding:6,cursor:"pointer"}}>🕘</button></td>
            </tr>;
          })}{!visibleTrackableEq.length&&<tr><td colSpan={11} style={{padding:24,textAlign:"center",color:T.subtext}}>{usageSearch?"No equipment matches your search.":usageFilter==="missing"?"All equipment has been updated for this week.":"No equipment in this view."}</td></tr>}</tbody>
        </table>
      </div>
    </div>
  );
}


function EquipmentInventory({ state, dispatch }) {
  const [tab, setInvTab]    = useState("active"); /* "active" | "turnedin" */
  const [modal, setModal]   = useState(null); /* "add" | "turnin" | item-object */
  const [form, setForm]     = useState({});
  const [turnInForm, setTurnInForm] = useState({ equipmentId:"", reason:"", date:today(), paperwork:"" });
  const [transferForm, setTransferForm] = useState({ equipmentId:"", targetLocationId:"", transferAttachments:true });
  const [search, setSearch] = useState("");
  const F = k => e => setForm(f=>({...f,[k]:e.target.value}));
  const isDark = T.bg === DARK_THEME.bg;

  const [missingEeOnly, setMissingEeOnly] = useState(false);

  /* Combine equipment from Equipment tab, equipment attachments, and inventory-only items */
  const eqAsInventory = (state.equipment||[]).map(e=>({
    id: e.id, name: e.name, eilNumber: e.eilNumber, serial: e.serial,
    category: e.category, location: e.location, make: e.make, model: e.model, year: e.year,
    acquisitionDate: e.acquisitionDate, acquisitionCost: e.acquisitionCost,
    notes: e.notes, condition: e.condition||"Good",
    turnInStatus: e.turnInStatus||"Active",
    turnInReason: e.turnInReason, turnInDate: e.turnInDate, turnInPaperwork: e.turnInPaperwork,
    _source: "equipment",
  }));
  const attachmentAsInventory = (state.equipment||[]).flatMap(e => (e.attachments||[]).map(at=>({
    id: at.id,
    name: at.name,
    eilNumber: at.eilNumber,
    serial: at.serial,
    category: at.category || "Attachment / Implement",
    location: at.location || e.location,
    make: at.make,
    model: at.model,
    year: at.year,
    acquisitionDate: at.acquisitionDate,
    acquisitionCost: at.acquisitionCost,
    notes: at.notes,
    condition: at.condition || "Good",
    turnInStatus: at.turnInStatus || "Active",
    turnInReason: at.turnInReason,
    turnInDate: at.turnInDate,
    turnInPaperwork: at.turnInPaperwork,
    documents: at.documents || [],
    parentEquipmentId: e.id,
    parentEquipmentName: e.name,
    _source: "attachment",
  })));
  const invOnly = (state.inventoryItems||[]).map(i=>({...i, _source:"inventory"}));
  const items    = [...eqAsInventory, ...attachmentAsInventory, ...invOnly];
  const orgLocations = normalizeMaintForgeLocations(state).filter(l=>l.active!==false);
  const inventoryLocationOptions = orgLocations.length
    ? orgLocations.map(l=>({ id:l.id || l.name, name:l.name || String(l.id || "Location") }))
    : ["Main Shop","Motor Pool","Storage"].map(name=>({ id:name, name }));
  const active   = items.filter(i=>!["Turned-in","Disposed"].includes(i.turnInStatus));
  const archived = items.filter(i=>["Turned-in","Disposed"].includes(i.turnInStatus));

  const filtered = (tab==="active"?active:archived).filter(i=> {
    const matchesSearch = `${i.name} ${i.eilNumber||""} ${i.serial||""} ${i.location||""} ${i.parentEquipmentName||""}`.toLowerCase().includes(search.toLowerCase());
    const noEe = !String(i.eilNumber||"").trim();
    return matchesSearch && (!missingEeOnly || noEe);
  });

  const CONDITIONS = ["New","Good","Poor","Damaged"];
  const TURNIN_STATUSES = ["Pending Turn-in","Turn-in Initiated","Turned-in","Disposed"];

  const openAdd = () => { setForm({ condition:"Good", date:today() }); setModal("add"); };
  const openTurnIn = () => { setTurnInForm({ equipmentId:"", reason:"", date:today(), paperwork:"" }); setModal("turnin"); };
  const openTransfer = (item=null) => {
    const selected = item?._source === "equipment" ? item : null;
    const currentLocationId = selected?.locationId || selected?.facilityId || state.activeLocationId || "";
    const firstTarget = orgLocations.find(l=>String(l.id)!==String(currentLocationId)) || orgLocations[0] || null;
    setTransferForm({ equipmentId:selected?.id || "", targetLocationId:firstTarget?.id || "", transferAttachments:true });
    setModal("transfer");
  };
  const openItem = item => { setForm({...item}); setModal(item); };

  const save = () => {
    if(!form.name) return alert("Nomenclature required.");
    if(modal==="add") {
      dispatch({type:"ADD_INV", payload:{...form, id:genId("INV"), turnInStatus:"Active"}});
    } else {
      /* Route to equipment vs inventoryItems based on source */
      if(form._source==="equipment") {
        const orig = state.equipment.find(e=>e.id===form.id);
        dispatch({type:"UPDATE_EQ", payload:{...orig, ...form}});
      } else if(form._source==="attachment") {
        const parent = state.equipment.find(e=>e.id===form.parentEquipmentId);
        if(parent) {
          const updatedAttachments = (parent.attachments||[]).map(a => a.id===form.id ? { ...a, ...form } : a);
          dispatch({type:"UPDATE_EQ", payload:{...parent, attachments:updatedAttachments}});
        }
      } else {
        dispatch({type:"UPDATE_INV", payload:form});
      }
    }
    setModal(null);
  };

  const saveTurnIn = () => {
    if(!turnInForm.equipmentId) return alert("Select equipment.");
    if(!turnInForm.reason)      return alert("Enter turn-in reason.");
    const item = items.find(i=>i.id===turnInForm.equipmentId);
    if(!item) return;
    /* Merge turn-in docs into the item's documents folder so they show under the equipment */
    const tiDocs = (turnInForm.documents||[]).map(d=>({...d, category:"Turn-in"}));
    const mergedDocs = [...(item.documents||[]), ...tiDocs];
    const payloadBase = { turnInStatus:"Pending Turn-in", turnInReason:turnInForm.reason, turnInDate:turnInForm.date, turnInPaperwork:turnInForm.paperwork, turnInDocuments:tiDocs, documents:mergedDocs };
    if(item._source==="equipment") {
      const orig = state.equipment.find(e=>e.id===item.id);
      dispatch({type:"UPDATE_EQ", payload:{...orig, ...payloadBase}});
    } else if(item._source==="attachment") {
      const parent = state.equipment.find(e=>e.id===item.parentEquipmentId);
      if(parent) {
        const updatedAttachments = (parent.attachments||[]).map(a => a.id===item.id ? { ...a, ...payloadBase } : a);
        dispatch({type:"UPDATE_EQ", payload:{...parent, attachments:updatedAttachments}});
      }
    } else {
      dispatch({type:"UPDATE_INV", payload:{...item, ...payloadBase}});
    }
    setModal(null);
  };

  const saveTransfer = () => {
    const item = (state.equipment||[]).find(e=>String(e.id)===String(transferForm.equipmentId));
    if(!item) return alert("Select equipment to transfer.");
    if(!transferForm.targetLocationId) return alert("Select the facility receiving this equipment.");
    const targetName = locationNameForId(state, transferForm.targetLocationId);
    const attachmentCount = (item.attachments||[]).length;
    const attachmentText = attachmentCount ? (transferForm.transferAttachments ? `\n\n${attachmentCount} attachment(s) will transfer with this equipment.` : `\n\n${attachmentCount} attachment(s) will stay in the current facility inventory with no parent equipment.`) : "";
    if(!confirm(`Transfer ${item.id} — ${item.name || item.nomenclature || "Equipment"} to ${targetName}?\n\nThis will also move related work orders, PM, inspections, schedules, usage logs, requests, and linked records.${attachmentText}`)) return;
    dispatch({ type:"TRANSFER_EQUIPMENT", payload:{ equipmentId:item.id, targetLocationId:transferForm.targetLocationId, transferAttachments:transferForm.transferAttachments } });
    setModal(null);
  };

  const updateStatus = (item, status) => {
    if(item._source==="equipment") {
      const orig = state.equipment.find(e=>e.id===item.id);
      dispatch({type:"UPDATE_EQ", payload:{...orig, turnInStatus:status}});
    } else if(item._source==="attachment") {
      const parent = state.equipment.find(e=>e.id===item.parentEquipmentId);
      if(parent) {
        const updatedAttachments = (parent.attachments||[]).map(a => a.id===item.id ? { ...a, turnInStatus:status } : a);
        dispatch({type:"UPDATE_EQ", payload:{...parent, attachments:updatedAttachments}});
      }
    } else {
      dispatch({type:"UPDATE_INV", payload:{...item, turnInStatus:status}});
    }
    setModal(null);
  };

  const del = id => {
    if(!confirm("Permanently delete this inventory item?")) return;
    const item = items.find(i=>i.id===id);
    if(item?._source==="equipment") {
      dispatch({type:"DELETE_EQ", payload:id});
    } else if(item?._source==="attachment") {
      const parent = state.equipment.find(e=>e.id===item.parentEquipmentId);
      if(parent) dispatch({type:"UPDATE_EQ", payload:{...parent, attachments:(parent.attachments||[]).filter(a=>a.id!==id)}});
    } else {
      dispatch({type:"DELETE_INV", payload:id});
    }
  };

  const statusColor = s => s==="Turned-in"?T.red:s==="Disposed"?"#6b7280":s==="Pending Turn-in"?T.amber:s==="Turn-in Initiated"?"#7c3aed":T.green;

  return (
    <div>
      {/* Tabs */}
      <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:14, flexWrap:"wrap", gap:8 }}>
        <div style={{ display:"flex", gap:0, border:`1px solid ${T.border}`, borderRadius:7, overflow:"hidden" }}>
          {[["active","Active Equipment",""],["turnedin","Turned-in / Disposed",""]].map(([v,l],i)=>(
            <button key={v} onClick={()=>setInvTab(v)} style={{ padding:"7px 18px", border:"none", borderLeft:i>0?`1px solid ${T.border}`:"none", background:tab===v?T.accent:"#fff", color:tab===v?"#fff":T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:tab===v?600:400 }}>{l} ({v==="active"?active.length:archived.length})</button>
          ))}
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center" }}>
          <input style={{ ...inp, maxWidth:220 }} placeholder="Search inventory..." value={search} onChange={e=>setSearch(e.target.value)} />
          <button type="button" onClick={()=>setMissingEeOnly(v=>!v)} style={{ padding:"7px 12px", borderRadius:7, border:`1px solid ${missingEeOnly?T.red:T.border}`, background:missingEeOnly?(isDark?"rgba(239,68,68,.16)":"#fee2e2"):(isDark?T.surface:"#fff"), color:missingEeOnly?T.red:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:700 }}>No EE ({items.filter(i=>!String(i.eilNumber||"").trim()).length})</button>
          
          {tab==="active" && <Btn variant="secondary" onClick={openTurnIn}>Turn In Equipment</Btn>}
          {tab==="active" && <Btn onClick={openAdd}>+ Add Item</Btn>}
        </div>
      </div>

      {/* Inventory Table */}
      <Card style={{ padding:0, overflow:"hidden" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
          <thead>
            <tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
              {["EIL #","Name","Category","Serial #","Location","Condition","Status","Value",""].map(h=>(
                <th key={h} style={{ padding:"9px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4, whiteSpace:"nowrap" }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {filtered.map((item,i)=>(
              <tr key={item.id} onClick={()=>openItem(item)} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt, cursor:"pointer" }}
                onMouseEnter={e=>e.currentTarget.style.background=T.accentLt}
                onMouseLeave={e=>e.currentTarget.style.background=i%2===0?"#fff":T.grayLt}>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:11, color:item.eilNumber?T.muted:T.red, fontWeight:item.eilNumber?500:800 }}>{item.eilNumber||"No EE"}</td>
                <td style={{ padding:"10px 12px", fontWeight:600, color:T.text }}>
                  {item.name}
                  {item._source==="attachment" && <div style={{ marginTop:2, fontSize:10, color:T.accent, fontWeight:700, textTransform:"uppercase", letterSpacing:.4 }}>Attachment on {item.parentEquipmentName||item.parentEquipmentId}</div>}
                </td>
                <td style={{ padding:"10px 12px", color:T.subtext }}>{item.category||"—"}</td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:11, color:T.muted }}>{item.serial||"—"}</td>
                <td style={{ padding:"10px 12px", color:T.subtext }}>{item.location||"—"}</td>
                <td style={{ padding:"10px 12px" }}>
                  <span style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, padding:"2px 8px", borderRadius:4, border:`1px solid ${item.condition==="New"?"#22c55e":item.condition==="Good"?T.accent:item.condition==="Poor"?T.amber:T.red}`, color:item.condition==="New"?"#22c55e":item.condition==="Good"?T.accent:item.condition==="Poor"?T.amber:T.red }}>{item.condition||"—"}</span>
                </td>
                <td style={{ padding:"10px 12px" }}>
                  <span style={{ fontFamily:T.sans, fontSize:11, fontWeight:600, color:statusColor(item.turnInStatus||"Active") }}>{item.turnInStatus||"Active"}</span>
                </td>
                <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:12 }}>{moneyFmt(item.acquisitionCost)}</td>
                <td style={{ padding:"10px 12px" }} onClick={e=>e.stopPropagation()}>
                  <div className="mf-wo-phone-actions" style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                    {tab==="active" && item._source==="equipment" && <Btn small variant="secondary" onClick={()=>openTransfer(item)}>Transfer</Btn>}
                    <Btn small variant="danger" onClick={()=>del(item.id)}>Del</Btn>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {filtered.length===0 && <div style={{ padding:40, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13 }}>{tab==="active"?"No active inventory items.":"No turned-in equipment."}</div>}
      </Card>

      {/* Add / Edit Item modal */}
      {(modal==="add"||typeof modal==="object"&&modal?.id)&&(
        <Modal title={modal==="add"?"Add Inventory Item":`Edit — ${form.name}`} onClose={()=>setModal(null)}>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 16px" }}>
            <Field label="EIL #" half><input style={inp} value={form.eilNumber||""} onChange={F("eilNumber")} placeholder="EIL-0001" /></Field>
            <Field label="Item Name"><input style={inp} value={form.name||""} onChange={F("name")} /></Field>
            <Field label="Category" half><input style={inp} value={form.category||""} onChange={F("category")} /></Field>
            <Field label="Serial Number" half><input style={inp} value={form.serial||""} onChange={F("serial")} /></Field>
            <div style={{ marginBottom:14 }}>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Condition</label>
              <div style={{ display:"flex", gap:6 }}>
                {CONDITIONS.map(c=>(
                  <button key={c} type="button" onClick={()=>setForm(f=>({...f,condition:c}))} style={{ flex:1, padding:"6px 0", borderRadius:6, border:`1px solid ${form.condition===c?T.accent:T.border}`, background:form.condition===c?T.accentLt:"#fff", color:form.condition===c?T.accent:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:12, fontWeight:form.condition===c?700:400 }}>{c}</button>
                ))}
              </div>
            </div>
            <Field label="Location" half>
              <select style={sel} value={form.location||""} onChange={F("location")}>
                <option value="">-- Select Location --</option>
                {inventoryLocationOptions.map(l=><option key={l.id || l.name} value={l.name}>{l.name}</option>)}
              </select>
            </Field>
            <Field label="Make / Manufacturer" half><input style={inp} value={form.make||""} onChange={F("make")} /></Field>
            <Field label="Model" half><input style={inp} value={form.model||""} onChange={F("model")} /></Field>
            <Field label="Year" half><input style={inp} type="number" value={form.year||""} onChange={F("year")} /></Field>
            <Field label="Acquisition Date" half><input style={inp} type="date" value={form.acquisitionDate||""} onChange={F("acquisitionDate")} /></Field>
            <Field label="Acquisition Cost ($)" half><input style={inp} {...decimalInputAttrs()} value={form.acquisitionCost||""} onChange={e=>setForm(f=>({...f,acquisitionCost:sanitizeDecimalInput(e.target.value)}))} /></Field>
            <Field label="Notes"><textarea style={{ ...inp, minHeight:60, resize:"vertical" }} value={form.notes||""} onChange={F("notes")} /></Field>
            <div style={{ gridColumn:"span 2", marginBottom:14 }}>
              <DocUploader label="Documents Folder (receipts, manuals, inspections, repairs, etc.)" category="General" documents={form.documents||[]} onChange={docs=>setForm(f=>({...f,documents:docs}))} />
            </div>
            {typeof modal==="object"&&modal?.id&&(
              <div style={{ gridColumn:"span 2", marginBottom:14 }}>
                <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:6 }}>Turn-in Status</label>
                <div style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
                  {["Active",...TURNIN_STATUSES].map(s=>(
                    <button key={s} type="button" onClick={()=>setForm(f=>({...f,turnInStatus:s}))} style={{ padding:"5px 12px", borderRadius:6, border:`1px solid ${form.turnInStatus===s?T.accent:T.border}`, background:form.turnInStatus===s?T.accentLt:"#fff", color:form.turnInStatus===s?T.accent:T.subtext, cursor:"pointer", fontFamily:T.sans, fontSize:11, fontWeight:form.turnInStatus===s?700:400 }}>{s}</button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:8 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={save}>Save</Btn>
          </div>
        </Modal>
      )}

      {/* Turn-in modal */}
      {modal==="turnin"&&(
        <Modal title="Equipment Turn-in" onClose={()=>setModal(null)}>
          <p style={{ margin:"0 0 14px", fontFamily:T.sans, fontSize:13, color:T.subtext }}>Initiate a turn-in for an equipment item. It will move to the Turned-in tab once completed.</p>
          <div style={{ display:"flex", flexDirection:"column", gap:14 }}>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Select Equipment *</label>
              <select style={sel} value={turnInForm.equipmentId} onChange={e=>setTurnInForm(f=>({...f,equipmentId:e.target.value}))}>
                <option value="">-- Select Item --</option>
                {active.map(i=><option key={i.id} value={i.id}>{i.name} ({i.eilNumber||"No EE"})</option>)}
              </select>
            </div>
            <Field label="Turn-in Date"><input style={inp} type="date" value={turnInForm.date} onChange={e=>setTurnInForm(f=>({...f,date:e.target.value}))} /></Field>
            <Field label="Reason for Turn-in *"><textarea style={{ ...inp, minHeight:70, resize:"vertical" }} value={turnInForm.reason} onChange={e=>setTurnInForm(f=>({...f,reason:e.target.value}))} placeholder="Describe the reason for turn-in..." /></Field>
            <div>
              <label style={{ display:"block", fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext, marginBottom:5 }}>Reference Notes</label>
              <textarea style={{ ...inp, minHeight:50, resize:"vertical" }} value={turnInForm.paperwork} onChange={e=>setTurnInForm(f=>({...f,paperwork:e.target.value}))} placeholder="DA forms, document numbers, additional notes..." />
            </div>
            <DocUploader label="Turn-in Documentation" category="Turn-in" documents={turnInForm.documents||[]} onChange={docs=>setTurnInForm(f=>({...f,documents:docs}))} />
          </div>
          <div style={{ display:"flex", gap:8, justifyContent:"flex-end", marginTop:14 }}>
            <Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn>
            <Btn onClick={saveTurnIn}>Initiate Turn-in</Btn>
          </div>
        </Modal>
      )}
    </div>
  );
}


function reportHeaderHTML(state, title) {
  const s = state.settings || {};
  const companyName = s.companyName || "Maintenance Department";
  const dept = s.department || "Maintenance Department";
  const logo = resolveMaintForgeLogo(state);
  return `<div style="display:flex;align-items:center;gap:16px;border-bottom:3px solid #1a1a2e;padding-bottom:14px;margin-bottom:16px">
    ${logo?`<img src="${logo}" style="height:60px;max-width:120px;object-fit:contain" alt="logo">`:""}
    <div>
      <div style="font-size:18px;font-weight:700;color:#1a1a2e">${companyName}</div>
      <div style="font-size:12px;color:#666;margin-top:2px">${dept}</div>
      <div style="font-size:16px;font-weight:700;color:#333;margin-top:4px">${title}</div>
    </div>
    <div style="margin-left:auto;text-align:right;font-size:11px;color:#888">
      Generated: ${new Date().toLocaleDateString()}<br>
      ${s.location||""}${s.phone?`<br>${s.phone}`:""}
    </div>
  </div>`;
}

function ReportPartsInv({ state }) {
  const parts = Array.isArray(state.parts) ? state.parts : [];
  const totalVal = parts.reduce((s,p)=>s+((+p.qty||0)*(+p.unitCost||0)),0);
  const lowParts = parts.filter(p=>p.lowStockAlert!==false&&(+p.qty||0)<=(+p.minQty||0));
  const sorted = [...parts].sort((a,b)=>(a.partNumber||"").localeCompare(b.partNumber||""));
  const exportRows = sorted.map(p=>{ const eq = p.equipmentId?state.equipment.find(e=>e.id===p.equipmentId):null; return {"Part #":p.partNumber||"", Name:p.name||"", Category:p.category||"", Location:p.location||"", "Equipment / Model":eq?`${eq.id} - ${eq.name}`:(p.modelFit||""), "Unit $":moneyText(p.unitCost), Qty:p.qty||0, "Total $":moneyText((+p.qty||0)*(+p.unitCost||0))}; });

  const print = () => {
    const esc = htmlEscape;
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>Parts Inventory Report</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}h1{font-size:18px;margin-bottom:2px}p{font-size:12px;color:#666;margin:0 0 14px}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#1a1a2e;color:#fff;padding:6px 10px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.5px}td{padding:6px 10px;border-bottom:1px solid #e5e7eb}.low{background:#fff5f5}.total-row td{font-weight:700;background:#f3f4f6;font-size:13px;border-top:2px solid #1a1a2e}@media print{button{display:none}}</style>
      </head><body>
      <h1>Parts Inventory Report</h1>
      <p>Generated: ${new Date().toLocaleDateString()} | Total SKUs: ${parts.length} | Total Value: ${moneyFmt(totalVal)} | Low Stock Items: ${lowParts.length}</p>
      <table>
        <tr><th>Part #</th><th>Nomenclature</th><th>Category</th><th>Location</th><th>Equipment / Model</th><th style="text-align:right">Unit $</th><th>Unit Type</th><th style="text-align:right">Qty</th><th style="text-align:right">Total $</th><th>New Count</th></tr>
        ${sorted.map(p=>{
          const eq = p.equipmentId?(state.equipment||[]).find(e=>e.id===p.equipmentId):null;
          const low = (+p.qty||0)<=(+p.minQty||0)&&p.lowStockAlert!==false;
          const total = (+p.qty||0) * (+p.unitCost||0);
          return `<tr class="${low?"low":""}"><td>${esc(p.partNumber||"—")}</td><td>${esc(p.name||"—")}${low?" &#9888;":""}</td><td>${esc(p.category||"—")}</td><td>${esc(p.location||"—")}</td><td>${esc(eq?`${eq.id} - ${eq.name}`:(p.modelFit||"—"))}</td><td style="text-align:right">${moneyFmt(p.unitCost)}</td><td>${esc(p.unit||"ea")}</td><td style="text-align:right">${(+p.qty||0).toLocaleString()}</td><td style="text-align:right">${moneyFmt(total)}</td><td style="border-bottom:1px solid #999;min-width:80px">&nbsp;</td></tr>`;
        }).join("")}
        <tr class="total-row"><td colspan="8" style="text-align:right;padding:8px 10px">TOTAL INVENTORY VALUE</td><td style="text-align:right;padding:8px 10px">${moneyFmt(totalVal)}</td><td></td></tr>
      </table>
      ${reportButtonsHtml(exportRows)}
      </body></html>`);
    win.document.close();
  };

  return (
    <div>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(160px,1fr))", gap:12, marginBottom:16 }}>
        {[["Total SKUs",parts.length,T.text],["Total Value",moneyFmt(totalVal),T.accent],["Low Stock",lowParts.length,T.red]].map(([l,v,c])=>(
          <Card key={l} style={{ padding:"14px 16px" }}><div style={{ fontFamily:T.sans, fontSize:22, fontWeight:700, color:c }}>{v}</div><div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:3 }}>{l}</div></Card>
        ))}
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginBottom:12 }}><Btn onClick={print}>Print / PDF</Btn><Btn variant="secondary" onClick={()=>downloadCSV("parts-inventory-report.csv", exportRows)}>Excel CSV</Btn></div>
      <Card style={{ padding:0, overflow:"hidden" }}>
        <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
          <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
            {["Part #","Name","Category","Location","Equipment / Model","Unit $","Qty","Total $"].map(h=>(
              <th key={h} style={{ padding:"9px 12px", textAlign:"left", fontWeight:600, fontSize:11, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>
            ))}
          </tr></thead>
          <tbody>
            {sorted.map((p,i)=>{
              const eq = p.equipmentId?state.equipment.find(e=>e.id===p.equipmentId):null;
              const isLow = p.lowStockAlert!==false&&p.qty<=(p.minQty||0);
              return (
                <tr key={p.id} style={{ borderBottom:`1px solid ${T.border}`, background:isLow?"#fff8f8":i%2===0?"#fff":T.grayLt }}>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12, color:T.accent }}>{p.partNumber||"—"}</td>
                  <td style={{ padding:"9px 12px", fontWeight:500 }}>{p.name}{isLow&&<span style={{ color:T.red, marginLeft:6, fontSize:11 }}>⚠</span>}</td>
                  <td style={{ padding:"9px 12px", color:T.subtext }}>{p.category||"—"}</td>
                  <td style={{ padding:"9px 12px", color:T.muted }}>{p.location||"—"}</td>
                  <td style={{ padding:"9px 12px", color:T.subtext }}>{eq?`${eq.id} - ${eq.name}`:p.modelFit||"—"}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12 }}>{moneyFmt(p.unitCost)}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:13, fontWeight:700, color:isLow?T.red:T.green }}>{p.qty}</td>
                  <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12 }}>{moneyFmt((+p.qty||0)*(+p.unitCost||0))}</td>
                </tr>
              );
            })}
            <tr style={{ background:T.grayLt, borderTop:`2px solid ${T.border}` }}>
              <td colSpan={7} style={{ padding:"10px 12px", fontFamily:T.sans, fontSize:13, fontWeight:700, textAlign:"right" }}>TOTAL VALUE</td>
              <td style={{ padding:"10px 12px", fontFamily:T.mono, fontSize:14, fontWeight:700, color:T.accent }}>{moneyFmt(totalVal)}</td>
            </tr>
          </tbody>
        </table>
      </Card>
    </div>
  );
}

function ReportUsage({ state }) {
  const [selEq, setSelEq] = useState("all");
  const trackableEq = (state.equipment||[]).filter(e=>e.trackUsage);
  const allLogs = state.usageLogs || [];
  const dateOnly = d => new Date(String(d||today()) + "T00:00:00");
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const fyStart = new Date(now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear()-1, 9, 1);
  const eqList = selEq==="all" ? trackableEq : trackableEq.filter(e=>e.id===selEq);
  const logsFor = (eqId) => allLogs.filter(l=>l.equipmentId===eqId).sort((a,b)=>String(a.date||"").localeCompare(String(b.date||"")));
  const latestReading = (eqId, field, before=null) => {
    const logs = logsFor(eqId).filter(l=>l[field]!=="" && l[field]!=null && (!before || dateOnly(l.date) < before));
    const last = logs[logs.length-1];
    return last ? +(last[field]||0) : 0;
  };
  const currentReading = (eqId, field) => latestReading(eqId, field, null);
  const deltaSince = (eqId, field, startDate) => Math.max(0, currentReading(eqId, field) - latestReading(eqId, field, startDate));
  const statsFor = (eq, field) => ({
    current: currentReading(eq.id, field),
    month: deltaSince(eq.id, field, monthStart),
    fy: deltaSince(eq.id, field, fyStart),
    entries: logsFor(eq.id).length,
    lastDate: logsFor(eq.id).slice(-1)[0]?.date || "—"
  });
  const fmt = (n, decimals=1) => Number(n||0).toLocaleString(undefined,{maximumFractionDigits:decimals, minimumFractionDigits:decimals});
  const isMileageEq = (eq) => (eq.usageType||"hours") === "mileage";
  const primaryField = (eq) => isMileageEq(eq) ? "mileage" : "hours";
  const primaryLabel = (eq) => isMileageEq(eq) ? "Miles" : "Hours";
  const exportRows = eqList.map(eq=>{ const field=primaryField(eq); const st=statsFor(eq, field); return {"Equipment #":eq.id, Nomenclature:eq.name||eq.nomenclature||"", Type:primaryLabel(eq), Current:st.current, "New This Month":st.month, "This FY":st.fy, "Last Entry":st.lastDate, Entries:st.entries}; });

  const printUsageReport = () => {
    const win = window.open("","_blank","width=1000,height=760");
    if(!win) return;
    const cards = eqList.map(eq=>{
      const field=primaryField(eq), label=primaryLabel(eq), st=statsFor(eq, field);
      return `<tr><td><b>${eq.id||"—"}</b></td><td><b>${eq.name||eq.nomenclature||""}</b><br><small>${eq.category||""}</small></td><td>${label}</td><td><b>${fmt(st.current)}</b></td><td><b>${fmt(st.month)}</b></td><td><b>${fmt(st.fy)}</b></td><td>${st.lastDate}</td><td>${st.entries}</td></tr>`;
    }).join("");
    win.document.write(`<!DOCTYPE html><html><head><title>Usage Report</title><style>body{font-family:Arial,sans-serif;padding:24px;color:#111827}h1{margin:0 0 4px}.summary{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:16px 0}.box{border:1px solid #dbeafe;background:#eff6ff;border-radius:12px;padding:12px}.box small{color:#64748b;text-transform:uppercase;font-weight:700}.box div{font-size:22px;font-weight:800;color:#1d4ed8;margin-top:4px}table{width:100%;border-collapse:collapse;font-size:12px;margin-top:12px}th{background:#1e3a8a;color:white;padding:8px 10px;text-align:left;font-size:11px;text-transform:uppercase}td{padding:9px 10px;border-bottom:1px solid #e5e7eb}tr:nth-child(even){background:#f8fafc}@media print{button{display:none}}</style></head><body>${reportHeaderHTML(state,"Equipment Usage Report")}
      <p style="color:#64748b;font-size:12px;margin-top:4px">Shows current reading, new usage this month, and usage this fiscal year for monthly and annual reporting.</p>
      <table><thead><tr><th>Equipment #</th><th>Nomenclature</th><th>Meter</th><th>Current</th><th>New This Month</th><th>This FY</th><th>Last Entry</th><th>Entries</th></tr></thead><tbody>${cards || `<tr><td colspan="8">No tracked equipment found.</td></tr>`}</tbody></table>${reportButtonsHtml(exportRows)}</body></html>`);
    win.document.close();
  };

  return (
    <div>
      <Card style={{ marginBottom:16 }}>
        <div style={{ display:"flex", gap:12, flexWrap:"wrap", alignItems:"center", justifyContent:"space-between" }}>
          <div>
            <h2 style={{ margin:0, fontFamily:T.sans, fontSize:20, color:T.text }}>Equipment Usage Report</h2>
            <p style={{ margin:"4px 0 0", fontFamily:T.sans, fontSize:13, color:T.subtext }}>Simple monthly and FY usage numbers for reporting and planning future equipment needs.</p>
          </div>
          <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
            <select style={{ ...sel, width:240 }} value={selEq} onChange={e=>setSelEq(e.target.value)}>
              <option value="all">All Tracked Equipment</option>
              {trackableEq.map(e=><option key={e.id} value={e.id}>{e.name} ({e.id}){e.assetType==="Attachment"?` — Attachment on ${e.parentName}`:""}</option>)}
            </select>
            <Btn small onClick={printUsageReport}>Print / PDF</Btn>
            <Btn small variant="secondary" onClick={()=>downloadCSV("usage-report.csv", exportRows)}>Excel CSV</Btn>
          </div>
        </div>
      </Card>

      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(260px,1fr))", gap:14 }}>
        {eqList.map(eq=>{
          const field=primaryField(eq), label=primaryLabel(eq), st=statsFor(eq, field);
          return <Card key={eq.id} style={{ padding:0, overflow:"hidden", border:`1px solid ${T.border}` }}>
            <div style={{ padding:"12px 14px", background:T.accentLt, borderBottom:`1px solid ${T.border}` }}>
              <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:800, color:T.text }}>{eq.name}</div>
              <div style={{ fontFamily:T.mono, fontSize:11, color:T.muted }}>{eq.id} • {label}</div>
            </div>
            <div style={{ padding:14, display:"grid", gap:10 }}>
              <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr 1fr", gap:8 }}>
                <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}><div style={{ fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase" }}>Current</div><div style={{ fontSize:22, fontWeight:900, color:"#1d4ed8" }}>{fmt(st.current)}</div></div>
                <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}><div style={{ fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase" }}>New This Month</div><div style={{ fontSize:22, fontWeight:900, color:"#047857" }}>{fmt(st.month)}</div></div>
                <div style={{ background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:10, padding:10 }}><div style={{ fontSize:10, fontWeight:800, color:T.muted, textTransform:"uppercase" }}>This FY</div><div style={{ fontSize:22, fontWeight:900, color:"#7c3aed" }}>{fmt(st.fy)}</div></div>
              </div>
              <div style={{ display:"flex", justifyContent:"space-between", fontFamily:T.sans, fontSize:12, color:T.subtext }}><span>Last entry: <b>{st.lastDate}</b></span><span>{st.entries} log entries</span></div>
            </div>
          </Card>;
        })}
        {eqList.length===0 && <Card><div style={{ padding:16, color:T.muted, fontFamily:T.sans }}>No tracked equipment found.</div></Card>}
      </div>
    </div>
  );
}

function ReportDeadline({ state }) {
  const oos  = (state.equipment || []).filter(e=>e.status==="Out of Service / Deadline");
  const def  = (state.equipment || []).filter(e=>e.status==="Operational with Deficiencies");
  const eqReportData = (eq) => equipmentFaultInfo(state, eq);
  const exportRows = [
    ...oos.map(eq=>{ const d=eqReportData(eq); return {Status:"Out of Service / Deadline", "Equip #":eq.id, Nomenclature:eq.name||eq.nomenclature||"", "Fault Date":d.faultDate, Description:d.description, "Open Work Orders":d.openWOs}; }),
    ...def.map(eq=>{ const d=eqReportData(eq); return {Status:"Operational with Deficiencies", "Equip #":eq.id, Nomenclature:eq.name||eq.nomenclature||"", "Fault Date":d.faultDate, Description:d.description, "Open Work Orders":d.openWOs}; })
  ];
  const print = () => {
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    const table = (list,bg,title,color) => `<h2 style="background:${bg};color:${color};padding:8px 10px;border-radius:8px;font-size:14px">${title} (${list.length})</h2>
      <table class="deadline-table">
        <colgroup><col style="width:13%"><col style="width:22%"><col style="width:14%"><col style="width:33%"><col style="width:18%"></colgroup>
        <thead><tr><th>Equip #</th><th>Nomenclature</th><th>Fault Date</th><th>Description</th><th>Work Orders</th></tr></thead>
        <tbody>${list.map(eq=>{ const d=eqReportData(eq); return `<tr><td class="equip">${htmlEscape(eq.id||"—")}</td><td class="nomenclature"><b>${htmlEscape(eq.name||eq.nomenclature||"—")}</b><br><small>${htmlEscape(eq.location||"")}</small></td><td class="faultDate">${htmlEscape(d.faultDate||"—")}</td><td class="description">${htmlEscape(d.description||"—")}</td><td class="workOrders">${htmlEscape(d.openWOs||"—")}</td></tr>`; }).join("")}</tbody>
      </table>`;
    win.document.write(`<!DOCTYPE html><html><head><title>Deadline Report</title>
      <style>
        body{font-family:Arial,sans-serif;padding:24px;color:#111;background:white}h1{font-size:22px;margin:0 0 4px}.meta{font-size:12px;color:#64748b;margin:0 0 16px}.deadline-table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:12px;margin-bottom:16px}.deadline-table th{background:#1a1a2e;color:#fff;padding:7px 8px;text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.03em;white-space:nowrap;vertical-align:middle}.deadline-table td{padding:8px;border-bottom:1px solid #d1d5db;vertical-align:top;line-height:1.25}.deadline-table .equip{font-weight:700;white-space:nowrap;font-family:monospace}.deadline-table .nomenclature{overflow-wrap:break-word}.deadline-table .faultDate{white-space:nowrap;font-family:monospace}.deadline-table .description,.deadline-table .workOrders{overflow-wrap:anywhere}small{color:#64748b}@media print{button{display:none}body{padding:0}.deadline-table{page-break-inside:auto}tr{page-break-inside:avoid;page-break-after:auto}}
      </style></head><body>
      ${reportHeaderHTML(state, "Deadline & Deficiency Report")}
      <p class="meta">Fault date and description are pulled from the equipment record first. If blank, the report uses the latest open work order for that equipment.</p>
      ${table(oos,"#fff5f5","Out of Service / Deadline","#dc2626")}
      ${table(def,"#fffbeb","Operational with Deficiencies","#b45309")}
      ${!oos.length&&!def.length?`<p>No equipment in deadline or deficiency status.</p>`:""}
      ${reportButtonsHtml(exportRows, "deadline-deficiency-report")}
      </body></html>`);
    win.document.close();
  };
  return <Card>
    <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, marginBottom:16, flexWrap:"wrap" }}>
      <h3 style={{ margin:0, fontFamily:T.sans, fontSize:18, fontWeight:700 }}>Deadline / Deficiency Equipment</h3>
      <div style={{ display:"flex", gap:8 }}>
        <Btn small onClick={print}>Print / PDF</Btn>
        <Btn small variant="secondary" onClick={()=>downloadCSV("deadline-deficiency-report.csv", exportRows)}>Excel CSV</Btn>
      </div>
    </div>
    {[{list:oos,label:"Out of Service / Deadline",color:T.red,bg:"#fff5f5",leftBorder:"4px solid #ef4444"},
      {list:def,label:"Operational with Deficiencies",color:T.amber,bg:"#fffbeb",leftBorder:"4px solid #f59e0b"}].map(sec=><div key={sec.label} style={{ marginBottom:18 }}>
        <div style={{ fontFamily:T.sans, fontSize:12, fontWeight:800, color:sec.color, marginBottom:8, textTransform:"uppercase", letterSpacing:.4 }}>{sec.label} ({sec.list.length})</div>
        {sec.list.length ? sec.list.map(eq=>{ const d=eqReportData(eq); return <div key={eq.id} style={{ background:sec.bg, border:`1px solid ${T.border}`, borderLeft:sec.leftBorder, borderRadius:12, padding:12, marginBottom:8 }}>
          <div style={{ display:"flex", justifyContent:"space-between", gap:12, flexWrap:"wrap" }}>
            <div><b style={{ color:sec.color }}>{eq.id}</b> — {eq.name||eq.nomenclature}</div>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>{eq.location||"No location"}</div>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(180px,1fr))", gap:10, marginTop:10 }}>
            <div><div style={{ fontFamily:T.sans, fontSize:9, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>Fault Date</div><div style={{ fontFamily:T.mono, fontSize:12, color:sec.color, fontWeight:700, marginTop:2 }}>{d.faultDate||"—"}</div></div>
            <div><div style={{ fontFamily:T.sans, fontSize:9, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>Description</div><div style={{ fontFamily:T.sans, fontSize:12, color:T.text, marginTop:2, whiteSpace:"pre-wrap" }}>{d.description||"—"}</div></div>
            <div><div style={{ fontFamily:T.sans, fontSize:9, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>Open Work Orders</div><div style={{ fontFamily:T.sans, fontSize:12, color:T.text, marginTop:2 }}>{d.openWOs||"—"}</div></div>
          </div>
        </div>; }) : <div style={{ color:T.muted, fontSize:13 }}>No equipment in this status.</div>}
      </div>)}
  </Card>;
}

function ReportPM({ state }) {
  const [lookAheadDays, setLookAheadDays] = useState(30);
  const [mileageLookAhead, setMileageLookAhead] = useState(25);
  const today_str = today();
  const futureDate = (days) => { const d=new Date(); d.setDate(d.getDate()+days); return d.toISOString().split("T")[0]; };
  const cutoff = futureDate(lookAheadDays);

  const overdue   = state.preventiveMaintenance.filter(p=>p.status==="Overdue");
  const dueSoon   = state.preventiveMaintenance.filter(p=>p.status==="Due Soon"||p.nextDue<=cutoff);
  const completed = state.preventiveMaintenance.filter(p=>{
    if(!p.lastDone) return false;
    const d = new Date(p.lastDone);
    const m = new Date(); m.setDate(1);
    return d >= m;
  });
  const eqName = (id) => state.equipment.find(e=>e.id===id)?.name||id;
  const exportPM = (group, p) => ({Group:group, "Equipment #":p.equipment||"", Nomenclature:eqName(p.equipment), Task:p.task, Interval:p.interval, "Last Done":p.lastDone||"", "Next Due":p.nextDue||"", Status:p.status});
  const exportRows = [...overdue.map(p=>exportPM("Overdue", p)), ...dueSoon.map(p=>exportPM("Due Soon", p)), ...completed.map(p=>exportPM("Completed This Month", p))];

  const printPMReport = () => {
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    const pmRows = (list) => list.map(p=>`<tr><td><b>${p.equipment||"—"}</b></td><td>${eqName(p.equipment)}</td><td>${p.task}</td><td>${p.interval}</td><td>${p.lastDone||"—"}</td><td>${p.nextDue||"—"}</td><td>${p.status}</td></tr>`).join("");
    win.document.write(`<!DOCTYPE html><html><head><title>PM Report</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}h2{font-size:14px;margin:16px 0 6px}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#1a1a2e;color:#fff;padding:6px 10px;text-align:left;font-size:11px;text-transform:uppercase}td{padding:6px 10px;border-bottom:1px solid #e5e7eb}@media print{button{display:none}}</style>
      </head><body>
      ${reportHeaderHTML(state, "Preventative Maintenance Report")}
      <p style="color:#666;font-size:12px">Look-ahead: ${lookAheadDays} days</p>
      ${overdue.length?`<h2 style="color:#dc2626">OVERDUE (${overdue.length})</h2><table><tr><th>Equipment #</th><th>Nomenclature</th><th>Task</th><th>Interval</th><th>Last Done</th><th>Due</th><th>Status</th></tr>${pmRows(overdue)}</table>`:""}
      ${dueSoon.length?`<h2 style="color:#d97706">DUE WITHIN ${lookAheadDays} DAYS (${dueSoon.length})</h2><table><tr><th>Equipment #</th><th>Nomenclature</th><th>Task</th><th>Interval</th><th>Last Done</th><th>Due</th><th>Status</th></tr>${pmRows(dueSoon)}</table>`:""}
      ${completed.length?`<h2 style="color:#059669">COMPLETED THIS MONTH (${completed.length})</h2><table><tr><th>Equipment #</th><th>Nomenclature</th><th>Task</th><th>Interval</th><th>Last Done</th><th>Due</th><th>Status</th></tr>${pmRows(completed)}</table>`:""}
      <br><div style="position:sticky;bottom:0;background:#fff;padding:10px;border-top:1px solid #d1d5db;display:flex;gap:8px;flex-wrap:wrap"><button onclick="if(history.length>1){history.back()}else{window.close()}" style="padding:8px 20px;background:#fff;color:#1a1a2e;border:1px solid #1a1a2e;border-radius:6px;cursor:pointer">← Close / Back</button><button onclick="window.print()" style="padding:8px 20px;background:#1a1a2e;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Share PDF</button></div>
      </body></html>`);
    win.document.close();
  };

  return (
    <div>
      <Card style={{ marginBottom:16, padding:"14px 18px" }}>
        <div style={{ display:"flex", gap:16, alignItems:"center", flexWrap:"wrap" }}>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <label style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext }}>Look-ahead days:</label>
            <input type="number" style={{ ...inp, width:70 }} value={lookAheadDays} onChange={e=>setLookAheadDays(+e.target.value)} min={1} max={365} />
          </div>
          <div style={{ display:"flex", alignItems:"center", gap:8 }}>
            <label style={{ fontFamily:T.sans, fontSize:12, fontWeight:600, color:T.subtext }}>Miles/hrs before service:</label>
            <input type="number" style={{ ...inp, width:70 }} value={mileageLookAhead} onChange={e=>setMileageLookAhead(+e.target.value)} min={1} />
          </div>
          <Btn small onClick={printPMReport}>Print / PDF</Btn>
          <Btn small variant="secondary" onClick={()=>downloadCSV("pm-report.csv", exportRows)}>Excel CSV</Btn>
        </div>
      </Card>
      {[{list:overdue,label:"Overdue",color:T.red},{list:dueSoon,label:`Due within ${lookAheadDays} days`,color:T.amber},{list:completed,label:"Completed This Month",color:T.green}].map(({list,label,color})=>(
        <div key={label} style={{ marginBottom:16 }}>
          <div style={{ fontFamily:T.sans, fontSize:13, fontWeight:700, color, marginBottom:8 }}>{label} ({list.length})</div>
          <Card style={{ padding:0, overflow:"hidden" }}>
            <table style={{ width:"100%", borderCollapse:"collapse", fontSize:13, fontFamily:T.sans }}>
              <thead><tr style={{ background:T.grayLt, borderBottom:`1px solid ${T.border}` }}>
                {["Equipment #","Nomenclature","Task","Interval","Last Done","Next Due","Status"].map(h=><th key={h} style={{ padding:"8px 12px", textAlign:"left", fontSize:11, fontWeight:600, color:T.muted, textTransform:"uppercase", letterSpacing:.4 }}>{h}</th>)}
              </tr></thead>
              <tbody>
                {list.map((p,i)=>{
                  const eq = state.equipment.find(e=>e.id===p.equipment);
                  return <tr key={p.id} style={{ borderBottom:`1px solid ${T.border}`, background:i%2===0?"#fff":T.grayLt }}>
                    <td style={{ padding:"9px 12px", fontFamily:T.mono, fontWeight:800, color:T.accent }}>{p.equipment||"—"}</td>
                    <td style={{ padding:"9px 12px", fontWeight:500 }}>{eq?.name||"—"}</td>
                    <td style={{ padding:"9px 12px" }}>{p.task}</td>
                    <td style={{ padding:"9px 12px", color:T.muted }}>{p.interval}</td>
                    <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12 }}>{p.lastDone||"—"}</td>
                    <td style={{ padding:"9px 12px", fontFamily:T.mono, fontSize:12, color }}>{p.nextDue||"—"}</td>
                    <td style={{ padding:"9px 12px" }}><Badge label={p.status} /></td>
                  </tr>;
                })}
                {list.length===0&&<tr><td colSpan={8} style={{ padding:20, textAlign:"center", color:T.muted, fontFamily:T.sans, fontSize:13 }}>None</td></tr>}
              </tbody>
            </table>
          </Card>
        </div>
      ))}
    </div>
  );
}

function ReportSpending({ state }) {
  const now = new Date();
  const fyYear = now.getMonth() >= 9 ? now.getFullYear() : now.getFullYear() - 1;
  const fy_start = new Date(fyYear, 9, 1); // Federal FY starts Oct 1
  const fy_end = new Date(fyYear + 1, 9, 1); // exclusive
  const month_start = new Date(now.getFullYear(), now.getMonth(), 1);
  const wos = state.workOrders;
  const includeLabor = spendingIncludesLabor(state.settings);
  const spendingLabel = spendingTotalLabel(state.settings);
  const totalCost = (w) => woSpendingTotal(w, includeLabor);
  const monthly = wos.filter(w=>w.completed&&new Date(w.completed)>=month_start);
  const annual  = wos.filter(w=>w.completed&&new Date(w.completed)>=fy_start&&new Date(w.completed)<fy_end);
  const monthTotal = monthly.reduce((s,w)=>s+totalCost(w),0);
  const fyTotal    = annual.reduce((s,w)=>s+totalCost(w),0);
  const totalsFor = (list) => list.reduce((acc,w)=>{ const b=woCostBreakdown(w); acc.parts+=b.parts; acc.services+=b.outsideServices; acc.labor+=b.labor; acc.laborHours+=b.laborHours; acc.total+=totalCost(w); return acc; }, { parts:0, services:0, labor:0, laborHours:0, total:0 });
  const monthBreakdown = totalsFor(monthly);
  const fyBreakdown = totalsFor(annual);

  const spendingRows = (list) => list.map(w=>{ const b=woCostBreakdown(w); return {"Equipment #":w.equipment||"", Nomenclature:state.equipment.find(e=>e.id===w.equipment)?.name||"", "WO #":w.id, Title:w.title||"", Mechanic:w.tech||"", Date:w.completed||w.created||"", "Labor Hours":b.laborHours.toFixed(1), Labor:moneyText(b.labor), Parts:moneyText(b.parts), "Outside Services":moneyText(b.outsideServices), [spendingLabel]:moneyText(totalCost(w))}; });
  const printSpending = (list, title) => {
    const rows = spendingRows(list);
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    win.document.write(`<!DOCTYPE html><html><head><title>${title}</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}h1{font-size:18px;margin:0}table{width:100%;border-collapse:collapse;font-size:12px}th{background:#1a1a2e;color:#fff;padding:6px 10px;text-align:left;font-size:11px;text-transform:uppercase}td{padding:6px 10px;border-bottom:1px solid #e5e7eb}@media print{button{display:none}}</style>
      </head><body>${reportHeaderHTML(state, title)}
      ${(()=>{ const t=totalsFor(list); return `<div style="display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:12px 0 14px"><div><b>Parts</b><br>${moneyFmt(t.parts)}</div><div><b>Outside Services</b><br>${moneyFmt(t.services)}</div><div><b>Labor</b><br>${moneyFmt(t.labor)} (${t.laborHours.toFixed(1)} hrs)</div><div><b>${spendingLabel}</b><br>${moneyFmt(t.total)}</div></div>`; })()}
      <table><tr><th>Equipment #</th><th>Nomenclature</th><th>WO #</th><th>Title</th><th>Mechanic</th><th>Date</th><th>Labor Hrs</th><th>Labor</th><th>Parts</th><th>Outside Services</th><th>${spendingLabel}</th></tr>
      ${list.map(w=>{ const b=woCostBreakdown(w); return `<tr><td><b>${w.equipment||"—"}</b></td><td>${state.equipment.find(e=>e.id===w.equipment)?.name||"—"}</td><td>${w.id}</td><td>${w.title}</td><td>${w.tech||"—"}</td><td>${w.completed||w.created||"—"}</td><td>${b.laborHours.toFixed(1)}</td><td>${moneyFmt(b.labor)}</td><td>${moneyFmt(b.parts)}</td><td>${moneyFmt(b.outsideServices)}</td><td><b>${moneyFmt(totalCost(w))}</b></td></tr>`; }).join("")}
      ${(()=>{ const t=totalsFor(list); return `<tr style="font-weight:700;background:#f3f4f6"><td colspan="7">TOTAL</td><td>${moneyFmt(t.labor)}</td><td>${moneyFmt(t.parts)}</td><td>${moneyFmt(t.services)}</td><td>${moneyFmt(t.total)}</td></tr>`; })()}
      </table>${reportButtonsHtml(rows)}</body></html>`);
    win.document.close();
  };

  return (
    <div style={{ display:"flex", flexDirection:"column", gap:16 }}>
      <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:14 }}>
        <Card style={{ padding:"16px 20px" }}>
          <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>This Month</div>
          <div style={{ fontFamily:T.sans, fontSize:32, fontWeight:800, color:T.accent, margin:"6px 0" }}>{moneyFmt(monthTotal)}</div>
          <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>{monthly.length} completed WOs · {spendingLabel}</div>
          <div style={{ fontFamily:T.sans, fontSize:11, color:T.subtext, marginTop:6 }}>Parts {moneyFmt(monthBreakdown.parts)} · Services {moneyFmt(monthBreakdown.services)} · Labor {moneyFmt(monthBreakdown.labor)}</div>
          <div style={{ display:"flex", gap:8, marginTop:10 }}><Btn small onClick={()=>printSpending(monthly,"Monthly Spending Report")}>Print / PDF</Btn><Btn small variant="secondary" onClick={()=>downloadCSV("monthly-spending-report.csv", spendingRows(monthly))}>Excel CSV</Btn></div>
        </Card>
        <Card style={{ padding:"16px 20px" }}>
          <div style={{ fontFamily:T.sans, fontSize:11, fontWeight:700, color:T.muted, textTransform:"uppercase", letterSpacing:.5 }}>Fiscal Year (Oct-Sep)</div>
          <div style={{ fontFamily:T.sans, fontSize:32, fontWeight:800, color:T.accent, margin:"6px 0" }}>{moneyFmt(fyTotal)}</div>
          <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted }}>{annual.length} completed WOs · {spendingLabel}</div>
          <div style={{ fontFamily:T.sans, fontSize:11, color:T.subtext, marginTop:6 }}>Parts {moneyFmt(fyBreakdown.parts)} · Services {moneyFmt(fyBreakdown.services)} · Labor {moneyFmt(fyBreakdown.labor)}</div>
          <div style={{ display:"flex", gap:8, marginTop:10 }}><Btn small onClick={()=>printSpending(annual,"FY Spending Report")}>Print / PDF</Btn><Btn small variant="secondary" onClick={()=>downloadCSV("fy-spending-report.csv", spendingRows(annual))}>Excel CSV</Btn></div>
        </Card>
      </div>
    </div>
  );
}

function ReportCombined({ state }) {
  const selected = { deadline:true, pm:true, spending:true, parts:true, usage:true, fuel:true, equipment:true, workorders:true };

  const printCombined = () => {
    const win = window.open("","_blank","width=900,height=700");
    if(!win) return;
    const eqName = id => state.equipment.find(e=>e.id===id)?.name||id;
    const includeLabor = spendingIncludesLabor(state.settings);
    const spendingLabel = spendingTotalLabel(state.settings);
    const totalCost = w => woSpendingTotal(w, includeLabor);
    const allLogs = state.usageLogs || [];
    const currentReading = (eqId, field) => { const l = allLogs.filter(x=>x.equipmentId===eqId&&x[field]).sort((a,b)=>b.date.localeCompare(a.date))[0]; return l?+(l[field]||0):0; };

    let body = `<!DOCTYPE html><html><head><title>Combined Report</title>
      <style>body{font-family:Arial,sans-serif;padding:24px}h2{font-size:14px;margin:20px 0 6px;color:#1a1a2e;border-bottom:1px solid #ddd;padding-bottom:4px}table{width:100%;border-collapse:collapse;font-size:12px;margin-bottom:16px}th{background:#1a1a2e;color:#fff;padding:6px 10px;text-align:left;font-size:11px}td{padding:6px 10px;border-bottom:1px solid #e5e7eb}@media print{button{display:none}}</style>
      </head><body>${reportHeaderHTML(state, 'Combined Maintenance Report')}`;

    if(selected.deadline) {
      const bad = state.equipment.filter(e=>e.status==="Out of Service / Deadline"||e.status==="Operational with Deficiencies");
      body += `<h2>Deadline / Deficiency Equipment (${bad.length})</h2><table><tr><th>Equip #</th><th>Nomenclature</th><th>Status</th><th>Fault Date</th><th>Description</th><th>Open WOs</th></tr>${bad.map(e=>{ const f=equipmentFaultInfo(state,e); return `<tr><td>${htmlEscape(e.id)}</td><td>${htmlEscape(e.name||e.nomenclature||"")}</td><td>${htmlEscape(e.status)}</td><td>${htmlEscape(f.faultDate||"—")}</td><td>${htmlEscape(f.description||"—")}</td><td>${htmlEscape(f.openWOs||"—")}</td></tr>`; }).join("")}</table>`;
    }
    if(selected.pm) {
      const pmBad = state.preventiveMaintenance.filter(p=>p.status==="Overdue"||p.status==="Due Soon");
      body += `<h2>PM Overdue / Due Soon (${pmBad.length})</h2><table><tr><th>Equipment #</th><th>Nomenclature</th><th>Task</th><th>Last Done</th><th>Due</th><th>Status</th></tr>${pmBad.map(p=>`<tr><td><b>${p.equipment||"—"}</b></td><td>${eqName(p.equipment)}</td><td>${p.task}</td><td>${p.lastDone||"—"}</td><td>${p.nextDue||"—"}</td><td>${p.status}</td></tr>`).join("")}</table>`;
    }
    if(selected.spending) {
      const wos = state.workOrders.filter(w=>w.completed);
      const totals = wos.reduce((acc,w)=>{ const b=woCostBreakdown(w); acc.parts+=b.parts; acc.services+=b.outsideServices; acc.labor+=b.labor; acc.total+=totalCost(w); return acc; }, {parts:0,services:0,labor:0,total:0});
      body += `<h2>Completed Work Orders — ${spendingLabel} ${moneyFmt(totals.total)}</h2><p style="font-size:12px;margin:0 0 8px"><b>Parts:</b> ${moneyFmt(totals.parts)} &nbsp; <b>Outside Services:</b> ${moneyFmt(totals.services)} &nbsp; <b>Labor:</b> ${moneyFmt(totals.labor)}</p><table><tr><th>Equipment #</th><th>Nomenclature</th><th>WO#</th><th>Title</th><th>Description</th><th>Mechanic</th><th>Completed</th><th>Parts</th><th>Outside Services</th><th>Labor</th><th>${spendingLabel}</th></tr>${wos.map(w=>{ const b=woCostBreakdown(w); return `<tr><td><b>${w.equipment||"—"}</b></td><td>${eqName(w.equipment)}</td><td>${w.id}</td><td>${w.title}</td><td>${htmlEscape(workOrderDescription(w)||"—")}</td><td>${w.tech||"—"}</td><td>${w.completed||"—"}</td><td>${moneyFmt(b.parts)}</td><td>${moneyFmt(b.outsideServices)}</td><td>${moneyFmt(b.labor)}</td><td>${moneyFmt(totalCost(w))}</td></tr>`; }).join("")}</table>`;
    }
    if(selected.parts) {
      const lowStock = state.parts.filter(p=>p.lowStockAlert!==false&&(+(p.qty||0))<=(+(p.minQty||0)));
      const totalVal = state.parts.reduce((s,p)=>s+(+(p.qty||0))*(+(p.unitCost||0)),0);
      body += `<h2>Parts Inventory — ${state.parts.length} SKUs, Total Value ${moneyFmt(totalVal)}</h2>`;
      if(lowStock.length>0) body += `<p style="color:#b91c1c;font-size:12px"><b>⚠ Low stock alerts: ${lowStock.length} items</b></p>`;
      body += `<table><tr><th>Part #</th><th>Nomenclature</th><th>Category</th><th>Qty</th><th>Min</th><th>Unit $</th><th>Total $</th></tr>${state.parts.map(p=>`<tr style="${(+(p.qty||0))<=(+(p.minQty||0))?'background:#fee2e2':''}"><td>${p.partNumber||"—"}</td><td>${p.name}</td><td>${p.category||"—"}</td><td>${p.qty||0}</td><td>${p.minQty||0}</td><td>${moneyFmt(p.unitCost)}</td><td>${moneyFmt((+(p.qty||0))*(+(p.unitCost||0)))}</td></tr>`).join("")}</table>`;
    }
    if(selected.usage) {
      const trackable = state.equipment.filter(e=>e.trackUsage);
      body += `<h2>Current Usage Readings (${trackable.length} tracked units)</h2><table><tr><th>Equip #</th><th>Nomenclature</th><th>Hours</th><th>Mileage</th><th>Last Entry</th></tr>${trackable.map(e=>{ const logs = allLogs.filter(l=>l.equipmentId===e.id); const last = logs.sort((a,b)=>b.date.localeCompare(a.date))[0]; return `<tr><td>${e.id}</td><td>${e.name}</td><td>${currentReading(e.id,"hours").toFixed(1)}</td><td>${currentReading(e.id,"mileage").toLocaleString()}</td><td>${last?.date||"—"}</td></tr>`; }).join("")}</table>`;
    }
    if(selected.fuel) {
      const containers = state.fuelContainers || [];
      body += `<h2>Fuel Report (${containers.length} containers)</h2><table><tr><th>Container</th><th>Fuel</th><th>Capacity</th><th>Latest Reading</th><th>Gallons</th><th>% Full</th><th>Consumed This Month</th><th>Refilled This Month</th><th>Last Reading</th></tr>${containers.map(c=>{ const r=latestFuelReading(state,c.id); return `<tr><td>${htmlEscape(c.name||"")}</td><td>${htmlEscape(c.fuelType||"")}</td><td>${(+c.capacity||0).toLocaleString()} gal</td><td>${r?htmlEscape(r.unit==="percentage"?`${fuelPercent(c,r.gallons).toFixed(1)}% (gauge)`:(r.inchesText ?? r.inches ?? "—")):"—"}</td><td>${r?Math.round(r.gallons).toLocaleString():"—"}</td><td>${r?fuelPercent(c,r.gallons).toFixed(1)+"%":"—"}</td><td>${Math.round(fuelConsumedForPeriod(state,c.id,"month")).toLocaleString()} gal</td><td>${Math.round(fuelRefilledForPeriod(state,c.id,"month")).toLocaleString()} gal</td><td>${r?htmlEscape(r.date||""):"—"}</td></tr>`; }).join("")}</table>`;
    }
    if(selected.equipment) {
      body += `<h2>Equipment Roster (${state.equipment.length})</h2><table><tr><th>Equip #</th><th>Nomenclature</th><th>Make/Model</th><th>Serial #</th><th>Location</th><th>Status</th></tr>${state.equipment.map(e=>`<tr><td>${e.id}</td><td>${e.name}</td><td>${e.make||""} ${e.model||""}</td><td>${e.serial||"—"}</td><td>${e.location||"—"}</td><td>${e.status}</td></tr>`).join("")}</table>`;
    }
    if(selected.workorders) {
      const active = state.workOrders.filter(w=>w.status!=="Completed");
      body += `<h2>Active Work Orders (${active.length})</h2><table><tr><th>Equipment #</th><th>Nomenclature</th><th>WO#</th><th>Title</th><th>Description</th><th>Mechanic</th><th>Priority</th><th>Status</th><th>Due</th></tr>${active.map(w=>`<tr><td><b>${w.equipment||"—"}</b></td><td>${eqName(w.equipment)}</td><td>${w.id}</td><td>${w.title}</td><td>${htmlEscape(workOrderDescription(w)||"—")}</td><td>${w.tech||"—"}</td><td>${w.priority}</td><td>${w.status}</td><td>${w.due||"—"}</td></tr>`).join("")}</table>`;
    }
    body += `<br><button onclick="window.print()" style="padding:8px 20px;background:#1a1a2e;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Save PDF</button></body></html>`;
    win.document.write(body);
    win.document.close();
  };

  const standardSections = [
    "Active Work Orders",
    "Deadline / Deficiency Equipment",
    "PM Overdue / Due Soon",
    "Completed Work Order Spending",
    "Parts Inventory",
    "Equipment Usage",
    "Fuel Report",
    "Equipment Roster",
  ];

  return (
    <div>
      <Card style={{ marginBottom:16 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", gap:12, flexWrap:"wrap", marginBottom:12 }}>
          <div>
            <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:800, color:T.text }}>Standard Combined Report</div>
            <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:4 }}>The combined report now uses a fixed standardized layout and includes the core maintenance sections automatically.</div>
          </div>
          <Btn onClick={printCombined}>Generate Combined Report</Btn>
        </div>
        <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill, minmax(220px, 1fr))", gap:8 }}>
          {standardSections.map(label=>(
            <div key={label} style={{ padding:"10px 12px", borderRadius:8, border:`1px solid ${T.border}`, background:T.grayLt, fontFamily:T.sans, fontSize:12, fontWeight:700, color:T.text }}>
              ✓ {label}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}



function slugifyLocation(value="") {
  return String(value || "facility").toLowerCase().trim().replace(/[^a-z0-9]+/g,"-").replace(/^-+|-+$/g,"") || "facility";
}

function normalizeLocationName(value="") {
  return String(value || "").toLowerCase().trim().replace(/\s+/g," ");
}

function equipmentLocationValues(eq={}) {
  return [
    eq.location, eq.facility, eq.site, eq.siteName, eq.facilityName,
    eq.assignedLocation, eq.baseLocation, eq.currentLocation, eq.shop, eq.department
  ].map(normalizeLocationName).filter(Boolean);
}

function equipmentMatchesLocation(eq={}, facility="") {
  const fac = normalizeLocationName(facility);
  if(!fac) return true;
  const slug = normalizeLocationName(slugifyLocation(facility));
  const candidates = equipmentLocationValues(eq);
  if(!candidates.length) return false;
  return candidates.some(c => c === fac || c === slug || slugifyLocation(c) === slugifyLocation(facility));
}

function equipmentPublicId(eq={}, idx=0) {
  return String(eq.id || eq.equipment || eq.equipmentId || eq.eqId || eq.number || eq.equipmentNumber || eq.assetNumber || `EQ-${idx+1}`).trim();
}

function equipmentPublicName(eq={}) {
  return String(eq.name || eq.nomenclature || eq.description || eq.title || eq.makeModel || "Equipment").trim();
}

function buildWORequestEquipmentList(equipment=[], facility="") {
  const allEquipment = Array.isArray(equipment) ? equipment : [];
  const exact = allEquipment.filter(e => equipmentMatchesLocation(e, facility));
  const unassigned = allEquipment.filter(e => !equipmentLocationValues(e).length);
  const source = exact.length
    ? [...exact, ...unassigned.filter(e=>!exact.some(x=>equipmentPublicId(x)===equipmentPublicId(e)))]
    : allEquipment;
  const seen = new Set();
  return source.map((e, idx) => {
    const id = equipmentPublicId(e, idx);
    const item = {
      id,
      name: equipmentPublicName(e),
      nomenclature: e.nomenclature || e.name || e.description || "",
      category: e.category || e.type || "",
      make: e.make || "",
      model: e.model || "",
      serial: e.serial || e.serialNumber || "",
      location: e.location || e.facility || e.site || e.siteName || e.facilityName || facility || "",
    };
    return item;
  }).filter(e => {
    const key = String(e.id || "").toLowerCase();
    if(!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function makeStableLocationQrToken() {
  return `fac_${Date.now().toString(36)}_${Math.random().toString(36).slice(2,10)}`;
}

function getLocationQrToken(settings={}, facility="") {
  const ids = settings.facilityQrIds || {};
  return ids[facility] || slugifyLocation(facility);
}

function requestUrlForLocation(facility="", settings={}, ownerUserId="") {
  try {
    const base = window.location.origin + window.location.pathname;
    const token = getLocationQrToken(settings, facility);
    const params = new URLSearchParams();
    params.set("woRequest", token);
    if(ownerUserId) params.set("owner", ownerUserId);
    if(facility) params.set("facility", facility);
    return `${base}?${params.toString()}`;
  } catch(e) {
    const token = getLocationQrToken(settings, facility);
    return `?woRequest=${encodeURIComponent(token)}${ownerUserId?`&owner=${encodeURIComponent(ownerUserId)}`:""}${facility?`&facility=${encodeURIComponent(facility)}`:""}`;
  }
}

function inviteUrlForToken(token="", email="", ownerUserId="", role="", facilityIds=[]) {
  const facilityList = Array.isArray(facilityIds) ? facilityIds.filter(Boolean) : String(facilityIds || "").split(",").map(x=>x.trim()).filter(Boolean);
  try {
    const base = window.location.origin + window.location.pathname;
    const params = new URLSearchParams();
    params.set("invite", token || "");
    if(email) params.set("email", normalizeEmail(email));
    if(ownerUserId) params.set("owner", ownerUserId);
    if(role) params.set("role", normalizeRole(role));
    if(facilityList.length) params.set("facilities", facilityList.join(","));
    return `${base}?${params.toString()}`;
  } catch(e) {
    return `?invite=${encodeURIComponent(token || "")}${email?`&email=${encodeURIComponent(normalizeEmail(email))}`:""}${ownerUserId?`&owner=${encodeURIComponent(ownerUserId)}`:""}${role?`&role=${encodeURIComponent(normalizeRole(role))}`:""}${facilityList.length?`&facilities=${encodeURIComponent(facilityList.join(","))}`:""}`;
  }
}

const PENDING_INVITE_STORAGE_KEY = "maintforge:pendingInvite";

function cleanInviteInfo(inviteInfo={}) {
  const token = String(inviteInfo?.token || "").trim();
  if(!token) return null;
  const facilityIds = Array.isArray(inviteInfo?.facilityIds)
    ? inviteInfo.facilityIds.filter(Boolean)
    : String(inviteInfo?.facilities || inviteInfo?.facilityIds || inviteInfo?.locationId || "").split(",").map(x=>x.trim()).filter(Boolean);
  return {
    token,
    email:normalizeEmail(inviteInfo?.email || ""),
    ownerUserId:String(inviteInfo?.ownerUserId || inviteInfo?.owner || "").trim(),
    role:inviteInfo?.role ? normalizeRole(inviteInfo.role) : "",
    facilityIds,
    locationId:inviteInfo?.locationId || facilityIds[0] || "",
    organizationName:inviteInfo?.organizationName || "",
    capturedAt:inviteInfo?.capturedAt || new Date().toISOString(),
  };
}

function savePendingInviteInfo(inviteInfo={}) {
  const clean = cleanInviteInfo(inviteInfo);
  if(!clean) return null;
  try { localStorage.setItem(PENDING_INVITE_STORAGE_KEY, JSON.stringify(clean)); } catch(e) {}
  return clean;
}

function readPendingInviteInfo() {
  try { return cleanInviteInfo(JSON.parse(localStorage.getItem(PENDING_INVITE_STORAGE_KEY) || "null") || {}); } catch(e) { return null; }
}

function clearPendingInviteInfo() {
  try { localStorage.removeItem(PENDING_INVITE_STORAGE_KEY); } catch(e) {}
}

function readInviteInfoFromCurrentUrl() {
  try {
    const params = new URLSearchParams(window.location.search);
    const token = params.get("invite") || "";
    if(!token) return null;
    return cleanInviteInfo({
      token,
      email:params.get("email") || "",
      ownerUserId:params.get("owner") || "",
      role:params.get("role") || "",
      facilities:params.get("facilities") || "",
      capturedAt:new Date().toISOString(),
    });
  } catch(e) { return null; }
}

function inviteInfoFromManualEntry(value="", fallbackEmail="") {
  const raw = String(value || "").trim();
  if(!raw) return null;
  try {
    const url = raw.includes("?") ? new URL(raw, window.location.origin) : null;
    if(url) {
      const params = url.searchParams;
      const token = params.get("invite") || params.get("code") || params.get("token") || "";
      if(token) return cleanInviteInfo({
        token,
        email:params.get("email") || fallbackEmail || "",
        ownerUserId:params.get("owner") || params.get("ownerUserId") || "",
        role:params.get("role") || "",
        facilities:params.get("facilities") || params.get("facilityIds") || params.get("facility") || "",
        capturedAt:new Date().toISOString(),
      });
    }
  } catch(e) {}
  try {
    const maybeParams = new URLSearchParams(raw.replace(/^#/, "").replace(/^\?/, ""));
    const token = maybeParams.get("invite") || maybeParams.get("code") || maybeParams.get("token") || "";
    if(token) return cleanInviteInfo({
      token,
      email:maybeParams.get("email") || fallbackEmail || "",
      ownerUserId:maybeParams.get("owner") || maybeParams.get("ownerUserId") || "",
      role:maybeParams.get("role") || "",
      facilities:maybeParams.get("facilities") || maybeParams.get("facilityIds") || maybeParams.get("facility") || "",
      capturedAt:new Date().toISOString(),
    });
  } catch(e) {}
  const token = raw.replace(/[^a-zA-Z0-9_-]/g, "").trim();
  return token ? cleanInviteInfo({ token, email:fallbackEmail || "", capturedAt:new Date().toISOString() }) : null;
}

function copyTextToClipboard(text="") {
  if(!text) return Promise.reject(new Error("Nothing to copy."));
  if(navigator?.clipboard?.writeText) return navigator.clipboard.writeText(text);
  return new Promise((resolve, reject) => {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      resolve();
    } catch(err) { reject(err); }
  });
}

function getWORequestUrlParam(name) {
  try { return new URLSearchParams(window.location.search).get(name) || ""; }
  catch(e) { return ""; }
}

function qrUrlForText(text="") {
  return `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(text)}`;
}


function getWORequestPortalToken() {
  return getWORequestUrlParam("woRequest");
}

function isPublicWORequestPage() {
  return !!getWORequestPortalToken();
}

async function upsertWORequestPortal({ token, ownerUserId, facility, settings, equipment }) {
  if(!token || !ownerUserId || !facility) return;
  const portal = {
    token,
    owner_user_id: ownerUserId,
    facility,
    company_name: settings?.companyName || "MaintForge",
    equipment_json: buildWORequestEquipmentList(equipment, facility),
    updated_at: new Date().toISOString(),
  };
  try {
    await supabase.from("wo_request_portals").upsert(portal, { onConflict:"token" });
  } catch(e) {
    console.warn("WO request portal sync failed:", e);
  }
}

async function loadWORequestPortal(token) {
  if(!token) return null;
  try {
    const { data, error } = await supabase
      .from("wo_request_portals")
      .select("token,owner_user_id,facility,company_name,equipment_json")
      .eq("token", token)
      .maybeSingle();
    if(error) throw error;

    // Fallback for older/permanent QR links that include owner + facility.
    // This keeps an already printed QR useful even if the token record has to be re-synced
    // or if an older token row exists but has an empty equipment cache.
    const owner = getWORequestUrlParam("owner");
    const facility = getWORequestUrlParam("facility");
    const dataHasEquipment = Array.isArray(data?.equipment_json) && data.equipment_json.length > 0;
    if(owner && facility && !dataHasEquipment) {
      const res = await supabase
        .from("wo_request_portals")
        .select("token,owner_user_id,facility,company_name,equipment_json,updated_at")
        .eq("owner_user_id", owner)
        .eq("facility", facility)
        .order("updated_at", { ascending:false })
        .limit(1);
      const newer = Array.isArray(res.data) ? res.data[0] : res.data;
      if(!res.error && newer && Array.isArray(newer.equipment_json) && newer.equipment_json.length > 0) {
        return { ...newer, token:data?.token || token };
      }
    }
    if(data) return data;
    return null;
  } catch(e) {
    console.warn("WO request public portal load failed:", e);
    return null;
  }
}

async function submitPublicWORequest(req) {
  try {
    const { error } = await supabase.from("wo_requests_public").insert({
      id:req.id,
      portal_token:req.portalToken,
      owner_user_id:req.ownerUserId,
      facility:req.facility,
      submitted_date:req.submittedDate,
      fault_date:req.faultDate,
      requested_by:req.requestedBy,
      equipment:req.equipment,
      equipment_name:req.equipmentName,
      description:req.description,
      photos_json:req.photos || [],
      status:"New",
      created_at:req.createdAt || new Date().toISOString(),
    });
    if(error) throw error;
    return true;
  } catch(e) {
    console.warn("Public WO request submit failed:", e);
    const msg = String(e?.message || e || "");
    const code = String(e?.code || "");
    if(code === "42P01" || msg.toLowerCase().includes("does not exist") || msg.toLowerCase().includes("schema cache")) {
      alert("This request portal is not fully connected yet. Maintenance needs to finish the Work Order Request storage setup in Supabase.");
    } else if(code === "42501" || msg.toLowerCase().includes("row-level security") || msg.toLowerCase().includes("permission")) {
      alert("This request portal is active, but guest submissions are blocked by Supabase security settings. Maintenance needs to enable guest request submissions.");
    } else {
      alert("The request could not be submitted. Please try again or notify maintenance.");
    }
    return false;
  }
}

function WorkOrderRequests({ state, dispatch, session, publicPortal=null, publicMode=false }) {
  const portalToken = getWORequestPortalToken();
  const isOperatorPortal = !!portalToken;
  const settings = publicPortal ? { companyName:publicPortal.company_name || "MaintForge", locations:[publicPortal.facility].filter(Boolean), facilityQrIds:{ [publicPortal.facility]:portalToken } } : (state.settings || {});
  const portalEquipment = Array.isArray(publicPortal?.equipment_json) ? publicPortal.equipment_json : [];
  const equipmentSource = publicMode ? portalEquipment : (state.equipment||[]);
  const facilities = [...new Set([...(settings.locations||[]), ...equipmentSource.map(e=>e.location).filter(Boolean), settings.location, settings.siteName].filter(Boolean))];
  const allLocations = facilities.length ? facilities : [publicPortal?.facility || "Main Location"];
  const facilityQrIds = settings.facilityQrIds || {};
  const facilityFromToken = portalToken ? (publicPortal?.facility || allLocations.find(f=>facilityQrIds[f]===portalToken) || allLocations.find(f=>slugifyLocation(f)===portalToken) || allLocations[0]) : "";
  const defaultLocation = facilityFromToken || allLocations[0] || "Main Location";
  const [facility, setLocation] = useState(defaultLocation);
  const [requestForm, setRequestForm] = useState({ requestedBy:"", faultDate:today(), equipment:"", description:"", photos:[] });
  const [equipmentSearch, setEquipmentSearch] = useState("");
  const [showSubmit, setShowSubmit] = useState(isOperatorPortal);
  const [statusFilter, setStatusFilter] = useState("New");
  const [showQRPicker, setShowQRPicker] = useState(false);
  const [reviewRequest, setReviewRequest] = useState(null);

  useEffect(()=>{
    if(isOperatorPortal || !session?.user?.id) return;
    let cancelled = false;
    async function loadPublicRequests(){
      try {
        const { data, error } = await supabase
          .from("wo_requests_public")
          .select("*")
          .eq("owner_user_id", session.user.id)
          .order("created_at", { ascending:false });
        if(error) throw error;
        if(cancelled) return;
        const existing = new Set((state.workOrderRequests||[]).map(r=>r.id));
        (data||[]).forEach(row=>{
          if(existing.has(row.id)) return;
          dispatch({type:"ADD_WO_REQUEST", payload:{
            id:row.id,
            portalToken:row.portal_token,
            facility:row.facility,
            submittedDate:row.submitted_date,
            createdAt:row.created_at,
            faultDate:row.fault_date,
            requestedBy:row.requested_by,
            equipment:row.equipment,
            equipmentName:row.equipment_name,
            description:row.description,
            photos:row.photos_json || [],
            status:row.status || "New",
            publicRequest:true,
          }});
        });
      } catch(e) { console.warn("Public WO requests load failed:", e); }
    }
    loadPublicRequests();
  }, [isOperatorPortal, session?.user?.id]);

  useEffect(()=>{
    const missing = allLocations.filter(f=>!facilityQrIds[f]);
    if(missing.length && !isOperatorPortal) {
      const nextIds = { ...facilityQrIds };
      missing.forEach(f=>{ if(!nextIds[f]) nextIds[f] = makeStableLocationQrToken(); });
      dispatch({ type:"UPDATE_SETTINGS", payload:{ ...settings, facilityQrIds:nextIds } });
    }
  }, [allLocations.join("|"), isOperatorPortal]);

  useEffect(()=>{
    if(isOperatorPortal && facilityFromToken && facility !== facilityFromToken) setLocation(facilityFromToken);
  }, [portalToken, facilityFromToken]);
  useEffect(()=>{
    if(isOperatorPortal || !session?.user?.id) return;
    const timer = setTimeout(()=>{
      (allLocations||[]).forEach(fac=>{
        const token = getLocationQrToken(settings, fac);
        upsertWORequestPortal({ token, ownerUserId:session.user.id, facility:fac, settings, equipment:state.equipment||[] });
      });
    }, 600);
    return ()=>clearTimeout(timer);
  }, [isOperatorPortal, session?.user?.id, allLocations.join("|"), JSON.stringify(facilityQrIds), (state.equipment||[]).length, settings.companyName]);


  const exactEqForLocation = equipmentSource.filter(e=>equipmentMatchesLocation(e, facility));
  const eqForLocation = exactEqForLocation.length ? exactEqForLocation : equipmentSource;
  const equipmentSuggestions = eqForLocation.filter(e=>{
    const q = equipmentSearch.trim().toLowerCase();
    if(!q) return false;
    const text = `${e.id||""} ${e.name||""} ${e.nomenclature||""} ${e.category||""} ${e.make||""} ${e.model||""} ${e.serial||""}`.toLowerCase();
    return text.includes(q);
  }).slice(0,8);
  const selectedEquipment = equipmentSource.find(e=>e.id===requestForm.equipment);
  const requests = (state.workOrderRequests||[]).filter(r=> statusFilter==="All" ? true : (r.status||"New")===statusFilter);

  const updateForm = (k,v) => setRequestForm(f=>({...f,[k]:v}));
  const handlePhotos = (files) => {
    const list = Array.from(files||[]).slice(0,4);
    if(!list.length) return;
    Promise.all(list.map(file=>new Promise(resolve=>{ const reader=new FileReader(); reader.onload=e=>resolve({name:file.name, data:e.target.result}); reader.readAsDataURL(file); })))
      .then(photos=>setRequestForm(f=>({...f, photos:[...(f.photos||[]), ...photos].slice(0,4)})));
  };
  const chooseEquipment = (e) => {
    updateForm("equipment", e.id);
    setEquipmentSearch(`${e.id} — ${e.name||e.nomenclature||"Equipment"}`);
  };
  const submitRequest = async () => {
    if(!requestForm.requestedBy.trim()) { alert("Enter Requested By."); return; }
    const typedEquipment = equipmentSearch.trim();
    if(!requestForm.equipment && !typedEquipment) { alert("Select or type equipment."); return; }
    if(!requestForm.description.trim()) { alert("Enter the problem description."); return; }
    const eq = equipmentSource.find(e=>e.id===requestForm.equipment) || {};
    const req = {
      id:`WOR-${String(Date.now()).slice(-6)}`,
      facility: facility || eq.location || defaultLocation,
      submittedDate: today(),
      createdAt: new Date().toISOString(),
      faultDate: requestForm.faultDate || today(),
      requestedBy: requestForm.requestedBy.trim(),
      equipment: requestForm.equipment || typedEquipment,
      equipmentName: eq.name || eq.nomenclature || (requestForm.equipment ? "" : "Typed by operator"),
      description: requestForm.description.trim(),
      photos: requestForm.photos || [],
      status:"New",
      portalToken,
      ownerUserId: publicPortal?.owner_user_id || session?.user?.id || "",
    };
    if(isOperatorPortal && publicMode) {
      const ok = await submitPublicWORequest(req);
      if(!ok) return;
    } else {
      dispatch({type:"ADD_WO_REQUEST", payload:req});
    }
    setRequestForm({ requestedBy:"", faultDate:today(), equipment:"", description:"", photos:[] });
    setEquipmentSearch("");
    alert("Work order request submitted.");
  };

  const convertToWO = (req) => {
    const id = genNextWOId(state.workOrders||[], req.equipment, "R");
    const wo = {
      id,
      woType:"Repair",
      title:`Request from ${req.requestedBy || "Operator"}`,
      equipment:req.equipment,
      status:"Open",
      equipmentStatus:"Operational with Deficiencies",
      priority:settings.defaultPriority || "Medium",
      created:today(),
      faultDate:req.faultDate || req.submittedDate || today(),
      requestedBy:req.requestedBy || "",
      requestId:req.id,
      description:req.description || "",
      faultDescription:req.description || "",
      mechanicNotes:"",
      attachments:req.photos || [],
      partsUsed:[],
      outsideServices:[],
      laborHours:0,
      laborCost:0,
      partsCost:0,
    };
    dispatch({type:"ADD_WO", payload:wo});
    dispatch({type:"UPDATE_WO_REQUEST", payload:{...req, status:"Converted", convertedWO:id, convertedDate:today()}});
    if(req.publicRequest) {
      try { supabase.from("wo_requests_public").update({ status:"Converted", converted_wo:id, converted_date:today() }).eq("id", req.id); } catch(e) {}
    }
    setReviewRequest(null);
  };

  const printQR = async (fac) => {
    const token = getLocationQrToken(settings, fac);
    const url = requestUrlForLocation(fac, settings, session?.user?.id || "");
    await upsertWORequestPortal({ token, ownerUserId:session?.user?.id, facility:fac, settings, equipment:state.equipment||[] });
    const win = window.open("","_blank");
    if(!win) { alert("Pop-up blocked. Allow pop-ups to print the QR code."); return; }
    win.document.write(`<html><head><title>Work Order Request QR</title><style>
      body{font-family:Arial,sans-serif;text-align:center;padding:28px;color:#111;background:#fff}.sheet{max-width:520px;margin:0 auto;border:2px solid #111;border-radius:16px;padding:26px}.brand{font-size:24px;font-weight:800;margin:0 0 4px}.facility{font-size:18px;font-weight:700;margin:0 0 18px}.instructions{font-size:16px;line-height:1.35;margin:0 0 18px}.qr{width:300px;height:300px;max-width:88vw;background:#fff}.footer{font-size:12px;margin-top:18px;color:#555}.note{font-size:12px;color:#555;margin-top:12px}button{margin-top:22px;padding:10px 18px;border:none;border-radius:8px;background:#111827;color:#fff;font-weight:700;cursor:pointer}@media print{button{display:none}body{padding:0}.sheet{border:2px solid #111;margin-top:20px}}
    </style></head><body><div class="sheet"><div class="brand">${htmlEscape(settings.companyName||"MaintForge")}</div><div class="facility">${htmlEscape(fac)}</div><p class="instructions">Scan this QR code to submit a maintenance work order request.</p><img class="qr" src="${qrUrlForText(url)}"/><div class="note">This QR code is permanent for this company location. Do not replace it unless intentionally regenerated.</div><div class="footer">MaintForge Work Order Requests</div></div><button onclick="window.print()">Print QR Code</button></body></html>`);
    win.document.close();
  };

  const RequestActions = ({ r }) => (
    <div className="wo-request-actions" style={{ display:"flex", gap:6, flexWrap:"wrap" }}>
      <Btn small variant="secondary" onClick={()=>setReviewRequest(r)}>Review</Btn>
      {(r.status||"New")==="New" && <Btn small onClick={()=>convertToWO(r)}>Create WO</Btn>}
      {(r.status||"New")==="New" && <Btn small variant="secondary" onClick={()=>dispatch({type:"UPDATE_WO_REQUEST", payload:{...r,status:"Dismissed"}})}>Dismiss</Btn>}
      <Btn small variant="danger" onClick={()=>{ if(confirm("Delete this request?")) dispatch({type:"DELETE_WO_REQUEST", payload:r.id}); }}>Delete</Btn>
    </div>
  );

  const RequestReview = ({ r }) => r ? <Modal title="Review Work Order Request" onClose={()=>setReviewRequest(null)}>
    <div style={{ display:"grid", gap:14 }}>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))", gap:10 }}>
        <div><b>Location</b><br/>{r.facility}</div>
        <div><b>Equipment</b><br/>{r.equipment}<br/><span style={{ color:T.muted }}>{r.equipmentName}</span></div>
        <div><b>Requested By</b><br/>{r.requestedBy}</div>
        <div><b>Fault Date</b><br/>{r.faultDate}</div>
        <div><b>Submitted</b><br/>{r.submittedDate}</div>
        <div><b>Status</b><br/>{r.status||"New"}</div>
      </div>
      <div style={{ padding:12, border:`1px solid ${T.border}`, borderRadius:12, background:T.grayLt }}><b>Operator Statement</b><div style={{ marginTop:6, whiteSpace:"pre-wrap", lineHeight:1.45 }}>{r.description}</div></div>
      {(r.photos||[]).length>0 ? <div><b>Pictures</b><div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fill,minmax(140px,1fr))", gap:10, marginTop:8 }}>{r.photos.map((p,i)=><a key={i} href={p.data} target="_blank" rel="noreferrer"><img src={p.data} alt={p.name||`Photo ${i+1}`} style={{ width:"100%", height:150, objectFit:"cover", borderRadius:12, border:`1px solid ${T.border}` }}/></a>)}</div></div> : <div style={{ color:T.muted }}>No pictures attached.</div>}
      <div style={{ display:"flex", gap:8, justifyContent:"flex-end", flexWrap:"wrap" }}>
        {(r.status||"New")==="New" && <Btn onClick={()=>convertToWO(r)}>Create Work Order</Btn>}
        {(r.status||"New")==="New" && <Btn variant="secondary" onClick={()=>{ dispatch({type:"UPDATE_WO_REQUEST", payload:{...r,status:"Dismissed"}}); if(r.publicRequest){ try { supabase.from("wo_requests_public").update({ status:"Dismissed" }).eq("id", r.id); } catch(e) {} } setReviewRequest(null); }}>Dismiss Request</Btn>}
        <Btn variant="secondary" onClick={()=>setReviewRequest(null)}>Close</Btn>
      </div>
    </div>
  </Modal> : null;

  if(isOperatorPortal) {
    return <div className="wo-requests-page operator-request-only" style={{ display:"grid", gap:16, maxWidth:720, margin:"0 auto" }}>
      <Card>
        <SectionHeading sub="Submit a maintenance request. No account is required.">Work Order Request</SectionHeading>
        <div className="wo-request-form-grid" style={{ display:"grid", gridTemplateColumns:"1fr", gap:12 }}>
          <Field label="Location"><input style={inp} value={facility} disabled /></Field>
          <Field label="Fault Date"><input style={inp} type="date" value={requestForm.faultDate} onChange={e=>updateForm("faultDate",e.target.value)} /></Field>
          <Field label="Requested By"><input style={inp} value={requestForm.requestedBy} onChange={e=>updateForm("requestedBy",e.target.value)} placeholder="Your name" /></Field>
          <Field label="Equipment">
            <div style={{ position:"relative" }}>
              <input style={inp} value={equipmentSearch} onChange={e=>{ setEquipmentSearch(e.target.value); updateForm("equipment",""); }} placeholder="Start typing equipment number or name" autoComplete="off" />
              {equipmentSuggestions.length>0 && <div className="equipment-suggestion-box" style={{ position:"absolute", zIndex:50, top:"100%", left:0, right:0, background:T.surface, border:`1px solid ${T.border}`, borderRadius:12, boxShadow:"0 12px 28px rgba(0,0,0,.12)", marginTop:4, overflow:"hidden" }}>
                {equipmentSuggestions.map(e=><button key={e.id} type="button" onClick={()=>chooseEquipment(e)} style={{ display:"block", width:"100%", textAlign:"left", padding:"12px 14px", border:"none", borderBottom:`1px solid ${T.border}`, background:T.surface, color:T.text, cursor:"pointer" }}><b>{e.id}</b> — {e.name||e.nomenclature||"Equipment"}<br/><span style={{ fontSize:12, color:T.muted }}>{e.category||""}</span></button>)}
              </div>}
            </div>
            {selectedEquipment && <div style={{ fontSize:12, color:T.green, marginTop:6 }}>Selected: <b>{selectedEquipment.id}</b> — {selectedEquipment.name||selectedEquipment.nomenclature||"Equipment"}</div>}
            {!eqForLocation.length && <div style={{ fontSize:12, color:T.amber, marginTop:6, lineHeight:1.4 }}>Equipment list is still syncing for this company. You can still type the equipment number/name and submit the request.</div>}
          </Field>
          <Field label="Photos (Optional)"><input style={inp} type="file" accept="image/*" capture="environment" multiple onChange={e=>handlePhotos(e.target.files)} /></Field>
          <Field label="Problem / Fault Description"><textarea style={{...inp, minHeight:150}} value={requestForm.description} onChange={e=>updateForm("description",e.target.value)} placeholder="Describe what is wrong, where it is located, and what happened." /></Field>
        </div>
        {(requestForm.photos||[]).length>0 && <div className="wo-request-photo-strip" style={{ display:"flex", gap:8, flexWrap:"wrap", marginTop:10 }}>{requestForm.photos.map((p,i)=><div key={i} style={{ position:"relative" }}><img src={p.data} alt={p.name} style={{ width:82, height:82, objectFit:"cover", borderRadius:10, border:`1px solid ${T.border}` }}/><button onClick={()=>setRequestForm(f=>({...f,photos:f.photos.filter((_,x)=>x!==i)}))} style={{ position:"absolute", top:-6, right:-6, border:"none", borderRadius:10, background:T.red, color:"#fff", cursor:"pointer", width:22, height:22, fontWeight:900 }}>×</button></div>)}</div>}
        <div className="wo-request-form-actions" style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:14 }}><Btn onClick={submitRequest}>Submit Request</Btn></div>
      </Card>
    </div>;
  }

  return <div className="wo-requests-page" style={{ display:"grid", gap:16 }}>
    <Card>
      <div className="wo-request-header-row" style={{ display:"flex", justifyContent:"space-between", alignItems:"flex-start", gap:12, marginBottom:10 }}>
        <SectionHeading sub="Review operator requests and create work orders when needed. The company QR code remains permanent.">Work Order Requests</SectionHeading>
        <Btn small onClick={()=>printQR(allLocations[0] || state.settings?.location || "Main Location")}>Print QR Code</Btn>
      </div>
    </Card>

    

    {reviewRequest && <RequestReview r={reviewRequest} />}

    <Card>
      <SectionHeading sub="Open a request to review the operator statement and pictures before creating a Repair Work Order.">Request Queue</SectionHeading>
      <div style={{ display:"flex", gap:8, marginBottom:10 }}><select style={{...sel, width:170}} value={statusFilter} onChange={e=>setStatusFilter(e.target.value)}>{["New","Converted","Dismissed","All"].map(x=><option key={x}>{x}</option>)}</select></div>

      <div className="wo-request-mobile-list">
        {requests.map(r=><div className="wo-request-mobile-card" key={r.id} style={{ border:`1px solid ${T.border}`, borderRadius:14, padding:14, background:T.surface, marginBottom:12 }}>
          <div style={{ display:"flex", justifyContent:"space-between", gap:10, alignItems:"flex-start", marginBottom:10 }}>
            <div><div style={{ fontSize:12, color:T.muted, fontWeight:800, textTransform:"uppercase" }}>Equipment</div><div style={{ fontSize:18, fontWeight:900, color:T.text }}>{r.equipment}</div><div style={{ fontSize:13, color:T.muted }}>{r.equipmentName}</div></div>
            <div style={{ padding:"5px 9px", borderRadius:999, background:(r.status||"New")==="New"?T.accentLt:T.grayLt, color:(r.status||"New")==="New"?T.accent:T.subtext, fontSize:12, fontWeight:900 }}>{r.status||"New"}</div>
          </div>
          <div className="wo-request-mobile-meta" style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:8, marginBottom:10 }}>
            <div><b>Fault Date</b><br/>{r.faultDate}</div>
            <div><b>Submitted</b><br/>{r.submittedDate}</div>
            <div><b>Location</b><br/>{r.facility}</div>
            <div><b>Requested By</b><br/>{r.requestedBy}</div>
          </div>
          <div style={{ fontSize:13, lineHeight:1.4, marginBottom:12 }}><b>Operator Statement</b><br/>{r.description}</div>
          {(r.photos||[]).length>0 && <div style={{ display:"flex", gap:8, overflowX:"auto", marginBottom:12 }}>{r.photos.map((p,i)=><img key={i} src={p.data} alt={p.name||`Photo ${i+1}`} style={{ width:86, height:86, objectFit:"cover", borderRadius:10, border:`1px solid ${T.border}`, flex:"0 0 auto" }}/>)}</div>}
          {r.convertedWO && <div style={{ fontSize:13, marginBottom:10 }}><b>Converted WO:</b> {r.convertedWO}</div>}
          <RequestActions r={r} />
        </div>)}
        {!requests.length && <div style={{ padding:20, textAlign:"center", color:T.muted, border:`1px dashed ${T.border}`, borderRadius:12 }}>No requests found.</div>}
      </div>

      <div className="wo-request-desktop-table mobile-x-scroll"><table style={{ width:"100%", borderCollapse:"collapse" }}><thead><tr>{["Submitted","Fault Date","Location","Equipment","Requested By","Statement / Pictures","Status","Actions"].map(h=><th key={h} style={{ textAlign:"left", padding:10, borderBottom:`1px solid ${T.border}`, color:T.muted }}>{h}</th>)}</tr></thead><tbody>
        {requests.map(r=><tr key={r.id}><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.submittedDate}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, fontWeight:800 }}>{r.faultDate}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.facility}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}><b>{r.equipment}</b><br/><span style={{ color:T.muted, fontSize:12 }}>{r.equipmentName}</span></td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.requestedBy}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, maxWidth:360 }}><div style={{ marginBottom:6 }}>{r.description}</div>{(r.photos||[]).length>0?<span style={{ fontSize:12, color:T.accent, fontWeight:800 }}>{r.photos.length} picture{r.photos.length!==1?"s":""} attached</span>:<span style={{ fontSize:12, color:T.muted }}>No pictures</span>}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.status}{r.convertedWO?<><br/><b>{r.convertedWO}</b></>:null}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}><RequestActions r={r} /></td></tr>)}
        {!requests.length && <tr><td colSpan="8" style={{ padding:24, textAlign:"center", color:T.muted }}>No requests found.</td></tr>}
      </tbody></table></div>
    </Card>
  </div>;
}


function SystemSettings({ state, dispatch, onClose }) {
  const s = state.settings || {};
  const [form,setForm] = useState({
    companyName:s.companyName || "",
    department:s.department || "",
    address:s.address || "",
    cityState:s.cityState || "",
    phone:s.phone || "",
    email:s.email || "",
    logo:s.logo || s.companyLogo || "",
    accentColor:s.accentColor || "#0052cc",
    dateFormat:s.dateFormat || "MM/DD/YYYY",
    currency:s.currency || "USD",
    defaultPriority:s.defaultPriority || "Medium",
    laborRateDefault:s.laborRateDefault || 45,
    includeLaborInSpending:s.includeLaborInSpending !== false,
    requireTech:s.requireTech || false,
    showEilInventoryNumber:s.showEilInventoryNumber !== false,
    partStorageLocations:Array.isArray(s.partStorageLocations)?s.partStorageLocations:[],
  });
  const F=k=>e=>setForm(f=>({...f,[k]:e.target.value}));
  const handleLogo=e=>{ const file=e.target.files?.[0]; if(!file)return; const r=new FileReader(); r.onload=ev=>setForm(f=>({...f,logo:ev.target.result})); r.readAsDataURL(file); };
  const save=()=>{
    const loc="Main Location";
    dispatch({type:"UPDATE_SETTINGS",payload:{...s,...form,siteName:loc,location:loc,logoMode:"company",brandLogoMode:"company",locations:[{id:"MAIN-LOCATION",name:loc,address:form.address,cityState:form.cityState,phone:form.phone,email:form.email,logo:form.logo,active:true}]}});
    onClose();
  };
  return <Modal title="Settings" onClose={onClose} maxWidth={760}>
    <div style={{maxWidth:760,margin:"0 auto"}}>
      <div style={{padding:16,border:`1px solid ${T.border}`,borderRadius:14,background:T.surface,marginBottom:16}}>
        <div style={{fontSize:15,fontWeight:900,marginBottom:4}}>Company</div>
        <div style={{fontSize:12,color:T.muted,marginBottom:14}}>Company information used throughout MaintForge and on printable work orders and reports.</div>
        <Field label="Company Name"><input style={inp} value={form.companyName} onChange={F("companyName")} placeholder="ABC Equipment Services" /></Field>
        <Field label="Department"><input style={inp} value={form.department} onChange={F("department")} placeholder="e.g. Fleet Maintenance" /></Field>
        <Field label="Address"><input style={inp} value={form.address} onChange={F("address")} placeholder="Street address" /></Field>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}><Field label="Phone"><input style={inp} value={form.phone} onChange={F("phone")} /></Field><Field label="Email"><input style={inp} type="email" value={form.email} onChange={F("email")} /></Field></div>
        <Field label="Company Logo"><div style={{display:"flex",gap:12,alignItems:"center",flexWrap:"wrap"}}>{<img src={form.logo || MAINTFORGE_DEFAULT_LOGO} alt="Company logo" style={{height:56,maxWidth:140,objectFit:"contain"}}/>}<label style={{padding:"8px 12px",border:`1px solid ${T.accent}`,borderRadius:7,color:T.accent,fontSize:12,fontWeight:800,cursor:"pointer"}}>Upload Logo<input type="file" accept="image/*" onChange={handleLogo} style={{display:"none"}}/></label>{form.logo&&<button type="button" onClick={()=>setForm(f=>({...f,logo:""}))} style={{background:"none",border:0,color:T.red,fontWeight:800,cursor:"pointer"}}>Remove</button>}</div></Field>
      </div>
      <div style={{padding:16,border:`1px solid ${T.border}`,borderRadius:14,background:T.surface,marginBottom:16}}>
        <div style={{fontSize:15,fontWeight:900,marginBottom:8}}>Equipment Fields</div>
        <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",gap:16}}>
          <div><div style={{fontSize:13,fontWeight:800}}>EIL Number / Inventory Number</div><div style={{fontSize:11,color:T.muted,marginTop:3}}>Show this optional identification field on equipment and related records.</div></div>
          <button type="button" onClick={()=>setForm(f=>({...f,showEilInventoryNumber:!f.showEilInventoryNumber}))} style={{width:46,height:26,borderRadius:13,border:"none",background:form.showEilInventoryNumber?T.accent:"#d1d5db",cursor:"pointer",position:"relative",flex:"0 0 auto"}}><span style={{position:"absolute",top:3,left:form.showEilInventoryNumber?23:3,width:20,height:20,borderRadius:"50%",background:T.card,transition:"left .2s"}}/></button>
        </div>
      </div>
      <div style={{padding:16,border:`1px solid ${T.border}`,borderRadius:14,background:T.surface,marginBottom:16}}>
        <div style={{fontSize:15,fontWeight:900,marginBottom:4}}>Parts Storage Locations</div>
        <div style={{fontSize:12,color:T.muted,marginBottom:12}}>These are Parts Inventory storage locations only. They are separate from equipment or facility locations.</div>
        <div style={{display:"flex",gap:8,flexWrap:"wrap",marginBottom:10}}>
          {(form.partStorageLocations||[]).map((loc,i)=><div key={`${loc}-${i}`} style={{display:"flex",alignItems:"center",gap:6,padding:"7px 9px",border:`1px solid ${T.border}`,borderRadius:8,background:T.card}}>
            <b style={{fontSize:12}}>{loc}</b>
            <button type="button" onClick={()=>{const next=prompt("Edit parts storage location",loc);if(next&&next.trim() && !(form.partStorageLocations||[]).some((x,j)=>j!==i&&x.toLowerCase()===next.trim().toLowerCase())){setForm(f=>({...f,partStorageLocations:(f.partStorageLocations||[]).map((x,j)=>j===i?next.trim():x)}));(state.parts||[]).filter(p=>p.location===loc).forEach(p=>dispatch({type:"UPDATE_PART",payload:{...p,location:next.trim()}}));}}} style={{border:0,background:"none",color:T.accent,cursor:"pointer",fontWeight:800}}>Edit</button>
            <button type="button" onClick={()=>{const inUse=(state.parts||[]).some(p=>p.location===loc);if(inUse)return alert("This storage location is in use by one or more parts. Move those parts first.");setForm(f=>({...f,partStorageLocations:(f.partStorageLocations||[]).filter((_,j)=>j!==i)}));}} style={{border:0,background:"none",color:T.red,cursor:"pointer",fontWeight:800}}>×</button>
          </div>)}
        </div>
        <Btn small variant="secondary" onClick={()=>{const name=prompt("New parts storage location");if(name&&name.trim())setForm(f=>({...f,partStorageLocations:[...new Set([...(f.partStorageLocations||[]),name.trim()])]}));}}>+ Add Storage Location</Btn>
      </div>
      <div style={{padding:16,border:`1px solid ${T.border}`,borderRadius:14,background:T.surface,marginBottom:16}}>
        <div style={{fontSize:15,fontWeight:900,marginBottom:12}}>Defaults</div>
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:12}}><Field label="Default Labor Rate"><input style={inp} {...decimalInputAttrs({placeholder:"45"})} value={form.laborRateDefault} onChange={e=>setForm(f=>({...f,laborRateDefault:sanitizeDecimalInput(e.target.value)}))}/></Field><Field label="Default Priority"><select style={sel} value={form.defaultPriority} onChange={F("defaultPriority")}><option>Low</option><option>Medium</option><option>High</option><option>Critical</option></select></Field></div>
      </div>
      <div style={{display:"flex",justifyContent:"flex-end",gap:8}}><Btn variant="secondary" onClick={onClose}>Cancel</Btn><Btn onClick={save}>Save Settings</Btn></div>
    </div>
  </Modal>;
}

/* SETUP WIZARD - first-run onboarding */

function SetupWizard({ onComplete }) {
  const [step, setStep] = useState(1);
  const [data, setData] = useState({
    companyName:"", department:"", phone:"", email:"", address:"", cityState:"", logo:"",
    categories:["Mowers","Vehicles","Tractors","Irrigation","Tools","Trailers"],
defaultPriority:"Medium", dateFormat:"MM/DD/YYYY", currency:"USD", showEilInventoryNumber:true
  });
  const F = k => e => setData(d=>({...d,[k]:e.target.value}));
  const handleLogo = e => { const file=e.target.files?.[0]; if(!file) return; const r=new FileReader(); r.onload=ev=>setData(d=>({...d,logo:ev.target.result})); r.readAsDataURL(file); };
  const next = () => {
    if(step===1 && !data.companyName.trim()) return alert("Enter your company name to continue.");
    if(step===1) return setStep(2);
    const location="Main Location";
    onComplete({
      settings:{ companyName:data.companyName.trim(), department:data.department.trim(), siteName:location, location, phone:data.phone, email:data.email, address:data.address, cityState:data.cityState, logo:data.logo, logoMode:"company", locations:[{id:"MAIN-LOCATION",name:location,address:data.address,cityState:data.cityState,phone:data.phone,email:data.email,logo:data.logo,active:true}], defaultPriority:data.defaultPriority, laborRateDefault:45, dateFormat:data.dateFormat, currency:data.currency, includeLaborInSpending:true, requireTech:false, showEilInventoryNumber:data.showEilInventoryNumber, partStorageLocations:[] },
      profile:null,
      technicians:[],
      categories:data.categories
    });
  };
  return (
    <div style={{ position:"fixed", inset:0, background:"linear-gradient(135deg,#f8fafc 0%,#e0f2fe 100%)", zIndex:9999, overflow:"auto", padding:"24px 16px" }}>
      <div style={{ maxWidth:640, margin:"36px auto", background:T.card, borderRadius:16, boxShadow:"0 10px 40px rgba(0,0,0,.12)", padding:"30px 34px" }}>
        <div style={{ display:"flex", gap:5, marginBottom:24 }}>{[1,2].map(n=><div key={n} style={{ flex:1, height:5, borderRadius:3, background:n<=step?T.accent:T.border }}/>)}</div>
        {step===1 && <>
          <div style={{ textAlign:"center", marginBottom:22 }}><img src={data.logo || MAINTFORGE_DEFAULT_LOGO} alt="MaintForge" style={{width:88,height:88,objectFit:"contain",marginBottom:8}}/><h2 style={{ margin:"6px 0", fontFamily:T.sans, fontSize:25, color:T.text }}>Set up MaintForge</h2><p style={{ margin:0, color:T.muted, fontSize:14 }}>Just the basics. You can be working in about a minute.</p></div>
          <Field label="Company Name *"><input style={inp} value={data.companyName} onChange={F("companyName")} placeholder="e.g. ABC Equipment Services" autoFocus /></Field>
          <Field label="Department"><input style={inp} value={data.department} onChange={F("department")} placeholder="e.g. Fleet Maintenance" /></Field>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:"0 14px" }}><Field label="Phone"><input style={inp} value={data.phone} onChange={F("phone")} /></Field><Field label="Email"><input style={inp} type="email" value={data.email} onChange={F("email")} /></Field></div>
          <Field label="Address"><input style={inp} value={data.address} onChange={F("address")} placeholder="Street address" /></Field>
          <Field label="City, State"><input style={inp} value={data.cityState} onChange={F("cityState")} placeholder="City, State" /></Field>
          <div style={{ marginTop:6 }}><label style={{ fontSize:12, fontWeight:700, color:T.subtext }}>Company Logo <span style={{fontWeight:400}}>(optional)</span></label><div style={{display:"flex",gap:10,alignItems:"center",marginTop:7}}>{<img src={data.logo || MAINTFORGE_DEFAULT_LOGO} alt="logo" style={{height:48,maxWidth:100,objectFit:"contain"}}/>}<label style={{padding:"8px 12px",border:`1px solid ${T.accent}`,borderRadius:7,color:T.accent,fontSize:12,fontWeight:700,cursor:"pointer"}}>Upload Logo<input type="file" accept="image/*" onChange={handleLogo} style={{display:"none"}}/></label></div></div>
          <div style={{marginTop:18,padding:13,border:`1px solid ${T.border}`,borderRadius:10,display:"flex",alignItems:"center",justifyContent:"space-between",gap:14}}><div><div style={{fontSize:13,fontWeight:800}}>EIL Number / Inventory Number</div><div style={{fontSize:11,color:T.muted,marginTop:3}}>Turn this on if your company uses an EIL or inventory identification number for equipment.</div></div><button type="button" onClick={()=>setData(d=>({...d,showEilInventoryNumber:!d.showEilInventoryNumber}))} style={{width:46,height:26,borderRadius:13,border:"none",background:data.showEilInventoryNumber?T.accent:"#d1d5db",cursor:"pointer",position:"relative",flex:"0 0 auto"}}><span style={{position:"absolute",top:3,left:data.showEilInventoryNumber?23:3,width:20,height:20,borderRadius:"50%",background:T.card}}/></button></div>
        </>}
        {step===2 && <>
          <div style={{textAlign:"center",padding:"8px 0 16px"}}><div style={{fontSize:50}}>✓</div><h2 style={{margin:"4px 0 8px",fontSize:24}}>Ready to go</h2><p style={{margin:"0 auto",maxWidth:460,color:T.muted,lineHeight:1.5}}>MaintForge will start with common equipment categories. Add your first piece of equipment, then create work orders, PM schedules, inspections, inventory, and fuel records as you need them.</p></div>
          <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,padding:14,border:`1px solid ${T.border}`,borderRadius:12,background:T.grayLt,fontSize:12}}><div><span style={{color:T.muted}}>Company</span><br/><b>{data.companyName}</b></div><div><span style={{color:T.muted}}>Department</span><br/><b>{data.department||"—"}</b></div></div>
        </>}
        <div style={{display:"flex",justifyContent:"space-between",marginTop:24,paddingTop:16,borderTop:`1px solid ${T.border}`}}>{step>1?<Btn variant="secondary" onClick={()=>setStep(v=>v-1)}>← Back</Btn>:<div/>}<Btn onClick={next}>{step===2?"Start Using MaintForge →":"Continue →"}</Btn></div>
      </div>
    </div>
  );
}


function fuelReportHTML(state={}, period="month") {
  const containers = state.fuelContainers || [];
  const total = containers.reduce((s,c)=>s+(+(latestFuelReading(state,c.id)?.gallons||0)),0);
  const periodLabel = period==="month" ? "This Month" : period==="quarter" ? "This Quarter" : period==="year" ? "This Year" : "This FY";
  return `<!DOCTYPE html><html><head><title>Fuel Report</title><style>body{font-family:Arial,sans-serif;padding:22px;color:#111}table{width:100%;border-collapse:collapse}th,td{border:1px solid #ddd;padding:8px;text-align:left}th{background:#f3f4f6}.right{text-align:right}@media print{button{display:none}}</style></head><body>${reportHeaderHTML(state,"Fuel Report")}<p>Total fuel on hand: <b>${Math.round(total).toLocaleString()} gallons</b></p><p>Usage period: <b>${periodLabel}</b></p><table><thead><tr><th>Container</th><th>Fuel</th><th>Capacity</th><th>Latest Reading</th><th>Gallons</th><th>% Full</th><th>Consumed</th><th>Refilled</th><th>Date</th></tr></thead><tbody>${containers.map(c=>{const r=latestFuelReading(state,c.id); const used=fuelConsumedForPeriod(state,c.id,period); const refill=fuelRefilledForPeriod(state,c.id,period); return `<tr><td>${htmlEscape(c.name||"")}</td><td>${htmlEscape(c.fuelType||"")}</td><td>${(+c.capacity||0).toLocaleString()}</td><td>${r?htmlEscape(r.unit==="percentage"?`${fuelPercent(c,r.gallons).toFixed(1)}% (gauge)`:(r.inchesText ?? r.inches ?? "")):""}</td><td>${r?Math.round(r.gallons).toLocaleString():""}</td><td>${r?fuelPercent(c,r.gallons).toFixed(1)+"%":""}</td><td>${Math.round(used).toLocaleString()}</td><td>${Math.round(refill).toLocaleString()}</td><td>${r?htmlEscape(r.date||""):""}</td></tr>`}).join("")}</tbody></table><br><button onclick="window.print()" style="padding:8px 20px;background:#1a1a2e;color:#fff;border:none;border-radius:6px;cursor:pointer">Print / Save PDF</button></body></html>`;
}

function printFuelReportWindow(state={}, period="month") {
  const win = window.open("", "_blank", "width=900,height=700");
  if(!win) return;
  win.document.write(fuelReportHTML(state, period));
  win.document.close();
  win.print();
}

function FuelMetric({ label, value, sub }) {
  return (
    <div style={{ border:`1px solid ${T.border}`, borderRadius:10, padding:12, background:T.card }}>
      <div style={{ fontFamily:T.sans, fontSize:11, color:T.muted, fontWeight:700, textTransform:"uppercase", letterSpacing:.4 }}>{label}</div>
      <div style={{ fontFamily:T.mono, fontSize:22, fontWeight:800, color:T.text, marginTop:4 }}>{value}</div>
      {sub && <div style={{ fontFamily:T.sans, fontSize:12, color:T.muted, marginTop:2 }}>{sub}</div>}
    </div>
  );
}

function FuelTracking({ state, dispatch }) {
  const emptyContainer = {
    name:"",
    fuelType:"Diesel",
    capacity:"",
    maxHeight:"",
    gallonsPerInch:"",
    length:"",
    width:"",
    height:"",
    calibration:[{ inches:"0", gallons:"0" }, { inches:"", gallons:"" }],
  };
  const [modal, setModal] = useState(null);
  const [editing, setEditing] = useState(null);
  const [editingEvent, setEditingEvent] = useState(null);
  const [form, setForm] = useState(emptyContainer);
  const [levelEntry, setLevelEntry] = useState({});
  const [refillForm, setRefillForm] = useState({ containerId:"", mode:"max", unit:"gallons", amount:"", date:today(), notes:"" });
  const [period, setPeriod] = useState("month");
  const [historyContainer, setHistoryContainer] = useState("all");
  const [eventForm, setEventForm] = useState({ id:"", kind:"reading", containerId:"", unit:"inches", inches:"", percentage:"", gallons:"", gallonsAdded:"", date:today(), notes:"" });
  const containers = state.fuelContainers || [];
  const readings = state.fuelReadings || [];

  const openAdd = () => { setEditing(null); setForm({ ...emptyContainer, calibration:(emptyContainer.calibration||[]).map(r=>({...r})) }); setModal("container"); };
  const openEdit = (c) => { setEditing(c.id); setForm({ ...emptyContainer, ...c, calibration:fuelCalibrationRows(c) }); setModal("container"); };
  const saveContainer = () => {
    if(!String(form.name||"").trim()) return alert("Enter a tank/container name.");
    const payload = {
      ...form,
      id: editing || genId("FUEL"),
      name:String(form.name||"").trim(),
      fuelType:String(form.fuelType||"Fuel").trim(),
      capacity:parseNumber(form.capacity,0),
      maxHeight:parseNumber(form.maxHeight,0),
      gallonsPerInch:parseNumber(form.gallonsPerInch,0),
      length:parseNumber(form.length,0),
      width:parseNumber(form.width,0),
      height:parseNumber(form.height,0),
      calibration:fuelCalibrationRows(form),
    };
    dispatch({ type:editing?"UPDATE_FUEL_CONTAINER":"ADD_FUEL_CONTAINER", payload });
    setModal(null);
  };
  const setLevel = (id, key, value) => setLevelEntry(prev=>({ ...prev, [id]:{ date:today(), unit:"inches", inches:"", percentage:"", notes:"", ...(prev[id]||{}), [key]:value } }));
  const readingGallons = (c,row) => row.unit === "percentage" ? parseNumber(c.capacity,0) * parseNumber(row.percentage,0) / 100 : calculateFuelGallons(c,row.inches);
  const readingInput = (c,row) => <div style={{display:"flex",gap:6,alignItems:"center",flexWrap:"wrap"}}><select aria-label="Fuel level unit" style={{...sel,width:112,minWidth:100}} value={row.unit||"inches"} onChange={e=>setLevel(c.id,"unit",e.target.value)}><option value="inches">Inches</option><option value="percentage">Percent (%)</option></select><input style={{...inp,width:112,minWidth:75,flex:"1 1 90px"}} type={row.unit==="percentage"?"number":"text"} min={row.unit==="percentage"?0:undefined} max={row.unit==="percentage"?100:undefined} step={row.unit==="percentage"?"0.1":undefined} placeholder={row.unit==="percentage"?"71":"30 7/8"} value={row.unit==="percentage"?(row.percentage??""):(row.inches??"")} onChange={e=>setLevel(c.id,row.unit==="percentage"?"percentage":"inches",e.target.value)}/></div>;
  const openRefill = (c) => {
    setRefillForm({ containerId:c.id, mode:"max", unit:"gallons", amount:"", date:today(), notes:"" });
    setModal("refill");
  };
  const saveLevel = (c) => {
    const row = levelEntry[c.id] || {};
    const unit = row.unit === "percentage" ? "percentage" : "inches";
    const inchesText = unit === "inches" ? String(row.inches ?? "").trim() : "";
    const inches = unit === "inches" ? parseInches(inchesText, NaN) : null;
    const percentage = parseNumber(row.percentage, NaN);
    if(unit === "inches" && (!Number.isFinite(inches) || inches < 0)) return alert("Enter a valid inch reading.");
    if(unit === "percentage" && (!Number.isFinite(percentage) || percentage < 0 || percentage > 100)) return alert("Enter a percentage from 0 to 100.");
    if(unit === "percentage" && parseNumber(c.capacity,0) <= 0) return alert("Set this container’s maximum capacity in gallons before logging a percentage.");
    const gallons = readingGallons(c,row);
    const previous = latestFuelReading(state, c.id);
    const previousGallons = previous ? parseNumber(previous.gallons, NaN) : NaN;
    if(Number.isFinite(previousGallons) && gallons > previousGallons) {
      const prevPct = fuelPercent(c, previousGallons);
      const nextPct = fuelPercent(c, gallons);
      if(!confirm(`Fuel Level Warning\n\nPrevious level: ${previousGallons.toLocaleString(undefined,{maximumFractionDigits:1})} gal (${prevPct.toFixed(0)}%)\nNew level: ${gallons.toLocaleString(undefined,{maximumFractionDigits:1})} gal (${nextPct.toFixed(0)}%)\n\nThe new fuel level is higher than the previous reading. If the tank was refilled, use the Refill function so the added fuel is recorded.\n\nDo you want to proceed with this level reading anyway?`)) return;
    }
    dispatch({ type:"ADD_FUEL_READING", payload:{ id:genId("FLOG"), kind:"reading", containerId:c.id, date:row.date||today(), unit, inches, inchesText, gallons, percent:fuelPercent(c, gallons), fuelType:c.fuelType, notes:row.notes||"" } });
    setLevelEntry(prev=>({ ...prev, [c.id]:{ date:today(), unit, inches:"", percentage:"", notes:"" } }));
  };
  const saveRefill = () => {
    const c = containers.find(x=>x.id===refillForm.containerId);
    if(!c) return alert("Select a fuel container.");
    const last = latestFuelReading(state, c.id);
    const currentGallons = parseNumber(last?.gallons, 0);
    const capacity = parseNumber(c.capacity, 0);
    let gallonsAdded = 0;
    let postGallons = null;
    let inches = null;
    let inchesText = "";

    if(refillForm.mode === "max") {
      if(capacity <= 0) return alert("Enter a capacity for this container before using Max Refill.");
      gallonsAdded = Math.max(0, capacity - currentGallons);
      postGallons = capacity;
      const maxInches = parseNumber(c.maxHeight, NaN);
      if(Number.isFinite(maxInches) && maxInches > 0) { inches = maxInches; inchesText = String(c.maxHeight); }
    } else if(refillForm.unit === "inches") {
      inchesText = String(refillForm.amount||"").trim();
      inches = parseInches(inchesText, NaN);
      if(!Number.isFinite(inches)) return alert("Enter refill inches. Examples: 30, 30.5, 30 1/2, 30 7/8.");
      postGallons = calculateFuelGallons(c, inches);
      gallonsAdded = Math.max(0, postGallons - currentGallons);
    } else {
      gallonsAdded = parseNumber(refillForm.amount, NaN);
      if(!Number.isFinite(gallonsAdded) || gallonsAdded <= 0) return alert("Enter refill gallons added.");
      postGallons = capacity > 0 ? Math.min(capacity, currentGallons + gallonsAdded) : currentGallons + gallonsAdded;
    }

    if(gallonsAdded <= 0 && refillForm.mode !== "max") return alert("The refill amount must be greater than zero.");
    dispatch({ type:"ADD_FUEL_READING", payload:{ id:genId("FREF"), kind:"refill", containerId:c.id, date:refillForm.date||today(), gallonsAdded, fuelType:c.fuelType, notes:refillForm.notes||"" } });
    if(postGallons !== null) {
      dispatch({ type:"ADD_FUEL_READING", payload:{ id:genId("FLOG"), kind:"reading", containerId:c.id, date:refillForm.date||today(), inches, inchesText, unit:inches===null?"percentage":"inches", gallons:postGallons, percent:fuelPercent(c, postGallons), fuelType:c.fuelType, notes:"Post-refill level" } });
    }
    setModal(null);
    setRefillForm({ containerId:"", mode:"max", unit:"gallons", amount:"", date:today(), notes:"" });
  };
  const openEditEvent = (r) => {
    setEditingEvent(r.id);
    setEventForm({ id:r.id, kind:r.kind||"reading", containerId:r.containerId||"", unit:r.unit==="percentage"?"percentage":"inches", inches:r.inchesText??r.inches??"", percentage:r.percent??"", gallons:r.gallons??"", gallonsAdded:r.gallonsAdded??"", date:r.date||today(), notes:r.notes||"", fuelType:r.fuelType||"" });
    setModal("event");
  };
  const saveEventEdit = () => {
    const c = containers.find(x=>x.id===eventForm.containerId) || {};
    let payload = { ...eventForm, fuelType:c.fuelType || eventForm.fuelType || "Fuel" };
    if((payload.kind||"reading")==="refill") {
      payload.gallonsAdded = parseNumber(payload.gallonsAdded,0);
      delete payload.inches; delete payload.gallons; delete payload.percent;
    } else {
      const isPct = payload.unit === "percentage";
      const inchesText = isPct ? "" : String(payload.inches ?? "").trim();
      const inches = isPct ? null : parseInches(inchesText, NaN);
      const percentage = parseNumber(payload.percentage,NaN);
      if(isPct && (!Number.isFinite(percentage) || percentage < 0 || percentage > 100 || parseNumber(c.capacity,0)<=0)) return alert("Enter a percentage from 0 to 100 and ensure the container has a capacity.");
      if(!isPct && (!Number.isFinite(inches) || inches < 0)) return alert("Enter valid inches.");
      const gallons = isPct ? parseNumber(c.capacity,0)*percentage/100 : calculateFuelGallons(c,inches);
      payload = { ...payload, kind:"reading", unit:isPct?"percentage":"inches", inches, inchesText, gallons, percent:fuelPercent(c,gallons) };
      delete payload.gallonsAdded;
    }
    dispatch({ type:"UPDATE_FUEL_READING", payload });
    setModal(null); setEditingEvent(null);
  };
  const updateCalibrationRow = (idx, key, value) => {
    const rows = [...(form.calibration||[])];
    rows[idx] = { ...(rows[idx]||{}), [key]:value };
    setForm({ ...form, calibration:rows });
  };
  const totalGallons = containers.reduce((sum,c)=>sum+(+(latestFuelReading(state,c.id)?.gallons||0)),0);
  const periodLabel = period==="month" ? "This Month" : period==="quarter" ? "This Quarter" : period==="year" ? "This Year" : "This FY";
  const shownHistory = [...readings].filter(r=>historyContainer==="all" || r.containerId===historyContainer).sort((a,b)=>String(b.date||"").localeCompare(String(a.date||"")) || String(b.id||"").localeCompare(String(a.id||"")));
  const fuelCell = { padding:10, borderBottom:`1px solid ${T.border}`, verticalAlign:"middle" };
  const fuelControlBox = { display:"grid", gap:6, alignItems:"center" };
  const fuelControlRow = { display:"flex", gap:6, alignItems:"center", minHeight:38 };
  const fuelActionRow = { display:"flex", gap:6, alignItems:"center", minHeight:38, flexWrap:"nowrap" };
  const fuelHelp = { fontSize:11, color:T.muted, lineHeight:1.25 };
  const fuelPreview = { fontSize:12, fontWeight:800, minHeight:16, lineHeight:"16px" };

  return <div style={{ display:"grid", gap:16 }}>
    <Card>
      <SectionHeading sub="Track tank level like equipment usage: enter inches or a tank-gauge percentage and the app calculates gallons.">Fuel Tracking</SectionHeading>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:16 }}>
        <Btn onClick={openAdd}>+ Add Fuel Container</Btn>
        <Btn variant="secondary" onClick={()=>printFuelReportWindow(state, period)}>Print / PDF</Btn>
      </div>
      {containers.length === 0 ? <div style={{ padding:16, border:`1px dashed ${T.border}`, borderRadius:12, color:T.muted, background:T.soft }}>No fuel containers added yet. Add a container to start tracking fuel levels.</div> : <div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(190px,1fr))", gap:10 }}>
        {containers.map(c=>{ const r=latestFuelReading(state,c.id); const gallons=+(r?.gallons||0); const cap=+c.capacity||0; const pct=cap?fuelPercent(c,gallons):0; const usedMonth=fuelConsumedForPeriod(state,c.id,"month"); const levelColor = pct >= 75 ? "#16a34a" : pct >= 26 ? "#f97316" : "#dc2626"; return <div key={c.id} style={{ border:`1px solid ${r?levelColor:T.border}`, borderRadius:12, padding:10, background:T.card, boxShadow:"0 4px 12px rgba(0,0,0,.035)" }}>
          <div style={{ fontSize:15, fontWeight:900, marginBottom:8, whiteSpace:"nowrap", overflow:"hidden", textOverflow:"ellipsis" }}>{c.name||"Fuel Container"}</div>
          <div style={{ textAlign:"center", padding:"8px 6px 10px", marginBottom:8, borderRadius:10, background:T.soft }}>
            <div style={{ color:T.muted, fontSize:10, fontWeight:900, textTransform:"uppercase", letterSpacing:.5 }}>Current Level</div>
            <div style={{ color:r?levelColor:T.text, fontSize:28, fontWeight:950, lineHeight:1.05, marginTop:3 }}>{r?`${Math.round(gallons).toLocaleString()} gal`:"—"}</div>
            <div style={{ color:r?levelColor:T.muted, fontSize:13, fontWeight:900, marginTop:3 }}>{r?`${pct.toFixed(1)}% Full`:"No reading"}</div>
          </div>
          <div style={{ display:"grid", gridTemplateColumns:"1fr 1fr", gap:7, fontSize:12 }}>
            <div><div style={{ color:T.muted, fontSize:10, fontWeight:800, textTransform:"uppercase" }}>Latest Reading</div><b>{r?(r.unit==="percentage"?`${fuelPercent(c,r.gallons).toFixed(1)}%`:(r.inchesText ?? r.inches ?? "—")):"—"}</b></div>
            <div><div style={{ color:T.muted, fontSize:10, fontWeight:800, textTransform:"uppercase" }}>Used This Month</div><b>{Math.round(usedMonth).toLocaleString()} gal</b></div>
          </div>
        </div>})}
      </div>}
    </Card>

    <Card>
      <SectionHeading sub="Each container has its own usage summary. Refills are logged separately and do not count against consumed fuel.">Container Fuel Usage</SectionHeading>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center", marginBottom:10 }}>
        <span style={{ fontWeight:800 }}>View:</span>
        <select style={{ ...sel, width:180 }} value={period} onChange={e=>setPeriod(e.target.value)}>
          <option value="month">This Month</option>
          <option value="quarter">This Quarter</option>
          <option value="year">This Year</option>
          <option value="fy">This FY</option>
        </select>
        <Btn variant="secondary" onClick={openAdd}>+ Add More Containers</Btn>
      </div>
      <div className="mf-fuel-mobile-list">{containers.map(c=>{ const last=latestFuelReading(state,c.id); const pct=fuelPercent(c,last?.gallons||0); const le=levelEntry[c.id]||{date:today(),unit:"inches",inches:"",percentage:"",notes:""}; const hasInput=le.unit==="percentage"?le.percentage!=="":le.inches!==""; const preview=hasInput?readingGallons(c,le):null; return <Card key={c.id} style={{padding:12,marginBottom:10}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:8}}><div><b>{c.name}</b><div style={{fontSize:11,color:T.muted}}>{c.fuelType}</div></div><div style={{textAlign:"right",fontWeight:800}}>{last?`${Math.round(last.gallons).toLocaleString()} gal`:"—"}<div style={{fontSize:11,color:T.muted}}>{last?`${pct.toFixed(1)}% full`:"No reading"}</div></div></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,minmax(0,1fr))",gap:8,marginTop:10,fontSize:12}}><div>Last Reading<br/><b>{last?(last.unit==="percentage"?`${fuelPercent(c,last.gallons).toFixed(1)}%`:`${last.inchesText ?? last.inches ?? "—"} in`):"—"}</b></div><div>Consumed<br/><b>{Math.round(fuelConsumedForPeriod(state,c.id,period)).toLocaleString()} gal</b></div><div>Refilled<br/><b>{Math.round(fuelRefilledForPeriod(state,c.id,period)).toLocaleString()} gal</b></div></div>
        <div style={{marginTop:10}}><div style={{fontSize:11,fontWeight:800,marginBottom:4}}>Enter tank level</div><div style={{display:"grid",gridTemplateColumns:"minmax(0,1fr) auto",gap:8}}>{readingInput(c,le)}<Btn small onClick={()=>saveLevel(c)}>Log</Btn></div>{preview!==null&&<div style={{fontSize:11,color:T.muted,marginTop:4}}>≈ {Math.round(preview).toLocaleString()} gal</div>}<input style={{...inp,width:"100%",marginTop:6}} type="date" value={le.date||today()} onChange={e=>setLevel(c.id,"date",e.target.value)}/></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(3,1fr)",gap:6,marginTop:10}}><Btn small variant="secondary" onClick={()=>openRefill(c)}>Refill</Btn><Btn small variant="secondary" onClick={()=>openEdit(c)}>Edit</Btn><Btn small variant="danger" onClick={()=>confirm("Delete this fuel container and its history?")&&dispatch({type:"DELETE_FUEL_CONTAINER",payload:c.id})}>Delete</Btn></div>
      </Card>})}</div>
      <div className="mobile-x-scroll mf-fuel-desktop-table"><table style={{ borderCollapse:"collapse", width:"100%" }}><thead><tr>{["Container","Fuel","Latest Level","Gallons","Consumed","Refilled","Enter Level","Actions"].map(h=><th key={h} style={{ textAlign:"left", padding:10, borderBottom:`1px solid ${T.border}`, fontSize:12, color:T.muted }}>{h}</th>)}</tr></thead><tbody>
        {containers.map(c=>{ const last=latestFuelReading(state,c.id); const pct=fuelPercent(c,last?.gallons||0); const le=levelEntry[c.id] || { date:today(), unit:"inches", inches:"", percentage:"", notes:"" }; const hasInput=le.unit==="percentage"?le.percentage!=="":le.inches!==""; const preview=hasInput?readingGallons(c,le):null; return <tr key={c.id}>
          <td style={{ ...fuelCell, fontWeight:800 }}>{c.name}</td>
          <td style={fuelCell}>{c.fuelType}</td>
          <td style={fuelCell}>{last?`${last.unit==="percentage"?"Gauge":`${last.inchesText ?? last.inches} in`} / ${pct.toFixed(1)}%`:"—"}</td>
          <td style={fuelCell}>{last?Math.round(last.gallons).toLocaleString():"—"}</td>
          <td style={{ ...fuelCell, fontWeight:800 }}><div>{Math.round(fuelConsumedForPeriod(state,c.id,period)).toLocaleString()} gal</div><div style={{ color:T.muted, fontWeight:600, fontSize:11, marginTop:2 }}>{periodLabel}</div></td>
          <td style={fuelCell}>{Math.round(fuelRefilledForPeriod(state,c.id,period)).toLocaleString()} gal</td>
          <td style={{ ...fuelCell, minWidth:240 }}><div style={fuelControlBox}><div style={fuelControlRow}>{readingInput(c,le)}<Btn small onClick={()=>saveLevel(c)}>Log</Btn></div><div style={fuelPreview}>{preview!==null ? `${Math.round(preview).toLocaleString()} gal` : ""}</div><div style={fuelHelp}>{le.unit==="percentage"?"0–100% of maximum tank capacity":"Examples: 30, 30.5, 30 1/2, 30 7/8"}</div><input style={{ ...inp, width:138, minWidth:138, height:36 }} type="date" value={le.date||today()} onChange={e=>setLevel(c.id,"date",e.target.value)} /></div></td>
          <td style={{ ...fuelCell, minWidth:215 }}><div style={fuelActionRow}><Btn small variant="secondary" onClick={()=>openRefill(c)}>Refill</Btn><Btn small variant="secondary" onClick={()=>openEdit(c)}>Edit</Btn><Btn small variant="danger" onClick={()=>confirm("Delete this fuel container and its history?")&&dispatch({type:"DELETE_FUEL_CONTAINER",payload:c.id})}>Delete</Btn></div></td>
        </tr> })}
        {!containers.length && <tr><td colSpan="9" style={{ padding:24, textAlign:"center", color:T.muted }}>No fuel containers yet. Add a tank/container and enter its inch-to-gallon chart.</td></tr>}
      </tbody></table></div>
    </Card>

    <Card>
      <SectionHeading sub="Historical fuel data for level readings and refill records. Use Edit to correct mistakes.">Fuel History</SectionHeading>
      <div style={{ display:"flex", gap:8, flexWrap:"wrap", marginBottom:10 }}><select style={{ ...sel, maxWidth:280 }} value={historyContainer} onChange={e=>setHistoryContainer(e.target.value)}><option value="all">All containers</option>{containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></div>
      <div className="mf-fuel-history-mobile">{shownHistory.map(r=>{ const c=containers.find(x=>x.id===r.containerId)||{}; const isRefill=(r.kind||"reading")==="refill"; return <Card key={r.id} style={{padding:12,marginBottom:10}}>
        <div style={{display:"flex",justifyContent:"space-between",gap:10,alignItems:"flex-start"}}><div><b>{c.name||"Deleted container"}</b><div style={{fontSize:11,color:T.muted}}>{r.date} · {isRefill?"Refill":"Level"} · {r.fuelType||c.fuelType||"Fuel"}</div></div><Badge label={isRefill?"Refill":"Level"}/></div>
        <div style={{display:"grid",gridTemplateColumns:"repeat(2,minmax(0,1fr))",gap:8,marginTop:10,fontSize:12}}>
          <div><span style={{color:T.muted}}>Inches</span><br/><b>{isRefill?"—":(r.unit==="percentage"?"Gauge %":(r.inchesText ?? r.inches ?? "—"))}</b></div>
          <div><span style={{color:T.muted}}>Gallons</span><br/><b>{isRefill?"—":Math.round(+r.gallons||0).toLocaleString()}</b></div>
          <div><span style={{color:T.muted}}>Refill Added</span><br/><b>{isRefill?`${Math.round(+r.gallonsAdded||0).toLocaleString()} gal`:"—"}</b></div>
          <div><span style={{color:T.muted}}>% Full</span><br/><b>{isRefill?"—":(+r.percent||fuelPercent(c,r.gallons)).toFixed(1)+"%"}</b></div>
        </div>
        {r.notes&&<div style={{fontSize:12,marginTop:10,overflowWrap:"anywhere"}}><span style={{color:T.muted}}>Notes:</span> {r.notes}</div>}
        <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:8,marginTop:10}}><Btn small variant="secondary" onClick={()=>openEditEvent(r)}>Edit</Btn><Btn small variant="danger" onClick={()=>dispatch({type:"DELETE_FUEL_READING",payload:r.id})}>Delete</Btn></div>
      </Card>})}{!shownHistory.length&&<div style={{padding:24,textAlign:"center",color:T.muted}}>No fuel history yet.</div>}</div>
      <div className="mobile-x-scroll mf-fuel-history-desktop"><table style={{ borderCollapse:"collapse", width:"100%" }}><thead><tr>{["Date","Container","Type","Fuel","Inches","Gallons","Refill Added","% Full","Notes","Actions"].map(h=><th key={h} style={{ textAlign:"left", padding:10, borderBottom:`1px solid ${T.border}`, fontSize:12, color:T.muted }}>{h}</th>)}</tr></thead><tbody>
        {shownHistory.map(r=>{ const c=containers.find(x=>x.id===r.containerId)||{}; const isRefill=(r.kind||"reading")==="refill"; return <tr key={r.id}><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.date}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, fontWeight:700 }}>{c.name||"Deleted container"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{isRefill?"Refill":"Level"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.fuelType||c.fuelType}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{isRefill?"—":(r.unit==="percentage"?"Gauge %":(r.inchesText ?? r.inches))}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{isRefill?"—":Math.round(+r.gallons||0).toLocaleString()}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{isRefill?Math.round(+r.gallonsAdded||0).toLocaleString():"—"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{isRefill?"—":(+r.percent||fuelPercent(c,r.gallons)).toFixed(1)+"%"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r.notes}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, display:"flex", gap:6 }}><Btn small variant="secondary" onClick={()=>openEditEvent(r)}>Edit</Btn><Btn small variant="danger" onClick={()=>dispatch({type:"DELETE_FUEL_READING",payload:r.id})}>Delete</Btn></td></tr> })}
        {!shownHistory.length && <tr><td colSpan="10" style={{ padding:24, textAlign:"center", color:T.muted }}>No fuel history yet.</td></tr>}
      </tbody></table></div>
    </Card>

    {modal==="refill" && (()=>{ const c=containers.find(x=>x.id===refillForm.containerId)||{}; const last=latestFuelReading(state,c.id); const current=parseNumber(last?.gallons,0); const cap=parseNumber(c.capacity,0); const customByInches=refillForm.mode==="custom" && refillForm.unit==="inches"; const postByInches=customByInches && String(refillForm.amount||"").trim()?calculateFuelGallons(c, refillForm.amount):null; const maxAdd=cap>0?Math.max(0,cap-current):0; const preview=refillForm.mode==="max"?maxAdd:(customByInches?Math.max(0,(postByInches||0)-current):parseNumber(refillForm.amount,0)); return <Modal title={`Refill ${c.name||"Fuel Container"}`} onClose={()=>setModal(null)}>
      <div style={{ display:"grid", gap:10 }}>
        <div style={{ padding:10, border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt }}><b>Current:</b> {Math.round(current).toLocaleString()} gal {cap?`/ ${cap.toLocaleString()} gal capacity`:""}</div>
        <Field label="Refill Type"><select style={sel} value={refillForm.mode} onChange={e=>setRefillForm({...refillForm,mode:e.target.value})}><option value="max">Max Refill</option><option value="custom">Custom Refill</option></select></Field>
        {refillForm.mode==="custom" && <Field label="Custom Refill Entry"><div style={{ display:"grid", gridTemplateColumns:"130px 1fr", gap:8 }}><select style={sel} value={refillForm.unit} onChange={e=>setRefillForm({...refillForm,unit:e.target.value,amount:""})}><option value="gallons">Gallons Added</option><option value="inches">Final Inches</option></select><input style={inp} type="text" placeholder={refillForm.unit==="inches"?"30 7/8":"250"} value={refillForm.amount} onChange={e=>setRefillForm({...refillForm,amount:e.target.value})} /></div>{refillForm.unit==="inches" && <div style={{ fontSize:11, color:T.muted, marginTop:3 }}>Enter the tank level after refill. Examples: 30, 30.5, 30 1/2, 30 7/8.</div>}</Field>}
        <Field label="Date"><input style={inp} type="date" value={refillForm.date||today()} onChange={e=>setRefillForm({...refillForm,date:e.target.value})} /></Field>
        <Field label="Notes"><input style={inp} value={refillForm.notes||""} onChange={e=>setRefillForm({...refillForm,notes:e.target.value})} placeholder="Delivery ticket, vendor, notes" /></Field>
        <div style={{ padding:10, border:`1px solid ${T.border}`, borderRadius:8, background:T.card, fontWeight:800 }}>Refill to log: {Math.round(preview||0).toLocaleString()} gal{customByInches && postByInches!==null ? ` (final level ${Math.round(postByInches).toLocaleString()} gal)` : ""}</div>
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:14 }}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={saveRefill}>Save Refill</Btn></div>
    </Modal>; })()}

    {modal==="event" && <Modal title="Edit Fuel History" onClose={()=>setModal(null)}>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(2,minmax(0,1fr))", gap:10 }}>
        <Field label="Container"><select style={sel} value={eventForm.containerId} onChange={e=>setEventForm({...eventForm,containerId:e.target.value})}>{containers.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        <Field label="Date"><input style={inp} type="date" value={eventForm.date} onChange={e=>setEventForm({...eventForm,date:e.target.value})} /></Field>
        {(eventForm.kind||"reading")==="refill" ? <Field label="Refill Gallons Added"><input style={inp} type="number" step="0.1" value={eventForm.gallonsAdded} onChange={e=>setEventForm({...eventForm,gallonsAdded:e.target.value})} /></Field> : <Field label="Tank Level"><select style={{...sel,marginBottom:6}} value={eventForm.unit||"inches"} onChange={e=>setEventForm({...eventForm,unit:e.target.value})}><option value="inches">Inches</option><option value="percentage">Percent (%)</option></select><input style={inp} type={eventForm.unit==="percentage"?"number":"text"} min={eventForm.unit==="percentage"?0:undefined} max={eventForm.unit==="percentage"?100:undefined} step={eventForm.unit==="percentage"?"0.1":undefined} placeholder={eventForm.unit==="percentage"?"71":"30 7/8"} value={eventForm.unit==="percentage"?eventForm.percentage:eventForm.inches} onChange={e=>setEventForm({...eventForm,[eventForm.unit==="percentage"?"percentage":"inches"]:e.target.value})}/></Field>}
        <Field label="Notes"><input style={inp} value={eventForm.notes} onChange={e=>setEventForm({...eventForm,notes:e.target.value})} /></Field>
      </div>
      {(eventForm.kind||"reading")==="reading" && eventForm.containerId && (eventForm.unit==="percentage"?eventForm.percentage!=="":eventForm.inches!=="") && (()=>{ const c=containers.find(x=>x.id===eventForm.containerId); const gal=readingGallons(c,eventForm); return <div style={{ marginTop:8, padding:10, border:`1px solid ${T.border}`, borderRadius:8, background:T.grayLt, fontWeight:800 }}>Calculated: {Math.round(gal).toLocaleString()} gallons</div>; })()}
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:14 }}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={saveEventEdit}>Save Edit</Btn></div>
    </Modal>}

    {modal==="container" && <Modal title={editing?"Edit Fuel Container":"Add Fuel Container"} onClose={()=>setModal(null)}>
      <div style={{ display:"grid", gridTemplateColumns:"repeat(2,minmax(0,1fr))", gap:10 }}>
        <Field label="Container Name"><input style={inp} value={form.name} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Diesel tank" /></Field>
        <Field label="Fuel Type"><input style={inp} value={form.fuelType} onChange={e=>setForm({...form,fuelType:e.target.value})} placeholder="Diesel, Gasoline, DEF" /></Field>
        <Field label="Capacity Gallons"><input style={inp} type="number" value={form.capacity} onChange={e=>setForm({...form,capacity:e.target.value})} /></Field>
        <Field label="Max Fuel Height Inches"><input style={inp} type="number" step="0.01" value={form.maxHeight} onChange={e=>setForm({...form,maxHeight:e.target.value})} /></Field>
        <Field label="Gallons Per Inch"><input style={inp} type="number" step="0.01" value={form.gallonsPerInch} onChange={e=>setForm({...form,gallonsPerInch:e.target.value})} /></Field>
        <Field label="Dimensions L x W x H"><div style={{ display:"grid", gridTemplateColumns:"repeat(3,1fr)", gap:6 }}><input style={inp} type="number" placeholder="L" value={form.length} onChange={e=>setForm({...form,length:e.target.value})}/><input style={inp} type="number" placeholder="W" value={form.width} onChange={e=>setForm({...form,width:e.target.value})}/><input style={inp} type="number" placeholder="H" value={form.height} onChange={e=>setForm({...form,height:e.target.value})}/></div></Field>
      </div>
      <div style={{ marginTop:8, padding:12, background:T.grayLt, border:`1px solid ${T.border}`, borderRadius:8 }}>
        <div style={{ display:"flex", justifyContent:"space-between", alignItems:"center", marginBottom:8 }}><b>Inches-to-Gallons Chart</b><div style={{ display:"flex", gap:6 }}><Btn small variant="secondary" onClick={()=>setForm({...form,calibration:CONVAULT_2000_CALIBRATION.map(r=>({...r}))})}>Use ConVault 2000 Chart</Btn><Btn small variant="secondary" onClick={()=>setForm({...form,calibration:[...(form.calibration||[]),{inches:"",gallons:""}]})}>+ Row</Btn></div></div>
        <div style={{ maxHeight:220, overflow:"auto" }}><table style={{ width:"100%", borderCollapse:"collapse" }}><thead><tr><th style={{ textAlign:"left", padding:6 }}>Inches</th><th style={{ textAlign:"left", padding:6 }}>Gallons</th><th></th></tr></thead><tbody>{(form.calibration||[]).map((r,i)=><tr key={i}><td style={{ padding:4 }}><input style={inp} type="text" placeholder="30 7/8" value={r.inches} onChange={e=>updateCalibrationRow(i,"inches",e.target.value)} /></td><td style={{ padding:4 }}><input style={inp} type="number" step="1" value={r.gallons} onChange={e=>updateCalibrationRow(i,"gallons",e.target.value)} /></td><td style={{ padding:4 }}><Btn small variant="ghost" onClick={()=>setForm({...form,calibration:(form.calibration||[]).filter((_,x)=>x!==i)})}>×</Btn></td></tr>)}</tbody></table></div>
        <div style={{ fontSize:12, color:T.muted, marginTop:8 }}>Tip: For non-standard tanks, add several known inch/gallon points from the manufacturer chart. The app interpolates between points. Use the template button only when that exact manufacturer chart applies to your tank.</div>
      </div>
      <div style={{ display:"flex", justifyContent:"flex-end", gap:8, marginTop:14 }}><Btn variant="secondary" onClick={()=>setModal(null)}>Cancel</Btn><Btn onClick={saveContainer}>Save Container</Btn></div>
    </Modal>}
  </div>;
}


function ReportFuel({ state }) {
  const [period, setPeriod] = useState("month");
  const containers = state.fuelContainers || [];
  const readings = state.fuelReadings || [];
  const total = containers.reduce((s,c)=>s+(+(latestFuelReading(state,c.id)?.gallons||0)),0);
  const periodLabel = period==="month" ? "This Month" : period==="quarter" ? "This Quarter" : period==="year" ? "This Year" : "This FY";
  const printReport = () => printFuelReportWindow(state, period);
  return <div style={{ display:"grid", gap:16 }}>
    <Card><SectionHeading sub="Fuel levels and historical usage by container." action={<Btn onClick={printReport}>Print Fuel Report</Btn>}>Fuel Report</SectionHeading><div style={{ display:"flex", gap:8, flexWrap:"wrap", alignItems:"center", marginBottom:12 }}><span style={{ fontWeight:800 }}>Usage Period:</span><select style={{ ...sel, width:180 }} value={period} onChange={e=>setPeriod(e.target.value)}><option value="month">This Month</option><option value="quarter">This Quarter</option><option value="year">This Year</option><option value="fy">This FY</option></select></div><div style={{ display:"grid", gridTemplateColumns:"repeat(auto-fit,minmax(160px,1fr))", gap:10 }}><FuelMetric label="Containers" value={containers.length}/><FuelMetric label="Total Fuel" value={`${Math.round(total).toLocaleString()} gal`}/><FuelMetric label="History Records" value={readings.length}/></div></Card>
    <Card><div className="mobile-x-scroll"><table style={{ borderCollapse:"collapse", width:"100%" }}><thead><tr>{["Container","Fuel","Capacity","Latest Reading","Gallons","% Full","Consumed","Refilled","Last Reading"].map(h=><th key={h} style={{ textAlign:"left", padding:10, borderBottom:`1px solid ${T.border}`, color:T.muted }}>{h}</th>)}</tr></thead><tbody>{containers.map(c=>{const r=latestFuelReading(state,c.id);return <tr key={c.id}><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, fontWeight:700 }}>{c.name}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{c.fuelType}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{(+c.capacity||0).toLocaleString()} gal</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r?(r.unit==="percentage"?`${fuelPercent(c,r.gallons).toFixed(1)}% (gauge)`:(r.inchesText ?? r.inches ?? "—")):"—"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r?Math.round(r.gallons).toLocaleString():"—"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r?fuelPercent(c,r.gallons).toFixed(1)+"%":"—"}</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}`, fontWeight:800 }}>{Math.round(fuelConsumedForPeriod(state,c.id,period)).toLocaleString()} gal</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{Math.round(fuelRefilledForPeriod(state,c.id,period)).toLocaleString()} gal</td><td style={{ padding:10, borderBottom:`1px solid ${T.border}` }}>{r?r.date:"—"}</td></tr>})}{!containers.length&&<tr><td colSpan="9" style={{ padding:24, textAlign:"center", color:T.muted }}>No fuel containers to report.</td></tr>}</tbody></table></div></Card>
  </div>;
}


/* PERFORMANCE & ACTIVITY --------------------------------------------------- */
const recoveryPageId=Date.now()+"-"+Math.random().toString(36).slice(2);
let recoveryDatabase;
function recoveryStore(){
  if(!recoveryDatabase) recoveryDatabase=new Promise((resolve,reject)=>{
    const request=indexedDB.open("MaintForgeLocalRecovery",1);
    request.onupgradeneeded=()=>request.result.createObjectStore("pending");
    request.onerror=()=>reject(request.error);
    request.onsuccess=()=>resolve(request.result);
  });
  return recoveryDatabase;
}
async function recoveryWrite(key,revision,state){
  const db=await recoveryStore();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("pending","readwrite"),store=tx.objectStore("pending");
    tx.oncomplete=()=>resolve();
    tx.onabort=()=>reject(tx.error);
    if(state) store.put({revision,savedAt:new Date().toISOString(),state},key);
    else {
      const get=store.get(key);
      get.onsuccess=()=>{if(get.result?.revision===revision)store.delete(key)};
    }
  });
}
async function recoveryList(scope){
  const db=await recoveryStore();
  return new Promise((resolve,reject)=>{
    const items=[],tx=db.transaction("pending"),request=tx.objectStore("pending").openCursor(IDBKeyRange.bound(scope,scope+"\uffff"));
    request.onsuccess=()=>{const c=request.result;if(c){if(c.key!==scope+recoveryPageId)items.push({...c.value,key:c.key});c.continue()}};
    tx.oncomplete=()=>resolve(items);
    tx.onabort=()=>reject(tx.error);
  });
}
function RecoveryNotice({scope}){
  const [items,setItems]=useState([]);
  useEffect(()=>{let live=true;recoveryList(scope).then(rows=>{if(live)setItems(rows)}).catch(()=>{});return ()=>{live=false}},[scope]);
  return items.map(item=><div role="alert" key={item.key} style={{padding:12,background:T.amberLt,marginBottom:10}}>
    Unconfirmed save from {new Date(item.savedAt).toLocaleString()}. Another tab may still be saving. Compare the backup before restoring.
    <Btn small onClick={()=>{
      const a=document.createElement("a");a.href=URL.createObjectURL(new Blob([JSON.stringify(item.state)],{type:"application/json"}));a.download="MaintForge-recovery-"+item.savedAt.replace(/:/g,"-")+".json";a.click();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
    }}>Download backup</Btn>
    <Btn small variant="secondary" onClick={async()=>{
      if(!confirm("Remove this local recovery copy? This cannot be undone."))return;
      try{await recoveryWrite(item.key,item.revision);setItems(rows=>rows.filter(r=>r.key!==item.key))}catch{alert("Could not remove the local copy.")}
    }}>Remove copy</Btn>
  </div>);
}

function PerformanceActivity({ state, compact=false, onExpand }) {
  const now = new Date();
  const currentFY = now.getMonth() >= 9 ? now.getFullYear()+1 : now.getFullYear();
  const [periodMode,setPeriodMode] = useState("fy");
  const [fy,setFy] = useState(currentFY);
  const [month,setMonth] = useState(`${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,"0")}`);
  const fiscalQuarter = Math.floor(((now.getMonth()+3)%12)/3)+1;
  const [quarter,setQuarter] = useState(fiscalQuarter);
  const [customStart,setCustomStart] = useState(`${now.getFullYear()}-01-01`);
  const [customEnd,setCustomEnd] = useState(`${now.getFullYear()}-12-31`);
  const [facility,setFacility] = useState("all");
  const includeLabor = spendingIncludesLabor(state.settings);

  const [anchor,setAnchor]=useState(localPMDate);
  const shift=(day,n)=>{const d=new Date(day+"T12:00:00");d.setDate(d.getDate()+n);return [d.getFullYear(),String(d.getMonth()+1).padStart(2,"0"),String(d.getDate()).padStart(2,"0")].join("-")};
  const monday=shift(anchor,-((new Date(anchor+"T12:00:00").getDay()+6)%7));
  const bounds = (()=>{
    if(periodMode==="week"||periodMode==="day"){
      const first=periodMode==="week"?monday:anchor;
      return [new Date(first+"T00:00:00"),new Date(shift(first,periodMode==="week"?7:1)+"T00:00:00")];
    }
    if(periodMode==="month") {
      const [y,m]=month.split("-").map(Number); return [new Date(y,m-1,1),new Date(y,m,1)];
    }
    if(periodMode==="quarter") {
      const startMonth=[9,0,3,6][Math.max(0,Math.min(3,quarter-1))];
      const startYear=quarter===1?fy-1:fy;
      return [new Date(startYear,startMonth,1),new Date(startYear,startMonth+3,1)];
    }
    if(periodMode==="lifetime") return [new Date(1970,0,1),new Date(9999,0,1)];
    if(periodMode==="year") return [new Date(fy,0,1),new Date(fy+1,0,1)];
    if(periodMode==="custom") return [new Date(customStart+"T00:00:00"),new Date(new Date(customEnd+"T00:00:00").getTime()+86400000)];
    return [new Date(fy-1,9,1),new Date(fy,9,1)];
  })();
  const [start,end]=bounds;
  const inRange=(v)=>{ if(!v)return false; const d=new Date(String(v).length<=10?`${v}T12:00:00`:v); return !Number.isNaN(d.getTime())&&d>=start&&d<end; };
  const eqById=Object.fromEntries((state.equipment||[]).map(e=>[e.id,e]));
  const locationIdForWO=(w)=>w.locationId||w.facilityId||eqById[w.equipment]?.locationId||eqById[w.equipment]?.facilityId||"";
  const matchesFacility=(w)=>facility==="all"||locationIdForWO(w)===facility;
  const completed=(state.workOrders||[]).filter(w=>String(w.status||"").toLowerCase()==="completed"&&inRange(w.completed||w.completedDate||w.closedDate||w.created)&&matchesFacility(w));
  const normType=(w)=>String(w.woType||w.type||"").toLowerCase();
  const repairs=completed.filter(w=>normType(w).includes("repair"));
  const services=completed.filter(w=>normType(w).includes("service")||normType(w).includes("prevent"));
  const inspections=completed.filter(w=>normType(w).includes("inspect"));
  const laborHours=completed.reduce((n,w)=>n+(+w.laborHours||0),0);
  const maintenanceSpend=completed.reduce((n,w)=>n+woSpendingTotal(w,includeLabor),0);
  const partLines=completed.flatMap(w=>(w.partsUsed||[]).map(p=>({w,p})));
  const partsConsumed=partLines.reduce((n,x)=>n+(+x.p.qty||0),0);
  const partsConsumedValue=partLines.reduce((n,x)=>n+lineItemTotal(x.p),0);
  // Purchase lines in completed WOs are not a complete procurement ledger.
  const purchaseLines=partLines.filter(x=>(+x.p.receivedQty||0)>0);
  const purchases=purchaseLines.length;
  const purchaseQty=purchaseLines.reduce((n,x)=>n+(+x.p.receivedQty||0),0);
  const purchaseSpend=purchaseLines.reduce((n,x)=>n+((+x.p.receivedQty||0)*(+x.p.unitCost||+x.p.cost||0)),0);
  const label=periodMode==="week"?monday+" – "+shift(monday,6):periodMode==="day"?anchor:periodMode==="month"?new Date(month+"-01T12:00:00").toLocaleDateString(undefined,{month:"long",year:"numeric"}):periodMode==="quarter"?`FY ${fy} · Q${quarter}`:periodMode==="custom"?`${customStart} – ${customEnd}`:periodMode==="lifetime"?"Lifetime":periodMode==="year"?`Calendar Year ${fy}`:`Fiscal Year ${fy}`;
  const locName=(id)=>state.locations?.find(l=>l.id===id)?.name||"All Facilities";
  const facilityLabel=facility==="all"?"All Facilities":locName(facility);
  const cards=[
    ["Repairs Completed",repairs.length,"🔧"],["Services / PM",services.length,"🛢️"],["Inspections",inspections.length,"📋"],["Total WOs",completed.length,"✓"],
    ["Labor Hours",laborHours.toFixed(1),"⏱"],["Parts Consumed",partsConsumed.toLocaleString(),"📦"],["Maintenance Spending",moneyFmt(maintenanceSpend),"💵"]
  ];
  const printReport=()=>{
    const win=window.open("","_blank","width=1000,height=760"); if(!win)return;
    const row=(a,b)=>`<tr><td>${a}</td><td style="text-align:right;font-weight:700">${b}</td></tr>`;
    win.document.write(`<!doctype html><html><head><title>Performance & Activity Report</title><style>body{font-family:Arial,sans-serif;padding:28px;color:#111}*{box-sizing:border-box}.head{border:2px solid #000;background:#dbeafe;padding:14px 16px}h1{margin:0;font-size:22px}.meta{margin-top:6px;font-size:12px}table{width:100%;border-collapse:collapse;margin-top:16px}th,td{border:1px solid #000;padding:8px 10px;font-size:12px}th{background:#dbeafe;text-align:left}.note{font-size:10px;margin-top:12px;color:#333}@media print{button{display:none}}</style></head><body><div class="head"><h1>MaintForge — Maintenance Performance & Activity Report</h1><div class="meta">${htmlEscape(label)} · ${htmlEscape(facilityLabel)}</div></div><table><tr><th>Activity</th><th style="text-align:right">Period Total</th></tr>${row("Repairs Completed",repairs.length)}${row("Services / Preventative Maintenance",services.length)}${row("Inspections Completed",inspections.length)}${row("Total Work Orders Completed",completed.length)}${row("Labor Hours",laborHours.toFixed(1)+" hrs")}${row("Parts Consumed",partsConsumed.toLocaleString())}${row("Parts Consumed Value",moneyFmt(partsConsumedValue))}${row("Maintenance Spending",moneyFmt(maintenanceSpend))}</table><div class="note">Maintenance Spending follows MaintForge Work Order spending settings. Purchase spending is shown separately and is not added again to Maintenance Spending, avoiding double-counting parts that were purchased and later consumed.</div><button onclick="window.print()" style="margin-top:18px;padding:9px 16px">Print / Save PDF</button></body></html>`); win.document.close();
  };
  const topEq=Object.entries(completed.reduce((a,w)=>{const id=w.equipment||"Unknown";a[id]=(a[id]||0)+1;return a;},{})).sort((a,b)=>b[1]-a[1]).slice(0,8);
  return <div>
    <div style={{display:"flex",justifyContent:"space-between",gap:12,alignItems:"flex-start",flexWrap:"wrap",marginBottom:16}}><div><div style={{fontSize:20,fontWeight:800}}>Performance & Activity</div><div style={{fontSize:12,color:T.muted,marginTop:4}}>Evaluation-ready maintenance workload and spending for {facilityLabel}.</div></div><Btn onClick={printReport}>Print / PDF</Btn></div>
    {compact&&<Btn small variant="secondary" onClick={onExpand}>Full performance report</Btn>}
    <Card style={{padding:14,marginBottom:16}}><div style={{display:"flex",gap:10,flexWrap:"wrap",alignItems:"end"}}>
      <label style={{fontSize:11,fontWeight:700}}>PERIOD<select style={{...sel,display:"block",marginTop:4,minWidth:150}} value={periodMode} onChange={e=>setPeriodMode(e.target.value)}><option value="week">Week</option><option value="day">Day</option><option value="month">Month</option><option value="quarter">Quarter</option><option value="fy">Fiscal Year</option><option value="year">Calendar Year</option><option value="lifetime">Lifetime</option><option value="custom">Custom</option></select></label>
      {["week","day"].includes(periodMode)&&<>
        <Btn small variant="secondary" onClick={()=>setAnchor(shift(anchor,periodMode==="week"?-7:-1))}>← Previous</Btn>
        <input aria-label="Selected date" style={{...inp,width:155}} type="date" value={anchor} onChange={e=>e.target.value&&setAnchor(e.target.value)}/>
        <Btn small variant="secondary" onClick={()=>setAnchor(shift(anchor,periodMode==="week"?7:1))}>Next →</Btn>
        <Btn small onClick={()=>setAnchor(localPMDate())}>{periodMode==="week"?"Current week":"Today"}</Btn>
        {periodMode==="week"&&<Btn small variant="secondary" onClick={()=>setAnchor(shift(localPMDate(),-7))}>Previous week</Btn>}
      </>}
      {periodMode==="month"&&<label style={{fontSize:11,fontWeight:700}}>MONTH<input style={{...inp,display:"block",marginTop:4}} type="month" value={month} onChange={e=>setMonth(e.target.value)}/></label>}
      {(periodMode==="fy"||periodMode==="quarter"||periodMode==="year")&&<label style={{fontSize:11,fontWeight:700}}>{periodMode==="year"?"CALENDAR YEAR":"FISCAL YEAR"}<input style={{...inp,display:"block",marginTop:4,width:110}} type="number" value={fy} onChange={e=>setFy(+e.target.value||currentFY)}/></label>}
      {periodMode==="quarter"&&<label style={{fontSize:11,fontWeight:700}}>QUARTER<select style={{...sel,display:"block",marginTop:4}} value={quarter} onChange={e=>setQuarter(+e.target.value)}>{[1,2,3,4].map(q=><option key={q} value={q}>Q{q}</option>)}</select></label>}
      {periodMode==="custom"&&<><label style={{fontSize:11,fontWeight:700}}>FROM<input style={{...inp,display:"block",marginTop:4}} type="date" value={customStart} onChange={e=>setCustomStart(e.target.value)}/></label><label style={{fontSize:11,fontWeight:700}}>TO<input style={{...inp,display:"block",marginTop:4}} type="date" value={customEnd} onChange={e=>setCustomEnd(e.target.value)}/></label></>}
      <label style={{fontSize:11,fontWeight:700}}>FACILITY<select style={{...sel,display:"block",marginTop:4,minWidth:190}} value={facility} onChange={e=>setFacility(e.target.value)}><option value="all">All Facilities</option>{(state.locations||[]).map(l=><option key={l.id} value={l.id}>{l.name||l.id}</option>)}</select></label>
    </div><div style={{fontSize:12,color:T.subtext,marginTop:10,fontWeight:700}}>{label}</div></Card>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(165px,1fr))",gap:12,marginBottom:16}}>{(compact?cards.slice(0,5):cards).map(([k,v,i])=><Card key={k} style={{padding:"15px 16px"}}><div style={{fontSize:18}}>{i}</div><div style={{fontSize:24,fontWeight:800,marginTop:4}}>{v}</div><div style={{fontSize:11,color:T.muted,marginTop:3}}>{k}</div></Card>)}</div>
    {!compact&&(<div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(280px,1fr))",gap:16}}><Card><div style={{fontWeight:800,marginBottom:12}}>Spending & Parts</div>{[["Maintenance spending",moneyFmt(maintenanceSpend)],["Parts consumed value",moneyFmt(partsConsumedValue)],].map(([a,b])=><div key={a} style={{display:"flex",justifyContent:"space-between",padding:"8px 0",borderBottom:`1px solid ${T.border}`,fontSize:12}}><span>{a}</span><b>{b}</b></div>)}</Card><Card><div style={{fontWeight:800,marginBottom:12}}>Most Active Equipment</div>{topEq.length?topEq.map(([id,count])=><div key={id} style={{display:"flex",justifyContent:"space-between",padding:"8px 0",borderBottom:`1px solid ${T.border}`,fontSize:12}}><span><b>{id}</b> · {eqById[id]?.name||"Equipment"}</span><b>{count} WO{count===1?"":"s"}</b></div>):<div style={{fontSize:12,color:T.muted}}>No completed work orders in this period.</div>}</Card></div>)}
  </div>;
}

const PAGE_TITLES = {
  dashboard:        "Dashboard",
  workorders:       "Work Orders",
  equipment:        "Equipment",
  parts:            "Parts / Lubricants Inventory",
  pm:               "Preventive Maintenance",
  usage:            "Usage Tracking",
  fuel:             "Fuel Tracking",
  spending:         "Spending & Costs",
  performance:      "Performance & Activity",
  inventory:        "Equipment Inventory List",
  reports_deadline: "Deadline Equipment Report",
  reports_parts_inv:"Parts Inventory Report",
  reports_pm_schedule: "Preventive Maintenance Schedule",
  reports_pm:       "PM Reports",
  reports_usage:    "Usage Report",
  reports_fuel:     "Fuel Report",
  reports_spending: "Spending Reports",
  reports_combined: "Combined Report",
};

async function loadSession(setSession, setAuthLoading) {
  const { data } = await supabase.auth.getSession();
  setSession(data.session || null);

  supabase.auth.onAuthStateChange((_event, session) => {
    setSession(session || null);
  });

  setAuthLoading(false);
}

async function fetchUserStateRow(userId="") {
  if(!userId) return null;
  const { data, error } = await supabase
    .from("user_state")
    .select("user_id,data")
    .eq("user_id", userId)
    .maybeSingle();
  if(error) {
    console.error("User state lookup error:", error);
    return null;
  }
  return data || null;
}


/* OWNER WORKSPACE SAFETY -----------------------------------------------------
   Supabase/email sign-in is reserved for the Account Owner.
   Never infer that the owner is an invited/assigned user by scanning other
   workspaces. Assigned users sign in only through MaintForge username/password.
*/
const MF_WORKSPACE_ARRAY_KEYS = [
  "equipment","workOrders","parts","locations","pmTasks","pmSchedules",
  "inspectionTasks","inspectionSchedules","inventoryItems","fuelContainers",
  "usageLogs","organizationUsers","areas"
];

function maintForgeWorkspaceCounts(data={}) {
  const d = data && typeof data === "object" && !Array.isArray(data) ? data : {};
  const count = (k) => Array.isArray(d[k]) ? d[k].length : 0;
  return {
    equipment:count("equipment"),
    workOrders:count("workOrders"),
    parts:count("parts"),
    facilities:count("locations"),
    pm:count("pmTasks") + count("pmSchedules"),
    inspections:count("inspectionTasks") + count("inspectionSchedules"),
  };
}

function maintForgeWorkspaceScore(data={}) {
  if(!data || typeof data !== "object" || Array.isArray(data)) return 0;
  const c = maintForgeWorkspaceCounts(data);
  const structural = MF_WORKSPACE_ARRAY_KEYS.reduce((n,k)=>n + (Array.isArray(data[k]) ? 1 : 0), 0);
  const named = !!(data?.settings?.companyName || data?.organization?.name);
  return (c.equipment * 20) + (c.workOrders * 12) + (c.parts * 5) +
    (c.facilities * 25) + (c.pm * 4) + (c.inspections * 4) +
    (structural * 2) + (named ? 20 : 0) + (data.setupComplete ? 10 : 0);
}

function isSubstantiveMaintForgeWorkspace(data={}) {
  if(!data || typeof data !== "object" || Array.isArray(data)) return false;
  const c = maintForgeWorkspaceCounts(data);
  return c.equipment > 0 || c.workOrders > 0 || c.parts > 0 || c.facilities > 0 ||
    c.pm > 0 || c.inspections > 0 || !!data?.settings?.companyName || !!data?.organization?.name;
}

function isMaintForgePointerOnly(data={}) {
  if(!data || typeof data !== "object" || Array.isArray(data)) return false;
  const linkedOwner = String(data.ownerUserId || data.acceptedOrganizationOwnerId || "");
  return !!data.invitedMember && !!linkedOwner && !isSubstantiveMaintForgeWorkspace(data);
}

function ownerIdentityMatchesWorkspace(data={}, currentUser=null) {
  const email = normalizeEmail(currentUser?.email || "");
  const userId = String(currentUser?.id || "");
  if(!email && !userId) return false;
  const ownerEmails = [data.ownerEmail, data.organizationOwnerEmail, data?.currentUser?.email].map(normalizeEmail).filter(Boolean);
  const ownerIds = [data.ownerUserId, data.organizationOwnerId, data?.currentUser?.id].map(v=>String(v||"")).filter(Boolean);
  if(email && ownerEmails.includes(email)) return true;
  if(userId && ownerIds.includes(userId)) return true;
  const users = Array.isArray(data.organizationUsers) ? data.organizationUsers : [];
  return users.some(u => isOrganizationAdminRole(u?.role) && ((email && normalizeEmail(u?.email)===email) || (userId && String(u?.userId||u?.id||"")===userId)));
}

async function findOwnerWorkspaceRecoveryCandidate(currentUser=null, ownData=null) {
  if(!currentUser?.id) return null;
  const linkedOwnerId = String(ownData?.ownerUserId || ownData?.acceptedOrganizationOwnerId || "");
  try {
    const { data, error } = await supabase.from("user_state").select("user_id,data").limit(1000);
    if(error) {
      console.error("Owner recovery scan failed:", error);
      return null;
    }
    const candidates = (data || [])
      .filter(row => row?.user_id && row.user_id !== currentUser.id && isSubstantiveMaintForgeWorkspace(row.data || {}))
      .map(row => ({
        row,
        exactPointerTarget:!!linkedOwnerId && String(row.user_id)===linkedOwnerId,
        identityMatch:ownerIdentityMatchesWorkspace(row.data || {}, currentUser),
        score:maintForgeWorkspaceScore(row.data || {}),
      }))
      .filter(x => x.exactPointerTarget || x.identityMatch)
      .sort((a,b) => (Number(b.exactPointerTarget)-Number(a.exactPointerTarget)) || (Number(b.identityMatch)-Number(a.identityMatch)) || (b.score-a.score));
    return candidates[0] || null;
  } catch(e) {
    console.error("Owner recovery scan exception:", e);
    return null;
  }
}

function readOwnerLocalRecovery(currentUser=null) {
  try {
    const raw = localStorage.getItem("maintforgeState");
    if(!raw) return null;
    const parsed = JSON.parse(raw);
    const lastUserId = localStorage.getItem("maintforgeState:lastUserId") || "";
    if(lastUserId && currentUser?.id && lastUserId !== currentUser.id) return null;
    if(!isSubstantiveMaintForgeWorkspace(parsed)) return null;
    return parsed;
  } catch(e) {
    return null;
  }
}


const ORG_INVITES_TABLE = "organization_invites";
const ORG_MEMBERSHIPS_TABLE = "organization_memberships";

function isMissingRelationError(error) {
  const msg = String(error?.message || error?.details || "").toLowerCase();
  return error?.code === "42P01" || error?.code === "PGRST205" || msg.includes("does not exist") || msg.includes("could not find the table");
}

function normalizeInviteAccessRow(row={}, fallback={}) {
  const facilityIds = Array.isArray(row.facility_ids) ? row.facility_ids : invitedUserLocationIdsFrom(row.facility_ids || row.facilityIds || row.facilities || fallback.facilityIds || fallback.facilities || "");
  return cleanInviteInfo({
    token:row.token || fallback.token || "",
    email:row.invited_email || row.email || fallback.email || "",
    ownerUserId:row.owner_user_id || row.ownerUserId || fallback.ownerUserId || "",
    role:row.role || fallback.role || "viewer",
    facilityIds,
    locationId:row.location_id || row.locationId || facilityIds[0] || "",
    organizationName:row.organization_name || row.organizationName || fallback.organizationName || "",
    capturedAt:row.created_at || fallback.capturedAt || new Date().toISOString(),
  });
}

async function upsertInviteAccessRecord(invite={}, ownerState={}, currentUser=null) {
  const clean = cleanInviteInfo(invite);
  if(!clean.token || !clean.ownerUserId || !clean.email) return { ok:false, reason:"missing_invite_fields" };
  try {
    const rpcCreate = await createInviteAccessRecordRpc(invite, ownerState, currentUser);
    if(rpcCreate?.ok) return rpcCreate;
    if(rpcCreate?.error && !rpcCreate?.missingRpc) {
      return { ok:false, error:rpcCreate.error, missingRpc:false };
    }
    const payload = {
      token:clean.token,
      owner_user_id:clean.ownerUserId,
      invited_email:normalizeEmail(clean.email),
      invited_name:invite.name || "",
      role:normalizeRole(clean.role || invite.role || "viewer"),
      facility_ids:invitedUserLocationIdsFrom(clean),
      organization_name:clean.organizationName || ownerState?.settings?.companyName || ownerState?.organization?.name || "",
      status:"pending",
      created_by:currentUser?.id || clean.ownerUserId,
      created_at:new Date().toISOString(),
      updated_at:new Date().toISOString(),
    };
    const { error } = await supabase.from(ORG_INVITES_TABLE).upsert(payload, { onConflict:"token" });
    if(error) {
      console.error("Invite access record save failed:", error);
      return { ok:false, error, missingTable:isMissingRelationError(error) };
    }
    return { ok:true };
  } catch(error) {
    console.error("Invite access record save exception:", error);
    return { ok:false, error };
  }
}

async function findInviteAccessRecord(inviteInfo={}, currentUser=null) {
  const clean = cleanInviteInfo({ ...inviteInfo, email:inviteInfo?.email || currentUser?.email || "" });
  if(!clean.token) return null;
  try {
    let query = supabase.from(ORG_INVITES_TABLE).select("*").eq("token", clean.token).limit(1);
    const { data, error } = await query.maybeSingle();
    if(error) {
      console.error("Invite access lookup failed:", error);
      return { error, missingTable:isMissingRelationError(error) };
    }
    if(!data) return null;
    const invite = normalizeInviteAccessRow(data, clean);
    const signedInEmail = normalizeEmail(currentUser?.email || "");
    if(invite.email && signedInEmail && invite.email !== signedInEmail) return { emailMismatch:true, invite };
    return { invite, ownerUserId:invite.ownerUserId, row:data };
  } catch(error) {
    console.error("Invite access lookup exception:", error);
    return { error };
  }
}

async function upsertOrganizationMembershipFromInvite(invite={}, currentUser=null) {
  const clean = cleanInviteInfo({ ...invite, email:invite?.email || currentUser?.email || "" });
  if(!currentUser?.id || !clean.ownerUserId || currentUser.id === clean.ownerUserId) return { ok:false, reason:"missing_membership_fields" };
  try {
    const payload = {
      org_owner_user_id:clean.ownerUserId,
      user_id:currentUser.id,
      email:normalizeEmail(currentUser.email || clean.email),
      role:normalizeRole(clean.role || "viewer"),
      facility_ids:invitedUserLocationIdsFrom(clean),
      invite_token:clean.token || "",
      status:"active",
      accepted_at:new Date().toISOString(),
      updated_at:new Date().toISOString(),
    };
    const { error } = await supabase.from(ORG_MEMBERSHIPS_TABLE).upsert(payload, { onConflict:"org_owner_user_id,user_id" });
    if(error) {
      console.error("Organization membership save failed:", error);
      return { ok:false, error, missingTable:isMissingRelationError(error) };
    }
    return { ok:true };
  } catch(error) {
    console.error("Organization membership save exception:", error);
    return { ok:false, error };
  }
}

async function markInviteAccessAccepted(inviteToken="", currentUser=null) {
  if(!inviteToken) return;
  try {
    await supabase.from(ORG_INVITES_TABLE).update({
      status:"accepted",
      accepted_by:currentUser?.id || null,
      accepted_at:new Date().toISOString(),
      updated_at:new Date().toISOString(),
    }).eq("token", inviteToken);
  } catch(e) {
    console.error("Invite accepted status update failed:", e);
  }
}


function isMissingRpcError(error) {
  const msg = String(error?.message || error?.details || "").toLowerCase();
  return error?.code === "PGRST202" || error?.code === "42883" || msg.includes("function") && msg.includes("not found") || msg.includes("could not find the function");
}

async function createInviteAccessRecordRpc(invite={}, ownerState={}, currentUser=null) {
  const clean = cleanInviteInfo(invite);
  if(!clean.token || !clean.ownerUserId || !clean.email) return { ok:false, reason:"missing_invite_fields" };
  try {
    const { data, error } = await supabase.rpc("maintforge_create_invite", {
      invite_token: clean.token,
      invited_email_arg: normalizeEmail(clean.email),
      invited_name_arg: invite.name || "",
      invite_role_arg: normalizeRole(clean.role || invite.role || "viewer"),
      facility_ids_arg: invitedUserLocationIdsFrom(clean),
      organization_name_arg: clean.organizationName || ownerState?.settings?.companyName || ownerState?.organization?.name || "",
    });
    if(error) {
      if(isMissingRpcError(error)) return { ok:false, missingRpc:true, error };
      console.error("Invite RPC create failed:", error);
      return { ok:false, error };
    }
    return { ok:true, data };
  } catch(error) {
    console.error("Invite RPC create exception:", error);
    return { ok:false, error };
  }
}

async function acceptInviteViaRpc(inviteInfo={}, currentUser=null) {
  const clean = cleanInviteInfo({ ...inviteInfo, email:inviteInfo?.email || currentUser?.email || "" });
  if(!clean?.token || !currentUser?.id) return null;
  try {
    const { data, error } = await supabase.rpc("maintforge_accept_invite", { invite_code: clean.token });
    if(error) {
      if(isMissingRpcError(error)) return { missingRpc:true, error };
      console.error("Invite RPC acceptance failed:", error);
      return { error };
    }
    const payload = data && typeof data === "object" ? data : {};
    const invite = normalizeInviteAccessRow({
      token:payload.token || clean.token,
      owner_user_id:payload.ownerUserId || payload.owner_user_id || clean.ownerUserId || "",
      invited_email:payload.email || payload.invited_email || currentUser.email || clean.email || "",
      role:payload.role || clean.role || "viewer",
      facility_ids:payload.facilityIds || payload.facility_ids || clean.facilityIds || [],
      organization_name:payload.organizationName || payload.organization_name || clean.organizationName || "",
    }, clean);
    const ownerUserId = invite.ownerUserId || payload.ownerUserId || payload.owner_user_id || "";
    if(!ownerUserId) return { error:new Error("Invite was accepted, but no organization owner was returned by the database.") };
    const ownerRow = await fetchUserStateRow(ownerUserId);
    if(!ownerRow?.data) return { error:new Error("Invite was accepted, but the shared organization workspace could not be loaded. Check user_state membership policies.") , invite, ownerUserId };
    const ownerState = normalizeLoadedUserState(ownerRow.data || {}, ownerUserId);
    return { ownerRow, ownerState, invite, ownerUserId, source:"rpc_accept" };
  } catch(error) {
    console.error("Invite RPC acceptance exception:", error);
    return { error };
  }
}

async function findOrganizationMembershipAccessForUser(currentUser=null) {
  if(!currentUser?.id) return null;
  try {
    const { data, error } = await supabase
      .from(ORG_MEMBERSHIPS_TABLE)
      .select("*")
      .eq("user_id", currentUser.id)
      .eq("status", "active")
      .order("updated_at", { ascending:false })
      .limit(1)
      .maybeSingle();
    if(error) {
      console.error("Organization membership direct lookup failed:", error);
      return { error, missingTable:isMissingRelationError(error) };
    }
    if(!data?.org_owner_user_id) return null;
    const invite = normalizeInviteAccessRow({
      token:data.invite_token || "",
      owner_user_id:data.org_owner_user_id,
      invited_email:data.email || currentUser.email || "",
      role:data.role || "viewer",
      facility_ids:data.facility_ids || [],
      status:data.status || "active",
    }, { email:currentUser.email || "" });
    const ownerRow = await fetchUserStateRow(data.org_owner_user_id);
    if(!ownerRow?.data) return { error:new Error("Membership exists, but organization workspace could not be read."), membership:data, invite, ownerUserId:data.org_owner_user_id };
    const ownerState = applyInviteToOrganizationState(normalizeLoadedUserState(ownerRow.data || {}, data.org_owner_user_id), invite, currentUser);
    return { ownerRow, ownerState, member:data, invite, ownerUserId:data.org_owner_user_id };
  } catch(error) {
    console.error("Organization membership direct lookup exception:", error);
    return { error };
  }
}

async function resolveInviteToOrganizationState(inviteInfo={}, currentUser=null) {
  const clean = cleanInviteInfo({ ...inviteInfo, email:inviteInfo?.email || currentUser?.email || "" });
  if(!clean?.token) return null;

  // Database-side acceptance is the reliable path. It can find both new invite-table
  // records and older invites still stored only inside the owner's user_state JSON.
  // This prevents existing users from getting stuck in their old personal workspace.
  const rpcMatch = await acceptInviteViaRpc(clean, currentUser);
  if(rpcMatch?.invite && rpcMatch?.ownerState) return rpcMatch;
  if(rpcMatch?.error && !rpcMatch?.missingRpc) return rpcMatch;

  const accessLookup = await findInviteAccessRecord(clean, currentUser);
  if(accessLookup?.emailMismatch) return { emailMismatch:true, invite:accessLookup.invite };
  if(accessLookup?.invite?.ownerUserId) {
    const membership = await upsertOrganizationMembershipFromInvite(accessLookup.invite, currentUser);
    if(membership?.ok) {
      const ownerRow = await fetchUserStateRow(accessLookup.invite.ownerUserId);
      if(ownerRow?.data) {
        const ownerState = normalizeLoadedUserState(ownerRow.data || {}, accessLookup.invite.ownerUserId);
        return { ownerRow, ownerState, invite:accessLookup.invite, ownerUserId:accessLookup.invite.ownerUserId, source:"access_table" };
      }
      return { error:new Error("Invite was found and membership was created, but the organization workspace could not be read. Check the user_state RLS membership policies."), invite:accessLookup.invite, ownerUserId:accessLookup.invite.ownerUserId };
    }
    return { error:membership?.error || new Error("Invite was found, but membership could not be created. Check organization_memberships RLS policies."), invite:accessLookup.invite, ownerUserId:accessLookup.invite.ownerUserId, missingTable:membership?.missingTable };
  }

  // Legacy fallback for older invites that were only stored inside the owner's app data.
  return await findOrganizationStateForInvite(clean, currentUser);
}

async function findOrganizationStateForInvite(inviteInfo={}, currentUser=null) {
  const ownerId = inviteInfo?.ownerUserId || "";
  const email = normalizeEmail(inviteInfo?.email || currentUser?.email || "");
  if(ownerId) {
    const ownerRow = await fetchUserStateRow(ownerId);
    const ownerState = normalizeLoadedUserState(ownerRow?.data || {}, ownerId);
    const invite = findMatchingInviteInState(ownerState, { ...inviteInfo, email }, currentUser);
    if(invite) return { ownerRow, ownerState, invite, ownerUserId:ownerId };
    // Reliability fallback: fresh invite URLs now carry the assigned role and facilities.
    // If the owner row exists but the pending invite record was not saved yet, still connect
    // the invited account using the URL scope instead of sending them back to old data.
    if(ownerRow?.data && inviteInfo?.role && invitedUserLocationIdsFrom(inviteInfo).length && email) {
      const fallbackInvite = {
        id:`URL-${inviteInfo.token}`,
        token:inviteInfo.token,
        email,
        role:normalizeRole(inviteInfo.role),
        facilityIds:invitedUserLocationIdsFrom(inviteInfo),
        locationId:inviteInfo.locationId || invitedUserLocationIdsFrom(inviteInfo)[0] || "",
        ownerUserId:ownerId,
        organizationName:inviteInfo.organizationName || ownerState.organization?.name || ownerState.settings?.companyName || "",
        status:"Accepted from URL",
      };
      return { ownerRow, ownerState, invite:fallbackInvite, ownerUserId:ownerId };
    }
  }
  try {
    const { data, error } = await supabase
      .from("user_state")
      .select("user_id,data");
    if(error) {
      console.error("Invite organization search error:", error);
      return null;
    }
    for(const row of (data || [])) {
      const ownerState = normalizeLoadedUserState(row.data || {}, row.user_id);
      const invite = findMatchingInviteInState(ownerState, { ...inviteInfo, email }, currentUser);
      if(invite) return { ownerRow:row, ownerState, invite, ownerUserId:row.user_id };
    }
  } catch(e) {
    console.error("Invite organization search exception:", e);
  }
  return null;
}

async function findOrganizationMembershipForUser(currentUser=null) {
  const email = normalizeEmail(currentUser?.email || "");
  const userId = String(currentUser?.id || "");
  if(!email && !userId) return null;
  try {
    const { data, error } = await supabase
      .from("user_state")
      .select("user_id,data");
    if(error) {
      console.error("Organization membership search error:", error);
      return null;
    }
    for(const row of (data || [])) {
      if(!row?.user_id || row.user_id === userId) continue;
      const ownerState = normalizeLoadedUserState(row.data || {}, row.user_id);
      const users = Array.isArray(ownerState.organizationUsers) ? ownerState.organizationUsers : [];
      const member = users.find(u =>
        (userId && (String(u.userId || "") === userId || String(u.id || "") === userId)) ||
        (email && normalizeEmail(u.email) === email)
      );
      if(member) {
        const role = normalizeRole(member.role || "viewer");
        const facilityIds = invitedUserLocationIdsFrom(member);
        const invite = {
          token:member.inviteToken || ownerState.inviteToken || "",
          email:member.email || email,
          role,
          facilityIds,
          locationId:member.locationId || facilityIds[0] || "",
        };
        return { ownerRow:row, ownerState, member, invite, ownerUserId:row.user_id };
      }
    }
  } catch(e) {
    console.error("Organization membership search exception:", e);
  }
  return null;
}

function buildInvitePointerState(userId="", ownerUserId="", email="", invite={}) {
  const facilityIds = invitedUserLocationIdsFrom(invite);
  return {
    ownerUserId,
    setupComplete:true,
    invitedMember:true,
    inviteAccepted:true,
    personalWorkspaceCleared:true,
    email:normalizeEmail(email),
    userRole:normalizeRole(invite?.role || "viewer"),
    userLocationIds:facilityIds,
    activeLocationId:isOrganizationAdminRole(invite?.role || "viewer") ? "__all" : (facilityIds[0] || "__all"),
    inviteToken:invite?.token || "",
    acceptedOrganizationOwnerId:ownerUserId,
    acceptedAt:new Date().toISOString(),
    updatedAt:new Date().toISOString(),
  };
}

async function saveOrganizationInviteAcceptance(ownerUserId="", acceptedState={}) {
  if(!ownerUserId || !acceptedState) return;
  try {
    await supabase.from("user_state").upsert({
      user_id:ownerUserId,
      data:acceptedState,
      updated_at:new Date().toISOString(),
    }, { onConflict:"user_id" });
  } catch(e) {
    console.error("Could not save invite acceptance to organization:", e);
  }
}

async function saveInvitePointerForUser(userId="", ownerUserId="", email="", invite={}) {
  if(!userId || !ownerUserId || userId === ownerUserId) return;
  try {
    await supabase.from("user_state").upsert({
      user_id:userId,
      data:buildInvitePointerState(userId, ownerUserId, email, invite),
      updated_at:new Date().toISOString(),
    }, { onConflict:"user_id" });
    try {
      localStorage.removeItem("maintforgeState");
      localStorage.removeItem("maintforgeState:lastUserId");
    } catch(e) {}
  } catch(e) {
    console.error("Could not save invite pointer:", e);
  }
}


function buildMemberPointerFromOrganizationState(state={}, currentUser=null) {
  const email = normalizeEmail(currentUser?.email);
  const users = Array.isArray(state.organizationUsers) ? state.organizationUsers : [];
  const member = users.find(u =>
    (currentUser?.id && (u.userId === currentUser.id || u.id === currentUser.id)) ||
    (email && normalizeEmail(u.email) === email)
  ) || {};
  return {
    token:state.inviteToken || member.inviteToken || "",
    role:normalizeRole(member.role || state.userRole || "viewer"),
    facilityIds:invitedUserLocationIdsFrom(member).length ? invitedUserLocationIdsFrom(member) : invitedUserLocationIdsFrom(state),
    locationId:member.locationId || invitedUserLocationIdsFrom(member)[0] || invitedUserLocationIdsFrom(state)[0] || "",
  };
}

function prepareSharedOrganizationStateForCloudSave(state={}, currentUser=null) {
  const ownerUserId = state.ownerUserId || state.organizationOwnerId || currentUser?.id || "";
  const normalized = normalizeLoadedUserState(state, ownerUserId);
  const ownerEmail = normalizeEmail(normalized.ownerEmail || normalized.organizationOwnerEmail || "");
  const ownerUser = ownerEmail ? { id:ownerUserId, email:ownerEmail } : null;
  const organizationUsers = ownerUser ? normalizeOrgUsers(normalized, ownerUser) : normalizeOrgUsers(normalized);

  // The owner row is the single shared organization workspace. Invited users save their work
  // into this row, but we do not persist their dashboard role, active facility, or currentUser
  // as the organization default. Those are recalculated on each login from organizationUsers.
  return {
    ...normalized,
    ownerUserId,
    ownerEmail:normalized.ownerEmail || ownerEmail,
    organizationOwnerId:ownerUserId,
    organizationOwnerEmail:normalized.organizationOwnerEmail || ownerEmail,
    organizationUsers,
    currentUser:ownerUser ? { id:ownerUserId, email:ownerEmail } : null,
    userRole:"organization_admin",
    userLocationIds:[],
    activeLocationId:"__all",
    invitedMember:false,
    inviteAccepted:false,
  };
}

export default function App() {
  /* Start empty, then load the signed-in user's data from Supabase */
  const emptyState = blankUserState();
  const [state, dispatch] = useReducer(reducer, emptyState);

  const [dataLoaded, setDataLoaded] = useState(false);
  const [syncStatus, setSyncStatus] = useState("idle"); /* idle | saving | saved | error */
  const [ownerRecovery, setOwnerRecovery] = useState(null);
  const [cloudWriteBlocked, setCloudWriteBlocked] = useState(false);
  const [lastSaveError, setLastSaveError] = useState(null);
  const [cloudSaveRetry, setCloudSaveRetry] = useState(0);
  const [systemThemeTick, setSystemThemeTick] = useState(0);

  // Cloud saves can be large (the current workspace is several MB). Keep exactly
  // one request in flight and collapse rapid state changes into one newest snapshot.
  const cloudSaveInFlightRef = useRef(false);
  const queuedCloudSaveRef = useRef(null);
  const cloudSaveTimerRef = useRef(null);
  const syncIdleTimerRef = useRef(null);

  const [session, setSession] = useState(null);
  const [appSession, setAppSession] = useState(null);
  const activeSession = session || appSession;
  const activeUser = activeSession?.user || null;
  const [localRisk,setLocalRisk]=useState(false);
  const recoveryRevision=useRef(0);
  const recoveryScope=JSON.stringify([activeSession?.user?.id,state.ownerUserId||state.organizationOwnerId||activeSession?.user?.id])+":";
  const [authLoading, setAuthLoading] = useState(true);
  const [authMode, setAuthMode] = useState("login");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authConfirmPassword, setAuthConfirmPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [authBusy, setAuthBusy] = useState(false);
  const [authInfoMsg, setAuthInfoMsg] = useState("");
  const [showOwnerSetup, setShowOwnerSetup] = useState(false);
  const [manualInviteInfo, setManualInviteInfo] = useState(null);
  const [inviteCodeInput, setInviteCodeInput] = useState("");
  const [inviteCodeBusy, setInviteCodeBusy] = useState(false);
  const [inviteCodeError, setInviteCodeError] = useState("");
  const publicWORequestMode = false; // Work Order Requests removed from MaintForge
  const [publicPortal, setPublicPortal] = useState(null);
  const [publicPortalLoading, setPublicPortalLoading] = useState(false);

  useEffect(() => {
    if(publicWORequestMode) { setAuthLoading(false); return; }
    try { clearPendingInviteInfo(); } catch(e) {}
    loadSession(setSession, setAuthLoading);
  }, [publicWORequestMode]);

  useEffect(() => {
    if(!publicWORequestMode) return;
    let cancelled = false;
    async function loadPortal(){
      setPublicPortalLoading(true);
      const portal = await loadWORequestPortal(getWORequestPortalToken());
      if(!cancelled) { setPublicPortal(portal); setPublicPortalLoading(false); }
    }
    loadPortal();
    return () => { cancelled = true; };
  }, [publicWORequestMode]);

  useEffect(() => {
    let media;
    try { media = window.matchMedia("(prefers-color-scheme: dark)"); } catch(e) {}
    if(!media) return;
    const onChange = () => setSystemThemeTick(t => t + 1);
    if(media.addEventListener) media.addEventListener("change", onChange);
    else if(media.addListener) media.addListener(onChange);
    return () => {
      if(media.removeEventListener) media.removeEventListener("change", onChange);
      else if(media.removeListener) media.removeListener(onChange);
    };
  }, []);

  /* Load Account Owner data from Supabase.
     IMPORTANT: email/Supabase login NEVER scans other workspaces for membership.
     Assigned users enter only through the MaintForge username/password login path. */
  useEffect(() => {
    if (!activeSession) {
      setDataLoaded(false);
      setOwnerRecovery(null);
      setCloudWriteBlocked(false);
      return;
    }
    if(appSession?.maintForgeAppLogin) return;
    let cancelled = false;

    async function loadData() {
      setDataLoaded(false);
      setOwnerRecovery(null);
      try {
        const ownRow = await fetchUserStateRow(activeUser.id);
        const ownData = ownRow?.data || null;
        if(cancelled) return;

        // Normal owner path: the signed-in owner's own row always wins.
        if(ownData && isSubstantiveMaintForgeWorkspace(ownData) && !isMaintForgePointerOnly(ownData)) {
          const loaded = normalizeLoadedUserState({ ...ownData, setupComplete:true, invitedMember:false, inviteAccepted:false }, activeUser.id);
          dispatch({ type:"REPLACE_STATE", payload:ensureCurrentOrganizationAdmin(loaded, activeUser) });
          return;
        }

        // If legacy invite logic previously replaced the owner row with a pointer, attempt
        // a READ-ONLY recovery from the exact pointer target or an owner-identity match.
        const cloudCandidate = await findOwnerWorkspaceRecoveryCandidate(activeUser, ownData);
        if(cancelled) return;
        if(cloudCandidate?.row?.data) {
          const recovered = normalizeLoadedUserState({ ...cloudCandidate.row.data, setupComplete:true, invitedMember:false, inviteAccepted:false }, activeUser.id);
          const uiState = ensureCurrentOrganizationAdmin({
            ...recovered,
            ownerUserId:activeUser.id,
            organizationOwnerId:activeUser.id,
            ownerEmail:activeUser.email || recovered.ownerEmail || "",
            organizationOwnerEmail:activeUser.email || recovered.organizationOwnerEmail || "",
          }, activeUser);
          setOwnerRecovery({
            locked:true,
            status:"preview",
            source:"cloud",
            sourceUserId:cloudCandidate.row.user_id,
            counts:maintForgeWorkspaceCounts(cloudCandidate.row.data),
            state:uiState,
          });
          dispatch({ type:"REPLACE_STATE", payload:uiState });
          setAuthInfoMsg("Recovered a historical MaintForge workspace in read-only mode. Verify the data, then use the recovery banner to reattach it to this owner account.");
          return;
        }

        // Browser cache is the second recovery source. It is also previewed read-only.
        const localCandidate = readOwnerLocalRecovery(activeUser);
        if(localCandidate) {
          const recovered = normalizeLoadedUserState({ ...localCandidate, setupComplete:true, invitedMember:false, inviteAccepted:false }, activeUser.id);
          const uiState = ensureCurrentOrganizationAdmin({
            ...recovered,
            ownerUserId:activeUser.id,
            organizationOwnerId:activeUser.id,
            ownerEmail:activeUser.email || recovered.ownerEmail || "",
            organizationOwnerEmail:activeUser.email || recovered.organizationOwnerEmail || "",
          }, activeUser);
          setOwnerRecovery({
            locked:true,
            status:"preview",
            source:"browser",
            sourceUserId:"browser-cache",
            counts:maintForgeWorkspaceCounts(localCandidate),
            state:uiState,
          });
          dispatch({ type:"REPLACE_STATE", payload:uiState });
          setAuthInfoMsg("Recovered a browser copy of your MaintForge workspace in read-only mode. Verify it before restoring it to the cloud.");
          return;
        }

        // A newly-created company account is expected to have no workspace yet.
        // Only accounts explicitly marked at signup may initialize a fresh workspace here.
        // Established accounts still stop safely instead of silently replacing missing cloud data.
        // New-company detection must also survive Supabase email confirmation.
        // Some confirmed accounts can return without our signup metadata marker on the
        // first login. A genuinely new auth user with NO user_state row and no recovery
        // candidate is safe to initialize. The age fallback is intentionally short so an
        // established account with unexpectedly missing cloud data still hits Data Guard.
        const signupMarker = activeUser?.user_metadata?.winMaintenanceNewAccount === true ||
          activeUser?.user_metadata?.winMaintenanceNewAccount === "true";
        const createdAtMs = Date.parse(activeUser?.created_at || "");
        const accountAgeMs = Number.isFinite(createdAtMs) ? (Date.now() - createdAtMs) : Number.POSITIVE_INFINITY;
        const recentlyCreatedAuthUser = accountAgeMs >= 0 && accountAgeMs <= (72 * 60 * 60 * 1000);
        const hasOwnWorkspaceRow = !!ownRow;
        const isNewCompanyAccount = signupMarker || (!hasOwnWorkspaceRow && recentlyCreatedAuthUser);
        if(isNewCompanyAccount) {
          setOwnerRecovery(null);
          setCloudWriteBlocked(false);
          setShowOwnerSetup(true);
          dispatch({ type:"REPLACE_STATE", payload:{
            ...blankUserState(activeUser.id),
            setupComplete:false,
            inviteConnectionError:"",
            ownerUserId:activeUser.id,
            organizationOwnerId:activeUser.id,
            ownerEmail:activeUser.email || "",
            organizationOwnerEmail:activeUser.email || "",
          } });
          return;
        }

        // Existing account with unexpectedly missing data: protect it from an accidental blank overwrite.
        const diagnosticState = {
          ...blankUserState(activeUser.id),
          setupComplete:true,
          inviteConnectionError:"We couldn't safely load this account's existing company data. Saving is paused to protect your records. Please refresh and try again. If the problem continues, contact support before creating new data.",
        };
        setOwnerRecovery({ locked:true, status:"not_found", source:"none", counts:maintForgeWorkspaceCounts(ownData || {}) });
        dispatch({ type:"REPLACE_STATE", payload:diagnosticState });
      } catch(e) {
        console.error("Owner workspace load exception:", e);
        if(!cancelled) {
          setOwnerRecovery({ locked:true, status:"error", source:"none" });
          dispatch({ type:"REPLACE_STATE", payload:{
            ...blankUserState(activeUser?.id || ""),
            setupComplete:true,
            inviteConnectionError:"MaintForge could not safely load the Account Owner workspace. Cloud saving is stopped so no additional data can be overwritten. Refresh once; if this remains, restore from backup or inspect user_state in Supabase.",
          } });
        }
      } finally {
        if(!cancelled) setDataLoaded(true);
      }
    }
    loadData();
    return () => { cancelled = true; };
  }, [activeSession?.user?.id]);

  useEffect(()=>{
    if(syncStatus!=="saving" && syncStatus!=="error") return;
    const warnBeforeLeaving=event=>{event.preventDefault();event.returnValue="";};
    window.addEventListener("beforeunload",warnBeforeLeaving);
    return ()=>window.removeEventListener("beforeunload",warnBeforeLeaving);
  },[syncStatus]);

  /* Save state to Supabase: debounced + single-flight queue.
     Never send overlapping multi-MB workspace writes. If state changes while a save
     is running, keep only the newest snapshot and save it after the current request. */
  useEffect(() => {
    if (!activeSession || !dataLoaded) return;
    if (ownerRecovery?.locked) { setSyncStatus("idle"); return; }
    if (state.inviteConnectionError) { setSyncStatus("idle"); return; }

    const journalKey=recoveryScope+recoveryPageId;
    const revision=recoveryPageId+"-"+(++recoveryRevision.current);
    const journal=recoveryWrite(journalKey,revision,state);
    journal.then(()=>setLocalRisk(false)).catch(()=>setLocalRisk(true));
    try {
      const pendingKey = `maintforgePending:${activeUser.id}`;
      const prior = localStorage.getItem(pendingKey);
      if(prior && !queuedCloudSaveRef.current && !cloudSaveInFlightRef.current) {
        const recovery = JSON.parse(prior);
        if(recovery.state && JSON.stringify(recovery.state)!==JSON.stringify(normalizeMaintForgeSingleSite(state))) {
          if(window.confirm("An unconfirmed local save was found. Download it as a recovery backup before continuing with the cloud workspace?")) {
            const url=URL.createObjectURL(new Blob([JSON.stringify(recovery.state,null,2)],{type:"application/json"}));
            const a=document.createElement("a"); a.href=url; a.download="MaintForge-unsynced-recovery.json"; a.click(); setTimeout(()=>URL.revokeObjectURL(url),1000);
          }
          localStorage.setItem(`maintforgeRecovery:${activeUser.id}`,prior);
          localStorage.removeItem(pendingKey);
        }

      }
      const localState = normalizeMaintForgeSingleSite(state);
      localStorage.setItem("maintforgeState", JSON.stringify(localState));
      localStorage.setItem("maintforgeState:lastUserId", activeUser.id);

    } catch(e) { console.error("Local safety save failed:", e); }

    // Always replace the queued snapshot with the newest state. This prevents a burst
    // of inspection/work-order reducer updates from producing several 8+ MB writes.
    queuedCloudSaveRef.current = {
      stateSnapshot: state,
      journalKey,revision,journal,
      activeUserSnapshot: activeUser,
      appSessionSnapshot: appSession,
    };

    setSyncStatus("saving");
    if(cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);

    let failed = false;
    let attempted = null;
    const flushCloudSaveQueue = async () => {
      failed = false;
      if(cloudSaveInFlightRef.current) return;
      cloudSaveInFlightRef.current = true;

      try {
        while(queuedCloudSaveRef.current) {
          const pending = queuedCloudSaveRef.current;
          attempted = pending;
          queuedCloudSaveRef.current = null;
          const pendingState = pending.stateSnapshot;
          const pendingUser = pending.activeUserSnapshot;
          const pendingAppSession = pending.appSessionSnapshot;

          const cloudOwnerId = pendingState.ownerUserId || pendingState.organizationOwnerId || pendingUser.id;
          const cloudState = prepareSharedOrganizationStateForCloudSave(pendingState, pendingUser);
          let error = null;

          // Mobile Safari can briefly change connection/visibility state while a large
          // MaintForge workspace is being sent. Keep the exact same database write, but
          // give mobile saves a quiet retry window when PostgreSQL returns 57014
          // (statement timeout). This does NOT report success until Supabase confirms it.
          const isMobileSave = typeof window !== "undefined" && (
            window.matchMedia?.("(max-width: 760px)")?.matches ||
            /iPhone|iPad|iPod|Android/i.test(navigator?.userAgent || "")
          );
          const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));
          const performCloudWrite = async () => {
            if(pendingAppSession?.maintForgeAppLogin) {
              const rpcSave = await supabase.rpc("maintforge_username_save", {
                login_username:pendingAppSession.username || pendingUser.username,
                login_password:pendingAppSession.password || "",
                organization_state:cloudState,
              });
              if(rpcSave.error) console.error("Username save RPC error:", rpcSave.error);
              return rpcSave.error || null;
            }
            const saveResult = await supabase
              .from("user_state")
              .upsert({ user_id:cloudOwnerId, data:cloudState, updated_at:new Date().toISOString() }, { onConflict:"user_id" });
            return saveResult.error || null;
          };

          error = await performCloudWrite();
          if(isMobileSave && String(error?.code || "") === "57014") {
            console.warn("MaintForge mobile save timed out; retrying once after connection settles.");
            await sleep(4500);
            if(typeof navigator === "undefined" || navigator.onLine !== false) error = await performCloudWrite();
          }
          if(isMobileSave && String(error?.code || "") === "57014") {
            console.warn("MaintForge mobile save retry timed out; making one final delayed attempt.");
            await sleep(10000);
            if(typeof navigator === "undefined" || navigator.onLine !== false) error = await performCloudWrite();
          }

          if(error) {
            console.error("Save error:", error);
            const rawMessage = String(error?.message || error || "Unknown cloud save error");
            const rawDetails = String(error?.details || "");
            const rawHint = String(error?.hint || "");
            const rawCode = String(error?.code || "");
            console.error("MaintForge raw cloud save failure", {
              code:rawCode, message:rawMessage, details:rawDetails, hint:rawHint, fullError:error,
            });
            setLastSaveError({ message:rawMessage, details:rawDetails, hint:rawHint, code:rawCode });
            setSyncStatus("error");
            if(rawMessage.includes("MAINTFORGE_DATA_GUARD")) {
              setAuthInfoMsg("🛡️ MaintForge blocked this destructive cloud save. Your existing Supabase workspace was NOT overwritten. Future legitimate saves remain enabled.");
              alert("MaintForge Data Guard blocked this destructive cloud overwrite. The existing cloud workspace was preserved. Legitimate future saves are still allowed.");
            }
            failed = true;
            if (!queuedCloudSaveRef.current) queuedCloudSaveRef.current = pending;
            // Stop this attempt, but retain any newer snapshot queued during the
            // request. A failed older write must not discard a later deletion.
            break;
          }

          if(cloudOwnerId !== pendingUser.id) {
            await saveInvitePointerForUser(
              pendingUser.id,
              cloudOwnerId,
              pendingUser.email,
              buildMemberPointerFromOrganizationState(pendingState, pendingUser)
            );
          }

          pending.journal?.then(()=>recoveryWrite(pending.journalKey,pending.revision)).catch(()=>{});
          setLastSaveError(null);
          setSyncStatus(queuedCloudSaveRef.current ? "saving" : "saved");
          try {
            if(!queuedCloudSaveRef.current) {
              localStorage.setItem("maintforgeState", JSON.stringify(ensureCurrentOrganizationAdmin(cloudState, pendingUser)));
              localStorage.setItem("maintforgeState:lastUserId", pendingUser.id);

            }
          } catch(e) {}
        }

        if(!queuedCloudSaveRef.current) {
          setSyncStatus(current => current === "error" ? current : "saved");
          if(syncIdleTimerRef.current) clearTimeout(syncIdleTimerRef.current);
          syncIdleTimerRef.current = setTimeout(() => {
            setSyncStatus(current => current === "saved" ? "idle" : current);
          }, 2000);
        }
      } catch(e) {
        failed = true;
        if (!queuedCloudSaveRef.current && attempted) queuedCloudSaveRef.current = attempted;
        console.error("Save exception:", e);
        setLastSaveError({ message:e?.message || String(e), details:e?.details || "", hint:e?.hint || "", code:e?.code || "" });
        setSyncStatus("error");
      } finally {
        cloudSaveInFlightRef.current = false;
        // A state change can land in the tiny window after the while-loop exits but
        // before the in-flight flag clears. Schedule that newest snapshot once.
        if(queuedCloudSaveRef.current && !failed) {
          if(cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current);
          cloudSaveTimerRef.current = setTimeout(flushCloudSaveQueue, 250);
        }
      }
    };

    // Mobile gets a longer quiet period. Touch/form interactions often dispatch several
    // state updates in a burst; waiting avoids repeatedly sending the full multi-MB
    // workspace while the user is still editing. Desktop keeps the faster delay.
    const mobileSaveDelay = typeof window !== "undefined" && (
      window.matchMedia?.("(max-width: 760px)")?.matches ||
      /iPhone|iPad|iPod|Android/i.test(navigator?.userAgent || "")
    ) ? 500 : 750;
    cloudSaveTimerRef.current = setTimeout(flushCloudSaveQueue, mobileSaveDelay);
    const resumeSave = () => { if (queuedCloudSaveRef.current && navigator.onLine !== false) { if(cloudSaveTimerRef.current) clearTimeout(cloudSaveTimerRef.current); void flushCloudSaveQueue(); } };
    const visibilitySave = () => { resumeSave(); };
    window.addEventListener("online", resumeSave);
    window.addEventListener("pagehide", resumeSave);
    document.addEventListener("visibilitychange", visibilitySave);

    return () => {
      window.removeEventListener("online", resumeSave);
      window.removeEventListener("pagehide", resumeSave);
      document.removeEventListener("visibilitychange", visibilitySave);
      if(cloudSaveTimerRef.current) {
        clearTimeout(cloudSaveTimerRef.current);
        cloudSaveTimerRef.current = null;
      }
    };
  }, [state, activeSession?.user?.id, dataLoaded, ownerRecovery?.locked, cloudSaveRetry]);


  /* Stable scheduling model: due PM and Inspection schedules are informational only.
     Work orders are created only by an explicit user action, never by a background React effect. */

  async function restoreRecoveredOwnerWorkspace() {
    if(!ownerRecovery?.locked || !ownerRecovery?.state || !activeUser?.id) return;
    const counts = ownerRecovery.counts || maintForgeWorkspaceCounts(ownerRecovery.state);
    const ok = window.confirm(`Restore this recovered workspace to your owner account?\n\nEquipment: ${counts.equipment||0}\nWork Orders: ${counts.workOrders||0}\nParts: ${counts.parts||0}\nLocations: ${counts.facilities||0}\n\nThe recovery source will not be deleted.`);
    if(!ok) return;
    try {
      setSyncStatus("saving");
      try { localStorage.setItem(`MaintForge_before_owner_recovery_${Date.now()}`, JSON.stringify(state)); } catch(e) {}
      const restored = prepareSharedOrganizationStateForCloudSave({
        ...ownerRecovery.state,
        setupComplete:true,
        ownerUserId:activeUser.id,
        organizationOwnerId:activeUser.id,
        ownerEmail:activeUser.email || ownerRecovery.state.ownerEmail || "",
        organizationOwnerEmail:activeUser.email || ownerRecovery.state.organizationOwnerEmail || "",
        invitedMember:false,
        inviteAccepted:false,
      }, activeUser);
      const { error } = await supabase.from("user_state").upsert({
        user_id:activeUser.id,
        data:restored,
        updated_at:new Date().toISOString(),
      }, { onConflict:"user_id" });
      if(error) throw error;
      try {
        localStorage.setItem("maintforgeState", JSON.stringify(restored));
        localStorage.setItem("maintforgeState:lastUserId", activeUser.id);
      } catch(e) {}
      dispatch({ type:"REPLACE_STATE", payload:ensureCurrentOrganizationAdmin(restored, activeUser) });
      setOwnerRecovery(null);
      setSyncStatus("saved");
      setAuthInfoMsg("✓ Recovered workspace restored to the Account Owner account. Normal cloud saving is active again.");
      setTimeout(()=>setSyncStatus("idle"), 2000);
    } catch(e) {
      console.error("Owner recovery restore failed:", e);
      setSyncStatus("error");
      alert(`Recovery restore failed: ${e?.message || e}. No recovery source was deleted.`);
    }
  }

  function validateEmail(email) {
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
  }

  async function handleLogin() {
    setAuthError(""); setAuthInfoMsg("");
    const email = authEmail.trim();
    if(!email) { setAuthError("Please enter your email."); return; }
    if(!validateEmail(email)) { setAuthError("Please enter a valid email address."); return; }
    if(!authPassword) { setAuthError("Please enter your password."); return; }
    setAuthBusy(true);
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password:authPassword });
      if(error) setAuthError(error.message);
    } finally { setAuthBusy(false); }
  }

  async function handleSignup() {
    setAuthError(""); setAuthInfoMsg("");
    if(!authEmail.trim()) { setAuthError("Please enter your email."); return; }
    if(!validateEmail(authEmail.trim())) { setAuthError("Please enter a valid email address."); return; }
    if(!authPassword) { setAuthError("Please enter a password."); return; }
    if(authPassword.length < 6) { setAuthError("Password must be at least 6 characters."); return; }
    if(authPassword !== authConfirmPassword) { setAuthError("Passwords do not match."); return; }
    try { localStorage.removeItem("maintforgeState"); localStorage.removeItem("maintforgeState:lastUserId"); } catch(e) {}
    setAuthBusy(true);
    const { error, data } = await supabase.auth.signUp({
      email: authEmail.trim(),
      password: authPassword,
      options: { data:{ winMaintenanceNewAccount:true } },
    });
    setAuthBusy(false);
    if (error) {
      setAuthError(error.message);
    } else if (data.user && !data.session) {
      setAuthInfoMsg(manualInviteInfo?.token ? "✓ Account created! Check your email to confirm your address, then come back to this invite link or sign in with this email." : "✓ Account created! Check your email to confirm your address, then log in.");
      setAuthMode("login");
      setAuthPassword(""); setAuthConfirmPassword("");
    } else {
      setAuthInfoMsg(manualInviteInfo?.token ? "✓ Account created and signed in! Connecting you to the invited organization..." : "✓ Account created and signed in!");
    }
  }

  async function acceptInviteInfoForSignedInUser(inviteInfo) {
    if(!session?.user) return false;
    const clean = cleanInviteInfo({ ...inviteInfo, email:inviteInfo?.email || session.user.email });
    if(!clean?.token) { setInviteCodeError("Enter a valid invite code."); return false; }
    const invitedEmail = normalizeEmail(clean.email || "");
    const signedInEmail = normalizeEmail(session.user.email || "");
    if(invitedEmail && signedInEmail && invitedEmail !== signedInEmail) {
      setInviteCodeError(`This invite was created for ${invitedEmail}, but you are signed in as ${signedInEmail}.`);
      return false;
    }
    setInviteCodeBusy(true);
    setInviteCodeError("");
    try {
      const inviteMatch = await resolveInviteToOrganizationState(clean, session.user);
      if(inviteMatch?.error && !inviteMatch?.invite) {
        const msg = String(inviteMatch.error?.message || inviteMatch.error || "");
        setInviteCodeError(msg.includes("INVITE_EMAIL_MISMATCH") ? "This invite code belongs to a different email. Sign in with the exact invited email." : msg.includes("INVITE_NOT_FOUND") ? "Invite code was not found in the database or legacy pending invites. Create a fresh invite after running the updated Supabase SQL." : `Invite connection failed: ${msg}`);
        return false;
      }
      if(!inviteMatch?.invite) {
        setInviteCodeError("Invite code was not found. Create a fresh invite after running the updated Supabase SQL, then use the code shown in Pending Invite Records.");
        return false;
      }
      const acceptedState = applyInviteToOrganizationState({ ...inviteMatch.ownerState, ownerUserId:inviteMatch.ownerUserId }, inviteMatch.invite, session.user);
      const invitedUiState = {
        ...acceptedState,
        setupComplete:true,
        invitedMember:true,
        inviteAccepted:true,
        personalWorkspaceCleared:true,
        inviteConnectionError:null,
        acceptedOrganizationOwnerId:inviteMatch.ownerUserId,
      };
      await saveOrganizationInviteAcceptance(inviteMatch.ownerUserId, prepareSharedOrganizationStateForCloudSave(acceptedState, null));
      await saveInvitePointerForUser(session.user.id, inviteMatch.ownerUserId, session.user.email, inviteMatch.invite);
      await markInviteAccessAccepted(inviteMatch.invite?.token || clean.token, session.user);
      clearPendingInviteInfo();
      try { localStorage.removeItem("maintforgeState"); localStorage.removeItem("maintforgeState:lastUserId"); } catch(e) {}
      dispatch({ type:"REPLACE_STATE", payload:invitedUiState });
      setInviteCodeInput("");
      setAuthInfoMsg(`✓ Invite accepted. You are connected to ${acceptedState.settings?.companyName || acceptedState.organization?.name || inviteMatch.invite.organizationName || "the organization"} as ${roleLabel(acceptedState.userRole)}.`);
      return true;
    } catch(e) {
      console.error("Manual invite code acceptance failed:", e);
      setInviteCodeError("The invite code could not be connected. Check the code or ask for a fresh invite.");
      return false;
    } finally {
      setInviteCodeBusy(false);
    }
  }

  async function handleInviteCodeSubmit() {
    setInviteCodeError("");
    const clean = inviteInfoFromManualEntry(inviteCodeInput, session?.user?.email || authEmail);
    if(!clean?.token) { setInviteCodeError("Enter an invite code or paste the invite link."); return; }
    if(session?.user) {
      await acceptInviteInfoForSignedInUser(clean);
      return;
    }
    savePendingInviteInfo(clean);
    setManualInviteInfo(clean);
    if(clean.email) setAuthEmail(clean.email);
    setAuthMode("login");
    setAuthInfoMsg("Invite code saved. Sign in with the invited email to join the organization/facility.");
  }

  function InviteCodeJoinPanel({ compact=false }={}) {
    return (
      <div style={{ padding:compact?10:14, border:`1px solid ${compact?"#475569":T.border}`, borderRadius:compact?8:14, background:compact?"#111827":T.surface, marginTop:compact?12:0, marginBottom:compact?0:14 }}>
        <div style={{ fontSize:compact?12:14, fontWeight:900, color:compact?"#e5e7eb":T.text, marginBottom:6 }}>Join with Invite Code</div>
        <div style={{ fontSize:compact?11:12, color:compact?"#9ca3af":T.subtext, lineHeight:1.4, marginBottom:8 }}>
          Existing users can enter the invite code here. This links the account to the invited organization and assigned facility/facilities.
        </div>
        <div style={{ display:"flex", gap:8, flexWrap:"wrap" }}>
          <input
            value={inviteCodeInput}
            onChange={e=>{ setInviteCodeInput(e.target.value); setInviteCodeError(""); }}
            placeholder="Paste invite code or invite link"
            style={{ flex:"1 1 240px", minWidth:0, padding:"11px 12px", borderRadius:8, border:`1px solid ${compact?"#374151":T.border}`, background:compact?"#0f172a":T.card, color:compact?"white":T.text, fontSize:13, outline:"none", fontFamily:T.sans }}
            onKeyDown={e=>{ if(e.key==="Enter") handleInviteCodeSubmit(); }}
            disabled={inviteCodeBusy}
          />
          <button
            onClick={handleInviteCodeSubmit}
            disabled={inviteCodeBusy}
            style={{ padding:"11px 14px", borderRadius:8, border:"none", cursor:inviteCodeBusy?"wait":"pointer", background:inviteCodeBusy?"#64748b":"#2563eb", color:"white", fontWeight:900, fontSize:12, fontFamily:T.sans }}
          >{inviteCodeBusy ? "Connecting..." : "Join"}</button>
        </div>
        {inviteCodeError && <div style={{ marginTop:8, color:compact?"#fca5a5":T.red, fontSize:12, lineHeight:1.35 }}>⚠ {inviteCodeError}</div>}
      </div>
    );
  }

  function switchAuthMode(mode) {
    setAuthMode(mode);
    setAuthError(""); setAuthInfoMsg("");
    setAuthPassword(""); setAuthConfirmPassword("");
  }

  async function handleLogout() {
    try { localStorage.removeItem("maintforgeState"); } catch(e) {}
    setAppSession(null);
    await supabase.auth.signOut();
  }

  const [tab, setTab]       = useState(() => readMFLocal(MF_LAST_TAB_KEY, "dashboard") || "dashboard");
  const [menuOpen, setMenuOpen]           = useState(false);
  const [showSettings, setShowSettings]   = useState(false);
  const [showHelp, setShowHelp]           = useState(false);
  const [pendingWORequest, setPendingWORequest] = useState(null);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if(!params.get("woRequest") && tab) writeMFLocal(MF_LAST_TAB_KEY, tab);
    } catch(e) {
      if(tab) writeMFLocal(MF_LAST_TAB_KEY, tab);
    }
  }, [tab]);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
    } catch(e) {}
  }, []);

  const profile      = state.profile || {};
  const settings     = state.settings || {};
  const companyName  = settings.companyName || "MaintForge";
  const maintLocations = normalizeMaintForgeLocations(state);

  useEffect(() => {
    if(!dataLoaded || !activeSession) return;
    const savedLocationId = readMFLocal(MF_LAST_FACILITY_KEY, "");
    const role = normalizeRole(state.userRole || "viewer");
    const assignedIds = invitedUserLocationIdsFrom({ facilityIds:state.userLocationIds });
    const isOrgAdmin = isOrganizationAdminRole(role);
    const isValidLocation = savedLocationId === "__all" || maintLocations.some(l => l.id === savedLocationId);
    if(isOrgAdmin) {
      if(savedLocationId && isValidLocation && savedLocationId !== (state.activeLocationId || "__all")) {
        dispatch({ type:"SET_ACTIVE_LOCATION", payload:savedLocationId });
      }
      return;
    }
    const fallbackAssigned = assignedIds[0] || "";
    const currentAllowed = state.activeLocationId && state.activeLocationId !== "__all" && assignedIds.includes(String(state.activeLocationId));
    const savedAllowed = savedLocationId && savedLocationId !== "__all" && assignedIds.includes(String(savedLocationId));
    const nextLocation = savedAllowed ? savedLocationId : (currentAllowed ? state.activeLocationId : fallbackAssigned);
    if(nextLocation && nextLocation !== (state.activeLocationId || "__all")) {
      dispatch({ type:"SET_ACTIVE_LOCATION", payload:nextLocation });
    }
  }, [dataLoaded, activeSession?.user?.id, maintLocations.length, state.userRole, JSON.stringify(state.userLocationIds||[])]);

  useEffect(() => {
    if(!dataLoaded || !activeSession) return;
    writeMFLocal(MF_LAST_FACILITY_KEY, state.activeLocationId || "__all");
  }, [dataLoaded, activeSession?.user?.id, state.activeLocationId]);

  useEffect(()=>{
    if(!dataLoaded || !activeSession || ownerRecovery?.locked)return;
    const refresh=()=>dispatch({type:"SYNC_MANUAL_PM_WARNINGS",payload:localPMDate()});
    refresh();
    const timer=setInterval(refresh,60000);
    window.addEventListener("focus",refresh);
    return ()=>{clearInterval(timer);window.removeEventListener("focus",refresh);};
  },[dataLoaded,activeSession?.user?.id,ownerRecovery?.locked,state.equipment,state.usageLogs]);

  const activeLocationLabel = locationNameForId(state, state.activeLocationId || "__all");
  const visibleState = scopedStateForActiveLocation(state);

  useEffect(() => {
    if(!dataLoaded || !activeSession) return;
    const primaryLocation = legacyPrimaryLocationForState(state);
    if(!primaryLocation?.id) return;
    const needsRepair = countLegacyUnassignedRecords(state).total > 0 ||
      (state.activeLocationId === primaryLocation.id && (visibleState.equipment||[]).length === 0 && (state.equipment||[]).length > 0);
    if(needsRepair && !state.legacyRepairNote?.singleLocationMigration) {
      dispatch({ type:"MIGRATE_LEGACY_TO_SINGLE_LOCATION" });
    }
  }, [dataLoaded, activeSession?.user?.id, state.activeLocationId, state.equipment?.length, state.workOrders?.length, state.locations?.length]);

  const initials = profile.firstName&&profile.lastName ? `${profile.firstName[0]}${profile.lastName[0]}`.toUpperCase() : "JM";
  const displayName = profile.firstName ? `${profile.firstName} ${profile.lastName}` : "J. Martinez";

  const pages = {
    dashboard:        <Dashboard key={recoveryScope} preferenceKey={"maintforge.dashboard.v2:"+recoveryScope}        state={visibleState} dispatch={dispatch} setTab={setTab} onSettings={()=>setShowSettings(true)} />,
    workorders:       <WorkOrders key={recoveryScope} draftScope={recoveryScope} syncStatus={syncStatus} lastSaveError={lastSaveError} onRetrySave={()=>setCloudSaveRetry(value=>value+1)} state={visibleState} dispatch={dispatch} woSettings={state.woSettings} initialWORequest={pendingWORequest} onConsumeWORequest={()=>setPendingWORequest(null)} />,
    inspections:      <Inspections      state={visibleState} dispatch={dispatch} />,
    equipment:        <Equipment        state={visibleState} dispatch={dispatch} onCreateAttachmentWO={(request)=>{ setPendingWORequest(request); setTab("workorders"); }} />,
    parts:            <Parts            state={visibleState} dispatch={dispatch} />,
    pm:               <PM key={recoveryScope} draftScope={recoveryScope} state={visibleState} dispatch={dispatch} syncStatus={syncStatus} lastSaveError={lastSaveError} onRetrySave={()=>setCloudSaveRetry(value=>value+1)} />,
    usage:            <UsageTracking key={recoveryScope} draftScope={recoveryScope} state={visibleState} dispatch={dispatch} syncStatus={syncStatus} lastSaveError={lastSaveError} onRetrySave={()=>setCloudSaveRetry(value=>value+1)} />,
    fuel:             <FuelTracking     state={visibleState} dispatch={dispatch} />,
    spending:         <Spending         state={visibleState} />,
    performance:      <PerformanceActivity state={state} />,
    inventory:        <EquipmentInventory state={visibleState} dispatch={dispatch} />,
    reports_deadline: <ReportDeadline   state={visibleState} />,
    reports_parts_inv:<ReportPartsInv   state={visibleState} />,
    reports_pm_schedule: <ReportPMSchedule state={visibleState} />,
    reports_pm:       <ReportPM         state={visibleState} />,
    reports_usage:    <ReportUsage      state={visibleState} />,
    reports_fuel:     <ReportFuel       state={visibleState} />,
    reports_spending: <ReportSpending   state={visibleState} />,
    reports_combined: <ReportCombined   state={visibleState} />,
  };

  useEffect(() => {
    if(!pages[tab]) setTab("dashboard");
  }, [tab]);

  const selectedTheme = state.settings?.theme || "light";
  const effectiveTheme = getEffectiveThemeMode(selectedTheme);
  applyThemeMode(effectiveTheme);

  const setThemePreference = (theme) => {
    dispatch({ type:"UPDATE_SETTINGS", payload:{ ...(state.settings || {}), theme } });
  };

  const cycleThemePreference = () => {
    const order = ["light", "dark", "system"];
    const next = order[(order.indexOf(selectedTheme) + 1) % order.length] || "light";
    setThemePreference(next);
  };

  if (publicWORequestMode) {
    if(publicPortalLoading) return <div style={{ padding:40, fontSize:20, fontFamily:T.sans }}>Loading request form...</div>;
    if(!publicPortal) {
      const token = getWORequestPortalToken();
      const fallbackLocation = getWORequestUrlParam("facility") || "Location";
      const fallbackOwner = getWORequestUrlParam("owner") || "";
      const fallbackPortal = fallbackOwner ? {
        token,
        owner_user_id:fallbackOwner,
        facility:fallbackLocation,
        company_name:"MaintForge",
        equipment_json:[],
        fallback:true,
      } : null;
      if(fallbackPortal) return <div style={{ minHeight:"100vh", background:T.bg, padding:16 }}><WorkOrderRequests state={{...INIT, settings:{ companyName:"MaintForge", locations:[fallbackLocation], facilityQrIds:{ [fallbackLocation]:token } }, equipment:[], workOrderRequests:[]}} dispatch={()=>{}} session={null} publicPortal={fallbackPortal} publicMode={true} /></div>;
      return <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", padding:18, fontFamily:T.sans, background:T.bg, color:T.text }}><div style={{ maxWidth:520, background:T.card, border:`1px solid ${T.border}`, borderRadius:16, padding:20, textAlign:"center" }}><h2>Request link not active</h2><p>This QR code has not been activated by maintenance yet.</p></div></div>;
    }
    return <div style={{ minHeight:"100vh", background:T.bg, padding:16 }}><WorkOrderRequests state={{...INIT, settings:{ companyName:publicPortal.company_name || "MaintForge", locations:[publicPortal.facility], facilityQrIds:{ [publicPortal.facility]:getWORequestPortalToken() } }, equipment:publicPortal.equipment_json || [], workOrderRequests:[]}} dispatch={()=>{}} session={null} publicPortal={publicPortal} publicMode={true} /></div>;
  }

  if (authLoading) {
    return <div style={{ padding:40, fontSize:20, fontFamily:T.sans }}>Loading...</div>;
  }

  if (!activeSession) {
    const isSignup = authMode==="signup";
    return (
      <div style={{
        minHeight:"100vh",
        display:"flex",
        alignItems:"center",
        justifyContent:"center",
        background:"linear-gradient(135deg, #0f172a 0%, #1e293b 100%)",
        color:"white",
        fontFamily:T.sans,
        padding:16,
      }}>
        <div style={{
          width:420,
          maxWidth:"100%",
          background:"#1f2937",
          padding:32,
          borderRadius:14,
          boxShadow:"0 20px 60px rgba(0,0,0,.4)",
          border:"1px solid #374151",
        }}>
          {/* Header */}
          <div style={{ textAlign:"center", marginBottom:22 }}>
            <img src={MAINTFORGE_DEFAULT_LOGO} alt="MaintForge" style={{width:92,height:92,objectFit:"contain",marginBottom:10,filter:"drop-shadow(0 8px 18px rgba(249,115,22,.22))"}} />
            <h1 style={{ margin:0, fontSize:24, fontWeight:700 }}>MaintForge</h1>
            <p style={{ opacity:.65, margin:"6px 0 0", fontSize:13 }}>
              {isSignup ? "Maintenance management made simple" : "Sign in to your company account"}
            </p>
          </div>

          {isSignup && (
            <div style={{ padding:"10px 12px", background:"#111827", border:"1px solid #374151", borderRadius:8, marginBottom:14, fontSize:13, color:"#cbd5e1", lineHeight:1.45 }}>
              Create your account, then add your company information and logo. Setup takes about a minute.
            </div>
          )}

          {/* Sign-in stays as the default path. Owner creation is secondary so assigned users are not pushed into setup. */}
          <div style={{ display:"flex", background:"#111827", borderRadius:8, padding:4, marginBottom:20 }}>
            <button
              onClick={()=>switchAuthMode("login")}
              style={{
                flex:1, padding:"10px", borderRadius:6, border:"none", cursor:"pointer",
                background: !isSignup ? "#3b82f6" : "transparent",
                color: !isSignup ? "white" : "#9ca3af",
                fontWeight:600, fontSize:13, transition:"all .15s"
              }}>
              Sign In
            </button>
            <button
              onClick={()=>switchAuthMode("signup")}
              style={{
                flex:1, padding:"10px", borderRadius:6, border:"none", cursor:"pointer",
                background: isSignup ? "#3b82f6" : "transparent",
                color: isSignup ? "white" : "#9ca3af",
                fontWeight:600, fontSize:13, transition:"all .15s"
              }}>
              Create Account
            </button>
          </div>

          {/* Info / Error messages */}
          {authInfoMsg && (
            <div style={{ padding:"10px 12px", background:"#065f46", border:"1px solid #10b981", borderRadius:6, marginBottom:14, fontSize:13 }}>
              {authInfoMsg}
            </div>
          )}
          {authError && (
            <div style={{ padding:"10px 12px", background:"#7f1d1d", border:"1px solid #ef4444", borderRadius:6, marginBottom:14, fontSize:13 }}>
              ⚠ {authError}
            </div>
          )}

          {/* Email / existing username */}
          <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#9ca3af", marginBottom:5 }}>Email</label>
          <input
            type="text"
            placeholder={isSignup ? "you@company.com" : "you@company.com"}
            value={authEmail}
            onChange={(e)=>{ setAuthEmail(e.target.value); setAuthError(""); }}
            onKeyDown={(e)=>{ if(e.key==="Enter") (isSignup?handleSignup:handleLogin)(); }}
            disabled={authBusy}
            style={{
              width:"100%", padding:"12px 14px", marginBottom:14, borderRadius:7,
              border:"1px solid #374151", background:"#111827", color:"white",
              fontSize:14, outline:"none", fontFamily:T.sans,
            }}
          />

          {/* Password */}
          <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#9ca3af", marginBottom:5 }}>
            Password {isSignup && <span style={{ fontWeight:400, opacity:.7 }}>(min 6 characters)</span>}
          </label>
          <input
            type="password"
            placeholder={isSignup ? "Choose a password" : "Your password"}
            value={authPassword}
            onChange={(e)=>{ setAuthPassword(e.target.value); setAuthError(""); }}
            onKeyDown={(e)=>{ if(e.key==="Enter") (isSignup?handleSignup:handleLogin)(); }}
            disabled={authBusy}
            style={{
              width:"100%", padding:"12px 14px", marginBottom:14, borderRadius:7,
              border:"1px solid #374151", background:"#111827", color:"white",
              fontSize:14, outline:"none", fontFamily:T.sans,
            }}
          />

          {/* Confirm Password — only on signup */}
          {isSignup && (
            <>
              <label style={{ display:"block", fontSize:12, fontWeight:600, color:"#9ca3af", marginBottom:5 }}>Confirm Password</label>
              <input
                type="password"
                placeholder="Re-enter your password"
                value={authConfirmPassword}
                onChange={(e)=>{ setAuthConfirmPassword(e.target.value); setAuthError(""); }}
                onKeyDown={(e)=>{ if(e.key==="Enter") handleSignup(); }}
                disabled={authBusy}
                style={{
                  width:"100%", padding:"12px 14px", marginBottom:14, borderRadius:7,
                  border:"1px solid #374151", background:"#111827", color:"white",
                  fontSize:14, outline:"none", fontFamily:T.sans,
                }}
              />
            </>
          )}

          {/* Submit button */}
          <button
            onClick={isSignup ? handleSignup : handleLogin}
            disabled={authBusy}
            style={{
              width:"100%", padding:"13px", borderRadius:8, border:"none",
              cursor: authBusy ? "wait" : "pointer", fontWeight:700, fontSize:14,
              background: authBusy ? "#475569" : "#3b82f6",
              color:"white", marginTop:6, fontFamily:T.sans,
              transition:"background .15s",
            }}>
            {authBusy ? "Please wait..." : (isSignup ? "Create Account" : "Sign In")}
          </button>

          {/* Footer toggle hint */}
          <div style={{ textAlign:"center", marginTop:16, fontSize:13, color:"#9ca3af" }}>
            {isSignup ? (
              <>Already have an account?{" "}
                <button onClick={()=>switchAuthMode("login")} style={{ background:"none", border:"none", color:"#60a5fa", cursor:"pointer", fontWeight:600, padding:0, fontSize:13 }}>
                  Sign in
                </button>
              </>
            ) : (
              <>New to MaintForge?{" "}
                <button onClick={()=>switchAuthMode("signup")} style={{ background:"none", border:"none", color:"#60a5fa", cursor:"pointer", fontWeight:600, padding:0, fontSize:13 }}>
                  Create account
                </button>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* First-run setup wizard */
  /* While Supabase loads the user's data, show a brief loading screen */
  if (activeSession && !dataLoaded) {
    return (
      <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:T.bg, fontFamily:T.sans, color:T.text }}>
        <div style={{ textAlign:"center" }}>
          <div style={{ fontSize:32, marginBottom:12 }}>⟳</div>
          <div style={{ fontSize:14, color:T.muted }}>Loading your data from the cloud...</div>
        </div>
      </div>
    );
  }


  /* First-run setup wizard */
  if (activeSession && !dataLoaded) {
    return (
      <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:T.bg, fontFamily:T.sans, color:T.text }}>
        <div style={{ textAlign:"center" }}>
          <div style={{ fontSize:32, marginBottom:12 }}>⟳</div>
          <div style={{ fontSize:14, color:T.muted }}>Loading your data from the cloud...</div>
        </div>
      </div>
    );
  }

  if(state.inviteConnectionError) {
    return (
      <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:T.bg, color:T.text, fontFamily:T.sans, padding:20 }}>
        <div style={{ width:"100%", maxWidth:620, border:`1px solid ${T.border}`, borderRadius:16, background:T.card, boxShadow:T.shadow, padding:22 }}>
          <div style={{ fontSize:34, marginBottom:8 }}>⚠️</div>
          <h1 style={{ margin:"0 0 8px", fontSize:22 }}>Account connection needed</h1>
          <p style={{ margin:"0 0 14px", color:T.subtext, lineHeight:1.5 }}>{state.inviteConnectionError}</p>
          <div style={{ padding:12, border:`1px solid ${T.border}`, borderRadius:12, background:T.surface, color:T.subtext, fontSize:13, lineHeight:1.45, marginBottom:14 }}>
            Your existing records have not been replaced. Refresh once; if the message remains, sign out and sign back in.
          </div>
          <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
            <Btn onClick={async()=>{ clearPendingInviteInfo(); try { await supabase.auth.signOut(); } catch(e) {} setAppSession(null); setDataLoaded(false); setAuthMode("login"); setAuthPassword(""); setAuthConfirmPassword(""); dispatch({ type:"REPLACE_STATE", payload:blankUserState() }); }}>Sign Out / Go to Login</Btn>
            <Btn variant="secondary" onClick={()=>{ clearPendingInviteInfo(); window.location.href = window.location.origin + window.location.pathname; }}>Refresh</Btn>
          </div>
        </div>
      </div>
    );
  }

  if(!state.setupComplete) {
    if(showOwnerSetup) {
      return (
        <div style={{ minHeight:"100vh", background:T.bg }}>
          <SetupWizard onComplete={async(setupData)=>{
            dispatch({type:"COMPLETE_SETUP",payload:setupData});
            setShowOwnerSetup(false);
            try {
              const currentMeta = activeUser?.user_metadata || {};
              await supabase.auth.updateUser({ data:{ ...currentMeta, winMaintenanceNewAccount:false } });
            } catch(e) { console.warn("Could not clear first-run account marker:", e); }
          }} />
        </div>
      );
    }
    return (
      <div style={{ minHeight:"100vh", display:"flex", alignItems:"center", justifyContent:"center", background:T.bg, color:T.text, fontFamily:T.sans, padding:20 }}>
        <div style={{ width:"100%", maxWidth:560, background:T.card, border:`1px solid ${T.border}`, borderRadius:18, boxShadow:T.shadow, padding:24 }}>
          <div style={{ fontSize:38, marginBottom:10 }}>🔐</div>
          <h1 style={{ margin:"0 0 8px", fontSize:24 }}>Welcome to MaintForge</h1>
          <p style={{ margin:"0 0 14px", color:T.subtext, lineHeight:1.5 }}>
            This account is ready for its first-time setup. Add your company details and you can start managing equipment and work orders right away.
          </p>
          <div style={{ padding:12, border:`1px solid ${T.border}`, borderRadius:12, background:T.surface, color:T.subtext, fontSize:13, lineHeight:1.45, marginBottom:16 }}>
            One account. One company. Simple setup. You can change these details later in Settings.
          </div>
          <div style={{ display:"flex", gap:10, flexWrap:"wrap" }}>
            <Btn onClick={async()=>{ try { await supabase.auth.signOut(); } catch(e) {} setAppSession(null); setDataLoaded(false); setAuthMode("login"); setAuthPassword(""); setAuthConfirmPassword(""); dispatch({ type:"REPLACE_STATE", payload:blankUserState() }); }}>Sign Out / Go to Login</Btn>
            <Btn variant="secondary" onClick={()=>setShowOwnerSetup(true)}>Set Up MaintForge</Btn>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="mf-app" data-theme={effectiveTheme} style={{ minHeight:"100vh", background:T.bg, color:T.text, fontFamily:T.sans }}>
      {cloudWriteBlocked && (
        <div style={{ margin:"10px 16px 0", padding:"10px 12px", border:"1px solid #b45309", borderRadius:10, background:"#fff7ed", color:"#7c2d12", fontSize:12, lineHeight:1.4 }}>
          <b>🛡️ Data Guard blocked a destructive cloud save.</b> The existing Supabase workspace was preserved and automatic cloud saving is paused for this session. Open Admin Center → Data Safety and verify the loaded data before doing anything destructive.
        </div>
      )}

      {ownerRecovery?.status === "preview" && (
        <div style={{ position:"sticky", top:0, zIndex:9999, padding:"12px 16px", background:"#fff7ed", color:"#9a3412", borderBottom:"2px solid #fb923c", fontFamily:T.sans }}>
          <div style={{ maxWidth:1200, margin:"0 auto", display:"flex", alignItems:"center", justifyContent:"space-between", gap:12, flexWrap:"wrap" }}>
            <div>
              <div style={{ fontWeight:900 }}>⚠ Owner workspace recovered — READ ONLY</div>
              <div style={{ fontSize:12, marginTop:3 }}>
                Source: {ownerRecovery.source === "cloud" ? "historical cloud row" : "browser recovery copy"} · {ownerRecovery.counts?.equipment||0} equipment · {ownerRecovery.counts?.workOrders||0} work orders · {ownerRecovery.counts?.parts||0} parts · {ownerRecovery.counts?.facilities||0} locations. Automatic cloud saving is OFF. Verify your records first.
              </div>
            </div>
            <Btn onClick={restoreRecoveredOwnerWorkspace}>Restore This Workspace to Owner Account</Btn>
          </div>
        </div>
      )}
      <style>{`
        .mf-inspection-detail-mobile {display:none;}

        * { box-sizing:border-box; }
        html { -webkit-text-size-adjust:100%; text-size-adjust:100%; }
        body { margin:0; background:${T.bg}; color:${T.text}; overscroll-behavior-y:none; }
        .mf-app { width:100%; min-width:0; overflow-x:hidden; }
        .mf-card { transition:box-shadow .18s ease, transform .18s ease, border-color .18s ease; }
        .mf-card:focus-within { border-color:${T.accent}; box-shadow:0 0 0 3px ${T.accentLt}, ${T.shadow}; }
        .mf-btn { -webkit-tap-highlight-color:transparent; user-select:none; touch-action:manipulation; }
        .mf-btn:active { transform:translateY(1px); }
        .mf-section-heading, .mf-section-heading * { min-width:0; }
        .mf-section-heading p { line-height:1.45; }
        img, svg, canvas, video { max-width:100%; height:auto; }
        input, select, textarea, button { max-width:100%; }
        textarea { resize:vertical; line-height:1.45; }
        /* Modern responsive UI polish - visual only, no data/auth logic changes */
        * { box-sizing:border-box; }
        html { -webkit-text-size-adjust:100%; }
        body { background:${T.bg} !important; }
        .mf-main { background:linear-gradient(180deg, ${T.bg} 0%, ${T.surface} 100%) !important; }
        .mf-card { border-radius:20px !important; box-shadow:0 10px 30px rgba(15,23,42,.07) !important; border-color:${T.border} !important; }
        .mf-card:hover { box-shadow:0 14px 38px rgba(15,23,42,.09) !important; }
        .mf-btn, button { touch-action:manipulation; -webkit-tap-highlight-color:transparent; }
        .mf-btn { border-radius:14px !important; min-height:44px; white-space:normal; text-align:center; }
        input, select, textarea { font-size:16px; max-width:100%; }
        textarea { line-height:1.45; }
        table { border-collapse:separate !important; border-spacing:0 !important; width:100%; }
        th { background:${T.grayLt}; font-size:12px !important; text-transform:uppercase; letter-spacing:.04em; }
        td, th { vertical-align:top; }
        td, th, label, p, span, div { overflow-wrap:anywhere; }
        .mf-modal-panel { display:flex !important; flex-direction:column !important; overflow:hidden !important; }
        .mf-modal-body { flex:1 1 auto !important; overflow:auto !important; -webkit-overflow-scrolling:touch; }
        .mf-admin-shell { height:min(72vh, 760px); overflow:hidden; }
        .mf-admin-nav { height:100%; }
        .mf-admin-nav button { transition:transform .12s ease, box-shadow .12s ease, border-color .12s ease; }
        .mf-admin-nav button:hover { transform:translateY(-1px); box-shadow:0 8px 20px rgba(15,23,42,.08); border-color:${T.accent} !important; }
        .mf-admin-content { height:100%; padding-bottom:8px; scroll-padding-top:12px; }
        .mf-admin-footer { position:static !important; flex-shrink:0; }
        .mf-admin-footer-actions .mf-btn { min-width:132px; }
        .mf-admin-content > div { min-width:0; }
        .mf-admin-content [style*="grid-template-columns"] { min-width:0; }
        .mf-admin-content label, .mf-admin-content p, .mf-admin-content div, .mf-admin-content span { overflow-wrap:anywhere; }
        #root { width:100%; min-width:0; }
        table { width:100%; }
        input, select, textarea { background:${T.surface} !important; color:${T.text} !important; border-color:${T.border} !important; caret-color:${T.text}; }
        input::placeholder, textarea::placeholder { color:${T.muted} !important; opacity:.9; }
        option { background:${T.surface}; color:${T.text}; }
        button { color:inherit; }
        [data-theme="dark"] table, [data-theme="dark"] th, [data-theme="dark"] td { border-color:${T.border} !important; }
        [data-theme="dark"] th { background:${T.grayLt} !important; color:${T.subtext} !important; }
        [data-theme="dark"] td { color:${T.text}; }
        [data-theme="dark"] tr:hover { background:${T.accentLt} !important; }
        [data-theme="dark"] a { color:${T.accent}; }

        /* Desktop 100% browser-zoom fit: compact the application itself rather than
           depending on users to zoom their browser out. Mobile keeps its dedicated rules. */
        @media (min-width: 769px) {
          .mf-main { padding:14px clamp(10px, 1.35vw, 20px) !important; overflow-x:hidden !important; }
          .mf-main > div:first-child { margin-bottom:14px !important; }
          .mf-main h1 { font-size:21px !important; }
          .mf-card { padding:14px !important; border-radius:9px !important; }
          .mf-section-heading { margin-bottom:10px !important; gap:8px !important; }
          .mf-main table { width:100% !important; max-width:100% !important; }
          .mf-main th, .mf-main td { padding:6px 8px !important; font-size:11.5px !important; }
          .mf-main th { white-space:normal !important; line-height:1.2 !important; }
          .mf-main td { line-height:1.3 !important; }
          .mf-main input, .mf-main select, .mf-main textarea { font-size:12px !important; padding:7px 9px !important; }
          .mf-main .mf-btn, .mf-main button { font-size:12px; }
          .mf-main [style*="gap: 16"], .mf-main [style*="gap:16"] { gap:10px !important; }
          .mf-main [style*="padding: 20"], .mf-main [style*="padding:20"] { padding:14px !important; }
          .mf-main [style*="padding: 24"], .mf-main [style*="padding:24"] { padding:16px !important; }
        }

        /* Dark mode deep cleanup: catch old hard-coded light panels that were left behind */
        [data-theme="dark"] [style*="background:#fff"],
        [data-theme="dark"] [style*="background: #fff"],
        [data-theme="dark"] [style*="background:#ffffff"],
        [data-theme="dark"] [style*="background: #ffffff"],
        [data-theme="dark"] [style*="background:white"],
        [data-theme="dark"] [style*="background: white"] { background:${T.card} !important; color:${T.text} !important; }

        [data-theme="dark"] [style*="background:#f9fafb"],
        [data-theme="dark"] [style*="background: #f9fafb"],
        [data-theme="dark"] [style*="background:#f3f4f6"],
        [data-theme="dark"] [style*="background: #f3f4f6"],
        [data-theme="dark"] [style*="background:#f8fafc"],
        [data-theme="dark"] [style*="background: #f8fafc"],
        [data-theme="dark"] [style*="background:#f0f8ff"],
        [data-theme="dark"] [style*="background: #f0f8ff"] { background:${T.grayLt} !important; color:${T.text} !important; }

        [data-theme="dark"] [style*="background:#fff5f5"],
        [data-theme="dark"] [style*="background: #fff5f5"],
        [data-theme="dark"] [style*="background:#fef2f2"],
        [data-theme="dark"] [style*="background: #fef2f2"],
        [data-theme="dark"] [style*="background:#fee2e2"],
        [data-theme="dark"] [style*="background: #fee2e2"] { background:${T.redLt} !important; color:${T.red} !important; }

        [data-theme="dark"] [style*="background:#fffbeb"],
        [data-theme="dark"] [style*="background: #fffbeb"],
        [data-theme="dark"] [style*="background:#fef3c7"],
        [data-theme="dark"] [style*="background: #fef3c7"],
        [data-theme="dark"] [style*="background:#fff7ed"],
        [data-theme="dark"] [style*="background: #fff7ed"] { background:${T.amberLt} !important; color:${T.amber} !important; }

        [data-theme="dark"] [style*="background:#ecfdf5"],
        [data-theme="dark"] [style*="background: #ecfdf5"],
        [data-theme="dark"] [style*="background:#f0fdf4"],
        [data-theme="dark"] [style*="background: #f0fdf4"],
        [data-theme="dark"] [style*="background:#dcfce7"],
        [data-theme="dark"] [style*="background: #dcfce7"] { background:${T.greenLt} !important; color:${T.green} !important; }

        [data-theme="dark"] [style*="background:#eff6ff"],
        [data-theme="dark"] [style*="background: #eff6ff"],
        [data-theme="dark"] [style*="background:#e8f0fe"],
        [data-theme="dark"] [style*="background: #e8f0fe"],
        [data-theme="dark"] [style*="background:#dbeafe"],
        [data-theme="dark"] [style*="background: #dbeafe"] { background:${T.accentLt} !important; color:${T.accent} !important; }

        [data-theme="dark"] [style*="background:#faf5ff"],
        [data-theme="dark"] [style*="background: #faf5ff"] { background:#2e1f45 !important; color:#d8b4fe !important; }

        [data-theme="dark"] [style*="color:#111"],
        [data-theme="dark"] [style*="color: #111"],
        [data-theme="dark"] [style*="color:#111827"],
        [data-theme="dark"] [style*="color: #111827"],
        [data-theme="dark"] [style*="color:#1f2937"],
        [data-theme="dark"] [style*="color: #1f2937"] { color:${T.text} !important; }

        [data-theme="dark"] [style*="color:#666"],
        [data-theme="dark"] [style*="color: #666"],
        [data-theme="dark"] [style*="color:#667085"],
        [data-theme="dark"] [style*="color: #667085"],
        [data-theme="dark"] [style*="color:#6b7280"],
        [data-theme="dark"] [style*="color: #6b7280"] { color:${T.muted} !important; }


        [data-theme="dark"] [style*="background: rgb(255, 255, 255)"],
        [data-theme="dark"] [style*="background:rgb(255, 255, 255)"] { background:${T.card} !important; color:${T.text} !important; }
        [data-theme="dark"] [style*="background: rgb(255, 251, 235)"],
        [data-theme="dark"] [style*="background:rgb(255, 251, 235)"] { background:${T.amberLt} !important; color:${T.amber} !important; }
        [data-theme="dark"] [style*="background: rgb(255, 245, 245)"],
        [data-theme="dark"] [style*="background:rgb(255, 245, 245)"] { background:${T.redLt} !important; color:${T.red} !important; }
        [data-theme="dark"] [style*="background: rgb(219, 234, 254)"],
        [data-theme="dark"] [style*="background:rgb(219, 234, 254)"] { background:${T.accentLt} !important; color:${T.accent} !important; }

        [data-theme="dark"] input[type="date"]::-webkit-calendar-picker-indicator { filter:invert(1); opacity:.85; }
        [data-theme="dark"] input[type="number"]::-webkit-inner-spin-button,
        [data-theme="dark"] input[type="number"]::-webkit-outer-spin-button { opacity:.8; }

        [data-theme="dark"] .print-page, [data-theme="dark"] .print-page * { background:#fff !important; color:#111827 !important; }
        @media print { body { background:#fff !important; color:#111827 !important; } input, select, textarea { background:#fff !important; color:#111827 !important; } }
        ::-webkit-scrollbar { width:6px; height:6px; }
        ::-webkit-scrollbar-track { background:${T.grayLt}; }
        ::-webkit-scrollbar-thumb { background:${T.borderHi}; border-radius:3px; }
        input:focus, select:focus, textarea:focus { border-color:${T.accent} !important; box-shadow:0 0 0 3px ${T.accentLt}; outline:none; }
        tr:hover { background:${T.accentLt} !important; }

        .mobile-x-scroll { overflow-x:auto; -webkit-overflow-scrolling:touch; max-width:100%; }
        .mobile-x-scroll table { min-width:960px; }
        .wo-request-mobile-list { display:none; }
        .wo-request-full { grid-column:1 / -1; }
        @media print { .no-print { display:none !important; } }
        @media (min-width: 769px) {
          .mf-wo-desktop-table th, .mf-wo-desktop-table td { box-sizing:border-box; min-width:0 !important; }
          .mf-wo-desktop-table td { overflow:hidden; text-overflow:ellipsis; vertical-align:top; }
          .mf-wo-desktop-table td:nth-child(3) { white-space:normal !important; overflow-wrap:anywhere; }
          .mf-wo-desktop-table td:nth-child(4) { white-space:nowrap !important; }
          .mf-wo-desktop-table select { max-width:100%; }
        }
        @media (max-width: 768px) {
          html, body { width:100%; max-width:100%; overflow-x:hidden; -webkit-text-size-adjust:100%; }
          #root { width:100%; max-width:100%; min-width:0; overflow-x:hidden; }
          header.no-print { height:auto !important; min-height:56px !important; padding:8px 10px !important; gap:8px !important; align-items:flex-start !important; }
          header.no-print > div:first-child { min-width:0 !important; flex:1 1 auto !important; gap:8px !important; flex-wrap:wrap !important; }
          header.no-print > div:last-child { gap:6px !important; flex-wrap:wrap !important; justify-content:flex-end !important; }
          header.no-print span, header.no-print button div + div { max-width:160px !important; overflow:hidden !important; text-overflow:ellipsis !important; white-space:nowrap !important; }
          main { padding:12px 10px calc(90px + env(safe-area-inset-bottom)) !important; overflow-x:hidden !important; }
          main > div { max-width:100%; min-width:0; }
          h1 { font-size:20px !important; }
          h2 { font-size:22px !important; }
          /* Mobile spreadsheet-style tables: keep first column frozen and swipe left/right for the rest */
          main { max-width:100vw !important; }
          main, main > div, section, article { overflow-x:auto !important; -webkit-overflow-scrolling:touch !important; }
          main table {
            display:block !important;
            width:max-content !important;
            min-width:720px !important;
            max-width:none !important;
            overflow-x:auto !important;
            overflow-y:visible !important;
            -webkit-overflow-scrolling:touch !important;
            table-layout:auto !important;
            border-collapse:separate !important;
            border-spacing:0 !important;
          }
          main thead, main tbody, main tr { width:max-content !important; }
          main th, main td {
            min-width:130px !important;
            max-width:none !important;
            white-space:nowrap !important;
            overflow:visible !important;
            text-overflow:clip !important;
            vertical-align:top !important;
          }
          main th:first-child, main td:first-child {
            position:sticky !important;
            left:0 !important;
            z-index:5 !important;
            min-width:165px !important;
            max-width:220px !important;
            white-space:normal !important;
            overflow-wrap:anywhere !important;
            background:${T.surface} !important;
            box-shadow:2px 0 5px rgba(15,23,42,.12) !important;
          }
          main th:first-child { z-index:8 !important; background:${T.grayLt} !important; }
          main tr:hover td:first-child { background:${T.accentLt} !important; }
          main th:last-child, main td:last-child { padding-right:22px !important; }
          main [style*="overflow:hidden"], main [style*="overflow: hidden"] { overflow:visible !important; }
          main [style*="textOverflow"], main [style*="text-overflow"] { text-overflow:clip !important; }
          main [style*="whiteSpace:"nowrap""], main [style*="white-space: nowrap"] { white-space:nowrap !important; }
          input, select, textarea, button { font-size:16px !important; }
          textarea { min-height:88px; }
          button { min-height:40px; touch-action:manipulation; }
          form, .modal, [role=dialog] { max-width:100vw !important; }
          div[style*="grid-template-columns:repeat(6"] { grid-template-columns:1fr !important; }
          div[style*="grid-template-columns: repeat(6"] { grid-template-columns:1fr !important; }
          div[style*="grid-template-columns:repeat(auto-fit"] { grid-template-columns:repeat(2,minmax(140px,1fr)) !important; }
          div[style*="width:420"] { width:100% !important; }
          div[style*="width: 420"] { width:100% !important; }
          div[style*="max-width: 1100"] { max-width:100% !important; }
          div[style*="maxWidth:1100"] { max-width:100% !important; }
          div[style*="overflowX"], div[style*="overflow-x"] { overflow-x:auto !important; -webkit-overflow-scrolling:touch; }
          td, th { white-space:nowrap; }
          p, div, span { overflow-wrap:anywhere; }
          .wo-requests-page { gap:12px !important; }
          .wo-requests-page > div { padding:14px !important; border-radius:14px !important; }
          .wo-request-facility-grid, .wo-request-form-grid { grid-template-columns:1fr !important; gap:12px !important; }
          .wo-request-header-row { flex-direction:column !important; align-items:stretch !important; }
          .wo-request-header-row button { width:100% !important; min-height:46px !important; }
          .wo-request-facility-card { padding:14px !important; }
          .wo-request-full { grid-column:auto !important; }
          .wo-request-form-grid input, .wo-request-form-grid select, .wo-request-form-grid textarea { width:100% !important; min-height:48px !important; border-radius:10px !important; }
          .wo-request-form-grid textarea { min-height:140px !important; }
          .wo-request-form-actions, .wo-request-actions { flex-direction:column !important; align-items:stretch !important; }
          .wo-request-form-actions button, .wo-request-actions button, .wo-request-facility-card button { width:100% !important; min-height:46px !important; justify-content:center !important; }
          .wo-request-desktop-table { display:none !important; }
          .wo-request-mobile-list { display:block !important; }
          .wo-request-mobile-card { width:100% !important; }
          .wo-request-mobile-card * { white-space:normal !important; }
          .wo-request-mobile-meta { grid-template-columns:1fr !important; font-size:13px !important; }
          .mf-mobile-form { grid-template-columns:1fr !important; }
          .mf-mobile-form > * { grid-column:1 !important; min-width:0 !important; width:100% !important; }
          .mf-inspection-detail-desktop { display:none !important; }
          .mf-inspection-detail-mobile { display:block !important; }
          /* Inspection schedule cards: true mobile reflow instead of a squeezed desktop row. */
          .mf-inspection-equipment-row {
            grid-template-columns:minmax(0,1fr) auto !important;
            grid-template-areas:
              "id toggle"
              "main toggle"
              "due task" !important;
            gap:7px 12px !important;
            padding:14px !important;
            width:100% !important;
            min-width:0 !important;
            box-sizing:border-box !important;
          }
          .mf-inspection-equipment-id { grid-area:id; min-width:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; font-size:13px !important; }
          .mf-inspection-equipment-main { grid-area:main; min-width:0 !important; }
          .mf-inspection-equipment-name { white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; line-height:1.25 !important; font-size:16px !important; }
          .mf-inspection-equipment-count { white-space:normal !important; overflow-wrap:anywhere !important; line-height:1.3 !important; margin-top:3px !important; }
          .mf-inspection-equipment-due { grid-area:due; min-width:0 !important; white-space:normal !important; line-height:1.35 !important; }
          .mf-inspection-equipment-task { grid-area:task; min-width:0 !important; white-space:normal !important; overflow-wrap:anywhere !important; line-height:1.35 !important; }
          .mf-inspection-equipment-toggle { grid-area:toggle; align-self:center !important; justify-self:end !important; min-width:28px !important; text-align:center !important; }
          .mf-inspection-filters { display:grid !important; grid-template-columns:1fr !important; width:100% !important; }
          .mf-inspection-filters > * { min-width:0 !important; width:100% !important; }
          .mf-inspection-filters select { min-width:0 !important; width:100% !important; }
          .mf-main > div { width:100% !important; max-width:100% !important; }
          input, select, textarea { max-width:100% !important; width:100%; box-sizing:border-box; }
          button { max-width:100%; }
          [style*="minWidth:260"], [style*="min-width:260"] { min-width:0 !important; }
          .mobile-x-scroll, main div[style*="overflowX"] { max-width:calc(100vw - 20px) !important; }
        }
        @media (max-width: 900px) {
          .mf-modal-backdrop { padding:0 !important; align-items:stretch !important; justify-content:stretch !important; }
          .mf-modal-panel { max-width:100vw !important; width:100vw !important; height:100dvh !important; max-height:100dvh !important; border-radius:0 !important; border:none !important; }
          .mf-modal-header { padding:calc(12px + env(safe-area-inset-top)) 14px 12px !important; }
          .mf-modal-body { padding:14px 14px calc(96px + env(safe-area-inset-bottom)) !important; }
          .mf-admin-shell { display:block !important; height:auto !important; max-height:none !important; overflow:visible !important; }
          .mf-admin-nav { position:sticky !important; top:0 !important; z-index:7 !important; display:flex !important; flex-direction:row !important; gap:8px !important; overflow-x:auto !important; overflow-y:hidden !important; padding:8px 0 10px !important; margin:-4px 0 12px !important; background:${T.card} !important; border:0 !important; border-bottom:1px solid ${T.border} !important; border-radius:0 !important; scroll-snap-type:x proximity; -webkit-overflow-scrolling:touch; }
          .mf-admin-nav > div:first-child, .mf-admin-nav > div:last-child { display:none !important; }
          .mf-admin-nav button { min-width:168px !important; flex:0 0 auto !important; scroll-snap-align:start; min-height:52px !important; }
          .mf-admin-content { height:auto !important; overflow:visible !important; gap:12px !important; padding-right:0 !important; padding-bottom:0 !important; }
          .mf-admin-content > div { border-radius:16px !important; padding:14px !important; }
          .mf-admin-footer { position:static !important; margin:16px 0 0 !important; padding:14px !important; box-shadow:none !important; }
          .mf-admin-footer-actions { width:100% !important; display:grid !important; grid-template-columns:1fr 1fr !important; }
          .mf-admin-footer-actions button { width:100% !important; }
        }
        @media (max-width: 768px) {
          .mf-header { display:grid !important; grid-template-columns:44px minmax(0,1fr) !important; height:auto !important; min-height:64px !important; padding:8px 10px !important; gap:8px !important; align-items:center !important; }
          .mf-header > div:first-child { display:contents !important; }
          .mf-header > div:first-child > button:first-child { grid-column:1 !important; grid-row:1 !important; width:44px !important; height:44px !important; justify-content:center !important; }
          .mf-header > div:first-child > div[style*="width:1"] { display:none !important; }
          .mf-header > div:first-child > img { display:none !important; }
          .mf-header > div:first-child > button[title="Go to dashboard"] { grid-column:2 !important; grid-row:1 !important; min-width:0 !important; }
          .mf-header > div:first-child > span { display:none !important; }
          .mf-header > div:first-child > select { grid-column:1 / -1 !important; grid-row:2 !important; width:100% !important; min-height:42px !important; }
          .mf-header > div:first-child > span:last-child { display:block !important; grid-column:1 / -1 !important; grid-row:3 !important; max-width:none !important; white-space:normal !important; font-size:11px !important; }
          .mf-header > div:last-child { grid-column:1 / -1 !important; grid-row:4 !important; display:grid !important; grid-template-columns:repeat(5,minmax(44px,1fr)) !important; width:100% !important; gap:6px !important; }
          .mf-header > div:last-child button { width:100% !important; min-height:42px !important; justify-content:center !important; padding:6px 8px !important; }
          .mf-header > div:last-child button span { display:none !important; }
          .mf-header > div:last-child > button:last-child { grid-column:span 2 !important; }
          .mf-main { padding:14px 10px calc(86px + env(safe-area-inset-bottom)) !important; overflow-x:hidden !important; }
          .mf-card { border-radius:16px !important; padding:14px !important; }
          .mf-section-heading { align-items:stretch !important; }
          .mf-section-heading > div:first-child { flex:1 1 100% !important; }
          .mf-section-heading > *:last-child { width:100% !important; }
          .mf-section-heading button, .mf-section-heading select { width:100% !important; }
          input, select, textarea { width:100% !important; min-height:44px !important; border-radius:12px !important; }
          .mf-btn, button { min-height:44px; }
          .mobile-x-scroll { margin-left:-2px; margin-right:-2px; padding-bottom:8px; }
          .mobile-x-scroll::before { content:none !important; display:none !important; }
          main table { min-width:920px !important; border-radius:14px !important; }
          main th, main td { padding:10px 12px !important; line-height:1.35 !important; }
          main td div, main td span, main td b { max-width:none !important; white-space:normal !important; }
          main td, main th { white-space:normal !important; }
          div[style*="display:flex"] { min-width:0; }
          div[style*="grid-template-columns"] { min-width:0; }
          [style*="grid-template-columns:1fr 1fr"], [style*="grid-template-columns: 1fr 1fr"], [style*="grid-template-columns:2fr"], [style*="grid-template-columns: 2fr"], [style*="grid-template-columns:230px"], [style*="grid-template-columns: 230px"] { grid-template-columns:1fr !important; }
          [style*="grid-column:span 2"], [style*="grid-column: span 2"] { grid-column:1 / -1 !important; }
          [style*="maxHeight:260"], [style*="max-height:260"] { max-height:none !important; }
          p, li { line-height:1.5 !important; }
        }
        /* MaintForge phone-first refinement: prioritize actions and readable records over desktop table behavior */
        @media (max-width: 768px) {
          body { overscroll-behavior-x:none; }
          .mf-main { padding:10px 8px calc(92px + env(safe-area-inset-bottom)) !important; }
          .mf-header { padding-top:calc(6px + env(safe-area-inset-top)) !important; }
          .mf-header > div:last-child { display:flex !important; overflow-x:auto !important; flex-wrap:nowrap !important; justify-content:flex-start !important; padding-bottom:3px !important; scrollbar-width:none; }
          .mf-header > div:last-child::-webkit-scrollbar { display:none; }
          .mf-header > div:last-child button { flex:0 0 48px !important; width:48px !important; min-width:48px !important; min-height:46px !important; padding:6px !important; }
          .mf-header > div:last-child > button:last-child { grid-column:auto !important; }
          .mf-card { padding:12px !important; border-radius:14px !important; }
          .mf-section-heading { gap:10px !important; flex-wrap:wrap !important; }
          .mf-section-heading button { min-height:48px !important; }
          input, select, textarea { font-size:16px !important; min-height:48px !important; }
          input[type="checkbox"], input[type="radio"] { width:22px !important; min-height:22px !important; }
          textarea { min-height:110px !important; }
          button { min-height:44px !important; }
          /* Do not make the whole page horizontally scrollable. Only explicit table wrappers may scroll. */
          main, main > div, section, article { overflow-x:hidden !important; }
          .mobile-x-scroll, main div[style*="overflowX"], main div[style*="overflow-x"] { overflow-x:auto !important; -webkit-overflow-scrolling:touch !important; width:100% !important; max-width:100% !important; }
          /* Tables become compact swipe regions instead of forcing a 900px page width. */
          main table { display:table !important; width:100% !important; min-width:680px !important; max-width:none !important; overflow:visible !important; font-size:13px !important; }
          main th, main td { min-width:110px !important; padding:9px 10px !important; }
          main th:first-child, main td:first-child { min-width:145px !important; max-width:180px !important; }
          /* Keep action groups reachable and thumb friendly. */
          main [style*="display:flex"] { flex-wrap:wrap; }
          main [style*="justify-content:flex-end"], main [style*="justifyContent:"flex-end""] { justify-content:flex-start !important; }
          .mf-modal-panel { display:flex !important; flex-direction:column !important; }
          .mf-modal-body { flex:1 1 auto !important; overflow-y:auto !important; -webkit-overflow-scrolling:touch !important; }
          .mf-admin-footer-actions { position:sticky !important; bottom:0 !important; background:${T.card} !important; padding-bottom:env(safe-area-inset-bottom) !important; }
        }
        .mf-mobile-summary-list { display:none; }
        .mf-mobile-summary-card { font:inherit; }
        @media (max-width: 760px) {
          html, body, #root { max-width:100%; overflow-x:hidden !important; }
          .mf-desktop-list { display:none !important; }
          .mf-mobile-summary-list { display:flex !important; flex-direction:column; gap:9px; width:100%; min-width:0; }
          .mf-mobile-summary-card { position:relative; width:100%; min-width:0; box-sizing:border-box; text-align:left; border:1px solid ${T.border}; background:${T.card}; color:${T.text}; border-radius:12px; padding:13px 14px; box-shadow:${T.shadow}; cursor:pointer; overflow:hidden; }
          .mf-mobile-summary-card:active { transform:scale(.995); background:${T.grayLt}; }
          .mf-mobile-summary-top { display:flex; align-items:center; justify-content:space-between; gap:10px; margin-bottom:7px; }
          .mf-mobile-summary-id { font-family:${T.mono}; font-size:12px; font-weight:800; color:${T.accent}; overflow-wrap:anywhere; }
          .mf-mobile-summary-title { font-family:${T.sans}; font-size:14px; font-weight:800; color:${T.text}; line-height:1.3; overflow-wrap:anywhere; }
          .mf-mobile-summary-text { margin-top:5px; font-family:${T.sans}; font-size:12px; color:${T.subtext}; line-height:1.35; display:-webkit-box; -webkit-line-clamp:2; -webkit-box-orient:vertical; overflow:hidden; }
          .mf-mobile-summary-meta { display:flex; flex-wrap:wrap; gap:5px 10px; margin-top:8px; font-family:${T.sans}; font-size:10px; font-weight:700; color:${T.muted}; }
          .mf-mobile-empty { padding:24px 12px; text-align:center; color:${T.muted}; font-family:${T.sans}; font-size:13px; }
          .mf-mobile-equipment-card { min-height:68px; padding:12px 42px 12px 14px; display:block; }
          .mf-mobile-equipment-number { font-family:${T.mono}; font-size:12px; font-weight:800; color:${T.accent}; margin-bottom:4px; overflow-wrap:anywhere; }
          .mf-mobile-equipment-name { font-family:${T.sans}; font-size:15px; line-height:1.25; font-weight:800; color:${T.text}; overflow-wrap:anywhere; }
          .mf-mobile-card-chevron { position:absolute; right:15px; top:50%; transform:translateY(-50%); font-size:24px; color:${T.muted}; }
          table { max-width:100%; }
        }
        .mf-mobile-bottom-nav { display:none; }
        .mf-mobile-filter-button { border:1px solid ${T.border}; background:${T.surface}; color:${T.text}; border-radius:12px; padding:0 14px; font:700 14px ${T.sans}; }
        @media (max-width: 768px) {
          .mf-header { height:60px !important; min-height:60px !important; padding:calc(6px + env(safe-area-inset-top)) 10px 6px !important; align-items:center !important; }
          .mf-header-brand { flex:1 1 auto !important; flex-wrap:nowrap !important; min-width:0 !important; gap:9px !important; }
          .mf-menu-button { flex:0 0 44px !important; width:44px !important; height:44px !important; padding:10px !important; }
          .mf-header-divider, .mf-header-crumb, .mf-header-page-title, .mf-facility-label, .mf-theme-button, .mf-help-button, .mf-logout-button { display:none !important; }
          .mf-header img { display:none !important; }
          .mf-brand-title { min-width:0 !important; flex:1 1 auto !important; }
          .mf-brand-title > div:first-child { font-size:14px !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; max-width:42vw !important; }
          .mf-brand-title > div:last-child { font-size:10px !important; white-space:nowrap !important; overflow:hidden !important; text-overflow:ellipsis !important; max-width:42vw !important; }
          
          .mf-header-actions { flex:0 0 auto !important; overflow:visible !important; gap:6px !important; padding:0 !important; }
          .mf-header-actions > button { display:none !important; }
          .mf-header-actions .mf-profile-button { display:flex !important; width:42px !important; min-width:42px !important; height:42px !important; padding:7px !important; border-radius:50% !important; }
          .mf-profile-button > span { display:none !important; }
          .mf-sync-status { position:fixed !important; top:calc(110px + env(safe-area-inset-top)) !important; right:12px !important; z-index:900 !important; font-size:10px !important; padding:4px 8px !important; box-shadow:0 2px 8px rgba(0,0,0,.08); }
          .mf-main { padding-top:62px !important; padding-bottom:calc(82px + env(safe-area-inset-bottom)) !important; }
          .mf-main > div:first-child { margin-bottom:12px !important; }
          .mf-main > div:first-child h1 { font-size:22px !important; }
          .mf-mobile-bottom-nav { position:fixed; display:grid; grid-template-columns:repeat(5,1fr); left:0; right:0; bottom:0; z-index:1200; background:${T.surface}; border-top:1px solid ${T.border}; padding:6px 6px calc(6px + env(safe-area-inset-bottom)); box-shadow:0 -4px 18px rgba(15,23,42,.08); }
          .mf-mobile-bottom-nav button { min-width:0 !important; min-height:52px !important; border:0; background:transparent; color:${T.muted}; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:2px; border-radius:10px; padding:4px 2px !important; font-family:${T.sans}; }
          .mf-mobile-bottom-nav button span { font-size:20px; line-height:1; }
          .mf-mobile-bottom-nav button small { font-size:9px; font-weight:700; white-space:nowrap; }
          .mf-mobile-bottom-nav button.active { color:${T.accent}; background:${T.accentLt}; }
          .mf-equipment-toolbar { padding:10px !important; }
          .mf-equipment-primary-actions { display:grid !important; grid-template-columns:1fr 48px !important; gap:8px !important; margin-bottom:0 !important; }
          .mf-equipment-primary-actions > input { grid-column:1 / -1; min-width:0 !important; }
          .mf-equipment-primary-actions > button:nth-of-type(1) { display:none !important; }
          .mf-equipment-primary-actions > button:nth-of-type(2) { grid-column:1; width:100% !important; }
          .mf-mobile-filter-button { display:block !important; grid-column:2; width:48px !important; padding:0 !important; font-size:0 !important; }
          .mf-mobile-filter-button::before { content:"☰"; font-size:20px; }
          .mf-equipment-filters { display:none !important; margin-top:10px; padding-top:10px; border-top:1px solid ${T.border}; gap:10px !important; }
          .mf-equipment-filters.is-open { display:grid !important; grid-template-columns:1fr !important; }
          .mf-equipment-filters > span { display:none !important; }
          .mf-equipment-filters > div { width:100% !important; }
          .mf-equipment-filters select { width:100% !important; }
        }
        @media (max-width: 480px) {
          div[style*="grid-template-columns:repeat(auto-fit"], div[style*="grid-template-columns:repeat(2"] { grid-template-columns:1fr !important; }
          main table { min-width:640px !important; }
          h1 { font-size:21px !important; }
          h2 { font-size:20px !important; }
          .mf-admin-nav button { min-width:148px !important; }
          .mf-header > div:last-child { grid-template-columns:repeat(4,minmax(44px,1fr)) !important; }
        }
      `}</style>


      <style>{`
        /* MaintForge 2026-09-15 phone rebuild: authoritative mobile layer. */
        @media (max-width: 768px) {
          html, body, #root { width:100% !important; max-width:100% !important; min-height:100% !important; height:auto !important; overflow-x:hidden !important; overflow-y:auto !important; }
          body { position:static !important; touch-action:pan-y !important; -webkit-overflow-scrolling:touch !important; }
          .mf-main, main { width:100% !important; max-width:100% !important; height:auto !important; min-height:calc(100dvh - 60px) !important; overflow-x:hidden !important; overflow-y:visible !important; padding:10px 10px calc(86px + env(safe-area-inset-bottom)) !important; }
          .mf-main > div:first-child { margin-bottom:12px !important; }
          .mf-main > div:first-child h1 { font-size:20px !important; }
          .mf-main input, .mf-main select, .mf-main textarea, .mf-modal-body input, .mf-modal-body select, .mf-modal-body textarea { max-width:100% !important; min-width:0 !important; font-size:16px !important; }
          .mf-modal-body button, .mf-main button { min-height:44px; }
          .mf-photo-actions { grid-template-columns:1fr !important; }
          .mf-photo-actions button { min-height:50px !important; font-size:13px !important; }
          .mf-attachment-grid { grid-template-columns:repeat(2,minmax(0,1fr)) !important; }
          .mf-wo-attachments { padding:10px !important; }
          .mf-header { height:54px !important; padding:0 10px !important; }
          .mf-header-brand { gap:8px !important; min-width:0 !important; }
          .mf-header-brand > div[style*="width: 1px"], .mf-header-crumb, .mf-header-page-title, .mf-theme-button, .mf-help-button, .mf-logout-button { display:none !important; }
          .mf-brand-title { min-width:0 !important; }
          .mf-brand-title > div:first-child { max-width:150px !important; overflow:hidden !important; text-overflow:ellipsis !important; white-space:nowrap !important; }
          .mf-header-actions { gap:6px !important; }
          .mf-main section, .mf-main article, .mf-main > div { max-width:100% !important; overflow-x:visible !important; overflow-y:visible !important; }
          .mobile-x-scroll { width:100% !important; max-width:100% !important; overflow-x:auto !important; overflow-y:hidden !important; -webkit-overflow-scrolling:touch !important; }
          .mf-modal-backdrop { position:fixed !important; inset:0 !important; padding:0 !important; overflow:hidden !important; align-items:stretch !important; }
          .mf-modal-panel { width:100vw !important; max-width:100vw !important; height:100dvh !important; max-height:100dvh !important; min-height:0 !important; border:0 !important; border-radius:0 !important; overflow:hidden !important; display:flex !important; flex-direction:column !important; }
          .mf-modal-header { flex:0 0 auto !important; position:relative !important; z-index:3 !important; padding:calc(10px + env(safe-area-inset-top)) 12px 10px !important; }
          .mf-modal-body { flex:1 1 auto !important; min-height:0 !important; overflow-y:auto !important; overflow-x:hidden !important; -webkit-overflow-scrolling:touch !important; touch-action:pan-y !important; padding:12px 12px calc(100px + env(safe-area-inset-bottom)) !important; }
          .mf-wo-phone-detail { width:100% !important; max-width:100% !important; min-width:0 !important; padding-bottom:86px !important; }
          .mf-wo-phone-detail > div { max-width:100% !important; min-width:0 !important; }
          .mf-wo-phone-detail [style*="grid-template-columns"] { grid-template-columns:1fr !important; }
          .mf-wo-phone-detail table { display:block !important; width:100% !important; min-width:0 !important; overflow-x:auto !important; -webkit-overflow-scrolling:touch !important; }
          .mf-wo-phone-detail th, .mf-wo-phone-detail td { min-width:110px !important; white-space:normal !important; }
          .mf-wo-phone-actions { position:fixed !important; left:0 !important; right:0 !important; bottom:0 !important; z-index:1600 !important; display:grid !important; grid-template-columns:repeat(2,minmax(0,1fr)) !important; gap:8px !important; padding:8px 10px calc(8px + env(safe-area-inset-bottom)) !important; background:${T.surface} !important; border-top:1px solid ${T.border} !important; box-shadow:0 -8px 24px rgba(15,23,42,.12) !important; }
          .mf-wo-phone-actions button { width:100% !important; min-width:0 !important; min-height:48px !important; margin:0 !important; }
          .mf-header { position:sticky !important; top:0 !important; z-index:1000 !important; }
          .mf-mobile-bottom-nav { z-index:1100 !important; }
          .mf-wo-phone-detail ~ * { min-width:0 !important; }
        }


          .mf-parts-mobile-list, .mf-fuel-mobile-list, .mf-fuel-history-mobile { display:none; }
          @media (max-width: 768px) {
            .mf-parts-desktop-table, .mf-fuel-desktop-table, .mf-fuel-history-desktop { display:none !important; }
            .mf-parts-mobile-list, .mf-fuel-mobile-list, .mf-fuel-history-mobile { display:block !important; }
          }
          /* v9 mobile audit: no sideways/sliding columns; reflow controls and dense pages for phones. */
          .mf-field { min-width:0 !important; }
          .mf-pm-assigned-mobile { display:none; }
          @media (max-width: 768px) {
            .mf-main, main, .mf-main section, .mf-main article, .mf-main > div { overflow-x:hidden !important; }
            .mf-main table, main table { display:table !important; width:100% !important; min-width:0 !important; max-width:100% !important; table-layout:fixed !important; overflow:visible !important; border-collapse:collapse !important; }
            .mf-main thead, .mf-main tbody, .mf-main tr, main thead, main tbody, main tr { width:100% !important; }
            .mf-main th, .mf-main td, main th, main td { min-width:0 !important; max-width:none !important; white-space:normal !important; overflow-wrap:anywhere !important; word-break:normal !important; position:static !important; box-shadow:none !important; }
            .mf-main th:first-child, .mf-main td:first-child, main th:first-child, main td:first-child { position:static !important; min-width:0 !important; max-width:none !important; box-shadow:none !important; }
            .mobile-x-scroll, .mf-main div[style*="overflowX"], .mf-main div[style*="overflow-x"] { overflow-x:hidden !important; max-width:100% !important; }
            .mf-btn { white-space:normal !important; overflow-wrap:normal !important; word-break:normal !important; line-height:1.2 !important; }
            .mf-wo-form-grid { grid-template-columns:minmax(0,1fr) !important; gap:0 !important; }
            .mf-wo-form-grid > *, .mf-wo-form-grid .mf-field, .mf-wo-full { grid-column:1 / -1 !important; min-width:0 !important; width:100% !important; box-sizing:border-box !important; }
            .mf-wo-form-grid input, .mf-wo-form-grid select, .mf-wo-form-grid textarea { width:100% !important; min-width:0 !important; }
            .mf-mobile-wo-actions { display:grid !important; grid-template-columns:repeat(3,minmax(0,1fr)) !important; gap:7px !important; margin-top:11px !important; }
            .mf-mobile-wo-actions .mf-btn { width:100% !important; padding:8px 5px !important; font-size:12px !important; }
            .mf-equipment-primary-actions { grid-template-columns:1fr !important; }
            .mf-equipment-primary-actions > input, .mf-equipment-primary-actions > button { grid-column:1 !important; width:100% !important; min-width:0 !important; }
            .mf-equipment-primary-actions > button:nth-of-type(1) { display:none !important; }
            .mf-mobile-filter-button { grid-column:1 !important; width:100% !important; font-size:14px !important; }
            .mf-mobile-filter-button::before { content:"" !important; display:none !important; }
            .mf-pm-actions { display:grid !important; grid-template-columns:1fr 1fr !important; gap:8px !important; }
            .mf-pm-actions > *, .mf-pm-actions > div { min-width:0 !important; width:100% !important; }
            .mf-pm-actions > div { display:contents !important; }
            .mf-pm-actions .mf-btn { width:100% !important; min-height:52px !important; padding:10px !important; }
            .mf-pm-assigned-desktop { display:none !important; }
            .mf-pm-assigned-mobile { display:flex !important; flex-direction:column; gap:10px; padding:10px; }
            .mf-pm-mobile-card { border:1px solid ${T.border}; border-radius:14px; background:${T.card}; padding:13px; min-width:0; }
            .mf-pm-mobile-head { display:flex; justify-content:space-between; align-items:flex-start; gap:10px; min-width:0; }
            .mf-pm-mobile-meta { display:flex; flex-direction:column; gap:4px; margin-top:9px; font:12px ${T.sans}; color:${T.subtext}; }
            .mf-pm-mobile-tasks { display:flex; flex-direction:column; gap:8px; margin-top:10px; }
            .mf-pm-mobile-task { border-top:1px solid ${T.border}; padding-top:10px; font:12px ${T.sans}; color:${T.subtext}; line-height:1.35; }
            .mf-pm-mobile-task b { color:${T.text}; font-size:13px; }
            .mf-pm-mobile-task-actions { display:grid; grid-template-columns:1fr 1fr 1fr; gap:6px; margin-top:8px; }
            .mf-pm-mobile-task-actions .mf-btn { width:100%; padding:7px 4px !important; font-size:11px !important; }
            .mf-brand-title > div:first-child { max-width:calc(100vw - 125px) !important; white-space:normal !important; overflow:visible !important; text-overflow:clip !important; display:-webkit-box !important; -webkit-line-clamp:2 !important; -webkit-box-orient:vertical !important; line-height:1.05 !important; font-size:12px !important; }
            .mf-brand-title > div:last-child { display:none !important; }
            .mf-header { min-height:62px !important; height:auto !important; }

            /* v10 authoritative phone fixes: prevent desktop tables/controls from being squeezed into phone widths. */
            .mf-wo-desktop-table, .mf-desktop-list { display:none !important; }
            .mf-wo-toolbar { width:100% !important; min-width:0 !important; }
            .mf-wo-filter-row { display:grid !important; grid-template-columns:1fr !important; width:100% !important; gap:9px !important; align-items:stretch !important; }
            .mf-wo-filter-row > select, .mf-wo-filter-row > div, .mf-wo-filter-row > button, .mf-wo-filter-row > span { width:100% !important; min-width:0 !important; max-width:100% !important; margin-left:0 !important; box-sizing:border-box !important; }
            .mf-wo-filter-row > div select { width:100% !important; min-width:0 !important; flex:1 1 auto !important; }
            .mf-wo-filter-row > div button { min-width:48px !important; }
            .mf-equipment-detail-actions { display:grid !important; grid-template-columns:1fr 1fr !important; width:100% !important; margin-top:8px !important; }
            .mf-equipment-detail-actions .mf-btn { width:100% !important; min-width:0 !important; }
            .mf-equipment-detail-actions .mf-btn:first-child { grid-column:1 / -1 !important; min-height:50px !important; }
            .mf-main [style*="grid-template-columns:"1fr 1fr""] { min-width:0 !important; }
            .mf-modal-body .mf-mobile-form { grid-template-columns:1fr !important; }
            .mf-modal-body .mf-mobile-form > * { grid-column:1 !important; width:100% !important; min-width:0 !important; }
            .mf-modal-body [style*="grid-template-columns:"2fr 1.2fr .7fr 1fr auto""] { grid-template-columns:1fr !important; }
          }
          @media (max-width: 480px) {
            main table, .mf-main table { min-width:0 !important; width:100% !important; table-layout:fixed !important; }
            .mf-equipment-detail-actions { grid-template-columns:1fr !important; }
            .mf-equipment-detail-actions .mf-btn:first-child { grid-column:1 !important; }
          }
        .mf-maintenance-mobile { display:none; }
        @media (max-width:768px) {
          .mf-maintenance-desktop { display:none !important; }
          .mf-maintenance-mobile { display:block; }
          .mf-maintenance-mobile button { min-height:32px; font-size:11px; cursor:pointer; }
        }
        .mf-main .mf-spreadsheet-scroll { overflow-x:auto !important; max-width:100% !important; }
        .mf-main table.mf-spreadsheet { min-width:1190px !important; width:100% !important; table-layout:auto !important; }
        .mf-main .mf-spreadsheet th, .mf-main .mf-spreadsheet td { word-break:normal !important; }
      `}</style>

      <SlideMenu tab={tab} setTab={setTab} open={menuOpen} onClose={()=>setMenuOpen(false)} onSettings={()=>setShowSettings(true)} companyName={companyName} profile={profile} />

      {/* Custom header with profile button */}
      <header className="no-print mf-header" style={{ position:"sticky", top:0, zIndex:1000, background:T.surface, borderBottom:`1px solid ${T.border}`, padding:"0 20px", height:56, display:"flex", alignItems:"center", justifyContent:"space-between", boxShadow:`0 1px 0 ${T.border}` }}>
        <div className="mf-header-brand" style={{ display:"flex", alignItems:"center", gap:14 }}>
          <button className="mf-menu-button" onClick={()=>setMenuOpen(v=>!v)} style={{ background:"none", border:`1px solid ${T.border}`, borderRadius:7, padding:"7px 9px", cursor:"pointer", display:"flex", flexDirection:"column", gap:4, alignItems:"center" }}>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
            <span style={{ display:"block", width:18, height:2, background:T.subtext, borderRadius:1 }}/>
          </button>
          <div style={{ width:1, height:28, background:T.border }} />
          {resolveMaintForgeLogo(state) && (
            <button type="button" aria-label="Go to Dashboard" title="Go to Dashboard" onClick={()=>setTab("dashboard")} style={{border:0,background:"transparent",padding:0,cursor:"pointer",display:"flex",alignItems:"center"}}><img src={resolveMaintForgeLogo(state)} alt="Company logo" style={{ height:36, maxWidth:80, objectFit:"contain", borderRadius:4 }} /></button>
          )}
          <button className="mf-brand-title" onClick={()=>setTab("dashboard")} title="Go to dashboard" style={{ background:"none", border:"none", padding:0, textAlign:"left", cursor:"pointer" }}>
            <div style={{ fontFamily:T.sans, fontSize:14, fontWeight:700, color:T.text, letterSpacing:-.3, lineHeight:1.2 }}>{companyName}</div>
            <div style={{ fontFamily:T.sans, fontSize:10, color:T.muted, letterSpacing:.3 }}>{settings.department || ""}</div>
          </button>
          <span className="mf-header-crumb" style={{ color:T.border, fontSize:18 }}>›</span>
          <span className="mf-header-page-title" style={{ fontFamily:T.sans, fontSize:13, color:T.subtext, fontWeight:500 }}>{PAGE_TITLES[tab] || "Dashboard"}</span>

        </div>
        <div className="mf-header-actions" style={{ display:"flex", alignItems:"center", gap:10 }}>
          <button className="mf-theme-button" onClick={cycleThemePreference} title={`Theme: ${selectedTheme === "system" ? "System Default" : selectedTheme === "dark" ? "Dark Mode" : "Light Mode"}`} style={{ padding:"6px 10px", border:`1px solid ${T.border}`, borderRadius:7, background:T.surface, color:T.text, cursor:"pointer", fontSize:13, fontFamily:T.sans }}>
            {effectiveTheme === "dark" ? "🌙" : "☀️"}
          </button>
          <button className="mf-help-button" onClick={()=>setShowHelp(true)} title="Help & Glossary" style={{ padding:"6px 10px", border:`1px solid ${T.border}`, borderRadius:7, background:`linear-gradient(135deg, ${T.card}, ${T.grayLt})`, color:T.text, cursor:"pointer", fontSize:13, fontWeight:700 }}>? Help</button>
          {/* Sync status indicator */}
          {syncStatus !== "idle" && (
            <span className="mf-sync-status" role={syncStatus==="error"?"button":undefined} tabIndex={syncStatus==="error"?0:undefined} onClick={()=>{ if(syncStatus==="error" && lastSaveError) { if(window.confirm(`Retry cloud save now?\n\nCloud save failed\n\n${lastSaveError.message}${lastSaveError.details?`\n\nDetails: ${lastSaveError.details}`:""}${lastSaveError.hint?`\n\nHint: ${lastSaveError.hint}`:""}${lastSaveError.code?`\n\nCode: ${lastSaveError.code}`:""}`)) setCloudSaveRetry(value=>value+1); } }} style={{
              fontFamily:T.sans, fontSize:11, fontWeight:600,
              padding:"3px 9px", borderRadius:10,
              background: syncStatus==="saving"?"#fef3c7":syncStatus==="saved"?"#d1fae5":"#fee2e2",
              color:     syncStatus==="saving"?"#92400e":syncStatus==="saved"?"#065f46":"#991b1b",
              border: `1px solid ${syncStatus==="saving"?"#fbbf24":syncStatus==="saved"?"#10b981":"#ef4444"}`,
            }}>
              {syncStatus==="saving"?"⟳ Saving...":syncStatus==="saved"?"✓ Saved":"⚠ Save failed — retry"}
            </span>
          )}
          {/* Notification bell */}
          <NotifBell notifications={state.notifications} dispatch={dispatch} />
          <button className="mf-logout-button" onClick={handleLogout} style={{ padding:"6px 10px", border:`1px solid ${T.border}`, borderRadius:7, background:T.surface, color:T.text, cursor:"pointer", fontSize:13 }}>
            Logout
          </button>
        </div>
      </header>

      <main className="mf-main" style={{ width:"100%", maxWidth:"none", padding:"18px clamp(12px, 2vw, 28px)", minHeight:"calc(100vh - 56px)", overflowX:"auto" }}>
        <div style={{ marginBottom:20 }}>
          <h1 style={{ margin:0, fontFamily:T.sans, fontSize:24, fontWeight:700, color:T.text, letterSpacing:-.4 }}>{PAGE_TITLES[tab]}</h1>
        </div>
        <LegacyDataRepairBanner state={state} dispatch={dispatch} />
        <PageErrorBoundary resetKey={tab} onReset={()=>setTab("dashboard")}>
          <span hidden>MaintForge 2026.12.29-R2</span>
          {dataLoaded&&activeSession?.user?.id&&<RecoveryNotice key={recoveryScope} scope={recoveryScope}/>}
          {localRisk&&["saving","error"].includes(syncStatus)&&<div role="alert" style={{padding:12,background:T.redLt}}>Local recovery unavailable. Keep this tab open until cloud saving succeeds.</div>}
          {NAV_REPORTS.some(r=>r.id===tab)&&<label style={{display:"block",marginBottom:16}}>Reports <select style={{...sel,maxWidth:300}} value={tab} onChange={e=>setTab(e.target.value)}>{NAV_REPORTS.map(r=><option key={r.id} value={r.id}>{r.label}</option>)}</select></label>}
          {pages[tab] || pages.dashboard}
        </PageErrorBoundary>
      </main>
      <footer style={{padding:"12px 20px 85px",textAlign:"center",fontSize:11,color:T.muted}}>MaintForge 2026.12.29-R2</footer>

      <nav className="mf-mobile-bottom-nav no-print" aria-label="Mobile navigation">
        {[["dashboard","⌂","Home"],["equipment","▣","Equipment"],["workorders","▤","Work Orders"],["pm","↻","PM"]].map(([key,icon,label])=><button key={key} className={tab===key?"active":""} onClick={()=>setTab(key)}><span>{icon}</span><small>{label}</small></button>)}
        <button onClick={()=>setMenuOpen(true)}><span>☰</span><small>More</small></button>
      </nav>

      {showSettings   && <SystemSettings state={state} dispatch={dispatch} currentUser={activeUser} onClose={()=>setShowSettings(false)} />}
      {showHelp       && <HelpCenter state={state} onClose={()=>setShowHelp(false)} />}
    </div>
  );
}

/* Separate notification bell so it doesn't cause full re-renders */
function NotifBell({ notifications, dispatch }) {
  const [show, setShow] = useState(false);
  const unread = notifications.filter(n=>!n.read).length;
  return (
    <>
      <button onClick={()=>setShow(v=>!v)} style={{ position:"relative", background:"none", border:`1px solid ${T.border}`, borderRadius:7, cursor:"pointer", padding:"6px 8px", color:T.subtext, fontSize:16, display:"flex", alignItems:"center" }}>
        🔔
        {unread>0 && <span style={{ position:"absolute", top:-4, right:-4, minWidth:16, height:16, background:T.red, borderRadius:8, fontSize:10, color:"#fff", fontWeight:700, display:"flex", alignItems:"center", justifyContent:"center", fontFamily:T.mono, border:"2px solid #fff" }}>{unread}</span>}
      </button>
      {show && <NotifPanel notifications={notifications} dispatch={dispatch} onClose={()=>setShow(false)} />}
    </>
  );
}
