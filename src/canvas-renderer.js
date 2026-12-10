/* ==========================================================================
   Corpus Studio — High-DPI 2D Drafting, Cross-Section & Interactive 3D Canvas
   Supports [POCKET], [DRILL]/[RASTER], and [PILA] operations
   ========================================================================== */

const CanvasRenderer = (() => {
  function getColors() {
    const dark = document.documentElement.getAttribute("data-theme") === "dark";
    return dark
      ? {
          bg: "#15181e",
          boardFill: "#252a34",
          boardStroke: "#6d778c",
          grid: "rgba(255,255,255,0.04)",
          dim: "#8c96ab",
          accent: "#5e9bff",
          pocketFill: "rgba(229, 148, 60, 0.24)",
          pocketStroke: "#e5943c",
          drillFill: "rgba(45, 212, 191, 0.24)",
          drillStroke: "#2dd4bf",
          sawFill: "rgba(248, 113, 113, 0.26)",
          sawStroke: "#f87171",
          centerline: "rgba(94, 155, 255, 0.55)",
          text: "#e5e9f2",
          woodSide: "#343b49",
          woodTop: "#2b313e",
          woodCut: "#111419",
        }
      : {
          bg: "#faf9f6",
          boardFill: "#ede6d6",
          boardStroke: "#5c5548",
          grid: "rgba(24,26,31,0.045)",
          dim: "#5d6473",
          accent: "#1d5fd6",
          pocketFill: "rgba(184, 102, 20, 0.18)",
          pocketStroke: "#b86614",
          drillFill: "rgba(15, 118, 110, 0.20)",
          drillStroke: "#0f766e",
          sawFill: "rgba(161, 58, 45, 0.22)",
          sawStroke: "#a13a2d",
          centerline: "rgba(29, 95, 214, 0.48)",
          text: "#181a1f",
          woodSide: "#d4c7ae",
          woodTop: "#efe8d8",
          woodCut: "#b5a68c",
        };
  }

  function prepCanvas(canvas) {
    const rect = canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(300, Math.floor(rect.width));
    const h = Math.max(240, Math.floor(rect.height));
    if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
      canvas.width = w * dpr;
      canvas.height = h * dpr;
    }
    const ctx = canvas.getContext("2d");
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return { ctx, w, h };
  }

  function roundedRectPath(ctx, x, y, w, h, r) {
    const cr = Math.max(0, Math.min(r, w / 2, h / 2));
    ctx.beginPath();
    ctx.moveTo(x + cr, y);
    ctx.lineTo(x + w - cr, y);
    ctx.arcTo(x + w, y, x + w, y + cr, cr);
    ctx.lineTo(x + w, y + h - cr);
    ctx.arcTo(x + w, y + h, x + w - cr, y + h, cr);
    ctx.lineTo(x + cr, y + h);
    ctx.arcTo(x, y + h, x, y + h - cr, cr);
    ctx.lineTo(x, y + cr);
    ctx.arcTo(x, y, x + cr, y, cr);
    ctx.closePath();
  }

  function drawDimLine(ctx, x1, y1, x2, y2, label, color, offset = 0) {
    ctx.save();
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    const angle = Math.atan2(y2 - y1, x2 - x1);
    const tick = 5;
    for (const [px, py, dir] of [[x1, y1, 1], [x2, y2, -1]]) {
      ctx.beginPath();
      ctx.moveTo(px + Math.cos(angle + 0.4) * tick * dir, py + Math.sin(angle + 0.4) * tick * dir);
      ctx.lineTo(px, py);
      ctx.lineTo(px + Math.cos(angle - 0.4) * tick * dir, py + Math.sin(angle - 0.4) * tick * dir);
      ctx.stroke();
    }

    const mx = (x1 + x2) / 2;
    const my = (y1 + y2) / 2;
    ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, monospace";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    const textW = ctx.measureText(label).width + 8;
    ctx.fillStyle = getColors().bg;
    ctx.fillRect(mx - textW / 2, my - 8 + offset, textW, 16);
    ctx.fillStyle = color;
    ctx.fillText(label, mx, my + offset);
    ctx.restore();
  }

  function draw2D(canvas, board, ops) {
    const { ctx, w, h } = prepCanvas(canvas);
    const C = getColors();

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);

    const padL = 68, padR = 52, padT = 46, padB = 56;
    const scale = Math.min((w - padL - padR) / Math.max(board.w, 1), (h - padT - padB) / Math.max(board.h, 1));
    const bw = board.w * scale;
    const bh = board.h * scale;
    const ox = padL + (w - padL - padR - bw) / 2;
    const oy = padT + (h - padT - padB - bh) / 2;

    // Board coordinate helpers (origin bottom-left like Corpus GX/GY)
    const tx = x => ox + x * scale;
    const ty = y => oy + bh - y * scale;

    // Subtle 50mm drafting grid inside board
    ctx.fillStyle = C.boardFill;
    ctx.fillRect(ox, oy, bw, bh);

    ctx.save();
    ctx.beginPath();
    ctx.rect(ox, oy, bw, bh);
    ctx.clip();
    ctx.strokeStyle = C.grid;
    ctx.lineWidth = 1;
    for (let gx = 50; gx < board.w; gx += 50) {
      ctx.beginPath(); ctx.moveTo(tx(gx), oy); ctx.lineTo(tx(gx), oy + bh); ctx.stroke();
    }
    for (let gy = 50; gy < board.h; gy += 50) {
      ctx.beginPath(); ctx.moveTo(ox, ty(gy)); ctx.lineTo(ox + bw, ty(gy)); ctx.stroke();
    }
    ctx.restore();

    // Board outline
    ctx.strokeStyle = C.boardStroke;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ox, oy, bw, bh);

    // Origin marker (0,0)
    ctx.fillStyle = C.accent;
    ctx.beginPath();
    ctx.arc(ox, oy + bh, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.font = "600 10.5px ui-monospace, SFMono-Regular, monospace";
    ctx.fillStyle = C.dim;
    ctx.textAlign = "right";
    ctx.fillText("(0,0)", ox - 6, oy + bh + 12);

    // Overall board dimensions
    drawDimLine(ctx, ox, oy + bh + 26, ox + bw, oy + bh + 26, `visina (X) = ${board.w} mm`, C.dim);
    ctx.save();
    ctx.strokeStyle = C.dim;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox - 24, oy);
    ctx.lineTo(ox - 24, oy + bh);
    ctx.stroke();
    ctx.translate(ox - 34, oy + bh / 2);
    ctx.rotate(-Math.PI / 2);
    ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
    ctx.fillStyle = C.dim;
    ctx.textAlign = "center";
    ctx.fillText(`sirina (Y) = ${board.h} mm`, 0, 0);
    ctx.restore();

    // Board vertical midpoint hairline
    ctx.save();
    ctx.strokeStyle = C.centerline;
    ctx.setLineDash([5, 5]);
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(ox, ty(board.h / 2));
    ctx.lineTo(ox + bw, ty(board.h / 2));
    ctx.stroke();
    ctx.restore();

    // Draw operations
    ops.forEach((op, idx) => {
      if (op.type === "SAW") {
        const x1 = tx(op.x1), y1 = ty(op.y1);
        const x2 = tx(op.x2), y2 = ty(op.y2);
        const lw = Math.max(2.5, op.w * scale);
        ctx.save();
        ctx.strokeStyle = C.sawFill;
        ctx.lineWidth = lw;
        ctx.lineCap = "butt";
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();

        ctx.strokeStyle = C.sawStroke;
        ctx.lineWidth = 1.4;
        ctx.setLineDash([6, 4]);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke();
        ctx.restore();
      } else if (op.type === "POCKET") {
        const cx = tx(op.x);
        const cy = ty(op.y);
        const pw = op.w * scale;
        const ph = op.h * scale;
        const pr = op.r * scale;

        ctx.save();
        ctx.translate(cx, cy);
        if (op.angle) ctx.rotate((-op.angle * Math.PI) / 180);
        roundedRectPath(ctx, -pw / 2, -ph / 2, pw, ph, pr);
        ctx.fillStyle = C.pocketFill;
        ctx.fill();
        ctx.lineWidth = 2;
        ctx.strokeStyle = C.pocketStroke;
        ctx.stroke();

        // Crosshair at pocket center
        ctx.strokeStyle = C.accent;
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(-8, 0); ctx.lineTo(8, 0);
        ctx.moveTo(0, -8); ctx.lineTo(0, 8);
        ctx.stroke();
        ctx.restore();

        // Label and nearest-edge gap dimension for first pocket
        if (idx === 0) {
          const leftGap = op.x - op.w / 2;
          const rightGap = board.w - (op.x + op.w / 2);
          const nearRight = rightGap <= leftGap;
          const dimY = Math.max(oy + 18, cy - ph / 2 - 18);
          if (nearRight && rightGap >= 0) {
            drawDimLine(ctx, tx(op.x + op.w / 2), dimY, ox + bw, dimY, `${rightGap.toFixed(1)} mm`, C.accent);
          } else if (!nearRight && leftGap >= 0) {
            drawDimLine(ctx, ox, dimY, tx(op.x - op.w / 2), dimY, `${leftGap.toFixed(1)} mm`, C.accent);
          }
          ctx.font = "600 11px ui-monospace, SFMono-Regular, monospace";
          ctx.fillStyle = C.pocketStroke;
          ctx.textAlign = "center";
          ctx.fillText(`${op.w}×${op.h} R${op.r}`, cx, cy + ph / 2 + 15);
        }
      } else if (op.type === "DRILL") {
        const cx = tx(op.x);
        const cy = ty(op.y);
        const rad = Math.max(3, (op.dia / 2) * scale);
        ctx.save();
        ctx.beginPath();
        ctx.arc(cx, cy, rad, 0, Math.PI * 2);
        ctx.fillStyle = C.drillFill;
        ctx.fill();
        ctx.strokeStyle = C.drillStroke;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        // Center cross
        ctx.beginPath();
        ctx.moveTo(cx - rad - 3, cy); ctx.lineTo(cx + rad + 3, cy);
        ctx.moveTo(cx, cy - rad - 3); ctx.lineTo(cx, cy + rad + 3);
        ctx.lineWidth = 0.8;
        ctx.stroke();
        ctx.restore();
      }
    });
  }

  function drawSection(canvas, board, ops) {
    const { ctx, w, h } = prepCanvas(canvas);
    const C = getColors();

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);

    const padX = 56;
    const scaleX = (w - padX * 2) / Math.max(board.w, 1);
    const scaleZ = Math.min(6.5, (h - 140) / Math.max(board.t, 1));
    const bw = board.w * scaleX;
    const bt = board.t * scaleZ;
    const ox = (w - bw) / 2;
    const oy = (h - bt) / 2;

    // Board cross-section body
    ctx.fillStyle = C.boardFill;
    ctx.fillRect(ox, oy, bw, bt);
    ctx.strokeStyle = C.boardStroke;
    ctx.lineWidth = 1.6;
    ctx.strokeRect(ox, oy, bw, bt);

    // Draw cut profiles along X
    for (const op of ops) {
      let xStart = 0, cutW = 0, fill = C.pocketFill, stroke = C.pocketStroke;
      if (op.type === "POCKET") {
        xStart = op.x - op.w / 2;
        cutW = op.w;
      } else if (op.type === "DRILL") {
        xStart = op.x - op.dia / 2;
        cutW = op.dia;
        fill = C.drillFill;
        stroke = C.drillStroke;
      } else if (op.type === "SAW") {
        const minX = Math.min(op.x1, op.x2);
        const maxX = Math.max(op.x1, op.x2);
        xStart = minX - op.w / 2;
        cutW = Math.max(op.w, maxX - minX + op.w);
        fill = C.sawFill;
        stroke = C.sawStroke;
      }

      const cx = ox + xStart * scaleX;
      const cw = Math.max(3, cutW * scaleX);
      const cd = Math.min(op.d, board.t + 4) * scaleZ;
      const fromBottom = op.side === 1;
      const cy = fromBottom ? oy + bt - cd : oy;

      ctx.fillStyle = C.bg;
      ctx.fillRect(cx, cy, cw, cd);
      ctx.fillStyle = fill;
      ctx.fillRect(cx, cy, cw, cd);
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1.6;
      ctx.strokeRect(cx, cy, cw, cd);
    }

    // Labels
    ctx.font = "600 12px ui-monospace, SFMono-Regular, monospace";
    ctx.fillStyle = C.text;
    ctx.textAlign = "left";
    ctx.fillText(`Przekrój wzdłuż osi X — płyta ${board.w} × ${board.t} mm`, ox, oy - 24);
    ctx.fillStyle = C.dim;
    ctx.font = "500 11px ui-monospace, SFMono-Regular, monospace";
    ctx.fillText("Strona 0 (Góra / Front)", ox, oy - 7);
    ctx.fillText("Strona 1 (Dół / Tył płyty)", ox, oy + bt + 18);
  }

  function draw3D(canvas, board, ops, cam) {
    const { ctx, w, h } = prepCanvas(canvas);
    const C = getColors();

    ctx.fillStyle = C.bg;
    ctx.fillRect(0, 0, w, h);

    const yaw = cam.yaw;
    const pitch = cam.pitch;
    const cyaw = Math.cos(yaw), syaw = Math.sin(yaw);
    const cp = Math.cos(pitch), sp = Math.sin(pitch);

    const maxDim = Math.max(board.w, board.h, 200);
    const scale = (Math.min(w, h) * 0.62) / maxDim;

    function proj(x, y, z) {
      const rx = x - board.w / 2;
      const ry = y - board.h / 2;
      const rz = z - board.t / 2;
      const x1 = rx * cyaw - ry * syaw;
      const y1 = rx * syaw + ry * cyaw;
      const z2 = rz * cp - y1 * sp;
      return [w / 2 + x1 * scale, h / 2 - z2 * scale];
    }

    function poly(pts, fill, stroke, lw = 1.2) {
      ctx.beginPath();
      pts.forEach((p, i) => (i === 0 ? ctx.moveTo(p[0], p[1]) : ctx.lineTo(p[0], p[1])));
      ctx.closePath();
      if (fill) { ctx.fillStyle = fill; ctx.fill(); }
      if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = lw; ctx.stroke(); }
    }

    const W = board.w, H = board.h, T = board.t;
    const b0 = proj(0, 0, 0), b1 = proj(W, 0, 0), b2 = proj(W, H, 0), b3 = proj(0, H, 0);
    const t0 = proj(0, 0, T), t1 = proj(W, 0, T), t2 = proj(W, H, T), t3 = proj(0, H, T);

    // Draw side faces & top face
    poly([b0, b1, t1, t0], C.woodSide, C.boardStroke);
    poly([b1, b2, t2, t1], C.woodSide, C.boardStroke);
    poly([b2, b3, t3, t2], C.woodSide, C.boardStroke);
    poly([b3, b0, t0, t3], C.woodSide, C.boardStroke);
    poly([t0, t1, t2, t3], C.woodTop, C.boardStroke, 1.5);

    // Operations projected onto top surface + depth walls
    for (const op of ops) {
      const cutD = Math.min(op.d, T);
      const zTop = T;
      const zBot = Math.max(0, T - cutD);

      if (op.type === "POCKET") {
        const loop = [];
        const hw = op.w / 2, hh = op.h / 2, r = Math.min(op.r, hw, hh);
        const corners = [
          [hw - r, hh - r, 0, Math.PI / 2],
          [-hw + r, hh - r, Math.PI / 2, Math.PI],
          [-hw + r, -hh + r, Math.PI, 1.5 * Math.PI],
          [hw - r, -hh + r, 1.5 * Math.PI, 2 * Math.PI],
        ];
        for (const [cx, cy, a0, a1] of corners) {
          for (let s = 0; s <= 5; s++) {
            const a = a0 + ((a1 - a0) * s) / 5;
            loop.push([op.x + cx + Math.cos(a) * r, op.y + cy + Math.sin(a) * r]);
          }
        }
        const topPts = loop.map(([x, y]) => proj(x, y, zTop));
        const botPts = loop.map(([x, y]) => proj(x, y, zBot));
        poly(botPts, C.woodCut, C.pocketStroke, 1);
        poly(topPts, C.pocketFill, C.pocketStroke, 1.8);
      } else if (op.type === "DRILL") {
        const segs = 16;
        const rad = op.dia / 2;
        const topPts = [];
        const botPts = [];
        for (let i = 0; i < segs; i++) {
          const a = (i / segs) * Math.PI * 2;
          const px = op.x + Math.cos(a) * rad;
          const py = op.y + Math.sin(a) * rad;
          topPts.push(proj(px, py, zTop));
          botPts.push(proj(px, py, zBot));
        }
        poly(botPts, C.woodCut, C.drillStroke, 1);
        poly(topPts, C.drillFill, C.drillStroke, 1.6);
      } else if (op.type === "SAW") {
        const dx = op.x2 - op.x1, dy = op.y2 - op.y1;
        const len = Math.hypot(dx, dy) || 1;
        const nx = (-dy / len) * (op.w / 2);
        const ny = (dx / len) * (op.w / 2);
        const pts = [
          proj(op.x1 + nx, op.y1 + ny, zTop),
          proj(op.x2 + nx, op.y2 + ny, zTop),
          proj(op.x2 - nx, op.y2 - ny, zTop),
          proj(op.x1 - nx, op.y1 - ny, zTop),
        ];
        poly(pts, C.sawFill, C.sawStroke, 1.6);
      }
    }
  }

  return { draw2D, drawSection, draw3D };
})();
