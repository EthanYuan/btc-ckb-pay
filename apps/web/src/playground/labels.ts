import type { ScenarioId, StepActor } from '../sample/scenario';
import type { Language } from '../mode';
type Label = readonly [string, string];
export const title = (label: Label, lang: Language) => label[lang === 'en' ? 1 : 0];
export const scenarioNames: Record<ScenarioId, Label> = {
  'direct-payment': ['购买 Spore', 'Buy a Spore'],
  'payment-request': ['收款请求', 'Payment request'],
  'seller-reclaims': ['无人付款', 'No payment'],
  'late-payment': ['付款晚到', 'Late payment'],
};
export const actorNames: Record<StepActor, Label> = {
  seller: ['卖家', 'Seller'],
  buyer: ['买家', 'Buyer'],
  miner: ['Bitcoin', 'Bitcoin'],
  spv: ['SPV', 'SPV'],
  anyone: ['任何人', 'Anyone'],
  payee: ['收款人', 'Payee'],
  payer: ['付款人', 'Payer'],
  clock: ['CKB 时间', 'CKB time'],
};
export const stepNames: Record<string, Label> = {
  draft: ['准备订单', 'Prepare the order'],
  confirming: ['等待锁单确认', 'Wait for the lock'],
  'checks-pass': ['核对付款', 'Review payment'],
  'waiting-for-proof': ['等待 BTC 确认', 'Wait for Bitcoin'],
  'deliver-now': ['提交付款证明', 'Submit payment proof'],
  'latest-safe-moment': ['临近取回窗口', 'Delivery window closing'],
  delivered: ['作品已到账', 'Artwork delivered'],
  receipt: ['查看付款回执', 'View receipt'],
  'reclaimed-request': ['之前收回的请求', 'Earlier withdrawn request'],
  'unpaid-past-deadline': ['已过付款期限', 'Deadline passed'],
  'spv-stalled-two-days': ['SPV 停更两天', 'Two-day SPV stall'],
  'spv-resumes': ['SPV 恢复更新', 'SPV resumes'],
  'wait-over': ['等待期已过', 'Wait elapsed'],
  reclaimed: ['卖家已取回', 'Seller reclaimed'],
  'unconfirmed-at-deadline': ['到期仍未入块', 'Still unconfirmed'],
  'mined-after-deadline': ['晚了两个区块', 'Two blocks late'],
};
export function stepName(story: ScenarioId, step: string, lang: Language) {
  if (story === 'payment-request' && step === 'draft') return title(['发起收款请求', 'Create a request'], lang);
  return title(stepNames[step] ?? [step, step], lang);
}
