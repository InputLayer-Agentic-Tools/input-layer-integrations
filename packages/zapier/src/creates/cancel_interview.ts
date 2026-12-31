import { defineCreate } from 'zapier-platform-core';

import { BASE_URL } from '../api.js';

export default defineCreate({
	key: 'cancel_interview',
	noun: 'Interview',
	display: {
		label: 'Cancel Interview',
		description: 'Closes the links of an interview that is no longer needed. It cannot be undone.',
	},
	operation: {
		inputFields: [
			{
				key: 'interview_id',
				label: 'Interview ID',
				type: 'integer',
				required: true,
				helpText:
					'The ID from the step Create Interview. A test in the editor cancels the interview too.',
			},
		],
		perform: async (z, bundle) => {
			const id = encodeURIComponent(String(bundle.inputData.interview_id).trim());
			const { data } = await z.request<Record<string, unknown>>({
				method: 'POST',
				url: `${BASE_URL}/interview_requests/${id}/cancel`,
			});
			return data;
		},
		sample: { id: 1234, status: 'canceled', canceled_at: '2026-01-31T12:00:00Z' },
	},
});
