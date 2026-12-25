// Our own drawings of the approved dashboard frame: the side menu and the two-tone pictures of the figures.
const menu = {
  home: <><path d="M1.6 8.5c0-1 .4-1.8 1.2-2.4L8.4 2c1-.7 2.2-.7 3.2 0l5.6 4.1c.8.6 1.2 1.4 1.2 2.4l-.9 6.6c-.3 2.3-1.7 3.4-3.7 3.4H6.2c-2 0-3.4-1.1-3.7-3.4Z" /><path d="M8.4 14.5h3.2" /></>,
  homeOn: <><path fill="currentColor" d="M1.6 8.5c0-1 .4-1.8 1.2-2.4L8.4 2c1-.7 2.2-.7 3.2 0l5.6 4.1c.8.6 1.2 1.4 1.2 2.4l-.9 6.6c-.3 2.3-1.7 3.4-3.7 3.4H6.2c-2 0-3.4-1.1-3.7-3.4Z" /><path stroke="#fff" d="M8.4 14.5h3.2" /></>,
  web: <><rect x="1.8" y="2.8" width="16.4" height="14.4" rx="3" /><path d="M1.8 7.2h16.4M4.7 5h.1M7 5h.1M5 10.5h5M5 13.5h3" /></>,
  box: <><path d="M10 1.5 17.5 4.8v10.4L10 18.7 2.5 15.2V4.8Z" /><path d="M2.5 6 10 9.5 17.5 5.8M10 9.5v9.2M13.7 3.1 6.2 6.9M5 10.7h1.7" /></>,
  bag: <><path d="M2.5 6.5h15l-1.1 10c-.2 1.3-.9 2-2.2 2H5.8c-1.3 0-2-.7-2.2-2Z" /><path d="M6 6.5c0-2.9 1.7-4.9 4-4.9s4 2 4 4.9" /></>,
  bagOn: <><path fill="currentColor" stroke="none" d="M2 6h16l-1.1 10.7c-.2 1.5-1.1 2.3-2.6 2.3H5.7c-1.5 0-2.4-.8-2.6-2.3Z" /><path d="M6.2 6.5c0-2.9 1.6-4.9 3.8-4.9s3.8 2 3.8 4.9" /></>,
  chat: <path d="M17 9.2a6.6 6.6 0 0 1-9.6 5.9L3.4 16.4l1.3-3.8A6.6 6.6 0 1 1 17 9.2Z" />,
  users: <><circle cx="7.5" cy="6.2" r="3.4" /><ellipse cx="7.5" cy="15" rx="6.4" ry="2.9" /><path d="M13 3.4a3 3 0 0 1 0 5.7M15.8 12.3c1.4.5 2.3 1.3 2.3 2.4 0 .9-.7 1.6-1.9 2.1" /></>,
  invest: <><path d="M8.5 1.6C14.5 1.9 18.6 5.8 18.6 10.5c0 4.6-3.6 8.1-8.1 8.1-1.3 0-2-.7-2-2Z" /><path d="M2 10.5h16.5M8.5 6C4.7 6.4 2 8.9 2 11.8c0 2.8 2.7 4.8 6.5 4.9" /></>,
  factory: <path d="M1.8 17.5h15.7M4 17.5 5.2 6.5h4.9l1 11M10.6 10.5h2.6L15.8 17M9.6 3.6c.8-1.3 1.8-1.6 2.6-.9s1 1.3 1.8 1 1.4-1.2 2.5-1.3 1.9.4 2 1.1" />,
  services: <><path d="M3 11.500 13.500 4.500v11L3 12.500ZM3 9v5M6 13.500l.8 3.300c.2.700.700 1 1.400 1h.6c.8 0 1.200-.6 1-1.300l-.6-2" /><path d="M16 7.500c.9.600 1.400 1.500 1.400 2.500s-.5 1.900-1.400 2.500" /></>,
  shapes: <path d="M4.1 2.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM12.2 7.5h3.8l1.8 3-1.8 3h-3.8l-1.8-3ZM4.1 11.6h3.8l1.8 3-1.8 3h-3.8l-1.8-3Z" />,
  wallet: <><path d="M1.6 7.8C1.6 5 3.1 3.5 5.8 3.5H9M1.6 7.5V15c0 2.2 1.5 3.5 3.8 3.5h9.2c2.3 0 3.9-1.3 3.9-3.5V9.7c0-1.9-1.3-3.2-3.1-3.2H5.5M9 3.8c1.4-1.7 2.9-2.4 4.4-2 1.7.4 2.6 2 2.6 4.7M7.5 3.5v3" /><circle cx="14.5" cy="11.8" r="1.1" /></>,
  buy: <path d="M2 6.5h16M2.6 6.5 3.9 16.5c.2 1.3 1 2 2.3 2h4.8M3.3 14.5h8.2M17.7 6.5v2.3M6 6.5c0-3 1.7-5 4-5s4 2 4 5M15.7 11.5v6.5m-2.3-2.2 2.3 2.3 2.3-2.3" />,
  gear: <><path d="M7.5 3.5C8.5 2.5 9 1.7 10 1.7s1.5.8 2.5 1.8h2.9c.7 0 1.1.4 1.1 1.1v2.9c1.2 1 2 1.7 2 2.5s-.8 1.5-2 2.5v2.9c0 .7-.4 1.1-1.1 1.1h-2.9c-1 1-1.5 1.8-2.5 1.8s-1.5-.8-2.5-1.8H4.6c-.7 0-1.1-.4-1.1-1.1v-2.9c-1.2-1-2-1.7-2-2.5s.8-1.5 2-2.5V4.6c0-.7.4-1.1 1.1-1.1Z" /><circle cx="10" cy="10" r="2.8" /></>,
  leave: <path d="M13.8 5.2C12.6 3.2 10.8 2 8.7 2 4.9 2 2 5.6 2 10s2.9 8 6.7 8c2.1 0 3.9-1.2 5.1-3.2M8.5 10H18m-3-3 3 3-3 3" />,
  lock: <><rect x="3.5" y="8.5" width="13" height="9" rx="2.5" /><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5M10 12v2" /></>,
  check: <path d="m4 10.5 4 4 8-9" />,
  clock: <><circle cx="10" cy="10" r="8" /><path d="M10 5.5V10l3 2" /></>,
  info: <><circle cx="10" cy="10" r="8" /><path d="M10 9.5v4M10 6.5h.1" /></>,
  store: <path d="M3 8.5v6.7c0 1.6.8 2.3 2.3 2.3h9.4c1.5 0 2.3-.7 2.3-2.3V8.5M3.500 2.500h13l1.500 4c0 1.6-1.200 2.5-2.700 2.500S12.700 8.100 12.700 6.500C12.700 8.100 11.500 9 10 9S7.300 8.100 7.300 6.500C7.300 8.100 6.200 9 4.700 9S2 8.100 2 6.500Z" />,
  storeOn: <><path fill="currentColor" stroke="none" d="M1.5 9.7 1.9 4.4C2 3.3 2.9 2.75 4 2.75h12c1.1 0 2 .55 2.1 1.65l.4 5.3c.1 1.8-2.6 1.8-3.5.4-1 1.4-2.6 1.4-3.5.1-.6.6-2.4.6-3 0-.9 1.3-2.5 1.3-3.5-.1-.9 1.4-3.6 1.4-3.5-.4Z" /><path d="M2.6 10.5v6c0 1.3.8 2 2 2h10.8c1.2 0 2-.7 2-2v-6M7.6 14.8c1.4 1 3.4 1 4.8 0" /></>,
  arrow: <path d="M17 10H3m5-5-5 5 5 5" />,
  next: <path d="m12.5 5-5 5 5 5" />,
  down: <path d="m5 7.5 5 5 5-5" />,
  list: <path d="M3 5h14M3 10h14M3 15h14" />,
};
export type MenuIconName = keyof typeof menu;

export function MenuIcon({ name, width = 1.25, size = 20, className }: { name: MenuIconName; width?: number; size?: number; className?: string }) {
  return <svg className={className} viewBox="0 0 20 20" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={width} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{menu[name]}</svg>;
}

// `soft` is the pale part and `cut` the part that shows the background.
const figures = {
  box: (soft: string, cut: string) => <><path className={soft} d="M12 2 21 6v12l-9 4-9-4V6Z" /><path className={cut} d="m6 9.5 9.5-4.3 2 .9L8 10.4ZM6 13.5l3 1.2V16l-3-1.2Z" /></>,
  bag: (soft: string) => <><path className={soft} d="M3.5 8h17l-1.3 11.5c-.2 1.6-1.2 2.5-2.8 2.5H7.6c-1.6 0-2.6-.9-2.8-2.5Z" /><path d="M7.2 10V7a4.8 4.8 0 0 1 9.6 0v3h-1.6V7a3.2 3.2 0 0 0-6.4 0v3Z" /></>,
  done: (soft: string, cut: string) => <><circle className={soft} cx="12" cy="12" r="10" /><path className={cut} d="m10.7 15.8-3.5-3.5 1.3-1.3 2.2 2.2 4.8-4.9 1.3 1.3Z" /></>,
  hidden: (soft: string) => <><path className={soft} d="M1.5 12C4 7.3 7.7 5 12 5s8 2.3 10.5 7c-2.5 4.7-6.2 7-10.5 7S4 16.7 1.5 12Zm10.5 4a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z" /><path d="m3.5 2.2 18.3 18.3-1.3 1.3L2.2 3.5Z" /></>,
};
export type FigureName = keyof typeof figures;

export function FigureIcon({ name, size, className, soft = "", cut = "" }: {
  name: FigureName; size: number; className?: string; soft?: string; cut?: string;
}) {
  return <svg className={className} viewBox="0 0 24 24" width={size} height={size} fill="currentColor" aria-hidden="true">{figures[name](soft, cut)}</svg>;
}
