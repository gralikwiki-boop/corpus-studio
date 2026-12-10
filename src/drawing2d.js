/* ==========================================================================
   Corpus Studio — Rysunek 2D -> 3D (Calibrated CAD Tracer, Offline CV & Gemini AI)
   Converts pasted/uploaded technical drawings into 3D meshes and CNC features
   ========================================================================== */

const Drawing2D = (() => {
  function clamp(v, min, max) {
    return Math.max(min, Math.min(max, v));
  }

  function roundTo(v, step = 0.1) {
    return Math.round(v / step) * step || 0;
  }

  function normalizePoly2d(poly) {
    if (!Array.isArray(poly)) return [];
    return poly.map(p => (Array.isArray(p) ? [Number(p[0]) || 0, Number(p[1]) || 0] : [Number(p?.x) || 0, Number(p?.y) || 0]));
  }

  // ---------- 2D Shape -> 3D Mesh Builder ----------
  function makeRoundedRectPoly(w, h, r, segsPerCorner = 6) {
    const hw = w / 2;
    const hh = h / 2;
    const cr = clamp(r, 0, Math.min(hw, hh));
    if (cr < 0.05) {
      return [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
    }
    const pts = [];
    const corners = [
      { cx: hw - cr, cy: hh - cr, a0: 0, a1: Math.PI / 2 },
      { cx: -hw + cr, cy: hh - cr, a0: Math.PI / 2, a1: Math.PI },
      { cx: -hw + cr, cy: -hh + cr, a0: Math.PI, a1: Math.PI * 1.5 },
      { cx: hw - cr, cy: -hh + cr, a0: Math.PI * 1.5, a1: Math.PI * 2 },
    ];
    for (const c of corners) {
      for (let i = 0; i <= segsPerCorner; i++) {
        const a = c.a0 + ((c.a1 - c.a0) * i) / segsPerCorner;
        const px = c.cx + Math.cos(a) * cr;
        const py = c.cy + Math.sin(a) * cr;
        const prev = pts[pts.length - 1];
        if (!prev || Math.hypot(px - prev[0], py - prev[1]) > 1e-4) {
          pts.push([px, py]);
        }
      }
    }
    if (pts.length > 1 && Math.hypot(pts[0][0] - pts[pts.length - 1][0], pts[0][1] - pts[pts.length - 1][1]) <= 1e-4) {
      pts.pop();
    }
    return pts;
  }

  function makeEllipsePoly(w, h, segs = 32) {
    const rx = w / 2;
    const ry = h / 2;
    const pts = [];
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      pts.push([Math.cos(a) * rx, Math.sin(a) * ry]);
    }
    return pts;
  }

  function fallbackMakeBoxMesh(cx, cy, z0, sx, sy, sz, verts, tris) {
    const b = verts.length;
    const x0 = cx - sx / 2, x1 = cx + sx / 2;
    const y0 = cy - sy / 2, y1 = cy + sy / 2;
    const z1 = z0 + sz;
    verts.push(
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
    );
    const f = [
      [0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7],
      [0, 1, 5], [0, 5, 4], [2, 3, 7], [2, 7, 6],
      [0, 4, 7], [0, 7, 3], [1, 2, 6], [1, 6, 5],
    ];
    f.forEach(([a, c, d]) => tris.push([b + a, b + c, b + d]));
  }

  function fallbackNormalize(name, verts, tris) {
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [x, y, z] of verts) {
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const outV = verts.map(([x, y, z]) => [x - cx, y - cy, z - minZ]);
    return {
      name,
      verts: outV,
      tris,
      bounds: {
        minX: minX - cx, maxX: maxX - cx,
        minY: minY - cy, maxY: maxY - cy,
        minZ: 0, maxZ: maxZ - minZ,
        sx: Math.max(0.1, maxX - minX),
        sy: Math.max(0.1, maxY - minY),
        sz: Math.max(0.1, maxZ - minZ),
      },
    };
  }

  function buildMeshFromDrawing(spec, studio3dRef = null) {
    const s3d = studio3dRef || (typeof Studio3D !== "undefined" ? Studio3D : null);
    const name = (spec.name || "RYSUNEK_3D").trim();
    const w = Math.max(2, Number(spec.width) || 60);
    const h = Math.max(2, Number(spec.height) || 60);
    const z = Math.max(1, Number(spec.depthZ) || 18);
    const r = clamp(Number(spec.cornerR) || 0, 0, Math.min(w, h) / 2);
    const shape = spec.shape || "rect";

    const verts = [];
    const tris = [];

    const extrude = s3d?.addExtrudedPolygonMesh;
    const boxFn = s3d?.makeBoxMesh || fallbackMakeBoxMesh;
    const cylFn = s3d?.makeCylinderMesh;
    const normFn = s3d?.normalizeMesh || fallbackNormalize;

    let poly = null;
    if (shape === "polygon" && Array.isArray(spec.polygon) && spec.polygon.length >= 3) {
      poly = normalizePoly2d(spec.polygon);
    } else if (shape === "circle") {
      poly = makeEllipsePoly(w, h, 32);
    } else if (shape === "rounded" && r > 0.05) {
      poly = makeRoundedRectPoly(w, h, r, 6);
    }

    if (poly && extrude) {
      extrude(poly, (px, py, isTop) => [px, py, isTop ? z : 0], verts, tris);
    } else if (poly) {
      // Simple fallback extrusion if Studio3D wasn't loaded
      const n = poly.length;
      const botB = verts.length;
      poly.forEach(([px, py]) => verts.push([px, py, 0]));
      const topB = verts.length;
      poly.forEach(([px, py]) => verts.push([px, py, z]));
      const cBot = verts.length; verts.push([0, 0, 0]);
      const cTop = verts.length; verts.push([0, 0, z]);
      for (let i = 0; i < n; i++) {
        const ni = (i + 1) % n;
        tris.push([cBot, botB + ni, botB + i], [cTop, topB + i, topB + ni]);
        tris.push([botB + i, botB + ni, topB + ni], [botB + i, topB + ni, topB + i]);
      }
    } else {
      boxFn(0, 0, 0, w, h, z, verts, tris);
    }

    if (Array.isArray(spec.extraLayers)) {
      for (const layer of spec.extraLayers) {
        if (!layer) continue;
        const lx = Number(layer.x) || 0;
        const ly = Number(layer.y) || 0;
        const lz0 = Number(layer.z0) || 0;
        const ld = Math.max(0.5, Number(layer.d) || 5);
        if (layer.kind === "cylinder" && cylFn) {
          cylFn(lx, ly, lz0, Math.max(0.5, Number(layer.r) || 5), ld, 18, verts, tris);
        } else {
          boxFn(lx, ly, lz0, Math.max(1, Number(layer.w) || 10), Math.max(1, Number(layer.h) || 10), ld, verts, tris);
        }
      }
    }

    return normFn(name, verts, tris);
  }

  // ---------- Pure-JS Offline Computer Vision Detector ----------
  function detectFeaturesFromImageData(imageData, pxPerMm, originPx) {
    if (!imageData || !imageData.data || !imageData.width || !imageData.height) {
      return { suggestedSize: null, features: [] };
    }
    const srcW = imageData.width;
    const srcH = imageData.height;
    const src = imageData.data;

    const maxW = 640;
    const scale = srcW > maxW ? maxW / srcW : 1;
    const dstW = Math.max(16, Math.round(srcW * scale));
    const dstH = Math.max(16, Math.round(srcH * scale));
    const effScaleX = dstW / srcW;
    const effScaleY = dstH / srcH;

    // 1 = ink (dark neutral CAD line), 0 = light/colored paper or dim line
    const ink = new Uint8Array(dstW * dstH);
    let neutralCount = 0;
    for (let y = 0; y < dstH; y++) {
      const sy = Math.min(srcH - 1, Math.floor(y / effScaleY));
      for (let x = 0; x < dstW; x++) {
        const sx = Math.min(srcW - 1, Math.floor(x / effScaleX));
        const idx = (sy * srcW + sx) * 4;
        const r = src[idx], g = src[idx + 1], b = src[idx + 2], a = src[idx + 3];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        const chroma = Math.max(r, g, b) - Math.min(r, g, b);
        if (a > 128 && lum < 145 && chroma < 50) {
          ink[y * dstW + x] = 1;
          neutralCount++;
        }
      }
    }

    // Fallback for colored/pale blueprints or sepia scans
    if (neutralCount < Math.max(20, dstW * dstH * 0.001)) {
      ink.fill(0);
      for (let y = 0; y < dstH; y++) {
        const sy = Math.min(srcH - 1, Math.floor(y / effScaleY));
        for (let x = 0; x < dstW; x++) {
          const sx = Math.min(srcW - 1, Math.floor(x / effScaleX));
          const idx = (sy * srcW + sx) * 4;
          const r = src[idx], g = src[idx + 1], b = src[idx + 2], a = src[idx + 3];
          const lum = r * 0.299 + g * 0.587 + b * 0.114;
          if (a > 128 && lum < 175) {
            ink[y * dstW + x] = 1;
          }
        }
      }
    }

    const visited = new Uint8Array(dstW * dstH);
    const queue = new Int32Array(dstW * dstH);

    // Pick largest 8-connected ink component (excluding border-touching if interior exists) for outer part size
    let bestNonBorder = null;
    let bestAny = null;
    for (let y = 0; y < dstH; y++) {
      for (let x = 0; x < dstW; x++) {
        const start = y * dstW + x;
        if (!ink[start] || visited[start]) continue;
        let head = 0, tail = 0;
        queue[tail++] = start;
        visited[start] = 1;
        let area = 0;
        let minX = dstW, maxX = -1, minY = dstH, maxY = -1;
        let touchesBorder = false;
        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % dstW;
          const cy = (cur - cx) / dstW;
          area++;
          if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
          if (cx === 0 || cy === 0 || cx === dstW - 1 || cy === dstH - 1) touchesBorder = true;
          for (let dy = -1; dy <= 1; dy++) {
            const ny = cy + dy;
            if (ny < 0 || ny >= dstH) continue;
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = cx + dx;
              if (nx < 0 || nx >= dstW) continue;
              const nb = ny * dstW + nx;
              if (ink[nb] && !visited[nb]) {
                visited[nb] = 1;
                queue[tail++] = nb;
              }
            }
          }
        }
        if (area < 12) continue;
        const bboxArea = (maxX - minX + 1) * (maxY - minY + 1);
        const comp = { minX, maxX, minY, maxY, bboxArea, touchesBorder };
        if (!touchesBorder && (!bestNonBorder || bboxArea > bestNonBorder.bboxArea)) {
          bestNonBorder = comp;
        }
        if (!bestAny || bboxArea > bestAny.bboxArea) {
          bestAny = comp;
        }
      }
    }

    const scaleMm = pxPerMm > 0 ? pxPerMm : 1;
    const outerComp = bestNonBorder || bestAny;
    let suggestedSize = null;
    if (outerComp && outerComp.maxX > outerComp.minX && outerComp.maxY > outerComp.minY) {
      suggestedSize = {
        widthMm: Math.round(((outerComp.maxX - outerComp.minX) / effScaleX / scaleMm) * 10) / 10,
        heightMm: Math.round(((outerComp.maxY - outerComp.minY) / effScaleY / scaleMm) * 10) / 10,
      };
    }

    const ox = originPx ? originPx.x : srcW / 2;
    const oy = originPx ? originPx.y : srcH / 2;

    // BFS connected components of non-ink (enclosed light regions)
    visited.fill(0);
    const candidates = [];

    for (let y = 0; y < dstH; y++) {
      for (let x = 0; x < dstW; x++) {
        const start = y * dstW + x;
        if (ink[start] || visited[start]) continue;

        let head = 0, tail = 0;
        queue[tail++] = start;
        visited[start] = 1;

        let area = 0;
        let minX = dstW, maxX = -1, minY = dstH, maxY = -1;
        let sumX = 0, sumY = 0;
        let touchesBorder = false;

        while (head < tail) {
          const cur = queue[head++];
          const cx = cur % dstW;
          const cy = (cur - cx) / dstW;
          area++;
          sumX += cx;
          sumY += cy;
          if (cx < minX) minX = cx; if (cx > maxX) maxX = cx;
          if (cy < minY) minY = cy; if (cy > maxY) maxY = cy;
          if (cx === 0 || cy === 0 || cx === dstW - 1 || cy === dstH - 1) touchesBorder = true;

          const nbs = [
            cx > 0 ? cur - 1 : -1,
            cx + 1 < dstW ? cur + 1 : -1,
            cy > 0 ? cur - dstW : -1,
            cy + 1 < dstH ? cur + dstW : -1,
          ];
          for (let i = 0; i < 4; i++) {
            const nb = nbs[i];
            if (nb >= 0 && !ink[nb] && !visited[nb]) {
              visited[nb] = 1;
              queue[tail++] = nb;
            }
          }
        }

        if (touchesBorder || area < 16 || area > dstW * dstH * 0.45) continue;

        const bwPxD = maxX - minX + 1;
        const bhPxD = maxY - minY + 1;
        const fillRatio = area / (bwPxD * bhPxD);
        const aspect = Math.min(bwPxD, bhPxD) / Math.max(bwPxD, bhPxD);

        const bwOrig = bwPxD / effScaleX;
        const bhOrig = bhPxD / effScaleY;
        const bwMm = bwOrig / scaleMm;
        const bhMm = bhOrig / scaleMm;

        const cxOrig = (sumX / area + 0.5) / effScaleX;
        const cyOrig = (sumY / area + 0.5) / effScaleY;
        const xMm = Math.round(((cxOrig - ox) / scaleMm) * 10) / 10 || 0;
        const yMm = Math.round(((oy - cyOrig) / scaleMm) * 10) / 10 || 0;

        if (aspect >= 0.78 && fillRatio >= 0.58 && fillRatio <= 0.92) {
          const dia = Math.round(((bwMm + bhMm) / 2) * 2) / 2;
          if (dia >= 2.0 && dia <= 60.0) {
            candidates.push({
              score: 1 - Math.abs(fillRatio - Math.PI / 4),
              feature: {
                type: "DRILL",
                label: "Otwor",
                x: xMm,
                y: yMm,
                dia,
                depth: 12,
                through: false,
                tool: 0,
              },
            });
          }
        } else if (fillRatio >= 0.68 && Math.max(bwMm, bhMm) >= 12 && Math.min(bwMm, bhMm) >= 6 && Math.max(bwMm, bhMm) <= 260) {
          const pw = Math.round(bwMm * 2) / 2;
          const ph = Math.round(bhMm * 2) / 2;
          const estR = Math.sqrt(Math.max(0, ((1 - fillRatio) * pw * ph) / (4 - Math.PI)));
          const pr = Math.round(clamp(estR, 0, Math.min(pw, ph) / 2) * 2) / 2;
          candidates.push({
            score: fillRatio * 0.8,
            feature: {
              type: "POCKET",
              label: "Kieszen",
              x: xMm,
              y: yMm,
              w: pw,
              h: ph,
              r: pr,
              depth: 18.5,
              through: true,
              tool: 1,
              feed: 2000,
              cut: 1,
            },
          });
        }
      }
    }

    // Deduplicate overlapping centers within 2.5 mm
    candidates.sort((a, b) => b.score - a.score);
    const kept = [];
    for (const c of candidates) {
      const dup = kept.some(k => Math.hypot(k.feature.x - c.feature.x, k.feature.y - c.feature.y) < 2.5);
      if (!dup) kept.push(c);
      if (kept.length >= 20) break;
    }

    kept.sort((a, b) => a.feature.x - b.feature.x || b.feature.y - a.feature.y);
    const features = kept.map((k, idx) => ({
      ...k.feature,
      label: `${k.feature.label}_${idx + 1}`,
    }));

    return { suggestedSize, features };
  }

  // ---------- Gemini AI Drawing JSON Parser & API Client ----------
  function parseAiDrawingJson(rawText) {
    let cleaned = String(rawText || "").trim();
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

    let obj;
    try {
      obj = JSON.parse(cleaned);
    } catch (_) {
      const firstBrace = cleaned.indexOf("{");
      const lastBrace = cleaned.lastIndexOf("}");
      if (firstBrace >= 0 && lastBrace > firstBrace) {
        try {
          obj = JSON.parse(cleaned.slice(firstBrace, lastBrace + 1));
        } catch (err2) {
          throw new Error("Nie udało się odczytać odpowiedzi AI jako JSON.");
        }
      } else {
        throw new Error("AI nie zwróciło poprawnej struktury JSON.");
      }
    }

    if (!obj || typeof obj !== "object") {
      throw new Error("Pusta odpowiedź AI.");
    }

    const widthMm = clamp(Number(obj.widthMm ?? obj.width ?? obj.w) || 60, 5, 2000);
    const heightMm = clamp(Number(obj.heightMm ?? obj.height ?? obj.h) || 40, 5, 2000);
    const depthMm = clamp(Number(obj.depthMm ?? obj.depth ?? obj.z) || 18, 1, 500);
    const rawShape = String(obj.shape || "rect").toLowerCase();
    const shape = ["rect", "rounded", "circle"].includes(rawShape) ? rawShape : "rect";
    const cornerR = clamp(Number(obj.cornerR ?? obj.radius ?? 0) || 0, 0, Math.min(widthMm, heightMm) / 2);
    const mode = String(obj.mode || "board").toLowerCase() === "joint" ? "joint" : "board";

    const rawFeatures = Array.isArray(obj.features) ? obj.features : [];
    const features = rawFeatures
      .map((f, idx) => {
        if (!f || typeof f !== "object") return null;
        const type = String(f.type || "DRILL").toUpperCase() === "POCKET" ? "POCKET" : "DRILL";
        const x = Math.round((Number(f.x) || 0) * 100) / 100 || 0;
        const y = Math.round((Number(f.y) || 0) * 100) / 100 || 0;
        const through = Boolean(f.through);
        const depth = clamp(Number(f.depth) || (through ? 18.5 : 12), 0.5, 200);
        const label = String(f.label || (type === "DRILL" ? `Otwor_${idx + 1}` : `Kieszen_${idx + 1}`))
          .replace(/\s+/g, "_")
          .slice(0, 40);

        if (type === "POCKET") {
          const pw = clamp(Number(f.w ?? f.width) || 20, 1, 1000);
          const ph = clamp(Number(f.h ?? f.height) || 20, 1, 1000);
          const pr = clamp(Number(f.r ?? f.radius) || 0, 0, Math.min(pw, ph) / 2);
          return {
            type: "POCKET",
            label,
            x,
            y,
            w: pw,
            h: ph,
            r: pr,
            depth,
            through,
            tool: Math.max(1, Math.round(Number(f.tool) || 1)),
            feed: Math.max(100, Math.round(Number(f.feed) || 2000)),
            cut: f.cut === 0 ? 0 : 1,
          };
        }
        return {
          type: "DRILL",
          label,
          x,
          y,
          dia: clamp(Number(f.dia ?? f.diameter) || 5, 0.5, 120),
          depth,
          through,
          tool: Math.max(0, Math.round(Number(f.tool) || 0)),
        };
      })
      .filter(Boolean);

    return {
      name: String(obj.name || "OKUCIE_Z_RYSUNKU").trim().slice(0, 60),
      shape,
      widthMm,
      heightMm,
      depthMm,
      cornerR,
      mode,
      notes: String(obj.notes || "").trim(),
      features,
    };
  }

  async function analyzeDrawingWithGemini(apiKey, dataUrl, model = "gemini-2.5-flash") {
    const key = String(apiKey || "").trim();
    if (!key) {
      throw new Error("Wpisz najpierw swój klucz Gemini API.");
    }
    const m = String(dataUrl || "").match(/^data:([^;]+);base64,(.+)$/);
    if (!m) {
      throw new Error("Brak poprawnego obrazu rysunku technicznego.");
    }
    const mimeType = m[1];
    const base64Data = m[2];

    const prompt = [
      "Przeanalizuj rysunek techniczny okucia meblowego (w milimetrach) i zwróć TYLKO poprawny JSON.",
      "Wszystkie współrzędne X i Y otworów/kieszeni podaj w mm względem środka okucia (0, 0), gdzie +X to prawo, +Y to góra.",
      "Jeśli wymiary dotyczą wycięcia/frezowania kieszeni lub otworu owalnego/prostokątnego, użyj type=\"POCKET\". Dla zwykłych otworów wiertarskich użyj type=\"DRILL\".",
      "Dla mode wybierz \"board\" (zamek, uchwyt, zawias montowany na froncie/płycie) albo \"joint\" (nóżka, kółko, kątownik mocowany stykowo pod płytą).",
      "Schemat JSON:",
      "{",
      '  "name": "KROTKA_NAZWA_OKUCIA",',
      '  "shape": "rect | rounded | circle",',
      '  "widthMm": 82.5,',
      '  "heightMm": 33.0,',
      '  "depthMm": 25.0,',
      '  "cornerR": 2.0,',
      '  "mode": "board | joint",',
      '  "notes": "krótki opis po polsku co odczytano z rysunku",',
      '  "features": [',
      '    { "type": "POCKET", "label": "Wyciecie", "x": 0, "y": 0, "w": 79.5, "h": 27.5, "r": 7, "depth": 18.5, "through": true, "tool": 1 },',
      '    { "type": "DRILL", "label": "Wkret_1", "x": -32, "y": 0, "dia": 4, "depth": 12, "through": false, "tool": 0 }',
      "  ]",
      "}",
    ].join("\n");

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            parts: [
              { text: prompt },
              { inline_data: { mime_type: mimeType, data: base64Data } },
            ],
          },
        ],
        generationConfig: {
          temperature: 0.1,
          responseMimeType: "application/json",
        },
      }),
    });

    if (!res.ok) {
      let msg = `Błąd Gemini API (${res.status}).`;
      try {
        const errJson = await res.json();
        if (errJson?.error?.message) msg = errJson.error.message;
      } catch (_) {}
      if (res.status === 400) throw new Error(`Nieprawidłowe zapytanie lub klucz API: ${msg}`);
      if (res.status === 401 || res.status === 403) throw new Error("Klucz Gemini API jest nieprawidłowy lub nie ma uprawnień.");
      if (res.status === 404) throw new Error(`Wybrany model (${model}) nie jest dostępny. Spróbuj gemini-2.5-flash.`);
      if (res.status === 429) throw new Error("Przekroczono darmowy limit zapytań Gemini — poczekaj chwilę i spróbuj ponownie.");
      throw new Error(msg);
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const text = parts.map(p => p.text || "").join("\n").trim();
    if (!text) {
      throw new Error("Gemini nie zwróciło opisu rysunku.");
    }
    return parseAiDrawingJson(text);
  }

  // ---------- Built-in Demo Technical Drawing Generator ----------
  function createDemoDrawingDataUrl() {
    if (typeof document === "undefined") return "";
    const w = 760, h = 440;
    const c = document.createElement("canvas");
    c.width = w;
    c.height = h;
    const ctx = c.getContext("2d");

    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, w, h);

    // Subtle drafting border
    ctx.strokeStyle = "#cbd5e1";
    ctx.lineWidth = 1;
    ctx.strokeRect(12, 12, w - 24, h - 24);

    const cx = w / 2;
    const cy = h / 2;
    const pxPerMm = 6; // 82.5mm -> 495px, 33mm -> 198px

    const roundedPath = (x, y, bw, bh, r) => {
      const cr = Math.min(r, bw / 2, bh / 2);
      ctx.beginPath();
      ctx.moveTo(x + cr, y);
      ctx.lineTo(x + bw - cr, y); ctx.arcTo(x + bw, y, x + bw, y + cr, cr);
      ctx.lineTo(x + bw, y + bh - cr); ctx.arcTo(x + bw, y + bh, x + bw - cr, y + bh, cr);
      ctx.lineTo(x + cr, y + bh); ctx.arcTo(x, y + bh, x, y + bh - cr, cr);
      ctx.lineTo(x, y + cr); ctx.arcTo(x, y, x + cr, y, cr);
      ctx.closePath();
    };

    // Centerlines
    ctx.save();
    ctx.strokeStyle = "#cbd5e1";
    ctx.setLineDash([12, 5, 3, 5]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(cx - 290, cy); ctx.lineTo(cx + 290, cy);
    ctx.moveTo(cx, cy - 150); ctx.lineTo(cx, cy + 150);
    ctx.stroke();
    ctx.restore();

    // Outer hardware housing 82.5 x 33 R3
    const ow = 82.5 * pxPerMm;
    const oh = 33 * pxPerMm;
    ctx.strokeStyle = "#0f172a";
    ctx.lineWidth = 3;
    roundedPath(cx - ow / 2, cy - oh / 2, ow, oh, 3 * pxPerMm);
    ctx.stroke();

    // Inner cutout 79.5 x 27.5 R7
    const iw = 79.5 * pxPerMm;
    const ih = 27.5 * pxPerMm;
    ctx.lineWidth = 2.4;
    roundedPath(cx - iw / 2, cy - ih / 2, iw, ih, 7 * pxPerMm);
    ctx.stroke();

    // 2 mounting screw holes Ø4 at x = ±32 mm (spacing 64 mm)
    for (const sx of [-32, 32]) {
      ctx.beginPath();
      ctx.arc(cx + sx * pxPerMm, cy, 2 * pxPerMm, 0, Math.PI * 2);
      ctx.lineWidth = 2.2;
      ctx.stroke();
    }

    // Dimension lines
    const dim = (x1, y1, x2, y2, text, offX = 0, offY = -8) => {
      ctx.save();
      ctx.strokeStyle = "#2563eb";
      ctx.fillStyle = "#2563eb";
      ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
      const ang = Math.atan2(y2 - y1, x2 - x1);
      for (const [px, py, d] of [[x1, y1, 1], [x2, y2, -1]]) {
        ctx.beginPath();
        ctx.moveTo(px + Math.cos(ang + 0.35) * 8 * d, py + Math.sin(ang + 0.35) * 8 * d);
        ctx.lineTo(px, py);
        ctx.lineTo(px + Math.cos(ang - 0.35) * 8 * d, py + Math.sin(ang - 0.35) * 8 * d);
        ctx.stroke();
      }
      ctx.font = "bold 14px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(text, (x1 + x2) / 2 + offX, (y1 + y2) / 2 + offY);
      ctx.restore();
    };

    // 82.5 outer width (top)
    dim(cx - ow / 2, cy - oh / 2 - 42, cx + ow / 2, cy - oh / 2 - 42, "82.5 mm");
    // 79.5 inner cutout (bottom)
    dim(cx - iw / 2, cy + oh / 2 + 34, cx + iw / 2, cy + oh / 2 + 34, "79.5 × 27.5 mm  R7", 0, 18);
    // 64.0 hole pitch
    dim(cx - 32 * pxPerMm, cy + 40, cx + 32 * pxPerMm, cy + 40, "64.0 (2× Ø4)", 0, 16);
    // 33.0 height (left)
    dim(cx - ow / 2 - 36, cy - oh / 2, cx - ow / 2 - 36, cy + oh / 2, "33.0", -28, 4);

    // Drawing title block
    ctx.fillStyle = "#2563eb";
    ctx.font = "bold 13px sans-serif";
    ctx.textAlign = "left";
    ctx.fillText("RYSUNEK DEMO: Zamek meblowy 82.5 × 33 mm (głęb. korpusu 25 mm)", 24, 34);
    ctx.font = "12px monospace";
    ctx.fillStyle = "#94a3b8";
    ctx.fillText("Skala podglądu: 6 px = 1 mm | Wklej własny rysunek przez Ctrl+V", 24, h - 22);

    return c.toDataURL("image/png");
  }

  // ---------- Interactive 2D Technical Drawing Canvas Renderer ----------
  function drawDrawingCanvas(canvas, docState) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(280, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    const bg = dark ? "#15181e" : "#faf9f6";
    const accent = dark ? "#5e9bff" : "#1d5fd6";
    const dimCol = dark ? "#9aa3b5" : "#4c5260";

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    // Subtle 24px grid
    ctx.strokeStyle = dark ? "rgba(255,255,255,0.04)" : "rgba(24,26,31,0.045)";
    ctx.lineWidth = 1;
    for (let gx = 24; gx < w; gx += 24) {
      ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, h); ctx.stroke();
    }
    for (let gy = 24; gy < h; gy += 24) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(w, gy); ctx.stroke();
    }

    const img = docState.img;
    let imgX = 20, imgY = 20, imgW = w - 40, imgH = h - 40, imgScale = 1;
    let naturalW = imgW, naturalH = imgH;

    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      naturalW = img.naturalWidth;
      naturalH = img.naturalHeight;
      imgScale = Math.min((w - 28) / naturalW, (h - 28) / naturalH);
      imgW = naturalW * imgScale;
      imgH = naturalH * imgScale;
      imgX = (w - imgW) / 2;
      imgY = (h - imgH) / 2;

      ctx.save();
      ctx.globalAlpha = clamp(Number(docState.bgOpacity ?? 0.85), 0.1, 1);
      ctx.drawImage(img, imgX, imgY, imgW, imgH);
      ctx.restore();
    } else {
      ctx.fillStyle = dimCol;
      ctx.textAlign = "center";
      ctx.font = "600 13.5px sans-serif";
      ctx.fillText("Wklej rysunek techniczny ze schowka (Ctrl + V)", w / 2, h / 2 - 12);
      ctx.font = "12px sans-serif";
      ctx.fillText("albo wrzuć obraz PNG/JPG powyżej / kliknij „Demo: Rysunek Zamka”", w / 2, h / 2 + 12);
    }

    const oxImg = docState.originPx ? docState.originPx.x : naturalW / 2;
    const oyImg = docState.originPx ? docState.originPx.y : naturalH / 2;
    const originCanvasX = imgX + oxImg * imgScale;
    const originCanvasY = imgY + oyImg * imgScale;
    const pxPerMm = docState.pxPerMm > 0 ? docState.pxPerMm : 4;
    const pxPerMmCanvas = pxPerMm * imgScale;

    const tx = xMm => originCanvasX + xMm * pxPerMmCanvas;
    const ty = yMm => originCanvasY - yMm * pxPerMmCanvas;

    // Origin crosshairs (0,0)
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(originCanvasX - 38, originCanvasY); ctx.lineTo(originCanvasX + 38, originCanvasY);
    ctx.moveTo(originCanvasX, originCanvasY - 38); ctx.lineTo(originCanvasX, originCanvasY + 38);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = accent;
    ctx.beginPath(); ctx.arc(originCanvasX, originCanvasY, 3.5, 0, Math.PI * 2); ctx.fill();
    ctx.restore();

    // Dashed outer 3D solid silhouette around (0, 0)
    const ow = Math.max(2, Number(docState.w) || 60);
    const oh = Math.max(2, Number(docState.h) || 40);
    const orad = clamp(Number(docState.r) || 0, 0, Math.min(ow, oh) / 2);
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.fillStyle = dark ? "rgba(94,155,255,0.08)" : "rgba(29,95,214,0.07)";
    const polyPts = normalizePoly2d(docState.polygon);
    ctx.lineWidth = 1.8;
    ctx.setLineDash([7, 5]);
    if (docState.shape === "polygon" && polyPts.length >= 2) {
      ctx.beginPath();
      polyPts.forEach(([px, py], idx) => {
        if (idx === 0) ctx.moveTo(tx(px), ty(py));
        else ctx.lineTo(tx(px), ty(py));
      });
      if (polyPts.length >= 3) ctx.closePath();
      ctx.fill();
      ctx.stroke();
    } else if (docState.shape === "circle") {
      ctx.beginPath();
      ctx.ellipse(originCanvasX, originCanvasY, (ow / 2) * pxPerMmCanvas, (oh / 2) * pxPerMmCanvas, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    } else {
      const pw = ow * pxPerMmCanvas;
      const ph = oh * pxPerMmCanvas;
      const pr = (docState.shape === "rounded" ? orad : 0) * pxPerMmCanvas;
      const x0 = originCanvasX - pw / 2;
      const y0 = originCanvasY - ph / 2;
      ctx.beginPath();
      ctx.moveTo(x0 + pr, y0);
      ctx.lineTo(x0 + pw - pr, y0); ctx.arcTo(x0 + pw, y0, x0 + pw, y0 + pr, pr);
      ctx.lineTo(x0 + pw, y0 + ph - pr); ctx.arcTo(x0 + pw, y0 + ph, x0 + pw - pr, y0 + ph, pr);
      ctx.lineTo(x0 + pr, y0 + ph); ctx.arcTo(x0, y0 + ph, x0, y0 + ph - pr, pr);
      ctx.lineTo(x0, y0 + pr); ctx.arcTo(x0, y0, x0 + pr, y0, pr);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    if (polyPts.length >= 1 && (docState.shape === "polygon" || polyPts.length < 3)) {
      if (docState.shape !== "polygon" && polyPts.length >= 2) {
        ctx.strokeStyle = "#f59e0b";
        ctx.beginPath();
        polyPts.forEach(([px, py], idx) => {
          if (idx === 0) ctx.moveTo(tx(px), ty(py));
          else ctx.lineTo(tx(px), ty(py));
        });
        ctx.stroke();
      }
      ctx.setLineDash([]);
      ctx.fillStyle = "#f59e0b";
      polyPts.forEach(([px, py]) => {
        ctx.beginPath();
        ctx.arc(tx(px), ty(py), 4, 0, Math.PI * 2);
        ctx.fill();
      });
    }
    ctx.restore();

    // Calibration segment
    if (docState.calP1) {
      const p1x = imgX + docState.calP1.x * imgScale;
      const p1y = imgY + docState.calP1.y * imgScale;
      ctx.save();
      ctx.fillStyle = "#e11d48";
      ctx.strokeStyle = "#e11d48";
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.arc(p1x, p1y, 4.5, 0, Math.PI * 2); ctx.fill();
      if (docState.calP2) {
        const p2x = imgX + docState.calP2.x * imgScale;
        const p2y = imgY + docState.calP2.y * imgScale;
        ctx.beginPath(); ctx.arc(p2x, p2y, 4.5, 0, Math.PI * 2); ctx.fill();
        ctx.beginPath(); ctx.moveTo(p1x, p1y); ctx.lineTo(p2x, p2y); ctx.stroke();
        ctx.font = "700 11.5px ui-monospace, monospace";
        ctx.textAlign = "center";
        ctx.fillText(`Skala: ${docState.calMm || 0} mm`, (p1x + p2x) / 2, (p1y + p2y) / 2 - 8);
      }
      ctx.restore();
    }

    // Placed features (DRILL / POCKET) + tool badges
    (docState.features || []).forEach((f, idx) => {
      const fx = tx(f.x);
      const fy = ty(f.y);
      const sel = idx === docState.selectedIdx;
      if (f.type === "DRILL") {
        const r = Math.max(4, (f.dia / 2) * pxPerMmCanvas);
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
        ctx.fillStyle = sel ? "rgba(29,95,214,0.34)" : "rgba(15,118,110,0.28)";
        ctx.fill();
        ctx.strokeStyle = sel ? accent : "#0f766e";
        ctx.lineWidth = sel ? 2.4 : 1.7;
        ctx.stroke();
        ctx.font = "600 10.5px ui-monospace, monospace";
        ctx.fillStyle = sel ? accent : (dark ? "#2dd4bf" : "#0f766e");
        ctx.textAlign = "center";
        ctx.fillText(`Ø${f.dia} (GP${f.tool ?? 0})`, fx, fy - r - 4);
      } else {
        const pw = f.w * pxPerMmCanvas;
        const ph = f.h * pxPerMmCanvas;
        const pr = Math.min(f.r * pxPerMmCanvas, pw / 2, ph / 2);
        const x0 = fx - pw / 2;
        const y0 = fy - ph / 2;
        ctx.beginPath();
        ctx.moveTo(x0 + pr, y0);
        ctx.lineTo(x0 + pw - pr, y0); ctx.arcTo(x0 + pw, y0, x0 + pw, y0 + pr, pr);
        ctx.lineTo(x0 + pw, y0 + ph - pr); ctx.arcTo(x0 + pw, y0 + ph, x0 + pw - pr, y0 + ph, pr);
        ctx.lineTo(x0 + pr, y0 + ph); ctx.arcTo(x0, y0 + ph, x0, y0 + ph - pr, pr);
        ctx.lineTo(x0, y0 + pr); ctx.arcTo(x0, y0, x0 + pr, y0, pr);
        ctx.closePath();
        ctx.fillStyle = sel ? "rgba(29,95,214,0.28)" : "rgba(184,102,20,0.24)";
        ctx.fill();
        ctx.strokeStyle = sel ? accent : "#b86614";
        ctx.lineWidth = sel ? 2.4 : 1.8;
        ctx.stroke();
        ctx.font = "600 10.5px ui-monospace, monospace";
        ctx.fillStyle = sel ? accent : (dark ? "#e5943c" : "#b86614");
        ctx.textAlign = "center";
        ctx.fillText(`${f.w}×${f.h} (T${f.tool ?? 1})`, fx, fy + ph / 2 + 13);
      }
    });

    return {
      imgX,
      imgY,
      imgW,
      imgH,
      imgScale,
      originCanvasX,
      originCanvasY,
      pxPerMmCanvas,
      naturalW,
      naturalH,
    };
  }

  return {
    roundTo,
    buildMeshFromDrawing,
    detectFeaturesFromImageData,
    parseAiDrawingJson,
    analyzeDrawingWithGemini,
    createDemoDrawingDataUrl,
    drawDrawingCanvas,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = Drawing2D;
}
