const paths = {
  draw: '<rect x="3" y="5" width="18" height="14" rx="3"/><path d="M7 10h10M7 14h6"/><path d="M17 2l1 2 2 1-2 1-1 2-1-2-2-1 2-1z"/>',
  community:
    '<rect x="3" y="4" width="18" height="16" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="M21 15l-4.5-4.5L7 20"/>',
  submit:
    '<rect x="5" y="4" width="14" height="17" rx="2.5"/><path d="M9 4.5h6M9 9h6M9 13h6M9 17h3"/>',
  log: '<path d="M5 4.5A2.5 2.5 0 017.5 2H19v17H7.5A2.5 2.5 0 005 21.5z"/><path d="M5 4.5v17M9 7h6M9 11h5"/>',
  poster:
    '<path d="M6 3h12v18H6z"/><path d="M9 7h6M9 11h6M9 15h4"/><path d="M4 7H2M22 7h-2M4 17H2M22 17h-2"/>',
  share: '<path d="M4 20l4.2-1.1L19.5 7.6a2.1 2.1 0 00-3-3L5.1 15.8z"/><path d="M14.5 6.5l3 3"/>',
  heart:
    '<path d="M20.8 5.9a5.4 5.4 0 00-7.6 0L12 7.1l-1.2-1.2a5.4 5.4 0 00-7.6 7.6L12 22.3l8.8-8.8a5.4 5.4 0 000-7.6z"/>',
  heartFilled:
    '<path fill="currentColor" stroke="none" d="M20.8 5.9a5.4 5.4 0 00-7.6 0L12 7.1l-1.2-1.2a5.4 5.4 0 00-7.6 7.6L12 22.3l8.8-8.8a5.4 5.4 0 000-7.6z"/>',
  leaf: '<path d="M20 4c-9 0-15 4.3-15 11.2A4.8 4.8 0 009.8 20C16.7 20 20 14 20 4z"/><path d="M4 21c3.5-5.5 7.5-9 13-12"/>',
  chat: '<path d="M21 12a8.5 8.5 0 01-9 8.5A9.4 9.4 0 017.4 19L3 20l1.4-4A8.3 8.3 0 013 12a8.5 8.5 0 019-8.5A8.5 8.5 0 0121 12z"/><path d="M8 12h.01M12 12h.01M16 12h.01"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  sparkles: '<path d="M12 3l1.6 4.4L18 9l-4.4 1.6L12 15l-1.6-4.4L6 9l4.4-1.6z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/><path d="M5 15l.8 2.2L8 18l-2.2.8L5 21l-.8-2.2L2 18l2.2-.8z"/>',
  star: '<path d="M12 3l2.6 5.7 6.2.8-4.6 4.3 1.2 6.2L12 17l-5.4 3 1.2-6.2L3.2 9.5l6.2-.8z"/>',
  starFilled:
    '<path fill="currentColor" stroke="none" d="M12 3l2.6 5.7 6.2.8-4.6 4.3 1.2 6.2L12 17l-5.4 3 1.2-6.2L3.2 9.5l6.2-.8z"/>',
  shuffle: '<path d="M3 7h3.2a4 4 0 013.4 1.9l5.8 10a4 4 0 003.4 1.9H21"/><path d="M18 4l3 3-3 3M18 14l3 3-3 3"/><path d="M3 17h3.2a4 4 0 002.8-1.4M14.2 8.2A4 4 0 0117 7h4"/>',
  check: '<path d="M4.5 12.5l5 5L20 6.8"/>',
  arrowRight: '<path d="M4 12h16M14 6l6 6-6 6"/>',
  arrowLeft: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M8 3v4M16 3v4M3 10h18"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.2 2"/>',
  lock: '<rect x="4" y="10" width="16" height="11" rx="2.5"/><path d="M8 10V7a4 4 0 018 0v3"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14M10 11v6M14 11v6"/>',
  camera:
    '<path d="M4 8h3l1.4-2.5h7.2L17 8h3a1 1 0 011 1v9a1 1 0 01-1 1H4a1 1 0 01-1-1V9a1 1 0 011-1z"/><circle cx="12" cy="13.5" r="3.5"/>',
  upload: '<path d="M12 16V3M7 8l5-5 5 5"/><path d="M4 15v4a2 2 0 002 2h12a2 2 0 002-2v-4"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 00-2-2H6a2 2 0 00-2 2v8a2 2 0 002 2h2"/>',
  printer:
    '<path d="M7 8V3h10v5M7 17H5a2 2 0 01-2-2v-5a2 2 0 012-2h14a2 2 0 012 2v5a2 2 0 01-2 2h-2"/><rect x="7" y="14" width="10" height="7" rx="1"/><path d="M17 11h.01"/>',
  compass:
    '<circle cx="12" cy="12" r="9"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/><path d="M12 5l2.2 4.8L19 12l-4.8 2.2L12 19l-2.2-4.8L5 12l4.8-2.2z"/><circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none"/>',
  users:
    '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0113 0"/><circle cx="17" cy="9" r="2.7"/><path d="M16 15.2a5 5 0 015.5 4.8"/>',
  shield: '<path d="M12 3l8 3v6c0 4.7-3.4 8-8 9.5C7.4 20 4 16.7 4 12V6z"/><path d="M9 12l2.1 2.1L15 10.2"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1.2"/><path d="M5 12v8a1 1 0 001 1h12a1 1 0 001-1v-8M12 8v13"/><path d="M12 8C10 8 7 7.4 7 5.2A2.2 2.2 0 019.2 3c2 0 2.8 3 2.8 5zM12 8c2 0 5-.6 5-2.8A2.2 2.2 0 0014.8 3C12.8 3 12 6 12 8z"/>',
  book: '<path d="M4 4.5A2.5 2.5 0 016.5 2H20v17H6.5A2.5 2.5 0 004 21.5z"/><path d="M4 4.5v17M8 7h7M8 11h5"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 000 18M12 3a14 14 0 010 18"/>',
  edit: '<path d="M4 20l4.2-1.1L19.5 7.6a2.1 2.1 0 00-3-3L5.1 15.8z"/><path d="M14.5 6.5l3 3"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  chevronDown: '<path d="M6 9l6 6 6-6"/>',
  lightbulb: '<path d="M9 18h6M10 22h4"/><path d="M12 2a7 7 0 00-4 12.7c.7.5 1 1.2 1 2V18h6v-1.3c0-.8.3-1.5 1-2A7 7 0 0012 2z"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  feather: '<path d="M20.2 3.8a5.5 5.5 0 00-7.8 0L4 12.2V20h7.8l8.4-8.4a5.5 5.5 0 000-7.8z"/><path d="M4 20l7-7M9 15h5M11 11h4"/>',
};

export function icon(name, className = '') {
  const body = paths[name] || paths.sparkles;
  return `<svg class="icon ${className}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${body}</svg>`;
}

export function brandMark(className = '') {
  return `<svg class="brand-mark ${className}" viewBox="0 0 72 72" aria-hidden="true" focusable="false">
    <circle cx="36" cy="36" r="32" fill="none" stroke="currentColor" stroke-width="1.6" opacity=".8"/>
    <circle cx="36" cy="36" r="25" fill="none" stroke="currentColor" stroke-width="1" opacity=".38"/>
    <path d="M36 5v11M36 56v11M5 36h11M56 36h11" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" opacity=".72"/>
    <path d="M36 15l6.1 14.9L57 36l-14.9 6.1L36 57l-6.1-14.9L15 36l14.9-6.1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>
    <path d="M36 28.2l7.8 7.8-7.8 7.8-7.8-7.8z" fill="currentColor" opacity=".95"/>
    <circle cx="36" cy="36" r="3.4" fill="var(--brand-mark-cut, #f6ecd9)"/>
    <circle cx="36" cy="36" r="1.2" fill="currentColor"/>
  </svg>`;
}
