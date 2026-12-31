// Printed silhouettes use the same ink and paper as the survey sheet.
const sketches = {
  chalk: `
    <path d="m5 14 5-4 24 2 1 4-7 5Z" fill="var(--hatch)"/>
    <path d="M10 21 7 6l5-1 4 15M15 19V3h6v17m0-3 3-11 5 1-3 13m0-2 5-10 4 2-4 10"/>
    <path d="m4 14 23 3 8-2-2 17-7 4-21-3Z" fill="currentColor"/>
    <path d="m6 19 18 2m-18 8 17 3m5-12-1 13" stroke="var(--stock)"/>
    <path d="m10 27 3-5 2 .5-3 5m4 .5 3-5 2 .5-3 5" stroke="none"/> `,
  spray: `
    <path d="M16 8V3h8v5l6 5v22q-10 4-20 0V13Z"/>
    <path d="M10 14q9 2 20 0v11q-10 3-20 0Z" fill="currentColor"/>
    <path d="M20 24v-6l-3 3m6 0-3-3" fill="none" stroke="var(--stock)"/>
    <path d="M13 11q8 2 14 0m-15 21q8 2 16 0m-15-4 8 1m-8-1v3M16 7h8m-3-3v1"/> `,
  lamp: `
    <path d="M18 15h4v17l9 2v2H9v-2l9-2Z" fill="currentColor"/>
    <path d="M20 5V2m7 15v9m-1 1h2M12 5h16l6 14H6Z"/>
    <path d="m15 7-3 10m6-10-1 10m5-10 1 10m2-10 3 10M9 20h22M17 24h6" fill="none" stroke-width="1.2"/> `,
  fridge: `
    <path d="M7 6l5-3h20v30l-6 4H7Z" fill="var(--hatch)"/>
    <path d="M7 6h19v31H7ZM7 16h19M10 9v4m0 6v7"/>
    <path d="m16 20 7-1 1 8-7 1ZM7 32h19m1-24 4-3m-4 8 4-3m-4 7 4-3m-4 7 4-3m-4 7 4-3m-4 7 4-3m-4 7 4-3" stroke-width="1.2"/>
    <path d="M11 35h11" stroke-width="2"/> `,
  radio: `
    <path d="M7 31v3m24-3v3M10 13V7h18v6M7 12l25-9" fill="none" stroke-width="2.3"/>
    <path d="M3 15l5-3h29v17l-4 3H3Z" fill="currentColor"/>
    <path d="M3 15h29v17H3Z"/><circle cx="12" cy="23.5" r="6.3" fill="currentColor"/>
    <path d="M9 20h6m-8 2.4h10M7 25h10m-8 2h6" stroke="var(--stock)" stroke-width="1.2"/>
    <path d="M21 18h9v4h-9zm3 0v4"/>
    <circle cx="23" cy="27" r="1.7" fill="currentColor"/><circle cx="28" cy="27" r="1.7" fill="currentColor"/> `,
  notebook: `
    <path d="m5 8 27-3 3 26-27 4Z" fill="currentColor"/>
    <path d="m8 29 26-4 1 5-27 4Z"/>
    <path d="M5 8 31 4l3 21-26 4Zm5-1 3 21M27 5l3 21"/>
    <path d="m15 12 9-1 .5 6-9 1Zm5 17v8l2-2 2 1v-8" fill="currentColor"/> `,
  board: `
    <path d="M7 23v10l-4 2m4-2 5 2m21-12v10l-5 2m5-2 4 2M8 29h23"/>
    <path d="M3 6h34v19H3Z" stroke-width="2.5"/>
    <path d="M6 9h28v13H6Z" fill="currentColor"/>
    <path d="m9 17 6-5m-5 8 8-8m-4 8 5-4m5 2h5" fill="none" stroke="var(--hatch)" stroke-width="1.2"/>
    <path d="M1 25h38m-24-2h4"/> `,
  clock: `
    <path d="m13 31-3 5m17-5 3 5M20 6v5m-3-5h6M10 9l4 4m16-4-4 4" fill="none" stroke-width="2.3"/>
    <path d="M4 15C-1 9 8-1 15 5Zm21-10c7-6 16 4 11 10Z" fill="currentColor"/>
    <circle cx="20" cy="21" r="12" stroke-width="3"/>
    <path d="M20 12v2m0 14v2m-9-9h2m14 0h2M15 18l5 3 5-6" fill="none"/> `,
  chair: `
    <path d="M10 7v24m19-18v15M7 24 4 36m21-10 1 11m5-15 4 10M8 11l-1 9" fill="none" stroke-width="2.2"/>
    <path d="m9 4 21 4v9L9 13Zm-3 17 9-4 19 4-9 5-19-3Z"/>
    <path d="m9 10 20 4m-18-7 17 3M6 23l19 3 9-5v3l-9 6-19-4Z" fill="currentColor"/> `,
  cabinet: `
    <path d="m6 7 7-4h21v29l-7 5H6Z" fill="var(--hatch)"/>
    <path d="m6 7 21 .1V37H6ZM6 14h21M6 21h21M6 28h21"/>
    <path d="M13 11h7m-7 7h7m-7 7h7m-7 7h7" stroke-width="2.7"/>
    <path d="m27 7 7-4m-7 9 7-4m-7 9 7-4m-7 9 7-4m-7 9 7-4m-7 9 7-4" stroke-width="1"/> `,
  mobile: `
    <path d="M12 9V2h3v7m-5-2h19v30H10Z" fill="currentColor"/>
    <path d="M13 13h13v8H13Z"/>
    <path d="M16 10h7m-9 15h2m3 0h1m3 0h2M14 29h2m3 0h1m3 0h2M14 33h2m3 0h1m3 0h2" stroke="var(--stock)"/> `,
  phone: `
    <path d="M7 14C-2 18 9 23 4 27Q1 34 12 32" fill="none"/>
    <path d="m7 26 6-11h14l6 11v7H7Zm-4-11Q2 6 10 6h20q8 0 7 9l-2 2-8-2v-4H13v4l-8 2Z" fill="currentColor"/>
    <ellipse cx="20" cy="23.5" rx="8" ry="6.3"/>
    <ellipse cx="20" cy="23.5" rx="5.5" ry="4.4" stroke-dasharray=".5 3" stroke-width="2"/>
    <path d="M18 24h4"/> `,
}

export function objectIcon(kind) {
  if (typeof kind !== 'string' || !Object.hasOwn(sketches, kind)) return ''
  return `<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="var(--stock)" stroke="currentColor" stroke-width="1.85" stroke-linecap="square" stroke-linejoin="miter">${sketches[kind]}</g></svg>`
}
