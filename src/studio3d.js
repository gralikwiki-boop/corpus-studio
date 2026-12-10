/* ==========================================================================
   Corpus Studio — Studio 3D → Makro (.OBJ / .STL / .DAE Importer & Hole Placer)
   100% Pure Offline JS: parses 3D meshes, lets user click holes & pockets
   directly on the contact plane, exports Corpus .CMK ([GRUPA1]/[POCKET]/[JOINT])
   and Corpus-oriented COLLADA .DAE (mm, Z_UP)
   ========================================================================== */

const Studio3D = (() => {
  // ---------- Geometry Helpers ----------
  function computeBounds(verts) {
    if (!verts.length) return { minX: 0, maxX: 60, minY: 0, maxY: 60, minZ: 0, maxZ: 20, sx: 60, sy: 60, sz: 20 };
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = 0; i < verts.length; i++) {
      const [x, y, z] = verts[i];
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      if (z < minZ) minZ = z; if (z > maxZ) maxZ = z;
    }
    return {
      minX, maxX, minY, maxY, minZ, maxZ,
      sx: Math.max(0.1, maxX - minX),
      sy: Math.max(0.1, maxY - minY),
      sz: Math.max(0.1, maxZ - minZ),
    };
  }

  function normalizeMesh(name, verts, tris) {
    // Center X, Y at 0 and place contact bottom at Z = 0
    const b = computeBounds(verts);
    const cx = (b.minX + b.maxX) / 2;
    const cy = (b.minY + b.maxY) / 2;
    const outV = verts.map(([x, y, z]) => [x - cx, y - cy, z - b.minZ]);
    return { name, verts: outV, tris, bounds: computeBounds(outV) };
  }

  function rotateMesh(mesh, axis) {
    const outV = mesh.verts.map(([x, y, z]) => {
      if (axis === "x") return [x, -z, y];
      if (axis === "y") return [z, y, -x];
      return [-y, x, z];
    });
    return normalizeMesh(mesh.name, outV, mesh.tris);
  }

  function scaleMesh(mesh, factor) {
    if (!factor || factor <= 0) return mesh;
    const outV = mesh.verts.map(([x, y, z]) => [x * factor, y * factor, z * factor]);
    return normalizeMesh(mesh.name, outV, mesh.tris);
  }

  // ---------- 3D File Parsers (OBJ, STL ASCII/Binary, DAE) ----------
  function parseOBJ(text, name = "Model.obj") {
    const verts = [];
    const tris = [];
    const lines = text.split(/\r?\n/);
    for (const line of lines) {
      const t = line.trim();
      if (t.startsWith("v ")) {
        const p = t.split(/\s+/);
        if (p.length >= 4) {
          verts.push([parseFloat(p[1]) || 0, parseFloat(p[2]) || 0, parseFloat(p[3]) || 0]);
        }
      } else if (t.startsWith("f ")) {
        const p = t.split(/\s+/).slice(1);
        const idx = p.map(tok => {
          const v = parseInt(tok.split("/")[0], 10);
          return v < 0 ? verts.length + v : v - 1;
        }).filter(i => i >= 0 && i < verts.length);
        for (let i = 1; i + 1 < idx.length; i++) {
          tris.push([idx[0], idx[i], idx[i + 1]]);
        }
      }
    }
    if (!verts.length) throw new Error("Plik .OBJ nie zawiera wierzchołków.");
    return normalizeMesh(name, verts, tris);
  }

  function parseSTL(arrayBuffer, name = "Model.stl") {
    const bytes = new Uint8Array(arrayBuffer);
    const header = new TextDecoder("ascii").decode(bytes.slice(0, Math.min(256, bytes.length)));
    const isBinary = (() => {
      if (bytes.length < 84) return false;
      const view = new DataView(arrayBuffer);
      const triCount = view.getUint32(80, true);
      if (84 + triCount * 50 === bytes.length) return true;
      return !header.trimStart().startsWith("solid");
    })();

    const verts = [];
    const tris = [];
    if (isBinary) {
      const view = new DataView(arrayBuffer);
      const triCount = Math.min(view.getUint32(80, true), Math.floor((bytes.length - 84) / 50));
      let offset = 84;
      for (let i = 0; i < triCount; i++) {
        offset += 12; // normal
        const base = verts.length;
        for (let k = 0; k < 3; k++) {
          const x = view.getFloat32(offset, true);
          const y = view.getFloat32(offset + 4, true);
          const z = view.getFloat32(offset + 8, true);
          verts.push([x, y, z]);
          offset += 12;
        }
        tris.push([base, base + 1, base + 2]);
        offset += 2; // attr
      }
    } else {
      const text = new TextDecoder("utf-8").decode(bytes);
      const re = /vertex\s+([+-]?[\d.eE+-]+)\s+([+-]?[\d.eE+-]+)\s+([+-]?[\d.eE+-]+)/g;
      let m;
      while ((m = re.exec(text)) !== null) {
        verts.push([parseFloat(m[1]), parseFloat(m[2]), parseFloat(m[3])]);
      }
      for (let i = 0; i + 2 < verts.length; i += 3) {
        tris.push([i, i + 1, i + 2]);
      }
    }
    if (!verts.length) throw new Error("Plik .STL jest pusty lub uszkodzony.");
    return normalizeMesh(name, verts, tris);
  }

  function parseDAE(xmlText, name = "Model.dae") {
    // Works both in browser (DOMParser) and Node tests (regex fallback)
    let unitScale = 1000; // default COLLADA meters -> mm
    const unitMatch = xmlText.match(/<unit[^>]*meter="([^"]+)"/i);
    if (unitMatch) {
      const mVal = parseFloat(unitMatch[1]);
      if (mVal > 0) unitScale = mVal * 1000;
    }

    const verts = [];
    const tris = [];

    // Extract position float arrays & triangles
    const floatArrays = {};
    for (const m of xmlText.matchAll(/<float_array[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/float_array>/gi)) {
      floatArrays[m[1]] = m[2].trim().split(/\s+/).map(Number);
    }

    const sourceToArray = {};
    for (const m of xmlText.matchAll(/<source[^>]*id="([^"]+)"[^>]*>[\s\S]*?<accessor[^>]*source="#([^"]+)"/gi)) {
      sourceToArray[m[1]] = m[2];
    }

    const vertToSource = {};
    for (const m of xmlText.matchAll(/<vertices[^>]*id="([^"]+)"[^>]*>[\s\S]*?semantic="POSITION"[^>]*source="#([^"]+)"/gi)) {
      vertToSource[m[1]] = m[2];
    }

    const meshBlocks = [...xmlText.matchAll(/<mesh>([\s\S]*?)<\/mesh>/gi)];
    for (const mb of meshBlocks) {
      const block = mb[1];
      const prims = [...block.matchAll(/<(triangles|polylist)[^>]*>([\s\S]*?)<\/\1>/gi)];
      for (const pr of prims) {
        const pBody = pr[2];
        const vInput = pBody.match(/<input[^>]*semantic="VERTEX"[^>]*source="#([^"]+)"[^>]*offset="(\d+)"/i)
          || pBody.match(/<input[^>]*offset="(\d+)"[^>]*semantic="VERTEX"[^>]*source="#([^"]+)"/i);
        const inputs = [...pBody.matchAll(/<input[^>]*offset="(\d+)"/gi)];
        const stride = inputs.length ? Math.max(...inputs.map(x => parseInt(x[1], 10))) + 1 : 1;

        let vertId = null, vOff = 0;
        if (vInput) {
          if (/^\d+$/.test(vInput[1])) { vOff = parseInt(vInput[1], 10); vertId = vInput[2]; }
          else { vertId = vInput[1]; vOff = parseInt(vInput[2], 10); }
        }
        const srcId = vertId ? vertToSource[vertId] : null;
        const arrId = srcId ? sourceToArray[srcId] : Object.keys(floatArrays)[0];
        const arr = floatArrays[arrId];
        const pMatch = pBody.match(/<p>([\s\S]*?)<\/p>/i);
        if (!arr || !pMatch) continue;

        const base = verts.length;
        for (let i = 0; i + 2 < arr.length; i += 3) {
          verts.push([arr[i] * unitScale, arr[i + 1] * unitScale, arr[i + 2] * unitScale]);
        }

        const pNums = pMatch[1].trim().split(/\s+/).map(Number);
        const vcountMatch = pBody.match(/<vcount>([\s\S]*?)<\/vcount>/i);
        if (vcountMatch) {
          const vcounts = vcountMatch[1].trim().split(/\s+/).map(Number);
          let cursor = 0;
          for (const vc of vcounts) {
            const polyIdx = [];
            for (let k = 0; k < vc; k++) {
              polyIdx.push(base + pNums[(cursor + k) * stride + vOff]);
            }
            for (let k = 1; k + 1 < polyIdx.length; k++) {
              tris.push([polyIdx[0], polyIdx[k], polyIdx[k + 1]]);
            }
            cursor += vc;
          }
        } else {
          const triCount = Math.floor(pNums.length / (stride * 3));
          for (let t = 0; t < triCount; t++) {
            const i0 = base + pNums[(t * 3) * stride + vOff];
            const i1 = base + pNums[(t * 3 + 1) * stride + vOff];
            const i2 = base + pNums[(t * 3 + 2) * stride + vOff];
            tris.push([i0, i1, i2]);
          }
        }
      }
    }

    if (!verts.length) throw new Error("Nie znaleziono geometrii w pliku .DAE.");
    return normalizeMesh(name, verts, tris);
  }

  // ---------- Built-in Demo Meshes (so user can test immediately) ----------
  function makeBoxMesh(cx, cy, z0, sx, sy, sz, verts, tris) {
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

  function makeCylinderMesh(cx, cy, z0, r, h, segs, verts, tris) {
    const b = verts.length;
    const botCenter = b;
    const topCenter = b + 1;
    verts.push([cx, cy, z0], [cx, cy, z0 + h]);
    for (let i = 0; i < segs; i++) {
      const a = (i / segs) * Math.PI * 2;
      verts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0]);
      verts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r, z0 + h]);
    }
    for (let i = 0; i < segs; i++) {
      const n = (i + 1) % segs;
      const b0 = b + 2 + i * 2, t0 = b0 + 1;
      const b1 = b + 2 + n * 2, t1 = b1 + 1;
      tris.push([botCenter, b1, b0], [topCenter, t0, t1]);
      tris.push([b0, b1, t1], [b0, t1, t0]);
    }
  }

  function createDemoLegMesh() {
    const verts = [], tris = [];
    // Mounting flange 60x60x4 at Z=0..4 (contact plane at Z=0!)
    makeBoxMesh(0, 0, 0, 60, 60, 4, verts, tris);
    // Collar + leg tube extending +Z (or up)
    makeCylinderMesh(0, 0, 4, 24, 20, 18, verts, tris);
    makeCylinderMesh(0, 0, 24, 15, 58, 16, verts, tris);
    makeCylinderMesh(0, 0, 82, 24, 18, 18, verts, tris);
    return normalizeMesh("Nozka_Podstawa_60x60_DEMO", verts, tris);
  }

  function createDemoLockMesh() {
    const verts = [], tris = [];
    // Faceplate 82.5 x 33 x 4 mm + rear body + front dial
    makeBoxMesh(0, 0, 0, 82.5, 33, 5, verts, tris);
    makeBoxMesh(0, 0, 5, 78, 26, 20, verts, tris);
    makeCylinderMesh(25, 0, -18, 11.5, 18, 18, verts, tris);
    return normalizeMesh("Zamek_Lehmann_82.5x33_DEMO", verts, tris);
  }

  // ---------- Corpus .CMK Code Generator from 3D Features ----------
  function generateCmkFromFeatures(cfg, mesh, features) {
    const safeName = (cfg.name || "OKUCIE_3D").trim();
    const bw = Math.round(mesh.bounds.sx * 10) / 10;
    const bh = Math.round(mesh.bounds.sy * 10) / 10;

    const varLines = [
      "[VARIJABLE]",
      `_@${safeName} (${bw}x${bh} mm)==`,
    ];
    const formLines = ["[FORMULE]"];
    const opBlocks = [];

    if (cfg.mode === "joint") {
      // Contact hardware mode: attaches to element plate obj1 and drills/mills touching board obj2
      varLines.push("_przesuniecie_x=0");
      varLines.push("_przesuniecie_y=0");
      varLines.push("_kat_obrotu=0");
      formLines.push("srodek_x=pmaxx/2+przesuniecie_x");
      formLines.push("srodek_y=pmaxy/2+przesuniecie_y");
      opBlocks.push(
`[JOINT]
JX=obj1.visina/2
JY=obj1.debljina+5
JZ=-obj1.sirina/2
AutoOn=1`
      );
    } else {
      // Board-mounted mode (J=0): centers on height and offsets from edge
      varLines.push("_krawedz=1");
      varLines.push(`_od_krawedzi=${cfg.edgeGap ?? 37}`);
      varLines.push("_przesuniecie_y=0");
      varLines.push("_strona_obrobki=0");
      formLines.push(`srodek_x=IF(krawedz=0;od_krawedzi+${(bw / 2).toFixed(1)};obj1.visina-od_krawedzi-${(bw / 2).toFixed(1)})`);
      formLines.push("srodek_y=obj1.sirina/2+przesuniecie_y");
    }

    const drills = features.filter(f => f.type === "DRILL");
    const pockets = features.filter(f => f.type === "POCKET");
    const J = cfg.mode === "joint" ? 1 : 0;
    const GS = cfg.mode === "joint" ? "obj2.autost" : "strona_obrobki";

    if (drills.length > 0) {
      const gLines = [
        "[GRUPA1]",
        `J=${J}`,
        `GB=${drills.length}`,
        `GN=${safeName.replace(/\s+/g, "_")}_Otwory`,
        "GX=srodek_x",
        "GY=srodek_y",
        `GS=${GS}`,
        `GK=${cfg.mode === "joint" ? "kat_obrotu" : "0"}`,
        "GP=0",
      ];
      drills.forEach((d, idx) => {
        const n = idx + 1;
        gLines.push(`RX${n}=${d.x.toFixed(2)}`);
        gLines.push(`RY${n}=${d.y.toFixed(2)}`);
        gLines.push(`RF${n}=${d.dia}`);
        gLines.push(`RD${n}=${d.depth}`);
      });
      opBlocks.push(gLines.join("\n"));
    }

    pockets.forEach((p, idx) => {
      const n = idx + 1;
      const gxExpr = p.x === 0 ? "srodek_x" : `srodek_x${p.x >= 0 ? "+" : ""}${p.x.toFixed(2)}`;
      const gyExpr = p.y === 0 ? "srodek_y" : `srodek_y${p.y >= 0 ? "+" : ""}${p.y.toFixed(2)}`;
      opBlocks.push(
`[POCKET${n}]
J=${J}
GB=1
GN=${(p.label || "Kieszen_" + n).replace(/\s+/g, "_")}
GD=${p.depth}
GX=${gxExpr}
GY=${gyExpr}
GS=${GS}
GK=${cfg.mode === "joint" ? "kat_obrotu" : "0"}
GH=${p.h}
GW=${p.w}
GCR=${p.r}
GSD=1
GXY=80
GFE=2000
PMT=1
CUT=${p.cut ?? 1}`
      );
    });

    if (cfg.hardwareCode && cfg.hardwareCode.trim()) {
      opBlocks.push(`[POTROSNI1]\nGB=1\nPP1=1\nPK1=1\nPS1=${cfg.hardwareCode.trim()}`);
    }

    return [varLines.join("\n"), formLines.join("\n"), ...opBlocks].join("\n\n");
  }

  // ---------- Corpus-Oriented COLLADA .DAE Exporter ----------
  function exportCorpusDae(mesh) {
    // Apply Corpus Z_UP -> Y_UP pre-compensation (x, -z, y) so it imports upright in mm
    const positions = [];
    const indices = [];
    for (const [x, y, z] of mesh.verts) {
      positions.push(x.toFixed(3), (-z).toFixed(3), y.toFixed(3));
    }
    for (const [a, b, c] of mesh.tris) {
      indices.push(a, b, c);
    }
    const now = new Date().toISOString();
    return `<?xml version="1.0" encoding="utf-8"?>
<COLLADA xmlns="http://www.collada.org/2005/11/COLLADASchema" version="1.4.1">
  <asset>
    <contributor><authoring_tool>Corpus Studio 3D Exporter</authoring_tool></contributor>
    <created>${now}</created>
    <modified>${now}</modified>
    <unit name="millimeter" meter="0.001"/>
    <up_axis>Z_UP</up_axis>
  </asset>
  <library_geometries>
    <geometry id="mesh-geo" name="${mesh.name}">
      <mesh>
        <source id="mesh-pos">
          <float_array id="mesh-pos-arr" count="${positions.length}">${positions.join(" ")}</float_array>
          <technique_common>
            <accessor source="#mesh-pos-arr" count="${mesh.verts.length}" stride="3">
              <param name="X" type="float"/><param name="Y" type="float"/><param name="Z" type="float"/>
            </accessor>
          </technique_common>
        </source>
        <vertices id="mesh-verts"><input semantic="POSITION" source="#mesh-pos"/></vertices>
        <triangles count="${mesh.tris.length}">
          <input semantic="VERTEX" source="#mesh-verts" offset="0"/>
          <p>${indices.join(" ")}</p>
        </triangles>
      </mesh>
    </geometry>
  </library_geometries>
  <library_visual_scenes>
    <visual_scene id="Scene" name="Scene">
      <node id="ModelNode" name="${mesh.name}">
        <instance_geometry url="#mesh-geo"/>
      </node>
    </visual_scene>
  </library_visual_scenes>
  <scene><instance_visual_scene url="#Scene"/></scene>
</COLLADA>`;
  }

  // ---------- Canvas Renderers (2D Contact Plane + 3D Interactive Mesh) ----------
  function drawContact2D(canvas, mesh, features, selectedIdx) {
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
    const gridCol = dark ? "rgba(255,255,255,0.06)" : "rgba(24,26,31,0.07)";
    const meshStroke = dark ? "rgba(173,181,196,0.34)" : "rgba(44,50,62,0.32)";
    const meshFill = dark ? "rgba(77,142,255,0.08)" : "rgba(29,95,214,0.06)";
    const axisCol = dark ? "rgba(94,155,255,0.55)" : "rgba(29,95,214,0.5)";
    const dimCol = dark ? "#9aa3b5" : "#5a6272";

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const b = mesh.bounds;
    const spanX = Math.max(b.sx * 1.45, 50);
    const spanY = Math.max(b.sy * 1.45, 50);
    const scale = Math.min((w - 72) / spanX, (h - 72) / spanY);
    const cx = w / 2;
    const cy = h / 2;
    const tx = x => cx + x * scale;
    const ty = y => cy - y * scale;

    // 10mm grid
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    const step = spanX > 300 ? 25 : 10;
    for (let gx = -Math.ceil(spanX / 2 / step) * step; gx <= spanX / 2; gx += step) {
      ctx.beginPath(); ctx.moveTo(tx(gx), 14); ctx.lineTo(tx(gx), h - 14); ctx.stroke();
    }
    for (let gy = -Math.ceil(spanY / 2 / step) * step; gy <= spanY / 2; gy += step) {
      ctx.beginPath(); ctx.moveTo(14, ty(gy)); ctx.lineTo(w - 14, ty(gy)); ctx.stroke();
    }

    // Draw 3D mesh orthographic XY projection (decimate if > 4000 tris for 60fps)
    const stride = Math.max(1, Math.floor(mesh.tris.length / 2500));
    ctx.fillStyle = meshFill;
    ctx.strokeStyle = meshStroke;
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < mesh.tris.length; i += stride) {
      const [i0, i1, i2] = mesh.tris[i];
      const v0 = mesh.verts[i0], v1 = mesh.verts[i1], v2 = mesh.verts[i2];
      if (!v0 || !v1 || !v2) continue;
      ctx.moveTo(tx(v0[0]), ty(v0[1]));
      ctx.lineTo(tx(v1[0]), ty(v1[1]));
      ctx.lineTo(tx(v2[0]), ty(v2[1]));
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Bounding box of 3D footprint
    ctx.save();
    ctx.strokeStyle = axisCol;
    ctx.setLineDash([5, 4]);
    ctx.lineWidth = 1.2;
    ctx.strokeRect(tx(b.minX), ty(b.maxY), b.sx * scale, b.sy * scale);
    // Center crosshairs (0, 0)
    ctx.beginPath();
    ctx.moveTo(tx(b.minX) - 16, cy); ctx.lineTo(tx(b.maxX) + 16, cy);
    ctx.moveTo(cx, ty(b.maxY) - 16); ctx.lineTo(cx, ty(b.minY) + 16);
    ctx.stroke();
    ctx.restore();

    // Draw placed features
    features.forEach((f, idx) => {
      const fx = tx(f.x), fy = ty(f.y);
      const sel = idx === selectedIdx;
      if (f.type === "DRILL") {
        const r = Math.max(4, (f.dia / 2) * scale);
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
        ctx.fillStyle = sel ? "rgba(29,95,214,0.32)" : "rgba(15,118,110,0.28)";
        ctx.fill();
        ctx.strokeStyle = sel ? "#1d5fd6" : "#0f766e";
        ctx.lineWidth = sel ? 2.4 : 1.7;
        ctx.stroke();
        ctx.font = "600 10.5px ui-monospace, monospace";
        ctx.fillStyle = sel ? "#1d5fd6" : (dark ? "#2dd4bf" : "#0f766e");
        ctx.textAlign = "center";
        ctx.fillText(`Ø${f.dia}`, fx, fy - r - 4);
      } else {
        const pw = f.w * scale, ph = f.h * scale, pr = Math.min(f.r * scale, pw / 2, ph / 2);
        ctx.beginPath();
        const x0 = fx - pw / 2, y0 = fy - ph / 2;
        ctx.moveTo(x0 + pr, y0);
        ctx.lineTo(x0 + pw - pr, y0); ctx.arcTo(x0 + pw, y0, x0 + pw, y0 + pr, pr);
        ctx.lineTo(x0 + pw, y0 + ph - pr); ctx.arcTo(x0 + pw, y0 + ph, x0 + pw - pr, y0 + ph, pr);
        ctx.lineTo(x0 + pr, y0 + ph); ctx.arcTo(x0, y0 + ph, x0, y0 + ph - pr, pr);
        ctx.lineTo(x0, y0 + pr); ctx.arcTo(x0, y0, x0 + pr, y0, pr);
        ctx.closePath();
        ctx.fillStyle = sel ? "rgba(29,95,214,0.28)" : "rgba(184,102,20,0.24)";
        ctx.fill();
        ctx.strokeStyle = sel ? "#1d5fd6" : "#b86614";
        ctx.lineWidth = sel ? 2.4 : 1.8;
        ctx.stroke();
        ctx.font = "600 10.5px ui-monospace, monospace";
        ctx.fillStyle = sel ? "#1d5fd6" : (dark ? "#e5943c" : "#b86614");
        ctx.textAlign = "center";
        ctx.fillText(`${f.w}×${f.h}`, fx, fy + ph / 2 + 12);
      }
    });

    // Footprint header dimensions
    ctx.font = "600 11px ui-monospace, monospace";
    ctx.fillStyle = dimCol;
    ctx.textAlign = "left";
    ctx.fillText(`Obrys 3D (styk Z=0): ${b.sx.toFixed(1)} × ${b.sy.toFixed(1)} × ${b.sz.toFixed(1)} mm | Siatka: ${step} mm`, 12, 18);

    return { cx, cy, scale };
  }

  function drawMesh3D(canvas, mesh, features, cam) {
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
    ctx.fillStyle = dark ? "#15181e" : "#faf9f6";
    ctx.fillRect(0, 0, w, h);

    const b = mesh.bounds;
    const maxDim = Math.max(b.sx, b.sy, b.sz, 40);
    const scale = (Math.min(w, h) * 0.62) / maxDim;
    const cyaw = Math.cos(cam.yaw), syaw = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cz = b.sz / 2;

    function proj(x, y, z) {
      const rz = z - cz;
      const x1 = x * cyaw - y * syaw;
      const y1 = x * syaw + y * cyaw;
      const z2 = rz * cp - y1 * sp;
      const depth = y1 * cp + rz * sp;
      return [w / 2 + x1 * scale, h / 2 - z2 * scale, depth];
    }

    // Contact plane reference plate at Z = 0
    const pad = Math.max(b.sx, b.sy) * 0.65;
    const p0 = proj(-pad, -pad, 0), p1 = proj(pad, -pad, 0), p2 = proj(pad, pad, 0), p3 = proj(-pad, pad, 0);
    ctx.beginPath();
    ctx.moveTo(p0[0], p0[1]); ctx.lineTo(p1[0], p1[1]); ctx.lineTo(p2[0], p2[1]); ctx.lineTo(p3[0], p3[1]);
    ctx.closePath();
    ctx.fillStyle = dark ? "rgba(235, 224, 200, 0.08)" : "rgba(180, 160, 125, 0.22)";
    ctx.fill();
    ctx.strokeStyle = dark ? "rgba(235,224,200,0.22)" : "rgba(120,104,76,0.4)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Painter-sorted 3D triangles (decimate huge meshes to stay snappy)
    const stride = Math.max(1, Math.floor(mesh.tris.length / 2400));
    const drawList = [];
    for (let i = 0; i < mesh.tris.length; i += stride) {
      const [i0, i1, i2] = mesh.tris[i];
      const v0 = mesh.verts[i0], v1 = mesh.verts[i1], v2 = mesh.verts[i2];
      if (!v0 || !v1 || !v2) continue;
      const a = proj(v0[0], v0[1], v0[2]);
      const bb = proj(v1[0], v1[1], v1[2]);
      const c = proj(v2[0], v2[1], v2[2]);
      // Simple directional shading
      const ux = v1[0] - v0[0], uy = v1[1] - v0[1], uz = v1[2] - v0[2];
      const vx = v2[0] - v0[0], vy = v2[1] - v0[1], vz = v2[2] - v0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const shade = 0.55 + 0.45 * Math.abs((nx * 0.4 + ny * 0.5 + nz * 0.76) / nl);
      drawList.push({ a, b: bb, c, d: (a[2] + bb[2] + c[2]) / 3, shade });
    }
    drawList.sort((p, q) => p.d - q.d);

    for (const t of drawList) {
      const base = dark ? 115 : 155;
      const v = Math.round(base * t.shade);
      ctx.beginPath();
      ctx.moveTo(t.a[0], t.a[1]);
      ctx.lineTo(t.b[0], t.b[1]);
      ctx.lineTo(t.c[0], t.c[1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(${v}, ${v + 8}, ${v + 18}, 0.72)`;
      ctx.fill();
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.12)" : "rgba(24,26,31,0.16)";
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    // Draw drills & pockets going into the board below Z = 0
    for (const f of features) {
      if (f.type === "DRILL") {
        const r = f.dia / 2;
        const ptsTop = [], ptsBot = [];
        for (let s = 0; s < 14; s++) {
          const a = (s / 14) * Math.PI * 2;
          ptsTop.push(proj(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, 0));
          ptsBot.push(proj(f.x + Math.cos(a) * r, f.y + Math.sin(a) * r, -f.depth));
        }
        for (const pts of [ptsBot, ptsTop]) {
          ctx.beginPath();
          pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
          ctx.closePath();
          ctx.fillStyle = "rgba(15, 118, 110, 0.38)";
          ctx.fill();
          ctx.strokeStyle = "#0f766e";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      } else {
        const hw = f.w / 2, hh = f.h / 2;
        const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
        for (const zVal of [-f.depth, 0]) {
          ctx.beginPath();
          corners.forEach(([dx, dy], idx) => {
            const pt = proj(f.x + dx, f.y + dy, zVal);
            if (idx === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
          });
          ctx.closePath();
          ctx.fillStyle = "rgba(184, 102, 20, 0.34)";
          ctx.fill();
          ctx.strokeStyle = "#b86614";
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }
  }

  return {
    parseOBJ,
    parseSTL,
    parseDAE,
    rotateMesh,
    scaleMesh,
    createDemoLegMesh,
    createDemoLockMesh,
    generateCmkFromFeatures,
    exportCorpusDae,
    drawContact2D,
    drawMesh3D,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = Studio3D;
}
