// Small, self-contained drawings for the paper journal. The heavy contour
// survives the compact palette view; lighter strokes stay inside the object.
const drawings = {
  chalk: `
    <path fill="#c89455" d="M5 14 12 10 32 12 35 17 27 22Z"/>
    <g fill="#fff5d8" stroke-width="1.5">
      <path d="m10 22-3-13 5-1 4 13Z"/>
      <path d="M14 21 13 5 19 4 20 21Z"/>
      <path d="m20 21 2-12 5 1-1 12Z"/>
      <path d="m25 21 4-15 5 2-4 15Z"/>
    </g>
    <path fill="#286861" d="m5 14 22 3 8-3-1 16-7 5-21-3Z"/>
    <path fill="#509e8e" d="m5 14 22 3v18L6 32Z"/>
    <path stroke="#ffe4ad" stroke-width="1.8" d="m7 18 18 2.5M8 29l17 2.5"/>
    <path stroke="#fff5d8" stroke-width="2.6" d="m11 25 2-3m3 4 2-3m3 4 2-3"/>
    <path fill="#fff5d8" stroke-width="1.5" d="m12 33 15 1v4l-15-1Z"/>
  `,
  spray: `
    <g transform="rotate(9 19 20)">
      <path fill="#c9be9f" d="M10 14Q10 10 16 8V6h6v2q6 2 6 6Z"/>
      <rect x="15.5" y="2.5" width="7" height="5" rx="1" fill="#d94a33"/>
      <path fill="#d94a33" d="M10 13q9 2 18 0v22q-9 3-18 0Z"/>
      <path fill="#fff0ca" d="M10 13q9 2 18 0v3q-9 2-18 0Zm0 17q9 2 18 0v4q-9 2-18 0Z"/>
      <circle cx="19" cy="23.5" r="5" fill="#fff0ca" stroke="none"/>
      <path stroke="#b33c28" d="M19 26v-5m-2 2 2-2 2 2"/>
      <path stroke="#fff0ca" stroke-width="1.2" d="M12 19v9"/>
    </g>
    <path stroke-width="1.5" d="m28 5 3-1m-3 4 5 1m2-4h.2m-1 8h.2"/>
  `,
  lamp: `
    <ellipse cx="20" cy="34" rx="10" ry="3.5" fill="#c78c46"/>
    <path fill="#f6c568" d="M18.5 18h3v12q0 2 4 3-5 2-11 0 4.5-1 4.5-3Z"/>
    <path d="M28 18v8M20 3V2"/>
    <circle cx="28" cy="26" r="1.8" fill="#c84a33" stroke-width="1.3"/>
    <path fill="#e4aa56" d="M12 5q8-3 16 0l5 13q-13 5-26 0Z"/>
    <path fill="#ffe09a" stroke="none" d="M13 6q5 2 10 1l1 12q-8 1-15-2Z"/>
    <path stroke="#906037" stroke-width="1.2" d="m16 7-3 10m7-9v10m5-11 2 11"/>
    <ellipse cx="20" cy="5" rx="8" ry="2.3" fill="#f7cf8a" stroke-width="1.4"/>
  `,
  fridge: `
    <path d="M9 34v3m15-2v3m7-5v2" stroke-width="2.7"/>
    <path fill="#92a88f" d="M7 6 13 3h18q2 0 2 3v26l-6 4H9q-2 0-2-3Z"/>
    <path fill="#d7d7b7" d="M6 9q0-3 3-3h15q3 0 3 3v24q0 3-3 3H9q-3 0-3-3Z"/>
    <path d="M6 16h21l6-3M10 10v3m0 7v7" stroke-width="2.1"/>
    <path stroke="#fff6de" stroke-width="1.4" d="M8.5 13V9h13M8.5 29v3"/>
    <path stroke-width="1.2" d="M13 33h10M19 11h4"/>
    <path fill="#fff0ca" stroke-width="1.2" d="m16 20 8 1-1 8-8-1Z"/>
    <circle cx="20" cy="20.5" r="2" fill="#c33d28" stroke="none"/>
    <path stroke-width="1" d="m18 24 4 .5M18 26l2 .3"/>
  `,
  radio: `
    <path d="M7 31v3m23-3v3M9 13V7h20v6" stroke-width="2.8"/>
    <path fill="#894b32" d="m4 15 4-3h27l2 2v15l-4 3H6l-3-2Z"/>
    <rect x="3" y="14" width="30" height="18" rx="2.5" fill="#c17b46"/>
    <circle cx="12" cy="23" r="6.5" fill="#4b4032"/>
    <path stroke="#eac17b" stroke-width="1.3" d="M9 19h6m-8 2.6h10M7 24h10m-8 2.6h6"/>
    <rect x="21" y="17.5" width="9.5" height="4.5" rx=".7" stroke-width="1.3" fill="#ffdf96"/>
    <path stroke="#be402c" d="M27 18v3"/>
    <g fill="#f3d5a4" stroke-width="1.4">
      <circle cx="23" cy="27" r="2.2"/><circle cx="29" cy="27" r="2.2"/>
    </g>
    <path d="m13 12 21-8" stroke-width="1.5"/>
  `,
  notebook: `
    <g transform="rotate(-12 20 20)">
      <path fill="#915438" d="M6 9h28v24H7q-3 0-3-3V12Z"/>
      <path fill="#fff0ca" stroke-width="1.4" d="M7 27h26v5H7q-4-2 0-5Z"/>
      <path fill="#bd6941" d="M4 30V11q0-3 3-3h27v20H7q-3 0-3 2Z"/>
      <path fill="#734631" d="M4 30V11q0-3 3-3h2v20H7q-3 0-3 2Z"/>
      <path d="M29.5 9v18" stroke-width="2.4"/>
      <path fill="#fff0ca" stroke-width="1.2" d="M13 13h13v8H13Z"/>
      <path stroke="#b8442a" stroke-width="1.4" d="M15 15.5h9"/>
      <path stroke="#9b7753" stroke-width="1.1" d="M15 18.5h6m-11 12h8"/>
      <path fill="#cf452f" stroke-width="1.2" d="M20 30v6l2-1 2 1v-6Z"/>
    </g>
  `,
  board: `
    <path d="M7 22v10l-3 3m3-3 4 2m22-12v10l-3 3m3-3 4 2M8 30h24" stroke-width="2.3"/>
    <path fill="#b97c4a" d="m3 7 33-2 1 20-34 2Z"/>
    <path fill="#365e50" stroke-width="1.3" d="m6 10 27-2 .6 14-27.3 2Z"/>
    <path stroke="#829583" stroke-width="1.2" d="m9 17 6-5m-5 8 8-7"/>
    <path fill="#ca8f51" d="m3 24 34-2v4L3 28Z"/>
    <path stroke="#fff2ce" stroke-width="2" d="M10 23h5"/>
    <path fill="#e8b76d" stroke-width="1.3" d="M24 20h7v3h-7Z"/>
  `,
  clock: `
    <path d="m13 31-3 5m17-5 3 5M20 6v5m-3-5h6" stroke-width="2.7"/>
    <path fill="#da4b32" d="M4 13C1 6 9 1 15 5ZM25 5c6-4 14 2 11 8Z"/>
    <path d="m10 9 3 4m17-4-3 4"/>
    <circle cx="20" cy="21.5" r="13.5" fill="#c6432e"/>
    <circle cx="20" cy="21.5" r="10.5" fill="#ffedc2" stroke-width="1.4"/>
    <path stroke-width="1.5" d="M20 13v1m0 15v1m-9-8.5h1m16 0h1"/>
    <path d="M15 18l5 3.5 5-5" stroke-width="2.2"/>
    <circle cx="20" cy="21.5" r="1.7" fill="#c6432e" stroke="none"/>
  `,
  chair: `
    <path d="M12 13v15m17-15 3 16M9 23 6 34m20-9 1 12" stroke-width="2.6"/>
    <path fill="#af5b3d" d="M10 5q0-2 2-2l17 3q2 .3 2 2v8q0 2-2 2l-17-3q-2-.3-2-2Z"/>
    <path stroke="#efae75" stroke-width="1.3" d="m13 6 15 2.5"/>
    <path stroke="#753e2c" stroke-width="1.3" d="m13 11 15 2.5"/>
    <path fill="#88412d" d="m6 21 10-4 17 4v4l-8 4-19-4Z"/>
    <path fill="#d77a51" d="m6 21 8-4q1-.5 3 0l16 3.5-8 4.5Z"/>
    <path stroke="#ffe0aa" stroke-width="1.3" d="m10 21 14 2.5"/>
  `,
  cabinet: `
    <path fill="#758877" d="m6 6 7-3h21v30l-7 4H6Z"/>
    <path fill="#c6ceaf" d="m6 6 7-3h21l-7 4Z"/>
    <path fill="#adbaa2" d="m6 6 21 1v29L6 35Z"/>
    <path stroke-width="1.6" d="m6 13 21 1M6 20l21 1M6 27l21 1M27 7l7-4"/>
    <path d="M13 10h7m-7 7h7m-7 7h7m-7 7h7" stroke-width="2.4"/>
    <path d="M14 9.5h5m-5 7h5m-5 7h5m-5 7h5" stroke="#f7e3b8" stroke-width="1.3"/>
    <path d="m29.5 27 2-4m-2 8 2-4" stroke="#455848" stroke-width="1.1"/>
  `,
  mobile: `
    <g transform="rotate(-8 20 20)">
      <rect x="13" y="2" width="4" height="9" rx="1.5" fill="#525b57"/>
      <rect x="10" y="7" width="20" height="30" rx="3" fill="#4e5b5b"/>
      <path d="M17 10h6" stroke-width="1.6"/>
      <rect x="13" y="12.5" width="14" height="8" rx="1" fill="#84e3c1" stroke-width="1.4"/>
      <path d="M15 18v-1m2 1v-2m2 2v-3m4 0h2" stroke-width="1.2"/>
      <path d="M14 23h3" stroke="#7cc790" stroke-width="2.1"/>
      <path d="M23 23h3" stroke="#f36c4f" stroke-width="2.1"/>
      <path d="M14 27h2m3 0h2m3 0h2M14 30.5h2m3 0h2m3 0h2M14 34h2m3 0h2m3 0h2" stroke="#f7e3bf" stroke-width="2"/>
    </g>
  `,
  phone: `
    <path fill="none" d="M7 14C1 17 8 21 4 25s-1 9 5 7"/>
    <path fill="#9a3828" d="m7 26 5-11h16l6 11v6q0 2-3 2H10q-3 0-3-2Z"/>
    <path fill="#da5035" d="M7 28q0-3 6-13h14q7 10 7 13Z"/>
    <path fill="#db4931" d="M4 15Q1 7 11 6q9-1 18 0 10 1 7 9l-2 2-7-2-1-4H14l-1 4-7 2Z"/>
    <path stroke="#ffad7a" stroke-width="1.4" d="M8 10q3-3 15-2"/>
    <ellipse cx="20.5" cy="22" rx="7.5" ry="6.2" fill="#f4d6a1" stroke-width="1.5"/>
    <ellipse cx="20.5" cy="22" rx="5.2" ry="4.1" fill="none" stroke-dasharray=".3 3.3" stroke-width="2.2"/>
    <ellipse cx="20.5" cy="22" rx="2" ry="1.6" fill="#a95237" stroke="none"/>
  `,
}

export function objectIcon(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(drawings, kind)) return ''
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="none" stroke="#392c23" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${drawings[kind]}</g></svg>`
}
