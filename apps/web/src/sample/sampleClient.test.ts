import { describe, expect, it, vi } from 'vitest';
import { sampleOutPoint } from './fixtures';
import { ScenarioPlayer, ScriptError } from './player';
import { createSampleClient } from './sampleClient';
import { directPayment } from './scenarios/directPayment';
import { paymentRequest } from './scenarios/paymentRequest';
import { sellerReclaims } from './scenarios/sellerReclaims';

function open(scenario = directPayment) {
  const player = new ScenarioPlayer(scenario);
  return { player, client: createSampleClient(player), outPoint: scenario.openedOn, draft: scenario.draft };
}

describe('sample client', () => {
  it('knows no order before it is locked, and has the draft checks instead', async () => {
    const { client, outPoint, draft } = open();
    expect(await client.getOrder(outPoint)).toBeNull();
    expect((await client.checkOrderDraft(draft)).canLock).toBe(true);
  });

  it('locking the order moves the script on and returns the order the page is opened on', async () => {
    const { client, player, outPoint, draft } = open();
    expect(await client.lockOrder(draft)).toEqual(outPoint);
    expect(player.step.id).toBe('confirming');
    expect((await client.getOrder(outPoint))?.state).toBe('live');
  });

  it('refuses to pay until the reclaim conditions are confirmed (检-10)', async () => {
    const { client, player, outPoint } = open();
    player.goTo(2);
    await expect(client.pay(outPoint, { reclaimConditionsConfirmed: false })).rejects.toThrow(ScriptError);
    expect(player.step.id).toBe('checks-pass');

    const { txid } = await client.pay(outPoint, { reclaimConditionsConfirmed: true });
    expect(player.step.id).toBe('waiting-for-proof');
    expect((await client.getPaymentStatus(outPoint))?.txid).toBe(txid);
  });

  it('refuses an action the current step does not offer', async () => {
    const { client, player, outPoint } = open();
    player.goTo(3); // waiting for the proof: nothing to deliver yet
    await expect(client.deliver(outPoint)).rejects.toThrow(ScriptError);
    expect(player.step.id).toBe('waiting-for-proof');
  });

  it('delivers and reports the transaction that consumed the order cell', async () => {
    const { client, player, outPoint } = open();
    player.goTo(4);
    const { txHash } = await client.deliver(outPoint);
    const order = await client.getOrder(outPoint);
    expect(order?.state).toBe('delivered');
    expect(order?.consumedBy).toEqual({ txHash, witness: 'PayProof' });
    expect(await client.getReclaimConditions(outPoint)).toBeNull();
  });

  it('reclaims only through a condition the script shows as met', async () => {
    const { client, player, outPoint } = open(sellerReclaims);
    player.goTo(3); // the wait is over; the other two conditions are not met
    await expect(client.reclaim(outPoint, 'stall')).rejects.toThrow(ScriptError);
    await expect(client.reclaim(outPoint, 'fallback')).rejects.toThrow(ScriptError);
    expect(player.step.id).toBe('wait-over');

    const { txHash } = await client.reclaim(outPoint, 'wait');
    expect((await client.getOrder(outPoint))?.consumedBy).toEqual({ txHash, witness: 'Reclaim' });
  });

  it('hands out copies, so a caller cannot change the script', async () => {
    const { client, player, outPoint } = open();
    player.goTo(2);
    const first = await client.getOrder(outPoint);
    if (!first) {
      throw new Error('expected an order');
    }
    first.terms.amountSats = 1;
    first.state = 'reclaimed';
    const second = await client.getOrder(outPoint);
    expect(second?.terms.amountSats).toBe(200_000);
    expect(second?.state).toBe('live');
  });

  it('finds a receipt only for a cell consumed with the proof', async () => {
    const { client, player, outPoint } = open(paymentRequest);
    expect(await client.findReceipt(outPoint)).toEqual({ result: 'notFound' });

    player.goTo(1);
    expect(await client.findReceipt(outPoint)).toEqual({ result: 'live' });

    player.goTo(3);
    expect((await client.findReceipt(outPoint)).result).toBe('receipt');

    const reclaimed = player.scenario.steps[4]?.openedOn;
    if (!reclaimed) {
      throw new Error('expected the last step to open another request');
    }
    expect((await client.findReceipt(reclaimed)).result).toBe('reclaimed');
    expect(await client.findReceipt(sampleOutPoint('nobody-knows-this'))).toEqual({ result: 'notFound' });
  });

  it('notifies subscribers when the script moves, until they unsubscribe', () => {
    const { client, player } = open();
    const listener = vi.fn();
    const stop = client.subscribe(listener);
    player.next();
    expect(listener).toHaveBeenCalledTimes(1);
    stop();
    player.next();
    expect(listener).toHaveBeenCalledTimes(1);
  });
});
