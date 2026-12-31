/* Inventario Sistemas — lógica de la app (funciona dentro del APK y en navegador) */
(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => Array.from(document.querySelectorAll(s));
  const CAMPOS = ["especie", "variedad", "destino", "envase", "ubicacion"];
  const K = {
    hab: "inv.habilitados", cfg: "inv.config", ses: "inv.sesion", draft: "inv.borrador",
    base: "inv.base", pesos: "inv.pesos", cat: "inv.catalogos", keep: "inv.mantener"
  };

  // ---------- Almacenamiento ----------
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } },
    set(k, v) {
      try { localStorage.setItem(k, JSON.stringify(v)); return true; }
      catch (e) { alert("No se pudo guardar en la memoria del equipo: " + e.message); return false; }
    },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const cfg = () => Object.assign({ pin: "1234", strict: true }, store.get(K.cfg, {}));

  // ---------- Utilidades ----------
  const pad = (n) => String(n).padStart(2, "0");
  const hoyISO = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const isoToCL = (iso) => { if (!iso) return ""; const [y, m, d] = iso.slice(0, 10).split("-"); return `${d}-${m}-${y}`; };
  const hora = (d = new Date()) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const fmt = (n, dec = 0) => (Number(n) || 0).toLocaleString("es-CL", { minimumFractionDigits: 0, maximumFractionDigits: dec });
  const norm = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const up = (s) => String(s || "").toUpperCase().replace(/\s+/g, " ").trim();
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  const natCmp = (a, b) => norm(a).localeCompare(norm(b), "es", { numeric: true });

  // RUT chileno
  function rutLimpio(r) { return String(r || "").replace(/[^0-9kK]/g, "").toUpperCase(); }
  function rutDV(cuerpo) {
    let s = 0, m = 2;
    for (let i = cuerpo.length - 1; i >= 0; i--) { s += Number(cuerpo[i]) * m; m = m === 7 ? 2 : m + 1; }
    const r = 11 - (s % 11);
    return r === 11 ? "0" : r === 10 ? "K" : String(r);
  }
  function rutValido(r) {
    const c = rutLimpio(r); if (c.length < 2) return false;
    const cuerpo = c.slice(0, -1), dv = c.slice(-1);
    return /^\d{6,8}$/.test(cuerpo) && rutDV(cuerpo) === dv;
  }
  function rutFmt(r) {
    const c = rutLimpio(r); if (c.length < 2) return c;
    const cuerpo = c.slice(0, -1), dv = c.slice(-1);
    return cuerpo.replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "-" + dv;
  }

  // Cantidad: admite "58+40+80", "3*12", decimales con coma
  function evalCantidad(txt) {
    const s = String(txt || "").replace(/\s/g, "").replace(/,/g, ".").replace(/^=/, "");
    if (!s) return { ok: false };
    if (!/^[0-9.+*xX]+$/.test(s)) return { ok: false };
    let total = 0;
    for (const term of s.split("+")) {
      if (term === "") return { ok: false };
      let p = 1;
      for (const f of term.split(/[*xX]/)) { if (f === "" || isNaN(Number(f))) return { ok: false }; p *= Number(f); }
      total += p;
    }
    const isExpr = /[+*xX]/.test(s);
    return { ok: true, value: Math.round(total * 1000) / 1000, expr: isExpr ? s.replace(/[xX]/g, "*") : "" };
  }
  const num = (t) => { const v = Number(String(t || "").replace(/\s/g, "").replace(",", ".")); return isFinite(v) ? v : NaN; };

  // ---------- UI helpers ----------
  function toast(t, ms = 2200) { const el = $("#toast"); el.textContent = t; el.classList.add("show"); clearTimeout(el._t); el._t = setTimeout(() => el.classList.remove("show"), ms); }
  function modal(title, html, actions) {
    return new Promise((res) => {
      $("#m-t").textContent = title; $("#m-b").innerHTML = html; const a = $("#m-a"); a.innerHTML = "";
      actions.forEach((ac) => {
        const b = document.createElement("button"); b.className = "btn block " + (ac.cls || "ghost"); b.textContent = ac.label;
        b.onclick = () => { const inp = $("#m-b input"); $("#modal").classList.add("hidden"); res({ v: ac.v, input: inp ? inp.value : null }); };
        a.appendChild(b);
      });
      $("#modal").classList.remove("hidden");
      const inp = $("#m-b input"); if (inp) setTimeout(() => inp.focus(), 50);
    });
  }
  const confirmar = (t, h, ok = "Aceptar", cls = "primary") => modal(t, h, [{ label: ok, v: true, cls }, { label: "Cancelar", v: false }]).then((r) => r.v);
  function show(view) { $$(".view").forEach((v) => v.classList.add("hidden")); $(view).classList.remove("hidden"); window.scrollTo(0, 0); }
  function setMsg(el, t, kind = "err") { el.textContent = t || ""; el.className = "msg " + (t ? kind : ""); }

  // ---------- Catálogos ----------
  function catalogo(c) {
    const extra = store.get(K.cat, {})[c] || [];
    const set = new Map();
    [...(window.CATALOGOS[c] || []), ...extra].forEach((v) => { const k = norm(v); if (k && !set.has(k)) set.set(k, up(v)); });
    return [...set.values()];
  }
  function aprender(fila) {
    const cat = store.get(K.cat, {}); let cambio = false;
    CAMPOS.forEach((c) => {
      const v = up(fila[c]); if (!v) return;
      if (!catalogo(c).some((x) => norm(x) === norm(v))) { (cat[c] = cat[c] || []).push(v); cambio = true; }
    });
    if (cambio) { store.set(K.cat, cat); pintarDatalists(); }
  }
  function pintarDatalists() {
    CAMPOS.forEach((c) => { $("#dl-" + c).innerHTML = catalogo(c).map((v) => `<option value="${esc(v)}">`).join(""); });
  }

  // ---------- Peso promedio por envase ----------
  function pesoSugerido(envase, especie) {
    const env = norm(envase); if (!env) return null;
    const esp = norm(especie).split(" ")[0];
    const mem = store.get(K.pesos, {});
    if (mem[env + "|" + esp] != null) return mem[env + "|" + esp];
    if (mem[env] != null && !env.startsWith("BINS")) return mem[env];
    if (env.startsWith("BINS")) {
      const m = env.match(/(\d+(?:[.,]\d+)?)/); if (m) return num(m[1]);
      return window.PESO_BINS[esp] || 390;
    }
    const m = env.match(/(\d+(?:[.,]\s?\d+)?)\s*K/);
    if (!m) return null;
    const base = num(m[1].replace(/\s/g, ""));
    return /CAJA|CARTON|MALLA/.test(env) ? Math.round((base + 0.2) * 100) / 100 : base;
  }
  function recordarPeso(envase, especie, peso) {
    if (!(peso > 0)) return; const mem = store.get(K.pesos, {}); const env = norm(envase);
    mem[env + "|" + norm(especie).split(" ")[0]] = peso; mem[env] = peso; store.set(K.pesos, mem);
  }

  // ---------- Acceso ----------
  function infoTabla() {
    const h = store.get(K.hab, null);
    if (!h || !h.personas || !h.personas.length) return "⚠ Sin tabla de habilitados cargada.";
    return `Tabla: <b>${h.personas.length}</b> habilitados · Proceso <b>${isoToCL(h.fechaProceso)}</b><br>Cargada ${isoToCL(h.cargada)} ${h.horaCarga || ""} · ${esc(h.archivo || "")}`;
  }

  function validarAcceso(nombre, rut) {
    if (!nombre.trim()) return "Ingrese su nombre.";
    if (!rutValido(rut)) return "RUT inválido. Revise el dígito verificador.";
    const h = store.get(K.hab, null);
    if (!h || !h.personas || !h.personas.length) return "No hay tabla de habilitados cargada. Contacte a administración.";
    const p = h.personas.find((x) => x.rut === rutLimpio(rut));
    if (!p) return "RUT no habilitado para este proceso.";
    const tIn = norm(nombre).split(" ").filter((t) => t.length > 1);
    const tTab = norm(p.nombre).split(" ");
    if (!tIn.length || !tIn.every((t) => tTab.includes(t))) return "El nombre no coincide con el registrado para ese RUT.";
    const fecha = p.fecha || h.fechaProceso;
    if (cfg().strict && fecha && fecha !== hoyISO()) return `Habilitación válida solo para el proceso del ${isoToCL(fecha)}.`;
    return { persona: p, fecha };
  }

  function login() {
    const nombre = $("#l-nombre").value, rut = $("#l-rut").value;
    const r = validarAcceso(nombre, rut);
    if (typeof r === "string") { setMsg($("#l-msg"), r); return; }
    store.set(K.ses, { nombre: up(r.persona.nombre), rut: rutFmt(r.persona.rut), dia: hoyISO(), fechaProceso: r.fecha, ingreso: new Date().toISOString() });
    setMsg($("#l-msg"), "");
    entrar();
  }

  function sesion() {
    const s = store.get(K.ses, null);
    if (!s || s.dia !== hoyISO()) return null; // la sesión vence al cambiar el día
    return s;
  }

  function entrar() {
    const s = sesion(); if (!s) { show("#v-login"); return; }
    $("#h-user").textContent = `${s.nombre} · ${s.rut} · ${isoToCL(s.fechaProceso || hoyISO())}`;
    let d = store.get(K.draft, null);
    if (!d) { d = nuevoBorrador(s); store.set(K.draft, d); }
    show("#v-main"); tab("t-reg"); pintarFilas(); limpiarForm(false);
  }

  function nuevoBorrador(s) {
    return { id: uid(), inicio: new Date().toISOString(), fechaProceso: s.fechaProceso || hoyISO(), operador: s.nombre, rut: s.rut, filas: [] };
  }

  // ---------- Formulario ----------
  let editId = null, kilosManual = false;
  let mantener = store.get(K.keep, true);
  const F = (id) => $("#f-" + id);

  function recalcular() {
    const c = evalCantidad(F("cantidad").value), p = num(F("peso").value);
    if (!kilosManual) {
      F("kilos").value = c.ok && p > 0 ? String(Math.round(c.value * p * 100) / 100) : "";
    }
    $("#f-kg-hint").textContent = kilosManual ? "(ingresado manualmente)" : c.ok && c.expr ? `= (${c.expr}) ${fmt(c.value, 3)} × peso` : "= cantidad × peso";
  }
  function sugerirPeso() {
    if (kilosManual) return;
    const p = pesoSugerido(F("envase").value, F("especie").value);
    if (p != null) { F("peso").value = String(p); recalcular(); }
  }

  function leerForm() {
    const f = {}; CAMPOS.forEach((c) => (f[c] = up(F(c).value)));
    const faltan = CAMPOS.filter((c) => !f[c]).map((c) => c === "ubicacion" ? "ubicación" : c);
    if (faltan.length) return "Complete: " + faltan.join(", ") + ".";
    const c = evalCantidad(F("cantidad").value);
    if (!c.ok || c.value <= 0) return "Cantidad inválida.";
    const kg = num(F("kilos").value);
    if (!(kg > 0)) return "Kilos inválidos. Ingrese peso promedio o kilos.";
    f.cantidad = c.value; f.cantidadExpr = c.expr; f.kilos = Math.round(kg * 100) / 100;
    f.peso = Math.round((kg / c.value) * 10000) / 10000;
    return f;
  }

  // Avisos antes de agregar una fila nueva: no bloquean, el operador confirma.
  async function avisosCaptura(f, d) {
    const avisos = [];
    const igual = d.filas.findIndex((x) => CAMPOS.every((c) => norm(x[c]) === norm(f[c])));
    if (igual >= 0) avisos.push(`Ya existe una fila igual (#${igual + 1}): ${f.especie} · ${f.envase} · ${f.ubicacion}.`);
    const sug = pesoSugerido(f.envase, f.especie);
    if (sug > 0 && Math.abs(f.peso - sug) / sug > 0.15) avisos.push(`El peso promedio (${fmt(f.peso, 2)} kg) se aleja más de 15 % del habitual para este envase (${fmt(sug, 2)} kg).`);
    if (!avisos.length) return true;
    return confirmar("Revise antes de agregar", avisos.map((a) => "• " + esc(a)).join("<br>") + "<br><br>¿Agregar la fila de todos modos?", "Agregar igual", "orange");
  }

  async function agregar() {
    const f = leerForm();
    if (typeof f === "string") { setMsg($("#f-msg"), f); return; }
    const s = sesion(); if (!s) { entrar(); return; }
    const d = store.get(K.draft);
    if (!editId && !(await avisosCaptura(f, d))) return;
    if (editId) {
      const i = d.filas.findIndex((x) => x.id === editId);
      if (i >= 0) d.filas[i] = Object.assign(d.filas[i], f, { editado: new Date().toISOString(), editadoPor: s.rut });
    } else {
      d.filas.push(Object.assign({ id: uid(), creado: new Date().toISOString(), operador: s.nombre, rut: s.rut }, f));
    }
    if (!store.set(K.draft, d)) return;
    aprender(f);
    if (!kilosManual) recordarPeso(f.envase, f.especie, num(F("peso").value));
    toast(editId ? "Fila actualizada ✔" : `Fila ${d.filas.length} guardada ✔`);
    setMsg($("#f-msg"), "");
    limpiarForm(mantener && !editId);
    pintarFilas();
  }

  function limpiarForm(conservar) {
    editId = null; kilosManual = false;
    const keepIds = conservar ? ["ubicacion", "especie", "variedad", "destino", "envase", "peso"] : [];
    [...CAMPOS, "cantidad", "peso", "kilos"].forEach((c) => { if (!keepIds.includes(c)) F(c).value = ""; });
    if (!conservar) sugerirPeso();
    F("kilos").value = ""; recalcular();
    $("#f-title").textContent = "NUEVA FILA"; $("#f-add").textContent = "＋ AGREGAR FILA";
    $("#f-cancel").classList.add("hidden");
    $$(".r.edit").forEach((r) => r.classList.remove("edit"));
  }

  function editar(id) {
    const d = store.get(K.draft); const f = d.filas.find((x) => x.id === id); if (!f) return;
    editId = id; CAMPOS.forEach((c) => (F(c).value = f[c]));
    F("cantidad").value = f.cantidadExpr || String(f.cantidad);
    F("peso").value = String(f.peso); kilosManual = false; recalcular();
    F("kilos").value = String(f.kilos);
    $("#f-title").textContent = "EDITANDO FILA"; $("#f-add").textContent = "✔ GUARDAR CAMBIOS";
    $("#f-cancel").classList.remove("hidden");
    pintarFilas();
    $("#form-card").scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function borrar(id) {
    if (!(await confirmar("Eliminar fila", "¿Eliminar esta fila del inventario?", "Eliminar", "danger"))) return;
    const d = store.get(K.draft); d.filas = d.filas.filter((x) => x.id !== id); store.set(K.draft, d);
    if (editId === id) limpiarForm(false);
    pintarFilas(); toast("Fila eliminada");
  }

  function filaHTML(f, i, acciones) {
    return `<div class="r ${f.id === editId ? "edit" : ""}">
      <div><div class="r-a">${esc(f.especie)} · ${esc(f.variedad)}</div>
        <div class="r-b"><span class="tag">${esc(f.ubicacion)}</span><span class="tag o">${esc(f.destino)}</span> ${esc(f.envase)}</div></div>
      <div class="r-n"><b>${fmt(f.kilos, 2)} kg</b><small>${fmt(f.cantidad, 3)} × ${fmt(f.peso, 2)}</small></div>
      ${acciones ? `<div class="r-act"><span class="mono" style="color:var(--tx3);font-size:11px;margin-right:auto">#${i + 1} · ${hora(new Date(f.creado))}</span>
        <button class="btn ghost tiny" data-edit="${f.id}">Editar</button>
        <button class="btn danger tiny" data-del="${f.id}">Eliminar</button></div>` : ""}
    </div>`;
  }

  function pintarFilas() {
    const d = store.get(K.draft, { filas: [] });
    const q = norm($("#q").value);
    const lista = d.filas.map((f, i) => ({ f, i })).filter(({ f }) => !q || norm(CAMPOS.map((c) => f[c]).join(" ")).includes(q));
    $("#rows").innerHTML = lista.length
      ? lista.slice().reverse().map(({ f, i }) => filaHTML(f, i, true)).join("")
      : `<div class="empty">${d.filas.length ? "Sin coincidencias." : "Aún no hay filas. Complete el formulario y presione <b>Agregar fila</b>."}</div>`;
    $("#s-filas").textContent = fmt(d.filas.length);
    $("#s-cant").textContent = fmt(d.filas.reduce((a, f) => a + f.cantidad, 0), 1);
    $("#s-kg").textContent = fmt(d.filas.reduce((a, f) => a + f.kilos, 0), 1);
  }

  // ---------- Resumen (tabla dinámica) ----------
  function pivot(filas) {
    // Ubicación > Envase > Especie : suma cantidad y kilos
    const m = new Map();
    filas.forEach((f) => {
      const u = up(f.ubicacion), e = up(f.envase), s = up(f.especie);
      if (!m.has(u)) m.set(u, new Map());
      const me = m.get(u); if (!me.has(e)) me.set(e, new Map());
      const ms = me.get(e); const cur = ms.get(s) || { cantidad: 0, kilos: 0 };
      cur.cantidad += f.cantidad; cur.kilos += f.kilos; ms.set(s, cur);
    });
    const out = []; let total = 0, totalCant = 0;
    [...m.keys()].sort(natCmp).forEach((u) => {
      let sub = 0, subC = 0, firstU = true;
      [...m.get(u).keys()].sort(natCmp).forEach((e) => {
        let firstE = true;
        [...m.get(u).get(e).keys()].sort(natCmp).forEach((s) => {
          const v = m.get(u).get(e).get(s);
          out.push({ t: "d", u: firstU ? u : "", e: firstE ? e : "", s, cantidad: v.cantidad, kilos: v.kilos });
          sub += v.kilos; subC += v.cantidad; firstU = false; firstE = false;
        });
      });
      out.push({ t: "sub", u: "Total " + u, cantidad: subC, kilos: sub });
      total += sub; totalCant += subC;
    });
    out.push({ t: "tot", u: "Total general Aprox", cantidad: totalCant, kilos: total });
    return out;
  }
  function pintarPivot() {
    const d = store.get(K.draft, { filas: [] });
    if (!d.filas.length) { $("#pivot").innerHTML = `<div class="empty">Sin datos en el inventario actual.</div>`; return; }
    const p = pivot(d.filas);
    $("#pivot").innerHTML = `<div class="pv-wrap"><table class="pv"><thead><tr><th>UBICACIÓN</th><th>ENVASE</th><th>ESPECIE</th><th class="n">CANT.</th><th class="n">KILOS</th></tr></thead><tbody>${
      p.map((r) => r.t === "d"
        ? `<tr><td>${esc(r.u)}</td><td>${esc(r.e)}</td><td>${esc(r.s)}</td><td class="n">${fmt(r.cantidad, 1)}</td><td class="n">${fmt(r.kilos, 1)}</td></tr>`
        : `<tr class="${r.t}"><td colspan="3">${esc(r.u)}</td><td class="n">${fmt(r.cantidad, 1)}</td><td class="n">${fmt(r.kilos, 1)}</td></tr>`).join("")
    }</tbody></table></div>`;
  }

  // ---------- Excel ----------
  const ST = {
    head: { font: { bold: true, color: { rgb: "FFFFFF" }, name: "Calibri", sz: 11 }, fill: { fgColor: { rgb: "0B0D10" } }, alignment: { horizontal: "center", vertical: "center" },
      border: { bottom: { style: "medium", color: { rgb: "FF7A00" } } } },
    title: { font: { bold: true, sz: 14, color: { rgb: "0B0D10" } } },
    sub: { font: { bold: true, color: { rgb: "0B3D91" } }, fill: { fgColor: { rgb: "DCEBFF" } } },
    tot: { font: { bold: true, color: { rgb: "000000" } }, fill: { fgColor: { rgb: "FF7A00" } } },
    cell: { border: { bottom: { style: "thin", color: { rgb: "D9DEE4" } } } },
    meta: { font: { color: { rgb: "555555" }, sz: 10 } }
  };
  function setCell(ws, r, c, v, s, z, f) {
    const ref = XLSX.utils.encode_cell({ r, c });
    const cell = { v, t: typeof v === "number" ? "n" : "s" };
    if (v === null || v === undefined || v === "") { cell.t = "s"; cell.v = ""; }
    if (f) cell.f = f;
    if (z) cell.z = z;
    if (s) cell.s = s;
    ws[ref] = cell;
  }
  function hojaLista(filas, titulo) {
    // Igual a "Lista Inventario dd-mm-aaaa": fila 1 título, fila 2 encabezados A:G + I
    const ws = {};
    setCell(ws, 0, 0, titulo, ST.title);
    const H = ["ESPECIE", "VARIEDAD", "DESTINO", "CANTIDAD", "KILOS", "ENVASE", "UBICACIÓN", "", "Peso Prom Envase"];
    H.forEach((h, c) => h && setCell(ws, 1, c, h, ST.head));
    filas.forEach((f, i) => {
      const r = i + 2;
      setCell(ws, r, 0, f.especie, ST.cell); setCell(ws, r, 1, f.variedad, ST.cell); setCell(ws, r, 2, f.destino, ST.cell);
      setCell(ws, r, 3, f.cantidad, ST.cell, "#,##0.###", f.cantidadExpr || undefined);
      setCell(ws, r, 4, f.kilos, ST.cell, "#,##0.0");
      setCell(ws, r, 5, f.envase, ST.cell); setCell(ws, r, 6, f.ubicacion, ST.cell);
      setCell(ws, r, 8, f.peso, ST.cell, "0.0", `E${r + 1}/D${r + 1}`);
    });
    const last = filas.length + 2;
    setCell(ws, last, 2, "TOTAL", ST.tot);
    setCell(ws, last, 3, filas.reduce((a, f) => a + f.cantidad, 0), ST.tot, "#,##0.###", filas.length ? `SUM(D3:D${last})` : undefined);
    setCell(ws, last, 4, filas.reduce((a, f) => a + f.kilos, 0), ST.tot, "#,##0.0", filas.length ? `SUM(E3:E${last})` : undefined);
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: last, c: 8 } });
    ws["!cols"] = [{ wch: 26 }, { wch: 16 }, { wch: 16 }, { wch: 11 }, { wch: 12 }, { wch: 24 }, { wch: 16 }, { wch: 3 }, { wch: 16 }];
    ws["!autofilter"] = { ref: `A2:G${Math.max(2, last)}` };
    return ws;
  }
  function hojaResumen(filas, meta) {
    const ws = {}; const p = pivot(filas);
    setCell(ws, 0, 0, "RESUMEN INVENTARIO · " + meta, ST.title);
    setCell(ws, 2, 0, "Suma de KILOS", { font: { bold: true } });
    ["UBICACIÓN", "ENVASE", "ESPECIE", "CANTIDAD", "Total"].forEach((h, c) => setCell(ws, 3, c, h, ST.head));
    p.forEach((row, i) => {
      const r = i + 4; const st = row.t === "sub" ? ST.sub : row.t === "tot" ? ST.tot : ST.cell;
      setCell(ws, r, 0, row.u, st); setCell(ws, r, 1, row.e || "", st); setCell(ws, r, 2, row.s || "", st);
      setCell(ws, r, 3, row.cantidad, st, "#,##0.###"); setCell(ws, r, 4, row.kilos, st, "#,##0.0");
    });
    ws["!ref"] = XLSX.utils.encode_range({ s: { r: 0, c: 0 }, e: { r: p.length + 4, c: 4 } });
    ws["!cols"] = [{ wch: 22 }, { wch: 26 }, { wch: 26 }, { wch: 12 }, { wch: 14 }];
    return ws;
  }
  function hojaRegistro(inv) {
    const rows = [
      ["REGISTRO DEL INVENTARIO", ""],
      ["Fecha de proceso", isoToCL(inv.fechaProceso)],
      ["Operador", inv.operador], ["RUT", inv.rut],
      ["Inicio", new Date(inv.inicio).toLocaleString("es-CL")], ["Término", inv.fin ? new Date(inv.fin).toLocaleString("es-CL") : ""],
      ["Filas", inv.filas.length], ["Cantidad total", inv.filas.reduce((a, f) => a + f.cantidad, 0)],
      ["Kilos totales", Math.round(inv.filas.reduce((a, f) => a + f.kilos, 0) * 10) / 10], ["ID", inv.id], ["", ""],
      ["#", "HORA", "OPERADOR", "RUT", "ESPECIE", "VARIEDAD", "DESTINO", "CANTIDAD", "KILOS", "ENVASE", "UBICACIÓN"]
    ];
    inv.filas.forEach((f, i) => rows.push([i + 1, hora(new Date(f.creado)), f.operador, f.rut, f.especie, f.variedad, f.destino, f.cantidad, f.kilos, f.envase, f.ubicacion]));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    ws["A1"].s = ST.title;
    for (let c = 0; c < 11; c++) { const ref = XLSX.utils.encode_cell({ r: 11, c }); if (ws[ref]) ws[ref].s = ST.head; }
    for (let r = 1; r <= 9; r++) { const ref = XLSX.utils.encode_cell({ r, c: 0 }); if (ws[ref]) ws[ref].s = { font: { bold: true } }; }
    ws["!cols"] = [{ wch: 18 }, { wch: 22 }, { wch: 24 }, { wch: 13 }, { wch: 20 }, { wch: 14 }, { wch: 14 }, { wch: 10 }, { wch: 10 }, { wch: 22 }, { wch: 14 }];
    return ws;
  }
  function libroInventario(inv) {
    const wb = XLSX.utils.book_new();
    const f = isoToCL(inv.fechaProceso);
    XLSX.utils.book_append_sheet(wb, hojaLista(inv.filas, `LISTA INVENTARIO ${f} · ${inv.operador}`), `Lista Inventario ${f}`.slice(0, 31));
    XLSX.utils.book_append_sheet(wb, hojaResumen(inv.filas, f), "Resumen");
    XLSX.utils.book_append_sheet(wb, hojaRegistro(inv), "Registro");
    return wb;
  }
  function libroBase(base) {
    const wb = XLSX.utils.book_new();
    const rows = [["FECHA PROCESO", "HORA", "OPERADOR", "RUT", "ID INVENTARIO", "ESPECIE", "VARIEDAD", "DESTINO", "CANTIDAD", "KILOS", "ENVASE", "UBICACIÓN", "Peso Prom Envase"]];
    const todas = [];
    base.forEach((inv) => inv.filas.forEach((f) => {
      todas.push(f);
      rows.push([isoToCL(inv.fechaProceso), hora(new Date(f.creado)), f.operador, f.rut, inv.id, f.especie, f.variedad, f.destino, f.cantidad, f.kilos, f.envase, f.ubicacion, f.peso]);
    }));
    const ws = XLSX.utils.aoa_to_sheet(rows);
    for (let c = 0; c < rows[0].length; c++) ws[XLSX.utils.encode_cell({ r: 0, c })].s = ST.head;
    ws["!cols"] = [{ wch: 13 }, { wch: 7 }, { wch: 24 }, { wch: 13 }, { wch: 14 }, { wch: 24 }, { wch: 14 }, { wch: 15 }, { wch: 10 }, { wch: 11 }, { wch: 22 }, { wch: 14 }, { wch: 10 }];
    ws["!autofilter"] = { ref: `A1:M${rows.length}` };
    XLSX.utils.book_append_sheet(wb, ws, "Base Acumulada");
    XLSX.utils.book_append_sheet(wb, hojaResumen(todas, "BASE ACUMULADA"), "Resumen");
    return wb;
  }

  // Guardar / compartir: usa el puente nativo del APK si existe; si no, descarga en navegador.
  function entregar(wb, nombre, asunto, cuerpo) {
    const b64 = XLSX.write(wb, { bookType: "xlsx", type: "base64" });
    const mime = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
    if (window.AndroidBridge) {
      const r = window.AndroidBridge.guardarArchivo(b64, nombre, mime);
      return { nativo: true, ruta: r, compartir: () => window.AndroidBridge.compartir(nombre, mime, asunto, cuerpo) };
    }
    const bin = atob(b64); const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    const blob = new Blob([u8], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a"); a.href = url; a.download = nombre; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    // En Android (Chrome) se puede compartir el archivo por correo o WhatsApp con el menú nativo.
    let compartir = null;
    try {
      const file = new File([blob], nombre, { type: mime });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        compartir = () => navigator.share({ files: [file], title: asunto, text: cuerpo }).catch(() => {});
      }
    } catch (e) { compartir = null; }
    return { nativo: false, ruta: "Descargas/" + nombre, compartir };
  }
  function nombreArchivo(inv) {
    const d = new Date(inv.fin || Date.now());
    return `Inventario_${isoToCL(inv.fechaProceso)}_${pad(d.getHours())}${pad(d.getMinutes())}_${rutLimpio(inv.rut)}.xlsx`;
  }
  function cuerpoCorreo(inv) {
    const kg = inv.filas.reduce((a, f) => a + f.kilos, 0);
    return `Inventario del ${isoToCL(inv.fechaProceso)}\nOperador: ${inv.operador} (${inv.rut})\nFilas: ${inv.filas.length}\nKilos totales aprox.: ${fmt(kg, 1)}\n\nSe adjunta archivo Excel con Lista Inventario, Resumen y Registro.`;
  }
  async function exportarInventario(inv) {
    const nombre = nombreArchivo(inv);
    const r = entregar(libroInventario(inv), nombre, `Inventario ${isoToCL(inv.fechaProceso)} - ${inv.operador}`, cuerpoCorreo(inv));
    const acts = r.compartir ? [{ label: "✉ Enviar por correo / WhatsApp", v: "sh", cls: "orange" }, { label: "Cerrar", v: false }] : [{ label: "Cerrar", v: false, cls: "primary" }];
    const res = await modal("Archivo generado", `<b>${esc(nombre)}</b><br><span class="mono" style="font-size:12px">${esc(r.ruta || "")}</span>`, acts);
    if (res.v === "sh" && r.compartir) r.compartir();
  }

  // ---------- Terminar y guardar ----------
  async function terminar() {
    const d = store.get(K.draft);
    if (!d || !d.filas.length) { toast("No hay filas para guardar."); return; }
    const kg = d.filas.reduce((a, f) => a + f.kilos, 0);
    const ok = await confirmar("Terminar inventario",
      `Se cerrará el inventario con <b>${d.filas.length}</b> filas y <b>${fmt(kg, 1)} kg</b>.<br>Se guardará en la base del equipo y se generará el archivo Excel.`,
      "✔ Terminar y guardar", "orange");
    if (!ok) return;
    d.fin = new Date().toISOString();
    const base = store.get(K.base, []); base.push(d);
    if (!store.set(K.base, base)) return;
    const s = sesion();
    store.set(K.draft, nuevoBorrador(s || d));
    limpiarForm(false); pintarFilas();
    await exportarInventario(d);
  }

  // ---------- Historial ----------
  function pintarHist() {
    const base = store.get(K.base, []);
    const filas = base.reduce((a, b) => a + b.filas.length, 0);
    const kg = base.reduce((a, b) => a + b.filas.reduce((x, f) => x + f.kilos, 0), 0);
    $("#hb-inv").textContent = fmt(base.length); $("#hb-filas").textContent = fmt(filas); $("#hb-kg").textContent = fmt(kg, 0);
    $("#hist").innerHTML = base.length ? base.slice().reverse().map((inv) => {
      const k = inv.filas.reduce((a, f) => a + f.kilos, 0);
      return `<div class="r"><div><div class="r-a">Proceso ${isoToCL(inv.fechaProceso)}</div>
        <div class="r-b">${esc(inv.operador)} · ${esc(inv.rut)}<br>Cerrado ${new Date(inv.fin).toLocaleString("es-CL")}</div></div>
        <div class="r-n"><b>${fmt(k, 1)} kg</b><small>${inv.filas.length} filas</small></div>
        <div class="r-act"><button class="btn blue tiny" data-exp="${inv.id}">⇪ Exportar / Enviar</button>
        <button class="btn danger tiny" data-hdel="${inv.id}">Eliminar</button></div></div>`;
    }).join("") : `<div class="empty">Aún no hay inventarios cerrados.</div>`;
  }
  async function pedirPin(motivo) {
    const r = await modal("PIN de administración", `${esc(motivo)}<input type="password" inputmode="numeric" maxlength="8" placeholder="PIN">`, [{ label: "Continuar", v: true, cls: "primary" }, { label: "Cancelar", v: false }]);
    if (!r.v) return false;
    if (r.input !== cfg().pin) { toast("PIN incorrecto"); return false; }
    return true;
  }

  // ---------- Admin: tabla de habilitados ----------
  function parsearFecha(v) {
    if (v == null || v === "") return "";
    if (v instanceof Date && !isNaN(v)) return hoyISO(v);
    if (typeof v === "number") { const d = XLSX.SSF.parse_date_code(v); return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : ""; }
    const s = String(v).trim(); let m;
    if ((m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/))) return `${m[3].length === 2 ? "20" + m[3] : m[3]}-${pad(m[2])}-${pad(m[1])}`;
    return "";
  }
  function leerTabla(file) {
    const fecha = $("#a-fecha").value;
    if (!fecha) { setMsg($("#a-msg"), "Seleccione la fecha de proceso."); return; }
    const rd = new FileReader();
    rd.onload = (e) => {
      try {
        const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array", cellDates: true });
        let personas = [], errores = 0;
        for (const name of wb.SheetNames) {
          const aoa = XLSX.utils.sheet_to_json(wb.Sheets[name], { header: 1, raw: true, defval: "" });
          const hi = aoa.findIndex((row) => row.some((c) => norm(c) === "RUT"));
          if (hi < 0) continue;
          const H = aoa[hi].map(norm);
          const iR = H.indexOf("RUT"), iN = H.findIndex((h) => h.startsWith("NOMBRE")), iF = H.findIndex((h) => h.startsWith("FECHA"));
          const iA = H.findIndex((h) => h.startsWith("APELLIDO"));
          if (iN < 0) continue;
          aoa.slice(hi + 1).forEach((row) => {
            const rut = rutLimpio(row[iR]); if (!rut) return;
            if (!rutValido(rut)) { errores++; return; }
            const nombre = up([row[iN], iA >= 0 ? row[iA] : ""].join(" "));
            personas.push({ rut, nombre, fecha: iF >= 0 ? parsearFecha(row[iF]) : "" });
          });
          if (personas.length) break;
        }
        if (!personas.length) { setMsg($("#a-msg"), "No se encontraron columnas RUT y NOMBRE con datos válidos."); return; }
        const uniq = new Map(); personas.forEach((p) => uniq.set(p.rut + "|" + p.fecha, p));
        personas = [...uniq.values()];
        const n = new Date();
        store.set(K.hab, { fechaProceso: fecha, cargada: hoyISO(n), horaCarga: hora(n), archivo: file.name, personas });
        let aviso = "";
        if (fecha <= hoyISO(n)) aviso = " (Atención: la tabla debería cargarse el día anterior al proceso.)";
        setMsg($("#a-msg"), `✔ ${personas.length} habilitados cargados${errores ? `, ${errores} RUT inválidos omitidos` : ""}.${aviso}`, "ok");
        pintarAdmin();
      } catch (err) { setMsg($("#a-msg"), "No se pudo leer el archivo: " + err.message); }
    };
    rd.readAsArrayBuffer(file);
  }
  function pintarAdmin() {
    const h = store.get(K.hab, null);
    const man = new Date(); man.setDate(man.getDate() + 1);
    if (!$("#a-fecha").value) $("#a-fecha").value = hoyISO(man);
    $("#a-info").innerHTML = infoTabla();
    $("#a-list").innerHTML = h && h.personas ? h.personas.map((p) => `<div><span>${rutFmt(p.rut)}</span><span>${esc(p.nombre)}${p.fecha ? ` · ${isoToCL(p.fecha)}` : ""}</span></div>`).join("") : "";
    $("#a-strict").checked = cfg().strict;
  }
  function plantilla() {
    const man = new Date(); man.setDate(man.getDate() + 1);
    const ws = XLSX.utils.aoa_to_sheet([["RUT", "NOMBRE", "FECHA"], ["11.111.111-1", "NOMBRE APELLIDO", isoToCL(hoyISO(man))]]);
    ["A1", "B1", "C1"].forEach((r) => (ws[r].s = ST.head)); ws["!cols"] = [{ wch: 14 }, { wch: 32 }, { wch: 12 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, "Habilitados");
    const r = entregar(wb, "Plantilla_Habilitados.xlsx", "Plantilla habilitados inventario", "Complete RUT, NOMBRE y FECHA de proceso.");
    toast("Plantilla guardada en " + (r.ruta || "Descargas"), 3500);
  }

  // ---------- Panel de stock ----------
  // Stock = suma de kilos del ÚLTIMO conteo de cada ubicación (el inventario cerrado más reciente que la contó).
  // Umbrales ajustables: días sin conteo y variación entre dos conteos consecutivos de una misma ubicación.
  const PN_UMBRAL = { diasAviso: 7, diasCritico: 14, varAviso: 0.3, varCritico: 0.5 };
  const PN_ICONO = { critical: "✖", warning: "▲", good: "✔", info: "ℹ" };
  const PN_ETIQ = { critical: "CRÍTICO", warning: "AVISO", good: "OK", info: "INFO" };
  const PN_RANGO = { critical: 3, warning: 2, info: 1, good: 0 };
  let tipEl = null;

  function diasEntre(desde, hasta) {
    if (!desde || !hasta) return null;
    const [y1, m1, d1] = String(desde).slice(0, 10).split("-").map(Number);
    const [y2, m2, d2] = String(hasta).slice(0, 10).split("-").map(Number);
    return Math.round((Date.UTC(y2, m2 - 1, d2) - Date.UTC(y1, m1 - 1, d1)) / 86400000);
  }
  function peorEstado(lista) {
    return lista.reduce((p, a) => (!p || PN_RANGO[a.s] > PN_RANGO[p] ? a.s : p), null);
  }

  function panelDatos() {
    const base = store.get(K.base, []).slice()
      .sort((a, b) => String(a.fechaProceso).localeCompare(String(b.fechaProceso)) || String(a.fin).localeCompare(String(b.fin)));
    // Por ubicación: lista de conteos en orden cronológico
    const porUbic = new Map();
    base.forEach((inv) => {
      const cortes = new Map();
      inv.filas.forEach((f) => {
        const u = up(f.ubicacion); if (!u) return;
        if (!cortes.has(u)) cortes.set(u, { kg: 0, cant: 0, filas: 0, esp: new Map() });
        const c = cortes.get(u), e = up(f.especie);
        c.kg += f.kilos; c.cant += f.cantidad; c.filas++;
        c.esp.set(e, (c.esp.get(e) || 0) + f.kilos);
      });
      cortes.forEach((c, u) => {
        if (!porUbic.has(u)) porUbic.set(u, []);
        porUbic.get(u).push(Object.assign({ fecha: inv.fechaProceso, operador: inv.operador }, c));
      });
    });

    const hoy = hoyISO();
    const resumen = [...porUbic.entries()].map(([u, h]) => {
      const ult = h[h.length - 1], ant = h.length > 1 ? h[h.length - 2] : null;
      const dias = diasEntre(ult.fecha, hoy);
      const variacion = ant && ant.kg > 0 ? (ult.kg - ant.kg) / ant.kg : null;
      const alertas = [];
      if (dias !== null && dias >= PN_UMBRAL.diasCritico) alertas.push({ s: "critical", t: `${u}: sin conteo hace ${dias} días` });
      else if (dias !== null && dias >= PN_UMBRAL.diasAviso) alertas.push({ s: "warning", t: `${u}: sin conteo hace ${dias} días` });
      if (variacion !== null) {
        const v = Math.abs(variacion);
        const s = v >= PN_UMBRAL.varCritico ? "critical" : v >= PN_UMBRAL.varAviso ? "warning" : null;
        if (s) alertas.push({ s, t: `${u}: ${variacion < 0 ? "bajó" : "subió"} ${fmt(v * 100, 0)} % respecto del conteo anterior` });
      }
      return { u, kg: ult.kg, fecha: ult.fecha, dias, variacion, esp: ult.esp, alertas, peor: peorEstado(alertas) };
    }).sort((a, b) => b.kg - a.kg);

    const especies = new Map();
    resumen.forEach((r) => r.esp.forEach((kg, e) => especies.set(e, (especies.get(e) || 0) + kg)));
    const totalKg = resumen.reduce((a, r) => a + r.kg, 0);
    const evol = base.slice(-8).map((inv) => ({
      fecha: inv.fechaProceso, operador: inv.operador, filas: inv.filas.length,
      kg: inv.filas.reduce((a, f) => a + f.kilos, 0)
    }));

    const alertas = resumen.flatMap((r) => r.alertas);
    const enCurso = store.get(K.draft, { filas: [] }).filas.length;
    if (enCurso) alertas.push({ s: "info", t: `Inventario en curso: ${enCurso} ${enCurso === 1 ? "fila" : "filas"} sin cerrar. No se incluyen en este panel.` });
    if (!alertas.some((a) => a.s === "critical" || a.s === "warning")) alertas.unshift({ s: "good", t: "Sin alertas: todas las ubicaciones tienen conteo reciente y sin variaciones fuertes." });
    alertas.sort((a, b) => PN_RANGO[b.s] - PN_RANGO[a.s]);

    return {
      base, resumen, totalKg, evol, alertas,
      especies: [...especies.entries()].sort((a, b) => b[1] - a[1]),
      totalUb: Math.max(catalogo("ubicacion").length, resumen.length)
    };
  }

  function tipMostrar(el) {
    if (!tipEl) { tipEl = document.createElement("div"); tipEl.className = "pn-tip hidden"; document.body.appendChild(tipEl); }
    tipEl.textContent = el.dataset.tip || "";
    tipEl.classList.remove("hidden");
    const r = el.getBoundingClientRect(), w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    const x = Math.max(8, Math.min(r.left + r.width / 2 - w / 2, window.innerWidth - w - 8));
    let y = r.top - h - 8; if (y < 8) y = r.bottom + 8;
    tipEl.style.left = x + "px"; tipEl.style.top = y + "px";
  }
  function tipOcultar() { if (tipEl) tipEl.classList.add("hidden"); }

  function pintarPanel() {
    const d = panelDatos();
    const cuerpo = $("#pn-body");
    tipOcultar();
    if (!d.base.length) {
      cuerpo.innerHTML = `<div class="card"><div class="card-h"><span class="dot b"></span>PANEL DE STOCK</div>
        <div class="empty">Aún no hay inventarios cerrados. Termine un inventario en <b>Registro</b> y el stock aparecerá aquí.</div></div>`;
      return;
    }
    const pct = (v, max) => (max > 0 ? Math.min(100, (v / max) * 100) : 0);
    const maxUb = Math.max(0, ...d.resumen.map((r) => r.kg));
    const maxEsp = Math.max(0, ...d.especies.map(([, kg]) => kg));
    const maxEvol = Math.max(0, ...d.evol.map((x) => x.kg));
    const ultimo = isoToCL(d.base[d.base.length - 1].fechaProceso).slice(0, 5);

    const alertasHTML = d.alertas.map((a) =>
      `<li class="pn-al ${a.s}"><span class="ic" aria-hidden="true">${PN_ICONO[a.s]}</span><span class="lb">${PN_ETIQ[a.s]}</span><span>${esc(a.t)}</span></li>`).join("");

    const tarjetas = d.resumen.map((r) => {
      const varTxt = r.variacion === null ? "" : ` · ${r.variacion < 0 ? "▼" : "▲"} ${fmt(Math.abs(r.variacion) * 100, 0)} %`;
      const sello = r.peor ? `<div class="pn-ub-s ${r.peor}"><span aria-hidden="true">${PN_ICONO[r.peor]}</span>${PN_ETIQ[r.peor]}</div>` : "";
      return `<div class="pn-ub ${r.peor || ""}">
        <div class="pn-ub-h">${esc(r.u)}</div>
        <div class="pn-ub-v">${fmt(r.kg, 0)} <small>kg</small></div>
        <div class="pn-meter"><i style="width:${pct(r.kg, maxUb).toFixed(1)}%"></i></div>
        <div class="pn-ub-f">Conteo ${esc(isoToCL(r.fecha))}${varTxt}</div>
        ${sello}
      </div>`;
    }).join("");

    const barras = d.especies.map(([e, kg]) => `<div class="pn-bar" tabindex="0" data-tip="${esc(e)}\n${fmt(kg, 1)} kg · ${fmt(pct(kg, d.totalKg), 1)} % del total">
        <span class="pn-bar-l">${esc(e)}</span>
        <span class="pn-bar-t"><i style="width:${pct(kg, maxEsp).toFixed(1)}%"></i></span>
        <span class="pn-bar-v">${fmt(kg, 0)}</span>
      </div>`).join("");

    const columnas = d.evol.map((x) => {
      const alto = Math.max(2, Math.round((pct(x.kg, maxEvol) / 100) * 130));
      const t = x.kg / 1000;
      const tn = t >= 100 ? fmt(t, 0) : t.toLocaleString("es-CL", { minimumFractionDigits: 1, maximumFractionDigits: 1 });
      const filasTxt = `${x.filas} ${x.filas === 1 ? "fila" : "filas"}`;
      return `<div class="pn-col" tabindex="0" data-tip="${esc(isoToCL(x.fecha))}\n${fmt(x.kg, 1)} kg · ${filasTxt}\n${esc(x.operador)}">
        <span class="pn-col-v">${tn}</span>
        <i class="pn-col-b" style="height:${alto}px"></i>
        <span class="pn-col-l">${esc(isoToCL(x.fecha).slice(0, 5))}</span>
      </div>`;
    }).join("");

    cuerpo.innerHTML = `
      <div class="card">
        <div class="card-h"><span class="dot o"></span>STOCK AL ÚLTIMO CONTEO</div>
        <div class="pn-big">${fmt(d.totalKg, 0)}<small>kg</small></div>
        <p class="note">Suma del último conteo de cada ubicación.</p>
        <div class="statbar">
          <div class="stat pn-stat"><span class="mono">${d.resumen.length} / ${d.totalUb}</span><small>ubicaciones</small></div>
          <div class="stat pn-stat"><span class="mono">${d.base.length}</span><small>inventarios</small></div>
          <div class="stat pn-stat"><span class="mono">${esc(ultimo)}</span><small>último cierre</small></div>
        </div>
      </div>
      <div class="card"><div class="card-h"><span class="dot b"></span>ALERTAS</div><ul class="pn-alerts">${alertasHTML}</ul></div>
      <div class="card"><div class="card-h"><span class="dot b"></span>POR UBICACIÓN · ÚLTIMO CONTEO</div><div class="pn-grid">${tarjetas}</div></div>
      <div class="card"><div class="card-h"><span class="dot o"></span>KILOS POR ESPECIE</div><div class="pn-bars">${barras}</div></div>
      <div class="card"><div class="card-h"><span class="dot b"></span>ÚLTIMOS 8 INVENTARIOS · KILOS (t)</div><div class="pn-cols">${columnas}</div></div>
      <div class="pn-spacer"></div>`;
  }

  // ---------- Navegación ----------
  function tab(id) {
    $$(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === id));
    $$(".tab").forEach((t) => t.classList.toggle("hidden", t.id !== id));
    if (id === "t-res") pintarPivot();
    if (id === "t-hist") pintarHist();
    if (id === "t-pan") pintarPanel();
    tipOcultar();
    window.scrollTo(0, 0);
  }

  // ---------- Eventos ----------
  function init() {
    pintarDatalists();
    $("#l-tabla").innerHTML = infoTabla();
    $("#l-rut").addEventListener("blur", (e) => { if (rutLimpio(e.target.value).length > 1) e.target.value = rutFmt(e.target.value); });
    $("#l-go").onclick = login;
    $("#l-rut").addEventListener("keydown", (e) => { if (e.key === "Enter") login(); });
    $("#l-admin").onclick = async () => { if (await pedirPin("Ingrese el PIN para administrar la tabla de habilitados.")) { pintarAdmin(); show("#v-admin"); } };
    $("#a-back").onclick = () => { $("#l-tabla").innerHTML = infoTabla(); show(sesion() ? "#v-main" : "#v-login"); };
    $("#a-file").onchange = (e) => { const f = e.target.files[0]; if (f) leerTabla(f); e.target.value = ""; };
    $("#a-plantilla").onclick = plantilla;
    $("#a-clear").onclick = async () => { if (await confirmar("Eliminar tabla", "¿Eliminar la tabla de habilitados vigente?", "Eliminar", "danger")) { store.del(K.hab); pintarAdmin(); } };
    $("#a-pin-save").onclick = () => { const p = $("#a-pin").value.trim(); if (!/^\d{4,8}$/.test(p)) { toast("El PIN debe tener 4 a 8 dígitos"); return; } store.set(K.cfg, Object.assign(cfg(), { pin: p })); $("#a-pin").value = ""; toast("PIN actualizado"); };
    $("#a-strict").onchange = (e) => store.set(K.cfg, Object.assign(cfg(), { strict: e.target.checked }));

    $("#h-out").onclick = async () => { if (await confirmar("Salir", "Las filas no terminadas quedan guardadas en el equipo.", "Salir")) { store.del(K.ses); $("#l-tabla").innerHTML = infoTabla(); $("#l-rut").value = ""; show("#v-login"); } };
    $$(".tabs button").forEach((b) => (b.onclick = () => tab(b.dataset.tab)));

    ["envase", "especie"].forEach((c) => F(c).addEventListener("change", sugerirPeso));
    F("envase").addEventListener("input", () => { if (catalogo("envase").some((v) => norm(v) === norm(F("envase").value))) sugerirPeso(); });
    F("cantidad").addEventListener("input", recalcular);
    F("peso").addEventListener("input", () => { kilosManual = false; recalcular(); });
    F("kilos").addEventListener("input", () => { kilosManual = F("kilos").value !== ""; const c = evalCantidad(F("cantidad").value); const k = num(F("kilos").value); if (kilosManual && c.ok && c.value > 0 && k > 0) F("peso").value = String(Math.round((k / c.value) * 100) / 100); recalcular(); });
    [...CAMPOS].forEach((c) => F(c).addEventListener("blur", () => (F(c).value = up(F(c).value))));
    $("#f-add").onclick = agregar;
    $("#f-cancel").onclick = () => { limpiarForm(false); pintarFilas(); };
    const pintaKeep = () => ($("#f-keep-v").textContent = mantener ? "SÍ" : "NO");
    $("#f-keep").onclick = () => { mantener = !mantener; store.set(K.keep, mantener); pintaKeep(); }; pintaKeep();
    $("#q").addEventListener("input", pintarFilas);
    $("#rows").addEventListener("click", (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.edit) editar(b.dataset.edit); if (b.dataset.del) borrar(b.dataset.del); });
    $("#b-finish").onclick = terminar;

    // Panel: botón "＋ Registrar" y tooltips (con mouse al pasar; con toque al pulsar; con teclado al enfocar)
    $("#pn-fab").onclick = () => tab("t-reg");
    const panel = $("#t-pan");
    panel.addEventListener("pointerover", (e) => { const el = e.target.closest("[data-tip]"); if (el && e.pointerType !== "touch") tipMostrar(el); });
    panel.addEventListener("pointerout", (e) => { const el = e.target.closest("[data-tip]"); if (el && !el.contains(e.relatedTarget)) tipOcultar(); });
    panel.addEventListener("click", (e) => { const el = e.target.closest("[data-tip]"); if (el) tipMostrar(el); });
    panel.addEventListener("focusin", (e) => { const el = e.target.closest("[data-tip]"); if (el) tipMostrar(el); });
    panel.addEventListener("focusout", tipOcultar);
    document.addEventListener("pointerdown", (e) => { if (!(e.target.closest && e.target.closest("[data-tip]"))) tipOcultar(); });
    window.addEventListener("scroll", tipOcultar, { passive: true });

    $("#hb-export").onclick = () => {
      const base = store.get(K.base, []); if (!base.length) { toast("La base está vacía."); return; }
      const n = `Base_Acumulada_Inventario_${isoToCL(hoyISO())}.xlsx`;
      const r = entregar(libroBase(base), n, "Base acumulada de inventarios", `Base acumulada: ${base.length} inventarios.`);
      if (r.compartir) modal("Base exportada", `<b>${esc(n)}</b><br><span class="mono" style="font-size:12px">${esc(r.ruta)}</span>`, [{ label: "✉ Enviar", v: 1, cls: "orange" }, { label: "Cerrar", v: 0 }]).then((x) => x.v && r.compartir());
      else toast("Base exportada");
    };
    $("#hist").addEventListener("click", async (e) => {
      const b = e.target.closest("button"); if (!b) return;
      const base = store.get(K.base, []);
      if (b.dataset.exp) { const inv = base.find((x) => x.id === b.dataset.exp); if (inv) exportarInventario(inv); }
      if (b.dataset.hdel && (await pedirPin("Eliminar un inventario de la base requiere PIN."))) {
        store.set(K.base, base.filter((x) => x.id !== b.dataset.hdel)); pintarHist(); toast("Inventario eliminado");
      }
    });
    document.addEventListener("backbutton", () => {});
    if (sesion()) entrar(); else show("#v-login");
  }

  // Botón atrás de Android
  window.onAndroidBack = function () {
    if (!$("#modal").classList.contains("hidden")) { $("#modal").classList.add("hidden"); return true; }
    if (!$("#v-admin").classList.contains("hidden")) { $("#a-back").click(); return true; }
    if (!$("#v-main").classList.contains("hidden") && $("#t-reg").classList.contains("hidden")) { tab("t-reg"); return true; }
    return false;
  };

  // Exponer utilidades para pruebas
  window.__inv = { rutValido, rutFmt, evalCantidad, pivot, pesoSugerido, panelDatos };
  document.addEventListener("DOMContentLoaded", init);
})();
