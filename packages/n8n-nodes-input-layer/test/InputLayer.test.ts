import { NodeApiError } from 'n8n-workflow';
import { describe, expect, it } from 'vitest';

import { searchModels } from '../nodes/InputLayer/GenericFunctions';
import { InputLayer } from '../nodes/InputLayer/InputLayer.node';
import { initialValueFields, initialValuesFor } from '../nodes/InputLayer/initialValues';
import { fakeContext } from './helpers';

const node = new InputLayer();
const model = {
	model_id: 7,
	title: 'Onboarding',
	interviews: [
		{
			name: 'Client',
			questions: [
				{ label: 'city', type: 'ST', question: '<p>Which city?</p>' },
				{ label: 'start', type: 'DATE', question: 'When?' },
				{ label: 'plan', type: 'MUL', question: 'Plan', options: ['A', 'B'] },
				{ label: 'phones', type: 'ST', question: 'Phones', allowLooping: true },
				{ label: 'contract', type: 'FILE', question: 'Contract' },
			],
		},
	],
};
const createParams = {
	operation: 'create',
	model: '7',
	'respondents.respondent': [{ name: 'Nathan', email: '' }],
	expiresAfter: 36,
	expiryUnit: 'hours',
};

describe('Create Interview', () => {
	it('sends the respondent and the deadline in the chosen unit', async () => {
		const { context, calls } = fakeContext({
			params: { ...createParams, additionalFields: { client_reference: 'order-1', title: '' } },
			responses: { 'POST /v1/interview_requests': () => ({ id: 3, interview_url: 'https://x' }) },
		});
		const [[item]] = await node.execute.call(context);

		expect(calls[0].body).toEqual({
			model_id: 7,
			expires_in_hours: 36,
			respondent: { name: 'Nathan' },
			client_reference: 'order-1',
		});
		expect(item).toEqual({ json: { id: 3, interview_url: 'https://x' }, pairedItem: { item: 0 } });
	});

	it('sends one part of the model to each person', async () => {
		const { context, calls } = fakeContext({
			params: {
				...createParams,
				'respondents.respondent': [
					{ name: 'Ana', email: 'ana@example.com' },
					{ name: 'Bo', email: '' },
				],
			},
			responses: { 'POST /v1/interview_requests': () => ({ id: 3 }) },
		});
		await node.execute.call(context);

		expect(calls[0].body?.interviews).toEqual([
			{ respondent: { name: 'Ana', email: 'ana@example.com' } },
			{ respondent: { name: 'Bo' } },
		]);
		expect(calls[0].body).not.toHaveProperty('respondent');
	});

	it('converts the initial values to what the API accepts', async () => {
		const { context, calls } = fakeContext({
			params: {
				...createParams,
				'initialValues.value': {
					city: 'Oslo',
					start: '2027-01-05T00:00:00.000Z',
					phones: '1',
					plan: null,
				},
			},
			responses: {
				'GET /v1/models/7': () => model,
				'POST /v1/interview_requests': () => ({ id: 3 }),
			},
		});
		await node.execute.call(context);

		expect(calls[1].body?.initial_values).toEqual({
			city: 'Oslo',
			start: '2027-01-05',
			phones: ['1'],
		});
	});

	it('shows each problem and its fix', async () => {
		const problems = [{ path: 'model_id', issue: 'Not found.', fix: 'Choose another model.' }];
		const { context } = fakeContext({
			params: createParams,
			responses: {
				'POST /v1/interview_requests': () => {
					throw Object.assign(new Error('Request failed'), {
						response: { status: 422, data: { message: 'Invalid', problems } },
					});
				},
			},
		});
		const error = await node.execute.call(context).catch((e: unknown) => e);

		expect(error).toBeInstanceOf(NodeApiError);
		expect(error).toMatchObject({
			message: 'model_id: Not found.',
			description: 'Choose another model.',
			httpCode: '422',
		});
	});

	it('explains an error that n8n has already wrapped', async () => {
		const { context } = fakeContext({
			params: createParams,
			responses: {
				'POST /v1/interview_requests': () => {
					throw new NodeApiError(
						{ name: 'x' } as never,
						{
							message: 'Request failed with status code 403',
							response: { status: 403, data: { message: 'The plan reached its limit' } },
						} as never,
					);
				},
			},
		});
		await expect(node.execute.call(context)).rejects.toMatchObject({
			message: 'The plan reached its limit',
		});
	});

	it('goes on to the next item when the user asks for it', async () => {
		const { context } = fakeContext({
			params: {
				...createParams,
				'respondents.respondent': (i: number) => (i ? [{ name: 'Bo', email: '' }] : []),
			},
			items: [{ json: {} }, { json: {} }],
			continueOnFail: true,
			responses: { 'POST /v1/interview_requests': () => ({ id: 4 }) },
		});
		const [items] = await node.execute.call(context);

		expect(items.map(({ json }) => json)).toEqual([
			{ error: 'Add at least one respondent' },
			{ id: 4 },
		]);
	});
});

describe('Create Interview with questions of the step', () => {
	const questions = [{ type: 'YN', label: 'approved', question: 'Do you approve?' }];
	const params = {
		...createParams,
		model: '',
		source: 'questions',
		title: 'Approval',
		language: 'pt-BR',
	};
	const responses = { 'POST /v1/interview_requests': () => ({ id: 5 }) };

	it.each([
		['typed as text', JSON.stringify(questions), { questions }],
		['from an expression', questions, { questions }],
		['in blocks', [{ name: 'Decision', questions }], { blocks: [{ name: 'Decision', questions }] }],
	])('sends the questions %s', async (_case, value, content) => {
		const { context, calls } = fakeContext({ params: { ...params, questions: value }, responses });
		await node.execute.call(context);

		expect(calls).toHaveLength(1);
		expect(calls[0].body).toEqual({
			title: 'Approval',
			language: 'pt-BR',
			...content,
			expires_in_hours: 36,
			respondent: { name: 'Nathan' },
		});
	});

	it.each([
		['[{', 'Questions is not valid JSON'],
		['{}', 'Questions must be a list with at least one'],
		['[]', 'Questions must be a list with at least one'],
	])('refuses %s before it calls the API', async (value, message) => {
		const { context, calls } = fakeContext({ params: { ...params, questions: value }, responses });

		await expect(node.execute.call(context)).rejects.toMatchObject({ message });
		expect(calls).toHaveLength(0);
	});

	it('tells an AI agent what to correct, because n8n would hide the error from it', async () => {
		const problems = [
			{ path: 'questions[0].type', issue: 'Invalid type: XX.', fix: 'Use ST or YN.' },
		];
		const { context } = fakeContext({
			type: 'inputLayerTool',
			params: { ...params, questions },
			responses: {
				'POST /v1/interview_requests': () => {
					throw Object.assign(new Error('Request failed'), {
						response: { status: 422, data: { message: 'Invalid', problems } },
					});
				},
			},
		});
		const [[item]] = await node.execute.call(context);

		expect(item.json).toEqual({
			error: 'questions[0].type: Invalid type: XX.',
			fix: 'Use ST or YN.',
		});
	});

	it('refuses more than one respondent', async () => {
		const people = [
			{ name: 'Ana', email: '' },
			{ name: 'Bo', email: '' },
		];
		const { context, calls } = fakeContext({
			params: { ...params, questions, 'respondents.respondent': people },
			responses,
		});

		await expect(node.execute.call(context)).rejects.toMatchObject({
			message: 'Questions of this step go to one respondent at a time',
		});
		expect(calls).toHaveLength(0);
	});
});

describe('Get Interview', () => {
	it.each([
		['manual', { preview: 'true' }],
		['trigger', undefined],
	])('in %s mode sends %o', async (mode, qs) => {
		const { context, calls } = fakeContext({
			mode,
			params: { operation: 'get', interviewId: 9 },
			responses: { 'GET /v1/interview_requests/9': () => ({ id: 9 }) },
		});
		await node.execute.call(context);

		expect(calls[0].qs).toEqual(qs);
	});
});

describe('Cancel Interview', () => {
	const params = { operation: 'cancel', interviewId: ' 9 ' };

	it('cancels it', async () => {
		const canceled = { id: 9, status: 'canceled' };
		const { context } = fakeContext({
			params,
			responses: { 'POST /v1/interview_requests/9/cancel': () => canceled },
		});

		expect(await node.execute.call(context)).toEqual([
			[{ json: canceled, pairedItem: { item: 0 } }],
		]);
	});

	it('explains why it cannot be canceled', async () => {
		const { context } = fakeContext({
			params,
			responses: {
				'POST /v1/interview_requests/9/cancel': () => {
					throw Object.assign(new Error('Request failed'), {
						response: { status: 409, data: { reason: 'completed', message: 'Everyone finished' } },
					});
				},
			},
		});

		await expect(node.execute.call(context)).rejects.toMatchObject({
			message: 'Everyone finished',
		});
	});
});

describe('Find Interviews', () => {
	const pages = {
		'GET /v1/interview_requests': ({ qs }: { qs?: { page?: number } }) =>
			qs?.page === 1
				? { interview_requests: [{ id: 3 }, { id: 2 }], next_page: 2 }
				: { interview_requests: [{ id: 1 }] },
	};
	const find = async (params: object) => {
		const fake = fakeContext({
			params: { operation: 'find', ...params },
			responses: pages as never,
		});
		const [items] = await node.execute.call(fake.context);
		return { ids: items.map(({ json }) => json.id), calls: fake.calls };
	};

	it('reads only the pages that the limit needs, with the filters', async () => {
		const { ids, calls } = await find({ limit: 1, status: 'canceled', modelFilter: '7' });

		expect(ids).toEqual([3]);
		expect(calls.map(({ qs }) => qs)).toEqual([{ page: 1, status: 'canceled', model_id: '7' }]);
	});

	it('returns every page', async () => {
		const { ids, calls } = await find({ returnAll: true });

		expect(ids).toEqual([3, 2, 1]);
		expect(calls.map(({ qs }) => qs)).toEqual([{ page: 1 }, { page: 2 }]);
	});
});

describe('Wait for Interview', () => {
	const params = { operation: 'sendAndWait', interviewId: '9' };
	const expiresAt = new Date(Date.now() + 86_400_000).toISOString();

	it('registers its address and pauses until after the deadline', async () => {
		const { context, calls, putExecutionToWait } = fakeContext({
			params,
			responses: {
				'GET /v1/interview_requests/9': () => ({ id: 9, status: 'pending', expires_at: expiresAt }),
				'POST /v1/interview_requests/9/callback': () => ({ id: 9 }),
			},
		});
		await node.execute.call(context);

		expect(calls[1].body).toEqual({
			callback_url: 'https://n8n.test/webhook-waiting/1/node-1?signature=abc',
			source: 'n8n',
		});
		expect(putExecutionToWait.mock.calls[0][0].getTime()).toBeGreaterThan(Date.parse(expiresAt));
	});

	it('does not pause when the interview has finished', async () => {
		const interview = { id: 9, status: 'completed', answers_by_label: {} };
		const { context, putExecutionToWait } = fakeContext({
			params,
			responses: { 'GET /v1/interview_requests/9': () => interview },
		});

		expect(await node.execute.call(context)).toEqual([
			[{ json: interview, pairedItem: { item: 0 } }],
		]);
		expect(putExecutionToWait).not.toHaveBeenCalled();
	});

	it('refuses more than one item', async () => {
		const { context, calls } = fakeContext({ params, items: [{ json: {} }, { json: {} }] });

		await expect(node.execute.call(context)).rejects.toThrow('one interview at a time');
		expect(calls).toEqual([]);
	});

	const notice = (id: number) => ({ getBodyData: () => ({ data: { interview_request_id: id } }) });

	it.each(['completed', 'expired', 'canceled'])('continues when it is %s', async (status) => {
		const interview = { id: 9, status };
		const { context } = fakeContext({
			params,
			extra: notice(9),
			responses: { 'GET /v1/interview_requests/9': () => interview },
		});

		expect((await node.webhook.call(context)).workflowData?.[0][0].json).toEqual(interview);
	});

	it('goes on waiting after a notice of another interview', async () => {
		const { context, calls } = fakeContext({ params, extra: notice(8) });

		expect(await node.webhook.call(context)).toEqual({ webhookResponse: { ignored: true } });
		expect(calls).toEqual([]);
	});

	it('goes on waiting when the interview has not finished', async () => {
		const { context } = fakeContext({
			params,
			extra: notice(9),
			responses: { 'GET /v1/interview_requests/9': () => ({ id: 9, status: 'in_progress' }) },
		});

		expect(await node.webhook.call(context)).toEqual({ webhookResponse: { ignored: true } });
	});
});

describe('fields of the model', () => {
	it('lists the questions that can be filled in', () => {
		expect(
			initialValueFields(model).map(({ id, displayName, type }) => [id, displayName, type]),
		).toEqual([
			['city', 'Which city?', 'string'],
			['start', 'When?', 'dateTime'],
			['plan', 'Plan', 'options'],
			['phones', 'Phones', 'string'],
		]);
	});

	it('keeps false and zero', () => {
		expect(initialValuesFor(model, { a: false, b: 0, c: '' })).toEqual({ a: false, b: 0 });
	});

	it('lists only the models that can be used, with the next page', async () => {
		const entry = { interviews_count: 1, available: true };
		const { context, calls } = fakeContext({
			responses: {
				'GET /v1/models': () => ({
					models: [
						{ ...entry, model_id: 1, title: 'Client intake' },
						{ ...entry, model_id: 2, title: 'Client pair', interviews_count: 2 },
						{ ...entry, model_id: 3, title: 'Client old', available: false },
						{ ...entry, model_id: 4, title: 'Other' },
					],
					next_page: 3,
				}),
			},
		});

		expect(await searchModels.call(context, 'client', '2')).toEqual({
			results: [
				{ name: 'Client intake', value: '1' },
				{ name: 'Client pair (2 respondents)', value: '2' },
			],
			paginationToken: '3',
		});
		expect(calls[0].qs).toEqual({ page: '2' });
	});
});
