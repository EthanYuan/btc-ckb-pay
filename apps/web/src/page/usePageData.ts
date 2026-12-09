import { useEffect, useState } from 'react';
import type {
  ChainStatus,
  OrderDraft,
  OrderView,
  OutPoint,
  PayClient,
  PaymentInstruction,
  PaymentStatus,
  PrePaymentReport,
  ReceiptLookup,
  ReclaimConditions,
  SellerCheckReport,
} from '../pay';

/** Everything the page shows, as read through the interface. */
export interface PageData {
  chain: ChainStatus;
  /** `null` while the order has not been locked yet. */
  order: OrderView | null;
  draftChecks: SellerCheckReport | null;
  prePayment: PrePaymentReport | null;
  instruction: PaymentInstruction | null;
  payment: PaymentStatus | null;
  reclaim: ReclaimConditions | null;
  receipt: ReceiptLookup | null;
}

export async function readPage(client: PayClient, outPoint: OutPoint, draft: OrderDraft): Promise<PageData> {
  const [chain, order] = await Promise.all([client.getChainStatus(), client.getOrder(outPoint)]);
  if (order === null) {
    return {
      chain,
      order,
      draftChecks: await client.checkOrderDraft(draft),
      prePayment: null,
      instruction: null,
      payment: null,
      reclaim: null,
      receipt: null,
    };
  }
  const [payment, reclaim, receipt] = await Promise.all([
    client.getPaymentStatus(outPoint),
    client.getReclaimConditions(outPoint),
    client.findReceipt(outPoint),
  ]);
  // The checks before paying are only asked for while there is something left to pay.
  const instruction = await client.getPaymentInstruction(outPoint);
  const prePayment =
    order.state === 'live' && payment === null ? await client.runPrePaymentChecks(outPoint) : null;
  return { chain, order, draftChecks: null, prePayment, instruction, payment, reclaim, receipt };
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/**
 * Reads the page's data through the interface, and reads it again whenever the
 * client says something may have changed.
 */
export function usePageData(
  client: PayClient,
  outPoint: OutPoint,
  draft: OrderDraft,
): { data: PageData | null; error: string | null } {
  const [state, setState] = useState<{ data: PageData | null; error: string | null }>({ data: null, error: null });
  const { txHash, index } = outPoint;

  useEffect(() => {
    let active = true;
    let latest = 0;
    const refresh = () => {
      latest += 1;
      const ticket = latest;
      readPage(client, { txHash, index }, draft).then(
        (data) => {
          if (active && ticket === latest) {
            setState({ data, error: null });
          }
        },
        (error: unknown) => {
          if (active && ticket === latest) {
            setState({ data: null, error: errorMessage(error) });
          }
        },
      );
    };
    refresh();
    const stop = client.subscribe(refresh);
    return () => {
      active = false;
      stop();
    };
  }, [client, txHash, index, draft]);

  return state;
}
