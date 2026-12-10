/* ==========================================================================
   Corpus 2026 .CMK Engine
   Parses [VARIJABLE], [FORMULE], [JOINT], [POCKET*], [GRUPA*], [RASTER*],
   [DRILL*], [PILA*], [POTROSNI*]
   Evaluates Corpus IF(cond; true; false), ROUND, ABS, MIN, MAX, obj1.*, pmaxx/y
   Exports CRLF .CMK and R12 .DXF
   ========================================================================== */

const CmkEngine = (() => {
  function splitTopLevel(str, delim = ";") {
    const parts = [];
    let depth = 0;
    let cur = "";
    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === delim && depth === 0) {
        parts.push(cur.trim());
        cur = "";
      } else {
        cur += ch;
      }
    }
    if (cur.trim() !== "" || parts.length > 0) parts.push(cur.trim());
    return parts;
  }

  function evalCondition(condStr, env) {
    const ops = ["<=", ">=", "<>", "!=", "=", "<", ">"];
    for (const op of ops) {
      let depth = 0;
      for (let i = 0; i <= condStr.length - op.length; i++) {
        const ch = condStr[i];
        if (ch === "(") depth++;
        else if (ch === ")") depth--;
        if (depth === 0 && condStr.slice(i, i + op.length) === op) {
          const left = evalExpr(condStr.slice(0, i), env);
          const right = evalExpr(condStr.slice(i + op.length), env);
          switch (op) {
            case "<=": return left <= right + 1e-9;
            case ">=": return left >= right - 1e-9;
            case "<>":
            case "!=": return Math.abs(left - right) > 1e-9;
            case "=":  return Math.abs(left - right) <= 1e-9;
            case "<":  return left < right - 1e-9;
            case ">":  return left > right + 1e-9;
          }
        }
      }
    }
    return evalExpr(condStr, env) !== 0;
  }

  function resolveFunctions(expr, env) {
    let s = expr;
    const fnRe = /\b(IF|ROUND|ABS|MIN|MAX|FLOOR|CEIL)\s*\(/i;
    let guard = 0;
    while (guard++ < 48) {
      const m = fnRe.exec(s);
      if (!m) break;
      const fnName = m[1].toUpperCase();
      const openIdx = m.index + m[0].length - 1;
      let depth = 0;
      let closeIdx = -1;
      for (let i = openIdx; i < s.length; i++) {
        if (s[i] === "(") depth++;
        else if (s[i] === ")") {
          depth--;
          if (depth === 0) {
            closeIdx = i;
            break;
          }
        }
      }
      if (closeIdx === -1) break;
      const inner = s.slice(openIdx + 1, closeIdx);
      const args = splitTopLevel(inner, ";");
      let result = 0;
      if (fnName === "IF" && args.length >= 3) {
        result = evalCondition(args[0], env) ? evalExpr(args[1], env) : evalExpr(args[2], env);
      } else if (fnName === "ROUND" && args.length >= 1) {
        result = Math.round(evalExpr(args[0], env));
      } else if (fnName === "ABS" && args.length >= 1) {
        result = Math.abs(evalExpr(args[0], env));
      } else if (fnName === "FLOOR" && args.length >= 1) {
        result = Math.floor(evalExpr(args[0], env));
      } else if (fnName === "CEIL" && args.length >= 1) {
        result = Math.ceil(evalExpr(args[0], env));
      } else if (fnName === "MIN" && args.length >= 2) {
        result = Math.min(...args.map(a => evalExpr(a, env)));
      } else if (fnName === "MAX" && args.length >= 2) {
        result = Math.max(...args.map(a => evalExpr(a, env)));
      }
      s = s.slice(0, m.index) + "(" + String(result) + ")" + s.slice(closeIdx + 1);
    }
    return s;
  }

  function evalExpr(raw, env) {
    if (raw === undefined || raw === null) return 0;
    const str = String(raw).trim();
    if (str === "") return 0;
    if (!isNaN(Number(str.replace(",", "."))) && /^[+-]?\d+([.,]\d+)?$/.test(str)) {
      return parseFloat(str.replace(",", "."));
    }

    let s = resolveFunctions(str, env);

    const keys = Object.keys(env).sort((a, b) => b.length - a.length);
    for (const k of keys) {
      const esc = k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(`(?<![A-Za-z0-9_.])${esc}(?![A-Za-z0-9_.])`, "gi");
      s = s.replace(re, `(${Number(env[k]) || 0})`);
    }

    s = s.replace(/,/g, ".").replace(/\s+/g, "");
    if (!/^[0-9eE.+\-*/()]+$/.test(s)) return 0;

    let pos = 0;
    function parseAdd() {
      let val = parseMul();
      while (pos < s.length && (s[pos] === "+" || s[pos] === "-")) {
        const op = s[pos++];
        const r = parseMul();
        val = op === "+" ? val + r : val - r;
      }
      return val;
    }
    function parseMul() {
      let val = parseUnary();
      while (pos < s.length && (s[pos] === "*" || s[pos] === "/")) {
        const op = s[pos++];
        const r = parseUnary();
        val = op === "*" ? val * r : (Math.abs(r) < 1e-12 ? 0 : val / r);
      }
      return val;
    }
    function parseUnary() {
      if (s[pos] === "+") { pos++; return parseUnary(); }
      if (s[pos] === "-") { pos++; return -parseUnary(); }
      if (s[pos] === "(") {
        pos++;
        const v = parseAdd();
        if (s[pos] === ")") pos++;
        return v;
      }
      const start = pos;
      while (pos < s.length && /[0-9.]/.test(s[pos])) pos++;
      if (pos === start) return 0;
      const num = parseFloat(s.slice(start, pos));
      return isNaN(num) ? 0 : num;
    }

    const out = parseAdd();
    return Number.isFinite(out) ? Math.round(out * 10000) / 10000 : 0;
  }

  function parseCmk(text) {
    const normalized = String(text || "").replace(/\r\n/g, "\n").replace(/\r/g, "\n");
    const lines = normalized.split("\n");
    const vars = [];
    const formulas = [];
    const sections = [];

    let currentSection = null;
    lines.forEach((line, idx) => {
      const trimmed = line.trim();
      const secMatch = trimmed.match(/^\[([^\]]+)\]$/);
      if (secMatch) {
        currentSection = { name: secMatch[1].trim(), entries: {}, lineIdx: idx };
        sections.push(currentSection);
        return;
      }
      if (!currentSection || trimmed === "" || trimmed.startsWith(";") || trimmed.startsWith("//") || trimmed.startsWith("#")) {
        return;
      }
      const eqIdx = line.indexOf("=");
      if (eqIdx === -1) return;
      const rawKey = line.slice(0, eqIdx).trim();
      const rawVal = line.slice(eqIdx + 1).trim();
      const secUpper = currentSection.name.toUpperCase();

      if (secUpper === "VARIJABLE") {
        if (rawKey.startsWith("_@")) {
          vars.push({
            lineIdx: idx,
            isHeader: true,
            label: rawKey.slice(2).replace(/^=+|=+$/g, "").trim(),
          });
        } else {
          const cleanName = rawKey.startsWith("_") ? rawKey.slice(1) : rawKey;
          vars.push({
            lineIdx: idx,
            isHeader: false,
            rawKey,
            name: cleanName,
            value: rawVal,
          });
        }
      } else if (secUpper === "FORMULE") {
        formulas.push({ lineIdx: idx, name: rawKey, expr: rawVal });
      } else {
        currentSection.entries[rawKey.toUpperCase()] = rawVal;
      }
    });

    return { lines, vars, formulas, sections };
  }

  function serializeCmk(doc) {
    const out = [...doc.lines];
    for (const v of doc.vars) {
      if (!v.isHeader && v.lineIdx >= 0 && v.lineIdx < out.length) {
        out[v.lineIdx] = `${v.rawKey}=${v.value}`;
      }
    }
    return out.join("\r\n");
  }

  function buildEnv(doc, board) {
    const bw = Number(board.w) || 396;
    const bh = Number(board.h) || 470;
    const bt = Number(board.t) || 18;
    const env = {
      "obj1.visina": bw,
      "obj1.sirina": bh,
      "obj1.debljina": bt,
      "obj1.v": bw,
      "obj1.s": bh,
      "obj1.d": bt,
      "obj1.autost": 0,
      "obj2.visina": bw,
      "obj2.sirina": bh,
      "obj2.debljina": bt,
      "obj2.autost": 1,
      "pminx": 0,
      "pminy": 0,
      "pmaxx": bw,
      "pmaxy": bh,
      "DX": bw,
      "DY": bh,
      "DZ": bt,
    };
    for (const v of doc.vars) {
      if (!v.isHeader) {
        const num = parseFloat(String(v.value).replace(",", "."));
        env[v.name] = isNaN(num) ? 0 : num;
      }
    }
    const evaluatedFormulas = [];
    for (const f of doc.formulas) {
      const val = evalExpr(f.expr, env);
      env[f.name] = val;
      evaluatedFormulas.push({ name: f.name, expr: f.expr, val });
    }
    return { env, evaluatedFormulas };
  }

  function extractOperations(doc, board) {
    const { env, evaluatedFormulas } = buildEnv(doc, board);
    const ops = [];
    const hardware = [];
    const hasJoint = doc.sections.some(s => s.name.toUpperCase() === "JOINT");

    for (const sec of doc.sections) {
      const up = sec.name.toUpperCase();
      const e = sec.entries;

      if (up.startsWith("POCKET")) {
        const gb = e.GB !== undefined ? evalExpr(e.GB, env) : 1;
        if (gb <= 0) continue;
        ops.push({
          type: "POCKET",
          section: sec.name,
          target: Math.round(evalExpr(e.J || "0", env)),
          name: e.GN || sec.name,
          x: evalExpr(e.GX, env),
          y: evalExpr(e.GY, env),
          w: evalExpr(e.GW, env),
          h: evalExpr(e.GH, env),
          d: evalExpr(e.GD, env),
          r: evalExpr(e.GCR, env),
          angle: evalExpr(e.GK, env),
          side: Math.round(evalExpr(e.GS, env)),
          cut: Math.round(evalExpr(e.CUT, env)),
          tool: e.PMT ? evalExpr(e.PMT, env) : 1,
          feed: e.GFE ? evalExpr(e.GFE, env) : 2000,
        });
      } else if (up.startsWith("GRUPA")) {
        // Official Corpus [GRUPA1] multi-hole drill group (RXn, RYn, RFn, RDn relative to GX, GY)
        const count = Math.max(0, Math.round(evalExpr(e.GB || "0", env)));
        const gx = evalExpr(e.GX || "0", env);
        const gy = evalExpr(e.GY || "0", env);
        const gk = (evalExpr(e.GK || "0", env) * Math.PI) / 180;
        const side = Math.round(evalExpr(e.GS || "0", env));
        const target = Math.round(evalExpr(e.J || "0", env));
        const tool = e.GP !== undefined ? Math.round(evalExpr(e.GP, env)) : 0;
        const cosK = Math.cos(gk), sinK = Math.sin(gk);
        for (let i = 1; i <= count; i++) {
          const rx = evalExpr(e[`RX${i}`] || "0", env);
          const ry = evalExpr(e[`RY${i}`] || "0", env);
          const rf = evalExpr(e[`RF${i}`] || "8", env);
          const rd = evalExpr(e[`RD${i}`] || "12", env);
          const wx = gx + rx * cosK - ry * sinK;
          const wy = gy + rx * sinK + ry * cosK;
          ops.push({
            type: "DRILL",
            section: sec.name,
            target,
            name: `${e.GN || sec.name} #${i}`,
            x: wx,
            y: wy,
            d: rd,
            dia: rf,
            side,
            tool,
          });
        }
      } else if (up.startsWith("DRILL") || up.startsWith("RUPA") || up.startsWith("BORE")) {
        const gb = e.GB !== undefined ? evalExpr(e.GB, env) : 1;
        if (gb <= 0) continue;
        ops.push({
          type: "DRILL",
          section: sec.name,
          target: Math.round(evalExpr(e.J || "0", env)),
          name: e.GN || sec.name,
          x: evalExpr(e.GX || e.X, env),
          y: evalExpr(e.GY || e.Y, env),
          d: evalExpr(e.GD || e.D || e.DEPTH || "12", env),
          dia: evalExpr(e.DIA || e.GF || e.GR || e.PR || "8", env),
          side: Math.round(evalExpr(e.GS || "0", env)),
        });
      } else if (up.startsWith("RASTER")) {
        const x0 = evalExpr(e.GX || e.X || "0", env);
        const y0 = evalExpr(e.GY || e.Y || "0", env);
        const dia = evalExpr(e.GF || e.DIA || e.PR || "8", env);
        const depth = evalExpr(e.GD || e.D || "12", env);
        const count = Math.max(0, Math.round(evalExpr(e.GB || e.COUNT || "1", env)));
        const angle = (evalExpr(e.GK || "0", env) * Math.PI) / 180;
        const gr = evalExpr(e.GR || "0", env);
        const stepX = e.GKX !== undefined ? evalExpr(e.GKX, env) : gr * Math.sin(angle);
        const stepY = e.GKY !== undefined ? evalExpr(e.GKY, env) : gr * Math.cos(angle);
        const side = Math.round(evalExpr(e.GS || "0", env));
        const target = Math.round(evalExpr(e.J || "0", env));
        for (let i = 0; i < count; i++) {
          ops.push({
            type: "DRILL",
            section: sec.name,
            target,
            name: count > 1 ? `${e.GN || sec.name} #${i + 1}` : (e.GN || sec.name),
            x: x0 + i * stepX,
            y: y0 + i * stepY,
            d: depth,
            dia,
            side,
          });
        }
      } else if (up.startsWith("PILA") || up.startsWith("SAW") || up.startsWith("GROOVE")) {
        // Supports both Corpus official [PILA1] (GX, GY, PX, PY, PSP) and GX1/GY1/GX2/GY2/GW
        ops.push({
          type: "SAW",
          section: sec.name,
          target: Math.round(evalExpr(e.J || "0", env)),
          name: e.GN || sec.name,
          x1: evalExpr(e.GX1 || e.X1 || e.GX || "0", env),
          y1: evalExpr(e.GY1 || e.Y1 || e.GY || "0", env),
          x2: evalExpr(e.GX2 || e.X2 || e.PX || "obj1.visina", env),
          y2: evalExpr(e.GY2 || e.Y2 || e.PY || e.GY || "0", env),
          w: evalExpr(e.PSP || e.GW || e.W || "4", env),
          d: evalExpr(e.GD || e.D || "8", env),
          side: Math.round(evalExpr(e.GS || "0", env)),
        });
      } else if (up.startsWith("POTROSNI")) {
        if (e.PS1) {
          hardware.push({
            code: e.PS1,
            qty: evalExpr(e.PK1 || "1", env),
          });
        }
      }
    }

    return { env, evaluatedFormulas, ops, hardware, hasJoint };
  }

  function diagnose(ops, board, hasJoint = false) {
    const items = [];
    if (hasJoint) {
      items.push({
        level: "ok",
        msg: "Tryb stykowy [JOINT] (J=1): obróbki automatycznie przenoszą się na sąsiednią płytę (obj2) w miejscu styku.",
      });
    }
    if (ops.length === 0) {
      items.push({ level: "warn", msg: "Brak rozpoznanych operacji ([POCKET], [GRUPA], [RASTER], [DRILL], [PILA])." });
      return items;
    }

    ops.forEach(op => {
      if (op.type === "POCKET") {
        const halfW = op.w / 2;
        const halfH = op.h / 2;
        const leftGap = op.x - halfW;
        const rightGap = board.w - (op.x + halfW);
        const bottomGap = op.y - halfH;
        const topGap = board.h - (op.y + halfH);

        if (leftGap < 0 || rightGap < 0 || bottomGap < 0 || topGap < 0) {
          if (op.target === 1 && hasJoint) {
            items.push({ level: "warn", msg: `${op.section} (${op.name}): kieszeń wykracza poza formatkę pomocniczą — przy J=1 [JOINT] zostanie przeniesiona na sąsiednią płytę (obj2).` });
          } else {
            items.push({ level: "err", msg: `${op.section} (${op.name}): kieszeń wychodzi poza formatkę!` });
          }
        } else if (Math.min(leftGap, rightGap, bottomGap, topGap) < 10) {
          items.push({ level: "warn", msg: `${op.section}: mały margines od krawędzi (${Math.min(leftGap, rightGap, bottomGap, topGap).toFixed(1)} mm).` });
        } else {
          items.push({
            level: "ok",
            msg: `${op.section}: OK — od lewej ${leftGap.toFixed(1)} mm, od prawej ${rightGap.toFixed(1)} mm, od dołu/góry ${bottomGap.toFixed(1)}/${topGap.toFixed(1)} mm.`
          });
        }

        if (op.r > Math.min(op.w, op.h) / 2 + 0.01) {
          items.push({ level: "err", msg: `${op.section}: promień R${op.r} przekracza połowę mniejszego wymiaru.` });
        }
      } else if (op.type === "DRILL") {
        const r = op.dia / 2;
        if (op.x - r < -0.01 || op.x + r > board.w + 0.01 || op.y - r < -0.01 || op.y + r > board.h + 0.01) {
          if (op.target === 1 && hasJoint) {
            items.push({ level: "warn", msg: `${op.section} (${op.name}): wiercenie Ø${op.dia} wykracza poza małą formatkę pomocniczą — przy J=1 [JOINT] zostanie wykonane w sąsiedniej płycie (obj2).` });
          } else {
            items.push({ level: "err", msg: `${op.section} (${op.name}): wiercenie Ø${op.dia} poza obrysem formatki.` });
          }
        }
      } else if (op.type === "SAW") {
        if (op.d >= board.t) {
          items.push({ level: "warn", msg: `${op.section}: głębokość nacięcia (${op.d} mm) przecina płytę na wylot!` });
        }
      }
    });

    return items;
  }

  function summarizeMacro(text) {
    const doc = parseCmk(text);
    const hasPocket = doc.sections.some(s => s.name.toUpperCase().startsWith("POCKET"));
    const hasDrill = doc.sections.some(s => /^(DRILL|RASTER|GRUPA|RUPA|BORE)/i.test(s.name));
    const hasSaw = doc.sections.some(s => /^(PILA|SAW|GROOVE)/i.test(s.name));
    const hasFormulas = doc.formulas.length > 0;
    const hasJoint = doc.sections.some(s => s.name.toUpperCase() === "JOINT");
    const hasHardware = doc.sections.some(s => s.name.toUpperCase().startsWith("POTROSNI"));
    const varCount = doc.vars.filter(v => !v.isHeader).length;
    return { hasPocket, hasDrill, hasSaw, hasFormulas, hasJoint, hasHardware, varCount };
  }

  function buildDxf(ops, board) {
    const lines = [
      "0", "SECTION", "2", "HEADER",
      "9", "$ACADVER", "1", "AC1009",
      "9", "$INSUNITS", "70", "4",
      "0", "ENDSEC",
      "0", "SECTION", "2", "ENTITIES",
    ];

    const addLine = (layer, x1, y1, x2, y2) => {
      lines.push("0", "LINE", "8", layer, "10", x1.toFixed(4), "20", y1.toFixed(4), "30", "0.0", "11", x2.toFixed(4), "21", y2.toFixed(4), "31", "0.0");
    };
    const addArc = (layer, cx, cy, r, a1, a2) => {
      lines.push("0", "ARC", "8", layer, "10", cx.toFixed(4), "20", cy.toFixed(4), "30", "0.0", "40", r.toFixed(4), "50", a1.toFixed(4), "51", a2.toFixed(4));
    };
    const addCircle = (layer, cx, cy, r) => {
      lines.push("0", "CIRCLE", "8", layer, "10", cx.toFixed(4), "20", cy.toFixed(4), "30", "0.0", "40", r.toFixed(4));
    };

    addLine("FORMATKA", 0, 0, board.w, 0);
    addLine("FORMATKA", board.w, 0, board.w, board.h);
    addLine("FORMATKA", board.w, board.h, 0, board.h);
    addLine("FORMATKA", 0, board.h, 0, 0);

    for (const op of ops) {
      if (op.type === "POCKET") {
        const hw = op.w / 2;
        const hh = op.h / 2;
        const r = Math.min(Math.max(0, op.r), hw, hh);
        const cx = op.x;
        const cy = op.y;
        addLine("POCKET", cx - hw + r, cy - hh, cx + hw - r, cy - hh);
        addLine("POCKET", cx + hw, cy - hh + r, cx + hw, cy + hh - r);
        addLine("POCKET", cx + hw - r, cy + hh, cx - hw + r, cy + hh);
        addLine("POCKET", cx - hw, cy + hh - r, cx - hw, cy - hh + r);
        if (r > 0.001) {
          addArc("POCKET", cx + hw - r, cy - hh + r, r, 270, 360);
          addArc("POCKET", cx + hw - r, cy + hh - r, r, 0, 90);
          addArc("POCKET", cx - hw + r, cy + hh - r, r, 90, 180);
          addArc("POCKET", cx - hw + r, cy - hh + r, r, 180, 270);
        }
      } else if (op.type === "DRILL") {
        addCircle("DRILL", op.x, op.y, op.dia / 2);
      } else if (op.type === "SAW") {
        addLine("PILA", op.x1, op.y1, op.x2, op.y2);
      }
    }

    lines.push("0", "ENDSEC", "0", "EOF");
    return lines.join("\r\n") + "\r\n";
  }

  return {
    evalExpr,
    parseCmk,
    serializeCmk,
    buildEnv,
    extractOperations,
    diagnose,
    summarizeMacro,
    buildDxf,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = CmkEngine;
}
