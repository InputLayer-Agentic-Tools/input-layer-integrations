import type {
	AfterResponseMiddleware,
	BeforeRequestMiddleware,
	Bundle,
	ZObject,
} from 'zapier-platform-core';

export const BASE_URL = `${process.env.BASE_URL || 'https://api.input-layer.com'}/v1`;

export interface Question {
	label: string;
	type: string;
	question: string;
	options?: string[];
	allowLooping?: boolean;
	allowMultipleItems?: boolean;
}

export interface ModelDetails {
	model_id: number;
	title: string;
	interviews: Array<{ name: string; questions: Question[] }>;
}

export type Interview = Record<string, unknown> & { id: number; model_id: number; status: string };

export const FINAL_STATUSES = ['completed', 'expired', 'canceled'] as const;
export type FinalStatus = (typeof FINAL_STATUSES)[number];

export const isFinished = ({ status }: Interview) =>
	(FINAL_STATUSES as readonly string[]).includes(status);

export const addApiKey: BeforeRequestMiddleware = (request, _z, bundle) => {
	if (bundle?.authData?.api_key && request.url?.startsWith(BASE_URL)) {
		request.headers = { ...request.headers, Authorization: `Bearer ${bundle.authData.api_key}` };
	}
	return request;
};

interface ErrorBody {
	message?: string;
	problems?: Array<{ path: string; issue: string; fix: string }>;
}

/** The API lists every problem of a request, each with its fix. Zapier would show the raw response. */
export const explainError: AfterResponseMiddleware = (response, z) => {
	if (response.status < 400 || response.skipThrowForStatus) return response;

	if (response.status === 401) {
		throw new z.errors.ExpiredAuthError(
			'Input Layer did not accept the API key. Connect again with the current key of the agent.',
		);
	}
	const body = (response.data ?? {}) as ErrorBody;
	if (response.status === 429) {
		const seconds = Number(response.getHeader('retry-after')) || 60;
		throw new z.errors.ThrottledError(body.message ?? 'Too many requests to Input Layer.', seconds);
	}
	const message = body.problems?.length
		? body.problems.map(({ path, issue, fix }) => `${path}: ${issue} ${fix}`).join(' ')
		: body.message;
	if (message) throw new z.errors.Error(message, 'InputLayerError', response.status);

	return response;
};

/** In a test in the Zap editor, reading the answers does not count as collecting them. */
export async function findInterview(
	z: ZObject,
	bundle: Bundle,
	id: unknown,
): Promise<Interview | null> {
	const response = await z.request<Interview>({
		url: `${BASE_URL}/interview_requests/${encodeURIComponent(String(id).trim())}`,
		params: bundle.meta?.isLoadingSample ? { preview: 'true' } : {},
		skipThrowForStatus: true,
	});
	if (response.status === 404) return null;

	response.skipThrowForStatus = false;
	explainError(response, z, bundle);
	response.throwForStatus();
	return response.data;
}

export async function getInterview(z: ZObject, bundle: Bundle, id: unknown): Promise<Interview> {
	const interview = await findInterview(z, bundle, id);
	if (!interview) {
		throw new z.errors.Error(
			`Interview ${id} was not found among the ones created with this connection.`,
			'NotFound',
			404,
		);
	}
	return interview;
}

export async function getModel(z: ZObject, id: unknown): Promise<ModelDetails> {
	const { data } = await z.request<ModelDetails>({ url: `${BASE_URL}/models/${id}` });
	return data;
}

/** Made up answers, for the user to choose the fields before anybody answers. */
export async function sampleOf(z: ZObject, modelId: unknown): Promise<Interview> {
	const { data } = await z.request<Interview>({ url: `${BASE_URL}/models/${modelId}/sample` });
	return data;
}

export const INTERVIEW_SAMPLE = {
	id: 1234,
	model_id: 56,
	title: 'Client intake',
	status: 'completed',
	expires_at: '2026-02-07T12:00:00Z',
	completed_at: '2026-01-31T12:00:00Z',
	answers: [{ label: 'city', question: 'Which city?', type: 'ST', answer: 'Oslo', text: 'Oslo' }],
	answers_by_label: { city: { answer: 'Oslo', text: 'Oslo' } },
};
