import type { OutPoint, PayClient } from '../pay';
import { ScriptError, type ScenarioPlayer } from './player';
import { outPointKey, type OrderRecord } from './scenario';

/**
 * The sample implementation behind the interface in src/pay.
 *
 * Reads return what the current step of the script says. Actions move the
 * script to the step the action leads to. Nothing is computed, signed or sent.
 */
export function createSampleClient(player: ScenarioPlayer): PayClient {
  const find = (outPoint: OutPoint): OrderRecord | undefined => {
    const key = outPointKey(outPoint);
    return player.frame.orders.find((record) => outPointKey(record.order.outPoint) === key);
  };

  const need = (outPoint: OutPoint): OrderRecord => {
    const record = find(outPoint);
    if (!record) {
      throw new ScriptError(`the script has no order at ${outPointKey(outPoint)} at this step`);
    }
    return record;
  };

  // Each call hands out a copy, so the page cannot change the script by accident.
  const copy = <T>(value: T): T => structuredClone(value);

  return {
    async getChainStatus() {
      return copy(player.frame.chain);
    },

    async checkOrderDraft() {
      const report = player.frame.draftChecks;
      if (!report) {
        throw new ScriptError('the script has no draft to check at this step');
      }
      return copy(report);
    },

    async lockOrder() {
      player.perform('lockOrder');
      return copy(player.scenario.openedOn);
    },

    async getOrder(outPoint) {
      const record = find(outPoint);
      return record ? copy(record.order) : null;
    },

    async getReclaimConditions(outPoint) {
      return copy(need(outPoint).reclaim);
    },

    async runPrePaymentChecks(outPoint) {
      const report = need(outPoint).prePayment;
      if (!report) {
        throw new ScriptError('the script has no pre-payment checks at this step');
      }
      return copy(report);
    },

    async getPaymentInstruction(outPoint) {
      return copy(need(outPoint).instruction);
    },

    async pay(outPoint, options) {
      if (!options.reclaimConditionsConfirmed) {
        throw new ScriptError('the buyer has not confirmed the reclaim conditions');
      }
      need(outPoint);
      player.perform('pay');
      const payment = need(outPoint).payment;
      if (!payment) {
        throw new ScriptError('the script records no payment after paying');
      }
      return { txid: payment.txid };
    },

    async getPaymentStatus(outPoint) {
      return copy(need(outPoint).payment);
    },

    async deliver(outPoint) {
      need(outPoint);
      player.perform('deliver');
      return { txHash: consumingTx(need(outPoint)) };
    },

    async reclaim(outPoint, path) {
      const conditions = need(outPoint).reclaim;
      if (!conditions?.[path].met) {
        throw new ScriptError(`the script does not show the "${path}" condition as met at this step`);
      }
      player.perform('reclaim');
      return { txHash: consumingTx(need(outPoint)) };
    },

    async findReceipt(outPoint) {
      const record = find(outPoint);
      return record ? copy(record.receipt) : { result: 'notFound' };
    },

    subscribe(listener) {
      return player.subscribe(listener);
    },
  };
}

function consumingTx(record: OrderRecord): string {
  const consumedBy = record.order.consumedBy;
  if (!consumedBy) {
    throw new ScriptError('the script does not show the order cell as consumed after this action');
  }
  return consumedBy.txHash;
}
