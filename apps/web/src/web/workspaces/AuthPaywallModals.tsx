import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, X } from 'lucide-react';
import { useLocalizedCopy } from '../../i18n/useLocalizedCopy.js';
import { useAppLanguage } from '../../i18n/LanguageProvider.js';
import { creditPacks, type AccessDialog } from '../adapters/web-paywall-bridge.js';
import type { CheckoutInput } from '../adapters/web-billing.js';
import { formatWebCreditBalanceFloor } from '../credit-display.js';

export function WorkbenchDialog({ title, children, close }: { title: string; children: ReactNode; close(): void }) {
  const l = useLocalizedCopy();
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useEffect(() => {
    const node = ref.current;
    if (!node) return;
    if (node.showModal) node.showModal();
    else node.open = true;
    return () => node.close?.();
  }, []);
  return <dialog ref={ref} className="wt-dialog" aria-labelledby={label}
    onCancel={event => { event.preventDefault(); close(); }}>
    <header><h2 id={label}>{title}</h2><button aria-label={l('关闭', 'Close')} onClick={close}><X size={17} /></button></header>
    {children}
  </dialog>;
}

export function AuthPaywallModals({ dialog }: { dialog: AccessDialog }) {
  const l = useLocalizedCopy();
  const locale = useAppLanguage().language === 'zh-CN' ? 'zh' : 'en';
  const [currency, setCurrency] = useState<CheckoutInput['currency']>('usd');
  const [plan, setPlan] = useState<CheckoutInput['planId']>('starter');
  if (dialog.kind === 'auth') {
    const note = {
      blocked: l('请允许登录弹窗后重试。', 'Allow pop-ups and try again.'),
      'wrong-account': l('请使用发起任务的账户登录。', 'Sign in with the original account.'),
      pending: l('尚未恢复登录，请完成登录后重试。', 'Finish signing in and try again.')
    };
    return <WorkbenchDialog key="auth" title={dialog.expired ? l('登录已过期', 'Session expired') : l('登录 OpenCreator', 'Sign in to OpenCreator')} close={dialog.cancel}>
      <p role="status">{dialog.note ? note[dialog.note] : dialog.expired
        ? l('当前进度已保留，请使用原账户登录。', 'Your progress is saved. Sign in with the same account.')
        : l('登录后继续，素材将保留在当前页面。', 'Your media stays in this tab while you sign in.')}</p>
      <footer>
        <button onClick={dialog.verify}>{l('我已登录', 'Verify sign-in')}</button>
        <button className="primary" onClick={dialog.open}><ExternalLink size={15} />
          {dialog.expired ? l('重新登录并继续', 'Sign in again to resume') : l('登录并继续', 'Sign in and continue')}</button>
      </footer>
    </WorkbenchDialog>;
  }
  const packs = creditPacks(dialog, currency);
  const selected = packs.find(pack => pack.id === plan) ?? packs[0];
  const pending = ['creating', 'waiting', 'checking'].includes(dialog.status);
  const note = {
    loading: l('正在读取套餐…', 'Loading plans…'),
    unavailable: l('无法读取套餐。', 'Could not load plans.'),
    ready: selected ? '' : l('此支付方式暂不可用，请切换币种。', 'No plans for this currency.'),
    creating: l('正在创建订单…', 'Creating order…'),
    waiting: l('正在等待到账，请勿重复付款。', 'Waiting for payment. Do not pay again.'),
    checking: l('正在重新核实订单，请勿重复付款。', 'Verifying your order. Do not pay again.'),
    failed: l('订单未完成，请重试。', 'Payment incomplete. Please retry.'),
    blocked: l('请允许支付弹窗后重试。', 'Allow pop-ups and try again.')
  };
  return <WorkbenchDialog title={l('积分不足', 'Insufficient credits')} close={dialog.cancel}>
    <p>{dialog.estimate != null && dialog.credits != null
      ? l(`预计消耗 ${Math.ceil(dialog.estimate)} 积分，当前可用 ${formatWebCreditBalanceFloor(dialog.credits)} 积分。`,
        `Estimated ${Math.ceil(dialog.estimate)} credits. Available ${formatWebCreditBalanceFloor(dialog.credits)}.`)
      : l('充值到账后会自动继续当前任务。', 'Your task resumes when payment is confirmed.')}</p>
    {dialog.allowClip && !pending && <div className="web-clip">
      <button onClick={dialog.clip}>{l('免费截取前 3 分钟完整体验', 'Try the first 3 minutes')}</button>
      <p>{l('截取免费，转写、翻译和配音仍会使用账户积分。', 'Clipping is free. Transcription, translation and dubbing use account credits.')}</p>
    </div>}
    <div className="creator-tool-segmented" role="group" aria-label={l('币种', 'Currency')}>
      {(['usd', 'hkd'] as const).map(code => <button key={code} aria-pressed={currency === code}
        disabled={pending} onClick={() => setCurrency(code)}>{code === 'usd' ? l('美元', 'USD') : l('港币', 'HKD')}</button>)}
    </div>
    <div className="web-plans">{packs.map(pack => <button key={pack.id} disabled={pending}
      aria-pressed={selected?.id === pack.id} onClick={() => setPlan(pack.id)}>
      <strong>{pack.name}</strong><span>{pack.credits.toLocaleString(locale)} {l('积分', 'credits')}</span>{pack.price}
    </button>)}</div>
    {note[dialog.status] && <p role="status">{note[dialog.status]}</p>}
    <footer>
      {dialog.status === 'unavailable' && <button onClick={dialog.reload}>{l('重试', 'Retry')}</button>}
      <button className="primary" disabled={!selected || pending} onClick={() => selected && void dialog.checkout(selected.id, currency, locale)}>
        {selected ? l(`充值 ${selected.name} ${selected.price} ${dialog.allowClip ? '跑全片' : '并继续'}`,
          `Buy ${selected.name} ${selected.price} and resume`) : l('充值并继续', 'Top up and resume')}</button>
    </footer>
  </WorkbenchDialog>;
}
