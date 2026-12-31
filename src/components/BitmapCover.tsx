"use client";

import { useEffect, useRef } from "react";
import { SITE_NAME } from "@/lib/site";

const threshold = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

// A four-colour halftone print and a microphone typeset on a character grid.
function printCover(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const w = canvas.clientWidth, h = canvas.clientHeight;
  const scale = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = w * scale;
  canvas.height = h * scale;
  ctx.scale(scale, scale);
  const cell = w < 520 ? 2 : 3;
  const tiles = [
    [0.13, -0.08, 0.34, 0.97, "#ff4a10"],
    [0.55, -0.1, 0.27, 0.83, "#ff786b"],
    [0.77, 0.77, 0.29, 0.92, "#02baff"],
    [1.02, 0.05, 0.23, 0.92, "#ae68ff"],
    [0.33, 1.18, 0.34, 0.55, "#00ad7a"],
  ] as const;
  for (let y = 0; y < h / cell; y++) {
    for (let x = 0; x < w / cell; x++) {
      const u = x * cell / w, v = y * cell / h;
      const d = (threshold[(y % 4) * 4 + x % 4] + 0.5) / 16;
      for (const [cx, cy, rx, ry, ink] of tiles) {
        const density = 1 - Math.hypot((u - cx) / rx, (v - cy) / ry);
        if (density > d) {
          ctx.fillStyle = ink;
          ctx.fillRect(x * cell, y * cell, cell, cell);
          break;
        }
      }
    }
  }

  const size = Math.min(h, w * 0.4);
  ctx.translate(w * 0.80, h * 0.48);
  ctx.scale(size / 240, size / 240);
  ctx.strokeStyle = "#fff9e7";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(-74, 82);
  ctx.bezierCurveTo(-143, 153, 96, 77, 75, 200);
  ctx.stroke();
  ctx.rotate(0.72);
  ctx.font = "bold 7px monospace";
  ctx.textBaseline = "top";
  for (let y = -108; y < 112; y += 6) {
    for (let x = -48; x < 48; x += 4) {
      const r = Math.hypot(x, y + 58);
      const head = r < 48;
      const body = y >= -20 && y < 108 && Math.abs(x) < 24 - y * 0.1;
      if (!head && !body) continue;
      const band = Math.abs(y + 55) < 5 || (y > -5 && y < 7) || y > 98;
      ctx.fillStyle = band ? "#15151c" : "#fff9ed";
      ctx.fillRect(x, y, 4.3, 6.3);
      ctx.fillStyle = band ? "#fff" : "#15151c";
      const chars = head ? "@X#*+=:." : "MWXx/;:.";
      ctx.fillText(chars[Math.min(7, Math.max(0, Math.floor((x + 37) / 10 + Math.sin(x * y))))], x, y);
    }
  }
}

export function BitmapCover({ caption }: { caption: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => printCover(canvas));
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="print-cover">
      <canvas ref={ref} aria-hidden />
      <div className="cover-copy">
        <span className="cover-label">KARAOKE&nbsp; / &nbsp;TJ + KY</span>
        <h1>{SITE_NAME}<span>.</span></h1>
        <p>{caption}</p>
      </div>
    </div>
  );
}
