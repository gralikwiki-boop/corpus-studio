/* ==========================================================================
   Corpus Studio — Studio 3D → Makro (.OBJ / .STL / .DAE / .E3D Importer)
   100% Pure Offline JS: parses 3D meshes & Corpus .E3D element files, lets user
   click holes & pockets directly on the contact plane, exports Corpus .CMK
   ([GRUPA1]/[POCKET]/[JOINT]) and Corpus-oriented COLLADA .DAE (mm, Z_UP)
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

  // ---------- Pure-JS RFC 1950 / 1951 zlib Encoder (for .E3D C6DAT) ----------
  function computeAdler32(bytes) {
    let s1 = 1;
    let s2 = 0;
    for (let i = 0; i < bytes.length; i++) {
      s1 = (s1 + bytes[i]) % 65521;
      s2 = (s2 + s1) % 65521;
    }
    return ((s2 << 16) | s1) >>> 0;
  }

  function deflateZlib(inputBytes) {
    const data = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (data.length === 0) {
      return new Uint8Array([0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01]);
    }
    const adler = computeAdler32(data);
    const chunks = [];
    let off = 0;
    while (off < data.length) {
      const len = Math.min(65535, data.length - off);
      const isLast = off + len >= data.length;
      const nlen = (~len) & 0xffff;
      const block = new Uint8Array(5 + len);
      block[0] = isLast ? 0x01 : 0x00;
      block[1] = len & 0xff;
      block[2] = (len >>> 8) & 0xff;
      block[3] = nlen & 0xff;
      block[4] = (nlen >>> 8) & 0xff;
      block.set(data.subarray(off, off + len), 5);
      chunks.push(block);
      off += len;
    }

    let payloadLen = 0;
    for (const c of chunks) payloadLen += c.length;
    const out = new Uint8Array(2 + payloadLen + 4);
    out[0] = 0x78;
    out[1] = 0x9c;
    let pos = 2;
    for (const c of chunks) {
      out.set(c, pos);
      pos += c.length;
    }
    out[pos] = (adler >>> 24) & 0xff;
    out[pos + 1] = (adler >>> 16) & 0xff;
    out[pos + 2] = (adler >>> 8) & 0xff;
    out[pos + 3] = adler & 0xff;
    return out;
  }

  function encodeBase64(bytes) {
    if (typeof Buffer !== "undefined" && typeof btoa !== "function") {
      return Buffer.from(bytes).toString("base64");
    }
    let bin = "";
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      bin += String.fromCharCode(...bytes.subarray(i, i + step));
    }
    return btoa(bin);
  }

  function deflateZlibBase64(text) {
    const utf8 = new TextEncoder().encode(String(text || ""));
    return encodeBase64(deflateZlib(utf8));
  }

  function formatDelphiCommaText(lines) {
    return lines
      .map(item => {
        const s = String(item ?? "");
        if (s === "" || /[\s,"]/.test(s)) {
          return `"${s.replace(/"/g, '""')}"`;
        }
        return s;
      })
      .join(",");
  }

  // ---------- Corpus .CMK Code Generator from 3D Features (All Parameters Editable) ----------
  function generateCmkFromFeatures(cfg, mesh, features) {
    const safeName = (cfg.name || "OKUCIE_3D").trim();
    const bw = Math.round(mesh.bounds.sx * 10) / 10;
    const bh = Math.round(mesh.bounds.sy * 10) / 10;
    const drills = features.filter(f => f.type === "DRILL");
    const pockets = features.filter(f => f.type === "POCKET");
    const hasThrough = features.some(f => Boolean(f.through));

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
      // Board-mounted mode (J=0): editable placement & edge offsets
      const placement = cfg.placement || "edge_dual";
      const halfSpanExpr = (pockets.length === 1 && drills.length === 0)
        ? "szer_otworu/2"
        : `${(bw / 2).toFixed(1)}`;
      const offY = Number(cfg.offsetY ?? 0) || 0;

      if (placement === "edge_dual") {
        varLines.push(`_typ_frontu=${Number(cfg.frontType) === 1 ? 1 : 0}`);
        varLines.push(`_krawedz=${Number(cfg.edge) === 0 ? 0 : 1}`);
        varLines.push(`_odmak_nakladany=${Number(cfg.gapNak ?? 37)}`);
        varLines.push(`_odmak_blizniaczy=${Number(cfg.gapBlizn ?? 27)}`);
        varLines.push(`_przesuniecie_y=${offY}`);
        varLines.push("_strona_obrobki=0");
        varLines.push("_kat_obrotu=0");
        formLines.push("odmak=IF(typ_frontu=0;odmak_nakladany;odmak_blizniaczy)");
        formLines.push(`srodek_x=IF(krawedz=0;odmak+${halfSpanExpr};obj1.visina-odmak-${halfSpanExpr})`);
        formLines.push("srodek_y=obj1.sirina/2+przesuniecie_y");
      } else if (placement === "edge_left" || placement === "edge_right") {
        const edgeVal = placement === "edge_left" ? 0 : 1;
        varLines.push(`_krawedz=${edgeVal}`);
        varLines.push(`_od_krawedzi=${Number(cfg.gapNak ?? 37)}`);
        varLines.push(`_przesuniecie_y=${offY}`);
        varLines.push("_strona_obrobki=0");
        varLines.push("_kat_obrotu=0");
        formLines.push(`srodek_x=IF(krawedz=0;od_krawedzi+${halfSpanExpr};obj1.visina-od_krawedzi-${halfSpanExpr})`);
        formLines.push("srodek_y=obj1.sirina/2+przesuniecie_y");
      } else if (placement === "center") {
        varLines.push("_przesuniecie_x=0");
        varLines.push(`_przesuniecie_y=${offY}`);
        varLines.push("_strona_obrobki=0");
        varLines.push("_kat_obrotu=0");
        formLines.push("srodek_x=obj1.visina/2+przesuniecie_x");
        formLines.push("srodek_y=obj1.sirina/2+przesuniecie_y");
      } else {
        varLines.push(`_poz_x=${Math.round((Number(cfg.customX ?? 198) || 0) * 100) / 100}`);
        varLines.push(`_poz_y=${Math.round((Number(cfg.customY ?? 235) || 0) * 100) / 100}`);
        varLines.push("_strona_obrobki=0");
        varLines.push("_kat_obrotu=0");
        formLines.push("srodek_x=poz_x");
        formLines.push("srodek_y=poz_y");
      }
    }

    if (hasThrough) {
      varLines.push("_zapas_przelotu=0.5");
      formLines.push("glebokosc_przelotu=obj1.debljina+zapas_przelotu");
    }

    // Pocket variables
    if (pockets.length === 1) {
      const p = pockets[0];
      varLines.push(`_szer_otworu=${p.w}`);
      varLines.push(`_wys_otworu=${p.h}`);
      varLines.push(`_promien_zaoblenia=${p.r}`);
      if (!p.through) varLines.push(`_glebokosc_otworu=${p.depth}`);
      if (p.x !== 0 || p.y !== 0) {
        varLines.push(`_kieszen_dx=${Math.round(p.x * 100) / 100 || 0}`);
        varLines.push(`_kieszen_dy=${Math.round(p.y * 100) / 100 || 0}`);
      }
    } else if (pockets.length > 1) {
      pockets.forEach((p, idx) => {
        const n = idx + 1;
        varLines.push(`_kieszen${n}_szer=${p.w}`);
        varLines.push(`_kieszen${n}_wys=${p.h}`);
        varLines.push(`_kieszen${n}_r=${p.r}`);
        if (!p.through) varLines.push(`_kieszen${n}_gleb=${p.depth}`);
        if (p.x !== 0 || p.y !== 0) {
          varLines.push(`_kieszen${n}_dx=${Math.round(p.x * 100) / 100 || 0}`);
          varLines.push(`_kieszen${n}_dy=${Math.round(p.y * 100) / 100 || 0}`);
        }
      });
    }
    const pTools = pockets.map(p => Number(p.tool ?? cfg.pocketTool ?? 1) || 1);
    const pFeeds = pockets.map(p => Number(p.feed ?? cfg.pocketFeed ?? 2000) || 2000);
    const pCuts = pockets.map(p => (p.cut !== undefined ? Number(p.cut) : 1));
    const samePocketTool = pockets.length > 0 && pTools.every(t => t === pTools[0]);
    const samePocketFeed = pockets.length > 0 && pFeeds.every(f => f === pFeeds[0]);
    const samePocketCut = pockets.length > 0 && pCuts.every(c => c === pCuts[0]);

    if (pockets.length > 0) {
      if (samePocketCut) varLines.push(`_rodzaj_kieszeni=${pCuts[0]}`);
      else pockets.forEach((_, idx) => varLines.push(`_kieszen${idx + 1}_cut=${pCuts[idx]}`));

      if (samePocketTool) varLines.push(`_numer_narzedzia=${pTools[0]}`);
      else pockets.forEach((_, idx) => varLines.push(`_kieszen${idx + 1}_narzedzie=${pTools[idx]}`));

      if (samePocketFeed) varLines.push(`_posuw=${pFeeds[0]}`);
      else pockets.forEach((_, idx) => varLines.push(`_kieszen${idx + 1}_posuw=${pFeeds[idx]}`));
    }

    // Drill variables & tool groups (GP)
    let uniformDrills = false;
    const drillGroups = new Map();
    if (drills.length > 0) {
      uniformDrills = drills.every(
        d => d.dia === drills[0].dia && d.depth === drills[0].depth && Boolean(d.through) === Boolean(drills[0].through)
      );
      if (uniformDrills) {
        varLines.push(`_srednica_otworu=${drills[0].dia}`);
        if (!drills[0].through) varLines.push(`_glebokosc_wiercenia=${drills[0].depth}`);
      } else {
        drills.forEach((d, idx) => {
          const n = idx + 1;
          varLines.push(`_otwor${n}_fi=${d.dia}`);
          if (!d.through) varLines.push(`_otwor${n}_gleb=${d.depth}`);
        });
      }
      if (drills.length <= 8) {
        drills.forEach((d, idx) => {
          const n = idx + 1;
          varLines.push(`_otwor${n}_x=${Math.round(d.x * 100) / 100 || 0}`);
          varLines.push(`_otwor${n}_y=${Math.round(d.y * 100) / 100 || 0}`);
        });
      }
      drills.forEach((d, idx) => {
        const gp = Number(d.tool ?? cfg.drillTool ?? 0) || 0;
        if (!drillGroups.has(gp)) drillGroups.set(gp, []);
        drillGroups.get(gp).push({ d, n: idx + 1 });
      });
      if (drillGroups.size === 1) {
        const onlyGp = drillGroups.keys().next().value;
        varLines.push(`_narzedzie_wiercenia=${onlyGp}`);
      } else {
        let gIdx = 1;
        for (const gp of drillGroups.keys()) {
          varLines.push(`_narzedzie_grupa${gIdx++}=${gp}`);
        }
      }
    }

    const J = cfg.mode === "joint" ? 1 : 0;
    const GS = cfg.mode === "joint" ? "obj2.autost" : "strona_obrobki";

    if (drills.length > 0) {
      const multiGroup = drillGroups.size > 1;
      let gIdx = 1;
      for (const items of drillGroups.values()) {
        const gpVar = multiGroup ? `narzedzie_grupa${gIdx}` : "narzedzie_wiercenia";
        const gLines = [
          `[GRUPA${gIdx}]`,
          `J=${J}`,
          `GB=${items.length}`,
          `GN=${safeName.replace(/\s+/g, "_")}_Otwory${multiGroup ? "_" + gIdx : ""}`,
          "GX=srodek_x",
          "GY=srodek_y",
          `GS=${GS}`,
          "GK=kat_obrotu",
          `GP=${gpVar}`,
        ];
        items.forEach(({ d, n }, localIdx) => {
          const k = localIdx + 1;
          const rxExpr = drills.length <= 8 ? `otwor${n}_x` : d.x.toFixed(2);
          const ryExpr = drills.length <= 8 ? `otwor${n}_y` : d.y.toFixed(2);
          const rfExpr = uniformDrills ? "srednica_otworu" : `otwor${n}_fi`;
          const rdExpr = d.through
            ? "glebokosc_przelotu"
            : (uniformDrills ? "glebokosc_wiercenia" : `otwor${n}_gleb`);
          gLines.push(`RX${k}=${rxExpr}`);
          gLines.push(`RY${k}=${ryExpr}`);
          gLines.push(`RF${k}=${rfExpr}`);
          gLines.push(`RD${k}=${rdExpr}`);
        });
        opBlocks.push(gLines.join("\n"));
        gIdx++;
      }
    }

    pockets.forEach((p, idx) => {
      const n = idx + 1;
      const single = pockets.length === 1;
      const wVar = single ? "szer_otworu" : `kieszen${n}_szer`;
      const hVar = single ? "wys_otworu" : `kieszen${n}_wys`;
      const rVar = single ? "promien_zaoblenia" : `kieszen${n}_r`;
      const dVar = p.through ? "glebokosc_przelotu" : (single ? "glebokosc_otworu" : `kieszen${n}_gleb`);
      const hasOffset = p.x !== 0 || p.y !== 0;
      const gxExpr = hasOffset ? `srodek_x+${single ? "kieszen_dx" : `kieszen${n}_dx`}` : "srodek_x";
      const gyExpr = hasOffset ? `srodek_y+${single ? "kieszen_dy" : `kieszen${n}_dy`}` : "srodek_y";
      const gfeVar = samePocketFeed ? "posuw" : `kieszen${n}_posuw`;
      const pmtVar = samePocketTool ? "numer_narzedzia" : `kieszen${n}_narzedzie`;
      const cutVar = samePocketCut ? "rodzaj_kieszeni" : `kieszen${n}_cut`;
      opBlocks.push(
`[POCKET${n}]
J=${J}
GB=1
GN=${(p.label || "Kieszen_" + n).replace(/\s+/g, "_")}
GD=${dVar}
GX=${gxExpr}
GY=${gyExpr}
GS=${GS}
GK=kat_obrotu
GH=${hVar}
GW=${wVar}
GCR=${rVar}
GSD=1
GXY=80
GFE=${gfeVar}
PMT=${pmtVar}
CUT=${cutVar}`
      );
    });

    if (cfg.hardwareCode && cfg.hardwareCode.trim()) {
      opBlocks.push(`[POTROSNI1]\nGB=1\nPP1=1\nPK1=1\nPS1=${cfg.hardwareCode.trim()}`);
    }

    return [varLines.join("\n"), formLines.join("\n"), ...opBlocks].join("\n\n");
  }

  // ---------- Corpus .E3D Exporter (Element + Embedded Macro + 3D Contour Layers) ----------
  function escXmlAttr(str) {
    return String(str ?? "")
      .replace(/&/g, "&amp;")
      .replace(/"/g, "&quot;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");
  }

  function convexHull2D(pts) {
    if (!pts.length) return [];
    const unique = [];
    const seen = new Set();
    for (const [x, y] of pts) {
      const rx = Math.round(x * 100) / 100;
      const ry = Math.round(y * 100) / 100;
      const key = `${rx},${ry}`;
      if (!seen.has(key)) {
        seen.add(key);
        unique.push([rx, ry]);
      }
    }
    if (unique.length <= 2) return unique;
    unique.sort((a, b) => (a[0] === b[0] ? a[1] - b[1] : a[0] - b[0]));
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lower = [];
    for (const p of unique) {
      while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], p) <= 0) lower.pop();
      lower.push(p);
    }
    const upper = [];
    for (let i = unique.length - 1; i >= 0; i--) {
      const p = unique[i];
      while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], p) <= 0) upper.pop();
      upper.push(p);
    }
    lower.pop();
    upper.pop();
    return lower.concat(upper);
  }

  function u16leHex(n) {
    const v = n & 0xffff;
    const lo = (v & 0xff).toString(16).padStart(2, "0").toUpperCase();
    const hi = ((v >> 8) & 0xff).toString(16).padStart(2, "0").toUpperCase();
    return lo + hi;
  }

  function buildSelBoxHex(baseId) {
    let hex =
      "070D5473656C656374696F6E426F780102000602555103" +
      u16leHex(baseId) +
      "0603707473000000000000000000000000000000000000000000";
    for (let i = 1; i <= 21; i++) {
      hex += u16leHex(baseId + i) + "0000";
    }
    return hex + "00";
  }

  function buildCurveDataHex(baseId) {
    return (
      "070B547275626E65546F636B650102000602555103" +
      u16leHex(baseId) +
      "0603706F73070A5458595A4F626A6563740102000602555103" +
      u16leHex(baseId + 1) +
      "060378797A0000000000000000000000000000803F000603726F74070A5458595A4F626A6563740102000602555103" +
      u16leHex(baseId + 2) +
      "060378797A000000000000000000000000000000000006027570070A5458595A4F626A6563740102000602555103" +
      u16leHex(baseId + 3) +
      "060378797A000000000000803F0000000000000000000603646972070A5458595A4F626A6563740102000602555103" +
      u16leHex(baseId + 4) +
      "060378797A00000000000000000000803F000000000006046678797A070B54466F726D756C6158595A0102000602555103" +
      u16leHex(baseId + 5) +
      "0603666678120000000006036666791200000000060366667A12000000000006036173630900"
    );
  }

  function makeObjUidHex(seed) {
    const lanes = [0x811c9dc5, 0x9e3779b1, 0x85ebca6b, 0xc2b2ae35];
    const s = String(seed || "CORPUS");
    for (let i = 0; i < s.length; i++) {
      const c = s.charCodeAt(i);
      for (let k = 0; k < 4; k++) {
        lanes[k] = Math.imul(lanes[k] ^ (c + i * (k + 1) * 17), 0x01000193) >>> 0;
      }
    }
    return lanes.map(v => v.toString(16).padStart(8, "0").toUpperCase()).join("");
  }

  function buildKrivuljeData(polyXY, bw, bh, curveBaseId = 0x0200) {
    const mx = Math.max(0.001, bw / 1000);
    const mz = Math.max(0.001, bh / 1000);
    const rectPts = [
      [0, 0],
      [mx, 0],
      [mx, mz],
      [0, mz],
    ];
    const items = [
      "0", "G",
      "CUSYSMODE=0", "CUSTYPE=0", "CUSSPSEG=10", "CUSSPNULA=0",
      "CUSSPSTART=0", "CUSSPEND=360", "CUSYROT=1", "CUSSPHERE=0",
      "INFDEF=0", "CLR=160", "CLG=168", "CLB=182", "CLA=255",
      "INFSPOV=-1", "INFSPOV=0", "INFSMAIN=-1", "INFSALL=0", "INFDONE=1",
      "CUSVARS=", "CURVE=-1", "CNNAME=c", "CNOPEN=0", "USEDINTES=1",
      "ISCUTTER=0", "ISCUTTED=0", "CREATOR=0",
    ];
    rectPts.forEach(([ptx, ptz], idx) => {
      items.push(
        `PTOCKA=${idx}`,
        "PTSTYLE=0",
        "PTANMODE=0",
        "PTSEGCOUNT=10",
        `PTX=${ptx.toFixed(6)}`,
        `PTZ=${ptz.toFixed(6)}`,
        "PTDEPTH=0",
        `PTS=${idx * 2}`,
        "PTCLEN=0"
      );
    });
    items.push("CMODE=2", "CCENTARMODE=0", `CURVEDATA=${buildCurveDataHex(curveBaseId)}`);
    return items.map(s => `"${String(s).replace(/"/g, '""')}"`).join(",") + ",";
  }

  function exportCorpusE3D(cfg, mesh, features, cmkCode, cmkEngineRef = null) {
    const safeName = (cfg.name || mesh.name || "OKUCIE_3D").trim();
    const bw = Math.max(1, Math.round(mesh.bounds.sx * 100) / 100);
    const bh = Math.max(1, Math.round(mesh.bounds.sy * 100) / 100);
    const bz = Math.max(1, Math.round(mesh.bounds.sz * 100) / 100);
    const engine = cmkEngineRef || (typeof CmkEngine !== "undefined" ? CmkEngine : null);
    const doc = engine ? engine.parseCmk(cmkCode) : { vars: [], formulas: [], sections: [] };

    const evarAttrs = (doc.vars || [])
      .filter(v => !v.isHeader)
      .map((v, idx) => `VAR${idx}="${escXmlAttr(`${v.name}=${v.value}`)}"`)
      .join(" ");

    const objUid = makeObjUidHex(`${safeName}|${bw}|${bh}|${bz}`);

    let nextUq = 0x0100;
    const elemSelHex = buildSelBoxHex(nextUq);
    nextUq += 22;

    // Build up to 2 silhouette <AD> boards representing the 3D body inside Corpus
    const baseThick = Math.min(5, bz);
    const adNodes = [];

    const ad1SelHex = buildSelBoxHex(nextUq);
    nextUq += 22;
    const ad1KrivData = buildKrivuljeData(null, bw, bh, nextUq);
    nextUq += 6;
    adNodes.push(`      <AD DNAME="Nawierty" ROTGOD="false" DKUT="0" DXPOS="0" DYPOS="0" DZPOS="0" VISINA="${bw}" DUBINA="${bh}" DEBLJINA="${baseThick}" SMJER="2" TIPDASKE="0" FIXTEX="true" VISIBLE="true" BOJA="10066329" PROZIRNO="false" TIPFRONTE="0" XF="" YF="" ZF="" HF="" SF="" DF="" XKUT="0" ZKUT="0" TEXIND="4" MATFOLDER="" MATNAME="mt1_004" MATUID="mt1_004" IGNOREGOD="false" PRIMJEDBA="" PROGRAM="" KXF="" KYF="" KZF="" ARTIKL="false" DSIFRA="${escXmlAttr(safeName)}" PROGRAM1="" PRIMJEDBALIST="" PRDEBLJINA="0" INHFR="false" RUNKOLICINA="0" EIDVR="0" PROIZVODISE="0" DANCH="7">
        <SELBOX>${ad1SelHex}</SELBOX>
        <KRIVULJE DATA="${escXmlAttr(ad1KrivData)}"/>
      </AD>`);

    if (bz > baseThick + 0.5) {
      const upperVerts = mesh.verts.filter(v => v[2] > baseThick - 0.1);
      if (upperVerts.length >= 3) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
        for (const [x, y] of upperVerts) {
          if (x < minX) minX = x; if (x > maxX) maxX = x;
          if (y < minY) minY = y; if (y > maxY) maxY = y;
        }
        const ubw = Math.max(1, Math.round((maxX - minX) * 100) / 100);
        const ubh = Math.max(1, Math.round((maxY - minY) * 100) / 100);
        const upperThick = Math.round((bz - baseThick) * 100) / 100;
        const ad2SelHex = buildSelBoxHex(nextUq);
        nextUq += 22;
        const ad2KrivData = buildKrivuljeData(null, ubw, ubh, nextUq);
        nextUq += 6;
        adNodes.push(`      <AD DNAME="Bryla_3D" ROTGOD="false" DKUT="0" DXPOS="${(minX + bw / 2).toFixed(2)}" DYPOS="${baseThick}" DZPOS="${(maxY - bh / 2).toFixed(2)}" VISINA="${ubw}" DUBINA="${ubh}" DEBLJINA="${upperThick}" SMJER="2" TIPDASKE="0" FIXTEX="true" VISIBLE="true" BOJA="8421504" PROZIRNO="false" TIPFRONTE="0" XF="" YF="" ZF="" HF="" SF="" DF="" XKUT="0" ZKUT="0" TEXIND="4" MATFOLDER="" MATNAME="mt1_004" MATUID="mt1_004" IGNOREGOD="false" PRIMJEDBA="" PROGRAM="" KXF="" KYF="" KZF="" ARTIKL="false" DSIFRA="${escXmlAttr(safeName)}_3D" PROGRAM1="" PRIMJEDBALIST="" PRDEBLJINA="0" INHFR="false" RUNKOLICINA="0" EIDVR="0" PROIZVODISE="0" DANCH="7">
        <SELBOX>${ad2SelHex}</SELBOX>
        <KRIVULJE DATA="${escXmlAttr(ad2KrivData)}"/>
      </AD>`);
      }
    }

    // Encode .CMK sections as zlib C6DAT inside <MM1>
    const mmChildren = [];
    const blockMap = {
      VARIJABLE: "MSVA",
      FORMULE: "MSFO",
      JOINT: "MSJO",
    };
    const secRe = /^\[([^\]]+)\]\s*$/gm;
    const rawText = String(cmkCode || "").replace(/\r\n/g, "\n");
    const matches = [...rawText.matchAll(secRe)];
    for (let i = 0; i < matches.length; i++) {
      const secName = matches[i][1].trim();
      const start = matches[i].index + matches[i][0].length;
      const end = i + 1 < matches.length ? matches[i + 1].index : rawText.length;
      const lines = rawText
        .slice(start, end)
        .split("\n")
        .map(l => l.trim())
        .filter(Boolean);
      if (!lines.length) continue;

      const up = secName.toUpperCase();
      let tag = blockMap[up];
      if (!tag) {
        if (up.startsWith("GRUPA")) tag = "MSGR";
        else if (up.startsWith("RASTER")) tag = "MSRA";
        else if (up.startsWith("PILA") || up.startsWith("SAW")) tag = "MSPI";
        else if (up.startsWith("POTROSNI")) tag = "MSPO";
        else if (up.startsWith("POCKET")) tag = "MSPOCK";
        else if (up.startsWith("RUPA") || up.startsWith("DRILL")) tag = "MSRU";
        else tag = "MSPO";
      }
      const c6 = deflateZlibBase64(formatDelphiCommaText(lines));
      mmChildren.push(`          <${tag} C6DAT="${c6}"/>`);
    }
    if (!mmChildren.some(x => x.includes("<MSVA"))) {
      mmChildren.unshift(`          <MSVA C6DAT="${deflateZlibBase64("")}"/>`);
    }

    const efvkXml = `    <EFVK EVARK0="&quot;Koszt płyty&quot;,,1,round(CB_MatPrice)," EVARK1="&quot;Koszt obrzeża&quot;,,1,round(CB_EdgePrice)," EVARK2="&quot;Koszt okuć &quot;,,1,round(CB_FitPrice)," EVARK3="Zysk_płyta,,0,round(CB_MatPrice*Marza_plyta),&quot;Koszt * Marża handlowa ze zmiennych&quot;" EVARK4="Zysk_obrzeże,,0,round(CB_EdgePrice*Marża_obrzeże)," EVARK5="Zysk_okucia,,0,round(CB_FitPrice*Marża_okucia),">
      <FVKVAR VAR0="Marza_plyta=0" VAR1="Marża_obrzeże=0" VAR2="Marża_okucia=0"/>
    </EFVK>`;

    const xml = `<!-- Ver=17-->
<ELEMENTFILE FILE="${escXmlAttr(safeName)}" VER="17">
  <ELEMENT ECLAS="TElement" ELVL="0" ERC="1001" ENAME="${escXmlAttr(safeName)}" EKUT="0" EXPOX="0" EYPOS="0" EZPOS="0" EVISINA="${bz}" EDUBINA="${bh}" EDEBLJINA="${Number(cfg.board?.t || 18)}" ESIRINA="${bw}" ETIPE="16" EVISIBLE="true" EIMPORTNAME="" ECIJENA="0" EEDITABLE="true" ELOCKED="false" ECJCOUNT="false" EXF="" EYF="" EZF="" EHF="" ESF="" EDF="" EKXF="" EKYF="" EKZF="" EKOL="1" EXKUT="0" EZKUT="0" EOPIS="" ENAPOMENA="" EARTIKL="false" EMINV="0" EMINS="0" EMIND="0" EMAXV="0" EMAXS="0" EMAXD="0" EKORAKV="1" EKORAKS="1" EKORAKD="1" EVKON="true" ESKON="true" EDKON="true" ELOCKV="false" ELOCKS="false" ELOCKD="false" ELOCKN="false" ELPWD="CRP34;36;37;39;34;38;63;" ELLWPWD="CRP110;112;113;115;110;96;45;" ESOFS="0" EDOFS="0" EZID="0" EZIDIND="-1" ETIPIZCJ="2" ECHIBRID="false" ELOG="CRP92;125;113;84;89;41;90;86;124;72;113;109;48;95;" ESIFRA="%NE%" EDEFVIS="0" EDEFDUB="0" EDEFSIR="0" EMODEL="-1" EFIXM="false" EDEMOON="false" ESMKU="0" ETIPKU="0" EDPVE="true" EDPVKUE="true" EDPYE="true" EPPUE="0" EPVNS="false" EIVNE="100" EIDVR="0" EEVENT="OnChange=,OnInsert=,OnLoad=,OnSelect=,OnGetPrice=" EJPD="true" EEZEV="false" EANCH="7" EPRINT="true" EPRINTCH="true" NETPRICERAB="0" NETPRICEMAR="0" OBJUID="${objUid}">
    <SELBOX>${elemSelHex}</SELBOX>
${evarAttrs ? `    <EVAR ${evarAttrs}/>\n` : ""}${efvkXml}
    <SCMENU/>
    <ACCGRP/>
    <DASKE DCOUNT="${adNodes.length}">
${adNodes.join("\n")}
    </DASKE>
    <ELINKS COUNT="1">
      <MAKLINK OB1="0" OB2="-1" CSP="0">
        <MM1 MN="${escXmlAttr(safeName)}">
${mmChildren.join("\n")}
        </MM1>
        <MM2 MN="">
          <MSVA C6DAT="${deflateZlibBase64("")}"/>
        </MM2>
      </MAKLINK>
    </ELINKS>
  </ELEMENT>
</ELEMENTFILE>
`;

    return "\uFEFF" + xml.replace(/\r?\n/g, "\r\n");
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

  // ---------- Board-Context 2D & 3D Preview Renderers ----------
  function computeMountPosition(cfg, mesh, features, board) {
    const bw = mesh ? mesh.bounds.sx : 60;
    const pockets = (features || []).filter(f => f.type === "POCKET");
    const drills = (features || []).filter(f => f.type === "DRILL");
    const halfSpanX = (pockets.length === 1 && drills.length === 0) ? pockets[0].w / 2 : bw / 2;

    if (cfg.mode === "joint") {
      return { mx: board.w / 2, my: board.h / 2, halfSpanX, gap: null, edgeSide: null };
    }

    const placement = cfg.placement || "edge_dual";
    const offY = Number(cfg.offsetY ?? 0) || 0;
    if (placement === "edge_dual") {
      const gap = Number(cfg.frontType) === 1 ? (Number(cfg.gapBlizn ?? 27) || 0) : (Number(cfg.gapNak ?? 37) || 0);
      const edge = Number(cfg.edge) === 0 ? 0 : 1;
      const mx = edge === 0 ? gap + halfSpanX : board.w - gap - halfSpanX;
      return { mx, my: board.h / 2 + offY, halfSpanX, gap, edgeSide: edge === 0 ? "left" : "right" };
    }
    if (placement === "edge_left") {
      const gap = Number(cfg.gapNak ?? 37) || 0;
      return { mx: gap + halfSpanX, my: board.h / 2 + offY, halfSpanX, gap, edgeSide: "left" };
    }
    if (placement === "edge_right") {
      const gap = Number(cfg.gapNak ?? 37) || 0;
      return { mx: board.w - gap - halfSpanX, my: board.h / 2 + offY, halfSpanX, gap, edgeSide: "right" };
    }
    if (placement === "center") {
      return { mx: board.w / 2, my: board.h / 2 + offY, halfSpanX, gap: null, edgeSide: null };
    }
    return {
      mx: Number(cfg.customX ?? board.w / 2),
      my: Number(cfg.customY ?? board.h / 2),
      halfSpanX,
      gap: null,
      edgeSide: null,
    };
  }

  function drawOnBoard2D(canvas, board, mesh, features, selectedIdx, cfg) {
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
    const boardFill = dark ? "#252a34" : "#ede6d6";
    const boardStroke = dark ? "#6d778c" : "#5c5548";
    const gridCol = dark ? "rgba(255,255,255,0.045)" : "rgba(24,26,31,0.05)";
    const dimCol = dark ? "#8c96ab" : "#5d6473";
    const accent = dark ? "#5e9bff" : "#1d5fd6";

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    const padL = 54, padR = 36, padT = 38, padB = 42;
    const scale = Math.min((w - padL - padR) / Math.max(board.w, 1), (h - padT - padB) / Math.max(board.h, 1));
    const bwPx = board.w * scale;
    const bhPx = board.h * scale;
    const ox = padL + (w - padL - padR - bwPx) / 2;
    const oy = padT + (h - padT - padB - bhPx) / 2;
    const tx = x => ox + x * scale;
    const ty = y => oy + bhPx - y * scale;

    ctx.fillStyle = boardFill;
    ctx.fillRect(ox, oy, bwPx, bhPx);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, bwPx, bhPx);
    ctx.clip();
    ctx.strokeStyle = gridCol;
    ctx.lineWidth = 1;
    for (let gx = 50; gx < board.w; gx += 50) {
      ctx.beginPath(); ctx.moveTo(tx(gx), oy); ctx.lineTo(tx(gx), oy + bhPx); ctx.stroke();
    }
    for (let gy = 50; gy < board.h; gy += 50) {
      ctx.beginPath(); ctx.moveTo(ox, ty(gy)); ctx.lineTo(ox + bwPx, ty(gy)); ctx.stroke();
    }
    ctx.restore();

    ctx.strokeStyle = boardStroke;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ox, oy, bwPx, bhPx);

    // Midpoint hairline
    ctx.save();
    ctx.strokeStyle = dark ? "rgba(94,155,255,0.35)" : "rgba(29,95,214,0.3)";
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.moveTo(ox, ty(board.h / 2));
    ctx.lineTo(ox + bwPx, ty(board.h / 2));
    ctx.stroke();
    ctx.restore();

    const pos = computeMountPosition(cfg, mesh, features, board);
    const mb = mesh.bounds;

    // Draw 3D mesh XY footprint at (pos.mx, pos.my)
    const stride = Math.max(1, Math.floor(mesh.tris.length / 2000));
    ctx.fillStyle = dark ? "rgba(94,155,255,0.14)" : "rgba(29,95,214,0.10)";
    ctx.strokeStyle = dark ? "rgba(173,181,196,0.45)" : "rgba(44,50,62,0.42)";
    ctx.lineWidth = 0.8;
    ctx.beginPath();
    for (let i = 0; i < mesh.tris.length; i += stride) {
      const [i0, i1, i2] = mesh.tris[i];
      const v0 = mesh.verts[i0], v1 = mesh.verts[i1], v2 = mesh.verts[i2];
      if (!v0 || !v1 || !v2) continue;
      ctx.moveTo(tx(pos.mx + v0[0]), ty(pos.my + v0[1]));
      ctx.lineTo(tx(pos.mx + v1[0]), ty(pos.my + v1[1]));
      ctx.lineTo(tx(pos.mx + v2[0]), ty(pos.my + v2[1]));
      ctx.closePath();
    }
    ctx.fill();
    ctx.stroke();

    // Hardware bounding box + crosshair
    ctx.save();
    ctx.strokeStyle = accent;
    ctx.setLineDash([4, 3]);
    ctx.lineWidth = 1.1;
    ctx.strokeRect(tx(pos.mx + mb.minX), ty(pos.my + mb.maxY), mb.sx * scale, mb.sy * scale);
    ctx.restore();

    // Draw features in board coords
    features.forEach((f, idx) => {
      const fxBoard = pos.mx + f.x;
      const fyBoard = pos.my + f.y;
      const fx = tx(fxBoard);
      const fy = ty(fyBoard);
      const sel = idx === selectedIdx;
      const outOfBounds = fxBoard < 0 || fxBoard > board.w || fyBoard < 0 || fyBoard > board.h;
      if (f.type === "DRILL") {
        const r = Math.max(3.5, (f.dia / 2) * scale);
        ctx.beginPath();
        ctx.arc(fx, fy, r, 0, Math.PI * 2);
        ctx.fillStyle = outOfBounds ? "rgba(220,38,38,0.28)" : (sel ? "rgba(29,95,214,0.34)" : "rgba(15,118,110,0.28)");
        ctx.fill();
        ctx.strokeStyle = outOfBounds ? "#dc2626" : (sel ? accent : "#0f766e");
        ctx.lineWidth = sel ? 2.2 : 1.5;
        ctx.stroke();
      } else {
        const pw = f.w * scale, ph = f.h * scale, pr = Math.min(f.r * scale, pw / 2, ph / 2);
        const x0 = fx - pw / 2, y0 = fy - ph / 2;
        ctx.beginPath();
        ctx.moveTo(x0 + pr, y0);
        ctx.lineTo(x0 + pw - pr, y0); ctx.arcTo(x0 + pw, y0, x0 + pw, y0 + pr, pr);
        ctx.lineTo(x0 + pw, y0 + ph - pr); ctx.arcTo(x0 + pw, y0 + ph, x0 + pw - pr, y0 + ph, pr);
        ctx.lineTo(x0 + pr, y0 + ph); ctx.arcTo(x0, y0 + ph, x0, y0 + ph - pr, pr);
        ctx.lineTo(x0, y0 + pr); ctx.arcTo(x0, y0, x0 + pr, y0, pr);
        ctx.closePath();
        ctx.fillStyle = outOfBounds ? "rgba(220,38,38,0.26)" : (sel ? "rgba(29,95,214,0.30)" : "rgba(184,102,20,0.24)");
        ctx.fill();
        ctx.strokeStyle = outOfBounds ? "#dc2626" : (sel ? accent : "#b86614");
        ctx.lineWidth = sel ? 2.2 : 1.7;
        ctx.stroke();
      }
    });

    // Edge-gap readout line
    if (pos.edgeSide === "right" || pos.edgeSide === "left") {
      const gapX0 = pos.edgeSide === "right" ? tx(pos.mx + pos.halfSpanX) : ox;
      const gapX1 = pos.edgeSide === "right" ? ox + bwPx : tx(pos.mx - pos.halfSpanX);
      const dimY = Math.max(oy + 12, ty(pos.my + mb.maxY) - 14);
      ctx.save();
      ctx.strokeStyle = accent;
      ctx.fillStyle = accent;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(gapX0, dimY);
      ctx.lineTo(gapX1, dimY);
      ctx.stroke();
      ctx.font = "600 10.5px ui-monospace, monospace";
      ctx.textAlign = "center";
      ctx.fillText(`${pos.gap.toFixed(1)} mm`, (gapX0 + gapX1) / 2, dimY - 5);
      ctx.restore();
    }

    // Labels
    ctx.font = "600 11px ui-monospace, monospace";
    ctx.fillStyle = dimCol;
    ctx.textAlign = "left";
    ctx.fillText(`Formatka ${board.w}×${board.h}×${board.t} mm | Pozycja: X=${pos.mx.toFixed(1)}, Y=${pos.my.toFixed(1)}`, 12, 18);
    ctx.textAlign = "center";
    ctx.fillText(`visina (X) = ${board.w} mm`, ox + bwPx / 2, oy + bhPx + 20);
    ctx.save();
    ctx.translate(ox - 20, oy + bhPx / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.fillText(`sirina (Y) = ${board.h} mm`, 0, 0);
    ctx.restore();

    return { ox, oy, bh: bhPx, scale, bw: board.w, boardH: board.h, mx: pos.mx, my: pos.my };
  }

  function drawOnBoard3D(canvas, board, mesh, features, cam, cfg) {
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

    const mb = mesh.bounds;
    const maxDim = Math.max(board.w, board.h, mb.sz + board.t, 120);
    const scale = (Math.min(w, h) * 0.70) / maxDim;
    const cyaw = Math.cos(cam.yaw), syaw = Math.sin(cam.yaw);
    const cp = Math.cos(cam.pitch), sp = Math.sin(cam.pitch);
    const cz = (mb.sz - board.t) * 0.25;

    function proj(x, y, z) {
      const rz = z - cz;
      const x1 = x * cyaw - y * syaw;
      const y1 = x * syaw + y * cyaw;
      const z2 = rz * cp - y1 * sp;
      const depth = y1 * cp + rz * sp;
      return [w / 2 + x1 * scale, h / 2 - z2 * scale, depth];
    }

    // Board slab: [-bw/2..bw/2] x [-bh/2..bh/2] x [-bt..0]
    const hx = board.w / 2, hy = board.h / 2, bt = board.t;
    const bv = [
      [-hx, -hy, -bt], [hx, -hy, -bt], [hx, hy, -bt], [-hx, hy, -bt],
      [-hx, -hy, 0], [hx, -hy, 0], [hx, hy, 0], [-hx, hy, 0],
    ];
    const bProj = bv.map(v => proj(v[0], v[1], v[2]));
    const bFaces = [
      { idx: [0, 1, 2, 3], shade: 0.72 },
      { idx: [0, 1, 5, 4], shade: 0.80 },
      { idx: [1, 2, 6, 5], shade: 0.86 },
      { idx: [2, 3, 7, 6], shade: 0.76 },
      { idx: [3, 0, 4, 7], shade: 0.84 },
      { idx: [4, 5, 6, 7], shade: 1.0 },
    ].map(f => ({
      pts: f.idx.map(i => bProj[i]),
      d: f.idx.reduce((s, i) => s + bProj[i][2], 0) / 4,
      shade: f.shade,
    })).sort((a, b) => a.d - b.d);

    for (const f of bFaces) {
      ctx.beginPath();
      f.pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
      ctx.closePath();
      if (dark) {
        const g = Math.round(45 * f.shade);
        ctx.fillStyle = `rgb(${g}, ${g + 6}, ${g + 16})`;
        ctx.strokeStyle = "rgba(180,192,214,0.28)";
      } else {
        const r = Math.round(237 * f.shade), g = Math.round(227 * f.shade), bl = Math.round(206 * f.shade);
        ctx.fillStyle = `rgb(${r}, ${g}, ${bl})`;
        ctx.strokeStyle = "rgba(92,85,72,0.45)";
      }
      ctx.lineWidth = 1;
      ctx.fill();
      ctx.stroke();
    }

    const pos = computeMountPosition(cfg, mesh, features, board);
    const oxW = pos.mx - hx;
    const oyW = pos.my - hy;

    // Draw 3D mesh mounted on top of the board at (oxW, oyW, 0)
    const stride = Math.max(1, Math.floor(mesh.tris.length / 2200));
    const drawList = [];
    for (let i = 0; i < mesh.tris.length; i += stride) {
      const [i0, i1, i2] = mesh.tris[i];
      const v0 = mesh.verts[i0], v1 = mesh.verts[i1], v2 = mesh.verts[i2];
      if (!v0 || !v1 || !v2) continue;
      const a = proj(oxW + v0[0], oyW + v0[1], v0[2]);
      const bb = proj(oxW + v1[0], oyW + v1[1], v1[2]);
      const c = proj(oxW + v2[0], oyW + v2[1], v2[2]);
      const ux = v1[0] - v0[0], uy = v1[1] - v0[1], uz = v1[2] - v0[2];
      const vx = v2[0] - v0[0], vy = v2[1] - v0[1], vz = v2[2] - v0[2];
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const nl = Math.hypot(nx, ny, nz) || 1;
      const shade = 0.55 + 0.45 * Math.abs((nx * 0.4 + ny * 0.5 + nz * 0.76) / nl);
      drawList.push({ a, b: bb, c, d: (a[2] + bb[2] + c[2]) / 3, shade });
    }
    drawList.sort((p, q) => p.d - q.d);

    for (const t of drawList) {
      const base = dark ? 120 : 145;
      const v = Math.round(base * t.shade);
      ctx.beginPath();
      ctx.moveTo(t.a[0], t.a[1]);
      ctx.lineTo(t.b[0], t.b[1]);
      ctx.lineTo(t.c[0], t.c[1]);
      ctx.closePath();
      ctx.fillStyle = `rgba(${v}, ${v + 12}, ${v + 28}, 0.78)`;
      ctx.fill();
      ctx.strokeStyle = dark ? "rgba(255,255,255,0.14)" : "rgba(24,26,31,0.16)";
      ctx.lineWidth = 0.6;
      ctx.stroke();
    }

    // Draw drills & pockets cutting into the board
    for (const f of features) {
      const fxW = oxW + f.x;
      const fyW = oyW + f.y;
      const cutDepth = f.through ? board.t + 0.5 : f.depth;
      if (f.type === "DRILL") {
        const r = f.dia / 2;
        const ptsTop = [], ptsBot = [];
        for (let s = 0; s < 14; s++) {
          const a = (s / 14) * Math.PI * 2;
          ptsTop.push(proj(fxW + Math.cos(a) * r, fyW + Math.sin(a) * r, 0.2));
          ptsBot.push(proj(fxW + Math.cos(a) * r, fyW + Math.sin(a) * r, -cutDepth));
        }
        for (const pts of [ptsBot, ptsTop]) {
          ctx.beginPath();
          pts.forEach((pt, idx) => (idx === 0 ? ctx.moveTo(pt[0], pt[1]) : ctx.lineTo(pt[0], pt[1])));
          ctx.closePath();
          ctx.fillStyle = "rgba(15, 118, 110, 0.42)";
          ctx.fill();
          ctx.strokeStyle = "#0f766e";
          ctx.lineWidth = 1.6;
          ctx.stroke();
        }
      } else {
        const hw = f.w / 2, hh = f.h / 2;
        const corners = [[-hw, -hh], [hw, -hh], [hw, hh], [-hw, hh]];
        for (const zVal of [-cutDepth, 0.2]) {
          ctx.beginPath();
          corners.forEach(([dx, dy], idx) => {
            const pt = proj(fxW + dx, fyW + dy, zVal);
            if (idx === 0) ctx.moveTo(pt[0], pt[1]); else ctx.lineTo(pt[0], pt[1]);
          });
          ctx.closePath();
          ctx.fillStyle = "rgba(184, 102, 20, 0.36)";
          ctx.fill();
          ctx.strokeStyle = "#b86614";
          ctx.lineWidth = 1.8;
          ctx.stroke();
        }
      }
    }
  }

  // ---------- Corpus .E3D Importer (XML + zlib C6DAT + KRIVULJE + Boards) ----------
  function decodeXmlEntities(str) {
    if (!str || str.indexOf("&") === -1) return str || "";
    return String(str).replace(/&(#x[0-9a-fA-F]+|#\d+|quot|apos|lt|gt|amp);/g, (m, ent) => {
      switch (ent) {
        case "quot": return '"';
        case "apos": return "'";
        case "lt": return "<";
        case "gt": return ">";
        case "amp": return "&";
        default:
          if (ent[0] === "#") {
            const cp = ent[1] === "x" || ent[1] === "X"
              ? parseInt(ent.slice(2), 16)
              : parseInt(ent.slice(1), 10);
            return Number.isFinite(cp) ? String.fromCodePoint(cp) : m;
          }
          return m;
      }
    });
  }

  function decodeBase64(b64) {
    const clean = String(b64 || "").replace(/\s+/g, "");
    if (!clean) return new Uint8Array(0);
    if (typeof atob === "function") {
      const bin = atob(clean);
      const out = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    if (typeof Buffer !== "undefined") {
      return new Uint8Array(Buffer.from(clean, "base64"));
    }
    throw new Error("Brak dekodera Base64 w środowisku uruchomieniowym.");
  }

  const DEFLATE_LEN_BASE = [
    3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31,
    35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258,
  ];
  const DEFLATE_LEN_EXTRA = [
    0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2,
    3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0,
  ];
  const DEFLATE_DIST_BASE = [
    1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193,
    257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577,
  ];
  const DEFLATE_DIST_EXTRA = [
    0, 0, 0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 5, 5, 6, 6,
    7, 7, 8, 8, 9, 9, 10, 10, 11, 11, 12, 12, 13, 13,
  ];
  const DEFLATE_CL_ORDER = [16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15];

  function buildHuffmanTable(lengths) {
    let maxBits = 0;
    for (let i = 0; i < lengths.length; i++) {
      if (lengths[i] > maxBits) maxBits = lengths[i];
    }
    const counts = new Int32Array(maxBits + 1);
    for (let i = 0; i < lengths.length; i++) {
      if (lengths[i] > 0) counts[lengths[i]]++;
    }
    const offsets = new Int32Array(maxBits + 1);
    let total = 0;
    for (let b = 1; b <= maxBits; b++) {
      offsets[b] = total;
      total += counts[b];
    }
    const syms = new Int32Array(total);
    for (let sym = 0; sym < lengths.length; sym++) {
      const len = lengths[sym];
      if (len > 0) {
        syms[offsets[len]++] = sym;
      }
    }
    return { counts, syms, maxBits };
  }

  const FIXED_LIT_TREE = (() => {
    const lens = new Uint8Array(288);
    for (let i = 0; i <= 143; i++) lens[i] = 8;
    for (let i = 144; i <= 255; i++) lens[i] = 9;
    for (let i = 256; i <= 279; i++) lens[i] = 7;
    for (let i = 280; i <= 287; i++) lens[i] = 8;
    return buildHuffmanTable(lens);
  })();

  const FIXED_DIST_TREE = (() => {
    const lens = new Uint8Array(32);
    lens.fill(5);
    return buildHuffmanTable(lens);
  })();

  function inflateZlib(inputBytes) {
    const bytes = inputBytes instanceof Uint8Array ? inputBytes : new Uint8Array(inputBytes);
    if (bytes.length < 6) throw new Error("Dane zlib są zbyt krótkie.");
    const cmf = bytes[0];
    const flg = bytes[1];
    if ((cmf & 0x0f) !== 8 || (((cmf << 8) | flg) % 31) !== 0) {
      throw new Error("Nieprawidłowy nagłówek zlib (C6DAT).");
    }

    let pos = 2;
    if (flg & 0x20) pos += 4; // FDICT
    if (pos >= bytes.length) throw new Error("Brak strumienia DEFLATE po nagłówku zlib.");

    let bitBuf = 0;
    let bitCnt = 0;

    function ensureBits(n) {
      while (bitCnt < n) {
        if (pos >= bytes.length) throw new Error("Nieoczekiwany koniec strumienia DEFLATE.");
        bitBuf |= bytes[pos++] << bitCnt;
        bitCnt += 8;
      }
    }

    function readBits(n) {
      if (n === 0) return 0;
      ensureBits(n);
      const val = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n;
      bitCnt -= n;
      return val;
    }

    function alignToByte() {
      bitBuf = 0;
      bitCnt = 0;
    }

    function decodeSymbol(tree) {
      let code = 0;
      let first = 0;
      let index = 0;
      for (let len = 1; len <= tree.maxBits; len++) {
        code |= readBits(1);
        const count = tree.counts[len];
        if (code - count < first) {
          return tree.syms[index + (code - first)];
        }
        index += count;
        first += count;
        first <<= 1;
        code <<= 1;
      }
      throw new Error("Błąd dekodowania kodu Huffmana w strumieniu zlib.");
    }

    const out = [];
    let bfinal = 0;
    while (!bfinal) {
      bfinal = readBits(1);
      const btype = readBits(2);
      if (btype === 0) {
        alignToByte();
        if (pos + 4 > bytes.length) throw new Error("Uszkodzony blok nieskompresowany DEFLATE.");
        const len = bytes[pos] | (bytes[pos + 1] << 8);
        const nlen = bytes[pos + 2] | (bytes[pos + 3] << 8);
        pos += 4;
        if ((len ^ 0xffff) !== nlen) throw new Error("Niezgodna długość bloku DEFLATE.");
        if (pos + len > bytes.length) throw new Error("Przekroczono rozmiar bufora DEFLATE.");
        for (let i = 0; i < len; i++) out.push(bytes[pos++]);
      } else if (btype === 1 || btype === 2) {
        let litTree = FIXED_LIT_TREE;
        let distTree = FIXED_DIST_TREE;
        if (btype === 2) {
          const hlit = readBits(5) + 257;
          const hdist = readBits(5) + 1;
          const hclen = readBits(4) + 4;
          const clLens = new Uint8Array(19);
          for (let i = 0; i < hclen; i++) {
            clLens[DEFLATE_CL_ORDER[i]] = readBits(3);
          }
          const clTree = buildHuffmanTable(clLens);
          const totalLens = hlit + hdist;
          const allLens = new Uint8Array(totalLens);
          let idx = 0;
          while (idx < totalLens) {
            const sym = decodeSymbol(clTree);
            if (sym < 16) {
              allLens[idx++] = sym;
            } else {
              let rep = 0;
              let val = 0;
              if (sym === 16) {
                if (idx === 0) throw new Error("Błędny symbol powtórzenia 16 w DEFLATE.");
                val = allLens[idx - 1];
                rep = 3 + readBits(2);
              } else if (sym === 17) {
                val = 0;
                rep = 3 + readBits(3);
              } else {
                val = 0;
                rep = 11 + readBits(7);
              }
              while (rep-- > 0 && idx < totalLens) {
                allLens[idx++] = val;
              }
            }
          }
          litTree = buildHuffmanTable(allLens.subarray(0, hlit));
          distTree = buildHuffmanTable(allLens.subarray(hlit, totalLens));
        }

        while (true) {
          const sym = decodeSymbol(litTree);
          if (sym < 256) {
            out.push(sym);
          } else if (sym === 256) {
            break;
          } else if (sym <= 285) {
            const lenIdx = sym - 257;
            const length = DEFLATE_LEN_BASE[lenIdx] + readBits(DEFLATE_LEN_EXTRA[lenIdx]);
            const distSym = decodeSymbol(distTree);
            if (distSym >= 30) throw new Error("Nieprawidłowy kod dystansu DEFLATE.");
            const dist = DEFLATE_DIST_BASE[distSym] + readBits(DEFLATE_DIST_EXTRA[distSym]);
            if (dist > out.length) throw new Error("Nieprawidłowe odwołanie wsteczne DEFLATE.");
            for (let k = 0; k < length; k++) {
              out.push(out[out.length - dist]);
            }
          } else {
            throw new Error(`Nieprawidłowy symbol DEFLATE: ${sym}`);
          }
        }
      } else {
        throw new Error("Nieobsługiwany typ bloku DEFLATE (BTYPE=3).");
      }
    }

    return new Uint8Array(out);
  }

  function inflateZlibText(b64) {
    const raw = decodeBase64(b64);
    if (!raw.length) return "";
    const out = inflateZlib(raw);
    return new TextDecoder("utf-8").decode(out);
  }

  function parseDelphiCommaText(str) {
    const s = String(str || "");
    if (!s.trim()) return [];
    const items = [];
    let cur = "";
    let inQuotes = false;
    let hadToken = false;

    for (let i = 0; i < s.length; i++) {
      const ch = s[i];
      if (inQuotes) {
        if (ch === '"') {
          if (s[i + 1] === '"') {
            cur += '"';
            i++;
          } else {
            inQuotes = false;
          }
        } else {
          cur += ch;
        }
      } else {
        if (ch === '"' && !hadToken) {
          inQuotes = true;
          hadToken = true;
        } else if (ch === "," || ch === "\r" || ch === "\n") {
          const trimmed = cur.trim();
          if (trimmed) items.push(trimmed);
          cur = "";
          hadToken = false;
        } else {
          if (!/\s/.test(ch) || hadToken) {
            cur += ch;
            hadToken = true;
          }
        }
      }
    }
    const last = cur.trim();
    if (last) items.push(last);
    return items;
  }

  function parseXml(xmlText) {
    let s = String(xmlText || "");
    if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
    const root = { tag: "#root", attrs: {}, children: [], text: "" };
    const stack = [root];
    let i = 0;
    const n = s.length;

    while (i < n) {
      const lt = s.indexOf("<", i);
      if (lt === -1) {
        if (i < n) stack[stack.length - 1].text += decodeXmlEntities(s.slice(i));
        break;
      }
      if (lt > i) {
        stack[stack.length - 1].text += decodeXmlEntities(s.slice(i, lt));
      }

      if (s.startsWith("<!--", lt)) {
        const end = s.indexOf("-->", lt + 4);
        i = end === -1 ? n : end + 3;
        continue;
      }
      if (s.startsWith("<?", lt)) {
        const end = s.indexOf("?>", lt + 2);
        i = end === -1 ? n : end + 2;
        continue;
      }
      if (s.startsWith("<![CDATA[", lt)) {
        const end = s.indexOf("]]>", lt + 9);
        if (end === -1) {
          stack[stack.length - 1].text += s.slice(lt + 9);
          break;
        }
        stack[stack.length - 1].text += s.slice(lt + 9, end);
        i = end + 3;
        continue;
      }
      if (s.startsWith("<!", lt)) {
        const end = s.indexOf(">", lt + 2);
        i = end === -1 ? n : end + 1;
        continue;
      }
      if (s.startsWith("</", lt)) {
        const end = s.indexOf(">", lt + 2);
        if (end === -1) break;
        const closeTag = s.slice(lt + 2, end).trim();
        for (let k = stack.length - 1; k >= 1; k--) {
          if (stack[k].tag === closeTag) {
            stack.length = k;
            break;
          }
        }
        i = end + 1;
        continue;
      }

      // Opening or self-closing tag
      let p = lt + 1;
      while (p < n && !/[\s/>]/.test(s[p])) p++;
      const tag = s.slice(lt + 1, p);
      const attrs = {};
      let selfClose = false;

      while (p < n) {
        while (p < n && /\s/.test(s[p])) p++;
        if (p >= n) break;
        if (s[p] === "/") {
          selfClose = true;
          p++;
          while (p < n && s[p] !== ">") p++;
          p++;
          break;
        }
        if (s[p] === ">") {
          p++;
          break;
        }
        const nameStart = p;
        while (p < n && !/[\s=/>]/.test(s[p])) p++;
        const attrName = s.slice(nameStart, p);
        while (p < n && /\s/.test(s[p])) p++;
        let attrVal = "";
        if (s[p] === "=") {
          p++;
          while (p < n && /\s/.test(s[p])) p++;
          const q = s[p];
          if (q === '"' || q === "'") {
            p++;
            const valStart = p;
            while (p < n && s[p] !== q) p++;
            attrVal = decodeXmlEntities(s.slice(valStart, p));
            if (s[p] === q) p++;
          } else {
            const valStart = p;
            while (p < n && !/[\s/>]/.test(s[p])) p++;
            attrVal = decodeXmlEntities(s.slice(valStart, p));
          }
        }
        if (attrName) attrs[attrName] = attrVal;
      }

      if (tag) {
        const node = { tag, attrs, children: [], text: "" };
        stack[stack.length - 1].children.push(node);
        if (!selfClose) stack.push(node);
      }
      i = p;
    }

    return root;
  }

  function inferMacroSectionType(tagName, lines) {
    const tag = String(tagName || "").toUpperCase();
    const directMap = {
      MSVA: "VARIJABLE",
      MSFO: "FORMULE",
      MSJO: "JOINT",
      MSRA: "RASTER",
      MSGR: "GRUPA",
      MSPI: "PILA",
      MSPOCK: "POCKET",
      MSPK: "POCKET",
      MSPC: "POCKET",
      MSPT: "POTROSNI",
      MSPM: "POTROSNI",
      MSRU: "RUPA",
      MSDR: "RUPA",
    };
    if (directMap[tag]) return directMap[tag];

    const keys = new Set();
    for (const line of lines) {
      const eq = line.indexOf("=");
      if (eq > 0) keys.add(line.slice(0, eq).trim().toUpperCase());
    }
    if (keys.has("PS1") || keys.has("PP1") || keys.has("PK1")) return "POTROSNI";
    if (keys.has("GW") || keys.has("GH") || keys.has("GCR") || keys.has("PMT") || keys.has("CUT")) return "POCKET";
    if (keys.has("RX1") || keys.has("RY1") || keys.has("RF1")) return "GRUPA";
    if (keys.has("PSP") || keys.has("PX") || keys.has("PY") || keys.has("GX2") || keys.has("GY2")) return "PILA";
    if (keys.has("GF") || keys.has("GR") || keys.has("GKX") || keys.has("GKY")) return "RASTER";
    if (keys.has("JX") || keys.has("JY") || keys.has("JZ") || keys.has("CONNECT") || keys.has("AUTOON")) return "JOINT";
    return tag;
  }

  function extractMacroFromMM(mmNode, linkMeta, boards, elemInfo) {
    const rawSections = [];
    for (const child of mmNode.children) {
      const c6 = child.attrs?.C6DAT;
      if (!c6) continue;
      const decoded = inflateZlibText(c6);
      const lines = parseDelphiCommaText(decoded);
      if (!lines.length) continue;
      const secType = inferMacroSectionType(child.tag, lines);
      rawSections.push({ type: secType, lines });
    }
    if (!rawSections.length) return null;

    const unnumbered = new Set(["VARIJABLE", "FORMULE", "JOINT"]);
    const counters = {};
    const numbered = rawSections.map(s => {
      if (unnumbered.has(s.type)) return { header: s.type, type: s.type, lines: s.lines };
      counters[s.type] = (counters[s.type] || 0) + 1;
      return { header: `${s.type}${counters[s.type]}`, type: s.type, lines: s.lines };
    });

    const priority = type => {
      if (type === "VARIJABLE") return 0;
      if (type === "FORMULE") return 1;
      if (type === "JOINT") return 2;
      if (type === "POTROSNI") return 4;
      return 3;
    };
    numbered.sort((a, b) => priority(a.type) - priority(b.type));

    const code = numbered.map(s => `[${s.header}]\n${s.lines.join("\n")}`).join("\n\n");
    const hasJoint = numbered.some(s =>
      s.type === "JOINT" || s.lines.some(l => /^J\s*=\s*1\b/i.test(l))
    );

    const obIdx = linkMeta.boardIndex;
    const refBoard = obIdx >= 0 && boards[obIdx] ? boards[obIdx] : null;
    const board = refBoard
      ? {
          w: Math.max(10, Math.round(refBoard.visina * 100) / 100),
          h: Math.max(10, Math.round(refBoard.dubina * 100) / 100),
          t: elemInfo.debljina || 18,
        }
      : {
          w: Math.max(60, Math.round((elemInfo.sirina || 396) * 100) / 100),
          h: Math.max(60, Math.round((elemInfo.dubina || 470) * 100) / 100),
          t: elemInfo.debljina || 18,
        };

    const mnRaw = (mmNode.attrs?.MN || "").trim();
    const fallbackName = `${elemInfo.name || "ELEMENT"}_MAKRO_${linkMeta.linkIdx}`;
    const name = mnRaw || fallbackName;
    const filename = name.replace(/\s+/g, "_").toUpperCase() + ".CMK";

    return {
      name,
      filename,
      code,
      ob1: linkMeta.ob1,
      ob2: linkMeta.ob2,
      boardIndex: obIdx,
      board,
      boardName: refBoard ? refBoard.name : "",
      hasJoint,
    };
  }

  function parseKrivuljePolygon(dataStr) {
    if (!dataStr) return null;
    const tokens = parseDelphiCommaText(dataStr);
    if (!tokens.length) return null;

    let cusysmode = 0;
    let cnOpen = false;
    const pts = [];
    let cur = null;

    for (const tok of tokens) {
      const eq = tok.indexOf("=");
      if (eq === -1) continue;
      const k = tok.slice(0, eq).trim().toUpperCase();
      const v = tok.slice(eq + 1).trim();
      if (k === "CUSYSMODE") {
        cusysmode = Math.round(parseFloat(v.replace(",", ".")) || 0);
      } else if (k === "CNOPEN") {
        cnOpen = parseInt(v, 10) === 1;
      } else if (k === "PTOCKA") {
        cur = { x: 0, z: 0, style: 0, r: 0, sm: 1 };
        pts.push(cur);
      } else if (cur) {
        const num = parseFloat(v.replace(",", "."));
        if (k === "PTX" && Number.isFinite(num)) cur.x = num * 1000;
        else if (k === "PTZ" && Number.isFinite(num)) cur.z = num * 1000;
        else if (k === "PTSTYLE" && Number.isFinite(num)) cur.style = Math.round(num);
        else if (k === "PTARRA" && Number.isFinite(num)) cur.r = num * 1000;
        else if (k === "PTARSM" && Number.isFinite(num)) cur.sm = num;
      }
    }

    if (cusysmode === 0 || pts.length < 3) return null;

    const poly = [];
    const pushUnique = (x, z) => {
      if (poly.length > 0) {
        const prev = poly[poly.length - 1];
        if (Math.hypot(x - prev[0], z - prev[1]) < 1e-4) return;
      }
      poly.push([x, z]);
    };

    const count = cnOpen ? pts.length - 1 : pts.length;
    for (let i = 0; i < count; i++) {
      const p0 = pts[i];
      const p1 = pts[(i + 1) % pts.length];
      pushUnique(p0.x, p0.z);

      const dx = p1.x - p0.x;
      const dz = p1.z - p0.z;
      const d = Math.hypot(dx, dz);
      if (p0.style === 2 && p0.r > 0.01 && d > 1e-4 && d <= 2 * p0.r + 0.01) {
        const r = Math.max(p0.r, d / 2);
        const h = Math.sqrt(Math.max(0, r * r - (d / 2) * (d / 2)));
        const sign = p0.sm <= 0 ? -1 : 1;
        const mx = (p0.x + p1.x) / 2;
        const mz = (p0.z + p1.z) / 2;
        const cx = mx + (-dz / d) * h * sign;
        const cz = mz + (dx / d) * h * sign;
        const a0 = Math.atan2(p0.z - cz, p0.x - cx);
        const a1 = Math.atan2(p1.z - cz, p1.x - cx);
        let da = a1 - a0;
        while (da <= -Math.PI) da += Math.PI * 2;
        while (da > Math.PI) da -= Math.PI * 2;
        const segs = 6;
        for (let s = 1; s < segs; s++) {
          const ang = a0 + (da * s) / segs;
          pushUnique(cx + Math.cos(ang) * r, cz + Math.sin(ang) * r);
        }
      }
    }

    if (poly.length >= 2 && Math.hypot(poly[0][0] - poly[poly.length - 1][0], poly[0][1] - poly[poly.length - 1][1]) < 1e-4) {
      poly.pop();
    }
    return poly.length >= 3 ? poly : null;
  }

  function addExtrudedPolygonMesh(poly2d, mapPointFn, verts, tris) {
    if (!poly2d || poly2d.length < 3) return;
    let area2 = 0;
    for (let i = 0; i < poly2d.length; i++) {
      const a = poly2d[i];
      const b = poly2d[(i + 1) % poly2d.length];
      area2 += a[0] * b[1] - b[0] * a[1];
    }
    const pts = area2 < 0 ? [...poly2d].reverse() : [...poly2d];
    const n = pts.length;

    const botBase = verts.length;
    for (let i = 0; i < n; i++) verts.push(mapPointFn(pts[i][0], pts[i][1], false));
    const topBase = verts.length;
    for (let i = 0; i < n; i++) verts.push(mapPointFn(pts[i][0], pts[i][1], true));

    // Ear clipping triangulation in 2D CCW
    const indices = [];
    for (let i = 0; i < n; i++) indices.push(i);
    const capTris = [];

    const pointInTri = (p, a, b, c) => {
      const c1 = (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
      const c2 = (c[0] - b[0]) * (p[1] - b[1]) - (c[1] - b[1]) * (p[0] - b[0]);
      const c3 = (a[0] - c[0]) * (p[1] - c[1]) - (a[1] - c[1]) * (p[0] - c[0]);
      return c1 >= -1e-6 && c2 >= -1e-6 && c3 >= -1e-6;
    };

    let guard = 0;
    while (indices.length > 3 && guard++ < n * n) {
      let clipped = false;
      for (let i = 0; i < indices.length; i++) {
        const i0 = indices[(i + indices.length - 1) % indices.length];
        const i1 = indices[i];
        const i2 = indices[(i + 1) % indices.length];
        const a = pts[i0], b = pts[i1], c = pts[i2];
        const cross = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
        if (cross <= 1e-6) continue;
        let hasInside = false;
        for (let j = 0; j < indices.length; j++) {
          const ij = indices[j];
          if (ij === i0 || ij === i1 || ij === i2) continue;
          if (pointInTri(pts[ij], a, b, c)) { hasInside = true; break; }
        }
        if (!hasInside) {
          capTris.push([i0, i1, i2]);
          indices.splice(i, 1);
          clipped = true;
          break;
        }
      }
      if (!clipped) break;
    }

    if (indices.length === 3) {
      capTris.push([indices[0], indices[1], indices[2]]);
    } else if (!capTris.length) {
      // Centroid fan fallback for degenerate self-intersecting outlines
      let cx = 0, cy = 0;
      for (const p of pts) { cx += p[0]; cy += p[1]; }
      cx /= n; cy /= n;
      const cBot = verts.length;
      verts.push(mapPointFn(cx, cy, false));
      const cTop = verts.length;
      verts.push(mapPointFn(cx, cy, true));
      for (let i = 0; i < n; i++) {
        const ni = (i + 1) % n;
        tris.push([cBot, botBase + ni, botBase + i]);
        tris.push([cTop, topBase + i, topBase + ni]);
      }
    }

    for (const [a, b, c] of capTris) {
      tris.push([botBase + a, botBase + c, botBase + b]);
      tris.push([topBase + a, topBase + b, topBase + c]);
    }
    for (let i = 0; i < n; i++) {
      const ni = (i + 1) % n;
      tris.push([botBase + i, botBase + ni, topBase + ni]);
      tris.push([botBase + i, topBase + ni, topBase + i]);
    }
  }

  function parseE3D(xmlText, fileName = "Element.E3D", cmkEngineRef = null) {
    const doc = parseXml(xmlText);
    const findFirst = (node, tag) => {
      if (node.tag === tag) return node;
      for (const c of node.children) {
        const f = findFirst(c, tag);
        if (f) return f;
      }
      return null;
    };

    const elemFile = findFirst(doc, "ELEMENTFILE");
    const rootElem = (elemFile && findFirst(elemFile, "ELEMENT")) || findFirst(doc, "ELEMENT");
    if (!rootElem) {
      throw new Error("Plik .E3D nie zawiera sekcji <ELEMENT>.");
    }

    const numAttr = (attrs, key, def = 0) => {
      const v = attrs?.[key];
      if (v === undefined || v === "") return def;
      const parsed = parseFloat(String(v).replace(",", "."));
      return Number.isFinite(parsed) ? parsed : def;
    };

    const elemName = (rootElem.attrs?.ENAME || elemFile?.attrs?.FILE || fileName.replace(/\.e3d$/i, "")).trim();
    const element = {
      name: elemName,
      sirina: numAttr(rootElem.attrs, "ESIRINA", 0),
      visina: numAttr(rootElem.attrs, "EVISINA", 0),
      dubina: numAttr(rootElem.attrs, "EDUBINA", 0),
      debljina: numAttr(rootElem.attrs, "EDEBLJINA", 18) || 18,
    };

    const hardware = [];
    const boards = [];
    const macros = [];
    const elementVars = [];
    const seenMacros = new Set();

    function rotateVecAround(pt, anchor, dkut, xkut, zkut) {
      let x = pt[0] - anchor[0];
      let y = pt[1] - anchor[1];
      let z = pt[2] - anchor[2];
      if (xkut) {
        const rad = (xkut * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        const ny = y * c - z * s, nz = y * s + z * c;
        y = ny; z = nz;
      }
      if (zkut) {
        const rad = (zkut * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        const nx = x * c + z * s, nz = -x * s + z * c;
        x = nx; z = nz;
      }
      if (dkut) {
        const rad = (dkut * Math.PI) / 180;
        const c = Math.cos(rad), s = Math.sin(rad);
        const nx = x * c - y * s, ny = x * s + y * c;
        x = nx; y = ny;
      }
      return [anchor[0] + x, anchor[1] + y, anchor[2] + z];
    }

    function walkElement(elNode, offX, offY, offZ) {
      if (String(elNode.attrs?.EVISIBLE ?? "true").toLowerCase() === "false") return;
      const ex = offX + numAttr(elNode.attrs, "EXPOX", 0);
      const ey = offY + numAttr(elNode.attrs, "EYPOS", 0);
      const ez = offZ + numAttr(elNode.attrs, "EZPOS", 0);
      const elInfo = {
        name: (elNode.attrs?.ENAME || elemName).trim(),
        sirina: numAttr(elNode.attrs, "ESIRINA", element.sirina),
        visina: numAttr(elNode.attrs, "EVISINA", element.visina),
        dubina: numAttr(elNode.attrs, "EDUBINA", element.dubina),
        debljina: numAttr(elNode.attrs, "EDEBLJINA", element.debljina) || 18,
      };

      const localBoardBase = boards.length;

      for (const ch of elNode.children) {
        if (ch.tag === "EVAR") {
          for (const [k, v] of Object.entries(ch.attrs || {})) {
            if (k.toUpperCase().startsWith("VAR") && v) {
              elementVars.push(v);
            }
          }
        } else if (ch.tag === "POTROSNI") {
          for (const pi of ch.children) {
            if (pi.tag !== "POTITEM") continue;
            hardware.push({
              name: (pi.attrs?.NAZIV || "").trim(),
              index: (pi.attrs?.INDEX || "").trim(),
              qty: numAttr(pi.attrs, "KOMADA", 1),
              uid: (pi.attrs?.OZN || pi.attrs?.UID || "").trim(),
            });
          }
        } else if (ch.tag === "DASKE") {
          for (const ad of ch.children) {
            if (ad.tag !== "AD") continue;
            const dx = ex + numAttr(ad.attrs, "DXPOS", 0);
            const dy = ey + numAttr(ad.attrs, "DYPOS", 0);
            const dz = ez + numAttr(ad.attrs, "DZPOS", 0);
            const visina = numAttr(ad.attrs, "VISINA", 0);
            const dubina = numAttr(ad.attrs, "DUBINA", 0);
            const debljina = numAttr(ad.attrs, "DEBLJINA", elInfo.debljina);
            const smjer = Math.round(numAttr(ad.attrs, "SMJER", 2));
            const dkut = numAttr(ad.attrs, "DKUT", 0);
            const xkut = numAttr(ad.attrs, "XKUT", 0);
            const zkut = numAttr(ad.attrs, "ZKUT", 0);
            const visible = String(ad.attrs?.VISIBLE ?? "true").toLowerCase() !== "false";
            const tipdaske = Math.round(numAttr(ad.attrs, "TIPDASKE", 0));

            let poly2d = null;
            for (const sub of ad.children) {
              if (sub.tag === "KRIVULJE" && sub.attrs?.DATA) {
                poly2d = parseKrivuljePolygon(sub.attrs.DATA);
                if (poly2d) break;
              }
            }

            let rawCenter;
            if (smjer === 0) {
              rawCenter = [dx + debljina / 2, dz - dubina / 2, dy + visina / 2];
            } else if (smjer === 1) {
              rawCenter = [dx + dubina / 2, dz + debljina / 2, dy + visina / 2];
            } else {
              rawCenter = [dx + visina / 2, dz - dubina / 2, dy + debljina / 2];
            }
            const center = (dkut || xkut || zkut)
              ? rotateVecAround(rawCenter, [dx, dz, dy], dkut, xkut, zkut)
              : rawCenter;

            boards.push({
              name: (ad.attrs?.DNAME || ad.attrs?.DSIFRA || `Formatka_${boards.length + 1}`).trim(),
              code: (ad.attrs?.DSIFRA || "").trim(),
              dx, dy, dz,
              visina, dubina, debljina,
              smjer, dkut, xkut, zkut,
              visible,
              tipdaske,
              poly2d,
              centerX: center[0],
              centerY: center[1],
              centerZ: center[2],
            });
          }
        } else if (ch.tag === "ELINKS") {
          let linkIdx = 0;
          for (const lk of ch.children) {
            if (lk.tag !== "MAKLINK") continue;
            linkIdx++;
            const ob1 = parseInt(lk.attrs?.OB1 ?? "-1", 10);
            const ob2 = parseInt(lk.attrs?.OB2 ?? "-1", 10);
            for (const mm of lk.children) {
              if (mm.tag !== "MM1" && mm.tag !== "MM2") continue;
              const localOb = mm.tag === "MM1" ? ob1 : ob2;
              const boardIndex = localOb >= 0 ? localBoardBase + localOb : -1;
              const macro = extractMacroFromMM(
                mm,
                { ob1, ob2, boardIndex, linkIdx },
                boards,
                elInfo
              );
              if (macro) {
                const dedupKey = `${macro.name}::${macro.code}`;
                if (!seenMacros.has(dedupKey)) {
                  seenMacros.add(dedupKey);
                  macros.push(macro);
                }
              }
            }
          }
        } else if (ch.tag === "ELMLIST") {
          for (const subEl of ch.children) {
            if (subEl.tag === "ELM" || subEl.tag === "ELEMENT") {
              walkElement(subEl, ex, ey, ez);
            }
          }
        } else if (ch.tag === "ELEMENT" || ch.tag === "ELM") {
          walkElement(ch, ex, ey, ez);
        }
      }
    }

    walkElement(rootElem, 0, 0, 0);

    const verts = [];
    const tris = [];
    const hasStructuralBoards = boards.some(b => b.visible && b.tipdaske !== 100);

    for (const b of boards) {
      if (!b.visible) continue;
      if (hasStructuralBoards && b.tipdaske === 100) continue;
      if (b.visina <= 0 && b.dubina <= 0 && b.debljina <= 0) continue;
      const startV = verts.length;

      if (b.poly2d && b.poly2d.length >= 3) {
        let mapFn;
        if (b.smjer === 0) {
          mapFn = (px, pz, isTop) => [isTop ? b.dx + b.debljina : b.dx, b.dz - pz, b.dy + px];
        } else if (b.smjer === 1) {
          mapFn = (px, pz, isTop) => [b.dx + pz, isTop ? b.dz + b.debljina : b.dz, b.dy + px];
        } else {
          mapFn = (px, pz, isTop) => [b.dx + px, b.dz - pz, isTop ? b.dy + b.debljina : b.dy];
        }
        addExtrudedPolygonMesh(b.poly2d, mapFn, verts, tris);
      } else {
        if (b.smjer === 0) {
          makeBoxMesh(b.dx + b.debljina / 2, b.dz - b.dubina / 2, b.dy, Math.max(0.5, b.debljina), Math.max(0.5, b.dubina), Math.max(0.5, b.visina), verts, tris);
        } else if (b.smjer === 1) {
          makeBoxMesh(b.dx + b.dubina / 2, b.dz + b.debljina / 2, b.dy, Math.max(0.5, b.dubina), Math.max(0.5, b.debljina), Math.max(0.5, b.visina), verts, tris);
        } else {
          makeBoxMesh(b.dx + b.visina / 2, b.dz - b.dubina / 2, b.dy, Math.max(0.5, b.visina), Math.max(0.5, b.dubina), Math.max(0.5, b.debljina), verts, tris);
        }
      }

      if (b.dkut || b.xkut || b.zkut) {
        const anchor = [b.dx, b.dz, b.dy];
        for (let vi = startV; vi < verts.length; vi++) {
          verts[vi] = rotateVecAround(verts[vi], anchor, b.dkut, b.xkut, b.zkut);
        }
      }
    }

    const visibleBoardCount = verts.length > 0 ? boards.filter(b => b.visible).length : 0;
    if ((hardware.length > 0 || visibleBoardCount === 0) && element.sirina > 0 && element.dubina > 0 && element.visina > 0) {
      if (verts.length === 0) {
        makeBoxMesh(0, 0, 0, element.sirina, element.dubina, element.visina, verts, tris);
      } else {
        const bb = computeBounds(verts);
        const bcx = (bb.minX + bb.maxX) / 2;
        const bcy = (bb.minY + bb.maxY) / 2;
        if (bb.sx < element.sirina * 0.9 || bb.sy < element.dubina * 0.9 || bb.sz < element.visina * 0.9) {
          makeBoxMesh(bcx, bcy, 0, element.sirina, element.dubina, element.visina, verts, tris);
        }
      }
    }

    if (!verts.length) {
      makeBoxMesh(0, 0, 0, Math.max(40, element.sirina || 60), Math.max(40, element.dubina || 60), Math.max(18, element.visina || 20), verts, tris);
    }

    const rawBounds = computeBounds(verts);
    const normCx = (rawBounds.minX + rawBounds.maxX) / 2;
    const normCy = (rawBounds.minY + rawBounds.maxY) / 2;
    const mesh = normalizeMesh(elemName, verts, tris);

    const engine = cmkEngineRef || (typeof CmkEngine !== "undefined" ? CmkEngine : null);
    const features = [];
    const macroHardwareCodes = [];
    if (engine) {
      for (const macro of macros) {
        const docParsed = engine.parseCmk(macro.code);
        const extracted = engine.extractOperations(docParsed, macro.board);
        if (Array.isArray(extracted.hardware)) {
          extracted.hardware.forEach(h => {
            if (h?.code) macroHardwareCodes.push(h.code);
          });
        }
        const refBoard = macro.boardIndex >= 0 && boards[macro.boardIndex] ? boards[macro.boardIndex] : null;
        const useSrodekCenter = !macro.hasJoint && extracted.env.srodek_x !== undefined && extracted.env.srodek_y !== undefined;
        const isThrough = macro.code.includes("glebokosc_przelotu") || /obj1\.debljina\s*\+/i.test(macro.code);

        for (const op of extracted.ops) {
          let fx, fy;
          if (useSrodekCenter) {
            fx = op.x - extracted.env.srodek_x;
            fy = op.y - extracted.env.srodek_y;
          } else if (refBoard) {
            fx = (op.x - refBoard.visina / 2) + (refBoard.centerX - normCx);
            fy = (op.y - refBoard.dubina / 2) + (refBoard.centerY - normCy);
          } else {
            fx = op.x - macro.board.w / 2;
            fy = op.y - macro.board.h / 2;
          }
          fx = Math.round(fx * 100) / 100 || 0;
          fy = Math.round(fy * 100) / 100 || 0;

          if (op.type === "DRILL") {
            features.push({
              type: "DRILL",
              label: op.name || macro.name || `Otwor_${features.length + 1}`,
              x: fx,
              y: fy,
              dia: op.dia,
              depth: op.d,
              through: isThrough,
              tool: op.tool ?? 0,
            });
          } else if (op.type === "POCKET") {
            features.push({
              type: "POCKET",
              label: op.name || macro.name || `Kieszen_${features.length + 1}`,
              x: fx,
              y: fy,
              w: op.w,
              h: op.h,
              r: op.r,
              depth: op.d,
              through: isThrough,
              tool: op.tool ?? 1,
              feed: op.feed ?? 2000,
              cut: op.cut ?? 1,
            });
          }
        }
      }
    }

    const mode = macros.some(m => m.hasJoint) ? "joint" : "board";
    const hw0 = hardware[0];
    const hardwareCode = hw0
      ? ((hw0.uid && !hw0.uid.startsWith("{") ? hw0.uid : "") || hw0.name || hw0.index || "")
      : (macroHardwareCodes[0] || "");

    return {
      element,
      boards,
      hardware,
      macros,
      elementVars,
      mesh,
      features,
      mode,
      hardwareCode,
    };
  }

  return {
    parseOBJ,
    parseSTL,
    parseDAE,
    parseE3D,
    inflateZlib,
    deflateZlib,
    rotateMesh,
    scaleMesh,
    makeBoxMesh,
    makeCylinderMesh,
    addExtrudedPolygonMesh,
    normalizeMesh,
    createDemoLegMesh,
    createDemoLockMesh,
    generateCmkFromFeatures,
    exportCorpusDae,
    exportCorpusE3D,
    computeMountPosition,
    drawContact2D,
    drawMesh3D,
    drawOnBoard2D,
    drawOnBoard3D,
  };
})();

if (typeof module !== "undefined" && module.exports) {
  module.exports = Studio3D;
}


