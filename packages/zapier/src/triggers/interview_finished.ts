import { createHmac, timingSafeEqual } from 'node:crypto';

import { defineTrigger, type Bundle, type ZObject } from 'zapier-platform-core';

import {
	BASE_URL,
	getInterview,
	INTERVIEW_SAMPLE,
	sampleOf,
	type FinalStatus,
	type Interview,
} from '../api.js';

interface Notice {
	data?: { interview_request_id?: number };
}

const SAMPLES = 3;

function headerOf(bundle: Bundle, name: string): string {
	const headers = Object.entries(bundle.rawRequest?.headers ?? {});
	return headers.find(([key]) => key.toLowerCase().replace(/^http-/, '') === name)?.[1] ?? '';
}

/** The age of the notice is not checked, because Zapier may hold it before it runs the Zap. */
export function isSigned(bundle: Bundle): boolean {
	const secret = (bundle.subscribeData as { secret?: string } | undefined)?.secret;
	if (!secret) return false;

	const signed = `${headerOf(bundle, 'x-inputlayer-timestamp')}.${bundle.rawRequest?.content ?? ''}`;
	const expected = Buffer.from(
		`sha256=${createHmac('sha256', secret).update(signed).digest('hex')}`,
	);
	const received = Buffer.from(headerOf(bundle, 'x-inputlayer-signature'));
	return expected.length === received.length && timingSafeEqual(expected, received);
}

async function listSamples(z: ZObject, bundle: Bundle, status: FinalStatus): Promise<Interview[]> {
	const modelId = bundle.inputData.model_id;
	const { data } = await z.request<{ interview_requests: Array<{ id: number }> }>({
		url: `${BASE_URL}/interview_requests`,
		params: { status, ...(modelId ? { model_id: modelId } : {}) },
	});
	const preview = { ...bundle, meta: { ...bundle.meta, isLoadingSample: true } } as Bundle;
	const recent = data.interview_requests.slice(0, SAMPLES);
	if (recent.length) return await Promise.all(recent.map(({ id }) => getInterview(z, preview, id)));

	return modelId ? [{ ...(await sampleOf(z, modelId)), status }] : [];
}

function interviewTrigger(status: FinalStatus, label: string, description: string) {
	return defineTrigger({
		key: `interview_${status}`,
		noun: 'Interview',
		display: { label, description },
		operation: {
			type: 'hook',
			inputFields: [
				{
					key: 'model_id',
					label: 'Interview Model',
					type: 'integer',
					dynamic: 'models.id.title',
					helpText: 'Only the interviews of this model. Leave it empty to receive all of them.',
				},
			],
			performSubscribe: async (z, bundle) => {
				const modelId = bundle.inputData.model_id;
				const { data } = await z.request<Record<string, unknown>>({
					method: 'POST',
					url: `${BASE_URL}/webhook_subscriptions`,
					body: {
						target_url: bundle.targetUrl,
						events: [`interview_request.${status}`],
						source: 'zapier',
						...(modelId ? { model_id: Number(modelId) } : {}),
					},
				});
				return data;
			},
			performUnsubscribe: async (z, bundle) => {
				await z.request({
					method: 'DELETE',
					url: `${BASE_URL}/webhook_subscriptions/${bundle.subscribeData?.id}`,
				});
				return {};
			},
			perform: async (z, bundle) => {
				if (!isSigned(bundle)) {
					throw new z.errors.Error(
						'The notice was not signed by Input Layer.',
						'InvalidSignature',
						401,
					);
				}
				const { data } = bundle.cleanedRequest as Notice;
				return [await getInterview(z, bundle, data?.interview_request_id)];
			},
			performList: (z, bundle) => listSamples(z, bundle, status),
			sample: { ...INTERVIEW_SAMPLE, status },
		},
	});
}

export const interviewCompleted = interviewTrigger(
	'completed',
	'Interview Completed',
	'Triggers when everyone in an interview has answered.',
);

export const interviewExpired = interviewTrigger(
	'expired',
	'Interview Expired',
	'Triggers when the deadline of an interview passes before everyone answers.',
);

export const interviewCanceled = interviewTrigger(
	'canceled',
	'Interview Canceled',
	'Triggers when somebody cancels an interview in Input Layer or in a Zap.',
);
