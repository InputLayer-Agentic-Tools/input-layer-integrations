import { createHmac } from 'crypto';
import { describe, expect, it, vi } from 'vitest';

import { InputLayerTrigger } from '../nodes/InputLayerTrigger/InputLayerTrigger.node';
import { isSignatureValid } from '../nodes/InputLayerTrigger/signature';
import { fakeContext } from './helpers';

const node = new InputLayerTrigger();
const hooks = node.webhookMethods.default;
const path = '/v1/webhook_subscriptions';
const secret = 'whsec';
const body = JSON.stringify({
	event: 'interview_request.completed',
	data: { interview_request_id: 9 },
});
const sign = (timestamp: string, key = secret) =>
	`sha256=${createHmac('sha256', key).update(`${timestamp}.${body}`).digest('hex')}`;

describe('subscription', () => {
	it('subscribes when the workflow is turned on, and keeps the secret', async () => {
		const { context, calls, staticData } = fakeContext({
			params: { events: ['interview_request.completed'], model: '7' },
			extra: { getNodeWebhookUrl: () => 'https://n8n.test/webhook/1' },
			responses: { [`POST ${path}`]: () => ({ id: 5, secret, events: [] }) },
		});
		await hooks.create.call(context);

		expect(calls[0].body).toEqual({
			target_url: 'https://n8n.test/webhook/1',
			events: ['interview_request.completed'],
			source: 'n8n',
			model_id: 7,
		});
		expect(staticData.subscription).toEqual({ id: 5, secret });
	});

	it('ends it when the workflow is turned off', async () => {
		const { context, calls, staticData } = fakeContext({
			staticData: { subscription: { id: 5, secret } },
			responses: { [`DELETE ${path}/5`]: () => '' },
		});
		await hooks.delete.call(context);

		expect(calls).toHaveLength(1);
		expect(staticData).toEqual({});
	});

	const failing = (status: number) =>
		fakeContext({
			staticData: { subscription: { id: 5, secret } },
			responses: {
				[`GET ${path}/5`]: () => {
					throw Object.assign(new Error('failed'), { response: { status, data: {} } });
				},
			},
		}).context;

	it('subscribes again when the server no longer has it', async () => {
		expect(await hooks.checkExists.call(failing(404))).toBe(false);
	});

	it('does not take a failure of the server for a missing subscription', async () => {
		await expect(hooks.checkExists.call(failing(500))).rejects.toThrow();
	});
});

describe('event', () => {
	const receive = (signature: (timestamp: string) => string) => {
		const timestamp = String(Math.floor(Date.now() / 1000));
		const json = vi.fn();
		const status = vi.fn(() => ({ json }));
		const fake = fakeContext({
			staticData: { subscription: { id: 5, secret } },
			extra: {
				getHeaderData: () => ({
					'x-inputlayer-timestamp': timestamp,
					'x-inputlayer-signature': signature(timestamp),
				}),
				getRequestObject: () => ({ rawBody: Buffer.from(body) }),
				getResponseObject: () => ({ status }),
				getBodyData: () => JSON.parse(body),
			},
			responses: { 'GET /v1/interview_requests/9': () => ({ id: 9, status: 'completed' }) },
		});
		return { ...fake, status };
	};

	it('starts the workflow with the answers', async () => {
		const { context } = receive((timestamp) => sign(timestamp));

		expect((await node.webhook.call(context)).workflowData?.[0][0].json).toEqual({
			event: 'interview_request.completed',
			id: 9,
			status: 'completed',
		});
	});

	it('refuses the event that Input Layer did not sign', async () => {
		const { context, calls, status } = receive((timestamp) => sign(timestamp, 'other'));

		expect(await node.webhook.call(context)).toEqual({ noWebhookResponse: true });
		expect(status).toHaveBeenCalledWith(401);
		expect(calls).toEqual([]);
	});

	it('refuses an old copy, and a request without signature', () => {
		const old = String(Math.floor(Date.now() / 1000) - 600);

		expect(isSignatureValid({ secret, timestamp: old, signature: sign(old), body })).toBe(false);
		expect(isSignatureValid({ secret, timestamp: 'undefined', signature: 'undefined', body })).toBe(
			false,
		);
	});
});
