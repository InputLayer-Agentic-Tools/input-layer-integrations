import { defineSearch } from 'zapier-platform-core';

import { BASE_URL, FINAL_STATUSES } from '../api.js';

export default defineSearch({
	key: 'find_interviews',
	noun: 'Interview',
	display: {
		label: 'Find Interviews',
		description:
			'Finds the 20 most recent interviews of this connection, without the answers. Get them with Get Interview.',
	},
	operation: {
		inputFields: [
			{
				key: 'status',
				label: 'Status',
				type: 'string',
				choices: [...FINAL_STATUSES],
				helpText: 'Only the interviews that finished this way.',
			},
			{
				key: 'model_id',
				label: 'Interview Model',
				type: 'integer',
				dynamic: 'models.id.title',
				helpText: 'Only the interviews of this model.',
			},
		],
		perform: async (z, bundle) => {
			const { status, model_id } = bundle.inputData;
			const { data } = await z.request<{ interview_requests: Array<{ id: number }> }>({
				url: `${BASE_URL}/interview_requests`,
				params: { ...(status ? { status } : {}), ...(model_id ? { model_id } : {}) },
			});
			return data.interview_requests;
		},
		sample: {
			id: 1234,
			model_id: 56,
			title: 'Client intake',
			status: 'completed',
			expires_at: '2026-02-07T12:00:00Z',
			created_at: '2026-01-31T12:00:00Z',
		},
	},
});
