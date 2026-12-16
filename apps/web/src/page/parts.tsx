import type { ReactNode } from 'react';
import { Icon, Coin, Ckb, type IconName } from '../ui';
import { shorten } from './format';
import type { Action, CheckoutProps, Panel } from './decisions';

export type Screen = CheckoutProps & {
  open: (panel: Panel) => void;
  act: (action: Action, confirmed?: boolean) => void;
  busy: boolean;
};
export function Row({ label, icon, children }: { label: ReactNode; icon?: IconName; children: ReactNode }) {
  return (
    <div className="line">
      <span className="key">
        {icon && <Icon name={icon} size={16} />}
        {label}
      </span>
      <span className="val">{children}</span>
    </div>
  );
}
export function Address({
  value,
  bitcoin = false,
  open,
}: {
  value?: string;
  bitcoin?: boolean;
  open: Screen['open'];
}) {
  if (!value) return <>—</>;
  return (
    <button className="val" title={value} onClick={() => open('details')}>
      <span className="chain-dot">{bitcoin ? <Coin /> : <Ckb />}</span>
      <code>{shorten(value, 9, 7)}</code>
      <Icon name="right" size={13} />
    </button>
  );
}
export function Hint({ children, icon = 'info' }: { children: ReactNode; icon?: IconName }) {
  return (
    <div className="hint">
      <Icon name={icon} size={15} />
      <span>{children}</span>
    </div>
  );
}
export function Button({
  onClick,
  action,
  disabled,
  secondary,
  icon = 'arrow',
  children,
}: {
  onClick: () => void;
  action?: Action;
  disabled?: boolean;
  secondary?: boolean;
  icon?: IconName;
  children: ReactNode;
}) {
  return (
    <button className={secondary ? 'secondary' : 'primary'} data-do={action} disabled={disabled} onClick={onClick}>
      {children}
      <span className="arrow">
        <Icon name={icon} size={20} />
      </span>
    </button>
  );
}
export function Heading({
  tag,
  title,
  children,
  tone = 'normal',
}: {
  tag: string;
  title: string;
  children: ReactNode;
  tone?: 'success' | 'bad' | 'ready' | 'normal';
}) {
  const icon = tone === 'bad' ? 'alert' : tone === 'normal' ? 'time' : 'check';
  return (
    <>
      {(tone === 'success' || tone === 'bad') && (
        <span className={'successIcon ' + (tone === 'bad' ? 'errorIcon' : '')}>
          <Icon name={icon} size={28} />
        </span>
      )}
      <div className="state-copy">
        <div className={'status-title ' + (tone === 'bad' ? 'error' : tone === 'normal' ? 'warning' : '')}>
          <Icon name={icon} size={17} />
          {tag}
        </div>
        <h1>{title}</h1>
        <p className="lead">{children}</p>
      </div>
    </>
  );
}
