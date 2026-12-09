import { useEffect, useRef, type ReactNode } from 'react';

const icons = {
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2m0 16v2M2 12h2m16 0h2M5 5l1.5 1.5m11 11L19 19M5 19l1.5-1.5m11-11L19 5" />
    </>
  ),
  moon: (
    <>
      <path d="M21 14A9 9 0 0110 3a9.1 9.1 0 1011 11Z" />
    </>
  ),
  play: (
    <>
      <path d="M8 5.2q0-1.5 1.4-.7l10 6.6q1.1.9 0 1.8l-10 6.6q-1.4.8-1.4-.7Z" />
    </>
  ),
  replay: (
    <>
      <path d="M3 12a9 9 0 119 9c-3 0-5.8-1.5-7.4-3.9M3 5.5V12h6.5" />
      <path d="M12 7v5l3 2" />
    </>
  ),
  close: (
    <>
      <path d="M6 6l12 12M6 18L18 6" />
    </>
  ),
  zoom: (
    <>
      <path d="M9 3H3v6m12-6h6v6M3 15v6h6m12-6v6h-6" />
    </>
  ),
  right: (
    <>
      <path d="M9 5l7 7-7 7" />
    </>
  ),
  left: (
    <>
      <path d="M15 5l-7 7 7 7" />
    </>
  ),
  arrow: (
    <>
      <path d="M4 12h16m-7-7 7 7-7 7" />
    </>
  ),
  up: (
    <>
      <path d="M6 18 18 6M6 6h12v12" />
    </>
  ),
  check: (
    <>
      <path d="m4.5 12 5 5L20 6.5" strokeWidth="2.3" />
    </>
  ),
  shield: (
    <>
      <path d="M12 2.5c3.1 2.4 5.6 3.1 8 3.5v5.5c0 4.4-3 7.8-8 10-5-2.2-8-5.6-8-10V6c2.4-.4 4.9-1.1 8-3.5Z" />
      <path d="m8.7 11.8 2.3 2.4 4.6-4.7" />
    </>
  ),
  lock: (
    <>
      <rect x="5" y="10" width="14" height="11" rx="2.4" />
      <path d="M8 10V7a4 4 0 018 0v3m-4 4v3" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5m0-9v.7" />
    </>
  ),
  time: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 6v6l4 2" />
    </>
  ),
  wallet: (
    <>
      <path d="M20 8H5a2.5 2.5 0 110-5h12v5M2.5 5.5v13A2.5 2.5 0 005 21h15V8m1 4h-5a2.5 2.5 0 000 5h5Z" />
    </>
  ),
  receipt: (
    <>
      <path d="M5 21V3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2Z" />
      <path d="M9 9h6m-6 5h4" />
    </>
  ),
  box: (
    <>
      <path d="m12 2 9 5v10l-9 5-9-5V7Zm0 10L3 7m9 5 9-5m-9 5v10M7.5 4.5l9 5" />
    </>
  ),
  file: (
    <>
      <rect x="3" y="3" width="18" height="18" rx="4" />
      <path d="m3 17 5-5 4 4 5-6 4 5" />
      <circle cx="8.5" cy="8.5" r="1.5" />
    </>
  ),
  copy: (
    <>
      <rect x="8" y="8" width="13" height="13" rx="3" />
      <path d="M15 5V4a1 1 0 00-1-1H5a2 2 0 00-2 2v9a1 1 0 001 1h1" />
    </>
  ),
  download: (
    <>
      <path d="M12 3v12m-4-4 4 4 4-4M4 15v5h16v-5" />
    </>
  ),
  alert: (
    <>
      <path d="m10.4 4.1-8 14A2 2 0 004 21h16a2 2 0 001.6-2.9l-8-14a1.9 1.9 0 00-3.2 0Z" />
      <path d="M12 9v5m0 3v.3" />
    </>
  ),
  list: (
    <>
      <path d="M9 5h12M9 12h12M9 19h12M3 5h1m-1 7h1m-1 7h1" />
    </>
  ),
  help: (
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M9 9a3 3 0 115 2.3c-1.1.8-2 1.2-2 2.7m0 3v.3" />
    </>
  ),
  coin: (
    <>
      <path
        d="M8 5h6c4 0 5.7 4 2 6 5 1 4.7 7-1.5 7H8M9 5v13m2-16v3m3-3v3m-3 13v3m3-3v3M9 11h6M6.5 5H8M6.5 18H8"
        strokeWidth="2.3"
      />
    </>
  ),
  pause: <path d="M8 5v14M16 5v14" strokeWidth="3" />,
  down: <path d="m6 9 6 6 6-6" />,
};
export type IconName = keyof typeof icons;
export function Icon({ name, size = 18 }: { name: IconName; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {icons[name]}
    </svg>
  );
}
export function Brand() {
  return (
    <>
      <svg className="brand-icon" viewBox="0 0 40 40" aria-hidden="true">
        <g fill="#ff693b">
          <path d="M4 15 20 6l7 4-16 9v14l-7-4z" />
          <path d="m14 21 16-9 6 3.5v8L20 33l-6-3.5v-4.1l15-8.7v4l-10 5.8 1 .6 12-6.9v-3L30 16l-16 9z" />
        </g>
        <path fill="currentColor" d="m4 10 16-9 4 2.3-16 9z" />
      </svg>
      <span className="wordmark">
        <b>Pay with Bitcoin</b>
        <small>Powered by CKB</small>
      </span>
    </>
  );
}
export function Coin() {
  return (
    <span className="coin">
      <Icon name="coin" size={20} />
    </span>
  );
}
export function Ckb() {
  return (
    <svg aria-hidden="true" width="18" height="18" viewBox="0 0 22 22">
      <circle cx="11" cy="11" r="11" fill="#35daaa" />
      <path stroke="#102a25" fill="none" strokeWidth="1.9" d="M5.7 16V6h1.1l8.5 10h1V6M10 6h3.6M8.4 16H12" />
    </svg>
  );
}
export function Avatar() {
  return (
    <span className="avatar">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" fill="#c4dcfb" />
        <circle cx="22" cy="9" r="5" fill="#ff7944" />
        <path fill="#5f8ca6" d="M0 22 9 7l14 22H0Z" />
        <path fill="#1d425b" d="M5 29 23 13l10 11v10H0Z" />
        <path fill="#b6deea" d="M0 24h32v2H0Z" />
        <path fill="#256088" d="M0 27h32v6H0Z" />
      </svg>
    </span>
  );
}
export function Modal({
  title,
  close,
  closeLabel,
  children,
  styleName = '',
}: {
  title: string;
  close: () => void;
  closeLabel: string;
  children: ReactNode;
  styleName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    const opener = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (opener instanceof HTMLElement && opener.isConnected && document.activeElement === document.body) {
        opener.focus({ preventScroll: true });
      }
    };
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby="overlay-title"
      className={styleName}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const b = e.currentTarget.getBoundingClientRect();
        if (e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom) close();
      }}
    >
      <div className="modalhead">
        <h2 id="overlay-title">{title}</h2>
        <button className="iconbtn" aria-label={closeLabel} onClick={close}>
          <Icon name="close" />
        </button>
      </div>
      {styleName === 'photo' ? children : <div className="modalbody">{children}</div>}
    </dialog>
  );
}
