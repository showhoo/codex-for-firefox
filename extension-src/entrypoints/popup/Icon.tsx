export default function Icon({ name, size = 14 }: { name: string; size?: number }) {
  return <img className="popup-icon" src={`/images/popup/${name}.svg`} width={size} height={size} alt="" aria-hidden="true" />;
}

const GLYPHS: Record<string, React.JSX.Element> = {
  sliders: <><path d="M4 8h8.5M17.5 8H20M4 16h2.5M11.5 16H20" /><circle cx="15" cy="8" r="2.2" /><circle cx="9" cy="16" r="2.2" /></>,
  sparkles: <><path d="M12 3.5l1.75 4.75L18.5 10l-4.75 1.75L12 16.5l-1.75-4.75L5.5 10l4.75-1.75z" /><path d="M18.5 15l.85 2.15L21.5 18l-2.15.85L18.5 21l-.85-2.15L15.5 18l2.15-.85z" /></>,
  archive: <><rect x="3" y="4" width="18" height="4.5" rx="1.4" /><path d="M5 8.5V18a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8.5M10 12.5h4" /></>,
  upload: <><path d="M12 15.5V4.5M7.5 9L12 4.5 16.5 9M4.5 19.5h15" /></>,
  refresh: <><path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3M19.5 3.5v3.6h-3.6" /></>,
  plug: <><path d="M9 3.5V8M15 3.5V8M6.5 8h11v2.5a5.5 5.5 0 0 1-5.5 5.5v0a5.5 5.5 0 0 1-5.5-5.5zM12 16v4.5" /></>,
};

export function RowGlyph({ name }: { name: keyof typeof GLYPHS | string }) {
  return <svg className="setting-row-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{GLYPHS[name] ?? null}</svg>;
}
