import type { IDataObject } from 'n8n-workflow';
import { vi } from 'vitest';

export interface Call {
	method: string;
	url: string;
	body?: IDataObject;
	qs?: IDataObject;
}

/** Only what the nodes use of the context of n8n. Each response is a function, to let it fail. */
export function fakeContext({
	params = {},
	items = [{ json: {} }],
	responses = {},
	mode = 'webhook',
	continueOnFail = false,
	staticData = {},
	type = 'inputLayer',
	extra = {},
}: {
	params?: Record<string, unknown>;
	items?: Array<{ json: IDataObject }>;
	responses?: Record<string, (call: Call) => unknown>;
	mode?: string;
	continueOnFail?: boolean;
	staticData?: IDataObject;
	type?: string;
	extra?: Record<string, unknown>;
}) {
	const calls: Call[] = [];
	const context = {
		getInputData: () => items,
		getMode: () => mode,
		getNode: () => ({
			id: 'node-1',
			name: 'Input Layer',
			type,
			typeVersion: 1,
			position: [0, 0],
			parameters: {},
		}),
		getNodeParameter: (name: string, second?: unknown, third?: unknown) => {
			const index = typeof second === 'number' ? second : 0;
			const value = params[name];
			if (value === undefined) return third ?? (typeof second === 'number' ? undefined : second);
			return typeof value === 'function' ? (value as (index: number) => unknown)(index) : value;
		},
		getCredentials: async () => ({ apiKey: 'idx_test', baseUrl: 'https://api.test/' }),
		getSignedResumeUrl: () => 'https://n8n.test/webhook-waiting/1/node-1?signature=abc',
		getWorkflowStaticData: () => staticData,
		putExecutionToWait: vi.fn<(until: Date) => Promise<void>>(async () => {}),
		continueOnFail: () => continueOnFail,
		helpers: {
			httpRequestWithAuthentication: async (_credential: string, call: Call) => {
				calls.push(call);
				const response = responses[`${call.method} ${new URL(call.url).pathname}`];
				if (!response) throw new Error(`Unexpected request: ${call.method} ${call.url}`);
				return response(call);
			},
			returnJsonArray: (json: IDataObject) => [{ json }],
		},
		...extra,
	};
	return {
		context: context as never,
		calls,
		putExecutionToWait: context.putExecutionToWait,
		staticData,
	};
}
