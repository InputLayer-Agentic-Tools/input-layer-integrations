import type {
	IDataObject,
	IExecuteFunctions,
	ILoadOptionsFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
	ResourceMapperFields,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { apiRequest, searchModels, type ModelDetails } from './GenericFunctions';
import { initialValueFields, initialValuesFor } from './initialValues';
import { properties, WAIT_OPERATION } from './properties';

/** The notice of the expiry arrives minutes after the deadline, and is repeated for a while when it fails. */
const WAIT_MARGIN_MS = 2 * 60 * 60 * 1000;
const FINISHED = ['completed', 'expired', 'canceled'];

function interviewPath(id: unknown): string {
	return `/interview_requests/${encodeURIComponent(String(id).trim())}`;
}

/** In a test of the workflow, reading the answers does not count as collecting them. */
async function getInterview(
	context: IExecuteFunctions | IWebhookFunctions,
	id: unknown,
	itemIndex = 0,
): Promise<IDataObject> {
	const qs = context.getMode() === 'manual' ? { preview: 'true' } : undefined;
	return await apiRequest(context, 'GET', interviewPath(id), { qs, itemIndex });
}

/** The field has a text when it is typed, and a list when it comes from an expression or an AI agent. */
function questionsFrom(context: IExecuteFunctions, itemIndex: number): IDataObject {
	let list = context.getNodeParameter('questions', itemIndex) as string | IDataObject[];
	if (typeof list === 'string') {
		try {
			list = JSON.parse(list) as IDataObject[];
		} catch (error) {
			throw new NodeOperationError(context.getNode(), 'Questions is not valid JSON', {
				description: (error as Error).message,
				itemIndex,
			});
		}
	}
	if (!Array.isArray(list) || !list.length) {
		throw new NodeOperationError(context.getNode(), 'Questions must be a list with at least one', {
			description: 'Send [{ "type": "ST", "label": "name", "question": "What is your name?" }].',
			itemIndex,
		});
	}
	return list.every((item) => Array.isArray(item?.questions))
		? { blocks: list }
		: { questions: list };
}

/** What the person is asked: a published model, or questions of this step. */
async function contentOf(context: IExecuteFunctions, itemIndex: number): Promise<IDataObject> {
	if (context.getNodeParameter('source', itemIndex, 'model') === 'questions') {
		return {
			title: context.getNodeParameter('title', itemIndex) as string,
			language: context.getNodeParameter('language', itemIndex) as string,
			...questionsFrom(context, itemIndex),
		};
	}

	const modelId = context.getNodeParameter('model', itemIndex, '', {
		extractValue: true,
	}) as string;
	const values = context.getNodeParameter(
		'initialValues.value',
		itemIndex,
		null,
	) as IDataObject | null;
	const content: IDataObject = { model_id: Number(modelId) };
	if (values && Object.keys(values).length) {
		const model = await apiRequest<ModelDetails>(context, 'GET', `/models/${modelId}`, {
			itemIndex,
		});
		content.initial_values = initialValuesFor(model, values);
	}
	return content;
}

async function createInterview(
	context: IExecuteFunctions,
	itemIndex: number,
): Promise<IDataObject> {
	const people = context.getNodeParameter('respondents.respondent', itemIndex, []) as Array<{
		name: string;
		email: string;
	}>;
	const respondents = people.map(({ name, email }) => ({ name, ...(email ? { email } : {}) }));
	if (!respondents.length) {
		throw new NodeOperationError(context.getNode(), 'Add at least one respondent', { itemIndex });
	}

	const content = await contentOf(context, itemIndex);
	if (respondents.length > 1 && !content.model_id) {
		throw new NodeOperationError(
			context.getNode(),
			'Questions of this step go to one respondent at a time',
			{
				description: 'To ask several people the same questions, use one item for each.',
				itemIndex,
			},
		);
	}

	const unit = context.getNodeParameter('expiryUnit', itemIndex) as string;
	const extra = context.getNodeParameter('additionalFields', itemIndex, {}) as IDataObject;
	const body: IDataObject = {
		...Object.fromEntries(Object.entries(extra).filter(([, value]) => value !== '')),
		...content,
		[`expires_in_${unit}`]: context.getNodeParameter('expiresAfter', itemIndex) as number,
		...(respondents.length > 1
			? { interviews: respondents.map((respondent) => ({ respondent })) }
			: { respondent: respondents[0] }),
	};
	return await apiRequest(context, 'POST', '/interview_requests', { body, itemIndex });
}

async function cancelInterview(
	context: IExecuteFunctions,
	itemIndex: number,
): Promise<IDataObject> {
	const id = context.getNodeParameter('interviewId', itemIndex);
	return await apiRequest(context, 'POST', `${interviewPath(id)}/cancel`, { itemIndex });
}

async function findInterviews(
	context: IExecuteFunctions,
	itemIndex: number,
): Promise<IDataObject[]> {
	const limit = context.getNodeParameter('returnAll', itemIndex, false)
		? Infinity
		: (context.getNodeParameter('limit', itemIndex) as number);
	const status = context.getNodeParameter('status', itemIndex, '') as string;
	const modelId = context.getNodeParameter('modelFilter', itemIndex, '', {
		extractValue: true,
	}) as string;

	const found: IDataObject[] = [];
	let page: number | undefined = 1;
	while (page && found.length < limit) {
		const answer: { interview_requests: IDataObject[]; next_page?: number } = await apiRequest(
			context,
			'GET',
			'/interview_requests',
			{
				qs: { page, ...(status ? { status } : {}), ...(modelId ? { model_id: modelId } : {}) },
				itemIndex,
			},
		);
		found.push(...answer.interview_requests);
		page = answer.next_page;
	}
	return found.slice(0, limit);
}

/** n8n adds Tool to the type of a node that an AI agent uses. An error thrown there reaches the agent as an empty answer. */
function isAgentTool(context: IExecuteFunctions): boolean {
	return context.getNode().type.endsWith('Tool');
}

async function runOperation(
	context: IExecuteFunctions,
	operation: string,
	itemIndex: number,
): Promise<IDataObject[]> {
	switch (operation) {
		case 'create':
			return [await createInterview(context, itemIndex)];
		case 'cancel':
			return [await cancelInterview(context, itemIndex)];
		case 'find':
			return await findInterviews(context, itemIndex);
		default:
			return [
				await getInterview(context, context.getNodeParameter('interviewId', itemIndex), itemIndex),
			];
	}
}

async function waitForInterview(context: IExecuteFunctions): Promise<INodeExecutionData[][]> {
	if (context.getInputData().length > 1) {
		throw new NodeOperationError(context.getNode(), 'This step waits for one interview at a time', {
			description:
				'The whole workflow pauses while it waits. Use Loop Over Items with a batch size of 1, or the Input Layer Trigger in another workflow.',
		});
	}

	const id = context.getNodeParameter('interviewId', 0);
	const interview = await getInterview(context, id);
	if (FINISHED.includes(interview.status as string)) {
		return [[{ json: interview, pairedItem: { item: 0 } }]];
	}

	await apiRequest(context, 'POST', `${interviewPath(id)}/callback`, {
		body: { callback_url: context.getSignedResumeUrl(), source: 'n8n' },
	});
	const deadline = new Date(interview.expires_at as string).getTime();
	await context.putExecutionToWait(new Date(Math.max(deadline, Date.now()) + WAIT_MARGIN_MS));
	return [context.getInputData()];
}

export class InputLayer implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Input Layer',
		name: 'inputLayer',
		icon: {
			light: 'file:../../icons/input-layer.svg',
			dark: 'file:../../icons/input-layer.dark.svg',
		},
		group: ['output'],
		version: [1],
		subtitle:
			'={{ { cancel: "Cancel Interview", create: "Create Interview", find: "Find Interviews", get: "Get Interview", sendAndWait: "Wait for Interview" }[$parameter["operation"]] }}',
		description: 'Send interviews to people and use their answers',
		defaults: { name: 'Input Layer' },
		usableAsTool: true,
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'inputLayerApi', required: true }],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: '={{ $nodeId }}',
				restartWebhook: true,
				isFullPath: true,
			},
		],
		properties,
	};

	methods = {
		listSearch: { searchModels },
		resourceMapping: {
			async getInitialValueFields(this: ILoadOptionsFunctions): Promise<ResourceMapperFields> {
				const modelId = this.getNodeParameter('model', '', { extractValue: true }) as string;
				if (!modelId) return { fields: [] };

				const model = await apiRequest<ModelDetails>(this, 'GET', `/models/${modelId}`);
				return { fields: initialValueFields(model) };
			},
		},
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const operation = this.getNodeParameter('operation', 0) as string;
		if (operation === WAIT_OPERATION) return await waitForInterview(this);

		const results: INodeExecutionData[] = [];
		for (let item = 0; item < this.getInputData().length; item++) {
			try {
				const found = await runOperation(this, operation, item);
				results.push(...found.map((json) => ({ json, pairedItem: { item } })));
			} catch (error) {
				if (this.continueOnFail() || isAgentTool(this)) {
					const { message, description } = error as NodeApiError;
					results.push({
						json: { error: message, ...(description ? { fix: description } : {}) },
						pairedItem: { item },
					});
					continue;
				}
				if (error instanceof NodeOperationError)
					throw new NodeOperationError(this.getNode(), error);

				throw new NodeApiError(this.getNode(), error as JsonObject);
			}
		}
		return [results];
	}

	/** Without workflowData the execution goes on waiting: a late notice of another interview does not continue it. */
	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const { data } = this.getBodyData() as { data?: { interview_request_id?: number } };
		const id = this.getNodeParameter('interviewId') as string | number;
		if (String(data?.interview_request_id) !== String(id).trim()) {
			return { webhookResponse: { ignored: true } };
		}

		const interview = await getInterview(this, id);
		if (!FINISHED.includes(interview.status as string))
			return { webhookResponse: { ignored: true } };

		return { workflowData: [[{ json: interview, pairedItem: { item: 0 } }]] };
	}
}
