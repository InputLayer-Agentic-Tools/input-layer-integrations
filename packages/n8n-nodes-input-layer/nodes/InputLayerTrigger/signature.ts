import { createHmac, timingSafeEqual } from 'crypto';

const TOLERANCE_SECONDS = 5 * 60;

/** Each attempt of the delivery is signed again, so an old timestamp is a copy of an earlier request. */
export function isSignatureValid({
	secret,
	timestamp,
	signature,
	body,
	now = Date.now(),
}: {
	secret: string;
	timestamp: string;
	signature: string;
	body: Buffer | string;
	now?: number;
}): boolean {
	if (!(Math.abs(now / 1000 - Number(timestamp)) <= TOLERANCE_SECONDS)) return false;

	const digest = createHmac('sha256', secret).update(`${timestamp}.`).update(body).digest('hex');
	const expected = Buffer.from(`sha256=${digest}`);
	const received = Buffer.from(signature);
	return expected.length === received.length && timingSafeEqual(expected, received);
}
