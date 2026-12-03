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

  function agregar() {
    const f = leerForm();
    if (typeof f === "string") { setMsg($("#f-msg"), f); return; }
    const s = sesion(); if (!s) { entrar(); return; }
    const d = store.get(K.draft);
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

  // ---------- Navegación ----------
  function tab(id) {
    $$(".tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === id));
    $$(".tab").forEach((t) => t.classList.toggle("hidden", t.id !== id));
    if (id === "t-res") pintarPivot();
    if (id === "t-hist") pintarHist();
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
  window.__inv = { rutValido, rutFmt, evalCantidad, pivot, pesoSugerido };
  document.addEventListener("DOMContentLoaded", init);
})();
