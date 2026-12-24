(() => {
  const canvas = document.getElementById("stringSim");
  const readout = document.getElementById("simReadout");
  const modeButtons = document.querySelectorAll(".mode-btn");
  if (!canvas || !readout) return;

  const ctx = canvas.getContext("2d");
  const strings = [
    { name: "E4", hz: 329.63, gauge: 1.1, fret: 3, amp: 0.35, phase: 0.2 },
    { name: "B3", hz: 246.94, gauge: 1.35, fret: 2, amp: 0.65, phase: 1.1 },
    { name: "G3", hz: 196.00, gauge: 1.65, fret: 0, amp: 0.22, phase: 2.0 },
    { name: "D3", hz: 146.83, gauge: 2.0, fret: 3, amp: 0.85, phase: 0.7 },
    { name: "A2", hz: 110.00, gauge: 2.4, fret: 0, amp: 0.45, phase: 1.7 },
    { name: "E2", hz: 82.41,  gauge: 2.85, fret: 0, amp: 0.15, phase: 2.6 }
  ];

  let mode = "coupled";
  let width = 0;
  let height = 0;
  let dpr = 1;
  let lastY = null;

  function resize() {
    const rect = canvas.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = rect.width;
    height = rect.height;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  function stringY(i) {
    const top = height * 0.18;
    const bottom = height * 0.84;
    return top + (i / (strings.length - 1)) * (bottom - top);
  }

  function fretX(fret) {
    const nutX = width * 0.14;
    const span = width * 0.78;
    if (fret <= 0) return nutX;
    return nutX + span * (1 - Math.pow(2, -fret / 7.5));
  }

  function excite(idx, velocity = 1.0, clientX = null) {
    const s = strings[idx];
    if (!s) return;
    if (clientX !== null) {
      const rect = canvas.getBoundingClientRect();
      const x = clientX - rect.left;
      let bestFret = 0;
      for (let f = 1; f <= 5; f++) {
        const fx = fretX(f);
        const prev = fretX(f - 1);
        if (x >= prev && x <= fx + 14) bestFret = f;
      }
      if (x < fretX(0) + 12) bestFret = 0;
      s.fret = bestFret;
    }
    s.amp = Math.min(1.25, Math.max(s.amp, 0.75 * velocity + 0.35));
    const activeHz = (s.hz * Math.pow(2, s.fret / 12)).toFixed(1);
    const forceN = s.fret > 0 ? (0.42 + s.fret * 0.14 + s.amp * 0.35).toFixed(2) : "0.00";
    readout.textContent = `${s.name} · Fret ${s.fret} · ${activeHz} Hz · Fret load ${forceN} N`;
  }

  canvas.addEventListener("pointerdown", (e) => {
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    let best = 0;
    let bestDist = Infinity;
    strings.forEach((_, i) => {
      const d = Math.abs(stringY(i) - y);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    });
    excite(best, 1.1, e.clientX);
    lastY = y;
  });

  canvas.addEventListener("pointermove", (e) => {
    const rect = canvas.getBoundingClientRect();
    const y = e.clientY - rect.top;
    if (lastY !== null) {
      strings.forEach((_, i) => {
        const sy = stringY(i);
        if ((lastY < sy && y >= sy) || (lastY > sy && y <= sy)) {
          excite(i, 0.85, e.clientX);
        }
      });
    }
    lastY = y;
  });

  canvas.addEventListener("pointerleave", () => {
    lastY = null;
  });

  modeButtons.forEach((btn) => {
    btn.addEventListener("click", () => {
      modeButtons.forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      mode = btn.dataset.mode || "coupled";
    });
  });

  let t0 = performance.now();
  function draw(now) {
    const t = (now - t0) * 0.001;
    ctx.clearRect(0, 0, width, height);

    const nutX = fretX(0);
    const rightX = width * 0.94;

    // Fret wires & nut
    for (let f = 0; f <= 5; f++) {
      const x = fretX(f);
      ctx.beginPath();
      ctx.moveTo(x, height * 0.11);
      ctx.lineTo(x, height * 0.90);
      ctx.strokeStyle = f === 0 ? "rgba(229, 169, 78, 0.65)" : "rgba(230, 237, 248, 0.11)";
      ctx.lineWidth = f === 0 ? 2.5 : 1;
      ctx.stroke();

      ctx.fillStyle = "rgba(152, 163, 184, 0.52)";
      ctx.font = "10px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(f === 0 ? "NUT" : `F${f}`, x - (f === 0 ? 10 : 6), height * 0.08);
    }

    // Camera rays in coupled or contact view
    if (mode === "coupled" || mode === "contact") {
      const camX = width * 0.52;
      const camY = -18;
      strings.forEach((s, i) => {
        if (s.fret <= 0) return;
        const stopX = (fretX(s.fret) + fretX(s.fret - 1)) * 0.54;
        const sy = stringY(i);
        ctx.beginPath();
        ctx.setLineDash([4, 4]);
        ctx.moveTo(camX, camY);
        ctx.lineTo(stopX, sy);
        ctx.strokeStyle = "rgba(86, 212, 200, 0.22)";
        ctx.lineWidth = 1;
        ctx.stroke();
        ctx.setLineDash([]);
      });
    }

    // Strings & modal standing waves
    strings.forEach((s, i) => {
      const sy = stringY(i);
      const stopX = s.fret > 0 ? fretX(s.fret) : nutX;
      s.amp = Math.max(0.05, s.amp * 0.993);

      // Stopped portion (nut to active fret)
      if (stopX > nutX) {
        ctx.beginPath();
        ctx.moveTo(nutX, sy);
        ctx.lineTo(stopX, sy);
        ctx.strokeStyle = "rgba(152, 163, 184, 0.28)";
        ctx.lineWidth = s.gauge;
        ctx.stroke();
      }

      // Vibrating span (active fret to bridge)
      ctx.beginPath();
      const segs = 68;
      const L = rightX - stopX;
      const omega = 9.0 + (5 - i) * 2.4;
      for (let k = 0; k <= segs; k++) {
        const u = k / segs;
        const x = stopX + u * L;
        let dy = 0;
        if (mode !== "contact") {
          const m1 = Math.sin(Math.PI * u) * Math.cos(omega * t + s.phase);
          const m2 = 0.36 * Math.sin(2 * Math.PI * u) * Math.cos(2.02 * omega * t + s.phase);
          const m3 = 0.16 * Math.sin(3 * Math.PI * u) * Math.cos(3.05 * omega * t);
          dy = s.amp * 11.5 * (m1 + m2 + m3);
        }
        if (k === 0) ctx.moveTo(x, sy + dy);
        else ctx.lineTo(x, sy + dy);
      }
      ctx.strokeStyle = s.amp > 0.22 ? "#eef2f8" : "rgba(200, 210, 228, 0.55)";
      ctx.lineWidth = s.gauge;
      ctx.stroke();

      // Contact pad & fret reaction marker
      if (s.fret > 0) {
        const padX = (fretX(s.fret) + fretX(s.fret - 1)) * 0.55;
        if (mode === "coupled" || mode === "contact") {
          ctx.beginPath();
          ctx.arc(padX, sy, 8.5, 0, Math.PI * 2);
          ctx.fillStyle = "rgba(86, 212, 200, 0.16)";
          ctx.fill();
          ctx.strokeStyle = "rgba(86, 212, 200, 0.85)";
          ctx.lineWidth = 1.4;
          ctx.stroke();

          // Seated fret reaction point
          ctx.beginPath();
          ctx.arc(stopX, sy, 3.3, 0, Math.PI * 2);
          ctx.fillStyle = "#e5a94e";
          ctx.fill();
        }
      }

      // String label
      ctx.fillStyle = s.amp > 0.25 ? "#e5a94e" : "rgba(152, 163, 184, 0.72)";
      ctx.font = "11px ui-monospace, SFMono-Regular, Menlo, monospace";
      ctx.fillText(s.name, 14, sy + 4);
    });

    requestAnimationFrame(draw);
  }

  window.addEventListener("resize", resize);
  resize();
  requestAnimationFrame(draw);
})();
