import type { Scenario } from '../scenario';
import { directPayment } from './directPayment';
import { latePayment } from './latePayment';
import { paymentRequest } from './paymentRequest';
import { sellerReclaims } from './sellerReclaims';

/** The scenarios, in the order the page lists them. */
export const scenarios: readonly Scenario[] = [directPayment, paymentRequest, sellerReclaims, latePayment];
