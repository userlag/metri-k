/* =====================================================================
   Metri-K · Panel de flota (PWA sin dependencias)
   Vistas: Flota · Detalle de máquina · Resumen · Administración · Ayuda
   Habla con Supabase por su API REST (auth + PostgREST).
   ===================================================================== */
(() => {
"use strict";
const CFG = window.METRIK_CONFIG;
const $app = document.getElementById("app");

/* ---------------- Utilidades ---------------- */
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (v, dec = 0) => (v === null || v === undefined || isNaN(v)) ? "—" : Number(v).toLocaleString("es-CL", { minimumFractionDigits: dec, maximumFractionDigits: dec });
const n = (v) => (v === null || v === undefined || v === "") ? null : Number(v);
function hace(iso) {
  if (!iso) return "nunca";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return `hace ${Math.round(s)} s`;
  if (s < 3600) return `hace ${Math.round(s / 60)} min`;
  if (s < 172800) return `hace ${Math.round(s / 3600)} h`;
  return `hace ${Math.round(s / 86400)} días`;
}
function toast(msg, ms = 3200) {
  const t = document.getElementById("toast");
  t.textContent = msg; t.style.display = "block";
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.style.display = "none"), ms);
}
const ESTADO = {
  ok:        { txt: "Todo bien" },
  atencion:  { txt: "Revisar pronto" },
  critico:   { txt: "Atención urgente" },
  sin_datos: { txt: "Sin conexión" },
};

/* ---------------- Ajustes de pantalla (se guardan en este dispositivo) ---------------- */
const AJ_DEF = { tema: "auto", letra: "normal", acento: "violeta", compacto: false };
const AJ = (() => { try { return { ...AJ_DEF, ...JSON.parse(localStorage.getItem("mk_aj") || "{}") }; } catch { return { ...AJ_DEF }; } })();
const mqOscuro = window.matchMedia("(prefers-color-scheme: dark)");
function aplicarAjustes() {
  const r = document.documentElement, oscuro = AJ.tema === "oscuro" || (AJ.tema === "auto" && mqOscuro.matches);
  r.dataset.modo = oscuro ? "oscuro" : "claro";
  r.dataset.letra = AJ.letra; r.dataset.acento = AJ.acento; r.dataset.compacto = AJ.compacto ? "si" : "no";
  r.style.colorScheme = oscuro ? "dark" : "light";
  document.querySelector('meta[name="theme-color"]')?.setAttribute("content", oscuro ? "#0f0e1c" : "#1b1930");
}
if (mqOscuro.addEventListener) mqOscuro.addEventListener("change", aplicarAjustes);
aplicarAjustes();
function guardarAjuste(k, v) { AJ[k] = v; try { localStorage.setItem("mk_aj", JSON.stringify(AJ)); } catch {} aplicarAjustes(); }
const OPC_AJ = {
  tema:     ["Tema", "Automático sigue la configuración de su teléfono o computador.", [["auto", "Automático"], ["claro", "Claro"], ["oscuro", "Oscuro"]]],
  letra:    ["Tamaño de letra", "Grande es más cómodo en pantallas de sala de control o a distancia.", [["normal", "Normal"], ["grande", "Grande"]]],
  acento:   ["Color de acento", "Cambia botones y gráficos. Los colores de estado (verde, ámbar, rojo) no cambian.", [["violeta", "Violeta"], ["petroleo", "Petróleo"], ["cobre", "Cobre"], ["salvia", "Salvia"]]],
  compacto: ["Tarjetas de equipos", "Compacta muestra más equipos por pantalla, con menos detalle.", [[false, "Detallada"], [true, "Compacta"]]],
};
const ICO_AJ = `<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h10M18 6h2M4 12h4M12 12h8M4 18h12M20 18h0"/><circle cx="16" cy="6" r="2"/><circle cx="10" cy="12" r="2"/><circle cx="18" cy="18" r="2"/></svg>`;
function abrirAjustes() {
  let d = document.getElementById("dlgAj");
  if (!d) {
    d = document.createElement("dialog"); d.id = "dlgAj"; d.className = "dlg"; document.body.appendChild(d);
    d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  }
  d.innerHTML = `<form method="dialog">
    <div class="dlg-head"><h2>Ajustes de pantalla</h2><button class="x" aria-label="Cerrar">✕</button></div>
    ${Object.entries(OPC_AJ).map(([k, [tit, ayuda, ops]]) => `<fieldset><legend>${tit}</legend><p>${ayuda}</p>
      <div class="seg">${ops.map(([v, t]) => `<button type="button" data-k="${k}" data-v="${v}" aria-pressed="${AJ[k] === v}">${k === "acento" ? `<i class="sw sw-${v}"></i>` : ""}${t}</button>`).join("")}</div></fieldset>`).join("")}
    <p class="nota">Los ajustes se guardan en este dispositivo.</p></form>`;
  d.querySelectorAll(".seg button").forEach((b) => (b.onclick = () => {
    const k = b.dataset.k, v = k === "compacto" ? b.dataset.v === "true" : b.dataset.v;
    guardarAjuste(k, v);
    d.querySelectorAll(`[data-k="${k}"]`).forEach((x) => x.setAttribute("aria-pressed", String(x === b)));
  }));
  d.showModal();
}

/* ---------------- Sesión y API ---------------- */
const API = {
  ses: null,
  cargar() { try { this.ses = JSON.parse(localStorage.getItem("mk_ses") || "null"); } catch { this.ses = null; } },
  guardar(s) { this.ses = s; try { s ? localStorage.setItem("mk_ses", JSON.stringify(s)) : localStorage.removeItem("mk_ses"); } catch {} },
  hdr(auth = true) {
    const h = { apikey: CFG.SUPABASE_ANON_KEY, "Content-Type": "application/json" };
    h.Authorization = "Bearer " + (auth && this.ses ? this.ses.access_token : CFG.SUPABASE_ANON_KEY);
    return h;
  },
  async auth(grant, body) {
    const r = await fetch(`${CFG.SUPABASE_URL}/auth/v1/token?grant_type=${grant}`, { method: "POST", headers: this.hdr(false), body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error_description || j.msg || j.message || "No se pudo iniciar sesión");
    this.guardar({ access_token: j.access_token, refresh_token: j.refresh_token, expires_at: Date.now() + (j.expires_in || 3600) * 1000, user: j.user });
  },
  login(email, password) { return this.auth("password", { email, password }); },
  async refrescar() {
    if (!this.ses?.refresh_token) throw new Error("sin sesión");
    await this.auth("refresh_token", { refresh_token: this.ses.refresh_token });
  },
  async salir() {
    try { await fetch(`${CFG.SUPABASE_URL}/auth/v1/logout`, { method: "POST", headers: this.hdr() }); } catch {}
    this.guardar(null);
  },
  async req(method, path, body, reintento = true) {
    if (this.ses && Date.now() > this.ses.expires_at - 60000) { try { await this.refrescar(); } catch { this.guardar(null); throw new Error("SESION"); } }
    const r = await fetch(`${CFG.SUPABASE_URL}/rest/v1/${path}`, { method, headers: { ...this.hdr(), Prefer: "return=representation" }, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401 && reintento) {
      try { await this.refrescar(); } catch { this.guardar(null); throw new Error("SESION"); }
      return this.req(method, path, body, false);
    }
    const j = await r.json().catch(() => null);
    if (!r.ok) throw new Error(j?.message || `Error ${r.status}`);
    return j;
  },
  get(path) { return this.req("GET", path); },
  post(path, body) { return this.req("POST", path, body); },
  rpc(fn, args) { return this.req("POST", `rpc/${fn}`, args); },
  patch(path, body) { return this.req("PATCH", path, body); },
  // Funciones del servidor (crear usuarios, cambiar contraseñas): solo soporte maestro
  async fn(nombre, body, reintento = true) {
    if (this.ses && Date.now() > this.ses.expires_at - 60000) { try { await this.refrescar(); } catch { this.guardar(null); throw new Error("SESION"); } }
    const r = await fetch(`${CFG.SUPABASE_URL}/functions/v1/${nombre}`, { method: "POST", headers: this.hdr(), body: JSON.stringify(body) });
    if (r.status === 401 && reintento) {
      try { await this.refrescar(); } catch { this.guardar(null); throw new Error("SESION"); }
      return this.fn(nombre, body, false);
    }
    const j = await r.json().catch(() => null);
    if (!r.ok || j?.error) throw new Error(j?.error || `Error ${r.status}`);
    return j;
  },
  // Recuperación de contraseña por correo
  async recuperar(email) {
    const vuelta = location.origin + location.pathname;
    const r = await fetch(`${CFG.SUPABASE_URL}/auth/v1/recover?redirect_to=${encodeURIComponent(vuelta)}`, { method: "POST", headers: this.hdr(false), body: JSON.stringify({ email }) });
    if (!r.ok && r.status !== 429) { const j = await r.json().catch(() => ({})); throw new Error(j.msg || j.message || `Error ${r.status}`); }
    if (r.status === 429) throw new Error("Se pidieron demasiados correos. Espere unos minutos y vuelva a intentar.");
  },
  async nuevaClave(token, password) {
    const r = await fetch(`${CFG.SUPABASE_URL}/auth/v1/user`, { method: "PUT", headers: { apikey: CFG.SUPABASE_ANON_KEY, "Content-Type": "application/json", Authorization: "Bearer " + token }, body: JSON.stringify({ password }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(/should be different/i.test(j.msg || "") ? "La contraseña nueva debe ser distinta de la anterior." : (j.msg || j.message || `Error ${r.status}`));
  },
};

// Contraseña aleatoria fácil de dictar: sin 0/O, 1/l/I
function genClave(n = 10) {
  const abc = "abcdefghjkmnpqrstuvwxyzABCDEFGHJKMNPQRSTUVWXYZ23456789";
  const v = new Uint32Array(n); crypto.getRandomValues(v);
  let c = Array.from(v, (x) => abc[x % abc.length]).join("");
  if (!/\d/.test(c)) c = c.slice(0, -1) + "7";
  return c;
}

/* ---------------- Conocimiento del dominio (textos didácticos) ---------------- */
const MEDIDAS = {
  rpm:  { nom: "Velocidad del motor", u: "rpm", dec: 0, que: "Cuántas vueltas por minuto da el motor. Un generador de 50 Hz trabaja casi fijo cerca de 1.500 rpm; en vehículos y maquinaria varía con la carga.", normal: "Generador: 1.480 a 1.520 rpm. Vehículos y maquinaria: ralentí 650 a 900 rpm y hasta ~2.000 rpm trabajando." },
  temp: { nom: "Temperatura del motor", corto: "Temperatura", u: "°C", dec: 0, que: "Temperatura del líquido refrigerante. Si sube mucho, el motor se puede dañar.", normal: "En marcha: 75 a 90 °C. Sobre 95 °C hay que revisar; sobre 100 °C es urgente." },
  oil:  { nom: "Presión de aceite", u: "kPa", dec: 0, que: "Fuerza con que la bomba lleva aceite a las piezas del motor. Sin presión, el motor se daña en minutos.", normal: "En marcha: 250 a 500 kPa (2,5 a 5 bar). Detenido: 0." },
  fuel: { nom: "Combustible", u: "%", dec: 0, que: "Nivel del estanque de diésel.", normal: "Sobre 20 %. Bajo 20 % conviene coordinar carga; bajo 10 % es urgente." },
  bat:  { nom: "Batería", u: "V", dec: 1, que: "Voltaje de la batería que arranca el motor. Con el motor andando, el alternador la carga.", normal: "Sistema 24 V: 24 a 28,8 V (motor andando, cerca de 27 a 28 V)." },
  freq: { nom: "Frecuencia", u: "Hz", dec: 1, que: "Ritmo de la corriente que entrega el generador. En Chile la red trabaja a 50 Hz.", normal: "En marcha: 49,5 a 50,5 Hz." },
  horo: { nom: "Horómetro", u: "h", dec: 1, que: "Horas totales que ha trabajado el motor, como el cuentakilómetros de un auto.", normal: "Solo aumenta. Sirve para programar las mantenciones." },
  mant: { nom: "Ciclo de mantención", corto: "Mantención", u: "h", dec: 0, que: "Cada cierto número de horas de uso (normalmente 250) se cambian aceite y filtros. El círculo muestra cuánto del ciclo ya se usó.", normal: "Agendar la mantención cuando falten 25 horas o menos." },
};
function nivelMedida(k, m) {
  const enMarcha = n(m.rpm) > 300;
  switch (k) {
    case "temp": return n(m.temp_c) === null ? "" : n(m.temp_c) >= 100 ? "critico" : n(m.temp_c) >= 95 ? "atencion" : "ok";
    case "oil":  return n(m.aceite_kpa) === null ? "" : (n(m.rpm) > 500 && n(m.aceite_kpa) < 100) ? "critico" : "ok";
    case "fuel": return n(m.combustible_pct) === null ? "" : n(m.combustible_pct) < 10 ? "critico" : n(m.combustible_pct) < 20 ? "atencion" : "ok";
    case "bat":  return n(m.bateria_v) === null ? "" : n(m.bateria_v) < n(m.voltaje_sistema) * 0.88 ? "atencion" : "ok";
    case "freq": return n(m.frecuencia_hz) === null || !enMarcha ? "" : Math.abs(n(m.frecuencia_hz) - 50) > 0.5 ? "atencion" : "ok";
    case "mant": return n(m.horas_restantes) <= 0 ? "critico" : n(m.horas_restantes) <= 25 ? "atencion" : "ok";
    default: return "";
  }
}
const colorNivel = (lv) => ({ ok: "var(--ok)", atencion: "var(--warn)", critico: "var(--crit)" }[lv] || "var(--accent)");

// Qué hacer, en palabras simples, según lo que muestra la máquina
function queHacer(m, horasDia) {
  const t = [];
  if (m.bloqueada) t.push(m.desbloqueo_autorizado_en
    ? "El desbloqueo ya está autorizado. Cuando el equipo lo confirme, un operador puede arrancarlo en terreno."
    : puedeControlar() ? "Revise la causa de la parada. Cuando sea seguro volver a operar, autorice el desbloqueo aquí abajo."
    : "El equipo fue bloqueado. Revise la causa con el soporte de Metri-K: solo el soporte puede autorizar el desbloqueo.");
  if (m.estado === "sin_datos") t.push("Verifique que el equipo tenga energía y que el Metri-K tenga señal WiFi en la faena.");
  const hr = n(m.horas_restantes);
  if (hr !== null && hr <= 0) t.push(`Realice la mantención cuanto antes: está vencida por ${fmt(-hr)} horas de uso. Operar fuera de plazo acelera el desgaste del motor.`);
  else if (hr !== null && hr <= 25) t.push(`Agende la mantención: quedan ${fmt(hr)} horas de uso${horasDia > 0 ? `, unos ${fmt(Math.max(1, hr / horasDia))} días al ritmo de la última semana` : ""}.`);
  if (m.en_linea) {
    if (n(m.temp_c) >= 95) t.push("Revise el nivel de refrigerante y que el radiador no esté tapado.");
    if (n(m.rpm) > 500 && n(m.aceite_kpa) < 100) t.push("Detenga el motor y revise el nivel de aceite antes de volver a encenderlo.");
    if (n(m.combustible_pct) < 20) t.push("Coordine la carga de combustible.");
    if (n(m.bateria_v) !== null && n(m.bateria_v) < n(m.voltaje_sistema) * 0.88) t.push("Revise el alternador y los bornes de la batería.");
    if (m.can_ok === false && m.modo === "CAN") t.push("Revise el cable que une el Metri-K con el controlador del motor (bus CAN).");
  }
  if (!t.length) t.push("No hay nada que hacer: el equipo funciona dentro de lo normal.");
  return t;
}

/* ---------------- Gráficos SVG ---------------- */
const OBS = [];   // observadores de tamaño de los gráficos vivos
const limpiarGraficos = () => OBS.splice(0).forEach((o) => o.disconnect());
function lineChart(fig, puntos, o) {
  const tip = fig.querySelector(".tip");
  const draw = () => {
    const svg = fig.querySelector("svg"), W = fig.clientWidth, H = fig.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", "none");
    const pad = { l: 44, r: 12, t: 12, b: 26 };
    const val = puntos.filter((p) => p.v !== null);
    if (!val.length) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--soft)" font-size="14">Sin datos en este período</text>`; return; }
    const t0 = puntos[0].t, t1 = puntos[puntos.length - 1].t || t0 + 1;
    let lo = o.min ?? Math.min(...val.map((p) => p.v)), hi = o.max ?? Math.max(...val.map((p) => p.v));
    if (o.banda) { lo = Math.min(lo, o.banda[0]); hi = Math.max(hi, o.banda[1]); }
    if (hi - lo < 1e-6) { hi += 1; lo -= 1; }
    const paso = pasoBonito((hi - lo) / 4); lo = Math.floor(lo / paso) * paso; hi = Math.ceil(hi / paso) * paso;
    const X = (t) => pad.l + (t - t0) / Math.max(1, t1 - t0) * (W - pad.l - pad.r);
    const Y = (v) => pad.t + (1 - (v - lo) / (hi - lo)) * (H - pad.t - pad.b);
    let s = "";
    if (o.banda) s += `<rect x="${pad.l}" y="${Y(o.banda[1])}" width="${W - pad.l - pad.r}" height="${Y(o.banda[0]) - Y(o.banda[1])}" fill="var(--ok)" opacity=".1"/>
      <text x="${W - pad.r - 4}" y="${Y(o.banda[1]) + 13}" text-anchor="end" font-size="11.5" fill="var(--ok)">rango normal</text>`;
    s += `<g class="axis">`;
    for (let v = lo; v <= hi + paso / 2; v += paso) s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v, paso < 1 ? 1 : 0)}</text>`;
    const nT = Math.max(2, Math.min(6, Math.floor((W - pad.l) / 95))), larga = t1 - t0 > 36 * 3600e3;
    for (let i = 0; i <= nT; i++) {
      const t = t0 + (t1 - t0) * i / nT, d = new Date(t);
      const hm = d.toLocaleTimeString("es-CL", t1 - t0 < 15 * 60e3 ? { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false } : { hour: "2-digit", minute: "2-digit", hour12: false });
      const lab = larga ? d.toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" }) + (t1 - t0 < 4 * 86400e3 ? " " + hm : "") : hm;
      s += `<text x="${X(t)}" y="${H - 6}" text-anchor="${i === 0 ? "start" : i === nT ? "end" : "middle"}">${lab}</text>`;
    }
    s += `</g>`;
    let d = "", gap = true;
    for (const p of puntos) { if (p.v === null) { gap = true; continue; } d += `${gap ? "M" : "L"}${X(p.t).toFixed(1)} ${Y(p.v).toFixed(1)}`; gap = false; }
    s += `<path d="${d}" fill="none" stroke="${o.color || "var(--accent)"}" stroke-width="2.2" stroke-linejoin="round"/>`;
    if (val.length <= 3) for (const p of val) s += `<circle cx="${X(p.t).toFixed(1)}" cy="${Y(p.v).toFixed(1)}" r="3.5" fill="${o.color || "var(--accent)"}"/>`;   // pocos puntos: se ven igual
    s += `<line class="cursor" y1="${pad.t}" y2="${H - pad.b}" stroke="var(--soft)" stroke-dasharray="3 3" visibility="hidden"/><circle class="pt" r="4.5" fill="${o.color || "var(--accent)"}" visibility="hidden"/>`;
    svg.innerHTML = s;
    svg.onpointermove = (e) => {
      const r = svg.getBoundingClientRect(), x = (e.clientX - r.left) * (W / (r.width || W));
      let best = val[0]; for (const p of val) if (Math.abs(X(p.t) - x) < Math.abs(X(best.t) - x)) best = p;
      const c = svg.querySelector(".cursor"), pt = svg.querySelector(".pt");
      c.setAttribute("x1", X(best.t)); c.setAttribute("x2", X(best.t)); c.setAttribute("visibility", "visible");
      pt.setAttribute("cx", X(best.t)); pt.setAttribute("cy", Y(best.v)); pt.setAttribute("visibility", "visible");
      const dt = new Date(best.t);
      tip.textContent = `${fmt(best.v, o.dec ?? 0)} ${o.u} · ${dt.toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false })}`;
      tip.style.left = Math.min(Math.max(X(best.t), 70), W - 70) + "px"; tip.style.top = Y(best.v) + "px"; tip.style.display = "block";
    };
    svg.onpointerleave = () => { tip.style.display = "none"; svg.querySelector(".cursor")?.setAttribute("visibility", "hidden"); svg.querySelector(".pt")?.setAttribute("visibility", "hidden"); };
  };
  draw();
  const ro = new ResizeObserver(draw); ro.observe(fig); OBS.push(ro);
}
function barChart(fig, barras, o) {
  const tip = fig.querySelector(".tip");
  const draw = () => {
    const svg = fig.querySelector("svg"), W = fig.clientWidth, H = fig.clientHeight;
    if (!W || !H) return;
    svg.setAttribute("viewBox", `0 0 ${W} ${H}`); svg.setAttribute("preserveAspectRatio", "none");
    if (!barras.length) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="var(--soft)" font-size="14">Sin datos todavía</text>`; return; }
    const pad = { l: 40, r: 8, t: 18, b: 26 }, bruto = Math.max(...barras.map((b) => b.v || 0), 1);
    const paso = pasoBonito(Math.min(o.max || Infinity, bruto * 1.08) / 4), hi = Math.ceil(Math.min(o.max || Infinity, bruto * 1.08) / paso) * paso;
    const bw = (W - pad.l - pad.r) / barras.length, Y = (v) => pad.t + (1 - v / hi) * (H - pad.t - pad.b);
    let s = `<g class="axis">`;
    for (let v = 0; v <= hi + paso / 2; v += paso) s += `<line x1="${pad.l}" x2="${W - pad.r}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${pad.l - 6}" y="${Y(v) + 4}" text-anchor="end">${fmt(v)}</text>`;
    const cada = Math.ceil(barras.length / Math.max(1, Math.floor((W - pad.l) / 46)));
    barras.forEach((b, i) => { if (i % cada === 0) s += `<text x="${pad.l + bw * i + bw / 2}" y="${H - 6}" text-anchor="middle">${esc(b.lab)}</text>`; });
    s += `</g>`;
    barras.forEach((b, i) => {
      const fuera = (b.v || 0) > hi;   // dato anómalo (p. ej. salto de horómetro): se corta en el tope y se marca
      const x = pad.l + bw * i + bw * 0.15, w = bw * 0.7, y = Y(Math.max(0, Math.min(b.v || 0, hi)));
      s += `<rect data-i="${i}" x="${x}" y="${y}" width="${w}" height="${Math.max(0, H - pad.b - y)}" rx="3" fill="${fuera ? "var(--warn)" : (b.color || "var(--accent)")}"${fuera ? ' opacity=".55"' : ""}/>`;
      if (barras.length <= 14 && b.v) s += `<text x="${x + w / 2}" y="${Math.max(12, y - 4)}" text-anchor="middle" font-size="11.5" fill="var(--ink)">${fuera ? "▲ " : ""}${fmt(b.v, o.dec ?? 0)}</text>`;
    });
    svg.innerHTML = s;
    svg.onpointermove = (e) => {
      const i = Number(e.target.dataset?.i); if (isNaN(i)) { tip.style.display = "none"; return; }
      const b = barras[i]; tip.textContent = `${b.full || b.lab}: ${fmt(b.v, o.dec ?? 0)} ${o.u}${(b.v || 0) > hi ? " (fuera de rango: revisar dato)" : ""}`;
      tip.style.left = Math.min(Math.max(pad.l + bw * i + bw / 2, 70), W - 70) + "px"; tip.style.top = Y(Math.min(b.v || 0, hi)) + "px"; tip.style.display = "block";
    };
    svg.onpointerleave = () => (tip.style.display = "none");
  };
  draw();
  const ro = new ResizeObserver(draw); ro.observe(fig); OBS.push(ro);
}
function pasoBonito(x) { const e = Math.pow(10, Math.floor(Math.log10(x))), f = x / e; return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e; }
const fig = (id) => `<div class="fig" id="${id}"><svg role="img"></svg><div class="tip"></div></div>`;
/* ---- Gráficos por empresa: el maestro los habilita; el cliente muestra u oculta los habilitados ---- */
const GRAFICAS = {
  temp:      { nom: "Temperatura del motor", donde: "Ficha de cada máquina" },
  fuel:      { nom: "Combustible", donde: "Ficha de cada máquina" },
  amp:       { nom: "Corriente entregada", donde: "Ficha · solo generadores" },
  carga:     { nom: "Carga del motor", donde: "Ficha · vehículos y maquinaria" },
  vel:       { nom: "Velocidad", donde: "Ficha · vehículos y maquinaria" },
  uso:       { nom: "Horas de uso por día", donde: "Ficha de cada máquina" },
  flota_dia: { nom: "Uso de la flota por día", donde: "Pantalla Resumen" },
  flota_maq: { nom: "Uso por máquina", donde: "Pantalla Resumen" },
};
const G_TODAS = Object.keys(GRAFICAS);
const gHabilitada = (k, hab) => !Array.isArray(hab) || hab.includes(k);
const gOculta = (k) => (estado.perfil?.graficas_ocultas || []).includes(k);
// El maestro siempre ve todo; el cliente ve lo habilitado para su empresa y que no haya ocultado
const gVisible = (k, hab) => esMaestro() || (gHabilitada(k, hab) && !gOculta(k));
const habCliente = () => estado.perfil?.empresas?.graficas;
const chipBloqCli = (k, hab) => esMaestro() && !gHabilitada(k, hab) ? ` <span class="chip" title="Este gráfico no está habilitado para la empresa: el cliente no lo ve">🔒 No habilitado para el cliente</span>` : "";
// Selector "Mis gráficos" del cliente. claves = gráficos que aplican a esta pantalla
function selectorGraficas(claves, hab, abierto, maquinaId) {
  if (esMaestro() || !claves.length) return "";
  const hab_ = claves.filter((k) => gHabilitada(k, hab)), bloq = claves.filter((k) => !gHabilitada(k, hab));
  return `<details class="panel sel-graf" ${abierto ? "open" : ""}><summary>📊 Mis gráficos <small>${hab_.filter((k) => !gOculta(k)).length} de ${hab_.length} visibles${bloq.length ? ` · ${bloq.length} sin contratar` : ""}</small></summary>
    <p class="where" style="margin:8px 0">Elija qué gráficos quiere ver. Solo cambia su vista; no afecta a otros usuarios.</p>
    <div class="graf-op">${hab_.map((k) => `<label class="radio"><input type="checkbox" data-g="${k}" ${gOculta(k) ? "" : "checked"}> ${GRAFICAS[k].nom}</label>`).join("")}</div>
    ${bloq.length ? `<p class="where" style="margin:12px 0 6px">Disponibles con autorización del soporte:</p>
      <div class="graf-op">${bloq.map((k) => `<span class="graf-bloq">🔒 ${GRAFICAS[k].nom} <a href="#" data-pedir="${k}">Pedir activación</a></span>`).join("")}</div>` : ""}
  </details>`;
}
function enlazarSelector(cont, maquinaId, alCambiar) {
  cont.querySelectorAll(".sel-graf [data-g]").forEach((c) => (c.onchange = async () => {
    const ocultas = new Set(estado.perfil.graficas_ocultas || []);
    c.checked ? ocultas.delete(c.dataset.g) : ocultas.add(c.dataset.g);
    try { estado.perfil.graficas_ocultas = await API.rpc("guardar_graficas_ocultas", { p_ocultas: [...ocultas] }) || []; await alCambiar(); }
    catch (x) { toast(x.message); c.checked = !c.checked; }
  }));
  cont.querySelectorAll(".sel-graf [data-pedir]").forEach((a) => (a.onclick = (e) => {
    e.preventDefault();
    estado.prefSol = { tipo: "consulta", maquina: maquinaId || "", titulo: `Activar gráfico: ${GRAFICAS[a.dataset.pedir].nom}`,
      detalle: `Solicito habilitar el gráfico «${GRAFICAS[a.dataset.pedir].nom}» para nuestra empresa.` };
    location.hash = maquinaId ? `#/solicitudes/nueva/${encodeURIComponent(maquinaId)}` : "#/solicitudes/nueva";
  }));
}
function anillo(pct, centro, sub, color) {
  const r = 46, c = 2 * Math.PI * r, p = Math.max(0, Math.min(100, pct || 0));
  return `<svg class="ring" viewBox="0 0 112 112" role="img" aria-label="${esc(centro)} ${esc(sub)}">
    <circle cx="56" cy="56" r="${r}" fill="none" stroke="var(--line)" stroke-width="10"/>
    <circle cx="56" cy="56" r="${r}" fill="none" stroke="${color}" stroke-width="10" stroke-linecap="round"
      stroke-dasharray="${c * p / 100} ${c}" transform="rotate(-90 56 56)"/>
    <text x="56" y="58" text-anchor="middle" font-size="${String(centro).length > 6 ? 15 : String(centro).length > 5 ? 18 : 22}">${esc(centro)}</text>
    <text x="56" y="74" text-anchor="middle" font-size="11" style="font-weight:500;fill:var(--soft)">${esc(sub)}</text></svg>`;
}

/* ---------------- Estructura y navegación ---------------- */
const estado = { perfil: null, filtro: null, timer: null, maquinas: [] };
let _gid = 0;
/* Águila del logo con degradé atardecer suave (o un color sólido) */
function aguila(cls, color) {
  const id = "ag" + (++_gid), m = window.MARCA.aguila;
  const fill = color || `url(#${id})`;
  return `<svg class="${cls}" viewBox="${m.vb}" aria-hidden="true">${color ? "" : `<defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ecc983"/><stop offset=".45" stop-color="#e39b7b"/><stop offset=".8" stop-color="#c47896"/><stop offset="1" stop-color="#9285d6"/></linearGradient></defs>`}<path fill="${fill}" fill-rule="evenodd" d="${m.d}"/></svg>`;
}
const logotipo = (cls) => `<svg class="${cls}" viewBox="${window.MARCA.texto.vb}" role="img" aria-label="Metri-K"><path fill="currentColor" fill-rule="evenodd" d="${window.MARCA.texto.d}"/></svg>`;
const LOGO = () => `${aguila("ag-mini")}${logotipo("wm-mini")}`;
/* Panel de marca de las pantallas de acceso: sol del logo, águila y logotipo */
const MARCA_ACCESO = () => `<section class="marca" aria-hidden="false">
    <div class="escena"><div class="sol"></div>${aguila("ag-grande", "var(--noche)")}</div>
    ${logotipo("wm-grande")}
    <p>Telemetría de equipos y maquinaria en tiempo real</p>
  </section>`;

const esMaestro = () => estado.perfil?.rol === "maestro";
const nombreEmpresa = () => estado.perfil?.empresas?.nombre || "";
function marco(activa, html) {
  limpiarGraficos();
  const nav = esMaestro()
    ? [["#/", "Empresas", "flota"], ["#/solicitudes", "Solicitudes", "solicitudes"], ["#/resumen", "Resumen", "resumen"], ["#/admin", "Admin", "admin"], ["#/ayuda", "Ayuda", "ayuda"]]
    : [["#/", "Mis equipos", "flota"], ["#/solicitudes", "Solicitudes", "solicitudes"], ["#/resumen", "Resumen", "resumen"], ["#/ayuda", "Ayuda", "ayuda"]];
  $app.innerHTML = `
    <header class="top">
      <a class="logo" href="#/" aria-label="Metri-K, inicio">${LOGO()}</a>
      <nav class="nav" aria-label="Secciones">${nav.map(([h, t, k]) => `<a href="${h}" class="${k === activa ? "on" : ""}">${t}${k === "solicitudes" ? `<span class="badge" id="badgeSol" hidden></span>` : k === "admin" ? `<span class="badge" id="badgeAlta" hidden></span>` : ""}</a>`).join("")}</nav>
      <div class="who"><span class="mail">${esMaestro() ? "Soporte maestro" : esc(nombreEmpresa() || estado.perfil?.nombre || "")}</span><button id="bAj" class="ico" aria-label="Ajustes de pantalla" title="Ajustes de pantalla">${ICO_AJ}</button><button id="salir">Salir</button></div>
    </header>
    ${navigator.onLine ? "" : `<div class="offline">Sin internet: mostrando la última información recibida.</div>`}
    <main>${html}</main>`;
  document.getElementById("salir").onclick = async () => { await API.salir(); estado.perfil = null; ir(); };
  document.getElementById("bAj").onclick = abrirAjustes;
  contarSolicitudes();
}
// Insignia en "Solicitudes": al maestro le muestra las nuevas; al cliente, las que tienen respuesta en curso
async function contarSolicitudes() {
  try {
    const r = await API.get(`solicitudes?select=id&estado=eq.${esMaestro() ? "recibida" : "en_curso"}`);
    const b = document.getElementById("badgeSol"); if (!b) return;
    b.textContent = r.length; b.hidden = !r.length;
    b.title = esMaestro() ? `${r.length} solicitudes nuevas` : `${r.length} solicitudes en curso`;
    if (esMaestro()) {
      const p = await API.get("equipos_pendientes?select=mac&aprobado_en=is.null");
      const a = document.getElementById("badgeAlta");
      if (a) { a.textContent = p.length; a.hidden = !p.length; a.title = `${p.length} equipos nuevos esperando alta`; }
    }
  } catch {}
}
function detenerRefresco() { clearInterval(estado.timer); estado.timer = null; }
function refrescarCada(seg, fn) { detenerRefresco(); estado.timer = setInterval(() => { if (!document.hidden) fn().catch(manejarError); }, seg * 1000); }
function manejarError(e) {
  if (String(e.message) === "SESION") { toast("Su sesión expiró. Ingrese de nuevo."); vistaLogin(); return; }
  toast(navigator.onLine ? `No se pudo actualizar: ${e.message}` : "Sin conexión a internet");
}

/* ---------------- Vista: inicio de sesión ---------------- */
function vistaLogin() {
  detenerRefresco();
  $app.innerHTML = `
    <div class="login">${MARCA_ACCESO()}<button class="ico aj-flot" id="bAj" aria-label="Ajustes de pantalla" title="Ajustes de pantalla">${ICO_AJ}</button><div class="box">
      <h1>Bienvenido</h1>
      <p class="lead">Ingrese con la cuenta de su empresa para ver sus equipos.</p>
      <form class="f" id="flog">
        <label>Correo<input type="email" name="email" autocomplete="username" required></label>
        <label>Contraseña<input type="password" name="pass" autocomplete="current-password" required></label>
        <div class="err" id="lerr"></div>
        <button class="btn" type="submit">Entrar</button>
      </form>
      <p style="margin:14px 0 0"><button class="lnk" type="button" id="bOlvido">¿Olvidó su contraseña?</button></p>
      <form class="f" id="frec" hidden style="margin-top:8px">
        <p class="lead" style="margin:0">Escriba su correo y le enviaremos un enlace para crear una contraseña nueva.</p>
        <label>Correo<input type="email" name="email" autocomplete="username" required></label>
        <div class="err" id="rerr"></div>
        <button class="btn sec" type="submit">Enviar enlace</button>
      </form>
    </div></div>`;
  document.getElementById("bAj").onclick = abrirAjustes;
  const frec = document.getElementById("frec");
  document.getElementById("bOlvido").onclick = () => {
    frec.hidden = !frec.hidden;
    if (!frec.hidden) { frec.email.value = document.getElementById("flog").email.value; frec.email.focus(); }
  };
  frec.onsubmit = async (e) => {
    e.preventDefault();
    const b = frec.querySelector("button"), err = document.getElementById("rerr");
    b.disabled = true; err.textContent = ""; err.style.color = "";
    try {
      await API.recuperar(frec.email.value.trim());
      err.style.color = "var(--ok)";
      err.textContent = "Listo. Si el correo está registrado, le llegará un enlace en unos minutos (revise también el correo no deseado). Si no le llega, pida a su soporte Metri-K una contraseña nueva.";
    } catch (x) { err.textContent = /failed to fetch|network/i.test(x.message) ? "Sin conexión con el servidor. Revise su internet." : x.message; }
    finally { b.disabled = false; }
  };
  if (estado.avisoLogin) { document.getElementById("lerr").textContent = estado.avisoLogin; estado.avisoLogin = null; }
  document.getElementById("flog").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, b = f.querySelector("button"), err = document.getElementById("lerr");
    b.disabled = true; err.textContent = "";
    try { await API.login(f.email.value.trim(), f.pass.value); estado.perfil = null; ir(); }
    catch (x) { err.textContent = /invalid/i.test(x.message) ? "Correo o contraseña incorrectos." : x.message; }
    finally { b.disabled = false; }
  };
}

/* ---------------- Vista: crear contraseña nueva (enlace del correo) ---------------- */
function vistaNuevaClave(p) {
  detenerRefresco();
  history.replaceState(null, "", location.pathname);   // saca el token de la barra de direcciones
  $app.innerHTML = `
    <div class="login">${MARCA_ACCESO()}<div class="box">
      <h1>Contraseña nueva</h1>
      <p class="lead">Escriba la contraseña que usará desde ahora (mínimo 8 caracteres).</p>
      <form class="f" id="fnc">
        <label>Contraseña nueva<input type="password" name="p1" autocomplete="new-password" minlength="8" required></label>
        <label>Repítala<input type="password" name="p2" autocomplete="new-password" minlength="8" required></label>
        <div class="err" id="ncerr"></div>
        <button class="btn" type="submit">Guardar y entrar</button>
      </form>
    </div></div>`;
  document.getElementById("fnc").onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, b = f.querySelector("button"), err = document.getElementById("ncerr");
    if (f.p1.value !== f.p2.value) { err.textContent = "Las dos contraseñas no coinciden."; return; }
    b.disabled = true; err.textContent = "";
    try {
      await API.nuevaClave(p.get("access_token"), f.p1.value);
      API.guardar({ access_token: p.get("access_token"), refresh_token: p.get("refresh_token"), expires_at: Date.now() + (Number(p.get("expires_in")) || 3600) * 1000, user: null });
      try { const r = await fetch(`${CFG.SUPABASE_URL}/auth/v1/user`, { headers: API.hdr() }); if (r.ok) API.guardar({ ...API.ses, user: await r.json() }); } catch {}
      estado.perfil = null; toast("Contraseña guardada"); location.hash = "#/"; ir();
    } catch (x) { err.textContent = /expired|invalid|jwt/i.test(x.message) ? "El enlace venció. Pida uno nuevo desde «¿Olvidó su contraseña?»." : x.message; }
    finally { b.disabled = false; }
  };
}

async function cargarPerfil() {
  if (estado.perfil) return;
  const r = await API.get(`perfiles?select=rol,nombre,empresa_id,puede_controlar,graficas_ocultas,empresas(nombre,graficas)&user_id=eq.${API.ses.user.id}`);
  estado.perfil = r?.[0] || { rol: "pendiente", nombre: API.ses.user.email };
  if (estado.perfil.rol === "cliente" && estado.perfil.empresa_id && !estado.perfil.empresas) {
    try { estado.perfil.suspendida = await API.rpc("mi_empresa_archivada", {}); } catch {}
  }
}
function vistaSuspendida() {
  detenerRefresco();
  $app.innerHTML = `<div class="login">${MARCA_ACCESO()}<div class="box">
    <h1>Servicio en pausa</h1>
    <p class="lead">El servicio Metri-K de su empresa está suspendido, por lo que por ahora no puede ver sus equipos. Sus datos siguen guardados.</p>
    <p class="lead">Para reactivarlo, comuníquese con su soporte Metri-K.</p>
    <div class="row"><button class="btn sec" id="sp">Salir</button></div></div></div>`;
  document.getElementById("sp").onclick = async () => { await API.salir(); estado.perfil = null; ir(); };
}
function vistaPendiente() {
  detenerRefresco();
  $app.innerHTML = `<div class="login">${MARCA_ACCESO()}<div class="box">
    <h1>Cuenta en espera</h1>
    <p class="lead">La cuenta <b>${esc(API.ses.user.email)}</b> ya existe, pero el soporte de Metri-K debe asociarla a su empresa antes de que pueda ver sus máquinas.</p>
    <div class="row"><button class="btn" id="rp">Ya me aprobaron</button><button class="btn sec" id="sp">Salir</button></div></div></div>`;
  document.getElementById("rp").onclick = () => { estado.perfil = null; ir(); };
  document.getElementById("sp").onclick = async () => { await API.salir(); estado.perfil = null; ir(); };
}

/* ---------------- Vista: empresas (solo soporte maestro) ---------------- */
const CARPETA = `<svg viewBox="0 0 48 40" width="44" height="36" aria-hidden="true"><path d="M2 8a4 4 0 0 1 4-4h12l5 5h19a4 4 0 0 1 4 4v21a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--accent)" opacity=".18"/><path d="M2 14h44v20a4 4 0 0 1-4 4H6a4 4 0 0 1-4-4z" fill="var(--accent)" opacity=".55"/></svg>`;
async function vistaEmpresas() {
  marco("flota", `<h1>Empresas</h1><p class="lead">Cada carpeta es un cliente. Ábrala para ver sus equipos tal como los ve ese cliente.</p>
    <div class="counts" id="counts"></div><div class="grid" id="carpetas"><div class="empty">Cargando empresas…</div></div>`);
  const pintar = async () => {
    const [emps, ms] = await Promise.all([
      API.get("empresas?select=id,nombre,rut,contacto&archivada=is.false&order=nombre"),
      API.get("v_estado_maquinas?select=id,empresa_id,estado,nivel"),
    ]);
    const el = document.getElementById("carpetas"); if (!el) return;
    const c = { ok: 0, atencion: 0, critico: 0, sin_datos: 0 }; ms.forEach((m) => c[m.estado]++);
    document.getElementById("counts").innerHTML = ["critico", "atencion", "ok", "sin_datos"].map((k) =>
      `<div class="count ${k}" style="cursor:default"><b class="num">${c[k]}</b><span><strong>${ESTADO[k].txt}</strong>en todas las empresas</span></div>`).join("");
    const grupos = emps.map((e) => ({ ...e, ms: ms.filter((m) => m.empresa_id === e.id) }));
    const sinEmp = ms.filter((m) => !m.empresa_id);
    if (sinEmp.length) grupos.push({ id: "sin", nombre: "Sin empresa asignada", rut: "Asígnelas en Admin", ms: sinEmp });
    el.innerHTML = grupos.map((g) => {
      const peor = g.ms.reduce((a, m) => Math.max(a, n(m.nivel) || 0), 0);
      const est = g.ms.length ? ["ok", "atencion", "critico", "sin_datos"][peor] : "sin_datos";
      const cc = { ok: 0, atencion: 0, critico: 0, sin_datos: 0 }; g.ms.forEach((m) => cc[m.estado]++);
      return `<a class="card" href="#/empresa/${g.id}">
        <div class="band st-${est}"><span class="dot"></span>${g.ms.length ? (peor === 0 ? "Todo bien" : peor === 3 ? "Hay equipos sin conexión" : peor === 2 ? "Requiere atención urgente" : "Revisar pronto") : "Sin máquinas"}</div>
        <div class="body"><div class="row" style="gap:14px;flex-wrap:nowrap">${CARPETA}<div><h3>${esc(g.nombre)}</h3><div class="where">${esc(g.rut || "")}${g.contacto ? " · " + esc(g.contacto) : ""}</div></div></div>
          <div class="msg">${g.ms.length} ${g.ms.length === 1 ? "equipo" : "equipos"}</div>
          <div class="row" style="gap:8px">${["critico", "atencion", "ok", "sin_datos"].filter((k) => cc[k]).map((k) =>
            `<span class="st-${k}" style="padding:4px 10px;border-radius:99px;font-size:13px;font-weight:700">${cc[k]} ${ESTADO[k].txt.toLowerCase()}</span>`).join("")}</div>
          <div class="foot"><span>Abrir carpeta</span><span>→</span></div></div></a>`; }).join("") ||
      `<div class="empty">Aún no hay empresas. Créelas en Admin.</div>`;
  };
  await pintar();
  refrescarCada(CFG.REFRESCO_FLOTA_S, pintar);
}

/* ---------------- Vista: flota ---------------- */
function miniHTML(k, valorTxt, pct, lv) {
  return `<div class="mini"><div class="k"><span>${MEDIDAS[k].corto || MEDIDAS[k].nom}</span></div>
    <div class="v num" style="color:${lv ? colorNivel(lv) : "inherit"}">${valorTxt}</div>
    ${pct === null ? "" : `<div class="bar"><i style="width:${Math.max(0, Math.min(100, pct))}%;background:${colorNivel(lv)}"></i></div>`}</div>`;
}
function tarjeta(m) {
  const sinDatos = m.estado === "sin_datos";
  const hr = n(m.horas_restantes);
  return `<a class="card" href="#/maquina/${encodeURIComponent(m.id)}">
    <div class="band st-${m.estado}"><span class="dot"></span>${ESTADO[m.estado].txt}</div>
    <div class="body">
      <div><h3>${icoTipo(m.tipo)}${esc(m.nombre)}</h3><div class="where">${esc([tipoDe(m).nom, m.ubicacion, m.modelo].filter(Boolean).join(" · "))}</div></div>
      <div class="msg">${m.bloqueada ? `<span class="candado">${ICO_CANDADO}</span>` : ""}${esc(m.mensaje)}</div>
      <div class="minis">
        ${miniHTML("fuel", `${fmt(m.combustible_pct)} %`, n(m.combustible_pct), nivelMedida("fuel", m))}
        ${miniHTML("mant", hr === null ? "—" : hr <= 0 ? `Vencida ${fmt(-hr)} h` : `Faltan ${fmt(hr)} h`, n(m.pct_ciclo_mant), nivelMedida("mant", m))}
        ${miniHTML("temp", sinDatos ? "—" : `${fmt(m.temp_c)} °C`, null, sinDatos ? "" : nivelMedida("temp", m))}
        ${miniHTML("bat", sinDatos ? "—" : `${fmt(m.bateria_v, 1)} V`, null, sinDatos ? "" : nivelMedida("bat", m))}
      </div>
      <div class="foot"><span>Actualizado ${hace(m.recibido)}${m.modo === "SIM" ? ` <span class="chip chip-sim">Simulado</span>` : ""}</span><span class="num">${fmt(m.horometro_h, 1)} h de uso</span></div>
    </div></a>`;
}
function filtroEmpresa(empresaId) {
  if (!empresaId || empresaId === "todas") return "";
  return empresaId === "sin" ? "&empresa_id=is.null" : `&empresa_id=eq.${encodeURIComponent(empresaId)}`;
}
async function vistaFlota(empresaId) {
  let titulo = "Sus equipos", miga = "";
  if (esMaestro()) {
    const e = empresaId === "sin" ? { nombre: "Sin empresa asignada" } : empresaId === "todas" ? { nombre: "Todas las máquinas" }
      : (await API.get(`empresas?select=nombre&id=eq.${encodeURIComponent(empresaId)}`))[0];
    titulo = e ? e.nombre : "Empresa";
    miga = `<a class="back" href="#/">← Todas las empresas</a>`;
  } else if (nombreEmpresa()) titulo = nombreEmpresa();
  marco("flota", `${miga}<h1>${esc(titulo)}</h1>
    ${esMaestro() && empresaId !== "todas" && empresaId !== "sin" ? `<p class="lead" style="margin-bottom:6px"><b>Vista del cliente:</b> esto es exactamente lo que ve esta empresa al ingresar con su cuenta. <a href="#/resumen/${encodeURIComponent(empresaId)}">Ver su resumen</a></p>` : ""}
    <p class="lead">Cada tarjeta es un equipo. El color dice si está todo bien; el texto dice qué pasa. Toque una tarjeta para ver el detalle.</p>
    <div class="counts" id="counts"></div><div class="grid" id="grid"><div class="empty">Cargando máquinas…</div></div>`);
  const pintar = async () => {
    const ms = await API.get(`v_estado_maquinas?select=*${esMaestro() ? filtroEmpresa(empresaId) : ""}&order=nivel.desc,horas_restantes.asc`);
    estado.maquinas = ms;
    const c = { ok: 0, atencion: 0, critico: 0, sin_datos: 0 };
    ms.forEach((m) => c[m.estado]++);
    const counts = document.getElementById("counts"), grid = document.getElementById("grid");
    if (!counts) return;
    counts.innerHTML = ["critico", "atencion", "ok", "sin_datos"].map((k) =>
      `<button class="count ${k} ${estado.filtro === k ? "on" : ""}" data-k="${k}" aria-pressed="${estado.filtro === k}">
        <b class="num">${c[k]}</b><span><strong>${ESTADO[k].txt}</strong></span></button>`).join("");
    counts.querySelectorAll(".count").forEach((b) => (b.onclick = () => { estado.filtro = estado.filtro === b.dataset.k ? null : b.dataset.k; pintar().catch(manejarError); }));
    const vis = estado.filtro ? ms.filter((m) => m.estado === estado.filtro) : ms;
    grid.innerHTML = vis.length ? vis.map(tarjeta).join("") : `<div class="empty">${ms.length ? "Ninguna máquina en este estado." : esMaestro() ? "Esta empresa aún no tiene máquinas. Asígnelas en Admin." : "Aún no hay máquinas asociadas a su cuenta."}</div>`;
  };
  await pintar();
  refrescarCada(CFG.REFRESCO_FLOTA_S, pintar);
}

/* ---------------- Vista: detalle de máquina ---------------- */
function tileHTML(k, m, valor, dec, extra = "") {
  const M = MEDIDAS[k], lv = m.en_linea ? nivelMedida(k, m) : "";
  return `<div class="tile ${lv}">
    <div class="k"><span>${M.nom}</span><button class="help" aria-label="¿Qué es ${M.nom}?" aria-expanded="false">?</button></div>
    <div class="v num">${fmt(valor, dec)}<small>${M.u}</small></div>
    ${extra ? `<div class="hint">${extra}</div>` : ""}
    <div class="explica"><b>Qué es:</b> ${M.que}<br><b>Valor normal:</b> ${M.normal}</div></div>`;
}
/* ---------- Tipos de máquina (presets) y señales propias de cada tipo ---------- */
const ICO = {
  generador: '<path d="M4 7h16v10H4z"/><path d="M8 7V5h8v2M7 17v2M17 17v2"/><path d="M12 9l-2 3h4l-2 3"/>',
  caex: '<path d="M2 15V8h9l3 3h5l3 4v2H2z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/><path d="M11 8l2-3h6v6"/>',
  bulldozer: '<path d="M7 11V7h6l2 4"/><rect x="4" y="11" width="13" height="5" rx="1"/><path d="M4 19h13a2.5 2.5 0 0 0 0-5"/><path d="M17 12h2l2 6h-3"/>',
  minicargador: '<path d="M6 16V9h6l2 3v4"/><circle cx="7" cy="18" r="2"/><circle cx="13" cy="18" r="2"/><path d="M14 12l4-3 3 1-2 5h-3"/>',
  camion: '<rect x="2" y="7" width="12" height="9" rx="1"/><path d="M14 10h4l3 3v3h-7z"/><circle cx="6" cy="18" r="2"/><circle cx="17" cy="18" r="2"/>',
  camioneta: '<path d="M3 14l2-5h8l3 3h4a1 1 0 0 1 1 1v3H3z"/><circle cx="7" cy="17" r="2"/><circle cx="17" cy="17" r="2"/>',
};
const TIPOS = {
  generador:    { nom: "Generador", gen: true, movil: false },
  caex:         { nom: "Camión minero CAEX", gen: false, movil: true },
  bulldozer:    { nom: "Bulldozer / oruga", gen: false, movil: true },
  minicargador: { nom: "Minicargador (Bobcat)", gen: false, movil: true },
  camion:       { nom: "Camión de carretera", gen: false, movil: true },
  camioneta:    { nom: "Camioneta / vehículo (OBD-II)", gen: false, movil: true },
};
const tipoDe = (m) => TIPOS[m.tipo] || TIPOS.generador;
const icoTipo = (t, cls = "ico-tipo") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICO[t] || ICO.generador}</svg>`;
const opcionesTipo = (sel = "generador") => Object.entries(TIPOS).map(([k, t]) => `<option value="${k}" ${k === sel ? "selected" : ""}>${t.nom}</option>`).join("");
// Señales que llegan en "extra" según el tipo de máquina (mismo nombre que envía el firmware)
const MEDIDAS_X = {
  velocidad_kmh:      { nom: "Velocidad", u: "km/h", dec: 0, que: "A qué velocidad se mueve el equipo.", normal: "Depende del límite del camino o de la faena." },
  marcha:             { nom: "Marcha", u: "", dec: 0, que: "Marcha de la transmisión. 0 = neutro; números negativos = retroceso.", normal: "—", fmt: (v) => v === 0 ? "N" : v < 0 ? "R" + (v < -1 ? -v : "") : String(v) },
  carga_motor_pct:    { nom: "Carga del motor", u: "%", dec: 0, que: "Qué tan exigido está el motor respecto de su máximo.", normal: "Hasta 85 % es trabajo normal. Cerca de 100 % por mucho rato desgasta más.", nivel: (v) => v >= 98 ? "atencion" : "ok" },
  pedal_pct:          { nom: "Acelerador", u: "%", dec: 0, que: "Cuánto está pisado el acelerador.", normal: "—" },
  consumo_lh:         { nom: "Consumo", u: "L/h", dec: 1, que: "Litros de combustible por hora, en este momento.", normal: "Varía con la carga: es útil comparar entre turnos o entre equipos iguales." },
  combustible_usado_l:{ nom: "Combustible usado", u: "L", dec: 0, que: "Litros consumidos en toda la vida del motor (lo informa la computadora del motor).", normal: "Sirve para calcular el consumo por turno o por mes." },
  odometro_km:        { nom: "Odómetro", u: "km", dec: 0, que: "Kilómetros recorridos en total.", normal: "—" },
  temp_aceite_c:      { nom: "Temp. aceite motor", u: "°C", dec: 0, que: "Temperatura del aceite del motor.", normal: "En marcha: 90 a 115 °C.", nivel: (v) => v >= 125 ? "critico" : v >= 115 ? "atencion" : "ok" },
  temp_trans_c:       { nom: "Temp. transmisión", u: "°C", dec: 0, que: "Temperatura del aceite de la transmisión.", normal: "70 a 100 °C. Sobre 105 °C, revisar carga y enfriador.", nivel: (v) => v >= 120 ? "critico" : v >= 105 ? "atencion" : "ok" },
  presion_turbo_kpa:  { nom: "Presión de turbo", u: "kPa", dec: 0, que: "Presión del aire que el turbo entrega al motor.", normal: "Sube con la carga. Si con carga alta queda baja, puede haber una fuga de aire." },
  temp_admision_c:    { nom: "Temp. de admisión", u: "°C", dec: 0, que: "Temperatura del aire que entra al motor.", normal: "Hasta ~60 °C.", nivel: (v) => v >= 75 ? "atencion" : "ok" },
  refrigerante_pct:   { nom: "Nivel de refrigerante", u: "%", dec: 0, que: "Cuánto líquido refrigerante hay en el depósito.", normal: "Sobre 85 %.", nivel: (v) => v < 70 ? "critico" : v < 85 ? "atencion" : "ok" },
  def_pct:            { nom: "Nivel de DEF / AdBlue", u: "%", dec: 0, que: "Líquido que reduce las emisiones. Si se acaba, el motor limita su potencia.", normal: "Sobre 20 %.", nivel: (v) => v < 10 ? "critico" : v < 20 ? "atencion" : "ok" },
  aire_freno_kpa:     { nom: "Aire de frenos", u: "kPa", dec: 0, que: "Presión del sistema de frenos de aire.", normal: "690 a 860 kPa (100 a 125 psi). Bajo 550 kPa los frenos pueden aplicarse solos.", nivel: (v) => v < 550 ? "critico" : v < 650 ? "atencion" : "ok" },
  temp_ambiente_c:    { nom: "Temp. ambiente", u: "°C", dec: 0, que: "Temperatura del aire alrededor del equipo.", normal: "—" },
};
function tileX(k, m) {
  const M = MEDIDAS_X[k], v = n(m.extra && m.extra[k]);
  const lv = m.en_linea && v !== null && M.nivel ? M.nivel(v) : "";
  return `<div class="tile ${lv}">
    <div class="k"><span>${M.nom}</span><button class="help" aria-label="¿Qué es ${M.nom}?" aria-expanded="false">?</button></div>
    <div class="v num">${v === null ? "—" : M.fmt ? M.fmt(v) : fmt(v, M.dec)}<small>${M.u}</small></div>
    <div class="explica"><b>Qué es:</b> ${M.que}<br><b>Valor normal:</b> ${M.normal}</div></div>`;
}

/* ---------- Energía entregada: monofásico (fase–neutro), trifásico (fase–fase) y corriente ---------- */
const NOM_LN = 220, NOM_LL = 380;   // red chilena: 220 V monofásico / 380 V trifásico
const nivelTension = (v, nom) => { if (v === null) return ""; const d = Math.abs(v - nom) / nom; return d <= 0.10 ? "ok" : d <= 0.15 ? "atencion" : "critico"; };
function energiaHTML(m) {
  const enMarcha = n(m.rpm) > 300, online = m.en_linea;
  const ln = [n(m.v_l1n), n(m.v_l2n), n(m.v_l3n)];
  const llMed = [n(m.v_l1l2), n(m.v_l2l3), n(m.v_l3l1)];
  const pares = [[0, 1], [1, 2], [2, 0]];
  // Si el equipo no envía fase–fase, se calcula desde fase–neutro (sistema equilibrado: × √3) y se indica
  const ll = llMed.map((v, i) => v !== null ? { v, calc: false }
    : (ln[pares[i][0]] !== null && ln[pares[i][1]] !== null) ? { v: (ln[pares[i][0]] + ln[pares[i][1]]) / 2 * Math.sqrt(3), calc: true } : { v: null, calc: false });
  const a = [n(m.a1), n(m.a2), n(m.a3)], aOk = a.filter((x) => x !== null);
  const aProm = aOk.length ? aOk.reduce((s, x) => s + x, 0) / aOk.length : null;
  const deseq = aOk.length === 3 && aProm > 5 ? Math.max(...aOk.map((x) => Math.abs(x - aProm))) / aProm * 100 : null;
  const llOk = ll.filter((x) => x.v !== null).map((x) => x.v);
  const llProm = llOk.length ? llOk.reduce((s, x) => s + x, 0) / llOk.length : null;
  const kva = aOk.length === 3 && llProm !== null ? Math.sqrt(3) * llProm * aProm / 1000 : null;
  const aMax = Math.max(1, ...aOk) * 1.15;
  const fila = (et, v, lv, extra = "") => `<div class="efila ${online && enMarcha ? lv : ""}"><span class="ef-k">${et}</span><span class="ef-v num">${v === null ? "—" : fmt(v, 0)}<small>V</small></span>${extra}</div>`;
  const detenido = online && !enMarcha;
  const lvDeseq = deseq === null ? "" : deseq > 20 ? "critico" : deseq > 10 ? "atencion" : "ok";
  return `<h2>Energía entregada</h2>
    <p class="lead" style="margin-top:-4px">${detenido ? "El generador está detenido: no está entregando energía." : online ? "Lo que el generador está entregando ahora a la faena." : "Sin conexión: se muestran los últimos valores recibidos."}</p>
    <div class="energia">
      <section class="panel">
        <h3>Monofásico <span>fase–neutro</span></h3>
        <p class="ayuda">Lo que llega a enchufes, iluminación y equipos de 220 V. Normal: ${Math.round(NOM_LN * 0.9)}–${Math.round(NOM_LN * 1.1)} V.</p>
        ${["L1–N", "L2–N", "L3–N"].map((et, i) => fila(et, ln[i], nivelTension(ln[i], NOM_LN))).join("")}
      </section>
      <section class="panel">
        <h3>Trifásico <span>fase–fase</span></h3>
        <p class="ayuda">Lo que usan motores, bombas y tableros de 380 V. Normal: ${Math.round(NOM_LL * 0.9)}–${Math.round(NOM_LL * 1.1)} V.</p>
        ${["L1–L2", "L2–L3", "L3–L1"].map((et, i) => fila(et, ll[i].v, nivelTension(ll[i].v, NOM_LL), ll[i].calc ? `<span class="ef-calc" title="El equipo no envió este valor: se calcula desde fase–neutro × √3">calculado</span>` : "")).join("")}
      </section>
      <section class="panel">
        <h3>Corriente <span>por fase</span></h3>
        <p class="ayuda">Cuánta carga alimenta cada fase. Lo ideal es que las tres sean parecidas.</p>
        ${["L1", "L2", "L3"].map((et, i) => `<div class="efila"><span class="ef-k">${et}</span>
          <span class="ef-bar"><i style="width:${a[i] === null ? 0 : Math.min(100, a[i] / aMax * 100)}%"></i></span>
          <span class="ef-v num">${a[i] === null ? "—" : fmt(a[i], 0)}<small>A</small></span></div>`).join("")}
        <div class="eresumen">
          <div><span>Promedio</span><b class="num">${aProm === null ? "—" : fmt(aProm, 0) + " A"}</b></div>
          <div class="${online && enMarcha ? lvDeseq : ""}"><span>Desequilibrio</span><b class="num">${deseq === null ? "—" : fmt(deseq, 0) + " %"}</b></div>
          <div><span>Potencia aparente</span><b class="num">${kva === null ? "—" : "≈ " + fmt(kva, 1) + " kVA"}</b></div>
        </div>
        ${deseq !== null && deseq > 10 && online && enMarcha ? `<p class="ayuda" style="margin:8px 0 0">Una fase lleva bastante más carga que las otras: conviene repartir los consumos monofásicos entre L1, L2 y L3.</p>` : ""}
      </section>
    </div>`;
}
const ICO_CANDADO = `<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>`;
const EVENTO_TXT = { parada: "Parada y bloqueo", desbloqueo_autorizado: "Desbloqueo autorizado", desbloqueado: "Desbloqueado en el equipo" };
/* ---------- Control remoto (solo soporte maestro) ---------- */
const ORDEN = {
  arrancar: { txt: "Arrancar", ico: "▶", clase: "", desc: "Cierra el relé de marcha: el controlador arranca el generador y lo mantiene en marcha." },
  detener:  { txt: "Detener", ico: "■", clase: "sec", desc: "Abre el relé de marcha: el controlador hace una parada normal, con enfriamiento." },
  bloquear: { txt: "Parada de emergencia y bloqueo", ico: "⛔", clase: "peligro", desc: "Activa el relé de parada de emergencia y deja el equipo bloqueado hasta que usted autorice el desbloqueo." },
};
const ESTADO_ORDEN = { pendiente: "esperando al equipo", enviado: "entregada, esperando confirmación", ejecutado: "ejecutada ✓", rechazado: "rechazada", cancelado: "cancelada" };
const estadoOrden = (o) => o.estado === "rechazado" && /no confirm/i.test(o.detalle || "") ? "sin respuesta del equipo" : ESTADO_ORDEN[o.estado];
// Maestro: todas las máquinas. Cliente: las de su empresa, si el soporte no le quitó el permiso
const puedeControlar = () => esMaestro() || (estado.perfil?.rol === "cliente" && estado.perfil?.puede_controlar !== false);
const segsDesde = (iso) => Math.max(0, Math.round((Date.now() - new Date(iso)) / 1000));
function controlHTML(m, cmds) {
  const t = tipoDe(m), online = m.en_linea, enMarcha = n(m.rpm) > 300, ult = cmds[0];
  const enCurso = ult && (ult.estado === "pendiente" || ult.estado === "enviado") && segsDesde(ult.creado) < 150;
  const reciente = ult && !enCurso && ult.resuelto_en && segsDesde(ult.resuelto_en) < 600;
  const nombreOrden = (o) => o.tipo === "bloquear" && t.movil ? "Bloquear arranque" : ORDEN[o.tipo].txt;
  const chip = (txt, cls) => `<span class="chip ${cls}">${txt}</span>`;
  const estado = `<div class="ctl-estado">
      ${chip(enMarcha ? "Motor en marcha" : "Motor detenido", enMarcha ? "sol-resuelta" : "")}
      ${t.gen ? chip(m.marcha_remota ? "Partida remota activa" : "Partida remota: no", m.marcha_remota ? "sol-recibida" : "") : ""}
      ${chip(m.bloqueada ? (t.movil && !m.bloqueo_rele ? "Bloqueo pendiente" : "Bloqueado") : "Sin bloqueo", m.bloqueada ? "sol-urgente" : "")}
      ${online ? "" : chip("Sin conexión", "")}</div>`;
  const seguimiento = enCurso ? `<p class="ctl-seg en-curso"><span class="spin"></span><span><b>${nombreOrden(ult)}</b>: ${ESTADO_ORDEN[ult.estado]} (hace ${segsDesde(ult.creado)} s). El equipo la recibe en su próxima comunicación, cada ~5 s.</span></p>`
    : reciente ? `<p class="ctl-seg ${ult.estado === "ejecutado" ? "ok" : "mal"}"><span><b>${nombreOrden(ult)}</b>: ${estadoOrden(ult)}${ult.detalle && estadoOrden(ult) === ESTADO_ORDEN[ult.estado] ? ` · ${esc(ult.detalle)}` : ""}</span></p>` : "";
  if (!puedeControlar()) return `<section class="panel control"><div class="ctl-head"><h3>Control remoto</h3></div>${estado}${seguimiento}
    <p class="where" style="margin:8px 0 0">Su cuenta puede ver el estado, pero no dar órdenes a distancia.
      <a href="#/solicitudes/nueva/${encodeURIComponent(m.id)}">Pedirlo al soporte</a></p></section>`;
  const dis = (cond) => (cond || enCurso || !online ? "disabled" : "");
  const botones = t.gen
    ? `<button class="btn" data-orden="arrancar" ${dis(m.bloqueada || enMarcha || m.marcha_remota)}>${ORDEN.arrancar.ico} Arrancar</button>
       <button class="btn sec" data-orden="detener" ${dis(!enMarcha && !m.marcha_remota)}>${ORDEN.detener.ico} Detener</button>
       <button class="btn peligro" data-orden="bloquear" ${dis(m.bloqueada)}>${ORDEN.bloquear.ico} Parada de emergencia y bloqueo</button>`
    : `<button class="btn peligro" data-orden="bloquear" ${dis(m.bloqueada)}>🔒 Bloquear arranque</button>`;
  return `<section class="panel control">
    <div class="ctl-head"><h3>Control remoto</h3><span class="where">Cada orden queda registrada con el nombre de quien la da</span></div>
    ${estado}
    <div class="ctl-botones">${botones}</div>
    ${seguimiento}
    ${!online ? `<p class="where" style="margin:8px 0 0">El equipo no está conectado: las órdenes se habilitan cuando vuelva a comunicarse.</p>` : ""}
    ${t.movil ? `<p class="where" style="margin:8px 0 0">Por seguridad, los equipos móviles no se arrancan ni se detienen a distancia. El bloqueo impide el arranque y se aplica con el equipo detenido y el motor apagado.</p>`
      : `<p class="where" style="margin:8px 0 0">Para arrancar a distancia, el controlador debe estar en modo AUTO. El desbloqueo nunca arranca el generador.</p>`}
  </section>`;
}
function historialControlHTML(evs, cmds) {
  const items = [
    ...evs.map((e) => ({ ts: e.ts, html: `<b>${EVENTO_TXT[e.tipo] || e.tipo}</b>${e.detalle ? ` · ${esc(e.detalle)}` : ""}${e.usuario ? ` · ${esc(e.usuario)}` : ""}` })),
    ...cmds.map((c) => ({ ts: c.creado, html: `<b>Orden: ${c.tipo === "bloquear" ? "bloquear" : ORDEN[c.tipo].txt.toLowerCase()}</b> · ${esc(c.por || "")} · ${estadoOrden(c)}${c.detalle && estadoOrden(c) === ESTADO_ORDEN[c.estado] ? ` (${esc(c.detalle)})` : ""}` })),
  ].sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, 8);
  return items.length ? `<section class="panel eventos"><h3 style="margin:0 0 6px">Historial de control</h3><ul>
    ${items.map((i) => `<li><span class="where">${fechaHora(i.ts)}</span> ${i.html}</li>`).join("")}</ul></section>` : "";
}
// Confirmación reforzada: arrancar y la parada de emergencia piden escribir el ID de la máquina
function confirmarOrden(m, tipo, repintar) {
  const t = tipoDe(m), fuerte = tipo === "arrancar" || (tipo === "bloquear" && !t.movil);
  const titulo = tipo === "bloquear" && t.movil ? "Bloquear arranque" : ORDEN[tipo].txt;
  const checks = {
    arrancar: ["Nadie está trabajando en el generador, en el tablero ni en la red que alimenta.", "El controlador está en modo AUTO y el generador está listo para operar."],
    detener: ["Los consumos de la faena pueden quedarse sin energía."],
    bloquear: t.movil ? ["El bloqueo impedirá que el equipo arranque hasta que usted autorice el desbloqueo."]
                      : ["El generador se detendrá DE INMEDIATO, sin enfriamiento, y la faena se quedará sin energía.", "Quedará bloqueado hasta que usted autorice el desbloqueo."],
  }[tipo];
  let d = document.getElementById("dlgOrden");
  if (!d) { d = document.createElement("dialog"); d.id = "dlgOrden"; d.className = "dlg"; document.body.appendChild(d); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); }
  d.innerHTML = `<form class="f" id="fOrden" style="padding:18px 20px 16px">
    <div class="dlg-head"><h2>${tipo === "bloquear" ? "⛔ " : ""}${titulo}: ${esc(m.nombre)}</h2><button type="button" class="x" aria-label="Cerrar">✕</button></div>
    <p style="margin:0">${tipo === "bloquear" && t.movil ? "Impide que el equipo arranque. Se aplica cuando esté detenido y con el motor apagado; nunca corta un motor en marcha." : ORDEN[tipo].desc}</p>
    ${checks.map((c, i) => `<label class="radio" style="align-items:flex-start"><input type="checkbox" required name="c${i}" style="margin-top:3px"><span>${c}</span></label>`).join("")}
    ${fuerte ? `<label>Para confirmar, escriba el identificador <b class="mac">${esc(m.id)}</b><input name="conf" autocomplete="off" spellcheck="false" required></label>` : ""}
    <div class="err"></div>
    <div class="row"><button class="btn ${ORDEN[tipo].clase}" type="submit">${titulo}</button><button class="btn sec" type="button" id="ordCancelar">Cancelar</button></div>
  </form>`;
  const f = d.querySelector("#fOrden");
  d.querySelector(".x").onclick = d.querySelector("#ordCancelar").onclick = () => d.close();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const err = f.querySelector(".err"), b = f.querySelector('button[type="submit"]');
    if (fuerte && f.conf.value.trim().toUpperCase() !== m.id.toUpperCase()) { err.textContent = "El identificador no coincide."; return; }
    b.disabled = true; err.textContent = "";
    try { await API.rpc("enviar_comando", { p_maquina: m.id, p_tipo: tipo }); d.close(); toast(`Orden "${titulo}" enviada. El equipo la recibirá en unos segundos.`, 5000); await repintar(); }
    catch (x) { err.textContent = x.message; b.disabled = false; }
  };
  d.showModal();
}

async function vistaMaquina(id) {
  marco("flota", `<a class="back" id="volver" href="#/">← Volver</a><div id="det"><div class="empty">Cargando…</div></div>`);
  let horas = 0;                       // 0 = "En vivo": últimos 30 min, un punto nuevo cada ~5 s
  const VIVO_MS = 30 * 60e3, vivo = [];
  const puntoVivo = (t, x) => ({ t, temp_c: n(x.temp_c), combustible_pct: n(x.combustible_pct), rpm: n(x.rpm),
    corriente_prom: [x.a1, x.a2, x.a3].some((a) => n(a) !== null) ? ((n(x.a1) || 0) + (n(x.a2) || 0) + (n(x.a3) || 0)) / 3 : null,
    velocidad_kmh: n(x.extra && x.extra.velocidad_kmh), carga_pct: n(x.extra && x.extra.carga_motor_pct) });
  // Semilla: los últimos 30 min del historial (1 punto por minuto)
  try {
    const hs = await API.get(`historial?select=ts,rpm,temp_c,combustible_pct,a1,a2,a3,extra&maquina_id=eq.${encodeURIComponent(id)}&ts=gte.${new Date(Date.now() - VIVO_MS).toISOString()}&order=ts`);
    for (const x of hs) vivo.push(puntoVivo(new Date(x.ts).getTime(), x));
  } catch {}
  const [mant, resumen] = await Promise.all([
    API.get(`mantenciones?select=fecha,horometro_h,descripcion,responsable&maquina_id=eq.${encodeURIComponent(id)}&order=horometro_h.desc&limit=10`),
    API.get(`v_resumen_diario?select=dia,horas_uso,temp_max,combustible_min&maquina_id=eq.${encodeURIComponent(id)}&order=dia.desc&limit=30`),
  ]);
  const ult7 = resumen.slice(0, 7), horasDia = ult7.length ? ult7.reduce((s, r) => s + (n(r.horas_uso) || 0), 0) / ult7.length : 0;
  let hab = esMaestro() ? null : habCliente(), habCargada = !esMaestro();

  const pintar = async () => {
    const [r, evs, cmds] = await Promise.all([
      API.get(`v_estado_maquinas?select=*&id=eq.${encodeURIComponent(id)}`),
      API.get(`eventos_maquina?select=ts,tipo,detalle,usuario&maquina_id=eq.${encodeURIComponent(id)}&order=ts.desc&limit=8`).catch(() => []),
      API.get(`comandos?select=id,tipo,estado,creado,por,enviado_en,resuelto_en,detalle&maquina_id=eq.${encodeURIComponent(id)}&order=creado.desc&limit=8`).catch(() => []),
    ]);
    const m = r[0], det = document.getElementById("det");
    if (m && m.recibido && m.en_linea) {                 // agrega la lectura nueva al gráfico en vivo
      const t = new Date(m.recibido).getTime();
      if (!vivo.length || t > vivo[vivo.length - 1].t) vivo.push(puntoVivo(t, m));
      while (vivo.length && vivo[0].t < Date.now() - VIVO_MS) vivo.shift();
    }
    if (!det) return;
    if (!m) { det.innerHTML = `<div class="empty">No se encontró la máquina o no tiene acceso a ella.</div>`; return; }
    const vol = document.getElementById("volver");
    if (vol) { vol.href = esMaestro() ? `#/empresa/${m.empresa_id || "sin"}` : "#/"; vol.textContent = `← Volver a ${esMaestro() ? (m.empresa || "Sin empresa") : "mis equipos"}`; }
    if (!habCargada) { habCargada = true; if (m.empresa_id) { try { hab = (await API.get(`empresas?select=graficas&id=eq.${m.empresa_id}`))[0]?.graficas; } catch {} } }
    limpiarGraficos();
    const hr = n(m.horas_restantes), lvM = nivelMedida("mant", m);
    const abiertos = [...det.querySelectorAll(".tile.abierto")].map((t) => t.dataset.k);
    const selAbierto = !!det.querySelector(".sel-graf[open]");
    const lineas = [["temp", "gTemp", "Temperatura del motor", "La franja verde es el rango normal en marcha."],
      ["fuel", "gFuel", "Combustible", "Las subidas son cargas de estanque."]]
      .concat(tipoDe(m).gen ? [["amp", "gAmp", "Corriente entregada", "Promedio de las 3 fases: muestra cuánta carga está alimentando."]]
        : [["carga", "gCarga", "Carga del motor", "Qué tan exigido estuvo el motor."], ["vel", "gVel", "Velocidad", "Promedio por intervalo: muestra cuándo estuvo en movimiento."]]);
    const lineasVis = lineas.filter(([k]) => gVisible(k, hab));
    const tabs = `<div class="tabs" role="tablist">${[[0, "● En vivo"], [24, "24 h"], [72, "3 días"], [168, "7 días"]].map(([h, t]) => `<button data-h="${h}" class="${h === horas ? "on" : ""}${h === 0 ? " vivo" : ""}">${t}</button>`).join("")}</div>`;
    const verUso = gVisible("uso", hab);
    det.innerHTML = `
      <div class="tit-fila"><h1>${esc(m.nombre)}</h1><a class="btn sec" href="#/informe/${encodeURIComponent(m.id)}">📄 Informe y datos</a></div>
      <p class="lead">${icoTipo(m.tipo, "ico-tipo ico-lead")}${esc([tipoDe(m).nom, m.modelo, m.empresa || m.cliente, m.ubicacion].filter(Boolean).join(" · "))} · Actualizado ${hace(m.recibido)}${m.modo === "SIM" ? ` <span class="chip chip-sim" title="El Metri-K está en modo simulador: estos datos no vienen de un equipo real">Datos simulados</span>` : ""}</p>
      <section class="hero st-${m.estado}">
        <div><div class="label"><span class="dot"></span>${ESTADO[m.estado].txt}</div>
          <div class="big">${esc(m.mensaje)}</div>
          <ul class="todo">${queHacer(m, horasDia).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
          ${esMaestro() ? "" : `<a class="btn sec pedir" href="#/solicitudes/nueva/${encodeURIComponent(m.id)}">Pedir ayuda con este equipo</a>`}</div>
        ${anillo(n(m.pct_ciclo_mant), hr === null ? "—" : hr <= 0 ? `−${fmt(-hr)} h` : `${fmt(hr)} h`, hr !== null && hr <= 0 ? "vencida" : "restantes", colorNivel(lvM))}
      </section>
      ${controlHTML(m, cmds)}
      ${m.bloqueada ? `<section class="panel bloqueo">
        <div class="bloq-ico" aria-hidden="true">${ICO_CANDADO}</div>
        <div><h3>${!tipoDe(m).movil ? "Equipo detenido y bloqueado" : m.bloqueo_rele ? "Arranque inhibido" : "Inhibición de arranque pendiente"}</h3>
          <p>Motivo: <b>${esc(m.bloqueo_motivo || "sin motivo")}</b> · desde ${fechaHora(m.bloqueo_desde)}. ${!tipoDe(m).movil
            ? "El relé de parada de emergencia del Metri-K está activo: el equipo no puede arrancar."
            : m.bloqueo_rele ? "El relé de inhibición de arranque está activo: el equipo no puede arrancar."
            : "Se aplicará cuando el equipo esté detenido y con el motor apagado. Por seguridad, nunca se corta un motor en marcha ni un vehículo en movimiento."}</p>
          ${m.desbloqueo_autorizado_en
            ? `<p class="bloq-ok">Desbloqueo autorizado por ${esc(m.desbloqueo_por || "soporte")} el ${fechaHora(m.desbloqueo_autorizado_en)}. Se aplica en cuanto el equipo se comunique (cada 5 s si tiene conexión).</p>`
            : puedeControlar() ? `<button class="btn" id="bDesbloq">Autorizar desbloqueo</button>`
            : `<a class="btn sec" href="#/solicitudes/nueva/${encodeURIComponent(m.id)}">Pedir el desbloqueo al soporte</a>`}
          <p class="where" style="margin:10px 0 0">El desbloqueo no arranca el equipo: solo libera el bloqueo para que un operador lo arranque en terreno.</p>
        </div></section>` : ""}
      ${historialControlHTML(evs, cmds)}
      <h2>Cómo está ahora</h2>
      <div class="tiles" id="tiles">
        ${tileHTML("rpm", m, m.rpm, 0, n(m.rpm) > 300 ? "Motor en marcha" : "Motor detenido")}
        ${tileHTML("temp", m, m.temp_c, 0)}
        ${tileHTML("oil", m, m.aceite_kpa, 0, m.aceite_kpa !== null ? `${fmt(n(m.aceite_kpa) / 100, 1)} bar` : "")}
        ${tileHTML("fuel", m, m.combustible_pct, 0)}
        ${tileHTML("bat", m, m.bateria_v, 1, `Sistema de ${m.voltaje_sistema} V`)}
        ${tipoDe(m).gen ? tileHTML("freq", m, m.frecuencia_hz, 1) : ""}
        ${tileHTML("horo", m, m.horometro_h, 1, horasDia ? `Promedio: ${fmt(horasDia, 1)} h de uso al día` : "")}
        ${Object.keys(MEDIDAS_X).filter((k) => m.extra && m.extra[k] !== undefined).map((k) => tileX(k, m)).join("")}
      </div>
      ${tipoDe(m).gen ? energiaHTML(m) : ""}
      ${selectorGraficas(lineas.map(([k]) => k).concat("uso"), hab, selAbierto, m.id)}
      <div class="two" style="margin-top:18px">
        ${lineasVis.length ? `<section class="panel">
          ${lineasVis.map(([k, id, t, d], i) => `<div class="chart-head"${i ? ` style="margin-top:14px"` : ""}><div><h3>${t}${chipBloqCli(k, hab)}</h3><p>${d}</p></div>${i ? "" : tabs}</div>
          ${fig(id)}`).join("")}
        </section>` : ""}
        <div style="display:grid;gap:16px">
          ${verUso ? `<section class="panel"><div class="chart-head"><div><h3>Horas de uso por día${chipBloqCli("uso", hab)}</h3><p>Últimos ${Math.min(14, resumen.length)} días</p></div></div>${fig("gUso")}</section>` : ""}
          <section class="panel">
            <div class="row" style="justify-content:space-between"><h3 style="margin:0">Mantenciones</h3>
              ${esMaestro() ? `<button class="btn sec" id="bMant">Registrar mantención</button>` : ""}</div>
            <p class="lead" style="margin:6px 0 8px">Cada ${fmt(m.intervalo_mant_h)} h de uso. Última: ${m.fecha_ultima_mant ? new Date(m.fecha_ultima_mant + "T12:00").toLocaleDateString("es-CL") : "sin registro"} con ${fmt(m.horas_ultima_mant, 1)} h.</p>
            <div id="fMant"></div>
            ${mant.length ? `<table><thead><tr><th>Fecha</th><th class="r">Horómetro</th><th>Trabajo</th></tr></thead><tbody>
              ${mant.map((x) => `<tr><td>${new Date(x.fecha + "T12:00").toLocaleDateString("es-CL")}</td><td class="r num">${fmt(x.horometro_h, 1)}</td><td>${esc(x.descripcion || "")}${x.responsable ? `<br><small style="color:var(--soft)">${esc(x.responsable)}</small>` : ""}</td></tr>`).join("")}
            </tbody></table>` : `<p class="lead" style="margin:0">Aún no hay mantenciones registradas en el sistema.</p>`}
          </section>
        </div>
      </div>`;
    det.querySelectorAll(".tile").forEach((t, i) => { t.dataset.k = i; if (abiertos.includes(String(i))) t.classList.add("abierto"); });
    det.querySelectorAll("[data-orden]").forEach((b) => (b.onclick = () => confirmarOrden(m, b.dataset.orden, pintar)));
    const bD = document.getElementById("bDesbloq");
    if (bD) bD.onclick = async () => {
      if (!confirm(`¿Autorizar el desbloqueo de ${m.nombre}?\n\nConfirme que la causa de la parada fue revisada y que es seguro volver a operar. El Metri-K liberará el relé; el equipo NO arranca solo.`)) return;
      bD.disabled = true;
      try { await API.rpc("autorizar_desbloqueo", { p_maquina: m.id }); toast("Desbloqueo autorizado. El equipo lo aplicará en su próxima comunicación."); await pintar(); }
      catch (x) { toast(x.message); bD.disabled = false; }
    };
    det.querySelectorAll(".help").forEach((b) => (b.onclick = () => { const t = b.closest(".tile"); t.classList.toggle("abierto"); b.setAttribute("aria-expanded", t.classList.contains("abierto")); }));
    det.querySelectorAll(".tabs button").forEach((b) => (b.onclick = () => { horas = Number(b.dataset.h); pintar().catch(manejarError); }));
    enlazarSelector(det, m.id, pintar);
    const bm = document.getElementById("bMant");
    if (bm) bm.onclick = () => formMantencion(m, pintar);
    const usos = resumen.slice(0, 14).reverse().map((x) => ({ lab: new Date(x.dia + "T12:00").toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" }), full: new Date(x.dia + "T12:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" }), v: n(x.horas_uso) }));
    if (verUso) barChart(document.getElementById("gUso"), usos, { u: "h", dec: 1, max: 24 });
    if (!lineasVis.length) return;
    // En vivo: un punto por lectura (cada ~5 s). Historial: promedios que calcula el servidor
    const serie = horas === 0 ? vivo : (await API.rpc("serie_maquina_v2", { p_maquina: id, p_horas: horas })).map((p) => ({ ...p, t: new Date(p.ts).getTime() }));
    const pts = (k) => {
      const out = serie.map((p) => ({ t: p.t, v: n(p[k]) }));
      if (horas === 0 && out.length) out.push({ t: Math.max(Date.now(), out[out.length - 1].t), v: null });   // el eje llega hasta "ahora"
      return out;
    };
    if (document.getElementById("gTemp")) lineChart(document.getElementById("gTemp"), pts("temp_c"), { u: "°C", banda: [75, 95], color: "var(--crit)" });
    if (document.getElementById("gFuel")) lineChart(document.getElementById("gFuel"), pts("combustible_pct"), { u: "%", min: 0, max: 100, color: "var(--accent)" });
    if (document.getElementById("gAmp")) lineChart(document.getElementById("gAmp"), pts("corriente_prom"), { u: "A", min: 0, color: "var(--accent-2)", dec: 0 });
    if (document.getElementById("gCarga")) lineChart(document.getElementById("gCarga"), pts("carga_pct"), { u: "%", min: 0, max: 100, color: "var(--accent-2)", dec: 0 });
    if (document.getElementById("gVel")) lineChart(document.getElementById("gVel"), pts("velocidad_kmh"), { u: "km/h", min: 0, color: "var(--accent)", dec: 0 });
  };
  await pintar();
  refrescarCada(CFG.REFRESCO_DETALLE_S, async () => { if (!document.querySelector("#fMant form")) await pintar(); });
}
function formMantencion(m, alTerminar) {
  const cont = document.getElementById("fMant");
  cont.innerHTML = `<form class="f" style="margin:8px 0 14px">
    <label>Horómetro al hacer la mantención (h)<input name="h" type="number" step="0.1" min="0" required value="${n(m.horometro_h) !== null ? n(m.horometro_h).toFixed(1) : ""}"></label>
    <label>Fecha<input name="f" type="date" required value="${new Date().toISOString().slice(0, 10)}"></label>
    <label>Trabajo realizado<input name="d" maxlength="200" placeholder="Cambio de aceite y filtros"></label>
    <label>Responsable<input name="r" maxlength="80"></label>
    <div class="err"></div>
    <div class="row"><button class="btn" type="submit">Guardar</button><button class="btn sec" type="button" id="cMant">Cancelar</button></div></form>`;
  const f = cont.querySelector("form");
  document.getElementById("cMant").onclick = () => (cont.innerHTML = "");
  f.onsubmit = async (e) => {
    e.preventDefault(); const b = f.querySelector("button"); b.disabled = true;
    try {
      await API.post("mantenciones", { maquina_id: m.id, horometro_h: Number(f.h.value), fecha: f.f.value, descripcion: f.d.value || null, responsable: f.r.value || null });
      toast("Mantención registrada. El contador vuelve a cero."); cont.innerHTML = ""; await alTerminar();
    } catch (x) { f.querySelector(".err").textContent = x.message; b.disabled = false; }
  };
}

/* ---------------- Vista: informe de máquina (PDF con "Guardar como PDF" + datos CSV) ---------------- */
const EPISODIO = {
  temp_motor:       { nom: "Temperatura del motor alta", f: (v) => `${fmt(v, 0)} °C`, accion: "Revisar nivel de refrigerante, limpieza del radiador, correa del ventilador y termostato." },
  presion_aceite:   { nom: "Presión de aceite baja", f: (v) => `${fmt(v, 0)} kPa`, accion: "Revisar nivel y calidad del aceite, filtro, bomba y sensor de presión. No operar con presión baja." },
  combustible:      { nom: "Combustible bajo", f: (v) => `${fmt(v, 0)} %`, accion: "Recargar con más frecuencia: operar en reserva arrastra sedimentos al sistema de inyección." },
  bateria:          { nom: "Batería baja", f: (v) => `${fmt(v, 1)} V`, accion: "Revisar alternador, bornes y hacer una prueba de carga a la batería." },
  frecuencia:       { nom: "Frecuencia fuera de rango", f: (v) => `±${fmt(v, 1)} Hz`, accion: "Revisar el regulador de velocidad (gobernador) y las conexiones o desconexiones bruscas de carga." },
  voltaje:          { nom: "Voltaje fuera de rango", f: (v) => `±${fmt(v * 100, 0)} %`, accion: "Revisar el regulador de voltaje (AVR), la excitación y las conexiones del alternador." },
  desequilibrio:    { nom: "Desequilibrio de corriente", f: (v) => `${fmt(v * 100, 0)} %`, accion: "Repartir las cargas monofásicas entre L1, L2 y L3: el desequilibrio calienta el alternador." },
  temp_transmision: { nom: "Temperatura de transmisión alta", f: (v) => `${fmt(v, 0)} °C`, accion: "Revisar nivel y enfriador del aceite de transmisión; evitar operar en sobrecarga." },
  temp_aceite:      { nom: "Temperatura del aceite alta", f: (v) => `${fmt(v, 0)} °C`, accion: "Revisar enfriador de aceite, nivel y la carga de trabajo." },
  refrigerante:     { nom: "Nivel de refrigerante bajo", f: (v) => `${fmt(v, 0)} %`, accion: "Rellenar refrigerante y buscar fugas en mangueras, bomba de agua y radiador." },
  aire_frenos:      { nom: "Presión de aire de frenos baja", f: (v) => `${fmt(v, 0)} kPa`, accion: "Revisar compresor, secador de aire y fugas del circuito de frenos antes de operar." },
  def:              { nom: "DEF / AdBlue bajo", f: (v) => `${fmt(v, 0)} %`, accion: "Recargar DEF: si se agota, el motor limita su potencia." },
};
// Pendiente de la recta de mínimos cuadrados (unidades por día). null si hay menos de 3 días con dato
function pendiente(pares) {
  const p = pares.filter(([, y]) => y !== null && isFinite(y)); if (p.length < 3) return null;
  const mx = p.reduce((s, [x]) => s + x, 0) / p.length, my = p.reduce((s, [, y]) => s + y, 0) / p.length;
  const den = p.reduce((s, [x]) => s + (x - mx) ** 2, 0);
  return den ? p.reduce((s, [x, y]) => s + (x - mx) * (y - my), 0) / den : null;
}
const fechaCorta = (d) => new Date(d).toLocaleDateString("es-CL", { day: "numeric", month: "short", year: "numeric" });
const duracion = (min) => min < 60 ? `${Math.round(min)} min` : min < 1440 ? `${fmt(min / 60, 1)} h` : `${fmt(min / 1440, 1)} días`;
function descargarArchivo(nombre, texto, tipo = "text/csv;charset=utf-8") {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["﻿" + texto], { type: tipo }));
  a.download = nombre; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}
// CSV para Excel en español: separador ";" y coma decimal
const celda = (v) => v === null || v === undefined ? "" : typeof v === "number" ? String(Math.round(v * 1000) / 1000).replace(".", ",") : `"${String(v).replace(/"/g, '""')}"`;
const filaCSV = (arr) => arr.map(celda).join(";");

async function vistaInforme(id, dias = 7) {
  marco("flota", `<div class="informe-barra no-print">
      <a class="back" href="#/maquina/${encodeURIComponent(id)}">← Volver a la máquina</a>
      <div class="row" style="justify-content:space-between;align-items:center;margin-top:8px">
        <div class="tabs">${[[1, "24 h"], [7, "7 días"], [30, "30 días"]].map(([d, t]) => `<button data-dias="${d}" class="${d === dias ? "on" : ""}">${t}</button>`).join("")}</div>
        <div class="row">
          <button class="btn" id="bPdf" disabled>🖨 Guardar como PDF</button>
          <button class="btn sec" id="bCsv" disabled>⬇ Datos minuto a minuto (CSV)</button>
          <button class="btn sec" id="bCsvEv" disabled>⬇ Fallas y acciones (CSV)</button>
        </div>
      </div>
      <p class="where" style="margin:8px 0 0">Para el PDF: en la ventana de impresión elija <b>«Guardar como PDF»</b> como destino. Los CSV se abren con Excel.</p>
    </div>
    <div id="inf" class="informe"><div class="empty">Analizando ${dias === 1 ? "las últimas 24 horas" : `los últimos ${dias} días`}…</div></div>`);
  document.querySelectorAll("[data-dias]").forEach((b) => (b.onclick = () => (location.hash = `#/informe/${encodeURIComponent(id)}?dias=${b.dataset.dias}`)));

  const hasta = new Date(), desde = new Date(hasta - dias * 86400e3), ini = desde.toISOString(), fin = hasta.toISOString();
  const q = encodeURIComponent(id);
  const [rm, inf, serie, evs, cmds, mant, sols] = await Promise.all([
    API.get(`v_estado_maquinas?select=*&id=eq.${q}`),
    API.rpc("informe_maquina", { p_maquina: id, p_desde: ini, p_hasta: fin }),
    API.rpc("serie_maquina_v2", { p_maquina: id, p_horas: dias * 24 }),
    API.get(`eventos_maquina?select=ts,tipo,detalle,usuario&maquina_id=eq.${q}&ts=gte.${ini}&order=ts.desc&limit=300`).catch(() => []),
    API.get(`comandos?select=tipo,estado,creado,por,detalle&maquina_id=eq.${q}&creado=gte.${ini}&order=creado.desc&limit=300`).catch(() => []),
    API.get(`mantenciones?select=fecha,horometro_h,descripcion,responsable&maquina_id=eq.${q}&order=fecha.desc&limit=20`).catch(() => []),
    API.get(`solicitudes?select=creado,tipo,prioridad,titulo,estado,autor_email&maquina_id=eq.${q}&creado=gte.${ini}&order=creado.desc&limit=200`).catch(() => []),
  ]);
  const m = rm[0], el = document.getElementById("inf");
  if (!el) return;
  if (!m) { el.innerHTML = `<div class="empty">No se encontró la máquina o no tiene acceso a ella.</div>`; return; }
  const t = tipoDe(m), k = inf.kpi || {}, eps = inf.episodios || [], cortes = inf.cortes || [];
  const ds = (inf.dias || []).map((d) => ({ ...d, horas_uso: n(d.horas_uso), temp_max: n(d.temp_max), aceite_prom: n(d.aceite_prom), aceite_min: n(d.aceite_min),
    bateria_min: n(d.bateria_min), corriente_prom: n(d.corriente_prom), consumo_prom: n(d.consumo_prom), km: n(d.km), vel_max: n(d.vel_max) }));
  const habI = esMaestro() ? null : habCliente();
  const gInf = [["temp", "iTemp", "Temperatura del motor (°C)"], ["fuel", "iFuel", "Combustible (%)"]]
    .concat(t.gen ? [["amp", "iAmp", "Corriente entregada, promedio de fases (A)"]] : [["carga", "iCarga", "Carga del motor (%)"], ["vel", "iVel", "Velocidad (km/h)"]])
    .concat(ds.length > 1 ? [["uso", "iUso", "Horas de uso por día"]] : [])
    .filter(([k]) => gVisible(k, habI));
  const criticos = eps.filter((e) => e.sev === 2), advert = eps.filter((e) => e.sev === 1);
  const dispo = k.minutos_periodo ? Math.min(100, 100 * k.minutos_con_datos / k.minutos_periodo) : 0;
  const minSinDatos = cortes.reduce((s, c) => s + c.minutos, 0);

  // Ritmo de uso y próxima mantención
  const hoy = new Date().toISOString().slice(0, 10);
  const completos = ds.filter((d) => d.dia !== hoy);
  const base = completos.length >= 2 ? completos : ds;
  const ritmo = base.length ? base.reduce((s, d) => s + (d.horas_uso || 0), 0) / base.length : 0;
  const hr = n(m.horas_restantes), intervalo = n(m.intervalo_mant_h);
  const diasMant = hr !== null && hr > 0 && ritmo > 0.2 ? hr / ritmo : null;
  const fechaMant = diasMant !== null ? new Date(Date.now() + diasMant * 86400e3) : null;

  // Tendencias (mantenimiento predictivo): recta por día
  const x0 = ds.length ? new Date(ds[0].dia).getTime() : 0, dx = (d) => (new Date(d.dia).getTime() - x0) / 86400e3;
  const tend = [];
  const tTemp = pendiente(ds.map((d) => [dx(d), d.temp_max]));
  if (tTemp !== null) tend.push({ nom: "Temperatura máxima diaria", v: tTemp, u: "°C/día", alerta: tTemp > 0.5,
    txt: tTemp > 0.5 ? "Sube día a día: el sistema de enfriamiento pierde capacidad (radiador sucio, correa, nivel de refrigerante)." : "Estable." });
  const tAce = pendiente(ds.map((d) => [dx(d), d.aceite_prom]));
  const aceProm = ds.filter((d) => d.aceite_prom !== null).reduce((s, d, _, a) => s + d.aceite_prom / a.length, 0);
  if (tAce !== null) tend.push({ nom: "Presión de aceite en marcha", v: tAce, u: "kPa/día", alerta: aceProm > 0 && tAce < -0.02 * aceProm,
    txt: aceProm > 0 && tAce < -0.02 * aceProm ? "Baja día a día: revisar filtro, nivel y viscosidad del aceite, y la bomba." : "Estable." });
  const tBat = pendiente(ds.map((d) => [dx(d), d.bateria_min]));
  if (tBat !== null) tend.push({ nom: "Batería (mínimo diario)", v: tBat, u: "V/día", alerta: tBat < -0.05,
    txt: tBat < -0.05 ? "Cae día a día: probar la batería y el alternador antes de que falle un arranque." : "Estable." });
  if (t.gen) {
    const tCor = pendiente(ds.map((d) => [dx(d), d.corriente_prom]));
    const corProm = ds.filter((d) => d.corriente_prom !== null).reduce((s, d, _, a) => s + d.corriente_prom / a.length, 0);
    if (tCor !== null) tend.push({ nom: "Carga promedio (corriente)", v: tCor, u: "A/día", alerta: corProm > 0 && tCor > 0.03 * corProm,
      txt: corProm > 0 && tCor > 0.03 * corProm ? "La faena consume cada día más: verificar que el generador no quede chico." : "Estable." });
  } else {
    const tCons = pendiente(ds.map((d) => [dx(d), d.consumo_prom]));
    const consProm = ds.filter((d) => d.consumo_prom !== null).reduce((s, d, _, a) => s + d.consumo_prom / a.length, 0);
    if (tCons !== null) tend.push({ nom: "Consumo promedio en marcha", v: tCons, u: "L/h por día", alerta: consProm > 0 && tCons > 0.02 * consProm,
      txt: consProm > 0 && tCons > 0.02 * consProm ? "Sube día a día: revisar filtros de aire y combustible, inyectores y presión de neumáticos." : "Estable." });
  }

  // Índice de salud (orientativo, 0 a 100)
  let salud = 100 - Math.min(45, criticos.length * 12) - Math.min(20, advert.length * 3) - tend.filter((x) => x.alerta).length * 6
    - (hr !== null && hr <= 0 ? 12 : 0) - Math.max(0, (95 - dispo) / 3);
  salud = Math.max(0, Math.min(100, Math.round(salud)));
  const saludTxt = salud >= 80 ? "Bueno" : salud >= 60 ? "Regular" : "Requiere atención";
  const saludColor = salud >= 80 ? "var(--ok)" : salud >= 60 ? "var(--warn)" : "var(--crit)";

  // Recomendaciones
  const porTipo = {};
  for (const e of eps) (porTipo[e.k] = porTipo[e.k] || []).push(e);
  const correctivo = Object.entries(porTipo).sort((a, b) => Math.max(...b[1].map((e) => e.sev)) - Math.max(...a[1].map((e) => e.sev))).map(([kk, es]) => {
    const E = EPISODIO[kk] || { nom: kk, f: (v) => fmt(v, 1), accion: "" };
    const crit = es.some((e) => e.sev === 2), alto = !["presion_aceite", "combustible", "bateria", "refrigerante", "aire_frenos", "def"].includes(kk);
    const peor = es.reduce((p, e) => (p === null ? e.peor : alto ? Math.max(p, e.peor) : Math.min(p, e.peor)), null);
    return { sev: crit ? 2 : 1, txt: `<b>${E.nom}</b>: ${es.length} ${es.length === 1 ? "vez" : "veces"}, ${duracion(es.reduce((s, e) => s + e.minutos, 0))} en total, peor valor ${E.f(peor)}. ${E.accion}` };
  });
  if (cortes.length) correctivo.push({ sev: 1, txt: `<b>Cortes de comunicación</b>: ${cortes.length}, ${duracion(minSinDatos)} sin datos. Revisar energía y señal WiFi del Metri-K en la faena.` });
  const preventivo = [];
  if (hr !== null && hr <= 0) preventivo.push(`<b>Mantención vencida</b> por ${fmt(-hr, 0)} h de uso: realizarla cuanto antes. Operar fuera de plazo acelera el desgaste del motor.`);
  else if (hr !== null) preventivo.push(`<b>Próxima mantención</b> (cada ${fmt(intervalo, 0)} h): quedan ${fmt(hr, 0)} h de uso${fechaMant ? `, aprox. el <b>${fechaCorta(fechaMant)}</b> al ritmo actual (${fmt(ritmo, 1)} h/día)` : ""}.`);
  if (hr !== null && hr > 0 && hr <= 50) preventivo.push("Faltan menos de 50 h: coordinar técnico y pedir filtros, aceite y repuestos con anticipación.");
  if (t.gen && n(k.kva_max) && n(k.corriente_max)) preventivo.push(`Demanda máxima del período: ≈ ${fmt(k.kva_max, 1)} kVA (${fmt(k.corriente_max, 0)} A en la fase más cargada). Compárela con la potencia nominal del generador.`);
  const predictivo = tend.filter((x) => x.alerta).map((x) => `<b>${x.nom}</b>: ${x.txt} (${x.v > 0 ? "+" : ""}${fmt(x.v, 2)} ${x.u})`);

  // Registro de acciones
  const acciones = [
    ...evs.map((e) => ({ ts: e.ts, tipo: EVENTO_TXT[e.tipo] || e.tipo, det: e.detalle || "", quien: e.usuario || "Metri-K" })),
    ...cmds.map((c) => ({ ts: c.creado, tipo: `Orden: ${c.tipo}`, det: `${estadoOrden(c)}${c.detalle && estadoOrden(c) === ESTADO_ORDEN[c.estado] ? " · " + c.detalle : ""}`, quien: c.por || "" })),
    ...mant.filter((x) => new Date(x.fecha + "T12:00") >= desde).map((x) => ({ ts: x.fecha + "T12:00", tipo: "Mantención", det: `${x.descripcion || ""} (horómetro ${fmt(x.horometro_h, 1)} h)`, quien: x.responsable || "" })),
    ...sols.map((x) => ({ ts: x.creado, tipo: `Solicitud: ${TIPO_SOL[x.tipo] || x.tipo}${x.prioridad === "urgente" ? " (urgente)" : ""}`, det: `${x.titulo} · ${EST_SOL[x.estado][0]}`, quien: x.autor_email || "" })),
  ].sort((a, b) => new Date(b.ts) - new Date(a.ts));
  const fechaHoraLarga = (iso) => new Date(iso).toLocaleString("es-CL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false });

  const lista = (items, cls) => items.length ? `<ul class="inf-rec ${cls}">${items.map((i) => `<li class="${i.sev === 2 ? "crit" : i.sev === 1 ? "adv" : ""}">${i.txt || i}</li>`).join("")}</ul>` : `<p class="inf-nada">Nada que reportar.</p>`;
  const kpi = (lab, val, sub = "") => `<div class="inf-kpi"><span>${lab}</span><b class="num">${val}</b>${sub ? `<small>${sub}</small>` : ""}</div>`;
  const usuario = estado.perfil?.nombre || API.ses?.user?.email || "";

  el.innerHTML = `
    <header class="inf-cab">
      <div class="inf-marca">${aguila("inf-ag", "#1b1930")}${logotipo("inf-wm")}</div>
      <div class="inf-meta"><b>Informe de estado de máquina</b><br>${fechaCorta(desde)} – ${fechaCorta(hasta)} (${dias === 1 ? "24 horas" : dias + " días"})<br>
        <span>Generado el ${new Date().toLocaleString("es-CL", { hour12: false })}${usuario ? " por " + esc(usuario) : ""}</span></div>
    </header>
    <section class="inf-sec inf-portada">
      <div><h1>${icoTipo(m.tipo)}${esc(m.nombre)}</h1>
        <p class="lead" style="margin:2px 0 10px">${esc([t.nom, m.modelo, m.empresa || m.cliente, m.ubicacion].filter(Boolean).join(" · "))} · ID ${esc(m.id)}</p>
        <p class="inf-estado st-${m.estado}"><span class="dot"></span><b>${ESTADO[m.estado].txt}</b> · ${esc(m.mensaje)}</p>
        <p class="where" style="margin:6px 0 0">Horómetro actual: <b>${fmt(m.horometro_h, 1)} h</b>${m.device_mac ? "" : ""} · Última lectura: ${m.recibido ? new Date(m.recibido).toLocaleString("es-CL", { hour12: false }) : "—"}</p></div>
      <div class="inf-salud">${anillo(salud, String(salud), "de 100", saludColor)}<b style="color:${saludColor}">${saludTxt}</b><small>Índice de salud</small></div>
    </section>

    <section class="inf-sec">
      <h2>1. Resumen</h2>
      <div class="inf-kpis">
        ${kpi("Horas de uso", fmt(k.horas_uso, 1) + " h", `${fmt(ritmo, 1)} h/día en promedio`)}
        ${kpi("Disponibilidad de datos", fmt(dispo, 0) + " %", cortes.length ? `${cortes.length} cortes (${duracion(minSinDatos)})` : "sin cortes")}
        ${kpi("Fallas críticas", criticos.length, "episodios")}
        ${kpi("Advertencias", advert.length, "episodios de 5 min o más")}
        ${kpi("Próxima mantención", hr === null ? "—" : hr <= 0 ? `Vencida ${fmt(-hr, 0)} h` : `${fmt(hr, 0)} h`, fechaMant ? "aprox. " + fechaCorta(fechaMant) : "")}
        ${kpi("Combustible usado", k.combustible_bajado_pct === null || k.combustible_bajado_pct === undefined ? "—" : fmt(k.combustible_bajado_pct, 0) + " %", `del estanque · ${k.cargas_combustible || 0} cargas`)}
      </div>
    </section>

    <section class="inf-sec">
      <h2>2. Próxima mantención</h2>
      <div class="inf-mant">
        ${anillo(n(m.pct_ciclo_mant), hr === null ? "—" : hr <= 0 ? `−${fmt(-hr, 0)} h` : `${fmt(hr, 0)} h`, hr !== null && hr <= 0 ? "vencida" : "restantes", colorNivel(nivelMedida("mant", m)))}
        <div>
          <p>Ciclo de mantención: cada <b>${fmt(intervalo, 0)} h</b> de uso. Última registrada: ${m.fecha_ultima_mant ? fechaCorta(m.fecha_ultima_mant + "T12:00") : "sin registro"} con ${fmt(m.horas_ultima_mant, 1)} h.</p>
          <p>${hr === null ? "Sin datos de horómetro." : hr <= 0 ? `<b class="txt-crit">Vencida por ${fmt(-hr, 0)} h de uso.</b> Programe la mantención de inmediato.`
            : `Quedan <b>${fmt(hr, 0)} h de uso</b>.${fechaMant ? ` Al ritmo de los últimos días (${fmt(ritmo, 1)} h/día), corresponde aproximadamente el <b>${fechaCorta(fechaMant)}</b> (en ${Math.max(1, Math.round(diasMant))} días).` : " No hay suficiente uso registrado para estimar la fecha."}`}</p>
        </div>
      </div>
    </section>

    <section class="inf-sec">
      <h2>3. Indicadores del período</h2>
      <table class="inf-tabla"><tbody>
        <tr><td>Temperatura del motor</td><td>máx. <b>${fmt(k.temp_max, 0)} °C</b> · promedio en marcha ${fmt(k.temp_prom_marcha, 1)} °C</td></tr>
        <tr><td>Presión de aceite en marcha</td><td>mín. <b>${fmt(k.aceite_min_marcha, 0)} kPa</b> · promedio ${fmt(k.aceite_prom_marcha, 0)} kPa</td></tr>
        <tr><td>Batería</td><td>mín. <b>${fmt(k.bateria_min, 1)} V</b> · promedio ${fmt(k.bateria_prom, 1)} V (sistema de ${m.voltaje_sistema} V)</td></tr>
        ${t.gen ? `<tr><td>Corriente</td><td>máx. <b>${fmt(k.corriente_max, 0)} A</b> · promedio en marcha ${fmt(k.corriente_prom_marcha, 0)} A · demanda máx. ≈ ${fmt(k.kva_max, 1)} kVA</td></tr>
        <tr><td>Frecuencia</td><td>fuera de 49,5–50,5 Hz el <b>${fmt(k.frec_fuera_pct, 1)} %</b> del tiempo en marcha</td></tr>` : ""}
        ${!t.gen ? `<tr><td>Recorrido</td><td>${k.km !== null && k.km !== undefined ? `<b>${fmt(k.km, 0)} km</b>` : "—"} · velocidad máx. ${k.vel_max !== null && k.vel_max !== undefined ? fmt(k.vel_max, 0) + " km/h" : "—"}</td></tr>
        <tr><td>Consumo</td><td>${k.consumo_prom_lh !== null && k.consumo_prom_lh !== undefined ? `<b>${fmt(k.consumo_prom_lh, 1)} L/h</b> promedio en marcha` : "—"}</td></tr>` : ""}
      </tbody></table>
    </section>

    ${gInf.length ? `<section class="inf-sec inf-graficos">
      <h2>4. Gráficos</h2>
      ${gInf.map(([k, id, t]) => `<h3>${t}</h3>${fig(id)}`).join("")}
    </section>` : ""}

    <section class="inf-sec">
      <h2>5. Fallas y advertencias detectadas</h2>
      <p class="where">Detectadas automáticamente minuto a minuto. Crítico = fuera del límite de seguridad. Advertencia = fuera de lo normal durante 5 minutos o más.</p>
      ${eps.length ? `<table class="inf-tabla inf-ep"><thead><tr><th>Inicio</th><th>Duración</th><th>Evento</th><th>Peor valor</th><th>Nivel</th></tr></thead><tbody>
        ${eps.slice(0, 60).map((e) => { const E = EPISODIO[e.k] || { nom: e.k, f: (v) => fmt(v, 1) };
          return `<tr><td>${fechaHoraLarga(e.inicio)}</td><td>${duracion(e.minutos)}</td><td>${E.nom}</td><td class="num">${E.f(n(e.peor))}</td>
            <td><span class="chip ${e.sev === 2 ? "sol-urgente" : "sol-en_curso"}">${e.sev === 2 ? "Crítico" : "Advertencia"}</span></td></tr>`; }).join("")}
      </tbody></table>${eps.length > 60 ? `<p class="where">Se muestran los 60 más recientes de ${eps.length}. El detalle completo está en el CSV de fallas y acciones.</p>` : ""}`
      : `<p class="inf-nada ok">Sin fallas ni advertencias en el período.</p>`}
      ${cortes.length ? `<h3>Cortes de comunicación (más de 10 min sin datos)</h3><table class="inf-tabla"><thead><tr><th>Desde</th><th>Hasta</th><th>Duración</th></tr></thead><tbody>
        ${cortes.slice(0, 15).map((c) => `<tr><td>${fechaHoraLarga(c.desde)}</td><td>${fechaHoraLarga(c.hasta)}</td><td>${duracion(c.minutos)}</td></tr>`).join("")}</tbody></table>` : ""}
    </section>

    <section class="inf-sec">
      <h2>6. Tendencias (mantenimiento predictivo)</h2>
      <p class="where">Variación diaria calculada con una recta sobre los valores de cada día. Detecta desgastes antes de que se conviertan en fallas.</p>
      ${tend.length ? `<table class="inf-tabla"><thead><tr><th>Variable</th><th>Tendencia</th><th>Lectura</th></tr></thead><tbody>
        ${tend.map((x) => `<tr class="${x.alerta ? "fila-adv" : ""}"><td>${x.nom}</td><td class="num">${x.v > 0 ? "+" : ""}${fmt(x.v, 2)} ${x.u}</td><td>${x.alerta ? "⚠ " : "✓ "}${x.txt}</td></tr>`).join("")}</tbody></table>`
      : `<p class="inf-nada">Se necesitan al menos 3 días con datos para calcular tendencias. Genere el informe de 7 o 30 días.</p>`}
    </section>

    <section class="inf-sec">
      <h2>7. Recomendaciones</h2>
      <h3>Correctivo <small>(lo que ya ocurrió y hay que revisar)</small></h3>${lista(correctivo, "")}
      <h3>Preventivo <small>(mantención programada)</small></h3>${lista(preventivo, "")}
      <h3>Predictivo <small>(desgaste que se está formando)</small></h3>${lista(predictivo, "")}
    </section>

    <section class="inf-sec">
      <h2>8. Registro de acciones</h2>
      ${acciones.length ? `<table class="inf-tabla"><thead><tr><th>Fecha</th><th>Acción</th><th>Detalle</th><th>Quién</th></tr></thead><tbody>
        ${acciones.slice(0, 80).map((a) => `<tr><td>${fechaHoraLarga(a.ts)}</td><td>${esc(a.tipo)}</td><td>${esc(a.det)}</td><td>${esc(a.quien)}</td></tr>`).join("")}</tbody></table>`
      : `<p class="inf-nada">Sin órdenes, paradas, mantenciones ni solicitudes en el período.</p>`}
    </section>

    ${ds.length ? `<section class="inf-sec">
      <h2>9. Resumen por día</h2>
      <table class="inf-tabla inf-dias"><thead><tr><th>Día</th><th>Uso</th><th>T. máx.</th><th>Aceite mín.</th><th>Batería mín.</th>${t.gen ? "<th>Corriente prom.</th>" : "<th>Km</th><th>Consumo</th>"}</tr></thead><tbody>
        ${ds.slice().reverse().map((d) => `<tr><td>${new Date(d.dia + "T12:00").toLocaleDateString("es-CL", { weekday: "short", day: "2-digit", month: "2-digit" })}</td>
          <td class="num">${fmt(d.horas_uso, 1)} h</td><td class="num">${fmt(d.temp_max, 0)} °C</td><td class="num">${fmt(d.aceite_min, 0)} kPa</td><td class="num">${fmt(d.bateria_min, 1)} V</td>
          ${t.gen ? `<td class="num">${fmt(d.corriente_prom, 0)} A</td>` : `<td class="num">${fmt(d.km, 0)}</td><td class="num">${d.consumo_prom === null ? "—" : fmt(d.consumo_prom, 1) + " L/h"}</td>`}</tr>`).join("")}
      </tbody></table></section>` : ""}

    <footer class="inf-pie">Informe generado por Metri-K a partir de la telemetría del equipo (bus CAN J1939 / OBD-II). El índice de salud y las recomendaciones son orientativos y no reemplazan la inspección de un técnico calificado.</footer>`;

  const pts = (kk) => serie.map((p) => ({ t: new Date(p.ts).getTime(), v: n(p[kk]) }));
  const hayG = (id) => !!document.getElementById(id);
  if (hayG("iTemp")) lineChart(document.getElementById("iTemp"), pts("temp_c"), { u: "°C", banda: [75, 95], color: "var(--crit)" });
  if (hayG("iFuel")) lineChart(document.getElementById("iFuel"), pts("combustible_pct"), { u: "%", min: 0, max: 100, color: "var(--accent)" });
  if (hayG("iAmp")) lineChart(document.getElementById("iAmp"), pts("corriente_prom"), { u: "A", min: 0, color: "var(--accent-2)", dec: 0 });
  if (hayG("iCarga")) lineChart(document.getElementById("iCarga"), pts("carga_pct"), { u: "%", min: 0, max: 100, color: "var(--accent-2)", dec: 0 });
  if (hayG("iVel")) lineChart(document.getElementById("iVel"), pts("velocidad_kmh"), { u: "km/h", min: 0, color: "var(--accent)", dec: 0 });
  if (hayG("iUso")) barChart(document.getElementById("iUso"), ds.map((d) => ({ lab: new Date(d.dia + "T12:00").toLocaleDateString("es-CL", { day: "2-digit", month: "2-digit" }),
    full: new Date(d.dia + "T12:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" }), v: d.horas_uso, color: "var(--accent-2)" })), { u: "h", dec: 1, max: 24 });

  const nombreBase = `MetriK_${m.id}_${new Date().toISOString().slice(0, 10)}_${dias}d`;
  const bPdf = document.getElementById("bPdf"), bCsv = document.getElementById("bCsv"), bEv = document.getElementById("bCsvEv");
  bPdf.disabled = bCsv.disabled = bEv.disabled = false;
  bPdf.onclick = () => {
    const tit = document.title; document.title = `Informe ${m.nombre} ${new Date().toLocaleDateString("es-CL")}`;
    window.print(); setTimeout(() => (document.title = tit), 1500);
  };
  bEv.onclick = () => {
    const filas = [filaCSV(["Tipo", "Inicio / fecha", "Fin", "Duración (min)", "Evento", "Peor valor", "Nivel / detalle", "Quién"])];
    for (const e of eps) { const E = EPISODIO[e.k] || { nom: e.k, f: (v) => v };
      filas.push(filaCSV(["Falla/advertencia", fechaHoraLarga(e.inicio), fechaHoraLarga(e.fin), e.minutos, E.nom, E.f(n(e.peor)), e.sev === 2 ? "Crítico" : "Advertencia", ""])); }
    for (const c of cortes) filas.push(filaCSV(["Sin comunicación", fechaHoraLarga(c.desde), fechaHoraLarga(c.hasta), c.minutos, "Sin datos", "", "", ""]));
    for (const a of acciones) filas.push(filaCSV(["Acción", fechaHoraLarga(a.ts), "", "", a.tipo, "", a.det, a.quien]));
    descargarArchivo(`${nombreBase}_fallas_y_acciones.csv`, filas.join("\r\n"));
  };
  bCsv.onclick = async () => {
    bCsv.disabled = true; const txt = bCsv.textContent;
    try {
      const filas = [];
      for (let off = 0; off < 50000; off += 1000) {
        bCsv.textContent = `Descargando… ${filas.length} filas`;
        const r = await API.get(`historial?select=ts,rpm,temp_c,aceite_kpa,combustible_pct,bateria_v,horometro_h,frecuencia_hz,v_l1n,v_l2n,v_l3n,a1,a2,a3,extra&maquina_id=eq.${q}&ts=gte.${ini}&ts=lte.${fin}&order=ts&limit=1000&offset=${off}`);
        filas.push(...r); if (r.length < 1000) break;
      }
      const extras = [...new Set(filas.flatMap((r) => Object.keys(r.extra || {})))].sort();
      const base = ["rpm", "temp_c", "aceite_kpa", "combustible_pct", "bateria_v", "horometro_h"].concat(t.gen ? ["frecuencia_hz", "v_l1n", "v_l2n", "v_l3n", "a1", "a2", "a3"] : []);
      const cab = ["fecha_hora"].concat(base, extras);
      const out = [filaCSV(cab)].concat(filas.map((r) => filaCSV([new Date(r.ts).toLocaleString("es-CL", { hour12: false })].concat(base.map((c) => n(r[c])), extras.map((c) => n((r.extra || {})[c]))))));
      descargarArchivo(`${nombreBase}_datos.csv`, out.join("\r\n"));
      toast(`${filas.length} filas descargadas`);
    } catch (x) { toast(x.message); }
    finally { bCsv.disabled = false; bCsv.textContent = txt; }
  };
}

/* ---------------- Vista: resumen (tipo Power BI) ---------------- */
async function vistaResumen(empresaId) {
  let selector = "";
  if (esMaestro()) {
    const emps = await API.get("empresas?select=id,nombre&archivada=is.false&order=nombre");
    selector = `<label style="max-width:360px;margin-bottom:16px">Ver
      <select id="selEmp"><option value="">Todas las empresas</option>${emps.map((e) => `<option value="${e.id}" ${e.id === empresaId ? "selected" : ""}>${esc(e.nombre)}</option>`).join("")}</select></label>`;
  }
  marco("resumen", `<h1>Resumen${!esMaestro() && nombreEmpresa() ? " · " + esc(nombreEmpresa()) : ""}</h1><p class="lead">Cómo se han usado los equipos y qué mantenciones vienen. Toque una barra para ver el valor exacto.</p>${selector}<div id="res"><div class="empty">Calculando…</div></div>`);
  const sel = document.getElementById("selEmp");
  if (sel) sel.onchange = () => (location.hash = sel.value ? `#/resumen/${sel.value}` : "#/resumen");
  let habR = esMaestro() ? null : habCliente();
  if (esMaestro() && empresaId) { try { habR = (await API.get(`empresas?select=graficas&id=eq.${empresaId}`))[0]?.graficas; } catch {} }
  const pintar = async () => {
    const desde = new Date(Date.now() - 7 * 86400e3).toISOString().slice(0, 10);
    const [ms, rsTodos] = await Promise.all([
      API.get(`v_estado_maquinas?select=id,nombre,estado,horas_restantes,pct_ciclo_mant,horometro_h,combustible_pct,empresa_id${esMaestro() ? filtroEmpresa(empresaId) : ""}`),
      API.get(`v_resumen_diario?select=maquina_id,dia,horas_uso,temp_max,combustible_min&dia=gte.${desde}&order=dia.asc`),
    ]);
    const el = document.getElementById("res"); if (!el) return;
    const selAbierto = !!el.querySelector(".sel-graf[open]");
    limpiarGraficos();
    const verDia = gVisible("flota_dia", habR), verMaq = gVisible("flota_maq", habR);
    const ids = new Set(ms.map((m) => m.id)), rs = rsTodos.filter((r) => ids.has(r.maquina_id));
    const porMaq = {}; rs.forEach((r) => { (porMaq[r.maquina_id] ||= []).push(r); });
    const horas7 = (id) => (porMaq[id] || []).reduce((s, r) => s + (n(r.horas_uso) || 0), 0);
    const total = ms.reduce((s, m) => s + horas7(m.id), 0);
    const proximas = ms.filter((m) => n(m.horas_restantes) !== null && n(m.horas_restantes) <= 50).length;
    const operando = ms.filter((m) => m.estado !== "sin_datos").length;
    const porDia = {}; rs.forEach((r) => (porDia[r.dia] = (porDia[r.dia] || 0) + (n(r.horas_uso) || 0)));
    el.innerHTML = `
      <div class="tiles" style="margin-bottom:16px">
        <div class="tile"><div class="k">Máquinas conectadas</div><div class="v num">${operando}<small>de ${ms.length}</small></div></div>
        <div class="tile"><div class="k">Horas de uso (7 días)</div><div class="v num">${fmt(total, 0)}<small>h</small></div><div class="hint">Suma de las máquinas mostradas</div></div>
        <div class="tile"><div class="k">Uso promedio por máquina</div><div class="v num">${fmt(ms.length ? total / ms.length / 7 : 0, 1)}<small>h/día</small></div></div>
        <div class="tile ${proximas ? "atencion" : "ok"}"><div class="k">Mantenciones en 50 h o menos</div><div class="v num">${proximas}</div><div class="hint">${proximas ? "Revise la lista de abajo" : "Nada urgente"}</div></div>
      </div>
      ${selectorGraficas(["flota_dia", "flota_maq"], habR, selAbierto, "")}
      ${verDia || verMaq ? `<div class="two" style="margin-top:16px">
        ${verDia ? `<section class="panel"><div class="chart-head"><div><h3>Horas de uso de la flota por día${chipBloqCli("flota_dia", habR)}</h3><p>Suma de todas las máquinas, últimos 7 días</p></div></div>${fig("gDia")}</section>` : ""}
        ${verMaq ? `<section class="panel"><div class="chart-head"><div><h3>Horas de uso por máquina${chipBloqCli("flota_maq", habR)}</h3><p>Últimos 7 días</p></div></div>${fig("gMaq")}</section>` : ""}
      </div>` : ""}
      <h2>Próximas mantenciones</h2>
      <section class="panel scroll"><table><thead><tr><th>Máquina</th><th>Ciclo usado</th><th class="r">Faltan</th><th class="r">Combustible</th></tr></thead><tbody>
        ${[...ms].sort((a, b) => (n(a.horas_restantes) ?? 9e9) - (n(b.horas_restantes) ?? 9e9)).map((m) => {
          const lv = nivelMedida("mant", m), hr = n(m.horas_restantes);
          return `<tr><td><a href="#/maquina/${encodeURIComponent(m.id)}">${esc(m.nombre)}</a></td>
            <td style="min-width:140px"><div class="bar" style="margin:0"><i style="width:${Math.min(100, n(m.pct_ciclo_mant) || 0)}%;background:${colorNivel(lv)}"></i></div></td>
            <td class="r num" style="color:${colorNivel(lv)};font-weight:700">${hr === null ? "—" : hr <= 0 ? `Vencida ${fmt(-hr)} h` : `${fmt(hr)} h`}</td>
            <td class="r num" style="color:${nivelMedida("fuel", m) === "ok" ? "inherit" : colorNivel(nivelMedida("fuel", m))};font-weight:${nivelMedida("fuel", m) === "ok" ? 400 : 700}">${fmt(m.combustible_pct)} %</td></tr>`; }).join("")}
      </tbody></table></section>`;
    enlazarSelector(el, "", pintar);
    if (verDia) barChart(document.getElementById("gDia"), Object.entries(porDia).map(([d, v]) => ({ lab: new Date(d + "T12:00").toLocaleDateString("es-CL", { weekday: "short", day: "numeric" }), full: new Date(d + "T12:00").toLocaleDateString("es-CL", { weekday: "long", day: "numeric", month: "long" }), v })), { u: "h", dec: 0 });
    if (verMaq) barChart(document.getElementById("gMaq"), ms.map((m) => ({ lab: m.nombre.replace(/^Generador\s*/i, "").slice(0, 10), full: m.nombre, v: horas7(m.id), color: "var(--accent-2)" })), { u: "h", dec: 0 });
  };
  await pintar();
  refrescarCada(60, pintar);
}

/* ---------------- Vista: administración ---------------- */
function chipVinculo(m) {
  if (!m.device_mac) return `<span class="chip">Sin MAC registrada</span>`;
  if (!m.vinculada) return `<span class="chip sol-en_curso">Esperando prueba</span>`;
  return `<span class="chip sol-resuelta" title="Vinculada el ${esc(fechaHora(m.vinculada_en))}">Vinculada ✓</span>`;
}
async function vistaAdmin() {
  if (!esMaestro()) { location.hash = "#/"; return; }
  const SEL_EMP = "empresas?select=id,nombre,rut,contacto,graficas,archivada,archivada_en,archivada_por,archivada_motivo&order=nombre";
  let emps = await API.get(SEL_EMP);
  const opcionesEmp = (sel, vacia = "Sin empresa") => `<option value="">${vacia}</option>` + emps.filter((e) => !e.archivada || e.id === sel).map((e) => `<option value="${e.id}" ${e.id === sel ? "selected" : ""}>${esc(e.nombre)}</option>`).join("");
  marco("admin", `<h1>Administrar</h1><p class="lead">Cree empresas, registre sus equipos (generadores, camiones, maquinaria) y dé acceso a las personas de cada cliente.</p>
    <section class="panel alta" style="margin-bottom:16px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Equipos nuevos esperando alta</h2><span class="where">Se actualiza solo</span></div>
      <p class="lead" style="margin:6px 0 8px">Un Metri-K sin clave aparece aquí con su MAC y un <b>código de 6 dígitos</b>, el mismo que muestra su consola.
        Si coinciden, pulse <b>Dar de alta</b>: el equipo recibe su ID y su clave solo, en menos de 30 segundos.</p>
      <div id="pendientes"></div></section>
    <section class="panel" style="margin-bottom:16px"><h2 style="margin-top:0">Empresas</h2>
      <form class="f" id="fEmp" style="max-width:none;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));align-items:end">
        <label>Nombre de la empresa<input name="nombre" required maxlength="80"></label>
        <label>RUT<input name="rut" maxlength="20"></label>
        <label>Contacto<input name="contacto" maxlength="80"></label>
        <button class="btn" type="submit">Crear empresa</button>
      </form><div class="err" id="eEmp"></div><div id="listaEmp" class="scroll"></div><div id="listaArch"></div></section>
    <div class="admin-maq"><section class="panel"><h2 style="margin-top:0">Agregar máquina</h2>
      <form class="f" id="fMaq">
        <label>Identificador (sin espacios, ej. VG36)<input name="id" required pattern="[A-Za-z0-9:_\\-]{3,40}" maxlength="40" autocomplete="off" spellcheck="false"
          title="De 3 a 40 caracteres: letras sin tilde ni ñ, números, guion (-) o guion bajo (_). Sin espacios ni puntos. Ej.: GEN-TARAPACA-01">
          <small style="font-weight:400;color:var(--soft)">Debe ser idéntico al METRIK_DEVICE_ID del equipo. Los espacios se cambian solos por guiones.</small></label>
        <label>Nombre visible<input name="nombre" required maxlength="80" placeholder="Ej.: Generador JCB VG-36 o CAEX 930E-12"></label>
        <label>Modelo<input name="modelo" maxlength="40"></label>
        <label>Tipo de máquina<select name="tipo">${opcionesTipo()}</select></label>
        <label>Empresa<select name="empresa" id="selEmpMaq"></select></label>
        <label>Ubicación<input name="ubic" maxlength="80"></label>
        <label>MAC del Metri-K instalado<input name="mac" maxlength="17" placeholder="24:6F:28:AB:CD:EF" autocomplete="off" spellcheck="false">
          <small style="font-weight:400;color:var(--soft)">Sale en la consola del equipo al arrancar. Si la deja vacía, la puede autorizar después desde "Intentos rechazados".</small></label>
        <div class="row" style="align-items:end">
          <label style="flex:1">Batería<select name="volt"><option value="24">24 V</option><option value="12">12 V</option></select></label>
          <label style="flex:1">Mantención cada (h)<input name="int" type="number" min="10" value="250" required></label>
          <label style="flex:1">Horómetro en la última mantención<input name="ult" type="number" min="0" step="0.1" value="0" required></label>
        </div>
        <div class="err"></div><button class="btn" type="submit">Crear máquina</button>
      </form><div id="clave"></div></section>
      <section class="panel"><h2 style="margin-top:0">Máquinas registradas</h2><div id="lista" class="scroll"></div></section></div>
    <section class="panel" style="margin-top:16px"><div class="row" style="justify-content:space-between"><h2 style="margin:0">Intentos rechazados</h2><span class="where">Últimos 7 días · se actualiza solo</span></div>
      <p class="lead" style="margin:6px 0 8px">Equipos que intentaron enviar datos o hacer la prueba de vinculación y no fueron aceptados. Si es un Metri-K suyo, pulse <b>Autorizar</b>: el equipo repite la prueba cada minuto y quedará vinculado solo.</p>
      <div id="rechazos" class="scroll"></div></section>
    <section class="panel" style="margin-top:16px"><h2 style="margin-top:0">Usuarios</h2>
      <p class="lead" style="margin:0 0 8px">Cree aquí la cuenta de cada persona del cliente: entra con su correo y la contraseña que usted le entregue, y ve solo las máquinas de su empresa. <b>Maestro</b> es soporte y ve y administra todo.</p>
      <form class="f" id="fUsr" style="max-width:none;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));align-items:end">
        <label>Correo<input type="email" name="email" required autocomplete="off"></label>
        <label>Nombre<input name="nombre" placeholder="Opcional" autocomplete="off"></label>
        <label>Empresa<select name="empresa" required>${opcionesEmp(null, "Elija la empresa")}</select></label>
        <label>Contraseña<input name="clave" minlength="8" required autocomplete="off" spellcheck="false"></label>
        <label class="radio" style="align-self:center"><input type="checkbox" name="ctl" checked> Puede dar órdenes</label>
        <button class="btn" type="submit">Crear usuario</button>
      </form><div class="err" id="eUsr"></div>
      <div id="credUsr" hidden class="panel" style="margin:8px 0 12px;background:var(--surface-2,transparent)"></div>
      <div id="usuarios" class="scroll"></div></section>`);
  const listaEmp = async () => {
    emps = await API.get(SEL_EMP);
    const ms = await API.get("maquinas?select=id,empresa_id");
    const nMaq = (id) => ms.filter((m) => m.empresa_id === id).length;
    const activas = emps.filter((e) => !e.archivada), archivadas = emps.filter((e) => e.archivada);
    document.getElementById("listaEmp").innerHTML = activas.length ? `<table style="margin-top:12px"><thead><tr><th>Empresa</th><th>RUT</th><th class="r">Equipos</th><th></th></tr></thead><tbody>
      ${activas.map((e) => `<tr><td>${esc(e.nombre)}<br><small style="color:var(--soft)">${esc(e.contacto || "")}</small></td><td class="num">${esc(e.rut || "")}</td>
        <td class="r num">${nMaq(e.id)}</td><td class="r" style="white-space:nowrap"><a href="#/empresa/${e.id}">Abrir carpeta</a>
        <button class="btn sec" type="button" style="margin-left:10px" data-graf="${e.id}" title="Gráficos habilitados para esta empresa">📊 ${(e.graficas || []).length}/${G_TODAS.length}</button>
        <button class="btn sec" type="button" style="margin-left:6px" data-arch="${e.id}">Archivar</button></td></tr>
        <tr class="fila-graf" id="graf-${e.id}" hidden><td colspan="4"><form class="graf-form" data-emp="${e.id}">
          <b>Gráficos habilitados para ${esc(e.nombre)}</b>
          <p class="where" style="margin:4px 0 10px">Solo los marcados aparecen en el panel del cliente. Cada usuario puede después ocultar los que no use, pero nunca ver uno no habilitado.</p>
          <div class="graf-op">${G_TODAS.map((k) => `<label class="radio"><input type="checkbox" name="g" value="${k}" ${gHabilitada(k, e.graficas) ? "checked" : ""}> ${GRAFICAS[k].nom} <small style="color:var(--soft)">· ${GRAFICAS[k].donde}</small></label>`).join("")}</div>
          <div class="row" style="margin-top:10px"><button class="btn" type="submit">Guardar gráficos</button><button class="btn sec" type="button" data-todos>Marcar todos</button><button class="btn sec" type="button" data-cerrar>Cerrar</button></div>
        </form></td></tr>`).join("")}</tbody></table>` : `<p class="lead" style="margin:12px 0 0">No hay empresas activas.</p>`;
    document.getElementById("listaArch").innerHTML = archivadas.length ? `<h3 style="margin:22px 0 4px">Empresas archivadas</h3>
      <p class="lead" style="margin:0 0 8px">Dadas de baja: sus máquinas no envían datos y sus usuarios no pueden ver nada, pero todo su historial queda guardado. <b>Reactivar</b> devuelve todo como estaba; <b>Eliminar</b> lo borra para siempre.</p>
      <div class="scroll"><table><thead><tr><th>Empresa</th><th>Archivada</th><th>Motivo</th><th class="r">Equipos guardados</th><th></th></tr></thead><tbody>
      ${archivadas.map((e) => `<tr><td>${esc(e.nombre)}<br><small style="color:var(--soft)">${esc(e.rut || "")}</small></td>
        <td>${e.archivada_en ? fechaHora(e.archivada_en) : "—"}<br><small style="color:var(--soft)">${esc(e.archivada_por || "")}</small></td>
        <td>${esc(e.archivada_motivo || "—")}</td><td class="r num">${nMaq(e.id)}</td>
        <td class="r" style="white-space:nowrap"><button class="btn sec" type="button" data-react="${e.id}">Reactivar</button>
          <button class="btn sec" type="button" style="margin-left:6px;color:var(--crit)" data-elim="${e.id}">Eliminar</button></td></tr>`).join("")}</tbody></table></div>` : "";
    const nombreDe = (id) => (emps.find((e) => e.id === id) || {}).nombre || "";
    document.querySelectorAll("#listaEmp [data-graf]").forEach((b) => (b.onclick = () => { const f = document.getElementById("graf-" + b.dataset.graf); f.hidden = !f.hidden; }));
    document.querySelectorAll("#listaEmp .graf-form").forEach((f) => {
      f.querySelector("[data-cerrar]").onclick = () => (f.closest("tr").hidden = true);
      f.querySelector("[data-todos]").onclick = () => f.querySelectorAll("[name=g]").forEach((c) => (c.checked = true));
      f.onsubmit = async (ev) => {
        ev.preventDefault(); const bt = f.querySelector("[type=submit]"); bt.disabled = true;
        const sel = [...f.querySelectorAll("[name=g]:checked")].map((c) => c.value);
        try { await API.rpc("fijar_graficas_empresa", { p_empresa: f.dataset.emp, p_graficas: sel }); toast(`Gráficos de «${nombreDe(f.dataset.emp)}» guardados: ${sel.length} de ${G_TODAS.length} habilitados.`, 4000); await listaEmp(); }
        catch (x) { toast(x.message); bt.disabled = false; }
      };
    });
    document.querySelectorAll("#listaEmp [data-arch]").forEach((b) => (b.onclick = async () => {
      const nom = nombreDe(b.dataset.arch);
      const motivo = prompt(`Archivar «${nom}»\n\nSus ${nMaq(b.dataset.arch)} máquinas dejarán de enviar datos y sus usuarios no podrán ver nada. Todo el historial queda guardado y puede reactivarla cuando quiera.\n\nMotivo (opcional, por ejemplo "Término de contrato"):`, "");
      if (motivo === null) return;
      b.disabled = true;
      try { const r = await API.rpc("archivar_empresa", { p_empresa: b.dataset.arch, p_motivo: motivo }); toast(`«${nom}» archivada. ${r.maquinas} máquinas en pausa, historial guardado.`, 5000); await listaEmp(); await lista(); await usuarios(); }
      catch (x) { toast(x.message); b.disabled = false; }
    }));
    document.querySelectorAll("#listaArch [data-react]").forEach((b) => (b.onclick = async () => {
      const nom = nombreDe(b.dataset.react);
      if (!confirm(`¿Reactivar «${nom}»? Sus máquinas vuelven a enviar datos y sus usuarios recuperan el acceso con sus mismas contraseñas.`)) return;
      b.disabled = true;
      try { const r = await API.rpc("reactivar_empresa", { p_empresa: b.dataset.react }); toast(`«${nom}» reactivada con ${r.maquinas} máquinas.`, 5000); await listaEmp(); await lista(); await usuarios(); }
      catch (x) { toast(x.message); b.disabled = false; }
    }));
    document.querySelectorAll("#listaArch [data-elim]").forEach((b) => (b.onclick = async () => {
      const nom = nombreDe(b.dataset.elim);
      const conf = prompt(`ELIMINAR PARA SIEMPRE «${nom}»\n\nSe borrarán sus ${nMaq(b.dataset.elim)} máquinas con todo su historial, eventos y órdenes, sus solicitudes y las cuentas de sus usuarios. No se puede deshacer.\n\nSi quiere conservar los datos, descargue antes los informes o déjela archivada.\n\nPara confirmar, escriba el nombre exacto de la empresa:`, "");
      if (conf === null) return;
      if (conf.trim().toLowerCase() !== nom.trim().toLowerCase()) { toast("El nombre no coincide. No se eliminó nada."); return; }
      b.disabled = true;
      try { const r = await API.fn("admin-usuarios", { accion: "eliminar_empresa", empresa_id: b.dataset.elim, confirmar: conf }); toast(`«${nom}» eliminada: ${r.maquinas} máquinas y ${r.usuarios} usuarios borrados.`, 6000); await listaEmp(); await lista(); await usuarios(); }
      catch (x) { toast(x.message); b.disabled = false; }
    }));
    const s = document.getElementById("selEmpMaq"); if (s) s.innerHTML = opcionesEmp("", "Elegir empresa…");
  };
  const lista = async () => {
    const el = document.getElementById("lista"); if (!el || (el.contains(document.activeElement) && /SELECT|INPUT/.test(document.activeElement.tagName))) return;
    const ms = await API.get("maquinas?select=id,nombre,empresa_id,activa,device_mac,vinculada,vinculada_en,tipo&order=id");
    estado.maqAdmin = ms;
    el.innerHTML = `<table><thead><tr><th>Máquina</th><th>Empresa</th><th>Metri-K (MAC)</th><th></th></tr></thead><tbody>
      ${ms.map((m) => `<tr><td><span class="num">${esc(m.id)}</span><br><small style="color:var(--soft)">${esc(m.nombre)}</small>
          <select class="sel-tipo" data-tipo="${esc(m.id)}" aria-label="Tipo de ${esc(m.id)}">${opcionesTipo(m.tipo)}</select></td>
        <td><select data-m="${esc(m.id)}" aria-label="Empresa de ${esc(m.id)}">${opcionesEmp(m.empresa_id)}</select></td>
        <td>${chipVinculo(m)}${m.device_mac ? `<div class="mac">${esc(m.device_mac)}</div>` : ""}
          <button class="lnk" data-mac="${esc(m.id)}">${m.device_mac ? "Cambiar MAC" : "Registrar MAC"}</button></td>
        <td class="r"><button class="btn sec" data-id="${esc(m.id)}">Nueva clave</button></td></tr>`).join("")}</tbody></table>
      <p class="lead" style="margin-top:10px">Una máquina solo recibe datos del Metri-K cuya MAC está registrada y que pasó la prueba de vinculación. Si cambia la MAC (por ejemplo, al reemplazar la placa), el equipo nuevo debe hacer la prueba otra vez. "Nueva clave" invalida la anterior al instante.</p>`;
    document.querySelectorAll("#lista [data-mac]").forEach((b) => (b.onclick = async () => {
      const m = ms.find((x) => x.id === b.dataset.mac);
      const v = prompt(`MAC del Metri-K para ${m.id} (ej. 24:6F:28:AB:CD:EF). Déjela vacía para quitarla.`, m.device_mac || "");
      if (v === null) return;
      try { const r = await API.rpc("asignar_mac", { p_id: m.id, p_mac: v.trim() || null }); toast(r ? `MAC ${r} registrada: esperando la prueba del equipo` : "MAC quitada"); await lista(); await rechazos(); }
      catch (x) { toast(x.message); }
    }));
    document.querySelectorAll("#lista select[data-m]").forEach((sel) => (sel.onchange = async () => {
      try { await API.patch(`maquinas?id=eq.${encodeURIComponent(sel.dataset.m)}`, { empresa_id: sel.value || null }); toast("Máquina asignada"); await listaEmp(); }
      catch (x) { toast(x.message); }
    }));
    document.querySelectorAll("#lista select[data-tipo]").forEach((sel) => (sel.onchange = async () => {
      try {
        await API.patch(`maquinas?id=eq.${encodeURIComponent(sel.dataset.tipo)}`, { tipo: sel.value });
        toast(`Tipo actualizado: ${TIPOS[sel.value].nom}. El Metri-K aplicará su configuración en la próxima lectura.`, 5000);
      } catch (x) { toast(x.message); }
    }));
    document.querySelectorAll("#lista [data-id]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`¿Generar una nueva clave para ${b.dataset.id}? El equipo dejará de enviar datos hasta que cargue la nueva.`)) return;
      try { mostrarClave(b.dataset.id, await API.rpc("regenerar_clave", { p_id: b.dataset.id })); } catch (x) { toast(x.message); }
    }));
  };
  const mostrarClave = (id, k) => {
    document.getElementById("clave").innerHTML = `<h3>Clave del equipo ${esc(id)}</h3>
      <p class="lead" style="margin:4px 0 8px">Cópiela ahora: no se vuelve a mostrar. Va en <code>secrets.h</code> (METRIK_DEVICE_KEY) o en el menú de ingeniería del Metri-K, opción 8.</p>
      <div class="key" id="k">${esc(k)}</div><div class="row" style="margin-top:8px"><button class="btn sec" id="cp">Copiar clave</button></div>`;
    document.getElementById("cp").onclick = () => navigator.clipboard.writeText(k).then(() => toast("Clave copiada"), () => toast("Seleccione la clave y cópiela a mano"));
    document.getElementById("clave").scrollIntoView({ behavior: "smooth", block: "nearest" });
  };
  document.querySelector('#fMaq input[name="id"]').addEventListener("input", (e) => {
    const v = e.target.value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ñ/gi, "n").replace(/\s+/g, "-").replace(/[^A-Za-z0-9:_-]/g, "").toUpperCase();
    if (v !== e.target.value) e.target.value = v;
  });
  document.getElementById("fMaq").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button[type=submit]"), err = f.querySelector(".err");
    b.disabled = true; err.textContent = "";
    try {
      const emp = emps.find((e) => e.id === f.empresa.value);
      const k = await API.rpc("crear_maquina", { p_id: f.id.value.trim(), p_nombre: f.nombre.value.trim(), p_modelo: f.modelo.value || null, p_cliente: emp ? emp.nombre : null,
        p_ubicacion: f.ubic.value || null, p_voltaje: Number(f.volt.value), p_intervalo_mant_h: Number(f.int.value), p_horas_ultima_mant: Number(f.ult.value), p_empresa_id: f.empresa.value || null });
      let avisoMac = "";
      if (f.tipo.value !== "generador") await API.patch(`maquinas?id=eq.${encodeURIComponent(f.id.value.trim())}`, { tipo: f.tipo.value });
      if (f.mac.value.trim()) {
        try { await API.rpc("asignar_mac", { p_id: f.id.value.trim(), p_mac: f.mac.value.trim() }); }
        catch (x) { avisoMac = `La máquina se creó, pero la MAC no se registró: ${x.message}`; }
      }
      mostrarClave(f.id.value.trim(), k); f.reset(); await lista(); await listaEmp();
      if (avisoMac) toast(avisoMac, 6000);
    } catch (x) { err.textContent = /duplicate/i.test(x.message) ? "Ya existe una máquina con ese identificador." : x.message; }
    finally { b.disabled = false; }
  };
  const mostrarCred = (email, clave, titulo) => {
    const box = document.getElementById("credUsr");
    const texto = `Panel Metri-K: ${location.origin + location.pathname}\nCorreo: ${email}\nContraseña: ${clave}`;
    box.hidden = false;
    box.innerHTML = `<b>${esc(titulo)}</b><pre style="margin:8px 0;white-space:pre-wrap;font-size:14px">${esc(texto)}</pre>
      <button class="btn sec" type="button" id="bCopCred">Copiar para enviar</button>
      <span class="where" style="margin-left:8px">Entréguela por un medio privado. La persona puede cambiarla después con «¿Olvidó su contraseña?».</span>`;
    document.getElementById("bCopCred").onclick = async () => { try { await navigator.clipboard.writeText(texto); toast("Copiado"); } catch { toast("No se pudo copiar: selecciónelo y cópielo a mano"); } };
  };
  const fUsr = document.getElementById("fUsr");
  fUsr.clave.value = genClave();
  fUsr.onsubmit = async (e) => {
    e.preventDefault(); const b = fUsr.querySelector("button"), err = document.getElementById("eUsr");
    b.disabled = true; err.textContent = "";
    const email = fUsr.email.value.trim().toLowerCase(), clave = fUsr.clave.value;
    try {
      await API.fn("admin-usuarios", { accion: "crear", email, nombre: fUsr.nombre.value.trim(), empresa_id: fUsr.empresa.value, password: clave, puede_controlar: fUsr.ctl.checked });
      mostrarCred(email, clave, "Usuario creado. Ya puede entrar con estos datos:");
      fUsr.reset(); fUsr.ctl.checked = true; fUsr.clave.value = genClave();
      await usuarios(); await listaEmp();
    } catch (x) { err.textContent = x.message; }
    finally { b.disabled = false; }
  };
  const usuarios = async () => {
    const us = await API.get("perfiles?select=user_id,nombre,email,rol,empresa_id,puede_controlar&order=creado");
    document.getElementById("usuarios").innerHTML = `<table><thead><tr><th>Usuario</th><th>Permiso</th><th>Empresa</th><th>Control remoto</th><th class="r">Acceso</th></tr></thead><tbody>
      ${us.map((u) => `<tr><td>${esc(u.email || u.nombre)}</td>
        <td><select data-u="${esc(u.user_id)}" data-c="rol" aria-label="Permiso de ${esc(u.email || u.nombre)}">${["pendiente", "cliente", "maestro"].map((r) => `<option ${r === u.rol ? "selected" : ""}>${r}</option>`).join("")}</select></td>
        <td><select data-u="${esc(u.user_id)}" data-c="empresa_id" aria-label="Empresa de ${esc(u.email || u.nombre)}" ${u.rol === "maestro" ? "disabled" : ""}>${opcionesEmp(u.empresa_id)}</select></td>
        <td>${u.rol === "cliente" ? `<label class="radio"><input type="checkbox" data-ctl="${esc(u.user_id)}" ${u.puede_controlar !== false ? "checked" : ""}> Puede dar órdenes</label>`
          : u.rol === "maestro" ? `<span class="where">Todas las máquinas</span>` : `<span class="where">—</span>`}</td>
        <td class="r">${u.rol === "pendiente" ? `<span style="color:var(--warn);font-weight:700">Por aprobar</span>` : u.rol === "cliente" && !u.empresa_id ? `<span style="color:var(--warn);font-weight:700">Falta empresa</span>` : ""}
          ${u.user_id !== API.ses.user.id ? `<button class="btn sec" type="button" data-clave="${esc(u.user_id)}" data-mail="${esc(u.email || u.nombre)}">Nueva contraseña</button>` : ""}</td></tr>`).join("")}</tbody></table>`;
    document.querySelectorAll("#usuarios [data-clave]").forEach((bt) => (bt.onclick = async () => {
      const nueva = prompt(`Contraseña nueva para ${bt.dataset.mail} (mínimo 8 caracteres). Puede usar la sugerida o escribir otra:`, genClave());
      if (nueva === null) return;
      if (nueva.length < 8) { toast("La contraseña debe tener al menos 8 caracteres"); return; }
      bt.disabled = true;
      try { await API.fn("admin-usuarios", { accion: "clave", user_id: bt.dataset.clave, password: nueva }); mostrarCred(bt.dataset.mail, nueva, "Contraseña cambiada. Datos de acceso:"); }
      catch (x) { toast(x.message); }
      finally { bt.disabled = false; }
    }));
    document.querySelectorAll("#usuarios [data-ctl]").forEach((cb) => (cb.onchange = async () => {
      try { await API.patch(`perfiles?user_id=eq.${cb.dataset.ctl}`, { puede_controlar: cb.checked });
        toast(cb.checked ? "Ahora puede arrancar, detener y bloquear las máquinas de su empresa" : "Ahora solo puede ver: no puede dar órdenes"); }
      catch (x) { toast(x.message); cb.checked = !cb.checked; }
    }));
    document.querySelectorAll("#usuarios select").forEach((sel) => (sel.onchange = async () => {
      if (sel.dataset.u === API.ses.user.id && sel.dataset.c === "rol" && sel.value !== "maestro" && !confirm("Va a quitarse su propio acceso de soporte maestro. ¿Continuar?")) { sel.value = "maestro"; return; }
      try { await API.patch(`perfiles?user_id=eq.${sel.dataset.u}`, { [sel.dataset.c]: sel.value || null }); toast("Usuario actualizado"); await usuarios(); }
      catch (x) { toast(x.message); }
    }));
  };
  document.getElementById("fEmp").onsubmit = async (e) => {
    e.preventDefault(); const f = e.target, b = f.querySelector("button"), err = document.getElementById("eEmp");
    b.disabled = true; err.textContent = "";
    try {
      const nueva = await API.post("empresas", { nombre: f.nombre.value.trim(), rut: f.rut.value || null, contacto: f.contacto.value || null });
      const contacto = f.contacto.value.trim(); f.reset();
      await listaEmp(); await lista(); await usuarios();
      const idNueva = Array.isArray(nueva) && nueva[0] ? nueva[0].id : null;
      fUsr.empresa.innerHTML = opcionesEmp(idNueva, "Elija la empresa");
      if (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(contacto)) fUsr.email.value = contacto;
      fUsr.clave.value = genClave();
      fUsr.scrollIntoView({ behavior: "smooth", block: "center" }); fUsr.email.focus();
      toast("Empresa creada. Ahora cree su usuario de acceso: revise los datos y pulse «Crear usuario».", 6000);
    }
    catch (x) { err.textContent = /duplicate/i.test(x.message) ? "Ya existe una empresa con ese nombre." : x.message; }
    finally { b.disabled = false; }
  };
  const rechazos = async () => {
    const el = document.getElementById("rechazos"); if (!el) return;
    const xs = await API.get("intentos_rechazados?select=*&order=ts.desc&limit=30");
    const ids = new Set((estado.maqAdmin || []).map((m) => m.id));
    el.innerHTML = xs.length ? `<table><thead><tr><th>Cuándo</th><th>ID enviado</th><th>MAC</th><th>Motivo</th><th></th></tr></thead><tbody>
      ${xs.map((x) => `<tr><td>${fechaHora(x.ts)}</td><td class="num">${esc(x.maquina_id || "—")}</td><td class="mac">${esc(x.mac || "—")}</td><td>${esc(x.motivo)}</td>
        <td class="r">${ids.has(x.maquina_id) && x.mac && /MAC/.test(x.motivo) ? `<button class="btn sec" data-aut="${esc(x.maquina_id)}" data-m="${esc(x.mac)}">Autorizar</button>` : ""}</td></tr>`).join("")}</tbody></table>`
      : `<p class="lead" style="margin:0">Sin intentos rechazados. Todos los equipos que se comunican están autorizados.</p>`;
    el.querySelectorAll("[data-aut]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`¿Autorizar la MAC ${b.dataset.m} para la máquina ${b.dataset.aut}? Si esa máquina tenía otra MAC, la anterior deja de ser aceptada.`)) return;
      try { await API.rpc("asignar_mac", { p_id: b.dataset.aut, p_mac: b.dataset.m }); toast("MAC autorizada. El equipo quedará vinculado en su próxima prueba (máx. 1 minuto)."); await lista(); await rechazos(); }
      catch (x) { toast(x.message); }
    }));
  };
  const hace = (iso) => { const s = Math.max(0, (Date.now() - new Date(iso)) / 1000); return s < 60 ? `hace ${Math.round(s)} s` : s < 3600 ? `hace ${Math.round(s / 60)} min` : fechaHora(iso); };
  const pendientes = async () => {
    const el = document.getElementById("pendientes"); if (!el) return;
    const xs = (await API.get("equipos_pendientes?select=mac,codigo,fw,primer_contacto,ultimo_contacto,consultas,maquina_id,aprobado_en,entregado_en&order=ultimo_contacto.desc"))
      .filter((x) => !x.entregado_en || Date.now() - new Date(x.entregado_en) < 6 * 3600e3);
    if (!xs.length) { el.innerHTML = `<p class="lead" style="margin:0">No hay equipos nuevos. Para agregar uno, cargue el firmware con <code>METRIK_DEVICE_ID</code> y <code>METRIK_DEVICE_KEY</code> vacíos en secrets.h y enciéndalo con WiFi.</p>`; return; }
    el.innerHTML = `<div class="scroll"><table><thead><tr><th>MAC</th><th>Código</th><th>Último contacto</th><th>Estado</th><th></th></tr></thead><tbody>
      ${xs.map((x) => {
        const enLinea = Date.now() - new Date(x.ultimo_contacto) < 90e3;
        const est = x.entregado_en ? `<span class="chip sol-resuelta">Alta completa ✓ ${esc(x.maquina_id)}</span>`
          : x.aprobado_en ? `<span class="chip sol-en_curso">Aprobado en ${esc(x.maquina_id)} · el equipo está recogiendo su clave</span>`
          : `<span class="chip sol-recibida">Esperando alta</span>`;
        return `<tr><td class="mac">${esc(x.mac)}<br><small style="color:var(--soft)">FW ${esc(x.fw || "—")}</small></td>
          <td><span class="codigo">${esc(x.codigo)}</span></td>
          <td><span class="punto ${enLinea ? "on" : ""}"></span>${hace(x.ultimo_contacto)}</td>
          <td>${est}</td>
          <td class="r">${x.aprobado_en ? "" : `<button class="btn" data-alta="${esc(x.mac)}" data-cod="${esc(x.codigo)}">Dar de alta</button>
            <button class="lnk" data-desc="${esc(x.mac)}" style="display:inline;margin-left:8px">Descartar</button>`}</td></tr>`;
      }).join("")}</tbody></table></div>`;
    el.querySelectorAll("[data-alta]").forEach((b) => (b.onclick = () => darDeAlta(b.dataset.alta, b.dataset.cod)));
    el.querySelectorAll("[data-desc]").forEach((b) => (b.onclick = async () => {
      if (!confirm(`¿Descartar la solicitud de ${b.dataset.desc}? Si el equipo sigue encendido, volverá a aparecer.`)) return;
      try { await API.rpc("descartar_equipo", { p_mac: b.dataset.desc }); await pendientes(); } catch (x) { toast(x.message); }
    }));
  };
  const darDeAlta = (mac, codigo) => {
    let d = document.getElementById("dlgAlta");
    if (!d) { d = document.createElement("dialog"); d.id = "dlgAlta"; d.className = "dlg"; document.body.appendChild(d); d.addEventListener("click", (e) => { if (e.target === d) d.close(); }); }
    const ms = estado.maqAdmin || [];
    d.innerHTML = `<form id="fAlta" class="f" style="padding:18px 20px 16px">
      <div class="dlg-head"><h2>Dar de alta un equipo</h2><button type="button" class="x" aria-label="Cerrar">✕</button></div>
      <p style="margin:0">Placa <b class="mac">${esc(mac)}</b> · código <span class="codigo">${esc(codigo)}</span></p>
      <fieldset class="prio"><legend>¿A qué máquina corresponde?</legend>
        <label class="radio"><input type="radio" name="modo" value="existente" ${ms.length ? "checked" : "disabled"}> Una máquina ya registrada</label>
        <label class="radio"><input type="radio" name="modo" value="nueva" ${ms.length ? "" : "checked"}> Una máquina nueva</label></fieldset>
      <div id="altaExistente"><label>Máquina<select name="maq">${ms.map((m) => `<option value="${esc(m.id)}">${esc(m.id)} · ${esc(m.nombre)}${m.device_mac ? ` (hoy: ${esc(m.device_mac)})` : " (sin placa)"}</option>`).join("")}</select></label>
        <p class="where" id="altaAviso" style="margin:6px 0 0"></p></div>
      <div id="altaNueva" hidden>
        <label>Identificador (sin espacios)<input name="id" maxlength="40" pattern="[A-Za-z0-9:_\\-]{3,40}" autocomplete="off" placeholder="GEN-TARAPACA-01"></label>
        <label>Nombre visible<input name="nombre" maxlength="80" placeholder="Ej.: Generador JCB VG-36 o CAEX 930E-12"></label>
        <label>Tipo de máquina<select name="tipo">${opcionesTipo()}</select></label>
        <label>Empresa<select name="empresa">${opcionesEmp(null, "Elegir empresa…")}</select></label></div>
      <label class="radio" style="margin-top:4px;align-items:flex-start"><input type="checkbox" name="ok" required style="margin-top:3px"><span>Confirmo que la consola del equipo muestra el código <b>${esc(codigo)}</b></span></label>
      <div class="err"></div>
      <div class="row"><button class="btn" type="submit">Dar de alta</button><button class="btn sec" type="button" id="altaCancelar">Cancelar</button></div>
    </form>`;
    const f = d.querySelector("#fAlta");
    const modo = () => { const nueva = f.modo.value === "nueva"; d.querySelector("#altaNueva").hidden = !nueva; d.querySelector("#altaExistente").hidden = nueva;
      f.id.required = nueva; f.nombre.required = nueva; };
    const aviso = () => { const m = ms.find((x) => x.id === f.maq.value);
      d.querySelector("#altaAviso").textContent = m && m.device_mac && m.device_mac !== mac ? `Esta máquina tiene vinculada la placa ${m.device_mac}: será reemplazada por esta y la anterior dejará de ser aceptada.` : ""; };
    f.querySelectorAll('input[name="modo"]').forEach((r) => (r.onchange = modo));
    if (f.maq) { f.maq.onchange = aviso; aviso(); }
    f.id.addEventListener("input", (e) => { const v = e.target.value.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/ñ/gi, "n").replace(/\s+/g, "-").replace(/[^A-Za-z0-9:_-]/g, "").toUpperCase(); if (v !== e.target.value) e.target.value = v; });
    d.querySelector(".x").onclick = d.querySelector("#altaCancelar").onclick = () => d.close();
    modo();
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector('button[type="submit"]'), err = f.querySelector(".err"); b.disabled = true; err.textContent = "";
      try {
        let id = f.maq ? f.maq.value : "";
        if (f.modo.value === "nueva") {
          id = f.id.value.trim();
          const emp = emps.find((x) => x.id === f.empresa.value);
          await API.rpc("crear_maquina", { p_id: id, p_nombre: f.nombre.value.trim(), p_cliente: emp ? emp.nombre : null, p_empresa_id: f.empresa.value || null,
            p_voltaje: f.tipo.value === "camioneta" ? 12 : 24 });
          if (f.tipo.value !== "generador") await API.patch(`maquinas?id=eq.${encodeURIComponent(id)}`, { tipo: f.tipo.value });
        }
        await API.rpc("aprobar_equipo", { p_mac: mac, p_maquina: id });
        d.close(); toast(`Alta aprobada: ${mac} ahora es ${id}. El equipo recibirá su clave en menos de 30 s.`, 6000);
        await lista(); await pendientes();
      } catch (x) { err.textContent = x.message; }
      finally { b.disabled = false; }
    };
    d.showModal();
  };
  await listaEmp();
  await lista();
  await pendientes().catch((x) => (document.getElementById("pendientes").innerHTML = `<p class="err">${esc(x.message)}</p>`));
  await rechazos().catch((x) => (document.getElementById("rechazos").innerHTML = `<p class="err">${esc(x.message)}</p>`));
  refrescarCada(10, async () => { await pendientes(); await lista(); await rechazos(); contarSolicitudes(); });
  await usuarios().catch((x) => (document.getElementById("usuarios").innerHTML = `<p class="err">${esc(x.message)}</p>`));
}

/* ---------------- Vista: solicitudes ---------------- */
const TIPO_SOL = { falla: "Falla o alarma", mantencion: "Mantención", visita: "Visita técnica", consulta: "Consulta" };
const EST_SOL = { recibida: ["Recibida", "sol-recibida"], en_curso: ["En curso", "sol-en_curso"], resuelta: ["Resuelta", "sol-resuelta"] };
const fechaHora = (iso) => new Date(iso).toLocaleString("es-CL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hour12: false });
function chipsSol(x) {
  return `<span class="chip ${EST_SOL[x.estado][1]}">${EST_SOL[x.estado][0]}</span>
    ${x.prioridad === "urgente" ? `<span class="chip sol-urgente">Urgente</span>` : ""}
    <span class="chip">${TIPO_SOL[x.tipo] || x.tipo}</span>`;
}
async function vistaSolicitudes(op = {}) {
  const maestro = esMaestro();
  let filtroEst = maestro ? "recibida" : "todas", filtroEmp = "";
  const [maqs, emps] = await Promise.all([
    API.get("v_estado_maquinas?select=id,nombre,empresa_id&order=nombre"),
    maestro ? API.get("empresas?select=id,nombre&order=nombre") : Promise.resolve([]),
  ]);
  marco("solicitudes", `<h1>Solicitudes</h1>
    <p class="lead">${maestro ? "Pedidos que envían los clientes. Cambie el estado y escriba una respuesta: el cliente la ve en su panel."
      : "Pida una mantención, reporte una falla o haga una consulta al soporte de Metri-K. Aquí verá la respuesta y el avance."}</p>
    ${maestro ? `<div class="row filtros">
        <div class="tabs" id="fEst">${[["recibida", "Nuevas"], ["en_curso", "En curso"], ["resuelta", "Resueltas"], ["todas", "Todas"]].map(([k, t]) => `<button data-e="${k}" class="${k === filtroEst ? "on" : ""}">${t}</button>`).join("")}</div>
        <select id="fEmpSol" aria-label="Filtrar por empresa" style="width:auto"><option value="">Todas las empresas</option>${emps.map((e) => `<option value="${e.id}">${esc(e.nombre)}</option>`).join("")}</select></div>`
      : `<div class="row" style="margin-bottom:14px"><button class="btn" id="bNueva">+ Nueva solicitud</button></div>
        <section class="panel" id="pNueva" hidden><h2 style="margin-top:0">Nueva solicitud</h2>
          <form class="f" id="fSol" style="max-width:640px">
            <div class="row" style="align-items:end">
              <label style="flex:1 1 200px">¿Qué necesita?<select name="tipo">${Object.entries(TIPO_SOL).map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label>
              <label style="flex:1 1 200px">Equipo<select name="maquina"><option value="">General (ningún equipo en particular)</option>${maqs.map((m) => `<option value="${esc(m.id)}" ${m.id === op.maquina ? "selected" : ""}>${esc(m.nombre)}</option>`).join("")}</select></label>
            </div>
            <label>Resumen en una línea<input name="titulo" required minlength="3" maxlength="120" placeholder="Ej.: Agendar mantención de 250 h"></label>
            <label>Detalle (opcional)<textarea name="detalle" rows="4" maxlength="2000" placeholder="Qué pasó, desde cuándo, a quién contactar en faena…"></textarea></label>
            <fieldset class="prio"><legend>Prioridad</legend>
              <label class="radio"><input type="radio" name="prio" value="normal" checked> Normal</label>
              <label class="radio"><input type="radio" name="prio" value="urgente"> Urgente: el equipo está detenido o en riesgo</label></fieldset>
            <div class="err"></div>
            <div class="row"><button class="btn" type="submit">Enviar solicitud</button><button class="btn sec" type="button" id="bCancelar">Cancelar</button></div>
          </form></section>`}
    <div id="listaSol" class="sol-lista"><div class="empty">Cargando solicitudes…</div></div>`);

  const nombreMaq = (id) => maqs.find((m) => m.id === id)?.nombre || id;
  const pintar = async () => {
    let q = "solicitudes?select=*,empresas(nombre)&order=creado.desc&limit=200";
    if (filtroEst !== "todas") q += `&estado=eq.${filtroEst}`;
    if (filtroEmp) q += `&empresa_id=eq.${filtroEmp}`;
    const xs = await API.get(q);
    const el = document.getElementById("listaSol"); if (!el) return;
    if (!xs.length) { el.innerHTML = `<div class="empty">${maestro ? (filtroEst === "recibida" ? "No hay solicitudes nuevas. Todo al día." : "No hay solicitudes con este filtro.") : "Aún no ha enviado solicitudes."}</div>`; return; }
    el.innerHTML = xs.map((x) => `<article class="panel solic ${x.prioridad === "urgente" && x.estado !== "resuelta" ? "sol-alerta" : ""}" data-id="${x.id}">
      <div class="sol-head"><div class="row" style="gap:6px">${chipsSol(x)}</div><span class="where">${fechaHora(x.creado)}</span></div>
      <h3>${esc(x.titulo)}</h3>
      <div class="where">${maestro ? `<b>${esc(x.empresas?.nombre || "")}</b> · ${esc(x.autor_email || "")} · ` : ""}${x.maquina_id ? `Equipo: <a href="#/maquina/${encodeURIComponent(x.maquina_id)}">${esc(nombreMaq(x.maquina_id))}</a>` : "General"}</div>
      ${x.detalle ? `<p class="sol-det">${esc(x.detalle)}</p>` : ""}
      ${maestro ? `<form class="sol-resp">
          <label>Respuesta para el cliente<textarea name="respuesta" rows="2" maxlength="2000" placeholder="Ej.: Técnico agendado el jueves 09:00">${esc(x.respuesta || "")}</textarea></label>
          <div class="row"><select name="estado" aria-label="Estado" style="width:auto">${Object.entries(EST_SOL).map(([k, [t]]) => `<option value="${k}" ${k === x.estado ? "selected" : ""}>${t}</option>`).join("")}</select>
            <button class="btn" type="submit">Guardar</button></div></form>`
        : x.respuesta ? `<div class="sol-r"><b>Respuesta del soporte</b>${esc(x.respuesta)}<small>${fechaHora(x.actualizado)}</small></div>`
        : `<div class="sol-r espera">El soporte aún no responde. Le avisaremos aquí.</div>`}
    </article>`).join("");
    el.querySelectorAll(".sol-resp").forEach((f) => (f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector("button"); b.disabled = true;
      try {
        await API.patch(`solicitudes?id=eq.${f.closest(".solic").dataset.id}`, { estado: f.estado.value, respuesta: f.respuesta.value.trim() || null });
        toast("Solicitud actualizada"); await pintar(); contarSolicitudes();
      } catch (x) { toast(x.message); b.disabled = false; }
    }));
  };

  if (maestro) {
    document.querySelectorAll("#fEst button").forEach((b) => (b.onclick = () => {
      filtroEst = b.dataset.e; document.querySelectorAll("#fEst button").forEach((x) => x.classList.toggle("on", x === b)); pintar().catch(manejarError);
    }));
    document.getElementById("fEmpSol").onchange = (e) => { filtroEmp = e.target.value; pintar().catch(manejarError); };
  } else {
    const panel = document.getElementById("pNueva"), f = document.getElementById("fSol");
    const abrir = (si) => { panel.hidden = !si; document.getElementById("bNueva").hidden = si; if (si) f.titulo.focus(); };
    document.getElementById("bNueva").onclick = () => abrir(true);
    document.getElementById("bCancelar").onclick = () => { f.reset(); abrir(false); if (location.hash !== "#/solicitudes") history.replaceState(null, "", "#/solicitudes"); };
    if (op.nueva) abrir(true);
    if (op.nueva && estado.prefSol) {
      const pr = estado.prefSol; estado.prefSol = null;
      f.tipo.value = pr.tipo; f.titulo.value = pr.titulo; f.detalle.value = pr.detalle || "";
      if (pr.maquina !== undefined) f.maquina.value = pr.maquina;
    }
    f.onsubmit = async (e) => {
      e.preventDefault(); const b = f.querySelector("button[type=submit]"), err = f.querySelector(".err");
      b.disabled = true; err.textContent = "";
      try {
        await API.rpc("crear_solicitud", { p_tipo: f.tipo.value, p_titulo: f.titulo.value.trim(), p_detalle: f.detalle.value.trim() || null,
          p_prioridad: f.prio.value, p_maquina: f.maquina.value || null });
        f.reset(); abrir(false); toast("Solicitud enviada. El soporte la verá de inmediato.");
        if (location.hash !== "#/solicitudes") history.replaceState(null, "", "#/solicitudes");
        await pintar();
      } catch (x) { err.textContent = x.message; }
      finally { b.disabled = false; }
    };
  }
  await pintar();
  refrescarCada(60, async () => { if (!document.querySelector(".sol-resp textarea:focus, #fSol:not([hidden]) :focus")) await pintar(); contarSolicitudes(); });
}

/* ---------------- Vista: ayuda ---------------- */
function vistaAyuda() {
  detenerRefresco();
  marco("ayuda", `<h1>Cómo leer el panel</h1><p class="lead">No necesita saber de motores. El color le dice si algo anda mal y el texto le dice qué hacer.</p>
    <section class="legend">
      ${[["ok", "Todo bien", "El equipo funciona dentro de lo normal. No hay que hacer nada."],
         ["atencion", "Revisar pronto", "Algo se acerca a su límite: por ejemplo, faltan menos de 25 horas para la mantención o queda poco combustible. Planifíquelo en los próximos días."],
         ["critico", "Atención urgente", "Hay un problema que puede dañar el motor o detener la operación: mantención vencida, temperatura muy alta, presión de aceite baja o combustible bajo 10 %. Actúe hoy."],
         ["sin_datos", "Sin conexión", "El Metri-K no envía datos hace más de 2 minutos. Puede ser falta de energía, de señal WiFi o un equipo desconectado."]]
        .map(([k, t, d]) => `<div class="st-${k}"><span class="dot" style="margin-top:5px"></span><div><b>${t}</b><span style="color:var(--ink)">${d}</span></div></div>`).join("")}
    </section>
    <h2>Qué significa cada medida</h2>
    <div class="gloss">${Object.values(MEDIDAS).map((M) => `<div class="panel"><h3>${M.nom} <small style="color:var(--soft);font-weight:500">(${M.u})</small></h3><p>${M.que}</p><p><b>Normal:</b> ${M.normal}</p></div>`).join("")}</div>
    <h2>Instalar en el celular</h2>
    <div class="gloss">
      <div class="panel"><h3>Android (Chrome)</h3><p>Abra el panel, toque el menú ⋮ y elija <b>Instalar app</b> o <b>Agregar a la pantalla principal</b>.</p></div>
      <div class="panel"><h3>iPhone (Safari)</h3><p>Abra el panel en Safari, toque <b>Compartir</b> y luego <b>Agregar a inicio</b>.</p></div>
    </div>`);
}

/* ---------------- Enrutador ---------------- */
async function ir() {
  detenerRefresco();
  if (/[#&]type=recovery/.test(location.hash) && /access_token=/.test(location.hash)) return vistaNuevaClave(new URLSearchParams(location.hash.slice(1)));
  if (/[#&]error_description=/.test(location.hash)) {
    const p = new URLSearchParams(location.hash.slice(1));
    estado.avisoLogin = /expired/i.test(p.get("error_code") || p.get("error_description") || "") ? "El enlace venció o ya se usó. Pida uno nuevo desde «¿Olvidó su contraseña?»." : p.get("error_description");
    history.replaceState(null, "", location.pathname);
    API.guardar(null);
  }
  API.cargar();
  if (!API.ses) return vistaLogin();
  try {
    await cargarPerfil();
    if (estado.perfil.rol === "pendiente") return vistaPendiente();
    if (estado.perfil.suspendida) return vistaSuspendida();
    const h = location.hash || "#/";
    if (h.startsWith("#/maquina/")) await vistaMaquina(decodeURIComponent(h.slice(10)));
    else if (h.startsWith("#/resumen")) await vistaResumen(h.length > 10 ? decodeURIComponent(h.slice(10)) : null);
    else if (h === "#/admin") await vistaAdmin();
    else if (h.startsWith("#/informe/")) {
      const [idp, q] = h.slice(10).split("?");
      await vistaInforme(decodeURIComponent(idp), Number(new URLSearchParams(q || "").get("dias")) || 7);
    }
    else if (h.startsWith("#/solicitudes")) await vistaSolicitudes(h.startsWith("#/solicitudes/nueva") ? { nueva: true, maquina: decodeURIComponent(h.slice(20)) || null } : {});
    else if (h === "#/ayuda") vistaAyuda();
    else if (esMaestro() && h.startsWith("#/empresa/")) await vistaFlota(decodeURIComponent(h.slice(10)));
    else if (esMaestro()) await vistaEmpresas();
    else await vistaFlota(null);
  } catch (e) { manejarError(e); }
}
window.addEventListener("hashchange", ir);
window.addEventListener("online", ir);
window.addEventListener("offline", () => toast("Sin conexión a internet"));
if ("serviceWorker" in navigator && (location.protocol === "https:" || location.hostname === "localhost"))
  navigator.serviceWorker.register("sw.js").catch(() => {});
ir();
})();
