import { createHmac } from 'node:crypto';

import zapier from 'zapier-platform-core';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

import { FakeApi } from './helpers.js';

const api = new FakeApi();
await api.start();
const { default: App } = await import('../index.js');
const appTester = zapier.createAppTester(App);
const app = App as any;
const run = (perform: any, bundle: Record<string, unknown> = {}): Promise<any> =>
	appTester(perform, { authData: { api_key: 'idx_test' }, ...bundle } as never);

const question = { label: 'city', type: 'ST', question: '<p>Which city?</p>' };
const model = {
	model_id: 7,
	title: 'Onboarding',
	interviews: [
		{
			name: 'Client',
			questions: [
				question,
				{ label: 'start', type: 'DATE', question: 'When?' },
				{
					label: 'plans',
					type: 'MUL',
					question: 'Plans',
					options: ['A', 'B'],
					allowMultipleItems: true,
				},
				{ label: 'vip', type: 'YN', question: 'VIP?' },
				{ label: 'contract', type: 'FILE', question: 'Contract' },
			],
		},
	],
};
const pair = { ...model, interviews: [model.interviews[0], { name: 'Partner', questions: [] }] };
const finished = {
	id: 9,
	model_id: 7,
	status: 'completed',
	answers_by_label: { city: { text: 'Oslo' } },
};

afterAll(() => api.stop());
beforeEach(() => api.reset());

describe('connection', () => {
	it('sends the key and identifies the workspace', async () => {
		api.reset({ 'GET /me': { body: { agent: { name: 'Zapier' }, workspace: { name: 'Acme' } } } });

		expect(await run(app.authentication.test)).toMatchObject({ workspace: { name: 'Acme' } });
		expect(api.calls[0]?.authorization).toBe('Bearer idx_test');
	});

	it('asks for another key when this one is refused', async () => {
		api.reset({ 'GET /me': { status: 401 } });

		await expect(run(app.authentication.test)).rejects.toThrow('did not accept the API key');
	});

	it('lists only the models that can be used', async () => {
		const entry = { title: 'Intake', available: true };
		api.reset({
			'GET /models': {
				body: {
					models: [
						{ ...entry, model_id: 1 },
						{ ...entry, model_id: 2, available: false },
					],
				},
			},
		});

		expect(await run(app.triggers.models.operation.perform, { meta: { page: 1 } })).toEqual([
			{ id: '1', title: 'Intake' },
		]);
		expect(api.calls[0]?.query).toEqual({ page: '2' });
	});
});

describe('Create Interview', () => {
	const { perform, inputFields } = app.creates.create_interview.operation;
	const fieldsOf = inputFields.find((field: unknown) => typeof field === 'function');
	const inputData = {
		model_id: 7,
		expires_after: 2,
		expiry_unit: 'days',
		respondent_1_name: 'Nathan',
	};

	it('shows the people and the questions of the model', async () => {
		api.reset({ 'GET /models/7': { body: model } });
		const fields = await run(fieldsOf, { inputData: { model_id: 7 } });

		expect(fields.map(({ key }: { key: string }) => key)).toEqual([
			'respondent_1_name',
			'respondent_1_email',
			'value_city',
			'value_start',
			'value_plans',
			'value_vip',
		]);
		expect(fields[2].label).toBe('Initial Value: Which city?');
		expect(fields[4]).toMatchObject({ choices: ['A', 'B'], list: true });
	});

	it('shows no fields before the model is chosen', async () => {
		expect(await run(fieldsOf, { inputData: {} })).toEqual([]);
		expect(api.calls).toEqual([]);
	});

	it('creates the interview with the initial values that the API accepts', async () => {
		api.reset({
			'GET /models/7': { body: model },
			'POST /interview_requests': { status: 201, body: { id: 3, interview_url: 'https://x' } },
		});
		const created = await run(perform, {
			inputData: {
				...inputData,
				value_start: '2027-01-05T00:00:00+01:00',
				value_plans: ['A'],
				value_vip: false,
				client_reference: 12,
			},
		});

		expect(created).toEqual({ id: 3, interview_url: 'https://x' });
		expect(api.calls[1]?.body).toEqual({
			model_id: 7,
			expires_in_hours: 48,
			respondent: { name: 'Nathan' },
			client_reference: '12',
			initial_values: { start: '2027-01-05', plans: ['A'], vip: false },
		});
	});

	it('gives each person a link in a field of its own', async () => {
		const interviews = [{ interview_url: 'https://a' }, { interview_url: 'https://b' }];
		api.reset({
			'GET /models/7': { body: pair },
			'POST /interview_requests': { status: 201, body: { id: 3, interviews } },
		});
		const created = await run(perform, {
			inputData: { ...inputData, respondent_2_name: 'Bo', respondent_2_email: 'bo@example.com' },
		});

		expect(created).toEqual({ id: 3, respondent_1: interviews[0], respondent_2: interviews[1] });
		expect(api.calls[1]?.body?.interviews).toEqual([
			{ respondent: { name: 'Nathan' } },
			{ respondent: { name: 'Bo', email: 'bo@example.com' } },
		]);
	});

	it.each([
		[30, 'days'],
		[0, 'hours'],
		[697, 'hours'],
	])('refuses a deadline of %s %s', async (expires_after, expiry_unit) => {
		await expect(
			run(perform, { inputData: { ...inputData, expires_after, expiry_unit } }),
		).rejects.toThrow('from 1 hour to 29 days');
		expect(api.calls).toEqual([]);
	});

	it('shows each problem and its fix', async () => {
		const problems = [{ path: 'title', issue: 'Too long.', fix: 'Shorten it.' }];
		api.reset({
			'GET /models/7': { body: model },
			'POST /interview_requests': { status: 422, body: { message: 'Invalid', problems } },
		});

		await expect(run(perform, { inputData })).rejects.toThrow('title: Too long. Shorten it.');
	});

	it('lets Zapier try again later when there are too many requests', async () => {
		api.reset({
			'GET /models/7': {
				status: 429,
				headers: { 'retry-after': '30' },
				body: { message: 'Slow down' },
			},
		});

		await expect(run(perform, { inputData })).rejects.toMatchObject({ name: 'ThrottledError' });
	});
});

describe('Wait for Interview', () => {
	const { perform, performResume } = app.creates.wait_for_interview.operation;
	const inputData = { interview_id: 9 };
	const pending = { id: 9, model_id: 7, status: 'pending' };

	it('registers its address and waits', async () => {
		api.reset({
			'GET /interview_requests/9': { body: pending },
			'POST /interview_requests/9/callback': { status: 201 },
		});
		await run(perform, { inputData });

		expect(api.calls[1]?.body).toEqual({
			callback_url: expect.stringMatching(/^https:/),
			source: 'zapier',
		});
	});

	it.each(['completed', 'expired', 'canceled'])('does not wait when it is %s', async (status) => {
		api.reset({ 'GET /interview_requests/9': { body: { ...finished, status } } });

		expect(await run(perform, { inputData })).toEqual({ ...finished, status });
		expect(api.routes()).toEqual(['GET /interview_requests/9']);
	});

	it('returns made up answers in a test, without waiting nor collecting', async () => {
		api.reset({
			'GET /interview_requests/9': { body: pending },
			'GET /models/7/sample': { body: { ...finished, id: 0, sample: true } },
		});

		expect(await run(perform, { inputData, meta: { isLoadingSample: true } })).toEqual({
			...finished,
			sample: true,
		});
		expect(api.calls[0]?.query).toEqual({ preview: 'true' });
		expect(api.routes()).not.toContain('POST /interview_requests/9/callback');
	});

	it('continues with the answers', async () => {
		api.reset({ 'GET /interview_requests/9': { body: finished } });

		expect(
			await run(performResume, { inputData, outputData: pending, cleanedRequest: {} }),
		).toEqual(finished);
	});
});

describe('Get Interview', () => {
	const { perform } = app.searches.get_interview.operation;

	it('finds the interview', async () => {
		api.reset({ 'GET /interview_requests/9': { body: finished } });

		expect(await run(perform, { inputData: { interview_id: 9 } })).toEqual([finished]);
	});

	it('finds nothing for an unknown ID', async () => {
		api.reset({ 'GET /interview_requests/9': { status: 404 } });

		expect(await run(perform, { inputData: { interview_id: 9 } })).toEqual([]);
	});

	it('does not take a failure for an unknown ID', async () => {
		api.reset({ 'GET /interview_requests/9': { status: 503, body: { message: 'Try later' } } });

		await expect(run(perform, { inputData: { interview_id: 9 } })).rejects.toThrow('Try later');
	});
});

describe('Cancel Interview', () => {
	const { perform } = app.creates.cancel_interview.operation;

	it('cancels it', async () => {
		const canceled = { id: 9, status: 'canceled' };
		api.reset({ 'POST /interview_requests/9/cancel': { body: canceled } });

		expect(await run(perform, { inputData: { interview_id: 9 } })).toEqual(canceled);
	});

	it('explains why it cannot be canceled', async () => {
		api.reset({
			'POST /interview_requests/9/cancel': { status: 409, body: { message: 'Everyone finished' } },
		});

		await expect(run(perform, { inputData: { interview_id: 9 } })).rejects.toThrow(
			'Everyone finished',
		);
	});
});

describe('Find Interviews', () => {
	it('finds the ones of the status and the model', async () => {
		api.reset({ 'GET /interview_requests': { body: { interview_requests: [{ id: 9 }] } } });
		const { perform } = app.searches.find_interviews.operation;

		expect(await run(perform, { inputData: { status: 'canceled', model_id: 7 } })).toEqual([
			{ id: 9 },
		]);
		expect(api.calls[0]?.query).toEqual({ status: 'canceled', model_id: '7' });
	});
});

describe('triggers', () => {
	const { performSubscribe, performUnsubscribe, perform, performList } =
		app.triggers.interview_completed.operation;
	const content = JSON.stringify({
		event: 'interview_request.completed',
		data: { interview_request_id: 9 },
	});
	const receive = (key: string) => ({
		inputData: {},
		subscribeData: { id: 5, secret: 'whsec' },
		cleanedRequest: JSON.parse(content),
		rawRequest: {
			content,
			headers: {
				'Http-X-Inputlayer-Timestamp': '1700000000',
				'Http-X-Inputlayer-Signature': `sha256=${createHmac('sha256', key).update(`1700000000.${content}`).digest('hex')}`,
			},
		},
	});

	it('subscribes and unsubscribes', async () => {
		api.reset({
			'POST /webhook_subscriptions': { status: 201, body: { id: 5, secret: 'whsec' } },
			'DELETE /webhook_subscriptions/5': { status: 204 },
		});
		const subscribeData = await run(performSubscribe, {
			targetUrl: 'https://hooks.zapier.com/1',
			inputData: { model_id: 7 },
		});
		await run(performUnsubscribe, { subscribeData });

		expect(api.calls[0]?.body).toEqual({
			target_url: 'https://hooks.zapier.com/1',
			events: ['interview_request.completed'],
			source: 'zapier',
			model_id: 7,
		});
		expect(api.routes()[1]).toBe('DELETE /webhook_subscriptions/5');
	});

	it('has one trigger for each way to finish', async () => {
		api.reset({ 'POST /webhook_subscriptions': { status: 201, body: { id: 5 } } });
		for (const status of ['completed', 'expired', 'canceled']) {
			await run(app.triggers[`interview_${status}`].operation.performSubscribe, {
				targetUrl: 'https://hooks.zapier.com/1',
				inputData: {},
			});
		}

		expect(api.calls.map(({ body }) => body?.events)).toEqual([
			['interview_request.completed'],
			['interview_request.expired'],
			['interview_request.canceled'],
		]);
	});

	it('starts the Zap with the answers', async () => {
		api.reset({ 'GET /interview_requests/9': { body: finished } });

		expect(await run(perform, receive('whsec'))).toEqual([finished]);
	});

	it('refuses a notice that Input Layer did not sign', async () => {
		await expect(run(perform, receive('other'))).rejects.toThrow('not signed');
		expect(api.calls).toEqual([]);
	});

	it('shows recent interviews as examples, without collecting them', async () => {
		api.reset({
			'GET /interview_requests': { body: { interview_requests: [{ id: 9 }] } },
			'GET /interview_requests/9': { body: finished },
		});

		expect(await run(performList, { inputData: {} })).toEqual([finished]);
		expect(api.calls.map(({ query }) => query)).toEqual([
			{ status: 'completed' },
			{ preview: 'true' },
		]);
	});

	it('makes up an example when nobody has answered the model', async () => {
		api.reset({
			'GET /interview_requests': { body: { interview_requests: [] } },
			'GET /models/7/sample': { body: { ...finished, id: 0 } },
		});

		expect(await run(performList, { inputData: { model_id: 7 } })).toEqual([
			{ ...finished, id: 0 },
		]);
	});
});
