/* ==========================================================================
   Corpus Studio — Application Controller & Multi-Page Views
   ========================================================================== */

const CorpusApp = (() => {
  const STORAGE_KEY = "corpus_studio_library_v1";
  const THEME_KEY = "corpus_studio_theme_v1";

  const PAGE_META = {
    library: {
      title: "Biblioteka Makr .CMK",
      subtitle: "Twoje makra zapisane lokalnie w przeglądarce — gotowe do pracy w biurze i przy CNC",
    },
    editor: {
      title: "Edytor Makra .CMK",
      subtitle: "Parametry na żywo, obliczanie [FORMULE], podgląd 2D / Przekrój / 3D i eksport .CMK / .DXF",
    },
    builder: {
      title: "Kreator Makr od zera",
      subtitle: "Wyklikaj kieszenie, nawierty i nacięcia — aplikacja sama napisze kod [VARIJABLE] i [FORMULE]",
    },
    hardware: {
      title: "Konfigurator Gotowych Okuć",
      subtitle: "Szybkie generowanie sprawdzonych makr katalogowych pod Twój front",
    },
    reference: {
      title: "Ściągawka Corpus & Tester Formuł",
      subtitle: "Składnia Corpus 2026 po polsku + piaskownica do testowania wzorów IF(...)",
    },
    studio3d: {
      title: "Studio 3D → Makro (.OBJ / .STL / .DAE / .E3D)",
      subtitle: "Wrzuć obiekt 3D lub element .E3D z Corpusa, ustaw obróbki i wygeneruj .CMK + .DAE",
    },
  };

  const state = {
    page: "library",
    library: [],
    libFilter: "all",
    libSearch: "",
    activeMacroId: null,
    editor: {
      filename: "ZAM_AUTO_SZYFROWY_LEHMANN.CMK",
      name: "Lehmann 57/58/59 — Auto (37/27 mm)",
      code: "",
      doc: null,
      board: { w: 396, h: 470, t: 18 },
      viewMode: "2d",
      cam: { yaw: -0.62, pitch: 0.72 },
      dirty: false,
    },
    builder: {
      name: "Nowe Makro Parametryczne",
      filename: "MOJE_MAKRO_AUTO.CMK",
      hardwareCode: "",
      board: { w: 396, h: 470, t: 18 },
      ops: [
        {
          id: "op1",
          type: "POCKET",
          label: "Kieszen_1",
          w: 79.5,
          h: 27.5,
          r: 7,
          depthMode: "through",
          depth: 12,
          xRule: "edge_dual", // edge_dual (37/27), right, left, center, fixed
          xOffset: 37,
          xOffsetAlt: 27,
          yRule: "center", // center, bottom, top, fixed
          yOffset: 100,
          side: 0,
        }
      ],
    },
    hwOpts: {
      frontType: "0",
      edge: "1",
      gapNak: 37,
      gapBlizn: 27,
    },
    sandbox: {
      expr: "IF(typ_frontu=0; obj1.visina-37-79.5/2; obj1.visina-27-79.5/2)",
      w: 396,
      h: 470,
      t: 18,
      typ_frontu: 0,
      krawedz: 1,
    },
    s3d: {
      mesh: null,
      name: "ZAMEK_LEHMANN_3D",
      mode: "board",
      placement: "edge_dual",
      frontType: 0,
      edge: 1,
      gapNak: 37,
      gapBlizn: 27,
      offsetY: 0,
      customX: 319,
      customY: 235,
      board: { w: 396, h: 470, t: 18 },
      viewScope: "board",
      hardwareCode: "ZAMEK_SZYFROWY_L",
      tool: "DRILL",
      toolThrough: true,
      snap: 1,
      selectedIdx: 0,
      cam: { yaw: -0.65, pitch: 0.58 },
      view2dMeta: { cx: 200, cy: 170, scale: 3 },
      features: [
        { type: "POCKET", label: "Wyciecie_Lehmann", x: 0, y: 0, w: 79.5, h: 27.5, r: 7, depth: 18.5, through: true, cut: 1 },
      ],
    },
  };

  // ---------- Helpers ----------
  const $ = id => document.getElementById(id);

  function escHtml(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function showToast(msg) {
    const container = $("toastContainer");
    const el = document.createElement("div");
    el.className = "toast";
    el.textContent = msg;
    container.appendChild(el);
    setTimeout(() => el.remove(), 2900);
  }

  function downloadFile(filename, content, mime = "text/plain;charset=utf-8") {
    const blob = new Blob([content], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  function safeGet(key) {
    try { return window.localStorage.getItem(key); } catch (_) { return null; }
  }

  function safeSet(key, value) {
    try { window.localStorage.setItem(key, value); } catch (_) {}
  }

  function loadLibrary() {
    try {
      const raw = safeGet(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) {
          state.library = parsed;
          return;
        }
      }
    } catch (_) {}
    state.library = CorpusPresets.STARTER_LIBRARY.map(m => ({ ...m, board: { ...m.board } }));
    saveLibrary();
  }

  function saveLibrary() {
    try {
      safeSet(STORAGE_KEY, JSON.stringify(state.library));
    } catch (_) {}
    updateSidebarBadges();
  }

  function updateSidebarBadges() {
    const countEl = $("navCountLibrary");
    if (countEl) countEl.textContent = String(state.library.length);
    const activeName = $("sidebarActiveMacro");
    if (activeName) activeName.textContent = state.editor.filename || "Brak";
  }

  // ---------- Navigation ----------
  function navigate(page) {
    if (!PAGE_META[page]) return;
    state.page = page;
    document.querySelectorAll(".nav-item[data-page]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.page === page);
    });
    document.querySelectorAll(".page-view").forEach(v => {
      v.classList.toggle("active", v.id === `page-${page}`);
    });
    $("topbarTitle").textContent = PAGE_META[page].title;
    $("topbarSubtitle").textContent = PAGE_META[page].subtitle;

    // Close mobile sidebar if open
    $("sidebar").classList.remove("open");
    $("sidebarBackdrop").classList.remove("open");

    if (page === "library") renderLibrary();
    if (page === "editor") {
      renderEditorAll();
      requestAnimationFrame(drawEditorCanvas);
    }
    if (page === "builder") {
      renderBuilder();
      requestAnimationFrame(drawBuilderCanvas);
    }
    if (page === "hardware") renderHardware();
    if (page === "reference") renderReference();
    if (page === "studio3d") {
      renderStudio3D();
      requestAnimationFrame(drawStudio3D);
    }
  }

  // ---------- PAGE 1: LIBRARY ----------
  function renderLibrary() {
    const grid = $("libraryGrid");
    const q = state.libSearch.trim().toLowerCase();
    const cat = state.libFilter;

    const filtered = state.library.filter(m => {
      const matchCat = cat === "all" || m.category === cat;
      const matchQ = !q || m.name.toLowerCase().includes(q) || m.filename.toLowerCase().includes(q) || (m.description || "").toLowerCase().includes(q);
      return matchCat && matchQ;
    });

    if (filtered.length === 0) {
      grid.innerHTML = `<div class="panel" style="grid-column:1/-1;"><div class="panel-body" style="text-align:center;color:var(--text-muted);padding:34px;">Brak makr pasujących do filtra. Wrzuć plik .CMK powyżej albo utwórz nowe makro w Kreatorze.</div></div>`;
      return;
    }

    grid.innerHTML = filtered.map(m => {
      const sum = CmkEngine.summarizeMacro(m.code);
      const isAct = m.id === state.activeMacroId;
      return `
        <article class="macro-card ${isAct ? "is-active" : ""}">
          <div class="macro-card-top">
            <div>
              <h3 class="macro-card-title">${escHtml(m.name)}</h3>
              <div class="macro-card-file">${escHtml(m.filename)}</div>
            </div>
            ${isAct ? `<span class="tag tag-formula">Aktywne</span>` : ""}
          </div>
          <p class="macro-card-desc">${escHtml(m.description || "Własne makro Corpus .CMK")}</p>
          <div class="macro-card-tags">
            ${sum.hasPocket ? `<span class="tag tag-pocket">POCKET</span>` : ""}
            ${sum.hasDrill ? `<span class="tag tag-drill">DRILL</span>` : ""}
            ${sum.hasSaw ? `<span class="tag tag-saw">PILA</span>` : ""}
            ${sum.hasFormulas ? `<span class="tag tag-formula">FORMULE</span>` : ""}
            ${sum.hasHardware ? `<span class="tag tag-neutral">OKUCIE</span>` : ""}
            <span class="tag tag-neutral">${sum.varCount} zm.</span>
          </div>
          <div class="macro-card-actions">
            <button class="btn btn-primary btn-sm" data-lib-open="${escHtml(m.id)}">Otwórz w Edytorze</button>
            <button class="btn btn-sm" data-lib-dl="${escHtml(m.id)}" title="Pobierz plik .CMK">.CMK</button>
            <button class="btn btn-sm btn-ghost" data-lib-dup="${escHtml(m.id)}" title="Duplikuj">Kopia</button>
            <button class="btn btn-sm btn-danger" style="margin-left:auto;" data-lib-del="${escHtml(m.id)}" title="Usuń z biblioteki">Usuń</button>
          </div>
        </article>
      `;
    }).join("");
  }

  function openMacroInEditor(id) {
    const m = state.library.find(x => x.id === id);
    if (!m) return;
    state.activeMacroId = m.id;
    state.editor.name = m.name;
    state.editor.filename = m.filename;
    state.editor.board = { ...(m.board || { w: 396, h: 470, t: 18 }) };
    loadCodeIntoEditor(m.code, false);
    updateSidebarBadges();
    navigate("editor");
  }

  function importCmkFiles(fileList) {
    const files = Array.from(fileList || []);
    if (!files.length) return;
    let processed = 0;
    let cmkCount = 0;
    let e3dFileCount = 0;
    let e3dMacroCount = 0;
    let lastHardwareName = "";
    let lastStudio3dParsed = null;
    const addedItems = [];

    const finalize = () => {
      if (processed < files.length) return;
      if (addedItems.length > 0) {
        saveLibrary();
        renderLibrary();
      }
      if (e3dFileCount > 0 && e3dMacroCount > 0 && cmkCount === 0) {
        const hwNote = lastHardwareName ? ` (okucie: ${lastHardwareName})` : "";
        showToast(`Zaimportowano ${e3dMacroCount} makr(o) z pliku .E3D${hwNote}.`);
      } else if (addedItems.length > 0) {
        showToast(`Zaimportowano ${addedItems.length} plik(ów) / makr do biblioteki.`);
      } else if (lastStudio3dParsed) {
        applyParsedE3DToStudio3D(lastStudio3dParsed);
        navigate("studio3d");
        showToast(`Plik .E3D nie zawiera wbudowanych makr — otwarto geometrię 3D (${lastStudio3dParsed.element.name}) w Studio 3D.`);
        return;
      }

      if (files.length === 1 && addedItems.length > 0) {
        openMacroInEditor(addedItems[0].id);
      }
    };

    files.forEach((file, fileIdx) => {
      const reader = new FileReader();
      reader.onerror = () => {
        showToast(`Nie udało się odczytać pliku ${file.name}.`);
        processed++;
        finalize();
      };
      reader.onload = () => {
        try {
          const text = String(reader.result || "");
          const isE3d = /\.e3d$/i.test(file.name) || /<ELEMENTFILE\b/i.test(text);

          if (isE3d) {
            e3dFileCount++;
            const parsed = Studio3D.parseE3D(text, file.name, CmkEngine);
            const el = parsed.element;
            const hw = parsed.hardware?.[0];
            if (hw?.name) lastHardwareName = hw.name;

            if (parsed.macros.length > 0) {
              // Add extracted macros (reverse push so first macro stays at top when unshifting)
              const batchItems = parsed.macros.map((macro, mIdx) => {
                const sum = CmkEngine.summarizeMacro(macro.code);
                const category = sum.hasSaw ? "pila" : sum.hasDrill && !sum.hasPocket ? "nawierty" : "wlasne";
                const parts = [`Z pliku .E3D (${el.sirina}×${el.dubina}×${el.visina} mm)`];
                if (macro.boardName) parts.push(`formatka: ${macro.boardName}`);
                if (hw?.name) parts.push(`okucie: ${hw.name}${hw.index ? " #" + hw.index : ""}`);
                return {
                  id: `e3d-${Date.now()}-${fileIdx}-${mIdx}-${Math.floor(Math.random() * 1000)}`,
                  name: macro.name || `${el.name} (${mIdx + 1})`,
                  filename: macro.filename,
                  category,
                  description: parts.join(" • "),
                  board: macro.board,
                  code: macro.code,
                };
              });
              for (let i = batchItems.length - 1; i >= 0; i--) {
                state.library.unshift(batchItems[i]);
              }
              addedItems.push(...batchItems);
              e3dMacroCount += batchItems.length;
            } else {
              lastStudio3dParsed = parsed;
            }
          } else {
            const sum = CmkEngine.summarizeMacro(text);
            const category = sum.hasSaw ? "pila" : sum.hasDrill && !sum.hasPocket ? "nawierty" : "wlasne";
            const newItem = {
              id: `usr-${Date.now()}-${fileIdx}-${Math.floor(Math.random() * 1000)}`,
              name: file.name.replace(/\.cmk$/i, ""),
              filename: file.name.toUpperCase().endsWith(".CMK") ? file.name : file.name + ".CMK",
              category,
              description: "Zaimportowany plik .CMK",
              board: { w: 396, h: 470, t: 18 },
              code: text,
            };
            state.library.unshift(newItem);
            addedItems.push(newItem);
            cmkCount++;
          }
        } catch (err) {
          showToast(`Błąd importu ${file.name}: ${err.message || err}`);
        } finally {
          processed++;
          finalize();
        }
      };
      reader.readAsText(file);
    });
  }

  // ---------- PAGE 2: EDITOR ----------
  function loadCodeIntoEditor(code, markDirty = true) {
    state.editor.code = code;
    state.editor.doc = CmkEngine.parseCmk(code);
    state.editor.dirty = markDirty;
    if (state.page === "editor") {
      renderEditorAll();
    }
  }

  function renderEditorAll() {
    const ed = state.editor;
    if (!ed.doc) ed.doc = CmkEngine.parseCmk(ed.code);

    $("edFilenameInput").value = ed.filename;
    $("edBoardW").value = ed.board.w;
    $("edBoardH").value = ed.board.h;
    $("edBoardT").value = ed.board.t;
    $("edRawCode").value = CmkEngine.serializeCmk(ed.doc).replace(/\r\n/g, "\n");

    renderEditorVars();
    updateEditorComputed();
  }

  function renderEditorVars() {
    const container = $("edVarList");
    const vars = state.editor.doc.vars;
    if (!vars.length) {
      container.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);">Ten plik nie ma sekcji [VARIJABLE]. Możesz edytować kod bezpośrednio w panelu poniżej.</div>`;
      return;
    }

    container.innerHTML = vars.map((v, idx) => {
      if (v.isHeader) {
        return `<div class="var-group-title">${escHtml(v.label)}</div>`;
      }
      const meta = CorpusPresets.VAR_META[v.name] || {};
      const label = meta.label || v.name.replace(/_/g, " ");
      if (meta.type === "select") {
        const opts = meta.options.map(([val, text]) =>
          `<option value="${escHtml(val)}" ${String(v.value) === String(val) ? "selected" : ""}>${escHtml(text)}</option>`
        ).join("");
        return `
          <div class="var-row">
            <div class="var-row-head">
              <label class="var-label" for="edvar-${idx}">${escHtml(label)}</label>
              <span class="var-code-name">${escHtml(v.rawKey)}</span>
            </div>
            <select class="select input-sm" id="edvar-${idx}" data-var-idx="${idx}">${opts}</select>
          </div>
        `;
      }
      const numVal = parseFloat(String(v.value).replace(",", "."));
      const isNum = !isNaN(numVal);
      const min = meta.min ?? 0;
      const max = meta.max ?? Math.max(200, Math.ceil((isNum ? numVal : 50) * 2));
      const step = meta.step ?? 0.5;
      return `
        <div class="var-row">
          <div class="var-row-head">
            <label class="var-label" for="edvar-${idx}">${escHtml(label)}</label>
            <span class="var-code-name">${escHtml(v.rawKey)}</span>
          </div>
          <div class="var-control-row">
            ${isNum ? `<input class="var-range" type="range" min="${min}" max="${max}" step="${step}" value="${numVal}" data-var-range="${idx}" aria-label="${escHtml(label)}" />` : ""}
            <input class="input input-sm var-num-input" id="edvar-${idx}" type="text" value="${escHtml(v.value)}" data-var-idx="${idx}" />
          </div>
        </div>
      `;
    }).join("");
  }

  function updateEditorComputed() {
    const ed = state.editor;
    const { evaluatedFormulas, ops, hardware, hasJoint } = CmkEngine.extractOperations(ed.doc, ed.board);

    // Formulas panel
    const fWrap = $("edFormulasPanel");
    const fList = $("edFormulasList");
    if (evaluatedFormulas.length > 0) {
      fWrap.style.display = "block";
      fList.innerHTML = evaluatedFormulas.map(f => `
        <div class="formula-item">
          <div style="min-width:0;">
            <div><strong>${escHtml(f.name)}</strong></div>
            <div class="formula-expr" title="${escHtml(f.expr)}">= ${escHtml(f.expr)}</div>
          </div>
          <div class="formula-val">${Number(f.val).toFixed(2).replace(/\.00$/, "")} mm</div>
        </div>
      `).join("");
    } else {
      fWrap.style.display = "none";
    }

    // Diagnostics
    const diags = CmkEngine.diagnose(ops, ed.board, hasJoint);
    $("edDiagList").innerHTML = diags.map(d => `
      <div class="diag-item diag-${d.level}">${escHtml(d.msg)}</div>
    `).join("");

    // Operations table
    const tbody = $("edOpsBody");
    const rows = ops.map(op => {
      if (op.type === "POCKET") {
        return `<tr>
          <td><span class="tag tag-pocket">POCKET</span></td>
          <td>${escHtml(op.name)}</td>
          <td>X=${op.x.toFixed(1)}, Y=${op.y.toFixed(1)}</td>
          <td>${op.w}×${op.h} R${op.r}</td>
          <td>${op.d.toFixed(1)} mm (GS=${op.side})</td>
        </tr>`;
      }
      if (op.type === "DRILL") {
        return `<tr>
          <td><span class="tag tag-drill">DRILL</span></td>
          <td>${escHtml(op.name)}</td>
          <td>X=${op.x.toFixed(1)}, Y=${op.y.toFixed(1)}</td>
          <td>Ø${op.dia}</td>
          <td>${op.d.toFixed(1)} mm (GS=${op.side})</td>
        </tr>`;
      }
      return `<tr>
        <td><span class="tag tag-saw">PILA</span></td>
        <td>${escHtml(op.name)}</td>
        <td>(${op.x1.toFixed(1)},${op.y1.toFixed(1)})→(${op.x2.toFixed(1)},${op.y2.toFixed(1)})</td>
        <td>szer. ${op.w}</td>
        <td>${op.d.toFixed(1)} mm (GS=${op.side})</td>
      </tr>`;
    });

    hardware.forEach(hw => {
      rows.push(`<tr>
        <td><span class="tag tag-neutral">OKUCIE</span></td>
        <td colspan="3">Kod Corpus: <strong>${escHtml(hw.code)}</strong></td>
        <td>Ilość: ${hw.qty} szt.</td>
      </tr>`);
    });

    tbody.innerHTML = rows.length
      ? rows.join("")
      : `<tr><td colspan="5" style="color:var(--text-muted);text-align:center;">Brak obróbek do wyświetlenia.</td></tr>`;

    drawEditorCanvas();
  }

  function drawEditorCanvas() {
    const canvas = $("editorCanvas");
    if (!canvas || state.page !== "editor") return;
    const { ops } = CmkEngine.extractOperations(state.editor.doc, state.editor.board);
    const hint = $("edCanvasHint");
    if (state.editor.viewMode === "2d") {
      CanvasRenderer.draw2D(canvas, state.editor.board, ops);
      hint.textContent = "Rysunek 2D • Układ Corpus: (0,0) w lewym dolnym rogu";
    } else if (state.editor.viewMode === "section") {
      CanvasRenderer.drawSection(canvas, state.editor.board, ops);
      hint.textContent = "Przekrój poprzeczny • Podgląd głębokości i przelotu";
    } else {
      CanvasRenderer.draw3D(canvas, state.editor.board, ops, state.editor.cam);
      hint.textContent = "Widok 3D • Przeciągnij myszką, aby obrócić płytę";
    }
  }

  // ---------- PAGE 3: VISUAL BUILDER ----------
  function generateBuilderCode() {
    const b = state.builder;
    const varLines = ["[VARIJABLE]", `_@${b.name || "Ustawienia Makra"}==`];
    const formLines = ["[FORMULE]"];
    const opSections = [];

    let hasDual = false;
    let hasEdge = false;
    let hasThrough = false;

    b.ops.forEach(op => {
      if (op.xRule === "edge_dual") { hasDual = true; hasEdge = true; }
      if (op.xRule === "right" || op.xRule === "left") hasEdge = true;
      if (op.depthMode === "through") hasThrough = true;
    });

    if (hasDual) {
      varLines.push("_typ_frontu=0");
      varLines.push("_odmak_nakladany=37");
      varLines.push("_odmak_blizniaczy=27");
      formLines.push("odmak=IF(typ_frontu=0;odmak_nakladany;odmak_blizniaczy)");
    }
    if (hasEdge) {
      varLines.push("_krawedz=1");
    }
    if (hasThrough) {
      varLines.push("_zapas_przelotu=0.5");
      formLines.push("gleb_przelot=obj1.debljina+zapas_przelotu");
    }

    let pocketIdx = 0, drillIdx = 0, sawIdx = 0;

    b.ops.forEach((op, idx) => {
      const n = idx + 1;
      const halfSpan = op.type === "POCKET" ? `szer_${n}/2` : "0";

      // X Formula
      let xExpr = String(op.xOffset);
      if (op.xRule === "edge_dual") {
        xExpr = `IF(krawedz=0;odmak+${halfSpan};obj1.visina-odmak-${halfSpan})`;
      } else if (op.xRule === "right") {
        varLines.push(`_od_krawedzi_${n}=${op.xOffset}`);
        xExpr = op.type === "POCKET" ? `obj1.visina-od_krawedzi_${n}-szer_${n}/2` : `obj1.visina-od_krawedzi_${n}`;
      } else if (op.xRule === "left") {
        varLines.push(`_od_krawedzi_${n}=${op.xOffset}`);
        xExpr = op.type === "POCKET" ? `od_krawedzi_${n}+szer_${n}/2` : `od_krawedzi_${n}`;
      } else if (op.xRule === "center") {
        xExpr = "obj1.visina/2";
      } else {
        varLines.push(`_poz_x_${n}=${op.xOffset}`);
        xExpr = `poz_x_${n}`;
      }

      // Y Formula
      let yExpr = String(op.yOffset);
      if (op.yRule === "center") {
        yExpr = "obj1.sirina/2";
      } else if (op.yRule === "bottom") {
        varLines.push(`_od_dolu_${n}=${op.yOffset}`);
        yExpr = `od_dolu_${n}`;
      } else if (op.yRule === "top") {
        varLines.push(`_od_gory_${n}=${op.yOffset}`);
        yExpr = `obj1.sirina-od_gory_${n}`;
      } else {
        varLines.push(`_poz_y_${n}=${op.yOffset}`);
        yExpr = `poz_y_${n}`;
      }

      const depthExpr = op.depthMode === "through" ? "gleb_przelot" : `gleb_${n}`;
      if (op.depthMode !== "through") {
        varLines.push(`_gleb_${n}=${op.depth}`);
      }

      if (op.type === "POCKET") {
        pocketIdx++;
        varLines.push(`_szer_${n}=${op.w}`);
        varLines.push(`_wys_${n}=${op.h}`);
        varLines.push(`_promien_${n}=${op.r}`);
        formLines.push(`px_${n}=${xExpr}`);
        formLines.push(`py_${n}=${yExpr}`);
        opSections.push(
`[POCKET${pocketIdx}]
J=0
GB=1
GN=${op.label || "Kieszen_" + pocketIdx}
GD=${depthExpr}
GX=px_${n}
GY=py_${n}
GS=${op.side}
GK=0
GH=wys_${n}
GW=szer_${n}
GCR=promien_${n}
GSD=0
GXY=80
GFE=5
PMT=1
CUT=${op.depthMode === "through" ? 1 : 0}`
        );
      } else if (op.type === "DRILL") {
        drillIdx++;
        varLines.push(`_srednica_${n}=${op.w}`);
        formLines.push(`dx_${n}=${xExpr}`);
        formLines.push(`dy_${n}=${yExpr}`);
        opSections.push(
`[DRILL${drillIdx}]
GN=${op.label || "Wiercenie_" + drillIdx}
GX=dx_${n}
GY=dy_${n}
DIA=srednica_${n}
GD=${depthExpr}
GS=${op.side}`
        );
      } else if (op.type === "SAW") {
        sawIdx++;
        varLines.push(`_szer_nuty_${n}=${op.w}`);
        formLines.push(`sx_${n}=${xExpr}`);
        opSections.push(
`[PILA${sawIdx}]
GN=${op.label || "Nuta_" + sawIdx}
GX1=sx_${n}
GY1=0
GX2=sx_${n}
GY2=obj1.sirina
GW=szer_nuty_${n}
GD=${depthExpr}
GS=${op.side}`
        );
      }
    });

    const parts = [varLines.join("\n")];
    if (formLines.length > 1) parts.push(formLines.join("\n"));
    parts.push(...opSections);

    if (b.hardwareCode.trim()) {
      parts.push(`[POTROSNI1]\nGB=1\nPP1=1\nPK1=1\nPS1=${b.hardwareCode.trim()}`);
    }

    return parts.join("\n\n");
  }

  function renderBuilder() {
    const b = state.builder;
    $("bldName").value = b.name;
    $("bldFilename").value = b.filename;
    $("bldHardware").value = b.hardwareCode;
    $("bldBoardW").value = b.board.w;
    $("bldBoardH").value = b.board.h;
    $("bldBoardT").value = b.board.t;

    const list = $("builderOpsList");
    list.innerHTML = b.ops.map((op, i) => {
      const badge = op.type === "POCKET" ? "tag-pocket" : op.type === "DRILL" ? "tag-drill" : "tag-saw";
      return `
        <div class="builder-op-card" data-bop-idx="${i}">
          <div class="builder-op-head">
            <div style="display:flex;align-items:center;gap:8px;">
              <span class="tag ${badge}">${op.type}</span>
              <input class="input input-sm" style="width:150px;" value="${escHtml(op.label)}" data-bop-field="label" data-bop-idx="${i}" />
            </div>
            <button class="btn btn-sm btn-danger" data-bop-del="${i}">Usuń</button>
          </div>

          <div class="grid-3">
            <div>
              <label class="label">${op.type === "DRILL" ? "Średnica Ø (mm)" : op.type === "SAW" ? "Szer. rzazu (mm)" : "Szerokość (mm)"}</label>
              <input class="input input-sm input-mono" type="number" step="0.5" value="${op.w}" data-bop-field="w" data-bop-idx="${i}" />
            </div>
            ${op.type === "POCKET" ? `
              <div>
                <label class="label">Wysokość (mm)</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${op.h}" data-bop-field="h" data-bop-idx="${i}" />
              </div>
              <div>
                <label class="label">Promień R (mm)</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${op.r}" data-bop-field="r" data-bop-idx="${i}" />
              </div>
            ` : `
              <div>
                <label class="label">Strona (GS)</label>
                <select class="select input-sm" data-bop-field="side" data-bop-idx="${i}">
                  <option value="0" ${op.side == 0 ? "selected" : ""}>0 — Front</option>
                  <option value="1" ${op.side == 1 ? "selected" : ""}>1 — Tył</option>
                </select>
              </div>
              <div>
                <label class="label">Głębokość</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${op.depth}" data-bop-field="depth" data-bop-idx="${i}" ${op.depthMode === "through" ? "disabled" : ""} />
              </div>
            `}
          </div>

          <div class="grid-2">
            <div>
              <label class="label">Zależność osi X (od brzegu)</label>
              <select class="select input-sm" data-bop-field="xRule" data-bop-idx="${i}">
                <option value="edge_dual" ${op.xRule === "edge_dual" ? "selected" : ""}>Nakładany 37 / Bliźniaczy 27 (IF)</option>
                <option value="right" ${op.xRule === "right" ? "selected" : ""}>Od prawej krawędzi</option>
                <option value="left" ${op.xRule === "left" ? "selected" : ""}>Od lewej krawędzi</option>
                <option value="center" ${op.xRule === "center" ? "selected" : ""}>Środek szerokości</option>
                <option value="fixed" ${op.xRule === "fixed" ? "selected" : ""}>Stała współrzędna X</option>
              </select>
            </div>
            <div>
              <label class="label">Wartość X / odsadzenie (mm)</label>
              <input class="input input-sm input-mono" type="number" step="0.5" value="${op.xOffset}" data-bop-field="xOffset" data-bop-idx="${i}" ${op.xRule === "center" || op.xRule === "edge_dual" ? "disabled" : ""} />
            </div>
          </div>

          ${op.type !== "SAW" ? `
            <div class="grid-2">
              <div>
                <label class="label">Zależność osi Y (wysokość)</label>
                <select class="select input-sm" data-bop-field="yRule" data-bop-idx="${i}">
                  <option value="center" ${op.yRule === "center" ? "selected" : ""}>Po środku wysokości (sirina/2)</option>
                  <option value="bottom" ${op.yRule === "bottom" ? "selected" : ""}>Od dołu formatki</option>
                  <option value="top" ${op.yRule === "top" ? "selected" : ""}>Od góry formatki</option>
                  <option value="fixed" ${op.yRule === "fixed" ? "selected" : ""}>Stała współrzędna Y</option>
                </select>
              </div>
              <div>
                <label class="label">Wartość Y / odsadzenie (mm)</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${op.yOffset}" data-bop-field="yOffset" data-bop-idx="${i}" ${op.yRule === "center" ? "disabled" : ""} />
              </div>
            </div>
          ` : ""}

          <div class="grid-2">
            <div>
              <label class="label">Tryb głębokości</label>
              <select class="select input-sm" data-bop-field="depthMode" data-bop-idx="${i}">
                <option value="through" ${op.depthMode === "through" ? "selected" : ""}>Przelot (obj1.debljina + 0.5)</option>
                <option value="blind" ${op.depthMode === "blind" ? "selected" : ""}>Nieprzelot (stała mm)</option>
              </select>
            </div>
            ${op.type === "POCKET" ? `
              <div>
                <label class="label">Głębokość nieprzelot. (mm)</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${op.depth}" data-bop-field="depth" data-bop-idx="${i}" ${op.depthMode === "through" ? "disabled" : ""} />
              </div>
            ` : `<div></div>`}
          </div>
        </div>
      `;
    }).join("");

    updateBuilderOutput();
  }

  function updateBuilderOutput() {
    const code = generateBuilderCode();
    $("builderCodePreview").textContent = code;
    drawBuilderCanvas();
  }

  function drawBuilderCanvas() {
    const canvas = $("builderCanvas");
    if (!canvas || state.page !== "builder") return;
    const code = generateBuilderCode();
    const doc = CmkEngine.parseCmk(code);
    const { ops } = CmkEngine.extractOperations(doc, state.builder.board);
    CanvasRenderer.draw2D(canvas, state.builder.board, ops);
  }

  // ---------- PAGE 4: HARDWARE CONFIGURATOR ----------
  function renderHardware() {
    $("hwFrontType").value = state.hwOpts.frontType;
    $("hwEdge").value = state.hwOpts.edge;
    $("hwGapNak").value = state.hwOpts.gapNak;
    $("hwGapBlizn").value = state.hwOpts.gapBlizn;

    const grid = $("hardwareGrid");
    grid.innerHTML = CorpusPresets.HARDWARE_CATALOG.map(hw => `
      <article class="macro-card">
        <div class="macro-card-top">
          <div>
            <span class="tag tag-neutral" style="margin-bottom:6px;">${escHtml(hw.category)}</span>
            <h3 class="macro-card-title">${escHtml(hw.title)}</h3>
            <div class="macro-card-file">Kod: ${escHtml(hw.code)}</div>
          </div>
        </div>
        <p class="macro-card-desc">${escHtml(hw.description)}</p>
        <div class="hw-spec-list">
          ${hw.specs.map(([k, v]) => `<div class="hw-spec-key">${escHtml(k)}</div><div class="hw-spec-val">${escHtml(v)}</div>`).join("")}
        </div>
        <div class="macro-card-actions">
          <button class="btn btn-primary btn-sm" data-hw-open="${escHtml(hw.id)}">Otwórz w Edytorze</button>
          <button class="btn btn-sm" data-hw-save="${escHtml(hw.id)}">+ Do Biblioteki</button>
          <button class="btn btn-sm btn-ghost" data-hw-dl="${escHtml(hw.id)}">.CMK</button>
        </div>
      </article>
    `).join("");
  }

  // ---------- PAGE 5: REFERENCE & FORMULA SANDBOX ----------
  function renderReference() {
    $("refTableBody").innerHTML = CorpusPresets.CORPUS_REFERENCE.map(row => `
      <tr>
        <td><span class="code-inline">${escHtml(row.token)}</span></td>
        <td><span class="tag tag-neutral">${escHtml(row.group)}</span></td>
        <td>${escHtml(row.desc)}</td>
      </tr>
    `).join("");

    $("sbExpr").value = state.sandbox.expr;
    $("sbW").value = state.sandbox.w;
    $("sbH").value = state.sandbox.h;
    $("sbT").value = state.sandbox.t;
    $("sbFront").value = state.sandbox.typ_frontu;
    $("sbEdge").value = state.sandbox.krawedz;
    evalSandbox();
  }

  function evalSandbox() {
    const sb = state.sandbox;
    const env = {
      "obj1.visina": Number(sb.w) || 0,
      "obj1.sirina": Number(sb.h) || 0,
      "obj1.debljina": Number(sb.t) || 0,
      "typ_frontu": Number(sb.typ_frontu) || 0,
      "krawedz": Number(sb.krawedz) || 0,
      "odmak_nakladany": 37,
      "odmak_blizniaczy": 27,
      "szer_otworu": 79.5,
      "wys_otworu": 27.5,
    };
    const val = CmkEngine.evalExpr(sb.expr, env);
    $("sbResult").textContent = `${val} mm`;
  }

  // ---------- PAGE 6: STUDIO 3D -> MAKRO ----------
  function ensureS3DMesh() {
    if (!state.s3d.mesh) {
      state.s3d.mesh = Studio3D.createDemoLockMesh();
    }
  }

  function getS3DCfg() {
    const s = state.s3d;
    return {
      name: s.name,
      mode: s.mode,
      placement: s.placement,
      frontType: s.frontType,
      edge: s.edge,
      gapNak: s.gapNak,
      gapBlizn: s.gapBlizn,
      offsetY: s.offsetY,
      customX: s.customX,
      customY: s.customY,
      hardwareCode: s.hardwareCode,
      board: s.board,
    };
  }

  function renderStudio3D() {
    ensureS3DMesh();
    const s = state.s3d;
    const b = s.mesh.bounds;

    $("s3dMeshTitle").textContent = `Model: ${s.mesh.name}`;
    $("s3dMeshDims").textContent = `${b.sx.toFixed(1)} × ${b.sy.toFixed(1)} × ${b.sz.toFixed(1)} mm (${s.mesh.tris.length} trójk.)`;
    $("s3dMacroName").value = s.name;
    $("s3dMode").value = s.mode;
    $("s3dHardwareCode").value = s.hardwareCode;
    $("s3dSnapSelect").value = String(s.snap);

    $("s3dBoardW").value = s.board.w;
    $("s3dBoardH").value = s.board.h;
    $("s3dBoardT").value = s.board.t;

    const isBoardMode = s.mode === "board";
    $("s3dBoardPlacementBox").style.display = isBoardMode ? "flex" : "none";
    $("s3dPlacement").value = s.placement;
    $("s3dFrontType").value = String(s.frontType);
    $("s3dEdge").value = String(s.edge);
    $("s3dGapNak").value = s.gapNak;
    $("s3dGapBlizn").value = s.gapBlizn;
    $("s3dOffsetY").value = s.offsetY;
    $("s3dCustomX").value = s.customX;
    $("s3dCustomY").value = s.customY;

    $("s3dEdgeDualRow").style.display = s.placement === "edge_dual" ? "grid" : "none";
    const showGaps = s.placement === "edge_dual" || s.placement === "edge_left" || s.placement === "edge_right";
    $("s3dGapsRow").style.display = showGaps ? "grid" : "none";
    $("s3dGapBliznBox").style.display = s.placement === "edge_dual" ? "block" : "none";
    $("s3dGapNakLabel").textContent = s.placement === "edge_dual" ? "Odsadzenie nakładany (mm)" : "Odsadzenie od brzegu (mm)";
    $("s3dOffsetYBox").style.display = s.placement === "custom" ? "none" : "block";
    $("s3dCustomPosBox").style.display = s.placement === "custom" ? "grid" : "none";

    document.querySelectorAll("[data-s3d-view]").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.s3dView === s.viewScope);
    });
    if (s.viewScope === "board") {
      $("s3d2dTitle").textContent = "Pozycja okucia na formatce (2D)";
      $("s3d2dHint").textContent = isBoardMode
        ? "Kliknij na formatce, aby ustawić własną pozycję (lub wybierz regułę po prawej)"
        : "Tryb stykowy [JOINT] — kliknij, aby dodać otwór albo przełącz na „Zbliżenie na okucie”";
    } else {
      $("s3d2dTitle").textContent = "Rzut płaszczyzny styku (KLIKNIJ, ABY DODAĆ)";
      $("s3d2dHint").textContent = "Kliknij na obrysie 3D, aby dodać wiercenie lub kieszeń (0,0 = środek okucia)";
    }

    $("s3dToolThrough").checked = Boolean(s.toolThrough);
    $("s3dToolDepth").disabled = Boolean(s.toolThrough);
    $("s3dToolPD").disabled = Boolean(s.toolThrough);
    $("s3dDrillParams").style.display = s.tool === "DRILL" ? "grid" : "none";
    $("s3dPocketParams").style.display = s.tool === "POCKET" ? "grid" : "none";
    $("s3dToolDrillBtn").classList.toggle("active", s.tool === "DRILL");
    $("s3dToolPocketBtn").classList.toggle("active", s.tool === "POCKET");

    $("s3dFeatureCount").textContent = String(s.features.length);
    const list = $("s3dFeatureList");
    if (!s.features.length) {
      list.innerHTML = `<div style="font-size:12.5px;color:var(--text-muted);text-align:center;padding:16px;">Brak obróbek. Przełącz na „Zbliżenie na okucie” i kliknij otwory na modelu albo kliknij „+ Dodaj w środku”.</div>`;
    } else {
      list.innerHTML = s.features.map((f, idx) => {
        const sel = idx === s.selectedIdx;
        const effDepth = f.through ? (Number(s.board.t) || 18) + 0.5 : f.depth;
        return `
          <div class="s3d-feature-row ${sel ? "selected" : ""}" data-s3d-select="${idx}">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:6px;">
              <span class="tag ${f.type === "DRILL" ? "tag-drill" : "tag-pocket"}">${f.type === "DRILL" ? "WIERCENIE" : "POCKET"} #${idx + 1}</span>
              <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--text-secondary);cursor:pointer;">
                <input type="checkbox" ${f.through ? "checked" : ""} data-s3d-fidx="${idx}" data-s3d-field="through" />
                Przelot
              </label>
              <button class="btn btn-sm btn-danger" data-s3d-del="${idx}" style="height:24px;padding:0 8px;">Usuń</button>
            </div>
            <div class="grid-3">
              <div>
                <label class="label">X od środka</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${f.x}" data-s3d-fidx="${idx}" data-s3d-field="x" />
              </div>
              <div>
                <label class="label">Y od środka</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${f.y}" data-s3d-fidx="${idx}" data-s3d-field="y" />
              </div>
              <div>
                <label class="label">${f.through ? "Przelot (mm)" : "Głęb. (mm)"}</label>
                <input class="input input-sm input-mono" type="number" step="0.5" value="${effDepth}" ${f.through ? "disabled" : ""} data-s3d-fidx="${idx}" data-s3d-field="depth" />
              </div>
            </div>
            ${f.type === "DRILL" ? `
              <div class="grid-2">
                <div>
                  <label class="label">Średnica Ø (mm)</label>
                  <input class="input input-sm input-mono" type="number" step="0.5" value="${f.dia}" data-s3d-fidx="${idx}" data-s3d-field="dia" />
                </div>
                <div>
                  <label class="label">Nazwa</label>
                  <input class="input input-sm" type="text" value="${escHtml(f.label || "")}" data-s3d-fidx="${idx}" data-s3d-field="label" />
                </div>
              </div>
            ` : `
              <div class="grid-3">
                <div>
                  <label class="label">Szer. (mm)</label>
                  <input class="input input-sm input-mono" type="number" step="0.5" value="${f.w}" data-s3d-fidx="${idx}" data-s3d-field="w" />
                </div>
                <div>
                  <label class="label">Wys. (mm)</label>
                  <input class="input input-sm input-mono" type="number" step="0.5" value="${f.h}" data-s3d-fidx="${idx}" data-s3d-field="h" />
                </div>
                <div>
                  <label class="label">Promień R</label>
                  <input class="input input-sm input-mono" type="number" step="0.5" value="${f.r}" data-s3d-fidx="${idx}" data-s3d-field="r" />
                </div>
              </div>
            `}
          </div>
        `;
      }).join("");
    }

    updateStudio3DCode();
    drawStudio3D();
  }

  function updateStudio3DCode() {
    ensureS3DMesh();
    const s = state.s3d;
    const code = Studio3D.generateCmkFromFeatures(getS3DCfg(), s.mesh, s.features);
    $("s3dCodePreview").textContent = code;
  }

  function drawStudio3D() {
    if (state.page !== "studio3d") return;
    ensureS3DMesh();
    const s = state.s3d;
    const cfg = getS3DCfg();
    const c2 = $("s3dCanvas2D");
    const c3 = $("s3dCanvas3D");
    if (s.viewScope === "board") {
      if (c2) s.view2dMeta = Studio3D.drawOnBoard2D(c2, s.board, s.mesh, s.features, s.selectedIdx, cfg);
      if (c3) Studio3D.drawOnBoard3D(c3, s.board, s.mesh, s.features, s.cam, cfg);
    } else {
      if (c2) s.view2dMeta = Studio3D.drawContact2D(c2, s.mesh, s.features, s.selectedIdx);
      if (c3) Studio3D.drawMesh3D(c3, s.mesh, s.features, s.cam);
    }
  }

  function applyParsedE3DToStudio3D(parsed) {
    state.s3d.mesh = parsed.mesh;
    state.s3d.name = (parsed.element.name || "ELEMENT_E3D").replace(/\s+/g, "_").toUpperCase();
    state.s3d.mode = parsed.mode || "joint";
    state.s3d.viewScope = state.s3d.mode === "board" ? "board" : "part";
    state.s3d.hardwareCode = parsed.hardwareCode || "";
    state.s3d.features = parsed.features || [];
    state.s3d.selectedIdx = state.s3d.features.length ? 0 : -1;
    renderStudio3D();
  }

  function load3DFile(file) {
    if (!file) return;
    const ext = file.name.split(".").pop().toLowerCase();
    const reader = new FileReader();
    reader.onload = () => {
      try {
        if (ext === "e3d") {
          const parsed = Studio3D.parseE3D(String(reader.result), file.name, CmkEngine);
          applyParsedE3DToStudio3D(parsed);
          const b = parsed.mesh.bounds;
          const hw = parsed.hardware?.[0];
          const hwInfo = hw?.name ? `, okucie: ${hw.name}` : "";
          showToast(
            `Wczytano .E3D: ${file.name} (${b.sx.toFixed(1)}×${b.sy.toFixed(1)}×${b.sz.toFixed(1)} mm, formatek: ${parsed.boards.length}, obróbek: ${parsed.features.length}${hwInfo})`
          );
          return;
        }
        let mesh;
        if (ext === "stl") {
          mesh = Studio3D.parseSTL(reader.result, file.name);
        } else if (ext === "dae") {
          mesh = Studio3D.parseDAE(String(reader.result), file.name);
        } else {
          mesh = Studio3D.parseOBJ(String(reader.result), file.name);
        }
        state.s3d.mesh = mesh;
        state.s3d.name = file.name.replace(/\.(obj|stl|dae|e3d)$/i, "").replace(/\s+/g, "_").toUpperCase();
        state.s3d.features = [];
        state.s3d.selectedIdx = -1;
        state.s3d.viewScope = state.s3d.mode === "board" ? "board" : "part";
        renderStudio3D();
        showToast(`Wczytano model 3D: ${file.name} (${mesh.bounds.sx.toFixed(1)}×${mesh.bounds.sy.toFixed(1)}×${mesh.bounds.sz.toFixed(1)} mm). Kliknij „Zbliżenie na okucie”, aby dodać otwory.`);
      } catch (err) {
        showToast(`Błąd wczytywania 3D: ${err.message || err}`);
      }
    };
    if (ext === "stl") reader.readAsArrayBuffer(file);
    else reader.readAsText(file);
  }

  // ---------- THEME ----------
  function initTheme() {
    const saved = safeGet(THEME_KEY) || "light";
    document.documentElement.setAttribute("data-theme", saved);
    updateThemeBtn();
  }

  function toggleTheme() {
    const cur = document.documentElement.getAttribute("data-theme") || "light";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    safeSet(THEME_KEY, next);
    updateThemeBtn();
    drawEditorCanvas();
    drawBuilderCanvas();
    drawStudio3D();
  }

  function updateThemeBtn() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    $("themeToggleBtn").textContent = dark ? "Tryb jasny" : "Tryb ciemny";
  }

  // ---------- EVENTS ----------
  function bindEvents() {
    // Sidebar navigation
    document.querySelectorAll(".nav-item[data-page]").forEach(btn => {
      btn.addEventListener("click", () => navigate(btn.dataset.page));
    });
    $("mobileMenuBtn").addEventListener("click", () => {
      $("sidebar").classList.toggle("open");
      $("sidebarBackdrop").classList.toggle("open");
    });
    $("sidebarBackdrop").addEventListener("click", () => {
      $("sidebar").classList.remove("open");
      $("sidebarBackdrop").classList.remove("open");
    });
    $("themeToggleBtn").addEventListener("click", toggleTheme);

    // Topbar quick actions
    $("topQuickNewBtn").addEventListener("click", () => navigate("builder"));
    $("topQuickExportBtn").addEventListener("click", () => {
      const content = CmkEngine.serializeCmk(state.editor.doc || CmkEngine.parseCmk(state.editor.code));
      downloadFile(state.editor.filename || "MAKRO.CMK", content);
      showToast(`Pobrano ${state.editor.filename}`);
    });

    // Library controls
    $("libSearchInput").addEventListener("input", e => {
      state.libSearch = e.target.value;
      renderLibrary();
    });
    document.querySelectorAll("[data-lib-cat]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-lib-cat]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.libFilter = btn.dataset.libCat;
        renderLibrary();
      });
    });

    const dz = $("libDropzone");
    const fileInput = $("libFileInput");
    dz.addEventListener("click", () => fileInput.click());
    fileInput.addEventListener("change", e => {
      importCmkFiles(e.target.files);
      e.target.value = "";
    });
    dz.addEventListener("dragover", e => { e.preventDefault(); dz.classList.add("drag-over"); });
    dz.addEventListener("dragleave", () => dz.classList.remove("drag-over"));
    dz.addEventListener("drop", e => {
      e.preventDefault();
      dz.classList.remove("drag-over");
      importCmkFiles(e.dataTransfer.files);
    });

    $("libExportJsonBtn").addEventListener("click", () => {
      downloadFile("corpus_studio_biblioteka.json", JSON.stringify(state.library, null, 2), "application/json");
      showToast("Wyeksportowano kopię zapasową biblioteki (.json).");
    });
    $("libImportJsonBtn").addEventListener("click", () => $("libJsonInput").click());
    $("libJsonInput").addEventListener("change", e => {
      const f = e.target.files?.[0];
      if (!f) return;
      const r = new FileReader();
      r.onload = () => {
        try {
          const arr = JSON.parse(String(r.result));
          if (!Array.isArray(arr)) throw new Error();
          state.library = arr;
          saveLibrary();
          renderLibrary();
          showToast(`Wczytano ${arr.length} makr z pliku kopii.`);
        } catch (_) {
          showToast("Nieprawidłowy plik kopii JSON.");
        }
      };
      r.readAsText(f);
      e.target.value = "";
    });

    $("libraryGrid").addEventListener("click", e => {
      const openBtn = e.target.closest("[data-lib-open]");
      if (openBtn) return openMacroInEditor(openBtn.dataset.libOpen);

      const dlBtn = e.target.closest("[data-lib-dl]");
      if (dlBtn) {
        const m = state.library.find(x => x.id === dlBtn.dataset.libDl);
        if (m) {
          downloadFile(m.filename, m.code.replace(/\r?\n/g, "\r\n"));
          showToast(`Pobrano ${m.filename}`);
        }
        return;
      }

      const dupBtn = e.target.closest("[data-lib-dup]");
      if (dupBtn) {
        const m = state.library.find(x => x.id === dupBtn.dataset.libDup);
        if (m) {
          const copy = {
            ...m,
            id: "dup-" + Date.now(),
            name: m.name + " (Kopia)",
            filename: m.filename.replace(/\.cmk$/i, "_KOPIA.CMK"),
            category: "wlasne",
            board: { ...(m.board || { w: 396, h: 470, t: 18 }) },
          };
          state.library.unshift(copy);
          saveLibrary();
          renderLibrary();
          showToast("Utworzono kopię makra.");
        }
        return;
      }

      const delBtn = e.target.closest("[data-lib-del]");
      if (delBtn) {
        state.library = state.library.filter(x => x.id !== delBtn.dataset.libDel);
        saveLibrary();
        renderLibrary();
        showToast("Usunięto makro z biblioteki.");
      }
    });

    // Editor board inputs
    const onBoardChange = () => {
      state.editor.board.w = Math.max(50, parseFloat($("edBoardW").value) || 396);
      state.editor.board.h = Math.max(50, parseFloat($("edBoardH").value) || 470);
      state.editor.board.t = Math.max(4, parseFloat($("edBoardT").value) || 18);
      updateEditorComputed();
    };
    ["edBoardW", "edBoardH", "edBoardT"].forEach(id => $(id).addEventListener("input", onBoardChange));

    document.querySelectorAll("[data-board-preset]").forEach(btn => {
      btn.addEventListener("click", () => {
        const [w, h, t] = btn.dataset.boardPreset.split(",").map(Number);
        state.editor.board = { w, h, t };
        $("edBoardW").value = w;
        $("edBoardH").value = h;
        $("edBoardT").value = t;
        updateEditorComputed();
      });
    });

    $("edFilenameInput").addEventListener("input", e => {
      state.editor.filename = e.target.value;
      updateSidebarBadges();
    });

    // Editor variables dynamic binding
    $("edVarList").addEventListener("input", e => {
      const rangeIdx = e.target.dataset.varRange;
      const inputIdx = e.target.dataset.varIdx;
      const idx = rangeIdx !== undefined ? Number(rangeIdx) : inputIdx !== undefined ? Number(inputIdx) : -1;
      if (idx < 0 || !state.editor.doc.vars[idx]) return;
      state.editor.doc.vars[idx].value = e.target.value;
      if (rangeIdx !== undefined) {
        const numInput = $(`edvar-${idx}`);
        if (numInput) numInput.value = e.target.value;
      } else {
        const slider = $("edVarList").querySelector(`[data-var-range="${idx}"]`);
        if (slider && !isNaN(parseFloat(e.target.value))) slider.value = parseFloat(e.target.value);
      }
      state.editor.code = CmkEngine.serializeCmk(state.editor.doc);
      $("edRawCode").value = state.editor.code.replace(/\r\n/g, "\n");
      updateEditorComputed();
    });

    $("edRawCode").addEventListener("input", e => {
      state.editor.code = e.target.value;
      state.editor.doc = CmkEngine.parseCmk(e.target.value);
      renderEditorVars();
      updateEditorComputed();
    });

    // View mode switch (2D / Section / 3D)
    document.querySelectorAll("[data-view-mode]").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelectorAll("[data-view-mode]").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        state.editor.viewMode = btn.dataset.viewMode;
        drawEditorCanvas();
      });
    });

    // 3D drag orbit
    let dragging = false, lastX = 0, lastY = 0;
    const edCanvas = $("editorCanvas");
    edCanvas.addEventListener("pointerdown", e => {
      if (state.editor.viewMode !== "3d") return;
      dragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
      edCanvas.setPointerCapture(e.pointerId);
    });
    edCanvas.addEventListener("pointermove", e => {
      if (!dragging) return;
      state.editor.cam.yaw += (e.clientX - lastX) * 0.01;
      state.editor.cam.pitch = Math.max(0.15, Math.min(1.45, state.editor.cam.pitch + (e.clientY - lastY) * 0.008));
      lastX = e.clientX;
      lastY = e.clientY;
      drawEditorCanvas();
    });
    edCanvas.addEventListener("pointerup", () => { dragging = false; });

    // Save / Export buttons in Editor
    $("edSaveLibBtn").addEventListener("click", () => {
      const code = CmkEngine.serializeCmk(state.editor.doc);
      const existing = state.library.find(m => m.id === state.activeMacroId);
      if (existing) {
        existing.filename = state.editor.filename;
        existing.code = code;
        existing.board = { ...state.editor.board };
      } else {
        const newItem = {
          id: "ed-" + Date.now(),
          name: state.editor.filename.replace(/\.cmk$/i, ""),
          filename: state.editor.filename,
          category: "wlasne",
          description: "Zapisane z Edytora .CMK",
          board: { ...state.editor.board },
          code,
        };
        state.library.unshift(newItem);
        state.activeMacroId = newItem.id;
      }
      saveLibrary();
      showToast("Zapisano zmiany w Bibliotece Makr.");
    });

    $("edDownloadCmkBtn").addEventListener("click", () => {
      const code = CmkEngine.serializeCmk(state.editor.doc);
      downloadFile(state.editor.filename || "MAKRO.CMK", code);
      showToast(`Pobrano ${state.editor.filename} (CRLF)`);
    });

    $("edDownloadDxfBtn").addEventListener("click", () => {
      const { ops } = CmkEngine.extractOperations(state.editor.doc, state.editor.board);
      const dxf = CmkEngine.buildDxf(ops, state.editor.board);
      const dxfName = (state.editor.filename || "MAKRO").replace(/\.cmk$/i, "") + ".dxf";
      downloadFile(dxfName, dxf);
      showToast(`Wyeksportowano ${dxfName} (R12 mm)`);
    });

    // Builder events
    ["bldName", "bldFilename", "bldHardware"].forEach(id => {
      $(id).addEventListener("input", () => {
        state.builder.name = $("bldName").value;
        state.builder.filename = $("bldFilename").value;
        state.builder.hardwareCode = $("bldHardware").value;
        updateBuilderOutput();
      });
    });
    ["bldBoardW", "bldBoardH", "bldBoardT"].forEach(id => {
      $(id).addEventListener("input", () => {
        state.builder.board.w = Math.max(50, parseFloat($("bldBoardW").value) || 396);
        state.builder.board.h = Math.max(50, parseFloat($("bldBoardH").value) || 470);
        state.builder.board.t = Math.max(4, parseFloat($("bldBoardT").value) || 18);
        drawBuilderCanvas();
      });
    });

    $("bldAddPocketBtn").addEventListener("click", () => {
      state.builder.ops.push({
        id: "op-" + Date.now(), type: "POCKET", label: "Kieszen_" + (state.builder.ops.length + 1),
        w: 79.5, h: 27.5, r: 7, depthMode: "through", depth: 12,
        xRule: "right", xOffset: 37, yRule: "center", yOffset: 100, side: 0,
      });
      renderBuilder();
    });
    $("bldAddDrillBtn").addEventListener("click", () => {
      state.builder.ops.push({
        id: "op-" + Date.now(), type: "DRILL", label: "Wiercenie_" + (state.builder.ops.length + 1),
        w: 35, h: 35, r: 0, depthMode: "blind", depth: 13,
        xRule: "left", xOffset: 22.5, yRule: "bottom", yOffset: 100, side: 1,
      });
      renderBuilder();
    });
    $("bldAddSawBtn").addEventListener("click", () => {
      state.builder.ops.push({
        id: "op-" + Date.now(), type: "SAW", label: "Nuta_" + (state.builder.ops.length + 1),
        w: 4, h: 4, r: 0, depthMode: "blind", depth: 8,
        xRule: "left", xOffset: 18, yRule: "bottom", yOffset: 0, side: 1,
      });
      renderBuilder();
    });

    $("builderOpsList").addEventListener("input", e => {
      const idx = e.target.dataset.bopIdx;
      const field = e.target.dataset.bopField;
      if (idx === undefined || !field) return;
      const op = state.builder.ops[Number(idx)];
      if (!op) return;
      const numFields = ["w", "h", "r", "depth", "xOffset", "yOffset", "side"];
      op[field] = numFields.includes(field) ? (parseFloat(e.target.value) || 0) : e.target.value;
      if (field === "xRule" || field === "yRule" || field === "depthMode") {
        renderBuilder();
      } else {
        updateBuilderOutput();
      }
    });
    $("builderOpsList").addEventListener("click", e => {
      const del = e.target.closest("[data-bop-del]");
      if (del) {
        state.builder.ops.splice(Number(del.dataset.bopDel), 1);
        renderBuilder();
      }
    });

    $("bldSaveOpenBtn").addEventListener("click", () => {
      const code = generateBuilderCode().replace(/\n/g, "\r\n");
      const filename = (state.builder.filename || "NOWE_MAKRO.CMK").replace(/\s+/g, "_");
      const item = {
        id: "bld-" + Date.now(),
        name: state.builder.name || "Nowe Makro",
        filename: filename.toUpperCase().endsWith(".CMK") ? filename : filename + ".CMK",
        category: "wlasne",
        description: `Utworzone w Kreatorze (${state.builder.ops.length} operacji).`,
        board: { ...state.builder.board },
        code,
      };
      state.library.unshift(item);
      saveLibrary();
      showToast("Zapisano makro w Bibliotece i otwarto w Edytorze.");
      openMacroInEditor(item.id);
    });

    $("bldDownloadBtn").addEventListener("click", () => {
      const code = generateBuilderCode().replace(/\n/g, "\r\n");
      const filename = state.builder.filename || "NOWE_MAKRO.CMK";
      downloadFile(filename, code);
      showToast(`Pobrano ${filename}`);
    });

    // Hardware Configurator
    const syncHwOpts = () => {
      state.hwOpts.frontType = $("hwFrontType").value;
      state.hwOpts.edge = $("hwEdge").value;
      state.hwOpts.gapNak = parseFloat($("hwGapNak").value) || 37;
      state.hwOpts.gapBlizn = parseFloat($("hwGapBlizn").value) || 27;
    };
    ["hwFrontType", "hwEdge", "hwGapNak", "hwGapBlizn"].forEach(id => $(id).addEventListener("input", syncHwOpts));

    $("hardwareGrid").addEventListener("click", e => {
      const openBtn = e.target.closest("[data-hw-open]");
      const saveBtn = e.target.closest("[data-hw-save]");
      const dlBtn = e.target.closest("[data-hw-dl]");
      const id = openBtn?.dataset.hwOpen || saveBtn?.dataset.hwSave || dlBtn?.dataset.hwDl;
      if (!id) return;
      const hw = CorpusPresets.HARDWARE_CATALOG.find(x => x.id === id);
      if (!hw) return;
      const code = hw.generate(state.hwOpts);
      const fname = hw.code + "_AUTO.CMK";

      if (dlBtn) {
        downloadFile(fname, code.replace(/\n/g, "\r\n"));
        showToast(`Pobrano ${fname}`);
      } else if (saveBtn) {
        state.library.unshift({
          id: "hw-" + Date.now(),
          name: hw.title,
          filename: fname,
          category: "wlasne",
          description: hw.description,
          board: { w: 396, h: 470, t: 18 },
          code,
        });
        saveLibrary();
        showToast(`Dodano ${fname} do Biblioteki.`);
      } else if (openBtn) {
        state.activeMacroId = null;
        state.editor.name = hw.title;
        state.editor.filename = fname;
        state.editor.board = { w: 396, h: 470, t: 18 };
        loadCodeIntoEditor(code, true);
        updateSidebarBadges();
        navigate("editor");
      }
    });

    // Formula Sandbox
    const syncSandbox = () => {
      state.sandbox.expr = $("sbExpr").value;
      state.sandbox.w = parseFloat($("sbW").value) || 0;
      state.sandbox.h = parseFloat($("sbH").value) || 0;
      state.sandbox.t = parseFloat($("sbT").value) || 0;
      state.sandbox.typ_frontu = parseFloat($("sbFront").value) || 0;
      state.sandbox.krawedz = parseFloat($("sbEdge").value) || 0;
      evalSandbox();
    };
    ["sbExpr", "sbW", "sbH", "sbT", "sbFront", "sbEdge"].forEach(id => $(id).addEventListener("input", syncSandbox));
    document.querySelectorAll("[data-sb-sample]").forEach(btn => {
      btn.addEventListener("click", () => {
        $("sbExpr").value = btn.dataset.sbSample;
        syncSandbox();
      });
    });

    // Studio 3D -> Makro events
    const s3dDz = $("s3dDropzone");
    const s3dInput = $("s3dFileInput");
    s3dDz.addEventListener("click", e => {
      if (e.target.closest("button")) return;
      s3dInput.click();
    });
    s3dInput.addEventListener("change", e => {
      if (e.target.files?.[0]) load3DFile(e.target.files[0]);
      e.target.value = "";
    });
    s3dDz.addEventListener("dragover", e => { e.preventDefault(); s3dDz.classList.add("drag-over"); });
    s3dDz.addEventListener("dragleave", () => s3dDz.classList.remove("drag-over"));
    s3dDz.addEventListener("drop", e => {
      e.preventDefault();
      s3dDz.classList.remove("drag-over");
      if (e.dataTransfer.files?.[0]) load3DFile(e.dataTransfer.files[0]);
    });

    $("s3dDemoLegBtn").addEventListener("click", () => {
      state.s3d.mesh = Studio3D.createDemoLegMesh();
      state.s3d.name = "NOZKA_NIESTANDARDOWA";
      state.s3d.mode = "joint";
      state.s3d.viewScope = "part";
      state.s3d.board = { w: 300, h: 300, t: 18 };
      state.s3d.hardwareCode = "";
      state.s3d.features = [
        { type: "POCKET", label: "Otwor_srodkowy", x: 0, y: 0, w: 16, h: 16, r: 8, depth: 13, through: false, cut: 1 },
        { type: "DRILL", label: "Wkret_1", x: -18, y: -18, dia: 3, depth: 1.5, through: false },
        { type: "DRILL", label: "Wkret_2", x: 18, y: -18, dia: 3, depth: 1.5, through: false },
        { type: "DRILL", label: "Wkret_3", x: -18, y: 18, dia: 3, depth: 1.5, through: false },
        { type: "DRILL", label: "Wkret_4", x: 18, y: 18, dia: 3, depth: 1.5, through: false },
      ];
      state.s3d.selectedIdx = 0;
      renderStudio3D();
    });

    $("s3dDemoLockBtn").addEventListener("click", () => {
      state.s3d.mesh = Studio3D.createDemoLockMesh();
      state.s3d.name = "ZAMEK_LEHMANN_3D";
      state.s3d.mode = "board";
      state.s3d.placement = "edge_dual";
      state.s3d.frontType = 0;
      state.s3d.edge = 1;
      state.s3d.gapNak = 37;
      state.s3d.gapBlizn = 27;
      state.s3d.offsetY = 0;
      state.s3d.board = { w: 396, h: 470, t: 18 };
      state.s3d.viewScope = "board";
      state.s3d.hardwareCode = "ZAMEK_SZYFROWY_L";
      state.s3d.features = [
        { type: "POCKET", label: "Wyciecie_Lehmann", x: 0, y: 0, w: 79.5, h: 27.5, r: 7, depth: 18.5, through: true, cut: 1 },
      ];
      state.s3d.selectedIdx = 0;
      renderStudio3D();
    });

    document.querySelectorAll("[data-s3d-view]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.s3d.viewScope = btn.dataset.s3dView;
        renderStudio3D();
      });
    });

    $("s3dRotXBtn").addEventListener("click", () => { ensureS3DMesh(); state.s3d.mesh = Studio3D.rotateMesh(state.s3d.mesh, "x"); renderStudio3D(); });
    $("s3dRotYBtn").addEventListener("click", () => { ensureS3DMesh(); state.s3d.mesh = Studio3D.rotateMesh(state.s3d.mesh, "y"); renderStudio3D(); });
    $("s3dRotZBtn").addEventListener("click", () => { ensureS3DMesh(); state.s3d.mesh = Studio3D.rotateMesh(state.s3d.mesh, "z"); renderStudio3D(); });
    $("s3dScale10Btn").addEventListener("click", () => { ensureS3DMesh(); state.s3d.mesh = Studio3D.scaleMesh(state.s3d.mesh, 10); renderStudio3D(); showToast("Przeskalowano ×10 (cm → mm)"); });
    $("s3dScale1000Btn").addEventListener("click", () => { ensureS3DMesh(); state.s3d.mesh = Studio3D.scaleMesh(state.s3d.mesh, 1000); renderStudio3D(); showToast("Przeskalowano ×1000 (m → mm)"); });

    $("s3dSnapSelect").addEventListener("change", e => { state.s3d.snap = parseFloat(e.target.value) || 1; });
    $("s3dMacroName").addEventListener("input", e => { state.s3d.name = e.target.value; updateStudio3DCode(); });
    $("s3dMode").addEventListener("change", e => {
      state.s3d.mode = e.target.value;
      renderStudio3D();
    });
    $("s3dHardwareCode").addEventListener("input", e => { state.s3d.hardwareCode = e.target.value; updateStudio3DCode(); });

    const syncS3DBoard = () => {
      state.s3d.board.w = Math.max(40, parseFloat($("s3dBoardW").value) || 396);
      state.s3d.board.h = Math.max(40, parseFloat($("s3dBoardH").value) || 470);
      state.s3d.board.t = Math.max(4, parseFloat($("s3dBoardT").value) || 18);
      renderStudio3D();
    };
    ["s3dBoardW", "s3dBoardH", "s3dBoardT"].forEach(id => $(id).addEventListener("input", syncS3DBoard));
    document.querySelectorAll("[data-s3d-board]").forEach(btn => {
      btn.addEventListener("click", () => {
        const [w, h, t] = btn.dataset.s3dBoard.split(",").map(Number);
        state.s3d.board = { w, h, t };
        renderStudio3D();
      });
    });

    $("s3dPlacement").addEventListener("change", e => {
      const next = e.target.value;
      if (next === "custom") {
        ensureS3DMesh();
        const curPos = Studio3D.computeMountPosition(getS3DCfg(), state.s3d.mesh, state.s3d.features, state.s3d.board);
        state.s3d.customX = Math.round(curPos.mx * 10) / 10;
        state.s3d.customY = Math.round(curPos.my * 10) / 10;
      }
      state.s3d.placement = next;
      renderStudio3D();
    });
    $("s3dFrontType").addEventListener("change", e => { state.s3d.frontType = parseInt(e.target.value, 10) || 0; renderStudio3D(); });
    $("s3dEdge").addEventListener("change", e => { state.s3d.edge = parseInt(e.target.value, 10) || 0; renderStudio3D(); });
    $("s3dGapNak").addEventListener("input", e => { state.s3d.gapNak = parseFloat(e.target.value) || 0; updateStudio3DCode(); drawStudio3D(); });
    $("s3dGapBlizn").addEventListener("input", e => { state.s3d.gapBlizn = parseFloat(e.target.value) || 0; updateStudio3DCode(); drawStudio3D(); });
    $("s3dOffsetY").addEventListener("input", e => { state.s3d.offsetY = parseFloat(e.target.value) || 0; updateStudio3DCode(); drawStudio3D(); });
    $("s3dCustomX").addEventListener("input", e => { state.s3d.customX = parseFloat(e.target.value) || 0; updateStudio3DCode(); drawStudio3D(); });
    $("s3dCustomY").addEventListener("input", e => { state.s3d.customY = parseFloat(e.target.value) || 0; updateStudio3DCode(); drawStudio3D(); });

    $("s3dToolThrough").addEventListener("change", e => {
      state.s3d.toolThrough = Boolean(e.target.checked);
      renderStudio3D();
    });

    document.querySelectorAll("[data-s3d-tool]").forEach(btn => {
      btn.addEventListener("click", () => {
        state.s3d.tool = btn.dataset.s3dTool;
        renderStudio3D();
      });
    });

    function addS3DFeatureAt(x, y) {
      const snap = state.s3d.snap || 1;
      const sx = Math.round(x / snap) * snap || 0;
      const sy = Math.round(y / snap) * snap || 0;
      const through = Boolean(state.s3d.toolThrough);
      if (state.s3d.tool === "DRILL") {
        state.s3d.features.push({
          type: "DRILL",
          label: `Otwor_${state.s3d.features.length + 1}`,
          x: sx,
          y: sy,
          dia: parseFloat($("s3dToolDia").value) || 5,
          depth: parseFloat($("s3dToolDepth").value) || 12,
          through,
        });
      } else {
        state.s3d.features.push({
          type: "POCKET",
          label: `Kieszen_${state.s3d.features.length + 1}`,
          x: sx,
          y: sy,
          w: parseFloat($("s3dToolPW").value) || 79.5,
          h: parseFloat($("s3dToolPH").value) || 27.5,
          r: parseFloat($("s3dToolPR").value) || 7,
          depth: parseFloat($("s3dToolPD").value) || 18.5,
          through,
          cut: 1,
        });
      }
      state.s3d.selectedIdx = state.s3d.features.length - 1;
      renderStudio3D();
    }

    $("s3dCanvas2D").addEventListener("click", e => {
      const rect = e.currentTarget.getBoundingClientRect();
      const px = e.clientX - rect.left;
      const py = e.clientY - rect.top;
      const m = state.s3d.view2dMeta;
      const snap = state.s3d.snap || 1;

      if (state.s3d.viewScope === "board" && m && m.ox !== undefined) {
        const bx = (px - m.ox) / m.scale;
        const by = (m.oy + m.bh - py) / m.scale;
        if (state.s3d.mode === "board") {
          const cx = Math.max(0, Math.min(state.s3d.board.w, Math.round(bx / snap) * snap));
          const cy = Math.max(0, Math.min(state.s3d.board.h, Math.round(by / snap) * snap));
          const switched = state.s3d.placement !== "custom";
          state.s3d.placement = "custom";
          state.s3d.customX = cx;
          state.s3d.customY = cy;
          renderStudio3D();
          if (switched) {
            showToast(`Przełączono na własną pozycję na formatce (X=${cx}, Y=${cy} mm).`);
          }
        } else {
          addS3DFeatureAt(bx - m.mx, by - m.my);
        }
        return;
      }

      const wx = (px - m.cx) / m.scale;
      const wy = (m.cy - py) / m.scale;
      addS3DFeatureAt(wx, wy);
    });

    // 3D Orbit on Studio 3D canvas
    let s3dDrag = false, s3dLX = 0, s3dLY = 0;
    const s3dC3 = $("s3dCanvas3D");
    s3dC3.addEventListener("pointerdown", e => {
      s3dDrag = true; s3dLX = e.clientX; s3dLY = e.clientY;
      s3dC3.setPointerCapture(e.pointerId);
    });
    s3dC3.addEventListener("pointermove", e => {
      if (!s3dDrag) return;
      state.s3d.cam.yaw += (e.clientX - s3dLX) * 0.01;
      state.s3d.cam.pitch = Math.max(-1.2, Math.min(1.4, state.s3d.cam.pitch + (e.clientY - s3dLY) * 0.008));
      s3dLX = e.clientX; s3dLY = e.clientY;
      drawStudio3D();
    });
    s3dC3.addEventListener("pointerup", () => { s3dDrag = false; });

    $("s3dAddCenterBtn").addEventListener("click", () => addS3DFeatureAt(0, 0));
    $("s3dMirrorXBtn").addEventListener("click", () => {
      const f = state.s3d.features[state.s3d.selectedIdx];
      if (!f) return showToast("Najpierw zaznacz obróbkę z listy.");
      state.s3d.features.push({ ...f, x: -f.x, label: (f.label || "Obr") + "_L/P" });
      state.s3d.selectedIdx = state.s3d.features.length - 1;
      renderStudio3D();
    });
    $("s3dMirrorYBtn").addEventListener("click", () => {
      const f = state.s3d.features[state.s3d.selectedIdx];
      if (!f) return showToast("Najpierw zaznacz obróbkę z listy.");
      state.s3d.features.push({ ...f, y: -f.y, label: (f.label || "Obr") + "_G/D" });
      state.s3d.selectedIdx = state.s3d.features.length - 1;
      renderStudio3D();
    });
    $("s3dClearBtn").addEventListener("click", () => {
      state.s3d.features = [];
      state.s3d.selectedIdx = -1;
      renderStudio3D();
    });

    $("s3dFeatureList").addEventListener("click", e => {
      const del = e.target.closest("[data-s3d-del]");
      if (del) {
        state.s3d.features.splice(Number(del.dataset.s3dDel), 1);
        state.s3d.selectedIdx = Math.min(state.s3d.selectedIdx, state.s3d.features.length - 1);
        renderStudio3D();
        return;
      }
      const row = e.target.closest("[data-s3d-select]");
      if (row && !e.target.closest("input") && !e.target.closest("label")) {
        state.s3d.selectedIdx = Number(row.dataset.s3dSelect);
        renderStudio3D();
      }
    });
    $("s3dFeatureList").addEventListener("change", e => {
      const idx = e.target.dataset.s3dFidx;
      const field = e.target.dataset.s3dField;
      if (idx === undefined || field !== "through") return;
      const f = state.s3d.features[Number(idx)];
      if (!f) return;
      f.through = Boolean(e.target.checked);
      renderStudio3D();
    });
    $("s3dFeatureList").addEventListener("input", e => {
      const idx = e.target.dataset.s3dFidx;
      const field = e.target.dataset.s3dField;
      if (idx === undefined || !field || field === "through") return;
      const f = state.s3d.features[Number(idx)];
      if (!f) return;
      f[field] = field === "label" ? e.target.value : (parseFloat(e.target.value) || 0);
      updateStudio3DCode();
      drawStudio3D();
    });

    $("s3dSaveOpenBtn").addEventListener("click", () => {
      ensureS3DMesh();
      const s = state.s3d;
      const code = Studio3D.generateCmkFromFeatures(getS3DCfg(), s.mesh, s.features);
      const fname = (s.name || "OKUCIE_3D").replace(/\s+/g, "_").toUpperCase() + ".CMK";
      const item = {
        id: "s3d-" + Date.now(),
        name: `${s.name} (z modelu 3D)`,
        filename: fname,
        category: "wlasne",
        description: `Wygenerowane w Studio 3D z modelu ${s.mesh.name} (${s.features.length} obróbek, zmienne w [VARIJABLE]).`,
        board: s.mode === "joint"
          ? { w: Math.max(60, Math.round(s.mesh.bounds.sx)), h: Math.max(60, Math.round(s.mesh.bounds.sy)), t: s.board.t || 18 }
          : { ...s.board },
        code: code.replace(/\n/g, "\r\n"),
      };
      state.library.unshift(item);
      saveLibrary();
      showToast(`Zapisano ${fname} w Bibliotece i otwarto w Edytorze.`);
      openMacroInEditor(item.id);
    });

    $("s3dDownloadCmkBtn").addEventListener("click", () => {
      ensureS3DMesh();
      const s = state.s3d;
      const code = Studio3D.generateCmkFromFeatures(getS3DCfg(), s.mesh, s.features);
      const fname = (s.name || "OKUCIE_3D").replace(/\s+/g, "_").toUpperCase() + ".CMK";
      downloadFile(fname, code.replace(/\n/g, "\r\n"));
      showToast(`Pobrano ${fname} (wszystkie wymiary jako zmienne [VARIJABLE])`);
    });

    $("s3dDownloadE3dBtn").addEventListener("click", () => {
      ensureS3DMesh();
      const s = state.s3d;
      const cfg = getS3DCfg();
      const code = Studio3D.generateCmkFromFeatures(cfg, s.mesh, s.features);
      const e3d = Studio3D.exportCorpusE3D(cfg, s.mesh, s.features, code, CmkEngine);
      const fname = (s.name || "ELEMENT_3D").replace(/\s+/g, "_").toUpperCase() + ".E3D";
      downloadFile(fname, e3d, "application/xml;charset=utf-8");
      showToast(`Pobrano ${fname} (element Corpus z makrem i zmiennymi)`);
    });

    $("s3dDownloadDaeBtn").addEventListener("click", () => {
      ensureS3DMesh();
      const dae = Studio3D.exportCorpusDae(state.s3d.mesh);
      const fname = (state.s3d.name || "MODEL_3D").replace(/\s+/g, "_").toUpperCase() + ".dae";
      downloadFile(fname, dae, "model/vnd.collada+xml");
      showToast(`Pobrano ${fname} (COLLADA mm dla Corpus 2026)`);
    });

    $("s3dDownloadDxfBtn").addEventListener("click", () => {
      ensureS3DMesh();
      const s = state.s3d;
      const cfg = getS3DCfg();
      const board = s.mode === "board"
        ? { ...s.board }
        : { w: Math.max(20, s.mesh.bounds.sx), h: Math.max(20, s.mesh.bounds.sy), t: s.board.t || 18 };
      const pos = s.mode === "board"
        ? Studio3D.computeMountPosition(cfg, s.mesh, s.features, board)
        : { mx: board.w / 2, my: board.h / 2 };
      const ops = s.features.map(f => {
        const d = f.through ? board.t + 0.5 : f.depth;
        return f.type === "DRILL"
          ? { type: "DRILL", x: pos.mx + f.x, y: pos.my + f.y, dia: f.dia, d }
          : { type: "POCKET", x: pos.mx + f.x, y: pos.my + f.y, w: f.w, h: f.h, r: f.r, d };
      });
      const dxf = CmkEngine.buildDxf(ops, board);
      const fname = (s.name || "MODEL_3D").replace(/\s+/g, "_").toUpperCase() + ".dxf";
      downloadFile(fname, dxf);
      showToast(`Wyeksportowano ${fname}`);
    });

    window.addEventListener("resize", () => {
      drawEditorCanvas();
      drawBuilderCanvas();
      drawStudio3D();
    });
  }

  function init() {
    initTheme();
    loadLibrary();
    const first = state.library[0];
    if (first) {
      state.activeMacroId = first.id;
      state.editor.name = first.name;
      state.editor.filename = first.filename;
      state.editor.board = { ...(first.board || { w: 396, h: 470, t: 18 }) };
      state.editor.code = first.code;
      state.editor.doc = CmkEngine.parseCmk(first.code);
    }
    bindEvents();
    updateSidebarBadges();
    navigate("library");
  }

  return { init, navigate, state };
})();

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", () => CorpusApp.init());
} else {
  CorpusApp.init();
}
