import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
	JsonObject,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes } from 'n8n-workflow';

import { apiRequest, searchModels } from '../InputLayer/GenericFunctions';
import { modelLocator } from '../InputLayer/properties';
import { isSignatureValid } from './signature';

interface Subscription {
	id: number;
	secret: string;
}

export class InputLayerTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'Input Layer Trigger',
		name: 'inputLayerTrigger',
		icon: {
			light: 'file:../../icons/input-layer.svg',
			dark: 'file:../../icons/input-layer.dark.svg',
		},
		group: ['trigger'],
		version: [1],
		subtitle: '={{ $parameter["events"].map((event) => event.split(".")[1]).join(", ") }}',
		description: 'Starts the workflow when an interview is completed, expires or is canceled',
		defaults: { name: 'Input Layer Trigger' },
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [{ name: 'inputLayerApi', required: true }],
		webhooks: [
			{ name: 'default', httpMethod: 'POST', responseMode: 'onReceived', path: 'webhook' },
		],
		properties: [
			{
				displayName:
					'It receives the interviews created with the same API key, also the ones that another workflow waits for',
				name: 'scopeNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				required: true,
				default: ['interview_request.completed'],
				options: [
					{
						name: 'Interview Canceled',
						value: 'interview_request.canceled',
						description:
							'Somebody canceled it in Input Layer or in a workflow. It has the answers of who finished.',
					},
					{
						name: 'Interview Completed',
						value: 'interview_request.completed',
						description: 'Everyone answered',
					},
					{
						name: 'Interview Expired',
						value: 'interview_request.expired',
						description: 'The deadline passed first. It has the answers of who finished.',
					},
				],
			},
			{
				...modelLocator,
				required: false,
				description: 'Only the interviews of this model. Leave it empty to receive all of them.',
			},
		],
	};

	methods = { listSearch: { searchModels } };

	webhookMethods = {
		default: {
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const { subscription } = this.getWorkflowStaticData('node') as {
					subscription?: Subscription;
				};
				if (!subscription) return false;

				try {
					await apiRequest(this, 'GET', `/webhook_subscriptions/${subscription.id}`);
					return true;
				} catch (error) {
					if (error instanceof NodeApiError && error.httpCode === '404') return false;

					throw new NodeApiError(this.getNode(), error as JsonObject);
				}
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const modelId = this.getNodeParameter('model', '', { extractValue: true }) as string;
				const subscription = await apiRequest<Subscription & IDataObject>(
					this,
					'POST',
					'/webhook_subscriptions',
					{
						body: {
							target_url: this.getNodeWebhookUrl('default') as string,
							events: this.getNodeParameter('events') as string[],
							source: 'n8n',
							...(modelId ? { model_id: Number(modelId) } : {}),
						},
					},
				);
				this.getWorkflowStaticData('node').subscription = {
					id: subscription.id,
					secret: subscription.secret,
				};
				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const staticData = this.getWorkflowStaticData('node') as { subscription?: Subscription };
				if (staticData.subscription) {
					await apiRequest(this, 'DELETE', `/webhook_subscriptions/${staticData.subscription.id}`);
					delete staticData.subscription;
				}
				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const { subscription } = this.getWorkflowStaticData('node') as { subscription?: Subscription };
		const headers = this.getHeaderData();
		const valid =
			subscription &&
			isSignatureValid({
				secret: subscription.secret,
				timestamp: String(headers['x-inputlayer-timestamp']),
				signature: String(headers['x-inputlayer-signature']),
				body: this.getRequestObject().rawBody,
			});
		if (!valid) {
			this.getResponseObject().status(401).json({ error: 'Invalid signature' });
			return { noWebhookResponse: true };
		}

		const { event, data } = this.getBodyData() as {
			event: string;
			data: { interview_request_id: number };
		};
		const interview = await apiRequest(
			this,
			'GET',
			`/interview_requests/${data.interview_request_id}`,
			{
				qs: this.getMode() === 'manual' ? { preview: 'true' } : undefined,
			},
		);
		return { workflowData: [this.helpers.returnJsonArray({ event, ...interview } as IDataObject)] };
	}
}
